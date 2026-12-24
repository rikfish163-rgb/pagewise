import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveVaultKey,encryptVaultPayload,decryptVaultPayload,VaultPassphraseError} from '../lib/e2ee-vault.ts';

const payload={profiles:[{key:'sk-secret-123',name:'物理'}]};
const phrase='a long passphrase 密码';
test('PBKDF2 produces a non-exportable AES key and authenticated randomized snapshots',async()=>{
 const key=await deriveVaultKey(phrase,new Uint8Array(16));
 assert.equal(key.algorithm.name,'AES-GCM');
 assert.equal(key.algorithm.length,256);
 assert.equal(key.extractable,false);
 const envelope=await encryptVaultPayload(payload,phrase);
 assert.equal(envelope.kdfIterations,310000);
 assert.doesNotMatch(JSON.stringify(envelope),/profiles|sk-secret|物理|passphrase/);
 assert.deepEqual(await decryptVaultPayload(JSON.parse(JSON.stringify(envelope)),phrase),payload);
 const next=await encryptVaultPayload(payload,phrase,{iterations:100000,revision:'second'});
 for(const field of ['salt','iv','revision','ciphertext','keyCheck']) assert.notEqual(next[field],envelope[field]);
 await assert.rejects(decryptVaultPayload(envelope,'wrong'),VaultPassphraseError);
 for(const field of ['ciphertext','keyCheck','revision','iv','salt']){
  const changed=(next[field][0]==='A'?'B':'A')+next[field].slice(1);
  await assert.rejects(decryptVaultPayload({...next,[field]:changed},phrase),VaultPassphraseError);
 }
 await assert.rejects(encryptVaultPayload(payload,phrase,{iterations:99999}));
});

import {DatabaseSync} from 'node:sqlite';
import {migration} from './sqlite-migrations.mjs';
import {handleE2EEVault} from '../server/e2ee-vault-service.ts';

test('D1 accepts only envelopes and atomically checks the authenticated owner and previous revision',async()=>{
 const sql=new DatabaseSync(':memory:');
 sql.exec(migration('0014_pagewise_v3'));
 const db={prepare(statement){
  const s=sql.prepare(statement);
  return {bind:(...args)=>({first:()=>s.get(...args),run:()=>({meta:s.run(...args)})})};
 }};
 const call=(method,data,etag,owner='one')=>handleE2EEVault(new Request('https://example.org/api/study/vault-e2ee',{
  method,body:JSON.stringify(data),headers:etag?{'If-Match':etag}:{},
 }),['vault-e2ee'],{db,owner});
 const e=await encryptVaultPayload(payload,phrase,{revision:'one'});
 for(const bad of [{apiKey:'abc'},{key:'secret'},payload,{'sk-foo':'secret'},{salt:'AA=='},{cipher:'AES'},{ciphertext:'not base64'},{kdfIterations:99999},{revision:'sk-example'}]){
  assert.equal((await call('PUT',{...e,...bad})).status,400);
 }
 assert.equal((await call('PUT',e)).status,200);
 assert.equal((await call('GET',undefined,undefined,'two')).status,404);
 const r=await call('GET');
 assert.equal(r.headers.get('etag'),'"one"');
 assert.deepEqual(await r.json(),e);
 assert.doesNotMatch(JSON.stringify(sql.prepare('SELECT * FROM user_e2ee_vaults').get()),/sk-secret|profiles|物理/);
 const next=await encryptVaultPayload(payload,phrase,{revision:'two'});
 assert.equal((await call('PUT',next)).status,409);
 assert.equal((await call('PUT',next,'"one"')).status,200);
 assert.equal((await call('PUT',e,'"one"')).status,409);
 assert.equal((await call('DELETE',undefined,'"one"')).status,409);
 assert.equal((await call('DELETE',undefined,'"two"')).status,200);
 assert.equal((await call('GET')).status,404);
 sql.close();
});

test('malformed or oversized uploads are rejected without D1 access or reflecting input',async()=>{
 const call=(body,owner='test')=>handleE2EEVault(new Request('https://example.org/api/study/vault-e2ee',{
  method:'PUT',body,
 }),['vault-e2ee'],{db:{},owner});
 for(const body of ['{"key":"sk-private"', 'x'.repeat(1600001), JSON.stringify({profiles:[]})]){
  const response=await call(body);
  assert.equal(response.status,400);
  assert.doesNotMatch(await response.text(),/sk-private/);
 }
 assert.equal((await call('{}','')).status,401);
});

test('backup presence is private, owner-scoped and carries no unlock or overwrite token',async()=>{
 const sql=new DatabaseSync(':memory:');
 sql.exec(migration('0014_pagewise_v3'));
 const db={prepare(stmt){
  const s=sql.prepare(stmt);
  return {bind:(...args)=>({first:()=>s.get(...args),run:()=>({meta:s.run(...args)})})};
 }};
 const call=(owner,envelope)=>handleE2EEVault(new Request('https://example.org/api/study/vault-e2ee?view=status',{
  method:envelope?'PUT':'GET',body:JSON.stringify(envelope),
 }),['vault-e2ee'],{db,owner});
 assert.equal((await call('')).status,401);
 assert.deepEqual(await (await call('a')).json(),{exists:false});
 assert.equal((await call('a',await encryptVaultPayload(payload,phrase))).status,200);
 const present=await call('a');
 assert.equal(present.headers.get('etag'),null);
 assert.match(present.headers.get('cache-control'),/no-store/);
 assert.deepEqual(await present.json(),{exists:true});
 assert.deepEqual(await (await call('b')).json(),{exists:false});
 sql.close();
});

test('passphrase feedback counts Unicode characters and does not lock out old backups',async()=>{
 const {passphraseFeedback}=await import('../lib/e2ee-vault.ts');
 assert.deepEqual(passphraseFeedback('🔒'.repeat(6)),{length:6,canUpload:false,strength:'弱'});
 assert.equal(passphraseFeedback(' '.repeat(12)).canUpload,false);
 assert.equal(passphraseFeedback('a'.repeat(18)).strength,'弱');
 assert.equal(passphraseFeedback(phrase).strength,'强');
 const old=await encryptVaultPayload(payload,'short');
 assert.deepEqual(await decryptVaultPayload(old,'short'),payload);
});
