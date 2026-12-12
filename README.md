# Pagewise - 页边 AI 学习阅读器

**Pagewise（页边）** 是一款面向 PDF 与 PPTX 讲义的 AI 学习阅读器。它把提问、记笔记和复习留在讲义页边：选中文字或框选图表、公式即可原地提问，将讲解保存为可跳回原页与历史讨论的 Markdown 笔记，并在同一门课程内通过知识网络、学习卡点回顾与艾宾豪斯 × FSRS 闪卡完成长期复习。

---

## 仓库目录结构

```text
pagewise/
├── README.md                       # 项目总览与部署说明（本文件）
├── src/                            # 核心应用源码与工程配置
│   ├── README.md                   # 技术架构与实现说明
│   ├── app/                        # Next.js App Router 页面与 API 路由
│   ├── components/                 # 前端阅读器、页边讨论、笔记、图谱与复习组件
│   ├── lib/                        # 纯逻辑领域模型、Markdown/KaTeX、FSRS、E2EE 等
│   ├── server/                     # 服务端业务逻辑、认证、积分、AI 网关与学术 MCP
│   ├── worker/                     # Cloudflare Workers 入口与安全响应头
│   ├── db/ & drizzle/              # Drizzle Schema 与 D1 SQLite 迁移脚本（0000–0014）
│   ├── tests/                      # 基于 node:test + 内存 SQLite 的单元测试套件
│   ├── public/                     # 静态资源、字体与示例讲义
│   ├── scripts/                    # PDF.js 资产同步与 Cloudflare Secrets 配置脚本
│   ├── package.json                # 依赖与构建脚本
│   └── wrangler.jsonc              # Cloudflare Workers / D1 / R2 部署配置
└── product/                        # 产品文档与视觉设计产物
    ├── README.md                   # 完整 PRD（产品需求文档）
    ├── user-flow.md                # 核心用户流程图（Mermaid + 流程说明）
    ├── images/                     # 矢量流程图（SVG）
    └── ui/                         # 产品原型图 / UI 设计图与页面说明
```

---

## 如何部署

### 1. 环境准备

- **Node.js**：`>= 22.13.0`（推荐 Node 22 LTS）
- **npm**：随 Node 22 附带
- **Cloudflare 账号**（用于生产部署）：开通 Workers、D1（SQLite）与 R2（对象存储）

### 2. 本地开发与预览

进入 `src/` 目录安装依赖并启动本地服务：

```bash
cd src
npm ci

# 应用本地 D1 数据库迁移
npm run db:migrate:local

# 启动本地开发服务器（默认 http://localhost:5173）
npm run dev
```

如需在本地以 Cloudflare Workers 运行时预览构建产物：

```bash
cd src
npm run build
npm run start
```

如需在本地验证测试与代码规范：

```bash
cd src
npm test          # 运行全部单元测试
npm run lint      # ESLint 静态检查
```

### 3. Cloudflare 生产部署（手动）

1. **创建 D1 数据库与 R2 存储桶**（若尚未创建）：

   ```bash
   cd src
   npx wrangler d1 create pagewise-db
   npx wrangler r2 bucket create pagewise-bucket
   ```

   将生成的 `database_id`、`routes` 域名以及 `vars`（`SITE_AUTH_ORIGIN`、`OPENAI_BASE_URL`、`SITE_DEFAULT_MODEL`）更新到 [`src/wrangler.jsonc`](./src/wrangler.jsonc)。

2. **写入生产 Secrets**：

   可交互式运行脚本：

   ```bash
   cd src
   ./scripts/setup-cf-secrets.sh
   ```

   或使用 `npx wrangler secret put <KEY>` 逐项写入，主要密钥如下：

   | Secret 名称 | 用途 | 是否必须 |
   |---|---|---|
   | `OPENAI_API_KEY`（或 `hts01`） | 站点默认 AI 模型接口密钥 | 推荐（使用站点默认模型时必须） |
   | `RESEND_API_KEY` | 邮箱验证码与每日学习日报发信 | 邮箱注册/日报功能必须 |
   | `AUTH_EMAIL_FROM` | Resend 已验证的发件人邮箱 | 邮箱发信时必须 |
   | `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile 人机校验 | 生产登录/注册推荐 |
   | `PAGEWISE_ADMIN_EMAILS` | 管理员邮箱列表（逗号分隔） | 积分后台管理必须 |
   | `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth 登录 | 可选 |
   | `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | GitHub OAuth 登录 | 可选 |
   | `X_CLIENT_ID` / `X_CLIENT_SECRET` | X (Twitter) OAuth 登录 | 可选 |

3. **执行远端数据库迁移并部署 Worker**：

   ```bash
   cd src
   npm run build
   npm run db:migrate:remote
   npx wrangler deploy
   ```

### 4. GitHub Actions 自动部署（CI/CD）

仓库已内置 [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml)。在 GitHub 仓库的 **Settings → Secrets and variables → Actions** 中配置以下两项 Secret：

- `CLOUDFLARE_API_TOKEN`（需具备 Workers Scripts、D1、R2 编辑权限）
- `CLOUDFLARE_ACCOUNT_ID`

配置完成后，每次推送到 `main` 分支（或手动触发 `workflow_dispatch`）时，流水线会自动在 `src/` 目录下执行：

```text
npm ci → npm test → npm run lint → npm run build → wrangler d1 migrations apply --remote → wrangler deploy
```

---

## 更多文档

- **代码实现与架构说明**：[`src/README.md`](./src/README.md)
- **产品需求文档（PRD）**：[`product/README.md`](./product/README.md)
- **核心用户流程图**：[`product/user-flow.md`](./product/user-flow.md)
- **产品原型与 UI 图**：[`product/ui/README.md`](./product/ui/README.md)
