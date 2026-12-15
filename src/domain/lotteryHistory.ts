/** 彩种标识：排列3 / 排列五 / 七星彩 / 超级大乐透 / 双色球 / 快乐8 */
export type LotteryHistoryGameType = 'pl3' | 'pl5' | 'qxc' | 'dlt' | 'ssq' | 'kl8'

/** 单期开奖记录（已归一化为展示字段） */
export type LotteryHistoryEntry = {
  issue: string
  drawDate: string
  numbers: string[]
  salesAmount: string
  poolAmount: string
  firstPrizeCount: string
  firstPrizeAmount: string
}

/** 分页结果 */
export type LotteryHistoryPageResult = {
  list: LotteryHistoryEntry[]
  pageNo: number
  pageSize: number
  total: number
  pages: number
}

/** 缓存元数据（可持久化，不含条目数组） */
export type LotteryHistoryCacheMeta = {
  version: number
  gameType: LotteryHistoryGameType
  total: number
  archivePageSize: number
  archivePages: number
  loadedArchivePages: number[]
  fullySynced: boolean
  newestIssue: string
  lastUpdatedAt: number
  lastIncrementalSyncAt: number
}

/** 内存中的完整缓存 */
export type LotteryHistoryCache = LotteryHistoryCacheMeta & {
  items: LotteryHistoryEntry[]
}
