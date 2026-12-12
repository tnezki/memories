#!/usr/bin/env python3
"""Initialize private MAPS student folders from the local authoritative roster.

No student rows are bundled with the transfer. This program accesses the local
roster and the LOCAL Google Drive for Desktop sync folder only; it does not
access Google Drive APIs, GitHub, or change any sharing permissions.
"""
from __future__ import annotations

import argparse
import csv
import re
import sys
from pathlib import Path
from typing import List, Tuple

ROSTER_RELATIVE = Path("Algebra1_FourWeek_Contact") / "Rosters" / "current_algebra1_fourweek_roster.csv"
DESTINATION_PARTS = ("My Drive", "~Curriculum", "__MAPS_Student_Pages")
REQUIRED_FIELDS = {"student_id", "official_first_name", "official_last_name", "active"}
ACTIVE_VALUES = {"true", "yes", "y", "1", "active"}


class FolderSetupError(Exception):
    pass


def find_workspace_root() -> Path:
    # This file is installed at <workspace>/memories/Tools/maps_student_pages/...
    source = Path(__file__).resolve()
    for root in source.parents:
        if (root / ROSTER_RELATIVE).is_file():
            return root
    raise FolderSetupError(
        "Cannot find the local roster at <GitHub workspace>/" + str(ROSTER_RELATIVE) +
        ". Verify the local GitHub workspace and synced roster."
    )


def find_sync_target() -> Path:
    home = Path.home()
    roots = list((home / "Library" / "CloudStorage").glob("GoogleDrive-*"))
    roots.extend([
        home / "Google Drive", home / "GoogleDrive", Path("/Volumes/GoogleDrive"),
        Path("/Volumes/Google Drive"),
    ])
    candidates: List[Path] = []
    for root in roots:
        for base in (root / "My Drive", root):
            target = base / "~Curriculum" / "__MAPS_Student_Pages"
            if target.is_dir():
                candidates.append(target)
    unique = {str(path.resolve()): path for path in candidates}
    if not unique:
        raise FolderSetupError(
            "The synced My Drive/~Curriculum/__MAPS_Student_Pages folder was not found. "
            "Open Google Drive for desktop and confirm the folder is synced first."
        )
    if len(unique) != 1:
        raise FolderSetupError(
            "Multiple synced MAPS Student Pages folders were found. "
            "Run with --target-folder to select the correct Google Drive account."
        )
    return next(iter(unique.values()))


def validate_target(target: Path) -> None:
    if not target.is_dir():
        raise FolderSetupError("The target folder is absent; refusing to create an alternate location.")
    parts = (target.parent.parent.name, target.parent.name, target.name)
    if parts != DESTINATION_PARTS:
        raise FolderSetupError(
            "Wrong destination. Expected an existing My Drive/~Curriculum/"
            "__MAPS_Student_Pages folder."
        )


def safe_part(value: str, label: str) -> str:
    value = re.sub(r"\s+", "_", (value or "").strip())
    if (not value or value in {".", ".."} or
            any(ch in value for ch in "/\\:\r\n\t\x00") or
            any(ord(ch) < 32 for ch in value)):
        raise FolderSetupError("A roster entry has an invalid " + label + ".")
    return value


def load_names(roster: Path) -> List[str]:
    if not roster.is_file():
        raise FolderSetupError("Local roster file not found: " + str(roster))
    with roster.open("r", encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        if not reader.fieldnames or not REQUIRED_FIELDS.issubset(set(reader.fieldnames)):
            raise FolderSetupError("Roster does not contain the required official name, ID and active columns.")
        names = []
        for row in reader:
            if (row.get("active") or "").strip().lower() not in ACTIVE_VALUES:
                continue
            last = safe_part(row.get("official_last_name", ""), "official last name")
            first = safe_part(row.get("official_first_name", ""), "official first name")
            sid = safe_part(row.get("student_id", ""), "student ID")
            if not re.fullmatch(r"[A-Za-z0-9_-]+", sid):
                raise FolderSetupError("Roster contains an invalid student ID.")
            names.append(last + "_" + first + "_" + sid)
    if not names:
        raise FolderSetupError("No active students in the roster; refusing to create folders.")
    if len(names) != len(set(name.casefold() for name in names)):
        raise FolderSetupError("Duplicate student folder names in the active roster.")
    return names


def plan(target: Path, names: List[str], min_existing: int = 0) -> Tuple[List[str], int]:
    validate_target(target)
    existing = {}
    for child in target.iterdir():
        key = child.name.casefold()
        if key in existing:
            raise FolderSetupError("Destination contains case-insensitive duplicate names.")
        existing[key] = child
    already = 0
    missing = []
    for name in names:
        child = existing.get(name.casefold())
        if child is None:
            missing.append(name)
        elif not child.is_dir():
            raise FolderSetupError("A student folder name is occupied by a non-folder file.")
        else:
            already += 1
    if already < min_existing:
        raise FolderSetupError(
            "Expected at least " + str(min_existing) + " already-synced student folders, but found " +
            str(already) + ". Two folders were created via Drive before switching to the transfer "
            "workflow. Let Google Drive for desktop finish syncing before running this command, "
            "so duplicate remote folders are not created."
        )
    return missing, already


def create_missing(target: Path, missing: List[str]) -> Tuple[int, int]:
    made = 0
    existed_during_run = 0
    for name in missing:
        try:
            (target / name).mkdir()
            made += 1
        except FileExistsError:
            if not (target / name).is_dir():
                raise FolderSetupError("An existing file conflicts with a student folder.")
            existed_during_run += 1
    return made, existed_during_run


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workspace-root", type=Path, help="Override workspace for troubleshooting")
    parser.add_argument("--target-folder", type=Path, help="Override local Drive sync target")
    parser.add_argument("--apply", action="store_true", help="Create the missing folders")
    parser.add_argument("--yes", action="store_true", help="Skip the interactive confirmation")
    parser.add_argument("--min-existing", type=int, default=2,
                        help="Minimum already-synced folders (default 2 due to prior Drive creation)")
    args = parser.parse_args(argv)
    try:
        if args.min_existing < 0:
            raise FolderSetupError("--min-existing cannot be negative")
        root = args.workspace_root if args.workspace_root else find_workspace_root()
        roster = root / ROSTER_RELATIVE
        target = args.target_folder if args.target_folder else find_sync_target()
        names = load_names(roster)
        missing, already = plan(target, names, args.min_existing)
        print("MAPS student folder setup - local Google Drive sync")
        print("Roster:", roster)
        print("Destination:", target)
        print("Active students:", len(names))
        print("Folders already present:", already)
        print("Folders to create:", len(missing))
        print("No roster data is contained in the transfer package.")
        print("No permissions or existing files will be changed.")
        if not args.apply:
            print("PREVIEW ONLY. Use --apply (or the .command launcher) to create folders.")
            return 0
        if not missing:
            print("SUCCESS - all active students already have folders.")
            return 0
        if not args.yes:
            response = input("Type CREATE to create only the missing student folders: ")
            if response.strip() != "CREATE":
                print("Cancelled. No folders created.")
                return 1
        made, raced = create_missing(target, missing)
        print("SUCCESS - created:", made, "already created during run:", raced)
        return 0
    except (FolderSetupError, OSError, UnicodeError, csv.Error) as exc:
        print("ERROR:", str(exc), file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
