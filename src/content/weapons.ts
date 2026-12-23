import {powerForPlatform, type PowerId} from '../contracts.ts'

export type GunId = 'spark' | 'dawn' | 'void' | 'spin'
export type {PowerId}

/**
 * v1.8：武器 = 平台。平台提供射速、固定供能方式、容量/恢复与槽位；
 * 供能由平台固定（spark→battery、dawn→magazine、void→heat、spin→battery），
 * 不再有独立供能选择/掉落/切换。攻击类型与消耗由槽中芯片经编译器决定（Graph.castCost）。
 */
export interface WeaponDef {
  id: GunId
  name: string
  tagline: string
  desc: string
  color: string
  order: number
  /** 两次主射的间隔（ms） */
  intervalMs: number
  /** 平台槽位数（spark 4 / dawn 5 / void 5 / spin 6）；换平台缩容时超出芯片退回背包 */
  slotCount: number
  /** 充能电池电量上限 / 散热核心冷却余量上限（弹匣平台不用） */
  capacity: number
  /** 电池每秒回充 / 散热每秒冷却（弹匣平台不用） */
  regen: number
  /** 弹匣平台容量与装填时间（其余平台不用） */
  magSize: number
  reloadMs: number
  /** 主射后坐力 */
  recoil: number
}

export interface PowerDef {
  id: PowerId
  name: string
  tagline: string
  desc: string
  color: string
  /** 回流第 n 轮消耗 = n × loopCostMul（电量 / 弹匣发数 / 散热热量） */
  loopCostMul: number
  order: number
}

export const WEAPONS: WeaponDef[] = [
  {
    id: 'spark', name: '星火速射炮', tagline: '4槽 · 充能电池 · 高射速（130ms）',
    desc: '高射速平台：4 个槽位，固定充能电池（容量 100、回充 25/s）；每次主射扣一次电量，射击时也持续回电。',
    color: '#67e8f9', order: 1, intervalMs: 130, slotCount: 4, capacity: 100, regen: 25, magSize: 0, reloadMs: 0, recoil: 0,
  },
  {
    id: 'dawn', name: '破晓霰弹枪', tagline: '5槽 · 弹匣 · 165ms',
    desc: '中速硬直平台：5 个槽位，固定弹匣（容量 12 发、装填 1.4s）；主射按 Graph.castCost（每 4 点消耗折 1 发，向上取整）扣弹，打空自动装填，R 可提前换弹。',
    color: '#fb7185', order: 2, intervalMs: 165, slotCount: 5, capacity: 0, regen: 0, magSize: 12, reloadMs: 1400, recoil: 90,
  },
  {
    id: 'void', name: '虚空轨道炮', tagline: '5槽 · 散热核心 · 200ms',
    desc: '重型平台：5 个槽位，固定散热核心（冷却余量 100、散热 12/s）；主射按 Graph.castCost 升温一次，停火散热，R 排热 +45，过热强制冷却到可开火余量。',
    color: '#a5b4fc', order: 3, intervalMs: 200, slotCount: 5, capacity: 100, regen: 12, magSize: 0, reloadMs: 0, recoil: 60,
  },
  {
    id: 'spin', name: '旋星发射器', tagline: '6槽 · 充能电池 · 慢速大容量（250ms）',
    desc: '大容量慢恢复平台：6 个槽位，固定充能电池（容量 160、回充 8/s）；射速较慢但电量更耐久，适合多段/回流构筑。',
    color: '#c4b5fd', order: 4, intervalMs: 250, slotCount: 6, capacity: 160, regen: 8, magSize: 0, reloadMs: 0, recoil: 30,
  },
]

export const WEAPON_BY_ID: Record<string, WeaponDef> = Object.fromEntries(WEAPONS.map(w => [w.id, w]))

export const POWERS: PowerDef[] = [
  {
    id: 'battery', name: '充能电池', tagline: '射击耗电 · 自动回充',
    desc: '固定供能：星火速射炮 / 旋星发射器。主射按 Graph.castCost 扣一次电量，停火自动回电；无需按 R。',
    color: '#22d3ee', loopCostMul: 2, order: 1,
  },
  {
    id: 'magazine', name: '弹匣', tagline: '按消耗扣弹 · 打空换弹',
    desc: '固定供能：破晓霰弹枪。主射按 Graph.castCost 扣弹；打空自动装填，R 可提前换弹，换弹期间可移动和冲刺。',
    color: '#fbbf24', loopCostMul: 1, order: 2,
  },
  {
    id: 'heat', name: '散热核心', tagline: '射击升温 · 过热冷却',
    desc: '固定供能：虚空轨道炮。主射按 Graph.castCost 升温，停火散热，R 主动排热 +45；过热强制冷却到可开火余量。',
    color: '#fb923c', loopCostMul: 3, order: 3,
  },
]

export const POWER_BY_ID: Record<string, PowerDef> = Object.fromEntries(POWERS.map(p => [p.id, p]))

/** 固定供能：由 contracts.powerForPlatform 唯一定义；这里仅作便捷再导出。 */
export function powerForGun(gun: GunId): PowerId {
  return powerForPlatform(gun)
}

/** v1.8：只有平台拥有/切换，不再有独立供能组件持有或选择。 */
export interface ForgeState {
  gunId: GunId
  ownedGuns: GunId[]
}

export function initialForge(): ForgeState {
  return {gunId: 'spark', ownedGuns: ['spark']}
}

export interface ForgeCombo {
  gun: GunId
  weapon: WeaponDef
  /** 该平台固定供能（powerForPlatform） */
  powerId: PowerId
  powerDef: PowerDef
  owned: boolean
  equipped: boolean
}

/** 当前已拥有平台列表（每个平台固定一种供能，供能不再单独合成/切换）。 */
export function availableCombos(state: ForgeState): ForgeCombo[] {
  const out: ForgeCombo[] = []
  for (const gun of state.ownedGuns) {
    const weapon = WEAPON_BY_ID[gun]
    if (!weapon) continue
    const powerId = powerForPlatform(gun)
    const powerDef = POWER_BY_ID[powerId]
    out.push({gun, weapon, powerId, powerDef, owned: true, equipped: state.gunId === gun})
  }
  return out
}

/** 合成/切换平台：只选平台；其供能由 powerForPlatform 固定。 */
export function forgeWeapon(state: ForgeState, gun: GunId): ForgeCombo {
  const weapon = WEAPON_BY_ID[gun]
  if (!weapon) throw new Error('缺少该平台碎片')
  if (!state.ownedGuns.includes(gun)) throw new Error('尚未拥有该平台')
  state.gunId = gun
  const powerId = powerForPlatform(gun)
  return {gun, weapon, powerId, powerDef: POWER_BY_ID[powerId], owned: true, equipped: true}
}
