/**
 * 「组合参考」复选加注的纯函数。
 *
 * 号码顺序以服务端返回的组合为准；已加注成功的号码不再进入批量加注，
 * 这样勾选着连点、单号加注后再批量加注都不会重复提交。
 */

export type CombinationChoiceSummary = {
  /** 还没加注的号码，保持组合原顺序 */
  pendingValues: string[]
  /** 勾选了且还没加注的号码：批量加注只提交这些 */
  batchValues: string[]
  pendingCount: number
  selectedCount: number
  /** 尚未加注的号码是否已经全部勾选 */
  allChecked: boolean
  /** 只勾选了一部分（给全选框的 indeterminate） */
  partlyChecked: boolean
}

export function summarizeCombinationChoices(
  values: readonly string[],
  selected: readonly string[],
  saved: readonly string[],
): CombinationChoiceSummary {
  const savedSet = new Set(saved)
  const selectedSet = new Set(selected)
  const pendingValues = values.filter((value) => !savedSet.has(value))
  const batchValues = pendingValues.filter((value) => selectedSet.has(value))

  return {
    pendingValues,
    batchValues,
    pendingCount: pendingValues.length,
    selectedCount: batchValues.length,
    allChecked: pendingValues.length > 0 && batchValues.length === pendingValues.length,
    partlyChecked: batchValues.length > 0 && batchValues.length < pendingValues.length,
  }
}

/** 切换一个号码的复选状态，结果始终按当前组合的顺序排列。 */
export function toggleCombinationChoice(
  values: readonly string[],
  selected: readonly string[],
  value: string,
): string[] {
  if (!values.includes(value)) {
    return [...selected]
  }
  const picked = new Set(selected)
  if (picked.has(value)) {
    picked.delete(value)
  } else {
    picked.add(value)
  }
  return values.filter((item) => picked.has(item))
}

/** 全选：勾上所有还没加注的号码；取消全选：清空勾选。 */
export function setAllCombinationChoices(pendingValues: readonly string[], checked: boolean): string[] {
  return checked ? [...pendingValues] : []
}

/** 加注成功的号码从复选中移除（变成「已加注」），失败的保留勾选方便补加。 */
export function removeSavedCombinationChoices(
  selected: readonly string[],
  savedValues: readonly string[],
): string[] {
  const saved = new Set(savedValues)
  return selected.filter((value) => !saved.has(value))
}
