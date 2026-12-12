export async function post(path,value={}){
  const res=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Console-Request':'1'},body:JSON.stringify(value)});
  const out=await res.json();if(!res.ok)throw Error(out.error||'访问失败');return out;
}
const $=id=>document.getElementById(id);
const E=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const steps={assignService:'分配管理服务',addBlueprint:'加入预设集',removeBlueprint:'移出预设集'};
const status={queued:'已排队',running:'正在执行',waiting:'等待苹果处理',done:'已完成',todo:'待执行',sending:'正在提交',uncertain:'待核对',closed:'已人工关闭',failed:'已停止'};
const dates=s=>new Date(s).toLocaleString('zh-CN',{hour12:false});
const opt=(id,text,s=false)=>'<option value="'+E(id)+'" '+(s?'selected':'')+'>'+E(text)+'</option>';
const field=(l,h)=>'<label class="field">'+E(l)+h+'</label>';
const sub=t=>'<div class="subtle">'+E(t)+'</div>';
const stepsHTML=f=>'<ol class="step-list">'+f.steps.map(s=>'<li><div><b>'+E(steps[s.kind])+'</b><small>'+E(s.label)+'</small></div>'+(s.state?'<span class="tag">'+E(status[s.state]||s.state)+'</span>':'')+'</li>').join('')+'</ol>';
const button=(id,name)=>'<button type="button" id="'+id+'">'+E(name)+'</button>';
function reloadView(){location.reload();}
function bind(id,fn){const b=$(id);if(b)b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){alert(e.message);}finally{b.disabled=false;}};}
function listen(form,fn){form.onsubmit=async e=>{e.preventDefault();const b=e.submitter;if(b)b.disabled=true;const msg=form.querySelector('[role="alert"]');if(msg)msg.textContent='';try{await fn();}catch(e){if(msg)msg.textContent=e.message;else alert(e.message);}finally{if(b)b.disabled=false;}};}
export function accountControls(session){
  $('mode').textContent=(session.mode==='demo'?'演示 · ':'')+(session.role==='admin'?'管理员':'一线员工');
  if(!$('accountActions'))$('mode').parentElement.insertAdjacentHTML('beforeend','<div class="account" id="accountActions"></div>');
  $('accountActions').innerHTML=session.mode==='demo'?button('switchRole',session.role==='admin'?'体验员工入口':'体验管理员入口'):button('signout','退出登录');
  bind('switchRole',async()=>{await post('login',{id:session.role==='admin'?'store':'admin'});location.hash=session.role==='admin'?'desk':'policy';reloadView();});
  bind('signout',async()=>{await post('logout');reloadView();});
}
export function login(mode){
  $('mode').textContent=mode==='demo'?'本地演示':'组织登录';$('crumb').textContent='登录';
  $('content').innerHTML='<div class="login panel pad"><h1>登录设备工作区</h1>'+sub('使用管理员为你分配的工作区账号。')+'<form id="login">'+field('登录名','<input id="username" required autocomplete="username">')+field('密码','<input id="pass" type="password" required autocomplete="current-password">')+'<button class="primary">登录</button><div class="statusline" role="alert"></div></form></div>';
  listen($('login'),async()=>{await post('login',{id:$('username').value,password:$('pass').value});reloadView();});
}
function jobsHTML(jobs,admin=false){
  return jobs.length?jobs.map(j=>'<details class="job"><summary><span><b>'+E(j.name)+'</b>　'+E(j.device)+'</span><span class="tag">'+E(j.app && j.state==='done'?(j.app.action==='install'?'已分配':'已撤销分配'):status[j.state])+'</span></summary>'+sub((admin?'操作人 '+j.actor+' · ':'')+dates(j.created)+' · '+j.id)+stepsHTML(j)+(j.message?'<p class="notice">'+E(j.message)+'</p>':'')+(j.state==='uncertain'?'<button data-check="'+E(j.id)+'">重新核对</button>'+(admin?' <button data-resolve="'+E(j.id)+'">登记人工处理结果</button>':''):'')+'</details>').join(''):'<p class="empty">尚无操作记录</p>';
}
function ticketsHTML(list,admin){
  return list.length?list.map(t=>'<details class="job"><summary><span><b>'+E(t.action)+'</b>　'+E(t.device)+'</span><span class="tag">'+E(t.state)+'</span></summary>'+sub((admin?t.actor+' · ':'')+dates(t.created))+'<p class="pad">'+E(t.reason)+'</p>'+(t.note?'<p class="notice">管理员回复　'+E(t.note)+'</p>':'')+(admin&&t.state==='待管理员处理'?'<button data-reply="'+E(t.id)+'">记录处理结果</button>':'')+'</details>').join(''):'<p class="empty">尚无申请</p>';
}
function bindHistory(refresh){
  for(const b of document.querySelectorAll('[data-check],[data-resolve],[data-reply]'))b.onclick=async()=>{b.disabled=true;try{
    if(b.dataset.check)await post('check',{id:b.dataset.check});else{const note=prompt('请输入已核对的处理结果');if(!note)return;await post(b.dataset.reply?'reply':'resolve',{id:b.dataset.reply||b.dataset.resolve,note});}await refresh();
  }catch(e){alert(e.message);}finally{b.disabled=false;}};
}
export async function employee(kit){
  const {modal,close}=kit;const d=await post('desk');$('crumb').textContent='员工工作台';$('nav').innerHTML='<small>门店操作</small><button aria-current="page"><span class="glyph">▦</span>员工工作台</button>';
  const main=$('content');
  const appTasks=d.flows.filter(f=>f.app),tasks=d.flows.filter(f=>!f.app);
  const appSection=appTasks.length?'<section class="panel pad app-section"><h2>受管 App</h2>'+sub('在授权的 Mac 或 iPad 上安装或移除业务应用。')+'<div class="actions">'+button('manageApps','管理设备上的 App')+'</div></section>':'';
  main.innerHTML='<div class="heading"><div><h1>员工工作台</h1>'+sub(d.user.name+' · '+(d.user.scope||'已授权范围'))+'</div><button id="refreshDesk">刷新记录</button></div>'+appSection+'<div class="desk-grid"><section><h2 class="desk-h">可执行任务</h2><div class="flowgrid">'+tasks.map(f=>'<button class="flowcard" data-flow="'+E(f.id)+'"><span class="flowicon"><i class="hardware '+(f.family==='iPad'?'ipad':'mac')+'"></i></span><strong>'+E(f.name)+'</strong><span>'+E(f.description)+'</span><small>'+E(f.family||'所有系列')+'　·　'+f.steps.length+' 个步骤</small></button>').join('')+(!tasks.length?'<p>暂无授权流程</p>':'')+'</div></section><section class="panel pad"><h2>我的设备 <span class="tag">'+d.user.devices.length+'</span></h2><div class="serials">'+d.user.devices.map(id=>'<code>'+E(d.user.aliases?.[id]||'设备')+' · '+E(id)+'</code>').join('')+'</div><button id="ticket">申请管理员协助</button></section></div><section class="panel pad history"><h2>操作记录</h2><div id="jobs">'+jobsHTML(d.jobs)+'</div></section><section class="panel pad history"><h2>协助申请</h2><div id="tickets">'+ticketsHTML(d.tickets,false)+'</div></section>';
  function chooseDevice(){return field('设备序列号','<select required id="device">'+opt('','选择设备')+d.user.devices.map(id=>opt(id,(d.user.aliases?.[id]?d.user.aliases[id]+' · ':'')+id)).join('')+'</select>');}
  let timer;
  async function refresh(){
    clearTimeout(timer);
    if(!main.querySelector('#jobs'))return;
    const updated=await post('desk');const open=[...$('jobs').querySelectorAll('details')].map(x=>x.open);
    $('jobs').innerHTML=jobsHTML(updated.jobs);$('tickets').innerHTML=ticketsHTML(updated.tickets,false);[...$('jobs').querySelectorAll('details')].forEach((x,i)=>x.open=open[i]||false);
    bindHistory(refresh);
    if(updated.jobs.some(x=>['queued','running','waiting'].includes(x.state)))timer=setTimeout(()=>refresh().catch(e=>kit.toast(e.message)),2500);
  }
  bind('refreshDesk',refresh);bindHistory(refresh);
  if(d.jobs.some(x=>['queued','running','waiting'].includes(x.state)))timer=setTimeout(()=>refresh().catch(e=>kit.toast(e.message)),2500);
  main.querySelectorAll('[data-flow]').forEach(b=>b.onclick=()=>{
    const f=d.flows.find(x=>x.id===b.dataset.flow);let request=crypto.randomUUID(),last;
    modal(f.name,'<form id="launch">'+chooseDevice()+stepsHTML(f)+'<p class="notice">系统按顺序运行以上步骤。分配成功后，设备将在联网并注册时接收配置。</p><div class="actions"><button class="primary">执行此任务</button></div><div class="statusline" role="alert"></div></form>');
    listen($('launch'),async()=>{const device=$('device').value;if(last&&last!==device)request=crypto.randomUUID();last=device;await post('submit',{device,flowId:f.id,request});close();kit.toast('任务已提交');await refresh();$('jobs').querySelector('details')?.setAttribute('open','');});
  });
  bind('manageApps',()=>{
    const apps=new Map(appTasks.map(f=>[f.app.id,f.app.name]));
    modal('管理受管 App','<form id="appForm">'+chooseDevice()+field('App','<select id="managedApp">'+[...apps].map(([id,name])=>opt(id,name)).join('')+'</select>')+field('操作','<select id="appTask"></select>')+'<p class="notice" id="appHint"></p><div class="actions"><button class="primary" id="appGo">提交</button></div><div class="statusline" role="alert"></div></form>');
    let request=crypto.randomUUID(),lastKey;
    function describe(){
      const f=appTasks.find(f=>f.id===$('appTask').value),install=f.app.action==='install';
      $('appGo').textContent=install?'提交安装':'确认移除';
      $('appHint').textContent=install?'适用于按设备管理的 Mac 和 iPad。自动安装的 App 会在设备联网后安装。':'移除受管 App 可能同时删除其本机数据。如果还有其他预设集分配此 App，它会继续保留。';
    }
    function actions(){
      const options=appTasks.filter(f=>f.app.id===$('managedApp').value).sort((a,b)=>a.app.action.localeCompare(b.app.action));
      $('appTask').innerHTML=options.map(f=>opt(f.id,f.app.action==='install'?'安装':'移除')).join('');
      describe();
    }
    actions();$('managedApp').onchange=actions;$('appTask').onchange=describe;
    listen($('appForm'),async()=>{
      const device=$('device').value,flowId=$('appTask').value,f=appTasks.find(x=>x.id===flowId),key=JSON.stringify([device,flowId]);
      if(f.app.action==='remove' && !confirm('从「'+(d.user.aliases?.[device]||device)+'」移除 '+f.app.name+'？本机 App 数据可能会被删除。'))return;
      if(lastKey!==key)request=crypto.randomUUID();lastKey=key;
      await post('submit',{device,flowId,request});close();kit.toast('已提交请求');await refresh();$('jobs').querySelector('details')?.setAttribute('open','');
    });
  });
  bind('ticket',()=>{
    modal('申请管理员协助','<form id="ask">'+chooseDevice()+field('事项','<select id="action">'+['丢失模式','远程锁定','抹掉设备'].map(x=>opt(x,x)).join('')+'</select>')+field('申请原因','<textarea id="reason" required maxlength="2000"></textarea>')+'<p class="notice">管理员收到申请后在苹果后台处理，并在此回复。</p><div class="actions"><button class="primary">提交申请</button></div><div class="statusline" role="alert"></div></form>');
    listen($('ask'),async()=>{await post('ticket',{device:$('device').value,action:$('action').value,reason:$('reason').value});close();await refresh();});
  });
}
export async function policy(kit){
  const {modal,close,all,guarded}=kit, d=await post('policy');
  if(location.hash && location.hash!=='#policy')return;
  const main=$('content');
  main.innerHTML='<div class="heading"><div><h1>授权与流程</h1>'+sub('把可执行的任务与设备分配给一线员工。')+'</div><div class="inline">'+button('addStaff','添加员工')+'<button class="primary" id="addFlow">创建流程</button></div></div><div class="desk-grid equal"><section class="panel pad"><h2>员工授权</h2>'+d.staff.map(u=>'<button class="policyrow" data-staff="'+E(u.id)+'"><b>'+E(u.name)+'</b><small>'+E(u.scope||u.id)+' · '+u.devices.length+' 台设备 · '+u.flows.length+' 个流程'+(u.enabled?'':' · 已停用')+'</small></button>').join('')+(!d.staff.length?sub('添加员工并授权设备与流程。'):'')+'</section><section class="panel pad"><h2>组合流程</h2>'+d.flows.filter(f=>!f.app).map(f=>'<button class="policyrow" data-editflow="'+E(f.id)+'"><b>'+E(f.name)+'</b><small>'+f.steps.length+' 个步骤 · '+E(f.family||'所有系列')+'</small></button>').join('')+(!d.flows.length?sub('创建流程以组合管理操作。'):'')+'</section></div><section class="panel pad history"><h2>员工操作记录</h2>'+jobsHTML(d.jobs,true)+'</section><section class="panel pad history"><h2>待处理与历史申请</h2>'+ticketsHTML(d.tickets,true)+'</section>';
  const refresh=()=>policy(kit);bindHistory(refresh);
  const published=d.flows.filter(f=>f.app?.action==='install');
  main.querySelector('.desk-grid').insertAdjacentHTML('afterend','<section class="panel pad history"><h2>员工受管 App 目录</h2>'+sub('发布 App 后，可在员工授权里分别勾选安装和移除。')+published.map(f=>'<div class="group">'+E(f.app.name)+' · '+E(f.family||'Mac / iPad')+'</div>').join('')+'<div class="actions">'+button('publishApp','发布受管 App')+'</div></section>');
  bind('publishApp',async()=>{
    const bps=await all('/v1/blueprints');
    modal('发布受管 App','<form id="publishForm">'+field('App 专用预设集','<select required id="appBlueprint">'+opt('','选择只包含一个 App 的预设集')+bps.map(b=>opt(b.id,b.attributes?.name||b.id)).join('')+'</select>')+field('适用设备','<select id="appFamily">'+opt('','Mac / iPad')+opt('Mac','Mac')+opt('iPad','iPad')+'</select>')+'<p class="notice">先在苹果后台获取 App 许可并设置自动安装。此处读取预设集中的 App，生成可独立授权的安装和移除操作。</p><div class="actions"><button class="primary">发布</button></div><div class="statusline" role="alert"></div></form>');
    listen($('publishForm'),async()=>{await post('publishApp',{target:$('appBlueprint').value,family:$('appFamily').value});close();await refresh();});
  });
  function staff(u={}){
    modal(u.id?'编辑员工授权':'添加员工','<form id="staff">'+field('登录名','<input id="uid" required pattern="[a-zA-Z0-9._-]+" value="'+E(u.id)+'" '+(u.id?'readonly':'')+'>')+field('姓名','<input id="uname" required value="'+E(u.name)+'">')+field('门店或部门','<input id="scope" value="'+E(u.scope)+'">')+(kit.mode==='live'?field(u.id?'新密码（留空保留现有密码）':'初始密码（至少 12 字符）','<input type="password" autocomplete="new-password" minlength="12" id="pass" '+(u.id?'':'required')+'>'):'')+field('授权设备（每行填写资源 ID，可用 | 添加设备别名）','<textarea id="devices">'+E((u.devices||[]).map(id=>id+(u.aliases?.[id]?' | '+u.aliases[id]:'')).join('\n'))+'</textarea>')+'<div class="field">授权流程<div class="checks">'+d.flows.map(f=>'<label><input name="grant" type="checkbox" value="'+E(f.id)+'" '+(u.flows?.includes(f.id)?'checked':'')+'> '+E(f.name)+'</label>').join('')+'</div></div><label><input id="enabled" type="checkbox" '+(u.enabled!==false?'checked':'')+'> 启用账号</label><div class="actions"><button class="primary">保存授权</button></div><div class="statusline" role="alert"></div></form>');
    listen($('staff'),async()=>{await post('staff',{id:$('uid').value.trim(),name:$('uname').value,scope:$('scope').value,password:$('pass')?.value,devices:$('devices').value.split(/\n/).map(line=>line.split('|')[0].trim()).filter(Boolean),aliases:Object.fromEntries($('devices').value.split(/\n/).map(line=>line.split('|').map(x=>x.trim()))),flows:[...document.querySelectorAll('[name=grant]:checked')].map(x=>x.value),enabled:$('enabled').checked});close();await refresh();});
  }
  async function flow(f={}){
    const result=await Promise.allSettled([all('/v1/mdmServers'),all('/v1/blueprints')]);const [servers,bps]=result.map(x=>x.status==='fulfilled'?x.value:[]);
    modal(f.id?'编辑组合流程':'创建组合流程','<form id="flow">'+field('流程名称','<input id="fname" required value="'+E(f.name)+'">')+field('员工可见说明','<input id="fdesc" value="'+E(f.description)+'">')+field('适用设备','<select id="familyScope">'+['','iPad','Mac'].map(x=>opt(x,x||'所有系列',x===f.family)).join('')+'</select>')+'<h3>执行顺序</h3>'+result.filter(x=>x.status==='rejected').map(x=>'<p class="error">'+E(x.reason.message)+'</p>').join('')+'<div id="sequence"></div><div class="actions">'+button('plus','添加步骤')+'<button class="primary">保存流程</button></div><div class="statusline" role="alert"></div></form>');
    function step(s={kind:'addBlueprint'}){
      const el=document.createElement('div');el.className='stepedit';el.innerHTML='<select aria-label="操作类型" class="kind">'+Object.entries(steps).map(([k,v])=>opt(k,v,k===s.kind)).join('')+'</select><select class="target" required aria-label="目标"></select><button type="button" aria-label="移除步骤">×</button>';$('sequence').append(el);
      const kind=el.querySelector('.kind'),target=el.querySelector('.target');function fill(value){const recs=kind.value==='assignService'?servers:bps;target.innerHTML=opt('','选择目标')+recs.map(x=>opt(x.id,x.attributes?.name||x.attributes?.serverName||x.id,x.id===value)).join('')+(value&&!recs.some(r=>r.id===value)?opt(value,s.label||value,true):'');}fill(s.target);kind.onchange=()=>fill('');el.querySelector('button').onclick=()=>el.remove();
    }
    (f.steps||[{kind:'assignService'},{kind:'addBlueprint'}]).forEach(step);bind('plus',()=>step());
    listen($('flow'),async()=>{const seq=[...$('sequence').children].map(el=>({kind:el.querySelector('.kind').value,target:el.querySelector('.target').value,label:el.querySelector('.target').selectedOptions[0].text}));await post('flows',{id:f.id,name:$('fname').value,description:$('fdesc').value,family:$('familyScope').value,steps:seq});close();await refresh();});
  }
  bind('addStaff',()=>staff());bind('addFlow',()=>flow());main.querySelectorAll('[data-staff]').forEach(b=>b.onclick=()=>staff(d.staff.find(x=>x.id===b.dataset.staff)));main.querySelectorAll('[data-editflow]').forEach(b=>b.onclick=()=>guarded(()=>flow(d.flows.find(x=>x.id===b.dataset.editflow)),b));
}
