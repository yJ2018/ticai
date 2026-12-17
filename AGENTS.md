# AGENTS.md · ticai 交付约定

本文件是仓库级操作约定，适用于所有后续开发会话。

## push 前自动流程

1. 运行 `npm run architecture:update`（`pre-commit` hook 也会自动执行），同步：
   - `docs/architecture.svg`
   - `docs/architecture.png`
2. 若本次改动涉及行为、数据流、接口或模块职责变化，手动补充 `docs/architecture.md` 的 Mermaid / 文字说明，不能只依赖自动文件清单图。
3. 运行 `npm run build` 和 `npm run check:secrets`；涉及前端纯函数或 API 限流时顺带跑 `npm run web:test` / `npm run api:test`（GitHub Actions `ci.yml` 会跑 typecheck、三端单测与 build）。
4. 提交后执行 `git push`；`pre-push` hook 会对 `main` 自动发布**前端与 API**（`npm run deploy`），两端都进 Vercel 生产环境。
5. 用户说"部署"时，默认按 `npm run deploy` 处理：前端、API 都要发，不能只发一个。

## Git hooks

- hook 源文件在 `scripts/git-hooks/`，跨机器克隆后执行一次 `npm run hooks:install`。
- `pre-commit`：先生成架构图，再扫描 staged 密钥。
- `pre-push`：
  - 依次执行 `deploy-local.mjs`（前端）与 `deploy-api.mjs`（API）；
  - `SKIP_DEPLOY=1 git push` 跳过本次部署；
  - `DEPLOY_STRICT=1 git push` 部署失败时阻止推送；
  - 默认部署失败仍继续推送，并提示手动重试 `npm run deploy`。
- 部署脚本使用临时目录 + `VERCEL_ORG_ID` / `VERCEL_PROJECT_ID`，不依赖仓库根 `.vercel`；需要本机已执行 `npx vercel login`。
- 前端发布：`deploy-local.mjs` 本地 `next build` 自检 → 上传前端源码 → Vercel 远端构建（不走 `vercel build --prebuilt`：它在本机会再 spawn 一层 shell，受限环境直接失败）；`/api/**` 由 `next.config.ts` rewrite 到 `ticai-service`。
- API 发布：`deploy-api.mjs` 上传 `apps/api` 源码，发布后尽力探 `/healthz` 与 `/api/matches`（本机 DNS 被污染时只告警）。
- 分析服务发布：`deploy-analysis.mjs` 上传 `apps/analysis`（Python / FastAPI）到 Vercel 项目 `ticai-analysis`；
  首次需先建项目（`cd apps/analysis && npx vercel link --yes --project ticai-analysis`，或设 `ANALYSIS_PROJECT_ID`），
  并配好 `DATABASE_URL` / `DATABASE_SSL` / `DEEPSEEK_API_KEY`。
  **项目必须关掉 Deployment Protection（Vercel Authentication）**，否则 Node 代理会被 401 挡住。
  Vercel rewrite 会丢掉原始路径，`vercel.json` 用 `?__path=/$1` + `app/main.py` 的 `RewritePathMiddleware` 还原，
  改动这段逻辑必须跑 `npm run analysis:test`（含 4 个中间件用例）。
  发布后在 `ticai-service` 设置 `ANALYSIS_API_BASE=https://ticai-analysis.vercel.app`，分析接口才会走 Python；
  未配置时 Node 内联实现照常工作，删掉该变量即可回滚。分析服务测试：`npm run analysis:test`。

## 数据库

- 生产库：**Neon PostgreSQL 18 · `ap-southeast-1`（新加坡）**，应用用**池化**连接串 + `DATABASE_SSL=1`；
  `ticai-service` 与 `ticai-analysis` 两个 Vercel 项目都配同一条 `DATABASE_URL`，改完**必须重新部署**才生效。
- 迁移：`npm run db:migrate`（建表 + 种子）、`db:status`、`db:verify`；换库 / 搬家的完整 recipe 在 `db/README.md`
  （`db:migrate` → `pg_dump --data-only` 跳过 `schema_migration` / `lottery_game` → `psql` → 改 `DATABASE_URL` → 重部署 → 验 `/api/health`）。
- 迁移器要抓 advisory lock，`db:migrate`、`pg_dump`、`psql` 一律用**直连**主机名（去掉 `-pooler`）。
- 本地冷备：`scripts/local-db.ps1` 起独立 PostgreSQL 18 实例（`.tmp\pgdata18`、`127.0.0.1:55432`、trust、只监听本机），
  与系统里的 5432 服务互不影响，整条链路可离线跑；`scripts/crawl-start.ps1` 用 WMI 后台拉起爬虫守护。
- 爬虫运行保障（2026-12-14 加）：宿主机是 Modern Standby 笔记本，插电空闲 60 分钟会睡 → 用
  `scripts/crawl-host-awake.ps1` 设成插电不睡眠；本机看门狗 `scripts/crawl-watchdog.ps1`（计划任务
  `ticai-crawl-watchdog`，每 10 分钟）负责拉起消失的 supervisor 并用 `npm run crawl:watch` 查数据新鲜度
  （判定在 `apps/crawler/src/health-rules.mjs`，异常写 `.tmp\crawl-watchdog.log` + 弹窗）；外部巡检是
  `.github/workflows/crawl-watch.yml`（每 30 分钟查线上 `/api/health`，需推送到 GitHub 后生效）。
  daemon 任务分 high / low 双车道、每任务有超时（见 `apps/crawler/src/daemon.mjs` 的 `TASKS`）。
- 2026-11-22 的教训：Prisma Postgres 免费档额度用尽会**直接拦掉读写**（`planLimitReached`），
  爬虫表面还在跑、实际一条都写不进，线上页面同时也没数据。线上异常先 `npm run db:status` 排库，再怀疑爬虫代码。
- 本机 Vercel CLI 连不上 `api.vercel.com`（DNS 污染 + CLI 不读系统代理）时，用 REST API 改环境变量 / 重部署：
  `PATCH /v9/projects/{id}/env/{envId}`、`POST /v13/deployments`（带 `deploymentId` + `forceNew=1`），走 `Invoke-RestMethod -Proxy`。

## 仓库结构

- `apps/api`：独立服务端（只读库，REST + SSE），部署在 Vercel 项目 `ticai-service`。
- `apps/analysis`：Python 分析服务（FastAPI），部署在 Vercel 项目 `ticai-analysis`；入口 `api/index.py`，
  推荐逻辑在 `app/recommend/`，通过 `npm run analysis:fixtures` 生成的对拍夹具与 Node 版保持一致。
- `apps/crawler`：本地爬虫（只写库），`npm run crawl:daemon` 常驻；无人值守用 `npm run crawl:supervised`
  （`scripts/crawl-supervisor.mjs` 在 daemon 退出后自动重启，2026-11-03 曾因未捕获的 `ECONNRESET` 停更一天）；受竞彩销售时段闸门约束。
- `db/`：迁移与保留策略，`npm run db:migrate` 执行。
- 前端是 **Next.js 16 App Router**（`src/app`），部署在 Vercel 项目 `ticai`；页面外壳在根 layout（Keep-Alive 依赖它跨路由不卸载），路由清单在 `src/router/manifest.ts`。
- 前端与 API 同源：`next.config.ts` 的 rewrite 把 `/api/**` 转到 `ticai-service`（本地转到 3001），浏览器 bundle 里不写死域名。
- `src/views/` 是页面组件（不是 Next 的 Pages Router）；`src/pages/` 这个目录名会和 Next 冲突，不要再建。
- 前端发布：`deploy-local.mjs` 先本地 `next build` 自检，再把前端源码暂存上传，由 Vercel 远端构建（不走 `vercel build --prebuilt`，本机受限环境会失败）；`.env*` 与 `apps/`、`db/`、`scripts/` 不上传。

## 架构图

- 自动图只反映目录、文件清单和静态分层；语义变化（新增链路、缓存策略、接口契约）必须同步更新 `docs/architecture.md`。
- 图片优先使用 `architecture.svg`；`architecture.png` 由本机 Edge/Chrome 渲染，缺失浏览器时会保留旧 PNG，但不会阻止提交。
