import {createHash,timingSafeEqual} from 'node:crypto';
const DAY=86400000;
const iso=d=>d.toISOString().slice(0,10);
const parse=s=>new Date(s+'T00:00:00Z');
export function bangkokToday(now=new Date()){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bangkok',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const get=t=>parts.find(p=>p.type===t).value;
 return get('year')+'-'+get('month')+'-'+get('day');
}
const addDays=(s,n)=>iso(new Date(parse(s).getTime()+n*DAY));
const addMonths=(s,n)=>{const d=parse(s),i=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+n);d.setUTCDate(Math.min(i,new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate()));return iso(d)};
const dayDiff=(a,b)=>Math.round((parse(a)-parse(b))/DAY);
const latest=(r,k,fallback)=>r[k]?.at(-1)?.until||fallback;
const names={'70':'มาตรา 70','3':'ประเภท 3 ภาค 4','tariff':'ปัญหาพิกัด','other':'อื่น ๆ'};
export function getDeadline(r){
 const year=latest(r,'yearExtensions',addMonths(r.importDate,36));
 const right=r.type==='70'?latest(r,'extensions',addDays(r.importDate,120)):r.type==='3'?latest(r,'extensions',addMonths(r.importDate,6)):null;
 return right&&right<=year?{due:right,kind:r.type==='70'?'120 วัน / ขยายระยะ':'6 เดือน / ขยายระยะ'}:{due:year,kind:'3 ปี / ขยายระยะ'};
}
export function milestone(n){
 if(!Number.isInteger(n)||n<0||n>15)return null;
 if(n>=8)return 'before15';
 if(n>=2)return 'before7';
 if(n===1)return 'before1';
 if(n===0)return 'due';
 return null;
}
const safeText=(v,n)=>String(v??'').replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim().slice(0,n);
export function mailPayload(data,asOf=bangkokToday()){
 const officers=data.officers.map(o=>({id:o.id,name:safeText(o.name,200),active:o.active===true}));
 const active=new Set(officers.filter(o=>o.active).map(o=>o.id));
 const alerts=[];
 for(const r of data.records){
  if(r.done||!active.has(r.owner))continue;
  const {due,kind}=getDeadline(r),remaining=dayDiff(due,asOf),phase=milestone(remaining);
  if(!phase)continue;
  // Includes owner and deadline so reassignment or a revised due date gets a fresh notice.
  const key=createHash('sha256').update(JSON.stringify([r.id,r.owner,due,phase])).digest('hex');
  alerts.push({key,ownerId:r.owner,num:safeText(r.num,100),company:safeText(r.company,150),type:names[r.type]||'อื่น ๆ',due,kind,remaining,phase});
 }
 alerts.sort((a,b)=>a.remaining-b.remaining||a.num.localeCompare(b.num));
 return {asOf,officers,alerts};
}
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'}});
const digest=x=>createHash('sha256').update(x).digest();
export function createMailHandler({load,token,now=()=>new Date()}){
 return async request=>{
  if(request.method!=='GET')return response({error:'Method not allowed'},405);
  if(typeof token!=='string'||token.length<32)return response({error:'Mail API is not configured'},503);
  const auth=request.headers.get('authorization')||'';
  if(!timingSafeEqual(digest(auth),digest('Bearer '+token)))return response({error:'Unauthorized'},401);
  try{
   const row=await load();
   if(!row)return response({error:'Registry is not initialized'},409);
   const data=JSON.parse(row.payload);
   return response(mailPayload(data,bangkokToday(now())));
  }catch(e){console.error('mail alerts:',e?.name||'Error');return response({error:'Unable to load registry'},503)}
 };
}
