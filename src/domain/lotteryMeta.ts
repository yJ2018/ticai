import { type LotteryGameKey, type LotteryMethod } from '../api/betApi'

/**
 * 彩票玩法元数据。
 *
 * 选号弹层（LotteryBetPanel）与历史页的「一键加注」共用同一份号码上限，
 * 免得两处各写一套、改了一边忘了另一边。
 */
export type LotteryPlayOption = {
  key: string
  label: string
  hint: string
}

export type LotterySelectRange = {
  min: number
  max: number
  defaultPick: number
}

export type LotteryGameMeta = {
  name: string
  /** 弹层内彩种切换用的短名 */
  shortName: string
  /** 位次型（排列3 / 排列5 / 七星彩）按位置直选；其余是号码池 */
  positional: boolean
  mainCount: number
  mainMax: number
  /** 位次型：每位最大号码（七星彩末位是 0–14） */
  positionMax: number[]
  extraCount: number
  extraMax: number
  /** 号码池彩种的区域名称（双色球：红球/蓝球；大乐透：前区/后区） */
  mainLabel: string
  extraLabel: string
  /** 单式注数：号码池超过这个个数就是复式 */
  singleMain: number
  singleExtra: number
  /** 该彩种可选玩法（排列3：直选 / 组选3 / 组选6；快乐8：选号 + pick） */
  plays: LotteryPlayOption[]
  /** 是否支持胆拖（大乐透 / 双色球 / 快乐8） */
  dantuo: boolean
  /** 快乐8：选一至选十 */
  selectRange?: LotterySelectRange
}

export const KL8_PICK_LABELS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']

export const LOTTERY_GAME_ORDER: LotteryGameKey[] = ['pl3', 'pl5', 'qxc', 'dlt', 'ssq', 'kl8']

export const LOTTERY_GAME_META: Record<LotteryGameKey, LotteryGameMeta> = {
  pl3: {
    name: '排列3',
    shortName: '排列3',
    positional: true,
    mainCount: 3,
    mainMax: 9,
    positionMax: [9, 9, 9],
    extraCount: 0,
    extraMax: 0,
    mainLabel: '号码',
    extraLabel: '',
    singleMain: 1,
    singleExtra: 0,
    plays: [
      {
        key: 'direct',
        label: '直选',
        hint: '3 位数字按位排列，顺序一致才中奖；每位可多选组成复式。',
      },
      {
        key: 'group3',
        label: '组选3',
        hint: '开奖号码中有两位相同：分别选重号与单号，顺序不限。',
      },
      {
        key: 'group6',
        label: '组选6',
        hint: '开奖号码三位各不相同：选 3 个以上不同数字，顺序不限。',
      },
    ],
    dantuo: false,
  },
  pl5: {
    name: '排列5',
    shortName: '排列5',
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
    plays: [
      {
        key: 'direct',
        label: '直选',
        hint: '5 位数字按位排列，每位可多选组成复式。',
      },
    ],
    dantuo: false,
  },
  qxc: {
    name: '七星彩',
    shortName: '七星彩',
    positional: true,
    mainCount: 7,
    mainMax: 14,
    positionMax: [9, 9, 9, 9, 9, 9, 14],
    extraCount: 0,
    extraMax: 0,
    mainLabel: '号码',
    extraLabel: '',
    singleMain: 1,
    singleExtra: 0,
    plays: [
      {
        key: 'direct',
        label: '直选',
        hint: '前六位 0–9、末位 0–14，按位选号；每位可多选组成复式。',
      },
    ],
    dantuo: false,
  },
  dlt: {
    name: '超级大乐透',
    shortName: '大乐透',
    positional: false,
    mainCount: 5,
    mainMax: 35,
    positionMax: [],
    extraCount: 2,
    extraMax: 12,
    mainLabel: '前区',
    extraLabel: '后区',
    singleMain: 5,
    singleExtra: 2,
    plays: [
      {
        key: 'normal',
        label: '普通',
        hint: '单式 / 复式：前区至少 5 个、后区至少 2 个。',
      },
    ],
    dantuo: true,
  },
  ssq: {
    name: '双色球',
    shortName: '双色球',
    positional: false,
    mainCount: 6,
    mainMax: 33,
    positionMax: [],
    extraCount: 1,
    extraMax: 16,
    mainLabel: '红球',
    extraLabel: '蓝球',
    singleMain: 6,
    singleExtra: 1,
    plays: [
      {
        key: 'normal',
        label: '普通',
        hint: '单式 / 复式：红球至少 6 个、蓝球至少 1 个。',
      },
    ],
    dantuo: true,
  },
  kl8: {
    name: '快乐8',
    shortName: '快乐8',
    positional: false,
    mainCount: 10,
    mainMax: 80,
    positionMax: [],
    extraCount: 0,
    extraMax: 0,
    mainLabel: '号码',
    extraLabel: '',
    singleMain: 10,
    singleExtra: 0,
    plays: [
      {
        key: 'select',
        label: '选号',
        hint: '选一至选十：每注从 1–80 中选对应个数的号码。',
      },
    ],
    dantuo: true,
    selectRange: { min: 1, max: 10, defaultPick: 10 },
  },
}

export function defaultLotteryPlay(game: LotteryGameKey) {
  return LOTTERY_GAME_META[game].plays[0].key
}

/** 按号码里携带的玩法 / 投注方式算出展示文案；旧数据按默认值补齐。 */
export function describeLotteryPlay(
  game: LotteryGameKey,
  numbers: { play?: string; method?: string; pick?: number } | null | undefined,
): { play: string; playLabel: string; method: LotteryMethod; methodLabel: string; pick: number | null } {
  const meta = LOTTERY_GAME_META[game]
  const rawPlay = typeof numbers?.play === 'string' ? numbers.play.toLowerCase() : ''
  const play = meta.plays.some((option) => option.key === rawPlay) ? rawPlay : meta.plays[0].key
  const method: LotteryMethod =
    meta.dantuo && numbers?.method === 'dantuo' ? 'dantuo' : 'normal'
  let playLabel = meta.plays.find((option) => option.key === play)?.label ?? '普通'
  let pick: number | null = null

  if (play === 'select' && meta.selectRange) {
    const rawPick = Number(numbers?.pick ?? meta.selectRange.defaultPick)
    pick =
      Number.isInteger(rawPick) &&
      rawPick >= meta.selectRange.min &&
      rawPick <= meta.selectRange.max
        ? rawPick
        : meta.selectRange.defaultPick
    playLabel = `选${KL8_PICK_LABELS[pick - 1] ?? pick}`
  } else if (play === 'group3') {
    playLabel = '组选3'
  } else if (play === 'group6') {
    playLabel = '组选6'
  } else if (play === 'direct') {
    playLabel = '直选'
  }

  return {
    play,
    playLabel,
    method,
    methodLabel: method === 'dantuo' ? '胆拖' : '',
    pick,
  }
}

/**
 * 把「组合参考」的拼接串拆回每位号码。
 *
 * 服务端的组合参考是 `各位号码依次拼接`：排列五 `"72097"`、七星彩 `"1234567"`；
 * 七星彩末位是 0–14，落到 10–14 时会多占一个字符（`"12345614"`）。
 * 所以前 n-1 位各取一个字符，剩下的全给末位，再按每位上限校验一遍。
 */
export function splitPositionalCombination(value: string, positionMax: number[]): number[] | null {
  const count = positionMax.length
  if (count === 0 || !/^\d+$/.test(value) || value.length < count) {
    return null
  }

  const digits: number[] = []
  for (let index = 0; index < count - 1; index += 1) {
    digits.push(Number(value[index]))
  }
  digits.push(Number(value.slice(count - 1)))

  const valid = digits.every(
    (digit, index) => Number.isInteger(digit) && digit >= 0 && digit <= positionMax[index],
  )
  return valid ? digits : null
}
