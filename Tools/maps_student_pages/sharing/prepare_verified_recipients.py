#!/usr/bin/env python3
"""Build a PRIVATE MAPS folder-sharing manifest from CPM Tools verified email contacts.

No roster, contact, or permission manifest is bundled in the distribution ZIP.
All source records are loaded on the teacher's Mac at run time.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import importlib
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tempfile
from datetime import datetime, timezone

ROSTER_REL = Path('Algebra1_FourWeek_Contact/Rosters/current_algebra1_fourweek_roster.csv')
CPM_APP_REL = Path('CPM_Tools/app')
TARGET_NAME = '__MAPS_Student_Pages'
DATA_NAME = '__MAPS_Student_Data'
MANIFEST_NAME = 'maps_student_folder_viewers.json'
ACTIVE = {'true', 'yes', '1', 'y', 'active'}
EMAIL_RE = re.compile(r'^[^\s@,;|<>]+@[^\s@,;|<>]+\.[^\s@,;|<>]+$')

class SafetyError(Exception):
    pass

def workspace_root() -> Path:
    for root in Path(__file__).resolve().parents:
        if (root / ROSTER_REL).is_file() and (root / CPM_APP_REL / 'portfolio_contacts.py').is_file():
            return root
    raise SafetyError('Could not locate the existing GitHub workspace roster and CPM Tools code.')

def local_pages() -> Path:
    home = Path.home()
    roots = list((home / 'Library/CloudStorage').glob('GoogleDrive-*'))
    roots.extend([home/'Google Drive', home/'GoogleDrive', Path('/Volumes/Google Drive'), Path('/Volumes/GoogleDrive')])
    matches = {}
    for root in roots:
        for base in (root / 'My Drive', root):
            target = base / '~Curriculum' / TARGET_NAME
            if target.is_dir():
                matches[str(target.resolve())] = target
    if len(matches) != 1:
        raise SafetyError('Expected exactly one synced My Drive/~Curriculum/__MAPS_Student_Pages folder. Found '+str(len(matches))+'.')
    return next(iter(matches.values()))

def validate_destination(pages: Path) -> Path:
    if pages.is_symlink() or not pages.is_dir():
        raise SafetyError('Student Pages destination is not an ordinary existing folder.')
    if (pages.parent.parent.name, pages.parent.name, pages.name) != ('My Drive', '~Curriculum', TARGET_NAME):
        raise SafetyError('Destination must be My Drive/~Curriculum/__MAPS_Student_Pages.')
    data = pages.parent / DATA_NAME
    if not data.is_dir() or data.is_symlink():
        raise SafetyError('Existing private sibling __MAPS_Student_Data is required; no alternate location is created.')
    return data

def safe_segment(text: str) -> str:
    value = re.sub(r'\s+', '_', (text or '').strip())
    if (not value or value in ('.', '..') or any(ch in value for ch in '/\\:\r\n\t\x00') or
        any(ord(ch) < 32 for ch in value)):
        raise SafetyError('Invalid student name/ID in authoritative roster.')
    return value

def norm_name(value: str) -> str:
    s = str(value or '').strip()
    if ',' in s:
        a, b = s.split(',', 1)
        s = b.strip() + ' ' + a.strip()
    return re.sub(r'[^a-z0-9]', '', s.lower())

def load_roster(path: Path) -> list[dict]:
    with path.open('r', encoding='utf-8-sig', newline='') as f:
        reader = csv.DictReader(f)
        required = {'student_id', 'official_first_name', 'official_last_name', 'active'}
        if not reader.fieldnames or not required.issubset(set(reader.fieldnames)):
            raise SafetyError('Current FourWeek roster is missing required columns.')
        students = []
        used = set()
        for item in reader:
            if str(item.get('active','')).strip().lower() not in ACTIVE:
                continue
            sid = safe_segment(item['student_id'])
            if not re.fullmatch(r'[A-Za-z0-9_-]+', sid):
                raise SafetyError('Invalid student ID on current roster.')
            fn = safe_segment(item['official_first_name'])
            ln = safe_segment(item['official_last_name'])
            folder = ln+'_'+fn+'_'+sid
            if sid.casefold() in used:
                raise SafetyError('Current roster contains duplicate student IDs.')
            used.add(sid.casefold())
            students.append({'student_id':sid,'student_name':item['official_first_name'].strip()+' '+item['official_last_name'].strip(), 'folder_name':folder})
    if not students:
        raise SafetyError('Current FourWeek roster has no active students.')
    return students

def verified_contacts(app: Path):
    sys.path.insert(0, str(app))
    PC = importlib.import_module('portfolio_contacts')
    # This is the existing email tool's verified-contact source, not an old CSV copy.
    return PC.roster_index(), PC.contacts_for_students(), PC.storage_path()

def unique_emails(row: dict, columns: tuple[str, ...]) -> list[str]:
    values = []
    used = set()
    for name in columns:
        raw = str(row.get(name) or '').strip().lower()
        if not raw:
            continue
        if len(raw) > 254 or not EMAIL_RE.fullmatch(raw):
            raise SafetyError('Verified contact source contains an invalid email field. Stop and correct it inside CPM Tools.')
        if raw not in used:
            values.append(raw)
            used.add(raw)
    return values

def build_manifest(roster: list[dict], portfolio_roster: dict, contacts: dict, source_digest: str) -> tuple[dict,dict]:
    entries = []
    stats = {'ready':0,'missing_verified_contact':0,'identity_mismatch':0,'missing_student_email':0,
             'student_viewers':0,'guardian_viewers':0,'support_viewers':0}
    for student in roster:
        sid = student['student_id']
        base = {'student_id':sid,'student_name':student['student_name'],'folder_name':student['folder_name'],
                'status':'','student_email':'','guardian_emails':[],'support_emails':[]}
        p = portfolio_roster.get(sid)
        c = contacts.get(sid)
        if not p or not c or not c.get('roster_verified') or not p.get('active'):
            base['status']='missing_verified_contact';stats['missing_verified_contact']+=1
        elif norm_name(p.get('name')) != norm_name(student['student_name']) or (c.get('student_name') and norm_name(c['student_name'])!=norm_name(student['student_name'])):
            base['status']='identity_mismatch';stats['identity_mismatch']+=1
        else:
            se = unique_emails(c, ('student_email',))
            ge = unique_emails(c, ('parent_email','parent_email_2','parent_email_3'))
            spe = unique_emails(c, ('sped_teacher_email','sped_teacher_email_2'))
            all_e = se + ge + spe
            if len(all_e) != len(set(all_e)):
                raise SafetyError('The same email appears in multiple roles for one student. Correct in CPM Tools.')
            if not se:
                base['status']='missing_student_email';stats['missing_student_email']+=1
            else:
                base.update({'status':'ready','student_email':se[0], 'guardian_emails':ge,'support_emails':spe})
                stats['ready']+=1
                stats['student_viewers']+=1
                stats['guardian_viewers']+=len(ge)
                stats['support_viewers']+=len(spe)
        entries.append(base)
    manifest = {'schema':'maps-student-folder-viewers/1','destination':'__MAPS_Student_Pages',
                'source':'CPM_Tools/app/portfolio_contacts.py::contacts_for_students',
                'verified_contact_file_sha256':source_digest,
                'prepared_utc':datetime.now(timezone.utc).isoformat(),
                'entries':entries}
    return manifest,stats

def verify_existing(pages: Path, students: list[dict]) -> None:
    names={r['folder_name'].casefold() for r in students}
    seen=set()
    for student in students:
        p=pages / student['folder_name']
        if not p.is_dir() or p.is_symlink():
            raise SafetyError('At least one active student folder is missing or is a symlink. Finish folder sync before preparing permissions.')
        if p.name.casefold() in seen:
            raise SafetyError('Case-insensitive duplicate folder names.')
        seen.add(p.name.casefold())
    if len(seen)!=len(names):
        raise SafetyError('Duplicated roster folder names.')

def write_manifest(data: Path, content: str) -> str:
    out = data / MANIFEST_NAME
    if out.is_symlink():
        raise SafetyError('Refusing to replace a symbolic link at private manifest path.')
    if out.exists():
        bakdir=data/'_permission_manifest_backups'
        bakdir.mkdir(exist_ok=True)
        stamp=datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S_%f')
        shutil.copy2(out,bakdir/(MANIFEST_NAME+'.'+stamp+'.bak'))
    fd, temp=tempfile.mkstemp(prefix='.maps_share_',suffix='.tmp',dir=str(data))
    try:
        os.chmod(temp,0o600)
        with os.fdopen(fd,'w',encoding='utf-8') as f:
            f.write(content)
            f.flush()
            os.fsync(f.fileno())
        os.replace(temp,out)
    finally:
        if os.path.exists(temp): os.unlink(temp)
    return str(out)

def main(argv=None) -> int:
    a=argparse.ArgumentParser(description=__doc__)
    a.add_argument('--workspace-root',type=Path)
    a.add_argument('--target-folder',type=Path)
    a.add_argument('--prepare',action='store_true',help='Create private synced manifest after explicit approval')
    a.add_argument('--yes',action='store_true',help='Skip interactive PREPARE confirmation')
    args=a.parse_args(argv)
    try:
        root = (args.workspace_root or workspace_root()).resolve()
        pages = args.target_folder or local_pages()
        data = validate_destination(pages)
        rosterpath = root / ROSTER_REL
        if not rosterpath.is_file(): raise SafetyError('Current roster missing from expected workspace.')
        students=load_roster(rosterpath)
        verify_existing(pages,students)
        native_roster,contacts,contacts_path=verified_contacts(root / CPM_APP_REL)
        if not contacts_path.is_file():
            raise SafetyError('Private CPM Tools contact directory is missing. No permission manifest prepared.')
        src_hash=hashlib.sha256(contacts_path.read_bytes()).hexdigest()
        manifest,stats=build_manifest(students,native_roster,contacts,src_hash)
        print('MAPS student folder permission preparation (no sharing in this command)')
        print('Active student folders:',len(students))
        print('Verified-contact matches:',stats['ready'])
        print('Missing or unverified contacts:',stats['missing_verified_contact'])
        print('Identity mismatches:',stats['identity_mismatch'])
        print('Verified contacts missing student email:',stats['missing_student_email'])
        print('Eligible student / guardian / staff viewer grants:',stats['student_viewers'],stats['guardian_viewers'],stats['support_viewers'])
        print('Private manifest destination:',data / MANIFEST_NAME)
        print('No permissions will be changed; contact data is NOT stored in GitHub.')
        if not args.prepare:
            print('PREVIEW ONLY. Run the .command launcher to write the private, synced manifest.')
            return 0
        if not args.yes:
            response=input('Type PREPARE to place this verified list into private Google Drive data: ')
            if response.strip()!='PREPARE':
                print('Cancelled. No files changed.')
                return 1
        content=json.dumps(manifest,indent=2,ensure_ascii=False)+'\n'
        out=write_manifest(data,content)
        print('SUCCESS - private sharing manifest prepared; no permissions were granted.')
        print('Google Drive for Desktop must finish syncing before Apps Script preview.')
        return 0
    except (SafetyError,OSError,ImportError,ValueError,csv.Error) as e:
        print('ERROR:',str(e),file=sys.stderr)
        return 2

if __name__=='__main__':
    raise SystemExit(main())
