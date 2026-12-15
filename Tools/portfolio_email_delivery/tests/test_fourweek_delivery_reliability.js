/* Synthetic, non-private Apps Script delivery regression tests.
   Run: node tests/test_fourweek_delivery_reliability.js
   No Google APIs, accounts, emails or external network connections are used. */
'use strict';
const fs=require('fs'),vm=require('vm'),crypto=require('crypto'),assert=require('assert'),path=require('path');
const source=fs.readFileSync(path.join(__dirname,'..','Code.gs'),'utf8');
const sha=x=>crypto.createHash('sha256').update(x,'utf8').digest('hex');
class File{
  constructor(name,text){this.name=name;this.text=text;this.trashed=false;}
  getName(){return this.name;}
  getBlob(){return {getDataAsString:()=>this.text};}
  setContent(t){this.text=t;return this;}
  setTrashed(v){this.trashed=v;}
}
class Folder{
  constructor(name,id){this.name=name;this.id=id;this.folders=[];this.files=[];this.trashed=false;}
  getId(){return this.id;}
  getName(){return this.name;}
  createFolder(n){const f=new Folder(n,'folder_'+(++nextId));this.folders.push(f);return f;}
  getFoldersByName(n){return iterator(this.folders.filter(f=>!f.trashed&&f.name===n));}
  getFolders(){return iterator(this.folders.filter(f=>!f.trashed));}
  getFilesByName(n){return iterator(this.files.filter(f=>!f.trashed&&f.name===n));}
  createFile(n,t){const f=new File(n,t);this.files.push(f);return f;}
  setTrashed(t){this.trashed=t;}
}
let nextId=0;const iterator=a=>{let i=0;return{hasNext:()=>i<a.length,next:()=>a[i++]};};
function csvParse(s){
  const out=[],row=[];let cell='',q=false;
  for(let i=0;i<s.length;i++){
    const c=s[i];
    if(q){if(c==='"'&&s[i+1]==='"'){cell+='"';i++;}else if(c==='"')q=false;else cell+=c;}
    else if(c==='"')q=true;
    else if(c===','){row.push(cell);cell='';}
    else if(c==='\n'){row.push(cell);out.push(row.splice(0));cell='';}
    else if(c!=='\r')cell+=c;
  }
  if(cell||row.length){row.push(cell);out.push(row);}
  return out;
}
function harness(){
  nextId=0;let quota=9999,triggerFailure=false,mailBehavior=null,uuid=0;
  const sent=[],triggers=[],root=new Folder('My Drive','root');
  const scriptApp={getProjectTriggers:()=>triggers.slice(),
    newTrigger:(fn)=>({timeBased:()=>({everyMinutes:(n)=>({create:()=>{
      if(triggerFailure)throw Error('Trigger permission missing');
      triggers.push({getHandlerFunction:()=>fn});
    }})})}),deleteTrigger:t=>{const ix=triggers.indexOf(t);if(ix>=0)triggers.splice(ix,1);}};
  const sandbox={
    console,
    Map,Set,JSON,Array,Date,Object,String,Number,RegExp,Error,
    PropertiesService:{getScriptProperties:()=>({getProperties:()=>({TEACHER_EMAIL:'teacher@example.invalid',TEACHER_DISPLAY_NAME:'Teacher'})})},
    Session:{getActiveUser:()=>({getEmail:()=> 'teacher@example.invalid'}),getEffectiveUser:()=>({getEmail:()=> 'teacher@example.invalid'})},
    DriveApp:{getRootFolder:()=>root},ScriptApp:scriptApp,
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{}})},
    MailApp:{getRemainingDailyQuota:()=>quota,sendEmail:msg=>{
      if(mailBehavior)mailBehavior(msg,sent);
      else sent.push(msg);
      quota-=1+String(msg.bcc||'').split(',').filter(Boolean).length;
    }},
    Utilities:{getUuid:()=> 'uuid_'+(++uuid),DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},
      computeDigest:(_algorithm,t)=>Array.from(crypto.createHash('sha256').update(String(t)).digest()).map(n=>n>127?n-256:n),
      parseCsv:csvParse},
    HtmlService:{},
  };
  vm.createContext(sandbox);vm.runInContext(source,sandbox);
  const makeData=(n=78)=>({schema:'cpm-portfolio-email-batch/2',delivery_status:'PREPARED_NOT_SENT',
    course:'Algebra 1',generated_at:'2026-12-14T12:00:00Z',student_count:n,
    messages:Array.from({length:n},(_,i)=>{
      const id=String(1000+i),to=`student${i}@example.invalid`,bcc=[`guardian${i}@example.invalid`];
      const folder_url=`https://drive.google.com/drive/folders/fakeStudentFolderId${i}`;
      const practice_url='https://school.example.invalid/algebra/practice';
      const htmlBody=`<p>Fictional student ${i}</p><a href="${folder_url}">Folder</a><a href="${practice_url}">Practice</a>`;
      const row={student_key:id,student_name:`Fictional Student ${i}`,to,bcc,period:'1st Hour',
        identity_verified:true,folder_url,practice_url,subject:'Algebra 1 · Learning Progress',
        htmlBody,textBody:'Fictional progress only'};
      row.message_sha256=sha(id+'\n'+to+'\n'+bcc.join(',')+'\n'+htmlBody);
      return row;
    })});
  return {sandbox,sent,triggers,root,makeData,sha,
    setQuota:v=>quota=v,setTriggerFailure:v=>triggerFailure=v,
    setMailBehavior:fn=>mailBehavior=fn,
    run:()=>sandbox.fourweekDeliveryWorker(),
    getJob:()=>sandbox.fourweekCurrentJob_(),
    load:n=>sandbox.fourweekLoadJson(JSON.stringify(makeData(n))),
    start:()=>{const pf=sandbox.fourweekPreflight({excludedStudentKeys:[]});return sandbox.fourweekSendLive({digest:pf.digest,excludedStudentKeys:[],approval:'CONFIRM_LIVE_SEND_V2'});}
  };
}
const tests=[];const test=(name,fn)=>tests.push({name,fn});
test('78-student batch is queued fast, completed by worker ticks and not duplicated',()=>{
  const h=harness();const pf=h.load(78);assert.equal(pf.sendableMessageCount,78);
  const queued=h.start();assert.equal(queued.queued,78);assert.equal(h.sent.length,0);
  assert.equal(h.triggers.length,1);
  const first=h.run();assert.equal(first.job.counts.sent,10);
  assert.equal(h.sent.length,10);
  for(let i=0;i<7;i++)h.run();
  assert.equal(h.sent.length,78);assert.equal(new Set(h.sent.map(x=>x.to)).size,78);
  assert.equal(h.getJob().status,'COMPLETE');assert.equal(h.triggers.length,0);
  assert.equal(h.sandbox.fourweekPreflight({excludedStudentKeys:[]}).sendableMessageCount,0);
  assert.throws(()=>h.start(),/No eligible|No eligible unsent/);
  h.run();assert.equal(h.sent.length,78);
});
test('loading different JSON while job is running is blocked',()=>{
  const h=harness();h.load(12);h.start();
  assert.throws(()=>h.load(13),/still running or requires review/);
});
test('teacher test is isolated from live sends',()=>{
  const h=harness();const pf=h.load(3);
  h.sandbox.fourweekSendTest({digest:pf.digest,excludedStudentKeys:[],studentKey:'1000'});
  assert.equal(h.sent.length,1);assert.equal(h.sent[0].to,'teacher@example.invalid');
  assert.equal(h.sandbox.fourweekPreflight({excludedStudentKeys:[]}).sendableMessageCount,3);
});
test('failed trigger authorization does not create a sending job',()=>{
  const h=harness();h.load(3);h.setTriggerFailure(true);
  assert.throws(()=>h.start(),/Trigger permission missing/);
  assert.equal(h.getJob(),null);assert.equal(h.sent.length,0);
});
test('mail provider ambiguity leaves an unresolved student and never auto-resends',()=>{
  const h=harness();h.load(12);h.start();let injected=false;
  h.setMailBehavior((msg,sent)=>{
    sent.push(msg);
    if(!injected){injected=true;throw Error('Response lost after MailApp accepted message');}
  });
  h.run();h.run();
  const job=h.getJob();assert.equal(job.status,'NEEDS_REVIEW');
  assert.equal(job.rows.filter(r=>r.status==='UNCERTAIN').length,1);
  const addresses=h.sent.map(x=>x.to);assert.equal(new Set(addresses).size,12);
  h.run();assert.equal(h.sent.length,12);
  assert.throws(()=>h.load(12),/still running or requires review/);
  assert.throws(()=>h.start(),/requires completion\/review/);
  assert.equal(h.sandbox.fourweekConfirmSentAfterReview('1000','gmailMock_123456').ok,true);
  assert.equal(h.getJob().status,'COMPLETE');
  assert.equal(h.sandbox.fourweekPreflight({excludedStudentKeys:[]}).sendableMessageCount,0);
});
test('previously in-flight message is not automatically retried',()=>{
  const h=harness();h.load(3);h.start();
  const job=h.getJob();job.rows[0].status='IN_FLIGHT';h.sandbox.fourweekSaveJob_(job);
  h.run();const after=h.getJob();assert.equal(after.status,'NEEDS_REVIEW');
  assert.equal(h.sent.length,2);assert.equal(after.rows[0].status,'UNCERTAIN');
});
test('quota pause and explicit queued-only resume preserve sent receipts',()=>{
  const h=harness();h.load(11);h.start();h.setQuota(5);
  h.run();assert.equal(h.getJob().status,'PAUSED');assert.equal(h.sent.length,2);
  h.setQuota(40);
  h.sandbox.fourweekResumeDelivery();h.run();
  assert.equal(h.getJob().status,'COMPLETE');assert.equal(h.sent.length,11);
});
test('existing historical LIVE receipts are respected without a new send',()=>{
  const h=harness();h.load(2);const pf=h.sandbox.fourweekPreflight({excludedStudentKeys:[]});
  const row=pf.rows[0];
  h.sandbox.appendSendLog_(row,'LIVE',row.to,'','SENT','');
  const refreshed=h.sandbox.fourweekPreflight({excludedStudentKeys:[]});
  assert.equal(refreshed.sendableMessageCount,1);
  assert.equal(refreshed.rows.filter(r=>r.alreadySent).length,1);
  assert.equal(h.sent.length,0);
});
test('selection digest mismatch blocks sends',()=>{
  const h=harness();h.load(2);
  assert.throws(()=>h.sandbox.fourweekSendLive({digest:'wrong',excludedStudentKeys:[],approval:'CONFIRM_LIVE_SEND_V2'}),/Recheck/);
  assert.equal(h.sent.length,0);assert.equal(h.getJob(),null);
});
test('worker refuses wrong effective account',()=>{
  const h=harness();h.load(2);h.start();
  h.sandbox.Session.getEffectiveUser=()=>({getEmail:()=> 'someoneelse@example.invalid'});
  assert.throws(()=>h.run(),/account mismatch/);assert.equal(h.sent.length,0);
});
test('status recovers after simulated browser disconnection',()=>{
  const h=harness();h.load(78);h.start();h.run();
  const status=h.sandbox.fourweekDeliveryStatus();
  assert.equal(status.job.counts.sent,10);assert.equal(status.job.counts.queued,68);
  for(let i=0;i<7;i++)h.run();
  assert.equal(h.sandbox.fourweekDeliveryStatus().job.status,'COMPLETE');
});
test('receipt exists for previous in-flight attempt: worker marks sent without duplication',()=>{
  const h=harness();h.load(3);h.start();
  const job=h.getJob(),r=job.rows[0],pref=h.sandbox.fourweekPreflight({excludedStudentKeys:[]});
  const row=pref.rows.find(x=>x.studentKey===r.studentKey);
  h.sandbox.appendSendLog_(row,'LIVE',row.to,'','SENT','');
  r.status='IN_FLIGHT';h.sandbox.fourweekSaveJob_(job);
  h.run();assert.equal(h.getJob().status,'COMPLETE');
  assert.equal(h.getJob().rows[0].status,'SENT');
  assert.equal(h.sent.length,2);
});
test('tampered private-staging email content pauses without sending',()=>{
  const h=harness();h.load(3);h.start();
  const app=h.root.folders[0],dir=app.folders.find(f=>f.name==='FourWeek Current JSON');
  const file=dir.files.find(f=>f.name==='current_fourweek_batch.json');
  const data=JSON.parse(file.text);data.messages[0].to='attacker@example.invalid';
  file.setContent(JSON.stringify(data));
  h.run();assert.equal(h.getJob().status,'PAUSED');assert.equal(h.sent.length,0);
});
test('missing recurring trigger can be restored for an existing job without re-authorization of a new batch',()=>{
  const h=harness();h.load(2);h.start();
  h.sandbox.fourweekRemoveWorkerTriggers_();
  assert.equal(h.triggers.length,0);
  h.sandbox.fourweekRestoreWorker();assert.equal(h.triggers.length,1);
  h.run();assert.equal(h.sent.length,2);
});
test('UI implements durable status and one normal live confirmation',()=>{
  const ui=fs.readFileSync(path.join(__dirname,'..','Index.html'),'utf8');
  assert(ui.includes('fourweekDeliveryStatus'));
  assert(ui.includes('fourweekJsonPanel'));
  assert(ui.includes('fwDeliveryBar'));
  assert(!ui.includes("prompt('Type LIVE SEND"));
  assert(ui.includes('CONFIRM_LIVE_SEND_V2'));
  const scripts=ui.match(/<script>[\s\S]*?<\/script>/g)||[];
  assert.equal(scripts.length,2);
  scripts.forEach(script=>new vm.Script(script.replace(/^<script>/,'').replace(/<\/script>$/,'')));
});
let passed=0;
for(const {name,fn} of tests){
  try{fn();passed++;console.log('PASS',name);}
  catch(e){console.error('FAIL',name,'\n',e.stack);process.exitCode=1;}
}
console.log(`${passed}/${tests.length} synthetic tests passed`);
