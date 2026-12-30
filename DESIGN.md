# DESIGN.md — Pagewise（页边）视觉系统与去 AI 味设计宪法

> 本文件遵循 Google 开放 `DESIGN.md` 规范，沉淀自 [docs/DESIGN_RESOURCES.md](docs/DESIGN_RESOURCES.md) 收录的 40+ 一线设计资源与实时抓取的真实产品标杆。**它是 Pagewise 全部页面、工作台、弹窗与未来扩展的唯一视觉事实源（Single Source of Truth）。**

---

## 0. 每次开启新页面或界面重构前的强制工作流

以后每当要求制作网页、App、落地页或可视化工作台时，必须严格遵守以下五步：

1. **定位与 3 个真实参考**：先依据产品定位与目标用户，从 [docs/DESIGN_RESOURCES.md](docs/DESIGN_RESOURCES.md) 或真实上线产品中挑选 **3 个高审美真实参考**，明确借鉴维度与舍弃维度。
2. **差异化设计方案先行**：写明配色、字体尺度、留白比例、栅格骨架、圆角层级与有意义动效路线，再动手写代码。
3. **反 AI 模板铁律（Zero AI Slop）**：
   - 禁止无意义的彩虹/极光渐变卡片底色与发光霓虹描边。
   - 禁止过度圆角与“胶囊汤（Pill Soup）”——静态元数据用纯排版与 `·` 分隔，绝不把每个小标签都包进圆角药丸里。
   - 禁止 2×3 千篇一律的“小图标 + 标题 + 一句话”空洞功能卡——每个核心能力块必须展示真实可理解的微型界面标本或交互视图。
   - 禁止纯装饰性漂浮彩点、无目的悬停弹跳与满屏卡片套卡片（单容器内嵌套边框盒子不得超过 1 层）。
   - 禁止用通用 AI 概念插图凑版面；用真实讲义页、公式推导、波形与可溯源批注说话。
4. **三端实测与主动修疵**：完工后必须在真实浏览器检查 **电脑端（1440×900，浅色 + 深色）**、**平板端（768×1024）** 与 **手机端（390×844）** 渲染效果，逐张审片并程序化校验按钮零重叠、圆角阶梯、间距留白、对齐基准、字号重点、装饰克制、信息密度、色彩对比度与产品辨识度；发现任何问题立即修复并重新截图复验，严禁只看代码就宣告完成。
5. **费用与权限边界**：凡涉及付费素材、新增第三方 npm 依赖或新增系统权限，必须先征求用户同意；优先以现有技术栈原生实现。

---

## 1. Pagewise 产品定位与 3 个真实标杆对标

**产品定位**：面向大学生、考研与理工科深度学习者的「全接管沉浸式学习阅读器」——在 PDF/PPTX 原文旁直接追问，系统静默接管遗忘排期与跨页知识星图，把学生的认知负担压到最低。

| 真实标杆 | 实测网址 | 精准借鉴的审美基因 | 差异化取舍（Pagewise 独有定位） |
|---|---|---|---|
| **Linear** | https://linear.app | 瑞士精密网格、1px 发丝线结构、高克制中性色阶（单主色只给焦点与激活态）、键盘优先触感、用真实产品切片代替空洞图标盒。 | 保留精密秩序，但不用冰冷纯黑科技风；以温润美术馆纸色（`#FCFBF9` / `#F6F5F2`）与柔和石膏底托起长时间学术阅读。 |
| **Readwise Reader** | https://readwise.io/read | 纸张优先的温和静谧感、低压力每日复测（Daily Review）与清晰原文溯源，工具条退居幕后让内容成为绝对主角。 | 强化理科图表/公式框选与双栏并排页边推导，并把复习入口做成零术语的 3 分钟 / 10 分钟心流舞台。 |
| **Heptabase** | https://heptabase.com | 面向深度理解者的空间知识组织；在落地页能力区直接嵌入真实的微型卡片、双向链接与知识节点标本。 | 不以无限白板替代线性的讲义精读，而是“左讲义原文 + 右页边追问 + 底部自动沉淀星图”的闭环工作台。 |

**差异化视觉主题：Editorial Swiss Atelier（建筑编辑部微光系统）**
- 像一本被精密装帧的瑞士建筑期刊，搭上一张零干扰的精密工作台。
- **信息靠字号差、字重差、1px 发丝线与慷慨留白建立层级**，而非靠阴影、厚边框或渐变背景堆砌。

---

## 2. 色彩与明暗表面阶梯（Surface & Color Tokens）

严格维护 4 级明度表面阶梯：`--desk < --surface < --paper < --elevated`，并同时兼容 4 种外观模式（浅色石膏、深色墨石、纯白纸张、纯黑 OLED）。

| 语义角色 | 浅色石膏（Default） | 深色墨石（Dark） | 使用铁律 |
|---|---|---|---|
| `--desk`（阅读台底） | `#EFEDE8` | `#0A0A0C` | 仅作 PDF/PPTX 纸张外围托底 |
| `--surface`（页面画布） | `#F6F5F2` | `#0D0D0F` | 主应用背景、侧边书架背景 |
| `--paper`（纸面/面板） | `#FCFBF9` | `#131316` | 页边栏、导航栏、核心卡片平面 |
| `--elevated`（浮起控件） | `#FFFFFF` | `#1B1B1F` | 输入框、弹出菜单、选中分段块 |
| `--ink`（主墨色） | `#141416` | `#F5F5F3` | 正文、主标题（对比度 ≥ 12:1） |
| `--ink-secondary` | `#3E3E44` | `#D4D4D8` | 次要文案、静息图标 |
| `--muted`（辅助说明） | `#686872` | `#9A9AA6` | 元数据、时间戳（须满足 WCAG AA ≥ 4.5:1，禁止用 `--faint` 写可读信息） |
| `--line`（发丝线） | `rgba(20,20,22,0.085)` | `rgba(255,255,255,0.085)` | 区块分隔线、表格横线 |
| `--line-strong` | `rgba(20,20,22,0.145)` | `rgba(255,255,255,0.155)` | 交互控件描边、卡片主边界 |
| `--accent`（光学钴蓝） | `#1C54B2` | `#5C92F5` | **严格仅限焦点环、选中态、激活链接与溯源锚点**；禁止大面积铺色或给静息导航图标染色 |
| `--primary-fill`（主行动） | `#161618` | `#FAFAFA` | 高对比度黑白反转主按钮；绝不硬编码色值覆盖主题继承 |

**四象限微光色（仅用于语义信号与星图连线，描边/边框必须用 `*-ink` 变体）**：
- `--lumen-cool-ink`（AI 思考轨 / 概念链接）
- `--lumen-warm-ink`（今日待修薄弱点 / 先修卡点）
- `--lumen-aurora-ink`（已稳固 / 完成态）
- `--lumen-moon-ink`（离线 / 中性静默态）

---

## 3. 排版、字重与留白节律（Typography & Spacing）

- **字族分工**：
  - 全站默认界面、主标题与学术正文：`--font-sans` / `--font-display` / `--font-serif` 统一默认使用思源宋体（`Noto Serif SC Variable` + `Source Han Serif SC` + `Source Serif 4`）
  - 可选无衬线切换（笔记排版选项）：`--type-sans`（Inter + PingFang SC / Noto Sans CJK SC）
  - 页码索引、公式变量、快捷键、计数：`--font-code`（JetBrains Mono）+ `font-variant-numeric: tabular-nums lining-nums`
- **中文字重铁律（Integer Weights Only）**：
  - **严格仅允许整数标准字重 `400 / 500 / 600 / 700`**。禁止 `450 / 550 / 620 / 640 / 650` 等小数/非标字重，防止 PingFang SC / 微软雅黑出现相邻按钮字重跳变。
- **字号层级尺度（严格收束，可读信息不低于 `12px`，禁止零散 `.5px` 碎字号）**：
  - 落地页 Hero H1：`clamp(42px, 5.2vw, 66px)`，行高 `1.04`，字距 `-0.04em`，`font-weight: 700`
  - 落地页 Section H2：`clamp(28px, 3.2vw, 42px)`，行高 `1.12`，字距 `-0.03em`
  - 大号状态/展示标题（`--text-display`）：`28px`
  - 工作台页面标题 / 笔记本标题（`--text-page`）：`22px`，`font-weight: 600`
  - 区块 / 卡片标题（`--text-section`）：`18px`，`font-weight: 600`
  - 沉浸阅读正文（`--text-reading`）：`16px`，行高 `1.75`
  - 工作区正文 / 笔记与问答（`--text-body`）：`15px`，行高 `1.65`
  - 常规列表与输入控件（`--text-base`）：`14px`，行高 `1.5`
  - 紧凑工具栏、导航、菜单项（`--text-control`）：`13px`，行高 `1.4`
  - 索引编号、页码与辅助说明（`--text-meta`）：`12px`（可读下限），`tabular-nums`，`--muted`
- **栅格与固定像素留白序列**：
  - 优先使用 `4 / 8 / 12 / 16 / 24 / 32 / 48px` 间距序列，组内间距小于组间间距，文字不贴边、避免无意义大块留白。
  - 落地页内容容器 `max-width: 1160px`，区块间距 `clamp(72px, 8vw, 112px)`，非对称 12 列 Bento 栅格，发丝线对齐。
  - 工作台顶部单一水平基线：导航栏 `--masthead-h: 48px`（唯一定义于 `workspace-nav.css`），阅读工具栏与页边栏顶栏严格对齐 **`44px`**，消除任何阶梯错位或按钮重叠。
- **极简高亮原则**：日常阅读只提供 2 档低负担标记（`重点高亮` amber / `疑问标记` coral），一键即标；数据层完整兼容历史 5 色与自定义样式记录。

---

## 4. 圆角、描边与海拔纪律（Geometry & Elevation）

彻底终结 27 种混乱圆角与多层边框叠加，统一为 **4 级几何阶梯**：

| 层级 | Token / 数值 | 适用对象 |
|---|---|---|
| Micro | `4px` | 快捷键 `kbd`、微型页码角标、小型缩略纸片 |
| Control | `6px` – `8px` (`--radius-xs` / `--radius-control`) | 按钮、输入框、分段切换器、下拉菜单项、导航点击区（替代冗余胶囊按钮） |
| Surface | `10px` – `12px` (`--radius-card`) | Bento 卡片、心流卡、今日概览容器、内联提示块 |
| Window | `14px` – `18px` (`--radius-hero`) | 弹窗 Dialog、悬浮演示窗口、移动端抽屉顶角 |
| Circle/Dot | `999px` / `50%` | 头像、6px 状态圆点、极少数开关轨道 |

**单边框所有权原则**：
- 同一元素不得同时叠加 `border: 1px solid` 与包含 `0 0 0 1px` 的 `--shadow-1`。
- 内联静态列表/工作台卡片默认 **零外部投影**，仅靠 `1px solid var(--line)` 与明度差区分；外部投影（`--shadow-2` / `--shadow-3`）严格保留给悬浮弹窗、命令面板、下拉浮层与首屏 3D 展示窗。

---

## 5. 有目的动效准则（Purposeful Motion，拒绝装饰噪音）

参考 **Motion Primitives / SmoothUI / Kinetics / MicroKit**：动效必须解释**空间因果、状态归属或阅读节奏**，绝不做无意义的视觉杂耍。

- **标准物理曲线**：
  - 常规状态与入场：`--ease-out: cubic-bezier(0.22, 1, 0.36, 1)`
  - 快速退场：`--ease-exit: cubic-bezier(0.4, 0, 1, 1)`，时长 **`110ms–140ms`**（严禁在 `AnimatePresence mode="wait"` 的 `exit` 态继承长尾弹簧，避免切换空白卡顿！）
  - 共享切换：`SpringPill` 使用 `SPRING_SNAPPY` (`stiffness: 460, damping: 36, mass: 0.7`)
- **克制清单**：
  - **保留**：滚动进度发丝线、`SpringPill` 共享滑块、落地页/登录页校准 3D 视差展示窗（±8°–12° 温和倾角 + 镜面微光）、滚动分段错峰入场、心流卡 3D 翻面与主按钮微浮扫光、零刷新模式切换。
  - **剔除**：阅读栏工具按钮的悬停弹跳阴影、列表项满屏 `PointerSpotlight`、彩色漂浮波点粒子背景、固定坐标乱飞的礼花火花。
  - **无障碍硬约束**：`prefers-reduced-motion: reduce` 下全部位移与持续动画归零，立即切入静态清晰态。

---

## 6. 不可破坏的工程与视觉守护红线（Hard Invariants）

所有重构改动必须同时保持以下 6 条 `src/tests/v5-visual-guards.test.mjs` 与全量单测 100% 通过：
1. **玻璃态 Token 化**：任何 `backdrop-filter` / `-webkit-backdrop-filter` 只能写 `var(--glass-1|2|3-filter)`，`@supports` 回退仅存在于 `app/globals.css`。
2. **无限动画白名单（8 项）**：CSS `infinite` 仅允许 `lumen-breathe`、`pw-light-rail`、`landing-haze-drift`、`ng-beacon`、`focus-orb-breathe`、`pw-spin`、`auth-spin`、`pw-leaf-breeze`（且 `pw-leaf-breeze` 须门控在 `data-background-motion="on"` 下）。
3. **阅读纸张红线**：`.reader-page` 及高亮层严禁施加白名单外的 `filter` / `backdrop-filter` / `mix-blend-mode`。
4. **描边色彩守卫**：所有 `stroke` / `border*` / `outline*` 必须使用 `--lumen-*-ink`，严禁使用非 ink 版 `--lumen-*`。
5. **专注模式防挂机探针**：组件中必须保留 `nb-editor`、`nl-split-editor`、`composer`、`reader-scroll`、`hl-inspector` 5 个类名。
6. **导航栏高度唯一定义**：`--masthead-h:` 赋值仅允许出现在 `components/workspace-nav.css`。
