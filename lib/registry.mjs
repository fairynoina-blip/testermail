const responseHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Type':'application/json; charset=utf-8'};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:responseHeaders});
const safeStr=(v,n=2000)=>typeof v==='string'&&v.length<=n;
const isoDate=v=>safeStr(v,10)&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const unique=(xs,k)=>xs.every(x=>x&&typeof x==='object')&&new Set(xs.map(x=>x[k])).size===xs.length;
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const addMonths=(s,n)=>{const d=new Date(s+'T00:00:00Z'),i=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+n);d.setUTCDate(Math.min(i,new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate()));return d.toISOString().slice(0,10)};
const addDays=(s,n)=>new Date(Date.parse(s)+n*86400000).toISOString().slice(0,10);
const rightBase=r=>r.type==='70'?addDays(r.importDate,120):r.type==='3'?addMonths(r.importDate,6):null;
function validExtensions(r,key){
 const list=r[key]===undefined?[]:r[key];
 if(!Array.isArray(list)||list.length>20)return false;
 let prev=key==='extensions'?rightBase(r):addMonths(r.importDate,36);
 if(!prev&&list.length)return false;
 const max=key==='yearExtensions'?addMonths(r.importDate,60):null;
 return list.every(a=>{
  const ok=a&&typeof a==='object'&&isoDate(a.until)&&isoDate(a.approvedDate)&&safeStr(a.reference,500)&&a.reference.trim()&&safeStr(a.note,1000)&&a.until>prev&&(!max||a.until<=max);
  if(ok)prev=a.until;return !!ok
 });
}
const normalizeRecord=r=>({...r,typeDetail:r.typeDetail??'',extensions:r.extensions??[],yearExtensions:r.yearExtensions??[]});
const base={officers:[],records:[],logs:[]};
const email=s=>typeof s==='string'?s.trim().toLowerCase():'';
function validate(data){
 if(!data||!Array.isArray(data.officers)||!Array.isArray(data.records)||!Array.isArray(data.logs)||data.officers.length>50||data.records.length>250||data.logs.length>2000)return false;
 if(!unique(data.officers,'id')||!unique(data.records,'id')||!unique(data.records,'num'))return false;
 if(!data.officers.every(o=>o&&validId(o.id)&&safeStr(o.name,200)&&o.name.trim()&&safeStr(o.email,254)&&(!o.email||/@example\.invalid$/i.test(o.email))&&typeof o.active==='boolean'))return false;
 const addresses=data.officers.map(o=>email(o.email)).filter(Boolean);if(new Set(addresses).size!==addresses.length)return false;
 const owners=new Map(data.officers.map(o=>[o.id,o]));
 if(!data.records.every(r=>r&&validId(r.id)&&safeStr(r.num,100)&&r.num.trim().length>0&&r.num===r.num.trim()&&safeStr(r.company,300)&&['70','3','tariff','other'].includes(r.type)&&isoDate(r.importDate)&&r.importDate>='1900-01-01'&&r.importDate<='2200-12-31'&&safeStr(r.typeDetail??'',300)&&validExtensions(r,'extensions')&&validExtensions(r,'yearExtensions')&&owners.has(r.owner)&&(r.done||owners.get(r.owner).active)&&typeof r.done==='boolean'&&safeStr(r.note,3000)&&safeStr(r.evidence,1000)&&(r.done?isoDate(r.doneDate):r.doneDate===''||isoDate(r.doneDate))&&Array.isArray(r.history)&&r.history.length<=1000&&r.history.every(h=>h&&safeStr(h.action,2000)&&safeStr(h.at,40))))return false;
 if(!data.logs.every(l=>l&&safeStr(l.key,400)&&safeStr(l.num,100)&&safeStr(l.owner,200)&&safeStr(l.at,40)&&safeStr(l.message,2000)))return false;
 return true;
}
const fields=['num','company','type','typeDetail','importDate','owner','done','doneDate','evidence','note','extensions','yearExtensions'];
const changed=(a,b)=>fields.some(k=>JSON.stringify(a[k])!==JSON.stringify(b[k]));
function reconcile(old,proposed,identity,access,deletedIds=[]){
 if(access.kind!=='admin'){
  if(JSON.stringify(old.officers)!==JSON.stringify(proposed.officers))throw new Error('เฉพาะผู้ดูแลระบบเท่านั้นที่จัดการเจ้าหน้าที่');
  if(JSON.stringify(old.logs)!==JSON.stringify(proposed.logs))throw new Error('เฉพาะผู้ดูแลระบบเท่านั้นที่จำลองแจ้งเตือน');
 }
 const prior=new Map(old.records.map(r=>[r.id,normalizeRecord(r)]));
 const removed=old.records.filter(r=>!proposed.records.some(n=>n.id===r.id)).map(r=>r.id);
 if(!Array.isArray(deletedIds)||deletedIds.length!==new Set(deletedIds).size||removed.length!==deletedIds.length||removed.some(id=>!deletedIds.includes(id))||deletedIds.length>1)throw new Error('กรุณายืนยันการลบใบขนทีละรายการ');
 const now=new Date().toISOString();
 const actor=access.kind==='admin'?'ผู้ใช้งาน (ไม่ระบุตัวตน)':old.officers.find(o=>o.id===access.officerId)?.name||'เจ้าหน้าที่';
 const names=new Map(proposed.officers.map(o=>[o.id,o.name]));
 const records=proposed.records.map(raw=>{
  const p=prior.get(raw.id);
  // Older clients must not erase extension approvals by omitting the new fields.
  for(const k of ['extensions','yearExtensions'])if(p?.[k].length&&raw[k]===undefined)throw new Error('กรุณาโหลดเว็บไซต์เวอร์ชันใหม่ก่อนแก้ไขรายการที่มีการขยายระยะ');
  const r=normalizeRecord(raw);let changes=p?changed(p,r):true;
  if(access.kind==='officer'&&changes&&((p&&p.owner!==access.officerId)||r.owner!==access.officerId))throw new Error('แก้ไขได้เฉพาะงานที่รับผิดชอบ และไม่สามารถโอนงานเอง');
  let history=p?[...p.history]:[];
  if(changes){let action=p?'แก้ไขข้อมูล':'บันทึกใบขนสินค้า';if(p&&p.owner!==r.owner)action='โอนผู้รับผิดชอบจาก '+(names.get(p.owner)||p.owner)+' ถึง '+(names.get(r.owner)||r.owner);if(p){for(const k of ['extensions','yearExtensions'])if(JSON.stringify(p[k])!==JSON.stringify(r[k])){const label=k==='extensions'?'กำหนดสิทธิ':'กำหนด 3 ปี';const next=r[k].at(-1);action+=' | ปรับประวัติขยาย '+label+' ('+r[k].length+' ครั้ง'+(next?' ถึง '+next.until:'')+')'}}if(p&&p.done!==r.done)action+=(r.done?' | ปิดงาน':' | เปิดติดตามอีกครั้ง');history.unshift({at:now,action:action+' โดย '+actor});}
  return {id:r.id,...Object.fromEntries(fields.map(k=>[k,r[k]])),extensions:r.extensions.map(({until,approvedDate,reference,note})=>({until,approvedDate,reference,note})),yearExtensions:r.yearExtensions.map(({until,approvedDate,reference,note})=>({until,approvedDate,reference,note})),history:history.slice(0,1000)};
 });
 const logMap=new Map(old.logs.map(l=>[l.key,l]));
 for(const l of proposed.logs){if(!logMap.has(l.key))logMap.set(l.key,{key:l.key,num:l.num,owner:l.owner,message:l.message,at:now})}
 return {officers:proposed.officers.map(({id,name,email,active})=>({id,name,email,active})),records,logs:[...logMap.values()].sort((a,b)=>b.at.localeCompare(a.at)).slice(0,2000)};
}

export function createHandler(repository){
 return async request=>{
  try{
   if(!['GET','POST'].includes(request.method))return json({error:'Method not allowed'},405);
   if(request.method==='POST'){
    const origin=request.headers.get('origin');
    if(!origin||origin!==new URL(request.url).origin)return json({error:'Unauthorized origin'},403);
    if(!request.headers.get('content-type')?.includes('application/json'))return json({error:'Unsupported content type'},415);
   }
   const row=await repository.load();
   const old=row?JSON.parse(row.payload):base;
   const revision=row?.revision||0;
   const user={role:'admin',officerId:null};
   if(request.method==='GET')return json({data:row?old:null,revision,user});
   const raw=await request.text();
   if(raw.length>1500000)return json({error:'ข้อมูลเกินขนาดที่กำหนด'},413);
   let input;try{input=JSON.parse(raw)}catch{return json({error:'ข้อมูลไม่ถูกต้อง'},400)}
   if(!Number.isInteger(input.revision)||input.revision!==revision)return json({error:'มีคนแก้ข้อมูลก่อนหน้า กรุณาโหลดข้อมูลใหม่แล้วลองอีกครั้ง',conflict:true},409);
   if(!validate(input.data))return json({error:'กรุณาตรวจสอบข้อมูล เลขที่ใบขนไม่ซ้ำ วันที่ขยายต้องต่อจากกำหนดเดิม กำหนด 3 ปีขยายรวมไม่เกิน 5 ปี และกรอกข้อมูลหนังสืออนุมัติให้ครบ'},400);
   let next;try{next=reconcile(old,input.data,{id:'anonymous'},{kind:'admin'},input.deletedIds===undefined?[]:input.deletedIds)}catch(e){return json({error:e.message},400)}
   const nextRevision=revision+1;
   const committed=await repository.commit(revision,nextRevision,JSON.stringify(next));
   if(!committed)return json({error:'มีผู้บันทึกพร้อมกัน กรุณาลองอีกครั้ง',conflict:true},409);
   return json({data:next,revision:nextRevision,user});
  }catch(e){console.error('registry:',e?.name||'Error');return json({error:'เชื่อมต่อฐานข้อมูลไม่ได้ กรุณาตรวจสอบการตั้งค่า Netlify Database หรือลองใหม่'},503)}
 }
}
