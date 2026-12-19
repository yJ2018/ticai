# ticai · 彩票助手 架构说明

> 竞彩足球赔率投注 + 中国体育彩票 / 福利彩票开奖历史（排列5 / 七星彩 / 超级大乐透 / 双色球 / 快乐8）+ 号码预测与推荐命中分析，
> 附带星座运势 / 天气，以及可选的账号、投注记录与中奖结算。
>
> **架构形态**：Next.js 16 App Router（公开页按请求 SSR + 客户端 Keep-Alive） + 独立 Node API（`apps/api`，只读库，分析接口反向代理） + Python 分析服务（`apps/analysis`，FastAPI，算全部分析） + 本地爬虫（`apps/crawler`，写库）。
> 浏览器只与自有 API 通信（生产走同源 `/api` rewrite）；第三方密钥、提示词、上游访问全部留在服务端。
>
> 2026-10-23 起 `server/` 与 `api/` 两个旧 BFF 目录已删除，`apps/api` 是唯一 Node 服务端实现；
> 2026-10-29 起分析层（推荐 / 开奖 / 走势 / 大乐透 / 天气 / AI）全部由 `apps/analysis` 计算；
> 2026-11-11 起福彩双色球 / 快乐8 接入，分析 kind 扩到 `dlt / ssq / kl8` 三个号码池推演。
> 接口契约以 [docs/api.md](api.md) 为准。

![架构图](./architecture.png)

> 矢量源文件：[architecture.svg](./architecture.svg)（可直接在浏览器打开，或嵌入 PPT / 设计稿）
>
> 架构图由 [`scripts/update-architecture.mjs`](../scripts/update-architecture.mjs) 根据当前仓库文件清单自动生成；
> `pre-commit` hook 会在提交前同步 SVG / PNG，新增模块会自动出现在图中。

---

## 1. 项目速览

| 项目 | 内容 |
| --- | --- |
| 名称 / 版本 | `ticai` 0.0.0（私有） |
| 形态 | Next.js（Vercel `ticai` 项目，静态 + Serverless 函数）+ Node API（Vercel `ticai-service`）+ Python 分析服务（Vercel `ticai-analysis`）；生产用同源 `/api` rewrite 代理 |
| 前端规模 | 14 个页面（`src/views`）；`src` 下 128 个 TS/TSX 文件；`global.scss` + 5 个按域拆分样式 |
| 服务端规模 | `apps/api`：17 个 handler 模块、36 个接口路径（38 个处理方法）；`apps/analysis`：40 个 Python 文件（推荐 + 开奖 + 双色球 / 快乐8 + AI）；`apps/crawler`：赛程/赛果/开奖/伤停/阵容/停售六条链路 |
| 数据层 | PostgreSQL 28 张表 + 5 个视图：API 与分析服务以读为主（分析服务写 `lottery_analysis_snapshot`；API 仅在归档缺失时兜底写 `lottery_prediction_track*` / `lottery_recommendation_track*`，只读账号下会降级读旧归档），爬虫写业务表与逐期归档（`db/README.md`） |
| 构建产物 | `.next`：客户端 JS ≈ 670 KB + 143 KB CSS（gzip 后约 185 + 24 KB）+ 一个 SSR Serverless 函数 |
| 运行时 | 浏览器（ES2022+）+ Node ≥ 20（Next 服务端 / API 函数）+ Python 3.12（Vercel Python 运行时） |
| 依赖 | 前端：React 19、Next.js 16、Zustand 5、html2canvas、Sass；Node 服务端仅 `pg`；Python：FastAPI + uvicorn + psycopg；爬虫零额外依赖（体彩 + ESPN 都是 `fetch`） |
| 工程设施 | Git hooks（架构图、密钥扫描、自动部署）+ `node:test` 单测 244 个（API 152 + 爬虫 80 + 前端 12）+ Python unittest 50 个（含与 Node 的对拍）+ GitHub Actions CI（`ci.yml`：typecheck / 单测 / build / Python 对拍）；ESLint 未接入 |
| tsconfig | `strict` **未开启**；开启 `noUnusedLocals`、`noUnusedParameters`、`erasableSyntaxOnly`、`verbatimModuleSyntax` |

### 功能地图

| 路由 | 页面 | 核心能力 | 数据来源 |
| --- | --- | --- | --- |
| `/` | 赛事投注 | 5 种玩法池、赔率勾选、**赔率接近标注**（最低两档 ≤8% 时标 ≈，蓝框为分析偏向）、串关注数/金额/最高奖金（按体彩单注限额封顶）/税、首屏骨架屏、单场与方案级 AI 分析、高清快照、保存投注 | `GET /api/matches`、`GET /api/match-signals`、`POST /api/bets` |
| `/match/:matchId` | 对战详情 | 交锋 / 伤停 / 近况 / 积分 / 阵容 / 射手 / 未来赛程 / 比赛地天气，PC 弹框与 H5 页面共用正文 | `GET /api/match-detail`、`GET /api/venue-weather` |
| `/history` | 开奖历史 | 体彩 / 福彩六个彩种走势；排列3 / 排列5 / 七星彩按位次显示逐期参考（1/2/3 角标）与命中位；大乐透 / 双色球 / 快乐8 号码矩阵 + 逐期指标 + 号码推演（5+2 / 12+4 / 选十 10 码）；**推荐命中记录**（每期推荐 vs 实际、命中分布、奖级分布、30–1000 期窗口）；工具栏「选号投注」可直接选号并保存到我的投注，「组合参考」每组可复选（默认全选）、每个号码后可单独「加注」，也可「加注所选」一次把勾选的各组单式各存一张；排列三另有「按玩法推荐」（直选复式 / 组选3 / 组选6）可复选、逐项或批量加注 | `GET /api/history` + IndexedDB、`GET /api/analysis/lottery`（`prediction` / `dlt` / `ssq` / `kl8`）、`GET /api/analysis/lottery/track`、`GET /api/analysis/lottery/hits`、`POST /api/bets`（`kind=lottery`） |
| `/history-analysis` | 分析页面 | 频次/遗漏/马尔可夫/滚动回测/组合推荐/冷热统计，首屏骨架屏；阶数 1–5 直接切快照，拖权重滑块时把权重作为 `w=` 参数发给服务端现算 | `GET /api/analysis/lottery?kind=prediction&order=N&w=34-20-22-14-10` |
| `/math-trend-analysis` | 数学走势 | 线性回归趋势、预测中心、波动率、大样本回测，首屏骨架屏 | `GET /api/analysis/lottery?kind=math_trend` |
| `/horoscope` | 星座运势 | 12 星座 × 5 种时间维度 + 基于 IP 的天气 | `/api/horoscope`、`/api/weather`、`/api/ip` |
| `/results` | 赛果开奖 | 按期（销售日）翻看比分与五个玩法的开奖结果，跨零点场次归前一天并标「次日」 | `GET /api/results` |
| `/odds-distribution` | 赔率分布 | 开奖记录 × 总进球赔率：不限时间统计最低 / 倒数第二低 / 第三低 / 中奖赔率四条分布与中奖赔率排名，逐场对照最近样本 | `GET /api/odds-distribution` |
| `/login` | 登录 / 注册 | 邮箱 + 密码，或邮箱验证码（Resend；未注册邮箱直接建号，登录后引导设置密码）；可接微信扫码；登录态存 localStorage，请求带 Bearer | `/api/auth/*` |
| `/auth/wechat` | 微信回调 | 用一次性 ticket 换正式会话，失败时展示原因 | `POST /api/auth/wechat/session` |
| `/account` | 账号 | 账号资料与登录方式；「邮箱与密码」卡片（绑定邮箱 / 设置密码 / 修改密码）、绑定 / 解绑微信 | `/api/auth/identities`、`/api/auth/password`、`/api/auth/email`、`/api/auth/wechat/*` |
| `/my-bets` | 我的投注 | 保存的投注方案，按玩法分类、按赛果自动判中奖与奖金；**彩票单按彩种 + 开奖批次合并**（同批多张合成一张，可整卡截图 / 删除），足球单独立；首帧骨架屏、单注详情弹层 | `/api/bets`、`/api/bets/stats` + `/api/results` |
| `/about` | 关于页 | Keep-Alive 演示（输入框保留） | 无 |
| `/profile` | 个人页 | 不缓存演示，**不在导航中** | 无 |

---

## 2. 技术栈与运行方式

| 关注点 | 选型 |
| --- | --- |
| 视图 | React 19.2 函数组件 + Hooks，无 UI 组件库，手写语义化 class |
| 类型 | TypeScript 6.0，`import type` 风格，无 `enum` |
| 构建 | Next.js 16（Turbopack），`next build`；不再有构建时预渲染 |
| 路由 | Next App Router：`src/app/[[...slug]]/page.tsx` 是唯一入口，页面分发由 `src/router/manifest.ts` + `AppShell` 在客户端完成（Keep-Alive 需要） |
| 状态 | Zustand 5（`matchStore` / `authStore`）+ 自定义 hook（`useBetSlip`） |
| 样式 | `src/styles/global.scss`（BEM，7 940 行）+ `authBets / results / account / confirmDialog / oddsDistribution` 按域拆分 |
| 计算 | 全部在 Python 分析服务（`apps/analysis`）：开奖分析 / 走势 / 大乐透 / 双色球 / 快乐8 推演 / 投注推荐 / 场馆天气 / AI；前端只渲染快照，权重滑块也走服务端（`w=` 参数） |
| 分析服务 | Python 3.12 + FastAPI 0.115 + uvicorn + psycopg（连接池）；`api/index.py` 暴露 ASGI，Vercel Python 运行时 |
| 持久化 | IndexedDB（开奖历史）；localStorage（登录 token、AI 结果缓存、免责弹层偏好） |
| 传输 | 浏览器 `fetch('/api/*')`（默认同源，Vercel rewrite 转发到 API 项目）；API 只读库，不直连上游 |
| 截图 | html2canvas → `canvas.toDataURL('image/png')` |
| 统计 | Vercel Web Analytics（`@vercel/analytics`）：根布局挂 `<Analytics />`，仅生产构建渲染；脚本 `/_vercel/insights/script.js` 由 Vercel 提供，需在项目 Dashboard 开启 |

### 运行方式

```bash
npm install
cp .env.example .env        # DATABASE_URL + 聚合数据 / DeepSeek 密钥

npm run dev                 # API :3001 + Next :3000（/api 走 rewrite 代理）
npm run dev:api             # 只起 API
npm run dev:web             # 只起 Next
npm run analysis:dev        # Python 分析服务 :3012（改分析逻辑时才需要）
npm run analysis:test       # Python 单测 + 与 Node 的对拍
npm run crawl:daemon        # 本地爬虫（抓上游、写云端库）
npm run crawl:supervised    # 同上 + 守护：进程退出自动重启（无人值守用这个）

npm run build               # next build → .next（静态 + SSR 函数）
npm run web:start           # 本地跑生产产物（:3000）
```

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `API_HOST` / `API_PORT` | `127.0.0.1` / `3001` | API 监听地址；默认只绑本机 |
| `DATABASE_URL` | — | PostgreSQL 连接串（API 与爬虫共用） |
| `DATABASE_SSL` | — | 云端库（Neon 等）设 `1`；本机实例留空或设 `0` |
| `DATABASE_POOL_MAX` | `3` | API 连接池上限；serverless 环境别开大 |
| `CORS_ORIGINS` | 空 | 允许的前端来源，逗号分隔；留空 = 只允许同源 |
| `NEXT_PUBLIC_API_BASE` | 空（同源） | 构建时写进浏览器 bundle 的 API 地址；留空时走同源 `/api` rewrite |
| `API_PROXY_TARGET` | 本地 `127.0.0.1:3001` / 线上 `ticai-service` | `next.config.ts` 的 rewrite 目标 |
| `SSR_API_ORIGIN` | 空 | 服务端（Server Component / SSR）取数用的绝对地址 |
| `UPSTREAM_TIMEOUT_MS` | `8000` | 上游请求超时 |
| `JUHE_WEATHER_KEY` | — | 缺失时 `/api/weather` 返回 503 |
| `JUHE_HOROSCOPE_KEY` | — | 缺失时 `/api/horoscope` 返回 503 |
| `JUHE_IP_KEY` | — | 缺失时 `/api/ip` 返回空归属地（前端回退默认城市） |
| `DEEPSEEK_API_KEY` | — | AI 分析、串关与比赛地城市解析；缺失时 503 / 天气降级 |
| `DEEPSEEK_MODEL` | `deepseek-flash` | 也可用 `deepseek-v4-pro` |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com` | OpenAI 兼容接口地址 |
| `DEEPSEEK_TIMEOUT_MS` | `60000` | 大模型上游超时 |
| `AI_RATE_LIMIT_PER_MIN` | `10` | AI 接口单实例限流 |
| `VENUE_RATE_LIMIT_PER_MIN` | `20` | `/api/venue-weather` 单实例限流 |
| `READ_RATE_LIMIT_PER_MIN` | `240` | 公开只读数据接口每 IP 每分钟上限（含分析代理；单实例内存口径，`0` = 关闭）；`/api/health`、`/api/auth/*`、`/api/bets*` 不计入 |
| `RESEND_API_KEY` / `MAIL_FROM` | — | 邮箱验证码；未配置时验证码只写服务端日志 |
| `AUTH_SESSION_DAYS` / `AUTH_CODE_MINUTES` | `30` / `10` | 会话有效期 / 验证码有效期 |
| `AUTH_ALLOW_INSECURE` | `0` | 认证接口默认只接受 HTTPS；本机/内网自动放行 |
| `WECHAT_APP_ID` / `WECHAT_APP_SECRET` / `WECHAT_REDIRECT_URI` | — | 微信开放平台扫码登录；缺失时前端展示接入步骤 |
| `APP_WEB_BASE` | `http://127.0.0.1:5199` | 微信回调结束后跳回的前端地址 |
| `ANALYSIS_API_BASE` | — | Python 分析服务地址；配置后分析接口走反向代理，留空 = Node 内联实现 |
| `ANALYSIS_TIMEOUT_MS` | `20000` | Node 代理等待 Python 的超时；超时/连不上回退内联实现 |
| `SPORTTERY_BASE` / `JUHE_*_BASE` | 官方地址 | 指向 mock 服务即可离线联调 |

### 分层与依赖规则

```mermaid
flowchart TB
  subgraph L1["① 应用外壳与路由（Next App Router）"]
    direction LR
    A1["app/layout.tsx 根布局 · metadata · 挂 AppShell"]
    A2["app/[[...slug]]/page.tsx 唯一入口 · 404 · generateMetadata"]
    A3["AppShell（client）· 未登记路径返回 null"]
    A4["App.tsx 顶栏 + 导航 + 免责弹层"]
    A5["KeepAliveRoutes + router/manifest.ts（14 条）"]
    A6["lib/navigation / lib/nav-state（替代 react-router）"]
  end

  subgraph L2["② 页面层 src/views"]
    direction LR
    P1["HomePage + 投注 / AI 浮层"]
    P2["HistoryPage + 两种分析页"]
    P3["ResultsPage"]
    P4["AuthPage / WechatCallbackPage / AccountPage"]
    P5["MyBetsPage"]
    P6["MatchDetailPage / HoroscopePage / About / Profile"]
  end

  subgraph L3["③ 功能模块 src/features"]
    direction LR
    F1["betting：选号 / 串关 / AI / 快照"]
    F2["bets：投注详情 / 金额格式"]
    F3["matchDetail：正文 / 弹框 / 视图映射"]
    F4["account：微信接入引导"]
    F5["seo / disclaimer"]
  end

  subgraph L4["④ 状态与异步计算"]
    direction LR
    S1["matchStore / authStore"]
    S2["useBetSlip / useAutoParlay"]
    S3["useMatchAiAnalysis / useParlayAiAnalysis"]
    S4["useAnalysisSnapshot / usePredictionTuning"]
  end

  subgraph L5["⑤ 服务层与传输 src/service + src/api"]
    direction LR
    V1["matchService / historyService"]
    V2["weather / constellationService"]
    V3["httpClient + base（同源 /api）"]
    V4["sporttery / results / matchDetailApi"]
    V5["auth / bet / analysis / parlay / aiApi"]
  end

  subgraph L6["⑥ 领域模型与本地存储"]
    direction LR
    D1["sporttery / lotteryHistory"]
    D2["analysisTypes / dltIndicators"]
    D3["constellation / weather"]
    D4["storage/historyDb（IndexedDB）"]
  end

  subgraph L7["⑦ 独立 Node API apps/api（只读库 + 反向代理）"]
    direction LR
    B1["app.mjs 36 个接口路径 · CORS · 错误信封 · 只读限流"]
    B2["handlers：sporttery / results / match-detail / ai / parlay"]
    B3["handlers：auth / wechat / bets / upstream / health"]
    B4["handlers：lottery-analysis（分析快照只读）"]
    B5["repos + reshape / settlement / session"]
    B6["proxy：ANALYSIS_API_BASE → Python；失败回退"]
    B7["ai/prompt / llm / venue + analysis（冻结的 Node 回退实现）"]
  end

  subgraph L7B["⑧ Python 分析服务 apps/analysis（只读库 + 写分析快照）"]
    direction LR
    Q1["api/index.py · RewritePathMiddleware（Vercel 路径还原）"]
    Q2["routes：recommend / lottery / weather / ai"]
    Q3["recommend：幂法去水 + 泊松/DC + 有界修正 + 串关风控 + 回测"]
    Q4["analysis：prediction / dlt / compute（读库 → 算 → 写快照）"]
    Q5["llm（DeepSeek 非流式 + SSE）/ venue / ratelimit"]
  end

  subgraph L8["⑨ 本地爬虫 apps/crawler + PostgreSQL"]
    direction LR
    C1["tasks：matches / results / history"]
    C2["tasks：details / lineups / expire / official"]
    C3["normalize / http / bet-window / daily-schedule"]
    C4["daemon：双车道队列 + 任务超时 + 销售时段闸门 + 每日开奖（21:45 / 22:10）"]
    C5["history 写完开奖 → 重算分析快照"]
    DB[("PostgreSQL 28 表 + 5 视图")]
  end

  subgraph L9["⑩ 外部数据源"]
    direction LR
    E1["webapi.sporttery.cn"]
    E2["ESPN（阵容/赛程）"]
    E3["聚合数据 juhe.cn"]
    E4["DeepSeek API"]
    E5["Open-Meteo / Resend / 微信"]
  end

  L1 --> L2
  L2 --> L3
  L2 --> L4
  L3 --> L4
  L4 --> L5
  L4 --> L6
  L5 --> L6
  L5 -->|HTTP / SSE| L7
  L7 -->|ANALYSIS_API_BASE 反向代理| L7B
  L7 --> DB
  L7B --> DB
  C4 --> C1
  C4 --> C2
  C1 --> C3
  C2 --> C3
  C1 --> DB
  C2 --> DB
  C1 --> E1
  C2 --> E1
  C2 --> E2
  L7 --> E3
  L7 --> E4
  L7 --> E5
  L7B --> E4
  L7B --> E5
```

**依赖规则（实际执行情况）**

- `views → features/*`：投注页拆得最细（`betting`），登录/账号、投注记录、对战详情、SEO、免责弹层各自成模块；两个分析页仍自包含。
- `views → service → api/httpClient → /api/*`：统一传输层，**前端不出现任何上游域名或密钥**（`NEXT_PUBLIC_API_BASE` 只允许放 API 域名）。
- `views → domain`：分析页只引用 `domain/analysisTypes.ts`（类型与空态）和 `domain/dltIndicators.ts`（走势图右栏的展示计算），**没有任何预测/推演算法**；算法唯一实现在 `apps/analysis`。
- `app/* → app-shell/AppShell → views`：页面组件只能经由外壳渲染，外壳按 `router/manifest.ts` 的 pathname 分发；`page.tsx` 不渲染页面内容（见 §4）。
- `apps/analysis` 只读库，唯一写入是 `lottery_analysis_snapshot`（它自己的缓存表）；不依赖前端代码，也不 import Node 端逻辑。
- `apps/api` 只读库，`apps/crawler` 只写库；两者不依赖前端代码，只通过 HTTP 契约与数据库耦合。
- 外部上游只被「Node API（聚合数据 / 微信 / Resend）」「Python 分析服务（DeepSeek / Open-Meteo）」或「本地爬虫（体彩 / ESPN）」访问，浏览器不直连。

---

## 3. 目录结构

```text
D:\ticai
├─ next.config.ts              # framework / rewrite(/api → API 项目) / allowedDevOrigins
├─ tsconfig.json               # bundler 模式、noEmit、strict 未开启
├─ vercel.json                 # framework: nextjs（发布由 Vercel 侧构建）
├─ package.json                # dev / build / web:start / crawl:* / db:* / deploy:*
├─ .env / .env.example         # 数据库、AI、聚合数据、Resend、微信（.env 已被 gitignore）
├─ public/                     # favicon / apple-touch / PWA 图标、robots.txt、sitemap.xml、og-cover.png
├─ apps/
│  ├─ api/                     # ★ 独立 Node 服务端：只读库，36 个接口路径
│  │  ├─ api/index.js          # Vercel 函数入口（全路径 rewrite 到这里）
│  │  ├─ src/app.mjs           # 路由表、CORS、错误信封、/healthz
│  │  ├─ src/index.mjs         # 本地 / VPS node:http 入口
│  │  ├─ src/config.mjs        # 环境变量 → 配置对象（.env 查找顺序）
│  │  ├─ src/db.mjs            # pg 连接池（懒加载 / 保活）
│  │  ├─ src/proxy.mjs         # ★ 分析接口 → Python（ANALYSIS_API_BASE；失败回退）
│  │  ├─ src/handlers/         # sporttery | results | odds-distribution | match-signals | match-detail | ai | parlay | auth | wechat | bets | upstream | health | lottery-analysis | prediction-track | recommendations
│  │  ├─ src/repos/            # matches | lottery | prediction-track（逐期归档读写）| results（含 TTG 样本）| bets 读库 SQL
│  │  ├─ src/ttg-distribution.mjs # 总进球赔率分布纯函数（排序 / 排名 / 区间 / 汇总）
│  │  ├─ src/recommend/        # 推荐引擎的 Node 版（对拍基准 + 回退）；signals.mjs = 赔率接近标注
│  │  ├─ src/analysis/         # 开奖分析：configs（参数指纹/预设）+ compute + prediction-track + 冻结的算法（回退）
│  │  ├─ src/ai/               # prompt / parlay-prompt / context / parlay-context
│  │  ├─ src/auth.mjs / session.mjs / mail.mjs / wechat.mjs
│  │  ├─ src/settlement.mjs    # 逐腿判定、复式注数、单注限额、奖金连乘
│  │  └─ src/llm.mjs / venue.mjs / reshape.mjs
│  ├─ analysis/                # ★ Python 分析服务：算全部分析（部署在 ticai-analysis）
│  │  ├─ api/index.py          # Vercel 函数入口（暴露 ASGI app）
│  │  ├─ vercel.json           # rewrite 带 ?__path=/$1（Vercel 会丢原始路径）
│  │  ├─ app/main.py           # FastAPI + RewritePathMiddleware + /healthz
│  │  ├─ app/recommend/        # 幂法去水 / 泊松 / Dixon-Coles / 有界修正 / 风控 / 回测
│  │  ├─ app/analysis/         # prediction / dlt / ssq / kl8 / pool_utils / configs / compute
│  │  ├─ app/ai/               # 单场与串关提示词 + 上下文装配（逐字节对齐 Node）
│  │  ├─ app/llm.py / venue.py # DeepSeek（非流式 + SSE）/ 比赛地天气
│  │  ├─ app/routes/           # recommend / lottery / weather / ai
│  │  └─ tests/                # 50 个用例：数学、风控、对拍、提示词、路径还原
│  └─ crawler/                 # ★ 本地爬虫：只写库
│     ├─ src/tasks/matches.mjs # 赛程 + 赔率快照 + 自动下架
│     ├─ src/tasks/results.mjs # 赛果开奖：比分 + 五个玩法结果 + 固化 TTG 收盘赔率
│     ├─ src/tasks/history.mjs # 六彩种开奖（体彩 + 福彩，含奖级）→ 分析快照 + 逐期归档增量
│     ├─ src/tasks/details.mjs # 伤停 + 积分/交锋/近况/射手（7 个官方接口，默认全抓）
│     ├─ src/tasks/lineups-espn.mjs # 阵容（ESPN 官方首发 + 阵型，纯 HTTP）
│     ├─ src/espn.mjs          # ESPN 客户端：联赛映射 + 时间/缩写匹配 + 阵容解析
│     ├─ src/cwl.mjs           # 福彩公告接口（双色球 / 快乐8）
│     ├─ src/tasks/expire.mjs  # 已开赛 → 停售（纯本地）
│     ├─ src/tasks/official.mjs# 每日 09:00 官方数据预热
│     ├─ src/normalize.mjs     # 上游 → 库字段，赛果 key 推导，福彩号码/奖级映射
│     ├─ src/bet-window.mjs    # 竞彩销售时段闸门
│     └─ src/daemon.mjs        # 常驻调度器：双车道队列 + 任务超时 + 开盘补跑
├─ db/
│  ├─ migrations/              # 0001_init → 0015_welfare_analysis_kind
│  ├─ seed/                    # 六彩种字典（体彩 4 + 福彩 2）
│  └─ maintenance.sql          # 阵容/赔率/抓取记录保留策略
├─ scripts/
│  ├─ dev.mjs                  # 并行拉起 API + Next dev，任一退出则联动关闭
│  ├─ db-migrate.mjs           # 迁移执行器（up|seed|status|verify）
│  ├─ analyze-snapshot.mjs     # 分析快照回填 / --force 重算 / --status 巡检
│  ├─ backfill-prediction-track.mjs # 位次型逐期参考归档回填 / --force / --status
│  ├─ backfill-recommendation-track.mjs # 号码池推荐命中归档回填 / --force / --status
│  ├─ analysis-dev.mjs         # 本地起 Python 分析服务（uvicorn，默认 3012）
│  ├─ analysis-test.mjs        # 跑 Python 单测 + 与 Node 的对拍（npm run analysis:test）
│  ├─ export-*-fixtures.mjs    # 三家对拍夹具：推荐 / 开奖分析 / AI 提示词
│  ├─ deploy-analysis.mjs      # 发布 Python 分析服务（Vercel 项目 ticai-analysis）
│  ├─ ai-smoke.mjs             # npm run ai:check 密钥连通性自检
│  ├─ crawl-supervisor.mjs     # 爬虫守护：子进程退出按 5s→60s 退避重启（npm run crawl:supervised）
│  ├─ check-secrets.mjs        # 暂存区密钥扫描
│  ├─ update-architecture.mjs  # 按文件清单生成 architecture.svg/.png
│  ├─ install-git-hooks.mjs    # 安装 pre-commit / pre-push hooks
│  ├─ git-hooks/               # 进仓库的 hook 源文件
│  ├─ deploy-local.mjs         # 本地 next build 自检 → 上传源码 → Vercel 远端构建（前端）
│  └─ deploy-api.mjs           # 临时目录上传源码 + Vercel 构建（API）
└─ src
   ├─ app                      # Next App Router（layout / [[...slug]] / not-found）
   ├─ app-shell/AppShell.tsx   # 客户端外壳：路径校验 + 挂 App
   ├─ App.tsx                  # 顶栏 + 导航 + 免责弹层 + 路由级 SEO
   ├─ router
   │  ├─ manifest.ts           # 路由清单（14 条）+ matchAppRoute + 公开/私有
   │  ├─ KeepAliveRoutes.tsx   # pathname 匹配 + display 切换的缓存路由
   │  └─ routes.tsx / match.ts / types.ts
   ├─ lib                      # navigation · nav-state · initial-data（首屏数据类型）
   ├─ server/prefetch.ts       # ★ 首屏取数（只在根 layout 调用，失败即降级）
   ├─ ssr                      # seed（首屏灌 store）· initial-context（context 通道）
   ├─ proxy.ts                 # 写 x-pathname 请求头，layout 靠它知道当前页面
   ├─ views                    # 14 个页面（见 §4 路由表）
   │  ├─ HomePage.tsx          # 803 行：状态编排 + 组合子组件 + 方案弹层
   │  ├─ HistoryPage.tsx       # 走势矩阵（位次 / 号码池）+ 推荐命中 + 大乐透 / 双色球 / 快乐8 推演 + 右栏指标
   │  ├─ HistoryAnalysisPage   # 723 行（仍未拆分）
   │  ├─ MathTrendAnalysisPage # 444 行（仍未拆分）
   │  ├─ ResultsPage.tsx       # 258 行：比赛日翻页 + 五个玩法结果
   │  ├─ OddsDistributionPage.tsx # 总进球赔率分布：SVG 四线分布 + 排名图 + 逐场样本
   │  ├─ AuthPage / WechatCallbackPage / AccountPage
   │  ├─ MyBetsPage.tsx        # 600 行：骨架屏 + 统计 + 筛选 + 彩票批次合并/截图 + 详情弹层
   │  └─ MatchDetailPage / HoroscopePage / AboutPage / ProfilePage
   ├─ features
   │  ├─ betting               # 21 个文件：选号、串关、两级 AI、方案快照
   │  │  ├─ MatchListSkeleton.tsx # 首屏一屏骨架屏（按内容区高度补卡片）
   │  │  ├─ AiAnalysisPanel.tsx / useMatchAiAnalysis.ts # 单场 SSE + 天气
   │  │  ├─ ParlayAiAnalysisPanel.tsx / useParlayAiAnalysis.ts # 方案级判断
   │  │  ├─ aiAnalysisCache.ts # AI 结果 localStorage 缓存（3 小时 TTL）
   │  │  ├─ useBetSlip.ts / betSlipMath.ts # 选择态与纯函数投注计算
   │  │  ├─ recommendation.ts / useAutoParlay.ts / AutoParlayPanel.tsx # 一键推荐（概率在服务端算）
   │  │  ├─ useMatchSignals.ts # 赔率接近标注（最低两档 ≤8%，模型偏向）
   │  │  ├─ MatchPoolList.tsx / BetSlipFooter.tsx / PlanModal.tsx / SnapshotOverlay.tsx
   │  │  └─ betPayload.ts      # 投注单请求体（登录后保存）
   │  ├─ bets                  # 投注详情弹层 + 金额格式 + 彩票合并卡/批次分组
   │  ├─ account               # 微信接入步骤弹层
   │  ├─ analysis              # useAnalysisSnapshot（快照）+ usePredictionTrack（逐期归档，页级缓存）
   │  ├─ matchDetail           # 正文 / 弹框 / 视图映射 / 移动端判断
   │  ├─ seo                   # 路由级 title / description / canonical / robots
   │  └─ disclaimer            # 娱乐提示弹层与按路由记忆
   ├─ storage
   │  └─ historyDb.ts          # ★ IndexedDB 仓储：读写、裁剪、清空
   ├─ service
   │  ├─ historyService.ts     # 547 行：内存 + IDB + 增量同步
   │  ├─ matchService.ts       # 赔率 → MatchCard 视图模型
   │  ├─ weatherService.ts / constellationService.ts
   │  └─ counterService.ts     # 死代码（无消费方）
   ├─ store                    # matchStore / authStore（zustand persist）/ counterStore
   ├─ domain
   │  ├─ analysisTypes.ts      # 分析结果的类型与空态占位（算法在 Python，前端不再计算）
   │  ├─ lotteryHistory.ts     # ★ 开奖记录 / 缓存元数据类型
   │  ├─ lotterySchedule.ts    # 彩票开奖日 / 下一开奖日估算（我的投注合并展示用）
   │  ├─ dltIndicators.ts      # 大乐透前区/后区逐期指标的展示用计算（走势图右栏）
   │  └─ sporttery.ts / constellation.ts / weather.ts / counter.ts
   ├─ api
   │  ├─ httpClient.ts / base.ts # 超时 + AbortSignal + 统一 ApiError；同源 /api
   │  ├─ sportteryApi.ts / resultsApi.ts / matchDetailApi.ts
   │  ├─ oddsDistributionApi.ts # 总进球赔率分布响应类型与请求
   │  ├─ matchSignalsApi.ts     # 投注页「赔率接近」标注
   │  ├─ analysisApi.ts / parlayApi.ts / aiApi.ts / venueWeatherApi.ts
   │  ├─ authApi.ts / betApi.ts
   │  ├─ index.ts              # 统一导出
   │  └─ types.ts              # BffEnvelope<T>
   ├─ styles                   # global.scss + authBets / results / oddsDistribution / account / confirmDialog
   ├─ components               # 骨架屏 / 大乐透指标与推荐 / ConfirmDialog
   └─ assets                   # 未被引用的图片（可删）
```

---

## 4. 路由与 Keep-Alive

Next App Router 的导航会替换 `children`，页面状态天然不保留。为了保住 Keep-Alive，路由做了两件事：

1. **全站只有一个路由文件** `src/app/[[...slug]]/page.tsx`（可选 catch-all）：它只做路径校验、404 与 metadata，**不渲染页面内容**；
2. **外壳挂在根布局** `src/app/layout.tsx`：`<AppShell />` 跨路由不卸载，内部按 `usePathname()` 分发。

```mermaid
flowchart LR
  U["请求 URL"] --> P["page.tsx（Server）"]
  P --> V{"matchAppRoute(pathname)?"}
  V -- 否 --> NF["notFound() → 404"]
  V -- 是 --> MD["generateMetadata → title/canonical/robots"]
  L["layout.tsx（常驻）"] --> S["AppShell（client）"]
  S --> K["KeepAliveRoutes(pathname)"]
  K --> C{"已访问过 && cache?"}
  C -- 缓存页 --> H["渲染 section，display:none"]
  C -- 当前页 --> B["渲染 section，display:block"]
  C -- 未访问 --> X["返回 null"]
```

> 为什么不能按路由拆多个 `page.tsx`：Next 每次导航都会换页面组件实例，Keep-Alive 缓存和页面输入状态会全部丢失。实测把 `<AppShell />` 从 page 挪到 layout 后，`/about` → `/results` → 返回，输入内容才得以保留。

### 路由清单（`appRouteManifest` 14 条 / `navLinks` 8 项）

| 路径 | 页面 | 缓存 | 说明 |
| --- | --- | --- | --- |
| `/` | HomePage | ✅ | 投注主流程 |
| `/history` | HistoryPage | ✅ | 开奖历史 |
| `/results` | ResultsPage | ❌ | 按期翻页，回来时重新拉最近一期 |
| `/odds-distribution` | OddsDistributionPage | ❌ | 不限时间的总进球赔率分布，进入时重新聚合 |
| `/history-analysis` | HistoryAnalysisPage | ✅ | 本地分析 |
| `/math-trend-analysis` | MathTrendAnalysisPage | ✅ | 本地分析 |
| `/match/:matchId` | MatchDetailPage | ❌ | 唯一动态路由，H5 详情 |
| `/horoscope` | HoroscopePage | ✅ | 星座 + 天气 |
| `/about` | AboutPage | ✅ | Keep-Alive 演示 |
| `/login` | AuthPage | ❌ | 每次进入重新挂载，避免残留错误提示 |
| `/auth/wechat` | WechatCallbackPage | ❌ | 一次性 ticket 换会话 |
| `/account` | AccountPage | ❌ | 登录方式与绑定 |
| `/my-bets` | MyBetsPage | ❌ | 回来时重新拉最新结算 |
| `/profile` | ProfilePage | ❌ | 不在导航中 |

> 导航（`navLinks`）：赛事投注 / 赛果开奖 / 赔率分布 / 开奖历史 / 分析页面 / 数学走势 / 星座运势 / 我的投注。
> 未登记路径由 `page.tsx` 直接 `notFound()`，是**真 404**（不再有「渲染首页 + 200」的软 404）。

要点：

1. 访问过的页面常驻 React 树，切换只改 `display`，`useState`/滚动位置保留。
2. **无缓存淘汰**：`cachedPathsRef` 只增不减；`cache: false` 的页面切走即卸载。
3. **平板/移动端（≤960px）主导航折叠**：页头只留标题 + 登录/账号 + 汉堡按钮，导航收进两列菜单；
   路由切换时自动收起。桌面端保持平铺。
4. **容器宽度分三档**：普通页面 `app-shell` 最大 1080px；两个分析页加 `app-shell--wide`，
   宽屏最大 1600px；开奖历史加 `app-shell--full`，直接铺满视口（七星彩 7 列不再挤压）。
   历史页五列/七列走势在 ≥1200px 才启用，768–1200px 用两列手机卡片，
   ≤960px 单列；避免 iPad 横屏被拉成一整屏一张卡，也避免宽屏只占中间 960px。
5. **吸顶不要叠两层**：站点头部吸顶，页面自己的工具条（如首页玩法切换）不再吸顶，
   否则整页可滚动时会互相遮挡；`.app-shell` 用 `100dvh` 跟随移动端可视高度。
6. **路由级 SEO**：服务端 `generateMetadata` 产出 title / description / canonical / robots / OG；
   客户端导航后由 `App` 调 `applyPageMeta` 补齐，两者共用 `resolvePageMeta()` 同一份规则。
   登录后才可见的页面标记 `noindex`。站点级 OG / JSON-LD 在 `src/app/layout.tsx`，
   `public/robots.txt` 与 `public/sitemap.xml` 仍作为静态文件返回。
7. **SSR 与首屏预取**：页面外壳由服务端渲染（`force-dynamic`，每次请求渲染，不做构建期静态化）；
   **首页与赛果开奖页已在服务端预取**（`src/proxy.ts` 写 `x-pathname` → 根 layout 取数 → context 下发），
   其余页面（history / 两个分析页）仍是客户端拉取，见 §13.6。
8. 精确匹配为主；`/match/:matchId` 是唯一的动态路由（`cache: false`），切换不同 `matchId` 时组件不卸载，但 `useMatchDetail` 会按 id 重新拉取。
9. 副作用常驻：页面的定时器与后台请求在切走后仍运行（`historyService` 的后台补页就是全局单例，不受影响）。
10. **导航与传参**：`react-router` 已移除。`src/lib/navigation.ts` 提供 `useNavigate` / `usePathname`，
    `src/lib/nav-state.ts` 用一次性内存槽替代 `location.state`（「我的投注 → 带方案去投注」「列表 → 详情占位队名」「登录后回哪」三处）。

对战详情有两条入口，同一份正文组件（`MatchDetailContent`）：

| 端 | 形态 | 实现 |
| --- | --- | --- |
| PC（≥768px） | 弹框 | `MatchDetailDialog`，portal 到 body，Esc / 遮罩 / × 关闭 |
| H5（<768px） | 独立页面 `/match/:matchId` | `MatchDetailPage`，带返回按钮 |

---

## 5. 核心数据流

### 5.1 赛事投注（`/`）

```mermaid
sequenceDiagram
  autonumber
  participant CR as 本地爬虫
  participant DB as PostgreSQL
  participant API as /api/matches
  participant SVC as matchService
  participant MS as useMatchStore
  participant HP as HomePage

  CR->>DB: 每 30 分钟写赛程/赔率（内容变化才写快照）
  HP->>MS: loadMatches(pool)
  MS->>SVC: getMatchCards(pool)
  SVC->>API: GET /api/matches?poolType=...
  API->>DB: 读在售赛事 + 最新赔率（15s 内存缓存）
  API-->>SVC: 体彩信封 + x-data-as-of
  SVC-->>MS: MatchCard[] + dataAsOf
  MS-->>HP: 渲染；顶部显示「数据更新于 …」
  HP->>MS: 点「刷新」（不跟随窗口切换、不轮询）
```

数据新鲜度直接来自响应头 `x-data-as-of`（库里 `max(last_seen_at)`），页头把它显示成「刚刚 / N 分钟前」，
超过 45 分钟标黄——这样「是页面没刷新」还是「爬虫真的没跑」一眼能分清，不用再去翻日志。

首页**不做自动刷新**：切窗口 / 切标签页回来、页面停留都不会重新请求接口。只有首屏挂载、切到未缓存玩法
和点「刷新」才拉数据——`loadMatches(force)` 会把列表换成骨架屏，跟窗口切换联动时每次回来都要闪一下，
数据新鲜度交给页头时间与手动刷新。

**首屏与方案快照细节**

1. 首屏加载时 `MatchListSkeleton` 读取 `.home-page__content` 的可视高度、单卡高度和 gap，按 `ceil((可视高度 + gap) / (卡片高度 + gap))` 动态补足骨架卡，覆盖一整屏。
2. 方案快照只截 `.plan-modal__card`，不带遮罩和背后的赛事列表；截图倍率按 DPR 取 3～4 倍。
3. 截图副本中隐藏「AI分析 / 截图 / 关闭」操作，并显示仅截图可见的当前玩法、倍数、投注金额与最高奖金；正常弹层不展示这些附加信息。
4. 截图副本会临时解除弹层最大高度和列表滚动限制，保证所有场次与底部摘要都被完整截入，不会挡住最后一行。

**投注计算规则（`features/betting/betSlipMath.ts`，纯函数）**

| 概念 | 规则 |
| --- | --- |
| 过关上限 | 胜平负 8 串 1、进球数 6 串 1、比分/半全场 4 串 1、混合 5 串 1 |
| 注数 | 每种串法求「所选选项数的组合乘积」，再跨串法求和（`sumCombinationProducts`） |
| 投注金额 | `注数 × 2 元 × 倍数`，倍数上限 50 |
| 最高奖金 | `Σ 各串法 max(赔率) 乘积 × 2 × 倍数`，再按单注限额封顶 |
| 单注限额 | 单场 10 万、2/3 串 20 万、4/5 串 50 万、6 串以上 100 万；倍数按多注分别封顶后相加 |
| 彩票税 | 奖金 > 10 000 元按 20% 计税 |
| 方案顺序 | 方案弹层 / 方案级 AI 按开赛时间、场次号排序，不跟勾选先后走（`compareMatchOrder`） |
| 截图 | `PlanModal` 根节点 → html2canvas → `toDataURL` → 预览/下载 |

**保存投注**：`PlanModal` 里登录用户点「保存方案」→ `betPayload.ts` 组装 legs（场次号、玩法、选项、赔率、让球）→ `POST /api/bets`。注数、金额、最高奖金由服务端 `settlement.mjs` 重新计算，不信任客户端传值；保存成功后「我的投注」按赛果实时结算。

### 5.2 开奖历史：IndexedDB 缓存 + 增量同步

```mermaid
flowchart TD
  A["getHistoryPage(gameType, pageNo, pageSize)"] --> B{"内存缓存?"}
  B -- 无 --> C["readHistoryCache(IDB)"]
  C -- 无数据 --> D["migrateLegacyCache<br/>读 localStorage v1 并导入 IDB"]
  C -- 有数据 --> E["装入内存 Map"]
  D --> E
  E --> F{"pageNo === 1 ?"}
  F -- 是 --> G["增量同步：从第 1 页翻到命中 newestIssue<br/>（失败则继续用本地缓存）"]
  F -- 否 --> H{"距上次同步 ≥ 10 分钟?"}
  H -- 是 --> I["后台增量同步（不阻塞）"]
  H -- 否 --> J["跳过"]
  G --> K{"覆盖 pageNo×pageSize 条?"}
  I --> K
  J --> K
  K -- 否 --> L["ensureArchiveCoverage<br/>逐页补齐 100 条/页"]
  K -- 是 --> M["buildPageResult<br/>按 issue 倒序去重切片"]
  L --> M
  M --> N["persistCache：写 meta + 仅新增条目<br/>超过 2 万条按 issueOrder 裁剪最旧"]
  N --> Q["返回当前页"]
```

> 2026-10-27 起去掉了「每 1.8s 后台补一页直到全量」：分析改由服务端快照提供后，
> 前端不再需要先把 78 页开奖翻完（1805 KB / 约 140s），只按用户实际翻到的页增量补齐。

开奖历史页的首屏与预测：

- 首次加载时 `HistoryPageSkeleton` 覆盖预测摘要 / 号码推演卡和走势表的占位，不再先渲染空表格；
- 预测与 5+2 推演直接读服务端快照（`GET /api/analysis/lottery`），页面不再下载全量开奖、也不再跑 Worker；
- 开奖历史列表每页 100 期（与 IndexedDB 增量同步的归档页大小一致）；走势表格的 `TrendGrid` 用 `memo` 隔离，快照到达时只更新表头预测/回测摘要，不重建 5×100×10 个单元格。
- 大乐透前区逐期指标由 `domain/dltIndicators.ts` 纯函数计算（和值、跨度、奇偶比、大小比、三区比），`DltIndicatorRail` 渲染为桌面右栏，移动端卡片复用同一套口径；
- 桌面四列（期号轴 / 前区 / 后区 / 指标栏）共用行高（表头 2.125rem、统计区 2.7rem、每期 1.875rem）逐行对齐，期号轴左侧标注「出现次数 / 当前遗漏」；64–75rem 收窄号码字号，避免 35 列两位数挤压。
- 大乐透 5+2 号码推演用服务端快照（kind=dlt，最近 300 期），`DltRecommendationPanel` 展示主推号码、备选与逐条理由；移动端与桌面共用同一份 DOM，窄屏上下堆叠；
- 推演口径：近 10 / 30 / 300 期频次按期望次数归一，遗漏按平均间隔归一（封顶 3 倍）；前区每区取评分前 4 共 12 码，枚举 5 码组合，再用近 30 期和值 / 跨度 / 奇偶 / 大小 / 三区均值打分；后区取 5 码候选池枚举 2 码；理由引用实际频次、遗漏与结构数据。

存储设计（`src/storage/historyDb.ts`）：

| 项 | 值 |
| --- | --- |
| 数据库 | `ticai`，version 1 |
| `history_meta` | keyPath `gameType`；同步元数据（页数、已加载页、newestIssue、时间戳） |
| `history_draws` | keyPath `key = ${gameType}:${issue}`；索引 `byGame`、`byGameOrder = [gameType, issueOrder]` |
| 写入策略 | 只写新增条目（按 issue 差集），元数据同事务更新 |
| 容量治理 | 上限 20 000 条，`byGameOrder` 游标删除最旧记录，内存同步裁剪 |
| 旧数据迁移 | 首次读不到 IDB 时导入 `ticai:history-cache:v1`，成功后删除该 key |
| 降级 | 隐私模式等 IDB 不可用 → 纯内存运行（不持久化），页面仍可用 |

### 5.3 分析计算：Python 服务端快照，前端零算法

```mermaid
sequenceDiagram
  autonumber
  participant P as 分析页 / 开奖页
  participant N as apps/api（Node）
  participant A as apps/analysis（Python）
  participant S as lottery_analysis_snapshot

  P->>N: GET /api/analysis/lottery?game=pl5&kind=prediction&order=2
  N->>A: 反向代理（ANALYSIS_API_BASE）
  A->>S: 读最新快照（1 次往返）
  S-->>A: payload + 溯源（期号 / 开奖日 / 样本期数）
  A-->>N: analysis + sample + stale
  N-->>P: 原样返回（x-analysis-via: python）
  P->>P: 直接渲染（约 2 KB gzip）

  Note over P,A: 拖权重滑块：权重作为 w= 参数发给服务端现算，同参数命中同一条快照
  P->>N: GET /api/analysis/lottery?...&w=34-20-22-14-10（400ms 防抖）
  N->>A: 反向代理
  A->>S: 查 config_key=markov=2;w=34-20-22-14-10
  alt 快照不存在
    A->>A: 全量重算（7762 期约 1.6s）并写回快照
  end
  A-->>P: analysis（前端按 analysisTypes 渲染）
```

算法要点：近期/长期频次 + 遗漏补偿 + 一阶/二阶转移加权打分；滚动回测 top1/top3；马尔可夫模式后继分布；组合推荐与冷热/和值/跨度统计；数学趋势页额外做线性回归斜率、预测中心、标准差波动率（240 期窗口、120 期起验证）。

两个分析页在等待快照时渲染 `AnalysisPageSkeleton`：预测 hero、权重/模型面板、概览和走势卡都有占位块，顶部统计 chips 也换为骨架，避免先闪出一屏 `0 / --` 再跳变。

> ✅ 2026-10-29：三个页面（`/history`、`/history-analysis`、`/math-trend-analysis`）只读服务端快照；
> 权重滑块也改成 `w=` 参数（400ms 防抖）由 Python 现算并落库。
> 前端 `domain/historyPrediction.ts`、`domain/dltRecommendation.ts`、`workers/historyAnalysisWorker.ts`
> 与 `scripts/sync-analysis.mjs` 已删除——前端不再保留任何分析算法副本。

### 5.3.1 开奖分析快照：开奖后算一次，接口直读

**问题**：分析必须用**全量**样本（排列五 7760 期）。放在浏览器里算有三重代价：

| 现状（浏览器） | 实测 |
| --- | --- |
| 首屏要翻完 78 页开奖（100 期/页、1.8s 节流） | 1805 KB 明文 / 184 KB gzip、约 140s 才凑齐全量 |
| 样本数取决于「进场时本地缓存里有多少」 | 旧版构建时预渲染的静态页里写死「本地样本 100 期」，与回访用户看到的 7760 期不一致 |
| 每翻一页在 Worker 里全量重算 | 7760 期一次约 1.4–1.9s（桌面），手机数秒 |

**做法**：开奖入库后立刻算一次，结果连同「基于哪一期 / 哪一天 / 多少期样本」一起存进
`lottery_analysis_snapshot`，接口只读一行 JSONB。

```mermaid
flowchart LR
  subgraph 爬虫
    H["crawl:history<br/>抓最新一页开奖"] --> W["写 lottery_draw"]
    W --> T{"saved > 0 ?"}
    T -- 是 --> R["refreshSnapshots(gameKey)"]
  end

  subgraph 计算
    R --> S{"库里快照<br/>覆盖到最新一期?"}
    S -- 是 --> K["跳过（只查一行）"]
    S -- 否 --> A["读全量开奖 → analyze*"]
    A --> P["upsert 快照<br/>through_issue + through_draw_date + draw_count"]
  end

  subgraph 读取
    API["GET /api/analysis/lottery"] --> Q["读最新快照（1 次往返）"]
    Q --> J["返回 analysis + sample 溯源"]
    J --> WEB["前端直接渲染"]
  end

  P -.-> Q
  CLI["npm run analyze:snapshot<br/>--force / --status"] -.-> A
```

**表结构要点**（迁移 `0007_analysis_snapshot.sql`）：

| 列 | 含义 |
| --- | --- |
| `game_no` / `kind` / `config_key` | 彩种 × 分析种类（prediction / math_trend / dlt / ssq / kl8）× 参数指纹（如 `markov=2`、`window=300`） |
| `through_issue` / `through_issue_seq` / `through_draw_date` | **基于哪一期、哪一天**（最新一期开奖） |
| `from_issue` / `from_draw_date` / `draw_count` | 样本起点与真正吃进去的期数（数学走势 240、大乐透 / 双色球 / 快乐8 300） |
| `payload` | 与前端渲染同构（类型见 `src/domain/analysisTypes.ts`），前端可直接渲染 |
| `meta` | 引擎版本 + 指纹（Python 版写 `python <版本>` / `python-port-2`）+ 选项 |
| `source` / `crawl_run_id` / `duration_ms` / `computed_at` | 谁触发的（crawler / cli / api）、哪一轮抓取、算了多久 |

唯一键 `(game_no, kind, config_key, through_issue)`：同一期重复触发是 upsert，不会堆垃圾；
新一期只补一条。视图 `lottery_analysis_latest` 把每种分析的最新快照和**库里最后一期开奖**放在一起，
可以直接看出「分析是否落后于开奖」（`/api/health`、`db:status`、`analyze:snapshot --status` 都在用）。

**预设组合**：开奖后一次算 5 个马尔可夫阶数 + 数学走势（位置型彩种），
或按彩种各算一套号码池推演（大乐透 5+2、双色球 12+4、快乐8 选十）。
前端切阶数只是换 `order` 参数，不再等计算。权重滑块是连续值，不进预设；需要时按参数现算一条并落库。

**接口**：

```text
GET /api/analysis/lottery?game=pl5&kind=prediction&order=2
GET /api/analysis/lottery?game=pl5&kind=prediction&order=3&w=34-20-22-14-10   # 自定义权重
→ { game, kind, configKey, sample{throughIssue,throughDrawDate,fromIssue,drawCount},
    engine{version,digest,runtime}, analysis{…与前端渲染同构…}, stale, latestDraw }
响应头：x-analysis-through-issue / -through-date / -draw-count / -computed-at / -stale
缓存：同一期快照不变 → public, s-maxage=900；落后开奖时降到 60s
```

快照缺失时（新库 / 新彩种 / 爬虫没跑）接口会现算一次并落库，保证可用；
正常路径是开奖时已经算好，读取只花一次数据库往返（跨境库实测 1–2s，Vercel 上由边缘缓存兜住）。

**为什么不「请求时现算」**：7760 期全量回测 1.4–1.9s，加上冷启动与远端库往返就是 3–6s，
而结果只在「多了一期开奖」时才变——现算等于把同一份结果重复算给每个访客。

**算法源只有一份**：Python 分析服务 `apps/analysis/app/analysis/`
（`prediction.py` / `dlt.py` / `ssq.py` / `kl8.py` / `pool_utils.py` / `dlt_indicators.py`）。
前端只保留 `domain/analysisTypes.ts`、`domain/welfareAnalysis.ts`（类型与空态）与
`domain/dltIndicators.ts`、`domain/welfareIndicators.ts`（走势图右栏的展示计算）；
`apps/api/src/analysis/*.mjs` 是冻结的 Node 内联回退实现，不再从任何 TS 生成。

### 5.3.2 逐期参考归档：命中率与偏差

**问题**：`lottery_analysis_snapshot` 每次只保留「基于最新一期算出的下一期参考」。开奖后旧快照虽然还在，
但没有「这期参考 ← 这期开奖」的对应关系，页面只能看到全量回测的一个汇总命中率；
看不到哪一期差一点、哪一位在漂移、哪个数字被高估。

**做法**：把回测过程本身展开成逐期记录，walk-forward 归档：

- 第 N 期的参考 = 只用第 1..N-1 期算出来的排名，和当期线上预测调用同一个 `rankNextDigits`；
- `through_issue` 记录截点（第 N-1 期），可以自证没有偷看当期开奖；
- 开奖后逐位核对 Top1 / Top3、6 注组合各对了几位，连同实际号码一起入库；
- 汇总表只存累计计数 + 最近 1000 期命中，增量补一期时从 `state` 续算，不重跑全量。

```mermaid
flowchart LR
  DRAW["lottery_draw<br/>全量开奖"] --> TRACK["buildPredictionTrack<br/>walk-forward：第 N 期只用 1..N-1 期"]
  TRACK --> ROW["lottery_prediction_track<br/>每期一行：picks / 命中 / 组合"]
  TRACK --> AGG["累计计数 + 最近 1000 期命中"]
  AGG --> STAT["lottery_prediction_track_stat<br/>payload（接口直出）+ state（增量续算）"]
  ROW --> API["GET /api/analysis/lottery/track<br/>?game=pl5&issues=..."]
  STAT --> API
  API --> WEB["/history：顺位角标 + 隔行底色<br/>逐期命中栏 + 偏差面板"]
  CRAWL["crawl:history<br/>新开奖入库"] --> TRACK
  CLI["npm run track:backfill<br/>首次 / 换算法"] --> TRACK
```

**表结构**（迁移 `0013_prediction_track.sql`）：

| 表 / 列 | 含义 |
| --- | --- |
| `lottery_prediction_track` | 一期一行，主键 `(game_no, config_key, issue)`；`positions` 存每位 3 个候选、实际号码、名次、Top1/Top3 命中；`combinations` 存 6 注 beam 组合与对上几位 |
| `through_issue` / `through_issue_seq` | 这期参考只吃到了哪一期（= 上一期），证明 walk-forward |
| `lottery_prediction_track_stat.payload` | 接口直出的 `summary`：全量/分位命中、30/100/300/1000 窗口、号码偏差矩阵、滚动命中 |
| `...stat.state` | 增量续算用的累计计数 + 最近 1000 期命中（不发给浏览器） |
| `lottery_prediction_track_latest`（视图） | 每个彩种/参数归档到哪一期、多少期、命中率，供 `track:backfill --status` 巡检 |

**触发与回填**：

- 爬虫 `crawl:history` 写完开奖、重算快照后调用 `ensurePredictionTrack`：只算「还没归档的期」，
  正常一次开奖补 1 行；同一期重复抓取是 upsert。
- 首次部署 / 换算法指纹：`npm run track:backfill`（排列五 7 736 期，计算约 1 s，含远库写入约 15 s）。
- API 兜底：`track` 接口发现归档缺失或落后最新开奖时现算一次并落库；归档已到最新时只读一行 stat + 一页 items。

**偏差口径**：

- `Top1/Top3` 随机基线 10% / 30%；`deviation` = 实际命中率 − 基线。
- 号码矩阵：`选中占比 − 实际出现占比`（两者都是 10 个数字上的分布，整行合计为 0）；正数 = 模型高估。
- `avgRank`：实际号码在 0–9 排序里的平均名次（1–10，随机 5.5），比命中率更细粒度。
- 组合：每期 6 注、5 位全中即一等；`best` / `avgMatched` 描述差几位。
- 全部是历史复盘，**不构成下一期概率**；页面文案明确写「与随机基线基本重合时没有稳定优势」。

**为什么写在 Node**：写入方是爬虫（Node），读接口是 `apps/api`；把归档放在 Node 侧不需要给
Python 服务增加一条写库链路，也不依赖 `ANALYSIS_API_BASE` 可达。打分没有复制公式——
`apps/api/src/analysis/prediction-track.mjs` 直接调用冻结的 `rankNextDigits`，
单测断言归档累计与既有 `runBacktest` 的 top1Hits/top3Hits 完全一致（排列五 7 736 期实测一致）；
Python 仍是打分算法的唯一真源，改打分时先改 Python，再同步 Node 回退并跑对拍。

### 5.3.3 号码池推荐命中：大乐透 / 双色球 / 快乐8

位次型的 `lottery_prediction_track` 记录「逐位 Top1/Top3」，但号码池彩种的推荐是
「一组号码」，命中口径完全不同。2026-11-11 起单独归档：

| 彩种 | 推荐 | 命中口径 | 奖级 |
| --- | --- | --- | --- |
| 大乐透 | 前区 5 + 后区 2 | 前区中几个 / 后区中几个（0–5 / 0–2） | 官方九奖级 |
| 双色球 | 红球 12 码 + 蓝球 4 码；主推 6+1 | 12 码池覆盖几个红球（0–6）+ 蓝球是否在 4 码池（0/1） | 复式按组合数算各奖级注数 |
| 快乐8 | 选十 10 码 + 20 码池 | 10 码中几个开奖号（0–10） | 选十奖级 |

```mermaid
flowchart LR
  DRAW["lottery_draw<br/>全量开奖"] --> BUILD["buildRecommendationTrack<br/>walk-forward：第 N 期只用 1..N-1 期"]
  BUILD --> RECOMMEND["推演：dlt / ssq / kl8<br/>与线上快照同一套算法"]
  BUILD --> ROW["lottery_recommendation_track<br/>推荐 / 实际 / 命中 / 奖级"]
  BUILD --> AGG["累计计数 + 最近 1000 期命中"]
  AGG --> STAT["lottery_recommendation_track_stat<br/>payload + state"]
  ROW --> API["GET /api/analysis/lottery/hits<br/>?game=ssq&limit=30"]
  STAT --> API
  API --> WEB["/history：推荐命中卡<br/>平均命中 / 覆盖率 / 命中分布 / 奖级分布 / 逐期记录"]
  CRAWL["crawl:history<br/>（体彩 / 福彩两套上游）"] --> BUILD
  CLI["npm run track:hits<br/>首次 / 换算法"] --> BUILD
```

**关键口径**：

- 覆盖率 = 命中的开奖号 ÷ 全部开奖号；理论覆盖率 = 推荐号码个数 ÷ 号码空间
  （大乐透 5/35、双色球 12/33、快乐8 10/80），`lift` = 实际覆盖率 ÷ 理论值。
- 双色球奖级按复式计算：红球池命中 `r` 个、池 `n` 个时，恰好包含 `k` 个开奖号的
  6 码组合数为 `C(r,k) × C(n-r,6-k)`，再乘蓝球命中 / 未命中的组合数，得到各奖级注数。
- 大乐透 / 快乐8 按官方奖级定档；浮动奖金不代算，页面只展示“中了几注 / 什么奖级”。
- 归档默认只覆盖最近 300 期（大乐透约 300 期、双色球约 10 个月、快乐8 约 10 个月），
  够做 30/100/300 窗口；增量补一期从 `state` 续算，不重跑全量。

**触发与接口**：

- 爬虫开奖入库后调用 `ensureRecommendationTrack`：新开奖补 1 期；回填历史后若归档覆盖不足会自动补到 300 期。
- 首次部署 / 换算法：`npm run track:hits`；巡检用 `npm run track:hits -- --status`。
- API 兜底：`hits` 接口发现缺失 / 落后 / 算法指纹变化时现算一次并落库；只读库账号下写失败会降级读旧归档。
- 前端：`RecommendationHitPanel` 在 `/history` 走势下方展示，位次型彩种仍使用 `PredictionDeviationPanel`。

**为什么独立于位次型归档**：推荐结构（位次 vs 号码池）、命中口径与奖级完全不同；
强行塞进 `positions` 会让约束和查询都变复杂，也无法支持快乐8 的 0–10 命中。
两张表共享同一套 walk-forward 与增量续算思路，接口各司其职。

### 5.4 比赛 AI 分析（SSE）

```mermaid
sequenceDiagram
  autonumber
  participant U as 用户
  participant HP as HomePage
  participant AI as useMatchAiAnalysis
  participant VW as venueWeatherApi
  participant CH as analysisApi
  participant API as apps/api（Node 代理）
  participant PY as apps/analysis（Python）
  participant DS as DeepSeek
  participant OM as Open-Meteo

  U->>HP: 点击「AI 分析」
  HP->>AI: open(match, anchor)
  AI->>VW: GET /api/venue-weather
  VW->>API: homeTeam / league / kickoff
  API->>PY: 反向代理（ANALYSIS_API_BASE）
  PY->>DS: JSON 解析主队城市（缓存 7 天）
  DS-->>PY: city / country / stadium
  PY->>OM: Geocoding + Forecast
  OM-->>PY: 当前 + 开赛时段天气（缓存 20min）
  PY-->>API: available + 天气
  API-->>VW: 原样返回（x-analysis-via: python）
  Note over AI,VW: 天气最多等 15s；失败则跳过
  AI->>CH: POST /api/ai-analysis { matchId, pool, stream: true }
  CH->>API: SSE（text/event-stream）
  API->>PY: 反向代理（请求体原样转发）
  PY->>DS: chat/completions (stream)
  DS-->>PY: reasoning / content 增量
  PY-->>API: meta / reasoning / content / done
  API-->>CH: 流式透传
  CH-->>AI: 回调累积
  AI-->>HP: 浮层流式渲染
  U->>HP: 关闭浮层
  HP->>AI: close()
  AI->>CH: AbortController.abort()
  CH->>API: 连接关闭
  API->>PY: 关闭上游连接
  PY->>DS: abort 上游请求
```

要点：

1. 前端只发 `matchId + pool`：比赛信息、最新赔率、伤停、交锋、近况、阵容、天气与系统提示词全部由 `apps/analysis`（Python）装配，
   Node 侧 `apps/api/src/ai/` 是逐字节对齐的回退实现；两边都不把提示词下发到浏览器。
2. 城市解析依赖 DeepSeek，天气来自 Open-Meteo；两者都有缓存，失败时不阻塞分析，只在提示词里标注「天气缺失」。
3. `analysisApi` 解析 SSE 的 `meta` / `reasoning` / `content` / `done` / `error`，前端只拼接文本；流式请求有 120s 总超时。
4. 关闭浮层会 abort 客户端请求，Node 关闭代理连接，Python 随之中断 DeepSeek 上游，避免继续生成。

### 5.5 方案级 AI 串关分析（SSE）

```mermaid
sequenceDiagram
  autonumber
  participant U as 用户
  participant HP as HomePage
  participant PA as useParlayAiAnalysis
  participant CH as parlayApi
  participant API as apps/api（Node 代理）
  participant PY as apps/analysis（Python）
  participant DS as DeepSeek

  U->>HP: 方案弹层点击「AI分析」
  HP->>PA: open({ pool, entries, matches, 金额 })
  PA->>PA: 组装已选场次 / 选项 / 当前赔率
  PA->>CH: POST /api/ai-parlay { stream: true, maxTokens: 2400 }
  CH->>API: SSE（text/event-stream）
  API->>PY: 反向代理
  PY->>DS: chat/completions (stream)
  DS-->>PY: content 增量
  PY-->>API: meta / content / done
  API-->>CH: 流式透传
  CH-->>PA: 回调累积
  PA-->>HP: 逐场判断 / 串关风险流式渲染
  U->>HP: 关闭浮层
  HP->>PA: close()
  PA->>CH: AbortController.abort()
```

要点：

1. 只分析当前方案已选场次，不额外拉取未选比赛；提示词要求逐场覆盖、不新增比赛。
2. 输出固定包含「总评 / 逐场分析 / 串关建议 / 结论」，解析「整体风险、综合信心、一句话总结」做摘要。
3. 缓存键为「玩法 + 过关方式 + 场次 + 选项」，同一方案重复打开不重复扣费；关闭浮层会 abort SSE。
4. 单场与方案结果写入 `localStorage`，TTL 3 小时；方案未命中时仍只发一次请求，但会把已缓存单场分析带入提示词复用。
5. 与单场分析不同，方案级分析不逐场请求比赛地天气，避免 N 场串关产生 N 次城市解析与天气请求。

### 5.6 星座与天气

1. `weatherService.getWeatherByLocation()`：`GET /api/ip` 拿城市 → `GET /api/weather?cityname=`；定位失败回退默认城市 `宝山`。
2. `constellationService.getHoroscope()`：`GET /api/horoscope?consName=&type=`。
3. 两个请求各自 `AbortController`，同一 `reloadSeed` 触发刷新。

---

### 5.7 赛果开奖 → 投注结算

过去「赛果」是逐场从 `getMatchResultV1`（球队视角的近期赛果）里捞，一场一个请求。
2026-10 起改用官网赛果开奖接口，一次一批：

```mermaid
flowchart LR
    A[官网赛果开奖<br/>getUniformMatchResultV1] -->|按日期区间分页| B[crawler/tasks/results.mjs]
    B -->|upsert 比分 + 推导结果| R[(match_result)]
    B -->|回写比分/状态| M[(match)]
    R --> S[apps/api settlement.mjs<br/>逐腿判定 + 组合奖金]
    BETS[(bet / bet_leg)] --> S
    S --> UI[我的投注页]
```

- **推导集中在爬虫**（`normalize.mjs`）：上游只给比分和胜平负，`hhad/ttg/crs/hafu`
  由 `crsKey` / `hafuKey` 等纯函数算出，key 与前端玩法选项一致；
  单测覆盖「胜其它 / 平其它 / 负其它」等边界。
- **关联**：`match_result.match_id` 回填到当时在售的 `match` 行（按 `sporttery_match_id`），
  老的赛程/详情接口不需要改就能看到比分。
- **少爬**：`details` 默认不再抓赛果 feed，每场请求数 2 → 1；没有待开奖比赛时
  `results` 连请求都不发（`hasPendingResults` 先查库）。
- **结算实时算**：`bet` 只存下注时的赔率/让球/过关方式快照，中奖与奖金每次读取时
  用 `match_result` 重算，所以开奖数据更新后「我的投注」刷新即变，不需要后台结算任务。
- **单注奖金限额**：按体彩规则对每一注封顶——单场 10 万、2/3 串 20 万、4/5 串 50 万、
  6 串及以上 100 万；倍数按多注处理，每注各自封顶后相加。前端「理论最高奖金」与
  服务端结算奖金都走同一条规则，超过时在投注栏打「封顶」角标。
  （`getPayoutLimit()` / `computePlanMetrics()` / `settleBet()`）

---

### 5.7.1 总进球赔率分布（`/odds-distribution`，不限时间）

赛果页回答「这场开了什么」，分布页回答「最低赔率到底有多容易中」。两件事共用 `match_result`，
但赔率快照只保留 120 天，所以赛果入库时先把该场最后一份总进球赔率**固化**到
`match_result.ttg_odds`（迁移 `0011`），再做全量聚合。

```mermaid
flowchart LR
  MS[(match_odds_snapshot<br/>120 天保留)] -->|赛果入库时取最后一份| CR[crawler results]
  CR --> MR[(match_result<br/>ttg_result + ttg_odds)]
  MR --> API[GET /api/odds-distribution]
  API --> PURE[src/ttg-distribution.mjs<br/>排序 / 排名 / 区间 / 汇总]
  PURE --> UI[四线分布图 + 排名图 + 最近样本]
```

- **样本**：所有 `ttg_result` 非空、且能拿到 8 个总进球选项赔率的场次；没有日期参数，不设时间窗。
- **赔率来源**：优先 `match_result.ttg_odds`；迁移前 / 爬虫尚未固化的行，回退到当前保留期内该场最后一份快照。
- **排名**：每场 8 个选项按赔率升序，中奖排名 = 严格更低的选项数 + 1；赔率并列共享排名。
- **四条分布**：最低 / 倒数第二低 / 第三低 / 中奖赔率的赔率区间直方图（固定区间，不随样本漂移）。
- **覆盖说明**：接口同时返回「有总进球赛果的场次」总数，前端显示 `117 / 231` 这类覆盖率，
  避免把「老场次没有赔率」误读成统计遗漏。
- **缓存**：单实例 5 分钟；页面不做 Keep-Alive（每次进入重新拉取），与赛果页一致。

> 当前样本（2026-10-30）：117 场，最低赔率命中 29.1%，落在前三低 63.2%，平均最低 3.39 /
> 平均中奖 6.27。样本会随赛果链路持续增长，页面不做时间截断。

---

### 5.7.2 开奖赔率对比（`closing`，只对比、不改奖金）

竞彩按**票面赔率**结算（下注时锁定，`payout` 就是实得奖金）。「我的投注」再展示一份
「按开奖赔率算这单值多少」的试算，方便看临场赔率变化对奖金的影响。

- **开奖赔率口径**：停售前最后一份官方赔率。赛果接口自带的 `h/d/a` 就是官方开奖赔率（胜平负），
  与快照的收盘值逐场一致，用它校验取数口径。
- **持久化**：快照只保留 120 天，所以赛果首次入库时把整包赔率固化到 `match_result.closing_odds`
  （迁移 `0012`），首写不覆盖；更早的行从保留期内快照回填。未固化的场次仍回退到最新快照，
  所以「待开奖」的腿能显示「最新赔率」。
- **不可比时不给数**：没有快照、或收盘让球盘口与下注时不同（`hhad.goalLine` 变了），该腿
  `closingOdds = null`；命中组合缺任何一条开奖赔率时 `closing.payout / diff` 直接 `null`，
  不拿票面赔率顶替——否则差额永远是 0，看起来像「没变化」。
- **开销**：结算需要的「赛果 + 开奖赔率」合并成一条 SQL（跨境库一次往返 2–4s）；
  `/api/bets/stats` 只算奖金、不查赔率；列表与统计在 handler 里并发执行。

```mermaid
flowchart LR
  MS[(match_odds_snapshot<br/>120 天保留)] -->|赛果入库时整包固化| MR[(match_result<br/>closing_odds)]
  MR --> Q[getSettlementContextByIds<br/>赛果 + 赔率 一次查询]
  BETS[(bet_leg<br/>odds / goalLine)] --> P[closing-odds.mjs<br/>pickClosingOdds]
  Q --> P
  P --> S[settlement.mjs<br/>payout + closing.payout]
  S --> UI[我的投注 / 详情弹层<br/>开奖 @x.xx · 按开奖赔率 y 元]
```

---

### 5.8 账号、登录方式与密码（微信 / 邮箱 / 验证码）

账号（`app_user`）与登录方式（`user_identity`）是两层：

```mermaid
flowchart LR
    U[app_user<br/>邮箱可空 · 密码可空] --> I1[user_identity<br/>email]
    U --> I2[user_identity<br/>wechat / wechat_mp]
    I2 -->|openid / unionid| W[微信开放平台]
    A[前端 /login] -->|start?mode=login| W
    B[前端 /account] -->|start?mode=bind + Bearer| W
    W -->|code + signed state| C[/api/auth/wechat/callback/]
    C --> T[(auth_ticket<br/>2 分钟 · 一次性)]
    C -->|302 ?ticket=| D[前端 /auth/wechat]
    D -->|POST session| E[正式会话 token]
```

密码是「可选升级项」，不是注册门槛——验证码登录即注册，之后再设置密码：

```mermaid
flowchart LR
    L["前端 /login<br/>验证码登录"] -->|"POST auth/code purpose=login"| M["发码<br/>不要求邮箱已注册"]
    M -->|"POST auth/login + code"| N{"邮箱注册过?"}
    N -->|否| O["建无密码账号<br/>+ email 身份"]
    N -->|是| P["已有账号"]
    O --> Q["会话 verified_by=code"]
    P --> Q
    Q --> R["前端 /account?setup=password"]
    R -->|"POST auth/password"| S["写入 scrypt 哈希<br/>吊销其他设备会话"]
    S --> V["下次 邮箱 + 密码 登录"]

    X["微信建的账号<br/>email = null"] -->|"POST auth/email + bind 验证码"| Y["补上邮箱"]
    Y -->|"POST auth/password"| S
```

设计要点：

- **一个账号多条身份**：邮箱注册的用户再绑微信，是给已有账号加一条 `wechat` 身份，投注记录不动；
  反过来微信首次登录没有邮箱，就直接建一个 `email = null` 的账号。
- **验证码登录即注册**：`purpose=login` 不要求邮箱已注册——验证码通过就证明邮箱归属，未注册时当场建号（`password_hash = null`）。
  前端拿到 `user.hasPassword === false` 就跳到 `/account?setup=password` 引导设置密码。
- **密码的三条授权规则**（`apps/api/src/handlers/auth.mjs` 的 `setPassword`）：
  1. 账号还没有密码 → 任意有效会话都能设置；
  2. 已有密码 + 会话是验证码登录建立的（`user_session.verified_by='code'`）→ 可以直接覆盖，这就是「忘记密码」的自助路径；
  3. 已有密码 + 其他会话（密码 / 微信登录）→ 必须验当前密码，或再收一条验证码。
  改完密码吊销该账号其他设备的会话，只留当前这枚（密码是长期凭据）。
- **微信账号要先绑邮箱**：密码登录的唯一标识是邮箱，所以 `email = null` 的账号调 `setPassword` 会得到 `400`；
  账号页让用户先走 `purpose=bind` 的验证码绑定邮箱，再设置密码。
- **state 自签名**：HMAC 里带 mode、渠道、绑定用户 id 与 10 分钟过期，不依赖服务端 session 存储，多实例也成立。
- **回调不直发 token**：URL 会进历史记录/日志，所以只放 2 分钟、一次性的 `auth_ticket`，前端换取正式会话后立即作废。
- **渠道可扩展**：`wechat_web`（开放平台扫码）与 `wechat_mp`（公众号网页授权）共用同一条回调与建号逻辑；
  以后接小程序/Apple 只是新增 `channel` 与一个 adapter（`apps/api/src/wechat.mjs`）。
- **未接入时给指引**：没配 `WECHAT_*` 时 `config` 返回 `enabled: false` 与 `missing`，登录页/账号页把按钮变成「接入步骤」弹层，不影响邮箱登录与投注。

### 5.9 投注推荐（服务端，`/api/recommendations`）

推荐算法在 Python 分析服务（`apps/analysis/app/recommend/`），Node 侧 `apps/api/src/recommend/` 是逐字段对拍过的回退实现。
旧实现是在浏览器里用同一份赔率反推 λ、再拿模型概率去和市场概率比大小，专挑差值最大的选项——
等于用同一份赔率跟自己打，必然在拟合噪声处「发现优势」，于是把 22.00 这种冷门串进 8 串 1（历史投注单全是未中）。

```mermaid
flowchart LR
    DB[(在售赛事 + 最新赔率)] --> M["幂法去水<br/>市场概率"]
    DB --> I["伤停 feed"]
    DB --> H["已完成比赛<br/>近况 / 主客场进球 / 对手失球"]
    M --> L["反推 λ<br/>胜平负 + 总进球"]
    I --> L
    H --> G["进球数据修正<br/>期望总进球（±25%）"]
    H --> LP["联赛近期场均进球<br/>（球队样本不足时 ±15%）"]
    G --> L
    LP --> G
    L --> P["Dixon-Coles 比分矩阵<br/>→ 胜平负 / 让球 / 总进球"]
    M --> B["融合 w ≤ 0.42"]
    P --> B
    B --> F["单选过滤<br/>市场概率 / 赔率带"]
    F --> C["串关风控<br/>≤3 场 · 总赔率 ≤8 · 单腿 ≤3.3"]
    C --> R[/api/recommendations/]
    DB2[(match_result + 赛前赔率)] --> T["同口径回测"]
```

要点：

- **市场是基准**：幂法去水（`p_i = (1/o_i)^k`，二分求 k）而不是比例归一。比例归一会把抽水按比例摊，
  系统性高估长赔——那正是旧推荐偏爱冷门的原因之一。
- **数据只做有界修正**：近况最多挪动 λ ±12%，伤停每缺 1 人 −3%（最多 −12%）；
  融合权重 `w = 0.06×样本数 + 伤停 0.04`，上限 0.42。没有近况的场次 `w≈0.02`，基本按市场走，不凭空造优势。
- **总进球按进球数据选，不是取最低赔率**：用主队主场场均进球、客队客场场均失球反推期望总进球，
  再和拟合 λ 按样本量融合（修正幅度夹在 ±25%）；两队主客场样本都不足时，用同联赛最近已结束比赛的
  场均总进球做先验（±15%，至少 8 场）。总进球选项由修正后的分布取概率最高的一个，理由里会写清
  「期望总进球 X（市场 Y）」或「本库缺少进球样本」——不再把市场最低赔率直接当成推荐。
- **风控硬约束**：只有单关 / 2串1 / 3串1；单腿赔率 ≤ 3.3（低概率玩法单关档 ≤ 4.5）、
  2串1 融合命中率 ≥ 26%、3串1 ≥ 15%、总赔率 ≤ 8；同联赛成串会被轻微降权。
- **宁可空着**：达不到门槛就返回空方案 + 每条被过滤的原因；比分 / 半全场直接不参与（方差太大）。
  未达门槛的候选可以在方案卡里「加入候选」补满 2/3 场再应用——手动串不享受自动风控结论，
  超出「总赔率 ≤8、命中率 ≥15%」时面板会标红提示。
- **自曝回测**：`match_result` × 开赛前最后一次赔率快照跑同口径回测（单场首选 / 2串1 模拟 / 长赔 / 赔率区间），
  把「高赔到底是什么水平」摆给用户看，而不是只给结论。
- **诚实标注**：方案同时给融合命中率与期望回报（`<1` 是常态，庄家抽水仍在），不宣称稳赚。

数据现状（2026-10 实测）：在售约 19 场都有五个玩法赔率；伤停 feed 覆盖当天 7 场；
官方近况 / 交锋 / 积分 feed 默认不抓（`crawl:details` 只取伤停，`--full` 才补齐），
所以「近况」多数时候来自本库已结束比赛（近两周 111 场，样本很薄），引擎按样本数量自动降低权重。

#### 5.9.1 分析服务（Python）与反向代理

推荐引擎与全部分析接口都已迁到 `apps/analysis`（Python + FastAPI）：

```
浏览器 ──同源 /api/**──▶ Next rewrite ──▶ apps/api (Node)
                                           ├── 非分析接口：自己处理（赛事/账号/投注/…）
                                           └── 分析接口：ANALYSIS_API_BASE ? 反向代理 → apps/analysis（Python）
                                                                        : 内联实现（迁移期回退）
```

- **接口形状完全一致**：两边都是 `{success, data}` / `{success:false, errorMessage}`，
  字段名、选腿、缓存放同一个位置；前端零改动。
- **回滚靠环境变量**：删掉 `ANALYSIS_API_BASE` 就回到 Node 内联实现，不用回滚代码；
  Python 侧故障时代理失败，Node 自动回退（响应头 `x-analysis-via: python` 表示这一跳走了 Python；
  `x-analysis-source` 仍表示快照来源，两者不要混用）。
- **已迁移的分析路径**：`/api/recommendations`、`/api/analysis/lottery`（`prediction` / `math_trend` / `dlt` / `ssq` / `kl8`）、
  `/api/venue-weather`、`/api/ai-analysis` 与 `/api/ai-parlay`（SSE 原样流式转发）都走 Python；
  代理只认路径，后续新增分析接口只需往 `ANALYSIS_PATHS` 里加一条。
- **对拍**：`npm run analysis:fixtures` 用 Node 引擎导出一批真实盘口的期望结果（提交在仓库里），
  `npm run analysis:test` 里 Python 必须给出同样的方案与选腿，概率差 < 5e-3（实测最大 5e-4，
  来自 λ 粗网格的浮点求和顺序）。
- **部署**：Vercel 项目 `ticai-analysis`（Python 运行时，`api/index.py` 暴露 ASGI app），
  `npm run deploy:analysis` 发布；Node 项目设 `ANALYSIS_API_BASE` 指向它。
- **Vercel rewrite 会丢路径**：函数里看到的 `path` 恒为 `/api/index`（`destination` 写 `/api` 也一样）。
  因此 `vercel.json` 用 `destination: "/api/index?__path=/$1"` 带上原路径，`app/main.py` 的
  `RewritePathMiddleware` 在 ASGI 层还原并摘掉 `__path`；回归测试在 `tests/test_middleware.py`。
- **Deployment Protection 必须关**：否则 Node 代理被 Vercel Authentication 挡住（401），只能回退内联。
- **线上验证**：`x-analysis-via: python` 是「这一跳真的走了 Python」的唯一判据；
  2026-10-29 实测生产链路（`https://yujun426.online/api/...`）：开奖分析 300ms、推荐 877ms、
  天气 2.1s（Manchester）、大乐透 377ms、自定义权重 `markov=3;w=60-20-22-14-10`、AI SSE 42 个事件。
- **测试命令**：`npm run analysis:test`（Python unittest：数学、风控边界、AI 提示词、rewrite 中间件、与 Node 对拍）。

#### 5.9.2 投注页「赔率接近」标注

分布页回答「最低赔率整体上多容易中」，投注页回答「这一场最低两档是不是咬得很紧、分析更偏谁」。
两者都复用推荐引擎，但投注页只取每场每玩法的**最低两个选项**：

```mermaid
flowchart LR
  P[投注页 /] -->|"GET /api/match-signals?pool=ttg"| H[handlers/match-signals.mjs]
  H -->|slate + injuries + finished| E[recommend/engine.mjs]
  E --> S[recommend/signals.mjs<br/>最低两档 / 差 ≤8% / 融合概率]
  S -->|"signals[]"| UI[选项 ≈ 角标 + 蓝框分析偏向 + 说明]
```

- **只标最低两档**：总进球 6/7 球这类尾部选项经常只差 0.1，但对比赛走势没有意义；
  最低 / 倒数第二低才是用户能理解的「接近」。
- **阈值 8%**：`(第二低 − 最低) / 最低 ≤ 0.08` 才标；2026-10-30 实测 54 场在售里 18 场触发。
- **偏向不是「谁赔率低选谁」**：用引擎的 `blendP`（市场去水概率 + 双方近况 / 伤停修正）比较；
  近况样本 ≥3/3 时写「模型偏向」，样本少时降级为「分析略偏」，页面图例的 tooltip 有说明。
- **覆盖玩法**：had / hhad / ttg；比分、半全场没有概率模型，不硬标。
- **混合过关**：TTG 标注在展开后的「总进球」区块里；未展开时按钮上带一个 `≈` 提醒。
- **前端**：`useMatchSignals` 按玩法 + `dataAsOf` 拉取，60 秒服务端缓存；失败静默不标，不影响投注。
- **实现位置**：该接口不进入 `ANALYSIS_PATHS`，直接复用 Node 端 `recommend/engine.mjs`（与 Python 对拍的同一套口径），
  只读、轻量，不生成方案也不跑回测；`/api/recommendations` 仍按原路径走 Python。
- **测试**：`match-signals.test.mjs` 6 个用例（阈值、同赔、让球标签、缺项、signalsOnly 不返回方案）。

### 5.10 彩票选号投注（排列3 / 排列5 / 七星彩 / 大乐透 / 双色球 / 快乐8，支持直选 / 组选 / 复式 / 胆拖）

足球投注是「场次 × 选项」存 `bet_leg`；彩票是「一组号码 × 倍数」，没有场次。为了复用列表、统计、
删除与「我的投注」，在 `bet` 上扩展字段而不是再造平行表（迁移 `0009_lottery_bets.sql`）：

| 列 | 说明 |
| --- | --- |
| `kind` | `football`（默认）/ `lottery` |
| `lottery_game_no` | 彩票 `game_no`（`35` / `350133` / `04` / `85` / `ssq` / `kl8`） |
| `lottery_numbers` | 直选：`{"play":"direct","main":[[1,2],[5],[4],[4],[8]],"extra":[]}`；排列3 组选3：`{"play":"group3","main":[1,2],"extra":[3]}`（重号 / 单号）；组选6：`{"play":"group6","main":[1,2,4],"extra":[]}`；大乐透：`{"play":"normal","main":[1,6,10,15,32,33],"extra":[3,8,9]}`；双色球：`{"play":"normal","main":[3,9,16,20,25,30],"extra":[5,11]}`；快乐8：`{"play":"select","pick":5,"main":[…5 个…],"extra":[]}`；胆拖另带 `"method":"dantuo","dan":{"main":[…],"extra":[…]}`，`main` / `extra` 为拖码 |
| `units` / `amount` | 注数（含倍数）与金额；单张最多 1000 注（2000 元） |

**玩法与注数**（`apps/api/src/lottery-settlement.mjs`）：`numbers.play` 表示玩法（缺省按彩种补齐），`method` 表示普通 / 胆拖；单式就是「每位 1 个数字 / 前区 5+后区 2 / 红球 6+蓝球 1 / 选十 10 个」的特例。

- 排列3：`direct` 直选每位可多选，注数 = 各位长度乘积；`group3` 组选3 分重号池 / 单号池，注数 = 重号数 × 单号数（两池不能相同）；`group6` 组选6 从 3 个以上不同数字中取 3 个，注数 = `C(号码个数,3)`；
- 排列5 / 七星彩：只有 `direct` 直选，每位可多选，注数 = 各位长度乘积；七星彩**前六位 0–9、末位 0–14**；
- 大乐透：普通投注前区至少 5 个（最多 35）、后区至少 2 个（最多 12），注数 = `C(前区,5) × C(后区,2)`；胆拖每区 `C(拖码, 单式 − 胆码)`，至少一区有胆码，无胆码的区必须正好按单式个数选（前区 5 个 / 后区 2 个），有胆码的区胆码+拖码需多于单式个数；
- 双色球：普通投注红球至少 6 个（最多 33）、蓝球至少 1 个（最多 16），注数 = `C(红球,6) × C(蓝球,1)`；胆拖红球必须 1–5 个胆码、红球胆码+拖码至少 7 个，蓝球可从 1 个起复式，注数 = `C(红拖, 6 − 红胆) × 蓝球个数`；
- 快乐8：`select` 选一~选十（`pick` 1–10），注数 = `C(号码个数, 选几)`；选二~选十支持胆拖（至少 1 个胆码、胆码+拖码多于选几），注数 = `C(拖码, 选几 − 胆码)`；
- 金额 = 2 元 × 注数 × 倍数；超过 1000 注直接 `400`，前端也会提前禁用保存并提示。

**写入**：`POST /api/bets` 带 `kind: "lottery"` 走 `createLotteryBet`（`apps/api/src/repos/bets.mjs`）。
服务端重新校验并归一化号码（位次顺序保留、号码池排序去重、胆码与拖码互斥），不信任前端传来的注数/金额；
标题按「`彩种 [玩法] [胆拖] 复式 N 注`」或单式的号码文本生成。`numbers.play / method / pick / dan` 跟着 `lottery_numbers` 一起存 jsonb，不新增迁移。

**判定**：读单时取 `placedAt` 之后该彩种的第一场开奖（`lottery_draw`，开奖时间缺失时按开奖日 21:00 兜底）：

- 排列3：直选逐位全中记「直选」；组选3 开奖号码恰有两位相同且重号 / 单号都在所选池中；组选6 开奖三位各不相同且都在所选号码中；豹子 / 形态不符直接 `lost`；
- 排列5 / 七星彩：逐位比对，全中记一等奖，否则 `lost`（七星彩低奖项规则未建模，只精确判全中）；
- 大乐透 / 双色球：按官方奖级，用 `zoneWays`（命中组合数 × 未命中组合数）统一算复式与胆拖的各奖级中奖注数；
  大乐透九奖级、双色球六奖级，如「一等奖 1 注 / 二等奖 2 注 …」；
- 快乐8：选一~选十按各自奖级表（选十 10/9/8/7/6/5/0、选九 9/8/7/6/5/4/0 …），复式 / 胆拖同样逐奖级汇总注数；
- 浮动奖金不代算，`payout` 恒为 `0`，`lottery` 里带 `draw`、`hits`、`matchedMain`、`matchedDanMain`、`winningUnits`、`tiers`、`play`、`playLabel`、`method`、`pick`，
  前端展示「以官方公告为准」。

**前端**：`/history` 工具栏的「选号投注」打开 `LotteryBetPanel`（默认当前彩种，弹层顶部可切彩种）：
- 彩种：排列3 / 排列5 / 七星彩 / 大乐透 / 双色球 / 快乐8；`/history` 也新增排列3 tab，开奖历史与位次型分析快照走同一套 `prediction` 管线；
- 玩法：排列3 有直选 / 组选3 / 组选6 三个 tab；大乐透 / 双色球在「普通 / 胆拖」间切换；快乐8 先选选一~选十，再选普通 / 胆拖（选一不提供胆拖）；
- 选号：直选是位次矩阵，组选3 是重号 + 单号两排（互斥），组选6 / 胆拖是数字池网格；胆码与拖码互斥，胆码数量超限时提示；实时显示注数、倍数与金额，超过上限禁用保存；
- 「我的投注」按 `play` / `method` 渲染：直选复式按位次分组（`1,2 | 5 | 4 | 4 | 8`）、组选3 标重号 / 单号、胆拖标「胆 / 拖」、双色球红蓝 / 快乐8 绿色区分；命中位置 / 号码标绿，中奖时显示中奖注数与奖级，命中口径按玩法区分（组选、选几、位次）。

**一键投注（2026-11-11）**：大乐透 / 双色球 / 快乐8 推荐卡右上角的 `LotteryQuickBetButton`
只提交主推单式（大乐透 5+2、双色球 6+1、快乐8 选十 10 码），1 注 2 元；保存后跳到「我的投注」可整卡截图。
复式池（如双色球 12+4 = 3696 注）超过单张上限，仍走「选号投注」手动选。

**组合参考（直选单式）复选 + 逐号加注（2026-12-19，扩展 2026-11-04 的一键加注）**：「组合参考」每个号码前有复选框
（默认全选，可单独取消或点「全选」在全部未加注号码之间切换），号码后跟一个「加注」按钮直接投这一注
单式（2 元）；右侧 `LotteryAutoBetButton` 的「加注所选 N 注」只提交勾选了且还没加注的号码，
同时把勾选的各组各存一张票（2 元/注），免去照着号码手输。组合参考在服务端是拼接串
（排列五 `72097`；七星彩末位 0–14，落到 10–14 时是 `12345614`），
`src/domain/lotteryMeta.ts` 的 `splitPositionalCombination` 按「前 n-1 位各取一个字符、剩下全给末位」
拆回每位号码再按位次上限校验，拆不出来的组不参与加注。单号加注提交 1 个 `POST /api/bets`，
批量按所选并发提交。已成功的号码记在组件状态里并从复选中移除（显示「已加注」），失败的保留勾选，
重试只补失败的那几组，连点 / 断网重试都不会重复投注；`combinationChoices.ts` 的纯函数负责复选切换、
全选 / 半选状态与排除已加注（测试：`tests/web/combinationChoices.test.mjs`）。
组合签名（彩种 + 号码串）变化时清零复选与已加注。未登录点击单号 / 批量加注都会直接跳登录页（`from=/history`）。

**排列三按玩法推荐（2026-12-19）**：`LotteryPlayRecommendations` 仅在 `activeGame === 'pl3'` 时显示三个玩法标签，
数据由 `src/features/bets/playRecommendations.ts` 从同一份分位候选（`analysis.positions[].picks` / `candidates`）
展开，不新增服务端算法，也不改推荐命中归档：

- 直选复式：每位 Top3 合成一张 27 注复式票（54 元），payload 为
  `{ play: 'direct', main: [[...], [...], [...]] }`；单张 `units = 27`，金额按 units 计算。
- 组选6：把 3×3×3 的 Top3 展开里三位各不相同的结果升序归一、同组保留最高分去重，按分数取前 `combinationLimit`（默认 6）组；
  payload 为 `{ play: 'group6', main: [三个升序数字] }`。
- 组选3：展开里恰有两位相同的结果归成「重号 + 单号」，同组保留最高分去重，按分数取前 6 组；
  payload 为 `{ play: 'group3', main: [重号], extra: [单号] }`。

三个标签共用 `LotteryTicketList`（从原 `LotteryAutoBetButton` 抽出的通用复选加注列表）：每张票带 `units`，
支持复选、逐项直接加注和「加注所选 N 注」；已加注从复选移除并显示「已加注」，失败保留勾选可重试，未登录仍跳登录页。
三个面板都保持挂载、用 `hidden` 切换，切回某玩法时已加注状态还在；推荐票内容（id / units）变化时整块重新挂载清零。
纯函数测试在 `tests/web/playRecommendations.test.mjs`。排列5 / 七星彩只有直选单式，继续显示「组合参考」，不显示这三个标签。

**同类同期合并 + 合并卡截图（2026-11-02）**：

- 合并键 = `彩种 + 状态 + 开奖批次`；开奖批次已开奖用真实 `draw.issue`，待开奖用
  `src/domain/lotterySchedule.ts` 按彩种开奖日估算的目标日期（排列3/排列5/快乐8 每日、七星彩周二/五/日、
  大乐透周一/三/六、双色球周二/四/日，21:00 截止）。同一批次的票即使夹着别的彩票单也归到同一张卡；足球单不参与合并。
- 合并只影响展示：顶部统计、删除、`/api/bets` 仍按单张 `bet` 计数；合并卡的「删除」会逐张删除本批。
- 每张合并卡有「截图」：`html2canvas` 截整张卡（隐藏操作按钮、保留合计与落款），
  右下角复用 `SnapshotOverlay` 预览/保存；不改变原方案截图链路。双色球/快乐8 的合并卡同样支持。
- 读单性能：`hydrate` 原来每张彩票单一次 `loadNextDraw`（10 来张就是 10 来次跨境往返，实测 ~9.5s）；
  现在一次取「涉及的彩种、最早投注之后」的全部开奖，再在内存里为每张票找下一期（实测 ~3s）。
  同时把 `draw_date` 在 SQL 里 `to_char` 成 `YYYY-MM-DD`，修掉前端显示 `Sat Oct 31` 的问题。

**已知限制**：七星彩部分命中奖级、大乐透追加投注、排列3 和值 / 跨度 / 包胆等衍生投注、浮动奖金金额都不在这里计算，避免给出错误的注数或钱数。

---

## 6. 接口契约（`apps/api` / `apps/analysis`）

> 2026-10-23 起接口实现位于 `apps/api`，`server/` 与 `api/` 已删除。
> **完整契约（参数、响应示例、SSE 协议、错误码、字段双写）以 [docs/api.md](api.md) 为准**。
> 本章只做分组速查。
>
> 2026-10-29 起「分析类」接口（推荐 / 开奖分析 / 天气 / AI 单场与串关）的实现在 `apps/analysis`（Python），
> `apps/api` 只做反向代理（`ANALYSIS_API_BASE`）；代理成功时响应头带 `x-analysis-via: python`，
> 连不上或超时则回退 Node 内联实现（不带该头）。

| 分组 | 路径 | 数据来源 | 缓存 |
| --- | --- | --- | --- |
| 赛事 | `GET /api/matches` | 数据库（爬虫写） | 15 s |
| 开奖 | `GET /api/history` | 数据库 | 60 s |
| 开奖分析 | `GET /api/analysis/lottery`、`GET /api/analysis/lottery/snapshots`（Python） | 数据库（爬虫开奖后预算的快照） | 同一期不变：`s-maxage=900`；落后开奖时 60 s |
| 逐期归档 | `GET /api/analysis/lottery/track`（Node，读归档表） | 数据库（`lottery_prediction_track`，爬虫开奖后增量补/首次回填） | 已到最新 5 min；落后开奖 60 s；本次补算不缓存 |
| 推荐命中 | `GET /api/analysis/lottery/hits`（Node，读归档表） | 数据库（`lottery_recommendation_track`，爬虫开奖后增量补/首次 `track:hits`） | 已到最新 5 min；落后开奖 60 s；本次补算不缓存 |
| 赛果 | `GET /api/results` | 数据库 | 30 s |
| 赔率分布 | `GET /api/odds-distribution` | 数据库（`match_result.ttg_odds`，回退赔率快照） | 5 min |
| 赔率接近 | `GET /api/match-signals` | 数据库（赔率 + 近况 + 伤停，复用推荐引擎） | 60 s |
| 对战详情 | `GET /api/match-detail` | 数据库 | 无（按场次） |
| AI | `POST /api/ai-analysis`、`POST /api/ai-parlay`（Python）、`POST /api/ai-chat`（Node 遗留） | 数据库 + DeepSeek | 无（SSE） |
| 认证 | `POST /api/auth/code` `/register` `/login` `/logout`、`GET /api/auth/me` | 数据库 + Resend | 无 |
| 账号安全 | `POST /api/auth/password`（设置 / 修改密码）、`POST /api/auth/email`（绑定邮箱） | 数据库 + Resend | 无 |
| 投注推荐 | `GET /api/recommendations`（`pool=had\|hhad\|ttg\|mixed`、`scope=today\|all`，Python） | 数据库（赔率 + 伤停 + 历史战绩） | 60 s（回测 10 min） |
| 身份 | `GET /api/auth/identities`、`DELETE /api/auth/identities/:provider` | 数据库 | 无 |
| 微信 | `GET /api/auth/wechat/config` `/start` `/callback`、`POST /api/auth/wechat/session` | 微信开放平台 | 无 |
| 投注 | `GET/POST /api/bets`、`GET /api/bets/stats`、`GET/DELETE /api/bets/:id` | 数据库 | 无（实时结算） |
| 代理 | `GET /api/horoscope` `/api/weather` `/api/ip`（Node）、`/api/venue-weather`（Python） | 聚合数据 / DeepSeek + Open-Meteo | 10 min / 10 min / 30 min / 城市 7 天 · 天气 20 min |
| 运维 | `GET /api/health`、`GET /healthz` | 数据库 / — | 无 |

> `/api/history` 的库在 Neon（新加坡，`ap-southeast-1`）。`apps/api` 已把开奖与奖级合并为一次查询、彩种元数据做进程内缓存，连接池空闲保留 30 分钟（`DATABASE_IDLE_TIMEOUT_MS` 可调），本地/VPS 入口启动时预热并每 4 分钟 `select 1` 保活（`DATABASE_KEEPALIVE_MS` 可调，0 = 关闭）。响应头 `Server-Timing` 会给出 `db / resolve / reshape / app` 分段耗时。实测 SQL 执行 8–11ms，请求慢主要在跨境建连（2–4s）与每次 DB 往返（0.2–0.6s）；Neon 池化端点 + 就近区域比原来的 Prisma Postgres 明显快，Vercel 冷启动仍然建议保留池化入口。

响应形态三类：

- **体彩信封原样透传**：`{ success, errorCode, errorMessage, value }`（`/api/matches`、`/api/history`，前端 `sportteryApi` 逻辑不变）。
- **统一信封**：`{ success, data }` 或 `{ success:false, errorMessage }`（赛果/详情/认证/投注/天气/AI 非流式）。
- **SSE**：`/api/ai-analysis` 与 `/api/ai-parlay` 传 `stream: true` 时返回 `text/event-stream`，事件为 `meta` / `reasoning` / `content` / `done` / `error`。

比赛 AI 分析链路：`MatchPoolList` → `useMatchAiAnalysis` → `GET /api/venue-weather`（DeepSeek 解析主队城市 + Open-Meteo 天气）
→ `analysisApi` → `POST /api/ai-analysis`（SSE）→ DeepSeek。城市解析失败时返回 `available:false`，分析继续但注明天气缺失。
方案 AI 链路：`PlanModal` → `useParlayAiAnalysis` → `parlayApi`（只包含已选场次）→ `POST /api/ai-parlay`（SSE）→ DeepSeek；
按「玩法 + 过关方式 + 场次 + 选项」缓存，关闭时 abort。
服务端在首个增量前不写响应头，因此参数/鉴权/限流错误仍按普通 JSON 错误返回；结果按 `pool:matchId` 缓存在页面内存。
关闭浮层时前端 `AbortController` 取消请求，API 在 `res` 的 `close` 事件里同步中止 DeepSeek 上游；天气查询最多等 15s，超时按缺失处理。

错误约定：参数非法 `400`、未登录 / token 失效 `401`、明文 HTTP 认证请求 `403`、请求体过大 `413`、方法不允许 `405`、未知接口 `404`、上游失败 `502`、上游超时 `504`、缺密钥 / 库不可用 `503`、限流 `429`。

安全姿态：

- 密钥仅存在于服务端 `.env`；构建产物中**已确认不含任何密钥**（`npm run check:secrets` 在 pre-commit 再扫一遍）。
- 默认只监听 `127.0.0.1`；CORS 白名单支持 `GET,POST,DELETE,OPTIONS`，留空 = 仅同源。
- 入参全部白名单/类型校验，不透传任意 query。
- 密码登录：认证接口在公网明文请求下返回 `403`；库里只存 scrypt 哈希；登录/注册/改密有 IP 与邮箱维度限流。
- 会话：30 天不透明 Bearer token，服务端只存 sha256；`/api/bets*` 一律要求登录，越权按 `404`。
- 密码变更：没有密码时任何有效会话都能设置；已有密码必须验当前密码，只有「验证码登录」建立的会话（`user_session.verified_by='code'`）可以免当前密码重设；改完吊销该账号其他会话。
- AI 接口有单实例内存限流（默认 10 次/分钟/IP），`/api/venue-weather` 另有 20 次/分钟/IP 限流；城市解析与天气都缓存。
- ⚠️ 赛事 / 开奖 / 赛果等只读接口仍**没有鉴权与限流**：对外暴露时配额可能被刷，建议前置网关或在 API 增加限流。

---

## 7. 持久化与缓存

| 存储 | key / store | 写入方 | 内容 | 生命周期 |
| --- | --- | --- | --- | --- |
| IndexedDB | `ticai` → `history_meta` / `history_draws` | `historyService` | 全量开奖条目 + 同步元数据（上限 2 万条） | 持久，按 issueOrder 裁剪 |
| localStorage | `ticai.auth` | `authStore`（zustand persist） | 登录 token + 用户资料 | 30 天会话，退出即清 |
| localStorage | `ticai:ai-analysis:*` | `aiAnalysisCache` | 单场 / 串关 AI 结果 | 3 小时 TTL |
| localStorage | `ticai.entertainment-disclaimer.hidden.v1:<path>` | `disclaimerPreferences` | 每个路由的免责弹层「不再提示」 | 永久 |
| localStorage | `ticai:history-cache:v1` | 旧版本 | 仅剩迁移来源，迁移成功后删除 | 一次性 |
| localStorage | `ticai_counter_value` | `counterService` | 单个数字（死代码） | 永久 |
| 内存 | `cacheByGame`（Map） | `historyService` | 会话内权威缓存 | 页面刷新即丢 |
| 内存 | `matchStore.poolCache` | `matchStore` | 5 个玩法池 `{loading,error,cards,fetched}` | 刷新即丢 |
| 内存 | 组件 state | `HomePage` | 选择态、弹层、截图 dataURL | 卸载即丢 |

### 7.1 服务端数据库（PostgreSQL）

体彩数据不再实时透传，改为"爬虫写库 → API 读库"。数据库是三件事的唯一交汇点：

```mermaid
flowchart LR
    C[爬虫<br/>竞彩赛程·赔率·赛果 / 开奖 / 伤病·阵容] -->|幂等 upsert| DB[(PostgreSQL)]
    DB -->|读库 + 重组旧响应形状| API[API<br/>Vercel]
    API -->|/api/matches /api/history| WEB[前端<br/>Vercel]
    WEB -.->|不再直连| SPORTTERY[体彩 webapi]
```

| 域 | 表 | 写入方 | 保留策略 |
| --- | --- | --- | --- |
| 彩票 | `lottery_game` / `lottery_draw` / `lottery_prize_level` | 开奖爬虫（4 个彩种） | 永久 |
| 分析 | `lottery_analysis_snapshot` | 开奖后由爬虫算（API 缺失时兜底现算） | 永久（每期 × 每参数一条，单条 ~11 KB） |
| 逐期归档 | `lottery_prediction_track` / `lottery_prediction_track_stat` | 开奖后由爬虫增量补（首次 `npm run track:backfill`） | 永久（三彩种合计 18 851 行 ≈ 30 MB 含索引；每行 JSON 约 1.2 KB；stat 每彩种约 19 KB） |
| 足球 | `league` / `team` / `team_alias` / `match` / `match_odds_snapshot` | 赛程爬虫 + 赛果爬虫 | 赔率快照 120 天 |
| 赛果 | `match_result`（含固化的 `ttg_odds` / `closing_odds`） | 赛果开奖爬虫 | 永久（按 sporttery_match_id 幂等覆盖；TTG / 全玩法收盘赔率首写不覆盖） |
| 补充 | `player` / `injury` / `match_lineup` / `match_lineup_player` | 自建爬虫 | 阵容每队只留最近 1 场 |
| 映射 | `external_ref` | 人工确认后写入 | 永久 |
| 账户 | `app_user` / `email_code` / `user_session` | API（登录链路） | 会话 30 天，验证码 10 分钟（用途 `register` / `login` / `bind`）；会话记 `verified_by` |
| 身份 | `user_identity` / `auth_ticket` | API（登录/绑定链路） | 身份永久；票据 2 分钟一次性 |
| 投注 | `bet` / `bet_leg` | API（登录用户） | 永久（用户删除即级联删除） |
| 可观测 | `crawl_run` | 每条爬虫链路 | 30 天 |

共 28 张表 + 5 个视图（`match_side` / `match_odds_latest` / `lottery_analysis_latest` / `lottery_prediction_track_latest` / `lottery_recommendation_track_latest`）。

生产实例（2026-11-22 起）：**Neon PostgreSQL 18.7，区域 `ap-southeast-1`（新加坡）**，应用统一用池化连接串
`postgresql://…-pooler.c-2.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require` + `DATABASE_SSL=1`。
迁移执行器（advisory lock）与 `pg_dump` / `psql` 走直连主机名（去掉 `-pooler`），避免事务级池化吃掉会话级锁。

本地开发 / 备份可以用 `scripts/local-db.ps1` 起一个**独立的 PostgreSQL 18 实例**：
数据目录 `.tmp\pgdata18`，`127.0.0.1:55432`，trust 认证、只监听本机，和系统里 5432 那个服务互不影响；
换库、搬家（`db:migrate` → `pg_dump --data-only` → `psql` → 改 Vercel 环境变量 → 重新部署）的完整步骤见 [db/README.md](../db/README.md)。

关键设计：

1. **只入库竞彩赛事**：`match.sporttery_match_id` 必填且唯一，第三方数据只 UPDATE 字段、不 INSERT 行，避开跨源实体消解。
2. **比分与半场比分单列**，`htft` 是存储生成列（`h/d/a × h/d/a`），半全场分布可直接分组统计；`match_side` 视图把主客方向拉平，并用 `translate(htft,'ha','ah')` 翻转客队视角。
3. **赔率快照按 `content_hash` 去重**，内容不变不写行，是唯一需要保留策略的表。
4. **`crawl_run` 是数据新鲜度的唯一来源**，API 用它回答"当前数据是多少分钟前的"，而不是猜上游。

实现与运维细节见 [db/README.md](../db/README.md)。

### 7.2 独立 API 服务（`apps/api`）

全部接口收敛到 `apps/api`：零框架、零构建，只依赖 `pg`。同一份 `createApp()` 同时给本地/VPS 的 `node:http` 和 Vercel 函数使用，不存在两套实现。

| 接口 | 数据来源 | 说明 |
| --- | --- | --- |
| `/api/matches` | 数据库 | 库 → 体彩 `matchInfoList` 信封；忽略 `poolType`，一次返回全部玩法 |
| `/api/results` | 数据库 | 赛果开奖：比分 + 五个玩法结果（`had/hhad/ttg/crs/hafu`），按**期（销售日）**筛选、按期内场次号升序，并返回最近 24 期的切换条 |
| `/api/odds-distribution` | 数据库 | 不限时间的总进球赔率分布：最低 / 倒数第二低 / 第三低 / 中奖赔率 + 中奖排名；优先读赛果固化的 `ttg_odds` |
| `/api/match-signals` | 数据库 | 投注页「赔率接近」：每个玩法取最低两档，差 ≤8% 才标；融合概率决定分析偏向，复用推荐引擎的近况/伤停修正 |
| `/api/history` | 数据库 | 库 → `{list,pageNo,pageSize,pages,total}`；金额字段同时输出上游真名与历史误用名 |
| `/api/match-detail` | 数据库 | 对战详情 7 个板块（交锋/伤停/近况/未来/特征/积分/射手），**缺失返回 null、空分组保留空数组，并列出 `missing`** |
| `/api/auth/code` `/register` `/login` `/logout` `/me` | 数据库 + Resend | 邮箱验证码 / 密码登录，Bearer 不透明 token，服务端只存 sha256 |
| `/api/auth/identities`、`/api/auth/wechat/*` | 数据库 + 微信开放平台 | 微信扫码/网页授权；回调只发一次性 ticket，前端换会话；未配置时前端展示接入步骤 |
| `/api/bets`、`/api/bets/stats`、`/api/bets/:id` | 数据库 | 保存投注快照、按玩法筛选、实时结算（读 `match_result`） |
| `/api/ai-analysis` | 数据库 + DeepSeek | **只收 `matchId` + `pool`**：服务端装配提示词、官方数据、天气，SSE 先发 `meta` 再流式输出（Python 实现，Node 保留同口径回退） |
| `/api/ai-parlay` | 数据库 + DeepSeek | 只收选中的场次与选项，服务端补赔率/伤停并复用单场缓存（Python 实现） |
| `/api/horoscope` `/api/weather` `/api/ip` | 聚合数据 | 代理 + TTL 缓存 |
| `/api/venue-weather` | DeepSeek + Open-Meteo | 城市解析 + 天气 |
| `/api/ai-chat` | DeepSeek | `stream:true` → SSE |
| `/api/health` `/healthz` | 数据库 / — | readiness（库不通 503）与 liveness 分离 |

关键约定：**响应形状保持与旧实现一致**，前端 `matchService` / `historyService` 无需感知库结构；生产环境前端走同源 `/api`，由 `next.config.ts` 的 rewrite 转到 `ticai-service`，需要直连时才设置 `NEXT_PUBLIC_API_BASE`。

前端 AI 分析在打开面板时由服务端并行装配 `/api/match-detail` 的伤停、历史交锋、近期战绩、联赛排名与射手（提示词与上下文在 `apps/analysis/app/ai/`，Node 侧 `apps/api/src/ai/` 为同口径回退），接口不可用时静默降级，**不改变原有行为**；数据缺失时提示词明确写「缺失，不要编造」，而不是交给模型猜。

### 7.2.1 Python 分析服务（`apps/analysis`）

分析接口的唯一实现（Node 侧保留同口径回退），部署在 Vercel 项目 `ticai-analysis`。

| 接口 | 说明 |
| --- | --- |
| `GET /api/recommendations` | 推荐引擎：幂法去水 → 泊松 / Dixon-Coles → 有界 λ 修正 → 单关 / 2串1 / 3串1 风控 + 同口径回测 |
| `GET /api/analysis/lottery` | 开奖分析快照（`kind=prediction\|math_trend\|dlt`，支持 `order=` 与 `w=` 自定义权重） |
| `GET /api/analysis/lottery/snapshots` | 快照巡检：各彩种最新快照、样本期数与 `stale` |
| `GET /api/venue-weather` | DeepSeek 解析主队城市 + Open-Meteo 天气（按 IP 限流 20 次/分） |
| `POST /api/ai-analysis`、`POST /api/ai-parlay` | 单场 / 串关 AI 分析，SSE：`meta → reasoning/content → done / error` |
| `GET /healthz` | 健康检查（`service` / `uptimeSeconds` / `envLoaded` / `databaseConfigured`） |

> `GET /api/analysis/lottery/track`（逐期归档）与 `/api/analysis/lottery/hits`（推荐命中）
> **不在 Python 侧**：写入方是爬虫（Node），读接口由 `apps/api` 直接查归档表，
> 避免给 Python 服务增加一条写库链路；
> 打分仍复用冻结的 Node 回退（与 Python 对拍），只做 walk-forward 展开，不新增算法。

- 入口 `api/index.py` 只暴露 ASGI；`app/main.py` 挂 `RewritePathMiddleware` 还原 Vercel rewrite 丢掉的原始路径。
- 部署：`npm run deploy:analysis`（`apps/analysis/vercel.json`：函数 1024 MB / 60s，rewrite `?__path=/$1`）；
  环境变量 `DATABASE_URL` / `DATABASE_SSL` / `DEEPSEEK_API_KEY`，**必须关闭 Deployment Protection**，否则 Node 代理 401。
- 对拍与测试：`npm run analysis:fixtures` 导出夹具，`npm run analysis:test` 跑 50 个用例
  （开奖分析全量逐字段 0 差异、推荐最大概率差 5e-4、AI 提示词逐字节一致）。
- 回滚：删掉 Node 项目的 `ANALYSIS_API_BASE` 并重新发布 API，即回 Node 内联实现。

### 7.3 独立爬虫（`apps/crawler`）

与主应用、API 都隔离：自己的 `package.json`、自己的进程，不 import 任何应用代码，只写数据库。

```
体彩 webapi ──▶ apps/crawler ──写──▶ PostgreSQL ──读──▶ apps/api ──▶ 前端
```

| 任务 | 数据源 | 写入 | 频率 |
| --- | --- | --- | --- |
| `matches` | 体彩 | `league` / `team` / `match` / `match_odds_snapshot` | 每 30 分钟（销售时段内） |
| `results` | 体彩赛果开奖 | `match_result` + 回写 `match` 比分 + 固化总进球 / 全玩法收盘赔率 | 每 30 分钟；没有待开奖比赛时自动跳过 |
| `history` | 体彩 | `lottery_draw` / `lottery_prize_level` | 每 3 小时 |
| `details` | 体彩 | `injury` / `player` / `match_feed` | 每 3 小时（默认抓全部 7 源） |
| `lineups` | ESPN | `match_lineup` / `match_lineup_player` / `player` | 每 20 分钟，赛前 2.5 小时窗口 |
| `expire` | —（纯本地） | `match.sell_status` | 每 30 分钟 |
| `official` | 体彩 | 上面几类官方数据 | **每天 09:00**（开盘前预热） |
| `draws` | 体彩 + 福彩 | `lottery_draw` / `lottery_prize_level` | **每天 21:45 + 22:10 兜底**（只抓排列5 / 大乐透 / 双色球，开奖后 20 分钟内入库） |

调度规则（`daemon.mjs`）：

- **销售时段闸门**：平日 11:00–22:00、周末 11:00–23:00（北京时间）。非销售时段盘口不变，`matches` / `details` 直接跳过；`lineups`（ESPN，不发体彩请求）、`history`、`results` 与 `expire` 不受限。
- **开盘补跑**：被闸门跳过时按开盘时刻排一次性定时器，11:00 立刻抓一轮，不用等下一个 30 分钟周期。
- **双车道队列**：`high`（expire / matches / results / lineups / draws）与 `low`（history / details / official）各自串行、互不阻塞——同车道内跨境写库延迟高，并发只会互相抢连接；跨车道分开是为了不让一轮 14 分钟的 `details` 挡住 30 分钟的赔率与 21:45 的开奖。上一轮没跑完时同一任务不会重复入队。
- **任务超时**：每个任务有单轮超时（high 2–10 分钟、low 20–40 分钟）；超时会 `abort` 任务级 `AbortSignal`（`http.mjs` 的 `fetchJson` 不再重试、`sleep` 立刻结束）并释放车道；超时后底层还没落地的任务记为"僵尸"，它结束前不再排同名任务，超过再加一个超时窗口仍未结束则强制放行。
- **已开赛兜底**：体彩在结算前仍会返回已开赛的比赛，`matches` 写库时按 `kickoff_at <= now()` 一律记 `closed`，否则会把 `expire` 的结果改回在售。
- **跨零点日期**：`businessDate` 是销售日，凌晨场次的真实比赛日在元素 `matchDate` 上；`kickoff_at` 用 `resolveMatchDate` 拼日期。只按销售日拼会把凌晨场次提前 24 小时，上面那条兜底会连带把在售状态和阵容一起藏掉。
- **崩溃自愈**：`scripts/crawl-supervisor.mjs`（`npm run crawl:supervised`）包一层子进程，`daemon.mjs` 任何原因退出都按 5s→60s 退避重启，日志仍写同一份 stdout。2026-11-03 的停更就是没有这层：`matches` 跨境写库时连接被上游重置（`write ECONNRESET`），借出中的 `pg` Client 在无监听器的情况下 `emit('error')`，Node 按未捕获异常直接退出，之后一整天无人写库。
- **借出连接必须挂 error 监听**：连接池只兜住「空闲连接」的 `error`；`pool.connect()` 借出的 Client 一旦被断开，没有监听器就会带走整个进程。`db.mjs` 给每个借出 Client 挂一次监听（只记日志，失败仍由本次 query 的 reject 返回），并在回滚也失败时用 `release(error)` 销毁坏连接而不是放回池里。
- **中断记账收尾**：启动时把 10 分钟前还停在 `running` 的 `crawl_run` 标成 `failed`（`failOrphanRuns`）；此外每条链路每轮 `startRun` 前会清掉同 source 超过 50 分钟的 `running` 记录（`failStaleRuns`），不再等下次重启才收尾。
- **看门狗**：`scripts/crawl-watchdog.ps1` 每 10 分钟（Windows 计划任务 `ticai-crawl-watchdog`）检查 supervisor/daemon 是否活着、缺失就拉起，并用 `scripts/crawl-watch.mjs --db` 按 `health-rules.mjs` 判定数据新鲜度（异常写 `.tmp/crawl-watchdog.log` + 弹窗）；`.github/workflows/crawl-watch.yml` 每 30 分钟在 GitHub Actions 上查 `https://yujun426.online/api/health`，数据陈旧时该工作流失败并通知。宿主机电源用 `scripts/crawl-host-awake.ps1` 设成插电不睡眠（Modern Standby 笔记本空闲 60 分钟会睡，2026-12-14 因此停更 7 小时）。

单测覆盖：`normalize`（赛程/开奖/伤停）、`results`（赛果推导：比分 key、半全场、让球、总进球封顶、日期切块）、`daily-schedule`（09:00 / 开奖时刻与兜底槽位）、`bet-window`（开盘边界与补跑倒计时）、`health-rules`（看门狗阈值）、`http`（任务取消），共 78 个；API 侧 52 个，覆盖 `reshape`、`prompt`、`parlay-prompt`、`match-detail`、`settlement`、`request-security`、`wechat`。

四个关键事实（实测）：

1. **体彩不需要浏览器**。不带 `Referer` 时体彩 WAF 返回 `HTTP 567`，补齐 `referer`/`origin`/浏览器 UA/`accept-language` 后即 200。爬虫把这套头写死在 `http.mjs`。
2. **对战数据有 7 个接口**（`getInjurySuspensionV1` / `getMatchResultV1` / `getResultHistoryV1` / `getFutureMatchesV1` / `getMatchFeatureV1` / `getMatchTablesV1` / `getMatchPlayerV1`），都挂在 `webapi.sporttery.cn/gateway/uniform/football`，参数是 **`sportteryMatchId`**（不是 `matchId`，用错会静默返回空 `value`）。
3. **比分与半场比分来自 `getMatchResultV1`** 的 `fullCourtGoal` / `halfTimeGoal`；`match.htft` 生成列据此自动产出，半全场分布可直接统计。
4. **阵容改走 ESPN**：体彩没有阵容接口（7 个候选路径全 `E0001`），2026-11 起用 ESPN 的 `summary.rosters`——首发/替补/位置/球衣号/阵型一次拿全，赛前约 1 小时公布。匹配按「联赛 slug + 开赛时间 ±12 分钟」，同一时间多场时用体彩英文缩写对 ESPN 缩写（编辑距离）消歧，对不唯一就跳过。500.com + Playwright 有头浏览器已删除。

每轮写一条 `crawl_run`，`/api/health` 的 `dataSources[].ageSeconds` 直接由它计算。

---

## 8. 关键设计取舍

1. **独立 API 而非浏览器直连**：密钥、提示词与上游访问都留在服务端；代价是多一个需要部署的项目（`ticai-service`）。
2. **零框架 Node API**：不引入 Express/Fastify，用 `node:http`（本地）与单函数（Vercel）共用一套 `createApp()`，避免供应链与安装成本；服务端唯一运行时依赖是 `pg`。
3. **IndexedDB 而非 localStorage**：开奖数据是只追加序列，5 MB 配额与"整份重写"都不合适；改为 meta + 单条记录两 store，只写增量、按序裁剪。
4. **内存 Map 为权威、IDB 为持久化**：读路径零 await 抖动，写入异步且失败静默降级，保证弱网/隐私模式仍可用。
5. **自研 Keep-Alive**：Next 无内置方案，`display:none` + 常驻挂载成本最低；代价是无淘汰、无懒加载，且**迫使外壳挂在根布局、全站只用一个 catch-all 路由**。
6. **视图模型下沉到 service**：`MatchCard` 让页面不感知 `ttg/crs/had/hafu` 原始字段。
7. **投注逻辑抽成纯函数 + hook**：`betSlipMath.ts` 可独立测试，`useBetSlip` 让页面只做编排；保存投注时服务端再算一遍，客户端数字只用于展示。
8. **同源 `/api` 而非写死 API 域名**：前端 bundle 不含 `*.vercel.app`，换域名、加自定义域或前后端合并部署都不需要重新构建前端；代价是 `next.config.ts` 多一条 rewrite。
9. **登录可选、身份分层**：`app_user` 与 `user_identity` 分开，邮箱/微信只是不同身份；不登录也能用全部只读功能，登录只解锁保存投注与结算。
10. **Next.js 承载 SSR 而非自建 Vite SSR**：公开页按请求渲染，meta / canonical / 404 由服务端产出，不再有构建时快照；代价是路由模型要迁就框架（只保留一个 catch-all + 全客户端 Keep-Alive）。

---

## 9. 风险与技术债

### 高

| # | 问题 | 位置 | 影响 |
| --- | --- | --- | --- |
| 1 | 只读接口无鉴权（仅有 IP 兜底限流） | `apps/api/src/app.mjs` · `read-limit.mjs` | 赛事 / 开奖 / 赛果仍可被任意调用，已加每 IP 240 次/分钟内存限流（多实例各自计数、可调可关闭）；真正的鉴权 / 网关仍待补 |
| 2 | 跨境数据库往返 | `apps/api/src/db.mjs` | 单次写 100–300ms，批量抓取变慢（`matches` 一轮 ~14s）；Neon 免费档连接数按池化端点计，别把 `DATABASE_POOL_MAX` 开大 |
| 3 | 爬虫依赖本机长驻 | `apps/crawler/src/daemon.mjs` | 机器关机/休眠就没有新数据；已加电源设置（插电不睡）、本机看门狗（每 10 分钟拉起 + 弹窗告警）与 GitHub Actions 外部巡检告警，但彻底解决仍需搬到常开主机 |

### 中

| # | 问题 | 位置 | 影响 |
| --- | --- | --- | --- |
| 4 | 分析页仍巨型 | `HistoryAnalysisPage` 723 行、`MathTrendAnalysisPage` 444 行 | 与已拆分的 `HomePage` 风格不一致，复用困难 |
| 5 | 全局样式仍集中 | `global.scss` 7 940 行（另有 5 个按域拆分的 SCSS） | 无作用域隔离，删除困难 |
| 6 | 单 chunk 668 KB，无路由懒加载 | 构建产物 | 首屏体积偏大（gzip 后 185 KB）；Next 侧也只有一个 catch-all，代码分割收益有限 |
| 7 | 类型宽松 | 领域类型含 `[key: string]: unknown`；`strict` 未开 | 接口字段漂移无法在编译期发现 |
| 8 | 截图以 base64 常驻 state | `HomePage.tsx` | 多次截图累积数 MB 内存 |
| 9 | 缓存无 TTL 过期 | `historyService.ts` | 老数据长期保留（裁剪只按数量） |
| 10 | 无 ESLint / Prettier | 全仓 | 已有最小 CI（`.github/workflows/ci.yml`：typecheck、244 个 Node 用例、50 个 Python 用例、`next build`），但 lint 与格式化未接入 |
| 11 | 只预取了两页 | `src/server/prefetch.ts` | `/` 与 `/results` 已 SSR；`/history` 与两个分析页仍靠客户端拉取，禁用 JS 看不到数据 |
| 12 | 同源 rewrite 依赖 `ticai-service` | `next.config.ts` | API 项目改名或迁移时前端要同步改 rewrite（不需重新打包） |

### 低

| # | 问题 | 说明 |
| --- | --- | --- |
| 13 | 死代码 | `useCounterStore` / `counterService` / `domain/counter.ts` / `matchStore.addMockCard` / `src/assets/*` |
| 14 | 移动端横向溢出 | 430 px 视口下玩法标签与底部栏仍有被裁切的风险；列表切换的横向滚动条已通过 `overflow-x: hidden` 消除 |
| 15 | 错误边界缺失 | 任一页面抛错仍会整页白屏；加载态已补一屏骨架屏 |
| 16 | 无 404 路由 | 未知路径统一重定向首页 |
| 17 | 微信登录需外部资质 | 企业主体 + 已备案域名 + 开放平台网站应用；未接入时只展示接入步骤 |

---

## 10. 演进建议

1. **API 加固**：给只读接口加 IP 维度限流或简单 token 鉴权，`/api/health` 接入编排；必要时换 Fastify 以获得成熟中间件。
2. **测试基线**：给 `betSlipMath.ts`、`historyDb.ts` 加 Vitest（纯函数/仓储，收益最高）；把 CDP 冒烟固化成 `scripts/smoke.mjs`。
3. **继续拆页面**：`HistoryAnalysisPage` 按「参数面板 / 每位明细 / 统计卡」拆分，快照读取统一走 `useAnalysisSnapshot`。
4. **分包与懒加载**：`views` 按路由动态 import（Keep-Alive 的常驻挂载与懒加载天然冲突，需要先决定优先级）。
5. **样式模块化**：把剩余页面级样式继续拆成 `*.module.scss`，`global.scss` 只留 reset 与设计 token。
6. **缓存治理**：给 IndexedDB 加 TTL 与"最近访问"策略；超范围分页明确返回空态提示。
7. **继续扩服务端预取**：首页已经跑通（proxy 写 pathname → layout 取数 → context 下发），
   按同一模式补 `/results`、`/history` 与两个分析页（见 §13.6）。
8. **分析快照再压缩**：`payload` 目前每期 × 每参数存一条（约 11 KB），一年约 80 MB；
   如果以后参数变多，可以只存「最近 3 期」的完整 payload + 更早的摘要，或把 payload 挪到对象存储。
9. **推荐快照化**：一键推荐已经搬到服务端（`apps/analysis/app/recommend/`，见 §5.9），下一步可以让爬虫开奖/停售后
   定时算一份「当日推荐」写进表里，前端只读，顺便支持分享与历史回看。

---

## 11. 本次改造记录

> 以下是历史记录，描述的是各时间点的状态；前端已从 Vite SPA 迁到 Next.js（见 §13），
> 其中 `VITE_API_BASE` 现对应 `NEXT_PUBLIC_API_BASE`，`vercel.json` 的 rewrite 已移到 `next.config.ts`。

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 第三方密钥 | 硬编码在 `weatherService` / `constellationService` | 仅在本地 `.env` 与 Vercel 环境变量，由 BFF 读取；bundle 已扫描确认无泄漏 |
| 生产请求地址 | `http://` 直连（HTTPS 站点必被拦截） | 同源 `/api/*`，由 BFF 转发 |
| IP 定位 | 依赖仓库外的 `localhost:3000/api/ip`（无实现） | BFF 实现 `/api/ip`，未配置密钥时优雅降级 |
| 上游治理 | 无缓存、无超时、错误靠文案 | 白名单校验 + TTL 缓存 + 8 s 超时 + 统一错误码 |
| 开奖缓存 | localStorage 单 key 全量，超 5 MB 静默失败 | IndexedDB 两 store，增量写入，2 万条上限裁剪，旧数据自动迁移 |
| 首页 | `HomePage.tsx` 916 行、12 个 `useState` | 511 行 + `features/betting`（hook + 组件 + AI + 快照） |
| 构建 | `npm run build` 失败（`main.tsx` 未使用 React 导入） | 通过，退出码 0 |

### 2026-10-21 增量

| 项 | 内容 |
| --- | --- |
| 首屏骨架屏 | 按内容区高度动态计算卡片数量，覆盖一整屏；切换玩法也复用同一套骨架 |
| 方案级 AI | 弹层内「AI分析」逐场判断已选比赛 + 串关风险；SSE 流式、方案维度缓存、关闭 abort |
| 方案快照 | 只截白色弹框、3～4 倍 DPR 输出、隐藏操作控件；截图副本显示玩法/倍数/金额/最高奖金 |
| 自动交付 | `pre-commit` 同步架构图 + 密钥扫描；`pre-push` 自动 Vercel 预构建部署；hook 源文件已进仓库 |
| 部署隔离 | 使用系统临时目录 + 项目 ID 构建，不依赖仓库根 `.vercel`，避免权限/密钥目录问题 |
| 线上体彩 | 发布构建强制 `VITE_SPORTTERY_DIRECT=1` 并校验 bundle 含体彩域名；Vercel 出口 IP 会被体彩 WAF 拦截 |
| 交互修复 | 玩法切换动画导致的短暂横向滚动条通过内容区 `overflow-x: hidden` 消除 |
| 开奖历史性能 | 7755 期预测在主线程 `useMemo` 中同步计算 | 迁移 `historyAnalysisWorker`，按样本签名去重；走势表格 memo，首屏增加骨架 |
| 分析页骨架 | 分析页 / 数学走势页加载态为文字 | 预测 hero、参数面板、概览和走势区均有一屏骨架 |

**验证证据（本次实跑）**

| 验证项 | 结果 |
| --- | --- |
| `tsc --noEmit` / `npm run build` | 通过，退出码 0 |
| 8 个接口实测（真实上游） | `matches/history/horoscope/weather/ip/ai-chat/venue-weather/health` 均正常；`400/404/405/429` 分支正确 |
| AI 分析链路（真实 DeepSeek） | SSE 增量、关闭 abort、比赛地天气、120s 流式超时均实测 |
| 本地预构建部署 | `vercel build --prebuilt` 上传，云端仅托管；函数产物已剔除 `.env` |
| 生产构建 5 个路由（CDP 驱动 Chrome） | 全部渲染出真实数据，**0 exception、0 console error** |
| 存储层集成测试 | localStorage 3 条 → IDB 迁移成功且旧 key 删除；裁剪 3→2 保留最新；新页面从 IDB 读回 2 条 |
| 真实应用写入 IDB | 访问 `/history` 后落库 100 条（期号 26177–26276），新页面读回一致 |
| 投注计算 | 2 场各选 1 项 → 2串1 = 1 注 = 2 元；2 倍 → 4 元；最高奖金 280 元；方案弹层 2 条 |
| 截图链路 | 弹层截图生成 `data:image/png` 并出现缩略图 |
| 布局回归 | 拆分前后 430×932 截图一致（含既有的横向溢出问题） |

### 2026-10-23 重构：数据层与 AI 全链路

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 接口来源 | BFF 实时透传体彩 | 爬虫写库，API 只读库（`apps/api`） |
| 数据存储 | 无 | PostgreSQL 16 张表 + 2 个视图（当时；现为 23 张表）：彩票域、足球域、对战源、可观测性 |
| 爬虫 | 无 | `apps/crawler`：赛程/赔率、六彩种开奖（体彩 + 福彩）、伤停、赛果、阵容 |
| 阵容 | 无来源 | 500.com + Playwright（有头）→ 2026-11 改为 ESPN 官方首发（纯 HTTP，含阵型） |
| AI 分析 | 前端拼 messages 发 `/api/ai-chat` | `POST /api/ai-analysis` 只收 `matchId + pool`，提示词与官方数据下沉服务端 |
| 前端请求 | 天气 + 详情 + 对话 = 3 次 | 1 次；`meta` 事件先返回天气 |
| 部署 | Vercel 单项目 | 前端 `ticai` + 后端 `ticai-service` 两个项目，`VITE_API_BASE` 连接 |
| 投注时段 | 无限制 | matches/details 过销售时段闸门（平日 11–22、周末 11–23），开盘瞬间补跑一次 |
| 每日预热 | 无 | 每天 09:00 跑一轮「仅体彩官网数据」：停售收敛 + 赛程赔率 + 开奖 + 伤停赛果 |

接口清单与契约见 [docs/api.md](api.md)；数据库与上游字段实况见 [db/README.md](../db/README.md)；爬虫调度与阵容抓取见 [apps/crawler/README.md](../apps/crawler/README.md)。

### 2026-10-26 增量：账号 / 投注闭环 + SEO + 构建时预渲染

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 账号体系 | 无登录，投注方案只存在浏览器 | 可选邮箱 / 微信登录；`app_user` + `user_identity` 两层；投注单落库并实时结算 |
| 我的投注 | 无 | 保存方案、按玩法筛选、按 `match_result` 自动判中奖；首帧骨架屏 + 详情弹层 |
| 单注限额 | 只有赔率连乘 | 前端「理论最高奖金」与服务端结算都按体彩限额逐注封顶 |
| SEO | 纯 SPA，无 meta / robots / sitemap | 路由级 meta + `robots.txt` / `sitemap.xml` / OG 图 + 公开页预渲染 |
| 域名 | `*.vercel.app` | 自定义域名 `yujun426.online`，canonical / OG / sitemap 全部切换 |
| 预渲染布局 | 首页与动态路由共用一个 HTML | `/` 写回 `dist/index.html`，公开路由落 `dist/prerender/*.html`，动态路由回落 `dist/spa.html` |
| 微信 | 无 | 开放平台扫码 / 公众号网页授权两条通道；回调只发一次性 ticket；未配置时展示接入步骤 |

### 2026-10-27 增量：同源 API + 品牌图标

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 前端请求地址 | bundle 里写死 `https://ticai-service.vercel.app` | 默认同源 `/api`，由前端 `vercel.json` rewrite 到 API 项目；`VITE_API_BASE` 仅用于直连覆盖 |
| 图标 | 旧 favicon | 机器人图标重做 favicon.ico / 32 / apple-touch / 192 / 512 全尺寸，并同步 JSON-LD `logo` |

### 2026-10-27 增量：自定义确认弹窗

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 危险操作确认 | `window.confirm` 原生弹框，样式不可控、没有 loading | 全局 `ConfirmDialogProvider` + `useConfirm()`，与方案弹层共用圆角 / 缓动 |
| 删除投注 / 解绑微信 | 确认后请求出错只能落到页面顶部提示 | `onConfirm` 异步执行，按钮显示「删除中… / 解绑中…」spinner，失败信息留在弹窗内可重试 |
| 可访问性 | 依赖浏览器原生对话框 | `role="alertdialog"`、Esc / 点遮罩取消、Tab 焦点锁定、打开时锁定页面滚动 |

### 2026-10-27 增量：开奖分析快照（开奖后算一次）

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 分析在哪算 | 浏览器：先翻 78 页开奖（约 140s）凑齐全量，再在 Worker 里全量回测 | 爬虫开奖入库后算一次，写 `lottery_analysis_snapshot`；接口只读一行 JSONB |
| 样本口径 | 取决于进场时 IndexedDB 里有多少（首访 100 期，补齐后 7760 期） | 恒定取库里全量（排列五 7760 / 七星彩 3406 期） |
| 溯源 | 无 | 每条快照记 `through_issue` / `through_draw_date` / `from_issue` / `draw_count` / `source` / `crawl_run_id` / 算法指纹 |
| 读取代价 | 184 KB gzip + 140s 同步 + 手机数秒 CPU | 12 KB（gzip 约 2 KB）+ 一次数据库往返；同一期可被 CDN 缓存 |
| 参数切换 | 滑块 / 阶数变化触发全量重算 | 阶数 1–5 在开奖时预算好，切档只换 `order` 参数 |
| 算法源 | 只有 TS（浏览器） | TS 仍是唯一真源，`npm run analysis:sync` 生成 API 侧 `.mjs`，`--check` 防漂移 |

### 2026-10-27 增量：分析与开奖页切到服务端快照

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| `/history-analysis`、`/math-trend-analysis` | 先翻页凑全量缓存，再 Worker 里全量回测 | 一次 `GET /api/analysis/lottery`，直接渲染；页脚标注基准期号与开奖日 |
| 马尔可夫阶数切换 | 触发一次全量重算（1.4–1.9s） | 服务端已预算 1–5 阶，切档只是换快照 |
| 权重滑块 | 本地缓存全量数据 + Worker 重算 | 拖回默认值走服务端快照；自定义权重时才取 `/api/history/bulk`（约 45 KB gzip）本地重算 |
| `/history` | 预测与 5+2 推演吃本地缓存（首访只有 100 期） | 预测走 `prediction` 快照、推演走 `dlt` 快照，样本恒定 |
| 预渲染 | 静态 HTML 里写死「本地样本 100 期」 | 静态 HTML 里是全量样本 + 基准期号（实测「样本 7761 期 · 基准 26286」） |
| 后台同步 | 每 1.8s 补一页直到 78 页全量 | 去掉；只按用户实际翻到的页增量补齐 |

### 2026-10-27 增量：「我的投注」首屏顺序

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 加载顺序 | 先等 `validate()` 里 `/api/auth/me` 校验完登录态，期间页面只有一行「正在读取登录状态…」，之后才出现骨架屏（文字 → 骨架 → 列表三次跳变） | 首帧直接渲染页面骨架（标题 + 统计 + 筛选 + 列表卡片），登录态校验通过后再加载列表并无缝替换；`!ready` / 无 token 时同样走骨架，未登录由重定向送到登录页 |

### 2026-10-29 增量：验证码登录即注册 + 登录后设置密码

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 验证码登录 | 邮箱没注册直接 `404`「请先注册」 | 验证码通过即证明邮箱归属，未注册邮箱当场建「无密码」账号；`purpose=login` 发码不再要求邮箱已注册 |
| 密码 | 只能在注册时设置；忘记密码没有自助路径 | 账号页「邮箱与密码」卡片：设置 / 修改密码；验证码登录建立的会话可免当前密码重设，忘记密码闭环 |
| 微信账号 | 没有邮箱，永远只能用微信登录 | 先用 `purpose=bind` 验证码绑定邮箱，再设置密码；`user_identity` 同步补一条 email 身份 |
| 会话 | 只记 `user_agent` | 记 `verified_by`（`password` / `code` / `wechat`），决定改密要不要当前密码；改密吊销该账号其他设备的会话 |
| 登录后路由 | 验证码登录一律回首页 | `user.hasPassword === false` 时跳 `/account?setup=password`，账号页高亮密码卡片 |
| 数据 | — | 迁移 [`0008_code_signup_password.sql`](../db/migrations/0008_code_signup_password.sql)：`app_user.password_updated_at`、`user_session.verified_by`、`email_code.purpose` 增加 `bind` |

### 2026-10-29 增量：投注推荐搬到服务端（去水 + 有界修正 + 串关风控）

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 算在哪 | 浏览器里用当前赔率反推 λ，再拿模型概率和市场比，挑差值最大 | 服务端 `apps/api/src/recommend/` 统一算；前端只发 `GET /api/recommendations` |
| 去水 | 比例归一（系统性高估长赔） | 幂法去水（`p_i=(1/o_i)^k` 二分求 k），长赔不被高估 |
| 数据 | 只用赔率（自己跟自己打，必然「发现优势」） | 市场为基准 + 伤停 / 近况**有界**修正（λ ±12%、伤停每缺 1 人 −3%），样本少自动降权；融合权重 ≤ 0.42 |
| 串关 | 串到关卡上限（最高 8 串 1），长赔越挑越冷 | 风控硬约束：≤3 场、单腿 ≤3.3、总赔率 ≤8、2串1 命中率 ≥26%；达不到就返回空方案 |
| 玩法 | 比分 / 半全场也参与 | 只做胜平负 / 让球 / 总进球；比分与半全场不进推荐，总进球只给单关 |
| 可解释 | 只有「EV」一列 | 每条腿给出：市场概率 → 模型概率 → 融合概率、近况/伤停理由、被过滤原因 |
| 自证 | 无 | 同口径回测（`match_result` × 赛前赔率）：单场首选 / 2串1 模拟 / 长赔对照 / 赔率区间命中率 |

### 2026-10-29 增量：分析层迁 Python（推荐先行，Node 代理 + 对拍）

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 分析实现 | 全在 Node（`apps/api/src/recommend/*.mjs`） | 新增 `apps/analysis`（Python + FastAPI），推荐引擎完整移植：泊松 / Dixon-Coles / 幂法去水 / λ 反推 / 风控 / 回测 |
| 前端调用 | 直连 Node `/api/recommendations` | 不变：Node 按 `ANALYSIS_API_BASE` 反向代理到 Python；未配置或不可达时回退内联实现 |
| 一致性 | 只有一套实现 | 对拍夹具（Node 导出）+ Python unittest：方案/选腿/概率一致，实测最大概率差 5e-4 |
| 依赖 | Node 只有 `pg` | Python 侧只加 `fastapi` / `uvicorn` / `psycopg`；数学层不用 numpy（CDF + 卷积替代矩阵，单场拟合毫秒级） |
| 部署 | 前端 + API 两个 Vercel 项目 | 新增 `ticai-analysis`（Python 运行时）+ `npm run deploy:analysis`；首次需建项目 |
| 回滚 | — | 删掉 `ANALYSIS_API_BASE` 即回到 Node 实现，不用回滚代码 |

后续回合（已全部完成，见本文档 2026-10-29 的三条增量）：开奖分析 / 走势 / 回测、场馆天气、
AI 单场与串关（SSE）迁 Python，以及删除前端 TS 分析实现、权重滑块改服务端。

### 2026-10-29 增量：开奖分析（预测 / 走势）迁 Python

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 位置型预测 | `history-prediction.mjs`（由 TS 生成）在 Node 算 | `app/analysis/prediction.py`：频次 / 遗漏 / 一阶与二阶转移 / 马尔可夫 1–5 阶 / 滚动回测 / 组合 + 冷热·和值跨度·奇偶大小统计 |
| 数学走势 | 同上 | `analyze_math_trend_prediction`：线性趋势、预测中心、波动率、滚动验证 |
| 对拍 | 只有一套实现 | 320/260/200 期夹具 + **全量 7762 期**逐字段对比：prediction、math_trend 差异 **0** |
| 性能 | Node 全量 1.68s | 照搬的 O(n²) 要 64s → 改成增量流式（转移计数 / 出现次数 / 遗漏位置都增量维护）后 **1.59s**；数学走势 6.8s（Node 0.56s，快照预计算，不在请求路径上） |
| 代理分流 | 全走 Node | `prediction` / `math_trend` / `dlt` / `ssq` / `kl8` 全部走 Python，代理只按路径判断 |
| 响应头 | Node 自己产 | 代理透传全部 `x-analysis-*` 与 `server-timing`，另加 `x-analysis-via: python`；`x-analysis-source`（快照来源）语义不变 |

### 2026-10-29 增量：大乐透推演 + 场馆天气迁 Python

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 大乐透 5+2 | `dlt-recommendation.mjs`（TS 生成）在 Node 算 | `app/analysis/dlt.py` + `dlt_indicators.py`：号码评分池、前区 12 码枚举 792 组合、后区 10 组合，和值/跨度/奇偶/大小/三区软约束，理由文案逐字一致 |
| 对拍 | 只有一套实现 | 320 期夹具逐字段 **0 差异**（窗口固定 300 期，覆盖完整行为） |
| 场馆天气 | `venue.mjs` + DeepSeek + Open-Meteo 全在 Node | `app/llm.py`（标准库 urllib 调 OpenAI 兼容接口）+ `app/venue.py`；城市解析 7 天、天气 20 分钟、失败 10 分钟短缓存；本地实跑两次同城同字段 |
| 限流 | Node 内存限流 | `app/ratelimit.py` 滑动窗口，`/api/venue-weather` 默认 20 次/分/IP |
| 代理 | 只拦推荐与两种 kind | 三条路径全部转发，AISSE 以后复用同一条通道 |
| 测试 | 20 个 Python 用例 | 31 个（新增大乐透对拍 + 天气纯函数：北京时间换算、预报对齐、国家名归一、地理编码挑选、TTL 缓存） |

### 2026-10-29 增量：AI 单场/串关 SSE 迁 Python

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 提示词 | `ai/prompt.mjs`、`ai/parlay-prompt.mjs` 在 Node 拼接 | `app/ai/prompt.py`、`parlay_prompt.py` 逐字节移植（5 种玩法 + 天气 + 串关 + 缓存分析复用） |
| 数据装配 | `ai/context.mjs`、`ai/parlay-context.mjs` | `app/ai/context.py`（比赛/赔率/feed/阵容 + 天气 5s 上限）、`parlay_context.py`（3 条 SQL 取齐） |
| 流式 | Node `llm.mjs` 手写 SSE 解析 | `app/llm.py` 增加 `open_chat_stream`：先建连（失败回 JSON 错误），再按行解析 `data:`，产出 reasoning/content 增量 |
| 协议 | `meta → reasoning/content → done / error` | 完全一致；本地实测单场 80 个 content 增量、串关 meta `{legs:2,matched:2,promptChars:380}` 两侧相同 |
| 对拍 | 无 | 提示词夹具（5 池 + 天气 + 串关）逐字节 0 差异；LLM 正文不参与比较 |
| 代理 | 只到天气 | `/api/ai-analysis`、`/api/ai-parlay` 也走代理，`pipeline` 直接透传 `text/event-stream` |

### 2026-10-29 增量：删掉前端 TS 分析实现，权重滑块改服务端

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 预测 / 推演算法 | `src/domain/historyPrediction.ts`（1069 行）+ `dltRecommendation.ts`（602 行）在浏览器算 | 全部删除；唯一实现在 `apps/analysis`（Python），前端只留类型 |
| Worker | `workers/historyAnalysisWorker.ts` + 主线程降级 | 删除；分析页不再持有任何算法 |
| 生成链 | `scripts/sync-analysis.mjs`（TS → `.mjs`）+ `analysis:sync` / `analysis:check` | 删除；`apps/api/src/analysis/*.mjs` 冻结为 Node 内联回退 |
| 权重滑块 | 下载全量开奖（约 45 KB gzip）→ Worker 重算 | `w=` 参数（400ms 防抖 + AbortController）→ Python 现算并落快照 |
| 空态 | 调 `analyzeHistoryPrediction([])` 现算一个空结果 | `domain/analysisTypes.ts` 的 `EMPTY_*` 静态占位 |
| 大乐透推演 | 面板优先快照、无快照时本地算 | 只读快照，无快照显示空态 |

### 2026-10-29 上线：分析服务部署到 Vercel（ticai-analysis）

| 项 | 内容 |
| --- | --- |
| 项目 | `ticai-analysis`（`prj_qFfNGED3ME8AfdYN25kMLbBKdqst`），Python 运行时，别名 `https://ticai-analysis.vercel.app` |
| 环境变量 | `DATABASE_URL`、`DATABASE_SSL=1`、`DEEPSEEK_API_KEY`（值从本地 `.env` 经 Vercel API 写入，未进仓库） |
| 首次发布 | `npm run deploy:analysis`（脚本自动读 `apps/analysis/.vercel/project.json`，找不到再回退 `vercel project ls`） |
| 路径还原 | Vercel rewrite 丢失原始路径（函数只看到 `/api/index`）→ `vercel.json` 带 `?__path=/$1`，`RewritePathMiddleware` 还原 |
| 安全 | 关闭 Deployment Protection（Vercel Authentication），否则 Node 代理 401 |
| 接通 | `ticai-service` 设 `ANALYSIS_API_BASE=https://ticai-analysis.vercel.app` 并重新发布 API（环境变量变更需重新部署） |
| 生产实测 | 开奖分析 300ms / 推荐 877ms / 天气 2082ms（Manchester）/ 大乐透 377ms / 权重 `markov=3;w=60-20-22-14-10` / AI SSE 42 事件，全部 `x-analysis-via: python` |
| 回滚 | 删掉 `ANALYSIS_API_BASE` 重新发布 API 即回 Node 内联实现 |

### 2026-10-29 增量：推荐面板骨架屏 + 总进球按进球数据修正

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 面板加载 | 只有一行「服务端正在算…」 | 两张骨架方案卡（shimmer）+ 分段进度条（6%→92% 缓动，完成后 100%），底部操作区独立分隔 |
| 被过滤候选 | 只显示「未达门槛」 | 方案卡内「加入候选」把过滤场次补进串关（最多 3 场），预览总赔率/参考命中率，应用后按 N串1 进投注单；超出自动风控时标红提示 |
| 总进球选择 | 拟合 λ 只看市场胜平负 + 总进球，选项等于市场最热 | 主队主场进球 / 客队客场失球 → 期望总进球（±25%）；两队样本不足时用同联赛近 8+ 场场均总进球（±15%）；按修正后的分布选概率最高选项 |
| 理由 | 只有近况与伤停 | 增加「主队主场 X 场场均进/失」「客队客场 …」「期望总进球 X（市场 Y）」「联赛近 N 场场均 Z 球」或「本库缺少进球样本」 |
| 对拍 | 概率容差 5e-3 | λ 拟合两边统一为同一套 CDF + 卷积快路径（此前 Python 快路径 vs Node 矩阵，λ 会差 0.01）；`goalExpectation` 逐字段 1e-9 对拍 |
| 测试 | 38 个 Python 用例 | 46 个（新增进球期望、联赛先验、主客场拆分 8 个） |

### 2026-10-29 增量：排列五 / 七星彩 / 大乐透选号投注

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 数据结构 | `bet` 只有足球的 `pass_types` / `bet_leg` | 迁移 `0009`：`kind` / `lottery_game_no` / `lottery_numbers`，足球与彩票共用一张表 |
| 写入 | 只能保存足球方案 | `POST /api/bets` 带 `kind:"lottery"`：服务端校验位数/范围/去重，按 2 元 × 倍数算金额 |
| 判定 | 只按 `match_result` 结算足球 | 新增 `lottery-settlement.mjs`：取下单后第一场开奖，排列五/七星彩按位全中、大乐透按九个奖级；浮动奖金不代算 |
| 前端 | 开奖页只能看不能选 | `/history` 工具栏「选号投注」：排列五/七星彩位次矩阵、大乐透前后区网格，支持倍数与金额预览，登录后保存 |
| 我的投注 | 只渲染足球腿 | 彩票单独立渲染号码球与开奖对比（命中标绿）、奖级/待开奖状态，删除沿用原接口 |
| 测试 | — | `lottery-bets.test.mjs` 6 个用例（彩种解析、三位彩、大乐透九奖级、复式注数与中奖注数、无开奖 pending） |

### 2026-10-29 增量：彩票复式投注

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 号码结构 | 位次型扁平数组，只能每位 1 个数字 | 位次型改为每位一个数组；大乐透前后区为号码池（迁移 `0010` 原地转换旧单式） |
| 注数 | 固定 1 注 × 倍数 | 排列五/七星彩各位乘积；大乐透 `C(前,5)×C(后,2)`；单张上限 1000 注（2000 元） |
| 判定 | 只判单式全中 | 大乐透按组合数算出中奖注数与各奖级注数，复式也能判「一等奖 1 注 / 二等奖 2 注」 |
| 选号 UI | 每行单选 | 每位多选、前后区多选，实时显示注数/倍数/金额，超限禁用保存 |
| 我的投注 | 号码球平铺 | 复式按位次分组渲染，命中位次/号码标绿，显示中奖注数与奖级 |
| 测试 | 5 个用例 | 6 个（新增组合数、复式注数、复式中奖注数、旧扁平数据兼容） |

### 2026-10-30 增量：总进球赔率分布 + 投注页赔率接近标注

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 赔率保留 | 只存在 `match_odds_snapshot`，120 天后被裁掉 | 迁移 `0011`：`match_result` 增加 `ttg_odds` / `ttg_odds_captured_at`，赛果入库时固化最后一份 TTG 赔率；旧行从保留期内快照回填 |
| 采集 | 赛果链路只写比分与五个玩法结果 | `UPSERT_RESULT` 同时取该场最新 TTG 快照，首写后不覆盖（保持收盘口径） |
| 聚合 | 无 | `src/ttg-distribution.mjs` 纯函数：8 选项排序、并列排名、固定区间直方图、命中率 / 均值 / 最近样本 |
| 接口 | 无 | `GET /api/odds-distribution`：优先读固化赔率，回退快照；5 分钟缓存；返回覆盖率与 `x-ttg-samples` |
| 页面 | 赛果页只能按天看比分 | `/odds-distribution`：四条赔率曲线（最低 / 倒数第二低 / 第三低 / 中奖）+ 中奖排名柱状图 + 逐场样本；桌面表格、移动端卡片 |
| 投注页标注 | 只有赔率数字与「一键串关」入口 | `GET /api/match-signals`：每场最低两档差 ≤8% 时标 `≈`，蓝框为融合概率更偏向的选项；说明里带近况样本与期望总进球 |
| 方案弹层排序 | 按用户勾选先后列出场次 | 统一按开赛时间 / 场次号排序（`compareMatchOrder`），保存投注与方案级 AI 分析同序 |
| 宽屏与平板 | 全站固定 960px；历史页 `100vw` 溢出、页头与内容不对齐；iPad 横屏仍是 5 列窄表 | 普通页 1080px；开奖历史 `app-shell--full` 铺满视口；分析页 1600px；历史页 ≥1200px 多列走势、768–1200px 两列卡片、<768px 单列；主导航 ≤960px 折叠 |
| 测试 | — | `ttg-distribution.test.mjs` 5 个 + `match-signals.test.mjs` 6 个用例 |

### 2026-10-31 增量：接入 Vercel Web Analytics

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 数据来源 | 无访问统计 | `@vercel/analytics` 2.x，Vercel 边缘侧记录 PV / 访客 / 来源，不引入第三方脚本域 |
| 挂载点 | — | 根布局 `src/app/layout.tsx` 末尾 `<Analytics />`；layout 跨路由不卸载，只注入一次脚本 |
| 环境 | — | 只在 `NODE_ENV === 'production'` 渲染：dev 下官方组件会去 `va.vercel-scripts.com` 拉 debug 脚本，本地不需要这条外网依赖；预览与生产部署都会上报 |
| 切页统计 | — | 组件内部用 `usePathname` 感知 App Router 导航，本站导航全走 `next/link`，每次切页各记一次 pageview，Keep-Alive 不会重复上报 |
| 维度 | — | `path` 是真实路径；本站只有 `[[...slug]]` 一个入口，`route` 维度会统一成 `/[...slug]`，按页面看数据用 `path` |
| 开启方式 | — | Vercel 项目 `ticai` → Analytics → Enable；未开启时脚本 404，只在控制台告警，不影响页面 |
| 事件 | — | 暂未埋自定义事件；需要时在客户端组件 `import { track } from '@vercel/analytics'` 后调用 `track(name, props)` |

### 2026-10-31 增量：投注「开奖赔率」对比

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 赔率保留 | 只固化总进球一档（迁移 `0011`） | 迁移 `0012`：`match_result` 增加 `closing_odds` / `closing_odds_captured_at`，赛果入库时把五个玩法的收盘赔率整包固化；旧行从保留期内快照回填 |
| 数据来源 | 无「开奖赔率」 | 停售前最后一份官方赔率；赛果接口自带的 `h/d/a` 就是官方开奖赔率（胜平负），与快照收盘值逐场一致，作为口径校验 |
| 结算 | 只有票面奖金的 `payout` | `settleBet` 增加 `closing { payout, diff, complete }`：同一套组合 / 单注限额规则用开奖赔率再算一遍，不改 `payout` |
| 不可比 | — | 没快照 / 收盘让球盘口变过 → 该腿 `closingOdds = null`；命中组合缺赔率 → 对比金额 `null`，不拿票面赔率顶替 |
| 页面 | 每腿只有票面 `@赔率`；中奖只显示奖金 | 每腿显示「开奖 @x.xx（±差额）」（未开奖的腿显示「最新」），单子显示「按开奖赔率 y 元（±差额）」；详情弹层加两行 meta 与口径说明 |
| 性能 | 列表与统计串行；结算分两次查询 | 赛果 + 开奖赔率合并成一条 SQL（跨境库一次往返）；统计不查赔率；列表与统计并发 |
| 测试 | — | `closing-odds.test.mjs` 11 个用例（五玩法取值、让球盘口校验、限额封顶、缺赔率、待开奖、全灭） |

### 2026-11-01 增量：赛果开奖按期（销售日）翻页

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 筛选单位 | 自然日（`match.kickoff_at` 的北京日期）：周六 021–028 开赛在周日凌晨，被切到周日 | 期（销售日）：优先 `match.business_date`；关联不到 match 的老赛果，用 `match_num_str` 的「周X」前缀把开赛日倒推回那一期 |
| 接口 | `GET /api/results?date=&days=` 按日期区间取 | `GET /api/results?period=`，不传取最近一期；同时返回最近 24 期（`periods`，带场次 / 已开奖数） |
| 页面 | 日期选择器 + 前后一天 + 今天 | 期切换条（周X + 月/日 + 场次）+ 上一期 / 下一期 / 最新；跨零点场次标「次日 01:00」 |
| 首屏 | SSR 预取「今天」，早上常常是空页 | SSR 预取「最近一期」，凌晨也能直接看到刚开完的那一期 |
| 口径 | — | 期标签由销售日推出（`periods.mjs`），与 `match_num_str` 的周X前缀逐场校验，0 场不匹配 |
| 测试 | — | `periods.test.mjs` 3 个用例（周X、非法输入、期标签） |

### 2026-11-02 增量：逐期参考归档（命中率 / 偏差）

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 数据 | `lottery_analysis_snapshot` 只有「基于最新一期的下一期参考」，没有逐期对应 | 迁移 `0013`：`lottery_prediction_track` 每期一行（参考 / 实际 / 逐位命中 / 6 注组合对上几位）+ `lottery_prediction_track_stat`（累计 + 最近 1000 期命中） |
| 口径 | 只能看全量回测汇总 | walk-forward：第 N 期只用 1..N-1 期，`through_issue` 单独记录；命中率、分位偏差、号码偏差、滚动曲线都来自同一份逐期记录 |
| 页面 | 走势只画实际号码，顶部一行「参考」是下一期 | 走势格内用角标 1/2/3 标出参考顺位（红底命中时角标变白）；五列拼成一张连续表，隔行底色跨面板连通（只留 1px 列分隔线）；右侧新增逐期命中栏；下方新增「分位命中 / 号码偏差矩阵 / 偏差结论」面板；移动端卡片显示参考串、命中位数和球上的顺位角标 |
| 接口 | 无 | `GET /api/analysis/lottery/track?game=pl5&issues=…`：当前页 items + 全量 summary；已到最新时只读 stat + 一页 items |
| 触发 | — | 爬虫开奖入库后 `ensurePredictionTrack` 增量补 1 期；首次 `npm run track:backfill`（排列五 7 736 期：计算约 1 s，含远库写入约 15 s）；API 缺失/落后时兜底现算 |
| 计算 | — | 直接复用冻结的 `rankNextDigits`，不复制打分；单测断言归档累计与 `runBacktest` 的 top1Hits/top3Hits 完全一致（实测排列五 7 736 期：Top1 10.07% / Top3 30.21%，与快照 10.1% / 30.2% 对齐） |
| 测试 | — | `prediction-track.test.mjs` 6 个用例：累计对拍、增量==全量、七星彩 10–14、短样本自适应、统计口径自洽 |

### 2026-11-02 增量：我的投注同类同期合并 + 整卡截图

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| 列表 | 每张彩票单一张卡；7 张 1 注 2 元的排列五就是 7 张卡 | `src/features/bets/lotteryGroups.ts` 按「彩种 + 状态 + 开奖批次」合并；待开奖批次用 `domain/lotterySchedule.ts` 按彩种开奖日估算（排列五每日 / 七星彩周二三五日 / 大乐透周一三六，21:00 截止），同批次即使夹着别的彩票单也归到同一张卡；足球单不合并 |
| 合并卡 | — | 头部显示彩种、批次、合计注数/金额、状态；逐张列号码与投注时间/倍数/注数/金额；已开奖显示开奖号码、逐张中奖与命中位；页脚合计 + 删除整批 |
| 截图 | 只有首页方案弹层能截图 | 每张合并卡有「截图」：`html2canvas` 截整张卡，隐藏截图/删除按钮、保留合计与「彩票助手 · 仅作娱乐参考」落款；右下角复用 `SnapshotOverlay` 预览/保存，桌面导出宽度收窄到 680px，手机按卡宽 |
| 读单性能 | 每张彩票单一次 `loadNextDraw`（10 来张 = 10 来次跨境往返，实测 ~9.5s） | `hydrate` 一次取「涉及彩种、最早投注之后」的全部开奖，再在内存里为每张票找下一期（实测 ~3s） |
| 日期 | `draw_date` 是 Date，`String(...).slice(0,10)` 显示成 `Sat Oct 31` | `loadDrawsAfter` 的 SQL 直接 `to_char(draw_date,'YYYY-MM-DD')`，前端显示 `2026-10-31` |
| 删除 | 单张删除 | 合并卡按批删除（逐张 `DELETE`，每成功一张同步列表/统计/offset）；单张卡仍是原来的单张删除 |

---

## 12. 关键文件索引

| 关注点 | 文件 |
| --- | --- |
| API 入口 / 路由 | [apps/api/src/index.mjs](../apps/api/src/index.mjs)、[apps/api/src/app.mjs](../apps/api/src/app.mjs) |
| API 配置 / 基础设施 | [apps/api/src/config.mjs](../apps/api/src/config.mjs)、[apps/api/src/lib.mjs](../apps/api/src/lib.mjs)、[apps/api/src/db.mjs](../apps/api/src/db.mjs) |
| API 认证 / 会话 | [apps/api/src/auth.mjs](../apps/api/src/auth.mjs)、[apps/api/src/session.mjs](../apps/api/src/session.mjs)、[apps/api/src/handlers/auth.mjs](../apps/api/src/handlers/auth.mjs) |
| API 微信身份 | [apps/api/src/wechat.mjs](../apps/api/src/wechat.mjs)、[apps/api/src/handlers/wechat.mjs](../apps/api/src/handlers/wechat.mjs) |
| API 投注 / 结算 | [apps/api/src/handlers/bets.mjs](../apps/api/src/handlers/bets.mjs)、[apps/api/src/repos/bets.mjs](../apps/api/src/repos/bets.mjs)、[apps/api/src/settlement.mjs](../apps/api/src/settlement.mjs)、[apps/api/src/closing-odds.mjs](../apps/api/src/closing-odds.mjs) |
| API 赛果 | [apps/api/src/handlers/results.mjs](../apps/api/src/handlers/results.mjs)、[apps/api/src/repos/results.mjs](../apps/api/src/repos/results.mjs)、[apps/api/src/periods.mjs](../apps/api/src/periods.mjs) |
| 赔率分布 | [apps/api/src/handlers/odds-distribution.mjs](../apps/api/src/handlers/odds-distribution.mjs)、[apps/api/src/ttg-distribution.mjs](../apps/api/src/ttg-distribution.mjs)、[apps/api/src/repos/results.mjs](../apps/api/src/repos/results.mjs)、[src/views/OddsDistributionPage.tsx](../src/views/OddsDistributionPage.tsx)、[src/api/oddsDistributionApi.ts](../src/api/oddsDistributionApi.ts)、[db/migrations/0011_match_result_ttg_odds.sql](../db/migrations/0011_match_result_ttg_odds.sql) |
| 投注页标注 | [apps/api/src/handlers/match-signals.mjs](../apps/api/src/handlers/match-signals.mjs)、[apps/api/src/recommend/signals.mjs](../apps/api/src/recommend/signals.mjs)、[apps/api/src/recommend/engine.mjs](../apps/api/src/recommend/engine.mjs)、[src/features/betting/useMatchSignals.ts](../src/features/betting/useMatchSignals.ts)、[src/features/betting/MatchPoolList.tsx](../src/features/betting/MatchPoolList.tsx) |
| 逐期归档（服务端） | [apps/api/src/analysis/prediction-track.mjs](../apps/api/src/analysis/prediction-track.mjs)、[apps/api/src/repos/prediction-track.mjs](../apps/api/src/repos/prediction-track.mjs)、[apps/api/src/handlers/prediction-track.mjs](../apps/api/src/handlers/prediction-track.mjs)、[db/migrations/0013_prediction_track.sql](../db/migrations/0013_prediction_track.sql)、[scripts/backfill-prediction-track.mjs](../scripts/backfill-prediction-track.mjs) |
| 逐期归档（前端） | [src/features/analysis/usePredictionTrack.ts](../src/features/analysis/usePredictionTrack.ts)、[src/api/predictionTrackApi.ts](../src/api/predictionTrackApi.ts)、[src/domain/predictionTrack.ts](../src/domain/predictionTrack.ts)、[src/components/PredictionDeviationPanel.tsx](../src/components/PredictionDeviationPanel.tsx)、[src/views/HistoryPage.tsx](../src/views/HistoryPage.tsx) |
| 命中率反馈回测 | [scripts/eval-hit-rate-feedback.mjs](../scripts/eval-hit-rate-feedback.mjs)（只读评估，不参与生产预测） |
| 开发双进程脚本 | [scripts/dev.mjs](../scripts/dev.mjs) |
| 环境变量样例 | [.env.example](../.env.example) |
| 构建 / 代理 / 部署 | [next.config.ts](../next.config.ts)、[vercel.json](../vercel.json)、[scripts/deploy-local.mjs](../scripts/deploy-local.mjs) |
| 应用入口 / 外壳 | [src/app/layout.tsx](../src/app/layout.tsx)、[src/app/[[...slug]]/page.tsx](../src/app/[[...slug]]/page.tsx)、[src/app-shell/AppShell.tsx](../src/app-shell/AppShell.tsx)、[src/App.tsx](../src/App.tsx) |
| 缓存路由 / 路由表 | [src/router/KeepAliveRoutes.tsx](../src/router/KeepAliveRoutes.tsx)、[src/router/manifest.ts](../src/router/manifest.ts)、[src/router/routes.tsx](../src/router/routes.tsx) |
| 导航适配 | [src/lib/navigation.ts](../src/lib/navigation.ts)、[src/lib/nav-state.ts](../src/lib/nav-state.ts) |
| 首屏预取 | [src/proxy.ts](../src/proxy.ts)、[src/server/prefetch.ts](../src/server/prefetch.ts)、[src/ssr/initial-context.tsx](../src/ssr/initial-context.tsx)、[src/ssr/seed.ts](../src/ssr/seed.ts) |
| 投注页 | [src/views/HomePage.tsx](../src/views/HomePage.tsx) |
| 投注逻辑 | [src/features/betting/useBetSlip.ts](../src/features/betting/useBetSlip.ts)、[betSlipMath.ts](../src/features/betting/betSlipMath.ts)、[recommendation.ts](../src/features/betting/recommendation.ts)、[betPayload.ts](../src/features/betting/betPayload.ts) |
| 投注推荐（服务端） | [apps/api/src/recommend/engine.mjs](../apps/api/src/recommend/engine.mjs)、[math.mjs](../apps/api/src/recommend/math.mjs)、[odds.mjs](../apps/api/src/recommend/odds.mjs)、[data.mjs](../apps/api/src/recommend/data.mjs)、[backtest.mjs](../apps/api/src/recommend/backtest.mjs)、[handlers/recommendations.mjs](../apps/api/src/handlers/recommendations.mjs) |
| 分析服务（Python） | [apps/analysis/app/main.py](../apps/analysis/app/main.py)、[recommend/engine.py](../apps/analysis/app/recommend/engine.py)、[mathx.py](../apps/analysis/app/recommend/mathx.py)、[tests](../apps/analysis/tests/test_recommend.py)、[apps/api/src/proxy.mjs](../apps/api/src/proxy.mjs)、[scripts/export-analysis-fixtures.mjs](../scripts/export-analysis-fixtures.mjs)、[scripts/deploy-analysis.mjs](../scripts/deploy-analysis.mjs) |
| 投注组件 | [MatchPoolList.tsx](../src/features/betting/MatchPoolList.tsx)、[MatchListSkeleton.tsx](../src/features/betting/MatchListSkeleton.tsx)、[BetSlipFooter.tsx](../src/features/betting/BetSlipFooter.tsx)、[PlanModal.tsx](../src/features/betting/PlanModal.tsx)、[SnapshotOverlay.tsx](../src/features/betting/SnapshotOverlay.tsx) |
| 单场 AI | [AiAnalysisPanel.tsx](../src/features/betting/AiAnalysisPanel.tsx)、[useMatchAiAnalysis.ts](../src/features/betting/useMatchAiAnalysis.ts)、[aiAnalysis.ts](../src/features/betting/aiAnalysis.ts) |
| 方案 AI | [ParlayAiAnalysisPanel.tsx](../src/features/betting/ParlayAiAnalysisPanel.tsx)、[useParlayAiAnalysis.ts](../src/features/betting/useParlayAiAnalysis.ts)、[parlayAiAnalysis.ts](../src/features/betting/parlayAiAnalysis.ts) |
| AI 本地缓存 | [aiAnalysisCache.ts](../src/features/betting/aiAnalysisCache.ts)（`localStorage`，3 小时 TTL） |
| 我的投注 | [src/views/MyBetsPage.tsx](../src/views/MyBetsPage.tsx)、[src/features/bets/LotteryBetGroup.tsx](../src/features/bets/LotteryBetGroup.tsx)、[lotteryGroups.ts](../src/features/bets/lotteryGroups.ts)、[src/domain/lotterySchedule.ts](../src/domain/lotterySchedule.ts)、[src/features/bets/BetDetailModal.tsx](../src/features/bets/BetDetailModal.tsx)、[src/api/betApi.ts](../src/api/betApi.ts) |
| 账号 / 微信 | [src/views/AuthPage.tsx](../src/views/AuthPage.tsx)、[src/views/AccountPage.tsx](../src/views/AccountPage.tsx)、[src/views/WechatCallbackPage.tsx](../src/views/WechatCallbackPage.tsx)、[src/features/account/PasswordCard.tsx](../src/features/account/PasswordCard.tsx)、[src/store/authStore.ts](../src/store/authStore.ts) |
| 自动交付 | [scripts/update-architecture.mjs](../scripts/update-architecture.mjs)、[scripts/deploy-local.mjs](../scripts/deploy-local.mjs)、[scripts/deploy-api.mjs](../scripts/deploy-api.mjs)、[scripts/check-secrets.mjs](../scripts/check-secrets.mjs)、[scripts/git-hooks](../scripts/git-hooks)、[AGENTS.md](../AGENTS.md) |
| 开奖缓存 | [src/service/historyService.ts](../src/service/historyService.ts) |
| IndexedDB 仓储 | [src/storage/historyDb.ts](../src/storage/historyDb.ts) |
| 预测算法（Python） | [apps/analysis/app/analysis/prediction.py](../apps/analysis/app/analysis/prediction.py)、[dlt.py](../apps/analysis/app/analysis/dlt.py)、[dlt_indicators.py](../apps/analysis/app/analysis/dlt_indicators.py) |
| 分析快照（服务端） | [apps/api/src/analysis/compute.mjs](../apps/api/src/analysis/compute.mjs)、[configs.mjs](../apps/api/src/analysis/configs.mjs)、[handlers/lottery-analysis.mjs](../apps/api/src/handlers/lottery-analysis.mjs)、[apps/analysis/app/analysis/compute.py](../apps/analysis/app/analysis/compute.py) |
| 分析快照（前端） | [src/features/analysis/useAnalysisSnapshot.ts](../src/features/analysis/useAnalysisSnapshot.ts)、[usePredictionTuning.ts](../src/features/analysis/usePredictionTuning.ts)、[src/api/lotteryAnalysisApi.ts](../src/api/lotteryAnalysisApi.ts)、[src/domain/analysisTypes.ts](../src/domain/analysisTypes.ts) |
| 分析快照（生成/回填） | [scripts/analyze-snapshot.mjs](../scripts/analyze-snapshot.mjs)、[scripts/analysis-test.mjs](../scripts/analysis-test.mjs)、[scripts/analysis-dev.mjs](../scripts/analysis-dev.mjs) |
| 分析快照（表结构） | [db/migrations/0007_analysis_snapshot.sql](../db/migrations/0007_analysis_snapshot.sql) |
| 开奖逐期指标 | [src/domain/dltIndicators.ts](../src/domain/dltIndicators.ts)、[src/components/DltIndicatorRail.tsx](../src/components/DltIndicatorRail.tsx) |
| 大乐透号码推演 | [apps/analysis/app/analysis/dlt.py](../apps/analysis/app/analysis/dlt.py)、[src/components/DltRecommendationPanel.tsx](../src/components/DltRecommendationPanel.tsx) |
| 传输层 | [src/api/httpClient.ts](../src/api/httpClient.ts)、[src/api/sportteryApi.ts](../src/api/sportteryApi.ts) |
| 数据库 schema | [db/migrations/0001_init.sql](../db/migrations/0001_init.sql) |
| 彩种种子 | [db/seed/001_lottery_games.sql](../db/seed/001_lottery_games.sql) |
| 保留策略 / 巡检 | [db/maintenance.sql](../db/maintenance.sql) |
| 迁移执行器 | [scripts/db-migrate.mjs](../scripts/db-migrate.mjs) |
| 数据库说明 | [db/README.md](../db/README.md) |
| 接口文档 | [docs/api.md](api.md) |
| 独立 API 入口 | [apps/api/src/index.mjs](../apps/api/src/index.mjs)、[apps/api/src/app.mjs](../apps/api/src/app.mjs) |
| 独立 API 读库 | [apps/api/src/repos/matches.mjs](../apps/api/src/repos/matches.mjs)、[apps/api/src/repos/lottery.mjs](../apps/api/src/repos/lottery.mjs) |
| 响应整形 / AI 上下文 | [apps/api/src/reshape.mjs](../apps/api/src/reshape.mjs)、[apps/api/src/ai/context.mjs](../apps/api/src/ai/context.mjs)、[apps/api/src/ai/parlay-context.mjs](../apps/api/src/ai/parlay-context.mjs) |
| Vercel 函数入口 | [apps/api/api/index.js](../apps/api/api/index.js) |
| 爬虫入口 / 调度 | [apps/crawler/src/index.mjs](../apps/crawler/src/index.mjs)、[apps/crawler/src/daemon.mjs](../apps/crawler/src/daemon.mjs) |
| 爬虫任务 | [apps/crawler/src/tasks/matches.mjs](../apps/crawler/src/tasks/matches.mjs)、[apps/crawler/src/tasks/results.mjs](../apps/crawler/src/tasks/results.mjs)、[apps/crawler/src/tasks/history.mjs](../apps/crawler/src/tasks/history.mjs) |
| 上游归一化 | [apps/crawler/src/normalize.mjs](../apps/crawler/src/normalize.mjs) |
| 对战数据任务 | [apps/crawler/src/tasks/details.mjs](../apps/crawler/src/tasks/details.mjs)、[apps/crawler/src/tasks/lineups-espn.mjs](../apps/crawler/src/tasks/lineups-espn.mjs)、[apps/crawler/src/espn.mjs](../apps/crawler/src/espn.mjs) |
| 对战详情接口 | [apps/api/src/match-detail.mjs](../apps/api/src/match-detail.mjs)、[apps/api/src/handlers/match-detail.mjs](../apps/api/src/handlers/match-detail.mjs) |
| 对战详情页 | [src/features/matchDetail/MatchDetailContent.tsx](../src/features/matchDetail/MatchDetailContent.tsx)、[MatchDetailDialog.tsx](../src/features/matchDetail/MatchDetailDialog.tsx)、[src/views/MatchDetailPage.tsx](../src/views/MatchDetailPage.tsx) |
| 详情视图映射 | [src/features/matchDetail/matchDetailView.ts](../src/features/matchDetail/matchDetailView.ts) |
| SEO / 免责 / 确认弹窗 | [src/features/seo/seo.ts](../src/features/seo/seo.ts)、[src/features/disclaimer/EntertainmentDisclaimer.tsx](../src/features/disclaimer/EntertainmentDisclaimer.tsx)、[src/components/ConfirmDialog.tsx](../src/components/ConfirmDialog.tsx) |
| 体彩 HTTP 客户端 | [apps/crawler/src/http.mjs](../apps/crawler/src/http.mjs) |
| 样式 | [src/styles/global.scss](../src/styles/global.scss)（另有 6 个按域拆分的 SCSS） |

---

## 13. 2026-10-28 改造：Vite SPA → Next.js 16（按请求 SSR）

迁移已经完成，**第 2 / 4 / 8 节已按新架构改写**；本节保留改造过程、硬约束与欠账，作为决策记录。

### 13.1 为什么换

构建时预渲染是快照，`/match/:id` 不覆盖，且依赖本机 Chrome + 本地 API（缺失时静默退化成空壳）。改用 Next.js 后，公开页按请求渲染，meta / canonical / 404 都在服务端产出。

### 13.2 渲染链路

```
浏览器 / Googlebot
   ├─ /_next/static/**            → CDN 静态资源
   ├─ /api/**                     → next.config.ts rewrite → ticai-service（本地 3001）
   ├─ src/proxy.ts                → 把 pathname 写进请求头 x-pathname
   └─ 其它路径                    → src/app/[[...slug]]/page.tsx（Server Component）
                                      ├─ matchAppRoute() 判存在 → 不存在 notFound()（真 404）
                                      ├─ generateMetadata() → title/description/canonical/OG/robots
                                      └─ 根 layout：读 x-pathname → loadInitialData() → <AppShell initialData>
                                            └─ AppShell（client）：context 下发 + 首帧灌 store → App → 页面
```

### 13.3 关键结构

| 文件 | 职责 |
| --- | --- |
| `src/app/layout.tsx` | 根布局：全局样式、站点级 metadata、图标、JSON-LD，并挂载 `<AppShell />` |
| `src/app/[[...slug]]/page.tsx` | 唯一路由入口：路径校验、404、页面级 metadata；不渲染页面内容 |
| `src/app-shell/AppShell.tsx` | 客户端外壳：路径不在清单内返回 null，否则渲染 `<App />` |
| `src/router/manifest.ts` | 路由清单与匹配（纯函数，服务端/客户端共用） |
| `src/lib/navigation.ts` | `useNavigate` / `usePathname` 适配层，替代 react-router |
| `src/lib/nav-state.ts` | 一次性路由传参，替代 `location.state` |
| `src/views/*` | 页面组件（原 `src/pages/*`，改名避免和 Next Pages Router 冲突） |

### 13.4 两个必须遵守的约束

1. **外壳必须在 layout，不能在 page**：Next 在 `[[...slug]]` 参数变化时会重新挂载 page 组件，外壳挂在 page 上会让 Keep-Alive 缓存和输入状态每次导航都丢。实测把 AppShell 放进 layout 后，`/about` → `/results` 再返回，输入内容保留。
2. **全站只用一个 catch-all 路由**：按路由拆 `page.tsx` 会让 Next 每次导航换组件，Keep-Alive 直接失效；路由分发在客户端做。

### 13.5 现状与欠账

- **首页与 `/results` 已实现服务端预取**：首页 HTML 里直接有 14 场比赛卡片（约 94 KB、gzip 12.6 KB），
  赛果页直接有 10 条已开奖赛果（约 32 KB）；hydration 零告警；
- `/history` 与两个分析页仍是客户端拉取。注意 `/history` 不是「两步」能搞定的：它的首屏
  `isInitialLoading` 同时依赖开奖列表与分析快照（`useAnalysisSnapshot`），只灌列表仍会显示骨架屏，
  要先把快照也做成可注入的初始值（`useAnalysisSnapshot` 目前有 4 个页面在用）；
- `deploy-local.mjs` 已改为「本地 `next build` 自检 → 上传前端源码 → Vercel 远端构建」；`vercel build --prebuilt` 在本机受限环境下会因内部 spawn shell 失败，不走那条路；
- 2026-10-28 已用预览部署验证远端构建通过（38s，Next 16.4.3），生产切换待执行；
- 自定义 SSR（`src/entry-server.tsx`、`src/ssr/*`、`scripts/build.mjs`）已随迁移删除，方案文档 `docs/SSR-PLAN.md` 仅作历史留档。

### 13.6 首屏预取链路（首页已落地）

```
src/proxy.ts            → 请求头写入 x-pathname（Next 16 的 middleware 改名 proxy）
src/app/layout.tsx      → headers() 读 pathname → loadInitialData(pathname)
src/server/prefetch.ts  → / → matches（ttg 池）；/results → 当天赛果；均 2.5s 超时，失败返回 null
src/app-shell/AppShell  → <InitialDataProvider> 下发；首帧调用 seedInitialData() 灌 store
src/views/HomePage.tsx  → useInitialMatches() 顶上，store 尚未 fetched 时优先用它
src/views/ResultsPage   → useInitialResults() 作为 useState 初始值，并跳过首次重复请求
```

两个坑（下次加页面会再遇到）：

1. **zustand 不能当 SSR 数据通道**：`useSyncExternalStore` 在服务端与 hydration 首帧读的是
   `getInitialState()`，往 store 里 setState 不会出现在 SSR 输出里——所以走 React context；
2. **seed 只能做一次**：重复灌会把用户刷新的数据覆盖回首屏快照；`src/ssr/seed.ts` 用模块级
   `seeded` 标志兜住，并且只在浏览器侧执行。

新增页面时按同样三步走：`loadInitialData` 加分支 → `SsrInitialData` 加字段 → 页面用
`useInitialXxx()` 做首帧初始值、store 作为后续交互的载体。

---

## 14. 2026-11-11 增量：福彩双色球 / 快乐8 + 推荐命中归档

### 14.1 彩种与数据链路

- 品牌由「体彩助手」统一改为「彩票助手」（前端标题、SEO、邮件、截图落款、架构图）。
- `lottery_game` 增加 `source`（`sporttery` / `cwl`）与 `category`（`sports` / `welfare`）：
  - 体彩：排列 3/5、七星彩、大乐透，走 `webapi.sporttery.cn`；
  - 福彩：双色球（红 6/33 + 蓝 1/16）、快乐 8（20/80），走 `www.cwl.gov.cn` 公告接口。
- 爬虫 `history` 按 `game.source` 分流；福彩号码在 `normalize.mjs` 统一成两位数字 + 空格串，
  `/api/history` 与前端不需要感知两套上游格式。奖级映射：双色球 1–6 等奖、快乐 8 `x10z10 → 选十中十`。
- 回填实测：双色球 2 087 期、快乐 8 2 121 期，各 21–22 页；之后 `history` 每 3 小时只抓最新一页。

### 14.2 分析口径

| 彩种 | 分析 kind | 推荐 | 方法 |
| --- | --- | --- | --- |
| 大乐透 | `dlt` | 前区 5 + 后区 2 | 原 5+2 推演，窗口 300 期 |
| 双色球 | `ssq` | 红球 12 码 + 蓝球 4 码，主推 6+1 | 红球三区各 4 码；近 10/30/100 期频次 + 遗漏 + 重号/邻号；枚举 6 码做和值/跨度/奇偶/大小/三区软约束；蓝球独立排序 |
| 快乐8 | `kl8` | 选十 10 码 + 20 码池 | 80 码频次/遗漏评分；四区各 5 码组 20 码池；按近 30 期四区均值分配 10 个名额 |

- Python 实现：`apps/analysis/app/analysis/ssq.py` / `kl8.py` / `pool_utils.py`；
  Node 回退：`apps/api/src/analysis/ssq-recommendation.mjs` / `kl8-recommendation.mjs` / `pool-utils.mjs`。
- 对拍：`scripts/export-lottery-fixtures.mjs` 新增 ssq / kl8（真实 320 期），
  Python 与 Node 逐字段 0 差异；`npm run analysis:test` 48 个用例全绿。
- 快照：`kind` 约束扩到 5 种（迁移 `0015`），每期预算 1 条；`window=300`。

### 14.3 推荐命中归档

- 迁移 `0014`：`lottery_recommendation_track`（每期推荐/实际/命中/奖级）+
  `_stat`（累计 + 最近 1000 期窗口 + 奖级分布）+ `_latest` 视图。
- 写入：`apps/api/src/analysis/recommendation-track.mjs` 纯函数 walk-forward；
  `apps/api/src/repos/recommendation-track.mjs` 增量/回填/upsert；
  爬虫开奖入库后调用，API 在缺失/落后时兜底。
- 接口：`GET /api/analysis/lottery/hits`（Node，不经过 Python）。
- 前端：`RecommendationHitPanel` 展示平均命中、覆盖率/理论值、lift、30/100/300/1000 窗口、
  命中分布、奖级分布与最近 12 期明细；位次型彩种继续用 `PredictionDeviationPanel`。
- 首次回填：`npm run track:hits`；巡检 `npm run track:hits -- --status`。

### 14.4 前端

- `/history` 彩种 tab 扩到 5 个（体彩 3 + 福彩 2），支持 `?game=ssq` 深链；
  每个彩种有独立的「分析方法」条（不同玩法不同口径）。
- 走势：
  - 双色球：红球 33 列 × 6 行 + 蓝球 16 列 + 右栏红球指标（和值/跨度/奇偶/大小/三区/蓝球）；
  - 快乐 8：80 列 × 20 行 + 右栏指标（和值/跨度/奇偶/大小/四区/连号）；
  - 大乐透保持前后区矩阵 + 前区指标。
- 推演卡：大乐透沿用 `DltRecommendationPanel`；新增 `SsqRecommendationPanel` / `Kl8RecommendationPanel`。
- 移动端：每种彩种卡片各自显示号码、指标与推荐命中摘要；快乐 8 的 20 个球缩小一档。
- 骨架屏：`HistoryPageSkeleton` 按 family 铺 5 列 / 前后区 / 红蓝球 / 80 列四种形态。
- 选号投注覆盖全部 5 个彩种：双色球红球 33 + 蓝球 16、快乐8 1–80 选十；推荐卡增加主推单式一键投注。
- 「我的投注」按彩种 + 开奖批次合并，双色球/快乐8 同样支持整卡截图。

### 14.5 已知取舍

- 双色球 / 快乐 8 推荐是**号码池**，命中统计按“覆盖几个开奖号”而非“一注是否中奖”；
  页面同时给出主推单注/选十的奖级，避免把复式注数误读成单注。
- 快乐 8 的 80 列走势在 1200px 以下会明显拥挤，桌面端保留完整矩阵，移动端仍以卡片为主。
- 快乐8 目前只支持「选十」投注；双色球 / 大乐透支持复式，但单张仍受 1000 注上限约束。

---

## 15. 2026-11-22 迁移：Prisma Postgres → Neon（新加坡）

### 15.1 起因

Prisma Postgres 免费档（2 GB 存储 + 20 万次操作/月，一次查询算一次操作）被「爬虫 + API + 分析服务」打满：
所有新连接在第一条查询就被拒，报 `Failed to identify your database: Your account has restrictions: planLimitReached`。
表现是**读写全被拦**——爬虫写不进、线上 API 读不出（页面没有赛程/开奖），但进程、网络、代码都正常。
这是账号级限制，不是 Prisma 宕机；旧库在受限期间**读不出来，导不出数据**。

### 15.2 新库与数据规模

| 项 | 值 |
| --- | --- |
| 引擎 / 区域 | Neon PostgreSQL 18.7 · `ap-southeast-1`（新加坡） |
| 连接串 | 池化主机名（`…-pooler.c-2.ap-southeast-1.aws.neon.tech`）+ `sslmode=require`，`DATABASE_SSL=1` |
| 迁移数据 | 开奖 26,163 期（6 彩种 · 大乐透 2951 / 快乐8 2132 / 排列3 7786 / 排列5 7786 / 七星彩 3417 / 双色球 2091）、比赛 24、赔率 33、分析快照 21、逐期参考 197、命中归档 900、伤停·球员 146、`crawl_run` 22 |
| dump 体积 | 64 MB（`pg_dump --data-only`） |
| 用户数据 | `app_user` / `bet` 为空：旧库读不出，按约定放弃重建，用户需要重新注册 |

### 15.3 换库步骤（可复用）

1. 新库只跑 `npm run db:migrate`：15 个迁移 + 种子由迁移器建 schema，`schema_migration` 记 checksum；
2. 老库导出：`pg_dump --data-only --no-owner --no-privileges --exclude-table=schema_migration --exclude-table=lottery_game`
   （后两张已由迁移/种子写入，重复会撞主键）；
3. 导入：`psql "$NEW_URL" -v ON_ERROR_STOP=1 -f dump.sql`（同大版本 18 → 18，直接灌）；
4. 本地验证：`.env` 指向新库 → `npm run db:status` 看行数 → `npm run crawl:history -- --backfill` 补齐开奖历史
   （本次 26,163 期 / 594 秒）→ `npm run track:backfill` + `npm run track:hits` 重建逐期归档；
5. 线上：`ticai-service` 与 `ticai-analysis` 两个项目改 `DATABASE_URL` / `DATABASE_SSL=1`，**都重新部署**才生效；
6. 验收：`/api/health`（`db=up`、数据源新鲜、快照 0 过期）、`/api/matches`（在售 24 场）、`/api/recommendations`（Python 服务连通）。

### 15.4 运维经验

- 本机 Vercel CLI 直连 `api.vercel.com` 会被 DNS 污染（`vercel.com` → 无关 IP）打到超时，而浏览器/系统代理正常；
  改环境变量与重部署改用 REST API 更稳：`PATCH /v9/projects/{id}/env/{envId}`、`POST /v13/deployments`（带 `deploymentId` + `forceNew=1`）。
- 迁移执行器和 `pg_dump` 走**直连主机名**（去掉 `-pooler`），避免事务级池化影响 advisory lock。
- 本机保留了一份独立 PostgreSQL 18 实例当冷备：`scripts/local-db.ps1`（`.tmp\pgdata18`，`127.0.0.1:55432`，trust、只监听本机），
  与系统里的 5432 服务互不影响，整条链路可以离线跑。
- 长驻进程（爬虫）用 WMI `Win32_Process.Create` 拉起，父进程是 `WmiPrvSE.exe`：不挂在终端 / 编辑器的进程树上，
  关窗口、重启 DSH 都不会被带走；`scripts/crawl-start.ps1` 封装了这一步。

---

## 16. 2026-12-15 修复：命中位只显示最近 10 期 + 开奖历史每页 100 期

### 16.1 命中位缺数据的根因

开奖历史页的「命中位」栏会为当前页每一期请求 `/api/analysis/lottery/track?issues=…`。
接口通用取参函数 `textParam` 把每个 query 值截到 **64 字符**，而 30 个 5 位期号拼起来有 179 字符：

```
26334,26333,26332,26331,26330,26329,26328,26327,26326,26325,2632
                                                         ^ 64 字符处被截断
```

后端 `parseIssues` 只收到前 10 个完整期号 + 半截 `2632`，因此只返回 10 条运行记录，
第 11 期起在页面上显示 `·`；线上实测响应 `items=10`、`missing=["2632"]`。
这不是命中率或开奖数据的问题，而是查询参数在 API 入口被截断。

### 16.2 改动

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| `textParam` | 所有 query 值固定截 64 字符 | 增加可选 `maxLength`（默认仍 64）；`/api/analysis/lottery/track` 与 `/hits` 的 `issues` 用 4096 字符上限 |
| 期号上限 | 两个接口 `MAX_ISSUES = 60` | `200`，足够当前列表每页 100 期及后续扩容 |
| 开奖历史列表 | 每页 30 期（IndexedDB 归档页本来就是 100 期） | 每页 100 期，页码 7809 期 → 79 页；翻页按需补拉 100 期归档页 |
| 逐期归档数据 | 2026-11-22 迁移后只剩最近 93 / 67 期（排列五 / 七星彩），更早的期次本来就没有归档 | 执行 `npm run track:backfill -- --force` 重建全量：排列三 7779、排列五 7779、七星彩 3397 期；全量 Top3 分别为 29.9% / 30.2% / 29.6%，回到基线附近 |

> 「命中位」栏的 T1 / T3 是**本期命中位数**（0–5，每期每位最多算 1 个），不是命中率；
> 具体哪一位命中看五位走势面板里的红底与顺位角标。修复后当前页全部已归档期次都会返回命中位。

### 16.3 验证

- `prediction-track.test.mjs` 新增用例：100 个期号的 `issues` 串超过 64 字符，传 4096 上限后完整保留。
- `npm run api:test` 139 个用例通过；`npx tsc --noEmit` 通过。
- 本地 API 实测 `/api/analysis/lottery/track?game=pl5&issues=<100 期>` 返回 100 条、`missing=0`、`summary.overall.samples=7779`。
- 提交 `577988d` 已发布前端与 API；生产实测 `/api/analysis/lottery/track` 返回 100 条、`missing=0`，`/api/history?pageSize=100` 返回 `list=100 / pages=79`。

---

## 17. 2026-12-15 评估：命中率反馈算法（未启用）

### 17.1 动机与做法

用户要求推荐选号 / 组合不能只看频次、遗漏和转移，还要参考历史命中率。
在改动生产算法前，先按 walk-forward 做了对照回测（`npm run eval:hit-rate`）：

- baseline = 现行预测算法；
- 5 个反馈方案：逐位 Top3 条件命中率反馈（λ=0.25 / 0.50 × 全历史 / 近 300 期）和按近期逐位 Top3 命中率偏移给组合 beam 加权；
- 每个方案都只用**上一期为止**的参考与命中，不看当期开奖；baseline 与库内 `lottery_prediction_track_stat` 的样本数 / Top1 / Top3 / 组合命中逐项对账一致（排列三、排列五各 7779 期，七星彩 3397 期）。
- 输出全量 Top1 / Top3 命中率、6 注组合平均命中位数、最佳组合、配对差分的 95% CI；报告写入 `.tmp/eval-hitrate-report.json`，不改库。

### 17.2 结果

| 彩种 | baseline | 反馈方案结果 |
| --- | --- | --- |
| 排列五 | Top1 10.06% · Top3 30.22%（7779 期） | 5 个方案的 Top1 / Top3 95% CI 全部跨过 0；没有稳定改善，部分方案在近 1000 期还变差（如 λ=0.50、近 300 期 Top3 −2.06pp） |
| 排列三 | Top1 10.13% · Top3 29.94%（7779 期） | 仅 λ=0.25、近 300 期全量 Top3 为 +0.85pp（95% CI +0.20..+1.51），但同一方案近 1000 期为 −0.37pp（CI 跨 0），不稳定 |
| 七星彩 | Top1 9.57% · Top3 29.55%（3397 期） | 部分方案全量 Top1 名义上 +0.43 / +0.59pp，但近 1000 期 CI 均跨 0，Top3 无显著改善 |

评测一共做了 3 彩种 × 5 方案 × 2 个命中率指标（30 组比较），出现 2–3 个名义 p<0.05 的结果属于多重比较下的假阳性量级；没有方案能跨彩种、跨时间窗口稳定优于 baseline。
排列五本身 Top1/Top3 就贴着随机基线 10%/30%，独立随机开奖下不存在可被历史命中率持续利用的信号。

### 17.3 结论

按约定「效果不占优就保留现算法」：不把命中率反馈接入预测快照和逐期归档，
当前的 `rankNextDigits` 评分（近 12 / 60 期频次 + 遗漏 + 一阶/二阶转移）保持不变。
页面展示的 Top1/Top3 命中率与逐期命中位仍然来自全量真实回测，不是手工写死的数值。
回测脚本保留为 [scripts/eval-hit-rate-feedback.mjs](../scripts/eval-hit-rate-feedback.mjs)，后续换反馈设计可先复跑再决定。

---

## 18. 2026-12-17 加固：只读接口兜底限流、最小 CI、前端纯函数单测

### 18.1 只读接口 IP 限流

- 公开只读数据接口（`GET/HEAD`，含经 Node 反代到 Python 的分析接口）在 `createApp()` 入口统一按 IP 做内存滑动窗口限流：默认 **240 次/分钟**，`READ_RATE_LIMIT_PER_MIN` 可调、`0` 关闭；超限返回 429 统一错误信封。
- 路径判定在 `apps/api/src/read-limit.mjs`；限流器复用 `lib.mjs` 的 `createRateLimiter`。`/api/health` 供探活、`/api/auth/*` 与 `/api/bets*` 各有专用限流或登录要求，不重复计数。
- 单实例内存口径（serverless 多实例各自计数），用于降低跨境库往返与上游配额被脚本打满的风险，不替代鉴权或网关门禁。
- 新增 `apps/api/test/read-limit.test.mjs`：覆盖路径判定、超限 429、关闭开关与反代 IP 提取。

### 18.2 最小 CI 与前端测试

- 新增 `.github/workflows/ci.yml`：Node 20 依次跑 `typecheck` → `api:test` → `crawl:test` → `web:test` → `build`；Python 3.12 安装 `requirements.txt` 后跑 `unittest`（含与 Node 的对拍）。不依赖 secrets，也不触发部署。
- 前端新增 `npm run web:test`：通过 `scripts/ts-loader.mjs`（已装的 typescript `transpileModule`）直接加载 `.ts` 源文件，测试 `betSlipMath.ts` 的过关 / 注数 / 封顶 / 税额 / 排序纯函数，以及 `historyDb.ts` 在 IndexedDB 不可用时的静默降级。
- 测试基线：`node:test` 244 个（API 152 + 爬虫 80 + 前端 12）+ Python 50 个。

### 18.3 Node 内联分析实现策略（冻结回退）

- 分析算法唯一事实来源是 `apps/analysis`（Python）；`apps/api` 里的 `recommend/`、`analysis/`、`ai/`、`venue.mjs` 内联实现**冻结为回退**：只修缺陷、不加新功能。
- 任何分析行为变更先改 Python 并通过 `npm run analysis:fixtures` + `npm run analysis:test` 对拍；仅在 `ANALYSIS_API_BASE` 未配置或分析服务不可达时 Node 才启用回退。
- 观察期结束后再评估删除 Node 回退实现（届时同步移除 `proxy.mjs` 的 400/404 回退分支与相关测试）。

### 18.4 文档校准

- 修正 `README.md`、`docs/architecture.md`、`apps/api/README.md`、`db/README.md` 里过期的数字与描述：预取页面（首页 + `/results`）、`global.scss` 行数、`src` TS/TSX 文件数、`src/styles` 拆分文件数、测试用例数、接口路径数、PostgreSQL 版本、Neon 计费说明与架构图里的表/视图数。

---

## 19. 2026-12-17 排查：排列三预测“不准”的根因与口径修复

### 19.1 结论先行：命中率贴着随机基线是数学事实

以线上排列三 7781 期 walk-forward 记录为例（`/api/analysis/lottery/track`）：

| 指标 | 实测 | 随机基线 |
| --- | --- | --- |
| 逐位 Top1 | 10.12% | 10% |
| 逐位 Top3 | 29.94% | 30% |
| 6 组组合精确命中 | 0.107% | 0.1% |
| 平均命中位数（每组组合） | 0.302 | 0.30 |

在本地全量 7811 期开奖上对照了 5 套权重（默认、去遗漏、遗漏压到 5%、仅长期频次、等权）与 1–5 阶马尔可夫回测，Top1 / Top3 全部落在 9.9%–10.3% / 29.9%–30.3% 区间。排列三每期独立均匀开出 3 位 0–9，历史序列不含可预测下一期的信息——**不存在能把命中率显著做高的算法**，这不是实现写错了，后续也不应该再以“提高命中率”为目标调参。默认打分里 `omission`（遗漏补偿）权重 22% 且 20 期封顶，会把“最近 12 期没出现、遗漏 20+ 期”的数字推到第一位（当前快照三位 Top1 全部是近 12 期 0 次的冷号），这属于赌徒谬误式的启发式，观感上最容易觉得“离谱”，但回测显示命中率同样是随机水平。

### 19.2 真正查出的实现缺陷

| # | 缺陷 | 表现 | 修复 |
| --- | --- | --- | --- |
| 1 | `get_valid_draws` 写死要求 5 位（Python `POSITION_COUNT = 5` / Node `POSITION_COUNT`） | 排列三 3 位、七星彩 7 位的有效开奖全被过滤掉 → 快照 `statistics` 的冷热 / 和值跨度 / 奇偶大小全为 0 | 按彩种 `main_count` 传 `position_count` 过滤 |
| 2 | `analyze_math_trend_prediction` 固定循环 5 位，`analysis_options` 也没传位置数 | 排列三 `math_trend` 返回 5 个位置，后 2 位 `historySample=0`、`picks=[0,1,2]`；七星彩被截断成 5 位 | Python / Node 同步按 `options.positionCount` 输出；`configs` 的 `math_trend` 选项带上 `positionCount` |
| 3 | 马尔可夫从高阶往低阶回退只看 `support > 0` 且不做平滑 | 排列三 4/5 阶当前模式只有 2 次历史观测，却输出 50%/100% 概率的“高置信”候选；3 阶仅 6–10 次观测 | 新增 `MIN_MARKOV_SUPPORT = 10`（支持度不足继续降阶，`effectiveOrder` 如实反映）；候选概率做拉普拉斯平滑 `(count+1)/(support+10)` |
| 4 | `/history-analysis` 与 `/math-trend-analysis` 写死 `pl5` | 用户以为在看排列三分析，实际展示的全部是排列五数据，且页面不标明彩种 | 新增 `AnalysisGameTabs` / `useAnalysisGame`，两页支持切换排列三 / 排列五 / 七星彩与 `?game=` 深链（默认排列五）；自定义权重重算也跟随当前彩种 |
| 5 | `scripts/analyze-snapshot.mjs` 默认彩种列表漏掉 `pl3` | `npm run analyze:snapshot -- --force` 不会重算排列三快照 | `DEFAULT_GAMES` 补 `pl3` |

对拍夹具（`apps/analysis/tests/fixtures/lottery-parity.json`）同步重算，并补上排列三 / 七星彩的 `math_trend` 期望；新增 Python 与 Node 回归用例覆盖“按实际位数输出 / 统计非空 / 高阶马尔可夫回退 + 平滑”。Python `ENGINE_DIGEST` 升为 `python-port-2` 以便区分新旧快照。

### 19.3 上线后需要做的事

- 部署 API / Python 分析服务后，当前这一期（`26336`）的旧快照仍是缺陷数据；执行一次
  `npm run analyze:snapshot -- --force --game=pl3,pl5,qxc`（或等下一期开奖由爬虫自动生成新快照）让旧快照被修正值覆盖。
- 前端构建后两个分析页默认仍是排列五，可用顶部彩种 tab 或 `/history-analysis?game=pl3`、`/math-trend-analysis?game=pl3` 直接打开排列三。
