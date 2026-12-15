import { isBettingOpen } from './bet-window.mjs'

/**
 * 数据新鲜度规则：给 /api/health 的 dataSources 与 analysis 打分。
 *
 * 阈值按各链路的调度频率留余量，并区分销售时段（非销售时段 matches / details 本来就不跑）：
 *   - history：每 3 小时一轮（开奖另有 21:45 + 22:10 的 draws）→ 超过 8 小时算陈旧
 *   - matches：只在销售时段抓，周末停售后最长可以 12 小时没有新记录
 *     → 交易时段 2 小时、停售时段 16 小时
 *   - details：每 3 小时、只在销售时段 → 交易时段 6 小时、停售时段 18 小时
 *   - results：没有待开奖比赛时整轮跳过（不写 ok 记录），不参与判断
 *   - analysis：开奖入库后分析快照重算失败过 → stale > 0 也要告警
 *
 * 纯函数，crawl-watch.mjs、本机看门狗和单测共用。
 */

export const DEFAULT_CONFIG = {
  betWindowWeekday: '11:00-22:00',
  betWindowWeekend: '11:00-23:00',
}

const HOUR = 3600

export const FRESHNESS_RULES = {
  historySeconds: 8 * HOUR,
  matchesOpenSeconds: 2 * HOUR,
  matchesClosedSeconds: 16 * HOUR,
  detailsOpenSeconds: 6 * HOUR,
  detailsClosedSeconds: 18 * HOUR,
}

function ageText(ageSeconds) {
  if (!Number.isFinite(ageSeconds)) {
    return '没有任何成功记录'
  }
  if (ageSeconds < 120) {
    return `${ageSeconds} 秒前`
  }
  if (ageSeconds < 7200) {
    return `${Math.round(ageSeconds / 60)} 分钟前`
  }
  return `${(ageSeconds / 3600).toFixed(1)} 小时前`
}

function limitText(seconds) {
  return `${Math.round(seconds / HOUR)} 小时`
}

/**
 * @param {object} input
 * @param {Array<{source:string, ageSeconds:number|null}>} [input.dataSources] /api/health 的 dataSources
 * @param {{stale?:number}|null} [input.analysis] /api/health 的 analysis
 * @param {Date} [input.now]
 * @param {object} [input.config] 销售时段配置（betWindowWeekday / betWindowWeekend）
 * @returns {{ok:boolean, issues:Array<{source:string, message:string}>}}
 */
export function evaluateHealth({
  dataSources = [],
  analysis = null,
  now = new Date(),
  config = DEFAULT_CONFIG,
} = {}) {
  const issues = []
  const sources = new Map()
  for (const item of dataSources) {
    if (item?.source) {
      sources.set(item.source, item)
    }
  }

  const check = (source, limitSeconds, label) => {
    const row = sources.get(source)
    const age = Number(row?.ageSeconds)
    if (!row || row.ageSeconds == null || !Number.isFinite(age)) {
      issues.push({ source, message: `${label}${ageText(Number.NaN)}` })
      return
    }
    if (age > limitSeconds) {
      issues.push({
        source,
        message: `${label}停在 ${ageText(age)}（上限 ${limitText(limitSeconds)}）`,
      })
    }
  }

  const historySources = [...sources.keys()].filter((name) => name.includes('.history:'))
  if (historySources.length === 0) {
    issues.push({ source: 'lottery.history', message: '没有任何开奖抓取记录' })
  }
  for (const name of historySources) {
    check(name, FRESHNESS_RULES.historySeconds, '开奖')
  }

  const open = isBettingOpen(now, config).open
  check(
    'sporttery.matches',
    open ? FRESHNESS_RULES.matchesOpenSeconds : FRESHNESS_RULES.matchesClosedSeconds,
    '在售赛程',
  )
  check(
    'sporttery.match_detail',
    open ? FRESHNESS_RULES.detailsOpenSeconds : FRESHNESS_RULES.detailsClosedSeconds,
    '伤停/对战数据',
  )

  if (analysis && Number(analysis.stale) > 0) {
    issues.push({
      source: 'analysis',
      message: `${Number(analysis.stale)} 条分析快照落后最新开奖`,
    })
  }

  return { ok: issues.length === 0, issues }
}
