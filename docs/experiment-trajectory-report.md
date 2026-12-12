# Pagewise v3 跨 7 天长程浏览器实验与产品体验轨迹报告

> **实验基线**：`feat/pagewise-v3`（本地 `http://localhost:5173`，本地 D1 迁移 `0014_pagewise_v3.sql` + R2 持久化）  
> **课程材料**：[matrix-calculus-dl.pdf](file:///home/dianrobot/.gemini/antigravity/brain/91be9ce6-02c9-47a7-9419-8b8857ffee27/scratch/matrix-calculus-dl.pdf)（*The Matrix Calculus You Need For Deep Learning*，Terence Parr & Jeremy Howard，33 页完整理工科讲义，含密集偏导/雅可比矩阵推导、链式法则与计算图）  
> **实机总规模**：两轮共 **8 个真实 Chromium 浏览器会话**（5 路首轮 Codex QA + Antigravity 内置浏览器首轮视觉审计 + 2 路复测真实大学生模拟器 + Antigravity 内置浏览器终轮复核），累计 **1,567+ 次真实业务交互**、**240+ 张实机截图**。

---

## 1. 两轮长程浏览器实测总览

| 轮次 | 执行 Agent | 账号 / 场景定位 | 真实交互次数 | 延迟表现 | 核心结论与产出 |
|---|---|---|---:|---|---|
| **Wave 1（探底）** | `Codex-QA-1` | 网关 111 预设、零 Magpie、OAuth、WebCrypto E2EE 云同步 | 306 | P50 ~52ms | 零 Magpie 通过；E2EE 跨刷新加解密通过；抓出切预设残留 Key 高危问题 |
| **Wave 1（探底）** | `Codex-QA-2` | 33 页 PDF、课程 Skill 自动推荐/导出、独立画像 | 200 | P50 47ms / P95 162ms | 99% 自动推荐理工 Skill；Skill 峰值 409/420 tokens；抓出无模型 503 与重访选字空层 |
| **Wave 1（探底）** | `Codex-QA-3` | 学术 MCP 套件 + Obsidian / Notion 双向同步 | 255 | P50 ~65ms | Obsidian 批注双向回合通过；抓出诊断将 `localhost`/`highlight` 当考点的严重 Bug |
| **Wave 1（探底）** | `Codex-QA-4` | Dev Time-Travel 跨 Day 1→2→4→7 闪卡、专注、日报 | 264 | P50 70ms / P95 488ms | 50/50 FSRS 持久化通过；抓出笔记未用逻辑时钟、闪卡卸载专注胶囊、旧高亮劫持刷新 |
| **Wave 1（探底）** | `Codex-QA-5` | 全站 2,103 次按键扫描、3 主题过渡、双语与 390×844 移动端 | 205 | 240ms 主题渐变 | 0 水平溢出、0 未捕获异常；抓出缺失 5 色高亮、批注压字、DevClock 遮挡 |
| **Wave 1（探底）** | Antigravity 内置浏览器 | 真人视觉质感审视（石膏 / 纯白 / 纯黑 OLED） | 86 步 | — | 肉眼揪出 OLED `<select>` 箭头平铺网格、新建项目贴 `(0,0)`、4-5 层顶栏臃肿 |
| **Wave 2（修复复测）** | `Student-Persona-1` | **硬核理工生 7 天完整复习→复盘→纠错→订正闭环** | 160 | P50 ~60ms | **16/16 前置修复验证通过**；对标 NotebookLM/Notion 7.5/10；收尾修复诊断引用标签与 DevClock 定位 |
| **Wave 2（修复复测）** | `Student-Persona-2` | **Notion / NotebookLM 重度用户全端体验与安全复核** | 177 | P50 ~55ms | **11/11 前置修复验证通过**；确认切预设清 Key、OLED 零网格、缩放稳页、零 503 控制台 |
| **Wave 2（修复复测）** | Antigravity 内置浏览器 | 修复后视觉与心流终验（`final_step_71.png`） | 71 步 | — | 肉眼确认 OLED 下拉框无花屏、5 色高亮+原地验算、可视化反例卡片、逻辑时钟日报 `新增笔记 · 1` |

---

## 2. 跨 7 天真实大学生复习状态迁移轨迹（Day 1 → Day 2 → Day 4 → Day 7）

### Day 1（初读建课、基础设施核验与沉浸精读 · 累计 1–45+ 交互）
1. **账号与安全基线**：于 `/login` 本地开发表单真实注册（`scrypt` 哈希 + D1 `site_sessions` Cookie），主页 `GET /api/study/models` 返回 `200 unconfigured`（零 503 控制台报错）。
2. **cc-switch 网关与 E2EE 云同步**：核验 **111 套主流/中转/Coding Plan 预设**与 8 家用户自有 OAuth 入口，**0 处 Magpie 残留**；验证切预设自动清空未保存 API Key；使用浏览器 WebCrypto `PBKDF2-SHA256 (310,000 次) + AES-256-GCM` 本地加密上传密文 Blob，整页刷新模拟换端后输入口令解密复原，错误口令精准拒绝。
3. **33 页硬核讲义导入与课程 Skill 自动推荐**：新建课程 `深度学习矩阵微积分` 并导入 33 页 `matrix-calculus-dl.pdf`，系统以 **99% 置信度**自动推荐并一键挂载 `理工公式第一性原理拆解` Skill（`142 / 420 tokens`）。
4. **沉浸专注模式与原地公式验算/零阻塞笔记**：
   - 开启专注模式后顶栏平滑收敛，番茄/正计时胶囊按需浮现，真实翻页/划词/存笔记事件实时累加有效学习时长，超时无交互自动暂停为 `paused_afk` 且不计入有效专注分钟。
   - 在第 4、7、11、16 页划词，浮条上浮于选区上方不遮挡正文，展示 **5 色高亮**与原地 **`验算公式`** 按钮；验证 `(a+b)^2 = a^2 + b^2` 返回可视化 **❌ 发现反例卡片**（符号表 `[a, b]`、`a=1, b=-1`、左式 `0` vs 右式 `2`）。
   - 无外置密钥时点击「存入笔记」零 503 瞬时落盘原文溯源笔记，并自动异步驱动独立认知画像演化（`interactionCount > 0`、`≤ 480 tokens`）。

### Day 2（`+1 天` 遗忘复盘、闪卡纠错与原页订正闭环 · 累计 46–95+ 交互）
1. 通过 `DevTimeTravelBar` 推进逻辑时钟 `+1 天`，StudyHome 顶部立刻高亮艾宾豪斯×FSRS 待复习队列。
2. 切入闪卡自测期间，已激活的专注胶囊保持挂载并持续接收 `flashcard_flip` 心跳（`activityEvents` 与 `today.activeSeconds` 实时递增，杜绝误判挂机）。
3. 依次使用鼠标与键盘快捷键 `1/2/3/4` 完成四档评分（`1 忘记` / `2 吃力` / `3 良好` / `4 轻松`），验证艾宾豪斯里程碑（`Day 1 / Day 2 / Day 4 / Day 7 / Day 15 / Day 30`）与遗忘风险动态调整。
4. 评 **`1 忘记`** 后点击卡片内联 **`记入课程错因并回原页订正`**，自动写入课程 Skill 错因规则树并平滑跳回 PDF 第 7 页对应高亮位置，原地订正笔记完成纠错闭环。

### Day 4（`+2 天` 跨页串联、考前诊断与 Obsidian 双向同步 · 累计 96–135+ 交互）
1. 推进逻辑时钟 `+2 天`，处理遗忘高峰期到期闪卡队列。
2. 打开跨页知识网络，单击概念节点预览并点 **`直达原页`** 一键跳回对应 PDF 页码与选区呼吸聚光高亮。
3. 在 `学术 MCP → 考前诊断` 生成薄弱原页变式题并提交数学推导解答：确认已彻底清除深链 URL 污染，按学科概念合理判分且切换 Tab 保留作答草稿。
4. 执行 **Obsidian 双向同步**：导出含 YAML Frontmatter、`[[wikilinks]]` 与 Pagewise 原页深链的 Markdown，模拟用户在 Obsidian 追加复习批注后反向回导，确认批注无损合并回 Pagewise 页边笔记且原排版未破坏。
5. 经多轮好差评/错因反馈后导出课程 `SKILL.md` 与 `.json` 技能包，校验文件结构完整且 Token 严格受限于 `420 tokens`（压力单测 85 轮反馈通过）；独立认知画像在自动化单测 162 轮跨课程交互后严格控制在 `≤ 480 tokens`。

### Day 7（`+3 天 + 22:00` 晚间学习日报、邮件投递与深链闭环 · 累计 136–160+ 交互）
1. 推进逻辑时钟至第 7 天晚 `22:00`，新建第 18 页总复盘笔记（接入逻辑时钟，准确归入 Day 7）。
2. 打开 `每日学习日报`（`DailyDigestModal`），配置接收邮箱与 22:00 定时任务，实时预览确认展示：今日阅读页数、防挂机有效专注分钟、**新增笔记（非 0）**、复习卡片统计、明日艾宾豪斯×FSRS 待复习清单与全量可点击 PDF 深链（零原始 Markdown URL 与孤立换行箭头）。
3. 触发投递生成完整 RFC-2822 MIME + HTML 日报回执（支持真实 Gmail OAuth API / Resend / 本地 `.eml` 三级透明通道，未配外部凭据时诚实标注「本地已生成」）。
4. 从日报卡片点击深链一键回跳 PDF 原页与高亮定位，随后手动翻页至第 4 页并整页刷新，验证陈旧 `highlight` 参数已自动清理，稳定停留于第 4 页。

---

## 3. 对标 Google NotebookLM / Notion 的核心竞争力与差异化验证

- **超越 NotebookLM / Notion 的大学生刚需闭环**：
  1. **页边原地公式反例验算**（划选即验算、符号表 + 数值反例可视化卡片），免去切往 Python/Wolfram 来回复制；
  2. **闪卡遗忘 → 课程错因沉淀 → 原 PDF 高亮页订正笔记**单点闭环，彻底解决传统 Anki 与 Notion 割裂问题；
  3. **严格解耦的双层学习智能**（课程级可导出 Skill ≤ 420 tokens + 跨课程独立认知画像 ≤ 480 tokens）与 **零明文客户端 WebCrypto E2EE 多端云同步**；
  4. **无模型零阻塞降级**：未配置 AI Key 时划词存笔记与 5 色批注依然像 Notion 一样毫秒落盘，绝不以 503 阻塞学习心流。

---

## 4. 原始轨迹与截图归档位置

- 首轮 5 路 QA 完整 JSON（1,230 次交互）：`scratch/qa-reports/qa-{1..5}-*.json`
- 复测 2 路真实大学生模拟器完整 JSON（337 次交互）：`scratch/qa-reports/student-verify-{1,2}.json`
- 实机视觉截图集（240+ 张，含轻色/石膏/纯黑 OLED/移动端/日报/公式卡片）：`scratch/qa-screenshots/` 与 `browser_evidence/61ea8c0e-200b-40f0-a782-b4958ba51b95/final_step_71.png`
