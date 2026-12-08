# 页边 · Pagewise

面向 PDF 与 PPTX 讲义的独立学习阅读器。支持原文划词/框图页边问答、可溯源结构化笔记本、知识蛛网图谱、跨讲义项目记忆与多模型接入。

## 技术栈与架构

- **前端 / SSR**：Next.js App Router（via `vinext` + Vite 8 + React 19）
- **运行时托管**：Cloudflare Workers（[worker/index.ts](./worker/index.ts) + [wrangler.jsonc](./wrangler.jsonc)）
- **数据与存储**：Cloudflare D1（SQLite，迁移位于 `drizzle/`）+ Cloudflare R2（文档与选区截图）
- **认证体系**：邮箱密码 + 验证码（Resend + Cloudflare Turnstile）、GitHub / Google / X OAuth 2.0 PKCE
- **AI 模型**：支持站点默认 OpenAI / OpenAI 兼容接口（如 PPIO，通过 `OPENAI_BASE_URL` + `SITE_DEFAULT_MODEL` 配置），以及用户自定义云端 API 与本机回环网关（Magpie / CC-Switch）

## 目录结构

```text
app/            路由页面（公开首页 /、登录 /login、积分管理 /admin/credits）与 API 路由
components/     前端交互模块（Workspace 壳层 + 按需懒加载的 Reader / Notebook / NoteGraphView / ProjectMemory / PersonalApi）
lib/            纯逻辑领域模型、缓存（document-cache）、Markdown/KaTeX、多语言与样式主题
server/         服务端业务逻辑（学习接口、认证 OIDC/邮箱/密码、积分计费、模型适配器）
worker/         Cloudflare Worker 入口与全局安全响应头
drizzle/        D1 数据库迁移脚本（0000–0013）
db/             Drizzle Schema 定义（用于生成新迁移）
tests/          基于 node:test + 内存 SQLite 的单元测试套件
scripts/        构建资产同步（reader-assets.mjs）与 Cloudflare Secrets 写入脚本
```

## 本地开发与校验

```bash
npm ci
npm test           # 运行全部单元测试
npm run lint       # ESLint 检查
npm run build      # 构建 Cloudflare Worker + 客户端静态资源
npm run dev        # 本地开发服务器（http://localhost:5173）
npm run start      # 使用 Wrangler 本地预览构建产物
```

## 部署（Cloudflare Workers + GitHub Actions）

- **自动部署**：推送到 `main` 或 `sites/pagewise-v2` 时，[.github/workflows/deploy.yml](./.github/workflows/deploy.yml) 自动执行 `npm test` → `npm run lint` → `npm run build` → `wrangler d1 migrations apply pagewise-db --remote` → `wrangler deploy`。
- **手动写入 Secrets**：运行 `./scripts/setup-cf-secrets.sh` 或使用 `npx wrangler secret put <KEY>`。
- **必需 GitHub Secrets**：`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`。
