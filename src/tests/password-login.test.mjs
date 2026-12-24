import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { applyMigrations } from "./sqlite-migrations.mjs";
import { validatePasswordForm } from "../lib/password-form.ts";
import { turnstileErrorMessage } from "../lib/turnstile-errors.ts";
import { translate } from "../lib/i18n.ts";
import { creditQuote } from "../server/learning-credits.ts";
import {
  emailLoginConfig, renderLoginEmail, sendLoginEmail, verifyLoginEmail,
} from "../server/email-login.ts";
import {
  completeEmailPassword, getPasswordCredential, hashPassword, reservePasswordAttempt, verifyPassword,
} from "../server/password-login.ts";
import {
  createExternalSession, externalSessionOwner,
} from "../server/oidc.ts";

const origin = "https://pagewise.htsjustin.com";
const config = emailLoginConfig({
  RESEND_API_KEY: "re_fixture",
  AUTH_EMAIL_FROM: "login@mail.example.com",
  SITE_AUTH_ORIGIN: origin,
  TURNSTILE_SITE_KEY: "fixture-site-key",
  TURNSTILE_SECRET_KEY: "fixture-secret-key",
});
const email = "reader@example.com";
const password = "reading with 页边 2026";
const cookiePair = cookie => cookie.split(";", 1)[0];
const request = cookie => new Request(origin + "/api/auth/password", {
  method: "POST",
  headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}) },
});

function database(t) {
  const sql = new DatabaseSync(":memory:");
  t.after(() => sql.close());
  applyMigrations(sql);
  const db = {
    prepare(query) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        all() { return { results: sql.prepare(query).all(...values) }; },
        async first() { return sql.prepare(query).get(...values) ?? null; },
        async run() { return sql.prepare(query).run(...values); },
      };
    },
    async batch(statements) {
      sql.exec("BEGIN");
      try {
        const results = statements.map(statement => statement.all());
        sql.exec("COMMIT");
        return results;
      } catch (error) {
        sql.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return { db, sql };
}

async function challenge(t, db, purpose = "register") {
  let code;
  const mock = t.mock.method(globalThis, "fetch", async (endpoint, init) => {
    assert.equal(endpoint, "https://api.resend.com/emails");
    const mail = JSON.parse(init.body);
    code = mail.text.match(/\b\d{6}\b/)[0];
    return Response.json({ id: "fixture-mail" });
  });
  const cookie = await sendLoginEmail(db, config, email, "/?document=lecture&page=2#reader", null, { purpose });
  mock.mock.restore();
  return { code, request: request(cookiePair(cookie)) };
}

const registration = code => ({
  mode: "register", email, password, name: "Reader", code, requestId: crypto.randomUUID(),
});

test("password form validation supports email/password login and all registration fields", () => {
  assert.equal(validatePasswordForm("login", { email, password }), null);
  assert.equal(validatePasswordForm("register", { email, password, name: "读者", code: "123456" }), null);
  assert.equal(validatePasswordForm("register", { email, password, name: "", code: "123456" }).field, "name");
  assert.equal(validatePasswordForm("register", { email, password: "short", name: "Reader", code: "123456" }).field, "password");
  assert.equal(validatePasswordForm("register", { email, password, name: "Reader", code: "12e456" }).field, "code");
  assert.equal(validatePasswordForm("login", { email: "invalid", password }).field, "email");
  assert.equal(validatePasswordForm("reset", { email, password, code: "123456" }), null);
});

test("verification errors distinguish configuration, network and expired challenges in both locales", () => {
  const cases = [
    ["110200", "当前域名未获准"],
    ["110100", "配置异常"],
    ["200100", "设备时间"],
    ["110620", "已超时"],
    ["200500", "连接失败"],
    ["300010", "Cloudflare"],
  ];
  for (const [code, text] of cases) {
    const message = turnstileErrorMessage(code);
    assert.ok(message.includes(text));
    assert.notEqual(translate("en", message), message);
  }
});

test("the password migration adds bounded columns while preserving prior codes and account data", (t) => {
  const sql = new DatabaseSync(":memory:");
  t.after(() => sql.close());
  applyMigrations(sql, { to: 10 });
  sql.exec(`INSERT INTO site_accounts(owner,display_name,email,created_at,last_seen) VALUES ('old-owner', 'Reader', '${email}', 1, 1);
    INSERT INTO site_email_challenges VALUES ('browser', '${email}', 'code-hash', '/', 'old-owner', 123, 2, 0);`);
  applyMigrations(sql, { from: 10 });
  assert.deepEqual({ ...sql.prepare("SELECT * FROM site_email_challenges").get() }, {
    browser_hash: "browser", email, code_hash: "code-hash", return_to: "/", legacy_owner: "old-owner",
    sent_at: 123, attempts: 2, consumed: 0, purpose: "login", completion_id: null, completion_hash: null,
  });
  assert.equal(sql.prepare("SELECT display_name FROM site_accounts WHERE owner = 'old-owner'").get().display_name, "Reader");
  assert.throws(() => sql.exec("UPDATE site_email_challenges SET purpose = 'invalid'"), /CHECK/);
});

test("registration and recovery emails use the selected locale and explicit purpose", () => {
  const registrationMail = renderLoginEmail("001234", "register", "en");
  assert.match(registrationMail.subject, /create your account/);
  assert.match(registrationMail.html, /<html lang="en">/);
  assert.match(registrationMail.text, /10 minutes/);
  assert(!registrationMail.text.includes("你的登录验证码"));
  const recoveryMail = renderLoginEmail("001234", "reset", "zh-CN");
  assert.match(recoveryMail.subject, /重设/);
  assert.match(recoveryMail.html, /001234/);
  assert.match(recoveryMail.html, /#f4f2ed/);
  assert.match(recoveryMail.html, /#fcfbf9/);
  assert.match(recoveryMail.html, /#141416/);
  assert.match(recoveryMail.html, /#1c54b2/);
  assert.doesNotMatch(recoveryMail.html, /#244b74|#f4f6f9/);
  assert.match(recoveryMail.text, /10 分钟/);
  assert.throws(() => renderLoginEmail("<script>"), /Invalid email/);
});

test("human verification UI exposes a focusable container and drops obsolete slider copy", () => {
  const emailPasswordForm = readFileSync(new URL("../components/EmailPasswordForm.tsx", import.meta.url), "utf8");
  const humanVerification = readFileSync(new URL("../components/HumanVerification.tsx", import.meta.url), "utf8");
  assert.match(humanVerification, /data-human-verification="true"/);
  assert.match(humanVerification, /tabIndex=\{-1\}/);
  assert.match(emailPasswordForm, /\[data-human-verification\]/);
  assert.doesNotMatch(emailPasswordForm, /input\[type="range"\]|滑动验证/);
});

test("passwords use independent salts and a memory-hard hash without trimming or truncation", async () => {
  const first = await hashPassword(password);
  const second = await hashPassword(password);
  assert.match(first, /^scrypt\$32768\$8\$3\$/);
  assert.notEqual(first, second);
  assert(!first.includes(password));
  assert.equal(await verifyPassword(password, first), true);
  assert.equal(await verifyPassword(password + " ", first), false);
  assert.equal(await verifyPassword("wrong password", undefined), false);
  await assert.rejects(verifyPassword(password, "broken stored hash"), /Invalid stored password hash/);
});

test("registration codes cannot be used for the old login or password reset", async (t) => {
  const { db, sql } = database(t);
  const proof = await challenge(t, db);
  assert.equal(await verifyLoginEmail(db, config, proof.request, proof.code, null), null);
  assert.equal(await verifyLoginEmail(db, config, proof.request, proof.code, null, { purpose: "reset", email }), null);
  assert.equal(sql.prepare("SELECT attempts, consumed FROM site_email_challenges").get().attempts, 0);
  assert.equal(sql.prepare("SELECT consumed FROM site_email_challenges").get().consumed, 0);
});

test("registering an existing email identity retains its owner and documents", async (t) => {
  const { db, sql } = database(t);
  sql.exec(`INSERT INTO site_accounts(owner,display_name,email,created_at,last_seen) VALUES ('original-owner', 'Old name', '${email}', 1, 1);
    INSERT INTO site_external_identities VALUES ('urn:pagewise:email', '${email}', 'original-owner');
    INSERT INTO documents VALUES ('lecture', 'original-owner', 'Lecture', 'pdf', 'Math', 'lecture.pdf', 1);`);
  const proof = await challenge(t, db);
  const input = registration(proof.code);
  const completed = await completeEmailPassword(db, config, proof.request, input);
  assert.equal(completed.identity.subject, email);
  assert.equal(completed.returnTo, "/?document=lecture&page=2#reader");
  const credential = await getPasswordCredential(db, email);
  assert.equal(credential.owner, "original-owner");
  assert.equal(await verifyPassword(password, credential.password_hash), true);
  assert.equal(sql.prepare("SELECT owner FROM documents WHERE id = 'lecture'").get().owner, "original-owner");
  const session = await createExternalSession(db, proof.request, completed.identity, { passwordHash: credential.password_hash });
  assert.equal(await externalSessionOwner(db, request(cookiePair(session))), "original-owner");
});

test("a wrong code has a bounded attempt count and never creates credentials", async (t) => {
  const { db, sql } = database(t);
  const proof = await challenge(t, db);
  const wrong = proof.code === "000000" ? "000001" : "000000";
  for (let attempt = 0; attempt < 5; attempt++) {
    await assert.rejects(completeEmailPassword(db, config, proof.request, registration(wrong)), /验证码/);
  }
  await assert.rejects(completeEmailPassword(db, config, proof.request, registration(proof.code)), /验证码/);
  assert.equal(sql.prepare("SELECT attempts FROM site_email_challenges").get().attempts, 5);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM site_password_credentials").get().count, 0);
});

test("duplicate registration retries use the same operation without replacing the password", async (t) => {
  const { db, sql } = database(t);
  const proof = await challenge(t, db);
  const input = registration(proof.code);
  const results = await Promise.all([
    completeEmailPassword(db, config, proof.request, input),
    completeEmailPassword(db, config, proof.request, input),
  ]);
  assert.equal(results.length, 2);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM site_accounts").get().count, 1);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM site_password_credentials").get().count, 1);
  const credential = await getPasswordCredential(db, email);
  await completeEmailPassword(db, config, proof.request, input);
  assert.equal((await getPasswordCredential(db, email)).password_hash, credential.password_hash);
  await assert.rejects(completeEmailPassword(db, config, proof.request, { ...input, password: "changed password" }), /验证码/);
});

test("a storage failure rolls back code consumption and permits a complete retry", async (t) => {
  const { db, sql } = database(t);
  const proof = await challenge(t, db);
  const input = registration(proof.code);
  const batch = db.batch;
  let fail = true;
  db.batch = async statements => {
    if (fail) {
      fail = false;
      throw new Error("Fixture storage unavailable");
    }
    return batch(statements);
  };
  await assert.rejects(completeEmailPassword(db, config, proof.request, input), /storage unavailable/);
  assert.equal(sql.prepare("SELECT consumed FROM site_email_challenges").get().consumed, 0);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM site_password_credentials").get().count, 0);
  await completeEmailPassword(db, config, proof.request, input);
  assert.equal(sql.prepare("SELECT consumed FROM site_email_challenges").get().consumed, 1);
});

test("resetting a password preserves ownership, revokes sessions, and rejects an old-password race", async (t) => {
  const { db, sql } = database(t);
  const signup = await challenge(t, db);
  const completed = await completeEmailPassword(db, config, signup.request, registration(signup.code));
  const oldCredential = await getPasswordCredential(db, email);
  const oldSession = await createExternalSession(db, request(), completed.identity, { passwordHash: oldCredential.password_hash });
  sql.prepare("UPDATE site_email_challenges SET sent_at = ?").run(Date.now() - 61_000);
  const reset = await challenge(t, db, "reset");
  const newPassword = "a new reading password";
  await completeEmailPassword(db, config, reset.request, {
    mode: "reset", email, password: newPassword, code: reset.code, requestId: crypto.randomUUID(),
  });
  const credential = await getPasswordCredential(db, email);
  assert.equal(credential.owner, oldCredential.owner);
  assert.equal(await verifyPassword(newPassword, credential.password_hash), true);
  assert.equal(await verifyPassword(password, credential.password_hash), false);
  assert.equal(await externalSessionOwner(db, request(cookiePair(oldSession))), undefined);
  await assert.rejects(createExternalSession(db, request(), completed.identity, { passwordHash: oldCredential.password_hash }));
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM site_sessions").get().count, 0);
});

test("a prior email-code account can set its first password through recovery", async (t) => {
  const { db } = database(t);
  const identity = { issuer: "urn:pagewise:email", subject: email, displayName: "Reader", email };
  const session = await createExternalSession(db, request(), identity);
  const owner = await externalSessionOwner(db, request(cookiePair(session)));
  const proof = await challenge(t, db, "reset");
  await completeEmailPassword(db, config, proof.request, {
    mode: "reset", email, password, code: proof.code, requestId: crypto.randomUUID(),
  });
  assert.equal((await getPasswordCredential(db, email)).owner, owner);
  assert.equal(await externalSessionOwner(db, request(cookiePair(session))), undefined);
});

test("password attempts are limited atomically per email and per client address", async (t) => {
  const { db, sql } = database(t);
  const attempts = await Promise.all(Array.from({ length: 15 }, () => reservePasswordAttempt(db, email, request())));
  assert.equal(attempts.filter(Boolean).length, 10);
  assert.equal(await reservePasswordAttempt(db, "another@example.com", request()), true);
  sql.exec("UPDATE site_auth_rate_limits SET window_start = 0");
  assert.equal(await reservePasswordAttempt(db, email, request()), true);
  const client = new Request(origin, { headers: { "CF-Connecting-IP": "192.0.2.1" } });
  const acrossEmails = await Promise.all(Array.from({ length: 35 }, (_, index) =>
    reservePasswordAttempt(db, `reader${index}@example.com`, client)));
  assert.equal(acrossEmails.filter(Boolean).length, 30);
  assert(!JSON.stringify(sql.prepare("SELECT * FROM site_auth_rate_limits").all()).includes(email));
});

test("the password endpoint requires real proof and completes registration, login and recovery through normal requests", async (t) => {
  const { db, sql } = database(t);
  const bindings = {
    DB: db, RESEND_API_KEY: config.key, AUTH_EMAIL_FROM: config.from,
    SITE_AUTH_ORIGIN: origin, TURNSTILE_SITE_KEY: config.siteKey, TURNSTILE_SECRET_KEY: config.secretKey,
  };
  globalThis.__pagewisePasswordTestBindings = bindings;
  const root = new URL("../", import.meta.url);
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === "cloudflare:workers") return {
        url: "data:text/javascript,export const env = globalThis.__pagewisePasswordTestBindings;",
        shortCircuit: true,
      };
      if (specifier.startsWith("@/")) return {
        url: new URL(specifier.slice(2) + ".ts", root).href, shortCircuit: true,
      };
      if (specifier === "../_shared") return {
        url: new URL("../_shared.ts", context.parentURL).href, shortCircuit: true,
      };
      return next(specifier, context);
    },
  });
  t.after(() => {
    hooks.deregister();
    delete globalThis.__pagewisePasswordTestBindings;
  });
  await t.test('dev login accepts only local development requests and rotates real password sessions', async () => {
    const { POST: devLogin } = await import('../app/api/auth/dev-login/route.ts');
    const local = 'http://localhost:5173';
    const input = {mode:'register', name:'Local Student', email:'dev@example.com',password};
    function postLocal(data,base=local,from=base) {
      return devLogin(new Request(base+'/api/auth/dev-login',{
        method:'POST',headers:{origin:from,...(data instanceof URLSearchParams?{}:{'content-type':'application/json'})},
        body:data instanceof URLSearchParams?data:JSON.stringify(data),
      }));
    }
    const previous = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      assert.equal((await postLocal(input)).status,404);
      process.env.NODE_ENV = 'development';
      assert.equal((await postLocal(input,origin)).status,404);
      assert.equal((await postLocal(input,'http://localhost.example.com')).status,404);
      assert.equal((await postLocal(input,local,origin)).status,403);
      const localDb = database(t);
      bindings.DB = localDb.db;
      const response = await postLocal(input);
      assert.equal(response.status,200);
      const cookie = response.headers.get('set-cookie');
      assert.match(cookie,/HttpOnly; Secure; SameSite=Lax/);
      const credential = await getPasswordCredential(localDb.db,input.email);
      assert.ok(await verifyPassword(password,credential.password_hash));
      assert.equal(await externalSessionOwner(localDb.db,request(cookiePair(cookie))),credential.owner);
      assert.equal((await postLocal(input)).status,409);
      assert.equal((await postLocal({...input,mode:'login',password:'wrong-password'})).status,401);
      const login = await postLocal(new URLSearchParams({...input,mode:'login'}),'http://127.0.0.1:5173');
      assert.equal(login.status,200);
      assert.notEqual(login.headers.get('set-cookie'),cookie);
      assert.equal(await externalSessionOwner(localDb.db,request(cookiePair(login.headers.get('set-cookie')))),credential.owner);
      assert.equal(localDb.sql.prepare('SELECT COUNT(*) n FROM site_accounts').get().n,1);
    } finally {
      bindings.DB = db;
      if (previous === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previous;
    }
  });
  const { POST } = await import("../app/api/auth/password/route.ts");
  let proof = { success: true, hostname: "attacker.example", action: "email_register_send" };
  let proofCalls = 0;
  let emails = 0;
  let code;
  t.mock.method(globalThis, "fetch", async (endpoint, init) => {
    if (endpoint === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
      proofCalls++;
      return Response.json(proof);
    }
    assert.equal(endpoint, "https://api.resend.com/emails");
    const mail = JSON.parse(init.body);
    emails++;
    code = mail.text.match(/\b\d{6}\b/)[0];
    assert.match(mail.html, new RegExp(code));
    return Response.json({ id: "fixture-email" });
  });
  function post(values, cookie, sourceOrigin = origin) {
    return new Request(origin + "/api/auth/password", {
      method: "POST", body: new URLSearchParams(values),
      headers: { Origin: sourceOrigin, "Sec-Fetch-Site": "same-origin", ...(cookie ? { Cookie: cookie } : {}) },
    });
  }
  function applyResponseCookies(existing, response) {
    const cookies = new Map(existing.split("; ").filter(Boolean).map(value => value.split("=")));
    for (const header of response.headers.getSetCookie()) {
      const [name, value] = cookiePair(header).split("=");
      if (/Max-Age=0(?:;|$)/i.test(header)) cookies.delete(name);
      else cookies.set(name, value);
    }
    return [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
  }
  const send = { action: "send_register", email, human_token: "fixture-proof", locale: "en", return_to: "/?document=lecture&page=2#reader" };
  assert.equal((await POST(post(send, null, "https://attacker.example"))).status, 403);
  assert.equal(proofCalls, 0);
  const duplicate = new URLSearchParams(send);
  duplicate.append("human_token", "other-proof");
  assert.equal((await POST(post(duplicate))).status, 400);
  assert.equal(proofCalls, 0);
  assert.equal((await POST(post(send))).status, 400);
  assert.equal(emails, 0);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM site_password_credentials").get().count, 0);
  proof = { ...proof, hostname: config.hostname };
  const sent = await POST(post(send));
  assert.equal(sent.status, 200);
  assert.equal(emails, 1);
  const browser = cookiePair(sent.headers.getSetCookie()[0]);
  const input = { action: "register", email, name: "Reader", password, code, request_id: crypto.randomUUID() };
  const wrongCode = code === "000000" ? "000001" : "000000";
  assert.equal((await POST(post({ ...input, code: wrongCode }, browser))).status, 400);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM site_password_credentials").get().count, 0);
  const registered = await POST(post(input, browser));
  assert.equal(registered.status, 200);
  assert.equal((await registered.json()).redirect, "/?document=lecture&page=2#reader");
  assert.match(registered.headers.get("Cache-Control"), /no-store/);
  const initialSession = registered.headers.getSetCookie()[0];
  assert.match(initialSession, /HttpOnly; Secure; SameSite=Lax/);
  const owner = await externalSessionOwner(db, request(cookiePair(initialSession)));
  assert.match(owner, /^account:/);
  assert.equal((await creditQuote(db, owner)).balance, 200);
  const registeredBrowser = applyResponseCookies(browser, registered);
  const registrationRetry = await POST(post(input, registeredBrowser));
  assert.equal(registrationRetry.status, 200, "a completion retry works after the browser applies response cookies");
  assert.equal(await externalSessionOwner(db, request(applyResponseCookies(registeredBrowser, registrationRetry))), owner);

  proof = { ...proof, action: "email_password_login" };
  const login = { action: "login", email, password, human_token: "fixture-proof", return_to: "//attacker.example" };
  const missingHuman = await POST(post({ ...login, human_token: "" }));
  assert.equal(missingHuman.status, 400);
  const missingHumanBody = await missingHuman.json();
  assert.equal(missingHumanBody.field, "human");
  assert.equal(missingHumanBody.error, "请完成人机验证后再试。");
  const wrongPassword = await POST(post({ ...login, password: "incorrect password" }));
  const unknownEmail = await POST(post({ ...login, email: "unknown@example.com" }));
  assert.equal(wrongPassword.status, 401);
  assert.deepEqual(await wrongPassword.json(), await unknownEmail.json());
  const loggedIn = await POST(post(login));
  assert.equal(loggedIn.status, 200);
  assert.equal((await loggedIn.json()).redirect, "/");
  assert.equal(await externalSessionOwner(db, request(cookiePair(loggedIn.headers.getSetCookie()[0]))), owner);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM site_accounts").get().count, 1);
  assert.equal((await creditQuote(db, owner)).balance, 200);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM credit_income").get().count, 1);

  sql.prepare("UPDATE site_email_challenges SET sent_at = ?").run(Date.now() - 61_000);
  const resetSend = { ...send, action: "send_reset" };
  assert.equal((await POST(post(resetSend, browser))).status, 400, "registration proof has a different purpose");
  proof = { ...proof, action: "email_reset_send" };
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const resetSent = await POST(post(resetSend, browser));
  assert.equal(resetSent.status, 200);
  const resetBrowser = cookiePair(resetSent.headers.getSetCookie()[0]);
  const newPassword = "updated reading password";
  const resetInput = {
    action: "reset", email, password: newPassword, code, request_id: crypto.randomUUID(),
  };
  const reset = await POST(post(resetInput, resetBrowser));
  assert.equal(reset.status, 200);
  assert.match((await reset.json()).redirect, /^\/login\?auth=password_reset/);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM site_sessions").get().count, 0);
  assert.equal(await verifyPassword(newPassword, (await getPasswordCredential(db, email)).password_hash), true);
  const resetRetry = await POST(post(resetInput, applyResponseCookies(resetBrowser, reset)));
  assert.equal(resetRetry.status, 200, "password recovery also supports retries after cookie application");
  const limited = await POST(post(resetSend));
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).retryAfter, 60);
  t.mock.timers.tick(12345);
  assert.equal((await (await POST(post(resetSend))).json()).retryAfter, 48);
  delete bindings.RESEND_API_KEY;
  delete bindings.AUTH_EMAIL_FROM;
  proof = { ...proof, action: "email_password_login" };
  assert.equal((await POST(post({ ...login, password:newPassword }))).status, 200);
  assert.equal((await POST(post(resetSend))).status, 503);
  sql.prepare("UPDATE site_auth_rate_limits SET attempts=10,window_start=?").run(Date.now()-130500);
  const blocked = await POST(post(login));
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).retryAfter, 770);
  assert.equal(blocked.headers.get("Retry-After"), "770");

});

test("resend delay takes the longest of the per-address hour and site day windows", async t=>{
  const { db } = database(t);
  const { emailRetryAfter } = await import("../server/email-login.ts");
  t.mock.timers.enable({apis:["Date"],now:Date.UTC(2026,1,1)});
  t.mock.method(globalThis,"fetch",async()=>Response.json({id:"mock"}));
  for (let i=0;i<3;i++) {
    await sendLoginEmail(db,config,email,"/",null);
    t.mock.timers.tick(60000);
  }
  assert.equal(await emailRetryAfter(db,email),3420);
  for (let i=0;i<87;i++) await sendLoginEmail(db,config,`other${i}@example.org`,"/",null);
  assert.equal(await emailRetryAfter(db,email),86220);
  t.mock.timers.tick(86220000);
  assert.equal(await emailRetryAfter(db,email),0);
});
