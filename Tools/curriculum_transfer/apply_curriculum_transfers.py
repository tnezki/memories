#!/usr/bin/env python3
"""Apply Curriculum Transfer packages safely to approved local roots.

Default behavior is transactional publishing for Git-backed destinations:
validate -> verify clean/synced repos -> apply -> verify -> commit exact transfer
paths -> push. Use --local-only to preserve the older apply-without-Git behavior.

The tool supports curriculum_transfer/3 and legacy github_transfer/2 packages.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import traceback
import zipfile
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Any, Dict, Iterable, List, Optional, Set, Tuple

MANIFEST_NAME = "TRANSFER_MANIFEST.json"
CURRENT_SCHEMA_VERSION = 3
CURRENT_PACKAGE_TYPE = "curriculum_transfer"
LEGACY_SCHEMA_VERSION = 2
LEGACY_PACKAGE_TYPE = "github_transfer"


class TransferError(RuntimeError):
    pass


class PushError(TransferError):
    def __init__(self, message: str, pending_repos: List[str]):
        super().__init__(message)
        self.pending_repos = pending_repos


@dataclass
class PlannedAction:
    action: str
    source: Optional[str]
    destination: Path
    destination_rel: str
    expected_sha256: Optional[str]
    original_mode: Optional[int]


@dataclass
class RepoPlan:
    root: Path
    paths: List[str]
    before_sha: str
    branch: str
    upstream: str
    commit_sha: Optional[str] = None
    pushed: bool = False


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def safe_rel(value: str, label: str) -> PurePosixPath:
    if not isinstance(value, str) or not value.strip():
        raise TransferError(f"{label} must be a non-empty relative path")
    p = PurePosixPath(value)
    if p.is_absolute() or any(part in ("", ".", "..") for part in p.parts):
        raise TransferError(f"Unsafe {label}: {value}")
    return p


def ensure_within(path: Path, root: Path, label: str) -> None:
    try:
        path.resolve().relative_to(root.resolve())
    except ValueError as exc:
        raise TransferError(f"{label} escapes allowed root: {path}") from exc


def normalize_hash(value: Any, required: bool, label: str) -> Optional[str]:
    if value is None or value == "":
        if required:
            raise TransferError(f"{label} requires expected_existing_sha256")
        return None
    if not isinstance(value, str):
        raise TransferError(f"{label} expected_existing_sha256 must be a string")
    value = value.lower().strip()
    if len(value) != 64 or any(c not in "0123456789abcdef" for c in value):
        raise TransferError(f"{label} expected_existing_sha256 is not a SHA-256 hex digest")
    return value


# Explicit, fixed local Google Drive sync destinations. The whitelist is
# deliberately code-owned: a transfer manifest or roots JSON cannot authorize
# an arbitrary mounted folder. Only --local-only may write to these locations.
ALLOWED_SYNC_DRIVE_ROOTS = {
    "physics_lessons_drive": "~Curriculum/__MAPS_Courses/Physics",
    "algebra1_lessons_drive": "~Curriculum/__MAPS_Courses/Algebra 1",
    "apcalc_lessons_drive": "~Curriculum/__MAPS_Courses/AP Calculus",
}


def validate_course_lesson_destination(alias: str, rel: PurePosixPath) -> None:
    """Keep new course lessons in __MAPS_Courses/Course/ch_NN/lesson_... .

    This is intentionally a strict guard for Google-Drive lesson aliases, not
    for unrelated repository payloads. Do not recreate former wrapper folders.
    """
    if alias not in ALLOWED_SYNC_DRIVE_ROOTS:
        return
    parts = rel.parts
    if any(part == "lessons_google_drive" or re.fullmatch(r"ch[0-9]{1,2}_lessons", part, re.I) for part in parts):
        raise TransferError("LEGACY_LESSON_LAYOUT_REJECTED: write directly under ch_NN/lesson_..., without lessons_google_drive or chXX_lessons")
    if len(parts) == 1 and re.fullmatch(r"00_START_HERE_[A-Za-z0-9_ -]+\.(html|md|pdf)", parts[0], re.I):
        return
    # Algebra 1 Four-Week Modified Lessons have an existing teacher-owned
    # ch_4a/4a.x.y/<mode>[/teacher]/file layout. Preserve that exact layout;
    # do not weaken the chapter guards for Physics, AP Calculus, or other paths.
    standard_chapter = len(parts) >= 3 and re.fullmatch(r"ch_[0-9]{2}", parts[0])
    fourweek_ch4a = (
        alias == "algebra1_lessons_drive"
        and len(parts) in (4, 5)
        and parts[0] == "ch_4a"
        and re.fullmatch(r"4a\.[1-9][0-9]?\.[1-9][0-9]?", parts[1])
        and parts[2] in ("regular", "regular_continued", "sub", "monday")
        and (len(parts) == 4 or parts[3] == "teacher")
    )
    if not (standard_chapter or fourweek_ch4a):
        raise TransferError("COURSE_LESSON_LAYOUT_REQUIRED: use ch_NN/lesson_id/filename in __MAPS_Courses/<Course>")
    if parts[1].startswith("lesson_") and len(parts) < 3:
        raise TransferError("COURSE_LESSON_LAYOUT_REQUIRED: lesson requires file within lesson folder")


def validate_course_lesson_artifact_name(alias: str, rel: PurePosixPath, action: str) -> None:
    """Reject ambiguous new lesson files before applying any transfer actions.

    Scope is limited to the three approved course Drive aliases. Existing files
    are not scanned or renamed; deletion/cleanup is allowed to target legacy names.
    Course assets and index.html entrypoints are not standalone Notability files.
    """
    if alias not in ALLOWED_SYNC_DRIVE_ROOTS or action not in ("create", "replace"):
        return
    if len(rel.parts) < 3 or any(part in ("assets", "data") for part in rel.parts[2:-1]):
        return
    filename = rel.name
    extension = rel.suffix.lower()
    if filename.lower() == "index.html" or extension not in (".pdf", ".html"):
        return
    # PDFs are always named course lesson deliverables. HTML landing pages
    # other than generic student/teacher/lesson files can remain as utilities.
    if extension == ".html" and filename.lower() not in (
            "student.html", "teacher.html", "lesson.html", "worksheet.html"):
        return
    prefix = {"algebra1_lessons_drive": "Alg1",
              "apcalc_lessons_drive": "APCalc",
              "physics_lessons_drive": "Phy"}[alias]
    pattern = (re.escape(prefix) +
               r"_[A-Za-z0-9][A-Za-z0-9.-]*(?:_[A-Za-z0-9][A-Za-z0-9.-]*)+"
               r"_(?:Student|Teacher)\.(?:pdf|html)")
    if not re.fullmatch(pattern, filename):
        raise TransferError(
            "LESSON_ARTIFACT_NAMING_REQUIRED: " + rel.as_posix() +
            "; use " + prefix + "_<lesson-or-date>_<resource>_Student.pdf "
            "or the matching _Teacher.pdf name (and matching HTML names). "
            "Generic student.pdf, teacher.pdf, student.html, and teacher.html "
            "are not permitted in new course lesson transfers.")


def resolve_sync_drive_root(alias: str) -> Path:
    """Locate one existing Google Drive Desktop folder from the fixed whitelist."""
    if alias not in ALLOWED_SYNC_DRIVE_ROOTS:
        raise TransferError("TRANSFER_DESTINATION_UNDECLARED: unknown Drive root")
    suffix = Path(ALLOWED_SYNC_DRIVE_ROOTS[alias])
    home = Path.home()
    bases: List[Path] = []
    cloudstorage = home / "Library" / "CloudStorage"
    if cloudstorage.is_dir():
        for provider in sorted(cloudstorage.glob("GoogleDrive-*")):
            bases.extend((provider / "My Drive", provider / "MyDrive"))
    bases.extend((
        home / "Google Drive" / "My Drive",
        home / "Google Drive" / "MyDrive",
        Path("/Volumes/GoogleDrive") / "My Drive",
        Path("/Volumes/GoogleDrive") / "MyDrive",
    ))
    volumes = Path("/Volumes")
    if volumes.is_dir():
        for provider in sorted(volumes.glob("GoogleDrive-*")):
            bases.extend((provider / "My Drive", provider / "MyDrive"))

    matches: Dict[str, Path] = {}
    for base in bases:
        candidate = base / suffix
        if candidate.is_dir():
            resolved = candidate.resolve(strict=True)
            matches[str(resolved)] = resolved
    if not matches:
        raise TransferError(
            f"{alias.upper()}_SYNC_NOT_FOUND: Google Drive for Desktop folder "
            f"My Drive/{suffix.as_posix()} is not currently mounted. "
            "Open Google Drive in Finder and verify the folder before retrying. "
            "No destination folder was created."
        )
    if len(matches) != 1:
        raise TransferError(
            f"{alias.upper()}_SYNC_AMBIGUOUS: multiple matching Drive locations: "
            + "; ".join(sorted(matches))
        )
    return next(iter(matches.values()))


def safe_apply_stop(destination_rel: str, github_root: Path) -> Path:
    """Return the trusted cleanup boundary for local or whitelisted Drive paths."""
    if not destination_rel.startswith("_synced_drive/"):
        return github_root
    parts = Path(destination_rel).parts
    if len(parts) < 3 or parts[1] not in ALLOWED_SYNC_DRIVE_ROOTS:
        raise TransferError("Unsafe Drive rollback destination")
    return resolve_sync_drive_root(parts[1])


def load_roots(config_path: Path, github_root: Path) -> Dict[str, Optional[Path]]:
    if not config_path.is_file():
        raise TransferError(f"Approved roots file not found: {config_path}")
    data = json.loads(config_path.read_text(encoding="utf-8"))
    if data.get("schema_version") != 1 or not isinstance(data.get("roots"), dict):
        raise TransferError("approved_roots.json has an unsupported schema")
    roots: Dict[str, Optional[Path]] = {}
    for alias, record in data["roots"].items():
        if not isinstance(alias, str) or not alias.strip() or not isinstance(record, dict):
            raise TransferError("Invalid approved root entry")
        if record.get("kind") == "google_drive_sync":
            if alias not in ALLOWED_SYNC_DRIVE_ROOTS or record.get("path") != ALLOWED_SYNC_DRIVE_ROOTS[alias]:
                raise TransferError("TRANSFER_DESTINATION_UNDECLARED: unrecognized external sync root")
            # Defer folder resolution so unrelated transfer packages work offline.
            roots[alias] = None
            continue
        rel = safe_rel(record.get("path", ""), f"approved root {alias}")
        dest = github_root.joinpath(*rel.parts)
        ensure_within(dest, github_root, f"approved root {alias}")
        roots[alias] = dest
    return roots


def read_manifest(zf: zipfile.ZipFile) -> Optional[Dict[str, Any]]:
    names = zf.namelist()
    if MANIFEST_NAME not in names:
        return None
    if names.count(MANIFEST_NAME) != 1:
        raise TransferError("TRANSFER_MANIFEST.json appears more than once")
    try:
        raw = zf.read(MANIFEST_NAME)
        return json.loads(raw.decode("utf-8"))
    except Exception as exc:
        raise TransferError(f"Could not read {MANIFEST_NAME}: {exc}") from exc


def unique_destination(folder: Path, name: str) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    candidate = folder / name
    if not candidate.exists():
        return candidate
    stamp = time.strftime("%Y%m%d-%H%M%S")
    stem = Path(name).stem
    suffix = Path(name).suffix
    i = 1
    while True:
        candidate = folder / f"{stem}_{stamp}_{i}{suffix}"
        if not candidate.exists():
            return candidate
        i += 1


def collect_zip_files(inboxes: Iterable[Path]) -> List[Path]:
    found: List[Path] = []
    seen: Set[str] = set()
    for inbox in inboxes:
        if not inbox.is_dir():
            continue
        for path in sorted(inbox.glob("*.zip"), key=lambda p: p.name.lower()):
            key = str(path.resolve())
            if key not in seen:
                seen.add(key)
                found.append(path)
    return found


def plan_package(
    package: Path,
    zf: zipfile.ZipFile,
    manifest: Dict[str, Any],
    github_root: Path,
    approved_roots: Dict[str, Optional[Path]],
    local_only_mode: bool,
) -> Tuple[str, List[PlannedAction]]:
    schema_version = manifest.get("schema_version")
    package_type = manifest.get("package_type")
    package_id = manifest.get("package_id")
    entries = manifest.get("files")

    if not isinstance(package_id, str) or not package_id.strip():
        raise TransferError("package_id must be a non-empty string")
    if not isinstance(entries, list) or not entries:
        raise TransferError("files must be a non-empty array")

    current = package_type == CURRENT_PACKAGE_TYPE and schema_version == CURRENT_SCHEMA_VERSION
    legacy = package_type == LEGACY_PACKAGE_TYPE and schema_version == LEGACY_SCHEMA_VERSION
    if not (current or legacy):
        raise TransferError(
            f"Unsupported transfer schema: package_type={package_type!r}, schema_version={schema_version!r}"
        )

    zip_names = set(zf.namelist())
    planned: List[PlannedAction] = []
    destinations: Set[str] = set()

    for index, entry in enumerate(entries, start=1):
        label = f"files[{index}]"
        if not isinstance(entry, dict):
            raise TransferError(f"{label} must be an object")
        action = str(entry.get("action", "")).lower().strip()
        if action not in {"create", "replace", "delete"}:
            raise TransferError(f"{label} has invalid action: {action!r}")

        source: Optional[str] = None
        if current:
            root_alias = entry.get("root")
            if root_alias not in approved_roots:
                raise TransferError(f"{label} uses unapproved root: {root_alias!r}")
            rel = safe_rel(entry.get("path", ""), f"{label}.path")
            if root_alias in ALLOWED_SYNC_DRIVE_ROOTS:
                validate_course_lesson_destination(root_alias, rel)
                validate_course_lesson_artifact_name(root_alias, rel, action)
                if not local_only_mode:
                    raise TransferError("Google Drive sync destinations require --local-only")
                synced_root = resolve_sync_drive_root(root_alias)
                destination = synced_root.joinpath(*rel.parts)
                ensure_within(destination, synced_root, label)
                # Stable logical name for transactional backups and logs.
                destination_rel = f"_synced_drive/{root_alias}/{rel.as_posix()}"
            else:
                workspace_root = approved_roots[root_alias]
                if workspace_root is None:
                    raise TransferError(f"{label} has unresolved approved root {root_alias!r}")
                destination = workspace_root.joinpath(*rel.parts)
                ensure_within(destination, workspace_root, label)
                destination_rel = destination.resolve().relative_to(github_root.resolve()).as_posix()
            if action != "delete":
                source = entry.get("source")
                expected_source = f"payload/{root_alias}/{rel.as_posix()}"
                if source != expected_source:
                    raise TransferError(
                        f"{label}.source must exactly match {expected_source!r} for curriculum_transfer/3"
                    )
            expected_hash = normalize_hash(
                entry.get("expected_existing_sha256"),
                required=action in {"replace", "delete"},
                label=label,
            )
        else:
            dest_rel = safe_rel(entry.get("destination", ""), f"{label}.destination")
            destination = github_root.joinpath(*dest_rel.parts)
            ensure_within(destination, github_root, label)
            destination_rel = dest_rel.as_posix()
            if action != "delete":
                source = entry.get("source")
                safe_rel(source or "", f"{label}.source")
            expected_hash = normalize_hash(
                entry.get("expected_existing_sha256"),
                required=action == "delete",
                label=label,
            )

        if destination_rel in destinations:
            raise TransferError(f"Duplicate destination in package: {destination_rel}")
        destinations.add(destination_rel)

        if source is not None:
            if source not in zip_names:
                raise TransferError(f"Missing payload member: {source}")
            info = zf.getinfo(source)
            if info.is_dir():
                raise TransferError(f"Payload source is a directory, expected file: {source}")

        original_mode: Optional[int] = None
        if action == "create":
            if destination.exists():
                raise TransferError(f"CREATE requires destination to be absent: {destination_rel}")
        else:
            if not destination.is_file():
                raise TransferError(f"{action.upper()} requires an existing file: {destination_rel}")
            original_mode = stat.S_IMODE(destination.stat().st_mode)
            if expected_hash:
                actual = sha256_file(destination)
                if actual != expected_hash:
                    raise TransferError(
                        f"SHA-256 mismatch for {destination_rel}: expected {expected_hash}, found {actual}"
                    )

        planned.append(
            PlannedAction(
                action=action,
                source=source,
                destination=destination,
                destination_rel=destination_rel,
                expected_sha256=expected_hash,
                original_mode=original_mode,
            )
        )

    validate_lesson_transfer_registration(zf, manifest, github_root, planned)
    return package_id, planned



# MAPS three-course lesson delivery gate. This runs before ANY file is applied.
# Google Drive IDs cannot be derived from local Drive-for-Desktop filenames.
PLANNER_INDEX_REL = 'shared_ui/agenda/course_sources.json'
LESSON_DRIVE_COURSES = {
    'algebra1_lessons_drive': ('algebra1', 'Alg1'),
    'apcalc_lessons_drive': ('apcalc', 'APCalc'),
    'physics_lessons_drive': ('physics', 'Phy'),
}
PLANNER_DRIVE_URL = re.compile(r'^https://drive\.google\.com/file/d/[A-Za-z0-9_-]{12,160}/view$')
PLANNER_ID = re.compile(r'^[A-Za-z0-9_.-]{1,120}$')


def validate_planner_index_document(data: Any, old: Optional[Any] = None) -> None:
    """Fail closed if an index is invalid, duplicated, or drops older sources."""
    if not isinstance(data, dict) or data.get('schema') != 'maps-course-sources/1':
        raise TransferError('PLANNER_INDEX_INVALID: unsupported source index schema')
    courses = data.get('courses')
    if not isinstance(courses, dict) or set(LESSON_DRIVE_COURSES[k][0] for k in LESSON_DRIVE_COURSES) - set(courses):
        raise TransferError('PLANNER_INDEX_INVALID: all three courses must be present')
    prefixes = {'algebra1': 'Alg1', 'apcalc': 'APCalc', 'physics': 'Phy'}
    for course, prefix in prefixes.items():
        record = courses.get(course)
        if not isinstance(record, dict) or not isinstance(record.get('lessons'), list) or not isinstance(record.get('supports'), list):
            raise TransferError(f'PLANNER_INDEX_INVALID: {course} needs lessons and supports arrays')
        ids, urls = set(), set()
        for kind in ('lessons', 'supports'):
            for item in record[kind]:
                if not isinstance(item, dict):
                    raise TransferError(f'PLANNER_INDEX_INVALID: non-object {course} {kind}')
                ident, label = item.get('id'), item.get('label')
                url = item.get('student_url') if kind == 'lessons' else item.get('url')
                filename = item.get('student_filename', '') if kind == 'lessons' else item.get('filename', '')
                if not isinstance(ident, str) or not PLANNER_ID.fullmatch(ident):
                    raise TransferError(f'PLANNER_INDEX_INVALID: invalid {course} ID')
                if not isinstance(label, str) or not label.strip() or len(label) > 110:
                    raise TransferError(f'PLANNER_INDEX_INVALID: invalid label for {course}/{ident}')
                if not isinstance(url, str) or not PLANNER_DRIVE_URL.fullmatch(url):
                    raise TransferError(f'PLANNER_INDEX_INVALID: verified Drive PDF URL required for {course}/{ident}')
                if ident in ids or url in urls:
                    raise TransferError(f'PLANNER_INDEX_INVALID: duplicate lesson/support ID or URL for {course}/{ident}')
                ids.add(ident); urls.add(url)
                if kind == 'lessons':
                    if not isinstance(filename, str) or not filename.startswith(prefix + '_') or not filename.endswith('_Student.pdf'):
                        raise TransferError(f'PLANNER_INDEX_INVALID: incorrect student PDF name for {course}/{ident}')
                    teacher_url, teacher_file = item.get('teacher_url', ''), item.get('teacher_filename', '')
                    if teacher_url or teacher_file:
                        if not isinstance(teacher_url, str) or not PLANNER_DRIVE_URL.fullmatch(teacher_url):
                            raise TransferError(f'PLANNER_INDEX_INVALID: teacher URL required for {course}/{ident}')
                        if not isinstance(teacher_file, str) or not teacher_file.startswith(prefix + '_') or not teacher_file.endswith('_Teacher.pdf'):
                            raise TransferError(f'PLANNER_INDEX_INVALID: incorrect teacher PDF name for {course}/{ident}')
                elif filename and (not isinstance(filename, str) or not filename.startswith(prefix + '_') or not filename.endswith('.pdf') or filename.endswith('_Teacher.pdf')):
                    raise TransferError(f'PLANNER_INDEX_INVALID: bad support name for {course}/{ident}')
        if old is not None:
            previous = old.get('courses', {}).get(course, {})
            if not isinstance(previous, dict):
                raise TransferError(f'PLANNER_INDEX_INVALID: malformed previous index for {course}')
            for kind in ('lessons', 'supports'):
                indexed = {row['id']: row for row in record[kind]}
                for prior in previous.get(kind, []):
                    if not isinstance(prior, dict) or prior.get('id') not in indexed or indexed[prior['id']] != prior:
                        raise TransferError(f'PLANNER_INDEX_RETENTION_REQUIRED: do not delete or change previously approved {course}/{kind} entries')


def validate_lesson_transfer_registration(zf: zipfile.ZipFile, manifest: Dict[str, Any], github_root: Path, planned: List[PlannedAction]) -> None:
    """Each new student PDF needs a verified registration or explicit pending marker."""
    index_dest = github_root / 'maps_memories' / PLANNER_INDEX_REL
    index_item = next((item for item in planned if item.destination == index_dest and item.action != 'delete'), None)
    # Never make unrelated Curriculum Transfers depend on the Planner index.
    student_related = any(entry.get('root') in LESSON_DRIVE_COURSES and
        entry.get('action') in ('create', 'replace') and
        str(entry.get('path', '')).endswith('_Student.pdf')
        for entry in manifest.get('files', []))
    if not index_item and not student_related and not manifest.get('planner_registration_pending'):
        return
    previous = None
    if index_dest.is_file():
        try:
            previous = json.loads(index_dest.read_text(encoding='utf-8'))
        except (ValueError, OSError) as exc:
            raise TransferError('PLANNER_INDEX_INVALID: existing shared index is unreadable') from exc
    if index_item:
        try:
            data = json.loads(zf.read(index_item.source).decode('utf-8'))
        except (ValueError, UnicodeError) as exc:
            raise TransferError('PLANNER_INDEX_INVALID: replacement is not valid JSON') from exc
        validate_planner_index_document(data, previous)
    else:
        data = previous
    student_files = []
    for entry in manifest.get('files', []):
        alias = entry.get('root')
        if alias not in LESSON_DRIVE_COURSES or entry.get('action') not in ('create', 'replace'):
            continue
        path = PurePosixPath(entry['path'])
        if path.name.endswith('_Student.pdf') and not any(p.lower() in ('teacher', 'assets', 'data') for p in path.parts[:-1]):
            student_files.append((alias, path))
    pending = manifest.get('planner_registration_pending', [])
    if not isinstance(pending, list):
        raise TransferError('PLANNER_REGISTRATION_INVALID: pending must be an array')
    pending_names = set()
    for row in pending:
        if not isinstance(row, dict) or row.get('root') not in LESSON_DRIVE_COURSES or not isinstance(row.get('path'), str):
            raise TransferError('PLANNER_REGISTRATION_INVALID: each pending row needs root and path')
        key = (row['root'], row['path'])
        if key in pending_names:
            raise TransferError('PLANNER_REGISTRATION_INVALID: duplicate pending file')
        pending_names.add(key)
        if not isinstance(row.get('reason'), str) or 'Drive' not in row['reason']:
            raise TransferError('PLANNER_REGISTRATION_INVALID: state the missing verified Drive ID')
    for alias, path in student_files:
        course, _prefix = LESSON_DRIVE_COURSES[alias]
        filename = path.name
        course_record = data.get('courses', {}).get(course, {}) if isinstance(data, dict) else {}
        rows = (course_record.get('lessons') or []) + (course_record.get('supports') or [])
        registered = any(row.get('student_filename', row.get('filename')) == filename and
                         PLANNER_DRIVE_URL.fullmatch(str(row.get('student_url', row.get('url', ''))))
                         for row in rows if isinstance(row, dict))
        pending_key = (alias, path.as_posix())
        if not registered and pending_key not in pending_names:
            raise TransferError(
                'PLANNER_REGISTRATION_MISSING: ' + alias + '/' + path.as_posix() +
                '; include a verified entry in maps_memories/shared_ui/agenda/course_sources.json '
                'in this transfer, or declare planner_registration_pending with the exact file path '
                'when Google Drive has not assigned its ID yet. No files were applied.')
        if registered and pending_key in pending_names:
            raise TransferError('PLANNER_REGISTRATION_INVALID: a verified file must not also be pending')
    if pending_names - {(alias, path.as_posix()) for alias, path in student_files}:
        raise TransferError('PLANNER_REGISTRATION_INVALID: pending list contains files not in transfer')



def write_payload_atomic(zf: zipfile.ZipFile, source: str, dest: Path, mode: Optional[int]) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    data = zf.read(source)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{dest.name}.", suffix=".curriculum-transfer.tmp", dir=str(dest.parent))
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        tmp = Path(tmp_name)
        if mode is not None:
            os.chmod(tmp, mode)
        else:
            os.chmod(tmp, 0o644)
        if dest.name.endswith(".command"):
            os.chmod(tmp, stat.S_IMODE(tmp.stat().st_mode) | 0o111)
        os.replace(tmp, dest)
    finally:
        try:
            Path(tmp_name).unlink(missing_ok=True)
        except Exception:
            pass


def backup_path(backup_root: Path, destination_rel: str) -> Path:
    rel = PurePosixPath(destination_rel)
    return backup_root.joinpath(*rel.parts)


def remove_empty_parents(path: Path, stop: Path) -> None:
    current = path
    stop = stop.resolve()
    while current != stop and current.exists():
        try:
            current.relative_to(stop)
        except ValueError:
            # Never remove ancestor folders or another mounted filesystem.
            break
        try:
            current.rmdir()
        except OSError:
            break
        current = current.parent


def apply_package(
    package: Path,
    zf: zipfile.ZipFile,
    package_id: str,
    planned: List[PlannedAction],
    transfer_root: Path,
    github_root: Path,
) -> Tuple[List[str], Path]:
    stamp = time.strftime("%Y%m%d-%H%M%S")
    safe_id = "".join(c if c.isalnum() or c in "-_." else "_" for c in package_id)[:120]
    backup_root = transfer_root / "_backups" / f"{stamp}_{safe_id}"
    created_files: List[Path] = []
    created_dirs: List[Tuple[Path, Path]] = []
    backed_up: Dict[Path, Path] = {}
    messages: List[str] = []

    try:
        for item in planned:
            if item.action in {"replace", "delete"}:
                bpath = backup_path(backup_root, item.destination_rel)
                bpath.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(item.destination, bpath)
                backed_up[item.destination] = bpath

        for item in planned:
            before_parents: List[Path] = []
            parent = item.destination.parent
            cursor = parent
            while cursor != github_root and not cursor.exists():
                before_parents.append(cursor)
                cursor = cursor.parent

            if item.action == "create":
                write_payload_atomic(zf, item.source or "", item.destination, mode=None)
                created_files.append(item.destination)
                safe_stop = safe_apply_stop(item.destination_rel, github_root)
                created_dirs.extend((p, safe_stop) for p in before_parents)
                messages.append(f"CREATED: {item.destination_rel}")
            elif item.action == "replace":
                write_payload_atomic(zf, item.source or "", item.destination, mode=item.original_mode)
                if item.destination.name.endswith(".command"):
                    os.chmod(item.destination, stat.S_IMODE(item.destination.stat().st_mode) | 0o111)
                messages.append(f"REPLACED: {item.destination_rel}")
            elif item.action == "delete":
                item.destination.unlink()
                messages.append(f"DELETED: {item.destination_rel}")

        return messages, backup_root
    except Exception:
        rollback_errors: List[str] = []
        for dest, bpath in reversed(list(backed_up.items())):
            try:
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(bpath, dest)
            except Exception as exc:
                rollback_errors.append(f"restore {dest}: {exc}")
        for path in reversed(created_files):
            try:
                path.unlink(missing_ok=True)
            except Exception as exc:
                rollback_errors.append(f"remove {path}: {exc}")
        for directory, safe_stop in sorted(set(created_dirs), key=lambda p: len(p[0].parts), reverse=True):
            try:
                remove_empty_parents(directory, safe_stop)
            except Exception as exc:
                rollback_errors.append(f"remove dir {directory}: {exc}")
        if rollback_errors:
            raise TransferError("Apply failed and rollback had errors: " + "; ".join(rollback_errors))
        raise


def verify_applied(zf: zipfile.ZipFile, planned: List[PlannedAction]) -> None:
    for item in planned:
        if item.action == "delete":
            if item.destination.exists():
                raise TransferError(f"Post-apply verification failed; file still exists: {item.destination_rel}")
            continue
        if not item.destination.is_file():
            raise TransferError(f"Post-apply verification failed; file missing: {item.destination_rel}")
        expected = hashlib.sha256(zf.read(item.source or "")).hexdigest()
        actual = sha256_file(item.destination)
        if actual != expected:
            raise TransferError(
                f"Post-apply SHA-256 mismatch for {item.destination_rel}: expected {expected}, found {actual}"
            )


def run_git(repo: Path, args: List[str], check: bool = True) -> subprocess.CompletedProcess[str]:
    proc = subprocess.run(
        ["git", "-C", str(repo), *args],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        check=False,
    )
    if check and proc.returncode != 0:
        detail = (proc.stderr or proc.stdout).strip()
        raise TransferError(f"git {' '.join(args)} failed in {repo}: {detail}")
    return proc


def existing_ancestor(path: Path, stop: Path) -> Path:
    cursor = path if path.is_dir() else path.parent
    while not cursor.exists() and cursor != stop:
        cursor = cursor.parent
    return cursor


def discover_repo(path: Path, github_root: Path) -> Optional[Path]:
    anchor = existing_ancestor(path, github_root)
    proc = subprocess.run(
        ["git", "-C", str(anchor), "rev-parse", "--show-toplevel"],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        return None
    repo = Path(proc.stdout.strip()).resolve()
    ensure_within(repo, github_root, "Git repository")
    return repo


def repo_relative(repo: Path, destination: Path) -> str:
    return destination.resolve(strict=False).relative_to(repo.resolve()).as_posix()


def build_repo_plans(planned: List[PlannedAction], github_root: Path) -> Tuple[List[RepoPlan], List[str]]:
    grouped: Dict[Path, Set[str]] = {}
    local_only: List[str] = []
    for item in planned:
        repo = discover_repo(item.destination, github_root)
        if repo is None:
            local_only.append(item.destination_rel)
            continue
        grouped.setdefault(repo, set()).add(repo_relative(repo, item.destination))

    plans: List[RepoPlan] = []
    for repo in sorted(grouped, key=lambda p: str(p).lower()):
        before_sha = run_git(repo, ["rev-parse", "HEAD"]).stdout.strip()
        branch = run_git(repo, ["symbolic-ref", "--short", "HEAD"]).stdout.strip()
        upstream_proc = run_git(repo, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"], check=False)
        if upstream_proc.returncode != 0 or not upstream_proc.stdout.strip():
            raise TransferError(f"Git preflight failed for {repo.name}: current branch has no upstream")
        upstream = upstream_proc.stdout.strip()
        plans.append(
            RepoPlan(
                root=repo,
                paths=sorted(grouped[repo]),
                before_sha=before_sha,
                branch=branch,
                upstream=upstream,
            )
        )
    return plans, local_only


def preflight_git(repo_plans: List[RepoPlan]) -> None:
    for plan in repo_plans:
        unstaged = set(run_git(plan.root, ["diff", "--name-only"]).stdout.splitlines())
        staged = set(run_git(plan.root, ["diff", "--cached", "--name-only"]).stdout.splitlines())
        untracked = set(
            run_git(plan.root, ["ls-files", "--others", "--exclude-standard"]).stdout.splitlines()
        )
        changed = {p for p in (unstaged | staged | untracked) if p}
        unexpected = sorted(changed - set(plan.paths))
        if unexpected:
            preview = ", ".join(unexpected[:8])
            if len(unexpected) > 8:
                preview += f", ... (+{len(unexpected) - 8} more)"
            raise TransferError(
                f"Git preflight failed for {plan.root.name}: unrelated local changes are present: {preview}. "
                "Commit, stash, or discard them before applying this transfer, or use the Local Only launcher."
            )

        name = run_git(plan.root, ["config", "--get", "user.name"], check=False).stdout.strip()
        email = run_git(plan.root, ["config", "--get", "user.email"], check=False).stdout.strip()
        if not name or not email:
            raise TransferError(f"Git preflight failed for {plan.root.name}: git user.name/user.email are not configured")

        counts = run_git(plan.root, ["rev-list", "--left-right", "--count", f"HEAD...{plan.upstream}"]).stdout.strip().split()
        if len(counts) != 2:
            raise TransferError(f"Git preflight failed for {plan.root.name}: could not compare HEAD to {plan.upstream}")
        ahead, behind = int(counts[0]), int(counts[1])
        if ahead or behind:
            raise TransferError(
                f"Git preflight failed for {plan.root.name}: local branch and {plan.upstream} are not synchronized "
                f"(ahead {ahead}, behind {behind}). Sync first, then apply the transfer."
            )

        dry = run_git(plan.root, ["push", "--dry-run"], check=False)
        if dry.returncode != 0:
            detail = (dry.stderr or dry.stdout).strip()
            raise TransferError(f"Git preflight failed for {plan.root.name}: push check failed: {detail}")


def commit_transfer(repo_plans: List[RepoPlan], package_id: str) -> List[str]:
    messages: List[str] = []
    for plan in repo_plans:
        run_git(plan.root, ["add", "-A", "--", *plan.paths])

        staged_all = run_git(plan.root, ["diff", "--cached", "--name-only"]).stdout.splitlines()
        unexpected = sorted(set(staged_all) - set(plan.paths))
        if unexpected:
            raise TransferError(
                f"Refusing to commit unexpected staged paths in {plan.root.name}: {', '.join(unexpected)}"
            )

        staged = [p for p in staged_all if p in plan.paths]
        if not staged:
            messages.append(f"NO GIT CHANGE: {plan.root.name} (payload already matched repository content)")
            continue

        message = f"Curriculum transfer: {package_id}"
        run_git(plan.root, ["commit", "-m", message, "--", *plan.paths])
        plan.commit_sha = run_git(plan.root, ["rev-parse", "HEAD"]).stdout.strip()
        messages.append(f"COMMITTED: {plan.root.name} {plan.commit_sha[:12]}")
    return messages


def push_transfer(repo_plans: List[RepoPlan]) -> List[str]:
    messages: List[str] = []
    failures: List[str] = []
    for plan in repo_plans:
        if not plan.commit_sha:
            continue
        proc = run_git(plan.root, ["push"], check=False)
        if proc.returncode == 0:
            plan.pushed = True
            messages.append(f"PUSHED: {plan.root.name}/{plan.branch}")
        else:
            detail = (proc.stderr or proc.stdout).strip()
            failures.append(f"{plan.root.name}: {detail}")
    if failures:
        pending = [p.root.name for p in repo_plans if p.commit_sha and not p.pushed]
        raise PushError("One or more Git pushes failed: " + " | ".join(failures), pending)
    return messages


def rollback_unpublished(
    planned: List[PlannedAction],
    repo_plans: List[RepoPlan],
    backup_root: Path,
    github_root: Path,
) -> None:
    repo_by_path: Dict[Path, RepoPlan] = {}
    for plan in repo_plans:
        for item in planned:
            try:
                item.destination.resolve(strict=False).relative_to(plan.root.resolve())
                repo_by_path[item.destination] = plan
            except ValueError:
                pass

    errors: List[str] = []
    for plan in repo_plans:
        try:
            run_git(plan.root, ["reset", "--hard", plan.before_sha])
            created = [repo_relative(plan.root, i.destination) for i in planned if i.action == "create" and repo_by_path.get(i.destination) == plan]
            if created:
                run_git(plan.root, ["clean", "-fd", "--", *created])
        except Exception as exc:
            errors.append(f"reset {plan.root}: {exc}")

    for item in reversed(planned):
        if item.destination in repo_by_path:
            continue
        try:
            if item.action == "create":
                item.destination.unlink(missing_ok=True)
                remove_empty_parents(item.destination.parent, github_root)
            else:
                bpath = backup_path(backup_root, item.destination_rel)
                item.destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(bpath, item.destination)
        except Exception as exc:
            errors.append(f"restore {item.destination_rel}: {exc}")

    if errors:
        raise TransferError("Automatic rollback had errors: " + "; ".join(errors))


def log_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def write_transaction(
    transfer_root: Path,
    package_id: str,
    package_name: str,
    backup_root: Path,
    repo_plans: List[RepoPlan],
    local_only_paths: List[str],
    status: str,
    note: Optional[str] = None,
) -> Path:
    stamp = time.strftime("%Y%m%d-%H%M%S")
    safe_id = "".join(c if c.isalnum() or c in "-_." else "_" for c in package_id)[:120]
    record = {
        "schema_version": 1,
        "package_id": package_id,
        "package_name": package_name,
        "status": status,
        "finished_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "backup_root": str(backup_root),
        "local_only_paths": local_only_paths,
        "repositories": [
            {
                "repo": str(p.root),
                "branch": p.branch,
                "upstream": p.upstream,
                "before_sha": p.before_sha,
                "commit_sha": p.commit_sha,
                "pushed": p.pushed,
                "paths": p.paths,
            }
            for p in repo_plans
        ],
    }
    if note:
        record["note"] = note
    out = transfer_root / "_transactions" / f"{stamp}_{safe_id}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
    return out


def process_package(
    package: Path,
    transfer_root: Path,
    github_root: Path,
    approved_roots: Dict[str, Optional[Path]],
    local_only_mode: bool,
) -> Tuple[str, str]:
    lines: List[str] = [f"Package: {package}", f"Started: {time.strftime('%Y-%m-%d %H:%M:%S')}"]
    backup_root: Optional[Path] = None
    repo_plans: List[RepoPlan] = []
    local_only_paths: List[str] = []
    package_id = package.stem
    planned: List[PlannedAction] = []

    if not local_only_mode:
        return "failure", "Automatic Git commit/push is disabled. Run Local Only."

    try:
        with zipfile.ZipFile(package, "r") as zf:
            bad = zf.testzip()
            if bad:
                raise TransferError(f"ZIP integrity failure at member: {bad}")
            manifest = read_manifest(zf)
            if manifest is None:
                return "ignored", "No TRANSFER_MANIFEST.json"
            package_id, planned = plan_package(package, zf, manifest, github_root, approved_roots, local_only_mode)
            lines.append(f"Package id: {package_id}")
            lines.append(f"Validated actions: {len(planned)}")
            for record in manifest.get("planner_registration_pending", []):
                lines.append("PLANNER REGISTRATION PENDING (not yet in dropdown): " + record["root"] + "/" + record["path"] + " — " + record["reason"])

            if not local_only_mode:
                repo_plans, local_only_paths = build_repo_plans(planned, github_root)
                preflight_git(repo_plans)
                for plan in repo_plans:
                    lines.append(f"Git preflight OK: {plan.root.name} ({plan.branch} -> {plan.upstream})")
                for path in local_only_paths:
                    lines.append(f"Local-only destination: {path}")

            messages, backup_root = apply_package(package, zf, package_id, planned, transfer_root, github_root)
            lines.extend(messages)
            lines.append(f"Backup root: {backup_root}")
            verify_applied(zf, planned)
            lines.append("Post-apply verification: PASS")
            # After a successful local Four-Week bank replacement, regenerate
            # student-safe pools and exact graph assets into the public local
            # algebra worktree. Never commit, push, or upload.
            relevant = any(
                x.destination_rel in (
                    'Algebra1_FourWeek_Tool/banks/data/ALG1_CH03_FAMILY_SETS_V2.json',
                    'Algebra1_FourWeek_Tool/banks/data/ALG1_CH4A_FAMILY_SETS_V1.json',
                    'Algebra1_FourWeek_Tool/banks/data/ALG1_CH5A_FAMILY_SETS_V1.json',
                    'algebra/student_practice_builder/publish_from_fourweek.py',
                )
                for x in planned
            )
            if relevant:
                publisher = github_root / 'algebra' / 'student_practice_builder' / 'publish_from_fourweek.py'
                if publisher.is_file():
                    import subprocess
                    run = subprocess.run(
                        [sys.executable, str(publisher), '--workspace', str(github_root)],
                        capture_output=True, text=True, timeout=180, check=False,
                    )
                    if run.returncode:
                        lines.append('STUDENT PRACTICE PUBLISH WARNING: ' +
                                     (run.stderr or run.stdout).strip()[-800:])
                    else:
                        lines.append('STUDENT PRACTICE LOCAL EXPORT: VERIFIED; ' +
                                     'teacher still commits/pushes algebra using GitHub Desktop')
                else:
                    lines.append('STUDENT PRACTICE PUBLISH WARNING: publisher is not installed')

            if local_only_mode:
                lines.append("Git mode: LOCAL ONLY. No Git actions were run.")
            else:
                commit_messages = commit_transfer(repo_plans, package_id)
                lines.extend(commit_messages)
                push_messages = push_transfer(repo_plans)
                lines.extend(push_messages)
                if repo_plans:
                    lines.append("Git publish: SUCCESS")
                else:
                    lines.append("Git publish: not applicable; no Git-backed destinations were changed.")

        dest = unique_destination(transfer_root / "_processed", package.name)
        shutil.move(str(package), str(dest))
        lines.append(f"Moved package to: {dest}")
        lines.append(f"Finished: {time.strftime('%Y-%m-%d %H:%M:%S')}")
        if backup_root is not None:
            tx = write_transaction(
                transfer_root,
                package_id,
                package.name,
                backup_root,
                repo_plans,
                local_only_paths,
                "local_only" if local_only_mode else "published",
            )
            lines.append(f"Transaction record: {tx}")
        log_name = f"{time.strftime('%Y%m%d-%H%M%S')}_{package.stem}.log"
        log_text(transfer_root / "_logs" / log_name, "\n".join(lines) + "\n")
        return "success", "\n".join(lines[3:])

    except PushError as exc:
        lines.append(f"ERROR: {exc}")
        lines.append("Files were applied and committed locally, but one or more pushes did not finish.")
        lines.append("Do not re-apply this transfer. Retry the pending push from GitHub Desktop or the repository command line.")
        if backup_root is not None:
            tx = write_transaction(
                transfer_root,
                package_id,
                package.name,
                backup_root,
                repo_plans,
                local_only_paths,
                "push_failed",
                note=str(exc),
            )
            lines.append(f"Transaction record: {tx}")
        try:
            dest = unique_destination(transfer_root / "_processed", package.name)
            shutil.move(str(package), str(dest))
            lines.append(f"Moved package to: {dest}")
        except Exception as move_exc:
            lines.append(f"Could not move package after push failure: {move_exc}")
        log_name = f"{time.strftime('%Y%m%d-%H%M%S')}_{package.stem}_PUSH_FAILED.log"
        log_text(transfer_root / "_logs" / log_name, "\n".join(lines) + "\n")
        return "failure", "\n".join(lines[2:])

    except Exception as exc:
        lines.append(f"ERROR: {exc}")
        # If files were already applied but nothing was pushed, restore the exact pre-transfer state.
        if backup_root is not None and not any(p.pushed for p in repo_plans):
            try:
                if local_only_mode:
                    # Local-only mode already has apply-time rollback; post-apply failures are verification-only.
                    for item in reversed(planned):
                        if item.action == "create":
                            item.destination.unlink(missing_ok=True)
                            safe_stop = safe_apply_stop(item.destination_rel, github_root)
                            remove_empty_parents(item.destination.parent, safe_stop)
                        else:
                            bpath = backup_path(backup_root, item.destination_rel)
                            item.destination.parent.mkdir(parents=True, exist_ok=True)
                            shutil.copy2(bpath, item.destination)
                else:
                    rollback_unpublished(planned, repo_plans, backup_root, github_root)
                lines.append("Automatic rollback: SUCCESS")
            except Exception as rollback_exc:
                lines.append(f"Automatic rollback: FAILED: {rollback_exc}")
        lines.append(traceback.format_exc())
        try:
            dest = unique_destination(transfer_root / "_failed", package.name)
            shutil.move(str(package), str(dest))
            lines.append(f"Moved package to: {dest}")
        except Exception as move_exc:
            lines.append(f"Could not move failed package: {move_exc}")
        log_name = f"{time.strftime('%Y%m%d-%H%M%S')}_{package.stem}_FAILED.log"
        log_text(transfer_root / "_logs" / log_name, "\n".join(lines) + "\n")
        return "failure", str(exc)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--transfer-root", type=Path, required=True)
    parser.add_argument("--github-root", type=Path, required=True)
    parser.add_argument(
        "--local-only",
        action="store_true",
        help="Apply transfers without Git commit/push. Intended for deliberate local testing or offline work.",
    )
    args = parser.parse_args()
    # User policy: Curriculum Transfers NEVER perform Git operations. The
    # historical full-publish path remains unused only for old log formats;
    # all invocations are hard-forced into local-only mode here.
    args.local_only = True

    transfer_root = args.transfer_root.expanduser().resolve()
    github_root = args.github_root.expanduser().resolve()

    for name in ("downloads", "_processed", "_failed", "_backups", "_logs", "_transactions"):
        (transfer_root / name).mkdir(parents=True, exist_ok=True)

    approved_roots = load_roots(transfer_root / "approved_roots.json", github_root)
    packages = collect_zip_files([transfer_root / "downloads"])
    recognized = 0
    succeeded = 0
    failed = 0

    if not packages:
        print("No ZIP packages found.")
        return 0

    for package in packages:
        try:
            with zipfile.ZipFile(package, "r") as zf:
                if MANIFEST_NAME not in zf.namelist():
                    continue
        except zipfile.BadZipFile:
            status, detail = process_package(
                package, transfer_root, github_root, approved_roots, args.local_only
            )
            recognized += 1
            failed += int(status == "failure")
            print(f"\nFAILED: {package.name}\n{detail}")
            continue

        recognized += 1
        status, detail = process_package(
            package, transfer_root, github_root, approved_roots, args.local_only
        )
        if status == "success":
            succeeded += 1
            print(f"\nAPPLIED: {package.name}")
            if detail:
                print(detail)
        elif status == "failure":
            failed += 1
            print(f"\nFAILED: {package.name}\n{detail}")

    if recognized == 0:
        print("No Curriculum Transfer packages found.")
        return 0

    print(f"\nFinished: {succeeded} applied, {failed} failed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
