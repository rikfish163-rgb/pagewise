import { normalizeLoginEmail, validateAccountPassword } from '@/lib/password-form';
import { emailIssuer } from '@/server/email-login';
import { createExternalSession } from '@/server/oidc';
import { getPasswordCredential, hashPassword, verifyPassword } from '@/server/password-login';
import { authError, authJson, bindings } from '../_shared';

export async function POST(request: Request) {
  const url = new URL(request.url);
  if (process.env.NODE_ENV === 'production' || !['localhost','127.0.0.1'].includes(url.hostname)) {
    return new Response(null, {status:404});
  }
  const origin = request.headers.get('origin');
  if ((origin && origin !== url.origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
    return authError(403,'跨站请求已拒绝。');
  }
  const db = bindings.DB;
  if (!db) return authError(503,'账号存储尚未配置。');
  let data: Record<string,unknown>;
  try {
    data = request.headers.get('content-type')?.startsWith('application/json')
      ? await request.json() : Object.fromEntries(await request.formData());
  } catch {
    return authError(400,'登录请求无效。');
  }
  const mode = data?.mode;
  if (mode !== 'register' && mode !== 'login') return authError(400,'登录请求无效。');
  const email = normalizeLoginEmail(typeof data.email === 'string' ? data.email : null);
  const password = typeof data.password === 'string' ? data.password : '';
  let displayName = typeof data.name === 'string' ? data.name.trim() : '';
  if (!email) return authError(400,'请输入有效的邮箱地址。',{field:'email'});
  const invalid = validateAccountPassword(mode,{email,password,name:displayName});
  if (invalid) return authError(400,invalid.message,{field:invalid.field});
  let passwordHash: string;
  if (mode === 'register') {
    const owner = 'account:' + crypto.randomUUID();
    const now = Date.now();
    passwordHash = await hashPassword(password);
    try {
      await db.batch([
        db.prepare('INSERT INTO site_accounts(owner,display_name,email,created_at,last_seen) VALUES(?,?,?,?,?)')
          .bind(owner,displayName,email,now,now),
        db.prepare('INSERT INTO site_external_identities(issuer,subject,owner) VALUES(?,?,?)')
          .bind(emailIssuer,email,owner),
        db.prepare('INSERT INTO site_password_credentials(email,owner,password_hash,operation_id,changed_at) VALUES(?,?,?,?,?)')
          .bind(email,owner,passwordHash,crypto.randomUUID(),now),
      ]);
    } catch (error) {
      if (/UNIQUE constraint failed: site_(external_identities|password_credentials)/i.test(String(error))) {
        return authError(409,'这个邮箱已设置密码，请登录或找回密码。',{field:'email'});
      }
      throw error;
    }
  } else {
    const credential = await getPasswordCredential(db,email);
    if (!await verifyPassword(password,credential?.password_hash) || !credential) {
      return authError(401,'邮箱或密码不正确，请重试。',{field:'password'});
    }
    passwordHash = credential.password_hash;
    displayName = credential.display_name;
  }
  const session = await createExternalSession(db,request,{issuer:emailIssuer,subject:email,email,displayName},{passwordHash});
  return authJson({ok:true},session);
}
