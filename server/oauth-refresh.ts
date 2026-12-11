import {
 buildVault, copilotEditorHeaders, kimiClientHeaders, normalizeVault, PersonalError, profilePath,
 type PersonalOAuthMeta, type PersonalProfile,
} from './personal-api.ts';
import {decodeVaultBytes, encodeVaultBytes} from './vault-crypto.ts';

export type OAuthRefreshEnv = {
 GOOGLE_CLIENT_ID?:string;
 GOOGLE_CLIENT_SECRET?:string;
 GEMINI_OAUTH_CLIENT_ID?:string;
 GEMINI_OAUTH_CLIENT_SECRET?:string;
};

type RefreshOptions = {
 profile:PersonalProfile;
 profileId:string;
 bucket:R2Bucket;
 owner:string;
 vaultSecrets?:readonly string[];
 oauthEnv?:OAuthRefreshEnv;
 fetchImpl?:typeof fetch;
 now?:number;
};

export class OAuthRefreshError extends PersonalError {
 constructor(message:string,status:number){super(message,status);}
}

const reauthorize=()=>new OAuthRefreshError('OAuth 登录令牌已失效，请在「模型来源」中重新授权。',401);
const badResponse=()=>new OAuthRefreshError('服务商返回了无效的 OAuth 令牌，请稍后重试。',502);
const conflict=()=>new OAuthRefreshError('自带 API 配置已变更，请重新打开模型来源。',409);
const tokenValue=(value:unknown)=>typeof value==='string'&&/^[!-~]+$/.test(value.trim())?value.trim():undefined;
const positiveSeconds=(value:unknown)=>{
 const seconds=typeof value==='string'&&/^\d+$/.test(value)?Number(value):value;
 return typeof seconds==='number'&&Number.isSafeInteger(seconds)&&seconds>0?seconds:undefined;
};
const isFresh=(p:PersonalProfile,now:number)=>p.oauth?.expiresAt!==undefined&&p.oauth.expiresAt-now>60_000&&p.key.trim().length>0;

function httpsEndpoint(value:string):URL|null {
 try {
  const url=new URL(value);
  return url.protocol==='https:'&&!url.port&&!url.username&&!url.password&&!url.hash?url:null;
 } catch {return null;}
}

function githubDomain(oauth:PersonalOAuthMeta):string {
 const domain=oauth.githubDomain?.toLowerCase()||'github.com';
 if(!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)||
    /\.(?:localhost|local|internal|test|home|lan|arpa|invalid|onion)$/.test(domain)) {
  throw new OAuthRefreshError('GitHub Enterprise 授权域名无效，请重新授权。',400);
 }
 return domain;
}

function copilotBase(value:unknown,domain:string):string|undefined {
 const url=typeof value==='string'?httpsEndpoint(value):null;
 if(!url||url.search||url.pathname!=='/')return undefined;
 if(url.hostname.endsWith('.githubcopilot.com')||url.hostname==='copilot-api.'+domain)return url.origin;
}

type TokenReply = {
 access_token?:unknown;
 refresh_token?:unknown;
 expires_in?:unknown;
 expires_at?:unknown;
 token?:unknown;
 endpoints?:{api?:unknown};
 error?:unknown;
};

async function requestToken(url:string,init:RequestInit,send:typeof fetch,copilot=false):Promise<TokenReply> {
 let response:Response;
 try {
  response=await send(url,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15_000)});
 } catch {
  throw new OAuthRefreshError('暂时无法连接 OAuth 服务商，请稍后重试。',502);
 }
 if(copilot&&response.status===401)throw reauthorize();
 const reply=await response.json().catch(()=>null) as TokenReply|null;
 if((response.status===400||response.status===401)&&reply?.error==='invalid_grant')throw reauthorize();
 if(!response.ok)throw new OAuthRefreshError(`OAuth 令牌刷新失败（HTTP ${response.status}），请稍后重试。`,502);
 if(!reply||typeof reply!=='object'||Array.isArray(reply))throw badResponse();
 return reply;
}

async function refreshToken(p:PersonalProfile,oauth:PersonalOAuthMeta,credential:string,env:OAuthRefreshEnv|undefined,send:typeof fetch,now:number) {
 if(oauth.provider==='github_copilot') {
  const domain=githubDomain(oauth);
  const root=domain==='github.com'?'https://api.github.com':`https://${domain}/api/v3`;
  const reply=await requestToken(root+'/copilot_internal/v2/token',{
   method:'GET',
   headers:{...copilotEditorHeaders,Authorization:'token '+credential,Accept:'application/json'},
  },send,true);
  const key=tokenValue(reply.token),expires=positiveSeconds(reply.expires_at);
  if(!key||!expires||expires*1000<=now)throw badResponse();
  return {key,base:copilotBase(reply.endpoints?.api,domain)??p.base,oauth:{...oauth,expiresAt:expires*1000}};
 }

 let url:string;
 let clientId:string;
 let headers:Record<string,string>={'Content-Type':'application/x-www-form-urlencoded'};
 const fields:Record<string,string>={grant_type:'refresh_token',refresh_token:credential};
 switch(oauth.provider) {
  case 'xai': {
   const endpoint=httpsEndpoint(oauth.tokenEndpoint||'https://auth.x.ai/oauth2/token');
   if(endpoint?.hostname!=='auth.x.ai')throw new OAuthRefreshError('xAI 授权端点无效，请重新授权。',400);
   url=endpoint.href;
   clientId='b1a00492-073a-47ea-816f-4c329264a828';
   break;
  }
  case 'kimi': {
   url=(oauth.region==='intl'?'https://auth.kimi.ai':'https://auth.kimi.com')+'/api/oauth/token';
   clientId='17e5f671-d194-4dfb-9706-5516cb48c098';
   const deviceId=oauth.deviceId??p.revision;
   oauth={...oauth,deviceId};
   headers={...headers,...kimiClientHeaders(deviceId)};
   break;
  }
  case 'openai_codex':
   url='https://auth.openai.com/oauth/token';
   clientId='app_EMoamEEZ73f0CkXaXp7hrann';
   fields.scope='openid profile email';
   break;
  case 'qwen':
   url='https://chat.qwen.ai/api/v1/oauth2/token';
   clientId='f0304373b74a44d2b584a3fb70ca9e56';
   break;
  case 'google_gemini': {
   url='https://oauth2.googleapis.com/token';
   const id=env?.GEMINI_OAUTH_CLIENT_ID||env?.GOOGLE_CLIENT_ID;
   const secret=env?.GEMINI_OAUTH_CLIENT_SECRET||env?.GOOGLE_CLIENT_SECRET;
   if(!id||!secret)throw new OAuthRefreshError('服务端尚未配置 Gemini OAuth 客户端。',503);
   clientId=id;
   fields.client_secret=secret;
   break;
  }
  case 'anthropic_claude':
   url='https://console.anthropic.com/v1/oauth/token';
   clientId='9d1c250a-e61b-44d9-88ed-5944d1962f5e';
   headers={'Content-Type':'application/json'};
   break;
  default:
   throw new OAuthRefreshError('当前 OAuth 服务商不支持自动刷新。',400);
 }
 fields.client_id=clientId;
 const body=oauth.provider==='anthropic_claude'?JSON.stringify(fields):new URLSearchParams(fields);
 const reply=await requestToken(url,{method:'POST',headers,body},send);
 const key=tokenValue(reply.access_token);
 const seconds=positiveSeconds(reply.expires_in)??(
  reply.expires_in===undefined&&(oauth.provider==='openai_codex'||oauth.provider==='xai')?3600:undefined
 );
 const expiresAt=seconds?now+seconds*1000:0;
 const rotated=tokenValue(reply.refresh_token);
 if(!key||!Number.isSafeInteger(expiresAt)||expiresAt<=now||(reply.refresh_token!==undefined&&!rotated))throw badResponse();
 return {key,base:p.base,oauth:{...oauth,refreshToken:rotated??oauth.refreshToken,expiresAt}};
}

const credentialsOf=(p:PersonalProfile)=>({key:p.key,base:p.base,oauth:p.oauth});
function sameCredentials(a:PersonalProfile,b:PersonalProfile):boolean {
 return a.key===b.key&&a.base===b.base&&a.oauth?.expiresAt===b.oauth?.expiresAt&&
  a.oauth?.githubToken===b.oauth?.githubToken&&a.oauth?.refreshToken===b.oauth?.refreshToken;
}

export async function ensureFreshOAuthProfile({
 profile,profileId,bucket,owner,vaultSecrets,oauthEnv,fetchImpl=fetch,now=Date.now(),
}:RefreshOptions):Promise<PersonalProfile> {
 const oauth=profile.oauth;
 if(profile.authType!=='oauth'||!oauth||oauth.provider==='openrouter'||oauth.provider==='deepseek'||isFresh(profile,now))return profile;

 const path=profilePath(owner);
 const read=async ()=>{
  const object=await bucket.get(path);
  if(!object)throw conflict();
  const {raw}=await decodeVaultBytes(await object.arrayBuffer(),vaultSecrets);
  const vault=normalizeVault(raw);
  const stored=vault?.profiles.find(p=>p.id===profileId);
  if(!vault||!stored||stored.revision!==profile.revision||
     stored.authType!=='oauth'||stored.oauth?.provider!==oauth.provider)throw conflict();
  return {object,vault,stored,oauth:stored.oauth};
 };
 let snapshot=await read();
 const source=snapshot.stored;
 if(isFresh(source,now))return {...profile,...credentialsOf(source)};
 const credential=oauth.provider==='github_copilot'?snapshot.oauth.githubToken:snapshot.oauth.refreshToken;
 if(!credential) {
  if(source.key.trim()&&(snapshot.oauth.expiresAt===undefined||snapshot.oauth.expiresAt>now)) {
   return sameCredentials(source,profile)?profile:{...profile,...credentialsOf(source)};
  }
  throw reauthorize();
 }
 if(!vaultSecrets?.some(secret=>secret.trim()))throw new OAuthRefreshError('服务端尚未配置凭据加密密钥。',503);

 let updated:Awaited<ReturnType<typeof refreshToken>>;
 try {
  updated=await refreshToken(source,snapshot.oauth,credential,oauthEnv,fetchImpl,now);
 } catch(error) {
  if(error instanceof OAuthRefreshError&&error.status===401) {
   // A concurrent request may have already redeemed and saved the rotating token.
   const latest=(await read()).stored;
   if(!sameCredentials(source,latest)&&isFresh(latest,now))return {...profile,...credentialsOf(latest)};
  }
  throw error;
 }

 for(let attempt=0;attempt<3;attempt++) {
  if(attempt>0)snapshot=await read();
  const {object,vault,stored}=snapshot;
  if(!sameCredentials(source,stored)) {
   if(stored.key.trim()&&stored.oauth?.expiresAt!==undefined&&stored.oauth.expiresAt>now) {
    return {...profile,...credentialsOf(stored)};
   }
   break;
  }
  const profiles=vault.profiles.map(p=>p.id===profileId?{...p,...updated}:p);
  const encoded=await encodeVaultBytes(buildVault(profiles,vault.activeProfileId),vaultSecrets);
  if(await bucket.put(path,encoded,{onlyIf:{etagMatches:object.etag}}))return {...profile,...updated};
 }
 throw new OAuthRefreshError('暂时无法保存 OAuth 令牌，请稍后重试。',503);
}
