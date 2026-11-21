# 页边 · 课程阅读器

打开「采样与混叠」，划出一句话，点 **解释一下** 或 **翻译选区**。要问图，先点 **框选图片**，拖出图和图例，再发问。在等待回答时可以翻页或开始另一条讨论。用右栏下拉框切回旧问题，点 **定位原文** 回到选区。

**导入讲义**支持带文字层的 PDF、扫描 PDF（框选）及常见静态 PPTX，每份最多 20 MiB。旧式 PPT、需要密码或版式复杂的课件请先导出 PDF。原件不发给模型。发问时只发送当前选区、问题、本线程必要上文和本课程的相关旧讨论。

### 本机运行

需要 Node 22.13+。在项目目录运行：

```sh
npm ci
npm test
npm run build
# 首次初始化本地数据库，只执行一次；新迁移按顺序执行。
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_study.sql
PAGEWISE_KEY_FILE=/absolute/path/to/private-key-file npm run dev:key -- --port 5183
```

访问 [本机阅读器](http://127.0.0.1:5183/signin-with-chatgpt?return_to=/)。本地登录是 Sites 提供的测试身份，不是线上登录；服务只应监听回环地址。只验收阅读和记录时用 `npm run dev -- --port 5183`，无需密钥。键文件仅包含密钥文本；不要提交、截图或复制到前端。运行脚本只把值交给本机预览的服务端进程，不创建密钥副本。

### 数据与部署

- Sites 的登录身份决定每条数据库查询的所有者；课程名用于划分该用户的记忆，不是权限边界。相同账号在同一站点读取同一套资料。本地与线上数据库独立。
- D1 保存资料索引、页码、归一化选区、问答和引用；R2 保存原件和截图。删除讨论同时清理其图片与记忆引用，删除讲义清理所属讨论。既有回答是当时的解释，不随引用删除而重写。
- 课程记忆按词元匹配同用户、同课程的近期已答线程，最多引用三条，前端可点击回看。不是全库语义搜索。
- 服务端通过官方 Responses API（`gpt-5.4-mini`）发送文本及选区图片，`store:false`。没有把整份课件提供给模型的工具。密钥或配额出错时保留问题并提示，不生成模拟回答。
- 私有站点复用 `.openai/hosting.json` 中的项目 ID，绑定 `DB`、`BUCKET`。本站使用名为 `hts01` 的 Sites Secret；轮换密钥时更新同名 Secret，再部署使之生效。本机仍用 `OPENAI_API_KEY`。仅按名单加入查看者，不能为了调试开放公网。不要把本地预览的身份模拟用于托管。

测试分别覆盖真实 SQLite 上的所有者隔离、图片权限、选区与对话持久化、记忆/删除，Responses 请求和异常，以及前端讨论状态与选区坐标。运行 `npx tsc --noEmit` 检查类型。开发时遵循先红后绿，服务端及 UI 测试不消耗模型额度。
