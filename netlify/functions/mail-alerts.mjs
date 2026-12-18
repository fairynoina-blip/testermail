import {getDatabase} from '@netlify/database';
import {createMailHandler} from '../../lib/mail-alerts.mjs';
export const config={path:'/api/mail-alerts'};
export default async function handler(request){
 return createMailHandler({
  token:process.env.MAIL_ALERT_TOKEN,
  async load(){const db=getDatabase();const rows=await db.sql`SELECT payload FROM registry_state WHERE id=1`;return rows[0]||null}
 })(request);
}
