import { type LotteryHistoryGameType } from '../domain/lotteryHistory'

const TREND_DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
const FRONT_AXIS = Array.from({ length: 35 }, (_, index) => index + 1)
const BACK_AXIS = Array.from({ length: 12 }, (_, index) => index + 1)
const SSQ_RED_AXIS = Array.from({ length: 33 }, (_, index) => index + 1)
const SSQ_BLUE_AXIS = Array.from({ length: 16 }, (_, index) => index + 1)
const KL8_AXIS = Array.from({ length: 80 }, (_, index) => index + 1)

type SkeletonMeta = {
  positional: boolean
  mainCount: number
  extraCount: number
  family: 'positional' | 'dlt' | 'ssq' | 'kl8'
  axes: number[][]
}

/** 骨架屏按彩种变形：位次彩种铺走势列，号码池彩种铺号码矩阵 */
const SKELETON_META: Record<LotteryHistoryGameType, SkeletonMeta> = {
  pl3: { positional: true, mainCount: 3, extraCount: 0, family: 'positional', axes: [] },
  pl5: { positional: true, mainCount: 5, extraCount: 0, family: 'positional', axes: [] },
  qxc: { positional: true, mainCount: 7, extraCount: 0, family: 'positional', axes: [] },
  dlt: { positional: false, mainCount: 5, extraCount: 2, family: 'dlt', axes: [FRONT_AXIS, BACK_AXIS] },
  ssq: { positional: false, mainCount: 6, extraCount: 1, family: 'ssq', axes: [SSQ_RED_AXIS, SSQ_BLUE_AXIS] },
  kl8: { positional: false, mainCount: 20, extraCount: 0, family: 'kl8', axes: [KL8_AXIS] },
}

const DESKTOP_COLUMNS: Record<SkeletonMeta['family'], string> = {
  positional: '',
  dlt: '5.1rem minmax(0, 35fr) minmax(0, 12fr) 12.8rem',
  ssq: '5.1rem minmax(0, 33fr) minmax(0, 16fr) 16rem',
  kl8: '5.1rem minmax(0, 80fr) 20rem',
}

export function HistoryPageSkeleton({ game = 'pl5' }: { game?: LotteryHistoryGameType }) {
  const meta = SKELETON_META[game]
  const ballCount = meta.mainCount + meta.extraCount

  return (
    <div className="history-page-skeleton" role="status" aria-live="polite" aria-busy="true">
      <span className="analysis-skeleton__sr">正在加载开奖历史与分析数据…</span>

      {meta.positional && (
        <section className="history-insight" aria-hidden="true">
          <div className="history-insight__header">
            <div className="analysis-skeleton__line-list">
              <span className="analysis-skeleton__bar" style={{ width: '5rem' }} />
              <span className="analysis-skeleton__bar analysis-skeleton__bar--title" style={{ width: '18rem' }} />
            </div>
            <span className="analysis-skeleton__bar" style={{ width: '14rem' }} />
          </div>

          <div className="history-insight__metrics">
            {Array.from({ length: 3 }, (_, index) => (
              <article key={index} className="history-insight__metric">
                <span className="analysis-skeleton__bar" style={{ width: '5.5rem' }} />
                <span
                  className="analysis-skeleton__bar analysis-skeleton__bar--title"
                  style={{ width: '4rem' }}
                />
              </article>
            ))}
          </div>

          <div className="history-insight__numbers">
            <span className="analysis-skeleton__bar" style={{ width: '4.2rem' }} />
            <div className="history-insight__numbers-list">
              {Array.from({ length: 5 }, (_, index) => (
                <span key={index} className="analysis-skeleton__pill analysis-skeleton__pill--light" />
              ))}
            </div>
          </div>
        </section>
      )}

      {!meta.positional && (
        <section className="history-insight history-page-skeleton__recommend" aria-hidden="true">
          <div className="history-insight__header">
            <div className="analysis-skeleton__line-list">
              <span className="analysis-skeleton__bar" style={{ width: '5rem' }} />
              <span className="analysis-skeleton__bar analysis-skeleton__bar--title" style={{ width: '18rem' }} />
            </div>
            <span className="analysis-skeleton__bar" style={{ width: '14rem' }} />
          </div>

          <div className="history-page-skeleton__recommend-grid">
            <div>
              <div className="history-page-skeleton__balls">
                {Array.from({ length: ballCount }, (_, index) => (
                  <span
                    key={index}
                    className={index >= meta.mainCount ? 'is-back' : undefined}
                  />
                ))}
              </div>
              <div className="history-page-skeleton__indicator-row">
                {Array.from({ length: 6 }, (_, index) => (
                  <span key={index} className="analysis-skeleton__bar" style={{ width: '3.6rem' }} />
                ))}
              </div>
            </div>
            <div className="analysis-skeleton__line-list">
              {['100%', '92%', '96%', '64%'].map((width) => (
                <span key={width} className="analysis-skeleton__bar" style={{ width }} />
              ))}
            </div>
          </div>
        </section>
      )}

      <div
        className={`history-page__desktop history-page-skeleton__desktop${
          meta.positional ? '' : ` is-${meta.family}`
        }`}
        aria-hidden="true"
        style={{
          gridTemplateColumns: meta.positional
            ? `5.1rem repeat(${meta.mainCount}, minmax(0, 1fr))`
            : DESKTOP_COLUMNS[meta.family],
        }}
      >
        <section className="trend-axis">
          <div className="trend-axis__spacer" />
          <div className="trend-axis__header">
            <span className="analysis-skeleton__bar" style={{ width: '4.5rem' }} />
          </div>
          {!meta.positional && <div className="history-page-skeleton__stats" />}
          <div className="history-page-skeleton__axis-grid" />
        </section>

        {(meta.positional
          ? Array.from({ length: meta.mainCount }, () => TREND_DIGITS)
          : meta.axes
        ).map((axis, panelIndex) => (
          <section key={panelIndex} className="trend-panel">
            <div className="trend-panel__header">
              <div className="analysis-skeleton__line-list">
                <span className="analysis-skeleton__bar" style={{ width: '3.8rem' }} />
                <span
                  className="analysis-skeleton__bar analysis-skeleton__bar--title"
                  style={{ width: '3.4rem' }}
                />
              </div>
              <span className="analysis-skeleton__bar" style={{ width: '3.2rem' }} />
            </div>

            <div className="trend-panel__table">
              <div className="trend-panel__table-head">
                <div className="history-page-skeleton__digits">
                  {axis.map((value) => (
                    <span key={value} />
                  ))}
                </div>
              </div>
              {!meta.positional && <div className="history-page-skeleton__stats" />}
              <div className="history-page-skeleton__trend-grid" />
            </div>
          </section>
        ))}

        {!meta.positional && (
          <section className="trend-panel">
            <div className="trend-panel__header">
              <div className="analysis-skeleton__line-list">
                <span className="analysis-skeleton__bar" style={{ width: '3.8rem' }} />
                <span
                  className="analysis-skeleton__bar analysis-skeleton__bar--title"
                  style={{ width: '3.4rem' }}
                />
              </div>
              <span className="analysis-skeleton__bar" style={{ width: '4.8rem' }} />
            </div>

            <div className="trend-panel__table">
              <div className="history-page-skeleton__metric-head" />
              <div className="history-page-skeleton__stats" />
              <div className="history-page-skeleton__metric-grid" />
            </div>
          </section>
        )}
      </div>

      <ul className="history-page__list history-page__mobile history-page-skeleton__mobile" aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => (
          <li key={index} className="history-card history-page-skeleton__card">
            <div className="history-card__head">
              <div className="analysis-skeleton__line-list">
                <span className="analysis-skeleton__bar" style={{ width: '4.8rem' }} />
                <span
                  className="analysis-skeleton__bar analysis-skeleton__bar--title"
                  style={{ width: '6rem' }}
                />
              </div>
              <span className="analysis-skeleton__bar" style={{ width: '4rem' }} />
            </div>
            <div className="history-page-skeleton__balls">
              {Array.from({ length: ballCount }, (_, ballIndex) => (
                <span
                  key={ballIndex}
                  className={ballIndex >= meta.mainCount ? 'is-back' : undefined}
                />
              ))}
            </div>
            {!meta.positional && (
              <div className="history-page-skeleton__indicator-row">
                {Array.from({ length: 5 }, (_, index) => (
                  <span key={index} className="analysis-skeleton__bar" style={{ width: '3.1rem' }} />
                ))}
              </div>
            )}
            <div className="history-card__meta">
              {Array.from({ length: 4 }, (_, metaIndex) => (
                <span key={metaIndex} className="analysis-skeleton__bar" />
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
