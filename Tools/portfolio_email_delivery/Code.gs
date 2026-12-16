const STUDENT_DATA_EMAIL = Object.freeze({
  APP_VERSION: '3.7',
  PACKAGE_SCHEMA: 'portfolio-email-sender-package/1.0',
  APP_FOLDER: '_Student Data Tools Email Sender',
  CURRENT_FOLDER: 'Current Package',
  MANIFEST_FILE: 'current_sender_manifest.json',
  LOG_FILE: 'email_send_log.csv',
  NOTE_MAX_LENGTH: 1000
});

function doGet(){
  assertAuthorized_();
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle('Portfolio Report Email Delivery')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

function verifySetup(){
  const c=getConfig_();
  assertAuthorized_();
  return {
    ok:true,
    version:STUDENT_DATA_EMAIL.APP_VERSION,
    teacherEmail:c.teacherEmail,
    teacherDisplayName:c.teacherDisplayName,
    remainingRecipientQuota:MailApp.getRemainingDailyQuota(),
    currentPackage:getCurrentPackageSummary_()
  };
}

function getBootstrap(){return verifySetup();}

function beginPackageUpload(fileName,totalBytes,totalChunks){
  assertAuthorized_();
  fileName=String(fileName||'').trim();
  totalBytes=Number(totalBytes||0);
  totalChunks=Number(totalChunks||0);
  if(fileName!=='Portfolio_Email_Sender_Package.zip')throw new Error('Choose Portfolio_Email_Sender_Package.zip created by Student Data Tools.');
  if(!Number.isFinite(totalBytes)||totalBytes<=0)throw new Error('The selected sender package is empty.');
  if(totalBytes>35*1024*1024)throw new Error('This sender package is larger than 35 MB. Prepare a smaller student batch and try again.');
  if(!Number.isInteger(totalChunks)||totalChunks<1||totalChunks>200)throw new Error('The sender package upload could not be started.');
  const app=getAppFolder_();
  const old=app.getFolders();
  while(old.hasNext()){
    const f=old.next();
    if(/^Upload_/.test(f.getName()))f.setTrashed(true);
  }
  const uploadId=Utilities.getUuid(),folder=app.createFolder('Upload_'+uploadId);
  folder.createFile('upload_meta.json',JSON.stringify({fileName:fileName,totalBytes:totalBytes,totalChunks:totalChunks,createdAt:new Date().toISOString()},null,2),'application/json');
  return{uploadId:folder.getId(),totalChunks:totalChunks};
}

function uploadPackageChunk(uploadId,index,totalChunks,base64Chunk){
  assertAuthorized_();
  const folder=getUploadFolder_(uploadId),meta=readUploadMeta_(folder);
  index=Number(index);totalChunks=Number(totalChunks);
  if(totalChunks!==Number(meta.totalChunks))throw new Error('Upload chunk count changed. Start the upload again.');
  if(!Number.isInteger(index)||index<0||index>=totalChunks)throw new Error('Invalid upload chunk number.');
  base64Chunk=String(base64Chunk||'');
  if(!base64Chunk)throw new Error('An upload chunk was empty. Start the upload again.');
  const name=chunkName_(index),existing=folder.getFilesByName(name);
  if(existing.hasNext())throw new Error('An upload chunk was duplicated. Start the upload again.');
  folder.createFile(name,base64Chunk,'text/plain');
  return{ok:true,index:index};
}

function finishPackageUpload(uploadId){
  assertAuthorized_();
  const folder=getUploadFolder_(uploadId),meta=readUploadMeta_(folder);
  try{
    const bytes=[];
    for(let i=0;i<Number(meta.totalChunks);i++){
      const f=getOptionalSingleFile_(folder,chunkName_(i));
      if(!f)throw new Error('Upload is incomplete. Missing chunk '+(i+1)+' of '+meta.totalChunks+'.');
      const part=Utilities.base64Decode(f.getBlob().getDataAsString('UTF-8').trim());
      for(let j=0;j<part.length;j++)bytes.push(part[j]);
    }
    if(bytes.length!==Number(meta.totalBytes))throw new Error('Uploaded package size does not match the selected file. Start the upload again.');
    const blob=Utilities.newBlob(bytes,'application/zip',String(meta.fileName||'Portfolio_Email_Sender_Package.zip'));
    return loadLocalSenderBlob_(blob);
  }finally{
    folder.setTrashed(true);
  }
}

function getUploadFolder_(uploadId){
  uploadId=String(uploadId||'').trim();
  if(!uploadId)throw new Error('Upload session is missing.');
  let folder;
  try{folder=DriveApp.getFolderById(uploadId);}catch(e){throw new Error('Upload session expired. Choose the package again.');}
  const app=getAppFolder_();let ok=false,parents=folder.getParents();
  while(parents.hasNext())if(parents.next().getId()===app.getId()){ok=true;break;}
  if(!ok||!/^Upload_/.test(folder.getName()))throw new Error('Invalid upload session.');
  return folder;
}

function readUploadMeta_(folder){
  const f=getOptionalSingleFile_(folder,'upload_meta.json');
  if(!f)throw new Error('Upload metadata is missing. Start the upload again.');
  return JSON.parse(f.getBlob().getDataAsString('UTF-8'));
}

function chunkName_(index){return 'chunk_'+('00000'+Number(index)).slice(-5)+'.txt';}

function loadLocalSenderBlob_(blob){
  assertAuthorized_();
  if(!blob)throw new Error('Choose the Portfolio_Email_Sender_Package.zip created by Student Data Tools.');
  let entries;
  try{entries=Utilities.unzip(blob);}catch(e){throw new Error('Could not read the selected Portfolio_Email_Sender_Package.zip. Build a new sender package from Student Data Tools and try again. '+safeError_(e));}
  const byName={};
  entries.forEach(b=>byName[b.getName()]=b);
  const manifestBlob=byName['sender_manifest.json'];
  if(!manifestBlob)throw new Error('The ZIP is missing sender_manifest.json. Build a new sender package from the local Portfolio email page.');
  let manifest;
  try{manifest=JSON.parse(manifestBlob.getDataAsString('UTF-8'));}catch(e){throw new Error('sender_manifest.json is not valid JSON.');}
  if(manifest.schema!==STUDENT_DATA_EMAIL.PACKAGE_SCHEMA)throw new Error('Unsupported sender package schema: '+String(manifest.schema||'(missing)'));
  if(!String(manifest.course||'').trim()||!Number(manifest.unit)||!Array.isArray(manifest.rows)||!manifest.rows.length)throw new Error('Sender package metadata is incomplete.');

  const appFolder=getAppFolder_(),current=replaceCurrentFolder_(appFolder),seen=new Set();
  const storedRows=[];
  manifest.rows.forEach((raw,i)=>{
    const row=normalizePackageRow_(raw);
    if(!row.studentKey||!row.studentName)throw new Error('Sender package row '+(i+1)+' is missing student identity.');
    if(seen.has(row.studentKey))throw new Error('Duplicate student in sender package: '+row.studentName);
    seen.add(row.studentKey);
    row.driveFileId='';
    if(row.readyToSend){
      if(!row.identityVerified)throw new Error('Identity verification is missing for '+row.studentName+'.');
      if(!row.pdfPath||!row.reportSha256)throw new Error('Prepared PDF metadata is missing for '+row.studentName+'.');
      const pdfBlob=byName[row.pdfPath];
      if(!pdfBlob)throw new Error('Prepared PDF is missing from the ZIP for '+row.studentName+'.');
      const actual=sha256Bytes_(pdfBlob.getBytes());
      if(actual!==row.reportSha256)throw new Error('Prepared PDF hash mismatch for '+row.studentName+'.');
      const file=current.createFile(pdfBlob.copyBlob().setName(baseName_(row.pdfPath)).setContentType(MimeType.PDF));
      row.driveFileId=file.getId();
    }
    storedRows.push(row);
  });
  const stored={
    schema:STUDENT_DATA_EMAIL.PACKAGE_SCHEMA,
    loadedAt:new Date().toISOString(),
    generatedAt:String(manifest.generated_at||''),
    course:String(manifest.course),
    unit:Number(manifest.unit),
    rows:storedRows
  };
  current.createFile(STUDENT_DATA_EMAIL.MANIFEST_FILE,JSON.stringify(stored,null,2),'application/json');
  return buildPreflight_([],true);
}

function runPreflight(request){
  assertAuthorized_();
  request=request||{};
  return buildPreflight_(request.excludedStudentKeys||[],request.includeSupportStaff!==false);
}

function sendTestToMe(request){
  const c=getConfig_();
  assertAuthorized_();
  request=request||{};
  const pf=buildPreflight_(request.excludedStudentKeys||[],request.includeSupportStaff!==false);
  guardDigest_(request,pf);
  if(pf.blockingCount)throw new Error('Preflight has blocking errors.');
  const row=pf.rows.find(r=>r.included&&r.studentKey===String(request.studentKey||'')&&r.sendable&&!r.alreadySent);
  if(!row)throw new Error('Choose a currently included, sendable student.');
  const f=getVerifiedReportFile_(row);
  MailApp.sendEmail({
    to:c.teacherEmail,
    subject:'[TEST] '+buildSubject_(row),
    body:'TEST ONLY - this message was sent only to the teacher.\n\n'+buildBody_(row,c.teacherDisplayName),
    name:c.teacherDisplayName,
    attachments:[f.getBlob().setName(row.reportFileName)]
  });
  appendSendLog_(row,'TEST',c.teacherEmail,'','SENT','');
  return{ok:true,message:'Test sent only to '+c.teacherEmail+'.',studentName:row.studentName};
}

function sendLiveReports(request){
  const c=getConfig_();
  assertAuthorized_();
  request=request||{};
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(30000))throw new Error('Another send is already running.');
  try{
    const pf=buildPreflight_(request.excludedStudentKeys||[],request.includeSupportStaff!==false);
    guardDigest_(request,pf);
    if(pf.blockingCount)throw new Error('Preflight has blocking errors in included rows.');
    const rows=pf.rows.filter(r=>r.included&&r.sendable&&!r.alreadySent);
    if(!rows.length)throw new Error('There are no unsent included reports.');
    if(MailApp.getRemainingDailyQuota()<pf.recipientCountToSend)throw new Error('Insufficient daily email recipient quota.');
    let sent=0,failed=0;const failures=[];
    rows.forEach(row=>{
      try{
        const f=getVerifiedReportFile_(row),bcc=dedupeEmails_(row.guardianEmails.concat(row.supportStaffEmails));
        const msg={
          to:row.studentEmail,
          subject:buildSubject_(row),
          body:buildBody_(row,c.teacherDisplayName),
          name:c.teacherDisplayName,
          attachments:[f.getBlob().setName(row.reportFileName)]
        };
        if(bcc.length)msg.bcc=bcc.join(',');
        MailApp.sendEmail(msg);
        appendSendLog_(row,'LIVE',row.studentEmail,bcc.join('|'),'SENT','');
        sent++;
      }catch(e){
        failed++;
        const er=safeError_(e);
        failures.push({studentName:row.studentName,error:er});
        appendSendLog_(row,'LIVE',row.studentEmail,'','FAILED',er);
      }
    });
    return{ok:failed===0,sent:sent,failed:failed,failures:failures,remainingRecipientQuota:MailApp.getRemainingDailyQuota()};
  }finally{lock.releaseLock();}
}

function buildPreflight_(excludedStudentKeys,includeSupportStaff){
  const pkg=readCurrentPackage_(),excluded=new Set((excludedStudentKeys||[]).map(String));
  const sentSet=new Set(readSendLog_().filter(r=>String(r.mode).toUpperCase()==='LIVE'&&String(r.status).toUpperCase()==='SENT').map(r=>String(r.student_key)+'|'+String(r.report_sha256).toLowerCase()));
  const rows=pkg.rows.map(src=>{
    const r=Object.assign({},src),issues=[],warnings=[];
    const included=!excluded.has(r.studentKey);
    const studentEmail=normalizeEmail_(r.studentEmail);
    if(!isValidEmail_(studentEmail))issues.push('Missing or invalid student email');
    const guardians=validateEmailArray_(r.guardianEmails,issues,'Invalid guardian email');
    if(!guardians.length)warnings.push('No guardian email listed');
    const supportStaff=Array.isArray(r.supportStaff)?r.supportStaff:[];
    const supportEmails=[];
    if(includeSupportStaff){
      supportStaff.forEach(x=>{
        const e=normalizeEmail_(x&&x.email);
        if(!e)return;
        if(isValidEmail_(e))supportEmails.push(e);else warnings.push('Support staff email is invalid: '+String(x&&x.name||e));
      });
    }
    if(!r.readyToSend)issues.push('Local package row is not marked ready to send');
    if(!r.identityVerified)issues.push('Report identity has not been verified');
    if(!r.driveFileId||!r.reportSha256)issues.push('Prepared report attachment is missing');
    const already=!!(r.studentKey&&r.reportSha256&&sentSet.has(r.studentKey+'|'+r.reportSha256));
    if(included&&!issues.length){try{getVerifiedReportFile_(r);}catch(e){issues.push(safeError_(e));}}
    const row={
      course:pkg.course,unit:pkg.unit,studentKey:r.studentKey,studentId:r.studentId,studentName:r.studentName,period:r.period,
      studentEmail:studentEmail,guardianEmails:guardians,supportStaff:supportStaff,supportStaffEmails:dedupeEmails_(supportEmails),
      mgGrades:Array.isArray(r.mgGrades)?r.mgGrades.slice(0,4):[],reportFileId:r.driveFileId,reportFileName:baseName_(r.pdfPath||''),reportSha256:r.reportSha256,
      weeklyNote:String(r.wholeClassNote||''),studentNote:String(r.studentNote||''),included:included,issues:issues,warnings:warnings,alreadySent:already,
      sendable:included&&!issues.length,status:''
    };
    row.status=!included?'OMITTED THIS SEND':issues.length?'BLOCKED':already?'ALREADY SENT':warnings.length?'WARNING':'READY';
    return row;
  });
  rows.sort((a,b)=>naturalCompare_(a.period,b.period)||a.studentName.localeCompare(b.studentName));
  const blocking=rows.filter(r=>r.included&&r.issues.length).length,sendRows=rows.filter(r=>r.included&&r.sendable&&!r.alreadySent);
  const recipientCount=sendRows.reduce((n,r)=>n+1+r.guardianEmails.length+r.supportStaffEmails.length,0);
  const result={
    version:STUDENT_DATA_EMAIL.APP_VERSION,course:pkg.course,unit:pkg.unit,generatedAt:pkg.generatedAt||'',loadedAt:pkg.loadedAt||'',rows:rows,
    blockingCount:blocking,warningCount:rows.filter(r=>r.included&&!r.issues.length&&r.warnings.length&&!r.alreadySent).length,
    alreadySentCount:rows.filter(r=>r.included&&r.alreadySent&&!r.issues.length).length,excludedCount:rows.filter(r=>!r.included).length,
    sendableMessageCount:sendRows.length,recipientCountToSend:recipientCount,remainingRecipientQuota:MailApp.getRemainingDailyQuota(),includeSupportStaff:!!includeSupportStaff
  };
  result.digest=digestPreview_(result);
  result.canSendLive=blocking===0&&sendRows.length>0&&result.remainingRecipientQuota>=recipientCount;
  return result;
}

function normalizePackageRow_(raw){
  raw=raw||{};
  return{
    studentKey:String(raw.student_key||'').trim(),studentId:String(raw.student_id||'').trim(),studentName:String(raw.student_name||'').trim(),period:String(raw.period||'').trim(),
    studentEmail:String(raw.student_email||'').trim(),guardianEmails:Array.isArray(raw.guardian_emails)?raw.guardian_emails.map(String):[],supportStaff:(Array.isArray(raw.support_staff)?raw.support_staff:[]).map(x=>({name:String(x&&x.name||''),email:String(x&&x.email||''),role:String(x&&x.role||'Support staff'),supportClass:String(x&&x.support_class||x&&x.supportClass||'')})),
    mgGrades:Array.isArray(raw.mg_grades)?raw.mg_grades:[],pdfPath:String(raw.pdf_path||'').trim(),reportSha256:String(raw.pdf_sha256||'').trim().toLowerCase(),
    identityVerified:raw.identity_verified===true,readyToSend:raw.ready_to_send===true,status:String(raw.status||'').trim(),wholeClassNote:safeNote_(raw.whole_class_note||''),studentNote:safeNote_(raw.student_note||'')
  };
}

function getCurrentPackageSummary_(){
  try{const p=readCurrentPackage_();return{loaded:true,course:p.course,unit:p.unit,generatedAt:p.generatedAt||'',loadedAt:p.loadedAt||'',rowCount:p.rows.length};}
  catch(e){return{loaded:false};}
}

function readCurrentPackage_(){
  const app=getAppFolder_(),it=app.getFoldersByName(STUDENT_DATA_EMAIL.CURRENT_FOLDER);
  if(!it.hasNext())throw new Error('No local sender package is loaded. Build it in Student Data Tools, then upload it here.');
  const folder=it.next();if(it.hasNext())throw new Error('Duplicate current sender folders were found.');
  const f=getOptionalSingleFile_(folder,STUDENT_DATA_EMAIL.MANIFEST_FILE);if(!f)throw new Error('The current sender manifest is missing. Load the local package again.');
  const p=JSON.parse(f.getBlob().getDataAsString('UTF-8'));
  if(p.schema!==STUDENT_DATA_EMAIL.PACKAGE_SCHEMA||!Array.isArray(p.rows))throw new Error('The current sender package is invalid.');
  return p;
}

function getAppFolder_(){
  const root=DriveApp.getRootFolder(),it=root.getFoldersByName(STUDENT_DATA_EMAIL.APP_FOLDER);
  if(!it.hasNext())return root.createFolder(STUDENT_DATA_EMAIL.APP_FOLDER);
  const f=it.next();if(it.hasNext())throw new Error('Duplicate '+STUDENT_DATA_EMAIL.APP_FOLDER+' folders exist in My Drive.');return f;
}

function replaceCurrentFolder_(app){
  const old=app.getFoldersByName(STUDENT_DATA_EMAIL.CURRENT_FOLDER);while(old.hasNext())old.next().setTrashed(true);
  return app.createFolder(STUDENT_DATA_EMAIL.CURRENT_FOLDER);
}

function getVerifiedReportFile_(row){
  const pkg=readCurrentPackage_(),app=getAppFolder_(),it=app.getFoldersByName(STUDENT_DATA_EMAIL.CURRENT_FOLDER);
  if(!it.hasNext())throw new Error('Current sender package folder is missing.');
  const folder=it.next(),fileId=String(row.reportFileId||row.driveFileId||'').trim();if(!fileId)throw new Error('Prepared report file id is missing');const f=DriveApp.getFileById(fileId);
  if(f.getMimeType()!=='application/pdf')throw new Error('Report attachment is not a PDF');
  const expectedName=String(row.reportFileName||baseName_(row.pdfPath||''));if(f.getName()!==expectedName)throw new Error('Report filename no longer matches the loaded package');
  let ok=false,ps=f.getParents();while(ps.hasNext())if(ps.next().getId()===folder.getId()){ok=true;break;}
  if(!ok)throw new Error('Report file is not inside the current sender package');
  if(sha256Bytes_(f.getBlob().getBytes())!==String(row.reportSha256||'').toLowerCase())throw new Error('Report SHA-256 does not match the loaded package');
  return f;
}

function buildSubject_(row){return row.course+' Unit '+row.unit+' Portfolio Update';}
function buildBody_(row,teacherName){
  const first=firstName_(row.studentName),lines=[
    'Hi '+first+',',
    '',
    'Your current '+row.course+' Unit '+row.unit+' Portfolio report is attached.',
    'It shows your progress on each Mastery Goal and what to work on next.',
    '',
    'PowerSchool shows one current grade for each Mastery Goal after we have enough evidence.',
    'I means In Progress. It can change as you show more evidence.'
  ];
  if(row.weeklyNote){lines.push('','Class note:',row.weeklyNote);}
  if(row.studentNote){lines.push('','Note for you:',row.studentNote);}
  lines.push('','-'+teacherName);
  return lines.join('\n');
}

function digestPreview_(pf){return sha256Text_(JSON.stringify({course:pf.course,unit:pf.unit,includeSupportStaff:pf.includeSupportStaff,rows:pf.rows.map(r=>({studentKey:r.studentKey,studentEmail:r.studentEmail,guardianEmails:r.guardianEmails,supportStaffEmails:r.supportStaffEmails,reportSha256:r.reportSha256,weeklyNote:r.weeklyNote,studentNote:r.studentNote,included:r.included,issues:r.issues,warnings:r.warnings,alreadySent:r.alreadySent}))}));}
function guardDigest_(req,pf){if(!req.digest||req.digest!==pf.digest)throw new Error('Preview changed. Run Recheck before sending.');}

function appendSendLog_(row,mode,to,bcc,status,error){
  const app=getAppFolder_(),headers=['send_id','timestamp','mode','course','unit','student_key','report_sha256','to_email','bcc_emails','status','error'],vals=[Utilities.getUuid(),new Date().toISOString(),mode,row.course,row.unit,row.studentKey,row.reportSha256,to,bcc,status,error||''],line=csvLine_(vals)+'\n',f=getOptionalSingleFile_(app,STUDENT_DATA_EMAIL.LOG_FILE);
  if(!f)app.createFile(STUDENT_DATA_EMAIL.LOG_FILE,csvLine_(headers)+'\n'+line,'text/csv');else f.setContent(f.getBlob().getDataAsString('UTF-8').replace(/\s*$/,'\n')+line);
}
function readSendLog_(){const f=getOptionalSingleFile_(getAppFolder_(),STUDENT_DATA_EMAIL.LOG_FILE);return f?readCsvObjects_(f).rows:[];}
function readCsvObjects_(file){const g=Utilities.parseCsv(file.getBlob().getDataAsString('UTF-8').replace(/^\uFEFF/,''));if(!g.length)return{headers:[],rows:[]};const h=g[0].map(x=>String(x||'').trim()),rows=g.slice(1).filter(r=>r.some(v=>String(v||'').trim()!=='')).map(r=>{const o={};h.forEach((k,i)=>o[k]=r[i]==null?'':String(r[i]));return o;});return{headers:h,rows:rows};}
function validateEmailArray_(arr,issues,label){const out=[];const seen=new Set();(Array.isArray(arr)?arr:[]).forEach(v=>{const e=normalizeEmail_(v),k=e.toLowerCase();if(!e||seen.has(k))return;seen.add(k);if(isValidEmail_(e))out.push(e);else issues.push(label+': '+e);});return out;}
function dedupeEmails_(a){const out=[],s=new Set();(a||[]).forEach(e=>{e=normalizeEmail_(e);const k=e.toLowerCase();if(e&&isValidEmail_(e)&&!s.has(k)){s.add(k);out.push(e);}});return out;}
function getConfig_(){const p=PropertiesService.getScriptProperties().getProperties(),c={teacherEmail:String(p.TEACHER_EMAIL||'').trim().toLowerCase(),teacherDisplayName:String(p.TEACHER_DISPLAY_NAME||'').trim()};if(!isValidEmail_(c.teacherEmail)||!c.teacherDisplayName)throw new Error('Missing/invalid TEACHER_EMAIL or TEACHER_DISPLAY_NAME Script Properties.');return c;}
function assertAuthorized_(){const c=getConfig_(),a=String(Session.getActiveUser().getEmail()||'').trim().toLowerCase();if(!a||a!==c.teacherEmail)throw new Error('Access blocked.');return true;}
function getOptionalSingleFile_(f,n){const it=f.getFilesByName(n);if(!it.hasNext())return null;const x=it.next();if(it.hasNext())throw new Error('Duplicate files named '+n);return x;}
function sha256Text_(t){return bytesToHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(t),Utilities.Charset.UTF_8));}
function sha256Bytes_(b){return bytesToHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,b));}
function bytesToHex_(b){return b.map(x=>('0'+((x<0?x+256:x).toString(16))).slice(-2)).join('');}
function csvLine_(v){return v.map(x=>{const s=String(x==null?'':x);return /[",\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;}).join(',');}
function safeNote_(v){const s=String(v==null?'':v).replace(/\r\n/g,'\n').trim();if(s.length>STUDENT_DATA_EMAIL.NOTE_MAX_LENGTH)throw new Error('A note is too long.');return s;}
function firstName_(n){const s=String(n||'').trim();if(!s)return'student';return s.includes(',')?(s.split(',')[1].trim().split(/\s+/)[0]||s):s.split(/\s+/)[0];}
function normalizeEmail_(v){return String(v||'').trim();}
function isValidEmail_(v){return /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(String(v||'').trim());}
function baseName_(p){const a=String(p||'').split('/');return a[a.length-1]||'report.pdf';}
function naturalCompare_(a,b){return String(a||'').localeCompare(String(b||''),undefined,{numeric:true,sensitivity:'base'});}
function safeError_(e){return String(e&&e.message?e.message:e||'Unknown error').slice(0,500);}

// Algebra 1 Four-Week JSON-only sender. This is an ADDITIVE, separate path:
// the existing Student Data Tools PDF ZIP sender remains unchanged.
const FOURWEEK_JSON = Object.freeze({
  SCHEMA:'cpm-portfolio-email-batch/2',FOLDER:'FourWeek Current JSON',
  FILE:'current_fourweek_batch.json',MAX_BYTES:2500000
});

function fourweekLoadJson(text){
  assertAuthorized_();
  if(typeof text!=='string'||!text.trim()||text.length>FOURWEEK_JSON.MAX_BYTES)
    throw new Error('Choose the current private Four-Week email JSON (maximum 2.5 MB).');
  let incoming;try{incoming=JSON.parse(text);}catch(e){throw new Error('The Four-Week file is not valid JSON.');}
  if(!incoming||incoming.schema!==FOURWEEK_JSON.SCHEMA||incoming.delivery_status!=='PREPARED_NOT_SENT'
      ||incoming.course!=='Algebra 1'||!Array.isArray(incoming.messages)||!incoming.messages.length
      ||incoming.messages.length>120||incoming.student_count!==incoming.messages.length)
    throw new Error('Only a current Four-Week email batch/2 export is accepted.');
  const seen=new Set();
  incoming.messages.forEach(function(row){
    if(!row||!/^[0-9]{4,15}$/.test(String(row.student_key||''))||seen.has(row.student_key))
      throw new Error('Invalid or repeated student ID in Four-Week batch.');
    seen.add(row.student_key);
    if(row.identity_verified!==true||!String(row.student_name||'').trim()||!isValidEmail_(row.to))
      throw new Error('Unverified student identity or recipient in the Four-Week batch.');
    if(!Array.isArray(row.bcc)||row.bcc.some(x=>!isValidEmail_(x))||row.bcc.length>12)
      throw new Error('An invalid guardian/support recipient was found.');
    if(!/^https:\/\/drive\.google\.com\/drive\/(?:u\/[0-9]+\/)?folders\/[A-Za-z0-9_-]{10,}$/.test(String(row.folder_url||'')))
      throw new Error('A verified permanent Google Drive folder URL is missing.');
    if(!/^https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9._~!$&'()*+,;=:@/%-]*$/.test(String(row.practice_url||''))
       ||/https:\/\/(?:localhost|127\.0\.0\.1)(?=[:/])/i.test(row.practice_url))
      throw new Error('A valid public HTTPS Practice Builder URL is missing.');
    if(String(row.subject||'').length>180||!row.subject||!row.htmlBody||!row.textBody
       ||row.htmlBody.length>90000||row.textBody.length>12000)
      throw new Error('Incomplete or oversized Four-Week email body.');
    if(/<\s*(?:script|iframe|object|embed|form|img)\b|\bon[a-z]+\s*=|javascript:/i.test(row.htmlBody)
       ||!row.htmlBody.includes(row.folder_url)||!row.htmlBody.includes(row.practice_url))
      throw new Error('Email body has an unexpected or unsafe HTML element/link.');
    const expected=sha256Text_(row.student_key+'\n'+row.to+'\n'+row.bcc.join(',')+'\n'+row.htmlBody);
    if(expected!==String(row.message_sha256||'').toLowerCase())
      throw new Error('Private Four-Week email content hash mismatch. Export again from the teacher tool.');
  });
  // Do not discard the staged source while an active or unresolved delivery job exists.
  const prior=fourweekCurrentJob_();
  if(prior&&prior.status!=='COMPLETE')
    throw new Error('A Four-Week delivery is still running or requires review. Do not replace its JSON.');
  const app=getAppFolder_(),old=app.getFoldersByName(FOURWEEK_JSON.FOLDER);
  while(old.hasNext())old.next().setTrashed(true);
  const dir=app.createFolder(FOURWEEK_JSON.FOLDER);
  dir.createFile(FOURWEEK_JSON.FILE,JSON.stringify(incoming),'application/json');
  return fourweekPreflight({excludedStudentKeys:[]});
}

function fourweekRead_(forWorker){
  if(forWorker)fourweekWorkerIdentity_();else assertAuthorized_();
  const app=getAppFolder_(),it=app.getFoldersByName(FOURWEEK_JSON.FOLDER);
  if(!it.hasNext())throw new Error('No Four-Week JSON loaded. Export it from the Four-Week Tool and load it here.');
  const folder=it.next();if(it.hasNext())throw new Error('Duplicate Four-Week staging folders.');
  const file=getOptionalSingleFile_(folder,FOURWEEK_JSON.FILE);
  if(!file)throw new Error('Current Four-Week sender JSON is missing.');
  const text=file.getBlob().getDataAsString('UTF-8');
  if(text.length>FOURWEEK_JSON.MAX_BYTES)throw new Error('Staged Four-Week JSON is oversized.');
  const data=JSON.parse(text);
  if(data.schema!==FOURWEEK_JSON.SCHEMA||!Array.isArray(data.messages)||data.student_count!==data.messages.length)
    throw new Error('The Four-Week package in private staging changed. Reload it.');
  return data;
}

function fourweekPreflight(request){
  assertAuthorized_();request=request||{};
  const data=fourweekRead_();
  const excluded=new Set((Array.isArray(request.excludedStudentKeys)?request.excludedStudentKeys:[]).map(String));
  const sent=fourweekAlreadySent_();
  const job=fourweekCurrentJob_();
  const jobMap=new Map(job&&fourweekJobFingerprint_(data)===job.sourceFingerprint
    ?job.rows.map(r=>[r.studentKey,r]):[]);
  const rows=data.messages.map(function(r){
    const issues=[],included=!excluded.has(r.student_key);
    if(!isValidEmail_(r.to))issues.push('Missing valid student email');
    if(!Array.isArray(r.bcc)||r.bcc.some(x=>!isValidEmail_(x)))issues.push('Invalid BCC recipient');
    if(r.identity_verified!==true)issues.push('Student identity is unverified');
    if(!String(r.folder_url||'').startsWith('https://drive.google.com/drive/'))issues.push('Drive folder link unverified');
    if(!String(r.practice_url||'').startsWith('https://'))issues.push('Practice Builder link unverified');
    const hash=sha256Text_(r.student_key+'\n'+r.to+'\n'+r.bcc.join(',')+'\n'+r.htmlBody);
    if(hash!==String(r.message_sha256||''))issues.push('Email body changed after export');
    const alreadySent=sent.has(String(r.student_key)+'|'+hash);
    const journalRow=jobMap.get(r.student_key);
    const journalStatus=journalRow&&!alreadySent?journalRow.status:'';
    return {studentKey:r.student_key,studentName:r.student_name,period:r.period,
       to:r.to,bcc:r.bcc,subject:r.subject,htmlBody:r.htmlBody,textBody:r.textBody,
       messageSha256:hash,reportSha256:hash,course:'Algebra 1',unit:0,
       included:included,issues:issues,alreadySent:alreadySent,
       sendable:included&&!issues.length&&!alreadySent&&!journalStatus,
       status:!included?'OMITTED':issues.length?'BLOCKED':alreadySent?'ALREADY SENT':
         journalStatus==='UNCERTAIN'?'NEEDS REVIEW':journalStatus==='IN_FLIGHT'?'PROCESSING':
         journalStatus==='QUEUED'?'QUEUED':journalStatus==='SENT'?'RECORDED SENT':'READY'};
  });
  rows.sort((a,b)=>naturalCompare_(a.period,b.period)||a.studentName.localeCompare(b.studentName));
  const ready=rows.filter(x=>x.sendable),total=ready.reduce((n,r)=>
    n+1+dedupeEmails_(r.bcc.filter(e=>e.toLowerCase()!==r.to.toLowerCase())).length,0);
  const blocking=rows.filter(x=>x.included&&x.issues.length).length;
  const activeJob=job&&job.status!=='COMPLETE';
  const out={ok:true,source:'FOURWEEK_JSON',generatedAt:data.generated_at||'',
     alreadySentCount:rows.filter(r=>r.alreadySent).length,
     rows:rows,sendableMessageCount:ready.length,recipientCountToSend:total,blockingCount:blocking,
     remainingRecipientQuota:MailApp.getRemainingDailyQuota(),delivery:fourweekJobPublic_(job),
     canSendLive:!activeJob&&!blocking&&ready.length>0&&MailApp.getRemainingDailyQuota()>=total};
  out.digest=sha256Text_(JSON.stringify(rows.map(x=>({id:x.studentKey,sha:x.messageSha256,
    to:x.to,bcc:x.bcc,included:x.included,issues:x.issues,alreadySent:x.alreadySent}))));
  return out;
}

function fourweekGuard_(req,pf){
  if(!req||String(req.digest||'')!==pf.digest)throw new Error('Recipient selection/content changed. Recheck before sending.');
  if(pf.blockingCount)throw new Error('The included Four-Week rows contain blocking issues.');
}

function fourweekSendTest(request){
  const c=getConfig_();assertAuthorized_();
  const pf=fourweekPreflight(request||{});fourweekGuard_(request,pf);
  const row=pf.rows.find(x=>x.sendable&&x.studentKey===String(request.studentKey||''));
  if(!row)throw new Error('Choose a sendable student for the teacher-only test.');
  MailApp.sendEmail({to:c.teacherEmail,subject:'[TEST] '+row.subject,
    body:'TEACHER TEST ONLY - No student or family received this.\n\n'+row.textBody,
    htmlBody:'<p><strong>TEACHER TEST ONLY</strong></p>'+row.htmlBody,
    name:c.teacherDisplayName});
  appendSendLog_(row,'TEST',c.teacherEmail,'','SENT','');
  return{ok:true,message:'One exact Four-Week email sent to the teacher only.',studentName:row.studentName};
}

/**
 * Four-Week Drive URL INDEX ONLY. Run manually in the EXISTING sender project's
 * Apps Script editor after the approved PDFs finish Google Drive sync.
 * Reads actual file IDs; writes one PRIVATE manifest to the already-established
 * __MAPS_Student_Data sibling. Never shares files, emails, or changes grades.
 */
function fourweekIndexStudentDriveLinks(){
  assertAuthorized_();
  const parentId='1NxCNboJvEA2bgT9l8g8Zet4dRiDgrqRo';
  const pages=DriveApp.getFolderById(parentId);
  if(pages.getName()!=='__MAPS_Student_Pages')throw new Error('MAPS student folder root identity changed.');
  const parents=pages.getParents();
  if(!parents.hasNext())throw new Error('Student Pages parent folder is missing.');
  const curriculum=parents.next();
  if(curriculum.getName()!=='~Curriculum'||parents.hasNext())throw new Error('Unexpected parent for MAPS student folders.');
  const datas=curriculum.getFoldersByName('__MAPS_Student_Data');
  if(!datas.hasNext())throw new Error('Existing private MAPS Student Data folder is missing.');
  const data=datas.next();
  if(datas.hasNext()||data.getId()===parentId)throw new Error('Private MAPS Data destination is ambiguous.');
  const students=[],seen={};
  const dirs=pages.getFolders();
  while(dirs.hasNext()){
    const folder=dirs.next();
    const name=folder.getName();
    const m=/^([A-Za-z0-9_]+)_([0-9]{4,15})$/.exec(name);
    if(!m)continue;
    const sid=m[2];
    if(seen[sid])throw new Error('Duplicate student ID in MAPS folders; index not saved.');
    seen[sid]=true;
    const files=[];
    const include=(file,kind)=>{
      if(file.getMimeType()!=='application/pdf')return;
      const fname=file.getName();
      if(kind==='assessment'){
        if(!/^Quickcheck_Algebra_[A-Za-z]{3}_[0-9]{1,2}_[a-f0-9]{8}_Annotated\.pdf$/.test(fname) || fname.indexOf('Nov_20_')>=0)return;
      }else if(fname!=='Algebra1_Progress_Portfolio.pdf')return;
      const size=Number(file.getSize());
      if(!Number.isSafeInteger(size)||size<500||size>60000000)throw new Error('Unexpected student PDF size. No index saved.');
      files.push({name:fname,kind:kind,size:size,url:'https://drive.google.com/file/d/'+file.getId()+'/view'});
    };
    const reports=folder.getFilesByName('Algebra1_Progress_Portfolio.pdf');
    while(reports.hasNext())include(reports.next(),'report');
    const af=folder.getFoldersByName('assessments');
    if(af.hasNext()){
      const assessmentFolder=af.next();
      if(af.hasNext())throw new Error('Duplicate assessment folders for a student.');
      const docs=assessmentFolder.getFiles();
      while(docs.hasNext())include(docs.next(),'assessment');
    }
    files.sort((a,b)=>a.name.localeCompare(b.name));
    const names={};
    files.forEach(f=>{if(names[f.name])throw new Error('Duplicate named PDFs in a student folder.');names[f.name]=true;});
    students.push({student_id:sid,folder_name:name,
      folder_url:'https://drive.google.com/drive/folders/'+folder.getId(),files:files});
    if(students.length>120)throw new Error('Too many student folders.');
  }
  if(students.length<1)throw new Error('No verified student folders found.');
  students.sort((a,b)=>a.student_id.localeCompare(b.student_id));
  const manifest={schema:'maps-student-drive-link-index/1',
    parent_folder_id:parentId,generated_at:new Date().toISOString(),students:students};
  const json=JSON.stringify(manifest,null,2)+'\n';
  if(json.length>500000)throw new Error('Student link index is unexpectedly large.');
  const existing=data.getFilesByName('maps_student_drive_links.json');
  if(existing.hasNext()){
    const target=existing.next();
    if(existing.hasNext())throw new Error('Duplicate private link indexes; no changes made.');
    let unchanged=false;
    try{
      const old=JSON.parse(target.getBlob().getDataAsString('UTF-8'));
      unchanged=(old.schema===manifest.schema&&old.parent_folder_id===manifest.parent_folder_id&&
        JSON.stringify(old.students)===JSON.stringify(manifest.students));
    }catch(e){unchanged=false;}
    if(!unchanged)target.setContent(json);
  }else{
    data.createFile('maps_student_drive_links.json',json,'application/json');
  }
  return {ok:true,student_folders:students.length,
    indexed_assessments:students.reduce((n,s)=>n+s.files.filter(f=>f.kind==='assessment').length,0),
    index_path:'~Curriculum/__MAPS_Student_Data/maps_student_drive_links.json',
    note:'INDEX ONLY. No permissions, student files or emails changed.'};
}

/**
 * Optional one-time setup for automatic link indexing. An installable trigger
 * runs every 5 minutes under the teacher's existing authorized Apps Script.
 * Only the private URL index is updated; it never emails, grades, or shares.
 * Run fourweekEnableAutoLinkIndex() ONCE from the current sender Apps Script.
 */
function fourweekEnableAutoLinkIndex(){
  assertAuthorized_();
  const handler='fourweekAutoLinkIndexTick';
  const active=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()===handler);
  if(active.length>1)throw new Error('Duplicate automatic link triggers. Investigate before enabling.');
  const initial=fourweekIndexStudentDriveLinks();
  if(active.length===0)ScriptApp.newTrigger(handler).timeBased().everyMinutes(5).create();
  return {ok:true,trigger:'every 5 minutes',initial_index:initial,
    note:'Automatic link indexing only. No emails, permissions, grades or student files changed.'};
}
function fourweekAutoLinkIndexTick(){
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(1000))return {ok:false,note:'Prior index run still active; next scheduled run will retry.'};
  try{return fourweekIndexStudentDriveLinks();}finally{lock.releaseLock();}
}
function fourweekDisableAutoLinkIndex(){
  assertAuthorized_();
  ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='fourweekAutoLinkIndexTick')
    .forEach(t=>ScriptApp.deleteTrigger(t));
  return {ok:true,disabled:true,note:'No other sender triggers were changed.'};
}

// Four-Week reliability layer, additive to the legacy PDF ZIP transport.
// All state lives in teacher-private Drive. Never use PropertiesService to store student rows.
const FOURWEEK_DELIVERY = Object.freeze({
  API_VERSION:'fourweek-delivery/2',
  CURRENT_JOB_FILE:'fourweek_current_delivery_job.json',
  HISTORY_FOLDER:'FourWeek Delivery History',
  WORKER:'fourweekDeliveryWorker',
  MAX_PER_RUN:10,
  MAX_LOG_ERRORS:12
});

function fourweekDeliveryInfo(){
  assertAuthorized_();
  let staged=false;
  try{fourweekRead_();staged=true;}catch(e){if(!/No Four-Week JSON loaded/.test(safeError_(e)))throw e;}
  return {apiVersion:FOURWEEK_DELIVERY.API_VERSION,staged:staged,
    workerConfigured:fourweekWorkerConfigured_(),job:fourweekJobPublic_(fourweekCurrentJob_())};
}

// The Apps Script editor requires a one-time authorization for installable triggers.
// Running this by hand validates the permission but sends no email and leaves no trigger.
function fourweekAuthorizeDelivery(){
  assertAuthorized_();
  const job=fourweekCurrentJob_();
  if(job&&job.status==='RUNNING')throw new Error('Do not change trigger authorization during an active delivery.');
  const created=fourweekEnsureWorkerTrigger_();
  if(created)fourweekRemoveWorkerTriggers_();
  return {ok:true,apiVersion:FOURWEEK_DELIVERY.API_VERSION,message:'Delivery trigger authorization is ready. No emails sent.'};
}

function fourweekCurrentJob_(){
  const f=getOptionalSingleFile_(getAppFolder_(),FOURWEEK_DELIVERY.CURRENT_JOB_FILE);
  if(!f)return null;
  const job=JSON.parse(f.getBlob().getDataAsString('UTF-8'));
  if(job.schema!==FOURWEEK_DELIVERY.API_VERSION||!Array.isArray(job.rows))
    throw new Error('Delivery journal is invalid. No sends permitted.');
  return job;
}
function fourweekSaveJob_(job){
  job.updatedAt=new Date().toISOString();
  const app=getAppFolder_(),f=getOptionalSingleFile_(app,FOURWEEK_DELIVERY.CURRENT_JOB_FILE);
  const bytes=JSON.stringify(job);
  if(f)f.setContent(bytes);else app.createFile(FOURWEEK_DELIVERY.CURRENT_JOB_FILE,bytes,'application/json');
}
function fourweekArchiveJob_(job){
  if(!job)return;
  if(job.status!=='COMPLETE')
    throw new Error('Active delivery journal cannot be replaced.');
  const app=getAppFolder_(),it=app.getFoldersByName(FOURWEEK_DELIVERY.HISTORY_FOLDER);
  const history=it.hasNext()?it.next():app.createFolder(FOURWEEK_DELIVERY.HISTORY_FOLDER);
  if(it.hasNext())throw new Error('Duplicate delivery history folders.');
  const name='delivery_'+job.id+'.json';
  if(!getOptionalSingleFile_(history,name))history.createFile(name,JSON.stringify(job),'application/json');
}
function fourweekJobPublic_(job){
  if(!job)return null;
  const counts={queued:0,inFlight:0,sent:0,uncertain:0};
  const unresolved=[];
  job.rows.forEach(function(r){
    if(r.status==='QUEUED')counts.queued++;
    if(r.status==='IN_FLIGHT')counts.inFlight++;
    if(r.status==='SENT')counts.sent++;
    if(r.status==='UNCERTAIN'){
      counts.uncertain++;
      if(unresolved.length<FOURWEEK_DELIVERY.MAX_LOG_ERRORS)
        unresolved.push({studentKey:r.studentKey,studentName:r.studentName,
          error:r.error||'Send outcome requires review.'});
    }
  });
  return {id:job.id,status:job.status,createdAt:job.createdAt,updatedAt:job.updatedAt,
    total:job.rows.length,counts:counts,unresolved:unresolved,
    excludedStudentKeys:job.excludedStudentKeys||[],message:job.message||'',
    lastRunAt:job.lastRunAt||'',apiVersion:FOURWEEK_DELIVERY.API_VERSION};
}
function fourweekDeliveryStatus(){
  assertAuthorized_();
  return {apiVersion:FOURWEEK_DELIVERY.API_VERSION,workerConfigured:fourweekWorkerConfigured_(),
    job:fourweekJobPublic_(fourweekCurrentJob_())};
}
function fourweekWorkerConfigured_(){
  return ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()===FOURWEEK_DELIVERY.WORKER);
}
function fourweekEnsureWorkerTrigger_(){
  const existing=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()===FOURWEEK_DELIVERY.WORKER);
  if(existing.length>1)throw new Error('Multiple delivery workers configured. Check Apps Script triggers before sending.');
  if(existing.length)return false;
  ScriptApp.newTrigger(FOURWEEK_DELIVERY.WORKER).timeBased().everyMinutes(1).create();
  return true;
}
function fourweekRemoveWorkerTriggers_(){
  ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()===FOURWEEK_DELIVERY.WORKER)
    .forEach(t=>ScriptApp.deleteTrigger(t));
}
function fourweekJobFingerprint_(data){
  return sha256Text_(JSON.stringify(data.messages.map(r=>[r.student_key,r.message_sha256])));
}
function fourweekAlreadySent_(){
  return new Set(readSendLog_().filter(r=>
    (r.mode==='LIVE'||r.mode==='RECONCILED')&&r.status==='SENT')
    .map(r=>String(r.student_key)+'|'+String(r.report_sha256).toLowerCase()));
}

// This RPC returns quickly. It DOES NOT send the whole class in a browser request.
function fourweekSendLive(request){
  assertAuthorized_();request=request||{};
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(10000))throw new Error('Another delivery action is running. Check delivery status.');
  try{
    const existing=fourweekCurrentJob_();
    if(existing&&existing.status!=='COMPLETE')
      throw new Error('An earlier delivery job requires completion/review. No new batch started.');
    const pf=fourweekPreflight(request);fourweekGuard_(request,pf);
    const rows=pf.rows.filter(r=>r.sendable);
    if(!rows.length||!pf.canSendLive)throw new Error('No eligible unsent students or insufficient recipient quota.');
    if(request.approval!=='CONFIRM_LIVE_SEND_V2')throw new Error('Final teacher approval is required.');
    const data=fourweekRead_();
    const job={schema:FOURWEEK_DELIVERY.API_VERSION,id:Utilities.getUuid(),
      sourceFingerprint:fourweekJobFingerprint_(data),status:'RUNNING',
      createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),
      excludedStudentKeys:pf.rows.filter(r=>!r.included).map(r=>r.studentKey),
      rows:rows.map(r=>({studentKey:r.studentKey,studentName:r.studentName,
        messageSha256:r.messageSha256,status:'QUEUED',attemptId:'',error:''})),
      message:'Delivery queued; server worker continues independently of the browser.',lastRunAt:''};
    // Install first: a denied trigger authorization must not create a stranded live job.
    fourweekEnsureWorkerTrigger_();
    try{
      // Historical jobs are archived before a new record overwrites the current pointer.
      if(existing)fourweekArchiveJob_(existing);
      fourweekSaveJob_(job);
    }catch(e){fourweekRemoveWorkerTriggers_();throw e;}
    return {ok:true,queued:rows.length,job:fourweekJobPublic_(job),
      message:'Delivery job started. The page can be closed; no browser connection is needed.'};
  }finally{lock.releaseLock();}
}

function fourweekWorkerIdentity_(){
  const expected=getConfig_().teacherEmail;
  const actual=String(Session.getEffectiveUser().getEmail()||'').trim().toLowerCase();
  if(!actual||actual!==expected)throw new Error('Delivery worker account mismatch.');
}
// Time-driven triggers can have a blank ActiveUser. EffectiveUser MUST match the teacher.
function fourweekDeliveryWorker(){
  fourweekWorkerIdentity_();
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(1000))return {ok:true,busy:true};
  try{
    let job=fourweekCurrentJob_();
    if(!job||job.status!=='RUNNING'){
      try{fourweekRemoveWorkerTriggers_();}catch(_ignored){}
      return {ok:true,idle:true};
    }
    // If the previous execution died after a send began, its outcome is unknowable.
    // It must NEVER be retried automatically.
    const receiptSet=fourweekAlreadySent_();
    job.rows.filter(r=>r.status==='IN_FLIGHT').forEach(r=>{
      if(receiptSet.has(r.studentKey+'|'+r.messageSha256)){
        r.status='SENT';r.error='';
      }else{
        r.status='UNCERTAIN';
        r.error='Previous execution ended during email delivery. Verify in Gmail before deciding next action.';
      }
    });
    job.lastRunAt=new Date().toISOString();
    fourweekSaveJob_(job);
    let data;
    try{
      data=fourweekRead_(true);
      if(fourweekJobFingerprint_(data)!==job.sourceFingerprint)
        throw new Error('Prepared JSON changed during delivery.');
    }catch(e){
      job.status='PAUSED';job.message='Source data cannot be verified: '+safeError_(e);
      fourweekSaveJob_(job);
      try{fourweekRemoveWorkerTriggers_();}catch(_ignored){}
      return {ok:false,paused:true};
    }
    const byId=new Map(data.messages.map(r=>[r.student_key,r]));
    const c=getConfig_();
    let processed=0;
    for(const r of job.rows){
      if(processed>=FOURWEEK_DELIVERY.MAX_PER_RUN)break;
      if(r.status!=='QUEUED')continue;
      const raw=byId.get(r.studentKey);
      // Recheck signed content even after a Drive file was manually edited.
      const currentHash=raw?sha256Text_(raw.student_key+'\n'+raw.to+'\n'+raw.bcc.join(',')+'\n'+raw.htmlBody):'';
      if(!raw||String(raw.message_sha256)!==r.messageSha256||currentHash!==r.messageSha256
        ||raw.identity_verified!==true||!isValidEmail_(raw.to)
        ||raw.bcc.some(e=>!isValidEmail_(e))){
        job.status='PAUSED';job.message='Staged student email changed. No further sends.';
        fourweekSaveJob_(job);break;
      }
      // Recheck durable historical receipts immediately before each email.
      if(fourweekAlreadySent_().has(r.studentKey+'|'+r.messageSha256)){
        r.status='SENT';fourweekSaveJob_(job);continue;
      }
      const bcc=dedupeEmails_(raw.bcc.filter(e=>e.toLowerCase()!==raw.to.toLowerCase()));
      if(MailApp.getRemainingDailyQuota()<1+bcc.length){
        job.status='PAUSED';job.message='Insufficient email recipient quota; queued students have not been attempted.';
        fourweekSaveJob_(job);break;
      }
      // Persist the in-flight marker BEFORE calling MailApp.
      r.status='IN_FLIGHT';r.attemptId=Utilities.getUuid();r.attemptAt=new Date().toISOString();
      fourweekSaveJob_(job);
      const args={to:raw.to,subject:raw.subject,body:raw.textBody,
        htmlBody:raw.htmlBody,name:c.teacherDisplayName};
      if(bcc.length)args.bcc=bcc.join(',');
      let sendError=null;
      try{MailApp.sendEmail(args);}catch(e){sendError=e;}
      if(sendError){
        // MailApp exceptions are not proof that the provider did NOT accept the message.
        r.status='UNCERTAIN';r.error='Mail provider outcome uncertain: '+safeError_(sendError);
        fourweekSaveJob_(job);
      }else{
        try{
          appendSendLog_({course:'Algebra 1',unit:0,studentKey:r.studentKey,
            reportSha256:r.messageSha256},'LIVE',raw.to,bcc.join('|'),'SENT','');
          r.status='SENT';r.error='';fourweekSaveJob_(job);
        }catch(e){
          // A successful MailApp return + failed receipt write is still uncertain.
          r.status='UNCERTAIN';r.error='MailApp returned success, but receipt journal failed: '+safeError_(e);
          fourweekSaveJob_(job);
        }
      }
      processed++;
    }
    if(job.status==='RUNNING'&&!job.rows.some(r=>r.status==='QUEUED')){
      job.status=job.rows.some(r=>r.status==='UNCERTAIN')?'NEEDS_REVIEW':'COMPLETE';
      job.message=job.status==='COMPLETE'?'All queued messages recorded as sent.':'Some deliveries need manual reconciliation; no automatic retries.';
      fourweekSaveJob_(job);
    }
    if(job.status!=='RUNNING'){
      // A cleanup failure is harmless: later worker ticks are inert.
      try{fourweekRemoveWorkerTriggers_();}catch(e){}
    }
    return {ok:true,job:fourweekJobPublic_(job)};
  }finally{lock.releaseLock();}
}

function fourweekResumeDelivery(){
  assertAuthorized_();
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(10000))throw new Error('Delivery worker is busy; retry after checking status.');
  try{
    const job=fourweekCurrentJob_();
    if(!job||job.status!=='PAUSED')throw new Error('There is no paused delivery to resume.');
    if(!job.rows.some(r=>r.status==='QUEUED'))
      throw new Error('No queued rows remain; resolve uncertain outcomes instead.');
    const data=fourweekRead_();
    if(fourweekJobFingerprint_(data)!==job.sourceFingerprint)
      throw new Error('Prepared JSON changed; cannot safely resume.');
    fourweekEnsureWorkerTrigger_();
    job.status='RUNNING';job.message='Teacher resumed only the remaining queued messages.';
    fourweekSaveJob_(job);
    return {ok:true,job:fourweekJobPublic_(job)};
  }finally{lock.releaseLock();}
}

// Explicit repair for a trigger accidentally removed while a queued job is active.
function fourweekRestoreWorker(){
  assertAuthorized_();
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(10000))throw new Error('Delivery worker is busy.');
  try{
    const job=fourweekCurrentJob_();
    if(!job||job.status!=='RUNNING')throw new Error('No running job needs a worker.');
    fourweekEnsureWorkerTrigger_();
    return {ok:true,job:fourweekJobPublic_(job),workerConfigured:fourweekWorkerConfigured_()};
  }finally{lock.releaseLock();}
}

// Optional manual evidence reconciliation, never an automatic resend.
// Teacher must inspect Sent and explicitly confirm the matching exact student message.
function fourweekConfirmSentAfterReview(studentKey,reference){
  assertAuthorized_();
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(10000))throw new Error('Delivery worker is busy.');
  try{
    const job=fourweekCurrentJob_();
    if(!job||job.status!=='NEEDS_REVIEW')throw new Error('No unresolved delivery job is ready for reconciliation.');
    const r=job.rows.find(x=>x.studentKey===String(studentKey||'')&&x.status==='UNCERTAIN');
    if(!r)throw new Error('Select a student with an uncertain outcome.');
    if(!/^[A-Za-z0-9_-]{8,100}$/.test(String(reference||'')))
      throw new Error('Enter the Gmail sent-message ID as verification evidence.');
    // A supplied Gmail ID is teacher attestation, not independently verified by the sender.
    appendSendLog_({course:'Algebra 1',unit:0,studentKey:r.studentKey,
      reportSha256:r.messageSha256},'RECONCILED','','','SENT','Confirmed by teacher in Gmail: '+reference);
    r.status='SENT';r.error='';r.reviewReference=reference;
    if(!job.rows.some(x=>x.status==='UNCERTAIN')){
      job.status='COMPLETE';job.message='All messages recorded as sent, including teacher-reviewed evidence.';
    }
    fourweekSaveJob_(job);
    return {ok:true,job:fourweekJobPublic_(job)};
  }finally{lock.releaseLock();}
}
