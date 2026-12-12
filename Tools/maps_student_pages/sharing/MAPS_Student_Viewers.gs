/**
 * MAPS student-folder permissions - standalone Google Apps Script.
 * Source: private local export of CPM Tools' verified email recipients.
 * No credentials, students, or recipient emails are embedded in this script.
 *
 * 1. Run mapsPreviewStudentViewers().
 * 2. Review its summary and the PRIVATE manifest in __MAPS_Student_Data.
 * 3. Add Script Property MAPS_SHARE_APPROVAL = SHARE:<preview digest>.
 * 4. Set the Apps Script manifest to request full Drive OAuth scope.
 * 5. Run mapsAuthorizeDriveSharing() and grant the requested Google consent.
 * 6. Run mapsApplyStudentViewers() until it reports no pending permissions.
 *
 * It grants VIEWER ONLY on individual folders; never on the parent folder.
 * It never revokes, changes access to 'anyone', or emails students itself.
 */
const MAPS_STUDENT_SHARE = Object.freeze({
  manifestName: 'maps_student_folder_viewers.json',
  approvalProperty: 'MAPS_SHARE_APPROVAL',
  batchLimit: 30,
  sharingScope: 'https://www.googleapis.com/auth/drive'
});

function mapsPreviewStudentViewers() {
  const plan = mapsBuildSharePlan_();
  const info = mapsShareSummary_(plan);
  Logger.log('PREVIEW ONLY; no permissions changed.');
  Logger.log(JSON.stringify(info, null, 2));
  Logger.log('To approve, set Script Property ' + MAPS_STUDENT_SHARE.approvalProperty +
      ' to SHARE:' + plan.digest + ' (keep this private).');
  return info;
}

/**
 * Authorization-only check: does not open, read, or share any student folder.
 * Run this once in the Apps Script editor after adding OAuth scopes to
 * appsscript.json. Google can request any missing consent in the editor.
 */
function mapsAuthorizeDriveSharing() {
  ScriptApp.requireScopes(ScriptApp.AuthMode.FULL, [
    MAPS_STUDENT_SHARE.sharingScope
  ]);
  Logger.log('Google Drive sharing authorization is available. No permissions changed.');
  return {authorized:true,sharingChanged:false};
}

function mapsApplyStudentViewers() {
  // Fail before any student-specific actions if the required OAuth grant is absent.
  // Earlier version could attempt the batch 30 times without this check.
  mapsAuthorizeDriveSharing();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) throw new Error('Another MAPS permissions operation is already running.');
  try {
    const plan = mapsBuildSharePlan_();
    const expected = 'SHARE:' + plan.digest;
    const props = PropertiesService.getScriptProperties();
    if (props.getProperty(MAPS_STUDENT_SHARE.approvalProperty) !== expected) {
      throw new Error('NOT APPROVED. Run mapsPreviewStudentViewers and set the exact Script Property shown.');
    }
    if (plan.blockers.length) throw new Error('Permission blockers: ' + plan.blockers.join('; '));
    let added = 0;
    let attempted = 0;
    const failures = [];
    for (const action of plan.pending) {
      if (attempted >= MAPS_STUDENT_SHARE.batchLimit) break;
      attempted++;
      try {
        action.folder.addViewer(action.email); // view only; never editor
        added++;
      } catch (err) {
        // An external family account may be blocked by district settings.
        // Log a failed grant but never silently substitute anyone-with-link sharing.
        const message = String(err && err.message ? err.message : err);
        failures.push({folder: action.folderName, role: action.role,
          error: message.slice(0, 160)});
        // A missing OAuth scope is project-wide, not a problem with this family.
        // Stop at the first occurrence rather than repeating an unsafe batch.
        if (/Required permissions:|permission to call DriveApp\.Folder\.addViewer/i.test(message)) {
          Logger.log('AUTHORIZATION BLOCKED. Add full Drive scope to appsscript.json; ' +
            'run mapsAuthorizeDriveSharing and grant access before retrying.');
          break;
        }
      }
    }
    const result = {appliedViewerGrants:added, attempted:attempted,
      initiallyPending:plan.pending.length, alreadyAllowed:plan.alreadyAllowed,
      skippedStudents:plan.skippedStudents.length, failures:failures};
    Logger.log(JSON.stringify(result, null, 2));
    // Approval is removed only after a fresh read verifies that no grants remain.
    // Access propagation may be delayed; re-run preview if in doubt.
    if (added === 0 && plan.pending.length === 0 && failures.length === 0) {
      props.deleteProperty(MAPS_STUDENT_SHARE.approvalProperty);
      Logger.log('DONE: no pending grants; approval property cleared.');
    } else {
      Logger.log('Run mapsPreviewStudentViewers again to verify remaining grants, then rerun apply if needed.');
    }
    return result;
  } finally {
    lock.releaseLock();
  }
}

function mapsShareSummary_(plan) {
  return {digest:plan.digest, activeFolders:plan.activeFolders,
    eligibleStudents:plan.eligibleStudents, studentsNeedingContactReview:plan.skippedStudents.length,
    neededStudentViewers:plan.neededStudentViewers, neededGuardianViewers:plan.neededGuardianViewers,
    neededSupportStaffViewers:plan.neededSupportViewers,
    alreadyAllowed:plan.alreadyAllowed, pendingViewerGrants:plan.pending.length,
    blockers:plan.blockers, unsharedStudentFolders:plan.skippedStudents.slice(0, 12)};
}

function mapsBuildSharePlan_() {
  const owner = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();
  if (!owner) throw new Error('Cannot verify the active Google account. Run manually from your school account.');
  const driveRoot = DriveApp.getRootFolder();
  const curriculum = mapsUniqueChildFolder_(driveRoot, '~Curriculum');
  const root = mapsUniqueChildFolder_(curriculum, '__MAPS_Student_Pages');
  const data = mapsUniqueChildFolder_(curriculum, '__MAPS_Student_Data');
  if (root.getName() !== '__MAPS_Student_Pages' || data.getName() !== '__MAPS_Student_Data') {
    throw new Error('Wrong folder names; nothing can be shared.');
  }
  const parent1 = mapsOnlyParent_(root), parent2 = mapsOnlyParent_(data);
  if (parent1.getId() !== parent2.getId() || parent1.getId() !== curriculum.getId() ||
      mapsOnlyParent_(parent1).getId() !== driveRoot.getId()) {
    throw new Error('The two private folders must be siblings under My Drive/~Curriculum.');
  }
  if (root.getOwner() && root.getOwner().getEmail().toLowerCase() !== owner) {
    throw new Error('The script must run as the owner of the student folders.');
  }
  for (const f of [parent1, root, data]) {
    if (f.getSharingAccess() !== DriveApp.Access.PRIVATE) {
      throw new Error('A parent/data/student-pages folder has broad link/domain access. Fix before sharing.');
    }
  }
  const it = data.getFilesByName(MAPS_STUDENT_SHARE.manifestName);
  if (!it.hasNext()) throw new Error('Private viewer manifest not found; run the local PREPARE command and let Drive sync.');
  const file = it.next();
  if (it.hasNext()) throw new Error('Duplicate private viewer manifests; stop and resolve.');
  const manifest = JSON.parse(file.getBlob().getDataAsString('UTF-8'));
  if (manifest.schema !== 'maps-student-folder-viewers/1' ||
      manifest.destination !== '__MAPS_Student_Pages' ||
      manifest.source !== 'CPM_Tools/app/portfolio_contacts.py::contacts_for_students' ||
      !Array.isArray(manifest.entries) || manifest.entries.length < 1 || manifest.entries.length > 250 ||
      !/^[a-f0-9]{64}$/.test(String(manifest.verified_contact_file_sha256 || ''))) {
    throw new Error('Unrecognized/malformed manifest; no permissions shared.');
  }
  const entries = manifest.entries;
  const existingFolders = new Map();
  const folderIter = root.getFolders();
  while (folderIter.hasNext()) {
    const folder = folderIter.next();
    const key = folder.getName().toLowerCase();
    if (existingFolders.has(key)) throw new Error('Duplicate student folder names on Drive.');
    existingFolders.set(key,folder);
  }
  const names = new Set(), studentIds = new Set(), pending = [], blockers = [], skippedStudents = [];
  let eligibleStudents = 0, alreadyAllowed = 0;
  let neededStudentViewers = 0, neededGuardianViewers = 0, neededSupportViewers = 0;
  const normalized = [];
  for (const record of entries) {
    const id = String(record.student_id || ''), name = String(record.folder_name || '');
    const key = name.toLowerCase();
    if (!/^[A-Za-z0-9_-]+$/.test(id) || !name.endsWith('_'+id) || !name ||
        key.includes('/') || key.includes('\\') || names.has(key) || studentIds.has(id)) {
      throw new Error('Invalid or repeated student folder identity in private manifest.');
    }
    names.add(key); studentIds.add(id);
    const folder = existingFolders.get(key);
    if (!folder || folder.getName() !== name) throw new Error('Missing or incorrectly named folder for an active student.');
    if (folder.getSharingAccess() !== DriveApp.Access.PRIVATE) {
      blockers.push('Broad sharing on folder '+name);
    }
    if (record.status !== 'ready') {
      if (!['missing_verified_contact','identity_mismatch','missing_student_email'].includes(record.status)) {
        throw new Error('Unknown record status.');
      }
      skippedStudents.push(name + ': ' + record.status);
      if (folder.getViewers().length || folder.getEditors().some(u =>
          String(u.getEmail()||'').toLowerCase() !== owner)) {
        blockers.push('Skipped student folder already has viewers/editors: '+name);
      }
      normalized.push([id,name,record.status]);
      continue;
    }
    eligibleStudents++;
    const student = mapsCheckEmail_(record.student_email);
    const guardian = mapsCheckEmails_(record.guardian_emails);
    const support = mapsCheckEmails_(record.support_emails);
    if (guardian.includes(student) || support.includes(student) || support.some(e=>guardian.includes(e))) {
      throw new Error('Duplicate email across roles for one student: '+name);
    }
    const assignments = [{email:student,role:'student'}]
      .concat(guardian.map(e=>({email:e,role:'guardian'})))
      .concat(support.map(e=>({email:e,role:'support'})));
    normalized.push([id,name,record.status,student,guardian,support]);
    const viewers = new Set(mapsEmailList_(folder.getViewers()));
    const editors = new Set(mapsEmailList_(folder.getEditors()));
    const allowed = new Set(assignments.map(a=>a.email));
    for (const e of editors) if (e !== owner) blockers.push('Unexpected editor on '+name);
    for (const e of viewers) if (!allowed.has(e) && e !== owner) blockers.push('Viewer not in current verified recipients on '+name);
    for (const a of assignments) {
      if (a.role === 'student') neededStudentViewers++;
      if (a.role === 'guardian') neededGuardianViewers++;
      if (a.role === 'support') neededSupportViewers++;
      if (viewers.has(a.email) || editors.has(a.email)) alreadyAllowed++;
      else pending.push({folder:folder,folderName:name,email:a.email,role:a.role});
    }
  }
  if (existingFolders.size !== entries.length) throw new Error('Student folder count differs from private active roster manifest.');
  // Hash only the verified source and proposed assignments, never observed sharing state.
  const stable = JSON.stringify({source:manifest.source,sourceHash:manifest.verified_contact_file_sha256,
    pagesId:root.getId(),dataId:data.getId(),students:normalized});
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,stable,Utilities.Charset.UTF_8);
  const digest = bytes.map(v=>('0'+((v<0?v+256:v).toString(16))).slice(-2)).join('');
  return {digest,activeFolders:entries.length,eligibleStudents,skippedStudents,alreadyAllowed,
    neededStudentViewers,neededGuardianViewers,neededSupportViewers,pending,blockers};
}

function mapsUniqueChildFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  if (!it.hasNext()) throw new Error('Missing expected private folder: ' + name);
  const child = it.next();
  if (it.hasNext()) throw new Error('Duplicate folder name: ' + name);
  return child;
}

function mapsOnlyParent_(f) {
  const it = f.getParents();
  if (!it.hasNext()) throw new Error('Missing folder parent.');
  const p = it.next();
  if (it.hasNext()) throw new Error('Unexpected multiple parents.');
  return p;
}
function mapsEmailList_(users) {
  const emails=[];
  for (const user of users) {
    const email=String(user.getEmail()||'').trim().toLowerCase();
    if (email) emails.push(email);
  }
  return emails;
}
function mapsCheckEmail_(v) {
  const s=String(v||'').trim().toLowerCase();
  if (!/^[^\s@,;|<>]+@[^\s@,;|<>]+\.[^\s@,;|<>]+$/.test(s)) throw new Error('Invalid proposed viewer email.');
  return s;
}
function mapsCheckEmails_(values) {
  if (!Array.isArray(values) || values.length > 4) throw new Error('Invalid email list in private manifest.');
  const seen=new Set();
  for (const value of values) {
    const email=mapsCheckEmail_(value);
    if (seen.has(email)) throw new Error('Repeated address in private manifest.');
    seen.add(email);
  }
  return Array.from(seen);
}
