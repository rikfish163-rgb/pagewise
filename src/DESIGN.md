# 页边 / Reading at the margin — 视觉系统与交互契约（DESIGN.md）

> 本文档是 **Pagewise（页边）** 的单一视觉系统与交互契约真相源，严格与当前代码库同步。  
> 配套文档：[产品概览](../README.md) · [技术栈与实现说明](./README.md) · [完整 PRD](../product/README.md) · [v3 架构与 API 契约](./docs/architecture-contract.md)

---

## 1. 产品定位与视觉原则

页边是一个面向高密度 PDF / PPTX 课程讲义精读的学习工作空间，而不是通用聊天落地页。**讲义原文始终是唯一视觉主角**；书架、页边讨论、可溯源笔记本、知识网络、闪卡复习与学术工具箱都作为原文的延展与锚点。

- **Architectural Prism + Luminous Atelier 美学宪法**：在克制的暖纸与深灰表面阶梯之上叠加 **Luminous Atelier** 状态光层，遵守一条铁律与三条全站规则：
  - **第一铁律**：**光只表达学习状态，不做装饰。**
  - **规则 A（玻璃给控件，实色给内容）**：`backdrop-filter` 字面值仅允许出现在 `app/globals.css` 令牌块中，业务组件只消费 `.pw-glass-1/2/3` 或 `var(--glass-*-filter)`；常驻面板（顶栏、侧栏、页边）、阅读纸面与全部遮罩、正文预览浮层、移动端底部抽屉/魔法条一律使用实色表面（`--paper` / `--elevated` / `--backdrop`）。
  - **规则 B（每个视口最多 1 个持续动画）**：`infinite` 动效严格受 8 项白名单约束，禁止同屏叠加多处循环脉冲或闪烁。
  - **规则 C（全站「机器在工作」唯一表达 = 2px `--lumen-cool-ink` 光轨）**：统一使用纯合成器 `translateX/translateY` 的 `@keyframes pw-light-rail`，取代边框扫光、声呐双环、波浪柱与文字 shimmer。
- **主操作色与强调色严格解耦**：实心主操作按钮统一使用炭黑/极白（`--primary-fill` + `--accent-foreground`）；钴蓝（`--accent` / `--accent-ink`）仅用于键盘焦点环、选中态、激活指示与可点击链接。
- **双语（`zh-CN` / `en`）**：默认中文，全界面支持实时中英切换（`LocaleProvider` + `lib/messages-en.ts`）；用户自建课程名、讲义文件名、引用原文与笔记正文始终保留原样，不被误译。英文模式下标题字重提升（`html:lang(en) :is(h1, h2) { font-weight: 700 }`）。

---

## 2. Design Tokens、主题与画布状态机

全局样式令牌归口于 `app/globals.css`、`app/workspace-theme.css` 与 `components/styles/tactile-motion.css`。

### 2.1 四层表面阶梯与核心色彩

| 语义角色 | CSS Token | 浅色柔和（默认 `paper`） | 深色柔和（`data-theme="dark"`） | 用途边界 |
|---|---|---|---|---|
| **Surface 0（舞台底板）** | `--desk` | `#EFEDE8` | `#0A0A0C` | PDF / PPTX 阅读台底板 |
| **Surface 1（工作区底面）** | `--surface` | `#F6F5F2` | `#0D0D0F` | 全局页面基底、左侧书架、阅读工具条、笔记索引栏 |
| **Surface 2（内容纸面）** | `--paper` | `#FCFBF9` | `#131316` | 顶栏、卡片、页边讨论面板、笔记本书写面、模态对话框 |
| **Surface 3（浮层抬升）** | `--elevated` | `#FFFFFF` | `#1B1B1F` | 弹出菜单、命令面板、分段控件激活块、抽屉浮层 |
| **轻洗/悬停层** | `--wash` / `--wash-strong` | `rgba(20,20,22,0.045)` / `0.085` | `rgba(255,255,255,0.06)` / `0.11` | 控件槽底、用户输入气泡、代码块底色 |
| **三级墨色** | `--ink` / `--ink-secondary` / `--muted` | `#141416` / `#3E3E44` / `#686872` | `#F5F5F3` / `#D4D4D8` / `#9A9AA6` | 主正文 / 次级文案 / 辅助说明 |
| **主操作按钮** | `--primary-fill` / `--accent-foreground` | `#161618` / `#FFFFFF` | `#FAFAFA` / `#09090B` | 发送、导入、提交等主 CTA |
| **交互强调色** | `--accent` / `--accent-ink` | `#1C54B2` / `#174696` | `#5C92F5` / `#82B0FF` | 焦点环（`--ring`）、选中态、激活链接 |
| **语义状态色** | `--success` / `--warning` / `--error` / `--info` | `#1F6B4E` / `#9A5B0B` / `#B82946` / `#245B94` | `#7AD4AA` / `#F2C36B` / `#F28DA6` / `#87BCF0` | 保存回执、提醒、报错与提示 |

- **纯白底色（`data-background="white"`）**：强制亮色高对比方案（`--surface/--paper/--elevated: #ffffff`，`--desk: #f5f5f7`，`--accent: #0071E3`，`--primary-fill: #18181B`）。
- **OLED 纯黑底色（`data-background="black"`）**：强制纯黑方案（`--surface/--desk: #000000`，`--paper: #0a0a0c`，`--elevated: #141417`，`--accent: #3B82F6`，`--primary-fill: #fafafa`，发丝线增强至 `#52545b`）。
- **Luminous Atelier 光 / 墨双层令牌**（先写 hex 回退再写 `oklch`，chroma 上限：光雾 ≤ `.08`，交互峰值 ≤ `.14`，禁用 hue `290–340°`）：
  - **lumen 只用于学习状态**（系统状态如积分、同步、网络、保存失败、测速分档一律使用扁平 `--success / --warning / --error / --ink-secondary` 语义色或 `moon`）。
  - **光层 `--lumen-*`** 仅用于 bloom、光雾、外扩光环与背景填充；**墨层 `--lumen-*-ink`** 用于环弧描边、状态点、星图符号与 2px 光轨，所有底色下非文本对比度 ≥ 3:1（环内文字统一使用 `--ink` / `--ink-secondary`，≥ 4.5:1）。

| 令牌 | 浅色（`paper` / `white`） | 深色（`dark` / `black`） | 语义归属 |
|---|---|---|---|
| `--lumen-warm` / `--lumen-warm-ink` | `#E4B572` `oklch(.80 .10 75)` / `#B47825` `oklch(.62 .12 70)` | `#D9AF75` `oklch(.78 .09 75)` / 同光层 | `needs_repair`（待修补卡点） |
| `--lumen-cool` / `--lumen-cool-ink` | `#5685D4` `oklch(.62 .13 260)` / `#3E6FC2` `oklch(.55 .14 260)` | `#7CA5E9` `oklch(.72 .11 260)` / 同光层 | `due_retain` / `cold_start_probe` / 专注 / AI 光轨 |
| `--lumen-aurora` / `--lumen-aurora-ink` | `#71BD9D` `oklch(.74 .09 165)` / `#2C8766` `oklch(.56 .10 165)` | `#8CCFB1` `oklch(.80 .08 165)` / 同光层 | `mastery_jump`（真实跃迁）/ `all_caught_up`（收官） |
| `--lumen-moon` / `--lumen-moon-ink` | `#C7D2DE` `oklch(.86 .02 250)` / `#7D8792` `oklch(.62 .02 250)` | `#C7D2DE` `oklch(.86 .02 250)` / `#B4BFCA` `oklch(.80 .02 250)` | 加载 / 中性 / 专注 `drift` 与 `paused` |

- **三档玻璃令牌**（仅限控件型浮层，不支持 `backdrop-filter` 时统一回退实色 `--elevated`）：
  - `glass-1`（`.pw-glass-1`）：`--paper` 72% + `blur(12px) saturate(130%)` — 静默存笔记 Toast（桌面端）、tooltip、芯片；
  - `glass-2`（`.pw-glass-2`）：`--paper` 80% + `blur(16px) saturate(140%)` + 顶部内高光 — 划词魔法条（桌面端）、笔记本选区浮泡、伴学/模型胶囊浮层、心流回流胶囊、专注 Popover / Orb；
  - `glass-3`（`.pw-glass-3`）：`--elevated` 86% + `blur(24px) saturate(150%)` + `--shadow-3` — `⌘K`、`ContextDrawer` 外壳、外观/设置对话框外壳。
- **比例尺与时长令牌**：严格角色字号阶梯 `--text-meta: 12px`（可读下限）/ `--text-control: 13px` / `--text-base: 14px` / `--text-body: 15px` / `--text-reading: 16px` / `--text-section: 18px` / `--text-page: 22px` / `--text-display: 28px`；固定像素间距序列 `4 / 8 / 12 / 16 / 24 / 32 / 48px`（`--space-1` 至 `--space-12`）；分级圆角 `--radius-micro: 4px` / `--radius-xs: 6px` / `--radius-control: 8px` / `--radius-card: 12px` / `--radius-dialog: 16px` / `--radius-pill: 999px`（严禁普通按钮滥用胶囊形）；动效时长 `--dur-instant: 65ms` / `--dur-fast: 160ms` / `--dur-base: 240ms` / `--dur-slow: 420ms` / `--dur-ceremony: 900ms`。

### 2.2 外观偏好与主题×画布协调规则

外观模型与弹窗实现于 `lib/appearance.ts`、`components/ThemeProvider.tsx` 与 `components/AppearanceDialog.tsx`：

- **单一统一视觉体系**：已废弃历史多品牌预设（`data-style` / `data-surface` / `design-style`）；解析旧 Cookie 时静默忽略废弃字段并安全回退至默认外观（`background: 'paper'`, `motion: 'on'`）。
- **偏好弹窗结构**：包含「AI 整理笔记」（开关 + 智能路由 / 手动指定模型）、「外观主题」（`system` / `light` / `dark`）、「画布底色」（`paper` 柔和 / `white` 纯白 / `black` OLED 纯黑）、「界面语言」切换，以及折叠在 `<details>` 内的「飘叶彩蛋」开关。
- **四种底色视觉矩阵**：

| 底色 | 光雾层 | 状态光 | 玻璃 | 结界边缘光晕 | 星图星云 |
|---|---|---|---|---|---|
| `paper` | warm+cool 双色，透明度 ≤ `.22`，静态（入场一次） | 100% | `glass-1/2/3` | `.desk` 底板 warm 9% | 静态径向 |
| `dark` | cool 为主，透明度 ≤ `.14`，静态 | 100% | `glass-1/2/3` | `.desk` 底板 cool 13% | 静态径向 |
| `white` | 不铺 | 光层透明度 ×0.7，墨层不变 | `--shadow-2` + 加深发丝线 | 无 | 无 |
| `black` (OLED) | 不铺 | bloom 透明度 `.16`（`box-shadow`） | **实色** `#141417` + `#52545b` 发丝线 + 顶部内高光 | 无 | 无 |
- **主题与底色互斥协调**（`reconcileThemeChange` / `reconcileAppearanceChange`）：
  - 选择 `white` 底色时自动切换为 `light` 主题；选择 `black` 底色时自动切换为 `dark` 主题；
  - 主动切换为 `dark`（原为 `white`）、`light`（原为 `black`）或 `system`（原为 `white` / `black`）时，底色自动回退为 `paper`，确保主题与画布状态永不冲突。

### 2.3 神圣文档与公式可读性保障（纸面红线）

- **讲义原页保护**：`.workspace .reader-page` 默认保持不透明纯白纸面（`background: #ffffff; color: #111111; opacity: 1` + `--shadow-sheet`），光晕仅绘制在纸面下方的 `.desk` 底板层；禁止在 `.reader-page` 及其上方使用任何玻璃或装饰性滤镜。
- **可选护眼与深色反色纸面**：阅读器通过 `.document-reader[data-paper="soft|inverted"]` 对渲染后的 canvas 应用滤镜（`soft`: `brightness(.78)`，`inverted`: `invert(.88) hue-rotate(180deg) contrast(.95)`），底层 canvas 像素不被篡改，确保框选与截图保持原色。
- **高亮混合模式与纸面滤镜精确白名单**：日常 UI 仅暴露 2 档低负担高亮（`amber` 重点高亮 / `coral` 疑问标记，一键即标，避免五类心智负担）；数据与渲染层完整向后兼容历史 5 色（amber / coral / sage / sky / lavender）与 `style_json`（永不发光）；常规纸面使用 `.reader-hl-rect { mix-blend-mode: multiply }`，反色纸面使用 `.document-reader[data-paper="inverted"] .reader-hl-rect { mix-blend-mode: screen }`（下划线/波浪线/删除线重置为 `normal`）。除上述两条与 `.document-reader[data-paper] :is(.reader-pdf, .reader-thumb-preview) > canvas { filter }` 外，`.reader-page` 及其子孙禁止出现任何 `filter` / `backdrop-filter` / `mix-blend-mode`。
- **公式与代码**：正文与笔记使用 KaTeX（`markdown-it` + `@mdit/plugin-katex` + `DOMPurify`），学术工具箱及复杂 LaTeX 预览由 `lib/formula-render.ts` 调度浏览器端 MathJax ES5（`/mathjax/tex-svg.js`）；代码块保持实色背景与清晰边框。

---

## 3. 排版、动效与无障碍规范

- **字体栈**（`app/globals.css`、`app/layout.tsx`、`app/absolutely-fonts.css`）：
  - 无衬线界面体 `--type-sans`：`Inter`（预加载可变字体 `InterVariable.woff2`）+ 系统 CJK 黑体回退；
  - 衬线体 `--type-song`：`Noto Serif SC Variable` + `Source Serif 4` + 系统宋体；
  - 霞鹜文楷 `--type-kai`：按 UI 子集 → 常用字 → 扩展字顺序加载（`Pagewise WenKai` → `WenKai Common` → `WenKai Extended` → 系统楷体），确保本地字形始终排在系统字体之前；
  - Google Sans `--type-google`：`Google Sans Variable`（经 `@fontsource-variable/google-sans/index.css` 加载）+ `--type-sans` 中文回退；
  - 等宽代码 `--font-code`：`JetBrains Mono` + `ui-monospace`。
  - 全局启用 `font-variant-numeric: tabular-nums lining-nums` 保证页码、时间、积分与倒计时不抖动。字体切换仅在笔记本编辑器（`NotebookEditor.tsx`）内提供（界面字体 / Google Sans / 系统黑体 / 霞鹜文楷 / 宋体 / 等宽字体）。
- **触感物理动效、反馈分级与持续动画上限**：
  - `lib/motion-tokens.ts` 定义 `SPRING_TACTILE` / `SPRING_SNAPPY` / `SPRING_DRAWER` / `SPRING_SPOTLIGHT` / `SPRING_CHECKMARK` / `SPRING_GENTLE`，搭配 `components/styles/tactile-motion.css` 统一控制悬浮微抬（`-1px`）与按压反馈（`scale(0.97)`）。引用跳转定位框复用 2.2s `pw-jump-spotlight`（仅 `--lumen-cool-ink` 描边、无铺底、无二次闪烁）。主题与底色切换通过 `runViewTransition` 平滑过渡。
  - **反馈分级**：
    - `L0 按压`（65–160ms）：弹簧回弹、滑块头部光晕、拖放区上浮；
    - `L1 确认`（240ms）：对勾、描边亮起、Toast `✦` 旋入、笔记 Tab 计数弹跳；「还没稳 / 没记住」使用 1px warm 中性描边（不抖动、不用红色，`pw-shake` 仅保留给系统错误）；
    - `L2 里程碑`（600–900ms，每 60s 最多 1 次，需真实 `TopicMasteryDelta ≥ 5` 或晋级）：首页/心流舞台粒子飞入 Ring，阅读态仅放 aurora 外扩光环、粒子不飞越纸面；
    - `L3 仪式`（≤1200ms 并行，每天 1 次）：Ring 闭合且日报卡 300ms 入场立即可读；L2/L3 全程 `pointer-events: none`、可打断、不抢焦点并通过 `aria-live="polite"` 播报。
  - **各视图持续动画计数（规则 B）与 `infinite` 白名单**：首页 1（Lumen Ring 呼吸，0 文档/`all_caught_up`/专注开启时静态）、阅读页 0（等待时仅 2px 光轨，专注开启时为 Orb）、心流舞台 1（36px Ring）、星图 1（仅 Top-1 信标）、落地页 1（错相光雾漂移）。全仓 `infinite` 白名单锁死 8 条：`lumen-breathe`、`pw-light-rail`、`landing-haze-drift`、`ng-beacon`、`focus-orb-breathe`、`pw-spin`、`auth-spin`、`pw-leaf-breeze`（飘叶彩蛋，仅在 `data-background-motion="on"` 下启用；不再作为首页默认氛围，开关收拢至外观设置 `<details>`）。
  - **氛围收敛与 `prefers-reduced-motion` 静态等价**：进入阅读工作区 `.desk`、启用 `white`/`black` 底色、关闭动效开关或系统开启 `prefers-reduced-motion: reduce` 时，所有非必要运动切换为信息完整的静态等价形态——Ring 呼吸固定透明度 `0.8`、光雾/星云转为静态渐变、AI 等待光轨变为静态 2px `--lumen-cool-ink` 竖线 + 文字、苏醒/L2/L3 与段落揭示直接落终态、卡片光泽转为静态 1px 描边、闪卡翻面改为 120ms 透明度切换、顶栏收起保留操作反馈并将过渡时长归零。
- **无障碍基线**：
  - 全站可见焦点环（`2px solid var(--ring); outline-offset: 2px`），主滚动容器预留 `scroll-padding-top: 64px; scroll-padding-bottom: 72px`（WCAG 2.2 AA Focus Not Obscured）；
  - 认证页与核心控件支持 `@media (forced-colors: active)`；窄屏下工具按钮与下拉框最小触控热区提升至 `36px–44px`；全部核心流支持键盘操作与快捷键速查表（`?`）。

---

## 4. 页面壳层与响应式断点

- **根路由分发（`app/page.tsx`）**：
  - 未登录访问 `/` 展示公开官网落地页（`LandingPage.tsx`）；若携带阅读深链参数（`document` / `discussion` / `thread` / `page` / `highlight`），立即重定向至 `/login?return_to=...#reader` 并在登录后还原现场。
  - 已登录用户进入主工作区（`Workspace.tsx`），顶栏高度默认 `--masthead-h: 48px`。
- **学习首页（`StudyHome.tsx`）**：
  - 左侧课程项目导航栏（统一 6 类高校课程分类），主区置顶「今日待复习」到期闪卡条，其下提供「资料 / 复习」分段视图，优先呈现继续阅读与最近打开讲义；
  - 全局搜索与快捷跳转统一由 `⌘K / Ctrl+K` 命令面板（`CommandPalette.tsx`）承接，覆盖课程、讲义、历史问答、笔记、常用动作及阅读态直接跳页（如 `p12` / `第12页`），每次打开清空上次输入并聚焦搜索框。
- **阅读工作区（`.workspace .desk`）**：
  - **桌面宽屏（`>= 1170px`）**：可选左侧书架 + 居中讲义舞台（`--page-floor: 600px`）+ 可拖拽调整宽度的右侧页边面板（`--panel-default: 360px`，`DeskDivider`）。
  - **中屏（`<= 1169px`）**：左侧书架折叠为固定浮层抽屉（`width: min(320px, 84vw)`）。
  - **窄屏与移动端（`<= 959px` / `<= 767px`）**：讲义占满全宽；书架在 `<= 767px` 下转为底部圆角抽屉（`max-height: min(74dvh, 620px)`）；页边讨论转为覆盖面板并在顶栏显式提供「返回讲义」控件。
  - **沉浸专注模式（`.workspace.is-immersive-focus`）**：将 `--masthead-h` 置为 `0px`，隐藏顶栏与左侧书架，仅保留讲义阅读、页边与悬浮专注胶囊（`FocusModeCapsule.tsx`）。

---

## 5. 核心子系统交互契约

### 5.1 全链路统一 Deep Link 协议
- 站内引用、笔记来源标签、知识网络节点、FSRS 闪卡、每日学习日报以及 Obsidian / Notion 导出文件统一采用规范深链：
  `/?document=<docId>&page=<page>[&thread=<threadId>][&highlight=<highlightId>]#reader`
- 打开深链后自动定位至目标讲义页、高亮选区并展开对应页边讨论；用户主动翻页后自动清理陈旧 `highlight` 参数，防止页面刷新劫持当前阅读位置。

### 5.2 讲义管理与内置示例
- 上传讲义必须指定课程项目与 `.pdf` / `.pptx` 文件（单文件上限 50 MB），展示实时上传进度；删除文档或项目前必须弹窗确认其真实级联影响（删除项目时若含资料需选择迁入目标项目）。
- 内置示例讲义（`采样与混叠.pdf`）在首次提问、高亮或关联笔记落盘前，经正常 `/api/study/docs` 接口完成持久化，后续引用与来源自动改写为真实 `docId`。

### 5.3 原文批注、页边讨论与上下文策略
- **几何对齐与悬浮操作**：五色高亮层（`HighlightOverlay.tsx`）与图表/公式矩形框选使用归一化页面逻辑坐标，在任意缩放下像素对齐；选区悬浮工具栏（推导公式、解读图表、出题、验算公式、高亮、存笔记）自动避让视口边界。
- **独立讨论与并发隔离**：每个选区生成独立本地草稿，首次提问经服务端持久化；请求中状态（`pending`）与错误信息严格按 `discussion ID` 索引，切换选区或翻页绝不中断或覆盖其他回复；API 错误停留在对应讨论或弹窗内可见。
- **整份讲义上下文与编辑重发**：提问默认附带缓存的整份讲义概览并聚焦当前页，支持显式跨页引用（`第 2 到 4 页`、`page 5`）及发送前越界/超限提示；支持历史消息原地编辑重发与重新生成（`replaceFromIndex`）。
- **真实课程记忆**：课程记忆（`ProjectMemory.tsx`）仅展示真实已回答讨论与真实响应页码引用，严禁虚构示例。
- **无模型零阻塞降级**：未配置个人 API 密钥或站点额度不足时，讲义阅读、五色高亮、手动摘录与保存笔记仍可即时落盘，不触发 503 阻塞学习主流程。

### 5.4 可溯源笔记本与知识网络图谱
- **多视图与排版**：`Notebook.tsx` 在全屏支持 `document` / `graph` / `split` 三视图切换，在阅读页边以紧凑模式切换笔记；`NotebookEditor.tsx` 支持 Markdown 源码编辑、KaTeX 公式渲染预览、`[[wikilink]]` 跳转与 AI 整理笔记（可开关，提供 4 种整理风格及智能/手动模型路由）。
- **草稿、编号与冲突保护**：每条笔记维护独立未保存草稿与服务端 `revision` 乐观锁，保存成功后展示服务端确认状态；远端已更新或追加时标为 `conflict` 并提示导出/合并，永不静默覆盖本地编辑。笔记编号为账号内唯一可编辑正整数（`1–999999999`）。
- **多来源演化与迁移**：一条笔记可关联多个项目/文档/讨论来源；项目移动或重命名同步更新来源元数据；删除源文档或讨论时保留笔记本体及其来源描述。历史单笔记迁移记录固定命名为「原学习笔记」。
- **知识网络（`NoteGraphView.tsx`）**：提供聚类、力导向、径向、清单四种视图，支持手动建边与 AI 发现关联，选中节点可预览并一键直达原页。

### 5.5 记忆复习、专注计时与每日日报
- **艾宾豪斯 × FSRS 闪卡（`FlashcardSession.tsx`）**：融合 1/2/4/7/15/30 天遗忘里程碑与 FSRS 动力学模型，支持 `Space` 翻面与 `1 忘记 / 2 吃力 / 3 良好 / 4 轻松` 四档评分；评「忘记」时可直接将错因写入课程 Skill 并跳回原页订正。
- **防挂机沉浸专注（`FocusModeCapsule.tsx`）**：支持番茄钟（含番茄图标动效）与正计时；依据翻页、划词、存笔记、闪卡翻面等真实交互心跳累计有效时长，超时无操作自动切入 `paused_afk` 并剥离挂机时间。
- **每日学习日报（`DailyDigestModal.tsx`）**：汇总当日阅读页数、防挂机有效专注分钟、新增笔记与明日待复习清单，附全量原页深链，支持本地导出 `.eml` 与 Gmail / Resend 定时投递。

### 5.6 学科智能、学术工具箱与外部同步
- **双层定长解耦**：
  - 课程级 `CourseSkillPanel.tsx`（`course_skill_bindings`）：按课件内容自动匹配学科辅导策略，错因规则树硬上限 `<= 420 tokens`，支持导出 `SKILL.md` / `.json`；
  - 账号级 `LearnerProfilePanel.tsx`（`learner_profiles`）：跨课程追踪推导严谨度、直觉举例、启发式反问与笔记风格，覆写式蒸馏硬上限 `<= 480 tokens`。
- **学术与文档工具箱（`AcademicMcpPanel.tsx`、`components/tools/`）**：原地公式数值抽样验算（输出可视化反例卡片，并显式提示矩阵乘法非交换律边界）、公式 OCR（PNG + TeX）、PDF 去水印净化与自托管 Cloud XeLaTeX 讲义重建、智能组卷（`SmartExamTool.tsx`），以及 Obsidian 本地目录 / Notion 双向增量同步（保留双向原页深链）。

### 5.7 双轨模型网关、E2EE 安全与计费透明
- **双轨模型来源（`PersonalApi.tsx`、`ComposerModelPicker.tsx`）**：提供开箱即用的站点默认模型，同时支持接入 111+ 云端模型/平台预设及 OAuth/Device/PKCE 认证，支持 4 协议互转、请求整流、流式 TTFT 测速与熔断故障转移；服务端显式拦截本机回环与内网保留地址（SSRF 防护，无本地回环网关入口）。
- **浏览器端真 E2EE 云同步（`lib/e2ee-vault.ts`）**：个人 API 配置在浏览器端经 WebCrypto `PBKDF2-SHA256`（默认 310,000 次迭代）+ `AES-256-GCM` 本地加密后再上传至 `user_e2ee_vaults`，服务端仅存密文 Blob、IV、Salt 与乐观锁 `revision`，零明文落库或入日志。
- **费用与积分透明**：输入框附近明确展示当前模型来源与积分消耗；账户抽屉（`StudyAccount.tsx`）提供逐笔积分流水，管理员后台位于 `/admin/credits`。

---

## 6. 认证页与安全契约

认证页样式令牌归口于 `app/login/login.module.css`（登录/注册/重置页共享），并与验证码邮件模板（`server/email-login.ts`）保持同一暖纸/炭黑/钴蓝视觉体系。

### 6.1 版式、品牌与视觉令牌
- **构图与品牌**：桌面端为非对称双栏（`0.94fr / 1.06fr`）——左侧 `atelierPane` 展示建筑光影中庭静图（`/art/login-atrium.webp`）与遵守 `prefers-reduced-motion` 的循环视频（`/art/login-atrium-loop.mp4`），叠加落叶/书脊标志 `PagewiseLogo`；右侧 `authColumn` 呈现无边框卡片化表单（`max-width: 400px`）与轻度 `AmbientDustCanvas`。窄屏（`<= 960px`）折叠为顶部 156px 氛围横幅 + 单列自然滚动表单。
- **色彩映射**：
  - Light：`--surface: #f4f2ed`、`--paper: #fcfbf9`、`--elevated: #ffffff`、`--ink: #141416`、`--ink-secondary: #52525b`、主按钮 `--primary-fill: #161618`、焦点/链接 `--auth-focus: #1c54b2` / `--auth-link: #174696`、`--auth-error: #a41d32`、`--auth-success: #146348`；
  - Dark：`--surface: #0b0b0d`、`--paper: #111114`、`--elevated: #1c1c20`、`--ink: #f5f5f3`、`--ink-secondary: #a8a8b2`、主按钮 `--primary-fill: #fafafa`、焦点/链接 `--auth-focus: #5c92f5` / `--auth-link: #82b0ff`、`--auth-error: #ff9aa9`、`--auth-success: #87dcb7`。
- **控件尺寸**：输入框 `height: 43px`、次按钮 `min-height: 43px`、主按钮 `min-height: 44px`，统一 `border-radius: 10px`；小屏（`<= 560px`）输入框字号提升至 `16px` 避免移动端自动缩放。

### 6.2 认证流程与安全不变量
- **登录与关联方式**：
  - 邮箱密码登录、注册与找回（`EmailPasswordForm.tsx`，消费共享 `Input` / `Button` 原语）；
  - 6 位邮箱验证码登录与已登录态关联（`EmailLoginForm.tsx`）；
  - **Google、GitHub、Microsoft、LINUX DO、X** 五家 OAuth 2.0 PKCE / OIDC 登录与账号关联（`LoginScreen.tsx`）；
  - 非生产本地预览（`localhost` / `127.0.0.1`）提供折叠 `<DevLogin>`（`/api/auth/dev-login`，生产环境恒返 404）并自动注入官方 Turnstile 测试 sitekey（`1x00000000000000000000AA`）。
- **表单与密码安全**：
  - 注册校验昵称 2–30 字符、有效邮箱、密码 8–128 字符及 6 位数字验证码；密码重置允许历史仅使用邮箱验证码的账号设置首个密码；
  - 全部认证字段适配密码管理器（`autocomplete`），提交密钥绝不写入应用日志；服务端采用 `scrypt (N=32768, r=8, p=3)` 独立加盐存储，并按邮箱与 IP 原子限流；
  - 表单报错保留用户已填内容、给出明确修正文案并将焦点移至出错字段或人机验证区（`[data-human-verification]`）。
- **人机校验、验证码与会话生命周期**：
  - `HumanVerification.tsx` 直接渲染 Cloudflare Turnstile 显式小组件（`execution: 'render', appearance: 'always'`），无滑块交互；登录与首次请求验证码均在服务端校验 Turnstile token、配置的真实 `hostname` 与精确 `action`；
  - 验证码强绑定用途（`purpose`）与当前浏览器（`__Host-pagewise_email` Cookie），10 分钟过期且最多尝试 5 次；
  - 注册与重置支持携带 `request_id` 的幂等重试（已消费挑战在有效期内保留操作摘要与浏览器证明）；修改密码后立即吊销该账号全部既有会话（`site_sessions`）。

---

## 7. 自动化验证与验收门禁

项目采用端到端真实数据与真实存储路径，不允许用占位假数据替代运行态；设计系统与交互契约通过以下持续门禁校验：

- **单元测试（`npm test`）**：基于 `node:test` + 内存 `node:sqlite` 完整验证 18 份迁移（`0000`–`0017`）与核心契约，包括外观与主题状态机（`appearance-backgrounds.test.mjs`）、字体栈与本地字形顺序（`font-stack.test.mjs`）、触感与氛围动效（`tactile-motion.test.mjs`、`motion-atmosphere.test.mjs`）、**Luminous Atelier 视觉守护（`v5-visual-guards.test.mjs`：`backdrop-filter` 令牌化、`.reader-page` 纸面滤镜白名单、`infinite` 动效 8 项白名单、描边仅用 `--lumen-*-ink`、专注防挂机遥测类名契约、`--masthead-h` 单源归口）**、工作区并发讨论/上下文规划/Deep Link（`workspace-*.test.mjs`）、笔记本与知识网络（`study-notes.test.mjs`、`note-graph*.test.mjs`）、艾宾豪斯×FSRS/防挂机专注/日报（`fsrs-ebbinghaus.test.mjs`、`focus-anti-afk.test.mjs`、`daily-digest-gmail.test.mjs`）、学术工具箱与同步（`academic-mcp.test.mjs`、`study-tools.test.mjs`、`external-sync-mcp.test.mjs`）、多协议网关与 E2EE（`gateway-protocol-rectifier.test.mjs`、`e2ee-vault.test.mjs`）、认证与密码安全（`password-login.test.mjs`、`oidc.test.mjs`）以及中英双语零泄漏（`locale.test.mjs`）。
- **静态检查与构建（`npm run lint` & `npm run build`）**：确保 TypeScript、ESLint、CSS 与 Cloudflare Worker + vinext 生产构建零报错。
- **三端浏览器实机验收（Desktop 1440×900 + Tablet 768×1024 + Mobile 390×844）**：每次 UI 交付前必须实际打开浏览器对电脑、平板与手机三端逐张截图审片并程序化校验按钮零重叠、零水平溢出、圆角与间距统一、字号层级清晰、装饰克制与产品辨识度。
