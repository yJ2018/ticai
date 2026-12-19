import { useEffect, useMemo, useRef, useState } from 'react'

import { createLotteryBet, type LotteryGameKey } from '../../api/betApi'
import { ApiError } from '../../api/httpClient'
import { LOTTERY_GAME_META, splitPositionalCombination } from '../../domain/lotteryMeta'
import { useNavigate } from '../../lib/navigation'
import { useAuthStore } from '../../store/authStore'
import {
  removeSavedCombinationChoices,
  setAllCombinationChoices,
  summarizeCombinationChoices,
  toggleCombinationChoice,
} from './combinationChoices'
import './lotteryBet.scss'

/**
 * 「组合参考」复选加注。
 *
 * 每个号码前有复选框（默认全选，可取消后批量加注所选），号码后跟一个「加注」按钮，
 * 点它直接投这一注单式（2 元）。右侧按钮把当前勾选且还没加注的号码一次各存一张票；
 * 单号与批量共用一套已加注状态：成功的号码不会再重复提交，失败的保留勾选可以补加。
 */

type Combination = { value: string; score: number }

type Props = {
  game: LotteryGameKey
  combinations: Combination[]
}

const UNIT_PRICE = 2

type Row = { value: string; digits: number[] }
type Saving = { kind: 'batch' } | { kind: 'value'; value: string } | null

export function LotteryAutoBetButton({ game, combinations }: Props) {
  const meta = LOTTERY_GAME_META[game]
  const token = useAuthStore((state) => state.token)
  const ready = useAuthStore((state) => state.ready)
  const navigate = useNavigate()

  // 组合参考里能拆成合法号码的那些（拆不出来的直接不参与加注）
  const rows = useMemo<Row[]>(() => {
    const result: Row[] = []
    for (const item of combinations) {
      const digits = splitPositionalCombination(item.value, meta.positionMax)
      if (digits) {
        result.push({ value: item.value, digits })
      }
    }
    return result
  }, [combinations, meta.positionMax])
  const values = useMemo(() => rows.map((row) => row.value), [rows])

  const [savedValues, setSavedValues] = useState<string[]>([])
  const [selectedValues, setSelectedValues] = useState<string[]>(() => [...values])
  const [saving, setSaving] = useState<Saving>(null)
  const [error, setError] = useState('')
  const lockRef = useRef(false)
  const selectAllRef = useRef<HTMLInputElement | null>(null)

  const summary = useMemo(
    () => summarizeCombinationChoices(values, selectedValues, savedValues),
    [values, selectedValues, savedValues],
  )
  const total = values.length
  const busy = saving !== null
  const allDone = total > 0 && summary.pendingCount === 0
  const selectedCount = summary.selectedCount
  const amount = selectedCount * UNIT_PRICE

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = summary.partlyChecked
    }
  }, [summary.partlyChecked])

  function handleToggleChoice(value: string) {
    if (busy || savedValues.includes(value)) {
      return
    }
    setSelectedValues((previous) => toggleCombinationChoice(values, previous, value))
  }

  function handleToggleAll() {
    if (busy || summary.pendingCount === 0) {
      return
    }
    setSelectedValues(
      setAllCombinationChoices(summary.pendingValues, !summary.allChecked),
    )
  }

  function handleBatchClick() {
    if (!ready || busy || lockRef.current) {
      return
    }
    if (!token) {
      navigate('/login', { state: { from: '/history' } })
      return
    }
    if (summary.batchValues.length === 0 || allDone) {
      return
    }
    void submitValues(summary.batchValues, { kind: 'batch' })
  }

  function handleDirectClick(value: string) {
    if (!ready || busy || lockRef.current || savedValues.includes(value)) {
      return
    }
    if (!token) {
      navigate('/login', { state: { from: '/history' } })
      return
    }
    void submitValues([value], { kind: 'value', value })
  }

  async function submitValues(targetValues: string[], nextSaving: NonNullable<Saving>) {
    if (!token) {
      navigate('/login', { state: { from: '/history' } })
      return
    }
    const targets = rows.filter(
      (row) => targetValues.includes(row.value) && !savedValues.includes(row.value),
    )
    if (targets.length === 0) {
      return
    }

    lockRef.current = true
    setSaving(nextSaving)
    setError('')

    const results = await Promise.all(
      targets.map(async (row) => {
        try {
          await createLotteryBet(token, {
            kind: 'lottery',
            game,
            numbers: { main: row.digits.map((digit) => [digit]), extra: [] },
            multiple: 1,
          })
          return { value: row.value, message: '', unauthorized: false }
        } catch (failure) {
          return {
            value: row.value,
            message: failure instanceof Error ? failure.message : '保存失败',
            unauthorized: failure instanceof ApiError && failure.status === 401,
          }
        }
      }),
    )

    const succeeded = results.filter((item) => !item.message).map((item) => item.value)
    const failed = results.filter((item) => item.message)

    if (succeeded.length > 0) {
      setSavedValues((previous) => [...new Set([...previous, ...succeeded])])
      setSelectedValues((previous) => removeSavedCombinationChoices(previous, succeeded))
    }

    if (failed.length > 0) {
      if (failed.some((item) => item.unauthorized)) {
        setSaving(null)
        lockRef.current = false
        navigate('/login', { state: { from: '/history' } })
        return
      }
      setError(
        targets.length === 1
          ? `${targets[0].value} 没加注成功（${failed[0].message}），再点一次可重试`
          : `${failed.length} 注没保存成功（${failed[0].message}），再点一次可补加；已成功的不会重复提交`,
      )
    }

    setSaving(null)
    lockRef.current = false
  }

  if (total === 0) {
    return (
      <span className="history-insight__number-empty">
        {combinations.length > 0 ? '暂无可加注的有效组合' : '样本不足，暂不生成组合参考'}
      </span>
    )
  }

  const batchLabel = saving?.kind === 'batch'
    ? '加注中…'
    : allDone
      ? `已加注 ${total} 注`
      : selectedCount === 0
        ? '加注所选'
        : !token && ready
          ? `登录后加注 ${selectedCount} 注`
          : `加注所选 ${selectedCount} 注`

  return (
    <div className="history-combination-bets">
      <div className="history-insight__numbers-list" role="group" aria-label="复选推荐号码">
        {rows.map((row) => {
          const saved = savedValues.includes(row.value)
          const checked = selectedValues.includes(row.value)
          const directBusy = saving?.kind === 'value' && saving.value === row.value
          return (
            <div
              key={row.value}
              className={`history-combination-bet${checked ? ' is-checked' : ''}${saved ? ' is-saved' : ''}`}
            >
              <label
                className="history-combination-bet__pick"
                title={saved ? `${row.value} 已加注` : `勾选 ${row.value}`}
              >
                <input
                  type="checkbox"
                  className="history-combination-bet__check"
                  checked={checked}
                  disabled={saved || busy}
                  onChange={() => handleToggleChoice(row.value)}
                  aria-label={`复选 ${row.value}${saved ? '（已加注）' : ''}`}
                />
                <span className="history-combination-bet__value">{row.value}</span>
              </label>
              <button
                type="button"
                className="history-combination-bet__add"
                onClick={() => handleDirectClick(row.value)}
                disabled={!ready || busy || saved}
                aria-label={
                  saved
                    ? `${row.value} 已加注`
                    : `直接加注 ${row.value}，1 注 ${UNIT_PRICE} 元`
                }
                title={saved ? `${row.value} 已加注` : `直接加注 ${row.value} · 1 注 ${UNIT_PRICE} 元`}
              >
                {saved ? '已加注' : directBusy ? '加注中…' : '加注'}
              </button>
            </div>
          )
        })}
      </div>

      <div className="history-auto-bet">
        <label
          className="history-combination-bet__all"
          title="勾选全部还没加注的号码"
        >
          <input
            ref={selectAllRef}
            type="checkbox"
            checked={summary.allChecked}
            disabled={busy || summary.pendingCount === 0}
            onChange={handleToggleAll}
            aria-label="全选还没加注的组合号码"
          />
          <span>全选</span>
        </label>
        <button
          type="button"
          className="history-auto-bet__button"
          onClick={handleBatchClick}
          disabled={!ready || busy || allDone || selectedCount === 0}
        >
          {batchLabel}
        </button>
        <span className="history-auto-bet__meta" aria-live="polite">
          {allDone ? (
            <button
              type="button"
              className="history-auto-bet__link"
              onClick={() => navigate('/my-bets')}
            >
              查看我的投注
            </button>
          ) : saving?.kind === 'batch' ? (
            '正在提交…'
          ) : selectedCount === 0 ? (
            '先勾选要加注的号码'
          ) : (
            `${amount} 元 · 单注 ${UNIT_PRICE} 元`
          )}
        </span>
        {error && (
          <span className="history-auto-bet__error" role="alert">
            {error}
          </span>
        )}
      </div>
    </div>
  )
}
