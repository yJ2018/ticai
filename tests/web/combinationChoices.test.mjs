import assert from 'node:assert/strict'
import test from 'node:test'

import {
  removeSavedCombinationChoices,
  setAllCombinationChoices,
  summarizeCombinationChoices,
  toggleCombinationChoice,
} from '../../src/features/bets/combinationChoices.ts'

const values = ['096', '076', '093', '056', '073', '296']

test('组合参考默认全选：6 注都进入批量加注', () => {
  const selected = setAllCombinationChoices(values, true)
  const summary = summarizeCombinationChoices(values, selected, [])

  assert.deepEqual(selected, values)
  assert.equal(summary.pendingCount, 6)
  assert.equal(summary.selectedCount, 6)
  assert.deepEqual(summary.batchValues, values)
  assert.equal(summary.allChecked, true)
  assert.equal(summary.partlyChecked, false)
})

test('复选切换只影响这一个号码，顺序保持组合原顺序，不修改入参', () => {
  const selected = [...values]
  const toggled = toggleCombinationChoice(values, selected, '076')

  assert.deepEqual(toggled, ['096', '093', '056', '073', '296'])
  assert.deepEqual(selected, values)
  assert.deepEqual(toggleCombinationChoice(values, toggled, '076'), values)

  const summary = summarizeCombinationChoices(values, toggled, [])
  assert.equal(summary.selectedCount, 5)
  assert.equal(summary.allChecked, false)
  assert.equal(summary.partlyChecked, true)
  assert.deepEqual(summary.batchValues, toggled)

  assert.deepEqual(toggleCombinationChoice(values, toggled, '999'), toggled)
})

test('全选 / 取消全选只操作还没加注的号码', () => {
  const saved = ['096', '076']
  const pending = summarizeCombinationChoices(values, [], saved).pendingValues

  assert.deepEqual(pending, ['093', '056', '073', '296'])
  assert.deepEqual(setAllCombinationChoices(pending, true), pending)
  assert.deepEqual(setAllCombinationChoices(pending, false), [])
})

test('单号加注成功后移出复选；批量加注不会再提交已加注的号码', () => {
  const selected = removeSavedCombinationChoices(values, ['096'])
  const summary = summarizeCombinationChoices(values, selected, ['096'])

  assert.deepEqual(selected, ['076', '093', '056', '073', '296'])
  assert.equal(summary.pendingCount, 5)
  assert.equal(summary.selectedCount, 5)
  assert.equal(summary.allChecked, true)
  assert.deepEqual(summary.batchValues, ['076', '093', '056', '073', '296'])
})

test('失败未加注的号码保留勾选可以补加；部分勾选显示半选', () => {
  const selected = removeSavedCombinationChoices(['096', '076', '093', '056'], ['096'])
  const summary = summarizeCombinationChoices(values, selected, ['096'])

  assert.deepEqual(summary.batchValues, ['076', '093', '056'])
  assert.equal(summary.pendingCount, 5)
  assert.equal(summary.selectedCount, 3)
  assert.equal(summary.allChecked, false)
  assert.equal(summary.partlyChecked, true)
})

test('全部加注完成后没有待加注号码，全选框不再全选 / 半选', () => {
  const summary = summarizeCombinationChoices(values, [], values)

  assert.equal(summary.pendingCount, 0)
  assert.equal(summary.selectedCount, 0)
  assert.equal(summary.allChecked, false)
  assert.equal(summary.partlyChecked, false)
  assert.deepEqual(summary.batchValues, [])
})
