import { changed } from './learning-credits.ts';
import { z } from 'zod';
import { normalizeLoginEmail } from '../lib/password-form.ts';
import { buildDigestMime, generateDailyDigest, type DigestDelivery, type DigestSettings } from '../lib/daily-digest.ts';
import { getLogicalNow } from './dev-clock.ts';
import { decodeVaultBytes, encodeVaultBytes, vaultSecretsFromEnv, type VaultEnvSecrets } from './vault-crypto.ts';

type DigestEnv = VaultEnvSecrets & {
  GMAIL_ACCESS_TOKEN?:string; GMAIL_OAUTH_ACCESS_TOKEN?:string; GMAIL_FROM?:string;
  RESEND_API_KEY?:string; AUTH_EMAIL_FROM?:string;
};
type Context = { db:D1Database; owner:string; origin:string; env?:DigestEnv; vaultSecrets?:readonly string[]; scheduled?:boolean; fetchImpl?:typeof fetch };
const json = (data:unknown,status=200) => Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
// An external request times out in 10s. Let the next hourly worker take over
// interrupted deliveries, including the last slot before local midnight.
const queueLeaseMs = 5 * 60_000;
const token = z.string().trim().min(1).max(8192).regex(/^[!-~]+$/);
const oauth = z.object({ accessToken:token, refreshToken:token.optional(), expiresAt:z.int().positive().optional() });
const settingsSchema = z.object({
  enabled:z.boolean(), recipientEmail:z.string().max(254), sendHour:z.int().min(0).max(23),
  timezone:z.string().min(1).max(80).refine(timeZone => {
    try { new Intl.DateTimeFormat('en',{timeZone}); return true; } catch { return false; }
  }),
  gmailTransport:z.enum(['auto','gmail_api','resend','local_eml']),
  gmailOAuth:oauth.nullable().optional(), gmailAccessToken:token.optional(),
}).partial();

function receiptLabel(delivery: DigestDelivery) {
  return delivery.transport === 'local_eml' && delivery.status === 'sent'
    ? { ...delivery, statusLabel:'本地已生成（未发外部邮箱）' }
    : delivery;
}

export async function handleDailyDigest(request:Request, path:string[], {db,owner,origin,env={},vaultSecrets,scheduled=false,fetchImpl=fetch}:Context) {
  const now = await getLogicalNow(db,owner);
  const route = path.join('/');
  const url = new URL(origin);
  const local = process.env.NODE_ENV !== 'production' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  const existing = await db.prepare(`SELECT enabled,recipient_email recipientEmail,send_hour sendHour,timezone,
    gmail_transport gmailTransport,last_sent_date lastSentDate,gmail_oauth_json secret FROM study_digest_settings WHERE owner=?`)
    .bind(owner).first<DigestSettings & { secret:string|null }>();
  const { secret, ...values } = existing ?? {
    enabled:false,recipientEmail:'',sendHour:22,timezone:'Asia/Shanghai',gmailTransport:'auto',secret:null,
  };
  const envToken = env.GMAIL_OAUTH_ACCESS_TOKEN || env.GMAIL_ACCESS_TOKEN;
  const settings: DigestSettings = { ...values, enabled:Boolean(values.enabled), hasGmailToken:!!(secret || envToken) };
  const from = normalizeLoginEmail(env.AUTH_EMAIL_FROM ?? null);
  const resend = !!(from && env.RESEND_API_KEY);
  const preview = () => generateDailyDigest(db,owner,url.origin,now,settings.timezone);
  if (route === 'digest' && request.method === 'GET') {
    const [digest, history] = await Promise.all([preview(),db.prepare(`SELECT id,digest_date digestDate,
      recipient_email recipientEmail,transport,status,subject,html_body htmlBody,deep_link_count deepLinkCount,
      provider_message_id providerMessageId,error_message errorMessage,sent_at sentAt,raw_mime rawMime
      FROM study_digest_deliveries WHERE owner=? ORDER BY sent_at DESC,rowid DESC LIMIT 10`).bind(owner).all<DigestDelivery>()]);
    if (!settings.recipientEmail) {
      const account = await db.prepare('SELECT email FROM site_accounts WHERE owner=?').bind(owner).first<{email:string|null}>();
      settings.recipientEmail = normalizeLoginEmail(account?.email ?? null) ?? '';
    }
    return json({ settings, digest, deliveries:history.results.map(receiptLabel), local, resend });
  }
  if (request.method !== 'POST') return json({error:'Method not allowed'},405);
  const keys = vaultSecrets ?? vaultSecretsFromEnv(env);
  if (route === 'digest/settings') {
    const parsed = settingsSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({error:'请检查时区、时间和投递设置'},400);
    const { gmailOAuth, gmailAccessToken, ...patch } = parsed.data;
    const next = { ...settings,...patch };
    const address = normalizeLoginEmail(next.recipientEmail);
    if (!address && (next.enabled || next.recipientEmail)) return json({error:'请输入有效邮箱'},400);
    next.recipientEmail = address ?? '';
    const credentials = gmailAccessToken ? { accessToken:gmailAccessToken } : gmailOAuth;
    let encrypted = credentials === null ? null : secret;
    if (credentials) {
      if (!keys.length) return json({error:'服务器未配置凭据加密密钥，无法保存令牌'},503);
      encrypted = new TextDecoder().decode(await encodeVaultBytes({ owner, gmail:credentials },keys));
    }
    next.hasGmailToken = !!(encrypted || envToken);
    await db.prepare(`INSERT INTO study_digest_settings
      (owner,enabled,recipient_email,send_hour,timezone,gmail_transport,gmail_oauth_json,updated_at)
      VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(owner) DO UPDATE SET enabled=excluded.enabled,
      recipient_email=excluded.recipient_email,send_hour=excluded.send_hour,timezone=excluded.timezone,
      gmail_transport=excluded.gmail_transport,gmail_oauth_json=excluded.gmail_oauth_json,updated_at=excluded.updated_at`)
      .bind(owner,Number(next.enabled),next.recipientEmail,next.sendHour,next.timezone,next.gmailTransport,encrypted,now).run();
    return json({ settings:next });
  }
  if (route !== 'digest/send') return json({error:'Not found'},404);
  if (scheduled && !settings.enabled) return json({skipped:true});
  const recipient = normalizeLoginEmail(settings.recipientEmail);
  if (!recipient) return json({error:'请先保存收件邮箱'},400);
  const transport = settings.gmailTransport === 'auto'
    ? settings.hasGmailToken ? 'gmail_api' : resend ? 'resend' : 'local_eml'
    : settings.gmailTransport;
  type Stalled = Pick<DigestDelivery,'id'|'sentAt'|'digestDate'|'subject'|'htmlBody'|'deepLinkCount'>;
  let stalled: Stalled | null = null;
  if (scheduled) {
    const hour = new Intl.DateTimeFormat('en-GB',{timeZone:settings.timezone,hour:'2-digit',hourCycle:'h23'}).format(now);
    stalled = await db.prepare(`SELECT id,sent_at sentAt,digest_date digestDate,subject,html_body htmlBody,deep_link_count deepLinkCount
      FROM study_digest_deliveries q WHERE owner=? AND recipient_email=? AND transport=? AND status='queued'
        AND sent_at<=? AND sent_at>? AND NOT EXISTS (
          SELECT 1 FROM study_digest_deliveries d WHERE d.owner=q.owner AND d.digest_date=q.digest_date
            AND (d.status='sent' OR (d.status='queued' AND d.sent_at>q.sent_at)))
      ORDER BY sent_at DESC,id LIMIT 1`)
      .bind(owner,recipient,transport,now-queueLeaseMs,now-86400000).first<Stalled>();
    if (!stalled && Number(hour) !== settings.sendHour) return json({skipped:true});
  }
  if (transport === 'local_eml' && !local) return json({error:'请配置 Gmail 或 Resend 投递通道'},503);
  if (transport === 'resend' && !resend) return json({error:'未配置 Resend 发件人或密钥'},503);
  let accessToken = envToken;
  if (transport === 'gmail_api' && secret) {
    try {
      const { raw,wasEncrypted } = await decodeVaultBytes(new TextEncoder().encode(secret),keys);
      const credentials = z.object({owner:z.literal(owner),gmail:oauth}).parse(raw);
      if (!wasEncrypted) throw new Error('Unencrypted credentials');
      accessToken = credentials.gmail.accessToken;
    } catch {
      return json({error:'无法解密 Gmail 凭据，请重新保存'},503);
    }
  }
  if (transport === 'gmail_api' && !accessToken) return json({error:'请先配置 Gmail 令牌'},400);
  const digest = stalled ?? await preview();
  const { digestDate,subject,htmlBody,deepLinkCount } = digest;
  const id = stalled?.id ?? crypto.randomUUID();
  const sender = transport === 'gmail_api' ? normalizeLoginEmail(env.GMAIL_FROM ?? null) ?? from ?? recipient
    : from ?? 'digest@pagewise.local';
  const { mime,raw } = buildDigestMime({subject,htmlBody,generatedAt:stalled?.sentAt ?? now},recipient,sender,id);
  const delivery:DigestDelivery = {
    id,digestDate,subject,htmlBody,deepLinkCount,recipientEmail:recipient,transport,
    status:'queued',sentAt:now,providerMessageId:null,...(transport === 'local_eml' ? { rawMime:mime } : {}),
  };
  let queued;
  if ('id' in digest) {
    // Compare-and-swap the lease; reuse the stored body and provider key.
    queued = await db.prepare(`UPDATE study_digest_deliveries SET sent_at=?
      WHERE owner=? AND id=? AND status='queued' AND sent_at=?
      AND NOT EXISTS (SELECT 1 FROM study_digest_deliveries WHERE owner=? AND digest_date=? AND status='sent')`)
      .bind(now,owner,id,digest.sentAt,owner,digestDate).run();
  } else {
    const summary = {
      pagesReadCount:digest.pagesReadCount,validFocusMinutes:digest.validFocusMinutes,afkPausedMinutes:digest.afkPausedMinutes,
      newFlashcardsCount:digest.newFlashcardsCount,reviewedFlashcardsCount:digest.reviewedFlashcardsCount,
      weak:digest.weakSpots.length,notes:digest.newTraceableNotes.length,conquered:digest.conqueredWeakSpots.length,due:digest.tomorrowDueQueue.length,
    };
    queued = await db.prepare(`INSERT INTO study_digest_deliveries(id,owner,digest_date,recipient_email,transport,status,
      subject,html_body,raw_mime,deep_link_count,summary_json,sent_at) SELECT ?,?,?,?,?,'queued',?,?,?,?,?,? WHERE ?=0 OR NOT EXISTS (
        SELECT 1 FROM study_digest_deliveries WHERE owner=? AND digest_date=? AND status IN ('queued','sent')
      )`)
      .bind(id,owner,digestDate,recipient,transport,subject,htmlBody,delivery.rawMime ?? null,deepLinkCount,JSON.stringify(summary),now,Number(scheduled),owner,digestDate).run();
  }
  if (!changed(queued)) return json({skipped:true});
  if (transport !== 'local_eml') {
    const gmail = transport === 'gmail_api';
    try {
      const response = await fetchImpl(gmail ? 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send' : 'https://api.resend.com/emails',{
        method:'POST',redirect:'manual',signal:AbortSignal.timeout(10000),
        headers:{ Authorization:'Bearer ' + (gmail ? accessToken : env.RESEND_API_KEY),'Content-Type':'application/json',
          ...(!gmail ? {'Idempotency-Key':id} : {}) },
        body:JSON.stringify(gmail ? {raw} : {from,to:[recipient],subject,html:htmlBody}),
      });
      if (!response.ok) throw new Error('Delivery rejected');
      delivery.providerMessageId = z.object({id:z.string().min(1)}).parse(await response.json()).id;
    } catch {
      delivery.errorMessage = '未能确认邮件投递，请检查发件凭据与收件箱';
    }
  }
  delivery.status = delivery.errorMessage ? 'failed' : 'sent';
  const receipt = db.prepare(`UPDATE study_digest_deliveries SET status=?,provider_message_id=?,error_message=?
    WHERE id=? AND owner=? AND status='queued' AND sent_at=?`).bind(delivery.status,delivery.providerMessageId,delivery.errorMessage ?? null,id,owner,now);
  if (delivery.errorMessage) {
    await receipt.run();
    return json({ error:delivery.errorMessage,delivery },502);
  }
  await db.batch([receipt,db.prepare('UPDATE study_digest_settings SET last_sent_date=? WHERE owner=?').bind(digestDate,owner)]);
  return json({ digest,delivery:receiptLabel(delivery) });
}

export async function dispatchDueDigests(ctx: Omit<Context,'owner'|'scheduled'>) {
  const { results } = await ctx.db.prepare('SELECT owner FROM study_digest_settings WHERE enabled=1').all<{owner:string}>();
  let failures = 0;
  for (const { owner } of results) {
    try {
      const request = new Request(new URL('/api/study/digest/send',ctx.origin),{method:'POST'});
      const response = await handleDailyDigest(request,['digest','send'],{...ctx,owner,scheduled:true});
      if (!response.ok) failures++;
    } catch {
      failures++;
    }
  }
  if (failures) throw new Error(`Scheduled digest failed for ${failures} account(s)`);
}
