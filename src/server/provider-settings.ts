import {streamHealthCheck} from './gateway-rectifier.ts';
import {
 profilePath,
 gatewaySettings,
 profileFrom,
 personalModels,
 probePersonal,
 checkRuntimeEndpoint,
 buildVault,
 normalizeVault,
 publicVault,
 MAX_VAULT_PROFILES,
 PersonalError,
 type PersonalProfile,
 type StoredPersonalProfile,
 type PersonalProfileVault,
} from './personal-api.ts';
import {ensureFreshOAuthProfile} from './oauth-refresh.ts';
import {probeVision} from './vision-probe.ts';
import {decodeVaultBytes,encodeVaultBytes,VaultDecryptionError} from './vault-crypto.ts';

type Dependencies={db?:D1Database;send?:typeof fetch;verify?:Parameters<typeof streamHealthCheck>[2];bucket:R2Bucket;owner:string;probe?:typeof probeVision;diagnose?:typeof probePersonal;vaultSecrets?:readonly string[]};
const reply=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store'}});
const conflict=()=>reply({error:'配置已更新，请重新打开模型来源。'},409);
const verified=(p:PersonalProfile)=>p.visionModels??(p.vision?[p.model]:[]);

export function selectedPersonalModel(p:PersonalProfile,id:unknown):PersonalProfile{
 const model=id===undefined?p.model:id;
 if(typeof model!=='string'||!(p.models??[p.model]).includes(model))throw new PersonalError('该模型未选入当前配置。');
 return {...p,model,vision:verified(p).includes(model)};
}

function activeOf(vault:PersonalProfileVault|null):StoredPersonalProfile|null {
 if(!vault)return null;
 return vault.profiles.find(p=>p.id===vault.activeProfileId)??vault.profiles[0]??null;
}

export async function handleProviderSettings(request:Request,path:string[],ctx:Dependencies){
 const action=path.slice(1).join('/'),key=profilePath(ctx.owner);
 if(!action&&request.method==='DELETE'){
  await ctx.bucket.delete(key);
  return reply({profile:null,profiles:[],activeProfileId:null});
 }

 const readVault=async ()=>{
  const object=await ctx.bucket.get(key);
  const vault=object?normalizeVault((await decodeVaultBytes(await object.arrayBuffer(),ctx.vaultSecrets)).raw):null;
  return {object,vault};
 };
 let object:R2ObjectBody|null;
 let vault:PersonalProfileVault|null;
 try {
  ({object,vault}=await readVault());
 } catch(error) {
  if(error instanceof VaultDecryptionError)return reply({error:error.message},500);
  throw error;
 }
 const active=activeOf(vault);

 if(!action&&request.method==='GET')return reply(publicVault(vault));

 const writeVault=async(nextVault:PersonalProfileVault,extra?:Record<string,unknown>)=>{
  const encoded=await encodeVaultBytes(nextVault,ctx.vaultSecrets);
  const updated=await ctx.bucket.put(
   key,
   encoded,
   object?{onlyIf:{etagMatches:object.etag}}:{onlyIf:{etagDoesNotMatch:'*'}},
  );
  return updated?reply({...publicVault(nextVault),...(extra??{})}):conflict();
 };

 const refreshStored=async (profile:StoredPersonalProfile,willWrite:boolean):Promise<StoredPersonalProfile>=>{
  const refreshed=await ensureFreshOAuthProfile({...ctx,profile,profileId:profile.id});
  if(refreshed===profile)return profile;
  if(!willWrite)return {...refreshed,id:profile.id};
  // Refresh may have written a new ETag. Use the current vault for the settings write.
  const latest=await readVault();
  const stored=latest.vault?.profiles.find(p=>p.id===profile.id);
  if(!stored||stored.revision!==profile.revision)throw new PersonalError('配置已更新，请重新打开模型来源。',409);
  ({object,vault}=latest);
  return stored;
 };

 // DELETE /api/study/personal-api/profiles/:id
 if(request.method==='DELETE'&&path.length===3&&path[1]==='profiles') {
  if(!vault)return reply({error:'尚未配置自带 API。'},404);
  const targetId=decodeURIComponent(path[2]);
  if(!vault.profiles.some(p=>p.id===targetId))return reply({error:'找不到要移除的配置。'},404);
  const remaining=vault.profiles.filter(p=>p.id!==targetId);
  if(!remaining.length) {
   await ctx.bucket.delete(key);
   return reply({profile:null,profiles:[],activeProfileId:null});
  }
  const nextActiveId=vault.activeProfileId===targetId?remaining[0].id:vault.activeProfileId;
  return writeVault(buildVault(remaining,nextActiveId));
 }

 if(request.method!=='POST'||!['','models','probe','vision','reveal','activate','import','stream-check','failover'].includes(action)) {
  return reply({error:'不存在的配置操作。'},404);
 }

 const v=await request.json() as Record<string,unknown>;
 if(!v||typeof v!=='object'||Array.isArray(v))throw new PersonalError('无效配置。');

 // POST /api/study/personal-api/activate
 if(action==='activate') {
  if(!vault||!active)return reply({error:'尚未配置自带 API。'},404);
  if(v.revision!==undefined&&v.revision!==active.revision)return conflict();
  const profileId=typeof v.profileId==='string'?v.profileId.trim():'';
  const target=vault.profiles.find(p=>p.id===profileId);
  if(!target)return reply({error:'找不到指定的配置。'},404);
  if(v.targetRevision!==undefined&&target.revision!==v.targetRevision)return conflict();
  return writeVault(buildVault(vault.profiles,target.id));
 }

 // POST /api/study/personal-api/import (batch import, 0 tokens — skips auto vision probe)
 if(action==='import') {
  if(v.revision!==undefined&&v.revision!==active?.revision)return conflict();
  if(!Array.isArray(v.profiles)||!v.profiles.length)throw new PersonalError('请选择至少一个要导入的配置。');
  if(v.profiles.length>MAX_VAULT_PROFILES)throw new PersonalError(`单次最多导入 ${MAX_VAULT_PROFILES} 个配置。`);
  const existing=[...(vault?.profiles??[])];
  const importedIds:string[]=[];
  for(const rawEntry of v.profiles) {
   if(!rawEntry||typeof rawEntry!=='object'||Array.isArray(rawEntry))throw new PersonalError('导入列表中存在无效配置。');
   const entry=rawEntry as Record<string,unknown>;
   const parsed=profileFrom(entry);
   // Imported files cannot authorize a destination for automatic failover.
   delete parsed.backupEnabled;
   checkRuntimeEndpoint(parsed,request.url);
   const requestedId=typeof entry.id==='string'&&/^[-\w]{1,40}$/.test(entry.id.trim())?entry.id.trim():'';
   const matchIndex=existing.findIndex(item=>(requestedId&&item.id===requestedId)||(item.name===parsed.name&&item.base===parsed.base&&item.protocol===parsed.protocol));
   if(matchIndex>=0) {
    const id=existing[matchIndex].id;
    existing[matchIndex]={...parsed,id};
    importedIds.push(id);
   } else {
    if(existing.length>=MAX_VAULT_PROFILES)throw new PersonalError(`最多保存 ${MAX_VAULT_PROFILES} 个云端配置，请先移除不需要的配置。`);
    const id=requestedId&&!existing.some(item=>item.id===requestedId)?requestedId:crypto.randomUUID().slice(0,12);
    existing.push({...parsed,id});
    importedIds.push(id);
   }
  }
  const nextActiveId=!vault||v.activateFirst===true?importedIds[0]:vault.activeProfileId;
  return writeVault(buildVault(existing,nextActiveId),{importedCount:importedIds.length});
 }

 const requestedProfileId=typeof v.profileId==='string'&&v.profileId.trim()?v.profileId.trim():undefined;
 const targetProfile=requestedProfileId&&vault?vault.profiles.find(p=>p.id===requestedProfileId)??null:active;

 if(action==='stream-check'||action==='failover'){
  if(!vault||!targetProfile)return reply({error:'找不到指定的配置。'},404);
  if(v.revision!==targetProfile.revision)return conflict();
  if(action==='stream-check'){
   const stored=await refreshStored(targetProfile,false);
   const chosen=selectedPersonalModel(stored,v.model);
   checkRuntimeEndpoint(chosen,request.url);
   return reply(await streamHealthCheck(chosen,ctx.send,ctx.verify,{db:ctx.db,owner:ctx.owner}));
  }
  const settings=gatewaySettings(v);
  if(!Object.keys(settings).length)throw new PersonalError('请设置模型映射或故障转移顺序。');
  const changed=settings.modelMap&&JSON.stringify(settings.modelMap)!==JSON.stringify(targetProfile.modelMap??{});
  const updated={...targetProfile,...settings,revision:crypto.randomUUID(),...(changed?{vision:false,visionModels:[]}:{})};
  return writeVault(buildVault(vault.profiles.map(p=>p.id===updated.id?updated:p),vault.activeProfileId));
 }

 if((action==='vision'||action==='reveal')&&!targetProfile)return reply({error:'尚未配置自带 API。'},404);

 const creatingNew=action===''&&v.createNew===true;
 let editing=creatingNew?null:targetProfile;
 const expectedRevision=creatingNew?active?.revision:editing?.revision;
 if(v.revision!==undefined&&v.revision!==expectedRevision)return conflict();

 if(action==='reveal'&&targetProfile) {
  if(targetProfile.authType==='oauth')return reply({error:'OAuth 授权凭据由系统托管，不支持明文查看。'},403);
  return v.revision===targetProfile.revision?reply({key:targetProfile.key}):conflict();
 }

 if(action==='vision'&&vault&&targetProfile) {
  if(v.revision!==targetProfile.revision)return conflict();
  const {model}=selectedPersonalModel(targetProfile,v.model);
  const stored=await refreshStored(targetProfile,true);
  const target=selectedPersonalModel(stored,model);
  checkRuntimeEndpoint(target,request.url);
  const ok=await (ctx.probe??probeVision)(target);
  const set=new Set(verified(stored));
  if(ok)set.add(target.model);else set.delete(target.model);
  const updatedProfile:StoredPersonalProfile={...stored,vision:set.has(stored.model),visionModels:[...set]};
  const currentVault=vault!;
  const nextProfiles=currentVault.profiles.map(item=>item.id===stored.id?updatedProfile:item);
  return writeVault(buildVault(nextProfiles,currentVault.activeProfileId));
 }

 const reuse=v.key===undefined||v.key===null||v.key==='';
 if(reuse&&(!editing||v.revision!==editing.revision))throw new PersonalError('请输入当前服务商的 API Key。');
 if(reuse&&editing?.authType==='oauth')editing=await refreshStored(editing,action==='');
 const copilotBase=reuse&&editing?.authType==='oauth'&&editing.oauth?.provider==='github_copilot'?editing.base:undefined;
 const p=profileFrom({...(editing&&editing.base===v.base?gatewaySettings(editing):{}),...v,base:copilotBase??v.base,model:action==='models'||(action==='probe'&&v.kind==='connect'&&!v.model)?'list':v.model,key:reuse?editing!.key:v.key});
 if(reuse&&p.base!==editing!.base)throw new PersonalError('Base URL 已改变，请为新地址重新输入 API Key。');
 if(reuse&&editing?.authType==='oauth') {
  p.authType='oauth';
  p.oauth=editing.oauth;
  p.accountLabel=editing.accountLabel;
 }
 // An edit of a v8 endpoint must not silently add a version prefix to its URLs.
 if(editing&&!editing.endpointVersion&&v.revision===editing.revision&&p.base===editing.base&&p.protocol===editing.protocol)delete p.endpointVersion;
 checkRuntimeEndpoint(p,request.url);
 if(action==='models')return reply({models:await personalModels(p)});
 if(action==='probe'){
  if(v.kind!=='connect'&&v.kind!=='model'&&v.kind!=='protocol')throw new PersonalError('请选择有效的检测方式。');
  return reply(await (ctx.diagnose??probePersonal)(p,v.kind));
 }

 const set=new Set(editing&&editing.base===p.base&&editing.key===p.key&&editing.protocol===p.protocol&&JSON.stringify(editing.modelMap)===JSON.stringify(p.modelMap)?verified(editing).filter(m=>(p.models??[p.model]).includes(m)):[]);
 p.vision=await (ctx.probe??probeVision)(p);
 if(p.vision)set.add(p.model);else set.delete(p.model);

 const existingProfiles=[...(vault?.profiles??[])];
 const id=editing?editing.id:existingProfiles.length?crypto.randomUUID().slice(0,12):'default';
 const stored:StoredPersonalProfile={...p,visionModels:[...set],id};
 if(p.endpointVersion===undefined)delete stored.endpointVersion;

 let nextProfiles:StoredPersonalProfile[];
 if(editing) {
  nextProfiles=existingProfiles.map(item=>item.id===editing.id?stored:item);
 } else {
  if(existingProfiles.length>=MAX_VAULT_PROFILES)throw new PersonalError(`最多保存 ${MAX_VAULT_PROFILES} 个云端配置，请先移除不需要的配置。`);
  nextProfiles=[...existingProfiles,stored];
 }
 return writeVault(buildVault(nextProfiles,stored.id));
}
