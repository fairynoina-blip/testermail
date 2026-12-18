import ExcelJS from 'exceljs';
const DAY=86400000, digits=s=>String(s).replace(/[๐-๙]/g,c=>'๐๑๒๓๔๕๖๗๘๙'.indexOf(c));
export const MAX_FILE=2*1024*1024;
function checkZip(buffer){
 if(buffer.length<22||buffer.length>MAX_FILE)throw new Error('ไฟล์ Excel ต้องมีขนาดไม่เกิน 2 MB');
 let e=-1;for(let i=buffer.length-22;i>=Math.max(0,buffer.length-65557);i--){if(buffer.readUInt32LE(i)===0x06054b50&&i+22+buffer.readUInt16LE(i+20)===buffer.length){e=i;break}}
 if(e<0||buffer.readUInt16LE(e+4)!==0||buffer.readUInt16LE(e+6)!==0)throw new Error('กรุณาเลือกไฟล์ Excel .xlsx ที่เปิดได้ปกติ');
 const entries=buffer.readUInt16LE(e+10), offset=buffer.readUInt32LE(e+16), size=buffer.readUInt32LE(e+12);
 if(entries>1500||offset+size>e)throw new Error('ไฟล์ Excel มีขนาดหรือโครงสร้างเกินกำหนด');
 let p=offset,total=0;
 for(let i=0;i<entries;i++){
  if(p+46>e||buffer.readUInt32LE(p)!==0x02014b50)throw new Error('โครงสร้างไฟล์ Excel ไม่ถูกต้อง');
  const len=buffer.readUInt32LE(p+24);total+=len;
  if(len>15*1024*1024||total>30*1024*1024||(buffer.readUInt16LE(p+8)&1))throw new Error('ไฟล์ Excel มีข้อมูลมากเกินกำหนดหรือมีการเข้ารหัส');
  p+=46+buffer.readUInt16LE(p+28)+buffer.readUInt16LE(p+30)+buffer.readUInt16LE(p+32);
 }
 if(p!==offset+size)throw new Error('โครงสร้างไฟล์ Excel ไม่ถูกต้อง');
}
function value(cell){
 let v=cell?.value;
 if(v&&typeof v==='object'&&!(v instanceof Date)){
  if('result' in v)v=v.result;
  else if(Array.isArray(v.richText))v=v.richText.map(t=>t.text||'').join('');
  else if(typeof v.text==='string')v=v.text;
  else v='';
 }
 return v;
}
function cellText(cell,identifier=false){
 const v=value(cell);
 if(v==null)return '';
 if(v instanceof Date)return v.toISOString().slice(0,10);
 if(identifier&&typeof v==='number'){
  if(!Number.isSafeInteger(v)||Math.abs(v)>=1e15)throw new Error('เลขใบขนเป็นตัวเลขยาวเกิน 15 หลักหรือมีทศนิยม ให้ตั้งเซลล์เป็น Text และกรอกใหม่');
  const fmt=String(cell.numFmt||'').split(';')[0];
  if(/^0+$/.test(fmt)&&v>=0)return String(v).padStart(fmt.length,'0');
 }
 return String(v).trim();
}
const monthsThai=['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
const shortThai=['มค','กพ','มีค','เมย','พค','มิย','กค','สค','กย','ตค','พย','ธค'];
function dateParts(y,m,d){
 y=Number(y);m=Number(m);d=Number(d);
 if(y>=2400&&y<=2700)y-=543;
 else if(y<100)y=y>=50?2500+y-543:2000+y;
 if(!Number.isInteger(y)||!Number.isInteger(m)||!Number.isInteger(d)||y<1900||y>2200||m<1||m>12||d<1||d>31)return null;
 const dt=new Date(Date.UTC(y,m-1,d));if(dt.getUTCFullYear()!==y||dt.getUTCMonth()!==m-1||dt.getUTCDate()!==d)return null;
 return dt.toISOString().slice(0,10);
}
export function parseImportDate(v,date1904=false){
 if(v instanceof Date&&!isNaN(v))return dateParts(v.getUTCFullYear(),v.getUTCMonth()+1,v.getUTCDate());
 if(typeof v==='number'&&Number.isFinite(v)&&v>=1&&v<365000){
  const serial=Math.floor(v), base=date1904?Date.UTC(1904,0,1):Date.UTC(1899,11,serial<60?31:30);
  if(!date1904&&serial===60)return null;
  const d=new Date(base+serial*DAY);return dateParts(d.getUTCFullYear(),d.getUTCMonth()+1,d.getUTCDate());
 }
 if(typeof v!=='string')return null;
 const s=digits(v).trim().replace(/พ\s*\.\s*ศ\s*\.?/g,'').replace(/ค\s*\.\s*ศ\s*\.?/g,'').replace(/\s+/g,' ').trim();
 let m=s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/);
 if(m)return dateParts(m[1],m[2],m[3]);
 m=s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?:[ T].*)?$/);
 if(m)return dateParts(m[3],m[2],m[1]);
 m=s.match(/^(\d{1,2})\s+([ก-๙.]+)\s+(\d{2}|\d{4})$/);
 if(m){const token=m[2].replace(/\./g,'');const n=monthsThai.indexOf(token)>=0?monthsThai.indexOf(token):shortThai.indexOf(token);if(n>=0)return dateParts(m[3],n+1,m[1])}
 return null;
}
const normalize=s=>String(s||'').toLowerCase().replace(/[\s._()（）:：*\-\/]+/g,'');
const aliases={
 importDate:['วันนำเข้า','วันที่นำเข้า','วันที่นำเข้าสินค้า','วันนำเข้าสินค้า','วันนำเข้าสินค้าขาเข้า','วันที่นำเข้าสินค้าขาเข้า','importdate','date'],
 num:['ใบขนสินค้าขาเข้า','เลขที่ใบขนสินค้าขาเข้า','เลขใบขนสินค้าขาเข้า','ใบขนสินค้า','เลขที่ใบขน','เลขใบขน','เลขที่ใบขนสินค้า','เลขใบขนสินค้า','declaration','declarationno','declarationnumber'],
 company:['บริษัท','ชื่อบริษัท','บริษัท2','บริษัทผู้นำเข้า','ชื่อบริษัทผู้นำเข้า','ผู้นำเข้า','ชื่อผู้นำเข้า','company','importer'],
 owner:['เจ้าหน้าที่ผู้รับผิดชอบ','เจ้าหน้าที่รับผิดชอบ','เจ้าหน้าที่','ชื่อเจ้าหน้าที่','ชื่อเจ้าหน้าที่ผู้รับผิดชอบ','ผู้รับผิดชอบ','ชื่อผู้รับผิดชอบ','officer','owner'],
 type:['ประเภทสิทธิ','ประเภทใบขน','ประเภทใบขนสินค้า','สิทธิ','ประเภท','type'],
 typeDetail:['รายละเอียดประเภท','รายละเอียดประเภทสิทธิ','รายละเอียดปัญหา','typedetail'],
 note:['หมายเหตุ','note','notes']
};
const headerLookup=new Map(Object.entries(aliases).flatMap(([k,vs])=>vs.map(v=>[normalize(v),k])));
function readHeaders(sheet){
 for(let r=1;r<=Math.min(sheet.rowCount,30);r++){
  const map={};
  sheet.getRow(r).eachCell((cell,col)=>{const key=headerLookup.get(normalize(cellText(cell)));if(key&&!map[key])map[key]=col});
  if(map.importDate&&map.num&&map.company)return {row:r,map};
 }
 return null;
}
function rightType(raw){
 let s=normalize(digits(raw));
 if(!s)return '';
 if(s==='70'||s==='2'||s.includes('มาตรา70')||s.includes('ม70'))return '70';
 if(s==='3'||s==='1'||s.includes('ประเภท3ภาค4')||s.includes('3ภาค4')||s.includes('ทัณฑ์บน'))return '3';
 if(s==='tariff'||s.includes('พิกัด'))return 'tariff';
 return 'other';
}
export async function readExcel(input){
 const buffer=Buffer.isBuffer(input)?input:Buffer.from(input);
 checkZip(buffer);
 const wb=new ExcelJS.Workbook();
 try{await wb.xlsx.load(buffer)}catch{throw new Error('เปิดไฟล์ Excel ไม่ได้ กรุณาบันทึกเป็น .xlsx แล้วลองใหม่')}
 let sheet,headers;
 for(let ws of wb.worksheets){const h=readHeaders(ws);if(h){sheet=ws;headers=h;break}}
 if(!sheet)throw new Error('ไม่พบหัวตาราง วันนำเข้า, ใบขนสินค้าขาเข้า, บริษัท (และเจ้าหน้าที่ผู้รับผิดชอบ) ใน 30 แถวแรก');
 const rows=[];const m=headers.map;
 for(let i=headers.row+1;i<=Math.min(sheet.rowCount,headers.row+1500);i++){
  const row=sheet.getRow(i);
  if(!Object.values(m).some(c=>value(row.getCell(c))!==null&&value(row.getCell(c))!==undefined&&String(value(row.getCell(c))).trim()!==''))continue;
  if(rows.length>=500)throw new Error('นำเข้าได้ครั้งละไม่เกิน 500 แถว กรุณาแบ่งไฟล์');
  const issues=[];let num='';
  try{num=cellText(row.getCell(m.num),true)}catch(e){issues.push(e.message)}
  const importDate=parseImportDate(value(row.getCell(m.importDate)),!!wb.properties.date1904);
  const company=cellText(row.getCell(m.company));
  const ownerName=m.owner?cellText(row.getCell(m.owner)):'';
  const typeRaw=m.type?cellText(row.getCell(m.type)):'';
  const type=rightType(typeRaw);
  const explicitDetail=m.typeDetail?cellText(row.getCell(m.typeDetail)):'';
  const typeDetail=explicitDetail||((type==='other'||type==='tariff')&&!['other','อื่นๆ','อื่น','tariff','ปัญหาพิกัด'].includes(normalize(typeRaw))?typeRaw:'');
  const note=m.note?cellText(row.getCell(m.note)):'';
  if(!num)issues.push('ไม่พบเลขที่ใบขน');else if(num.length>100)issues.push('เลขที่ใบขนยาวเกิน 100 ตัวอักษร');
  if(!importDate)issues.push('วันนำเข้าไม่ถูกต้อง');
  if(!company)issues.push('ไม่พบชื่อบริษัท');else if(company.length>300)issues.push('ชื่อบริษัทยาวเกิน 300 ตัวอักษร');
  if(ownerName.length>200)issues.push('ชื่อเจ้าหน้าที่ยาวเกิน 200 ตัวอักษร');
  if(typeDetail.length>300)issues.push('รายละเอียดประเภทยาวเกิน 300 ตัวอักษร');
  if(note.length>3000)issues.push('หมายเหตุยาวเกิน 3,000 ตัวอักษร');
  rows.push({row:i,num,importDate,company,ownerName,type:type||'',typeDetail,note,issues});
 }
 if(sheet.rowCount>headers.row+1500)throw new Error('ตารางมีแถวมากเกินกำหนด กรุณาแบ่งไฟล์และลบแถวว่างที่ไม่จำเป็น');
 if(!rows.length)throw new Error('ไม่พบรายการใบขนในไฟล์');
 return {sheet:sheet.name,hasOwner:!!m.owner,hasType:!!m.type,rows};
}
