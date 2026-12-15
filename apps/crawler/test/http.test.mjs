import assert from 'node:assert/strict'
import test from 'node:test'

import { fetchJson, sleep } from '../src/http.mjs'

/**
 * 任务级取消（daemon 的每任务超时）在 HTTP 层的行为：
 * 传进来的 signal 一旦 abort，在途请求立刻失败、不再重试、退避等待也立刻结束。
 */

test('fetchJson: 任务取消后立刻失败且不再重试', async () => {
  let calls = 0
  const controller = new AbortController()
  const fetchImpl = (_url, { signal }) => {
    calls += 1
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')))
    })
  }
  setTimeout(() => controller.abort(), 20)

  await assert.rejects(
    () =>
      fetchJson('http://example.test/api', {
        fetchImpl,
        retries: 2,
        timeoutMs: 5000,
        signal: controller.signal,
      }),
    /请求已取消/,
  )
  assert.equal(calls, 1)
})

test('fetchJson: 已经取消的信号不发请求', async () => {
  const controller = new AbortController()
  controller.abort()
  let calls = 0
  const fetchImpl = async () => {
    calls += 1
    return { ok: true, status: 200, text: async () => '{}' }
  }

  await assert.rejects(
    () => fetchJson('http://example.test/api', { fetchImpl, signal: controller.signal }),
    /请求已取消/,
  )
  assert.equal(calls, 0)
})

test('fetchJson: 不传 signal 时行为不变（200 JSON 正常返回）', async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, text: async () => '{"success":true}' })
  const json = await fetchJson('http://example.test/api', { fetchImpl })
  assert.deepEqual(json, { success: true })
})

test('sleep: 收到 abort 立刻拒绝', async () => {
  const controller = new AbortController()
  const started = Date.now()
  setTimeout(() => controller.abort(), 20)
  await assert.rejects(() => sleep(5000, controller.signal), /任务已中止/)
  assert.ok(Date.now() - started < 1000)
})
