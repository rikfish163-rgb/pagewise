import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { applyMigrations } from "../../../tests/sqlite-migrations.mjs";
import { creditQuote } from "../../../server/learning-credits.ts";
import {
  consumeLoginTransaction, createExternalSession, exchangeExternalCode,
  externalSessionOwner, hashSession, linkExternalIdentity, oidcConfig, randomToken,
  revokeExternalSession, safeAuthReturnTo, sameOriginAuthWrite, sessionCookieName,
  startExternalLogin, transactionCookieName,
} from "../../../server/oidc.ts";
import {
  emailLoginConfig, normalizeLoginEmail, renderLoginEmail, sendLoginEmail, verifyHuman, verifyLoginEmail,
} from "../../../server/email-login.ts";

const bindings = {
  GOOGLE_CLIENT_ID: "fixture-client.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "fixture-secret",
  SITE_AUTH_ORIGIN: "https://pagewise.htsjustin.com",
};
const config = oidcConfig(bindings);
const issuer = "https://accounts.google.com";
const authorize = issuer + "/o/oauth2/v2/auth";
const tokenUrl = "https://oauth2.googleapis.com/token";
const jwksUrl = "https://www.googleapis.com/oauth2/v3/certs";
const request = (cookie) => new Request(config.redirectUri, { headers: cookie ? { Cookie: cookie } : {} });
const cookiePair = (setCookie) => setCookie.split(";", 1)[0];
const emailBindings = {
  RESEND_API_KEY: "re_fixture",
  AUTH_EMAIL_FROM: "login@mail.example.com",
  SITE_AUTH_ORIGIN: bindings.SITE_AUTH_ORIGIN,
  TURNSTILE_SITE_KEY: "fixture-site-key",
  TURNSTILE_SECRET_KEY: "fixture-secret-key",
};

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
        run() { return { meta: sql.prepare(query).run(...values) }; },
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

test("requires explicit HTTPS Google bindings and restricts logout and link origins", () => {
  assert.equal(Boolean(oidcConfig()), false);
  for (const invalid of [
    { GOOGLE_CLIENT_ID: "fixture-client" },
    { GOOGLE_CLIENT_ID: "fixture.apps.googleusercontent.com.example" },
    { GOOGLE_CLIENT_SECRET: "" },
    { SITE_AUTH_ORIGIN: "https://pagewise.example/path" },
  ]) assert.equal(Boolean(oidcConfig({ ...bindings, ...invalid })), false);
  assert.equal(Boolean(oidcConfig(bindings)), true);
  assert.equal(config.redirectUri, "https://pagewise.htsjustin.com/api/auth/callback");
  for (const origin of ["null", "https://sub.pagewise.example", undefined]) {
    const headers = origin ? { Origin: origin } : {};
    assert.equal(sameOriginAuthWrite(bindings, new Request(config.redirectUri, { headers })), false);
  }
  const headers = { Origin: config.siteOrigin, "Sec-Fetch-Site": "same-origin" };
  assert.equal(sameOriginAuthWrite(bindings, new Request(config.redirectUri, { method: "POST", headers })), true);
  headers["Sec-Fetch-Site"] = "same-site";
  assert.equal(sameOriginAuthWrite(bindings, new Request(config.redirectUri, { method: "POST", headers })), false);

  for (const value of ["//elsewhere.example", "/\\elsewhere.example", "/api/auth/login", "/?redirect=https://elsewhere.example"]) {
    assert.equal(safeAuthReturnTo(value), "/");
  }
  assert.equal(safeAuthReturnTo("/?document=abc-123&page=3#reader"), "/?document=abc-123&page=3#reader");
});

test("starts Google authorization with S256 and consumes each transaction only in its browser", async (t) => {
  const { db, sql } = database(t);
  t.mock.method(globalThis, "fetch", () => assert.fail("Authorization uses the fixed Google endpoint"));
  const { location, cookie } = await startExternalLogin(db, config, request(), {
    intent: "login", returnTo: "/?document=abc&page=3#reader",
  });
  const url = new URL(location);
  assert.equal(url.origin + url.pathname, authorize);
  assert.equal(url.searchParams.get("prompt"), "select_account");
  assert.equal(url.searchParams.get("redirect_uri"), config.redirectUri);
  assert.equal(url.searchParams.get("scope"), "openid profile email");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("client_secret"), null);
  assert.match(cookie, /^__Host-pagewise_oidc=[\w-]{43}; Path=\/; Max-Age=300; HttpOnly; Secure; SameSite=Lax$/);

  const state = url.searchParams.get("state");
  const callback = request(cookiePair(cookie));
  const row = sql.prepare("SELECT state_hash, browser_hash FROM site_login_transactions").get();
  assert.equal(row.state_hash, await hashSession(state));
  assert.equal(row.browser_hash, await hashSession(cookiePair(cookie).slice(transactionCookieName.length + 1)));
  assert.equal(await consumeLoginTransaction(db, callback, randomToken()), null);
  assert.equal(await consumeLoginTransaction(db, request(transactionCookieName + "=" + randomToken()), state), null);
  const attempts = await Promise.all([
    consumeLoginTransaction(db, callback, state),
    consumeLoginTransaction(db, callback, state),
  ]);
  const transaction = attempts.find(Boolean);
  assert.equal(attempts.filter(Boolean).length, 1);
  assert.equal(transaction.return_to, "/?document=abc&page=3#reader");
  assert.equal(transaction.nonce, url.searchParams.get("nonce"));
  assert.equal(url.searchParams.get("code_challenge"),
    createHash("sha256").update(transaction.code_verifier).digest("base64url"));

  const pending = await startExternalLogin(db, config, request(), {
    intent: "login", returnTo: "/",
  });
  sql.exec("UPDATE site_login_transactions SET expires_at = 0");
  assert.equal(await consumeLoginTransaction(db, request(cookiePair(pending.cookie)),
    new URL(pending.location).searchParams.get("state")), null);
});

test("accepts only a matching, signed RS256 token and rejects token and JWKS redirects", async (t) => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const forgedKey = (await generateKeyPair("RS256")).privateKey;
  const jwk = { ...await exportJWK(publicKey), kid: "fixture", use: "sig", alg: "RS256" };
  const now = Math.floor(Date.now() / 1000);
  const transaction = {
    nonce: randomToken(), code_verifier: randomToken(), intent: "login", legacy_owner: null,
    expires_at: Date.now() + 300_000, return_to: "/",
  };

  let tokens, jwks;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(init.redirect, "manual");
    if (String(url) === jwksUrl) return jwks();
    assert.equal(String(url), tokenUrl);
    assert.equal(init.method, "POST");
    const form = new URLSearchParams(init.body);
    assert.equal(form.get("client_secret"), bindings.GOOGLE_CLIENT_SECRET);
    assert.equal(form.get("client_id"), bindings.GOOGLE_CLIENT_ID);
    assert.equal(form.get("redirect_uri"), config.redirectUri);
    assert.equal(form.get("code_verifier"), transaction.code_verifier);
    return tokens();
  });

  jwks = () => Response.json({ keys: [jwk] });
  const sign = (claims = {}, key = privateKey, alg = "RS256") => new SignJWT({
    iss: issuer, aud: config.clientId, sub: "subject", iat: now, exp: now + 300,
    nonce: transaction.nonce, email: "reader@example.com", email_verified: true, ...claims,
  }).setProtectedHeader({ alg, kid: "fixture" }).sign(key);
  const exchange = async (jwt, txn = transaction) => {
    tokens = () => Response.json({ id_token: jwt, access_token: "never returned" });
    return exchangeExternalCode(config, "fixture-code", txn);
  };

  assert.deepEqual(await exchange(await sign()), {
    issuer, subject: "subject", displayName: "页边账号", email: "reader@example.com",
  });
  assert.equal((await exchange(await sign({ email_verified: false }))).email, null);

  for (const claims of [
    { iss: issuer + "/" }, { aud: "another-client" }, { aud: [config.clientId, "other-audience"] },
    { azp: "another-client" }, { nonce: randomToken() }, { exp: now - 120 }, { iat: now - 600 },
  ]) await assert.rejects(exchange(await sign(claims)));
  await assert.rejects(exchange(await sign({}, forgedKey)));
  await assert.rejects(exchange(await sign({}, crypto.getRandomValues(new Uint8Array(32)), "HS256")));

  const link = { ...transaction, intent: "link", legacy_owner: "legacy" };
  assert.equal((await exchange(await sign(), link)).subject, "subject");
  assert.equal((await exchange(await sign({ iss: "accounts.google.com" }))).issuer, issuer);

  tokens = () => Response.redirect("https://elsewhere.example/token", 307);
  await assert.rejects(exchangeExternalCode(config, "fixture-code", transaction));
  jwks = () => Response.redirect("https://elsewhere.example/jwks", 302);
  await assert.rejects(exchange(await sign()));
});

test("session rotation and revocation preserve provider ownership and never link by email", async (t) => {
  const { db, sql } = database(t);
  sql.exec("INSERT INTO site_accounts(owner,display_name,email,created_at,last_seen) VALUES ('legacy', 'Legacy', 'same@example.com', 1, 1), ('other', 'Other', NULL, 1, 1)");
  const external = { issuer, subject: "new-external", displayName: "Reader", email: "same@example.com" };
  const original = await createExternalSession(db, request(), external);
  assert.match(original, /^__Host-pagewise_session=[\w-]{43}; Path=\/; Max-Age=28800; HttpOnly; Secure; SameSite=Lax$/);
  const originalRequest = request(cookiePair(original));
  const owner = await externalSessionOwner(db, originalRequest);
  assert.match(owner, /^account:/);
  assert.equal((await creditQuote(db, owner)).balance, 200);
  assert.equal(sql.prepare("SELECT email FROM site_accounts WHERE owner = ?").get(owner).email, external.email);
  assert.equal(await linkExternalIdentity(db, request(), external, "legacy"), false);

  const linked = { ...external, subject: "new-link" };
  assert.equal(await linkExternalIdentity(db, originalRequest, linked, "legacy"), false);
  assert.equal(await linkExternalIdentity(db, request(), linked, "legacy"), true);
  assert.equal(await linkExternalIdentity(db, request(), linked, "legacy"), true);
  assert.equal(await linkExternalIdentity(db, request(), linked, "other"), false);

  const rotated = await createExternalSession(db, originalRequest, linked);
  const rotatedRequest = request(cookiePair(rotated));
  assert.equal(await externalSessionOwner(db, originalRequest), undefined);
  assert.equal(await externalSessionOwner(db, rotatedRequest), "legacy");
  assert.equal((await creditQuote(db, "legacy")).balance, 200);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM credit_income").get().count, 2);
  const snapshot = sql.prepare("SELECT token_hash FROM site_sessions").get();
  assert.equal(snapshot.token_hash, await hashSession(cookiePair(rotated).slice(sessionCookieName.length + 1)));
  await revokeExternalSession({ DB: db }, rotatedRequest);
  assert.equal(await externalSessionOwner(db, rotatedRequest), undefined);
});

test("GitHub uses its own callback, PKCE, and a stable user ID without forwarding tokens elsewhere", async (t) => {
  const { db, sql } = database(t);
  const github = oidcConfig({
    ...bindings, GITHUB_CLIENT_ID: "github_client", GITHUB_CLIENT_SECRET: "github-secret",
  }, "github");
  const { location, cookie } = await startExternalLogin(db, github, request(), { intent: "login", returnTo: "/" });
  const url = new URL(location);
  assert.equal(url.origin + url.pathname, "https://github.com/login/oauth/authorize");
  assert.equal(url.searchParams.get("redirect_uri"), "https://pagewise.htsjustin.com/api/auth/callback/github");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("nonce"), null);
  assert.equal(github.issuer, "https://github.com/login/oauth");
  const transaction = await consumeLoginTransaction(db, request(cookiePair(cookie)), url.searchParams.get("state"));
  assert(transaction);

  let fetches = 0;
  t.mock.method(globalThis, "fetch", async (endpoint, init) => {
    fetches++;
    assert.equal(init.redirect, "manual");
    if (endpoint === "https://github.com/login/oauth/access_token") {
      const form = new URLSearchParams(init.body);
      assert.equal(form.get("code_verifier"), transaction.code_verifier);
      assert.equal(form.get("redirect_uri"), github.redirectUri);
      return Response.json({ access_token: "gho_fixture" });
    }
    assert.equal(endpoint, "https://api.github.com/user");
    assert.equal(init.headers.Authorization, "Bearer gho_fixture");
    return Response.json({ id: 4382, login: "reader", email: "unverified@example.com" });
  });
  await assert.rejects(exchangeExternalCode(config, "code", transaction), /provider mismatch/);
  assert.equal(fetches, 0);
  const identity = await exchangeExternalCode(github, "code", transaction);
  assert.deepEqual(identity, {
    issuer: "https://github.com/login/oauth", subject: "4382", displayName: "reader", email: null,
  });
  assert.equal(fetches, 2);
  const session = await createExternalSession(db, request(), identity);
  const owner = await externalSessionOwner(db, request(cookiePair(session)));
  assert.equal((await creditQuote(db, owner)).balance, 200);
  const retry = await createExternalSession(db, request(cookiePair(session)), identity);
  assert.equal(await externalSessionOwner(db, request(cookiePair(retry))), owner);
  assert.equal((await creditQuote(db, owner)).balance, 200);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM credit_income").get().count, 1);
});

test("X uses OAuth 2.0 PKCE with Basic Auth token exchange and /2/users/me identity", async (t) => {
  const { db, sql } = database(t);
  assert.equal(Boolean(oidcConfig({ ...bindings, X_CLIENT_ID: "", X_CLIENT_SECRET: "x-secret" }, "x")), false);
  assert.equal(Boolean(oidcConfig({ ...bindings, X_CLIENT_ID: "bad id with spaces", X_CLIENT_SECRET: "x-secret" }, "x")), false);

  const xConfig = oidcConfig({
    ...bindings,
    X_CLIENT_ID: "dG9rZW4tY2xpZW50:1_a-b=c.d",
    X_CLIENT_SECRET: "x-secret-value",
  }, "x");
  assert(xConfig);
  assert.equal(xConfig.issuer, "https://x.com/i/oauth2");
  assert.equal(xConfig.redirectUri, "https://pagewise.htsjustin.com/api/auth/callback/x");

  const github = oidcConfig({
    ...bindings, GITHUB_CLIENT_ID: "github_client", GITHUB_CLIENT_SECRET: "github-secret",
  }, "github");
  assert(github);

  const { location, cookie } = await startExternalLogin(db, xConfig, request(), { intent: "login", returnTo: "/" });
  const url = new URL(location);
  assert.equal(url.origin + url.pathname, "https://x.com/i/oauth2/authorize");
  assert.equal(url.searchParams.get("redirect_uri"), "https://pagewise.htsjustin.com/api/auth/callback/x");
  assert.equal(url.searchParams.get("scope"), "users.read tweet.read");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("nonce"), null);
  assert.equal(url.searchParams.get("prompt"), null);

  const transaction = await consumeLoginTransaction(db, request(cookiePair(cookie)), url.searchParams.get("state"));
  assert(transaction);
  assert.equal(transaction.nonce, "x");

  let fetches = 0;
  let userResponse = () => Response.json({ data: { id: "1234567890", name: "Pagewise Reader", username: "pagewise_user" } });
  let tokenResponse = () => Response.json({ token_type: "bearer", access_token: "x_access_token_123" });
  const expectedBasic = "Basic " + btoa(`${encodeURIComponent(xConfig.clientId)}:${encodeURIComponent(xConfig.clientSecret)}`);

  t.mock.method(globalThis, "fetch", async (endpoint, init) => {
    fetches++;
    assert.equal(init.redirect, "manual");
    if (endpoint === "https://api.x.com/2/oauth2/token") {
      const headers = new Headers(init.headers);
      assert.equal(headers.get("Authorization"), expectedBasic);
      const form = new URLSearchParams(init.body);
      assert.equal(form.get("grant_type"), "authorization_code");
      assert.equal(form.get("client_id"), xConfig.clientId);
      assert.equal(form.get("client_secret"), null);
      assert.equal(form.get("redirect_uri"), xConfig.redirectUri);
      assert.equal(form.get("code_verifier"), transaction.code_verifier);
      return tokenResponse();
    }
    assert.equal(endpoint, "https://api.x.com/2/users/me");
    const headers = new Headers(init.headers);
    assert.equal(headers.get("Authorization"), "Bearer x_access_token_123");
    return userResponse();
  });

  await assert.rejects(exchangeExternalCode(config, "code", transaction), /provider mismatch/);
  await assert.rejects(exchangeExternalCode(github, "code", transaction), /provider mismatch/);
  assert.equal(fetches, 0);

  const identity = await exchangeExternalCode(xConfig, "code", transaction);
  assert.deepEqual(identity, {
    issuer: "https://x.com/i/oauth2", subject: "1234567890", displayName: "Pagewise Reader", email: null,
  });
  assert.equal(fetches, 2);

  userResponse = () => Response.json({ data: { id: "1234567890", name: "", username: "handle_only" } });
  const fallbackIdentity = await exchangeExternalCode(xConfig, "code", transaction);
  assert.equal(fallbackIdentity.displayName, "@handle_only");

  for (const bad of [
    () => Response.json({ data: { id: "not-numeric", username: "bad" } }),
    () => Response.json({ data: null }),
    () => Response.redirect("https://elsewhere.example/x-user", 302),
  ]) {
    userResponse = bad;
    await assert.rejects(exchangeExternalCode(xConfig, "code", transaction));
  }
  tokenResponse = () => Response.redirect("https://elsewhere.example/x-token", 307);
  await assert.rejects(exchangeExternalCode(xConfig, "code", transaction));

  const session = await createExternalSession(db, request(), identity);
  const owner = await externalSessionOwner(db, request(cookiePair(session)));
  assert.equal((await creditQuote(db, owner)).balance, 200);
  const retry = await createExternalSession(db, request(cookiePair(session)), identity);
  assert.equal(await externalSessionOwner(db, request(cookiePair(retry))), owner);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM credit_income").get().count, 1);
});

test("Microsoft uses common OIDC v2.0 with RS256 JWKS, tenant-scoped issuer validation, PKCE, and provider-scoped nonce", async (t) => {
  const { db, sql } = database(t);
  assert.equal(Boolean(oidcConfig({ ...bindings, MICROSOFT_CLIENT_ID: "", MICROSOFT_CLIENT_SECRET: "ms-secret" }, "microsoft")), false);
  const msConfig = oidcConfig({
    ...bindings,
    MICROSOFT_CLIENT_ID: "11111111-2222-3333-4444-555555555555",
    MICROSOFT_CLIENT_SECRET: "ms-secret-value~1",
  }, "microsoft");
  assert(msConfig);
  assert.equal(msConfig.issuer, "https://login.microsoftonline.com/common/v2.0");
  assert.equal(msConfig.redirectUri, "https://pagewise.htsjustin.com/api/auth/callback/microsoft");

  const { location, cookie } = await startExternalLogin(db, msConfig, request(), { intent: "login", returnTo: "/" });
  const url = new URL(location);
  assert.equal(url.origin + url.pathname, "https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
  assert.equal(url.searchParams.get("redirect_uri"), msConfig.redirectUri);
  assert.equal(url.searchParams.get("scope"), "openid profile email");
  assert.equal(url.searchParams.get("prompt"), "select_account");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.match(url.searchParams.get("nonce"), /^ms:[\w-]{43}$/);

  const transaction = await consumeLoginTransaction(db, request(cookiePair(cookie)), url.searchParams.get("state"));
  assert(transaction);
  assert.equal(transaction.nonce, url.searchParams.get("nonce"));

  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...await exportJWK(publicKey), kid: "ms-key", use: "sig", alg: "RS256" };
  const now = Math.floor(Date.now() / 1000);
  const tid = "9188040d-6c67-4c5b-b112-36a304b66dad";
  let tokenResponse;
  t.mock.method(globalThis, "fetch", async (endpoint, init) => {
    assert.equal(init.redirect, "manual");
    if (String(endpoint) === "https://login.microsoftonline.com/common/discovery/v2.0/keys") {
      return Response.json({ keys: [jwk] });
    }
    assert.equal(String(endpoint), "https://login.microsoftonline.com/common/oauth2/v2.0/token");
    const form = new URLSearchParams(init.body);
    assert.equal(form.get("client_id"), msConfig.clientId);
    assert.equal(form.get("client_secret"), msConfig.clientSecret);
    assert.equal(form.get("code_verifier"), transaction.code_verifier);
    assert.equal(form.get("redirect_uri"), msConfig.redirectUri);
    return tokenResponse();
  });

  // Cross-provider protection: Microsoft transaction must be rejected by Google config
  await assert.rejects(exchangeExternalCode(config, "code", transaction), /provider mismatch/);

  const sign = (claims = {}) => new SignJWT({
    iss: `https://login.microsoftonline.com/${tid}/v2.0`,
    tid,
    aud: msConfig.clientId,
    sub: "ms-subject-001",
    iat: now,
    exp: now + 300,
    nonce: transaction.nonce,
    name: "Campus Student",
    preferred_username: "student@university.edu",
    ...claims,
  }).setProtectedHeader({ alg: "RS256", kid: "ms-key" }).sign(privateKey);

  tokenResponse = async () => Response.json({ id_token: await sign() });
  const identity = await exchangeExternalCode(msConfig, "ms-code", transaction);
  assert.deepEqual(identity, {
    issuer: "https://login.microsoftonline.com/common/v2.0",
    subject: "ms-subject-001",
    displayName: "Campus Student",
    email: "student@university.edu",
  });

  // Mismatched tenant issuer or wrong nonce must fail
  tokenResponse = async () => Response.json({
    id_token: await sign({ iss: "https://login.microsoftonline.com/00000000-0000-0000-0000-000000000000/v2.0" }),
  });
  await assert.rejects(exchangeExternalCode(msConfig, "ms-code", transaction));

  tokenResponse = async () => Response.json({ id_token: await sign({ nonce: "ms:" + randomToken() }) });
  await assert.rejects(exchangeExternalCode(msConfig, "ms-code", transaction));

  const session = await createExternalSession(db, request(), identity);
  const owner = await externalSessionOwner(db, request(cookiePair(session)));
  assert.equal((await creditQuote(db, owner)).balance, 200);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM credit_income").get().count, 1);
});

test("Linux.do uses Connect OAuth 2.0 authorization code flow and /api/user identity", async (t) => {
  const { db, sql } = database(t);
  assert.equal(Boolean(oidcConfig({ ...bindings, LINUXDO_CLIENT_ID: "", LINUXDO_CLIENT_SECRET: "ld-secret" }, "linuxdo")), false);
  const ldConfig = oidcConfig({
    ...bindings,
    LINUXDO_CLIENT_ID: "ld_client_123",
    LINUXDO_CLIENT_SECRET: "ld_secret_456",
  }, "linuxdo");
  assert(ldConfig);
  assert.equal(ldConfig.issuer, "https://connect.linux.do");
  assert.equal(ldConfig.redirectUri, "https://pagewise.htsjustin.com/api/auth/callback/linuxdo");

  const { location, cookie } = await startExternalLogin(db, ldConfig, request(), { intent: "login", returnTo: "/" });
  const url = new URL(location);
  assert.equal(url.origin + url.pathname, "https://connect.linux.do/oauth2/authorize");
  assert.equal(url.searchParams.get("redirect_uri"), ldConfig.redirectUri);
  assert.equal(url.searchParams.get("scope"), "user");
  assert.equal(url.searchParams.get("code_challenge"), null);
  assert.equal(url.searchParams.get("nonce"), null);

  const transaction = await consumeLoginTransaction(db, request(cookiePair(cookie)), url.searchParams.get("state"));
  assert(transaction);
  assert.equal(transaction.nonce, "linuxdo");

  let fetches = 0;
  let userResponse = () => Response.json({ id: 98765, username: "ld_dev", name: "Linux.do Reader", active: true });
  t.mock.method(globalThis, "fetch", async (endpoint, init) => {
    fetches++;
    assert.equal(init.redirect, "manual");
    if (endpoint === "https://connect.linux.do/oauth2/token") {
      const form = new URLSearchParams(init.body);
      assert.equal(form.get("grant_type"), "authorization_code");
      assert.equal(form.get("client_id"), ldConfig.clientId);
      assert.equal(form.get("client_secret"), ldConfig.clientSecret);
      assert.equal(form.get("redirect_uri"), ldConfig.redirectUri);
      return Response.json({ access_token: "ld_token_xyz" });
    }
    assert.equal(endpoint, "https://connect.linux.do/api/user");
    assert.equal(init.headers.Authorization, "Bearer ld_token_xyz");
    return userResponse();
  });

  await assert.rejects(exchangeExternalCode(config, "code", transaction), /provider mismatch/);
  assert.equal(fetches, 0);

  const identity = await exchangeExternalCode(ldConfig, "ld-code", transaction);
  assert.deepEqual(identity, {
    issuer: "https://connect.linux.do",
    subject: "98765",
    displayName: "Linux.do Reader",
    email: null,
  });
  assert.equal(fetches, 2);

  // Inactive account or invalid ID must be rejected
  userResponse = () => Response.json({ id: 98765, username: "ld_dev", active: false });
  await assert.rejects(exchangeExternalCode(ldConfig, "ld-code", transaction));
  userResponse = () => Response.json({ id: "bad-id", username: "ld_dev", active: true });
  await assert.rejects(exchangeExternalCode(ldConfig, "ld-code", transaction));

  const session = await createExternalSession(db, request(), identity);
  const owner = await externalSessionOwner(db, request(cookiePair(session)));
  assert.equal((await creditQuote(db, owner)).balance, 200);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM credit_income").get().count, 1);
});

test("email codes are kept out of D1, bound to the browser and owner, and consumed once", async (t) => {
  const { db, sql } = database(t);
  const emailConfig = emailLoginConfig(emailBindings);
  assert(emailConfig);
  const email = normalizeLoginEmail(" Reader+Notes@Example.COM ");
  assert.equal(email, "reader+notes@example.com");
  let code;
  t.mock.method(globalThis, "fetch", async (endpoint, init) => {
    assert.equal(endpoint, "https://api.resend.com/emails");
    assert.equal(init.redirect, "manual", "Sites Workers require manual redirects for external mail");
    const body = JSON.parse(init.body);
    assert.deepEqual(body.to, [email]);
    code = body.text.match(/\b\d{6}\b/)[0];
    return new Response(null, { status: 200 });
  });

  const cookie = await sendLoginEmail(db, emailConfig, email, "/?document=abc", "legacy");
  assert.match(cookie, /^__Host-pagewise_email=[\w-]{43}; Path=\/; Max-Age=600; HttpOnly; Secure; SameSite=Lax$/);
  const row = sql.prepare("SELECT code_hash, attempts FROM site_email_challenges").get();
  assert.match(row.code_hash, /^[0-9a-f]{64}$/);
  assert.equal(row.attempts, 0);
  assert.equal(await sendLoginEmail(db, emailConfig, email, "/", null), null);
  const browser = request(cookiePair(cookie));
  assert.equal(await verifyLoginEmail(db, emailConfig, request(), code, "legacy"), null);
  assert.equal(await verifyLoginEmail(db, emailConfig, browser, code, null), null);
  const wrong = code === "000000" ? "000001" : "000000";
  assert.equal(await verifyLoginEmail(db, emailConfig, browser, wrong, "legacy"), null);
  assert.equal(sql.prepare("SELECT attempts FROM site_email_challenges").get().attempts, 1);
  const [first, second] = await Promise.all([
    verifyLoginEmail(db, emailConfig, browser, code, "legacy"),
    verifyLoginEmail(db, emailConfig, browser, code, "legacy"),
  ]);
  assert.equal([first, second].filter(Boolean).length, 1);
  assert.equal((first ?? second).return_to, "/?document=abc");

  sql.prepare("UPDATE site_email_challenges SET consumed = 0, attempts = 0, sent_at = ?")
    .run(Date.now() - 11 * 60_000);
  assert.equal(await verifyLoginEmail(db, emailConfig, browser, code, "legacy"), null);
  sql.prepare("UPDATE site_email_challenges SET attempts = 4, sent_at = ?").run(Date.now());
  assert.equal(await verifyLoginEmail(db, emailConfig, browser, wrong, "legacy"), null);
  assert.equal(await verifyLoginEmail(db, emailConfig, browser, code, "legacy"), null);
  assert.equal(sql.prepare("SELECT attempts FROM site_email_challenges").get().attempts, 5);
});

test("email sign-in rejects incomplete, malformed, and dummy production configuration", () => {
  assert.equal(emailLoginConfig(emailBindings).hostname, "pagewise.htsjustin.com");
  for (const invalid of [
    { TURNSTILE_SITE_KEY: undefined }, { TURNSTILE_SECRET_KEY: undefined },
    { SITE_AUTH_ORIGIN: undefined }, { SITE_AUTH_ORIGIN: "not a URL" },
    { SITE_AUTH_ORIGIN: "http://pagewise.htsjustin.com" },
    { SITE_AUTH_ORIGIN: "https://pagewise.htsjustin.com/login" },
    { TURNSTILE_SITE_KEY: "1x00000000000000000000AA" },
    { TURNSTILE_SITE_KEY: "3x00000000000000000000FF" },
    { TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA" },
  ]) {
    assert.equal(emailLoginConfig({ ...emailBindings, ...invalid }), undefined);
  }
});

test("human verification requires the exact hostname and action for each email operation", async (t) => {
  const config = emailLoginConfig(emailBindings);
  let proof = { success: true, hostname: config.hostname, action: "email_send" };
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls++;
    assert.equal(url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
    assert.equal(init.redirect, "manual");
    const body = new URLSearchParams(init.body);
    assert.equal(body.get("secret"), emailBindings.TURNSTILE_SECRET_KEY);
    assert.equal(body.get("response"), "fixture-proof");
    return Response.json(proof);
  });
  assert.equal(await verifyHuman(config, null, "send", request()), false);
  assert.equal(await verifyHuman(config, "x".repeat(2049), "send", request()), false);
  assert.equal(calls, 0);
  assert.equal(await verifyHuman(config, "fixture-proof", "send", request()), true);
  assert.equal(await verifyHuman(config, "fixture-proof", "verify", request()), false);
  for (const invalid of [
    { success: false, hostname: config.hostname, action: "email_send" },
    { success: true, hostname: "attacker.example.com", action: "email_send" },
    { success: true, hostname: config.hostname + ".attacker.example.com", action: "email_send" },
    { success: true, hostname: config.hostname, action: "email_verify" },
    { success: "true", hostname: config.hostname, action: "email_send" },
    { success: true }, null, [],
  ]) {
    proof = invalid;
    assert.equal(await verifyHuman(config, "fixture-proof", "send", request()), false);
  }
  proof = { success: true, hostname: config.hostname, action: "email_verify" };
  assert.equal(await verifyHuman(config, "fixture-proof", "verify", request()), true);
});

test("the bilingual email presents the same six-digit code and expiry in HTML and plain text", () => {
  const mail = renderLoginEmail("001234");
  assert.match(mail.subject, /页边.*Pagewise/);
  for (const content of [mail.text, mail.html]) {
    assert.match(content, /001234/);
    assert.match(content, /10 分钟/);
    assert.match(content, /10 minutes/);
  }
  assert.match(mail.html, /lang="zh-CN"/);
  assert.match(mail.html, /lang="en"/);
  assert.match(mail.html, /你的登录验证码/);
  assert.match(mail.html, /Your sign-in code/);
});

test("the email endpoint checks proof before sending or consuming a code and preserves recovery context", async (t) => {
  const { db, sql } = database(t);
  globalThis.__pagewiseEmailTestBindings = { ...emailBindings, DB: db };
  const root = new URL("../../../", import.meta.url);
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === "cloudflare:workers") return {
        url: "data:text/javascript,export const env = globalThis.__pagewiseEmailTestBindings;",
        shortCircuit: true,
      };
      if (specifier === "@/app/site-account") return {
        url: "data:text/javascript,export async function getSiteAccount(){return null} export function registerSiteAccount(){throw new Error('Unexpected link registration')}",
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
    delete globalThis.__pagewiseEmailTestBindings;
  });
  const { POST } = await import("./email/route.ts");
  const email = "reader@example.com";
  const returnTo = "/?document=abc&page=3#reader";
  let proof = { success: true, hostname: "attacker.example.com", action: "email_send" };
  let verificationUnavailable = false;
  let verificationCalls = 0;
  let sent = 0;
  let code;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
      verificationCalls++;
      if (verificationUnavailable) throw new Error("Fixture verification outage");
      return Response.json(proof);
    }
    assert.equal(url, "https://api.resend.com/emails");
    const mail = JSON.parse(init.body);
    sent++;
    code = mail.text.match(/\b\d{6}\b/)[0];
    assert.match(mail.html, new RegExp(code));
    return Response.json({ id: "fixture-mail" });
  });
  function post(values, cookie, origin = config.siteOrigin) {
    return new Request(config.siteOrigin + "/api/auth/email", {
      method: "POST",
      headers: { Origin: origin, "Sec-Fetch-Site": "same-origin", ...(cookie ? { Cookie: cookie } : {}) },
      body: new URLSearchParams(values),
    });
  }
  const send = { action: "send", email, return_to: returnTo, "cf-turnstile-response": "fixture-proof" };
  assert.equal((await POST(post(send, null, "https://attacker.example.com"))).status, 403);
  assert.equal(verificationCalls, 0);
  assert.equal((await POST(post({ ...send, action: "invalid" }))).status, 400);
  assert.equal(verificationCalls, 0);
  const duplicate = new URLSearchParams(send);
  duplicate.append("cf-turnstile-response", "another-proof");
  assert.match((await POST(post(duplicate))).headers.get("Location"), /auth=captcha_failed/);
  assert.equal(verificationCalls, 0);
  assert.match((await POST(post(send))).headers.get("Location"), /auth=captcha_failed/);
  assert.equal(sent, 0);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM site_email_challenges").get().count, 0);

  proof = { success: true, hostname: emailLoginConfig(emailBindings).hostname, action: "email_send" };
  const sentResponse = await POST(post(send));
  assert.match(sentResponse.headers.get("Location"), /auth=email_sent/);
  assert.equal(sent, 1);
  const browser = cookiePair(sentResponse.headers.getSetCookie()[0]);
  const verify = { action: "verify", code, return_to: returnTo, "cf-turnstile-response": "fixture-proof" };
  const failedProof = await POST(post(verify, browser));
  assert.match(failedProof.headers.get("Location"), /auth=email_verify_captcha_failed/);
  assert.equal(sql.prepare("SELECT attempts FROM site_email_challenges").get().attempts, 0);
  verificationUnavailable = true;
  const unavailable = await POST(post(verify, browser));
  const recovery = new URL(unavailable.headers.get("Location"), config.siteOrigin);
  assert.equal(recovery.searchParams.get("auth"), "email_verify_unavailable");
  assert.equal(recovery.searchParams.get("return_to"), returnTo);
  assert.equal(sql.prepare("SELECT attempts FROM site_email_challenges").get().attempts, 0);

  verificationUnavailable = false;
  proof = { ...proof, action: "email_verify" };
  const signedIn = await POST(post(verify, browser));
  assert.equal(signedIn.headers.get("Location"), returnTo);
  assert.match(signedIn.headers.getSetCookie()[0], /^__Host-pagewise_session=/);
  assert.equal(sql.prepare("SELECT consumed FROM site_email_challenges").get().consumed, 1);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM site_accounts").get().count, 1);
});

test("admin owners are exact and Microsoft profile emails cannot grant legacy admin access", async t => {
  const { db } = database(t);
  const email = "admin@example.org";
  const env = globalThis.__adminBindings = { DB: db, PAGEWISE_ADMIN_EMAILS: " ADMIN@example.org " };
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === "cloudflare:workers") return {
        url: "data:text/javascript,export const env = globalThis.__adminBindings", shortCircuit: true,
      };
      if (specifier === "next/headers") return {
        url: "data:text/javascript,export const cookies = () => ({get:()=>({value:globalThis.__adminToken})})", shortCircuit: true,
      };
      if (specifier.startsWith("../server/")) return {
        url: new URL(specifier + ".ts", context.parentURL).href, shortCircuit: true,
      };
      return next(specifier, context);
    },
  });
  t.after(() => {
    hooks.deregister();
    delete globalThis.__adminBindings;
    delete globalThis.__adminToken;
  });
  const { getSiteAccount } = await import("../../site-account.ts");
  async function login(issuer, subject) {
    const cookie = await createExternalSession(db, request(), { issuer, subject, displayName: "Admin", email });
    globalThis.__adminToken = cookiePair(cookie).split("=")[1];
    return getSiteAccount();
  }
  const ms = await login("https://login.microsoftonline.com/common/v2.0", "ms");
  assert.equal(ms.admin, false);
  await linkExternalIdentity(db, request(), { issuer, subject:"linked", email:"other@example.org", displayName:"Other" }, ms.userId);
  assert.equal((await getSiteAccount()).admin, false);
  env.PAGEWISE_ADMIN_OWNERS = ms.userId.toUpperCase();
  assert.equal((await getSiteAccount()).admin, false);
  env.PAGEWISE_ADMIN_OWNERS = "other, " + ms.userId;
  assert.equal((await getSiteAccount()).admin, true);
  assert.equal((await login(issuer, "google")).admin, false);
  delete env.PAGEWISE_ADMIN_OWNERS;
  assert.equal((await getSiteAccount()).admin, true);
  assert.equal((await login("urn:pagewise:email", email)).admin, true);
});
