import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {bangkokToday,getDeadline,milestone,mailPayload,createMailHandler} from '../lib/mail-alerts.mjs';
const row=(id,owner='a',overrides={})=>({id,num:id,company:'A',type:'other',owner,importDate:'2023-12-31',done:false,...overrides});
const owners=[{id:'a',name:'A',active:true,email:'secret@example.invalid'},{id:'b',name:'B',active:true},{id:'c',name:'C',active:false}];
test('mail API authenticates before querying DB, excludes private fields, current owner, effective deadline and closed work',async()=>{
 assert.equal(bangkokToday(new Date('2026-12-17T17:00:00Z')),'2026-12-18');
 assert.equal(getDeadline(row('a','a',{type:'3',importDate:'2026-08-31'})).due,'2027-02-28');
 assert.equal(getDeadline(row('b','a',{type:'70',importDate:'2024-02-29',extensions:[{until:'2028-03-01'}]})).due,'2027-02-28');
 assert.equal(getDeadline(row('c','a',{type:'70',importDate:'2024-02-29',extensions:[{until:'2028-03-01'}],yearExtensions:[{until:'2029-02-28'}]})).due,'2028-03-01');
 assert.equal(getDeadline(row('d','a',{yearExtensions:[{until:'2028-12-31'}]})).due,'2028-12-31');
 assert.deepEqual([16,15,8,7,2,1,0,-1,-7,-8].map(milestone),[null,'before15','before15','before7','before7','before1','due',null,null,null]);
 const data={officers:owners,records:[row('A'),row('B','b'),row('C','c'),row('D','a',{done:true}),row('E','a',{yearExtensions:[{until:'2028-12-31'}]}),row('F','a',{note:'do not share',evidence:'private example'}),row('LATE','a',{importDate:'2023-12-17'}),row('DUE','a',{importDate:'2023-12-18'})],logs:[{secret:'hidden'}]};
 let loads=0;
 const token='a'.repeat(64);
 const make=auth=>new Request('https://example.test/api/mail-alerts',{headers:auth?{authorization:auth}:{}});
 const h=createMailHandler({token,now:()=>new Date('2026-12-18T05:00:00Z'),load:async()=>{loads++;return {payload:JSON.stringify(data)}}});
 assert.equal((await h(make())).status,401);
 assert.equal((await h(make('Bearer wrong'))).status,401);assert.equal(loads,0);
 const response=await h(make('Bearer '+token));assert.equal(response.status,200);
 const body=await response.json();assert.equal(body.alerts.length,4);assert.equal(body.alerts[0].phase,'due');assert(!body.alerts.some(a=>a.num==='LATE'));assert.equal(body.alerts.find(a=>a.num==='A').phase,'before15');
 assert.equal(body.alerts.find(a=>a.num==='B').ownerId,'b');assert.equal(body.officers[0].email,undefined);
 assert.equal(body.alerts.find(a=>a.num==='F').note,undefined);assert.equal(body.logs,undefined);
 assert(!JSON.stringify(body).includes(token));
 const before=mailPayload(data,'2026-12-18').alerts.find(a=>a.num==='A').key;
 data.records[0].owner='b';
 assert.notEqual(mailPayload(data,'2026-12-18').alerts.find(a=>a.num==='A').key,before);
 assert.equal((await createMailHandler({token:'',load:async()=>{throw Error()}})(make())).status,503);
});

test('Apps Script plans approved recipients only, dedupes stages and digests, rejects invalid addresses',async()=>{
 const code=await readFile(new URL('../google-apps-script/Code.gs',import.meta.url),'utf8');
 const context=vm.createContext({assert,Date,Map,Set,JSON,Utilities:{formatDate:()=> '2026-12-18'}});
 vm.runInContext(code+`
 const key1='a'.repeat(64),key2='b'.repeat(64),key3='c'.repeat(64),key4='d'.repeat(64);
 const a=(key,ownerId)=>({key,ownerId,num:'100',type:'อื่น ๆ',due:'2026-12-31',remaining:13});
 const payload={asOf:'2026-12-18',officers:[{id:'a',name:'A',active:true},{id:'b',name:'B',active:true},{id:'c',name:'C',active:true},{id:'d',name:'D',active:false}],alerts:[a(key1,'a'),a(key2,'a'),a(key3,'b'),a(key4,'c'),a(key1,'d')]};
 const map=new Map([['a',{email:'a@example.com',enabled:true}],['b',{email:'a@example.com',enabled:false}],['c',{email:'x@example.com,y@example.com',enabled:true}],['d',{email:'d@example.com',enabled:true}]]);
 assert.equal(validEmail_('a@example.com'),true);assert.equal(validEmail_('x@example.com,y@example.com'),false);assert.equal(validEmail_('a@example.invalid'),false);
 const plan=plan_(payload,map,historyState_([],payload.asOf));assert.equal(plan.groups.size,1);assert.equal(plan.groups.get('a@example.com').length,2);
 const logs=[['2026-12-17','time','a@example.com','AUTO','ส่งแล้ว',1,JSON.stringify([key1]),'']];
 const plan2=plan_(payload,map,historyState_(logs,payload.asOf));assert.equal(plan2.groups.get('a@example.com').length,1);
 const todayLog=[...logs,['2026-12-18','time','a@example.com','AUTO','กำลังส่ง / ตรวจสอบ',1,JSON.stringify([key2]),'']];
 assert.equal(plan_(payload,map,historyState_(todayLog,payload.asOf)).groups.size,0);
 map.set('a',{email:'new@example.com',enabled:true});
 assert.equal(plan_(payload,map,historyState_(todayLog,payload.asOf)).groups.get('new@example.com').length,2);
 assert.equal(textCell_('=X()'),"'=X()");
 `,context);
});

test('Apps Script automatic send uses approved digest, persists reservation and does not resend after same-day run',async()=>{
 const code=await readFile(new URL('../google-apps-script/Code.gs',import.meta.url),'utf8');
 const sent=[],history=[];
 const opts=new Map([['AUTO_SEND','TRUE'],['SITE_URL','https://demo.netlify.app']]);
 const sh={appendRow:r=>history.push(r),getLastRow:()=>history.length+1,getRange:(r,c)=>({setValue:v=>{history[r-2][c-1]=v}})};
 const context=vm.createContext({assert,sent,history,opts,sh,Date,Map,Set,JSON,
 PropertiesService:{getScriptProperties:()=>({getProperty:k=>opts.get(k)??null})},
 SpreadsheetApp:{flush(){}},LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
 MailApp:{getRemainingDailyQuota:()=>10,sendEmail:x=>{assert.equal(history.at(-1)[4],'กำลังส่ง / ตรวจสอบ');sent.push(x)}},
 Utilities:{formatDate:()=> '2026-12-18 08:30:00'},Logger:{log(){}}
 });
 vm.runInContext(code+`
 getSheet_=(name)=>sh;
 const payload={asOf:'2026-12-18',officers:[{id:'a',name:'A',active:true}],alerts:[{key:'a'.repeat(64),ownerId:'a',num:'A1',company:'A',type:'มาตรา 70',due:'2026-12-20',kind:'120 วัน',remaining:2},{key:'b'.repeat(64),ownerId:'a',num:'A2',company:'A',type:'อื่น ๆ',due:'2026-12-18',kind:'3 ปี',remaining:0},{key:'d'.repeat(64),ownerId:'a',num:'LATE',company:'A',type:'อื่น ๆ',due:'2026-12-17',kind:'3 ปี',remaining:-1}]};
 refreshPlan_=()=>{const h=historyState_(history,payload.asOf);return {payload,history:h,plan:plan_(payload,new Map([['a',{email:'a@example.com',enabled:true}]]),h)}};
 runDailyMail();runDailyMail();
 assert.equal(sent.length,1);assert.equal(history.length,1);assert.equal(history[0][4],'ส่งแล้ว');assert.equal(sent[0].to,'a@example.com');assert(sent[0].body.includes('A1'));assert(sent[0].body.includes('A2'));assert(!sent[0].body.includes('LATE'));
 opts.set('AUTO_SEND','FALSE');payload.alerts.push({...payload.alerts[0],key:'c'.repeat(64)});runDailyMail();assert.equal(sent.length,1);
 `,context);
});
