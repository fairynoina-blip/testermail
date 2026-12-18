import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHandler} from '../lib/registry.mjs';
test('public database: arbitrary numbers, edit, transfer, close, explicit delete, validation, conflict',async()=>{
 let row=null;
 const repository={
  async load(){return row},
  async commit(current,next,payload){if((row?.revision||0)!==current)return false; row={revision:next,payload};return true}
 };
 const handle=createHandler(repository);
 const api=(body,origin='https://demo.test')=>handle(new Request('https://demo.test/api/state',{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json',origin}:{},...(body?{body:JSON.stringify(body)}:{})}));
 let r=await api();assert.equal(r.status,200);assert.equal((await r.json()).data,null);
 let data={officers:[{id:'a',name:'เจ้าหน้าที่ A',email:'a@example.invalid',active:true},{id:'b',name:'เจ้าหน้าที่ B',email:'b@example.invalid',active:true}],records:[{id:'d1',num:'000123456789',company:'บริษัท ตัวอย่าง จำกัด',type:'70',importDate:'2026-12-17',owner:'a',done:false,doneDate:'',evidence:'',note:'',history:[]}],logs:[]};
 r=await api({revision:0,data},'https://wrong.test');assert.equal(r.status,403);
 r=await api({revision:0,data});assert.equal(r.status,200);
 let saved=await r.json();assert.equal(saved.revision,1);assert.equal(saved.data.records[0].history.length,1);
 r=await api({revision:0,data});assert.equal(r.status,409);
 saved.data.records[0].owner='b';
 r=await api({revision:1,data:saved.data});assert.equal(r.status,200);
 saved=await r.json();assert.equal(saved.data.records[0].owner,'b');assert.match(saved.data.records[0].history[0].action,/โอน/);
 saved.data.records[0].done=true;saved.data.records[0].doneDate='2027-04-10';
 r=await api({revision:2,data:saved.data});assert.equal(r.status,200);
 r=await api();saved=await r.json();assert.equal(saved.data.records[0].done,true);assert.equal(saved.revision,3);
 saved.data.records[0].num='กข/001-2569 ABC';r=await api({revision:3,data:saved.data});assert.equal(r.status,200);
 saved=await r.json();assert.equal(saved.data.records[0].num,'กข/001-2569 ABC');
 saved.data.records.push({...saved.data.records[0],id:'d2'});r=await api({revision:4,data:saved.data});assert.equal(r.status,400);
 saved.data.records.pop();saved.data.records[0].num='';r=await api({revision:4,data:saved.data});assert.equal(r.status,400);
 r=await api();saved=await r.json();saved.data.officers[0].email='real@example.com';r=await api({revision:4,data:saved.data});assert.equal(r.status,400);
 r=await api();saved=await r.json();saved.data.records=[];
 r=await api({revision:4,data:saved.data});assert.equal(r.status,400);
 r=await api({revision:4,data:saved.data,deletedIds:['wrong']});assert.equal(r.status,400);
 r=await api({revision:4,data:saved.data,deletedIds:['d1']});assert.equal(r.status,200);
 saved=await r.json();assert.equal(saved.data.records.length,0);assert.equal(saved.revision,5);
 r=await api();assert.equal((await r.json()).data.records.length,0);
 r=await api({revision:4,data:saved.data,deletedIds:['d1']});assert.equal(r.status,409);
});

test('extensions persist approval history, independent dates, enforce chronological and 5-year cap, preserve legacy records',async()=>{
 let row=null;
 const h=createHandler({async load(){return row},async commit(current,next,payload){if((row?.revision||0)!==current)return false;row={revision:next,payload};return true}});
 const api=(body)=>h(new Request('https://demo.test/api/state',{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json',origin:'https://demo.test'}:{},...(body?{body:JSON.stringify(body)}:{})}));
 let data={officers:[{id:'a',name:'A',email:'',active:true}],records:[{id:'d1',num:'1',company:'A',type:'70',importDate:'2024-02-29',owner:'a',done:false,doneDate:'',evidence:'',note:'',history:[]}],logs:[]};
 let res=await api({revision:0,data});assert.equal(res.status,200);
 let saved=await res.json(),r=saved.data.records[0];
 assert.deepEqual(r.extensions,[]);assert.deepEqual(r.yearExtensions,[]);
 const app=(until,reference='หนังสือที่ 1')=>({until,approvedDate:'2024-06-20',reference,note:'ตามหนังสืออนุมัติ'});
 r.extensions=[app('2024-12-31'),app('2025-06-30','หนังสือที่ 2')];
 r.yearExtensions=[app('2029-02-28')];
 saved.data.records.push({...r,id:'d2',num:'2',type:'tariff',typeDetail:'พิกัด',extensions:[],yearExtensions:[]});
 res=await api({revision:1,data:saved.data});assert.equal(res.status,200);saved=await res.json();
 assert.equal(saved.data.records[0].extensions[1].reference,'หนังสือที่ 2');assert.equal(saved.data.records[0].yearExtensions[0].until,'2029-02-28');assert.match(saved.data.records[0].history[0].action,/ขยาย/);
 r=saved.data.records[0];r.yearExtensions[0].until='2029-03-01';assert.equal((await api({revision:2,data:saved.data})).status,400);
 r.yearExtensions[0].until='2029-02-28';r.extensions[1].until='2024-10-30';assert.equal((await api({revision:2,data:saved.data})).status,400);
 r.extensions[1].until='2025-06-30';r.extensions[1].reference=' ';assert.equal((await api({revision:2,data:saved.data})).status,400);
 r.extensions[1].reference='หนังสือที่ 2';saved.data.records[1].extensions=[app('2028-01-01')];assert.equal((await api({revision:2,data:saved.data})).status,400);
 saved.data.records[1].extensions=[];delete r.extensions;assert.equal((await api({revision:2,data:saved.data})).status,400);
 res=await api();saved=await res.json();assert.equal(saved.data.records[0].extensions.length,2);
 saved.data.records[0].extensions.pop();res=await api({revision:2,data:saved.data});assert.equal(res.status,200);assert.equal((await res.json()).data.records[0].extensions.length,1);
});
