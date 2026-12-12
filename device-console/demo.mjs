import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const rec=(type,id,attributes)=>({type,id,attributes});
const err=(message,status=400)=>{throw Object.assign(Error(message),{status});};
function seed(){
  const model=['MacBook Pro 14″','iPad Air 11″','MacBook Air 13″','iPad Pro 11″','Mac mini','iPad (A16)','iMac 24″'];
  const s={};
  s.orgDevices=Array.from({length:32},(_,i)=>{
    const name=model[i%model.length],serial='DEMO'+String(28130+i);
    return rec('orgDevices',serial,{serialNumber:serial,deviceModel:name,productFamily:name.startsWith('iPad')?'iPad':'Mac',status:i%5===3?'UNASSIGNED':'ASSIGNED',deviceCapacity:name.startsWith('iPad')?'256 GB':'512 GB',addedToOrgDateTime:new Date(Date.now()-(i+1)*86400000).toISOString()});
  });
  s.mdmServers=[rec('mdmServers','builtin',{serverName:'Apple Business',serverType:'APPLE'}),rec('mdmServers','external',{serverName:'Jamf Pro',serverType:'EXTERNAL'})];
  s.assigned=Object.fromEntries(s.orgDevices.filter(d=>d.attributes.status==='ASSIGNED').map((d,i)=>[d.id,i%6?'builtin':'external']));
  s.mdmDevices=s.orgDevices.filter(d=>s.assigned[d.id]==='builtin').map((d,i)=>rec('mdmDevices','managed-'+i,{serialNumber:d.id,deviceName:d.attributes.deviceModel,productFamily:d.attributes.productFamily}));
  s.blueprints=['员工办公 Mac','门店工作 iPad','设计工作站'].map((n,i)=>rec('blueprints','bp-'+i,{name:n,status:'ACTIVE',description:['办公应用与基础设置','门店业务应用与网络设置','设计团队使用的工具'][i]}));
  s.apps=['Keynote','Numbers','Pages','企业微信'].map((n,i)=>rec('apps','app-'+i,{name:n}));
  s.packages=[rec('packages','pkg-1',{name:'办公打印组件',version:'1.2'})];
  s.configurations=[rec('configurations','cfg-1',{name:'办公网络',type:'WIFI'}),rec('configurations','cfg-2',{name:'会议室设置',type:'CUSTOM_SETTING'})];
  s.users=['林佳','陈屿'].map((name,i)=>rec('users','user-'+i,{givenName:name}));
  s.userGroups=[rec('userGroups','group-1',{name:'门店运营'})];
  s.organizationalUnits=[rec('organizationalUnits','ou-1',{name:'上海办公室'})];
  s.auditEvents=[];s.orgDeviceActivities=[];s.webhooks=[];
  s.members={'bp-0':{apps:['app-0','app-1'],configurations:['cfg-1'],orgDevices:s.mdmDevices.slice(0,3).map(r=>r.attributes.serialNumber)}};
  return s;
}
export function demoClient(dir=process.env.DEMO_DATA_DIR||new URL('./.runtime/',import.meta.url).pathname){
  mkdirSync(dir,{recursive:true,mode:0o700});const filename=join(dir,'demo.json');
  let db;try{db=JSON.parse(readFileSync(filename,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;db=seed();}
  if(!db.appCatalogInitialized){
    db.blueprints.push(rec('blueprints','bp-managed-pages',{name:'员工自助 · Pages',status:'ACTIVE'}));
    db.members['bp-managed-pages']={apps:['app-2'],orgDevices:[]};
    db.appCatalogInitialized=true;
    writeFileSync(filename+'.tmp',JSON.stringify(db),{mode:0o600});renameSync(filename+'.tmp',filename);
  }
  return ({method,path,body,query={}})=>{
    const [, ,type,id,sub,rel]=decodeURIComponent(path).split('/');
    function lookup(s,t,i){return s[t]?.find(r=>r.id===i) || err('未找到该资源',404);}
    function list(rows){const start=Number(query.cursor||0),limit=Number(query.limit||100);
      if(!Number.isInteger(start)||start<0||!Number.isInteger(limit)||limit<1||limit>1000)err('分页参数无效');
      return {data:rows.slice(start,start+limit),meta:{paging:{nextCursor:start+limit<rows.length?String(start+limit):null}}};
    }
    if(method==='GET'){
      if(!Array.isArray(db[type]))err('演示环境未模拟此接口；正式连接后由 Apple 返回结果',422);
      if(!id)return list(db[type]);
      const row=lookup(db,type,id);
      if(!sub)return {data:row};
      if(type==='blueprints' && sub==='relationships')return list((db.members[id]?.[rel]||[]).map(id=>({id,type:rel})));
      if(type==='orgDevices' && sub==='assignedServer')return {data:db.mdmServers.find(x=>x.id===db.assigned[id])||null};
      if(type==='orgDevices' && sub==='relationships')return {data:db.assigned[id]?{type:'mdmServers',id:db.assigned[id]}:null};
      if(type==='mdmServers' && sub==='relationships')return list(db.orgDevices.filter(x=>db.assigned[x.id]===id).map(x=>({id:x.id,type:'orgDevices'})));
      if(type==='mdmDevices' && sub==='details')return {data:rec('mdmDeviceDetails',id,{...row.attributes,osVersion:'26.1'})};
      err('演示数据未包含该项详情',422);
    }
    const s=structuredClone(db),data=body?.data;
    let result;
    if(type==='blueprints' && sub==='relationships'){
      lookup(s,type,id);
      if(!Array.isArray(data)||data.some(x=>x.type!==rel))err('关系数据无效');
      data.forEach(x=>lookup(s,rel,x.id));
      const membership=s.members[id]??={};const ids=new Set(membership[rel]||[]);
      data.forEach(x=>method==='POST'?ids.add(x.id):ids.delete(x.id));membership[rel]=[...ids];result={status:204};
    }else if(type==='orgDeviceActivities'){
      const action=data?.attributes?.activityType;
      if(!['ASSIGN_DEVICES','UNASSIGN_DEVICES'].includes(action))err('该操作仅在实机模式可用',422);
      const devices=data.relationships?.devices?.data;if(!devices?.length)err('请选择设备');
      const target=data.relationships.mdmServer?.data?.id;
      if(action==='ASSIGN_DEVICES')lookup(s,'mdmServers',target);
      for(const d of devices){const r=lookup(s,'orgDevices',d.id);r.attributes.status=action==='ASSIGN_DEVICES'?'ASSIGNED':'UNASSIGNED';if(action==='ASSIGN_DEVICES')s.assigned[d.id]=target;else delete s.assigned[d.id];}
      const r=rec(type,randomUUID(),{status:'COMPLETED',subStatus:'COMPLETED_WITH_SUCCESS',createdDateTime:new Date().toISOString()});s[type].push(r);result={data:r};
    }else if(['configurations','blueprints'].includes(type)){
      if(id)lookup(s,type,id);
      if(type==='configurations' && id && lookup(s,type,id).attributes.type!=='CUSTOM_SETTING')err('仅自定义配置支持此操作');
      if(method==='DELETE'){
        s[type]=s[type].filter(x=>x.id!==id);
        if(type==='blueprints')delete s.members[id];else for(const m of Object.values(s.members))if(m.configurations)m.configurations=m.configurations.filter(x=>x!==id);
        result={status:204};
      }else{
        if(data?.type!==type||(!id && !data.attributes?.name))err('资源类型或名称无效');
        const r=id?lookup(s,type,id):rec(type,randomUUID(),type==='blueprints'?{status:'ACTIVE'}:{});
        Object.assign(r.attributes,data.attributes);if(!id)s[type].push(r);
        if(data.relationships){if(type!=='blueprints')err('不支持该关系');const m=s.members[r.id]??={};for(const [k,v] of Object.entries(data.relationships)){if(!['apps','packages','configurations','orgDevices','users','userGroups'].includes(k))err('关系无效');v.data.forEach(x=>lookup(s,k,x.id));m[k]=v.data.map(x=>x.id);}}
        result={data:r};
      }
    }else err('此操作可在实机模式通过 Apple API 调用；演示库仅模拟设备分配及配置工作流',422);
    s.auditEvents.unshift(rec('auditEvents',randomUUID(),{eventType:method+' '+type,createdDateTime:new Date().toISOString(),resourceId:id||result.data?.id}));
    writeFileSync(filename+'.tmp',JSON.stringify(s),{mode:0o600});renameSync(filename+'.tmp',filename);db=s;return result;
  };
}
