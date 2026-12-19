import assert from 'node:assert/strict'
import test from 'node:test'

import { buildPl3PlayRecommendations } from '../../src/features/bets/playRecommendations.ts'

/** 排列三 26338 期的分位候选（与 /api/analysis/lottery 快照同形） */
const positions = [
  {
    picks: [0, 2, 9],
    candidates: [
      { digit: 0, score: 26.4 },
      { digit: 2, score: 18.5 },
      { digit: 9, score: 16.8 },
    ],
  },
  {
    picks: [9, 7, 5],
    candidates: [
      { digit: 9, score: 23.1 },
      { digit: 7, score: 20.1 },
      { digit: 5, score: 16.4 },
    ],
  },
  {
    picks: [6, 3, 2],
    candidates: [
      { digit: 6, score: 26.8 },
      { digit: 3, score: 22.9 },
      { digit: 2, score: 18.6 },
    ],
  },
]

test('直选复式：每位 Top3 合成一张 27 注复式票', () => {
  const { directMultiple } = buildPl3PlayRecommendations(positions)

  assert.ok(directMultiple)
  assert.equal(directMultiple.units, 27)
  assert.equal(directMultiple.label, '0/2/9 | 9/7/5 | 6/3/2')
  assert.deepEqual(directMultiple.numbers, {
    play: 'direct',
    method: 'normal',
    main: [
      [0, 2, 9],
      [9, 7, 5],
      [6, 3, 2],
    ],
    extra: [],
  })
})

test('组选6：三位各不同、升序归一、按分数取前 6 组', () => {
  const { group6 } = buildPl3PlayRecommendations(positions)

  assert.deepEqual(
    group6.map((item) => item.label),
    ['069', '067', '039', '056', '037', '269'],
  )
  for (const item of group6) {
    const digits = item.numbers.main
    assert.equal(item.numbers.play, 'group6')
    assert.equal(item.numbers.method, 'normal')
    assert.equal(item.units, 1)
    assert.equal(digits.length, 3)
    assert.equal(new Set(digits).size, 3)
    assert.deepEqual(digits, [...digits].sort((left, right) => left - right))
    assert.deepEqual(item.numbers.extra, [])
  }
  assert.equal(new Set(group6.map((item) => item.id)).size, group6.length)
})

test('组选3：归成重号 + 单号，重号与单号不同，按分数取前 6 组', () => {
  const { group3 } = buildPl3PlayRecommendations(positions)

  assert.deepEqual(
    group3.map((item) => item.label),
    ['重9 单6', '重9 单3', '重2 单9', '重9 单2', '重2 单7', '重2 单5'],
  )
  for (const item of group3) {
    const [repeat] = item.numbers.main
    const [single] = item.numbers.extra
    assert.equal(item.numbers.play, 'group3')
    assert.equal(item.units, 1)
    assert.equal(Number.isInteger(repeat), true)
    assert.equal(Number.isInteger(single), true)
    assert.notEqual(repeat, single)
    assert.equal(item.label, `重${repeat} 单${single}`)
  }
  assert.equal(new Set(group3.map((item) => item.id)).size, group3.length)
})

test('limit 限制组选条数；无效候选返回空推荐', () => {
  const limited = buildPl3PlayRecommendations(positions, 3)
  assert.equal(limited.group3.length, 3)
  assert.equal(limited.group6.length, 3)
  assert.deepEqual(limited.group6.map((item) => item.label), ['069', '067', '039'])

  assert.deepEqual(buildPl3PlayRecommendations(positions.slice(0, 2)), {
    directMultiple: null,
    group3: [],
    group6: [],
  })
  assert.deepEqual(
    buildPl3PlayRecommendations([{ picks: [], candidates: [] }, ...positions.slice(1)]),
    { directMultiple: null, group3: [], group6: [] },
  )
})

test('候选重复时按号码去重：同一组选票只保留最高分', () => {
  const duplicated = positions.map((position) => ({
    ...position,
    picks: [...position.picks, position.picks[0]],
  }))
  const result = buildPl3PlayRecommendations(duplicated)

  assert.equal(result.directMultiple.units, 27)
  assert.equal(result.group3.length, 6)
  assert.equal(result.group6.length, 6)
  assert.equal(new Set(result.group6.map((item) => item.label)).size, 6)
})
