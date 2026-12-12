# MAPS Student Pages - verified viewer sharing

**Code-only, local-only Curriculum Transfer.** No student names, IDs, parent emails, staff emails, grades or classroom records are included in this ZIP. No GitHub writes, Google Drive permission changes, or student emails are performed by installation or preparation.

## Why this uses the existing contacts

The installed `CPM_Tools/app/portfolio_current_delivery.py` builds your outgoing family email from `portfolio_contacts.contacts_for_students()`. That function returns contacts that match the *active private Portfolio roster*; it carries `student_email`, up to three `parent_email` fields, and up to two `sped_teacher_email` fields. **This package uses the same verified source**, not the older legacy contact CSV. Existing recipients are not manually reverified one by one.

The separate current Four-Week roster is cross-checked by **student ID and exact normalized official name** before a folder can be shared. If the private Portfolio roster and Four-Week roster differ, a student is **skipped and reported** rather than guessed. A missing support-staff email is not invented, and a student with no validated email is not shared.

## Install and prepare (no sharing yet)

1. Apply the single ZIP with your usual **Curriculum Transfer** app. The files are installed under `memories/Tools/maps_student_pages/sharing/`. The earlier student-folder initializer remains unchanged.
2. Open `Prepare MAPS Student Viewing Permissions.command` in that folder. It reads the existing local Four-Week roster and private CPM Tools contacts, verifies that student folders exist at `Google Drive/My Drive/~Curriculum/__MAPS_Student_Pages`, and shows the counts for **verified matches, missing contacts, identity mismatches, and recipients by role**.
3. Type `PREPARE` only after reviewing the counts. This writes `maps_student_folder_viewers.json` to the existing private synced folder `Google Drive/My Drive/~Curriculum/__MAPS_Student_Data`. No recipient data goes into a repository, and existing private manifests are backed up in that same private area. Wait for Drive for desktop to sync the file before running Google Apps Script.

Optional **read-only** local dry run: `python3 memories/Tools/maps_student_pages/sharing/prepare_verified_recipients.py`.

## One-time Google Apps Script setup (or authorization repair)

1. Open the existing standalone **MAPS Student Folder Viewers** project in the school Google account that owns the Drive folders. **Do not create a second project** if the first preview already worked. Keep the existing email sender project unchanged.
2. Replace the project's existing `Code.gs` contents with the **entire updated** local `MAPS_Student_Viewers.gs` file from this transfer, then save. This adds an authorization-only check and stops repeated attempts if Drive consent is missing. Do not change the existing `MAPS_SHARE_APPROVAL` Script Property.
3. In **Project Settings** (gear icon), enable **Show "appsscript.json" manifest file in editor**. Return to **Editor**, open `appsscript.json`, and add an `oauthScopes` entry, **preserving the other existing JSON fields and values**:

   ```json
   "oauthScopes": [
     "https://www.googleapis.com/auth/drive",
     "https://www.googleapis.com/auth/userinfo.email"
   ]
   ```

   If `oauthScopes` already exists, include both of these scopes in its array, retaining any other scopes actually required by other features in the same project. **Full Drive scope is necessary for `Folder.addViewer`; Drive read-only scope is insufficient.** This standalone tool only uses Drive and user identity OAuth scopes.
4. Save the script project. In **Editor**, select `mapsAuthorizeDriveSharing`, then click **Run**. Complete the Google authorization consent flow, including Drive access. This function **does not share anything**. If no authorization prompt appears, ensure the `oauthScopes` change was saved, then refresh the editor and retry.
5. Select `mapsPreviewStudentViewers` and **Run**. Verify `blockers: []`, `pendingViewerGrants`, and the digest. The digest is stable for unchanged contacts/folder identities, so you need not re-PREPARE if the manifest is unchanged. If the digest changed, update the `MAPS_SHARE_APPROVAL` property to `SHARE:<new digest>` after review.
6. When the preview is clean and you are ready to grant access, select `mapsApplyStudentViewers` and **Run**. This grants **viewer-only** access to individual student folders, at most 30 per run. Then rerun preview and apply in batches until `pendingViewerGrants = 0`. Run apply once more with zero pending to clear approval. The script does not share the class parent folder or `__MAPS_Student_Data`.

**For the 2026-12-12 authorization error:** the initial application returned `appliedViewerGrants: 0`, and all 30 attempts failed with `Required permissions: https://www.googleapis.com/auth/drive`. **No family access was granted by that run.** The repair above targets the script project's missing OAuth authorization. Do **not** re-run Apply without first successfully running the authorization-only function and rechecking preview. School Workspace policy may still prohibit some external guardians even after authorization; the script reports such failures without making folders public.

**Important:** Google Drive can send individual sharing notifications when viewer grants are made. This is separate from your weekly email workflow.

## Permission lifecycle and safety

- One matching student ID maps to one exact `lastname_firstname_id` folder. Inactive students and students without verified contact matches are not shared.
- Current recipients are taken from the working email tool, but **folder access is continuing access**, so the first sharing requires the preview and approval token above.
- Viewer access is inherited by future portfolio PDFs and annotated assessments inside the student's folder. It does not make the parent or private data folder visible.
- Already-added viewers are skipped, so the script is safe to rerun. It cannot change a viewer into an editor.
- **No automatic revocation.** If a guardian or support-staff assignment changes, update CPM Tools contacts, rerun the local PREPARE command, and preview. The Google script will flag unexpected old viewers and block new sharing until you manually review/remove those old permissions in Google Drive. It does not silently retain unreviewed access as a clean result.
- Keep the private manifest in the owner-only `__MAPS_Student_Data`. Never move it into GitHub, a student folder, or a public/shared folder.
- No student disability, IEP, accommodations or diagnoses are stored in the manifest. Only existing verified special education/support teacher email relationships are used.

## Diagnostics

If the local command reports missing verified contacts, they may be on the new Four-Week roster but not yet on the **active native CPM Tools Portfolio roster**, or lack a saved contact. Correct that using **Portfolio > Contacts & Roster** in CPM Tools and rerun the local preview. Do not make up missing emails. Old legacy CSV exports are not substituted.

If Apps Script reports `Private viewer manifest not found`, allow Google Drive desktop sync to complete. If it reports `broad link/domain access`, `unexpected editor`, `viewer not in current verified recipients`, or `folder count differs`, resolve the specific access issue and rerun preview before applying.

No developer claims the Apps Script has already run in your school Google account. Automated tests in this ZIP use synthetic email addresses and mocked Google Drive services only.
