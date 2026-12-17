import assert from 'node:assert/strict'
import test from 'node:test'

import {
  clearHistoryCache,
  isHistoryCacheAvailable,
  pruneHistoryCache,
  readHistoryCache,
  writeHistoryCache,
} from '../../src/storage/historyDb.ts'

const CACHE = {
  version: 1,
  gameType: 'pl5',
  total: 0,
  archivePageSize: 100,
  archivePages: 0,
  loadedArchivePages: [],
  fullySynced: true,
  newestIssue: '',
  lastUpdatedAt: 0,
  lastIncrementalSyncAt: 0,
  items: [],
}

test('IndexedDB 不可用（Node / 隐私模式）时读接口静默降级', async () => {
  assert.equal(await isHistoryCacheAvailable(), false)
  assert.equal(await readHistoryCache('pl5'), null)
})

test('IndexedDB 不可用（Node / 隐私模式）时写、裁剪、清空都不抛错', async () => {
  assert.equal(await writeHistoryCache(CACHE, []), false)
  assert.equal(await pruneHistoryCache('pl5', 10), 0)
  await assert.doesNotReject(() => clearHistoryCache('pl5'))
})

test('多彩种查询在降级路径下互不影响', async () => {
  for (const gameType of ['pl3', 'pl5', 'qxc', 'dlt', 'ssq', 'kl8']) {
    assert.equal(await readHistoryCache(gameType), null)
  }
})
