# MAPS Student Pages - local folder initializer

This tool is installed by the standard local-only Curriculum / GitHub Transfer helper. It contains **no student roster, names, grades or IDs**. It is a one-time folder initialization helper and can be rerun after a student is added.

1. Apply the transfer ZIP with the existing Curriculum Transfer app (no GitHub writes are made by this ZIP).
2. In the local GitHub workspace, open `memories/Tools/maps_student_pages/Initialize MAPS Student Folders.command`.
3. It finds the existing local roster at `Algebra1_FourWeek_Contact/Rosters/current_algebra1_fourweek_roster.csv` and the existing Google Drive for desktop path `My Drive/~Curriculum/__MAPS_Student_Pages`.
4. Check the counts and type `CREATE` to create missing folders. Existing folders are skipped. No sharing changes are made.

The naming format is `official_last_name_official_first_name_student_id`, preserving official capitalization. Internal spaces become underscores. Only active roster students are included.

**Important:** Two student folders were already created in Google Drive when the initial direct approach was interrupted. This tool requires at least two matching existing folders to be visible in the **local synced folder** before it will create any others, preventing duplicate remote folders due to sync lag. If it stops, allow Drive for desktop to finish syncing and rerun it. It never deletes or overwrites existing folders.

Troubleshooting preview (read-only):

```bash
python3 memories/Tools/maps_student_pages/initialize_student_folders.py
```

If the local Drive path cannot be discovered automatically, use `--target-folder '/full/path/to/My Drive/~Curriculum/__MAPS_Student_Pages'`. The destination must already exist, and the tool checks its folder structure. You may also provide `--workspace-root` if the GitHub workspace is in a nonstandard place.

No API calls, email, permissions, or student documents are created by this utility. This is not the future automatic M&E PDF/update workflow.
