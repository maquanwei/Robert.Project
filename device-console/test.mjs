import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,writeFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPairSync, verify,randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { appleClient } from './apple.mjs';
import { workflowStore } from './workflow.mjs';
import { demoClient } from './demo.mjs';

function temp(t){const dir=mkdtempSync(join(tmpdir(),'device-console-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir;}
function fixture(t,wrap=c=>c){const dir=temp(t),call=wrap(demoClient(dir)),store=workflowStore({dir,demo:true,call});
  return {store,call,dir,start:(props={})=>store.submit('store',{device:'DEMO28133',flowId:'register',request:randomUUID(),...props})};}

test('员工只能提交已授权的设备和流程。重复提交返回原任务，进行中的同设备任务互斥',t=>{
  const {start,store}=fixture(t);assert.throws(()=>start({device:'DEMO28150'}),{status:403});assert.throws(()=>start({flowId:'missing'}),{status:403});
  const request=randomUUID();const j=start({request});assert.equal(start({request}).id,j.id);assert.throws(()=>start(),{status:409});assert.throws(()=>start({request,device:'DEMO28131'}),{status:409});assert.equal(store.jobs('store').length,1);
});
test('异步分配完成后才加入预设集，稍后重新打开数据库仍可恢复',async t=>{
  const {start,store,call,dir}=fixture(t);const j=start();await store.run(j.id);assert.equal(store.job(j.id).state,'waiting');assert.equal(store.job(j.id).steps[1].state,'todo');
  const recovered=workflowStore({dir,demo:true,call});await recovered.tick();assert.deepEqual(recovered.job(j.id).steps.map(s=>s.state),['done','done']);
  const r=call({method:'GET',path:'/v1/blueprints/bp-1/relationships/orgDevices'});assert.equal(r.data[0].id,'DEMO28133');
});
test('流程运行期间撤销授权或更新流程会阻止后续步骤',async t=>{
  const {start,store}=fixture(t);const j=start();await store.run(j.id);store.saveStaff({...store.publicStaff('store'),devices:[]});await store.run(j.id);
  assert.equal(store.job(j.id).state,'failed');assert.equal(store.job(j.id).steps[1].state,'todo');
});
test('流程在设备系列不相符时停止',async t=>{const {start,store}=fixture(t);const j=start({device:'DEMO28130'});await store.run(j.id);assert.equal(store.job(j.id).state,'failed');});
test('Apple 异步返回部分失败时不会执行下一步',async t=>{
  const {start,store}=fixture(t,call=>x=>x.method==='GET'&&x.path.startsWith('/v1/orgDeviceActivities/')?{data:{attributes:{status:'COMPLETED',subStatus:'COMPLETED_WITH_FAILURE'}}}:call(x));
  const j=start();await store.run(j.id);await store.run(j.id);assert.equal(store.job(j.id).state,'failed');assert.equal(store.job(j.id).steps[1].state,'todo');
});
test('写入响应丢失后先核对实际关系，避免重复执行',async t=>{
  let writes=0;const {start,store}=fixture(t,call=>x=>{const r=call(x);if(x.method==='POST'&&x.path.endsWith('/relationships/orgDevices')){writes++;throw Error('模拟丢失响应');}return r;});
  const j=start();await store.run(j.id);await store.run(j.id);assert.equal(store.job(j.id).state,'uncertain');await store.run(j.id);assert.equal(store.job(j.id).state,'done');assert.equal(writes,1);
});
test('人工申请只生成工单，回复对发起人可见',t=>{
  const {store}=fixture(t);assert.throws(()=>store.requestTicket('store',{device:'outside',action:'抹掉设备',reason:'回收'}),{status:403});
  const r=store.requestTicket('store',{device:'DEMO28133',action:'丢失模式',reason:'找不到设备'});assert.equal(store.jobs('store').length,0);store.finishTicket(r.id,'管理员已联系门店核实');assert.equal(store.tickets('store')[0].state,'已回复');assert.deepEqual(store.tickets('someone'),[]);
});
test('服务端 OAuth 客户端签名、缓存与官方请求格式',async t=>{
  const dir=temp(t),{publicKey,privateKey}=generateKeyPairSync('ec',{namedCurve:'P-256'});const path=join(dir,'test.pem');writeFileSync(path,privateKey.export({type:'pkcs8',format:'pem'}));let issues=0,reads=0;
  const call=appleClient({APPLE_CLIENT_ID:'client',APPLE_KEY_ID:'kid',APPLE_KEY_FILE:path},async(url,opt)=>{
    if(typeof url==='string'){issues++;assert.equal(url,'https://account.apple.com/auth/oauth2/token');const parts=opt.body.get('client_assertion').split('.');assert.equal(opt.body.get('scope'),'business.api');assert.equal(JSON.parse(Buffer.from(parts[1],'base64url')).aud,'https://account.apple.com/auth/oauth2/v2/token');assert(verify('SHA256',Buffer.from(parts.slice(0,2).join('.')),{key:publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(parts[2],'base64url')));return Response.json({access_token:'fixture',expires_in:3600});}
    reads++;assert.equal(url.origin,'https://api-business.apple.com');assert.equal(opt.headers.Authorization,'Bearer fixture');return Response.json({data:[]});});
  await Promise.all([1,2].map(()=>call({method:'GET',path:'/v1/orgDevices'})));assert.equal(issues,1);assert.equal(reads,2);
});
test('HTTP 员工会话不可使用管理员接口，停用后立即失效',async t=>{
  const dir=temp(t),sock=createServer();sock.listen(0,'127.0.0.1');await once(sock,'listening');const port=sock.address().port;await new Promise(resolve=>sock.close(resolve));
  const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('.',import.meta.url),env:{...process.env,PORT:String(port),CONSOLE_DATA_DIR:dir,CONSOLE_MODE:'demo',PUBLIC_ORIGIN:''},stdio:['ignore','pipe','pipe']});
  t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill();await exited;}});
  await once(child.stdout,'data');const origin='http://127.0.0.1:'+port;
  const req=(p,payload,cookie='')=>fetch(origin+'/api/'+p,{method:'POST',headers:{Origin:origin,'X-Console-Request':'1','Content-Type':'application/json',cookie},body:JSON.stringify(payload)});
  const staff=(await req('login',{id:'store'})).headers.get('set-cookie').split(';')[0];const admin=(await req('login',{id:'admin'})).headers.get('set-cookie').split(';')[0];
  assert.equal((await req('desk',{},staff)).status,200);
  for(const name of ['action','policy','staff','flows','resolve','reply'])assert.equal((await req(name,{},staff)).status,403);
  const p=await(await req('policy',{},admin)).json();assert.equal((await req('staff',{...p.staff[0],enabled:false},admin)).status,200);assert.equal((await req('desk',{},staff)).status,401);
});

test('受管 App 安装和移除只改变获准设备在专用预设集的成员关系',async t=>{
  const {store,call}=fixture(t);
  const appTasks=store.desk('store').flows.filter(f=>f.app?.id==='app-2');
  const device='DEMO28131', other='DEMO28132';
  const path='/v1/blueprints/bp-managed-pages/relationships/orgDevices';
  call({method:'POST',path,body:{data:[{id:other,type:'orgDevices'}]}});
  for(const action of ['install','remove']){
    const f=appTasks.find(x=>x.app.action===action);
    const job=store.submit('store',{device,flowId:f.id,request:randomUUID()});
    await store.run(job.id);assert.equal(store.job(job.id).state,'done');
    const members=call({method:'GET',path}).data.map(x=>x.id);
    assert(members.includes(other));assert.equal(members.includes(device),action==='install');
  }
});
test('安装和移除分别授权，设备范围以服务端记录为准',t=>{
  const {store}=fixture(t),tasks=store.desk('store').flows;
  const install=tasks.find(x=>x.app?.action==='install'),remove=tasks.find(x=>x.app?.action==='remove');
  store.saveStaff({...store.publicStaff('store'),flows:[install.id]});
  assert.throws(()=>store.submit('store',{device:'DEMO28131',flowId:remove.id,request:randomUUID()}),{status:403});
  assert.throws(()=>store.submit('store',{device:'OTHER',flowId:install.id,request:randomUUID()}),{status:403});
});
test('发布和执行时均检查单一 App 限制，预设集漂移后禁止修改',async t=>{
  const {store,call}=fixture(t);
  await assert.rejects(store.publishApp({target:'bp-0'}),{status:409});
  const tasks=await store.publishApp({target:'bp-managed-pages'});
  const path='/v1/blueprints/bp-managed-pages/relationships/';
  call({method:'POST',path:path+'configurations',body:{data:[{id:'cfg-1',type:'configurations'}]}});
  const j=store.submit('store',{device:'DEMO28131',flowId:tasks[0].id,request:randomUUID()});
  await store.run(j.id);assert.equal(store.job(j.id).state,'failed');
  assert.equal(call({method:'GET',path:path+'orgDevices'}).data.length,0);
});
test('用户关联注册和未注册内置 MDM 的设备均不会被变更',async t=>{
  const {store}=fixture(t,c=>q=>{
    const r=c(q);
    if(q.path==='/v1/mdmDevices')return {data:r.data.map(d=>({...d,attributes:{...d.attributes,enrolledUserId:'demo-user'}}))};
    return r;
  });
  const f=store.desk('store').flows.find(x=>x.app?.action==='install');
  for(const device of ['DEMO28131','DEMO28130']){
    const j=store.submit('store',{device,flowId:f.id,request:randomUUID()});
    await store.run(j.id);assert.equal(store.job(j.id).state,'failed');
    assert.match(store.job(j.id).message,/与用户关联|尚未注册/);
  }
});
