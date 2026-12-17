import assert from 'node:assert/strict'
import test from 'node:test'

import {
  compareMatchOrder,
  formatKickoffTime,
  formatMoney,
  formatPassSummaryType,
  formatPassType,
  getMaxParlayLegs,
  getMaxPassTypeByCount,
  getMaxPassTypeFromOptions,
  getPassNeed,
  getPassTypeOptions,
  getPassTypePayoutLimit,
  getSportteryTaxInfo,
  sumCappedCombinationPayouts,
  sumCombinationProducts,
} from '../../src/features/betting/betSlipMath.ts'

test('过关选项：各玩法池的最大串关数与文案', () => {
  assert.deepEqual(getPassTypeOptions('had'), [
    '2串1',
    '3串1',
    '4串1',
    '5串1',
    '6串1',
    '7串1',
    '8串1',
  ])
  assert.equal(getPassTypeOptions('ttg').at(-1), '6串1')
  assert.equal(getPassTypeOptions('crs').at(-1), '4串1')
  assert.equal(getPassTypeOptions('hafu').at(-1), '4串1')
  assert.equal(getPassTypeOptions('mixed').at(-1), '5串1')

  assert.equal(getMaxParlayLegs('had'), 8)
  assert.equal(getMaxParlayLegs('ttg'), 6)
  assert.equal(getMaxParlayLegs('crs'), 4)
  assert.equal(getMaxParlayLegs('mixed'), 5)
  assert.equal(getMaxPassTypeFromOptions(getPassTypeOptions('mixed')), '5串1')
})

test('getMaxPassTypeByCount：取不超过已选场次的最大过关', () => {
  const options = ['2串1', '3串1', '4串1']
  assert.equal(getMaxPassTypeByCount(options, 4), '4串1')
  assert.equal(getMaxPassTypeByCount(options, 3), '3串1')
  assert.equal(getMaxPassTypeByCount(options, 2), '2串1')
  assert.equal(getMaxPassTypeByCount(options, 1), undefined)
})

test('过关文案与关数解析', () => {
  assert.equal(getPassNeed('3串1'), 3)
  assert.equal(getPassNeed('8串1'), 8)
  assert.equal(getPassNeed('单关'), 0)
  assert.equal(formatPassType('2串1'), '过2关')
  assert.equal(formatPassSummaryType('4串1'), '4关')
})

test('组合注数：sumCombinationProducts 按组合求乘积之和', () => {
  assert.equal(sumCombinationProducts([2, 3], 2), 6)
  assert.equal(sumCombinationProducts([1, 2, 3], 2), 11)
  assert.equal(sumCombinationProducts([2, 3, 4], 3), 24)
  assert.equal(sumCombinationProducts([2, 3], 3), 0)
  assert.equal(sumCombinationProducts([2, 3], 0), 0)
})

test('单注奖金限额按过关场次分档', () => {
  assert.equal(getPassTypePayoutLimit('单关'), 100_000)
  assert.equal(getPassTypePayoutLimit('2串1'), 200_000)
  assert.equal(getPassTypePayoutLimit('3串1'), 200_000)
  assert.equal(getPassTypePayoutLimit('4串1'), 500_000)
  assert.equal(getPassTypePayoutLimit('5串1'), 500_000)
  assert.equal(getPassTypePayoutLimit('6串1'), 1_000_000)
  assert.equal(getPassTypePayoutLimit('8串1'), 1_000_000)
})

test('理论最高奖金：多组合逐个封顶再乘倍数', () => {
  assert.equal(sumCappedCombinationPayouts([2, 3], 2, 200_000, 1), 12)
  assert.equal(sumCappedCombinationPayouts([100_000, 100_000], 2, 200_000, 1), 200_000)
  assert.equal(sumCappedCombinationPayouts([100_000, 100_000], 2, 200_000, 3), 600_000)
  assert.equal(sumCappedCombinationPayouts([2, 3], 3, 200_000, 1), 0)
})

test('税率与金额格式化', () => {
  assert.deepEqual(getSportteryTaxInfo(10_000), { taxAmount: 0, afterTaxAmount: 10_000 })
  assert.deepEqual(getSportteryTaxInfo(10_001), { taxAmount: 2_000.2, afterTaxAmount: 8_000.8 })
  assert.equal(formatMoney(2), '2')
  assert.equal(formatMoney(2.5), '2.5')
  assert.equal(formatMoney(1.234), '1.23')
})

test('开赛时间格式化：缺时间/空串有兜底', () => {
  assert.equal(formatKickoffTime('2026-10-18 19:35:00'), '10-18 19:35')
  assert.equal(formatKickoffTime('2026-10-18'), '10-18 --:--')
  assert.equal(formatKickoffTime(''), '-- --:--')
})

test('compareMatchOrder：先时间、再场次号、最后 matchId', () => {
  const early = { id: 2, time: '2026-10-18 19:35:00', matchNo: '002' }
  const late = { id: 1, time: '2026-10-18 21:00:00', matchNo: '001' }
  const dirty = { id: 3, time: '', matchNo: '003' }

  assert.ok(compareMatchOrder(early, late) < 0)
  assert.ok(compareMatchOrder(late, early) > 0)
  // 缺失/脏时间排到最后
  assert.ok(compareMatchOrder(late, dirty) < 0)

  const sameTimeA = { id: 4, time: '2026-10-18 19:35:00', matchNo: '002' }
  const sameTimeB = { id: 5, time: '2026-10-18 19:35:00', matchNo: '001' }
  assert.ok(compareMatchOrder(sameTimeB, sameTimeA) < 0)
  const tieA = { id: 6, time: '2026-10-18 19:35:00', matchNo: '001' }
  const tieB = { id: 7, time: '2026-10-18 19:35:00', matchNo: '001' }
  assert.ok(compareMatchOrder(tieA, tieB) < 0)
})
