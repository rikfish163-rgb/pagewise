import vinext from "vinext";
import { defineConfig } from "vite";
import hostingConfig from "./.openai/hosting.json";
import { readExecutionProfile } from "./scripts/execution-profile.mjs";
import { configureToolEnvironment } from "./scripts/tool-environment.mjs";
import { sites } from "./scripts/vite/sites-vite-plugin";
import { connectorPreview } from "./scripts/vite/connector-preview-plugin.mjs";

const SITE_CREATOR_PLACEHOLDER_DATABASE_ID =
  "00000000-0000-4000-8000-000000000000";

const { d1, r2 } = hostingConfig;

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";
const managedLinux = readExecutionProfile() === "managed-linux";

const cfWorkerName = process.env.CF_WORKER_NAME?.trim() || undefined;
const cfD1DatabaseName = process.env.CF_D1_DATABASE_NAME?.trim() || "site-creator-d1";
const cfD1DatabaseId = process.env.CF_D1_DATABASE_ID?.trim() || SITE_CREATOR_PLACEHOLDER_DATABASE_ID;
const cfR2BucketName = process.env.CF_R2_BUCKET_NAME?.trim() || "site-creator-r2";
const cfCustomDomain = process.env.CF_CUSTOM_DOMAIN?.trim() || undefined;

const cfBuildVars = Object.fromEntries(
  [
    ["SITE_AUTH_ORIGIN", process.env.CF_SITE_AUTH_ORIGIN?.trim()],
    ["AUTH_EMAIL_FROM", process.env.CF_AUTH_EMAIL_FROM?.trim()],
    ["PAGEWISE_ADMIN_EMAILS", process.env.CF_PAGEWISE_ADMIN_EMAILS?.trim()],
  ].filter((entry): entry is [string, string] => Boolean(entry[1])),
);

const localBindingConfig = {
  ...(cfWorkerName ? { name: cfWorkerName } : {}),
  main: "./worker/index.ts",
  compatibility_flags: ["nodejs_compat"],
  ...(cfCustomDomain ? { routes: [{ pattern: cfCustomDomain, custom_domain: true }] } : {}),
  d1_databases: d1
    ? [
        {
          binding: d1,
          database_name: cfD1DatabaseName,
          database_id: cfD1DatabaseId,
        },
      ]
    : [],
  r2_buckets: r2
    ? [
        {
          binding: r2,
          bucket_name: cfR2BucketName,
        },
      ]
    : [],
};

export default defineConfig(async ({ command }) => {
  configureToolEnvironment(process.cwd());

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  return {
    server: {
      ...(managedLinux
        ? { host: "0.0.0.0", allowedHosts: ["terminal.local"] }
        : {}),
      ...(isCodexSeatbeltSandbox
        ? { watch: { useFsEvents: false, usePolling: true } }
        : {}),
    },
    plugins: [
      vinext(),
      sites({ mockAuth: !managedLinux }),
      connectorPreview(),
      cloudflare({
        persistState: process.env.PAGEWISE_LOCAL_STATE_DIR
          ? { path: process.env.PAGEWISE_LOCAL_STATE_DIR }
          : true,
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        inspectorPort: false,
        config: {
          ...localBindingConfig,
          ...(command === "build" && Object.keys(cfBuildVars).length > 0 ? { vars: cfBuildVars } : {}),
          ...(command === "serve" && !managedLinux ? { vars: {
            PAGEWISE_LEGACY_EMAILS: "seedy@sites.test",
            PAGEWISE_ADMIN_EMAILS: "seedy@sites.test",
            ...(process.env.OPENAI_API_KEY ? { OPENAI_API_KEY: process.env.OPENAI_API_KEY } : {}),
          } } : {}),
          ...(command === "serve"
            ? {
                services: [
                  {
                    binding: "CONNECTORS",
                    service: "sites-connector-preview",
                    entrypoint: "ConnectorPreview",
                  },
                ],
              }
            : {}),
        },
        ...(command === "serve"
          ? {
              auxiliaryWorkers: [
                {
                  config: {
                    name: "sites-connector-preview",
                    main: "./scripts/connector-preview/worker.mjs",
                    compatibility_date: "2026-05-15",
                  },
                },
              ],
            }
          : {}),
      }),
    ],
  };
});
