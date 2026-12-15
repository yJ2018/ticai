import { useRef, useState } from 'react'

import type { Bet, LotteryBetInfo } from '../../api/betApi'
import { STATUS_LABELS, formatDateTime, formatMoney } from './format'
import type { LotteryGroup } from './lotteryGroups'

/**
 * 同类同期的合并投注卡。
 *
 * 多张 1 注 2 元的排列五 / 大乐透不再各占一张卡：
 * 同一个开奖批次合成一张，号码逐张列出，合计注数/金额放页脚；
 * 右上角「截图」把整张合并卡导出为 PNG（按钮本身不进图）。
 */

type LotteryBetGroupProps = {
  group: LotteryGroup
  deleting: boolean
  onDelete: (group: LotteryGroup) => void
  onSnapshot: (dataUrl: string, fileName: string) => void
}

export function LotteryBetGroup({
  group,
  deleting,
  onDelete,
  onSnapshot,
}: LotteryBetGroupProps) {
  const captureRef = useRef<HTMLElement | null>(null)
  const [capturing, setCapturing] = useState(false)
  const [captureError, setCaptureError] = useState('')

  const pending = !group.draw
  const multipleText =
    group.multiples.length === 1
      ? `${group.multiples[0]} 倍`
      : `倍数 ${group.multiples.join(' / ')}`

  async function capture() {
    const target = captureRef.current
    if (!target || capturing) {
      return
    }

    setCapturing(true)
    setCaptureError('')
    try {
      if (typeof document !== 'undefined' && document.fonts) {
        await document.fonts.ready
      }
      const { default: html2canvas } = await import('html2canvas')
      const scale = Math.min(3, Math.max(2, (window.devicePixelRatio || 1) * 2))
      const captureWidth = Math.max(
        320,
        Math.min(680, Math.round(target.getBoundingClientRect().width) || 680),
      )
      const canvas = await html2canvas(target, {
        useCORS: true,
        scale,
        backgroundColor: '#ffffff',
        logging: false,
        onclone: (clonedDocument) => {
          // 截图按钮 / 删除按钮 / 错误提示都不进图；合计金额和落款保留
          clonedDocument
            .querySelectorAll<HTMLElement>('.lottery-group__buttons, .lottery-group__error')
            .forEach((element) => {
              element.style.display = 'none'
            })
          const foot = clonedDocument.querySelector<HTMLElement>('.lottery-group__snapshot-foot')
          if (foot) {
            foot.style.display = 'block'
          }
          const card = clonedDocument.querySelector<HTMLElement>('.lottery-group')
          if (card) {
            card.style.boxShadow = 'none'
            // 截图不比页面宽度：桌面收窄到 680px，手机上按原卡宽，避免右侧一大片空白
            card.style.width = `${captureWidth}px`
            card.style.maxWidth = `${captureWidth}px`
          }
        },
      })
      const dataUrl = canvas.toDataURL('image/png')
      const period = group.periodLabel.replace(/[^\d]/g, '') || '合并'
      onSnapshot(dataUrl, `投注-${group.gameName}-${period}.png`)
    } catch {
      setCaptureError('截图失败，请重试')
    } finally {
      setCapturing(false)
    }
  }

  return (
    <article
      ref={captureRef}
      className={`bet-card bet-card--lottery bet-card--${group.status} lottery-group`}
    >
      <header className="bet-card__head">
        <div className="bet-card__title">
          <p className="lottery-group__eyebrow">
            {group.gameName}
            {group.bets.length > 1 && (
              <span className="lottery-group__merged">合并 {group.bets.length} 张</span>
            )}
          </p>
          <h3>{group.periodLabel}</h3>
          <p className="bet-card__meta">
            <span>最近投注 {formatDateTime(group.latestPlacedAt)}</span>
            <span>共 {group.totalUnits} 注</span>
            <span>{formatMoney(group.totalAmount)} 元</span>
            <span>{multipleText}</span>
            <span>{group.periodHint}</span>
          </p>
        </div>
        <span className={`bet-badge bet-badge--${group.status}`}>{STATUS_LABELS[group.status]}</span>
      </header>

      {group.draw && (
        <div className="lottery-bet__draw lottery-group__draw">
          <span>开奖号码</span>
          <LotteryBalls main={group.draw.main} extra={group.draw.extra} gameKey={group.gameKey} />
        </div>
      )}

      {pending && (
        <p className="lottery-group__pending">
          待开奖 · 开奖后按官方号码自动判定（奖金以官方公告为准）
        </p>
      )}

      <ul className="lottery-group__tickets">
        {group.bets.map((bet, index) => {
          const lottery = bet.lottery
          if (!lottery) {
            return null
          }
          const drawn = lottery.draw
          const playText = describePlayText(lottery)
          return (
            <li key={bet.id} className="lottery-group__ticket">
              <span className="lottery-group__index" aria-hidden="true">
                {index + 1}
              </span>
              <div className="lottery-group__ticket-main">
                <LotteryTicketNumbers lottery={lottery} />
              </div>
              <p className="lottery-group__ticket-meta">
                {playText && <span>{playText}</span>}
                <span>{formatDateTime(bet.placedAt)}</span>
                <span>{bet.multiple} 倍</span>
                <span>{bet.units} 注</span>
                <span>{formatMoney(bet.amount)} 元</span>
                {drawn && <TicketResult bet={bet} lottery={lottery} />}
                {bet.note && <span>{bet.note}</span>}
              </p>
            </li>
          )
        })}
      </ul>

      <footer className="lottery-group__actions">
        <span className="lottery-group__total">
          合计 {group.totalUnits} 注 · {formatMoney(group.totalAmount)} 元
        </span>
        <div className="lottery-group__buttons">
          <button
            type="button"
            className="lottery-group__capture"
            disabled={capturing}
            onClick={() => void capture()}
          >
            {capturing ? '生成中…' : '截图'}
          </button>
          <button
            type="button"
            className="bet-card__delete"
            disabled={deleting}
            onClick={() => onDelete(group)}
          >
            {deleting ? '删除中…' : '删除'}
          </button>
        </div>
      </footer>

      {captureError && <p className="lottery-group__error">{captureError}</p>}
      <p className="lottery-group__snapshot-foot">彩票助手 · 我的投注 · 仅作娱乐参考</p>
    </article>
  )
}

function TicketResult({ bet, lottery }: { bet: Bet; lottery: LotteryBetInfo }) {
  const hitText = lotteryHitText(lottery)
  const tierText = lottery.tiers.map((item) => `${item.tier} ${item.units} 注`).join(' / ')

  if (bet.status === 'won') {
    return (
      <>
        <em className="is-won">
          中奖 {lottery.winningUnits} 注{tierText ? `：${tierText}` : ''}
        </em>
        <span>{hitText}</span>
      </>
    )
  }
  if (bet.status === 'lost') {
    return (
      <>
        <em className="is-lost">未中奖</em>
        <span>{hitText}</span>
      </>
    )
  }
  return <span>{hitText}</span>
}

/** 不同彩种 / 玩法的命中口径：直选、组选、胆拖、选几 */
function lotteryHitText(lottery: LotteryBetInfo) {
  const play = lotteryPlay(lottery)
  if (play === 'group3') {
    return `重号命中 ${lottery.hits.main}/1 · 单号命中 ${lottery.hits.extra}/1`
  }
  if (play === 'group6') {
    return `命中 ${lottery.hits.main}/3`
  }
  if (lottery.positional) {
    const mainCount = Array.isArray(lottery.numbers.main)
      ? lottery.numbers.main.length
      : 0
    return `命中 ${lottery.hits.main}/${mainCount} 位`
  }
  if (lottery.gameKey === 'ssq') {
    return `红球命中 ${lottery.hits.main}/6 · 蓝球 ${lottery.hits.extra}/1`
  }
  if (lottery.gameKey === 'kl8') {
    const selected = Array.isArray(lottery.numbers.main)
      ? lottery.numbers.main.length + (lottery.numbers.dan?.main.length ?? 0)
      : 0
    return `${lottery.playLabel || '选十'}命中 ${lottery.hits.main} 个（共选 ${selected} 码）`
  }
  return `前区命中 ${lottery.hits.main}/5 · 后区命中 ${lottery.hits.extra}/2`
}

function lotteryPlay(lottery: LotteryBetInfo) {
  if (lottery.play) {
    return lottery.play
  }
  if (lottery.positional) {
    return 'direct'
  }
  if (lottery.gameKey === 'kl8') {
    return 'select'
  }
  return 'normal'
}

function describePlayText(lottery: LotteryBetInfo) {
  const play = lotteryPlay(lottery)
  const playLabel =
    lottery.playLabel ||
    (play === 'group3'
      ? '组选3'
      : play === 'group6'
        ? '组选6'
        : play === 'direct'
          ? '直选'
          : play === 'select'
            ? `选${lottery.pick ?? 10}`
            : '')
  const methodLabel = lottery.methodLabel || (lottery.method === 'dantuo' ? '胆拖' : '')
  if (play === 'normal') {
    return methodLabel
  }
  return [playLabel, methodLabel].filter(Boolean).join(' ')
}

function zoneLabels(lottery: LotteryBetInfo) {
  if (lottery.gameKey === 'ssq') {
    return { main: '红球', extra: '蓝球' }
  }
  if (lottery.gameKey === 'dlt') {
    return { main: '前区', extra: '后区' }
  }
  return { main: '号码', extra: '' }
}

function LotteryTicketNumbers({ lottery }: { lottery: LotteryBetInfo }) {
  const numbers = lottery.numbers
  const play = lotteryPlay(lottery)
  const method = lottery.method ?? 'normal'
  const main = Array.isArray(numbers.main) ? numbers.main : []
  const extra = Array.isArray(numbers.extra) ? numbers.extra : []
  const danMain = numbers.dan?.main ?? []
  const danExtra = numbers.dan?.extra ?? []
  const nested = main.length > 0 && Array.isArray(main[0])
  const drawn = Boolean(lottery.draw)
  const matchedMain = drawn ? lottery.matchedMain : undefined
  const matchedExtra = drawn ? lottery.matchedExtra : undefined
  const matchedDanMain = drawn ? lottery.matchedDanMain : undefined
  const matchedDanExtra = drawn ? lottery.matchedDanExtra : undefined
  const labels = zoneLabels(lottery)

  if (play === 'direct' && nested) {
    return <LotteryGroups groups={main as number[][]} matched={matchedMain} />
  }

  if (play === 'group3') {
    return (
      <div className="lottery-bet__zones">
        <LotteryZone label="重号" values={main as number[]} matched={matchedMain} />
        <LotteryZone label="单号" values={extra} matched={matchedExtra} tone="back" />
      </div>
    )
  }

  if (method === 'dantuo') {
    if (lottery.gameKey === 'kl8') {
      return (
        <div className="lottery-bet__zones">
          <LotteryZone label="胆" values={danMain} matched={matchedDanMain} tone="dan" />
          <LotteryZone
            label="拖"
            values={main as number[]}
            matched={matchedMain}
            tone="kl8"
          />
        </div>
      )
    }
    return (
      <div className="lottery-bet__zones">
        {danMain.length > 0 ? (
          <LotteryZone
            label={`${labels.main}胆`}
            values={danMain}
            matched={matchedDanMain}
            tone="dan"
          />
        ) : null}
        <LotteryZone
          label={danMain.length > 0 ? `${labels.main}拖` : labels.main}
          values={main as number[]}
          matched={matchedMain}
          tone={lottery.gameKey === 'ssq' ? 'red' : 'main'}
        />
        {lottery.gameKey === 'ssq' ? (
          <LotteryZone
            label={labels.extra}
            values={extra}
            matched={matchedExtra}
            tone="back"
          />
        ) : (
          <>
            {danExtra.length > 0 ? (
              <LotteryZone
                label={`${labels.extra}胆`}
                values={danExtra}
                matched={matchedDanExtra}
                tone="dan"
              />
            ) : null}
            <LotteryZone
              label={danExtra.length > 0 ? `${labels.extra}拖` : labels.extra}
              values={extra}
              matched={matchedExtra}
              tone="back"
            />
          </>
        )}
      </div>
    )
  }

  return (
    <LotteryBalls
      main={main as number[]}
      extra={extra}
      matched={matchedMain}
      matchedExtra={matchedExtra}
      gameKey={lottery.gameKey}
    />
  )
}

function LotteryZone({
  label,
  values,
  matched,
  tone = 'main',
}: {
  label: string
  values: number[]
  matched?: boolean[]
  tone?: 'main' | 'back' | 'kl8' | 'dan' | 'red'
}) {
  const toneClass = tone === 'main' ? '' : ` is-${tone}`
  return (
    <p className="lottery-bet__zone">
      <span className="lottery-bet__zone-label">{label}</span>
      {values.map((value, index) => (
        <span
          key={`${label}-${index}-${value}`}
          className={`lottery-bet__ball${toneClass}${matched?.[index] ? ' is-hit' : ''}`}
        >
          {pad2(value)}
        </span>
      ))}
    </p>
  )
}

function pad2(value: number) {
  return String(value).padStart(2, '0')
}

function LotteryBalls({
  main,
  extra,
  matched,
  matchedExtra,
  gameKey,
}: {
  main: number[]
  extra: number[]
  matched?: boolean[]
  matchedExtra?: boolean[]
  gameKey?: string
}) {
  const tone = gameKey === 'ssq' ? ' is-red' : gameKey === 'kl8' ? ' is-kl8' : ''
  return (
    <p className="lottery-bet__balls">
      {main.map((value, index) => (
        <span
          key={`main-${index}`}
          className={`lottery-bet__ball${tone}${matched?.[index] ? ' is-hit' : ''}`}
        >
          {pad2(value)}
        </span>
      ))}
      {extra.length > 0 && <span className="lottery-bet__plus">+</span>}
      {extra.map((value, index) => (
        <span
          key={`extra-${index}`}
          className={`lottery-bet__ball is-back${matchedExtra?.[index] ? ' is-hit' : ''}`}
        >
          {pad2(value)}
        </span>
      ))}
    </p>
  )
}

/** 复式：按位次分组渲染（每位多选），命中位次标绿。 */
function LotteryGroups({ groups, matched }: { groups: number[][]; matched?: boolean[] }) {
  return (
    <p className="lottery-bet__balls is-groups">
      {groups.map((digits, index) => (
        <span className="lottery-bet__group" key={`group-${index}`}>
          {digits.map((value) => (
            <span
              key={`${index}-${value}`}
              className={`lottery-bet__ball${matched?.[index] ? ' is-hit' : ''}`}
            >
              {value}
            </span>
          ))}
          {index < groups.length - 1 && <span className="lottery-bet__plus">|</span>}
        </span>
      ))}
    </p>
  )
}
