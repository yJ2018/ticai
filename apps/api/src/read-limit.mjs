/**
 * 只读数据接口的兜底限流策略。
 *
 * 公开只读接口无需登录，任何人都能直接调用；这里按 IP 做一层宽松的内存限流，
 * 防止脚本把跨境数据库往返、Python 分析服务或聚合数据配额打满。
 * 认证 / 投注接口已有各自的限流或登录要求，健康检查供编排探活，都不重复计数。
 *
 * 内存计数是单实例口径，只用于降载，不做配额保证。
 */

const EXEMPT_PREFIXES = ['/api/auth', '/api/bets']

/** 该方法 + 路径是否需要走只读兜底限流 */
export function shouldRateLimitRead(method, pathname) {
  if (method !== 'GET' && method !== 'HEAD') {
    return false
  }
  if (pathname === '/api/health') {
    return false
  }
  for (const prefix of EXEMPT_PREFIXES) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      return false
    }
  }
  return true
}
