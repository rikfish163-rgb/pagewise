#!/usr/bin/env node
/**
 * Build a deterministic, foreign-key-safe SQLite/D1 SQL import file from a
 * Pagewise Sites D1 backup directory (containing `d1/<table>.json`).
 *
 * Also optionally verifies the generated SQL against an in-memory SQLite DB
 * with all Drizzle migrations applied (`--verify`), and links legacy ChatGPT
 * `site_accounts` (with an email) into `site_external_identities`
 * (`urn:pagewise:email`) when that email is not already bound, so legacy users
 * can sign in via email code or password reset and keep all their data.
 */
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const args = process.argv.slice(2);
const flag = (name) => {
  const idx = args.indexOf(name);
  return idx >= 0 ? args[idx + 1] : undefined;
};
const backupDir = flag("--backup") ?? "/home/dianrobot/yebian/reader/pagewise-production-backup-2026-12-05.GEW18N";
const outFile = flag("--out") ?? "/home/dianrobot/.gemini/antigravity/brain/91be9ce6-02c9-47a7-9419-8b8857ffee27/scratch/pagewise-d1-import.sql";
const shouldVerify = args.includes("--verify");

// Ephemeral auth/session tables that should NOT be migrated as stale rows
const SKIP_TABLES = new Set([
  "site_sessions",
  "site_login_transactions",
  "site_email_challenges",
  "site_auth_rate_limits",
  "site_auth_completion_guard",
  "memory_jobs",
]);

// Foreign-key parent-first insertion order
const TABLE_ORDER = [
  "site_accounts",
  "site_external_identities",
  "site_password_credentials",
  "study_projects",
  "documents",
  "shelf",
  "notebooks",
  "threads",
  "study_highlights",
  "study_mastery",
  "study_note_counters",
  "study_notes",
  "study_note_sources",
  "study_note_edges",
  "study_note_writes",
  "memory_evidence",
  "memory_mastery",
  "memory_topic_state",
  "credit_income",
  "credit_requests",
  "credit_settlement_guard",
  "credit_expenses",
  "learning_credits",
  "model_credit_expenses",
  "site_model_usage",
  "admin_credit_adjustments",
];

function sqlLiteral(value) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "NULL";
  if (typeof value === "boolean") return value ? "1" : "0";
  return `'${String(value).replace(/'/g, "''")}'`;
}

function readTableRows(d1Dir, table) {
  const file = path.join(d1Dir, `${table}.json`);
  if (!fs.existsSync(file)) return [];
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  if (Array.isArray(raw)) return raw;
  if (Array.isArray(raw.rows)) return raw.rows;
  return [];
}

const d1Dir = path.join(backupDir, "d1");
const allFiles = fs.readdirSync(d1Dir).filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, ""));
const orderedTables = [
  ...TABLE_ORDER.filter((t) => allFiles.includes(t) && !SKIP_TABLES.has(t)),
  ...allFiles.filter((t) => !TABLE_ORDER.includes(t) && !SKIP_TABLES.has(t)).sort(),
];

const lines = [
  "-- Pagewise D1 data import (generated from production backup)",
  "-- Run AFTER applying drizzle/0000..0013 migrations.",
  "",
  "-- Ensure runtime-created tables exist before importing data",
  "CREATE TABLE IF NOT EXISTS shelf (doc TEXT PRIMARY KEY, pinned INTEGER DEFAULT 0, visited INTEGER DEFAULT 0);",
  "CREATE TABLE IF NOT EXISTS study_mastery (owner TEXT NOT NULL, thread_id TEXT NOT NULL, question TEXT NOT NULL, PRIMARY KEY(owner, thread_id, question), FOREIGN KEY(thread_id) REFERENCES threads(id) ON DELETE CASCADE);",
  "",
];

const summary = {};

for (const table of orderedTables) {
  const rows = readTableRows(d1Dir, table);
  summary[table] = rows.length;
  if (rows.length === 0) continue;
  lines.push(`-- Table: ${table} (${rows.length} rows)`);
  for (const row of rows) {
    const cols = Object.keys(row);
    const colList = cols.map((c) => `"${c}"`).join(", ");
    const valList = cols.map((c) => sqlLiteral(row[c])).join(", ");
    lines.push(`INSERT OR IGNORE INTO "${table}" (${colList}) VALUES (${valList});`);
  }
  lines.push("");
}

// Link legacy ChatGPT accounts (non-"account:" owners with an email) into site_external_identities
// for urn:pagewise:email if that email is not already bound, so they can sign in via email code / password reset.
const accounts = readTableRows(d1Dir, "site_accounts");
const existingIdentities = readTableRows(d1Dir, "site_external_identities");
const boundEmails = new Set(
  existingIdentities
    .filter((i) => i.issuer === "urn:pagewise:email")
    .map((i) => String(i.subject || "").trim().toLowerCase()),
);

let linkedLegacyCount = 0;
lines.push("-- Legacy account email login bridges (only for unbound emails)");
for (const acct of accounts) {
  const owner = String(acct.owner || "");
  const email = String(acct.email || "").trim().toLowerCase();
  if (!owner || !email || owner.startsWith("account:") || boundEmails.has(email)) continue;
  boundEmails.add(email);
  linkedLegacyCount++;
  lines.push(
    `INSERT OR IGNORE INTO "site_external_identities" ("issuer", "subject", "owner") VALUES (${sqlLiteral("urn:pagewise:email")}, ${sqlLiteral(email)}, ${sqlLiteral(owner)});`,
  );
}
lines.push("");

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, lines.join("\n"), "utf8");
console.log(JSON.stringify({
  outFile,
  tablesImported: Object.values(summary).filter((n) => n > 0).length,
  totalRows: Object.values(summary).reduce((a, b) => a + b, 0),
  linkedLegacyEmailBridges: linkedLegacyCount,
  summary,
}, null, 2));

if (shouldVerify) {
  const drizzleDir = path.resolve(process.cwd(), "drizzle");
  const sql = new DatabaseSync(":memory:");
  sql.exec("PRAGMA foreign_keys = ON;");
  const migrationFiles = fs.readdirSync(drizzleDir).filter((f) => f.endsWith(".sql")).sort();
  for (const mf of migrationFiles) {
    sql.exec(fs.readFileSync(path.join(drizzleDir, mf), "utf8"));
  }
  sql.exec(lines.join("\n"));
  const fkErrors = sql.prepare("PRAGMA foreign_key_check").all();
  if (fkErrors.length > 0) {
    console.error("FOREIGN KEY CHECK FAILED:", fkErrors);
    process.exit(1);
  }
  const verifyCounts = {};
  for (const table of orderedTables) {
    const n = sql.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get().n;
    if (n > 0) verifyCounts[table] = n;
  }
  console.log("IN-MEMORY SQLITE VERIFICATION PASSED! Foreign key errors: 0");
  console.log("Verified row counts:", JSON.stringify(verifyCounts, null, 2));
  sql.close();
}
