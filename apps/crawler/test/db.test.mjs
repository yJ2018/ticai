import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'

import { STALE_RUN_AFTER_MINUTES, startRun, withTransaction } from '../src/db.mjs'

/**
 * 借出连接的 error 监听回归测试。
 *
 * 2026-11-03 常驻爬虫停更一天：matches 跨境写库撞上 ECONNRESET，
 * 借出中的 pg Client emit('error') 没有监听器，Node 按未捕获异常把进程带走。
 * 这里用假 Client 复现「连接被断开」那一刻，确认不会再抛到进程层。
 */

function fakeClient({ rollbackFails = false } = {}) {
  const client = new EventEmitter()
  client.queries = []
  client.released = null
  client.query = async (sql) => {
    client.queries.push(sql)
    if (sql === 'rollback' && rollbackFails) {
      throw new Error('connection terminated')
    }
    return { rows: [], rowCount: 0 }
  }
  client.release = (error) => {
    client.released = error ?? null
  }
  return client
}

function silent(fn) {
  const original = console.error
  console.error = () => {}
  return Promise.resolve(fn()).finally(() => {
    console.error = original
  })
}

test('withTransaction: 借出的连接挂上 error 监听，ECONNRESET 不会带走进程', async () => {
  const client = fakeClient()
  const pool = { connect: async () => client }

  const result = await silent(async () => {
    const value = await withTransaction(pool, async () => 'ok')
    assert.equal(value, 'ok')
    assert.equal(client.listenerCount('error'), 1)
    // 没有监听器时 EventEmitter 会同步 throw，这一步就是原来的崩溃点
    assert.doesNotThrow(() => client.emit('error', new Error('read ECONNRESET')))
    return value
  })

  assert.equal(result, 'ok')
  assert.equal(client.released, null, '正常提交后应无参归还连接')
})

test('withTransaction: 回滚也失败时用 release(error) 销毁坏连接', async () => {
  const client = fakeClient({ rollbackFails: true })
  const pool = { connect: async () => client }

  await silent(async () => {
    await assert.rejects(() => withTransaction(pool, async () => {
      throw new Error('UPSERT match 失败')
    }), /UPSERT match 失败/)
  })

  assert.ok(client.released instanceof Error, '坏连接不能放回池里')
  assert.match(client.released.message, /UPSERT match 失败/)
})

test('withTransaction: 普通失败回滚后照常归还连接', async () => {
  const client = fakeClient()
  const pool = { connect: async () => client }

  await silent(async () => {
    await assert.rejects(() => withTransaction(pool, async () => {
      throw new Error('约束冲突')
    }), /约束冲突/)
  })

  assert.deepEqual(client.queries, ['begin', 'rollback'])
  assert.equal(client.released, null)
  assert.equal(client.listenerCount('error'), 1, '每个 Client 只挂一次监听')
})

test('startRun: 开新一轮前先收尾同 source 的过期 running 记录', async () => {
  const queries = []
  const pool = {
    query: async (sql, params) => {
      queries.push({ sql: String(sql), params })
      return { rows: [{ id: 7 }], rowCount: 1 }
    },
  }

  const id = await startRun(pool, { source: 'sporttery.matches', meta: { a: 1 } })

  assert.equal(id, 7)
  assert.equal(queries.length, 2)
  assert.match(queries[0].sql, /update crawl_run/)
  assert.deepEqual(queries[0].params, ['sporttery.matches', STALE_RUN_AFTER_MINUTES])
  assert.match(queries[1].sql, /insert into crawl_run/)
})

test('startRun: 清理过期记录失败不影响开新记录', async () => {
  const pool = {
    query: async (sql) => {
      if (/update crawl_run/.test(String(sql))) {
        throw new Error('清理超时')
      }
      return { rows: [{ id: 9 }], rowCount: 1 }
    },
  }

  const id = await silent(async () => startRun(pool, { source: 'sporttery.results' }))
  assert.equal(id, 9)
})
