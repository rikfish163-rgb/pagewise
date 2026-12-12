# Pagewise 源码与实现说明

本目录包含 **Pagewise（页边 AI 学习阅读器）** 的完整前后端应用代码、数据库迁移脚本、测试套件与 Cloudflare Workers 运行时配置。

---

## 1. 技术栈与架构概览

| 层级 | 选型 | 说明 |
|---|---|---|
| **前端 / SSR** | Next.js 16 App Router（经 `vinext` + Vite 8 + React 19） | 支持 RSC 与客户端按需懒加载工作区组件 |
| **运行时托管** | Cloudflare Workers（`worker/index.ts` + `wrangler.jsonc`） | 边缘计算部署，内置小时级 Cron 触发器与安全响应头 |
| **关系数据库** | Cloudflare D1（SQLite）+ Drizzle ORM | 迁移位于 `drizzle/0000`–`0014`，所有业务表按 `owner` 做账号隔离 |
| **对象存储** | Cloudflare R2 | 存储用户上传的 PDF/PPTX 讲义文件与图表框选截图 |
| **文档渲染** | `pdfjs-dist`、`@office-kit/pptx-preview`、`markdown-it` + `katex` | 浏览器端 PDF 渲染、PPTX 静态预览、Markdown 与数学公式渲染 |
| **认证与安全** | 邮箱密码 + Resend 验证码 + Turnstile + OAuth 2.0 PKCE | 支持 Google / GitHub / X 等 OAuth 2.0 PKCE，以及客户端 WebCrypto E2EE Vault |
| **AI 模型网关** | 站点默认 OpenAI 兼容通道 + 个人云端 API 网关 | 支持 50+ 供应商预设、4 协议互转、请求整流、流式测速与故障转移（已彻底移除本机回环网关） |

---

## 2. 目录结构与模块划分

```text
src/
├── app/                # 路由页面（公开落地页 /、登录 /login、积分管理 /admin/credits）与 /api/* 路由
├── components/         # 前端交互模块（Workspace 壳层 + 按需懒加载模块）
│   ├── LandingPage.tsx         # 公开产品落地页
│   ├── StudyHome.tsx           # 学习首页（继续阅读、课程项目、全局检索）
│   ├── Workspace.tsx           # 主工作区壳层（讲义舞台 + 页边讨论 + 笔记本）
│   ├── Reader.tsx              # PDF/PPTX 阅读器与页面几何定位
│   ├── HighlightOverlay.tsx    # 五色高亮与图表/公式框选层
│   ├── Notebook.tsx / NotebookEditor.tsx  # 可溯源 Markdown 笔记本
│   ├── NoteGraphView.tsx       # 跨页/跨讲义知识网络图谱
│   ├── FlashcardSession.tsx    # 艾宾豪斯 × FSRS 间隔复习闪卡
│   ├── FocusModeCapsule.tsx    # 沉浸专注模式与防挂机活跃统计
│   ├── DailyDigestModal.tsx    # 每日学习日报与邮件投递
│   ├── CourseSkillPanel.tsx    # 课程级自适应学习 Skill 面板
│   ├── LearnerProfilePanel.tsx # 独立定长自进化学习者画像面板
│   ├── AcademicMcpPanel.tsx    # 学术 MCP 工具与 Obsidian/Notion 双向同步
│   ├── PersonalApi.tsx         # 个人云端 API 网关与 E2EE Vault 管理
│   └── AppearanceDialog.tsx    # 10 套视觉预设与明暗/纯白/OLED 纯黑背景
├── lib/                # 纯逻辑领域模型（状态管理、Markdown/KaTeX、FSRS、E2EE、图谱、深链等）
├── server/             # 服务端业务逻辑（学习服务、导师上下文、认证、积分计费、AI 网关、学术 MCP）
├── worker/             # Cloudflare Worker 入口、Cron 调度与安全响应头
├── db/                 # Drizzle Schema 定义（db/schema.ts）
├── drizzle/            # D1 SQLite 增量迁移 SQL（0000–0014）
├── tests/              # 基于 node:test + 内存 SQLite 的单元测试套件
├── public/             # 静态艺术资产、字体与内置示例讲义
├── scripts/            # PDF.js 静态资产同步（reader-assets.mjs）与 Secrets 写入脚本
└── docs/               # 架构契约（architecture-contract.md）与长程验收报告
```

---

## 3. 核心实现机制

### 3.1 页边原文锚定与统一深链（Deep Link）

- **独立草稿与异步隔离**：每次划词或框选生成独立讨论草稿，首次提问时持久化至 D1；流式回复与错误态按 `threadId` 隔离，切换选区或翻页不会中断已有生成。
- **全链路回跳深链**：从讲义与讨论保存的笔记、知识网络节点、Obsidian/Notion 导出及每日学习日报统一采用规范深链格式：
  ```text
  /?document=<docId>&page=<page>[&thread=<threadId>][&highlight=<highlightId>]#reader
  ```
  点击后可直接恢复目标讲义、页码、关联讨论与对应高亮位置。

### 3.2 个人云端 API 网关与真端到端加密（E2EE Vault）

- **多协议网关**：`server/gateway-protocol.ts` 与 `server/gateway-rectifier.ts` 支持多供应商预设、协议适配、请求整流、流式首字延迟（TTFT）测速及熔断故障转移；服务端显式拒绝本机回环地址，防止 SSRF 与本地网关越权。
- **客户端 E2EE 云同步**：`lib/e2ee-vault.ts` 在浏览器端使用 WebCrypto `PBKDF2-SHA256`（默认 310,000 次迭代）+ `AES-256-GCM` 加密用户的 API 密钥后再上传；D1 `user_e2ee_vaults` 表仅保存密文 Blob 与乐观锁版本号，服务端零明文落盘。

### 3.3 课程 Skill 与学习者画像双层解耦

- **课程级 Skill（`course_skill_bindings`）**：按课程绑定学科复习规则，根据采纳与追问反馈提纯错因规则树，数据库层硬约束 `token_count <= 420`，支持导出标准 `SKILL.md` / JSON。
- **账号级认知画像（`learner_profiles`）**：跨课程独立维护学习偏好与薄弱模式，采用覆写式蒸馏防止上下文膨胀，数据库层硬约束 `token_count <= 480`。

### 3.4 艾宾豪斯 × FSRS 融合复习与专注防挂机统计

- **复习引擎（`lib/fsrs-ebbinghaus.ts`）**：融合艾宾豪斯节点（1/2/4/7/15/30 天）与 FSRS 四档评分（`again`/`hard`/`good`/`easy`），从问答、笔记与薄弱点生成闪卡并持久化排程。
- **防挂机专注统计（`lib/focus-telemetry.ts`）**：记录真实活跃时长与翻页轨迹，自动区分有效学习时长与挂机暂停时长。

### 3.5 学术 MCP 与外部知识库双向同步

- 内置 `course-graph-provenance-mcp`（知识溯源）、`formula-verifier-mcp`（公式校验）与 `exam-diagnostic-mcp`（考前诊断）。
- 支持向 Obsidian（双链 Markdown）与 Notion 进行带 Pagewise 原页深链的增量双向同步。

---

## 4. 本地开发与测试命令

在 `src/` 目录下执行：

```bash
npm ci                  # 安装锁定版本依赖
npm test                # 运行 node:test 单元测试套件（含内存 SQLite 迁移测试）
npm run lint            # 运行 ESLint 检查
npm run build           # 执行 vinext build 生成 Cloudflare Worker 与客户端产物
npm run dev             # 启动本地开发服务器（http://localhost:5173）
npm run start           # 使用 Wrangler 本地预览 Worker 构建产物
npm run db:migrate:local   # 应用本地 D1 迁移
npm run db:migrate:remote  # 应用远端 D1 迁移
```

更详细的架构与接口契约可参见 [`docs/architecture-contract.md`](./docs/architecture-contract.md) 与 [`DESIGN.md`](./DESIGN.md)。
