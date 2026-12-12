import csv
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

SOURCE = Path(__file__).resolve().parents[1] / 'prepare_verified_recipients.py'
spec = importlib.util.spec_from_file_location('maps_prepare_test', str(SOURCE))
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class RecipientTests(unittest.TestCase):
    def setUp(self):
        self.roster = [
            {'student_id':'100001','student_name':'Ada Test','folder_name':'Test_Ada_100001'},
            {'student_id':'100002','student_name':'Ben Test','folder_name':'Test_Ben_100002'},
        ]
        self.native = {'100001':{'name':'Ada Test','active':True},
                       '100002':{'name':'Ben Test','active':True}}
        self.contacts = {'100001':{'student_name':'Ada Test','roster_verified':True,
                                  'student_email':'ada@example.org','parent_email':'parent@example.org',
                                  'sped_teacher_email':'support@example.org'}}

    def test_verified_only_and_missing_contact(self):
        manifest, stats = mod.build_manifest(self.roster,self.native,self.contacts,'a'*64)
        self.assertEqual(stats['ready'],1)
        self.assertEqual(stats['missing_verified_contact'],1)
        self.assertEqual(manifest['entries'][0]['status'],'ready')
        self.assertEqual(manifest['entries'][1]['guardian_emails'],[])
        self.assertEqual(stats['support_viewers'],1)

    def test_native_name_mismatch_blocks_row(self):
        self.native['100001']['name']='Some Other Student'
        _, stats=mod.build_manifest(self.roster,self.native,self.contacts,'a'*64)
        self.assertEqual(stats['identity_mismatch'],1)

    def test_bad_email_stops_everything(self):
        self.contacts['100001']['parent_email']='not-email'
        with self.assertRaises(mod.SafetyError):
            mod.build_manifest(self.roster,self.native,self.contacts,'a'*64)

    def test_duplicate_roles_stops_everything(self):
        self.contacts['100001']['sped_teacher_email']='parent@example.org'
        with self.assertRaises(mod.SafetyError):
            mod.build_manifest(self.roster,self.native,self.contacts,'a'*64)

    def test_private_manifest_and_backups(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)/'My Drive'/'~Curriculum'; root.mkdir(parents=True)
            pages=root/mod.TARGET_NAME; pages.mkdir()
            data=root/mod.DATA_NAME; data.mkdir()
            for st in self.roster:(pages/st['folder_name']).mkdir()
            self.assertEqual(mod.validate_destination(pages),data)
            mod.verify_existing(pages,self.roster)
            mod.write_manifest(data,'first')
            mod.write_manifest(data,'second')
            self.assertEqual((data/mod.MANIFEST_NAME).read_text(),'second')
            self.assertEqual(len(list((data/'_permission_manifest_backups').iterdir())),1)

    def test_missing_student_folder_stops(self):
        with tempfile.TemporaryDirectory() as d:
            pages=Path(d); (pages/'Test_Ada_100001').mkdir()
            with self.assertRaises(mod.SafetyError):
                mod.verify_existing(pages,self.roster)

    def test_roster_parses_only_active(self):
        with tempfile.TemporaryDirectory() as d:
            f=Path(d)/'r.csv'
            with f.open('w',newline='') as out:
                w=csv.DictWriter(out,fieldnames=['student_id','official_first_name','official_last_name','active']); w.writeheader()
                w.writerow(dict(student_id='100001',official_first_name='Ada',official_last_name='Test',active='true'))
                w.writerow(dict(student_id='100003',official_first_name='Eve',official_last_name='Test',active='false'))
            rows=mod.load_roster(f)
            self.assertEqual(len(rows),1)
            self.assertEqual(rows[0]['folder_name'],'Test_Ada_100001')

if __name__=='__main__':unittest.main()
