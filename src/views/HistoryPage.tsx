import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { EMPTY_PREDICTION_ANALYSIS, type HistoryPredictionAnalysis } from '../domain/analysisTypes'
import {
  formatDltBigSmall,
  formatDltOddEven,
  formatDltZones,
  getDltFrontIndicators,
} from '../domain/dltIndicators'
import {
  formatBigSmall as formatWelfareBigSmall,
  formatOddEven as formatWelfareOddEven,
  formatZones as formatWelfareZones,
  getKl8Indicators,
  getSsqRedIndicators,
} from '../domain/welfareIndicators'
import { useAnalysisSnapshot } from '../features/analysis/useAnalysisSnapshot'
import { useRecommendationHits } from '../features/analysis/useRecommendationHits'
import { LotteryAutoBetButton } from '../features/bets/LotteryAutoBetButton'
import { LotteryBetPanel } from '../features/bets/LotteryBetPanel'
import { LotteryQuickBetButton } from '../features/bets/LotteryQuickBetButton'
import { historyService, type LotteryHistoryEntry, type LotteryHistoryGameType } from '../service/historyService'
import { type LotteryGameKey } from '../api/betApi'
import { DltIndicatorRail } from '../components/DltIndicatorRail'
import { DltRecommendationPanel } from '../components/DltRecommendationPanel'
import { HistoryPageSkeleton } from '../components/HistoryPageSkeleton'
import { Kl8IndicatorRail } from '../components/Kl8IndicatorRail'
import { Kl8RecommendationPanel } from '../components/Kl8RecommendationPanel'
import { PredictionDeviationPanel } from '../components/PredictionDeviationPanel'
import { RecommendationHitPanel } from '../components/RecommendationHitPanel'
import { SsqIndicatorRail } from '../components/SsqIndicatorRail'
import { SsqRecommendationPanel } from '../components/SsqRecommendationPanel'
import { usePredictionTrack } from '../features/analysis/usePredictionTrack'
import { type PredictionTrackItem, type PredictionTrackPositionStat, type PredictionTrackSummary } from '../domain/predictionTrack'

/** 服务端快照到达前先渲染空分析，避免布局跳动 */
const EMPTY_PREDICTION: HistoryPredictionAnalysis = EMPTY_PREDICTION_ANALYSIS

const historyTabs: Array<{ key: LotteryHistoryGameType; label: string; category: string }> = [
  { key: 'pl3', label: '排列三', category: '体彩' },
  { key: 'pl5', label: '排列五', category: '体彩' },
  { key: 'qxc', label: '七星彩', category: '体彩' },
  { key: 'dlt', label: '大乐透', category: '体彩' },
  { key: 'ssq', label: '双色球', category: '福彩' },
  { key: 'kl8', label: '快乐8', category: '福彩' },
]
const TREND_DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
const POSITION_LABELS = ['第一位', '第二位', '第三位', '第四位', '第五位', '第六位', '第七位']
const DIGIT_AXIS = TREND_DIGITS
/** 七星彩末位是 0–14（15 个号码），其余位次仍是 0–9 */
const LAST_AXIS = Array.from({ length: 15 }, (_, index) => index)
const FRONT_AXIS = Array.from({ length: 35 }, (_, index) => index + 1)
const BACK_AXIS = Array.from({ length: 12 }, (_, index) => index + 1)
const SSQ_RED_AXIS = Array.from({ length: 33 }, (_, index) => index + 1)
const SSQ_BLUE_AXIS = Array.from({ length: 16 }, (_, index) => index + 1)
const KL8_AXIS = Array.from({ length: 80 }, (_, index) => index + 1)
/** 大乐透前区 5 条线、后区 2 条线，各自一种颜色 */
const FRONT_COLORS = ['#ea580c', '#db2777', '#7c3aed', '#0891b2', '#65a30d']
const BACK_COLORS = ['#2563eb', '#0ea5e9']
const SSQ_RED_COLORS = ['#dc2626', '#ea580c', '#d97706', '#65a30d', '#0891b2', '#7c3aed']
const KL8_COLORS = Array.from(
  { length: 20 },
  (_, index) => `hsl(${Math.round((index * 360) / 20)} 68% 52%)`,
)

type GameFamily = 'positional' | 'dlt' | 'ssq' | 'kl8'

type GameMeta = {
  label: string
  family: GameFamily
  /** 是否是按位次计数的彩种（排列五 / 七星彩） */
  positional: boolean
  mainCount: number
  extraCount: number
  /** 最后一位是特殊号（七星彩的第七位） */
  specialLast: boolean
  unit: string
  /** 分析方法说明（每个玩法不同的口径） */
  methodTitle: string
  methodTags: string[]
  methodNote: string
}

const GAME_META: Record<LotteryHistoryGameType, GameMeta> = {
  pl3: {
    label: '排列三',
    family: 'positional',
    positional: true,
    mainCount: 3,
    extraCount: 0,
    specialLast: false,
    unit: '位',
    methodTitle: '按位频次 + 遗漏 + 马尔可夫',
    methodTags: ['逐位 Top1/Top3', '马尔可夫阶数', '滚动回测', '数学走势'],
    methodNote: '3 位数字分别统计近 12 / 60 期频次、遗漏与相邻转移，逐期归档命中并按位回看。',
  },
  pl5: {
    label: '排列五',
    family: 'positional',
    positional: true,
    mainCount: 5,
    extraCount: 0,
    specialLast: false,
    unit: '位',
    methodTitle: '按位频次 + 遗漏 + 马尔可夫',
    methodTags: ['逐位 Top1/Top3', '马尔可夫阶数', '滚动回测', '数学走势'],
    methodNote: '5 位数字分别统计近 12 / 60 期频次、遗漏与相邻转移，逐期归档命中并按位回看。',
  },
  qxc: {
    label: '七星彩',
    family: 'positional',
    positional: true,
    mainCount: 7,
    extraCount: 0,
    specialLast: true,
    unit: '位',
    methodTitle: '按位频次 + 遗漏 + 马尔可夫',
    methodTags: ['逐位 Top1/Top3', '末位 0–14', '滚动回测', '数学走势'],
    methodNote: '前六位 0–9、末位 0–14 分别统计；开奖后逐位核对推荐命中，末位两位数按未命中计。',
  },
  dlt: {
    label: '大乐透',
    family: 'dlt',
    positional: false,
    mainCount: 5,
    extraCount: 2,
    specialLast: false,
    unit: '个',
    methodTitle: '前后区频次 + 形态软约束',
    methodTags: ['前区 5+后区 2', '和值/跨度/奇偶/大小/三区', '5+2 推演', '九奖级命中'],
    methodNote: '前区按三区各取 4 码、后区取 5 码，枚举组合并用近 30 期形态筛选；每期命中按九个奖级归档。',
  },
  ssq: {
    label: '双色球',
    family: 'ssq',
    positional: false,
    mainCount: 6,
    extraCount: 1,
    specialLast: false,
    unit: '个',
    methodTitle: '红球三区 + 蓝球独立冷热',
    methodTags: ['红球 12 码 + 蓝球 4 码', '重号/邻号', '和值/跨度/奇偶/大小/三区', '复式中奖注数'],
    methodNote: '红球按一区 1–11、二区 12–22、三区 23–33 各取 4 码；蓝球单独按频次与遗漏排序，开奖后按复式核对奖级。',
  },
  kl8: {
    label: '快乐8',
    family: 'kl8',
    positional: false,
    mainCount: 20,
    extraCount: 0,
    specialLast: false,
    unit: '个',
    methodTitle: '80 码频次 + 四区配额',
    methodTags: ['20 码参考池', '选十 10 码', '四区/奇偶/大小/连号', '选十奖级命中'],
    methodNote: '80 个号码按近 10 / 30 / 100 期频次与遗漏评分，四区各取 5 码；选十主推按四区均值分配名额。',
  },
}
/**
 * 请求锁窗口：既保证按钮转圈"看得见"，也把连点吸收掉。
 * 700ms 覆盖常见的双击 / 连点节奏（含新页入场动画的 220ms），
 * 期间按钮 disabled + pointer-events:none，真实鼠标点击命中不到它。
 */
const HISTORY_MIN_BUSY_MS = 700

function waitAtLeast(startedAt: number, minDuration: number) {
  const remaining = minDuration - (Date.now() - startedAt)
  if (remaining <= 0) {
    return Promise.resolve()
  }
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, remaining)
  })
}

type HistoryState = {
  loading: boolean
  error: string
  items: LotteryHistoryEntry[]
  pageNo: number
  total: number
  pages: number
}

const initialState: HistoryState = {
  loading: true,
  error: '',
  items: [],
  pageNo: 1,
  total: 0,
  pages: 1,
}

type PageDirection = 'next' | 'prev'
type PagerAction = PageDirection | 'refresh'

const GAME_KEYS: LotteryHistoryGameType[] = ['pl3', 'pl5', 'qxc', 'dlt', 'ssq', 'kl8']

/** 支持 /history?game=ssq 直接打开某个彩种（分享链接、SEO 落地都能用） */
function readGameFromLocation(): LotteryHistoryGameType | null {
  if (typeof window === 'undefined') {
    return null
  }
  const value = new URLSearchParams(window.location.search).get('game')
  return value && (GAME_KEYS as string[]).includes(value)
    ? (value as LotteryHistoryGameType)
    : null
}

export function HistoryPage() {
  const [activeGame, setActiveGame] = useState<LotteryHistoryGameType>('pl5')
  const [pickGame, setPickGame] = useState<LotteryGameKey | null>(null)
  const meta = GAME_META[activeGame]
  const positionLabels = POSITION_LABELS.slice(0, meta.mainCount)
  const [state, setState] = useState<HistoryState>(initialState)
  const [pageDirection, setPageDirection] = useState<PageDirection>('next')
  const [pendingAction, setPendingAction] = useState<PagerAction | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const lastPageRef = useRef(1)
  // 请求令牌：只让最后一次请求落地。切彩种不再被上一轮请求挡住
  const requestTokenRef = useRef(0)
  const loadedGameRef = useRef<LotteryHistoryGameType | null>(null)

  // 分析结果由服务端在开奖后算好并带溯源；这里不再下载全量开奖、也不再跑 Worker
  const predictionSnapshot = useAnalysisSnapshot(activeGame, 'prediction', 2, {
    enabled: meta.positional,
  })
  const dltSnapshot = useAnalysisSnapshot('dlt', 'dlt', undefined, {
    enabled: meta.family === 'dlt',
  })
  const ssqSnapshot = useAnalysisSnapshot('ssq', 'ssq', undefined, {
    enabled: meta.family === 'ssq',
  })
  const kl8Snapshot = useAnalysisSnapshot('kl8', 'kl8', undefined, {
    enabled: meta.family === 'kl8',
  })

  const prediction = predictionSnapshot.snapshot?.analysis ?? EMPTY_PREDICTION
  const predictionLoading = meta.positional && predictionSnapshot.loading
  const dltRecommendation = dltSnapshot.snapshot?.analysis ?? null
  const ssqRecommendation = ssqSnapshot.snapshot?.analysis ?? null
  const kl8Recommendation = kl8Snapshot.snapshot?.analysis ?? null

  // 逐期归档：位次彩种按当前页的 100 个期号取参考与命中
  const trackIssues = useMemo(() => state.items.map((item) => item.issue), [state.items])
  const trackState = usePredictionTrack(
    activeGame,
    trackIssues,
    meta.positional && state.items.length > 0,
  )
  // 号码池彩种：大乐透 / 双色球 / 快乐8 的推荐命中记录
  const hitsState = useRecommendationHits(activeGame, !meta.positional, 20)
  const trackSummary: PredictionTrackSummary | null =
    trackState.data?.ready && trackState.data.game.gameKey === activeGame
      ? trackState.data.summary
      : null
  const trackByIssue = useMemo(() => {
    const map = new Map<string, PredictionTrackItem>()
    if (trackState.data?.game.gameKey !== activeGame) {
      return map
    }
    for (const item of trackState.data?.items ?? []) {
      map.set(item.issue, item)
    }
    return map
  }, [trackState.data, activeGame])
  const trackItems = useMemo(
    () => state.items.map((item) => trackByIssue.get(item.issue) ?? null),
    [state.items, trackByIssue],
  )
  const deviationRef = useRef<HTMLDivElement | null>(null)

  const loadHistory = useCallback(
    async (pageNo = 1, action: PagerAction = 'next') => {
      const token = requestTokenRef.current + 1
      requestTokenRef.current = token
      const game = activeGame
      const isGameSwitch = loadedGameRef.current !== game
      loadedGameRef.current = game

      const startedAt = Date.now()
      setPendingAction(action)

      if (isGameSwitch) {
        // 切彩种：先清空列表，让骨架屏按新彩种铺开，避免短暂显示上一个彩种的数据
        lastPageRef.current = 1
        contentRef.current?.scrollTo({ top: 0 })
        setState({ ...initialState, loading: true })
      } else {
        setState((prev) => ({ ...prev, loading: true, error: '' }))
      }

      try {
        const data = await historyService.getHistoryPage(game, pageNo)

        // 本地缓存命中时数据几乎立刻返回，这里补足一个最短 loading 时长，
        // 让按钮转圈"看得见"，而不是闪一帧就消失。
        await waitAtLeast(startedAt, HISTORY_MIN_BUSY_MS)
        if (requestTokenRef.current !== token) {
          return
        }

        // 翻页时先把滚动位置归零，再让新内容滑入，避免停在上一页的底部
        if (data.pageNo !== lastPageRef.current) {
          lastPageRef.current = data.pageNo
          contentRef.current?.scrollTo({ top: 0 })
        }

        setPageDirection(action === 'prev' ? 'prev' : 'next')
        setState({
          loading: false,
          error: '',
          items: data.list,
          pageNo: data.pageNo,
          total: data.total,
          pages: data.pages,
        })
      } catch {
        await waitAtLeast(startedAt, HISTORY_MIN_BUSY_MS)
        if (requestTokenRef.current !== token) {
          return
        }
        setState((prev) => ({
          ...prev,
          loading: false,
          error: '开奖历史加载失败，请稍后重试',
        }))
      } finally {
        if (requestTokenRef.current === token) {
          setPendingAction(null)
        }
      }
    },
    [activeGame],
  )

  useEffect(() => {
    void loadHistory(1)
  }, [loadHistory])

  // 首次挂载时读 ?game= 深链；放在 effect 里避免 SSR / hydration 首屏不一致
  useEffect(() => {
    const fromUrl = readGameFromLocation()
    if (fromUrl) {
      setActiveGame((current) => (current === fromUrl ? current : fromUrl))
    }
  }, [])

  const selectGame = useCallback((game: LotteryHistoryGameType) => {
    setActiveGame(game)
    if (typeof window === 'undefined') {
      return
    }
    const url = new URL(window.location.href)
    if (game === 'pl5') {
      url.searchParams.delete('game')
    } else {
      url.searchParams.set('game', game)
    }
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
  }, [])

  const pageSummary = useMemo(() => {
    const pageText =
      state.total > 0
        ? `当前第 ${state.pageNo} / ${state.pages} 页`
        : `第 ${state.pageNo} / ${state.pages} 页`
    return {
      totalText: state.total > 0 ? `共 ${state.total} 期，` : '',
      pageText,
    }
  }, [state.pageNo, state.pages, state.total])
  const trendRows = useMemo(
    () =>
      state.items.map((item) => ({
        item,
        digits: positionLabels.map((_, position) => parseDigitValue(item, position)),
      })),
    // positionLabels 由 activeGame 决定
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.items, activeGame],
  )
  const trendPredictions = useMemo(
    () => prediction.positions.map((item) => item.picks),
    [prediction.positions],
  )

  const window100 = trackSummary?.windows.find((item) => item.window === 100) ?? null
  const insightTop1 = trackSummary?.overall.top1Rate ?? prediction.averageTop1Rate
  const insightTop3 = trackSummary?.overall.top3Rate ?? prediction.averageTop3Rate
  const insightTop1Deviation =
    trackSummary?.overall.top1Deviation ?? insightTop1 - 0.1
  const insightTop3Deviation =
    trackSummary?.overall.top3Deviation ?? insightTop3 - 0.3
  const insightSamples = trackSummary?.overall.samples ?? null

  const isInitialLoading =
    (state.loading && state.items.length === 0) ||
    (state.items.length > 0 && meta.positional && predictionLoading)
  const pageAnimClass = pageDirection === 'prev' ? 'is-prev-page' : 'is-next-page'
  const desktopModifier = meta.positional ? '' : ` is-${meta.family}`
  const desktopColumns = meta.positional
    ? `5.1rem repeat(${meta.mainCount}, minmax(0, 1fr)) 3.9rem`
    : meta.family === 'kl8'
      ? '5.1rem minmax(0, 80fr) 20rem'
      : meta.family === 'ssq'
        ? '5.1rem minmax(0, 33fr) minmax(0, 16fr) 16rem'
        : '5.1rem minmax(0, 35fr) minmax(0, 12fr) 12.8rem'

  // 点击即进入 busy：只在按钮上转圈，内容保持原样，避免整块明暗变化被感知成闪烁
  const busyAction = pendingAction

  return (
    <section className="history-page">
      <header className="history-page__header">
        <div>
          <p className="history-page__eyebrow">开奖历史</p>
          <h2>彩票开奖查询</h2>
        </div>
        <p className="history-page__desc">{meta.methodNote}</p>
      </header>

      <div className="history-page__method" aria-label="当前玩法分析方法">
        <span className="history-page__method-label">分析方法</span>
        <strong>{meta.methodTitle}</strong>
        {meta.methodTags.map((tag) => (
          <span key={tag} className="history-page__method-tag">
            {tag}
          </span>
        ))}
      </div>

      <div className="history-page__toolbar">
        <nav className="history-page__tabs" aria-label="开奖彩种切换">
          {historyTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={tab.key === activeGame ? 'is-active' : ''}
              onClick={() => selectGame(tab.key)}
            >
              {tab.label}
              <small>{tab.category}</small>
            </button>
          ))}
        </nav>
        <div className="history-page__summary">
          <span>
            {pageSummary.totalText}
            {pageSummary.pageText}
          </span>
          <button
            type="button"
            disabled={state.loading}
            onClick={() => void loadHistory(state.pageNo, 'refresh')}
          >
            刷新
          </button>
          <button
            type="button"
            className="history-page__pick"
            onClick={() => setPickGame(activeGame as LotteryGameKey)}
          >
            选号投注
          </button>
        </div>
      </div>

      {pickGame && <LotteryBetPanel game={pickGame} onClose={() => setPickGame(null)} />}

      <div ref={contentRef} className="history-page__content" aria-busy={state.loading || predictionLoading}>
        {isInitialLoading && !state.error && <HistoryPageSkeleton game={activeGame} />}

        {!state.loading && state.error && (
          <div className="history-page__status history-page__status--error">
            <span>{state.error}</span>
            <button type="button" onClick={() => void loadHistory(state.pageNo, 'refresh')}>
              重新加载
            </button>
          </div>
        )}

        {!isInitialLoading && !state.error && (
          <>
            {meta.positional && (
            <section className="history-insight">
              <div className="history-insight__header">
                <div>
                  <p className="history-insight__eyebrow">推荐分析 · 开奖前参考</p>
                  <h3>基于全量 {prediction.sampleSize} 期开奖数据</h3>
                </div>
                <p className="history-insight__desc">
                  综合频次分布、近期热度、遗漏值、相邻转移关系评分；每期参考已归档，
                  开奖后逐位核对命中与偏差。
                </p>
              </div>

              <div className="history-insight__metrics">
                <article className="history-insight__metric">
                  <span>平均 Top1 命中</span>
                  <strong>{formatRate(insightTop1)}</strong>
                  <em>基线 10.0% · {formatPp(insightTop1Deviation)}</em>
                </article>
                <article className="history-insight__metric">
                  <span>平均 Top3 命中</span>
                  <strong>{formatRate(insightTop3)}</strong>
                  <em>基线 30.0% · {formatPp(insightTop3Deviation)}</em>
                </article>
                <article className="history-insight__metric">
                  <span>近 100 期 Top3</span>
                  <strong>{window100 ? formatRate(window100.top3Rate) : '--'}</strong>
                  <em>
                    {window100
                      ? `较全量 ${formatPp(window100.top3Rate - insightTop3)}`
                      : trackState.loading
                        ? '逐期归档加载中'
                        : '暂无逐期归档'}
                  </em>
                </article>
                <article className="history-insight__metric">
                  <span>{insightSamples ? '归档样本' : '回测样本'}</span>
                  <strong>
                    {insightSamples ? `${formatCount(insightSamples)} 期` : formatBacktestSamples(prediction.positions)}
                  </strong>
                  <em>
                    {trackSummary?.sample.toIssue
                      ? `核对至 ${trackSummary.sample.toIssue}`
                      : '滚动回测'}
                  </em>
                </article>
              </div>

              <div className="history-hit">
                <div className="history-hit__legend" aria-label="走势图标记说明">
                  <span>
                    <i className="is-rank">1</i>
                    角标 1/2/3 = 参考顺位
                  </span>
                  <span>
                    <i className="is-hit" />
                    红底 = 该位命中
                  </span>
                  <span>
                    <i className="is-rank is-rank-hit">1</i>
                    白角标 = 参考命中
                  </span>
                </div>
                <span className="history-hit__meta">
                  {trackSummary
                    ? `推荐命中已归档 · ${formatCount(trackSummary.overall.samples)} 期 · ${trackSummary.sample.fromIssue ?? '--'} → ${trackSummary.sample.toIssue ?? '--'} · 走势角标=开奖前参考`
                    : trackState.loading
                      ? '逐期归档加载中…'
                      : trackState.error
                        ? '逐期归档暂不可用'
                        : ''}
                </span>
                {trackSummary && (
                  <button
                    type="button"
                    onClick={() =>
                      deviationRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    }
                  >
                    查看偏差分析 ↓
                  </button>
                )}
              </div>

              <div className="history-insight__numbers">
                <span className="history-insight__numbers-label">组合参考</span>
                <div className="history-insight__numbers-list">
                  {prediction.combinations.length > 0 ? (
                    prediction.combinations.map((item) => (
                      <span key={item.value} className="history-insight__number-pill">
                        {item.value}
                      </span>
                    ))
                  ) : (
                    <span className="history-insight__number-empty">样本不足，暂不生成组合参考</span>
                  )}
                </div>
                <LotteryAutoBetButton
                  key={activeGame}
                  game={activeGame as LotteryGameKey}
                  combinations={prediction.combinations}
                />
              </div>
            </section>
            )}

            {meta.family === 'dlt' && (
              <DltRecommendationPanel
                recommendation={dltRecommendation}
                quickBet={
                  dltRecommendation ? (
                    <LotteryQuickBetButton
                      key={`dlt-${dltRecommendation.picks.front.join(',')}-${dltRecommendation.picks.back.join(',')}`}
                      game="dlt"
                      main={dltRecommendation.picks.front}
                      extra={dltRecommendation.picks.back}
                      label="主推 5+2"
                    />
                  ) : null
                }
              />
            )}
            {meta.family === 'ssq' && (
              <SsqRecommendationPanel
                recommendation={ssqRecommendation}
                quickBet={
                  ssqRecommendation ? (
                    <LotteryQuickBetButton
                      key={`ssq-${ssqRecommendation.red.primary.join(',')}-${ssqRecommendation.blue.primary.join(',')}`}
                      game="ssq"
                      main={ssqRecommendation.red.primary}
                      extra={ssqRecommendation.blue.primary}
                      label="主推 6+1"
                    />
                  ) : null
                }
              />
            )}
            {meta.family === 'kl8' && (
              <Kl8RecommendationPanel
                recommendation={kl8Recommendation}
                quickBet={
                  kl8Recommendation ? (
                    <LotteryQuickBetButton
                      key={`kl8-${kl8Recommendation.picks.primary.join(',')}`}
                      game="kl8"
                      main={kl8Recommendation.picks.primary}
                      label="选十 10 码"
                    />
                  ) : null
                }
              />
            )}

            <div
              key={`desktop-${activeGame}-${state.pageNo}`}
              className={`history-page__desktop ${pageAnimClass}${desktopModifier}`}
              style={{
                gridTemplateColumns: desktopColumns,
              }}
            >
              <section className="trend-axis">
                <div className="trend-axis__spacer" aria-hidden="true" />
                <div className="trend-axis__header">期号 / 日期</div>
                {!meta.positional && (
                  <div className="trend-axis__stats">
                    <span>出现次数</span>
                    <span>当前遗漏</span>
                  </div>
                )}
                <div className="trend-axis__body">
                  {trendRows.map((row, rowIndex) => (
                    <div
                      key={`desktop-meta-${row.item.issue}`}
                      className={`trend-axis__row${rowIndex % 2 === 1 ? ' is-alt' : ''}`}
                    >
                      <strong>{row.item.issue}</strong>
                      <span>{row.item.drawDate}</span>
                    </div>
                  ))}
                </div>
              </section>

              {meta.positional ? (
                <>
                  {positionLabels.map((label, position) => {
                    const special = meta.specialLast && position === positionLabels.length - 1
                    return (
                      <TrendPanel
                        key={`${activeGame}-${label}`}
                        label={label}
                        axis={special ? LAST_AXIS : DIGIT_AXIS}
                        rows={state.items}
                        series={[
                          {
                            key: 'digit',
                            label,
                            color: special ? '#2563eb' : '#ea580c',
                            tone: 'front' as const,
                            values: trendRows.map((row) => row.digits[position]),
                          },
                        ]}
                        badge={special ? '末位 0–14' : undefined}
                        caption={
                          special
                            ? '末位 0–14，共 15 个号码'
                            : positionTrackCaption(
                                trackSummary?.positions[position],
                                prediction.positions[position],
                              )
                        }
                        forecast={special ? undefined : formatPredictionText(trendPredictions[position])}
                        position={position}
                        trackItems={trackItems}
                      />
                    )
                  })}
                  <HitRail
                    rows={state.items}
                    items={trackItems}
                    summary={trackSummary}
                    loading={trackState.loading}
                    positionCount={meta.mainCount}
                  />
                </>
              ) : meta.family === 'dlt' ? (
                <>
                  {[
                    {
                      key: 'front',
                      label: '前区',
                      axis: FRONT_AXIS,
                      caption: '前区 1–35 选 5',
                      series: FRONT_COLORS.map((color, index) => ({
                        key: `front-${index}`,
                        label: `第 ${index + 1} 球`,
                        color,
                        tone: 'front' as const,
                        values: state.items.map((item) => toBallValue(item.numbers[index])),
                      })),
                    },
                    {
                      key: 'back',
                      label: '后区',
                      axis: BACK_AXIS,
                      caption: '后区 1–12 选 2',
                      series: BACK_COLORS.map((color, index) => ({
                        key: `back-${index}`,
                        label: `第 ${index + 1} 球`,
                        color,
                        tone: 'back' as const,
                        values: state.items.map((item) =>
                          toBallValue(item.numbers[meta.mainCount + index]),
                        ),
                      })),
                    },
                  ].map((panel) => (
                    <TrendPanel
                      key={`${activeGame}-${panel.key}`}
                      label={panel.label}
                      axis={panel.axis}
                      rows={state.items}
                      series={panel.series}
                      caption={panel.caption}
                      showLines={false}
                      showStats
                    />
                  ))}
                  <DltIndicatorRail rows={state.items} />
                </>
              ) : meta.family === 'ssq' ? (
                <>
                  <TrendPanel
                    label="红球"
                    axis={SSQ_RED_AXIS}
                    rows={state.items}
                    series={SSQ_RED_COLORS.map((color, index) => ({
                      key: `ssq-red-${index}`,
                      label: `第 ${index + 1} 球`,
                      color,
                      tone: 'front' as const,
                      values: state.items.map((item) => toBallValue(item.numbers[index])),
                    }))}
                    caption="红球 1–33 选 6"
                    showLines={false}
                    showStats
                  />
                  <TrendPanel
                    label="蓝球"
                    axis={SSQ_BLUE_AXIS}
                    rows={state.items}
                    series={[
                      {
                        key: 'ssq-blue',
                        label: '蓝球',
                        color: '#2563eb',
                        tone: 'back' as const,
                        values: state.items.map((item) =>
                          toBallValue(item.numbers[meta.mainCount]),
                        ),
                      },
                    ]}
                    caption="蓝球 1–16 选 1"
                    showLines={false}
                    showStats
                  />
                  <SsqIndicatorRail rows={state.items} />
                </>
              ) : (
                <>
                  <TrendPanel
                    label="快乐8"
                    axis={KL8_AXIS}
                    rows={state.items}
                    series={KL8_COLORS.map((color, index) => ({
                      key: `kl8-${index}`,
                      label: `第 ${index + 1} 球`,
                      color,
                      tone: 'front' as const,
                      values: state.items.map((item) => toBallValue(item.numbers[index])),
                    }))}
                    caption="1–80 选 20"
                    showLines={false}
                    showStats
                  />
                  <Kl8IndicatorRail rows={state.items} />
                </>
              )}
            </div>

            <div
              key={`mobile-${activeGame}-${state.pageNo}`}
              className={`history-page__mobile ${pageAnimClass}`}
            >
              <ul className="history-page__list">
                {state.items.map((item, rowIndex) => {
                  const dltIndicators =
                    meta.family === 'dlt' ? getDltFrontIndicators(item.numbers) : null
                  const ssqIndicators =
                    meta.family === 'ssq' ? getSsqRedIndicators(item.numbers) : null
                  const kl8Indicators =
                    meta.family === 'kl8' ? getKl8Indicators(item.numbers) : null
                  const trackItem = trackItems[rowIndex]
                  return (
                    <li key={item.issue} className="history-card">
                      <div className="history-card__head">
                        <div>
                          <span className="history-card__issue-label">第 {item.issue} 期</span>
                          <strong>{item.drawDate}</strong>
                        </div>
                        <span className="history-card__game-tag">{meta.label}</span>
                      </div>

                      <div className="history-card__numbers" aria-label={`第${item.issue}期开奖号码`}>
                        {item.numbers.map((num, index) => {
                          const isExtra = index >= meta.mainCount
                          const isSpecial = meta.specialLast && index === meta.mainCount - 1
                          const positionTrack = trackItem?.positions[index]
                          const pickIndex = positionTrack
                            ? positionTrack.picks.indexOf(Number(num))
                            : -1
                          const rank = pickIndex >= 0 ? pickIndex + 1 : 0
                          const isPredictedHit = rank > 0 && Boolean(positionTrack?.hitTop3)
                          return (
                            <span
                              key={`${item.issue}-${index}-${num}`}
                              className={`history-card__ball${isExtra ? ' is-extra' : ''}${
                                isSpecial ? ' is-special' : ''
                              }${meta.family === 'kl8' ? ' is-kl8' : ''}${
                                isPredictedHit ? ' is-predicted-hit' : ''
                              }`}
                            >
                              {num}
                              {rank > 0 && (
                                <em
                                  className={`history-card__rank is-rank-${rank}`}
                                  aria-hidden="true"
                                >
                                  {rank}
                                </em>
                              )}
                            </span>
                          )
                        })}
                      </div>

                      {trackItem && (
                        <div className="history-card__track">
                          <span className="history-card__track-picks">
                            参考 {trackItem.positions.map((position) => position.picks.join('')).join(' ')}
                          </span>
                          <span
                            className={`history-card__track-hits${
                              trackItem.top3Hits >= Math.ceil(meta.mainCount / 2) ? ' is-good' : ''
                            }`}
                          >
                            命中 {trackItem.top3Hits}/{meta.mainCount}
                          </span>
                        </div>
                      )}

                      {dltIndicators && (
                        <div className="history-card__indicators" aria-label="前区逐期指标">
                          <span className="history-card__indicator">
                            <span className="history-card__indicator-label">和值</span>
                            <strong>{dltIndicators.sum}</strong>
                          </span>
                          <span className="history-card__indicator">
                            <span className="history-card__indicator-label">跨度</span>
                            <strong>{dltIndicators.span}</strong>
                          </span>
                          <span className="history-card__indicator">
                            <span className="history-card__indicator-label">奇偶</span>
                            <strong>{formatDltOddEven(dltIndicators)}</strong>
                          </span>
                          <span className="history-card__indicator">
                            <span className="history-card__indicator-label">大小</span>
                            <strong>{formatDltBigSmall(dltIndicators)}</strong>
                          </span>
                          <span className="history-card__indicator">
                            <span className="history-card__indicator-label">三区</span>
                            <strong>{formatDltZones(dltIndicators)}</strong>
                          </span>
                        </div>
                      )}

                      {ssqIndicators && (
                        <div className="history-card__indicators" aria-label="双色球红球逐期指标">
                          <span className="history-card__indicator">
                            <span className="history-card__indicator-label">和值</span>
                            <strong>{ssqIndicators.sum}</strong>
                          </span>
                          <span className="history-card__indicator">
                            <span className="history-card__indicator-label">跨度</span>
                            <strong>{ssqIndicators.span}</strong>
                          </span>
                          <span className="history-card__indicator">
                            <span className="history-card__indicator-label">奇偶</span>
                            <strong>{formatWelfareOddEven(ssqIndicators)}</strong>
                          </span>
                          <span className="history-card__indicator">
                            <span className="history-card__indicator-label">大小</span>
                            <strong>{formatWelfareBigSmall(ssqIndicators)}</strong>
                          </span>
                          <span className="history-card__indicator">
                            <span className="history-card__indicator-label">三区</span>
                            <strong>{formatWelfareZones(ssqIndicators)}</strong>
                          </span>
                          <span className="history-card__indicator">
                            <span className="history-card__indicator-label">蓝球</span>
                            <strong>{item.numbers[meta.mainCount] ?? '--'}</strong>
                          </span>
                        </div>
                      )}

                      {kl8Indicators && (
                        <div className="history-card__indicators" aria-label="快乐8逐期指标">
                          <span className="history-card__indicator">
                            <span className="history-card__indicator-label">和值</span>
                            <strong>{kl8Indicators.sum}</strong>
                          </span>
                          <span className="history-card__indicator">
                            <span className="history-card__indicator-label">跨度</span>
                            <strong>{kl8Indicators.span}</strong>
                          </span>
                          <span className="history-card__indicator">
                            <span className="history-card__indicator-label">奇偶</span>
                            <strong>{formatWelfareOddEven(kl8Indicators)}</strong>
                          </span>
                          <span className="history-card__indicator">
                            <span className="history-card__indicator-label">大小</span>
                            <strong>{formatWelfareBigSmall(kl8Indicators)}</strong>
                          </span>
                          <span className="history-card__indicator">
                            <span className="history-card__indicator-label">四区</span>
                            <strong>{formatWelfareZones(kl8Indicators)}</strong>
                          </span>
                          <span className="history-card__indicator">
                            <span className="history-card__indicator-label">连号</span>
                            <strong>{kl8Indicators.consecutive}</strong>
                          </span>
                        </div>
                      )}

                      <div className="history-card__meta">
                        <div className="history-card__meta-item">
                          <span>销售额</span>
                          <strong>{item.salesAmount}</strong>
                        </div>
                        <div className="history-card__meta-item">
                          <span>{meta.positional ? '一等奖注数' : '最高奖注数'}</span>
                          <strong>{item.firstPrizeCount}</strong>
                        </div>
                        <div className="history-card__meta-item">
                          <span>{meta.positional ? '一等奖奖金' : '最高奖奖金'}</span>
                          <strong>{item.firstPrizeAmount}</strong>
                        </div>
                        <div className="history-card__meta-item">
                          <span>奖池</span>
                          <strong>{item.poolAmount}</strong>
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>

            {meta.positional && (
              <div ref={deviationRef} className="history-page__deviation">
                <PredictionDeviationPanel
                  gameLabel={meta.label}
                  positionLabels={positionLabels}
                  summary={trackSummary}
                  loading={trackState.loading}
                  error={trackState.error}
                />
              </div>
            )}

            {!meta.positional && (
              <div className="history-page__hits">
                <RecommendationHitPanel
                  gameLabel={meta.label}
                  data={hitsState.data}
                  loading={hitsState.loading}
                  error={hitsState.error}
                />
              </div>
            )}
          </>
        )}
      </div>

      {!state.error && !isInitialLoading && (state.items.length > 0 || !state.loading) && (
        <div className={`history-page__pager${busyAction ? ' is-busy' : ''}`}>
          <button
            type="button"
            className={busyAction === 'prev' ? 'is-loading' : undefined}
            disabled={state.loading || state.pageNo <= 1}
            aria-busy={busyAction === 'prev'}
            onClick={() => void loadHistory(state.pageNo - 1, 'prev')}
          >
            <span className="history-page__pager-label">上一页</span>
            {busyAction === 'prev' && <span className="history-page__pager-spinner" aria-hidden="true" />}
          </button>
          <span className="history-page__pager-summary">
            {pageSummary.totalText && (
              <span className="history-page__pager-total">{pageSummary.totalText}</span>
            )}
            {pageSummary.pageText}
          </span>
          <button
            type="button"
            className={busyAction === 'next' ? 'is-loading' : undefined}
            disabled={state.loading || state.pageNo >= state.pages}
            aria-busy={busyAction === 'next'}
            onClick={() => void loadHistory(state.pageNo + 1, 'next')}
          >
            <span className="history-page__pager-label">下一页</span>
            {busyAction === 'next' && <span className="history-page__pager-spinner" aria-hidden="true" />}
          </button>
        </div>
      )}
    </section>
  )
}

type TrendSeries = {
  key: string
  label: string
  color: string
  tone: 'front' | 'back'
  values: Array<number | null>
}

type TrendPanelProps = {
  label: string
  /** 横轴取值范围：排列五 0–9；七星彩前六位 0–9、末位 0–14；大乐透前区 1–35、后区 1–12 */
  axis: number[]
  rows: LotteryHistoryEntry[]
  series: TrendSeries[]
  caption: string
  forecast?: string
  badge?: string
  showLegend?: boolean
  /** 是否把落点连成折线：位次彩种连线，大乐透按业界习惯只标命中 */
  showLines?: boolean
  /** 底部追加「出现次数 / 当前遗漏」两行统计 */
  showStats?: boolean
  /** 第几位（0 起）：用来从逐期归档里取这一位的参考与命中 */
  position?: number
  /** 与 rows 对齐的逐期归档记录；没有归档时不显示顺位角标 */
  trackItems?: Array<PredictionTrackItem | null>
}

const TrendPanel = memo(function TrendPanel({
  label,
  axis,
  rows,
  series,
  caption,
  forecast,
  badge,
  showLegend = false,
  showLines = true,
  showStats = false,
  position,
  trackItems,
}: TrendPanelProps) {
  return (
    <section
      className={`trend-panel${badge ? ' is-special' : ''}${axis.length > 50 ? ' is-ultra' : axis.length > 12 ? ' is-wide' : ''}`}
    >
      <div className="trend-panel__header">
        <div>
          <div className="trend-panel__eyebrow-row">
            <span className="trend-panel__eyebrow">号码走势</span>
            {forecast && <span className="trend-panel__forecast">参考 {forecast}</span>}
          </div>
          <h3>
            {label}
            {badge && <em className="trend-panel__badge">{badge}</em>}
          </h3>
        </div>
        <span className="trend-panel__caption">{caption}</span>
      </div>

      {showLegend && (
        <div className="trend-panel__legend">
          {series.map((item) => (
            <span key={item.key}>
              <i style={{ background: item.color }} />
              {item.label}
            </span>
          ))}
        </div>
      )}

      <TrendGrid
        label={label}
        axis={axis}
        rows={rows}
        series={series}
        showLines={showLines}
        showStats={showStats}
        position={position}
        trackItems={trackItems}
      />
    </section>
  )
})

/**
 * 走势表格只依赖当期开奖行，不依赖预测结果。
 * 预测在 Worker 返回后会触发页面更新，但这里可以跳过单元格的重建。
 */
const TrendGrid = memo(function TrendGrid({
  label,
  axis,
  rows,
  series,
  showLines = true,
  showStats = false,
  position,
  trackItems,
}: {
  label: string
  axis: number[]
  rows: LotteryHistoryEntry[]
  series: TrendSeries[]
  showLines?: boolean
  showStats?: boolean
  position?: number
  trackItems?: Array<PredictionTrackItem | null>
}) {
  const lines = series.map((item) => ({
    ...item,
    points: item.values.flatMap((value, rowIndex) => {
      if (value === null) {
        return []
      }
      const axisIndex = axis.indexOf(value)
      return axisIndex < 0 ? [] : [{ rowIndex, axisIndex }]
    }),
  }))

  // 业界通用的大乐透走势会带两行数字统计：出现次数、当前遗漏
  const statsRows = showStats
    ? (() => {
        const counts = new Map<number, number>()
        const gaps = new Map<number, number>()

        for (const value of axis) {
          let count = 0
          let gap = rows.length
          for (let index = 0; index < rows.length; index += 1) {
            const hit = series.some((item) => item.values[index] === value)
            if (hit) {
              count += 1
              if (gap === rows.length) {
                gap = index
              }
            }
          }
          counts.set(value, count)
          gaps.set(value, gap)
        }

        const hotThreshold = Math.max(2, Math.round(rows.length / axis.length) + 1)

        return [
          {
            key: 'count',
            title: `近 ${rows.length} 期出现次数`,
            values: counts,
            hot: (value: number) => (counts.get(value) ?? 0) >= hotThreshold,
          },
          {
            key: 'gap',
            title: '当前遗漏（多少期没出）',
            values: gaps,
            hot: (value: number) => gaps.get(value) === 0,
          },
        ]
      })()
    : []

  return (
    <div className="trend-panel__table">
      <div className="trend-panel__table-head">
        <div className="trend-panel__digits-head">
          {axis.map((value) => (
            <span key={`${label}-head-${value}`}>{value}</span>
          ))}
        </div>
      </div>

      <div className="trend-panel__table-body">
        <div
          className="trend-panel__grid-wrap"
          style={
            {
              '--trend-row-count': rows.length,
            } as CSSProperties
          }
        >
          {/* 隔行底色放在折线 SVG 下面：单元格透明，折线仍然完整可见 */}
          {showLines && (
            <div className="trend-panel__bands" aria-hidden="true">
              {rows.map((row, index) => (
                <span
                  key={`${label}-band-${row.issue}`}
                  className={index % 2 === 1 ? 'is-alt' : ''}
                />
              ))}
            </div>
          )}

          {showLines && (
            <>
              <svg
                className="trend-panel__lines"
                viewBox={`0 0 ${axis.length} ${Math.max(rows.length, 1)}`}
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                {lines.map((line) => (
                  <path
                    key={line.key}
                    d={buildSmoothPath(line.points, axis.length)}
                    stroke={line.color}
                    className="trend-panel__polyline"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
              </svg>

              <div className="trend-panel__dots" aria-hidden="true">
                {lines.flatMap((line) =>
                  line.points.map((point) => (
                    <span
                      key={`${label}-${line.key}-${point.rowIndex}`}
                      style={{
                        left: `${((point.axisIndex + 0.5) / axis.length) * 100}%`,
                        top: `calc(${point.rowIndex + 0.5} * 1.875rem)`,
                        borderColor: line.color,
                      }}
                    />
                  )),
                )}
              </div>
            </>
          )}

          <div className="trend-panel__grid">
            {/* 统计行放最上面，滚动前就能看到出现次数与当前遗漏 */}
            {showStats &&
              statsRows.map((stat) => (
                <div
                  key={`${label}-stat-${stat.key}`}
                  className="trend-panel__grid-row is-stat"
                  title={stat.title}
                >
                  {axis.map((value) => (
                    <span
                      key={`${label}-stat-${stat.key}-${value}`}
                      className={`trend-panel__cell is-stat${stat.hot(value) ? ' is-hot' : ''}`}
                    >
                      {stat.values.get(value) ?? 0}
                    </span>
                  ))}
                </div>
              ))}

            {rows.map((row, rowIndex) => {
              const positionTrack =
                position === undefined ? null : (trackItems?.[rowIndex]?.positions[position] ?? null)
              return (
                <div
                  key={`${label}-${row.issue}-row`}
                  className={`trend-panel__grid-row${rowIndex % 2 === 1 ? ' is-alt' : ''}`}
                >
                  {axis.map((value) => {
                    const hits = series.filter((item) => item.values[rowIndex] === value)
                    const back = hits.some((item) => item.tone === 'back')
                    const pickIndex = positionTrack ? positionTrack.picks.indexOf(value) : -1
                    const rank = pickIndex >= 0 ? pickIndex + 1 : 0
                    const isHit = hits.length > 0
                    return (
                      <span
                        key={`${label}-${row.issue}-${value}`}
                        className={`trend-panel__cell${isHit ? ' is-hit' : ''}${
                          isHit && back ? ' is-back' : ''
                        }${rank > 0 ? ' is-pick' : ''}`}
                        title={
                          positionTrack
                            ? `第 ${row.issue} 期参考 ${positionTrack.picks.join(' / ')}${
                                isHit && rank > 0 ? ' · 本期命中' : ''
                              }`
                            : undefined
                        }
                      >
                        {value}
                        {rank > 0 && (
                          <em
                            className={`trend-panel__rank is-rank-${rank}`}
                            aria-hidden="true"
                          >
                            {rank}
                          </em>
                        )}
                      </span>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
})

/**
 * 逐期命中栏：和五个走势面板共享行高，一眼看出每期命中了几位。
 * 只做展示，不参与计算；归档没到（刚开奖/加载中）时显示 ·。
 */
function HitRail({
  rows,
  items,
  summary,
  loading,
  positionCount,
}: {
  rows: LotteryHistoryEntry[]
  items: Array<PredictionTrackItem | null>
  summary: PredictionTrackSummary | null
  loading: boolean
  positionCount: number
}) {
  return (
    <section className="trend-panel hit-rail" aria-label="逐期命中位数">
      <div className="trend-panel__header">
        <div>
          <span className="trend-panel__eyebrow">逐期命中</span>
          <h3>命中位</h3>
        </div>
        <span className="trend-panel__caption">
          {summary ? `Top3 ${formatRate(summary.overall.top3Rate)}` : loading ? '加载中' : '--'}
        </span>
      </div>

      <div className="trend-panel__table">
        <div className="trend-panel__table-head">
          <div className="hit-rail__head">
            <span title="Top1 命中位数">T1</span>
            <span title="Top3 命中位数">T3</span>
          </div>
        </div>
        <div className="trend-panel__table-body">
          <div className="trend-panel__grid">
            {rows.map((row, index) => {
              const item = items[index]
              return (
                <div
                  key={`hit-${row.issue}`}
                  className={`hit-rail__row${index % 2 === 1 ? ' is-alt' : ''}`}
                  title={
                    item
                      ? `第 ${row.issue} 期：Top1 命中 ${item.top1Hits}/${positionCount}，Top3 命中 ${item.top3Hits}/${positionCount}，组合最好 ${item.bestComboMatch} 位`
                      : `第 ${row.issue} 期：暂无逐期归档`
                  }
                >
                  <span className={`hit-rail__cell${item && item.top1Hits > 0 ? ' is-hit' : ''}`}>
                    {item ? item.top1Hits : '·'}
                  </span>
                  <span
                    className={`hit-rail__cell${
                      item
                        ? item.top3Hits >= Math.ceil(positionCount / 2)
                          ? ' is-good'
                          : item.top3Hits > 0
                            ? ' is-mid'
                            : ' is-zero'
                        : ''
                    }`}
                  >
                    {item ? item.top3Hits : '·'}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </section>
  )
}

function parseDigitValue(item: LotteryHistoryEntry, position: number) {
  const value = item.numbers[position]
  if (!value || !/^\d$/.test(value)) {
    return null
  }
  return Number(value)
}

/** "01" / "35" → 1 / 35；非法值返回 null */
function toBallValue(value: string | undefined) {
  if (!value) {
    return null
  }
  const parsed = Number(value)
  return Number.isInteger(parsed) ? parsed : null
}

/**
 * 平滑折线：Catmull-Rom 转三次贝塞尔。
 * 坐标用「列 / 行」为单位，由 viewBox 拉伸到实际尺寸。
 */
function buildSmoothPath(points: Array<{ rowIndex: number; axisIndex: number }>, axisLength: number) {
  if (points.length === 0) {
    return ''
  }

  const samples = points.map((point) => ({ x: point.axisIndex + 0.5, y: point.rowIndex + 0.5 }))
  if (samples.length === 1) {
    return `M ${samples[0].x} ${samples[0].y}`
  }

  const clampX = (value: number) => Math.min(axisLength, Math.max(0, value))
  let path = `M ${samples[0].x.toFixed(3)} ${samples[0].y.toFixed(3)}`

  for (let index = 0; index < samples.length - 1; index += 1) {
    const previous = samples[index - 1] ?? samples[index]
    const current = samples[index]
    const next = samples[index + 1]
    const after = samples[index + 2] ?? samples[index + 1]

    const control1x = clampX(current.x + (next.x - previous.x) / 6)
    const control1y = current.y + (next.y - previous.y) / 6
    const control2x = clampX(next.x - (after.x - current.x) / 6)
    const control2y = next.y - (after.y - current.y) / 6

    path += ` C ${control1x.toFixed(3)} ${control1y.toFixed(3)} ${control2x.toFixed(3)} ${control2y.toFixed(3)} ${next.x.toFixed(3)} ${next.y.toFixed(3)}`
  }

  return path
}

function formatRate(value: number) {
  if (!Number.isFinite(value) || value <= 0) {
    return '--'
  }
  return `${(value * 100).toFixed(1)}%`
}

function formatBacktestSamples(positions: Array<{ backtest: { samples: number } }>) {
  const sampleCount = positions[0]?.backtest.samples ?? 0
  return sampleCount > 0 ? `${sampleCount} 期` : '--'
}

function formatPositionCaption(positionAnalysis: { backtest: { top1Rate: number; top3Rate: number; samples: number } } | undefined) {
  if (!positionAnalysis || positionAnalysis.backtest.samples <= 0) {
    return '本地样本不足，暂不输出回测结果'
  }
  return `回测 Top1 ${formatRate(positionAnalysis.backtest.top1Rate)}，Top3 ${formatRate(positionAnalysis.backtest.top3Rate)}`
}

/** 有逐期归档时优先显示归档命中率（它和走势上的顺位角标是同一份数据） */
function positionTrackCaption(
  stat: PredictionTrackPositionStat | undefined,
  positionAnalysis: { backtest: { top1Rate: number; top3Rate: number; samples: number } } | undefined,
) {
  if (!stat || stat.samples <= 0) {
    return formatPositionCaption(positionAnalysis)
  }
  return `归档 Top1 ${formatRate(stat.top1Rate)} · Top3 ${formatRate(stat.top3Rate)}`
}

function formatPp(value: number) {
  if (!Number.isFinite(value)) {
    return '--'
  }
  return `${value >= 0 ? '+' : ''}${(value * 100).toFixed(1)}pp`
}

function formatCount(value: number) {
  return new Intl.NumberFormat('zh-CN').format(value)
}

function formatPredictionText(digits: number[] | undefined) {
  return digits && digits.length > 0 ? digits.join(' / ') : '--'
}
