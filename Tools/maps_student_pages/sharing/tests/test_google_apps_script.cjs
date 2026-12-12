const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const vm=require('node:vm');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'..','MAPS_Student_Viewers.gs'),'utf8');
const NAME='__MAPS_Student_Pages', DATA='__MAPS_Student_Data';
function iterator(arr){let i=0;return{hasNext:()=>i<arr.length,next:()=>arr[i++]};}
function user(email){return{getEmail:()=>email};}
function folder(name,id,parent){
 const f={name,id,parent,files:[],folders:[],viewers:[],editors:[],access:'PRIVATE',
 getName(){return this.name},getId(){return this.id},getOwner(){return user('owner@school.org')},
 getParents(){return iterator(this.parent?[this.parent]:[])},getSharingAccess(){return this.access},
 getFolders(){return iterator(this.folders)},getFoldersByName(name){return iterator(this.folders.filter(f=>f.name===name))},getViewers(){return this.viewers.map(user)},
 getEditors(){return this.editors.map(user)},getFilesByName(x){return iterator(this.files.filter(y=>y.name===x))},
 addViewer(email){this.viewers.push(email);this.adds=(this.adds||0)+1}};
 return f;
}
function fixture(){
 const my=folder('My Drive','ROOT',null), parent=folder('~Curriculum','CUR',my);
 my.folders=[parent];
 const root=folder(NAME,'1NxCNboJvEA2bgT9l8g8Zet4dRiDgrqRo',parent);
 const data=folder(DATA,'1JoQTrks3n2UAe8ZhnixowytDZGX907lg',parent);
 parent.folders=[root,data];
 const s1=folder('Test_Ada_100001','F1',root);const s2=folder('Test_Ben_100002','F2',root);
 root.folders=[s1,s2];
 const manifest={schema:'maps-student-folder-viewers/1',destination:NAME,
  source:'CPM_Tools/app/portfolio_contacts.py::contacts_for_students',
  verified_contact_file_sha256:'a'.repeat(64),
  entries:[{student_id:'100001',student_name:'Ada Test',folder_name:s1.name,status:'ready',
    student_email:'ada@school.org',guardian_emails:['parent@example.org'],support_emails:['staff@school.org']},
    {student_id:'100002',student_name:'Ben Test',folder_name:s2.name,status:'missing_verified_contact',
     student_email:'',guardian_emails:[],support_emails:[]}]};
 const file={name:'maps_student_folder_viewers.json',getBlob(){return{getDataAsString:()=>JSON.stringify(manifest)}}};data.files=[file];
 const properties={}; let driveAuthorized=true;let authCalls=0;const folders={[root.id]:root,[data.id]:data};
 const context={
  DriveApp:{Access:{PRIVATE:'PRIVATE'},getRootFolder:()=>my,getFolderById:(id)=>{if(!folders[id])throw Error('Unknown folder');return folders[id]}},
  Session:{getEffectiveUser:()=>user('owner@school.org')},
  Utilities:{DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},
   computeDigest:(_,s)=>[...crypto.createHash('sha256').update(s).digest()].map(b=>b>127?b-256:b)},
  PropertiesService:{getScriptProperties:()=>({getProperty:(k)=>properties[k],setProperty:(k,v)=>properties[k]=v,deleteProperty:(k)=>delete properties[k]})},
  ScriptApp:{AuthMode:{FULL:'FULL'},requireScopes:(mode,scopes)=>{
   authCalls++;assert.equal(mode,'FULL');assert.deepEqual(Array.from(scopes),['https://www.googleapis.com/auth/drive']);
   if(!driveAuthorized)throw Error('Drive OAuth consent missing');
  }},
  LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{}})},
  Logger:{log:()=>{}}
 };
 vm.createContext(context);vm.runInContext(src,context);
 return {context,root,data,s1,s2,parent,manifest,properties,authorize:(x)=>{driveAuthorized=x},getAuthCalls:()=>authCalls};
}
function check(){
 let f=fixture(),p=f.context.mapsPreviewStudentViewers();
 assert.equal(p.activeFolders,2);assert.equal(p.eligibleStudents,1);
 assert.equal(p.pendingViewerGrants,3);assert.equal(p.studentsNeedingContactReview,1);
 assert.equal(f.s1.adds||0,0,'preview MUST NOT share');
 assert.throws(()=>f.context.mapsApplyStudentViewers(),/NOT APPROVED/);
 assert.ok(f.getAuthCalls()>0,'apply must check full Drive OAuth before building plan');
 f.properties['MAPS_SHARE_APPROVAL']='SHARE:'+p.digest;
 let a=f.context.mapsApplyStudentViewers();
 assert.equal(a.appliedViewerGrants,3);assert.equal(f.s1.viewers.length,3);
 assert.equal(f.s2.viewers.length,0);
 assert.equal(f.context.mapsPreviewStudentViewers().pendingViewerGrants,0);
 f.context.mapsApplyStudentViewers();
 assert.equal(f.properties['MAPS_SHARE_APPROVAL'],undefined);
 assert.equal(f.s1.viewers.length,3,'idempotent');

 f=fixture(); p=f.context.mapsPreviewStudentViewers();
 f.properties.MAPS_SHARE_APPROVAL='SHARE:'+p.digest;
 f.authorize(false);
 assert.throws(()=>f.context.mapsApplyStudentViewers(),/Drive OAuth consent missing/);
 assert.equal(f.s1.viewers.length,0,'OAuth failure must block before any sharing');
 f.authorize(true);
 assert.equal(f.context.mapsAuthorizeDriveSharing().authorized,true);
 assert.equal(f.s1.viewers.length,0,'authorization-only function must not share');

 f=fixture();p=f.context.mapsPreviewStudentViewers();
 f.properties.MAPS_SHARE_APPROVAL='SHARE:'+p.digest;
 f.s1.addViewer=()=>{throw Error('You do not have permission to call DriveApp.Folder.addViewer. Required permissions: https://www.googleapis.com/auth/drive');};
 let blocked=f.context.mapsApplyStudentViewers();
 assert.equal(blocked.attempted,1,'missing Drive scope fails immediately, not 30 times');
 assert.equal(blocked.appliedViewerGrants,0);
 assert.equal(blocked.failures.length,1);

 f=fixture();f.s1.viewers=['stranger@other.org'];
 p=f.context.mapsPreviewStudentViewers();
 assert.ok(p.blockers.length);f.properties.MAPS_SHARE_APPROVAL='SHARE:'+p.digest;
 assert.throws(()=>f.context.mapsApplyStudentViewers(),/Permission blockers/);
 assert.equal(f.s1.adds||0,0);

 f=fixture();f.s2.viewers=['stale@other.org'];
 p=f.context.mapsPreviewStudentViewers();assert.ok(p.blockers.length,'skipped student viewer is unsafe');

 f=fixture();f.parent.access='ANYONE_WITH_LINK';
 assert.throws(()=>f.context.mapsPreviewStudentViewers(),/broad link/);

 f=fixture();f.manifest.entries[0].folder_name='Other_Ada_100001';
 assert.throws(()=>f.context.mapsPreviewStudentViewers(),/Missing or incorrectly named/);

 f=fixture();f.manifest.entries[0].guardian_emails=['not-an-email'];
 assert.throws(()=>f.context.mapsPreviewStudentViewers(),/Invalid proposed viewer email/);

 f=fixture();f.manifest.source='UNVERIFIED';
 assert.throws(()=>f.context.mapsPreviewStudentViewers(),/Unrecognized/);

 f=fixture();f.s1.viewers=['ada@school.org'];
 p=f.context.mapsPreviewStudentViewers();assert.equal(p.pendingViewerGrants,2);
 console.log('12 Apps Script safety and behavior tests passed');
}
check();
