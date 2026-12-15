import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { evaluateHealth } from '../apps/crawler/src/health-rules.mjs'

/**
 * 爬虫数据新鲜度巡检（看门狗的核心判定）。
 *
 *   node scripts/crawl-watch.mjs                     # 查线上 API /api/health（GitHub Actions 定时任务用）
 *   node scripts/crawl-watch.mjs --url=https://...   # 指定健康检查地址
 *   node scripts/crawl-watch.mjs --db                # 直接查本机 .env 指向的库（本机看门狗用）
 *   node scripts/crawl-watch.mjs --quiet             # 只输出结论
 *
 * 退出码：0 = 正常，1 = 有陈旧/不可达（GitHub 会据此给 owner 发失败通知）。
 */

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
// 用自定义域（前端 /api 同源转发到 ticai-service）；本机 DNS 对 *.vercel.app 有污染时也能查
const DEFAULT_URL = 'https://yujun426.online/api/health'

const args = process.argv.slice(2)
const flag = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3)
const useDb = args.includes('--db')
const quiet = args.includes('--quiet')

async function loadFromUrl(url) {
  const response = await fetch(url, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }
  const payload = await response.json()
  if (!payload?.success || !payload.data) {
    throw new Error(payload?.errorMessage || '健康检查返回结构异常')
  }
  return payload.data
}

async function loadFromDb() {
  const { loadEnv, createConfig } = await import('../apps/crawler/src/config.mjs')
  const { createPool } = await import('../apps/crawler/src/db.mjs')
  loadEnv(root)
  const config = createConfig()
  if (!config.database.url) {
    throw new Error('缺少 DATABASE_URL，请检查仓库根 .env')
  }
  const pool = createPool(config.database)
  try {
    const nowResult = await pool.query('select now() as now')
    const now = new Date(nowResult.rows[0].now).getTime()
    const sources = await pool.query(
      `select source, max(finished_at) as last_ok
         from crawl_run where status = 'ok' group by source order by source`,
    )
    const analysis = await pool.query(
      `select count(*)::int as total,
              count(*) filter (where latest_issue_seq > through_issue_seq)::int as stale
         from lottery_analysis_latest`,
    )
    return {
      dataSources: sources.rows.map((row) => ({
        source: row.source,
        ageSeconds: row.last_ok ? Math.round((now - new Date(row.last_ok).getTime()) / 1000) : null,
      })),
      analysis: analysis.rows[0] ?? null,
    }
  } finally {
    await pool.end().catch(() => {})
  }
}

function formatAge(seconds) {
  if (seconds == null || !Number.isFinite(Number(seconds))) return '无记录'
  const value = Number(seconds)
  if (value < 120) return `${value} 秒前`
  if (value < 7200) return `${Math.round(value / 60)} 分钟前`
  return `${(value / 3600).toFixed(1)} 小时前`
}

async function main() {
  let data
  try {
    data = useDb ? await loadFromDb() : await loadFromUrl(flag('url') || DEFAULT_URL)
  } catch (error) {
    console.error(`[crawl-watch] 读取新鲜度失败：${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
    return
  }

  const result = evaluateHealth({
    dataSources: data.dataSources ?? [],
    analysis: data.analysis ?? null,
  })

  if (!quiet) {
    for (const item of data.dataSources ?? []) {
      console.log(`  ${String(item.source).padEnd(26)} ${formatAge(item.ageSeconds)}`)
    }
    const stale = Number(data.analysis?.stale ?? 0)
    console.log(`  分析快照: ${data.analysis?.total ?? 0} 条，落后 ${stale} 条`)
  }

  if (result.ok) {
    console.log('[crawl-watch] 数据新鲜度正常')
  } else {
    console.error(`[crawl-watch] 发现 ${result.issues.length} 个问题：`)
    for (const issue of result.issues) {
      console.error(`  - ${issue.source}: ${issue.message}`)
    }
    process.exitCode = 1
  }
}

await main()
