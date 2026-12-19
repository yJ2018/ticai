import { useEffect, useMemo, useRef, useState } from 'react'

import { createLotteryBet, type LotteryGameKey } from '../../api/betApi'
import { ApiError } from '../../api/httpClient'
import { useNavigate } from '../../lib/navigation'
import { useAuthStore } from '../../store/authStore'
import {
  removeSavedCombinationChoices,
  setAllCombinationChoices,
  summarizeCombinationChoices,
  toggleCombinationChoice,
} from './combinationChoices'
import type { RecommendationTicket } from './playRecommendations'
import './lotteryBet.scss'

/**
 * 一组推荐票的复选加注。
 *
 * 每个推荐（直选单式、组选单式、直选复式…）前有复选框、后有「加注」按钮；
 * 右侧把所有勾选且还没加注的推荐一起存单。单张复式票的 units 可以大于 1。
 * 单张与批量共用一套已加注状态：成功的不会再提交，失败的保留勾选可以补加。
 */

type Props = {
  game: LotteryGameKey
  tickets: RecommendationTicket[]
  /** 读屏用的号码组名称 */
  ariaLabel: string
  emptyText?: string
}

const UNIT_PRICE = 2
type Saving = { kind: 'batch' } | { kind: 'value'; id: string } | null

export function LotteryTicketList({
  game,
  tickets,
  ariaLabel,
  emptyText = '暂无推荐',
}: Props) {
  const token = useAuthStore((state) => state.token)
  const ready = useAuthStore((state) => state.ready)
  const navigate = useNavigate()

  const ids = useMemo(() => tickets.map((ticket) => ticket.id), [tickets])
  const [savedIds, setSavedIds] = useState<string[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>(() => [...ids])
  const [saving, setSaving] = useState<Saving>(null)
  const [error, setError] = useState('')
  const lockRef = useRef(false)
  const selectAllRef = useRef<HTMLInputElement | null>(null)

  const summary = useMemo(
    () => summarizeCombinationChoices(ids, selectedIds, savedIds),
    [ids, selectedIds, savedIds],
  )
  const total = ids.length
  const totalUnits = useMemo(
    () => tickets.reduce((sum, ticket) => sum + ticket.units, 0),
    [tickets],
  )
  const selectedUnits = useMemo(() => {
    const batch = new Set(summary.batchValues)
    return tickets.reduce(
      (sum, ticket) => sum + (batch.has(ticket.id) ? ticket.units : 0),
      0,
    )
  }, [tickets, summary.batchValues])

  const busy = saving !== null
  const allDone = total > 0 && summary.pendingCount === 0
  const selectedCount = summary.selectedCount
  const amount = selectedUnits * UNIT_PRICE

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = summary.partlyChecked
    }
  }, [summary.partlyChecked])

  function handleToggleChoice(id: string) {
    if (busy || savedIds.includes(id)) {
      return
    }
    setSelectedIds((previous) => toggleCombinationChoice(ids, previous, id))
  }

  function handleToggleAll() {
    if (busy || summary.pendingCount === 0) {
      return
    }
    setSelectedIds(setAllCombinationChoices(summary.pendingValues, !summary.allChecked))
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

  function handleDirectClick(id: string) {
    if (!ready || busy || lockRef.current || savedIds.includes(id)) {
      return
    }
    if (!token) {
      navigate('/login', { state: { from: '/history' } })
      return
    }
    void submitValues([id], { kind: 'value', id })
  }

  async function submitValues(targetIds: string[], nextSaving: NonNullable<Saving>) {
    if (!token) {
      navigate('/login', { state: { from: '/history' } })
      return
    }
    const targets = tickets.filter(
      (ticket) => targetIds.includes(ticket.id) && !savedIds.includes(ticket.id),
    )
    if (targets.length === 0) {
      return
    }

    lockRef.current = true
    setSaving(nextSaving)
    setError('')

    const results = await Promise.all(
      targets.map(async (ticket) => {
        try {
          await createLotteryBet(token, {
            kind: 'lottery',
            game,
            numbers: ticket.numbers,
            multiple: 1,
          })
          return { id: ticket.id, message: '', unauthorized: false }
        } catch (failure) {
          return {
            id: ticket.id,
            message: failure instanceof Error ? failure.message : '保存失败',
            unauthorized: failure instanceof ApiError && failure.status === 401,
          }
        }
      }),
    )

    const succeeded = results.filter((item) => !item.message).map((item) => item.id)
    const failed = results.filter((item) => item.message)

    if (succeeded.length > 0) {
      setSavedIds((previous) => [...new Set([...previous, ...succeeded])])
      setSelectedIds((previous) => removeSavedCombinationChoices(previous, succeeded))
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
          ? `${targets[0].label} 没加注成功（${failed[0].message}），再点一次可重试`
          : `${failed.length} 注没保存成功（${failed[0].message}），再点一次可补加；已成功的不会重复提交`,
      )
    }

    setSaving(null)
    lockRef.current = false
  }

  if (total === 0) {
    return <span className="history-insight__number-empty">{emptyText}</span>
  }

  const batchLabel = saving?.kind === 'batch'
    ? '加注中…'
    : allDone
      ? `已加注 ${totalUnits} 注`
      : selectedCount === 0
        ? '加注所选'
        : !token && ready
          ? `登录后加注 ${selectedUnits} 注`
          : `加注所选 ${selectedUnits} 注`

  return (
    <div className="history-combination-bets">
      <div className="history-insight__numbers-list" role="group" aria-label={ariaLabel}>
        {tickets.map((ticket) => {
          const saved = savedIds.includes(ticket.id)
          const checked = selectedIds.includes(ticket.id)
          const directBusy = saving?.kind === 'value' && saving.id === ticket.id
          return (
            <div
              key={ticket.id}
              className={`history-combination-bet${checked ? ' is-checked' : ''}${saved ? ' is-saved' : ''}${ticket.units > 1 ? ' is-multiple' : ''}`}
            >
              <label
                className="history-combination-bet__pick"
                title={saved ? `${ticket.label} 已加注` : (ticket.title ?? `勾选 ${ticket.label}`)}
              >
                <input
                  type="checkbox"
                  className="history-combination-bet__check"
                  checked={checked}
                  disabled={saved || busy}
                  onChange={() => handleToggleChoice(ticket.id)}
                  aria-label={`复选 ${ticket.label}${saved ? '（已加注）' : ''}`}
                />
                <span className="history-combination-bet__value">{ticket.label}</span>
              </label>
              <button
                type="button"
                className="history-combination-bet__add"
                onClick={() => handleDirectClick(ticket.id)}
                disabled={!ready || busy || saved}
                aria-label={
                  saved
                    ? `${ticket.label} 已加注`
                    : `直接加注 ${ticket.label}，${ticket.units} 注 ${ticket.units * UNIT_PRICE} 元`
                }
                title={
                  saved
                    ? `${ticket.label} 已加注`
                    : (ticket.title ?? `直接加注 ${ticket.label} · ${ticket.units} 注 ${ticket.units * UNIT_PRICE} 元`)
                }
              >
                {saved
                  ? '已加注'
                  : directBusy
                    ? '加注中…'
                    : ticket.units > 1
                      ? `加注 ${ticket.units} 注`
                      : '加注'}
              </button>
            </div>
          )
        })}
      </div>

      <div className="history-auto-bet">
        <label
          className="history-combination-bet__all"
          title="勾选全部还没加注的推荐号码"
        >
          <input
            ref={selectAllRef}
            type="checkbox"
            checked={summary.allChecked}
            disabled={busy || summary.pendingCount === 0}
            onChange={handleToggleAll}
            aria-label="全选还没加注的推荐号码"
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
