export interface EnemyDef {
  id: string
  name: string
  hp: number
  speed: number
  radius: number
  flying: boolean
  contactDamage: number
  contactCooldownMs: number
  fireIntervalMs?: number
  bulletSpeed?: number
  bulletDamage?: number
  keepRange?: number
  color: string
  /** 被击杀后掉落的能量碎片数 */
  drops: number
}

/**
 * 敌人定义。type 与世界层渲染器使用的类型名保持一致：
 * 第一章：spider（近战爬行）、spear（长矛守卫）、turret（浮游炮台）、boss_eye（幽瞳）。
 * crawler / spitter / warden 为测试与内部别名。
 */
export const ENEMY_DEFS: Record<string, EnemyDef> = {
  crawler: {
    id: 'crawler', name: '裂齿爬行者', hp: 26, speed: 88, radius: 10,
    flying: false, contactDamage: 8, contactCooldownMs: 800,
    color: '#f87171', drops: 1,
  },
  spider: {
    id: 'spider', name: '蚀甲蛛机', hp: 26, speed: 90, radius: 11,
    flying: false, contactDamage: 8, contactCooldownMs: 800,
    color: '#e0a548', drops: 1,
  },
  spear: {
    id: 'spear', name: '长矛守卫', hp: 38, speed: 102, radius: 12,
    flying: false, contactDamage: 11, contactCooldownMs: 900,
    color: '#d5b97d', drops: 1,
  },
  spitter: {
    id: 'spitter', name: '蚀光浮游炮', hp: 18, speed: 58, radius: 11,
    flying: true, contactDamage: 0, contactCooldownMs: 9999,
    fireIntervalMs: 1700, bulletSpeed: 215, bulletDamage: 7, keepRange: 190,
    color: '#fb923c', drops: 1,
  },
  turret: {
    id: 'turret', name: '哨戒炮台', hp: 22, speed: 46, radius: 12,
    flying: true, contactDamage: 0, contactCooldownMs: 9999,
    fireIntervalMs: 1600, bulletSpeed: 225, bulletDamage: 7, keepRange: 205,
    color: '#f0a63b', drops: 1,
  },
  prism: {
    id: 'prism', name: '棱晶哨兵', hp: 24, speed: 62, radius: 11,
    flying: true, contactDamage: 0, contactCooldownMs: 9999,
    fireIntervalMs: 1500, bulletSpeed: 230, bulletDamage: 9, keepRange: 200,
    color: '#58f2ff', drops: 1,
  },
  bomber: {
    id: 'bomber', name: '爆裂虫', hp: 20, speed: 105, radius: 11,
    flying: false, contactDamage: 14, contactCooldownMs: 900,
    color: '#ff4e5f', drops: 1,
  },
  mortar: {
    id: 'mortar', name: '迫击炮台', hp: 30, speed: 30, radius: 13,
    flying: true, contactDamage: 0, contactCooldownMs: 9999,
    fireIntervalMs: 2000, bulletSpeed: 200, bulletDamage: 10, keepRange: 220,
    color: '#ff6454', drops: 1,
  },
  shielder: {
    id: 'shielder', name: '持盾卫士', hp: 46, speed: 70, radius: 13,
    flying: false, contactDamage: 12, contactCooldownMs: 900,
    color: '#a5b4fc', drops: 1,
  },
  warden: {
    id: 'warden', name: '幽瞳', hp: 520, speed: 46, radius: 26,
    flying: true, contactDamage: 14, contactCooldownMs: 900,
    fireIntervalMs: 1500, bulletSpeed: 190, bulletDamage: 9, keepRange: 210,
    color: '#c084fc', drops: 0,
  },
  boss_eye: {
    id: 'boss_eye', name: '守门者·幽瞳', hp: 520, speed: 46, radius: 26,
    flying: true, contactDamage: 14, contactCooldownMs: 900,
    fireIntervalMs: 1500, bulletSpeed: 190, bulletDamage: 9, keepRange: 210,
    color: '#c084fc', drops: 0,
  },
  boss_forge: {
    id: 'boss_forge', name: '锻炉巨像', hp: 640, speed: 38, radius: 30,
    flying: true, contactDamage: 16, contactCooldownMs: 900,
    fireIntervalMs: 1500, bulletSpeed: 190, bulletDamage: 10, keepRange: 220,
    color: '#fb923c', drops: 0,
  },
  boss_corona: {
    id: 'boss_corona', name: '裂冠核心', hp: 700, speed: 42, radius: 28,
    flying: true, contactDamage: 16, contactCooldownMs: 900,
    fireIntervalMs: 1400, bulletSpeed: 200, bulletDamage: 10, keepRange: 215,
    color: '#fde047', drops: 0,
  },
}

export function isBossType(type: string): boolean {
  return type === 'warden' || type.startsWith('boss_')
}

/** 仅做少量兼容别名映射；世界层的 spider/spear/turret/boss_eye 等原样保留。 */
export function normalizeEnemyType(type: string): string {
  const t = String(type || '').toLowerCase()
  if (t === 'melee' || t === 'crawlerling' || t === 'crab') return 'crawler'
  if (t === 'drone' || t === 'shooter') return 'spitter'
  if (t === 'titan' || t === 'eye' || t === 'youtong' || t === 'boss') return 'warden'
  return t
}

export const TITAN_TYPE = 'warden'

/** 泰坦护盾：场上仍有存活供能节点（tag 含 node）时护盾存在。 */
export function isShielded(aliveNodes: number): boolean {
  return aliveNodes > 0
}
