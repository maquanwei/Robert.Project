import { readFileSync } from 'node:fs';
import { createPrivateKey, randomUUID, sign } from 'node:crypto';

const endpoint = 'https://account.apple.com/auth/oauth2/token';
const audience = 'https://account.apple.com/auth/oauth2/v2/token';
const api = 'https://api-business.apple.com';
const encoded = value => Buffer.from(JSON.stringify(value)).toString('base64url');

export function appleClient(env, fetcher = fetch) {
  const client = env.APPLE_CLIENT_ID;
  const kid = env.APPLE_KEY_ID;
  const key = createPrivateKey(readFileSync(env.APPLE_KEY_FILE));
  if (!client || !kid || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1')
    throw new Error('请检查 Apple 客户端 ID、密钥 ID 和 P-256 PEM 私钥。');
  let cached, inflight;
  async function issue() {
    const now = Math.floor(Date.now()/1000);
    const claims = { iss: env.APPLE_TEAM_ID || client, sub: client, aud: audience, iat: now, exp: now+300, jti: randomUUID() };
    const unsigned = encoded({ alg:'ES256', kid, typ:'JWT' }) + '.' + encoded(claims);
    const signature = sign('SHA256', Buffer.from(unsigned), { key, dsaEncoding:'ieee-p1363' }).toString('base64url');
    const body = new URLSearchParams({ client_id:client, client_assertion:unsigned+'.'+signature, grant_type:'client_credentials', scope:'business.api', client_assertion_type:'urn:ietf:params:oauth:client-assertion-type:jwt-bearer' });
    const res = await fetcher(endpoint,{method:'POST',body,redirect:'error',signal:AbortSignal.timeout(20000)});
    if (!res.ok) throw new Error('Apple OAuth 认证失败（HTTP '+res.status+'），请检查服务端凭据和 API 账户。');
    const token = await res.json();
    if (!token.access_token) throw new Error('Apple 未返回访问令牌');
    cached = { token:token.access_token, expires:now+Number(token.expires_in || 300)-30 };
    return cached.token;
  }
  async function access() {
    if (cached && cached.expires > Date.now()/1000) return cached.token;
    inflight ??= issue().finally(()=>{inflight=null;});
    return inflight;
  }
  return async ({method,path,query,body}) => {
    const url = new URL(path,api);
    url.search = new URLSearchParams(query || {}).toString();
    const res = await fetcher(url,{method,redirect:'error',headers:{Authorization:'Bearer '+await access(),Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(30000)});
    if (res.status===401) cached=null;
    if (res.status===204) return {status:204};
    const data=await res.text();
    let result;
    try { result=JSON.parse(data); } catch { throw new Error('Apple 响应无法解析（HTTP '+res.status+'）'); }
    if (!res.ok) throw Object.assign(new Error(result.errors?.map(e=>e.detail||e.title||e.code).join('；') || 'Apple HTTP '+res.status),{status:res.status});
    return {status:res.status,...result};
  };
}
