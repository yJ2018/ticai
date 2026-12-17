import { useCallback, useEffect, useState } from 'react'

/**
 * 分析页（算法分析 / 数学走势）的彩种切换。
 *
 * 两个页面以前写死取排列五快照，打开后看到的其实是排列五的数据；这里和开奖历史页
 * 一样支持 `?game=pl3|pl5|qxc` 深链，默认仍是排列五。
 */

export const ANALYSIS_GAME_TABS = [
  { key: 'pl3', label: '排列三', category: '体彩' },
  { key: 'pl5', label: '排列五', category: '体彩' },
  { key: 'qxc', label: '七星彩', category: '体彩' },
] as const

export type AnalysisGameKey = (typeof ANALYSIS_GAME_TABS)[number]['key']

function isAnalysisGameKey(value: string | null): value is AnalysisGameKey {
  return ANALYSIS_GAME_TABS.some((tab) => tab.key === value)
}

export function useAnalysisGame(): [AnalysisGameKey, (next: AnalysisGameKey) => void] {
  const [game, setGame] = useState<AnalysisGameKey>('pl5')

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }
    const value = new URLSearchParams(window.location.search).get('game')
    if (isAnalysisGameKey(value)) {
      setGame((current) => (current === value ? current : value))
    }
  }, [])

  const selectGame = useCallback((next: AnalysisGameKey) => {
    setGame(next)
    if (typeof window === 'undefined') {
      return
    }
    const url = new URL(window.location.href)
    if (next === 'pl5') {
      url.searchParams.delete('game')
    } else {
      url.searchParams.set('game', next)
    }
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
  }, [])

  return [game, selectGame]
}

export function AnalysisGameTabs({
  game,
  onChange,
}: {
  game: AnalysisGameKey
  onChange: (next: AnalysisGameKey) => void
}) {
  return (
    <nav className="history-page__tabs analysis-game-tabs" aria-label="分析彩种切换">
      {ANALYSIS_GAME_TABS.map((tab) => (
        <button
          key={tab.key}
          type="button"
          className={tab.key === game ? 'is-active' : ''}
          onClick={() => onChange(tab.key)}
        >
          {tab.label}
          <small>{tab.category}</small>
        </button>
      ))}
    </nav>
  )
}
