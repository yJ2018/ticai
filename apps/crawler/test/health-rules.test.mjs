import assert from 'node:assert/strict'
import test from 'node:test'

import { evaluateHealth, FRESHNESS_RULES } from '../src/health-rules.mjs'

/**
 * 看门狗判定规则的契约：健康数据必须放行、每条链路陈旧都要报出来。
 * 注意 matches/details 只在销售时段抓：开盘时按 2h/6h 判，停售时按 16h/18h 判。
 */

const ALL_HISTORY = [
  'sporttery.history:dlt',
  'sporttery.history:pl3',
  'sporttery.history:pl5',
  'sporttery.history:qxc',
  'cwl.history:ssq',
  'cwl.history:kl8',
]

function healthy(ages = {}, overrides = {}) {
  const dataSources = [
    ...ALL_HISTORY.map((source) => ({ source, ageSeconds: ages[source] ?? 600 })),
    { source: 'sporttery.matches', ageSeconds: ages.matches ?? 300 },
    { source: 'sporttery.match_detail', ageSeconds: ages.details ?? 600 },
    { source: 'sporttery.results', ageSeconds: ages.results ?? 7200 },
  ]
  return { dataSources, analysis: { total: 21, stale: 0 }, ...overrides }
}

// 周一 12:00（交易时段）
const OPEN = new Date('2026-12-14T12:00:00+08:00')
// 周一 03:00（停售时段）
const CLOSED = new Date('2026-12-14T03:00:00+08:00')

test('evaluateHealth: 全部新鲜 → ok', () => {
  const result = evaluateHealth({ ...healthy(), now: OPEN })
  assert.equal(result.ok, true)
  assert.deepEqual(result.issues, [])
})

test('evaluateHealth: 开奖链路超过 8 小时 → 报出该 source', () => {
  const result = evaluateHealth({
    ...healthy({ 'sporttery.history:pl5': FRESHNESS_RULES.historySeconds + 60 }),
    now: OPEN,
  })
  assert.equal(result.ok, false)
  assert.match(result.issues.map((item) => item.source).join(','), /sporttery\.history:pl5/)
})

test('evaluateHealth: 交易时段 matches 超过 2 小时算陈旧', () => {
  const result = evaluateHealth({ ...healthy({ matches: 2 * 3600 + 60 }), now: OPEN })
  assert.equal(result.ok, false)
  assert.match(result.issues[0].message, /在售赛程/)
})

test('evaluateHealth: 停售时段 matches 12 小时内不算陈旧、超过 16 小时才算', () => {
  const ok = evaluateHealth({ ...healthy({ matches: 12 * 3600 }), now: CLOSED })
  assert.equal(ok.ok, true)
  const stale = evaluateHealth({
    ...healthy({ matches: FRESHNESS_RULES.matchesClosedSeconds + 60 }),
    now: CLOSED,
  })
  assert.equal(stale.ok, false)
})

test('evaluateHealth: 停售时段 details 12 小时内不算陈旧、超过 18 小时才算', () => {
  const ok = evaluateHealth({ ...healthy({ details: 12 * 3600 }), now: CLOSED })
  assert.equal(ok.ok, true)
  const stale = evaluateHealth({
    ...healthy({ details: FRESHNESS_RULES.detailsClosedSeconds + 60 }),
    now: CLOSED,
  })
  assert.equal(stale.ok, false)
})

test('evaluateHealth: 分析快照落后开奖 → 告警', () => {
  const result = evaluateHealth({
    ...healthy(),
    analysis: { total: 21, stale: 1 },
    now: OPEN,
  })
  assert.equal(result.ok, false)
  assert.equal(result.issues[0].source, 'analysis')
})

test('evaluateHealth: 缺少 matches 或没有任何开奖记录 → 告警', () => {
  const missingMatches = healthy()
  missingMatches.dataSources = missingMatches.dataSources.filter(
    (item) => item.source !== 'sporttery.matches',
  )
  const result = evaluateHealth({ ...missingMatches, now: OPEN })
  assert.equal(result.ok, false)
  assert.ok(result.issues.some((item) => item.source === 'sporttery.matches'))

  const empty = evaluateHealth({ dataSources: [], analysis: null, now: OPEN })
  assert.equal(empty.ok, false)
  assert.ok(empty.issues.some((item) => item.source === 'lottery.history'))
})
