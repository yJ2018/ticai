import test from 'node:test'
import assert from 'node:assert/strict'

import {
  combinationCount,
  computeLotteryUnits,
  describeLotteryNumbers,
  judgeLotteryBet,
  normalizeLotteryNumbers,
  resolveLotteryGame,
} from '../src/lottery-settlement.mjs'
import { buildLotteryBet } from '../src/repos/bets.mjs'

test('彩种解析支持 gameKey 与 gameNo', () => {
  assert.equal(resolveLotteryGame('pl3')?.gameNo, '35')
  assert.equal(resolveLotteryGame('35')?.key, 'pl3')
  assert.equal(resolveLotteryGame('pl5')?.gameNo, '350133')
  assert.equal(resolveLotteryGame('350133')?.key, 'pl5')
  assert.equal(resolveLotteryGame('dlt')?.name, '超级大乐透')
  assert.equal(resolveLotteryGame('ssq')?.name, '双色球')
  assert.equal(resolveLotteryGame('kl8')?.name, '快乐8')
  assert.equal(resolveLotteryGame('nope'), null)
})

test('组合数', () => {
  assert.equal(combinationCount(5, 5), 1)
  assert.equal(combinationCount(6, 5), 6)
  assert.equal(combinationCount(35, 5), 324632)
  assert.equal(combinationCount(3, 5), 0)
})

test('排列五：按位选号，单式 1 注、复式按位乘积', () => {
  const single = normalizeLotteryNumbers('pl5', { main: [[1], [5], [4], [4], [8]] })
  assert.deepEqual(single.numbers, {
    play: 'direct',
    method: 'normal',
    main: [[1], [5], [4], [4], [8]],
    extra: [],
  })
  assert.equal(single.units, 1)
  assert.equal(single.mode, 'single')

  const complex = normalizeLotteryNumbers('pl5', { main: [[1, 2, 3], [5], [4], [4], [8]] })
  assert.equal(complex.units, 3)
  assert.equal(complex.mode, 'multiple')

  const draw = { issue: '26287', draw_date: '2026-10-28', main_numbers: [1, 5, 4, 4, 8], extra_numbers: [] }
  const hit = judgeLotteryBet('pl5', single.numbers, draw)
  assert.equal(hit.status, 'won')
  assert.equal(hit.tier, '一等奖')
  assert.equal(hit.winningUnits, 1)

  const complexHit = judgeLotteryBet('pl5', complex.numbers, draw)
  assert.equal(complexHit.status, 'won')
  assert.equal(complexHit.winningUnits, 1)

  const miss = judgeLotteryBet('pl5', { main: [[1], [5], [4], [4], [9]] }, draw)
  assert.equal(miss.status, 'lost')
  assert.equal(miss.hits.main, 4)

  // 旧数据（扁平数组）仍能判定
  const legacy = judgeLotteryBet('pl5', { main: [1, 5, 4, 4, 8], extra: [] }, draw)
  assert.equal(legacy.status, 'won')

  assert.throws(() => normalizeLotteryNumbers('pl5', { main: [1, 5, 4, 4, 8] }), /按 5 个位次选号/)
  assert.throws(() => normalizeLotteryNumbers('pl5', { main: [[1], [], [4], [4], [8]] }), /第 2 位至少要选/)
})

test('七星彩：前六位 0–9、第七位 0–14，按位判定', () => {
  const numbers = normalizeLotteryNumbers('qxc', {
    main: [[1], [2], [3], [4], [5], [6], [7]],
  })
  assert.equal(numbers.units, 1)

  // 第七位 10–14 是合法号码（官方末位 15 选 1）
  const withHighLast = normalizeLotteryNumbers('qxc', {
    main: [[1], [2], [3], [4], [5], [6], [14]],
  })
  assert.equal(withHighLast.numbers.main[6][0], 14)

  const won = judgeLotteryBet('qxc', numbers.numbers, {
    issue: '26100',
    draw_date: '2026-10-29',
    main_numbers: [1, 2, 3, 4, 5, 6, 7],
    extra_numbers: [],
  })
  assert.equal(won.status, 'won')
  assert.equal(won.winningUnits, 1)

  const wonHigh = judgeLotteryBet('qxc', withHighLast.numbers, {
    issue: '26101',
    draw_date: '2026-10-30',
    main_numbers: [1, 2, 3, 4, 5, 6, 12],
    extra_numbers: [],
  })
  assert.equal(wonHigh.status, 'lost')
  assert.equal(wonHigh.hits.main, 6)

  const lost = judgeLotteryBet('qxc', numbers.numbers, {
    issue: '26102',
    draw_date: '2026-10-31',
    main_numbers: [1, 2, 3, 4, 5, 6, 9],
    extra_numbers: [],
  })
  assert.equal(lost.status, 'lost')
  assert.equal(lost.hits.main, 6)

  assert.throws(() => normalizeLotteryNumbers('qxc', { main: [[10], [2], [3], [4], [5], [6], [7]] }), /第 1 位号码必须是 0–9/)
  assert.throws(() => normalizeLotteryNumbers('qxc', { main: [[1], [2], [3], [4], [5], [6], [15]] }), /第 7 位号码必须是 0–14/)
})

test('大乐透：单式 1 注、复式 C(n,5)×C(k,2)、九个奖级', () => {
  const single = normalizeLotteryNumbers('dlt', {
    main: [32, 1, 6, 10, 15],
    extra: [8, 3],
  })
  assert.deepEqual(single.numbers, {
    play: 'normal',
    method: 'normal',
    main: [1, 6, 10, 15, 32],
    extra: [3, 8],
  })
  assert.equal(single.units, 1)

  const complex = normalizeLotteryNumbers('dlt', {
    main: [1, 6, 10, 15, 32, 33],
    extra: [3, 8, 9],
  })
  assert.equal(complex.units, 6 * 3)

  const draw = {
    issue: '26100',
    draw_date: '2026-10-29',
    main_numbers: [1, 6, 10, 15, 32],
    extra_numbers: [3, 8],
  }

  const cases = [
    { main: [1, 6, 10, 15, 32], extra: [3, 8], tier: '一等奖' },
    { main: [1, 6, 10, 15, 32], extra: [3, 9], tier: '二等奖' },
    { main: [1, 6, 10, 15, 32], extra: [9, 10], tier: '三等奖' },
    { main: [1, 6, 10, 15, 33], extra: [3, 8], tier: '四等奖' },
    { main: [1, 6, 10, 15, 33], extra: [3, 9], tier: '五等奖' },
    { main: [1, 6, 10, 33, 34], extra: [3, 8], tier: '六等奖' },
    { main: [1, 6, 10, 15, 33], extra: [9, 10], tier: '七等奖' },
    { main: [1, 6, 10, 33, 34], extra: [3, 9], tier: '八等奖' },
    { main: [1, 6, 10, 33, 34], extra: [9, 10], tier: '九等奖' },
  ]

  for (const item of cases) {
    const judged = judgeLotteryBet('dlt', { main: item.main, extra: item.extra }, draw)
    assert.equal(judged.tier, item.tier, `${item.main.join(',')}+${item.extra.join(',')}`)
    assert.equal(judged.status, 'won')
    assert.equal(judged.winningUnits, 1)
  }

  // 复式：前区 6 个（含 5 个开奖号）+ 后区 3 个（含 2 个开奖号），共 18 注
  const complexJudge = judgeLotteryBet('dlt', complex.numbers, draw)
  assert.equal(complexJudge.status, 'won')
  const tierMap = Object.fromEntries(complexJudge.tiers.map((item) => [item.tier, item.units]))
  assert.equal(tierMap['一等奖'], 1) // 5+2
  assert.equal(tierMap['二等奖'], 2) // 5+1：后区多出的 9 换掉 3 或 8
  assert.equal(tierMap['四等奖'], 5) // 4+2：前区多出的 33 换掉一个开奖号
  assert.equal(tierMap['五等奖'], 10) // 4+1
  assert.equal(complexJudge.winningUnits, 1 + 2 + 5 + 10)

  const lost = judgeLotteryBet('dlt', { main: [2, 7, 11, 16, 33], extra: [9, 10] }, draw)
  assert.equal(lost.status, 'lost')
  assert.equal(lost.winningUnits, 0)

  assert.throws(
    () => normalizeLotteryNumbers('dlt', { main: [1, 1, 6, 10, 15], extra: [3, 8] }),
    /不能重复/,
  )
  assert.throws(() => normalizeLotteryNumbers('dlt', { main: [1, 6, 10, 15, 36], extra: [3, 8] }), /1–35/)
  assert.throws(() => normalizeLotteryNumbers('dlt', { main: [1, 6, 10, 15], extra: [3, 8] }), /至少选 5 个/)
})

test('双色球：单式 6+1、复式注数与六个奖级', () => {
  const single = normalizeLotteryNumbers('ssq', {
    main: [30, 3, 9, 16, 20, 25],
    extra: [5],
  })
  assert.deepEqual(single.numbers, {
    play: 'normal',
    method: 'normal',
    main: [3, 9, 16, 20, 25, 30],
    extra: [5],
  })
  assert.equal(single.units, 1)
  assert.equal(single.mode, 'single')

  const blueComplex = normalizeLotteryNumbers('ssq', {
    main: [3, 9, 16, 20, 25, 30],
    extra: [5, 11],
  })
  assert.equal(blueComplex.units, 2)
  assert.equal(blueComplex.mode, 'multiple')

  const redComplex = normalizeLotteryNumbers('ssq', {
    main: [3, 9, 16, 20, 25, 30, 31],
    extra: [5],
  })
  assert.equal(redComplex.units, 7)

  const draw = {
    issue: '2026129',
    draw_date: '2026-11-10',
    main_numbers: [3, 9, 16, 20, 25, 30],
    extra_numbers: [5],
  }

  const first = judgeLotteryBet('ssq', single.numbers, draw)
  assert.equal(first.status, 'won')
  assert.equal(first.tier, '一等奖')
  assert.equal(first.winningUnits, 1)
  assert.deepEqual(first.hits, { main: 6, extra: 1 })

  const blueTwo = judgeLotteryBet('ssq', blueComplex.numbers, draw)
  assert.equal(blueTwo.status, 'won')
  assert.equal(blueTwo.winningUnits, 2)
  assert.deepEqual(
    Object.fromEntries(blueTwo.tiers.map((item) => [item.tier, item.units])),
    { 一等奖: 1, 二等奖: 1 },
  )

  const redSeven = judgeLotteryBet('ssq', redComplex.numbers, draw)
  assert.equal(redSeven.status, 'won')
  assert.equal(redSeven.winningUnits, 7)
  assert.deepEqual(
    Object.fromEntries(redSeven.tiers.map((item) => [item.tier, item.units])),
    { 一等奖: 1, 三等奖: 6 },
  )

  const fivePlusBlue = judgeLotteryBet('ssq', { main: [3, 9, 16, 20, 25, 31], extra: [5] }, draw)
  assert.equal(fivePlusBlue.tier, '三等奖')
  assert.equal(fivePlusBlue.winningUnits, 1)

  assert.throws(
    () => normalizeLotteryNumbers('ssq', { main: [1, 2, 3, 4, 5], extra: [1] }),
    /至少选 6 个/,
  )
  assert.throws(
    () => normalizeLotteryNumbers('ssq', { main: [1, 2, 3, 4, 5, 6], extra: [] }),
    /至少选 1 个/,
  )
  assert.throws(
    () => normalizeLotteryNumbers('ssq', { main: [1, 2, 3, 4, 5, 34], extra: [1] }),
    /1–33/,
  )
  assert.throws(
    () => normalizeLotteryNumbers('ssq', { main: [1, 2, 3, 4, 5, 5], extra: [1] }),
    /不能重复/,
  )
})

test('快乐8：选十单式 / 复式，按选十奖级判定', () => {
  const single = normalizeLotteryNumbers('kl8', {
    main: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  })
  assert.equal(single.units, 1)
  assert.equal(single.mode, 'single')
  assert.equal(single.numbers.play, 'select')
  assert.equal(single.numbers.pick, 10)

  // 选十复式：11 个号码 = C(11,10) = 11 注
  const complex = normalizeLotteryNumbers('kl8', {
    main: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  })
  assert.equal(complex.units, 11)
  assert.equal(complex.mode, 'multiple')

  const draw = {
    issue: '2026300',
    draw_date: '2026-11-10',
    main_numbers: Array.from({ length: 20 }, (_, index) => index + 1),
    extra_numbers: [],
  }

  const top = judgeLotteryBet('kl8', single.numbers, draw)
  assert.equal(top.status, 'won')
  assert.equal(top.tier, '选十中十')
  assert.equal(top.hits.main, 10)

  const zero = judgeLotteryBet(
    'kl8',
    { main: [61, 62, 63, 64, 65, 66, 67, 68, 69, 70] },
    draw,
  )
  assert.equal(zero.status, 'won')
  assert.equal(zero.tier, '选十中零')

  const miss = judgeLotteryBet(
    'kl8',
    { main: [1, 2, 3, 4, 21, 22, 23, 24, 25, 26] },
    draw,
  )
  assert.equal(miss.status, 'lost')
  assert.equal(miss.hits.main, 4)

  assert.throws(
    () => normalizeLotteryNumbers('kl8', { main: [1, 2, 3, 4, 5, 6, 7, 8, 9] }),
    /至少选 10 个/,
  )
  assert.throws(
    () => normalizeLotteryNumbers('kl8', { main: [1, 2, 3, 4, 5, 6, 7, 8, 9, 81] }),
    /1–80/,
  )
})

test('排列3：直选 / 组选3 / 组选6 的注数与判定', () => {
  const direct = normalizeLotteryNumbers('pl3', {
    play: 'direct',
    main: [[1], [2], [1]],
  })
  assert.deepEqual(direct.numbers, {
    play: 'direct',
    method: 'normal',
    main: [[1], [2], [1]],
    extra: [],
  })
  assert.equal(direct.units, 1)
  const directWon = judgeLotteryBet('pl3', direct.numbers, {
    issue: '26300',
    draw_date: '2026-12-15',
    main_numbers: [1, 2, 1],
    extra_numbers: [],
  })
  assert.equal(directWon.status, 'won')
  assert.equal(directWon.tier, '直选')

  const directComplex = normalizeLotteryNumbers('pl3', {
    main: [[0, 1], [2, 3], [4]],
  })
  assert.equal(directComplex.units, 4)
  assert.equal(directComplex.mode, 'multiple')

  // 组选3：重号池 [1,2] × 单号池 [3,4] = 4 注
  const group3 = normalizeLotteryNumbers('pl3', {
    play: 'group3',
    main: [1, 2],
    extra: [3, 4],
  })
  assert.deepEqual(group3.numbers, {
    play: 'group3',
    method: 'normal',
    main: [1, 2],
    extra: [3, 4],
  })
  assert.equal(group3.units, 4)
  assert.equal(describeLotteryNumbers('pl3', group3.numbers).playLabel, '组选3')
  // 开奖 223：重号 2、单号 3，均在池中
  const group3Won = judgeLotteryBet('pl3', group3.numbers, {
    issue: '26301',
    draw_date: '2026-12-16',
    main_numbers: [2, 2, 3],
    extra_numbers: [],
  })
  assert.equal(group3Won.status, 'won')
  assert.equal(group3Won.tier, '组选3')
  assert.equal(group3Won.winningUnits, 1)
  assert.deepEqual(group3Won.hits, { main: 1, extra: 1 })

  // 开奖三码各不相同（组选6 形态）/ 豹子都不中组选3
  for (const drawMain of [
    [1, 2, 3],
    [2, 2, 2],
  ]) {
    const judged = judgeLotteryBet('pl3', group3.numbers, {
      issue: '26302',
      draw_date: '2026-12-17',
      main_numbers: drawMain,
      extra_numbers: [],
    })
    assert.equal(judged.status, 'lost')
  }
  assert.throws(
    () => normalizeLotteryNumbers('pl3', { play: 'group3', main: [1], extra: [1] }),
    /重号和单号不能相同/,
  )

  // 组选6：从 4 个数字中选 3 个 = C(4,3)=4 注
  const group6 = normalizeLotteryNumbers('pl3', {
    play: 'group6',
    main: [4, 2, 1, 3],
  })
  assert.equal(group6.units, 4)
  assert.deepEqual(group6.numbers.main, [1, 2, 3, 4])
  const group6Won = judgeLotteryBet('pl3', group6.numbers, {
    issue: '26303',
    draw_date: '2026-12-18',
    main_numbers: [4, 2, 1],
    extra_numbers: [],
  })
  assert.equal(group6Won.status, 'won')
  assert.equal(group6Won.tier, '组选6')
  const group6Lost = judgeLotteryBet('pl3', group6.numbers, {
    issue: '26304',
    draw_date: '2026-12-19',
    main_numbers: [1, 1, 2],
    extra_numbers: [],
  })
  assert.equal(group6Lost.status, 'lost')
  assert.throws(
    () => normalizeLotteryNumbers('pl3', { play: 'group6', main: [1, 2] }),
    /至少选 3 个/,
  )
  assert.throws(
    () => normalizeLotteryNumbers('pl3', { play: 'group6', main: [1, 1, 2] }),
    /不能重复/,
  )
})

test('大乐透胆拖：C(拖码, 单式-胆码) 注，一等奖 / 四等奖按胆码组合数汇总', () => {
  const bet = normalizeLotteryNumbers('dlt', {
    method: 'dantuo',
    main: [10, 15, 32, 33],
    extra: [3, 8],
    dan: { main: [1, 6], extra: [] },
  })
  assert.deepEqual(bet.numbers, {
    play: 'normal',
    method: 'dantuo',
    main: [10, 15, 32, 33],
    extra: [3, 8],
    dan: { main: [1, 6], extra: [] },
  })
  // 前区 2 胆 + 4 拖选 5 个 = C(4,3)=4 注；后区无胆正好 2 个
  assert.equal(bet.units, 4)
  assert.equal(computeLotteryUnits('dlt', bet.numbers), 4)

  const judged = judgeLotteryBet('dlt', bet.numbers, {
    issue: '26120',
    draw_date: '2026-12-15',
    main_numbers: [1, 6, 10, 15, 32],
    extra_numbers: [3, 8],
  })
  assert.equal(judged.status, 'won')
  assert.equal(judged.winningUnits, 4)
  assert.deepEqual(
    Object.fromEntries(judged.tiers.map((item) => [item.tier, item.units])),
    { 一等奖: 1, 四等奖: 3 },
  )
  // 命中统计包含胆码
  assert.deepEqual(judged.hits, { main: 5, extra: 2 })

  // 后区也可胆拖：前区 2 胆 5 拖 = C(5,3)=10 注，后区 1 胆 2 拖 = C(2,1)=2 注
  const both = normalizeLotteryNumbers('dlt', {
    method: 'dantuo',
    main: [10, 15, 32, 33, 34],
    extra: [3, 4],
    dan: { main: [1, 6], extra: [8] },
  })
  assert.equal(both.units, 20)

  assert.throws(
    () =>
      normalizeLotteryNumbers('dlt', {
        method: 'dantuo',
        main: [10, 15, 32, 33],
        extra: [3, 8],
      }),
    /至少需要 1 个胆码/,
  )
  assert.throws(
    () =>
      normalizeLotteryNumbers('dlt', {
        method: 'dantuo',
        main: [10, 15, 32, 33],
        extra: [3, 8],
        dan: { main: [1], extra: [] },
      }),
    /合计必须多于 5 个/,
  )
  assert.throws(
    () =>
      normalizeLotteryNumbers('dlt', {
        method: 'dantuo',
        main: [10, 15, 32, 33, 34, 35],
        extra: [3, 4],
        dan: { main: [], extra: [8] },
      }),
    /没有胆码时必须正好选 5 个/,
  )
  assert.throws(
    () =>
      normalizeLotteryNumbers('dlt', {
        method: 'dantuo',
        main: [10, 15, 32, 33, 34],
        extra: [3],
        dan: { main: [1, 6], extra: [8] },
      }),
    /后区胆码和拖码合计必须多于 2 个/,
  )
})

test('双色球胆拖：红球胆码 + 拖码，蓝球可复式；按奖级汇总', () => {
  const bet = normalizeLotteryNumbers('ssq', {
    method: 'dantuo',
    main: [16, 20, 25, 30, 31],
    extra: [5],
    dan: { main: [3, 9], extra: [] },
  })
  // 红球 2 胆 + 5 拖选满 6 个 = C(5,4)=5 注 × 蓝球 1
  assert.equal(bet.units, 5)
  const judged = judgeLotteryBet('ssq', bet.numbers, {
    issue: '2026130',
    draw_date: '2026-12-15',
    main_numbers: [3, 9, 16, 20, 25, 30],
    extra_numbers: [5],
  })
  assert.equal(judged.status, 'won')
  assert.equal(judged.winningUnits, 5)
  assert.deepEqual(
    Object.fromEntries(judged.tiers.map((item) => [item.tier, item.units])),
    { 一等奖: 1, 三等奖: 4 },
  )

  const blueMulti = normalizeLotteryNumbers('ssq', {
    method: 'dantuo',
    main: [16, 20, 25, 30, 31],
    extra: [5, 11],
    dan: { main: [3, 9], extra: [] },
  })
  assert.equal(blueMulti.units, 10)
  const blueJudged = judgeLotteryBet('ssq', blueMulti.numbers, {
    issue: '2026131',
    draw_date: '2026-12-16',
    main_numbers: [3, 9, 16, 20, 25, 30],
    extra_numbers: [5],
  })
  assert.equal(blueJudged.winningUnits, 10)
  assert.deepEqual(
    Object.fromEntries(blueJudged.tiers.map((item) => [item.tier, item.units])),
    { 一等奖: 1, 二等奖: 1, 三等奖: 4, 四等奖: 4 },
  )

  assert.throws(
    () =>
      normalizeLotteryNumbers('ssq', {
        method: 'dantuo',
        main: [16, 20, 25, 30, 31],
        extra: [5],
      }),
    /至少需要 1 个红球胆码/,
  )
  assert.throws(
    () =>
      normalizeLotteryNumbers('ssq', {
        method: 'dantuo',
        main: [16, 20, 25, 30, 31],
        extra: [5],
        dan: { main: [3, 9], extra: [1] },
      }),
    /蓝球不支持胆码/,
  )
})

test('快乐8：选一~选十、复式与胆拖按各自奖级判定', () => {
  const draw = {
    issue: '2026301',
    draw_date: '2026-12-15',
    main_numbers: Array.from({ length: 20 }, (_, index) => index + 1),
    extra_numbers: [],
  }
  const pick = (value, main, extra = {}) =>
    normalizeLotteryNumbers('kl8', { pick: value, main, ...extra })

  const one = pick(1, [1])
  assert.equal(one.units, 1)
  assert.equal(judgeLotteryBet('kl8', one.numbers, draw).tier, '选一中一')

  const twoMiss = pick(2, [1, 30])
  assert.equal(judgeLotteryBet('kl8', twoMiss.numbers, draw).status, 'lost')

  const five = pick(5, [1, 2, 3, 4, 5])
  assert.equal(judgeLotteryBet('kl8', five.numbers, draw).tier, '选五中五')
  const fiveFour = pick(5, [1, 2, 3, 4, 30])
  assert.equal(judgeLotteryBet('kl8', fiveFour.numbers, draw).tier, '选五中四')
  const fiveThree = pick(5, [1, 2, 3, 30, 31])
  assert.equal(judgeLotteryBet('kl8', fiveThree.numbers, draw).tier, '选五中三')
  const fiveZero = pick(5, [61, 62, 63, 64, 65])
  assert.equal(judgeLotteryBet('kl8', fiveZero.numbers, draw).status, 'lost')
  const sevenZero = pick(7, [61, 62, 63, 64, 65, 66, 67])
  assert.equal(judgeLotteryBet('kl8', sevenZero.numbers, draw).tier, '选七中零')

  // 选五复式：6 个号码 = C(6,5)=6 注，全在开奖号里 → 6 注选五中五
  const fiveComplex = pick(5, [1, 2, 3, 4, 5, 6])
  assert.equal(fiveComplex.units, 6)
  assert.equal(computeLotteryUnits('kl8', fiveComplex.numbers), 6)
  const complexJudged = judgeLotteryBet('kl8', fiveComplex.numbers, draw)
  assert.equal(complexJudged.tier, '选五中五')
  assert.equal(complexJudged.winningUnits, 6)

  // 选五胆拖：2 胆 + 4 拖 = C(4,3)=4 注
  const fiveDantuo = pick(5, [3, 4, 5, 6], {
    method: 'dantuo',
    dan: { main: [1, 2], extra: [] },
  })
  assert.equal(fiveDantuo.units, 4)
  assert.equal(describeLotteryNumbers('kl8', fiveDantuo.numbers).methodLabel, '胆拖')
  const dantuoJudged = judgeLotteryBet('kl8', fiveDantuo.numbers, draw)
  assert.equal(dantuoJudged.tier, '选五中五')
  assert.equal(dantuoJudged.winningUnits, 4)
  assert.deepEqual(dantuoJudged.hits, { main: 6, extra: 0 })

  assert.throws(
    () =>
      normalizeLotteryNumbers('kl8', {
        pick: 1,
        method: 'dantuo',
        main: [2],
        dan: { main: [1], extra: [] },
      }),
    /选一不支持胆拖/,
  )
  assert.throws(
    () =>
      normalizeLotteryNumbers('kl8', {
        pick: 5,
        method: 'dantuo',
        main: [3, 4, 5],
        dan: { main: [1, 2], extra: [] },
      }),
    /合计必须多于 5 个/,
  )
  assert.throws(
    () => normalizeLotteryNumbers('kl8', { pick: 5, method: 'dantuo', main: [3, 4, 5, 6] }),
    /至少需要 1 个胆码/,
  )
  assert.equal(describeLotteryNumbers('kl8', { play: 'select', pick: 5 }).playLabel, '选五')
})

test('没有开奖时一律 pending', () => {
  const judged = judgeLotteryBet('pl5', { main: [[1], [2], [3], [4], [5]], extra: [] }, null)
  assert.equal(judged.status, 'pending')
  assert.equal(judged.draw, null)
})

test('buildLotteryBet：标题与注数带上玩法 / 投注方式，倍数只放大 units', () => {
  const group3 = buildLotteryBet({
    game: 'pl3',
    numbers: { play: 'group3', main: [1, 2], extra: [3, 4] },
    multiple: 2,
  })
  assert.equal(group3.combos, 4)
  assert.equal(group3.units, 8)
  assert.equal(group3.mode, 'multiple')
  assert.match(group3.title, /^排列3 组选3 复式 4 注/)
  assert.equal(group3.numbers.play, 'group3')

  const dantuo = buildLotteryBet({
    game: 'dlt',
    numbers: {
      method: 'dantuo',
      main: [10, 15, 32, 33],
      extra: [3, 8],
      dan: { main: [1, 6], extra: [] },
    },
    multiple: 1,
  })
  assert.equal(dantuo.units, 4)
  assert.match(dantuo.title, /^超级大乐透 胆拖 4 注/)
  assert.deepEqual(dantuo.numbers.dan, { main: [1, 6], extra: [] })

  const kl8 = buildLotteryBet({
    game: 'kl8',
    numbers: {
      play: 'select',
      method: 'dantuo',
      pick: 5,
      main: [3, 4, 5, 6],
      extra: [],
      dan: { main: [1, 2], extra: [] },
    },
    multiple: 1,
  })
  assert.equal(kl8.units, 4)
  assert.match(kl8.title, /^快乐8 选五 胆拖 4 注/)
})
