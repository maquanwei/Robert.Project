import { createHash } from 'node:crypto';

function reject(message){throw Object.assign(new Error(message),{status:409});}

async function* records(call,path,query={}){
  const seen=new Set();
  let cursor;
  do {
    const result=await call({method:'GET',path,query:cursor?{...query,cursor}:query});
    if(!Array.isArray(result.data))reject('Apple 返回了意外的资源列表');
    yield* result.data;
    cursor=result.meta?.paging?.nextCursor || (result.links?.next && new URL(result.links.next).searchParams.get('cursor'));
    if(cursor && seen.has(cursor))reject('Apple 返回重复的分页游标');
    seen.add(cursor);
  } while(cursor);
}

export async function inspectAppBlueprint(call,target,expectedApp){
  const base='/v1/blueprints/'+encodeURIComponent(target)+'/relationships/';
  const found=await Promise.all(['apps','packages','configurations'].map(async key=>{
    const values=[];
    for await(const item of records(call,base+key)){values.push(item.id);if(values.length===2)break;}
    return values;
  }));
  const [apps,packages,configs]=found;
  if(apps.length!==1||packages.length||configs.length||(expectedApp && expectedApp!==apps[0]))
    reject('该预设集必须只包含获准的一个 App，且不能包含安装包或设备配置。');
  return apps[0];
}

export function appFlows(target,app,family=''){
  const key=createHash('sha256').update(target).digest('hex').slice(0,32);
  return ['install','remove'].map(action=>{
    const install=action==='install',verb=install?'安装':'移除',name=app.attributes?.name||app.id;
    return {id:'managed-app-'+key+'-'+action,name:verb+' '+name,family,description:'',
      app:{id:app.id,name,action},steps:[{kind:install?'addBlueprint':'removeBlueprint',target,label:name}]};
  });
}

export async function verifyManagedTarget(call,orgId){
  const org=await call({method:'GET',path:'/v1/orgDevices/'+encodeURIComponent(orgId)});
  const serial=org.data?.attributes?.serialNumber;
  if(!serial)reject('设备缺少可核对的序列号');
  for await(const device of records(call,'/v1/mdmDevices',{'fields[mdmDevices]':'serialNumber,enrolledUserId,productFamily'})){
    if(device.attributes?.serialNumber!==serial)continue;
    if(device.attributes.enrolledUserId)reject('此设备与用户关联，请由管理员按用户分配 App。');
    if(!['Mac','iPad'].includes(org.data.attributes.productFamily))reject('仅支持 Mac 和 iPad');
    return;
  }
  reject('此设备尚未注册到 Apple 商务内置设备管理。');
}
