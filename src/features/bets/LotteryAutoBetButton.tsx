import { useMemo } from 'react'

import type { LotteryGameKey } from '../../api/betApi'
import { LOTTERY_GAME_META, splitPositionalCombination } from '../../domain/lotteryMeta'
import { LotteryTicketList } from './LotteryTicketList'
import type { RecommendationTicket } from './playRecommendations'
import './lotteryBet.scss'

/**
 * 「组合参考」的直选单式推荐。
 *
 * 服务端已经把各位置候选拼成拼接串（排列五 `72097`、七星彩 `1234567`），
 * 这里拆回每位号码做成可复选、可逐注直接加注的推荐票。
 * 复式和另外的玩法在 `LotteryPlayRecommendations` 里。
 */

type Combination = { value: string; score: number }

type Props = {
  game: LotteryGameKey
  combinations: Combination[]
}

export function LotteryAutoBetButton({ game, combinations }: Props) {
  const meta = LOTTERY_GAME_META[game]
  const tickets = useMemo<RecommendationTicket[]>(() => {
    const result: RecommendationTicket[] = []
    for (const item of combinations) {
      const digits = splitPositionalCombination(item.value, meta.positionMax)
      if (!digits) {
        continue
      }
      result.push({
        id: item.value,
        label: item.value,
        units: 1,
        numbers: {
          play: 'direct',
          method: 'normal',
          main: digits.map((digit) => [digit]),
          extra: [],
        },
        title: `直选单式 ${item.value} · 1 注 2 元`,
      })
    }
    return result
  }, [combinations, meta.positionMax])

  if (tickets.length === 0) {
    return (
      <span className="history-insight__number-empty">
        {combinations.length > 0 ? '暂无可加注的有效组合' : '样本不足，暂不生成组合参考'}
      </span>
    )
  }

  return (
    <LotteryTicketList
      game={game}
      tickets={tickets}
      ariaLabel="复选推荐号码"
    />
  )
}
