import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createConfig, loadEnv } from '../apps/api/src/config.mjs'
import { closePool, query } from '../apps/api/src/db.mjs'
import { loadDraws } from '../apps/api/src/analysis/compute.mjs'
import {
  buildCombinationCandidates,
  rankNextDigits,
  resolvePredictionConfig,
} from '../apps/api/src/analysis/history-prediction.mjs'

/**
 * 命中率反馈算法的 walk-forward 对照实验（只读）。
 *
 *   npm run eval:hit-rate
 *
 * baseline = 现行预测算法。五个反馈方案都只用「上一期为止」的参考与命中结果：
 *   - 逐位反馈：数字 d 在历史 Top3 候选里的条件命中率，按 λ 混入基础分；
 *   - 组合权重：把每位近期 Top3 命中率相对长期命中率的偏移，作为组合 beam 的权重；
 * 对比 Top1 / Top3 命中率、6 注组合的平均命中位数与最佳组合，并给出配对差分的 95% CI。
 * 同时拿 baseline 与库里已归档的 lottery_prediction_track_stat 对账，确保实验口径没跑偏。
 * 输出：stdout + .tmp/eval-hitrate-report.json（不写库）。
 */

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
loadEnv(ROOT)
const config = createConfig()
const runQuery = (text, params) => query(config, text, params)
const predictionConfig = resolvePredictionConfig({ markovOrder: 2 })

const GAMES = [
  { gameKey: 'pl5', gameNo: '350133', positionCount: 5, allowTwoDigitLast: false },
  { gameKey: 'pl3', gameNo: '35', positionCount: 3, allowTwoDigitLast: false },
  { gameKey: 'qxc', gameNo: '04', positionCount: 7, allowTwoDigitLast: true },
]

function roundScore(value) {
  return Math.round(value * 10) / 10
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

function parseSingleDigit(value) {
  const text = String(value ?? '')
  return /^\d$/.test(text) ? Number(text) : null
}

function parseTrackDigit(value, allowTwoDigit) {
  const single = parseSingleDigit(value)
  if (single !== null) {
    return single
  }
  if (!allowTwoDigit) {
    return null
  }
  const text = String(value ?? '').trim()
  if (!/^\d{1,2}$/.test(text)) {
    return null
  }
  const numeric = Number(text)
  return numeric >= 10 && numeric <= 14 ? numeric : null
}

function comboMatched(value, actuals) {
  let matched = 0
  for (let position = 0; position < actuals.length; position += 1) {
    const actual = actuals[position]
    if (actual !== null && Number(value[position]) === actual) {
      matched += 1
    }
  }
  return matched
}

function comboMetrics(combos, actuals) {
  let matchedSum = 0
  let best = 0
  let exact = 0
  for (const combo of combos) {
    const matched = comboMatched(combo.value, actuals)
    matchedSum += matched
    best = Math.max(best, matched)
    if (matched === actuals.length) {
      exact += 1
    }
  }
  return { count: combos.length, matchedSum, best, exact }
}

/** 逐位 Top3 条件命中率反馈（只使用过去期次的 picks/hits） */
class DigitFeedbackState {
  constructor({ positionCount, windowSize, lambda, pickSmoothing = 20, positionSmoothing = 50 }) {
    this.positionCount = positionCount
    this.windowSize = windowSize
    this.lambda = lambda
    this.pickSmoothing = pickSmoothing
    this.positionSmoothing = positionSmoothing
    this.digitPicks = Array.from({ length: positionCount }, () => Array(10).fill(0))
    this.digitHits = Array.from({ length: positionCount }, () => Array(10).fill(0))
    this.positionHits = Array(positionCount).fill(0)
    this.positionSamples = Array(positionCount).fill(0)
    this.queue = []
  }

  prior(position) {
    const top3Rate =
      (this.positionHits[position] + this.positionSmoothing * 0.3) /
      (this.positionSamples[position] + this.positionSmoothing)
    // Top3 池里 3 个候选，单个候选的条件命中率约等于 Top3 命中率的 1/3。
    return Math.max(top3Rate / 3, 1e-6)
  }

  adjustRanking(ranked, position) {
    const prior = this.prior(position)
    const adjusted = ranked.map((item, baseOrder) => {
      const picks = this.digitPicks[position][item.digit] ?? 0
      const hits = this.digitHits[position][item.digit] ?? 0
      const hitRate = (hits + this.pickSmoothing * prior) / (picks + this.pickSmoothing)
      const relative = clamp(hitRate / prior - 1, -0.5, 0.5)
      return {
        ...item,
        score: item.score + this.lambda * 100 * relative,
        baseOrder,
      }
    })
    adjusted.sort((left, right) => right.score - left.score || left.baseOrder - right.baseOrder)
    return adjusted
  }

  add(records, sign) {
    for (let position = 0; position < this.positionCount; position += 1) {
      const record = records[position]
      const actual = record.actual
      for (const digit of record.picks) {
        this.digitPicks[position][digit] += sign
        if (actual === digit) {
          this.digitHits[position][digit] += sign
        }
      }
      if (record.hitTop3) {
        this.positionHits[position] += sign
      }
      this.positionSamples[position] += sign
    }
  }

  update(records) {
    this.queue.push(records)
    this.add(records, 1)
    if (this.windowSize && this.queue.length > this.windowSize) {
      this.add(this.queue.shift(), -1)
    }
  }
}

/** 逐位历史 Top3 命中率 → 组合打分的权重反馈（不改变逐位 picks） */
class PositionFeedbackState {
  constructor({ positionCount, windowSize, lambda, smoothing = 50 }) {
    this.positionCount = positionCount
    this.windowSize = windowSize
    this.lambda = lambda
    this.smoothing = smoothing
    this.totalHits = Array(positionCount).fill(0)
    this.totalSamples = Array(positionCount).fill(0)
    this.windowHits = Array(positionCount).fill(0)
    this.windowSamples = Array(positionCount).fill(0)
    this.queue = []
  }

  weights() {
    return Array.from({ length: this.positionCount }, (_, position) => {
      const longRate =
        (this.totalHits[position] + this.smoothing * 0.3) /
        (this.totalSamples[position] + this.smoothing)
      const recentRate =
        (this.windowHits[position] + 20 * longRate) / (this.windowSamples[position] + 20)
      const relative = clamp(recentRate / Math.max(longRate, 1e-6) - 1, -0.25, 0.25)
      return 1 + this.lambda * relative
    })
  }

  add(records, sign) {
    for (let position = 0; position < this.positionCount; position += 1) {
      if (records[position].hitTop3) {
        this.windowHits[position] += sign
        this.totalHits[position] += sign
      }
      this.windowSamples[position] += sign
      this.totalSamples[position] += sign
    }
  }

  update(records) {
    this.queue.push(records)
    this.add(records, 1)
    if (this.windowSize && this.queue.length > this.windowSize) {
      const dropped = this.queue.shift()
      // window* 只看滚动窗口；total* 保留全量，所以移除旧记录时只减窗口计数。
      for (let position = 0; position < this.positionCount; position += 1) {
        if (dropped[position].hitTop3) {
          this.windowHits[position] -= 1
        }
        this.windowSamples[position] -= 1
      }
    }
  }
}

function buildWeightedCombinationCandidates(rankedByPosition, weights, limit, poolSize) {
  const candidatePools = rankedByPosition.map((ranked) => ranked.slice(0, poolSize))
  if (candidatePools.some((pool) => pool.length === 0)) {
    return []
  }
  let beams = [{ value: '', score: 0 }]
  for (let position = 0; position < candidatePools.length; position += 1) {
    const nextBeams = []
    for (const beam of beams) {
      for (const candidate of candidatePools[position]) {
        nextBeams.push({
          value: `${beam.value}${candidate.digit}`,
          score: roundScore(beam.score + candidate.score * weights[position]),
        })
      }
    }
    beams = nextBeams
      .sort((left, right) => right.score - left.score || left.value.localeCompare(right.value, 'zh-CN'))
      .slice(0, Math.max(limit * 2, limit))
  }
  return beams.slice(0, limit)
}

function createVariantDefinitions(positionCount) {
  return [
    {
      key: 'digit-full-0.25',
      label: '逐位命中率反馈 λ=0.25 · 全历史',
      state: new DigitFeedbackState({ positionCount, windowSize: null, lambda: 0.25 }),
    },
    {
      key: 'digit-full-0.50',
      label: '逐位命中率反馈 λ=0.50 · 全历史',
      state: new DigitFeedbackState({ positionCount, windowSize: null, lambda: 0.5 }),
    },
    {
      key: 'digit-roll300-0.25',
      label: '逐位命中率反馈 λ=0.25 · 近300期',
      state: new DigitFeedbackState({ positionCount, windowSize: 300, lambda: 0.25 }),
    },
    {
      key: 'digit-roll300-0.50',
      label: '逐位命中率反馈 λ=0.50 · 近300期',
      state: new DigitFeedbackState({ positionCount, windowSize: 300, lambda: 0.5 }),
    },
    {
      key: 'position-roll300-0.50',
      label: '逐位命中率反馈组合权重 λ=0.50 · 近300期',
      state: new PositionFeedbackState({ positionCount, windowSize: 300, lambda: 0.5 }),
      combosOnly: true,
    },
  ]
}

function evaluateGame({ gameKey, positionCount, allowTwoDigitLast, draws }) {
  const sorted = [...draws].sort((left, right) => left.issueSeq - right.issueSeq)
  const minTrainingByPosition = Array.from({ length: positionCount }, (_, position) => {
    const totalSingle = sorted.reduce(
      (count, entry) => count + (parseSingleDigit(entry.numbers[position]) !== null ? 1 : 0),
      0,
    )
    return Math.min(30, Math.max(10, totalSingle - 1))
  })
  const prefixes = Array.from({ length: positionCount }, () => [])
  const variants = createVariantDefinitions(positionCount)
  const issueRecords = []
  let sampleCount = 0

  for (const entry of sorted) {
    const actuals = Array.from({ length: positionCount }, (_, position) =>
      parseTrackDigit(entry.numbers[position], allowTwoDigitLast && position === positionCount - 1),
    )
    const trackable = actuals.every((value) => value !== null)
    const ready = prefixes.every(
      (prefix, position) => prefix.length >= minTrainingByPosition[position],
    )

    if (trackable && ready) {
      const baseRanked = prefixes.map((prefix) => rankNextDigits(prefix, predictionConfig))
      const basePicks = baseRanked.map((ranked) => ranked.slice(0, 3).map((item) => item.digit))
      const basePositionRecords = baseRanked.map((ranked, position) => {
        const picks = basePicks[position]
        const actual = actuals[position]
        return {
          picks,
          actual,
          hitTop1: picks[0] === actual,
          hitTop3: picks.includes(actual),
        }
      })
      const baseHits = {
        top1Hits: basePositionRecords.filter((item) => item.hitTop1).length,
        top3Hits: basePositionRecords.filter((item) => item.hitTop3).length,
      }
      const baseCombos = buildCombinationCandidates(
        baseRanked.map((ranked) => ({ candidates: ranked.slice(0, 5) })),
        predictionConfig,
      )
      const issueMetrics = {
        base: { ...baseHits, ...comboMetrics(baseCombos, actuals) },
      }
      const pendingUpdates = []

      for (const variant of variants) {
        if (variant.combosOnly) {
          const weights = variant.state.weights()
          const combos = buildWeightedCombinationCandidates(
            baseRanked,
            weights,
            predictionConfig.combinationLimit,
            predictionConfig.combinationPoolSize,
          )
          issueMetrics[variant.key] = { ...baseHits, ...comboMetrics(combos, actuals) }
          pendingUpdates.push({ variant, records: basePositionRecords })
          continue
        }

        const adjustedRanked = baseRanked.map((ranked, position) =>
          variant.state.adjustRanking(ranked, position),
        )
        const positionRecords = adjustedRanked.map((ranked, position) => {
          const picks = ranked.slice(0, 3).map((item) => item.digit)
          const actual = actuals[position]
          return {
            picks,
            actual,
            hitTop1: picks[0] === actual,
            hitTop3: picks.includes(actual),
          }
        })
        const combos = buildCombinationCandidates(
          adjustedRanked.map((ranked) => ({ candidates: ranked.slice(0, 5) })),
          predictionConfig,
        )
        issueMetrics[variant.key] = {
          top1Hits: positionRecords.filter((item) => item.hitTop1).length,
          top3Hits: positionRecords.filter((item) => item.hitTop3).length,
          ...comboMetrics(combos, actuals),
        }
        pendingUpdates.push({ variant, records: positionRecords })
      }

      for (const { variant, records } of pendingUpdates) {
        variant.state.update(records)
      }

      issueRecords.push({ issue: entry.issue, issueSeq: entry.issueSeq, metrics: issueMetrics })
      sampleCount += 1
    }

    for (let position = 0; position < positionCount; position += 1) {
      const actual = actuals[position]
      if (actual !== null && actual <= 9) {
        prefixes[position].push(actual)
      }
    }
  }

  return { sampleCount, issueRecords, variants }
}

function mean(values) {
  if (values.length === 0) {
    return 0
  }
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function pairedStats(differences) {
  const n = differences.length
  const delta = mean(differences)
  if (n <= 1) {
    return { delta, se: 0, lower: delta, upper: delta }
  }
  const variance =
    differences.reduce((sum, value) => sum + (value - delta) ** 2, 0) / (n - 1)
  const se = Math.sqrt(variance / n)
  return { delta, se, lower: delta - 1.96 * se, upper: delta + 1.96 * se }
}

function summarize(issues, variantKey, positionCount, baselineKey = 'base') {
  const n = issues.length
  if (n === 0) {
    return null
  }
  const top1Rates = []
  const top3Rates = []
  const comboMatchedRates = []
  const bestMatches = []
  const exactIssues = []
  const baseTop1Rates = []
  const baseTop3Rates = []
  const baseComboMatchedRates = []
  const baseBestMatches = []
  const baseExactIssues = []
  const top1Diffs = []
  const top3Diffs = []
  const comboMatchedDiffs = []
  const bestDiffs = []

  for (const issue of issues) {
    const variant = issue.metrics[variantKey]
    const baseline = issue.metrics[baselineKey]
    const top1Rate = variant.top1Hits / positionCount
    const top3Rate = variant.top3Hits / positionCount
    const comboMatchedRate = variant.count > 0 ? variant.matchedSum / variant.count : 0
    const baseTop1Rate = baseline.top1Hits / positionCount
    const baseTop3Rate = baseline.top3Hits / positionCount
    const baseComboMatchedRate = baseline.count > 0 ? baseline.matchedSum / baseline.count : 0

    top1Rates.push(top1Rate)
    top3Rates.push(top3Rate)
    comboMatchedRates.push(comboMatchedRate)
    bestMatches.push(variant.best)
    exactIssues.push(variant.best === positionCount ? 1 : 0)
    baseTop1Rates.push(baseTop1Rate)
    baseTop3Rates.push(baseTop3Rate)
    baseComboMatchedRates.push(baseComboMatchedRate)
    baseBestMatches.push(baseline.best)
    baseExactIssues.push(baseline.best === positionCount ? 1 : 0)
    top1Diffs.push(top1Rate - baseTop1Rate)
    top3Diffs.push(top3Rate - baseTop3Rate)
    comboMatchedDiffs.push(comboMatchedRate - baseComboMatchedRate)
    bestDiffs.push(variant.best - baseline.best)
  }

  return {
    samples: n,
    top1Rate: mean(top1Rates),
    top3Rate: mean(top3Rates),
    top1Diff: pairedStats(top1Diffs),
    top3Diff: pairedStats(top3Diffs),
    comboAvgMatched: mean(comboMatchedRates),
    comboMatchedDiff: pairedStats(comboMatchedDiffs),
    comboBestAvg: mean(bestMatches),
    comboBestDiff: pairedStats(bestDiffs),
    exactIssues: exactIssues.reduce((sum, value) => sum + value, 0),
    exactIssueRate: mean(exactIssues),
    baseTop1Rate: mean(baseTop1Rates),
    baseTop3Rate: mean(baseTop3Rates),
    baseComboAvgMatched: mean(baseComboMatchedRates),
    baseComboBestAvg: mean(baseBestMatches),
    baseExactIssues: baseExactIssues.reduce((sum, value) => sum + value, 0),
  }
}

function pct(value, digits = 3) {
  return `${(value * 100).toFixed(digits)}%`
}

function pp(value, digits = 3) {
  const sign = value > 0 ? '+' : ''
  return `${sign}${(value * 100).toFixed(digits)}pp`
}

function printSummary(gameKey, variant, windowName, summary) {
  if (!summary) {
    return
  }
  const { top1Diff, top3Diff, comboMatchedDiff, comboBestDiff } = summary
  console.log(
    [
      gameKey,
      windowName,
      variant,
      `n=${summary.samples}`,
      `T1=${pct(summary.top1Rate, 3)} (${pp(top1Diff.delta, 3)}, 95%CI ${pp(top1Diff.lower, 3)}..${pp(top1Diff.upper, 3)})`,
      `T3=${pct(summary.top3Rate, 3)} (${pp(top3Diff.delta, 3)}, 95%CI ${pp(top3Diff.lower, 3)}..${pp(top3Diff.upper, 3)})`,
      `组合均中=${summary.comboAvgMatched.toFixed(4)} (${pp(comboMatchedDiff.delta, 4)})`,
      `最佳组合=${summary.comboBestAvg.toFixed(4)} (${pp(comboBestDiff.delta, 4)})`,
      `全中=${summary.exactIssues}`,
    ].join(' | '),
  )
}

async function loadBaselineStat(gameNo, configKey) {
  const { rows } = await runQuery(
    `select samples, payload->'overall' as overall, payload->'combinations' as combinations
       from lottery_prediction_track_stat
      where game_no = $1 and config_key = $2`,
    [gameNo, configKey],
  )
  return rows[0] ?? null
}

async function main() {
  const report = {}
  for (const game of GAMES) {
    const draws = await loadDraws(runQuery, game.gameNo)
    if (draws.length === 0) {
      console.log(`[eval] ${game.gameKey}: 无开奖数据`)
      continue
    }
    const startedAt = Date.now()
    const result = evaluateGame({ ...game, draws })
    const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1)
    const stat = await loadBaselineStat(game.gameNo, 'markov=2')
    const baseline = summarize(result.issueRecords, 'base', game.positionCount)
    const baselineCheck = stat
      ? {
          samples: [baseline.samples, Number(stat.samples)],
          top1Hits: [
            result.issueRecords.reduce((sum, issue) => sum + issue.metrics.base.top1Hits, 0),
            Number(stat.overall?.top1Hits),
          ],
          top3Hits: [
            result.issueRecords.reduce((sum, issue) => sum + issue.metrics.base.top3Hits, 0),
            Number(stat.overall?.top3Hits),
          ],
          comboMatchedSum: [
            result.issueRecords.reduce((sum, issue) => sum + issue.metrics.base.matchedSum, 0),
            Math.round(Number(stat.combinations?.avgMatched ?? 0) * Number(stat.combinations?.samples ?? 0)),
          ],
          comboExactHits: [
            result.issueRecords.reduce((sum, issue) => sum + issue.metrics.base.exact, 0),
            Number(stat.combinations?.exactHits),
          ],
        }
      : null

    console.log(`\n[${game.gameKey}] ${draws.length} 期开奖, walk-forward 样本 ${result.sampleCount}, 用时 ${elapsed}s`)
    if (baselineCheck) {
      const mismatch = Object.entries(baselineCheck).filter(([, pair]) => pair[0] !== pair[1])
      console.log(
        `[${game.gameKey}] baseline 对账（experiment vs DB）：${
          mismatch.length === 0
            ? '一致'
            : `不一致 ${mismatch.map(([key, pair]) => `${key}=${pair[0]}/${pair[1]}`).join(', ')}`
        }`,
      )
    }
    console.log(
      `[${game.gameKey}] ${stat ? 'DB 全量样本' : '样本'}：${baseline.samples} 期 · Top1 ${pct(baseline.top1Rate, 3)} · Top3 ${pct(baseline.top3Rate, 3)} · 组合均中 ${baseline.comboAvgMatched.toFixed(4)} · 最佳组合 ${baseline.comboBestAvg.toFixed(4)}`,
    )

    const lastWindow = result.issueRecords.slice(-1000)
    for (const variant of result.variants) {
      const full = summarize(result.issueRecords, variant.key, game.positionCount)
      const last = summarize(lastWindow, variant.key, game.positionCount)
      printSummary(game.gameKey, variant.label, '全量', full)
      printSummary(game.gameKey, variant.label, '近1000期', last)
    }

    report[game.gameKey] = {
      draws: draws.length,
      samples: result.sampleCount,
      baseline,
      baselineCheck,
      variants: result.variants.map((variant) => ({
        key: variant.key,
        label: variant.label,
        full: summarize(result.issueRecords, variant.key, game.positionCount),
        last1000: summarize(lastWindow, variant.key, game.positionCount),
      })),
    }
  }

  mkdirSync(resolve(ROOT, '.tmp'), { recursive: true })
  writeFileSync(resolve(ROOT, '.tmp', 'eval-hitrate-report.json'), JSON.stringify(report, null, 2))
  console.log('\n[eval] 报告已写入 .tmp/eval-hitrate-report.json')
}

try {
  await main()
} finally {
  await closePool()
}
