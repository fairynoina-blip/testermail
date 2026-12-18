import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import vm from 'node:vm';
test('register displays edit/delete, confirm deletion, no prohibited labels',async()=>{
 const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
 const script=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
 assert.doesNotMatch(html,/ระบบทดลองสาธารณะ|ผู้ทดลองทั่วไป/);
 assert.doesNotMatch(script,/ระบบทดลองสาธารณะ|ผู้ทดลองทั่วไป|ต้องขึ้นต้น DEMO-/);
 const objects=new Map();let posted;
 const querySelector=k=>{if(!objects.has(k))objects.set(k,{innerHTML:'',textContent:'',style:{},classList:{add(){},remove(){},toggle(){}},open:false,showModal(){this.open=true},close(){this.open=false}});return objects.get(k)};
 const context=vm.createContext({assert,console,Intl,Date,JSON,Map,Set,clearTimeout(){},setTimeout(){},document:{querySelector,addEventListener(){},body:{classList:{add(){},remove(){}}}},fetch:async(url,options)=>{
  posted=JSON.parse(options.body);
  return {ok:true,json:async()=>({data:posted.data,revision:posted.revision+1,user:{role:'admin'}})};
 }});
 const clean=script.replace(/loadState\(\);\s*$/,'');
 await vm.runInContext(clean+`
 (async()=>{
 data=seed();data.records[0].num='0000123/A ก';
 user={role:'admin'};initialized=true;revision=7;snapshot=JSON.stringify(data);
 const id=data.records[0].id;
 const generated=table(data.records,true,true);
 assert(generated.includes('data-delete="'+id+'"'));
 assert(generated.includes('data-edit="'+id+'"'));
 assert(generated.includes('0000123/A ก'));
 assert(!table(data.records,true,false).includes('data-delete'));
 assert.equal(data.records.length,8);
 confirmDelete(id);
 assert($('#dialogContent').innerHTML.includes('ยืนยันการลบ'));
 assert.equal(data.records.length,8);
 await $('#confirmDeleteBtn').onclick();
 assert.equal(data.records.length,7);
 assert.equal(revision,8);
 assert(!data.records.some(r=>r.id===id));
 assert(!activeAlerts().some(r=>r.id===id));
 })()
 `,context);
 assert.equal(posted.deletedIds.length,1);
 assert.equal(posted.data.records.length,7);
});

test('import preview preserves owner assignment, skips duplicate and invalid rows, checks expiry',async()=>{
 const script=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
 const objects=new Map();
 const querySelector=k=>{if(!objects.has(k))objects.set(k,{innerHTML:'',textContent:'',style:{},classList:{add(){},remove(){},toggle(){}},open:false,showModal(){this.open=true},close(){this.open=false}});return objects.get(k)};
 const context=vm.createContext({assert,console,Intl,Date,JSON,Map,Set,clearTimeout(){},setTimeout(){},document:{querySelector,addEventListener(){},body:{classList:{add(){},remove(){}}}}});
 const clean=script.replace(/loadState\(\);\s*$/,'');
 vm.runInContext(clean+`
 data=seed();
 const first=data.records[0].num;
 const row=(n,ownerName='')=>({row:2,num:n,company:'บริษัท ตัวอย่าง',importDate:'2026-12-18',ownerName,type:'',note:'',issues:[]});
 const planned=planImport({rows:[row(first,'เจ้าหน้าที่ A'),row('000001','เจ้าหน้าที่ A'),row('000002','เจ้าหน้าที่ใหม่'),row('000003','เจ้าหน้าที่ใหม่'),row('000004'),{...row('000005'),issues:['วันนำเข้าไม่ถูกต้อง']},row('000001','เจ้าหน้าที่ B')]},'70','b',true,data);
 assert.equal(planned.accepted.length,4);assert.equal(planned.skipped.length,3);assert.equal(planned.newNames.size,1);
 assert.equal(planned.accepted[0].ownerId,'a');assert.equal(planned.accepted[3].ownerId,'b');
 assert.equal(planned.accepted[1].ownerLabel,'เจ้าหน้าที่ใหม่');
 assert.equal(planImport({rows:[row('new','เจ้าหน้าที่ใหม่')]},'3','',false,data).accepted.length,0);
 assert.equal(planImport({rows:[row('new','เจ้าหน้าที่ A')]},'','',true,data).accepted.length,0);
 assert.equal(deadline({type:'70',importDate:'2026-12-18'}),'2027-04-17');
 assert.equal(deadline({type:'3',importDate:'2026-08-31'}),'2027-02-28');
 const r={type:'70',importDate:'2020-12-18',done:false};
 assert.equal(threeYearDue(r),'2023-12-18');assert.equal(threeYearLabel(r,'2023-12-17'),'ยังไม่เกินระยะ');assert.equal(threeYearLabel(r,'2023-12-18'),'ครบ 3 ปี');assert.equal(threeYearLabel(r,'2023-12-19'),'เกินระยะ');assert.equal(threeYearDays(r,'2023-12-19'),1);
 assert.equal(threeYearDue({importDate:'2024-02-29'}),'2027-02-28');
 const t={type:'70',importDate:'2026-12-18',done:false};
 assert.equal(overdueDays(t,'2027-04-22'),5);assert.equal(overdueDays(t,'2027-04-17'),0);
 assert.equal(overdueDays({...t,done:true,doneDate:'2027-04-20'},'2027-05-01'),3);
 assert.equal(overdueDays({...t,done:true,doneDate:'2027-04-15'},'2027-05-01'),0);
 assert(table(data.records,true,true).includes('ตรวจสอบ 3 ปี'));
 assert(table(data.records,true,true).includes('เกินกำหนด (วัน)'));
 `,context);
});

test('extension calculations keep two deadlines, track other categories and age',async()=>{
 const script=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
 const objects=new Map();
 const querySelector=k=>{if(!objects.has(k))objects.set(k,{innerHTML:'',textContent:'',style:{},classList:{add(){},remove(){},toggle(){}},open:false,showModal(){this.open=true},close(){this.open=false}});return objects.get(k)};
 const context=vm.createContext({assert,console,Intl,Date,JSON,Map,Set,clearTimeout(){},setTimeout(){},document:{querySelector,addEventListener(){},body:{classList:{add(){},remove(){}}}}});
 vm.runInContext(script.replace(/loadState\(\);\s*$/,'')+`
 const a=until=>({until,approvedDate:'2024-03-01',reference:'หนังสือที่ 1',note:'อนุมัติ'});
 const r={type:'70',importDate:'2024-02-29',extensions:[a('2025-01-01'),a('2027-12-31')],yearExtensions:[],done:false};
 assert.equal(baseRightDue(r),'2024-06-28');assert.equal(rightDue(r),'2027-12-31');assert.equal(deadline(r),'2027-02-28');
 r.yearExtensions=[a('2029-02-28')];assert.equal(deadline(r),'2027-12-31');
 assert.equal(threeYearLabel(r,'2027-03-01'),'ครบ 3 ปีแล้ว · ขยายระยะ');assert.equal(threeYearLabel(r,'2029-03-01'),'เกินระยะ');
 assert.equal(approvalError(r,'yearExtensions',[a('2029-03-01')]).includes('ไม่เกิน'),true);
 assert.equal(approvalError(r,'extensions',[a('2025-01-01'),a('2024-12-01')]).includes('ก่อนหน้า'),true);
 const t={type:'tariff',importDate:'2023-12-18',done:false,yearExtensions:[a('2028-12-18')]};
 assert.equal(deadline(t),'2028-12-18');assert.equal(overdueDays(t,'2028-12-20'),2);assert.equal(baseRightDue(t),null);
 assert.equal(deadline({...t,type:'other',yearExtensions:[]}),'2026-12-18');
 assert(extensionHistory({...r,id:'abc'}).includes('หนังสือที่ 1'));
 assert(typeOptions().includes('ปัญหาพิกัด'));
 `,context);
});
