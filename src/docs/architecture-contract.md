# Pagewise v3 全局架构契约与四路 Astra Worktree 作战计划

> **状态**：已冻结（Frozen by Level 1 Orchestrator · Gemini 4 Neon）  
> **集成分支**：`feat/pagewise-v3`（基于 `main` + 既有 `PersonalApi`/PKCE OAuth 检查点）  
> **目标**：完成五大核心能力生产级重构与 7 天 ≥120 次真实大学生课程复习浏览器闭环验收。

---

## 1. 三级指挥与零冲突 Worktree 文件所有权矩阵

四路 `GPT-6.3 Astra` 领域主脑在各自独立 `git worktree` 中并行施工，严禁越界修改非所属文件；共享接线文件由 Level 1 在四路合入后统一编排。

| Worktree / 领域主脑 | 核心职责 | 独占可修改 / 新建文件清单 |
|---|---|---|
| **`Astra-Gateway`** | 模块一：1:1 移植 `cc-switch` 网关（50+ 预设、4 协议互转、请求整流、熔断故障转移、流式测速）、彻底移除 `magpie`、保留站点默认兜底、客户端 WebCrypto E2EE 云同步 Vault | `lib/provider-presets.ts`, `lib/e2ee-vault.ts`, `server/gateway-protocol.ts`, `server/gateway-rectifier.ts`, `server/e2ee-vault-service.ts`, `server/personal-api.ts`, `server/provider-settings.ts`, `server/device-oauth.ts`, `server/pkce-paste-oauth.ts`, `server/oauth-refresh.ts`, `server/openrouter-oauth.ts`, `components/PersonalApi.tsx`, `components/ProviderOAuthPanel.tsx`, `components/PersonalModelPicker.tsx`, `components/PersonalApiTrigger.tsx`, `components/personal-api.css`, `tests/gateway-protocol-rectifier.test.mjs`, `tests/e2ee-vault.test.mjs`, `tests/personal-api-ui.test.mjs`, `tests/personal-api.test.mjs`, `tests/provider-ecosystem.test.mjs` |
| **`Astra-Intelligence`** | 模块二 + 模块三：严格双层解耦（内置课程自适应 Skill 体系 + 独立定长自进化用户画像）+ 学术 MCP 套件（`course-graph-provenance-mcp`、`formula-verifier-mcp`、`exam-diagnostic-mcp`）+ Obsidian / Notion 双向同步 MCP | `lib/course-skills.ts`, `server/course-skills-service.ts`, `lib/learner-profile.ts`, `server/learner-profile-service.ts`, `server/academic-mcp.ts`, `lib/external-sync-mcp.ts`, `server/external-sync-service.ts`, `components/CourseSkillPanel.tsx`, `components/course-skill-panel.css`, `components/LearnerProfilePanel.tsx`, `components/learner-profile-panel.css`, `components/AcademicMcpPanel.tsx`, `components/academic-mcp.css`, `tests/course-skills.test.mjs`, `tests/learner-profile-evolution.test.mjs`, `tests/academic-mcp.test.mjs`, `tests/external-sync-mcp.test.mjs` |
| **`Astra-StudySuite`** | 模块四：艾宾豪斯（1/2/4/7/15/30d）× FSRS/SM-2 四档融合复习引擎、沉浸专注模式 + 防挂机活跃统计 + 悬浮番茄/正计时胶囊、每日学习日报 + Gmail 真实投递 + Dev Time-Travel 控制台 | `lib/fsrs-ebbinghaus.ts`, `lib/flashcards-model.ts`, `server/fsrs-review-service.ts`, `lib/focus-telemetry.ts`, `server/focus-service.ts`, `lib/daily-digest.ts`, `server/daily-digest-service.ts`, `components/FlashcardSession.tsx`, `components/flashcards.css`, `components/FocusModeCapsule.tsx`, `components/focus-mode.css`, `components/DailyDigestModal.tsx`, `components/daily-digest.css`, `components/DevTimeTravelBar.tsx`, `components/dev-time-travel.css`, `tests/fsrs-ebbinghaus.test.mjs`, `tests/focus-anti-afk.test.mjs`, `tests/daily-digest-gmail.test.mjs`, `tests/flashcards-model.test.mjs` |
| **`Astra-UXMotion`** | 模块五：60fps 物理动效系统、高显著度按钮与真实触感状态机、View Transitions 主题平滑过渡、PDF 回跳呼吸聚光高亮、悬浮工具栏对比度与抗遮挡优化 | `lib/motion-tokens.ts`, `components/ui/button.tsx`, `components/TactileButton.tsx`, `components/styles/tactile-motion.css`, `components/ThemeProvider.tsx`, `components/Reader.tsx`, `components/reader.css`, `components/reader-enhancements.css`, `components/highlight-overlay.css`, `components/study-desk.css`, `components/workspace-nav.css`, `components/study-home.css`, `components/note-graph.css`, `tests/tactile-motion.test.mjs`, `tests/motion-atmosphere.test.mjs` |
| **Level 1 冻结基线与合入接线** | 数据库迁移、共享契约、路由总装与全链路验收 | `docs/architecture-contract.md`, `drizzle/0014_pagewise_v3.sql`, `drizzle/meta/_journal.json`, `db/schema.ts`, `lib/v3-contract.ts`, `lib/dev-clock.ts`, `server/dev-clock.ts`, 以及合入后的 `server/study-service.ts`, `server/tutor.ts`, `components/Workspace.tsx`, `components/StudyHome.tsx`, `app/globals.css`, `lib/messages-en.ts` |

---

## 2. 冻结数据库 Schema 契约（`drizzle/0014_pagewise_v3.sql`）

所有新表均以 `owner TEXT NOT NULL` 做账号隔离，支持 D1 SQLite 与 `tests/sqlite-migrations.mjs` 自动执行：

1. `user_e2ee_vaults`: 仅存客户端加密密文 Blob（`ciphertext`, `iv`, `salt`, `kdf`, `kdf_iterations`, `cipher`, `version`, `revision`, `updated_at`）。**严禁落盘明文密钥**。
2. `gateway_health_logs`: 记录流式测速 TTFT、吞吐、失败次数、熔断开启时间与故障转移状态。
3. `course_skill_bindings`: 课程级内置复习 Skill 绑定（`owner`, `course`, `skill_id`, `discipline`, `rules_json`, `token_count`, `positive_signals`, `negative_signals`, `version`, `updated_at`），强制 `CHECK (token_count <= 420)`。
4. `learner_profiles`: 账号级独立自进化认知画像（`owner PRIMARY KEY`, `slots_json`, `directives_json`, `token_count`, `interaction_count`, `version`, `updated_at`），强制 `CHECK (token_count <= 480)`。
5. `external_sync_links`: Obsidian / Notion 双向连接配置与增量同步游标（`id`, `owner`, `provider`, `course`, `target_ref`, `config_json`, `note_mappings_json`, `last_synced_at`, `updated_at`）。
6. `study_flashcard_schedules`: 艾宾豪斯×FSRS 融合记忆状态（`owner`, `card_id`, `course`, `doc_id`, `page`, `stability`, `difficulty`, `elapsed_days`, `scheduled_days`, `ebbinghaus_step`, `forgetting_risk`, `reps`, `lapses`, `streak`, `last_rating`, `last_reviewed_at`, `next_review_at`, `updated_at`）。
7. `study_review_logs`: 每次主动回忆评分与考核诊断作答日志。
8. `study_focus_sessions`: 沉浸专注会话与防挂机有效学习统计（`id`, `owner`, `course`, `doc_id`, `mode`, `target_minutes`, `active_seconds`, `afk_paused_seconds`, `activity_events`, `pages_json`, `status`, `started_at`, `last_activity_at`, `ended_at`）。
9. `study_digest_settings` & `study_digest_deliveries`: 每日学习日报接收邮箱、定时时间、Gmail/Resend 投递通道及历史投递记录（含 HTML、RFC-2822 摘要与深链数）。
10. `dev_clock_offsets`: 仅非生产环境使用的逻辑时钟偏移表（`owner PRIMARY KEY`, `offset_ms`, `updated_at`）。

---

## 3. 跨模块 REST API 契约（全部挂载于 `/api/study/...`）

| 路由前缀 | 方法 | 负责模块 | 契约说明 |
|---|---|---|---|
| `/api/study/vault-e2ee` | `GET / PUT / DELETE` | `Astra-Gateway` | 端到端加密密文 Blob 跨设备同步（支持 ETag/revision 乐观锁；拒绝任何明文探测字段） |
| `/api/study/personal-api/stream-check` | `POST` | `Astra-Gateway` | 流式健康检查与 TTFT 延迟测速；支持 4 协议、整流与熔断状态回报 |
| `/api/study/personal-api/failover` | `POST` | `Astra-Gateway` | 配置故障转移优先级与模型映射规则 |
| `/api/study/skills` | `GET / POST` | `Astra-Intelligence` | 列出内置学科 Skill 家族、按 PDF/章节自动推荐、挂载/切换当前课程 Skill |
| `/api/study/skills/feedback` | `POST` | `Astra-Intelligence` | 写入好差评/采纳/重问反馈，触发定长错因规则树提纯与汰换（≤420 Tokens） |
| `/api/study/skills/export` | `GET` | `Astra-Intelligence` | 导出标准 `SKILL.md` 或 `.json` 技能包 |
| `/api/study/profile` | `GET / PATCH / DELETE` | `Astra-Intelligence` | 读取、微调或重置独立自进化认知画像（展示 Token 预算占比与版本） |
| `/api/study/profile/signal` | `POST` | `Astra-Intelligence` | 上报真实交互信号（追问链、框图停留、笔记增改、闪卡失误），异步触发覆写式蒸馏（≤480 Tokens） |
| `/api/study/mcp/tools` | `GET` | `Astra-Intelligence` | 列出 3 套内置学术 MCP + 2 套外部同步 MCP 的 JSON-Schema 工具清单 |
| `/api/study/mcp/invoke` | `POST` | `Astra-Intelligence` | 执行 `course-graph-provenance-mcp`、`formula-verifier-mcp`、`exam-diagnostic-mcp` |
| `/api/study/sync/obsidian` | `GET / POST` | `Astra-Intelligence` | 导出含 Pagewise PDF Deep Link 的双链 Markdown，或解析用户在 Obsidian 修改后的 Markdown 增量反向合并回页边笔记 |
| `/api/study/sync/notion` | `GET / POST` | `Astra-Intelligence` | 连接 Notion API 双向增量同步页面与 Block 批注，保留双向回跳深链 |
| `/api/study/review/fsrs` | `GET / POST` | `Astra-StudySuite` | 拉取当前逻辑时钟下的艾宾豪斯×FSRS 待复习队列、提交四档评分（`again`/`hard`/`good`/`easy`）并持久化 |
| `/api/study/focus` | `GET / POST` | `Astra-StudySuite` | 启动/心跳/暂停(AFK)/恢复/结束沉浸专注会话，记录防挂机真实活跃时长与阅读页码 |
| `/api/study/digest` | `GET / POST` | `Astra-StudySuite` | 读取/更新日报与 Gmail 配置、实时生成今日学习日报（含全量 PDF 深链）、执行真实 Gmail 投递并留存回执 |
| `/api/study/dev/clock` | `GET / POST / DELETE` | Level 1 + `Astra-StudySuite` | **仅限 `NODE_ENV !== 'production'`** 推进逻辑时钟（`+1d`/`+2d`/`+3d`/设至 22:00/重置）；生产环境恒返 404 |

---

## 4. 关键红线与硬性验收门禁

1. **零 Magpie / 保留站点兜底**：彻底移除 `magpie` 本地回环网关预设与 UI 入口；保留 Pagewise 站点默认模型（PPIO/OpenAI 兼容通道）兜底。
2. **真 E2EE**：浏览器 WebCrypto `PBKDF2-SHA256`（≥ 100,000 次迭代，默认 310,000）+ `AES-256-GCM` 本地加密后再上传；服务端只接收并存储密文 Blob，零明文落库/日志。
3. **Skill 与画像彻底解耦**：
   - `course_skill_bindings` 按课程绑定（可导出 `SKILL.md` / JSON），错因规则树上限 `420 tokens`；
   - `learner_profiles` 跨课程独立存在，认知槽位 + 蒸馏指令总预算上限 `480 tokens`，必须通过 **100+ 次真实交互信号压力单测** 断言 Token 永不超限。
4. **Deep Link 全链路一致**：所有笔记、知识网络节点、Obsidian/Notion 导出、每日学习日报与 Gmail 邮件中的回跳链接统一使用规范格式：
   `/?document=<docId>&page=<page>[&thread=<threadId>][&highlight=<highlightId>]#reader`
5. **长程浏览器实验闭环**：四路合入并通过 `tsc` + `lint` + `test` + `build` 后，由 Level 1 拉取完整理工科 PDF 讲义，在 Antigravity 内置浏览器完成 Day 1 → Day 2 → Day 4 → Day 7 共 ≥120 次真实交互，并将所有交互摩擦写入 `docs/ux-friction-log.md` 立即派单修复验收，最终输出 `docs/experiment-trajectory-report.md`。
