import { useMemo, useState } from 'react'

import type { HistoryPredictionAnalysis } from '../../domain/analysisTypes'
import { LotteryTicketList } from './LotteryTicketList'
import { buildPl3PlayRecommendations, type RecommendationTicket } from './playRecommendations'
import './lotteryBet.scss'

/**
 * 排列三的「按玩法推荐」：直选复式、组选3、组选6。
 *
 * 三种玩法都从同一份位次候选派生（见 `playRecommendations.ts`），
 * 每个标签下展示对应推荐票，可复选、逐注直接加注或批量加注。
 * 没有推荐时整个区域不渲染（直选单式的「组合参考」照常显示）。
 */

type PlayTabKey = 'directMultiple' | 'group3' | 'group6'

type PlayTab = {
  key: PlayTabKey
  label: string
  tickets: RecommendationTicket[]
  emptyText: string
}

export function LotteryPlayRecommendations({ analysis }: { analysis: HistoryPredictionAnalysis }) {
  const tabs = useMemo<PlayTab[]>(() => {
    const recommendations = buildPl3PlayRecommendations(
      analysis.positions,
      analysis.config?.combinationLimit,
    )
    return [
      {
        key: 'directMultiple',
        label: '直选复式',
        tickets: recommendations.directMultiple ? [recommendations.directMultiple] : [],
        emptyText: '样本不足，暂不生成直选复式推荐',
      },
      {
        key: 'group3',
        label: '组选3',
        tickets: recommendations.group3,
        emptyText: '当前候选里没有两位相同的组选3组合',
      },
      {
        key: 'group6',
        label: '组选6',
        tickets: recommendations.group6,
        emptyText: '当前候选里没有三位各不相同的组选6组合',
      },
    ]
  }, [analysis])

  const [active, setActive] = useState<PlayTabKey>(() => {
    return tabs.find((tab) => tab.tickets.length > 0)?.key ?? 'directMultiple'
  })

  if (tabs.every((tab) => tab.tickets.length === 0)) {
    return (
      <span className="history-insight__number-empty">样本不足，暂不生成复式 / 组选推荐</span>
    )
  }

  const activeTab = tabs.some((tab) => tab.key === active && tab.tickets.length > 0)
    ? active
    : (tabs.find((tab) => tab.tickets.length > 0)?.key ?? active)
  // 推荐内容变了就重挂子列表，避免把上一期的已加注状态带过来。
  const signature = tabs
    .map((tab) => `${tab.key}:${tab.tickets.map((ticket) => `${ticket.id}:${ticket.units}`).join(',')}`)
    .join('|')

  return (
    <section key={signature} className="history-play-bets" aria-label="排列三复式与组选推荐">
      <div className="history-play-bets__header">
        <span className="history-insight__numbers-label">按玩法推荐</span>
        <div className="history-play-bets__tabs" role="group" aria-label="选择要查看的推荐玩法">
          {tabs.map((tab) => {
            const units = tab.tickets.reduce((sum, ticket) => sum + ticket.units, 0)
            return (
              <button
                key={tab.key}
                type="button"
                className={`history-play-bets__tab${activeTab === tab.key ? ' is-active' : ''}`}
                aria-pressed={activeTab === tab.key}
                disabled={units === 0}
                title={units === 0 ? tab.emptyText : undefined}
                onClick={() => setActive(tab.key)}
              >
                {tab.label}
                <small>{units} 注</small>
              </button>
            )
          })}
        </div>
        <span className="history-play-bets__hint">同源位次候选展开 · 直选复式取每位 Top3</span>
      </div>

      {tabs.map((tab) => (
        <div
          key={tab.key}
          id={`history-play-panel-${tab.key}`}
          className="history-play-bets__panel"
          hidden={activeTab !== tab.key}
        >
          <LotteryTicketList
            game="pl3"
            tickets={tab.tickets}
            ariaLabel={`复选${tab.label}推荐`}
            emptyText={tab.emptyText}
          />
        </div>
      ))}
    </section>
  )
}
