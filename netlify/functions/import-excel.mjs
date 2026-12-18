import {readExcel, MAX_FILE} from '../../lib/excel-import.mjs';
export const config={path:'/api/import-excel'};
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export default async request=>{
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 if(request.headers.get('origin')!==new URL(request.url).origin)return json({error:'Unauthorized origin'},403);
 if(Number(request.headers.get('content-length')||0)>MAX_FILE)return json({error:'ไฟล์ต้องไม่เกิน 2 MB'},413);
 try{
  const b=Buffer.from(await request.arrayBuffer());
  if(b.length>MAX_FILE)return json({error:'ไฟล์ต้องไม่เกิน 2 MB'},413);
  // Parse only; no database writes until the separate user-confirmed save.
  return json(await readExcel(b));
 }catch(e){return json({error:e?.message||'นำเข้าไฟล์ Excel ไม่สำเร็จ'},400)}
};
