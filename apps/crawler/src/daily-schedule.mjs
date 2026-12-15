/**
 * 每日固定时刻调度（北京时间）。
 *
 * 竞彩 11:00 开盘，9:00 预热一轮能保证开盘时库里已经是当天赛程。
 * 中国不使用夏令时，按固定 +08:00 计算即可，不需要 tz 数据库。
 */

function beijingParts(now) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const pick = (type) => Number(parts.find((part) => part.type === type)?.value ?? 0)
  return { hour: pick('hour'), minute: pick('minute'), second: pick('second') }
}

/**
 * 距离下一个「北京时间 hour:minute」还有多少毫秒。
 * 今天已过则顺延到明天。
 */
export function msUntilNextDaily(hour, minute = 0, now = new Date()) {
  const clock = beijingParts(now)
  const nowSeconds = clock.hour * 3600 + clock.minute * 60 + clock.second
  const targetSeconds = hour * 3600 + minute * 60
  let delta = targetSeconds - nowSeconds
  if (delta <= 0) {
    delta += 86_400
  }
  return delta * 1_000
}

/**
 * 把「北京时间 hour:minute 往后推 addMinutes 分钟」归一化成另一个时刻。
 * 跨日自动回卷（23:50 + 25 → 00:15）。
 */
export function shiftClock(hour, minute, addMinutes) {
  const total = (((hour * 60 + minute + Math.round(addMinutes)) % 1440) + 1440) % 1440
  return { hour: Math.floor(total / 60), minute: total % 60 }
}

/**
 * 每日任务的时刻表：主时刻 + 可选的一次兜底重试时刻。
 * 开奖任务用它——21:45 抓不到新开奖时，22:10 再试一次，不用人工补。
 */
export function dailySlots(hour, minute, retryMinutes = 0) {
  const slots = [{ hour, minute }]
  if (retryMinutes > 0) {
    slots.push(shiftClock(hour, minute, retryMinutes))
  }
  return slots
}
