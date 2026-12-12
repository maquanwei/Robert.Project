import { appFlows, inspectAppBlueprint, verifyManagedTarget } from './managed-apps.mjs';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
export function passwordHash(password,salt=randomBytes(16).toString('hex')){
  return salt+':'+scryptSync(password,salt,32).toString('hex');
}
export function matches(password,digest){
  if(!digest||typeof password!=='string')return false;
  const [salt]=digest.split(':');return timingSafeEqual(Buffer.from(digest),Buffer.from(passwordHash(password,salt)));
}
const ids=value=>Array.isArray(value)&&value.length<=5000 && value.every(x=>typeof x==='string' && x.length>0 && x.length<=250 && !/[\/\\]/.test(x) && x!=='.' && x!=='..');
const kinds=['assignService','addBlueprint','removeBlueprint'];
export function workflowStore({dir,demo,call}){
  mkdirSync(dir,{recursive:true,mode:0o700});
  const db=new DatabaseSync(join(dir,demo?'desk-demo.sqlite':'desk-live.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS staff(id TEXT PRIMARY KEY, data TEXT NOT NULL, secret TEXT);
    CREATE TABLE IF NOT EXISTS flows(id TEXT PRIMARY KEY,data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, actor TEXT, device TEXT, request TEXT, state TEXT, data TEXT, UNIQUE(actor,request));
    CREATE UNIQUE INDEX IF NOT EXISTS active_device ON jobs(device) WHERE state IN ('queued','running','waiting','uncertain');
    CREATE TABLE IF NOT EXISTS tickets(id TEXT PRIMARY KEY,actor TEXT, data TEXT);
    CREATE TABLE IF NOT EXISTS setup(id INTEGER PRIMARY KEY);`);
  const one=(tbl,id)=>{const r=db.prepare('SELECT data FROM '+tbl+' WHERE id=?').get(id);return r?JSON.parse(r.data):null;};
  const list=tbl=>db.prepare('SELECT data FROM '+tbl+' ORDER BY rowid DESC').all().map(x=>JSON.parse(x.data));
  function saveFlow(p){
    const id=p.id||randomUUID(),name=String(p.name||'').trim();
    if(String(id).startsWith('managed-app-'))fail('请在受管 App 目录中维护此授权');
    if(!name||!Array.isArray(p.steps)||!p.steps.length||p.steps.length>16||p.steps.some(s=>!kinds.includes(s.kind)||!ids([s.target])))fail('请填写流程名称，以及 1 至 16 个有效步骤');
    const flow={id,name,family:['Mac','iPad'].includes(p.family)?p.family:'',description:String(p.description||''),steps:p.steps.map(s=>({kind:s.kind,target:s.target,label:String(s.label||s.target)}))};
    db.prepare('INSERT OR REPLACE INTO flows VALUES(?,?)').run(id,JSON.stringify(flow));return flow;
  }
  function saveStaff(p){
    if(!/^[a-zA-Z0-9._-]{1,64}$/.test(p.id)||p.id==='admin'||!String(p.name||'').trim()||!ids(p.devices)||!ids(p.flows)||p.flows.some(x=>!one('flows',x)))fail('请检查登录名、姓名、设备和已授权的流程');
    const old=db.prepare('SELECT secret FROM staff WHERE id=?').get(p.id);
    if(!demo && ((!old?.secret&&!p.password)||(p.password&&p.password.length<12)))fail('新密码至少需要 12 个字符');
    const data={id:p.id,name:String(p.name).trim(),scope:String(p.scope||''),enabled:p.enabled!==false,devices:[...new Set(p.devices)],aliases:Object.fromEntries(p.devices.filter(id=>typeof p.aliases?.[id]==="string" && p.aliases[id]).map(id=>[id,p.aliases[id].slice(0,100)])),flows:[...new Set(p.flows)]};
    db.prepare('INSERT OR REPLACE INTO staff VALUES(?,?,?)').run(p.id,JSON.stringify(data),p.password?passwordHash(p.password):old?.secret||null);return data;
  }
  if(demo&&!db.prepare('SELECT 1 FROM setup').get()){
    db.exec('BEGIN');
    try{
      const flow=saveFlow({id:'register',family:'iPad',name:'配置门店收银 iPad',description:'分配门店管理服务，并应用收银设备的应用和设置。',steps:[{kind:'assignService',target:'builtin',label:'Apple Business'},{kind:'addBlueprint',target:'bp-1',label:'门店工作 iPad'}]});
      const work=saveFlow({id:'office',family:'Mac',name:'配置办公 Mac',description:'应用办公软件及会议室设置。',steps:[{kind:'addBlueprint',target:'bp-0',label:'员工办公 Mac'}]});
      saveStaff({id:'store',name:'林佳',scope:'浦东门店',devices:['DEMO28133','DEMO28131','DEMO28130'],aliases:{DEMO28133:'前台 1 号 iPad',DEMO28131:'移动收银 iPad',DEMO28130:'店长办公 Mac'},flows:[flow.id,work.id]});db.exec('INSERT INTO setup VALUES(1); COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  function registerApp(target,app,family){
    const pair=appFlows(target,app,family);
    if(list('flows').some(f=>f.app?.id===app.id && f.steps[0].target!==target))
      fail('此 App 已有专用预设集，请使用原预设集',409);
    const write=db.prepare('INSERT OR REPLACE INTO flows VALUES(?,?)');
    for(const flow of pair){
      const prior=one('flows',flow.id);
      if(prior?.app?.id && prior.app.id!==app.id)fail('预设集曾用于其他 App，请选用新的专用预设集',409);
      write.run(flow.id,JSON.stringify(flow));
    }
    return pair;
  }
  async function publishApp({target,family=''}){
    if(!ids([target])||!['','Mac','iPad'].includes(family))fail('请指定有效的预设集和适用平台');
    const id=await inspectAppBlueprint(call,target);
    const {data:app}=await call({method:'GET',path:'/v1/apps/'+encodeURIComponent(id)});
    if(app?.id!==id)fail('App 信息不一致',409);
    db.exec('BEGIN');
    try{const pair=registerApp(target,app,family);db.exec('COMMIT');return pair;}
    catch(e){db.exec('ROLLBACK');throw e;}
  }
  if(demo && !db.prepare('SELECT id FROM setup WHERE id=2').get()){
    db.exec('BEGIN');
    try{
      const pair=registerApp('bp-managed-pages',{id:'app-2',attributes:{name:'Pages'}},'');
      const u=one('staff','store');
      if(u)saveStaff({...u,flows:[...u.flows,...pair.map(f=>f.id)]});
      db.exec('INSERT INTO setup VALUES(2); COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  const publicStaff=id=>one('staff',id);
  const allowed=(u,j)=>u?.enabled && u.devices.includes(j.device)&&u.flows.includes(j.flowId);
  const persist=j=>{j.updated=new Date().toISOString();db.prepare('UPDATE jobs SET state=?,data=? WHERE id=?').run(j.state,JSON.stringify(j),j.id);};
  function submit(actor,{device,flowId,request}){
    const u=publicStaff(actor),flow=one('flows',flowId);
    if(!flow||!allowed(u,{device,flowId}))fail('此设备或流程未授权给当前账户',403);
    if(typeof request!=='string'||!/^[-a-zA-Z0-9]{12,80}$/.test(request))fail('请求标识无效');
    const old=db.prepare('SELECT data FROM jobs WHERE actor=? AND request=?').get(actor,request);
    if(old){const j=JSON.parse(old.data);if(j.device!==device||j.flowId!==flowId)fail('重复请求与原任务不符',409);return j;}
    const j={id:randomUUID(),actor,device,flowId,name:flow.name,family:flow.family,...(flow.app?{app:flow.app}:{}),steps:flow.steps.map(s=>({...s,state:'todo'})),state:'queued',created:new Date().toISOString()};
    try{db.prepare('INSERT INTO jobs VALUES(?,?,?,?,?,?)').run(j.id,actor,device,request,j.state,JSON.stringify(j));}
    catch(e){if(String(e.message).includes('UNIQUE'))fail('该设备已有进行中或待核对的任务',409);throw e;}
    return j;
  }
  const executing=new Set();
  async function relationship(j,s){
    if(s.kind==='assignService'){
      const r=await call({method:'GET',path:'/v1/orgDevices/'+encodeURIComponent(j.device)+'/relationships/assignedServer'});return r.data?.id===s.target;
    }
    const path='/v1/blueprints/'+encodeURIComponent(s.target)+'/relationships/orgDevices';
    let cursor;const seen=new Set();do{
      const r=await call({method:'GET',path,query:cursor?{cursor}:{}});
      if(!Array.isArray(r.data))throw Error('预设集成员列表格式异常');
      if(r.data.some(x=>x.id===j.device))return s.kind==='addBlueprint';
      cursor=r.meta?.paging?.nextCursor||(r.links?.next?new URL(r.links.next).searchParams.get('cursor'):null);
      if(cursor&&seen.has(cursor))throw Error('重复的分页游标');seen.add(cursor);
    }while(cursor);return s.kind==='removeBlueprint';
  }
  async function run(id){
    if(executing.has(id))return;executing.add(id);
    try{
      const j=one('jobs',id);if(!j||!['queued','running','waiting','uncertain'].includes(j.state))return;
      for(const s of j.steps){
        if(s.state==='done')continue;
        const u=publicStaff(j.actor),f=one('flows',j.flowId);
        if(!allowed(u,j)||!f||f.family!==j.family||f.app?.id!==j.app?.id||JSON.stringify(f.steps)!==JSON.stringify(j.steps.map(({kind,target,label})=>({kind,target,label})))){
          j.state='failed';j.message='授权或流程内容已变更，后续步骤已停止。';persist(j);return;
        }
        let sending=false;
        try{
          if(j.family && s.state==='todo'){const d=await call({method:'GET',path:'/v1/orgDevices/'+encodeURIComponent(j.device)});if(d.data?.attributes?.productFamily?.toLowerCase()!==j.family.toLowerCase())fail('流程与设备系列不匹配',409);}
          if(j.app){
            await inspectAppBlueprint(call,s.target,j.app.id);
            await verifyManagedTarget(call,j.device);
          }
          if(s.activity){
            const r=await call({method:'GET',path:'/v1/orgDeviceActivities/'+encodeURIComponent(s.activity)});
            const a=r.data?.attributes||{};
            if(a.status==='IN_PROGRESS'){j.state='waiting';persist(j);return;}
            if(a.status!=='COMPLETED'||a.subStatus!=='COMPLETED_WITH_SUCCESS')fail('苹果分配任务未成功 · '+(a.subStatus||a.status),409);
          }else if(s.state==='sending'||s.state==='uncertain'){
            if(!await relationship(j,s)){j.state='uncertain';s.state='uncertain';j.message='上次提交结果待核对，系统已暂停后续步骤。';persist(j);return;}
          }else if(!await relationship(j,s)){
            if(!allowed(publicStaff(j.actor),j)||JSON.stringify(one('flows',j.flowId)?.steps)!==JSON.stringify(f.steps))fail('授权已变更',403);
            s.state='sending';j.state='running';persist(j);sending=true;
            if(s.kind==='assignService'){
              const r=await call({method:'POST',path:'/v1/orgDeviceActivities',body:{data:{type:'orgDeviceActivities',attributes:{activityType:'ASSIGN_DEVICES'},relationships:{mdmServer:{data:{type:'mdmServers',id:s.target}},devices:{data:[{type:'orgDevices',id:j.device}]}}}}});
              if(!r.data?.id)throw Error('缺少苹果任务 ID');
              s.activity=r.data.id;s.state='waiting';j.state='waiting';persist(j);return;
            }
            await call({method:s.kind==='addBlueprint'?'POST':'DELETE',path:'/v1/blueprints/'+encodeURIComponent(s.target)+'/relationships/orgDevices',body:{data:[{type:'orgDevices',id:j.device}]}});
          }
          s.state='done';j.state='running';delete j.message;persist(j);
        }catch(e){
          if(s.activity && (!e.status || e.status===429 || e.status>=500)){j.state='waiting';j.message='等待重新读取苹果任务状态';}
          else if((sending||s.state==='sending'||s.state==='uncertain')&&(!e.status||e.status>=500||e.status===408)){s.state='uncertain';j.state='uncertain';j.message='提交结果待核对，请先重新查询。';}
          else {s.state='failed';j.state='failed';j.message=e.message;}
          persist(j);return;
        }
      }
      j.state='done';
      if(j.app)j.message=j.app.action==='install'?'已分配 App。自动安装的 App 将在设备联网后安装，手动安装的 App 可在 Apple 商务 App 中下载。':'已撤除此专用预设集的分配。其他来源仍分配此 App 时，设备会继续保留它。';
      persist(j);
    }finally{executing.delete(id);}
  }
  async function tick(){for(const r of db.prepare("SELECT id FROM jobs WHERE state IN ('queued','running','waiting') ORDER BY rowid").all())await run(r.id);}
  function jobs(actor){return (actor==='admin'?db.prepare('SELECT data FROM jobs ORDER BY rowid DESC LIMIT 200').all():db.prepare('SELECT data FROM jobs WHERE actor=? ORDER BY rowid DESC LIMIT 100').all(actor)).map(x=>JSON.parse(x.data));}
  function policy(){return {staff:list('staff'),flows:list('flows')};}
  function desk(actor){
    const user=publicStaff(actor);if(!user?.enabled)fail('账户已停用',403);
    return {user,flows:user.flows.map(id=>one('flows',id)).filter(Boolean),jobs:jobs(actor)};
  }
  function resolve(id,note){const j=one('jobs',id);if(j?.state!=='uncertain'||executing.has(id)||!String(note||'').trim())fail('仅可关闭已人工核对的待确认任务',409);j.state='closed';j.message='管理员核对记录：'+String(note).trim();persist(j);}
  function tickets(actor){return (actor==='admin'?db.prepare('SELECT data FROM tickets ORDER BY rowid DESC LIMIT 200').all():db.prepare('SELECT data FROM tickets WHERE actor=? ORDER BY rowid DESC LIMIT 100').all(actor)).map(x=>JSON.parse(x.data));}
  function requestTicket(actor,{device,reason,action}){const u=publicStaff(actor);if(!u?.enabled||!u.devices.includes(device))fail('设备未授权',403);if(!['丢失模式','远程锁定','抹掉设备'].includes(action)||!String(reason||'').trim())fail('请填写申请事项与原因');const r={id:randomUUID(),actor,device,reason:String(reason).trim().slice(0,2000),action,state:'待管理员处理',created:new Date().toISOString()};db.prepare('INSERT INTO tickets VALUES(?,?,?)').run(r.id,actor,JSON.stringify(r));return r;}
  function finishTicket(id,note){const r=one('tickets',id);if(!r||r.state!=='待管理员处理'||!String(note||'').trim())fail('需要待处理申请和处理说明');r.state='已回复';r.note=String(note).trim().slice(0,2000);r.updated=new Date().toISOString();db.prepare('UPDATE tickets SET data=? WHERE id=?').run(JSON.stringify(r),id);return r;}
  return {publishApp,tickets,requestTicket,finishTicket,resolve,saveFlow,saveStaff,publicStaff,policy,desk,submit,run,tick,jobs,job:id=>one('jobs',id),verify:(id,p)=>publicStaff(id)?.enabled&&matches(p,db.prepare('SELECT secret FROM staff WHERE id=?').get(id)?.secret)};
}
