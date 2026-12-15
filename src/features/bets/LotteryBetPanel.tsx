import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'

import {
  createLotteryBet,
  type Bet,
  type LotteryGameKey,
  type LotteryMethod,
  type LotteryNumbers,
} from '../../api/betApi'
import { ApiError } from '../../api/httpClient'
import {
  KL8_PICK_LABELS,
  LOTTERY_GAME_META,
  LOTTERY_GAME_ORDER,
  defaultLotteryPlay,
} from '../../domain/lotteryMeta'
import { useNavigate } from '../../lib/navigation'
import { useAuthStore } from '../../store/authStore'
import './lotteryBet.scss'

const GAMES = LOTTERY_GAME_META

const POSITION_LABELS = [
  '第一位',
  '第二位',
  '第三位',
  '第四位',
  '第五位',
  '第六位',
  '第七位',
]

/** 与服务端一致的单张注数上限 */
const MAX_UNITS = 1000
const UNIT_PRICE = 2
const MULTIPLE_MAX = 50

function pad2(value: number) {
  return String(value).padStart(2, '0')
}

function combinationCount(n: number, k: number) {
  if (n < k || k < 0) {
    return 0
  }
  let result = 1
  for (let index = 1; index <= k; index += 1) {
    result = (result * (n - k + index)) / index
  }
  return Math.round(result)
}

function gridColumns(max: number) {
  return Math.min(10, Math.max(7, Math.ceil(max / 8)))
}

function kl8Label(pick: number) {
  return KL8_PICK_LABELS[pick - 1] ?? String(pick)
}

type Tone = 'main' | 'back' | 'kl8' | 'dan'

function DigitPool({
  max,
  selected,
  excluded = [],
  onToggle,
  tone,
}: {
  max: number
  selected: number[]
  excluded?: number[]
  onToggle: (digit: number) => void
  tone?: 'main' | 'back'
}) {
  return (
    <div className="lottery-pick__digits">
      {Array.from({ length: max + 1 }, (_, digit) => digit).map((digit) => {
        const active = selected.includes(digit)
        const blocked = !active && excluded.includes(digit)
        return (
          <button
            key={digit}
            type="button"
            className={`lottery-pick__digit${tone === 'back' ? ' is-back' : ''}${
              active ? ' is-active' : ''
            }`}
            disabled={blocked}
            onClick={() => onToggle(digit)}
            aria-pressed={active}
            title={blocked ? '已在另一组选中' : undefined}
          >
            {digit}
          </button>
        )
      })}
    </div>
  )
}

function BallPool({
  max,
  selected,
  excluded = [],
  onToggle,
  tone = 'main',
  columns,
}: {
  max: number
  selected: number[]
  excluded?: number[]
  onToggle: (value: number) => void
  tone?: Tone
  columns?: number
}) {
  return (
    <div
      className="lottery-pick__grid"
      style={{ gridTemplateColumns: `repeat(${columns ?? gridColumns(max)}, minmax(0, 1fr))` }}
    >
      {Array.from({ length: max }, (_, index) => index + 1).map((value) => {
        const active = selected.includes(value)
        const blocked = !active && excluded.includes(value)
        return (
          <button
            key={value}
            type="button"
            className={`lottery-pick__ball is-${tone}${active ? ' is-active' : ''}`}
            disabled={blocked}
            onClick={() => onToggle(value)}
            aria-pressed={active}
            title={blocked ? '已在另一组选中' : undefined}
          >
            {pad2(value)}
          </button>
        )
      })}
    </div>
  )
}

/** 排列3 / 排列5 / 七星彩 / 大乐透 / 双色球 / 快乐8 选号弹层（复式、胆拖、直选、组选）。 */
export function LotteryBetPanel({ game, onClose }: { game: LotteryGameKey; onClose: () => void }) {
  const initialMeta = GAMES[game]
  const token = useAuthStore((state) => state.token)
  const ready = useAuthStore((state) => state.ready)
  const navigate = useNavigate()

  const [activeGame, setActiveGame] = useState<LotteryGameKey>(game)
  const [play, setPlay] = useState(() => defaultLotteryPlay(game))
  const [method, setMethod] = useState<LotteryMethod>('normal')
  const [pick, setPick] = useState(
    () => initialMeta.selectRange?.defaultPick ?? initialMeta.mainCount,
  )
  const [groups, setGroups] = useState<number[][]>(() =>
    initialMeta.positional ? Array.from({ length: initialMeta.mainCount }, () => []) : [],
  )
  const [front, setFront] = useState<number[]>([])
  const [back, setBack] = useState<number[]>([])
  const [danFront, setDanFront] = useState<number[]>([])
  const [danBack, setDanBack] = useState<number[]>([])
  const [multiple, setMultiple] = useState(1)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState<Bet | null>(null)

  const meta = GAMES[activeGame]
  const mainLabel = meta.mainLabel || '前区'
  const extraLabel = meta.extraLabel || '后区'
  const selectRange = meta.selectRange
  const pickValue = selectRange
    ? Math.min(Math.max(pick, selectRange.min), selectRange.max)
    : 0
  const pickText = pickValue > 0 ? kl8Label(pickValue) : ''
  const playOption = meta.plays.find((option) => option.key === play) ?? meta.plays[0]
  const activePlay = playOption.key
  const isKl8 = activeGame === 'kl8'
  const hasDantuo = meta.dantuo && !(isKl8 && pickValue <= 1)
  const activeMethod: LotteryMethod = hasDantuo && method === 'dantuo' ? 'dantuo' : 'normal'
  const isDantuo = activeMethod === 'dantuo'
  const positions = POSITION_LABELS.slice(0, meta.mainCount)

  // 切彩种 / 玩法 / 投注方式 / 快乐8 选几时清空选号，避免把上一套号码带进新规则
  useEffect(() => {
    const nextMeta = GAMES[activeGame]
    setGroups(
      nextMeta.positional
        ? Array.from({ length: nextMeta.mainCount }, () => [])
        : [],
    )
    setFront([])
    setBack([])
    setDanFront([])
    setDanBack([])
    setMultiple(1)
    setError('')
  }, [activeGame, play, method, pick])

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose])

  function selectGame(next: LotteryGameKey) {
    if (next === activeGame) {
      return
    }
    const nextMeta = GAMES[next]
    setActiveGame(next)
    setPlay(defaultLotteryPlay(next))
    setMethod('normal')
    setPick(nextMeta.selectRange?.defaultPick ?? nextMeta.mainCount)
    setSaved(null)
    setError('')
  }

  function selectPlay(nextPlay: string) {
    if (nextPlay === activePlay) {
      return
    }
    setPlay(nextPlay)
  }

  function selectMethod(nextMethod: LotteryMethod) {
    if (nextMethod === activeMethod) {
      return
    }
    setMethod(nextMethod)
  }

  function selectPick(nextPick: number) {
    if (nextPick === pickValue) {
      return
    }
    setPick(nextPick)
    if (nextPick < 2 && method === 'dantuo') {
      setMethod('normal')
    }
  }

  function toggleDigit(index: number, digit: number) {
    setGroups((previous) =>
      previous.map((digits, position) => {
        if (position !== index) {
          return digits
        }
        return digits.includes(digit)
          ? digits.filter((item) => item !== digit)
          : [...digits, digit].sort((left, right) => left - right)
      }),
    )
    setError('')
  }

  function maxDanFor(side: 'front' | 'back') {
    if (isKl8) {
      return side === 'front' ? Math.max(0, pickValue - 1) : 0
    }
    if (activeGame === 'dlt') {
      return side === 'front' ? 4 : 1
    }
    if (activeGame === 'ssq') {
      return side === 'front' ? 5 : 0
    }
    return 0
  }

  function togglePool(value: number, side: 'front' | 'back', zone: 'pick' | 'dan') {
    const isDan = zone === 'dan'
    const target = isDan
      ? side === 'front'
        ? danFront
        : danBack
      : side === 'front'
        ? front
        : back
    const counterpart = isDan
      ? side === 'front'
        ? front
        : back
      : side === 'front'
        ? danFront
        : danBack

    if (target.includes(value)) {
      const next = target.filter((item) => item !== value)
      if (isDan) {
        if (side === 'front') setDanFront(next)
        else setDanBack(next)
      } else if (side === 'front') {
        setFront(next)
      } else {
        setBack(next)
      }
      setError('')
      return
    }

    if (counterpart.includes(value)) {
      setError(isDan ? '同一号码不能同时作为胆码和拖码' : '同一号码不能同时作为胆码和拖码')
      return
    }

    if (activePlay === 'group3') {
      const other = side === 'front' ? back : front
      if (other.includes(value)) {
        setError('组选3 的重号与单号不能相同')
        return
      }
    }

    if (isDan) {
      const limit = maxDanFor(side)
      if (target.length >= limit) {
        setError(`${side === 'front' ? mainLabel : extraLabel}胆码最多 ${limit} 个`)
        return
      }
    }

    const next = [...target, value].sort((left, right) => left - right)
    if (isDan) {
      if (side === 'front') setDanFront(next)
      else setDanBack(next)
    } else if (side === 'front') {
      setFront(next)
    } else {
      setBack(next)
    }
    setError('')
  }

  function clearSelections() {
    setGroups(meta.positional ? Array.from({ length: meta.mainCount }, () => []) : [])
    setFront([])
    setBack([])
    setDanFront([])
    setDanBack([])
    setError('')
  }

  function resetForm() {
    clearSelections()
    setMultiple(1)
    setSaved(null)
  }

  const combos = useMemo(() => {
    if (meta.positional) {
      if (activePlay === 'group3') {
        return front.length * back.length
      }
      if (activePlay === 'group6') {
        return combinationCount(front.length, 3)
      }
      return groups.reduce((product, digits) => product * digits.length, 1)
    }
    if (isKl8) {
      if (isDantuo) {
        return combinationCount(front.length, pickValue - danFront.length)
      }
      return combinationCount(front.length, pickValue)
    }
    if (isDantuo) {
      const mainUnits =
        danFront.length > 0
          ? combinationCount(front.length, meta.mainCount - danFront.length)
          : activeGame === 'ssq'
            ? combinationCount(front.length, meta.mainCount)
            : front.length === meta.mainCount
              ? 1
              : 0
      const extraUnits =
        activeGame === 'ssq'
          ? combinationCount(back.length, meta.extraCount)
          : danBack.length > 0
            ? combinationCount(back.length, meta.extraCount - danBack.length)
            : back.length === meta.extraCount
              ? 1
              : 0
      return mainUnits * extraUnits
    }
    return (
      combinationCount(front.length, meta.mainCount) *
      combinationCount(back.length, meta.extraCount)
    )
  }, [
    meta,
    activePlay,
    front,
    back,
    danFront,
    danBack,
    groups,
    isKl8,
    isDantuo,
    pickValue,
    activeGame,
  ])

  let complete = false
  let incompleteMessage = ''
  if (meta.positional) {
    if (activePlay === 'group3') {
      complete = front.length > 0 && back.length > 0
      incompleteMessage = '组选3 需要至少选 1 个重号和 1 个单号'
    } else if (activePlay === 'group6') {
      complete = front.length >= 3
      incompleteMessage = '组选6 至少选 3 个不同数字'
    } else {
      complete = groups.every((digits) => digits.length > 0)
      incompleteMessage = '每一位至少选 1 个数字'
    }
  } else if (isKl8) {
    if (isDantuo) {
      complete =
        pickValue >= 2 &&
        danFront.length >= 1 &&
        danFront.length < pickValue &&
        front.length + danFront.length > pickValue
      incompleteMessage = `选${pickText}胆拖需要 1–${Math.max(
        1,
        pickValue - 1,
      )} 个胆码，且胆码+拖码多于 ${pickValue} 个`
    } else {
      complete = front.length >= pickValue
      incompleteMessage = `选${pickText}至少选 ${pickValue} 个号码`
    }
  } else if (isDantuo) {
    if (activeGame === 'ssq') {
      complete =
        danFront.length >= 1 &&
        danFront.length <= 5 &&
        front.length >= 1 &&
        danFront.length + front.length >= meta.mainCount + 1 &&
        back.length >= meta.extraCount
      incompleteMessage = '红球胆码 1–5 个，红球胆码+拖码至少 7 个，并选择蓝球'
    } else {
      const hasDan = danFront.length > 0 || danBack.length > 0
      const mainOk =
        danFront.length > 0
          ? front.length > 0 && danFront.length + front.length > meta.mainCount
          : front.length === meta.mainCount
      const extraOk =
        danBack.length > 0
          ? back.length > 0 && danBack.length + back.length > meta.extraCount
          : back.length === meta.extraCount
      complete = hasDan && mainOk && extraOk
      incompleteMessage =
        '胆拖至少需要 1 个胆码；有胆码的区胆码+拖码需多于单式个数，无胆码的区按单式个数选'
    }
  } else {
    complete = front.length >= meta.mainCount && back.length >= meta.extraCount
    incompleteMessage = `${mainLabel}至少选 ${meta.mainCount} 个、${extraLabel}至少选 ${meta.extraCount} 个`
  }

  const units = combos * multiple
  const amount = units * UNIT_PRICE
  const overLimit = units > MAX_UNITS

  const numberText = useMemo(() => {
    if (meta.positional) {
      if (activePlay === 'group3') {
        if (front.length === 0 && back.length === 0) {
          return ''
        }
        return `重号 ${front.join(',') || '—'} + 单号 ${back.join(',') || '—'}`
      }
      if (activePlay === 'group6') {
        return front.length > 0 ? `选号 ${front.join(',')}` : ''
      }
      if (!groups.some((digits) => digits.length > 0)) {
        return ''
      }
      return groups.map((digits) => digits.join(',')).join(' | ')
    }
    if (isKl8) {
      if (isDantuo) {
        if (danFront.length === 0 && front.length === 0) {
          return ''
        }
        return `选${pickText} 胆 ${danFront.join(' ') || '—'} 拖 ${
          front.map(pad2).join(' ') || '—'
        }`
      }
      return front.length > 0 ? front.map(pad2).join(' ') : ''
    }
    if (isDantuo) {
      if (
        danFront.length === 0 &&
        front.length === 0 &&
        back.length === 0 &&
        danBack.length === 0
      ) {
        return ''
      }
      const frontText =
        danFront.length > 0
          ? `${mainLabel}胆 ${danFront.map(pad2).join(' ')} 拖 ${
              front.map(pad2).join(' ') || '—'
            }`
          : `${mainLabel} ${front.map(pad2).join(' ') || '—'}`
      if (activeGame === 'ssq') {
        return `${frontText} + ${extraLabel} ${back.map(pad2).join(' ') || '—'}`
      }
      const backText =
        danBack.length > 0
          ? `${extraLabel}胆 ${danBack.map(pad2).join(' ')} 拖 ${
              back.map(pad2).join(' ') || '—'
            }`
          : `${extraLabel} ${back.map(pad2).join(' ') || '—'}`
      return `${frontText} + ${backText}`
    }
    if (front.length === 0 && back.length === 0) {
      return ''
    }
    if (meta.extraCount === 0) {
      return front.map(pad2).join(' ')
    }
    return `${front.map(pad2).join(' ')}${front.length > 0 && back.length > 0 ? ' + ' : ''}${back
      .map(pad2)
      .join(' ')}`
  }, [
    meta,
    activePlay,
    front,
    back,
    danFront,
    danBack,
    groups,
    isKl8,
    isDantuo,
    pickText,
    activeGame,
    mainLabel,
    extraLabel,
  ])

  const headerHint = meta.positional
    ? activePlay === 'group3'
      ? '组选3（重号 + 单号，顺序不限）'
      : activePlay === 'group6'
        ? '组选6（至少 3 个不同数字，顺序不限）'
        : `${meta.mainCount} 位数字（每位可多选）`
    : isKl8
      ? `选${pickText}${isDantuo ? ' · 胆拖' : ' · 单式 / 复式'}`
      : isDantuo
        ? '胆拖投注'
        : `${mainLabel} ${meta.mainCount}+ / ${extraLabel} ${meta.extraCount}+`

  const dantuoHint = isKl8
    ? `选${pickText}：胆码 1–${Math.max(1, pickValue - 1)} 个，胆码+拖码需多于 ${pickValue} 个。`
    : activeGame === 'ssq'
      ? '红球选 1–5 个胆码，红球胆码+拖码至少 7 个；蓝球可选 1 个或多个。'
      : '大乐透胆拖：前区胆码 1–4 个 / 后区胆码 1 个，可只在一区有胆码；有胆码的区胆码+拖码需多于单式个数，无胆码的区按单式个数选。'

  async function save() {
    if (!ready) {
      return
    }
    if (!token) {
      navigate('/login', { state: { from: '/history' } })
      return
    }
    if (!complete) {
      setError(incompleteMessage)
      return
    }
    if (overLimit) {
      setError(`单张最多 ${MAX_UNITS} 注（${MAX_UNITS * UNIT_PRICE} 元），当前 ${units} 注，请减少号码或倍数`)
      return
    }

    let numbers: LotteryNumbers
    if (meta.positional) {
      if (activePlay === 'group3') {
        numbers = {
          play: 'group3',
          method: 'normal',
          main: [...front],
          extra: [...back],
        }
      } else if (activePlay === 'group6') {
        numbers = { play: 'group6', method: 'normal', main: [...front], extra: [] }
      } else {
        numbers = {
          play: 'direct',
          method: 'normal',
          main: groups.map((digits) => [...digits]),
          extra: [],
        }
      }
    } else if (isKl8) {
      numbers = isDantuo
        ? {
            play: 'select',
            method: 'dantuo',
            pick: pickValue,
            main: [...front],
            extra: [],
            dan: { main: [...danFront], extra: [] },
          }
        : {
            play: 'select',
            method: 'normal',
            pick: pickValue,
            main: [...front],
            extra: [],
          }
    } else if (isDantuo) {
      numbers = {
        play: 'normal',
        method: 'dantuo',
        main: [...front],
        extra: [...back],
        dan: { main: [...danFront], extra: [...danBack] },
      }
    } else {
      numbers = {
        play: 'normal',
        method: 'normal',
        main: [...front],
        extra: [...back],
      }
    }

    setSaving(true)
    setError('')
    try {
      const bet = await createLotteryBet(token, {
        kind: 'lottery',
        game: activeGame,
        numbers,
        multiple,
      })
      setSaved(bet)
    } catch (saveError) {
      if (saveError instanceof ApiError && saveError.status === 401) {
        navigate('/login', { state: { from: '/history' } })
        return
      }
      setError(saveError instanceof Error ? saveError.message : '保存失败，请稍后重试')
    } finally {
      setSaving(false)
    }
  }

  const mainGridColumns = gridColumns(meta.mainMax)
  const extraGridColumns = gridColumns(meta.extraMax)
  const mainNeed = isKl8 ? pickValue : meta.mainCount
  const mainTuoMin = Math.max(1, mainNeed + 1 - danFront.length)
  const extraTuoMin = Math.max(1, meta.extraCount + 1 - danBack.length)

  return createPortal(
    <div
      className="lottery-pick"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) {
          onClose()
        }
      }}
    >
      <section className="lottery-pick__card" role="dialog" aria-modal="true" aria-label={`${meta.name}选号投注`}>
        <header className="lottery-pick__head">
          <div>
            <p className="lottery-pick__eyebrow">选号投注 · 支持复式 / 胆拖</p>
            <h2>
              {meta.name} · {headerHint}
            </h2>
          </div>
          <button type="button" className="lottery-pick__close" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </header>

        {saved ? (
          <div className="lottery-pick__success">
            <p className="lottery-pick__success-title">已保存到我的投注</p>
            <p className="lottery-pick__numbers">{saved.title}</p>
            <p className="lottery-pick__success-meta">
              {saved.units} 注 · {saved.multiple} 倍 · {saved.amount} 元 · 待开奖，开奖后按官方号码自动判定
            </p>
            <div className="lottery-pick__actions">
              <button type="button" onClick={resetForm}>
                继续选号
              </button>
              <button
                type="button"
                className="is-primary"
                onClick={() => {
                  onClose()
                  navigate('/my-bets')
                }}
              >
                查看我的投注
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="lottery-pick__games" role="tablist" aria-label="选择彩种">
              {LOTTERY_GAME_ORDER.map((key) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={key === activeGame}
                  className={`lottery-pick__game${key === activeGame ? ' is-active' : ''}`}
                  onClick={() => selectGame(key)}
                >
                  {GAMES[key].shortName}
                </button>
              ))}
            </div>

            {meta.plays.length > 1 && (
              <div className="lottery-pick__plays" role="tablist" aria-label="玩法">
                {meta.plays.map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    role="tab"
                    aria-selected={option.key === activePlay}
                    className={`lottery-pick__play${option.key === activePlay ? ' is-active' : ''}`}
                    onClick={() => selectPlay(option.key)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            )}

            {selectRange && (
              <div className="lottery-pick__option-row">
                <span className="lottery-pick__option-label">玩法</span>
                <div className="lottery-pick__chips">
                  {Array.from(
                    { length: selectRange.max - selectRange.min + 1 },
                    (_, index) => selectRange.min + index,
                  ).map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={`lottery-pick__chip${value === pickValue ? ' is-active' : ''}`}
                      onClick={() => selectPick(value)}
                    >
                      选{kl8Label(value)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {meta.dantuo && !(isKl8 && pickValue <= 1) && (
              <div className="lottery-pick__option-row">
                <span className="lottery-pick__option-label">投注方式</span>
                <div className="lottery-pick__chips">
                  <button
                    type="button"
                    className={`lottery-pick__chip${!isDantuo ? ' is-active' : ''}`}
                    onClick={() => selectMethod('normal')}
                  >
                    普通
                  </button>
                  <button
                    type="button"
                    className={`lottery-pick__chip${isDantuo ? ' is-active' : ''}`}
                    onClick={() => selectMethod('dantuo')}
                  >
                    胆拖
                  </button>
                </div>
              </div>
            )}

            <p className="lottery-pick__hint">{isDantuo ? dantuoHint : playOption.hint}</p>

            {meta.positional ? (
              activePlay === 'group3' ? (
                <div className="lottery-pick__sections">
                  <section className="lottery-pick__section">
                    <h3>重号 · 开奖号码中出现 2 次的数字（至少 1 个）</h3>
                    <DigitPool
                      max={9}
                      selected={front}
                      excluded={back}
                      onToggle={(digit) => togglePool(digit, 'front', 'pick')}
                    />
                  </section>
                  <section className="lottery-pick__section">
                    <h3>单号 · 开奖号码中出现 1 次的数字（至少 1 个）</h3>
                    <DigitPool
                      max={9}
                      selected={back}
                      excluded={front}
                      tone="back"
                      onToggle={(digit) => togglePool(digit, 'back', 'pick')}
                    />
                  </section>
                </div>
              ) : activePlay === 'group6' ? (
                <section className="lottery-pick__section">
                  <h3>组选6 号码 · 至少选 3 个不同数字（当前 {front.length} 个）</h3>
                  <DigitPool
                    max={9}
                    selected={front}
                    onToggle={(digit) => togglePool(digit, 'front', 'pick')}
                  />
                  <p className="lottery-pick__subhint">每 3 个不同数字组成 1 注，按组合数自动计算</p>
                </section>
              ) : (
                <div className="lottery-pick__rows">
                  {positions.map((label, index) => {
                    const max = meta.positionMax?.[index] ?? meta.mainMax
                    return (
                      <div className="lottery-pick__row" key={label}>
                        <span className="lottery-pick__pos">
                          {label}
                          {max > 9 ? ` · 0–${max}` : ''}
                        </span>
                        <DigitPool
                          max={max}
                          selected={groups[index] ?? []}
                          onToggle={(digit) => toggleDigit(index, digit)}
                        />
                      </div>
                    )
                  })}
                </div>
              )
            ) : isKl8 ? (
              isDantuo ? (
                <div className="lottery-pick__sections">
                  <section className="lottery-pick__section">
                    <h3>
                      胆码 · 1–{Math.max(1, pickValue - 1)} 个（当前 {danFront.length} 个）
                    </h3>
                    <BallPool
                      max={meta.mainMax}
                      selected={danFront}
                      excluded={front}
                      tone="dan"
                      columns={10}
                      onToggle={(value) => togglePool(value, 'front', 'dan')}
                    />
                  </section>
                  <section className="lottery-pick__section">
                    <h3>
                      拖码 · {danFront.length > 0 ? `至少 ${mainTuoMin} 个` : '先选胆码'}（当前{' '}
                      {front.length} 个，胆码+拖码需多于 {pickValue} 个）
                    </h3>
                    <BallPool
                      max={meta.mainMax}
                      selected={front}
                      excluded={danFront}
                      tone="kl8"
                      columns={10}
                      onToggle={(value) => togglePool(value, 'front', 'pick')}
                    />
                  </section>
                </div>
              ) : (
                <section className="lottery-pick__section">
                  <h3>
                    选{kl8Label(pickValue)} · 至少选 {pickValue} 个（当前 {front.length} 个）
                  </h3>
                  <BallPool
                    max={meta.mainMax}
                    selected={front}
                    tone="kl8"
                    columns={10}
                    onToggle={(value) => togglePool(value, 'front', 'pick')}
                  />
                </section>
              )
            ) : isDantuo ? (
              <div className="lottery-pick__sections">
                <section className="lottery-pick__section">
                  <h3>
                    {mainLabel}胆码 ·{' '}
                    {activeGame === 'ssq'
                      ? '1–5 个（必选）'
                      : '最多 4 个（可与后区胆码二选一）'}{' '}
                    · 当前 {danFront.length} 个
                  </h3>
                  <BallPool
                    max={meta.mainMax}
                    selected={danFront}
                    excluded={front}
                    tone="dan"
                    columns={mainGridColumns}
                    onToggle={(value) => togglePool(value, 'front', 'dan')}
                  />
                </section>
                <section className="lottery-pick__section">
                  <h3>
                    {mainLabel}拖码 ·{' '}
                    {danFront.length > 0
                      ? `至少 ${mainTuoMin} 个（胆码+拖码需多于 ${meta.mainCount} 个）`
                      : activeGame === 'ssq'
                        ? '先选红球胆码，再选拖码'
                        : `无胆码时正好选 ${meta.mainCount} 个`}{' '}
                    · 当前 {front.length} 个
                  </h3>
                  <BallPool
                    max={meta.mainMax}
                    selected={front}
                    excluded={danFront}
                    tone="main"
                    columns={mainGridColumns}
                    onToggle={(value) => togglePool(value, 'front', 'pick')}
                  />
                </section>
                {activeGame === 'dlt' ? (
                  <>
                    <section className="lottery-pick__section">
                      <h3>
                        {extraLabel}胆码 · 最多 1 个 · 当前 {danBack.length} 个
                      </h3>
                      <BallPool
                        max={meta.extraMax}
                        selected={danBack}
                        excluded={back}
                        tone="dan"
                        columns={extraGridColumns}
                        onToggle={(value) => togglePool(value, 'back', 'dan')}
                      />
                    </section>
                    <section className="lottery-pick__section">
                      <h3>
                        {extraLabel}拖码 ·{' '}
                        {danBack.length > 0
                          ? `至少 ${extraTuoMin} 个（胆码+拖码需多于 ${meta.extraCount} 个）`
                          : `无胆码时正好选 ${meta.extraCount} 个`}{' '}
                        · 当前 {back.length} 个
                      </h3>
                      <BallPool
                        max={meta.extraMax}
                        selected={back}
                        excluded={danBack}
                        tone="back"
                        columns={extraGridColumns}
                        onToggle={(value) => togglePool(value, 'back', 'pick')}
                      />
                    </section>
                  </>
                ) : (
                  <section className="lottery-pick__section">
                    <h3>
                      {extraLabel} · 至少 1 个，可多选（当前 {back.length} 个）
                    </h3>
                    <BallPool
                      max={meta.extraMax}
                      selected={back}
                      tone="back"
                      columns={extraGridColumns}
                      onToggle={(value) => togglePool(value, 'back', 'pick')}
                    />
                  </section>
                )}
              </div>
            ) : (
              <>
                <section className="lottery-pick__section">
                  <h3>
                    {mainLabel} · 至少 {meta.mainCount} 个（1–{meta.mainMax}）
                    {front.length > meta.mainCount ? ` · 已选 ${front.length} 个` : ''}
                  </h3>
                  <BallPool
                    max={meta.mainMax}
                    selected={front}
                    tone="main"
                    columns={mainGridColumns}
                    onToggle={(value) => togglePool(value, 'front', 'pick')}
                  />
                </section>
                {meta.extraCount > 0 && (
                  <section className="lottery-pick__section">
                    <h3>
                      {extraLabel} · 至少 {meta.extraCount} 个（1–{meta.extraMax}）
                      {back.length > meta.extraCount ? ` · 已选 ${back.length} 个` : ''}
                    </h3>
                    <BallPool
                      max={meta.extraMax}
                      selected={back}
                      tone="back"
                      columns={extraGridColumns}
                      onToggle={(value) => togglePool(value, 'back', 'pick')}
                    />
                  </section>
                )}
              </>
            )}

            <div className="lottery-pick__summary">
              <span>{numberText || '还没选号'}</span>
              <span className="lottery-pick__combos">
                {combos > 0 ? `${combos} 注` : '—'}
                {multiple > 1 ? ` × ${multiple} 倍` : ''}
              </span>
              <label className="lottery-pick__multiple">
                倍数
                <input
                  type="number"
                  min={1}
                  max={MULTIPLE_MAX}
                  value={multiple}
                  onChange={(event) => {
                    const next = Number(event.target.value)
                    if (Number.isInteger(next) && next >= 1 && next <= MULTIPLE_MAX) {
                      setMultiple(next)
                    }
                  }}
                />
              </label>
              <span className="lottery-pick__amount">{amount} 元</span>
            </div>

            {overLimit && (
              <p className="lottery-pick__error">
                单张最多 {MAX_UNITS} 注（{MAX_UNITS * UNIT_PRICE} 元），当前 {units} 注，请减少号码或倍数
              </p>
            )}
            {error && <p className="lottery-pick__error">{error}</p>}

            <div className="lottery-pick__actions">
              <button type="button" onClick={onClose}>
                取消
              </button>
              <button
                type="button"
                className="is-primary"
                disabled={saving || overLimit}
                onClick={() => void save()}
              >
                {saving ? '保存中…' : token ? '保存到投注' : '登录后保存'}
              </button>
            </div>
          </>
        )}
      </section>
    </div>,
    document.body,
  )
}
