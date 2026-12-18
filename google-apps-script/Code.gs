/**
 * ระบบติดตามใบขนสินค้า — Google Apps Script (V8)
 * สร้างจาก Google Sheet ส่วนตัวเท่านั้น ไม่ต้อง Deploy เป็น Web App
 * การตั้งค่าผู้รับจริงทำในชีตส่วนตัว ไม่รับอีเมลจากหน้าเว็บสาธารณะ
 */
const TZ = 'Asia/Bangkok';
const ROSTER = 'ผู้รับอีเมล';
const HISTORY = 'ประวัติส่งเมล';
const PREVIEW = 'ตรวจสอบก่อนส่ง';
const LIMIT = 50;
const ROSTER_HEADERS = ['รหัสเจ้าหน้าที่ (ห้ามแก้)', 'ชื่อจากทะเบียน', 'สถานะในทะเบียน', 'อีเมลจริง (ส่วนตัว)', 'อนุญาตให้ส่ง'];
const LOG_HEADERS = ['วันตรวจสอบ', 'เวลาบันทึก', 'อีเมล', 'ประเภท', 'สถานะ', 'จำนวนใบขน', 'รหัสรายการแจ้งเตือน (ระบบ)', 'รายละเอียด'];
const PREVIEW_HEADERS = ['วันตรวจสอบ', 'รหัสเจ้าหน้าที่', 'ชื่อ', 'อีเมล', 'เลขที่ใบขน', 'ประเภท', 'ครบกำหนด', 'เหลือ/เกิน (วัน)', 'ผลตรวจสอบ'];

function onOpen() {
  SpreadsheetApp.getUi().createMenu('แจ้งเตือนใบขน')
    .addItem('1. เตรียมการตั้งค่า', 'setupMail')
    .addItem('2. อัปเดตรายชื่อเจ้าหน้าที่', 'syncOfficers')
    .addItem('3. ตรวจสอบก่อนส่ง (ไม่ส่งจริง)', 'previewAlerts')
    .addItem('4. ส่งอีเมลทดสอบ', 'sendTestEmail')
    .addItem('5. เปิดส่งอัตโนมัติทุกเช้า', 'installDailyTrigger')
    .addItem('ตรวจสอบและส่งตามกำหนดตอนนี้', 'runDailyMail')
    .addItem('หยุดส่งอัตโนมัติ', 'disableMail')
    .addToUi();
}
function props_() { return PropertiesService.getScriptProperties(); }
function getSheet_(name, headers) {
  const id=props_().getProperty('SPREADSHEET_ID');
  if(!id)throw new Error('กรุณารัน setupMail จาก Google Sheet ก่อน');
  const book=SpreadsheetApp.openById(id);
  let sh=book.getSheetByName(name);
  if(!sh){sh=book.insertSheet(name);sh.getRange(1,1,1,headers.length).setValues([headers]).setFontWeight('bold').setBackground('#e0edf9');sh.setFrozenRows(1)}
  else if(sh.getLastRow()===0){sh.getRange(1,1,1,headers.length).setValues([headers]);sh.setFrozenRows(1)}
  else if(sh.getRange(1,1,1,headers.length).getDisplayValues()[0].join('|')!==headers.join('|'))throw new Error('หัวตาราง '+name+' ไม่ตรง กรุณาคืนหัวตารางเดิม');
  return sh;
}
function setupMail() {
  const book=SpreadsheetApp.getActiveSpreadsheet();
  if(!book)throw new Error('เปิด Apps Script จากเมนู Extensions ใน Google Sheet');
  const p=props_();
  if(p.getProperty('SPREADSHEET_ID')&&p.getProperty('SPREADSHEET_ID')!==book.getId())throw new Error('โปรเจกต์นี้ผูกกับชีตอื่นอยู่แล้ว');
  p.setProperty('SPREADSHEET_ID',book.getId());
  book.setSpreadsheetTimeZone(TZ);
  if(!p.getProperty('MAIL_ALERT_TOKEN'))p.setProperty('MAIL_ALERT_TOKEN',Utilities.getUuid().replace(/-/g,'')+Utilities.getUuid().replace(/-/g,''));
  if(p.getProperty('AUTO_SEND')===null)p.setProperty('AUTO_SEND','FALSE');
  const sh=getSheet_(ROSTER,ROSTER_HEADERS);sh.getRange('A:A').setNumberFormat('@');sh.getRange('D:D').setNumberFormat('@');sh.setColumnWidth(1,190);sh.setColumnWidth(2,200);sh.setColumnWidth(3,120);sh.setColumnWidth(4,250);sh.setColumnWidth(5,135);
  const log=getSheet_(HISTORY,LOG_HEADERS);log.getRange('A:B').setNumberFormat('@');log.getRange('G:G').setNumberFormat('@');getSheet_(PREVIEW,PREVIEW_HEADERS);
  Logger.log('เตรียมชีตแล้ว เปิด Project Settings > Script properties เพื่อคัดลอก MAIL_ALERT_TOKEN และกำหนด SITE_URL กับ TEST_EMAIL');
}
function siteUrl_() {
  const url=String(props_().getProperty('SITE_URL')||'').trim().replace(/\/$/,'');
  // Only origin, HTTPS; rejects embedded credentials, paths, queries, redirects.
  if(!/^https:\/\/[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(url))throw new Error('SITE_URL ต้องเป็น https://ชื่อเว็บ.netlify.app (ไม่ใส่ /api หรือ path)');
  return url;
}
function fetchAlerts_() {
  const token=props_().getProperty('MAIL_ALERT_TOKEN');
  if(!token||token.length<32)throw new Error('ไม่พบ MAIL_ALERT_TOKEN กรุณารัน setupMail');
  const response=UrlFetchApp.fetch(siteUrl_()+'/api/mail-alerts',{
    method:'get',headers:{Authorization:'Bearer '+token},followRedirects:false,muteHttpExceptions:true
  });
  const code=response.getResponseCode();
  if(code!==200)throw new Error('เชื่อม API ไม่สำเร็จ (HTTP '+code+') ตรวจ URL, token, การ Deploy และฐานข้อมูล');
  const payload=JSON.parse(response.getContentText());
  if(!/^\d{4}-\d{2}-\d{2}$/.test(payload.asOf)||!Array.isArray(payload.officers)||!Array.isArray(payload.alerts)||payload.officers.length>50||payload.alerts.length>250)throw new Error('รูปแบบข้อมูลไม่ถูกต้อง');
  return payload;
}
function locked_(fn) {
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))throw new Error('มีการทำงานอยู่ กรุณาลองใหม่');
  try{return fn()}finally{lock.releaseLock()}
}
function rows_(sh,width) {const n=sh.getLastRow();return n<2?[]:sh.getRange(2,1,n-1,width).getValues()}
function textCell_(s) {
  const v=String(s==null?'':s).replace(/[\x00-\x1f\x7f]/g,' ');
  return /^\s*[=+@-]/.test(v)?"'"+v:v;
}
function validEmail_(s) {return /^[A-Z0-9][A-Z0-9.!#$%&'*+/=?^_`{|}~-]*@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+$/i.test(s)&&s.length<=254&&!/@example\.invalid$/i.test(s)}
function recipientRows_(){
 const rows=rows_(getSheet_(ROSTER,ROSTER_HEADERS),5);
 const map=new Map();
 for(const row of rows){
  const id=String(row[0]||'').trim();if(!id)continue;
  if(map.has(id))throw new Error('พบรหัสเจ้าหน้าที่ซ้ำในชีตผู้รับอีเมล: ตรวจสอบก่อนส่ง');
  map.set(id,{name:String(row[1]||''),email:String(row[3]||'').trim().toLowerCase(),enabled:row[4]===true||String(row[4]).toUpperCase()==='TRUE'});
 }
 return map;
}
function syncRoster_(payload){
 const sh=getSheet_(ROSTER,ROSTER_HEADERS),rows=rows_(sh,5),found=new Map();
 rows.forEach((r,i)=>{const id=String(r[0]||'').trim();if(!id)return;if(found.has(id))throw new Error('พบรหัสเจ้าหน้าที่ซ้ำในชีตผู้รับอีเมล');found.set(id,i+2)});
 const seen=new Set();
 for(const o of payload.officers){
  if(typeof o.id!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(o.id)||seen.has(o.id))throw new Error('รหัสเจ้าหน้าที่ไม่ถูกต้อง');
  seen.add(o.id);
  const status=o.active?'ใช้งาน':'ไม่ใช้งาน';
  if(found.has(o.id))sh.getRange(found.get(o.id),2,1,2).setValues([[textCell_(o.name),status]]);
  else {const r=sh.getLastRow()+1;sh.getRange(r,1,1,5).setValues([[textCell_(o.id),textCell_(o.name),status,'',false]]);sh.getRange(r,5).insertCheckboxes().setValue(false)}
 }
 for(const [id,r] of found)if(!seen.has(id))sh.getRange(r,3).setValue('ไม่พบในทะเบียน');
 SpreadsheetApp.flush();
}
function syncOfficers(){return locked_(()=>{const payload=fetchAlerts_();syncRoster_(payload);Logger.log('อัปเดตรายชื่อ '+payload.officers.length+' คนแล้ว กรุณากรอกอีเมลจริงและติ๊กอนุญาตในชีตผู้รับอีเมล')})}
function dateKey_(v){
 return v instanceof Date?Utilities.formatDate(v,TZ,'yyyy-MM-dd'):String(v||'');
}
function historyState_(rows,asOf){
 const usedToday=new Set(), sent=new Set();
 for(const row of rows){
  if(row[3]!=='AUTO')continue;
  const to=String(row[2]||'').toLowerCase();
  // Treat reservations and uncertain results as consumed; never blindly retry email.
  if(dateKey_(row[0])===asOf)usedToday.add(to);
  try{for(const key of JSON.parse(String(row[6]||'[]')))sent.add(to+'|'+key)}catch(e){throw new Error('ประวัติส่งเมลเสียหาย กรุณาตรวจสอบก่อนส่ง')}
 }
 return {usedToday,sent};
}
function plan_(payload,recipients,history){
 const active=new Map(payload.officers.filter(o=>o.active===true).map(o=>[o.id,o.name]));
 const groups=new Map(),preview=[];
 for(const a of payload.alerts){
  if(!active.has(a.ownerId)||!/^[a-f0-9]{64}$/.test(a.key)||!/^\d{4}-\d{2}-\d{2}$/.test(a.due)||!Number.isInteger(a.remaining)||a.remaining<0||a.remaining>15)continue;
  const o=recipients.get(a.ownerId);
  let reason='พร้อมส่ง';
  if(!o||!o.enabled)reason='ยังไม่ได้อนุญาต';
  else if(!validEmail_(o.email))reason='อีเมลไม่ถูกต้อง';
  else if(history.sent.has(o.email+'|'+a.key))reason='เคยส่ง/จองส่งช่วงนี้แล้ว';
  else if(history.usedToday.has(o.email))reason='ผู้รับนี้มีรายการส่งวันนี้แล้ว';
  else {
   if(!groups.has(o.email))groups.set(o.email,[]);
   groups.get(o.email).push(a);
  }
  preview.push([payload.asOf,a.ownerId,active.get(a.ownerId),o?.email||'',a.num,a.type,a.due,a.remaining,reason]);
 }
 return {groups,preview};
}
function refreshPlan_(){
 const payload=fetchAlerts_();syncRoster_(payload);
 const history=historyState_(rows_(getSheet_(HISTORY,LOG_HEADERS),8),payload.asOf);
 const plan=plan_(payload,recipientRows_(),history);
 const preview=getSheet_(PREVIEW,PREVIEW_HEADERS);
 if(preview.getLastRow()>1)preview.getRange(2,1,preview.getLastRow()-1,PREVIEW_HEADERS.length).clearContent();
 if(plan.preview.length)preview.getRange(2,1,plan.preview.length,PREVIEW_HEADERS.length).setValues(plan.preview.map(row=>row.map(textCell_)));
 return {payload,history,plan};
}
function previewAlerts(){return locked_(()=>{const result=refreshPlan_();Logger.log('พร้อมส่ง '+result.plan.groups.size+' อีเมล — ยังไม่มีการส่งจริง ดูชีตตรวจสอบก่อนส่ง')})}
function now_(){return Utilities.formatDate(new Date(),TZ,'yyyy-MM-dd HH:mm:ss')}
function thaiDate_(s){const [y,m,d]=s.split('-');return d+'/'+m+'/'+(Number(y)+543)}
function remaining_(n){return n===0?'ครบกำหนดวันนี้':n<0?'เกินกำหนด '+(-n)+' วัน':'เหลือ '+n+' วัน'}
function message_(alerts){
 const lines=alerts.map((a,i)=>(i+1)+'. เลขใบขน: '+a.num+' | '+a.type+'\n   บริษัท: '+(a.company||'—')+'\n   ครบกำหนด '+thaiDate_(a.due)+' ('+a.kind+') — '+remaining_(a.remaining));
 return 'เรียน เจ้าหน้าที่ผู้รับผิดชอบ\n\nรายการใบขนสินค้าที่ต้องตรวจสอบ '+alerts.length+' รายการ\n\n'+lines.join('\n\n')+'\n\nเปิดทะเบียน: '+siteUrl_()+'\nกรุณาตรวจสอบข้อมูลกับเอกสารที่เกี่ยวข้อง\n\nระบบติดตามระยะเวลาใบขนสินค้า';
}
function sendTestEmail(){
 return locked_(()=>{
  const mail=String(props_().getProperty('TEST_EMAIL')||'').trim().toLowerCase();
  if(!validEmail_(mail))throw new Error('กำหนด TEST_EMAIL ใน Script properties ให้เป็นอีเมลของคุณก่อน');
  const payload=fetchAlerts_(); // Test checks the token as well.
  if(MailApp.getRemainingDailyQuota()<1)throw new Error('โควตาส่งอีเมลไม่เพียงพอ');
  const sh=getSheet_(HISTORY,LOG_HEADERS);
  sh.appendRow([payload.asOf,now_(),mail,'TEST','กำลังส่ง',0,'[]','ทดสอบการเชื่อมต่อเท่านั้น']);const row=sh.getLastRow();SpreadsheetApp.flush();
  try{MailApp.sendEmail({to:mail,subject:'ทดสอบระบบแจ้งเตือนใบขนสินค้า',body:'การเชื่อมต่อทะเบียนและ Gmail สำเร็จ\nวันที่ '+thaiDate_(payload.asOf)+'\nไม่มีข้อมูลใบขนจริงในอีเมลทดสอบ\nเว็บไซต์: '+siteUrl_(),name:'ระบบติดตามใบขนสินค้า'});sh.getRange(row,5).setValue('ส่งแล้ว')}
  catch(e){sh.getRange(row,5).setValue('ไม่ยืนยันผลส่ง');throw new Error('ส่งทดสอบไม่สำเร็จหรือยืนยันผลไม่ได้ ตรวจสอบกล่องจดหมายและประวัติ')}
  Logger.log('ส่งอีเมลทดสอบแล้ว ตรวจกล่องจดหมายและ Spam');
 });
}
function runDailyMail(){
 return locked_(()=>{
  if(props_().getProperty('AUTO_SEND')!=='TRUE'){Logger.log('ปิดการส่งจริงอยู่');return}
  const {payload,history,plan}=refreshPlan_();
  const sh=getSheet_(HISTORY,LOG_HEADERS);
  const available=Math.max(0,Math.min(LIMIT-history.usedToday.size,MailApp.getRemainingDailyQuota()));
  let attempted=0,success=0,uncertain=0;
  for(const [to,alerts] of plan.groups){
   if(attempted>=available)break;
   // Reserve before sending so an interrupted run does not automatically send a duplicate.
   sh.appendRow([payload.asOf,now_(),to,'AUTO','กำลังส่ง / ตรวจสอบ',alerts.length,JSON.stringify(alerts.map(a=>a.key)),'รวมรายการต่อผู้รับ']);const row=sh.getLastRow();SpreadsheetApp.flush();attempted++;
   try{MailApp.sendEmail({to,subject:'แจ้งเตือนใบขนสินค้า '+alerts.length+' รายการ · '+thaiDate_(payload.asOf),body:message_(alerts),name:'ระบบติดตามใบขนสินค้า'});sh.getRange(row,5).setValue('ส่งแล้ว');success++}
   catch(e){sh.getRange(row,5).setValue('ไม่ยืนยันผลส่ง');uncertain++}
  }
  Logger.log('ส่งแล้ว '+success+' / ไม่ยืนยันผล '+uncertain+' / รอส่งหรือโควตา '+(plan.groups.size-attempted)+' ผู้รับ');
  if(uncertain)throw new Error('มีอีเมลไม่ยืนยันผล กรุณาตรวจประวัติและกล่องส่งของ Gmail ก่อนดำเนินการต่อ');
 });
}
function installDailyTrigger(){
 return locked_(()=>{
  // Validate connection, actual approved recipients and setup before enabling.
  const {payload}=refreshPlan_();
  const recipients=recipientRows_();
  if(!payload.officers.some(o=>o.active&&recipients.get(o.id)?.enabled&&validEmail_(recipients.get(o.id).email)))throw new Error('กรุณาเพิ่มผู้รับจริงและติ๊กอนุญาตอย่างน้อยหนึ่งคนก่อน');
  if(!rows_(getSheet_(HISTORY,LOG_HEADERS),8).some(r=>r[3]==='TEST'&&r[4]==='ส่งแล้ว'))throw new Error('กรุณาส่งอีเมลทดสอบให้สำเร็จก่อนเปิดอัตโนมัติ');
  for(const t of ScriptApp.getProjectTriggers())if(t.getHandlerFunction()==='runDailyMail')ScriptApp.deleteTrigger(t);
  ScriptApp.newTrigger('runDailyMail').timeBased().everyDays(1).atHour(8).inTimezone(TZ).create();
  props_().setProperty('AUTO_SEND','TRUE');
  Logger.log('เปิดส่งอัตโนมัติแล้ว ช่วง 08.00–09.00 น. เวลาไทย');
 });
}
function disableMail(){
 return locked_(()=>{
  props_().setProperty('AUTO_SEND','FALSE');
  for(const t of ScriptApp.getProjectTriggers())if(t.getHandlerFunction()==='runDailyMail')ScriptApp.deleteTrigger(t);
  Logger.log('หยุดการส่งอัตโนมัติแล้ว');
 });
}
