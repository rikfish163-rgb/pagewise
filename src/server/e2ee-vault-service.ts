import {isVaultEnvelope} from '../lib/e2ee-vault.ts';
import type {E2EEVaultEnvelope} from '../lib/v3-contract.ts';

export async function handleE2EEVault(request: Request, path: string[], {db,owner}: {db:D1Database;owner:string}) {
 const reply=(value:unknown,status=200,revision?:string)=>Response.json(value,{
  status,headers:{'Cache-Control':'private, no-store',...(revision?{ETag:'"'+revision+'"'}:{})},
 });
 const conflict=()=>reply({error:'云端版本已变化，请重新拉取。'},409);
 if(path.length!==1||path[0]!=='vault-e2ee')return reply({error:'路径无效。'},404);
 if(!owner)return reply({error:'请先登录。'},401);
 if(request.method==='GET'){
  if(new URL(request.url).searchParams.get('view')==='status'){
   const row=await db.prepare('SELECT 1 AS present FROM user_e2ee_vaults WHERE owner=?').bind(owner).first();
   return reply({exists:!!row});
  }
  const row=await db.prepare(`SELECT version,kdf,kdf_iterations AS kdfIterations,cipher,salt,iv,ciphertext,
   key_check AS keyCheck,revision,updated_at AS updatedAt FROM user_e2ee_vaults WHERE owner=?`)
   .bind(owner).first<E2EEVaultEnvelope>();
  if(row?.keyCheck===null)delete row.keyCheck;
  return row?reply(row,200,row.revision):reply({error:'尚无云端密文。'},404);
 }
 const previous=request.headers.get('If-Match')?.match(/^"([a-z0-9_-]{1,80})"$/i)?.[1];
 if(request.headers.has('If-Match')&&!previous)return conflict();
 if(request.method==='DELETE'){
  if(!previous)return conflict();
  const result=await db.prepare('DELETE FROM user_e2ee_vaults WHERE owner=? AND revision=?').bind(owner,previous).run();
  return result.meta.changes?reply({deleted:true}):conflict();
 }
 if(request.method!=='PUT')return reply({error:'方法无效。'},405);
 const invalid=()=>reply({error:'仅接受有效的加密信封。'},400);
 if(Number(request.headers.get('Content-Length'))>1600000)return invalid();
 let e:unknown;
 const reader=request.body?.getReader();
 if(!reader)return invalid();
 let bytes=0,raw='';
 const decoder=new TextDecoder();
 for(;;){
  const {done,value}=await reader.read();
  if(done)break;
  bytes+=value.byteLength;
  if(bytes>1600000){await reader.cancel();return invalid();}
  raw+=decoder.decode(value,{stream:true});
 }
 try{e=JSON.parse(raw+decoder.decode());}catch{return invalid();}
 if(!isVaultEnvelope(e))return invalid();
 if(previous===e.revision)return conflict();
 const fields=[e.version,e.kdf,e.kdfIterations,e.cipher,e.salt,e.iv,e.ciphertext,e.keyCheck??null,e.revision,e.updatedAt,owner];
 const statement=previous
  ?db.prepare(`UPDATE user_e2ee_vaults SET version=?,kdf=?,kdf_iterations=?,cipher=?,salt=?,iv=?,
   ciphertext=?,key_check=?,revision=?,updated_at=? WHERE owner=? AND revision=?`).bind(...fields,previous)
  :db.prepare(`INSERT INTO user_e2ee_vaults
   (version,kdf,kdf_iterations,cipher,salt,iv,ciphertext,key_check,revision,updated_at,owner)
   VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(owner) DO NOTHING`).bind(...fields);
 return (await statement.run()).meta.changes?reply({revision:e.revision},200,e.revision):conflict();
}
