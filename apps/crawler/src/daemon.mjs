import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { formatClock, isBettingOpen, msUntilWindowOpen } from './bet-window.mjs'
import { createConfig, loadEnv } from './config.mjs'
import { createPool, failOrphanRuns } from './db.mjs'
import { dailySlots, msUntilNextDaily } from './daily-schedule.mjs'
import { crawlDetails } from './tasks/details.mjs'
import { expireStartedMatches } from './tasks/expire.mjs'
import { crawlHistory } from './tasks/history.mjs'
import { crawlLineupsEspn } from './tasks/lineups-espn.mjs'
import { crawlMatches } from './tasks/matches.mjs'
import { crawlOfficialData, describeOfficialResult } from './tasks/official.mjs'
import { crawlMatchResults, hasPendingResults } from './tasks/results.mjs'

/**
 * 本地常驻爬虫：抓取在本机完成，写入云端数据库。
 *
 * 几条链路的合理频率差很多，用单一 cron 会互相拖累，所以分开调度：
 *   matches  30 分钟  —— 赔率变化快，但一轮要几十秒（跨境写库）
 *   results  30 分钟  —— 赛果开奖，无待开奖比赛时自动跳过
 *   lineups  20 分钟  —— 赛前 2.5 小时窗口，ESPN 官方阵容（纯 HTTP）
 *   history  3 小时   —— 开奖一天一次
 *   details  3 小时   —— 伤停/对战数据，7 个源，最贵
 *   expire   30 分钟  —— 纯本地停售收敛
 *
 * 每条链路独立 setInterval + 运行锁：上一轮没跑完就跳过，不会堆积。
 * 队列分 high / low 两条车道，互不阻塞；每个任务带超时（见 TASKS 的 timeoutMs），
 * 超时会 abort 在途请求并释放车道，避免一个卡死的 details 冻住整条管线。
 */

const repoRoot = resolve(fileURLToPath(new URL('../../../', import.meta.url)))
loadEnv(repoRoot)

const config = createConfig()

if (!config.database.url) {
  console.error('缺少 DATABASE_URL：请在仓库根 .env 里配置云端数据库连接串')
  process.exit(1)
}

const pool = createPool(config.database)

// 上一轮如果是崩溃收场，crawl_run 会留下永远 running 的记录；开机先收尾再调度
failOrphanRuns(pool)
  .then((count) => {
    if (count > 0) {
      console.log(`[crawler] 清理 ${count} 条上次中断留下的 running 记账`)
    }
  })
  .catch((error) => {
    console.error('[crawler] 清理中断记账失败：', error.message)
  })

const queued = new Set()
const busy = new Set()
let stopping = false

/** 整轮间隔（history / details），默认 3 小时。 */
const EVERY_MS = config.intervalMinutes * 60_000
/** 赔率单独提速，默认 30 分钟。 */
const MATCHES_MS = config.matchesMinutes * 60_000
/** 阵容赛前才公布，单独周期，默认 60 分钟。 */
const LINEUPS_MS = config.lineupsMinutes * 60_000

/**
 * 两条车道：
 *   high —— expire / matches / results / lineups / draws：时间敏感、单轮短
 *   low  —— history / details / official：重、慢
 * 同一车道内仍然串行（跨境写库延迟高，并发只会互相抢连接），两条车道互不阻塞。
 * 2026-12-14 之前所有任务共用一条队列：一轮 details 卡 14 分钟，
 * 会把 30 分钟一轮的赔率和 21:45 的开奖抓取全挡在后面（队头阻塞）。
 */
const lanes = { high: Promise.resolve(), low: Promise.resolve() }
/** 超时后已被 abort、但底层 Promise 还没落地的任务：结束前不再排同名任务，避免叠着跑。 */
const zombies = new Set()

const TASKS = [
  {
    name: 'expire',
    // 纯本地状态收敛，不发任何请求，所以不受销售时段闸门限制
    gate: false,
    lane: 'high',
    timeoutMs: 2 * 60_000,
    everyMs: MATCHES_MS,
    run: async () => {
      const summary = await expireStartedMatches({ pool })
      return `${summary.closed} 场已开赛 → 停售`
    },
  },
  {
    name: 'matches',
    // 非销售时段盘口不会变，抓了也是白跑
    gate: true,
    lane: 'high',
    timeoutMs: 5 * 60_000,
    everyMs: MATCHES_MS,
    run: async ({ signal }) => {
      const summary = await crawlMatches({ pool, config, signal })
      return `${summary.matches} 场 · 赔率变更 ${summary.changed} · 下架 ${summary.closed} · 跳过 ${summary.skipped}`
    },
  },
  {
    name: 'results',
    // 开奖在赛后（19 点后结束的比赛第二天早上开奖），和销售时段无关。
    // 没有「已开赛但还没拿到赛果」的比赛就跳过，避免空转。
    gate: false,
    lane: 'high',
    timeoutMs: 5 * 60_000,
    everyMs: MATCHES_MS,
    run: async ({ signal }) => {
      if (!(await hasPendingResults(pool))) {
        return '无待开奖比赛，跳过'
      }
      const summary = await crawlMatchResults({ pool, config, days: 3, signal })
      return `${summary.matches} 场 · 变更 ${summary.changed} · 回写比分 ${summary.matchesSynced}`
    },
  },
  {
    name: 'history',
    lane: 'low',
    timeoutMs: 20 * 60_000,
    everyMs: EVERY_MS,
    run: async ({ signal }) => {
      const list = await crawlHistory({ pool, config, signal })
      return list
        .map((item) => {
          if (item.error) {
            return `${item.game}:失败(${item.error})`
          }
          // 写入期数后面带上「本轮重算了几条分析快照」，方便确认开奖后分析跟上了
          const analysis = item.analysisComputed ? `+分析${item.analysisComputed}` : ''
          return `${item.game}:${item.saved}${analysis}`
        })
        .join(' · ')
    },
  },
  {
    name: 'details',
    gate: true,
    lane: 'low',
    timeoutMs: 30 * 60_000,
    everyMs: EVERY_MS,
    run: async ({ signal }) => {
      // 覆盖全部在售比赛，而不是只抓最近 10 场：伤停越全，分析越准
      const summary = await crawlDetails({
        pool,
        config,
        limit: config.detailsLimit,
        full: config.detailsFull,
        signal,
      })
      return `${summary.matches} 场 · 伤停 ${summary.injuries} · 比分 ${summary.results} · 失败 ${summary.failed}`
    },
  },
  {
    name: 'lineups',
    gate: config.lineupsGate,
    lane: 'high',
    timeoutMs: 5 * 60_000,
    everyMs: LINEUPS_MS,
    run: async ({ signal }) => {
      const summary = await crawlLineupsEspn({
        pool,
        windowHours: 2.5,
        limit: config.lineupsLimit,
        signal,
      })
      return `${summary.matched} 场候选 · 入库 ${summary.found} · 球员 ${summary.players}`
    },
  },
  {
    name: 'official',
    // 每天定时预热，开盘前把官网数据刷一遍；不受销售时段限制
    gate: false,
    lane: 'low',
    timeoutMs: 40 * 60_000,
    everyMs: 0,
    run: async ({ signal }) => describeOfficialResult(await crawlOfficialData({ pool, config, signal })),
  },
  {
    name: 'draws',
    // 每天开奖后单独抓一轮：双色球 21:15 直播、排列3/5 与大乐透 21:25 开奖。
    // 3 小时的 history 轮次对开奖太慢（最多晚三小时），这里只抓 CRAWL_DRAW_GAMES。
    gate: false,
    lane: 'high',
    timeoutMs: 10 * 60_000,
    everyMs: 0,
    run: async ({ signal }) => {
      const list = await crawlHistory({ pool, config, gameKeys: config.drawGames, signal })
      return list
        .map((item) => {
          if (item.error) {
            return `${item.game}:失败(${item.error})`
          }
          const analysis = item.analysisComputed ? `+分析${item.analysisComputed}` : ''
          return `${item.game}:${item.saved}${analysis}`
        })
        .join(' · ')
    },
  },
]

function stamp() {
  return new Date().toLocaleTimeString('zh-CN', { hour12: false })
}

async function runTask(task) {
  if (stopping) {
    return
  }
  busy.add(task.name)
  const startedAt = Date.now()
  const timeoutMs = task.timeoutMs ?? 0
  const controller = new AbortController()
  let timer = null
  let timedOut = false

  console.log(
    `[${stamp()}] ${task.name.padEnd(8)} start  车道=${task.lane === 'low' ? 'low' : 'high'}` +
      ` 超时=${Math.round(timeoutMs / 60_000)}分钟`,
  )

  const work = Promise.resolve().then(() => task.run({ signal: controller.signal }))
  // 超时以后 race 先抛了，work 之后若再失败不能变成未处理拒绝
  work.finally(() => zombies.delete(task.name)).catch(() => {})

  try {
    const detail =
      timeoutMs > 0
        ? await Promise.race([
            work,
            new Promise((_, reject) => {
              timer = setTimeout(() => {
                timedOut = true
                zombies.add(task.name)
                controller.abort()
                reject(new Error(`超时 ${Math.round(timeoutMs / 60_000)} 分钟，已中止`))
                // 卡在数据库语句上的路径收到 abort 也要等语句超时（180s）；
                // 再给一个完整超时窗口仍不结束，就强制放行，别让这条链路永远失联。
                setTimeout(() => {
                  if (zombies.delete(task.name)) {
                    console.error(`[${stamp()}] ${task.name.padEnd(8)} 超时后仍未结束，已强制放行`)
                  }
                }, timeoutMs).unref?.()
              }, timeoutMs)
            }),
          ])
        : await work
    console.log(
      `[${stamp()}] ${task.name.padEnd(8)} ok  ${detail}  (${((Date.now() - startedAt) / 1000).toFixed(1)}s)`,
    )
  } catch (error) {
    console.error(
      `[${stamp()}] ${task.name.padEnd(8)} ${timedOut ? '超时' : '失败'} ` +
        `${error instanceof Error ? error.message : String(error)}`,
    )
  } finally {
    if (timer) {
      clearTimeout(timer)
    }
    busy.delete(task.name)
  }
}

/** 入队；同一任务已有排队项时跳过，避免堆积。车道按任务优先级选。 */
function enqueue(task) {
  if (stopping || queued.has(task.name)) {
    return
  }
  if (zombies.has(task.name)) {
    console.log(`[${stamp()}] ${task.name.padEnd(8)} 跳过：上一轮超时后还未结束`)
    return
  }
  queued.add(task.name)
  const lane = task.lane === 'low' ? 'low' : 'high'
  lanes[lane] = lanes[lane]
    .then(async () => {
      try {
        await runTask(task)
      } finally {
        queued.delete(task.name)
      }
    })
    .catch((error) => {
      // 车道链不能因为一次意外拒绝就断掉（后续 then 永不执行 → 整条车道失联）
      console.error(`[crawler] ${lane} 车道异常：${error instanceof Error ? error.message : String(error)}`)
    })
}

const kickoffs = []
const intervals = []

/** 到点先过销售时段闸门；关盘就不入队，并排一个「开盘即补跑」的定时器。 */
const catchUps = new Map()

function tick(task) {
  if (stopping) {
    return
  }
  if (task.gate) {
    const status = isBettingOpen(new Date(), config)
    if (!status.open) {
      console.log(
        `[${stamp()}] ${task.name.padEnd(8)} 跳过：非销售时段 ${status.clock.label}` +
          `（销售 ${formatClock(status.window.start)}-${formatClock(status.window.end)}）`,
      )

      // 10:58 跳过、11:28 才轮到下一轮的话，开盘后半小时都是旧数据；
      // 这里按开盘时刻补一次，不算额外的抓取频率。
      if (!catchUps.has(task.name)) {
        const delay = msUntilWindowOpen(new Date(), config) + 5_000
        const timer = setTimeout(() => {
          catchUps.delete(task.name)
          tick(task)
        }, delay)
        catchUps.set(task.name, timer)
      }
      return
    }
  }
  enqueue(task)
}

TASKS.forEach((task, index) => {
  // everyMs = 0 的任务（每日预热）由独立定时器调度，不进周期循环
  if (!task.everyMs) {
    return
  }
  // 错开首次执行，避免几条链路同时打上游
  kickoffs.push(
    setTimeout(() => {
      tick(task)
      intervals.push(setInterval(() => tick(task), task.everyMs))
    }, index * 5_000),
  )
})

// 每日定时任务：预热 09:00、开奖 21:45 + 22:10 兜底（时刻见 CRAWL_DAILY_HOUR / CRAWL_DRAW_*）
// 用 label 当键，同一天时刻重排时替换旧句柄，数组/Map 不会每天长一条
const dailyTimers = new Map()

function pad2(value) {
  return String(value).padStart(2, '0')
}

function scheduleDaily(task, hour, minute, label) {
  const delay = msUntilNextDaily(hour, minute)
  console.log(
    `  每日${label}: 每天 ${pad2(hour)}:${pad2(minute)}（北京时间，约 ${Math.round(delay / 60_000)} 分钟后）`,
  )
  const timer = setTimeout(() => {
    enqueue(task)
    scheduleDaily(task, hour, minute, label)
  }, delay)
  dailyTimers.set(label, timer)
}

scheduleDaily(TASKS.find((task) => task.name === 'official'), config.dailyHour, 0, '预热')

dailySlots(config.drawHour, config.drawMinute, config.drawRetryMinutes).forEach((slot, index) => {
  scheduleDaily(
    TASKS.find((task) => task.name === 'draws'),
    slot.hour,
    slot.minute,
    index === 0 ? '开奖抓取' : '开奖兜底',
  )
})

console.log('─'.repeat(64))
console.log('ticai 本地爬虫已启动（抓取在本机，写入云端数据库）')
try {
  console.log(`  数据库 : ${new URL(config.database.url).host}`)
} catch {
  console.log('  数据库 : 连接串格式异常')
}
console.log(
  `  调度   : matches 每 ${config.matchesMinutes} 分钟 · lineups 每 ${config.lineupsMinutes} 分钟 · history/details 每 ${config.intervalMinutes} 分钟`,
)
console.log(
  '  队列   : high（expire/matches/results/lineups/draws）与 low（history/details/official）双车道，单任务超时 ' +
    `${Math.round(Math.min(...TASKS.map((task) => task.timeoutMs ?? 0)) / 60_000)}–` +
    `${Math.round(Math.max(...TASKS.map((task) => task.timeoutMs ?? 0)) / 60_000)} 分钟`,
)
console.log(`  销售时段: 平日 ${config.betWindowWeekday} · 周末 ${config.betWindowWeekend}（北京时间）`)
console.log('  退出   : Ctrl+C')
console.log('─'.repeat(64))

function shutdown(signal) {
  if (stopping) {
    return
  }
  stopping = true
  console.log(`\n[crawler] 收到 ${signal}，等待当前批次结束后退出…`)

  for (const handle of kickoffs) {
    clearTimeout(handle)
  }
  for (const handle of intervals) {
    clearInterval(handle)
  }
  for (const handle of dailyTimers.values()) {
    clearTimeout(handle)
  }
  for (const timer of catchUps.values()) {
    clearTimeout(timer)
  }
  catchUps.clear()

  const deadline = Date.now() + 60_000
  const timer = setInterval(async () => {
    const idle = busy.size === 0 && queued.size === 0
    if (idle || Date.now() > deadline) {
      clearInterval(timer)
      await pool.end().catch(() => {})
      process.exit(0)
    }
  }, 500)
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))

// 常驻进程不能因为一次未捕获的拒绝就静默退出：记录后继续跑，下一轮照常调度。
process.on('unhandledRejection', (reason) => {
  console.error('[crawler] 未处理的 Promise 拒绝：', reason instanceof Error ? reason.message : reason)
})

// 真正的未捕获异常无法安全续跑：留下栈再退出，交给 supervisor 拉起。
process.on('uncaughtException', (error) => {
  console.error('[crawler] 未捕获异常，进程退出（supervisor 会自动重启）：', error)
  process.exit(1)
})
