/**
 * Day3 武器成长（维修站）静态配置：解锁价、扩槽价、升级价与每级属性。
 * 只改平台射速/回能/容量/弹匣/换弹/槽位，不增加任何伤害数值。
 * 所有数值是「试价」，集中在此处便于对照调参。
 */
import type {GunId, WeaponDef} from './weapons'
import {WEAPON_BY_ID} from './weapons'

export interface WeaponGrowth {
  /** 升级等级 0..3（0 为初始） */
  level: number
  /** 已扩槽次数 0..4（每把枪独立） */
  slotTier: number
}

/** 四把枪各自的成长进度，跨章和死亡重试保留。 */
export type GrowthMap = Record<GunId, WeaponGrowth>

export const MAX_WEAPON_LEVEL = 3
export const MAX_SLOT_TIER = 4

/** 解锁价（试价 3～5）：星火初始已拥有，不计费。 */
export const UNLOCK_COST: Record<GunId, number> = {spark: 0, spin: 3, dawn: 4, void: 5}

/** 第 1/2/3/4 次扩槽价（每次 +1 槽，共 4 次；每把枪独立）。 */
export const SLOT_EXPAND_COSTS: readonly number[] = [2, 3, 5, 8]

/** 第 1/2/3 级升级价（每把枪独立三级）。 */
export const UPGRADE_COSTS: readonly number[] = [2, 4, 6]

export interface GrowthStats {
  intervalMs: readonly number[]
  regen: readonly number[]
  capacity: readonly number[]
  magSize: readonly number[]
  reloadMs: readonly number[]
}

/** 0～3 级属性表（未升级列 = 原平台数值）。 */
export const GROWTH_STATS: Record<GunId, GrowthStats> = {
  spark: {
    intervalMs: [130, 120, 110, 100], regen: [25, 28, 31, 38],
    capacity: [100, 100, 100, 100], magSize: [0, 0, 0, 0], reloadMs: [0, 0, 0, 0],
  },
  dawn: {
    intervalMs: [165, 165, 165, 165], regen: [0, 0, 0, 0],
    capacity: [0, 0, 0, 0], magSize: [12, 14, 16, 20], reloadMs: [1400, 1300, 1200, 1000],
  },
  void: {
    intervalMs: [200, 200, 200, 200], regen: [12, 15, 18, 22],
    capacity: [100, 115, 130, 150], magSize: [0, 0, 0, 0], reloadMs: [0, 0, 0, 0],
  },
  spin: {
    intervalMs: [250, 250, 250, 250], regen: [8, 10, 12, 15],
    capacity: [160, 180, 210, 250], magSize: [0, 0, 0, 0], reloadMs: [0, 0, 0, 0],
  },
}

const GUNS: GunId[] = ['spark', 'dawn', 'void', 'spin']

export function defaultGrowth(): WeaponGrowth {
  return {level: 0, slotTier: 0}
}

export function emptyGrowth(): GrowthMap {
  return {spark: defaultGrowth(), dawn: defaultGrowth(), void: defaultGrowth(), spin: defaultGrowth()}
}

export function clampGrowth(g?: Partial<WeaponGrowth> | null): WeaponGrowth {
  const level = Math.max(0, Math.min(MAX_WEAPON_LEVEL, Math.floor(Number(g?.level ?? 0))))
  const slotTier = Math.max(0, Math.min(MAX_SLOT_TIER, Math.floor(Number(g?.slotTier ?? 0))))
  return {level, slotTier}
}

/** 该平台 0 级（未成长）槽位数：spark 4 / dawn 5 / void 5 / spin 6。 */
export function baseSlotCount(gunId: string): number {
  return WEAPON_BY_ID[gunId]?.slotCount ?? 4
}

/** 该平台扩满后的最大槽位数（+4）：8 / 9 / 9 / 10。 */
export function maxSlotCount(gunId: string): number {
  return baseSlotCount(gunId) + MAX_SLOT_TIER
}

/** 成长后的槽位数（base + slotTier）。 */
export function weaponSlotCount(gunId: string, growth?: Partial<WeaponGrowth> | null): number {
  return baseSlotCount(gunId) + clampGrowth(growth).slotTier
}

/** 成长后的平台定义（新对象，不改 WEAPON_BY_ID 原表）：属性按等级，槽位按扩槽次数。 */
export function effectiveWeapon(gunId: string, growth?: Partial<WeaponGrowth> | null): WeaponDef {
  const base = WEAPON_BY_ID[gunId] ?? WEAPON_BY_ID.spark
  const g = clampGrowth(growth)
  const s = GROWTH_STATS[base.id]
  return {
    ...base,
    intervalMs: s.intervalMs[g.level] ?? base.intervalMs,
    regen: s.regen[g.level] ?? base.regen,
    capacity: s.capacity[g.level] ?? base.capacity,
    magSize: s.magSize[g.level] ?? base.magSize,
    reloadMs: s.reloadMs[g.level] ?? base.reloadMs,
    slotCount: base.slotCount + g.slotTier,
  }
}

/** 下一次升级价（已满级返回 null）。 */
export function upgradeCost(growth?: Partial<WeaponGrowth> | null): number | null {
  const level = clampGrowth(growth).level
  return level >= MAX_WEAPON_LEVEL ? null : UPGRADE_COSTS[level]
}

/** 下一次扩槽价（已扩满返回 null）。 */
export function expandCost(growth?: Partial<WeaponGrowth> | null): number | null {
  const tier = clampGrowth(growth).slotTier
  return tier >= MAX_SLOT_TIER ? null : SLOT_EXPAND_COSTS[tier]
}

function fmtInterval(ms: number): string {
  return `${(ms / 1000).toFixed(ms % 100 === 0 && ms % 1000 !== 0 ? 2 : 3).replace(/0+$/, '').replace(/\.$/, '')} 秒`
}

/** 当前等级的可读属性（给维修站卡片 currentStatsText）。 */
export function weaponStatsText(gunId: string, growth?: Partial<WeaponGrowth> | null): string {
  const w = effectiveWeapon(gunId, growth)
  const parts: string[] = [`间隔 ${fmtInterval(w.intervalMs)}`]
  if (w.id === 'dawn') {
    parts.push(`弹匣 ${w.magSize} 发`, `换弹 ${(w.reloadMs / 1000).toFixed(1)} 秒`)
  } else if (w.id === 'void') {
    parts.push(`冷却上限 ${w.capacity}`, `散热 ${w.regen}/秒`)
  } else if (w.id === 'spin') {
    parts.push(`电量 ${w.capacity}`, `回充 ${w.regen}/秒`)
  } else {
    parts.push(`电量 ${w.capacity}`, `回充 ${w.regen}/秒`)
  }
  parts.push(`${w.slotCount} 槽`)
  return parts.join(' · ')
}

/** 下一级会变化哪些属性（已满级 undefined）。文本形如「间隔 130→120ms · 回充 25→28/s」。 */
export function nextWeaponStatsText(gunId: string, growth?: Partial<WeaponGrowth> | null): string | undefined {
  const g = clampGrowth(growth)
  if (g.level >= MAX_WEAPON_LEVEL) return undefined
  const base = WEAPON_BY_ID[gunId] ?? WEAPON_BY_ID.spark
  const s = GROWTH_STATS[base.id]
  const cur = effectiveWeapon(gunId, g)
  const parts: string[] = []
  if (s.intervalMs[g.level] !== s.intervalMs[g.level + 1]) parts.push(`间隔 ${s.intervalMs[g.level]}→${s.intervalMs[g.level + 1]}ms`)
  if (s.regen[g.level] !== s.regen[g.level + 1]) parts.push(`回能 ${s.regen[g.level]}→${s.regen[g.level + 1]}/s`)
  if (s.capacity[g.level] !== s.capacity[g.level + 1]) parts.push(`${base.id === 'void' ? '冷却上限' : '电量'} ${s.capacity[g.level]}→${s.capacity[g.level + 1]}`)
  if (s.magSize[g.level] !== s.magSize[g.level + 1]) parts.push(`弹匣 ${s.magSize[g.level]}→${s.magSize[g.level + 1]} 发`)
  if (s.reloadMs[g.level] !== s.reloadMs[g.level + 1]) parts.push(`换弹 ${s.reloadMs[g.level]}→${s.reloadMs[g.level + 1]}ms`)
  if (!parts.length) return undefined
  return parts.join(' · ')
}

/** 给界面/测试的只读快照。 */
export function growthView(gunId: GunId, growth?: Partial<WeaponGrowth> | null) {
  const g = clampGrowth(growth)
  const w = effectiveWeapon(gunId, g)
  return {
    gunId, level: g.level, maxLevel: MAX_WEAPON_LEVEL, slotTier: g.slotTier,
    slotCount: w.slotCount, maxSlots: maxSlotCount(gunId), intervalMs: w.intervalMs,
    capacity: w.capacity, magSize: w.magSize, reloadMs: w.reloadMs, regen: w.regen,
    currentStatsText: weaponStatsText(gunId, g), nextStatsText: nextWeaponStatsText(gunId, g),
    expandCost: expandCost(g), upgradeCost: upgradeCost(g),
  }
}

/** 给维修站卡片的当前/下一级文案（与 docs/Day3-接口.md 约定一致）。 */
export function weaponUpgradePreview(gunId: string, growth?: Partial<WeaponGrowth> | null): {currentStatsText: string; nextStatsText?: string} {
  return {currentStatsText: weaponStatsText(gunId, growth), nextStatsText: nextWeaponStatsText(gunId, growth)}
}

export {GUNS as GROWTH_GUNS}
