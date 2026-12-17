# Pagewise 技术栈与实现说明

本文档面向开发者与技术评审，说明 **Pagewise（页边 AI 学习阅读器）** 的技术选型、系统架构、核心模块实现原理、数据持久化设计以及本地开发与测试方法。

---

## 1. 技术栈总览

| 维度 | 技术选型 | 职责与选型理由 |
|---|---|---|
| **前端框架与 SSR** | **Next.js 16 App Router** + **React 19** + **TypeScript 5.9** | 组件化组织工作区与按需懒加载子模块（阅读器、笔记本、知识网络、闪卡、网关设置） |
| **构建与打包** | **Vite 8** + **`vinext`** + **`@cloudflare/vite-plugin`** | 统一客户端与 RSC/SSR 构建流，直接输出边缘运行产物 |
| **样式与动效** | **Tailwind CSS v4** + **CSS Custom Properties** + **Radix UI / Base UI** + **Motion (`motion/react`)** | 令牌化统一设计体系（浅色 / 深色 / 跟随系统 × 柔和 / 纯白 / OLED 纯黑底色），完整契约见 [`DESIGN.md`](./DESIGN.md)，兼顾 `prefers-reduced-motion` |
| **讲义与公式渲染** | **`pdfjs-dist` 5.x**、`@office-kit/pptx-preview`、`markdown-it` + **`KaTeX`** + `DOMPurify` | 浏览器端高性能 PDF 文本/画布双层渲染、PPTX 静态预览、安全的 Markdown 与数学公式排版 |
| **边缘运行时** | **Cloudflare Workers**（`worker/index.ts` + `wrangler.jsonc`） | 全球边缘低延迟响应，内置定时 Cron（每小时触发学习日报检查）与全局安全响应头 |
| **关系型存储** | **Cloudflare D1（SQLite）** + **Drizzle ORM** | 18 份渐进式 SQL 迁移（`drizzle/0000`–`0017`），所有业务表严格按 `owner` 字段隔离 |
| **对象存储** | **Cloudflare R2** | 持久化存储用户上传的 PDF/PPTX 原文件与图表框选截图 |
| **身份认证与安全** | **OAuth 2.0 PKCE / OIDC**（Google/GitHub/X/Microsoft/Linux.do）+ 邮箱密码（`scrypt` + Resend + Turnstile）+ **WebCrypto E2EE** | 无密码明文落盘；个人 API 密钥经浏览器端 `PBKDF2-SHA256 + AES-256-GCM` 加密后再云同步 |
| **自动化测试** | **Node.js 原生 `node:test`** + **Node 22 内存 `node:sqlite`** + **ESLint 9** | 零外部数据库依赖即可完整运行全部 570+ 项迁移、网关、E2EE、算法、外观与 SSR 单元测试 |

---

## 2. 系统架构图

```mermaid
flowchart TB
    subgraph Client["浏览器端（React 19 + Next.js App Router）"]
        Reader["Reader.tsx + HighlightOverlay.tsx<br/>PDF.js / PPTX 渲染 · 五色高亮 · 图表框选"]
        Margin["Workspace.tsx<br/>页边多讨论流式问答 · 快捷学习动作"]
        NoteGraph["Notebook.tsx + NoteGraphView.tsx<br/>Markdown / KaTeX · 知识网络图谱"]
        Review["FlashcardSession.tsx + FocusModeCapsule.tsx<br/>艾宾豪斯×FSRS 闪卡 · 防挂机专注计时"]
        Vault["lib/e2ee-vault.ts<br/>WebCrypto PBKDF2 + AES-256-GCM 本地加解密"]
    end

    subgraph Edge["Cloudflare Workers 边缘服务端（worker/index.ts + app/api/*）"]
        Auth["server/oidc.ts & password-login.ts<br/>OAuth PKCE / 邮箱密码 / 会话管理"]
        StudySvc["server/study-service.ts & tutor.ts<br/>讲义/笔记/高亮/讨论/上下文编排"]
        Gateway["server/gateway-protocol.ts & rectifier.ts<br/>111+ 预设 · 4 协议转换 · 整流 · 测速 · 故障转移"]
        Intel["server/course-skills-service.ts & learner-profile-service.ts<br/>课程 Skill（≤420t）与独立画像（≤480t）"]
        MCP["server/academic-mcp.ts & external-sync-service.ts<br/>公式验算 · 考前诊断 · Obsidian / Notion 双向同步"]
        Cron["Scheduled Cron<br/>每日学习日报生成与邮件投递"]
    end

    subgraph Storage["数据与外部服务"]
        D1[("Cloudflare D1 (SQLite)<br/>按 owner 强隔离")]
        R2[("Cloudflare R2<br/>PDF/PPTX 与框选图")]
        LLM["站点默认模型 / 用户个人云端 API"]
        Ext["Obsidian 本地目录 / Notion API / Resend·Gmail"]
    end

    Reader & Margin & NoteGraph & Review --> StudySvc
    Vault --> Gateway
    Client --> Auth
    StudySvc --> D1 & R2 & Intel & MCP
    Gateway --> LLM & D1
    MCP --> Ext & D1
    Cron --> D1 & Ext
```

---

## 3. 代码目录结构

```text
src/
├── app/                     # App Router 页面与 API 路由入口
│   ├── page.tsx             # 公开落地页 / 登录后学习空间路由分发
│   ├── login/               # 邮箱密码与多平台 OAuth 登录注册页
│   ├── admin/credits/       # 学习积分管理后台
│   └── api/                 # /api/auth/*、/api/study/*、/api/admin/credits
├── components/              # 前端核心交互组件与模块样式
│   ├── LandingPage.tsx      # 官网落地页与交互式工作区预览
│   ├── StudyHome.tsx        # 学习首页（待复习队列、课程卡片、全局搜索）
│   ├── Workspace.tsx        # 主工作区壳层（讲义舞台 + 页边讨论 + 笔记本切换）
│   ├── Reader.tsx           # PDF/PPTX 渲染、页码同步与深色护眼页
│   ├── HighlightOverlay.tsx # 五色高亮层、图表框选与防遮挡悬浮工具条
│   ├── Notebook.tsx / NotebookEditor.tsx   # 可溯源 Markdown + KaTeX 笔记本
│   ├── NoteGraphView.tsx    # 聚类/力导向/径向/清单多视图知识网络图谱
│   ├── FlashcardSession.tsx # 艾宾豪斯 × FSRS 四档间隔复习闪卡
│   ├── FocusModeCapsule.tsx # 沉浸专注模式与防挂机活跃心跳胶囊
│   ├── CourseSkillPanel.tsx # 课程辅导 Skill 推荐、挂载与导出
│   ├── LearnerProfilePanel.tsx # 跨课程自进化学习习惯画像面板
│   ├── AcademicMcpPanel.tsx # 原地公式验算、关联溯源、薄弱点自测与笔记双向同步
│   ├── DailyDigestModal.tsx # 每日学习日报预览、深链汇总与邮件投递
│   ├── PersonalApi.tsx      # 111+ 供应商模型网关与 E2EE 加密云同步面板
│   └── AppearanceDialog.tsx # AI 整理笔记路由、明暗主题、柔和/纯白/OLED 纯黑底色与语言设置
├── lib/                     # 纯 TypeScript 领域模型与无副作用算法
│   ├── fsrs-ebbinghaus.ts   # 艾宾豪斯节点 × FSRS 动态间隔排程核心算法
│   ├── e2ee-vault.ts        # WebCrypto 客户端端到端加密协议实现
│   ├── provider-presets.ts  # 111 套主流模型/第三方平台/云服务商预设定义
│   ├── course-skills.ts     # 学科特征匹配与定长错因规则树提纯
│   ├── learner-profile.ts   # 定长覆写式认知槽位蒸馏算法
│   ├── note-graph.ts        # 跨讲义概念关联构建与图谱布局计算
│   ├── focus-telemetry.ts   # 防挂机有效学习活跃度判定
│   ├── markdown.ts          # markdown-it + KaTeX + DOMPurify 安全渲染管线
│   └── external-sync-mcp.ts # Obsidian YAML/Wikilink 与 Notion Block 双向映射
├── server/                  # 服务端业务逻辑、协议适配与持久化层
├── worker/                  # Cloudflare Worker 入口、Cron 调度与安全响应头
├── db/ & drizzle/           # Drizzle ORM Schema 与 D1 SQLite 迁移（0000–0017）
├── DESIGN.md                # 单一视觉系统与交互契约规范（令牌、状态机、安全边界）
├── scripts/                 # PDF.js 静态资产同步脚本与生产 Secrets 辅助脚本
├── docs/                    # 架构契约（architecture-contract.md）与长程实验报告
└── tests/                   # 基于 node:test + 内存 SQLite 的完整测试套件
```

---

## 4. 核心技术实现原理

### 4.1 原文坐标锚定与全链路 Deep Link 协议
- **几何映射与精准回跳**：`components/reader-geometry.ts` 与 `HighlightOverlay.tsx` 将选区坐标归一化至页面逻辑坐标系，在任意缩放比例和窗口尺寸下保持高亮与图表框选像素对齐。
- **全站统一溯源深链**：笔记来源标签、知识网络节点、FSRS 闪卡、每日学习日报以及 Obsidian/Notion 导出文件共享同一深链协议：
  ```text
  /?document=<docId>&page=<page>[&thread=<threadId>][&highlight=<highlightId>]#reader
  ```
  打开后自动定位目标讲义页、高亮选区并展开关联页边讨论；翻页后自动清理陈旧 `highlight` 参数避免刷新劫持。
- **独立讨论隔离与无模型零阻塞降级**：每个选区拥有独立的草稿与流式请求状态（按 `threadId` 索引），切换页面或选区不会中断生成；未配置 AI 密钥时，划词五色高亮与存笔记直接落盘，不触发 503 阻塞阅读流。

### 4.2 多协议云端 AI 网关与客户端真 E2EE Vault
- **多协议整流网关**：`server/gateway-protocol.ts` 与 `server/gateway-rectifier.ts` 内置 **111 套模型/平台预设**，统一封装 OpenAI Chat/Responses、Anthropic、Gemini 等协议互转、请求参数整流、流式首字延迟（TTFT）测速以及熔断故障转移；服务端显式拦截本机回环与内网保留地址（SSRF 防护，已彻底移除本地网关入口）。
- **零明文客户端加密同步**：`lib/e2ee-vault.ts` 在浏览器端利用 WebCrypto `PBKDF2-SHA256`（默认 310,000 次迭代）派生密钥，经 `AES-256-GCM` 加密用户 API 配置后上传至 `user_e2ee_vaults`。服务端仅存密文 Blob、IV、Salt 与乐观锁 `revision`，全程无法触碰明文密钥。

### 4.3 课程 Skill 与学习者画像双层定长解耦
为避免长期学习后 Prompt 上下文无限膨胀，系统将「学科方法」与「个人习惯」拆分为两层独立定长存储：
- **课程级 Skill（`course_skill_bindings`）**：按课件词汇特征自动匹配学科辅导策略（如理工公式逐步推导），根据用户的采纳/重问/错因反馈动态维护错因规则树，数据库层硬约束 `CHECK (token_count <= 420)`，支持导出标准 `SKILL.md` / `.json`。
- **账号级学习习惯画像（`learner_profiles`）**：跨课程追踪推导严谨度、直觉举例偏好、启发式反问强度与常卡壳概念，采用覆写式蒸馏算法更新，数据库层硬约束 `CHECK (token_count <= 480)`，并通过 100+ 轮压力单测验证永不超限。

### 4.4 艾宾豪斯 × FSRS 融合记忆引擎与防挂机专注统计
- **复习排程（`lib/fsrs-ebbinghaus.ts`）**：结合艾宾豪斯关键里程碑（1 / 2 / 4 / 7 / 15 / 30 天）与 FSRS 稳定性/难度动力学模型，根据四档主动回忆评分（`again` / `hard` / `good` / `easy`）计算下次复习时间与遗忘风险；评「忘记」时可直接一键将错因写入课程 Skill 并跳回原讲义页订正笔记。
- **防挂机专注统计（`lib/focus-telemetry.ts`）**：通过翻页、划词、存笔记、闪卡翻面等真实交互事件维持活跃心跳，超时无交互自动切入 `paused_afk` 并剥离挂机时长，确保学习日报呈现真实有效专注分钟数。

### 4.5 学术工具箱（MCP）与外部知识库双向同步
- **原地公式数值验算（`server/academic-mcp.ts`）**：解析标量数学表达式（支持隐式乘法、幂次、三角/对数函数），通过多点数值抽样快速发现反例并输出结构化反例卡片，同时显式提示矩阵乘法非交换律边界。
- **Obsidian / Notion 双向同步（`server/external-sync-service.ts`）**：支持导出含 YAML Frontmatter、`[[wikilinks]]` 与 Pagewise 原页深链的 Markdown，也可在用户在 Obsidian/Notion 追加批注后反向增量合并回页边笔记。

---

## 5. 数据库与核心 API 契约

- **数据库表结构**：完整迁移位于 [`drizzle/`](./drizzle/)（`0000`–`0017`），涵盖账号与会话（`site_accounts`、`site_sessions`、`site_external_identities`）、讲义与页边（`documents`、`threads`、`study_highlights`、`study_notes`、`study_note_edges`、`study_note_sources`）、智能复习与工具箱（`course_skill_bindings`、`learner_profiles`、`study_flashcard_schedules`、`study_review_logs`、`study_focus_sessions`、`study_digest_settings`、外部同步连接）、网关安全（`user_e2ee_vaults`、`gateway_health_logs`）以及积分账本。
- **核心 REST API**（统一挂载于 `/api/study/*` 与 `/api/auth/*`）：详细路由与 Schema 契约见 [`docs/architecture-contract.md`](./docs/architecture-contract.md)。

---

## 6. 本地开发、测试与构建（开发者）

前置要求：**Node.js >= 22.13.0**

```bash
cd src
npm ci                     # 安装依赖
npm run db:migrate:local   # 初始化本地 D1 SQLite 表结构
npm run dev                # 启动本地开发服务器（http://localhost:5173）
```

常用校验与构建命令：

```bash
cd src
npm test                   # 运行全量单元测试（含内存 SQLite 迁移、外观与 SSR 验证）
npm run lint               # 运行 ESLint 静态检查
npm run build              # 构建生产产物（vinext + Cloudflare Worker bundle）
npm run start              # 使用 Wrangler 在本地预览生产构建产物
```

生产部署配置位于 [`wrangler.jsonc`](./wrangler.jsonc)、[`scripts/setup-cf-secrets.sh`](./scripts/setup-cf-secrets.sh) 及仓库根目录 [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml)。
