#!/usr/bin/env python3
"""No real student data; run with python3 -m unittest discover."""
import csv
import importlib.util
import io
import tempfile
import unittest
from pathlib import Path
from contextlib import redirect_stdout

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("initialize_student_folders", HERE / "initialize_student_folders.py")
program = importlib.util.module_from_spec(spec)
spec.loader.exec_module(program)


class TestFolderSetup(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name) / "GitHub"
        self.roster = self.root / program.ROSTER_RELATIVE
        self.roster.parent.mkdir(parents=True)
        self.target = Path(self.tmp.name) / "My Drive" / "~Curriculum" / "__MAPS_Student_Pages"
        self.target.mkdir(parents=True)
        with self.roster.open("w", encoding="utf-8", newline="") as f:
            w = csv.writer(f)
            w.writerow(["student_id", "official_first_name", "official_last_name", "active"])
            w.writerow(["111111", "Alice", "Example", "true"])
            w.writerow(["222222", "Ben", "Demo", "true"])
            w.writerow(["333333", "Other", "Inactive", "false"])

    def test_skip_existing_and_create_only_missing(self):
        (self.target / "Example_Alice_111111").mkdir()
        names = program.load_names(self.roster)
        self.assertEqual(len(names), 2)
        missing, already = program.plan(self.target, names, min_existing=1)
        self.assertEqual(already, 1)
        self.assertEqual(missing, ["Demo_Ben_222222"])
        created, raced = program.create_missing(self.target, missing)
        self.assertEqual((created, raced), (1, 0))
        self.assertEqual(program.plan(self.target, names, min_existing=2), ([], 2))

    def test_unsynced_preexisting_folders_hard_stop(self):
        with self.assertRaises(program.FolderSetupError):
            program.plan(self.target, program.load_names(self.roster), min_existing=2)

    def test_dry_run_creates_nothing(self):
        (self.target / "Example_Alice_111111").mkdir()
        buf = io.StringIO()
        with redirect_stdout(buf):
            rc = program.main(["--workspace-root", str(self.root),
                               "--target-folder", str(self.target), "--min-existing", "1"])
        self.assertEqual(rc, 0)
        self.assertFalse((self.target / "Demo_Ben_222222").exists())
        self.assertIn("PREVIEW ONLY", buf.getvalue())

    def test_reject_name_collision_with_regular_file(self):
        (self.target / "Example_Alice_111111").write_text("not a folder", encoding="utf-8")
        with self.assertRaises(program.FolderSetupError):
            program.plan(self.target, program.load_names(self.roster))

    def test_reject_duplicate_active_rows(self):
        with self.roster.open("a", encoding="utf-8") as f:
            f.write("111111,Alice,Example,true\n")
        with self.assertRaises(program.FolderSetupError):
            program.load_names(self.roster)

    def test_apply_idempotent(self):
        (self.target / "Example_Alice_111111").mkdir()
        args = ["--workspace-root", str(self.root), "--target-folder", str(self.target),
                "--min-existing", "1", "--apply", "--yes"]
        with redirect_stdout(io.StringIO()):
            self.assertEqual(program.main(args), 0)
            self.assertEqual(program.main(args), 0)
        self.assertEqual(len(list(self.target.iterdir())), 2)


if __name__ == "__main__":
    unittest.main()
