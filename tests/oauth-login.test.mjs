import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { applyMigrations } from "./sqlite-migrations.mjs";

const siteOrigin = "https://pagewise.htsjustin.com";
const platformOrigin = "https://pagewise.shrewdcape8.chatgpt.site";
const returnTo = "/?document=lecture&page=3#reader";

test("OAuth login starts on the configured domain and keeps account linking origin-bound", async (t) => {
  const sql = new DatabaseSync(":memory:");
  applyMigrations(sql);
  const db = {
    prepare(query) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        all() { return { results: sql.prepare(query).all(...values) }; },
        async first() { return sql.prepare(query).get(...values) ?? null; },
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
  globalThis.__pagewiseOAuthTestBindings = {
    DB: db,
    SITE_AUTH_ORIGIN: siteOrigin,
    GOOGLE_CLIENT_ID: "fixture-client.apps.googleusercontent.com",
    GOOGLE_CLIENT_SECRET: "fixture-google-secret",
    GITHUB_CLIENT_ID: "fixture_github_client",
    GITHUB_CLIENT_SECRET: "fixture-github-secret",
  };
  const root = new URL("../", import.meta.url);
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === "cloudflare:workers") return {
        url: "data:text/javascript,export const env = globalThis.__pagewiseOAuthTestBindings;",
        shortCircuit: true,
      };
      if (specifier === "@/app/site-account") return {
        url: "data:text/javascript,export async function getLegacySiteAccount(){return null}",
        shortCircuit: true,
      };
      if (specifier.startsWith("@/")) return {
        url: new URL(specifier.slice(2) + ".ts", root).href,
        shortCircuit: true,
      };
      if (specifier === "../_shared") return {
        url: new URL("../_shared.ts", context.parentURL).href,
        shortCircuit: true,
      };
      return next(specifier, context);
    },
  });
  t.after(() => {
    hooks.deregister();
    delete globalThis.__pagewiseOAuthTestBindings;
    sql.close();
  });
  const { GET, POST } = await import("../app/api/auth/login/route.ts");
  const transactionCount = () => sql.prepare("SELECT COUNT(*) AS count FROM site_login_transactions").get().count;

  for (const method of ["google", "github"]) {
    await t.test(`${method} redirects the platform-domain link before setting a login cookie`, async () => {
      const query = new URLSearchParams({ method, return_to: returnTo });
      const response = await GET(new Request(`${platformOrigin}/api/auth/login?${query}`, {
        headers: {
          "Sec-Fetch-Site": "same-origin",
          "Sec-Fetch-Mode": "navigate",
          Referer: platformOrigin + "/login",
        },
      }));
      assert.equal(response.status, 303);
      const location = new URL(response.headers.get("Location"));
      assert.equal(location.origin, siteOrigin);
      assert.equal(location.pathname, "/api/auth/login");
      assert.equal(location.searchParams.get("method"), method);
      assert.equal(location.searchParams.get("return_to"), returnTo);
      assert.equal(response.headers.get("Set-Cookie"), null);
      assert.match(response.headers.get("Cache-Control"), /no-store/);
      assert.equal(transactionCount(), 0);
    });
  }

  await t.test("the legacy login URL retains Google as its default", async () => {
    const response = await GET(new Request(platformOrigin + "/api/auth/login"));
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("Location"), siteOrigin + "/api/auth/login?method=google");
    assert.equal(transactionCount(), 0);
  });

  await t.test("canonical redirects discard unsafe return paths and unrelated query parameters", async () => {
    for (const returnPath of ["//attacker.example", "/api/auth/login", "/?redirect=https://attacker.example"]) {
      const query = new URLSearchParams({ method: "google", return_to: returnPath, redirect: "https://attacker.example" });
      const response = await GET(new Request(`${platformOrigin}/api/auth/login?${query}`));
      assert.equal(response.status, 303);
      assert.equal(response.headers.get("Location"), siteOrigin + "/api/auth/login?method=google");
    }
    const response = await GET(new Request(platformOrigin + "/api/auth/login?return_to=%2F&return_to=%2F%3Fdocument%3Dabc"));
    assert.equal(response.headers.get("Location"), siteOrigin + "/api/auth/login?method=google");
    assert.equal(transactionCount(), 0);
  });

  await t.test("invalid providers and GET linking requests are rejected before redirecting", async () => {
    for (const query of ["method=invalid", "method=google&method=github", "intent=link", "intent=login&intent=link"]) {
      const response = await GET(new Request(`${platformOrigin}/api/auth/login?${query}`));
      assert.equal(response.status, 400);
      assert.equal(response.headers.get("Location"), null);
    }
    assert.equal(transactionCount(), 0);
  });

  await t.test("cross-origin account linking remains rejected without redirecting or writing transactions", async () => {
    for (const [requestOrigin, origin, fetchSite] of [
      [platformOrigin, platformOrigin, "same-origin"],
      [siteOrigin, platformOrigin, "cross-site"],
      [siteOrigin, "https://attacker.example", "cross-site"],
      [siteOrigin, siteOrigin, "same-site"],
    ]) {
      const response = await POST(new Request(requestOrigin + "/api/auth/login?intent=link&method=google", {
        method: "POST",
        headers: { Origin: origin, "Sec-Fetch-Site": fetchSite },
        body: new URLSearchParams({ return_to: returnTo }),
      }));
      assert.equal(response.status, 403);
      assert.deepEqual(await response.json(), { error: "跨站请求已拒绝。" });
      assert.equal(response.headers.get("Location"), null);
      assert.equal(response.headers.get("Set-Cookie"), null);
    }
    assert.equal(transactionCount(), 0);
  });

  for (const method of ["google", "github"]) {
    await t.test(`${method} starts authorization after navigating onto the configured domain`, async () => {
      const query = new URLSearchParams({ method, return_to: returnTo });
      const before = transactionCount();
      const response = await GET(new Request(`${siteOrigin}/api/auth/login?${query}`, {
        headers: {
          "Sec-Fetch-Site": "cross-site",
          "Sec-Fetch-Mode": "navigate",
          Referer: platformOrigin + "/login",
        },
      }));
      assert.equal(response.status, 303);
      const location = new URL(response.headers.get("Location"));
      const google = method === "google";
      assert.equal(location.origin + location.pathname, google
        ? "https://accounts.google.com/o/oauth2/v2/auth"
        : "https://github.com/login/oauth/authorize");
      assert.equal(location.searchParams.get("redirect_uri"), siteOrigin + (google
        ? "/api/auth/callback"
        : "/api/auth/callback/github"));
      assert.equal(location.searchParams.get("code_challenge_method"), "S256");
      assert.match(response.headers.get("Set-Cookie"), /^__Host-pagewise_oidc=[\w-]{43};.*HttpOnly; Secure; SameSite=Lax$/);
      assert.equal(transactionCount(), before + 1);
      assert.equal(sql.prepare("SELECT return_to FROM site_login_transactions ORDER BY rowid DESC LIMIT 1").get().return_to, returnTo);
    });
  }
});
