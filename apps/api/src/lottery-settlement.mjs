import { HttpError } from './lib.mjs'

/**
 * 彩票选号投注：号码校验、注数计算与开奖判定（纯函数，可单测）。
 *
 * 号码结构（`numbers` jsonb）：
 *   - 直选（排列3 / 排列5 / 七星彩）：`{ play: 'direct', main: [[1,2],[5],[4],[4],[8]], extra: [] }`
 *     每个位次一个数组；单式就是每个数组只有 1 个数字。
 *   - 排列3 组选3：`{ play: 'group3', main: [重号...], extra: [单号...] }`
 *   - 排列3 组选6：`{ play: 'group6', main: [号码...], extra: [] }`
 *   - 大乐透 / 双色球（普通）：`{ play: 'normal', main: [...], extra: [...] }`
 *   - 大乐透 / 双色球 / 快乐8（胆拖）：
 *       `{ play: 'normal'|'select', method: 'dantuo', main: [拖码...], extra: [拖码...],
 *          pick?: 选几, dan: { main: [胆码...], extra: [胆码...] } }`
 *     胆码每注都有，拖码补足单式个数；`main` / `extra` 分别是前区（红球）/ 后区（蓝球）的拖码。
 *   - 快乐8：`{ play: 'select', pick: 1–10, method: 'normal'|'dantuo', main: [...] }`
 *
 * 注数：
 *   - 直选：各位长度的乘积；
 *   - 组选3：重号个数 × 单号个数；组选6：C(号码个数, 3)；
 *   - 大乐透：C(前区个数, 5) × C(后区个数, 2)；双色球：C(红球个数, 6) × C(蓝球个数, 1)；
 *   - 胆拖：每个区 `C(拖码个数, 单式个数 − 胆码个数)`；
 *   - 快乐8：C(号码个数, 选几)，胆拖为 `C(拖码个数, 选几 − 胆码个数)`。
 *
 * 判定：
 *   - 排列3 直选 / 排列5 / 七星彩：按位比对，全中记奖；
 *   - 排列3 组选3：开奖号码恰有两位相同，且重号 / 单号都在所选池中；
 *   - 排列3 组选6：开奖号码三位各不相同，且都在所选号码中；
 *   - 大乐透 / 双色球：按官方奖级，用组合数算各奖级中奖注数（含复式与胆拖）；
 *   - 快乐8：选一~选十按各玩法奖级（含复式与胆拖）；
 *   - 浮动奖金不代算（payout 恒为 0），以官方公告为准。
 */

const KL8_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十']

const KL8_WINNING_HITS = {
  1: [1],
  2: [2],
  3: [3, 2],
  4: [4, 3, 2],
  5: [5, 4, 3],
  6: [6, 5, 4, 3],
  7: [7, 6, 5, 4, 0],
  8: [8, 7, 6, 5, 4, 0],
  9: [9, 8, 7, 6, 5, 4, 0],
  10: [10, 9, 8, 7, 6, 5, 0],
}

/** 每个玩法支持哪些投注方式 / 选几，前后端提示共用。 */
export const LOTTERY_GAMES = {
  pl3: {
    key: 'pl3',
    gameNo: '35',
    name: '排列3',
    positional: true,
    mainCount: 3,
    mainMax: 9,
    /** 前两位 0–9、第三位 0–9 */
    positionMax: [9, 9, 9],
    extraCount: 0,
    extraMax: 0,
    mainLabel: '号码',
    extraLabel: '',
    singleMain: 1,
    singleExtra: 0,
    plays: [
      { key: 'direct', label: '直选' },
      { key: 'group3', label: '组选3' },
      { key: 'group6', label: '组选6' },
    ],
    dantuo: false,
  },
  pl5: {
    key: 'pl5',
    gameNo: '350133',
    name: '排列5',
    positional: true,
    mainCount: 5,
    mainMax: 9,
    positionMax: [9, 9, 9, 9, 9],
    extraCount: 0,
    extraMax: 0,
    mainLabel: '号码',
    extraLabel: '',
    singleMain: 1,
    singleExtra: 0,
    plays: [{ key: 'direct', label: '直选' }],
    dantuo: false,
  },
  qxc: {
    key: 'qxc',
    gameNo: '04',
    name: '七星彩',
    positional: true,
    mainCount: 7,
    mainMax: 14,
    /** 前六位 0–9，第七位 0–14（体彩官方：末位 15 个号码） */
    positionMax: [9, 9, 9, 9, 9, 9, 14],
    extraCount: 0,
    extraMax: 0,
    mainLabel: '号码',
    extraLabel: '',
    singleMain: 1,
    singleExtra: 0,
    plays: [{ key: 'direct', label: '直选' }],
    dantuo: false,
  },
  dlt: {
    key: 'dlt',
    gameNo: '85',
    name: '超级大乐透',
    positional: false,
    mainCount: 5,
    mainMax: 35,
    extraCount: 2,
    extraMax: 12,
    mainLabel: '前区',
    extraLabel: '后区',
    drawMain: 5,
    drawExtra: 2,
    singleMain: 5,
    singleExtra: 2,
    plays: [{ key: 'normal', label: '普通' }],
    dantuo: true,
  },
  ssq: {
    key: 'ssq',
    gameNo: 'ssq',
    name: '双色球',
    positional: false,
    mainCount: 6,
    mainMax: 33,
    extraCount: 1,
    extraMax: 16,
    mainLabel: '红球',
    extraLabel: '蓝球',
    drawMain: 6,
    drawExtra: 1,
    singleMain: 6,
    singleExtra: 1,
    plays: [{ key: 'normal', label: '普通' }],
    dantuo: true,
  },
  kl8: {
    key: 'kl8',
    gameNo: 'kl8',
    name: '快乐8',
    positional: false,
    mainCount: 10,
    mainMax: 80,
    extraCount: 0,
    extraMax: 0,
    mainLabel: '号码',
    extraLabel: '',
    drawMain: 20,
    drawExtra: 0,
    singleMain: 10,
    singleExtra: 0,
    plays: [{ key: 'select', label: '选号' }],
    selectRange: { min: 1, max: 10, defaultPick: 10 },
    dantuo: true,
  },
}

/** 单张彩票的注数上限：1000 注 = 2000 元，避免误选几十万注。 */
export const MAX_LOTTERY_UNITS = 1000

const BY_GAME_NO = new Map(Object.values(LOTTERY_GAMES).map((game) => [game.gameNo, game]))

export function resolveLotteryGame(value) {
  const raw = String(value ?? '').trim()
  if (!raw) {
    return null
  }
  return LOTTERY_GAMES[raw.toLowerCase()] ?? BY_GAME_NO.get(raw) ?? null
}

/** 组合数 C(n, k)，n 不会很大（≤80），直接乘除即可。 */
export function combinationCount(n, k) {
  if (!Number.isInteger(n) || !Number.isInteger(k) || k < 0 || n < k) {
    return 0
  }
  let result = 1
  for (let index = 1; index <= k; index += 1) {
    result = (result * (n - k + index)) / index
  }
  return Math.round(result)
}

function toIntegerArray(value) {
  if (!Array.isArray(value)) {
    return null
  }
  return value.map((item) => Number(item))
}

function isIntegerInRange(values, min, max) {
  return values.every((item) => Number.isInteger(item) && item >= min && item <= max)
}

function sortedUnique(values) {
  return Array.from(new Set(values)).sort((left, right) => left - right)
}

function readIntegerPool(value, min, max, label) {
  const list = toIntegerArray(value)
  if (!list) {
    throw new HttpError(400, `${label}格式不正确`)
  }
  if (!isIntegerInRange(list, min, max)) {
    throw new HttpError(400, `${label}号码必须是 ${min}–${max} 的整数`)
  }
  return list
}

function assertUnique(list, label) {
  if (new Set(list).size !== list.length) {
    throw new HttpError(400, `${label}号码不能重复`)
  }
}

function defaultPlayFor(game) {
  return game.plays[0].key
}

function playLabelFor(game, play, pick) {
  if (play === 'select') {
    const value = pick ?? game.selectRange?.defaultPick ?? 10
    return `选${KL8_DIGITS[value] ?? value}`
  }
  if (play === 'group3') {
    return '组选3'
  }
  if (play === 'group6') {
    return '组选6'
  }
  if (play === 'direct') {
    return '直选'
  }
  return game.plays.find((option) => option.key === play)?.label ?? '普通'
}

/**
 * 把号码里携带的玩法信息归一化成展示/结算用的描述。
 * 旧数据没有 play / method / pick 时按彩种默认值补齐。
 */
export function describeLotteryNumbers(gameKey, numbers) {
  const game = LOTTERY_GAMES[gameKey]
  if (!game) {
    return null
  }
  const rawPlay = typeof numbers?.play === 'string' ? numbers.play.toLowerCase() : ''
  const play = game.plays.some((option) => option.key === rawPlay) ? rawPlay : defaultPlayFor(game)
  const method = game.dantuo && numbers?.method === 'dantuo' ? 'dantuo' : 'normal'
  let pick = null
  if (game.key === 'kl8') {
    const range = game.selectRange
    const rawPick = Number(numbers?.pick ?? range.defaultPick)
    pick =
      Number.isInteger(rawPick) && rawPick >= range.min && rawPick <= range.max
        ? rawPick
        : range.defaultPick
  }
  return {
    play,
    method,
    pick,
    playLabel: playLabelFor(game, play, pick),
    methodLabel: method === 'dantuo' ? '胆拖' : '',
  }
}

function normalizePositionalDirect(game, raw) {
  const groups = Array.isArray(raw?.main) ? raw.main : null
  if (!groups || groups.length !== game.mainCount || !groups.every((group) => Array.isArray(group))) {
    throw new HttpError(400, `${game.name}需要按 ${game.mainCount} 个位次选号`)
  }

  const main = groups.map((group, index) => {
    const digits = toIntegerArray(group)
    const max = game.positionMax?.[index] ?? game.mainMax
    if (!digits || digits.length === 0) {
      throw new HttpError(400, `第 ${index + 1} 位至少要选 1 个数字`)
    }
    if (!isIntegerInRange(digits, 0, max)) {
      throw new HttpError(400, `第 ${index + 1} 位号码必须是 0–${max} 的整数`)
    }
    return sortedUnique(digits)
  })

  const units = main.reduce((product, digits) => product * digits.length, 1)
  return {
    numbers: { play: 'direct', method: 'normal', main, extra: [] },
    units,
  }
}

function normalizePl3Group3(raw) {
  const pair = readIntegerPool(raw?.main, 0, 9, '组选3 重号')
  const single = readIntegerPool(raw?.extra, 0, 9, '组选3 单号')
  if (pair.length === 0) {
    throw new HttpError(400, '组选3 至少要选 1 个重号')
  }
  if (single.length === 0) {
    throw new HttpError(400, '组选3 至少要选 1 个单号')
  }
  const pairSorted = sortedUnique(pair)
  const singleSorted = sortedUnique(single)
  if (pairSorted.some((digit) => singleSorted.includes(digit))) {
    throw new HttpError(400, '组选3 的重号和单号不能相同')
  }
  return {
    numbers: { play: 'group3', method: 'normal', main: pairSorted, extra: singleSorted },
    units: pairSorted.length * singleSorted.length,
  }
}

function normalizePl3Group6(raw) {
  const main = readIntegerPool(raw?.main, 0, 9, '组选6')
  assertUnique(main, '组选6')
  if (main.length < 3) {
    throw new HttpError(400, '组选6 至少选 3 个不同数字')
  }
  const sorted = sortedUnique(main)
  return {
    numbers: { play: 'group6', method: 'normal', main: sorted, extra: [] },
    units: combinationCount(sorted.length, 3),
  }
}

function normalizePool(game, raw) {
  const mainLabel = game.mainLabel ?? '主号码'
  const extraLabel = game.extraLabel ?? '特别号码'
  const main = toIntegerArray(raw?.main)
  if (!main) {
    throw new HttpError(400, `${game.name}号码格式不正确`)
  }

  if (main.length < game.mainCount || main.length > game.mainMax) {
    throw new HttpError(
      400,
      `${game.name}${mainLabel}至少选 ${game.mainCount} 个（最多 ${game.mainMax} 个）`,
    )
  }
  if (!isIntegerInRange(main, 1, game.mainMax)) {
    throw new HttpError(400, `${game.name}${mainLabel}号码必须是 1–${game.mainMax} 的整数`)
  }

  let extra = []
  if (game.extraCount > 0) {
    const rawExtra = toIntegerArray(raw?.extra)
    if (!rawExtra || rawExtra.length < game.extraCount || rawExtra.length > game.extraMax) {
      throw new HttpError(
        400,
        `${game.name}${extraLabel}至少选 ${game.extraCount} 个（最多 ${game.extraMax} 个）`,
      )
    }
    if (!isIntegerInRange(rawExtra, 1, game.extraMax)) {
      throw new HttpError(400, `${game.name}${extraLabel}号码必须是 1–${game.extraMax} 的整数`)
    }
    extra = rawExtra
  }

  assertUnique(main, `${game.name}${mainLabel}`)
  assertUnique(extra, `${game.name}${extraLabel}`)

  const sortedMain = sortedUnique(main)
  const sortedExtra = sortedUnique(extra)
  const mainUnits = combinationCount(sortedMain.length, game.mainCount)
  const extraUnits = game.extraCount > 0 ? combinationCount(sortedExtra.length, game.extraCount) : 1
  return {
    numbers: { play: 'normal', method: 'normal', main: sortedMain, extra: sortedExtra },
    units: mainUnits * extraUnits,
  }
}

function normalizeDantuoZone({ label, rawTuo, rawDan, max, need, allowMultiWithoutDan }) {
  const tuo = readIntegerPool(rawTuo ?? [], 1, max, label)
  const dan = readIntegerPool(rawDan ?? [], 1, max, `${label}胆码`)
  assertUnique(tuo, label)
  assertUnique(dan, `${label}胆码`)
  if (dan.some((value) => tuo.includes(value))) {
    throw new HttpError(400, `${label}胆码和拖码不能重复`)
  }
  if (dan.length >= need) {
    throw new HttpError(400, `${label}胆码最多 ${need - 1} 个`)
  }
  if (dan.length > 0) {
    if (tuo.length === 0) {
      throw new HttpError(400, `${label}至少选 1 个拖码`)
    }
    if (dan.length + tuo.length <= need) {
      throw new HttpError(400, `${label}胆码和拖码合计必须多于 ${need} 个`)
    }
  } else if (tuo.length === 0) {
    throw new HttpError(400, `${label}至少选 ${need} 个号码`)
  } else if (!allowMultiWithoutDan && tuo.length !== need) {
    throw new HttpError(400, `${label}没有胆码时必须正好选 ${need} 个号码`)
  } else if (allowMultiWithoutDan && tuo.length < need) {
    throw new HttpError(400, `${label}至少选 ${need} 个号码`)
  }
  return { tuo: sortedUnique(tuo), dan: sortedUnique(dan) }
}

function dantuoZoneUnits(need, danCount, tuoCount, allowMultiWithoutDan) {
  if (danCount > 0) {
    return combinationCount(tuoCount, need - danCount)
  }
  return allowMultiWithoutDan ? combinationCount(tuoCount, need) : tuoCount === need ? 1 : 0
}

function normalizeDantuo(game, raw) {
  const rawDanMain = Array.isArray(raw?.dan?.main) ? raw.dan.main : []
  const rawDanExtra = Array.isArray(raw?.dan?.extra) ? raw.dan.extra : []

  if (game.key === 'dlt') {
    if (rawDanMain.length + rawDanExtra.length === 0) {
      throw new HttpError(400, `${game.name}胆拖投注至少需要 1 个胆码`)
    }
    const front = normalizeDantuoZone({
      label: game.mainLabel,
      rawTuo: raw?.main,
      rawDan: rawDanMain,
      max: game.mainMax,
      need: game.mainCount,
      allowMultiWithoutDan: false,
    })
    const back = normalizeDantuoZone({
      label: game.extraLabel,
      rawTuo: raw?.extra,
      rawDan: rawDanExtra,
      max: game.extraMax,
      need: game.extraCount,
      allowMultiWithoutDan: false,
    })
    const units =
      dantuoZoneUnits(game.mainCount, front.dan.length, front.tuo.length, false) *
      dantuoZoneUnits(game.extraCount, back.dan.length, back.tuo.length, false)
    return {
      numbers: {
        play: 'normal',
        method: 'dantuo',
        main: front.tuo,
        extra: back.tuo,
        dan: { main: front.dan, extra: back.dan },
      },
      units,
    }
  }

  // 双色球：红球必须选胆码，蓝球不支持胆码（单式 1 个 / 复式 2+ 个都可以）
  if (rawDanExtra.length > 0) {
    throw new HttpError(400, '双色球蓝球不支持胆码')
  }
  if (rawDanMain.length === 0) {
    throw new HttpError(400, '双色球胆拖至少需要 1 个红球胆码')
  }
  const red = normalizeDantuoZone({
    label: game.mainLabel,
    rawTuo: raw?.main,
    rawDan: rawDanMain,
    max: game.mainMax,
    need: game.mainCount,
    allowMultiWithoutDan: false,
  })
  const blue = readIntegerPool(raw?.extra, 1, game.extraMax, game.extraLabel)
  assertUnique(blue, game.extraLabel)
  if (blue.length < game.extraCount) {
    throw new HttpError(400, `${game.name}${game.extraLabel}至少选 ${game.extraCount} 个`)
  }
  const units = combinationCount(red.tuo.length, game.mainCount - red.dan.length) * blue.length
  return {
    numbers: {
      play: 'normal',
      method: 'dantuo',
      main: red.tuo,
      extra: sortedUnique(blue),
      dan: { main: red.dan, extra: [] },
    },
    units,
  }
}

function normalizeKl8(game, raw) {
  const range = game.selectRange
  const method = raw?.method === 'dantuo' ? 'dantuo' : 'normal'
  const pick = Number(raw?.pick ?? range.defaultPick)
  if (!Number.isInteger(pick) || pick < range.min || pick > range.max) {
    throw new HttpError(400, `快乐8 选号个数必须是 ${range.min}–${range.max} 的整数`)
  }

  if (method === 'dantuo') {
    if (pick < 2) {
      throw new HttpError(400, '快乐8 选一不支持胆拖')
    }
    const dan = readIntegerPool(raw?.dan?.main ?? [], 1, game.mainMax, '快乐8 胆码')
    const tuo = readIntegerPool(raw?.main, 1, game.mainMax, '快乐8 拖码')
    assertUnique(dan, '快乐8 胆码')
    assertUnique(tuo, '快乐8 拖码')
    if (dan.some((value) => tuo.includes(value))) {
      throw new HttpError(400, '快乐8 胆码和拖码不能重复')
    }
    if (dan.length === 0) {
      throw new HttpError(400, '快乐8 胆拖投注至少需要 1 个胆码')
    }
    if (dan.length >= pick) {
      throw new HttpError(400, `快乐8 选${KL8_DIGITS[pick]}胆码最多 ${pick - 1} 个`)
    }
    if (dan.length + tuo.length <= pick) {
      throw new HttpError(400, `快乐8 胆码和拖码合计必须多于 ${pick} 个`)
    }
    const units = combinationCount(tuo.length, pick - dan.length)
    return {
      numbers: {
        play: 'select',
        method: 'dantuo',
        pick,
        main: sortedUnique(tuo),
        extra: [],
        dan: { main: sortedUnique(dan), extra: [] },
      },
      units,
    }
  }

  const main = readIntegerPool(raw?.main, 1, game.mainMax, '快乐8 号码')
  assertUnique(main, '快乐8 号码')
  if (main.length < pick) {
    throw new HttpError(400, `快乐8 选${KL8_DIGITS[pick]}至少选 ${pick} 个号码（最多 ${game.mainMax} 个）`)
  }
  return {
    numbers: {
      play: 'select',
      method: 'normal',
      pick,
      main: sortedUnique(main),
      extra: [],
    },
    units: combinationCount(main.length, pick),
  }
}

/**
 * 校验并归一化号码。
 *
 * @returns {{ numbers: { play: string, method: 'normal'|'dantuo', pick?: number, main: number[]|number[][], extra: number[], dan?: { main: number[], extra: number[] } }, units: number, mode: 'single'|'multiple' }}
 */
export function normalizeLotteryNumbers(gameKey, raw) {
  const game = LOTTERY_GAMES[gameKey]
  if (!game) {
    throw new HttpError(400, `不支持的彩种：${gameKey}`)
  }

  const rawPlay = typeof raw?.play === 'string' && raw.play ? raw.play.toLowerCase() : ''
  const play = rawPlay || defaultPlayFor(game)
  if (!game.plays.some((option) => option.key === play)) {
    throw new HttpError(400, `${game.name}不支持玩法：${rawPlay}`)
  }
  if (raw?.method !== undefined && raw.method !== 'normal' && raw.method !== 'dantuo') {
    throw new HttpError(400, '不支持的投注方式')
  }
  const method = raw?.method === 'dantuo' ? 'dantuo' : 'normal'

  let result
  if (game.positional) {
    if (method !== 'normal') {
      throw new HttpError(400, `${game.name}不支持胆拖投注`)
    }
    if (play === 'direct') {
      result = normalizePositionalDirect(game, raw)
    } else if (play === 'group3') {
      result = normalizePl3Group3(raw)
    } else {
      result = normalizePl3Group6(raw)
    }
  } else if (game.key === 'kl8') {
    result = normalizeKl8(game, raw)
  } else if (method === 'dantuo') {
    result = normalizeDantuo(game, raw)
  } else {
    result = normalizePool(game, raw)
  }

  return {
    ...result,
    mode: result.units > 1 ? 'multiple' : 'single',
  }
}

/** 从已存的号码（不重新校验）估算注数，读单时判断单式/复式用。 */
export function computeLotteryUnits(gameKey, numbers) {
  const game = LOTTERY_GAMES[gameKey]
  const descriptor = describeLotteryNumbers(gameKey, numbers)
  if (!game || !descriptor) {
    return 0
  }
  const main = Array.isArray(numbers?.main) ? numbers.main : []
  const extra = Array.isArray(numbers?.extra) ? numbers.extra : []

  if (game.positional) {
    if (descriptor.play === 'group3') {
      return main.length * extra.length
    }
    if (descriptor.play === 'group6') {
      return combinationCount(main.length, 3)
    }
    if (main.length === 0) {
      return 0
    }
    if (Array.isArray(main[0])) {
      return main.reduce(
        (product, group) => product * (Array.isArray(group) ? group.length : 0),
        1,
      )
    }
    // 兼容迁移前的扁平直选数据
    return 1
  }

  const danMain = Array.isArray(numbers?.dan?.main) ? numbers.dan.main : []
  const danExtra = Array.isArray(numbers?.dan?.extra) ? numbers.dan.extra : []

  if (game.key === 'kl8') {
    const pick = descriptor.pick ?? game.selectRange.defaultPick
    if (descriptor.method === 'dantuo') {
      return combinationCount(main.length, pick - danMain.length)
    }
    return combinationCount(main.length, pick)
  }

  if (descriptor.method === 'dantuo') {
    const mainUnits = dantuoZoneUnits(
      game.mainCount,
      danMain.length,
      main.length,
      false,
    )
    const extraUnits =
      game.key === 'ssq'
        ? combinationCount(extra.length, game.extraCount)
        : dantuoZoneUnits(game.extraCount, danExtra.length, extra.length, false)
    return mainUnits * extraUnits
  }
  return (
    combinationCount(main.length, game.mainCount) *
    combinationCount(extra.length, game.extraCount)
  )
}

function pad2(value) {
  return String(value).padStart(2, '0')
}

/** 号码的紧凑文本：用于标题、复制与前端同款展示。 */
export function lotteryNumberText(gameKey, numbers) {
  const game = LOTTERY_GAMES[gameKey]
  const descriptor = describeLotteryNumbers(gameKey, numbers)
  if (!game || !descriptor) {
    return ''
  }
  const main = Array.isArray(numbers?.main) ? numbers.main : []
  const extra = Array.isArray(numbers?.extra) ? numbers.extra : []
  const danMain = Array.isArray(numbers?.dan?.main) ? numbers.dan.main : []
  const danExtra = Array.isArray(numbers?.dan?.extra) ? numbers.dan.extra : []

  if (game.positional) {
    if (descriptor.play === 'group3') {
      return `重号 ${main.join(',')} 单号 ${extra.join(',')}`
    }
    if (descriptor.play === 'group6') {
      return main.join(',')
    }
    return main
      .map((group) => (Array.isArray(group) ? group.join(',') : String(group)))
      .join(' | ')
  }

  const formPool = (label, values) => `${label} ${values.map(pad2).join(' ')}`
  const formZone = (label, dan, tuo) => {
    if (dan.length === 0) {
      return formPool(label, tuo)
    }
    return `${label}胆 ${dan.map(pad2).join(' ')} 拖 ${tuo.map(pad2).join(' ')}`
  }

  if (game.key === 'kl8') {
    if (descriptor.method === 'dantuo') {
      return `选${KL8_DIGITS[descriptor.pick]} 胆 ${danMain.map(pad2).join(' ')} 拖 ${main
        .map(pad2)
        .join(' ')}`
    }
    return `选${KL8_DIGITS[descriptor.pick]} ${main.map(pad2).join(' ')}`
  }

  if (descriptor.method === 'dantuo') {
    const front = formZone(game.mainLabel, danMain, main)
    const back =
      game.key === 'ssq'
        ? formPool(game.extraLabel, extra)
        : formZone(game.extraLabel, danExtra, extra)
    return `${front} + ${back}`
  }
  if (game.extraCount > 0) {
    return `${main.map(pad2).join(' ')} + ${extra.map(pad2).join(' ')}`
  }
  return main.map(pad2).join(' ')
}

const DLT_TIERS = [
  { tier: '一等奖', main: 5, extra: 2 },
  { tier: '二等奖', main: 5, extra: 1 },
  { tier: '三等奖', main: 5, extra: 0 },
  { tier: '四等奖', main: 4, extra: 2 },
  { tier: '五等奖', main: 4, extra: 1 },
  { tier: '六等奖', main: 3, extra: 2 },
  { tier: '七等奖', main: 4, extra: 0 },
  { tier: '八等奖', main: 3, extra: 1 },
  { tier: '八等奖', main: 2, extra: 2 },
  { tier: '九等奖', main: 3, extra: 0 },
  { tier: '九等奖', main: 2, extra: 1 },
  { tier: '九等奖', main: 1, extra: 2 },
  { tier: '九等奖', main: 0, extra: 2 },
]

const SSQ_TIERS = ['一等奖', '二等奖', '三等奖', '四等奖', '五等奖', '六等奖']

function ssqTier(red, blue) {
  if (red === 6 && blue === 1) return '一等奖'
  if (red === 6 && blue === 0) return '二等奖'
  if (red === 5 && blue === 1) return '三等奖'
  if ((red === 5 && blue === 0) || (red === 4 && blue === 1)) return '四等奖'
  if ((red === 4 && blue === 0) || (red === 3 && blue === 1)) return '五等奖'
  if ((red === 2 && blue === 1) || (red === 1 && blue === 1) || (red === 0 && blue === 1)) {
    return '六等奖'
  }
  return null
}

function emptyJudgement() {
  return {
    status: 'pending',
    tier: null,
    tiers: [],
    winningUnits: 0,
    hits: { main: 0, extra: 0 },
    matchedMain: [],
    matchedExtra: [],
    matchedDanMain: [],
    matchedDanExtra: [],
    draw: null,
  }
}

/** 兼容旧数据：位次型曾经存成扁平数字数组。 */
function positionalGroups(numbers) {
  const main = Array.isArray(numbers?.main) ? numbers.main : []
  return main.map((item) => (Array.isArray(item) ? item : [item]))
}

function judgePositional(game, numbers, drawMain) {
  const groups = positionalGroups(numbers)
  const matchedMain = groups.map((digits, index) => digits.includes(drawMain[index]))
  const hits = { main: matchedMain.filter(Boolean).length, extra: 0 }
  const won = hits.main === game.mainCount
  const tier = game.key === 'pl3' ? '直选' : '一等奖'
  return {
    status: won ? 'won' : 'lost',
    tier: won ? tier : null,
    tiers: won ? [{ tier, units: 1 }] : [],
    winningUnits: won ? 1 : 0,
    hits,
    matchedMain,
    matchedExtra: [],
    matchedDanMain: [],
    matchedDanExtra: [],
  }
}

function judgePl3Group3(numbers, drawMain) {
  const pair = Array.isArray(numbers?.main) ? numbers.main : []
  const single = Array.isArray(numbers?.extra) ? numbers.extra : []
  const counts = new Map()
  for (const digit of drawMain) {
    counts.set(digit, (counts.get(digit) ?? 0) + 1)
  }
  let repeated = null
  let singleDigit = null
  if (drawMain.length === 3 && counts.size === 2) {
    for (const [digit, count] of counts.entries()) {
      if (count === 2) repeated = digit
      else if (count === 1) singleDigit = digit
    }
  }
  const pairHit = repeated !== null && pair.includes(repeated)
  const singleHit = singleDigit !== null && single.includes(singleDigit)
  const won = pairHit && singleHit
  return {
    status: won ? 'won' : 'lost',
    tier: won ? '组选3' : null,
    tiers: won ? [{ tier: '组选3', units: 1 }] : [],
    winningUnits: won ? 1 : 0,
    hits: { main: pairHit ? 1 : 0, extra: singleHit ? 1 : 0 },
    matchedMain: pair.map((digit) => digit === repeated),
    matchedExtra: single.map((digit) => digit === singleDigit),
    matchedDanMain: [],
    matchedDanExtra: [],
  }
}

function judgePl3Group6(numbers, drawMain) {
  const picks = Array.isArray(numbers?.main) ? numbers.main : []
  const drawDistinct = new Set(drawMain)
  const drawIsGroup6 = drawMain.length === 3 && drawDistinct.size === 3
  const allPicked = drawIsGroup6 && drawMain.every((digit) => picks.includes(digit))
  const hits = Array.from(drawDistinct).filter((digit) => picks.includes(digit)).length
  return {
    status: allPicked ? 'won' : 'lost',
    tier: allPicked ? '组选6' : null,
    tiers: allPicked ? [{ tier: '组选6', units: 1 }] : [],
    winningUnits: allPicked ? 1 : 0,
    hits: { main: hits, extra: 0 },
    matchedMain: picks.map((digit) => drawMain.includes(digit)),
    matchedExtra: [],
    matchedDanMain: [],
    matchedDanExtra: [],
  }
}

function countHits(values, draw) {
  return values.filter((value) => draw.includes(value)).length
}

/**
 * 一个号码区在「每注固定胆码 + 从拖码里选」下的组合数：
 * 恰好命中 `hits` 个开奖号的注数。
 */
function zoneWays({ need, danCount, danHit, tuoCount, tuoHit, hits }) {
  const slotsFromTuo = need - danCount
  const hitFromTuo = hits - danHit
  return (
    combinationCount(tuoHit, hitFromTuo) *
    combinationCount(tuoCount - tuoHit, slotsFromTuo - hitFromTuo)
  )
}

function judgeDlt(game, numbers, drawMain, drawExtra) {
  const front = Array.isArray(numbers?.main) ? numbers.main : []
  const back = Array.isArray(numbers?.extra) ? numbers.extra : []
  const frontDan = Array.isArray(numbers?.dan?.main) ? numbers.dan.main : []
  const backDan = Array.isArray(numbers?.dan?.extra) ? numbers.dan.extra : []
  const frontHit = countHits(front, drawMain)
  const backHit = countHits(back, drawExtra)
  const frontDanHit = countHits(frontDan, drawMain)
  const backDanHit = countHits(backDan, drawExtra)

  const tiers = []
  let winningUnits = 0
  for (const tier of DLT_TIERS) {
    const frontWays = zoneWays({
      need: game.mainCount,
      danCount: frontDan.length,
      danHit: frontDanHit,
      tuoCount: front.length,
      tuoHit: frontHit,
      hits: tier.main,
    })
    const backWays = zoneWays({
      need: game.extraCount,
      danCount: backDan.length,
      danHit: backDanHit,
      tuoCount: back.length,
      tuoHit: backHit,
      hits: tier.extra,
    })
    const units = frontWays * backWays
    if (units > 0) {
      const existing = tiers.find((item) => item.tier === tier.tier)
      if (existing) {
        existing.units += units
      } else {
        tiers.push({ tier: tier.tier, units })
      }
      winningUnits += units
    }
  }

  return {
    status: winningUnits > 0 ? 'won' : 'lost',
    tier: tiers[0]?.tier ?? null,
    tiers,
    winningUnits,
    hits: { main: frontHit + frontDanHit, extra: backHit + backDanHit },
    matchedMain: front.map((value) => drawMain.includes(value)),
    matchedExtra: back.map((value) => drawExtra.includes(value)),
    matchedDanMain: frontDan.map((value) => drawMain.includes(value)),
    matchedDanExtra: backDan.map((value) => drawExtra.includes(value)),
  }
}

/**
 * 双色球：红球池覆盖 r 个开奖号、蓝球池覆盖 b 个（0/1）。
 * 恰好包含 k 个开奖红球的 6 码组合数 = C(r,k) × C(n-r,6-k)；
 * 胆码每注都带，用 zoneWays 统一复式 / 胆拖。
 */
function judgeSsq(game, numbers, drawMain, drawExtra) {
  const red = Array.isArray(numbers?.main) ? numbers.main : []
  const blue = Array.isArray(numbers?.extra) ? numbers.extra : []
  const redDan = Array.isArray(numbers?.dan?.main) ? numbers.dan.main : []
  const redHit = countHits(red, drawMain)
  const blueHit = countHits(blue, drawExtra)
  const redDanHit = countHits(redDan, drawMain)

  const tierUnits = new Map()
  for (let k = 0; k <= Math.min(6, redHit + redDanHit); k += 1) {
    const redWays = zoneWays({
      need: game.mainCount,
      danCount: redDan.length,
      danHit: redDanHit,
      tuoCount: red.length,
      tuoHit: redHit,
      hits: k,
    })
    if (redWays <= 0) {
      continue
    }
    for (const [blueMatch, blueWays] of [
      [1, combinationCount(blueHit, 1) * combinationCount(blue.length - blueHit, 0)],
      [0, combinationCount(blueHit, 0) * combinationCount(blue.length - blueHit, 1)],
    ]) {
      if (blueWays <= 0) {
        continue
      }
      const tier = ssqTier(k, blueMatch)
      if (!tier) {
        continue
      }
      tierUnits.set(tier, (tierUnits.get(tier) ?? 0) + redWays * blueWays)
    }
  }

  const tiers = SSQ_TIERS.filter((tier) => tierUnits.has(tier)).map((tier) => ({
    tier,
    units: tierUnits.get(tier),
  }))
  const winningUnits = tiers.reduce((sum, item) => sum + item.units, 0)

  return {
    status: winningUnits > 0 ? 'won' : 'lost',
    tier: tiers[0]?.tier ?? null,
    tiers,
    winningUnits,
    hits: { main: redHit + redDanHit, extra: blueHit },
    matchedMain: red.map((value) => drawMain.includes(value)),
    matchedExtra: blue.map((value) => drawExtra.includes(value)),
    matchedDanMain: redDan.map((value) => drawMain.includes(value)),
    matchedDanExtra: [],
  }
}

/** 快乐8：选一~选十，按各玩法奖级与复式 / 胆拖组合数汇总。 */
function judgeKl8(game, numbers, drawMain) {
  const descriptor = describeLotteryNumbers('kl8', numbers) ?? {
    pick: game.selectRange.defaultPick,
  }
  const pick = descriptor.pick ?? game.selectRange.defaultPick
  const picks = Array.isArray(numbers?.main) ? numbers.main : []
  const dan = Array.isArray(numbers?.dan?.main) ? numbers.dan.main : []
  const pickHit = countHits(picks, drawMain)
  const danHit = countHits(dan, drawMain)
  const allowed = KL8_WINNING_HITS[pick] ?? [pick]

  const tiers = []
  let winningUnits = 0
  for (const hitValue of allowed) {
    const units = zoneWays({
      need: pick,
      danCount: dan.length,
      danHit,
      tuoCount: picks.length,
      tuoHit: pickHit,
      hits: hitValue,
    })
    if (units > 0) {
      tiers.push({
        tier: `选${KL8_DIGITS[pick]}中${KL8_DIGITS[hitValue]}`,
        units,
      })
      winningUnits += units
    }
  }

  return {
    status: winningUnits > 0 ? 'won' : 'lost',
    tier: tiers[0]?.tier ?? null,
    tiers,
    winningUnits,
    hits: { main: pickHit + danHit, extra: 0 },
    matchedMain: picks.map((value) => drawMain.includes(value)),
    matchedExtra: [],
    matchedDanMain: dan.map((value) => drawMain.includes(value)),
    matchedDanExtra: [],
  }
}

/**
 * 判定一张彩票注单（单式 / 复式 / 胆拖同一套逻辑）。
 *
 * @returns {{ status: 'pending'|'won'|'lost', tier: string|null, tiers: Array<{tier:string,units:number}>, winningUnits: number, hits: {main:number,extra:number}, matchedMain: boolean[], matchedExtra: boolean[], matchedDanMain: boolean[], matchedDanExtra: boolean[], draw: null|{issue:string,drawDate:string,main:number[],extra:number[]} }}
 */
export function judgeLotteryBet(gameKey, numbers, draw) {
  const game = LOTTERY_GAMES[gameKey]
  const empty = emptyJudgement()
  if (!game || !draw) {
    return empty
  }

  const descriptor = describeLotteryNumbers(gameKey, numbers)
  const drawMain = (draw.main_numbers ?? []).map(Number)
  const drawExtra = (draw.extra_numbers ?? []).map(Number)
  let judged
  if (game.positional) {
    if (game.key === 'pl3' && descriptor?.play === 'group3') {
      judged = judgePl3Group3(numbers, drawMain)
    } else if (game.key === 'pl3' && descriptor?.play === 'group6') {
      judged = judgePl3Group6(numbers, drawMain)
    } else {
      judged = judgePositional(game, numbers, drawMain)
    }
  } else if (game.key === 'dlt') {
    judged = judgeDlt(game, numbers, drawMain, drawExtra)
  } else if (game.key === 'ssq') {
    judged = judgeSsq(game, numbers, drawMain, drawExtra)
  } else if (game.key === 'kl8') {
    judged = judgeKl8(game, numbers, drawMain)
  } else {
    judged = { ...empty, status: 'lost' }
  }

  return {
    ...judged,
    draw: {
      issue: draw.issue ?? '',
      drawDate: draw.draw_date ? String(draw.draw_date).slice(0, 10) : '',
      main: drawMain,
      extra: drawExtra,
    },
  }
}
