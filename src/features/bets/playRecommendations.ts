import type { LotteryNumbers } from '../../api/betApi'
import type { PredictionPositionAnalysis } from '../../domain/analysisTypes'

/**
 * 排列三「按玩法推荐」的派生数据。
 *
 * 服务端只预算了分位候选（每位 Top3 + 候选分数）和直选单式组合。
 * 这里用同一份分位候选展开另外三种玩法，不再另起一套推荐算法：
 *   - 直选复式：每位 Top3 的笛卡尔积（3×3×3 = 27 注）
 *   - 组选6：展开后三位各不相同，按从小到大归一成一组
 *   - 组选3：展开后恰有两位相同，归成「重号 + 单号」
 *
 * 组选按同一组号码里得分最高的排列排序，去重后取前 N 组。
 */

export type RecommendationTicket = {
  /** 同一个推荐列表内唯一 */
  id: string
  /** 号码短文案：096、069、重9 单6、0/2/9 | 9/7/5 | 6/3/2 */
  label: string
  /** 单张票的注数（复式 > 1） */
  units: number
  numbers: LotteryNumbers
  title: string
}

export type Pl3PlayRecommendations = {
  directMultiple: RecommendationTicket | null
  group3: RecommendationTicket[]
  group6: RecommendationTicket[]
}

const EMPTY_RECOMMENDATIONS: Pl3PlayRecommendations = {
  directMultiple: null,
  group3: [],
  group6: [],
}

/** 与服务端单张票上限一致 */
const MAX_RECOMMENDATION_UNITS = 1000
const DEFAULT_LIMIT = 6
const UNIT_PRICE = 2

type PlayPosition = Pick<PredictionPositionAnalysis, 'picks' | 'candidates'>
type RankedGroup = { key: string; digits: number[]; score: number }

function uniquePlayableDigits(picks: readonly number[]): number[] {
  return Array.from(
    new Set(
      picks.filter(
        (digit) => Number.isInteger(digit) && digit >= 0 && digit <= 9,
      ),
    ),
  )
}

function compareRanked(left: RankedGroup, right: RankedGroup) {
  return right.score - left.score || left.key.localeCompare(right.key, 'en')
}

function sortAndLimit(groups: RankedGroup[], limit: number) {
  return [...groups].sort(compareRanked).slice(0, limit)
}

export function buildPl3PlayRecommendations(
  positions: readonly PlayPosition[],
  limit = DEFAULT_LIMIT,
): Pl3PlayRecommendations {
  if (positions.length !== 3) {
    return EMPTY_RECOMMENDATIONS
  }

  const pools = positions.map((position) => uniquePlayableDigits(position.picks))
  if (pools.some((pool) => pool.length === 0)) {
    return EMPTY_RECOMMENDATIONS
  }
  const scores = positions.map(
    (position) =>
      new Map(
        (position.candidates ?? []).map((candidate) => [
          candidate.digit,
          Number.isFinite(candidate.score) ? candidate.score : 0,
        ]),
      ),
  )

  // 直选复式：把每位参考直接拼成一张复式票
  const directUnits = pools.reduce((product, pool) => product * pool.length, 1)
  const directMultiple: RecommendationTicket | null =
    directUnits > 0 && directUnits <= MAX_RECOMMENDATION_UNITS
      ? {
          id: 'direct-multiple',
          label: pools.map((pool) => pool.join('/')).join(' | '),
          units: directUnits,
          numbers: {
            play: 'direct',
            method: 'normal',
            main: pools.map((pool) => [...pool]),
            extra: [],
          },
          title: `直选复式：${pools
            .map((pool, index) => `第${index + 1}位 ${pool.join('、')}`)
            .join('；')}，共 ${directUnits} 注 ${directUnits * UNIT_PRICE} 元`,
        }
      : null

  const group3 = new Map<string, RankedGroup>()
  const group6 = new Map<string, RankedGroup>()
  for (const first of pools[0]) {
    for (const second of pools[1]) {
      for (const third of pools[2]) {
        const digits = [first, second, third]
        const score =
          (scores[0].get(first) ?? 0) +
          (scores[1].get(second) ?? 0) +
          (scores[2].get(third) ?? 0)
        const distinct = new Set(digits)

        if (distinct.size === 3) {
          const sorted = [...digits].sort((left, right) => left - right)
          const key = sorted.join('')
          const previous = group6.get(key)
          if (!previous || score > previous.score) {
            group6.set(key, { key, digits: sorted, score })
          }
          continue
        }

        if (distinct.size === 2) {
          const repeat = digits.find(
            (digit) => digits.filter((value) => value === digit).length === 2,
          )
          if (repeat === undefined) {
            continue
          }
          const single = digits.find((digit) => digit !== repeat)
          if (single === undefined) {
            continue
          }
          const key = `${repeat}-${single}`
          const previous = group3.get(key)
          if (!previous || score > previous.score) {
            group3.set(key, { key, digits: [repeat, single], score })
          }
        }
      }
    }
  }

  const countLimit = Number.isFinite(limit) && limit >= 1 ? Math.floor(limit) : DEFAULT_LIMIT

  return {
    directMultiple,
    group3: sortAndLimit([...group3.values()], countLimit).map((item) => {
      const [repeat, single] = item.digits
      return {
        id: `group3:${repeat}-${single}`,
        label: `重${repeat} 单${single}`,
        units: 1,
        numbers: {
          play: 'group3',
          method: 'normal',
          main: [repeat],
          extra: [single],
        },
        title: `组选3：重号 ${repeat} · 单号 ${single} · 综合分 ${item.score.toFixed(1)}`,
      }
    }),
    group6: sortAndLimit([...group6.values()], countLimit).map((item) => ({
      id: `group6:${item.key}`,
      label: item.key,
      units: 1,
      numbers: {
        play: 'group6',
        method: 'normal',
        main: [...item.digits],
        extra: [],
      },
      title: `组选6：${item.digits.join(' ')} · 综合分 ${item.score.toFixed(1)}`,
    })),
  }
}
