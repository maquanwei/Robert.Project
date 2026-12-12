import http from 'node:http';
import { readFileSync } from 'node:fs';
import { randomBytes,timingSafeEqual,createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { appleClient } from './apple.mjs';
import { demoClient } from './demo.mjs';
import { workflowStore,fail } from './workflow.mjs';

const file=name=>new URL('./public/'+name,import.meta.url);
const catalog=JSON.parse(readFileSync(file('catalog.json')));
const mode=process.env.CONSOLE_MODE||'demo',live=mode==='live';
if (!['live','demo'].includes(mode)) throw Error('CONSOLE_MODE 必须为 live 或 demo');
if(live && (process.env.CONSOLE_PASSWORD||'').length<12) throw Error('请设置至少 12 个字符的 CONSOLE_PASSWORD');
const dir=process.env.CONSOLE_DATA_DIR||fileURLToPath(new URL('./.runtime/',import.meta.url));
const call=live?appleClient(process.env):demoClient(dir);
const store=workflowStore({dir,demo:!live,call});
const port=Number(process.env.PORT||47831),local='http://127.0.0.1:'+port;
const origin=process.env.PUBLIC_ORIGIN||local,originURL=new URL(origin);
if(origin!==local && (!live||originURL.protocol!=='https:'||origin!==originURL.origin))throw Error('共享实机服务需要明确配置 HTTPS PUBLIC_ORIGIN');
const hash=s=>createHash('sha256').update(s).digest();
const files={'/':['index.html','text/html'],'/style.css':['style.css','text/css'],'/app.js':['app.js','text/javascript'],'/desk.js':['desk.js','text/javascript']};
const sessions=new Map(),attempts=new Map();
const cookie=(token,age)=>'console_session='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+age+(originURL.protocol==='https:'?'; Secure':'');
function sessionInfo(actor){
  return {mode,actor:actor||null,role:actor==='admin'?'admin':actor?'staff':null,...(actor==='admin'?{catalog}:{})};
}
async function readInput(req){
  let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>3000000)fail('请求超过 3 MB',413);chunks.push(chunk);}
  try{const v=JSON.parse(Buffer.concat(chunks));if(!v||typeof v!=='object'||Array.isArray(v))throw Error();return v;}catch{fail('无效的 JSON');}
}
const launch=id=>setImmediate(()=>store.run(id).catch(e=>console.error('流程状态存储失败',e.code||e.name)));
const ticker=setInterval(()=>store.tick().catch(e=>console.error('流程恢复失败',e.code||e.name)),4000);ticker.unref();
setInterval(()=>{for(const [token,s] of sessions)if(s.until<Date.now())sessions.delete(token);for(const [id,v] of attempts)if(v.until<Date.now())attempts.delete(id);},60000).unref();
http.createServer(async(req,res)=>{
  function json(status,doc){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(doc));}
  try {
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    if(req.headers.host!==originURL.host)return json(403,{error:'无效的访问地址'});
    const token=req.headers.cookie?.match(/(?:^|;\s*)console_session=([0-9a-f]{64})(?:;|$)/)?.[1],s=sessions.get(token);
    let actor=s?.until>Date.now()?s.actor:null;
    if(actor && actor!=='admin'&&!store.publicStaff(actor)?.enabled)actor=null;
    if(req.method==='GET' && Object.hasOwn(files,req.url)){
      const [name,type]=files[req.url];res.setHeader('Content-Type',type+'; charset=utf-8');return res.end(readFileSync(file(name)));
    }
    if(req.method==='GET'&&req.url==='/api/session')return json(200,sessionInfo(actor));
    if(req.method!=='POST'|| !req.url.startsWith('/api/'))return json(404,{error:'资源不存在'});
    if(req.headers.origin!==origin || req.headers['x-console-request']!=='1' || req.headers['content-type']!=='application/json')return json(403,{error:'请求来源无效'});
    const input=await readInput(req);
    if(req.url==='/api/login'){
      const id=input.id,password=input.password||'';
      if(typeof id!=='string'||typeof password!=='string'||id.length>64||password.length>1000)fail('登录参数无效');
      const recent=attempts.get(id);if(recent?.until>Date.now()&&recent.count>=10)fail('尝试过于频繁，请稍后再试',429);
      const valid=live?(id==='admin'?timingSafeEqual(hash(password),hash(process.env.CONSOLE_PASSWORD)):store.verify(id,password)):(id==='admin'||store.publicStaff(id)?.enabled);
      if(!valid){const count=recent?.until>Date.now()?recent.count:0;attempts.set(id,{count:count+1,until:Date.now()+60000});fail('登录名或密码错误',401);}
      attempts.delete(id);if(token)sessions.delete(token);
      const key=randomBytes(32).toString('hex');sessions.set(key,{actor:id,until:Date.now()+8*3600000});res.setHeader('Set-Cookie',cookie(key,28800));return json(200,sessionInfo(id));
    }
    if(!actor)fail('请重新登录',401);
    if(req.url==='/api/logout'){sessions.delete(token);res.setHeader('Set-Cookie',cookie('',0));return json(200,{});}
    if(req.url==='/api/desk'&&actor!=='admin')return json(200,{...store.desk(actor),tickets:store.tickets(actor)});
    if(req.url==='/api/submit'&&actor!=='admin'){const j=store.submit(actor,input);launch(j.id);return json(202,j);}
    if(req.url==='/api/ticket'&&actor!=='admin')return json(201,store.requestTicket(actor,input));
    if(req.url==='/api/check'){const j=store.job(input.id);if(!j||(actor!=='admin'&&j.actor!==actor))fail('无权读取该任务',403);await store.run(j.id);return json(200,store.job(j.id));}
    if(actor!=='admin')fail('此操作需要管理员权限',403);
    if(req.url==='/api/policy')return json(200,{...store.policy(),jobs:store.jobs('admin'),tickets:store.tickets('admin')});
    if(req.url==='/api/resolve'){store.resolve(input.id,input.note);return json(200,{});}
    if(req.url==='/api/reply')return json(200,store.finishTicket(input.id,input.note));
    if(req.url==='/api/publishApp')return json(200,await store.publishApp(input));
    if(req.url==='/api/flows')return json(200,store.saveFlow(input));
    if(req.url==='/api/staff'){const user=store.saveStaff(input);if(input.password||!user.enabled)for(const [k,v] of sessions)if(v.actor===user.id)sessions.delete(k);return json(200,user);}
    if(req.url!=='/api/action')fail('资源不存在',404);
    const op=catalog.find(x=>x.method===input.method&&x.path===input.template);if(!op)fail('未公开的接口');
    if(op.path.includes('{id}')&&(typeof input.id!=='string'||!input.id||/[\/\\\x00-\x1f]/.test(input.id)||['.','..'].includes(input.id)))fail('资源 ID 无效');
    if(op.method!=='GET'&&input.confirm!==true)fail('请确认变更');
    if(op.body&&(!input.body||typeof input.body!=='object'))fail('缺少请求数据');
    const result=await call({method:op.method,path:op.path.replace('{id}',()=>encodeURIComponent(input.id)),query:input.query,body:op.body?input.body:undefined});
    json(200,result);
  }catch(e){json(e.status>=400&&e.status<=599?e.status:502,{error:e.message||'连接失败'});}
}).listen(port,'127.0.0.1',()=>console.log('Device Console · '+mode+' · '+origin));
