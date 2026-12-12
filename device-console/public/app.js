import {post,employee,policy,login,accountControls} from './desk.js';
const $=(id)=>document.getElementById(id);
const escapeHTML=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const E=escapeHTML;
const pretty=x=>E(JSON.stringify(x,null,2));
const labels={orgDevices:'组织设备',mdmDevices:'已注册设备',blueprints:'预设集',apps:'App',packages:'Mac 安装包',configurations:'设备配置',users:'人员',userGroups:'用户组',organizationalUnits:'组织单位',mdmServers:'管理服务',webhooks:'Webhook',auditEvents:'审计记录'};
const fieldNames={serialNumber:'序列号',deviceModel:'设备型号',productFamily:'设备系列',deviceCapacity:'容量',addedToOrgDateTime:'加入组织',updatedDateTime:'更新时间',createdDateTime:'创建时间',status:'状态',name:'名称',description:'说明',serverName:'服务名称',serverType:'服务类型',deviceName:'设备名称',osVersion:'系统版本',eventType:'事件类型',type:'类型',resourceId:'资源 ID',configuredForPlatforms:'适用平台',orderNumber:'订单号',productType:'产品标识'};
const views=[['工作区','policy','授权与流程','☷'],['设备管理','inventory','设备台账','▦'],['','blueprints','预设集','▱'],['','library','软件与配置','▧'],['组织','people','人员与群组','♧'],['','mdmServers','管理服务','⌘'],['运维','auditEvents','审计记录','◷'],['','workbench','接口工作台','⌗']];
const statuses={ASSIGNED:'已分配',UNASSIGNED:'待分配',RELEASED:'已释放',ACTIVE:'已启用',INACTIVE:'未启用'};
let session, view, type, rows=[], page=1, search='', filter='', selected=new Set(), revision=0, modalRevision=0, toastTimer;
const body=$('modalBody'),dialog=$('modal'),main=$('content');
const label=r=>r?.attributes?.name||r?.attributes?.deviceModel||r?.attributes?.deviceName||r?.attributes?.serverName||r?.attributes?.displayName||[r?.attributes?.familyName,r?.attributes?.givenName].filter(Boolean).join('')||r?.attributes?.eventType||r?.id||'—';
const tag=s=>'<span class="tag '+(s==='UNASSIGNED'?'wait':'')+'">'+E(statuses[s]||s||'—')+'</span>';
const btn=(text,act,cls='')=>'<button type="button" class="'+cls+'" data-act="'+act+'">'+E(text)+'</button>';
const option=(value,text,chosen=false)=>'<option value="'+E(value)+'" '+(chosen?'selected':'')+'>'+E(text)+'</option>';
const fld=(name,html)=>'<label class="field">'+E(name)+html+'</label>';
const link=(text,url)=>'<a href="'+E(url)+'" target="_blank" rel="noreferrer">'+E(text)+' ↗</a>';
const block=(html)=>'<div class="panel pad work">'+html+'</div>';
function toast(t){$('toast').textContent=t;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').textContent='',3500);}
async function call(method,template,{id,body,query,confirm=false}={}){
  const res=await fetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json','X-Console-Request':'1'},body:JSON.stringify({method,template,id,body,query,confirm})});
  const out=await res.json();if(!res.ok)throw Error(out.error||'访问失败');return out;
}
async function all(template,id,query={}){
  const found=[],seen=new Set();let cursor;
  do{
    const r=await call('GET',template,{id,query:cursor?{...query,cursor}:query});if(!Array.isArray(r.data))throw Error('Apple 返回了意外的列表格式');
    found.push(...r.data);cursor=r.meta?.paging?.nextCursor||(r.links?.next?new URL(r.links.next).searchParams.get('cursor'):null);
    if(cursor&&seen.has(cursor))throw Error('Apple 返回重复的分页游标');seen.add(cursor);
  }while(cursor);return found;
}
function title(name,sub,action=''){return '<div class="heading"><div><h1>'+E(name)+'</h1><div class="subtle">'+E(sub)+'</div></div>'+action+'</div>';}
function icon(family){const ipad=family==='iPad';return '<span aria-hidden="true" class="iconbox '+(ipad?'padicon':'')+'"><i class="hardware '+(ipad?'ipad':'mac')+'"></i></span>';}
function modal(name,html){modalRevision++;$('modalTitle').textContent=name;body.innerHTML=html+'<div class="statusline" role="alert" id="msg"></div>';if(!dialog.open)dialog.showModal();return modalRevision;}
function close(){modalRevision++;dialog.close();}
$('close').onclick=close;dialog.addEventListener('cancel',()=>{modalRevision++;});
async function guarded(fn,el){if(el)el.disabled=true;try{await fn();}catch(e){if(dialog.open&&$('msg'))$('msg').textContent=e.message;else toast(e.message);}finally{if(el?.isConnected)el.disabled=false;}}
function displayFields(row){const a=row?.attributes||{};return '<dl class="keyvals">'+[['资源 ID',row?.id],...Object.entries(a).filter(([,v])=>v!=null&&typeof v!=='object').map(([k,v])=>[fieldNames[k]||k,statuses[v]||v])].map(([k,v])=>'<dt>'+E(k)+'</dt><dd>'+E(v)+'</dd>').join('')+'</dl>';}
function nav(){
  $('nav').innerHTML=views.map(([group,id,name,glyph])=>(group?'<small>'+group+'</small>':'')+'<button data-nav="'+id+'" '+(view===id?'aria-current="page"':'')+'><span class="glyph">'+glyph+'</span>'+name+'</button>').join('');
}
function defaultType(v){return ({inventory:'orgDevices',library:'apps',people:'users'})[v]||v;}
async function navigate(v,t=defaultType(v)){
  const key=++revision;view=v;type=t;page=1;search='';filter='';selected.clear();nav();
  const name=views.find(x=>x[1]===v)?.[2]||v;$('crumb').textContent=name;
  if(v==='workbench'){workbench();return;}
  if(v==='policy'){main.innerHTML=block('正在读取授权…');try{await policy({modal,close,all,guarded,mode:session.mode});}catch(e){if(key===revision)main.innerHTML=block(E(e.message));}return;}
  main.innerHTML=title(name,'正在读取…')+block('<p role="status">正在加载数据…</p>');
  try{
    const end=new Date(),start=new Date(end-24*3600000);
    const query=t==='auditEvents'?{'filter[startTimestamp]':start.toISOString(),'filter[endTimestamp]':end.toISOString()}:{};
    const list=await all('/v1/'+t,undefined,query);if(key!==revision)return;rows=list;render();
  }catch(e){if(key!==revision)return;main.innerHTML=title(name,'')+'<div class="error">'+E(e.message)+' '+btn('重试','refresh')+'</div>';}
}
function segments(types){return '<div class="seg">'+types.map(t=>'<button data-type="'+t+'" class="'+(type===t?'on':'')+'">'+labels[t]+'</button>').join('')+'</div>';}
function render(){
  const name=views.find(x=>x[1]===view)[2];const inv=view==='inventory';
  let extra='',tabs='',command='';
  if(inv){
    const counts=[['设备总数',rows.length],['Mac',rows.filter(x=>x.attributes?.productFamily?.toLowerCase()==='mac').length],['iPad',rows.filter(x=>x.attributes?.productFamily?.toLowerCase()==='ipad').length],[type==='orgDevices'?'待分配':'其他设备',rows.filter(x=>type==='orgDevices'?x.attributes?.status==='UNASSIGNED':!['mac','ipad'].includes(x.attributes?.productFamily?.toLowerCase())).length]];
    extra='<div class="stats">'+counts.map(([n,v],i)=>'<div class="stat"><span>'+n+'</span><i aria-hidden="true">'+['▦','▱','▯','◷'][i]+'</i><strong>'+v+'</strong></div>').join('')+'</div>';
    tabs=segments(['orgDevices','mdmDevices']);
  }
  if(view==='library')tabs=segments(['apps','packages','configurations']);
  if(view==='people')tabs=segments(['users','userGroups','organizationalUnits']);
  if(type==='blueprints'||type==='configurations')command=btn(type==='blueprints'?'新建预设集':'导入自定义配置','create','primary');
  const subtitles={inventory:'查看设备信息、注册情况与管理分配。',blueprints:'按设备或岗位组合应用、安装包和配置。',library:'管理部署到设备的应用、安装包与配置。',people:'查看组织成员、用户组和组织单位。',mdmServers:'查看可供组织设备分配的管理服务。',auditEvents:'最近 24 小时的组织操作记录。'};
  main.innerHTML=title(name,subtitles[view],'<div class="inline">'+btn('刷新','refresh')+command+'</div>')+extra+tabs+'<section class="panel"><div class="sectiontop"><h2>'+labels[type]+'</h2><span id="selection"></span></div><div class="tools"><input id="search" type="search" placeholder="搜索名称、序列号或资源 ID" aria-label="搜索当前列表">'+(inv?'<select id="family" aria-label="设备系列">'+option('','全部设备系列')+option('Mac','Mac')+option('iPad','iPad')+'</select>':'')+'</div><div id="results"></div></section>';
  $('search').value=search;$('search').oninput=e=>{search=e.target.value;page=1;results();};if($('family')){$('family').value=filter;$('family').onchange=e=>{filter=e.target.value;page=1;results();};}results();
}
function filtered(){return rows.filter(r=>(!filter||r.attributes?.productFamily?.toLowerCase()===filter.toLowerCase())&&[label(r),r.id,r.attributes?.serialNumber].some(v=>String(v||'').toLowerCase().includes(search.trim().toLowerCase())));}
function results(){
  const inv=view==='inventory',selectable=type==='orgDevices';const list=filtered(),max=Math.max(1,Math.ceil(list.length/10));page=Math.min(page,max);const slice=list.slice((page-1)*10,page*10);
  $('selection').innerHTML=selected.size?btn('分配选中的 '+selected.size+' 台','assign','primary'):'';
  const check=selectable?'<th><input aria-label="选择本页设备" type="checkbox" id="pickpage" '+(slice.length&&slice.every(x=>selected.has(x.id))?'checked':'')+'></th>':'';
  const hdr=inv?'<th>设备</th><th>系列</th><th>'+(selectable?'分配状态':'注册状态')+'</th>':'<th>名称</th><th>资源 ID</th><th>类型 / 状态</th>';
  let html='<div class="scroll"><table><thead><tr>'+check+hdr+'<th>操作</th></tr></thead><tbody>';
  for(const row of slice){const a=row.attributes||{},id=E(row.id);
    const sel=selectable?'<td><input type="checkbox" aria-label="选择 '+id+'" data-pick="'+id+'" '+(selected.has(row.id)?'checked':'')+'></td>':'';
    html+='<tr>'+sel+(inv?'<td><div class="device">'+icon(a.productFamily)+'<div><b>'+E(label(row))+'</b><small>'+E(a.serialNumber||row.id)+'</small></div></div></td><td>'+E(a.productFamily||'—')+'</td><td>'+tag(selectable?a.status:'已注册')+'</td>':'<td><b>'+E(label(row))+'</b></td><td>'+id+'</td><td>'+tag(a.status||a.type||labels[type])+'</td>')+'<td><button class="linkbtn" data-detail="'+id+'">查看</button></td></tr>';
  }
  $('results').innerHTML=html+'</tbody></table></div>'+(!list.length?'<div class="empty">没有符合条件的记录</div>':'')+'<div class="foot"><span>共 '+list.length+' 项 · 第 '+page+' / '+max+' 页</span><div class="pages"><button data-act="prev" '+(page===1?'disabled':'')+'>上一页</button><button data-act="next" '+(page===max?'disabled':'')+'>下一页</button></div></div>';
  if($('pickpage'))$('pickpage').onchange=e=>{slice.forEach(r=>e.target.checked?selected.add(r.id):selected.delete(r.id));results();};
}
async function detail(id){
  let row=rows.find(r=>r.id===id);if(!row)return;
  const where=type;const t=modal(label(row),'<p class="subtle">正在读取详情…</p>');
  let more='';
  try{
    if(where==='mdmDevices'){const res=await call('GET','/v1/mdmDevices/{id}/details',{id});row=res.data||row;}
    else if(session.catalog.some(o=>o.method==='GET'&&o.path==='/v1/'+where+'/{id}')){const res=await call('GET','/v1/'+where+'/{id}',{id});row=res.data||row;}
    if(where==='orgDevices'&&row.attributes?.status==='ASSIGNED'){const res=await call('GET','/v1/orgDevices/{id}/assignedServer',{id});more='<p class="notice">管理服务　'+E(label(res.data))+'</p>';}
  }catch(e){more='<p class="error">详情读取失败 · '+E(e.message)+'</p>';}
  if(t!==modalRevision||!dialog.open)return;
  const edit=where==='blueprints'||(where==='configurations'&&row.attributes?.type==='CUSTOM_SETTING');
  modal(label(row),more+displayFields(row)+'<details><summary>原始记录</summary><pre>'+pretty(row)+'</pre></details><div class="actions">'+(where==='orgDevices'?btn('分配此设备','single','primary'):'')+(where==='blueprints'?btn('管理成员与内容','members','primary'):'')+(edit?btn('编辑','edit')+btn('删除','delete','danger'):'')+'</div>');
  body.querySelector('[data-act="single"]')?.addEventListener('click',e=>guarded(()=>assign([id]),e.target));
  body.querySelector('[data-act="members"]')?.addEventListener('click',e=>guarded(()=>members(row),e.target));
  body.querySelector('[data-act="edit"]')?.addEventListener('click',()=>editResource(row));
  body.querySelector('[data-act="delete"]')?.addEventListener('click',e=>guarded(async()=>{if(!window.confirm('删除「'+label(row)+'」？相关部署可能受影响。'))return;await call('DELETE','/v1/'+where+'/{id}',{id,confirm:true});close();toast('已删除');await navigate(view,type);},e.target));
}
function editResource(row){
  const bp=type==='blueprints',a=row?.attributes||{};
  modal((row?'编辑':'新建')+labels[type],'<form id="form">'+fld('名称','<input required maxlength="200" id="name" value="'+E(a.name)+'">')+(bp?fld('说明','<textarea id="desc">'+E(a.description)+'</textarea>'):fld('配置描述文件（XML .mobileconfig）','<textarea required id="xml">'+E(a.customSettingsValues?.configurationProfile||'')+'</textarea>')+fld('读取本地文件','<input id="file" type="file" accept=".mobileconfig,.xml">'))+'<button class="primary">保存</button></form>');
  if($('file'))$('file').onchange=e=>guarded(async()=>{const f=e.target.files[0];if(f)$('xml').value=await f.text();});
  $('form').onsubmit=e=>{e.preventDefault();guarded(async()=>{
    const name=$('name').value.trim();if(!name)throw Error('请填写名称');
    const attributes=bp?{name,description:$('desc').value}:{name,type:'CUSTOM_SETTING',customSettingsValues:{configurationProfile:$('xml').value}};
    if(!bp && new DOMParser().parseFromString($('xml').value,'text/xml').querySelector('parsererror'))throw Error('XML 格式无效');
    if(!window.confirm('保存「'+name+'」到'+(session.mode==='demo'?'演示库':'当前组织')+'？'))return;
    await call(row?'PATCH':'POST','/v1/'+type+(row?'/{id}':''),{id:row?.id,body:{data:{type,...(row?{id:row.id}:{}),attributes}},confirm:true});
    close();toast('已保存');await navigate(view,type);
  },e.submitter);};
}
async function assign(ids){
  const t=modal('分配设备','<p class="subtle">正在获取可用目标…</p>');
  let current=0;
  async function form(dest){
    const rev=++current;const opts=await all('/v1/'+dest);if(!dialog.open||t!==modalRevision||rev!==current)return;
    body.innerHTML='<p class="notice">已选择 '+ids.length+' 台设备。分配预设集后，设备按注册情况接收配置。</p>'+fld('分配类型','<select id="dest">'+option('blueprints','加入预设集',dest==='blueprints')+option('mdmServers','分配管理服务',dest==='mdmServers')+'</select>')+fld('目标','<select id="target">'+opts.map(r=>option(r.id,label(r))).join('')+'</select>')+'<button class="primary" id="saveAssign" '+(!opts.length?'disabled':'')+'>确认分配</button><div id="msg" role="alert" class="statusline"></div>';
    $('dest').onchange=e=>guarded(()=>form(e.target.value),e.target);
    $('saveAssign').onclick=e=>guarded(async()=>{
      const target=$('target').value, records=ids.map(id=>({type:'orgDevices',id}));
      if(!confirm('将 '+ids.length+' 台设备分配至「'+$('target').selectedOptions[0].text+'」？'))return;
      let reply;
      if(dest==='blueprints')reply=await call('POST','/v1/blueprints/{id}/relationships/orgDevices',{id:target,body:{data:records},confirm:true});
      else reply=await call('POST','/v1/orgDeviceActivities',{body:{data:{type:'orgDeviceActivities',attributes:{activityType:'ASSIGN_DEVICES'},relationships:{mdmServer:{data:{type:'mdmServers',id:target}},devices:{data:records}}}},confirm:true});
      const task=reply.data?.id;
      modal('分配结果','<p class="notice">'+(task?'管理服务分配任务已提交。':'预设集分配已提交。安装进度以设备回报为准。')+'</p>'+(task?displayFields(reply.data)+btn('查询任务状态','task'):''));
      if(task)body.querySelector('[data-act="task"]').onclick=e=>guarded(async()=>{const r=await call('GET','/v1/orgDeviceActivities/{id}',{id:task});modal('任务状态',displayFields(r.data));},e.target);
      await navigate(view,type);
    },e.target);
  }
  await form('blueprints');
}
async function members(bp){
  const rels=['orgDevices','apps','packages','configurations','users','userGroups'];
  let counter=0;const t=modal(label(bp),'正在读取预设集…');
  async function load(rel){
    const ticket=++counter,path='/v1/blueprints/{id}/relationships/'+rel;
    const [items,links]=await Promise.all([all('/v1/'+rel),all(path,bp.id)]);
    if(t!==modalRevision||ticket!==counter||!dialog.open)return;
    const used=new Set(links.map(x=>x.id));const opts=items.map(r=>({...r,existing:used.has(r.id)}));
    for(const l of links)if(!items.some(x=>x.id===l.id))opts.push({...l,existing:true});
    body.innerHTML=fld('成员或内容类别','<select id="rel">'+rels.map(r=>option(r,labels[r],r===rel)).join('')+'</select>')+fld('操作','<select id="membershipAction">'+option('POST','添加到预设集')+option('DELETE','从预设集移除')+'</select>')+'<div class="checks" id="choices"></div><div class="actions"><button id="apply" class="primary">提交所选项</button></div><div id="msg" role="alert" class="statusline"></div>';
    function choices(){const remove=$('membershipAction').value==='DELETE';const available=opts.filter(r=>r.existing===remove);$('choices').innerHTML=available.map(r=>'<label><input type="checkbox" value="'+E(r.id)+'"> '+E(label(r))+'</label>').join('')||'<div class="empty">没有可选项</div>';}
    choices();$('membershipAction').onchange=choices;$('rel').onchange=e=>guarded(()=>load(e.target.value),e.target);
    $('apply').onclick=e=>guarded(async()=>{const data=[...$('choices').querySelectorAll(':checked')].map(x=>({type:rel,id:x.value}));if(!data.length)throw Error('请选择至少一项');const method=$('membershipAction').value;if(!confirm((method==='POST'?'添加':'移除')+' '+data.length+' 项？'))return;await call(method,path,{id:bp.id,body:{data},confirm:true});toast('预设集关系已更新');await load(rel);},e.target);
  }
  await load('orgDevices');
}

const groupCN={'Devices':'设备','Device Management Services':'管理服务','Users':'人员','UserGroups':'用户组','Organizational Units':'组织单位','Apps and Packages':'软件与安装包','Blueprints':'预设集','Configurations':'配置','Webhooks':'Webhook','Audit Events':'审计','Endpoints':'其他设备与组织查询'};
function workbench(){
  const ops=session.catalog, groups=[...new Set(ops.map(o=>o.group))];
  main.innerHTML=title('接口工作台','按苹果公开接口构建请求，查看实际响应。')+block('<form id="request">'+fld('资源类别','<select id="group">'+groups.map(g=>option(g,groupCN[g]||g)).join('')+'</select>')+fld('操作','<select id="op"></select>')+'<div id="params"></div><button class="primary" type="submit">执行请求</button></form><div class="statusline" role="alert" id="reqmsg"></div><div id="response"></div>')+'<div class="pad subtle">锁定、抹掉及丢失模式请前往 '+link('Apple 商务后台','https://business.apple.com/')+'。这些操作没有对应的公开 Apple Business API。</div>';
  function chooseGroup(){const g=$('group').value;$('op').innerHTML=ops.map((o,i)=>o.group===g?option(i,o.method+' · '+o.title):'').join('');params();}
  function params(){
    const o=ops[Number($('op').value)];
    const parts=o.path.split('/'),relation=parts.includes('relationships');
    const template=relation?{data:[{type:parts.at(-1),id:''}]}:{data:{type:parts[2],...(o.method==='PATCH'?{id:''}:{}),attributes:{}}};
    const q=o.path==='/v1/auditEvents'?{'filter[startTimestamp]':new Date(Date.now()-86400000).toISOString(),'filter[endTimestamp]':new Date().toISOString()}:{};
    $('params').innerHTML='<div class="notice"><code>'+E(o.method+' '+o.path)+'</code>　'+link('官方文档',o.doc)+'</div>'+(o.path.includes('{id}')?fld('资源 ID','<input required id="rid" autocomplete="off">'):'')+(o.query.length?fld('查询参数（JSON）','<textarea id="q">'+pretty(q)+'</textarea>')+'<small class="muted">'+E(o.query.join(' · '))+'</small>':'')+(o.body?fld('请求体（JSON）','<textarea required id="payload">'+pretty(template)+'</textarea>'):'');
    $('response').textContent='';$('reqmsg').textContent='';
  }
  $('group').onchange=chooseGroup;$('op').onchange=params;chooseGroup();
  $('request').onsubmit=async e=>{
    e.preventDefault();const submit=e.submitter;submit.disabled=true;$('reqmsg').textContent='';$('response').textContent='';
    try{
      const o=ops[Number($('op').value)],id=$('rid')?.value.trim(),body=$('payload')?JSON.parse($('payload').value):undefined,query=$('q')?JSON.parse($('q').value):{};
      if(!query||typeof query!=='object'||Array.isArray(query))throw Error('查询参数应为 JSON 对象');
      if(o.method!=='GET' && !confirm('将在'+(session.mode==='demo'?'演示库':'真实 Apple 商务组织')+'执行 '+o.title+'。请核对 ID 与请求内容。'))return;
      const target=$('response'),out=await call(o.method,o.path,{id,body,query,confirm:o.method!=='GET'});target.innerHTML='<h3>接口响应</h3><pre>'+pretty(out)+'</pre>';
    }catch(err){if($('reqmsg'))$('reqmsg').textContent=err.message;}finally{submit.disabled=false;}
  };
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||dialog.contains(b))return;
  if(b.dataset.nav){location.hash=b.dataset.nav;return;}
  if(b.dataset.type){navigate(view,b.dataset.type);return;}
  if(b.dataset.detail){guarded(()=>detail(b.dataset.detail),b);return;}
  switch(b.dataset.act){
    case 'refresh':navigate(view,type);break;case 'prev':page--;results();break;case 'next':page++;results();break;
    case 'create':editResource();break;case 'assign':guarded(()=>assign([...selected]),b);break;
  }
});
main.addEventListener('change',e=>{const id=e.target.dataset.pick;if(id){e.target.checked?selected.add(id):selected.delete(id);results();}});
function route(){const id=location.hash.slice(1);navigate(views.some(v=>v[1]===id)?id:'inventory');}
try{
  const res=await fetch('/api/session');if(!res.ok)throw Error('无法访问本机服务（HTTP '+res.status+'）');
  session=await res.json();
  if(!session.actor&&session.mode==='demo')session=await post('login',{id:'store'});
  if(!session.actor){login(session.mode);}
  else {accountControls(session);if(session.role==='staff'){document.querySelector('header a').remove();await employee({modal,close,toast});}else{window.addEventListener('hashchange',route);route();}}
}catch(e){main.innerHTML='<div class="error">'+E(e.message)+'</div>';}
