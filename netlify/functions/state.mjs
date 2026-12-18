import {getDatabase} from '@netlify/database';
import {createHandler} from '../../lib/registry.mjs';
export const config = {path:'/api/state'};
export default async function handler(request){
 try{
  const db=getDatabase();
  const repository={
   async load(){
    const rows=await db.sql`SELECT revision,payload FROM registry_state WHERE id=1`;
    return rows[0]||null;
   },
   async commit(oldRevision,newRevision,payload){
    const rows=oldRevision===0
     ? await db.sql`INSERT INTO registry_state (id,revision,payload,updated_at) VALUES (1,${newRevision},${payload},now()) ON CONFLICT (id) DO NOTHING RETURNING revision`
     : await db.sql`UPDATE registry_state SET revision=${newRevision}, payload=${payload}, updated_at=now() WHERE id=1 AND revision=${oldRevision} RETURNING revision`;
    return rows.length===1;
   }
  };
  return createHandler(repository)(request);
 }catch(e){
  console.error('database initialization:',e?.name||'Error');
  return new Response(JSON.stringify({error:'ยังไม่สามารถเชื่อมต่อ Netlify Database'}),{status:503,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
 }
}
