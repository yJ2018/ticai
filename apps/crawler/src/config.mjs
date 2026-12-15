import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/** 爬虫配置。查找顺序：apps/crawler/.env → 仓库根 .env。 */

export function loadEnv(rootDir) {
  for (const path of [resolve(rootDir, 'apps/crawler/.env'), resolve(rootDir, '.env')]) {
    if (!existsSync(path)) {
      continue
    }
    let text = ''
    try {
      text = readFileSync(path, 'utf8')
    } catch {
      continue
    }
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line || line.startsWith('#')) {
        continue
      }
      const separator = line.indexOf('=')
      if (separator <= 0) {
        continue
      }
      const key = line.slice(0, separator).trim()
      if (!key || key in process.env) {
        continue
      }
      let value = line.slice(separator + 1).trim()
      const quote = value[0]
      if ((quote === '"' || quote === "'") && value.length >= 2 && value.endsWith(quote)) {
        value = value.slice(1, -1)
      }
      process.env[key] = value
    }
  }
}

function intEnv(name, fallback) {
  const parsed = Number(process.env[name])
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback
}

/** 允许 0（=关掉兜底重试），所以不能复用 intEnv——它把 0 当无效值。 */
function minutesEnv(name, fallback, max) {
  const raw = process.env[name]
  if (raw === undefined || raw === '') {
    return fallback
  }
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback
  }
  return Math.min(Math.floor(parsed), max)
}

export function createConfig() {
  const ssl = (process.env.DATABASE_SSL ?? '').toLowerCase()

  return {
    database: {
      url: process.env.DATABASE_URL ?? '',
      ssl: ssl === '1' || ssl === 'true' ? { rejectUnauthorized: false } : false,
      poolMax: intEnv('CRAWLER_POOL_MAX', 4),
      statementTimeoutMs: intEnv('CRAWL_STATEMENT_TIMEOUT_MS', 180_000),
    },
    sportteryBase: (process.env.SPORTTERY_BASE || 'https://webapi.sporttery.cn').replace(/\/$/, ''),
    // 福彩开奖公告（双色球 / 快乐8）
    cwlBase: (process.env.CWL_BASE || 'https://www.cwl.gov.cn').replace(/\/$/, ''),
    // 两个请求之间至少隔这么久，别把体彩当自家接口打
    delayMs: intEnv('CRAWL_DELAY_MS', 1_200),
    timeoutMs: intEnv('CRAWL_TIMEOUT_MS', 20_000),
    // 整轮抓取间隔（分钟），默认 3 小时：history / details 用这个
    intervalMinutes: intEnv('CRAWL_INTERVAL_MINUTES', 180),
    // 赔率变化快，matches 单独提速，默认 30 分钟
    matchesMinutes: intEnv('CRAWL_MATCHES_MINUTES', 30),
    // 对战数据每轮覆盖多少场（默认覆盖全部在售）
    detailsLimit: intEnv('CRAWL_DETAILS_LIMIT', 40),
    // 对战数据是否抓全部 7 个源（积分/交锋/近况/射手）；关掉只抓伤停
    detailsFull: (process.env.CRAWL_DETAILS_FULL ?? '1') !== '0',
    // 阵容：ESPN 赛前约 1 小时公布，20 分钟一轮才追得上
    lineupsMinutes: intEnv('CRAWL_LINEUPS_MINUTES', 20),
    // 每轮最多处理多少场阵容（跨境写库慢，一轮 8 场约 7 分钟）
    lineupsLimit: intEnv('CRAWL_LINEUPS_LIMIT', 8),
    // 竞彩销售时段（北京时间），非销售时段不抓比赛相关数据
    betWindowWeekday: process.env.BET_WINDOW_WEEKDAY || '11:00-22:00',
    betWindowWeekend: process.env.BET_WINDOW_WEEKEND || '11:00-23:00',
    // 单条语句上限：跨境写库 + 49 场批量 upsert 时 60s 会撞线
    statementTimeoutMs: intEnv('CRAWL_STATEMENT_TIMEOUT_MS', 180_000),
    // 阵容走 ESPN，不发体彩请求；凌晨场次的官方名单正是在停售时段公布，所以默认不过闸门
    lineupsGate: (process.env.CRAWL_LINEUPS_GATE ?? '0') !== '0',
    // 每日预热：北京时间几点整跑一轮「仅官方数据」（不受销售时段限制）
    dailyHour: Math.min(intEnv('CRAWL_DAILY_HOUR', 9), 23),
    // 每日开奖抓取：双色球 21:15 直播、排列3/5 与大乐透 21:25 开奖，数据一般 21:30–21:40 可查；
    // 默认 21:45 抓一轮，22:10 再兜底一次（上游偶尔晚十几分钟才出结果）
    drawHour: Math.min(intEnv('CRAWL_DRAW_HOUR', 21), 23),
    drawMinute: Math.min(intEnv('CRAWL_DRAW_MINUTE', 45), 59),
    drawRetryMinutes: minutesEnv('CRAWL_DRAW_RETRY_MINUTES', 25, 180),
    // 每日开奖任务只抓这几个彩种：全六彩种交给 3 小时的 history 轮次
    drawGames: (process.env.CRAWL_DRAW_GAMES || 'pl5,dlt,ssq')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
    retries: intEnv('CRAWL_RETRIES', 2),
    historyPageSize: intEnv('CRAWL_HISTORY_PAGE_SIZE', 100),
    maxPages: intEnv('CRAWL_MAX_PAGES', 200),
    gameNos: (process.env.CRAWL_GAMES || '350133,35,85,04,ssq,kl8')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  }
}
