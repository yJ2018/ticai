import assert from 'node:assert/strict'
import test from 'node:test'

import { HttpError, clientIpFor, createRateLimiter } from '../src/lib.mjs'
import { createApp } from '../src/app.mjs'
import { createConfig } from '../src/config.mjs'
import { shouldRateLimitRead } from '../src/read-limit.mjs'

test('shouldRateLimitRead：公开只读数据接口纳入限流', () => {
  const limited = [
    '/api/matches',
    '/api/history',
    '/api/history/bulk',
    '/api/analysis/lottery',
    '/api/analysis/lottery/snapshots',
    '/api/analysis/lottery/track',
    '/api/analysis/lottery/hits',
    '/api/results',
    '/api/odds-distribution',
    '/api/match-signals',
    '/api/match-detail',
    '/api/recommendations',
    '/api/horoscope',
    '/api/weather',
    '/api/ip',
    '/api/venue-weather',
  ]
  for (const pathname of limited) {
    assert.equal(shouldRateLimitRead('GET', pathname), true, pathname)
    assert.equal(shouldRateLimitRead('HEAD', pathname), true, pathname)
  }
})

test('shouldRateLimitRead：写接口、健康检查、账号与投注接口不重复限流', () => {
  assert.equal(shouldRateLimitRead('POST', '/api/ai-analysis'), false)
  assert.equal(shouldRateLimitRead('POST', '/api/ai-parlay'), false)
  assert.equal(shouldRateLimitRead('POST', '/api/bets'), false)
  assert.equal(shouldRateLimitRead('GET', '/api/health'), false)
  assert.equal(shouldRateLimitRead('GET', '/api/auth/me'), false)
  assert.equal(shouldRateLimitRead('GET', '/api/auth/identities'), false)
  assert.equal(shouldRateLimitRead('GET', '/api/bets'), false)
  assert.equal(shouldRateLimitRead('GET', '/api/bets/stats'), false)
})

test('只读限流器：超过阈值抛 429，0 表示关闭', () => {
  const limiter = createRateLimiter({ limit: 2, windowMs: 60_000 })
  limiter('203.0.113.9')
  limiter('203.0.113.9')
  assert.throws(
    () => limiter('203.0.113.9'),
    (error) => error instanceof HttpError && error.status === 429,
  )
  // 其他 IP 不受影响
  assert.doesNotThrow(() => limiter('203.0.113.10'))

  const disabled = createRateLimiter({ limit: 0 })
  for (let index = 0; index < 5; index += 1) {
    assert.doesNotThrow(() => disabled('203.0.113.9'))
  }
})

test('clientIpFor：反代场景取 x-forwarded-for 第一个 IP', () => {
  const req = {
    headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' },
    socket: { remoteAddress: '127.0.0.1' },
  }
  assert.equal(clientIpFor(req, { trustProxy: true }), '203.0.113.9')
  assert.equal(clientIpFor(req, { trustProxy: false }), '127.0.0.1')
})

function fakeExchange(url, method = 'GET') {
  const headers = {}
  const listeners = new Map()
  const req = {
    method,
    url,
    headers: { host: '127.0.0.1:3001', 'x-forwarded-for': '203.0.113.9' },
    socket: { remoteAddress: '203.0.113.9' },
  }
  const res = {
    writableEnded: false,
    destroyed: false,
    headersSent: false,
    setHeader(name, value) {
      headers[name.toLowerCase()] = value
    },
    writeHead(status, extra = {}) {
      this.status = status
      this.headersSent = true
      for (const [name, value] of Object.entries(extra)) {
        headers[name.toLowerCase()] = value
      }
    },
    end(chunk = '') {
      this.body = (this.body ?? '') + String(chunk ?? '')
      this.writableEnded = true
      for (const listener of listeners.get('finish') ?? []) {
        listener()
      }
    },
    on(event, listener) {
      if (!listeners.has(event)) {
        listeners.set(event, [])
      }
      listeners.get(event).push(listener)
    },
    off() {},
    write() {},
    flushHeaders() {},
    destroy() {
      this.destroyed = true
    },
  }
  return { req, res }
}

test('入口集成：只读接口超限返回 429，健康检查不受这层限流影响', async () => {
  const config = createConfig()
  config.database.url = ''
  config.analysis.baseUrl = ''
  config.rateLimit.readPerMinute = 2
  const app = createApp(config)

  const call = async (path) => {
    const { req, res } = fakeExchange(path)
    await app(req, res)
    return res
  }

  // /api/matches 没配数据库会返回 503，但已消耗只读限流配额
  const first = await call('/api/matches')
  const second = await call('/api/matches')
  const third = await call('/api/matches')
  assert.notEqual(first.status, 429)
  assert.notEqual(second.status, 429)
  assert.equal(third.status, 429)
  assert.match(third.body ?? '', /调用过于频繁/)

  // 健康检查不进只读限流计数
  const health = await call('/api/health')
  assert.notEqual(health.status, 429)
})
