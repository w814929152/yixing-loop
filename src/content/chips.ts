import type {Chip, Slots} from '../contracts'

export type Rarity = 'common' | 'rare' | 'epic'
export type AttackKind = 'projectile' | 'beam' | 'disc' | 'arc' | 'field'

export interface AttackDef {
  kind: AttackKind
  damage: number
  speed: number
  radius: number
  lifeMs: number
  pierceBase: number
  pellets: number
  fan: number
  color: string
  beamWidth?: number
  beamLength?: number
  /** A01 火箭弹：原生爆炸（命中/撞墙/寿命结束引爆一次） */
  explodeRadius?: number
  explodeDamage?: number
  /** A02 连锁闪电：伤害序列与射程参数（无实体弹丸） */
  arc?: {damages: number[]; range: number; jumpRange: number; cone: number; jumps: number}
  /** A04 引力场：落点射程 / 半径 / 持续 / 伤害 tick / 牵引速度 */
  field?: {range: number; radius: number; durationMs: number; tickMs: number; ticks: number; pullSpeed: number}
}

export interface ChipDef extends Chip {
  desc: string
  short: string
  rarity: Rarity
  color: string
  order: number
  /** 攻击芯片（emit）：固有攻击参数；由平台决定射速与供能，芯片决定攻击类型 */
  attack?: AttackDef
}

/**
 * v1.7：武器 = 平台（提供射速/供能容量与恢复/槽位），攻击由槽中的攻击芯片定义。
 * 芯片分四类：攻击 / 修饰 / 触发 / 回路控制（回流、再次开火）。
 */
const defs: ChipDef[] = [
  // ── 攻击芯片 (emit) ─────────────────────────────────────────
  {
    id: 'pulse', name: '脉冲弹', kind: 'emit', color: '#67e8f9',
    short: '直线高速脉冲弹（飞行弹丸）', rarity: 'common', order: 1,
    desc: '直线高速脉冲弹（飞行弹丸）。可被追踪、穿透、三重等修饰，也可作为触发子段。',
    attack: {kind: 'projectile', damage: 11, speed: 560, radius: 4, lifeMs: 1100, pierceBase: 0, pellets: 1, fan: 0, color: '#67e8f9'},
  },
  {
    id: 'scatter', name: '散射弹', kind: 'emit', color: '#fb7185',
    short: '扇形多弹散射（飞行弹丸）', rarity: 'common', order: 2,
    desc: '扇形齐射 5 发弹丸（每发 55% 伤害）。放在触发后可从命中位置向目标方向展开散射。',
    attack: {kind: 'projectile', damage: 6, speed: 560, radius: 3.5, lifeMs: 850, pierceBase: 0, pellets: 5, fan: 0.38, color: '#fb7185'},
  },
  {
    id: 'laser', name: '贯穿激光', kind: 'emit', color: '#a5b4fc',
    short: '瞬时贯穿光束（光束）', rarity: 'rare', order: 3,
    desc: '瞬时贯穿光束，没有飞行弹丸；命中路径上的所有目标。追踪（需要飞行弹丸）对其无效，会灰显并注明原因。',
    attack: {kind: 'beam', damage: 34, speed: 0, radius: 0, lifeMs: 0, pierceBase: 99, pellets: 1, fan: 0, color: '#a5b4fc', beamWidth: 7, beamLength: 900},
  },
  {
    id: 'blade', name: '旋转飞刃', kind: 'emit', color: '#c4b5fd',
    short: '缓慢旋转飞刃（飞行弹丸 + 能量盘）', rarity: 'rare', order: 4,
    desc: '扇形放出缓慢旋转的能量飞刃，穿透并持续接触命中，可接「消散 → 回流」。',
    attack: {kind: 'disc', damage: 12, speed: 260, radius: 7, lifeMs: 1600, pierceBase: 3, pellets: 1, fan: 0, color: '#c4b5fd'},
  },

  // ── 发射修饰 (mod) ──────────────────────────────────────────
  {
    id: 'triple', name: '三重', kind: 'mod', count: 3, color: '#38bdf8',
    short: '右侧各段 ×3，双枚 ×9', rarity: 'rare', order: 5,
    desc: '右侧所有适配攻击各执行 3 份，跨触发生效。放在命中触发之后，枪口不变，命中处展开三路。',
  },
  {
    id: 'widen', name: '扩散', kind: 'mod', color: '#f472b6', requires: ['projectile'],
    short: '扇形更宽 · 额外 1 发（需要飞行弹丸）', rarity: 'common', order: 6,
    desc: '每枚多发一颗弹丸并扩大散射角。对激光无效。',
  },
  {
    id: 'focus', name: '聚束', kind: 'mod', color: '#93c5fd',
    short: '扇形收束 50% · 伤害 +10%', rarity: 'common', order: 7,
    desc: '每枚使扇形角度减半、基础伤害 +10%，三重各路间距缩至原来的 60%。',
  },
  {
    id: 'track', name: '追踪', kind: 'mod', color: '#fbbf24', requires: ['projectile'],
    short: '弹丸追踪最近目标', rarity: 'rare', order: 8,
    desc: '飞行弹追踪目标，每枚增加一份转向速度。对激光无效。',
  },
  {
    id: 'split', name: '裂变', kind: 'mod', color: '#34d399', requires: ['projectile'],
    short: '命中分裂 2 枚碎片', rarity: 'rare', order: 9,
    desc: '每枚使弹丸命中时多裂出两片，各造成 45% 伤害。碎片不再分裂或触发。',
  },
  {
    id: 'blast', name: '爆裂', kind: 'mod', color: '#fb923c', provides: ['explosion'],
    short: '命中追加爆炸（提供爆炸能力）', rarity: 'rare', order: 10,
    desc: '命中或消散时爆炸。每枚增加一份爆炸面积和 50% 攻击伤害，同一次爆炸只结算一次。',
  },
  {
    id: 'amp', name: '增幅', kind: 'mod', color: '#f87171', requires: ['explosion'],
    short: '爆炸范围与伤害 +50%', rarity: 'rare', order: 11,
    desc: '需要爆炸。每枚使爆炸半径和伤害各增加基础值的 50%。',
  },

  // ── 触发 (trigger) ───────────────────────────────────────────
  {
    id: 'hit', name: '命中触发', kind: 'trigger', trigger: 'hit', color: '#fbbf24',
    short: '命中时触发右侧子段', rarity: 'common', order: 12,
    desc: '绑定左侧上一段攻击：命中敌人/目标时，触发右侧「修饰 → 攻击/再次开火」子段。',
  },
  {
    id: 'expire', name: '消散', kind: 'trigger', trigger: 'expire', color: '#a78bfa',
    short: '消散/结束时触发右侧', rarity: 'common', order: 13,
    desc: '绑定左侧上一段攻击：弹丸消散、撞墙、爆炸或结束时，触发右侧紧邻的子段。',
  },
  {
    id: 'kill', name: '击杀触发', kind: 'trigger', trigger: 'kill', color: '#f87171',
    short: '击杀时触发右侧子段', rarity: 'rare', order: 14,
    desc: '绑定左侧上一段攻击：该段击杀敌人时，触发右侧紧邻的子段。',
  },

  // ── 回路控制 ─────────────────────────────────────────────────
  {
    id: 'refire', name: '再次开火', kind: 'emit', color: '#f472b6',
    short: '触发后沿用上一段攻击再执行', rarity: 'common', order: 15,
    desc: '只能放在触发之后：沿用上一段攻击芯片的定义再次执行（不强制切换攻击芯片）。不能作为链首。',
  },
  {
    id: 'loop', name: '回流', kind: 'loop', color: '#e879f9',
    short: '触发时回到本链首枚攻击', rarity: 'epic', order: 16,
    desc: '紧接触发芯片：触发时回到本链首枚攻击芯片（或指定更早的攻击段）重新施放。排入后续时间步，间隔 50ms，每次回流按当前供能递增消耗，继承根预算 256 事件。',
  },
  {
    id: 'returnWall', name: '撞墙折返', kind: 'trigger', trigger: 'wall', color: '#ffae62',
    short: '触墙后从墙边向来路发射下一段', rarity: 'rare', order: 17,
    desc: '弹丸或光束碰到实墙时，下一段沿入射方向反向发射。跨过深渊、打中敌人或自然消散不会触发。试试贯穿激光 → 撞墙折返 → 散射弹。',
  },

  // ── Day3 芯片扩充 · 攻击（4）────────────────────────────────
  {
    id: 'rocket', name: '火箭弹', kind: 'emit', color: '#fb923c',
    short: '慢弹，命中或终点爆炸', rarity: 'rare', order: 18,
    desc: '发射慢速火箭弹：直击 10 伤害；在实际命中、撞上实墙或自然寿命结束时引爆一次，基础范围伤害 20、半径 64px。原生爆炸可吃增幅，爆裂增强同一次爆炸而不会额外复制。',
    attack: {
      kind: 'projectile', damage: 10, speed: 340, radius: 5, lifeMs: 1100, pierceBase: 0, pellets: 1, fan: 0,
      color: '#fb923c', explodeRadius: 64, explodeDamage: 20,
    },
  },
  {
    id: 'arc', name: '连锁闪电', kind: 'emit', color: '#fde047',
    short: '电弧沿怪群逐个跳转', rarity: 'rare', order: 19,
    desc: '没有实体弹丸：首击瞄准锥内无遮挡的敌人（最长 420px），随后向 120px 内无遮挡且未命中的最近敌人跳转，最多跳 2 次。伤害 22 → 15 → 11；每次实际命中都是独立事件，不会跳回已命中目标。',
    attack: {
      kind: 'arc', damage: 22, speed: 0, radius: 0, lifeMs: 0, pierceBase: 0, pellets: 1, fan: 0, color: '#fde047',
      arc: {damages: [22, 15, 11], range: 420, jumpRange: 120, cone: 0.5, jumps: 2},
    },
  },
  {
    id: 'frost', name: '冰晶弹', kind: 'emit', color: '#7dd3fc',
    short: '命中短暂减速', rarity: 'common', order: 20,
    desc: '发射冰晶弹（9 伤害、速度 440、寿命 1.2 秒）。命中非 Boss 敌人时使其移动速度 -25%，持续 0.7 秒；同一敌人 2 秒内不会再次被施加，不冻结。与同类减速取高、不叠乘。',
    attack: {kind: 'projectile', damage: 9, speed: 440, radius: 4.5, lifeMs: 1200, pierceBase: 0, pellets: 1, fan: 0, color: '#7dd3fc'},
  },
  {
    id: 'gravityField', name: '引力场', kind: 'emit', color: '#a78bfa',
    short: '选点落场，持续牵引聚怪', rarity: 'rare', order: 21,
    desc: '沿瞄准方向在 260px 内最后合法落点生成引力场：半径 76px、持续 0.9 秒，每 300ms 伤害 6（共 3 次），只牵引非 Boss 敌人并遵守地形。本体不是飞行弹丸，也不原生爆炸。',
    attack: {
      kind: 'field', damage: 6, speed: 0, radius: 76, lifeMs: 900, pierceBase: 0, pellets: 1, fan: 0, color: '#a78bfa',
      field: {range: 260, radius: 76, durationMs: 900, tickMs: 300, ticks: 3, pullSpeed: 220},
    },
  },

  // ── Day3 芯片扩充 · 修饰（6）────────────────────────────────
  {
    id: 'reverse', name: '反向', kind: 'mod', color: '#f472b6',
    short: '朝反方向发射', rarity: 'common', order: 22,
    desc: '右侧所有可定向攻击旋转 180° 发射，不改变出生点；两枚反向相互抵消。连锁闪电与引力场也会按反向选择目标/落点。消耗倍率 ×1.0。',
  },
  {
    id: 'ring', name: '环形散射', kind: 'mod', color: '#38bdf8', requires: ['projectile'],
    short: '向四周发出一圈弹丸', rarity: 'rare', order: 23,
    desc: '右侧飞行弹丸攻击（含飞刃）每组改为从瞄准方向起等角发出至少 6 发（原弹数更多则保留），每发直接伤害 70%，消耗 ×2.5。重复不增加弹数；三重增加攻击组，扩散仍增加弹数，聚束不缩小 360° 但保留伤害加成。',
  },
  {
    id: 'pierce', name: '穿透', kind: 'mod', color: '#34d399', requires: ['projectile'],
    short: '额外穿过一个敌人', rarity: 'common', order: 24,
    desc: '右侧飞行弹丸每枚多穿过 1 个敌人，最多叠加 3 层（×1.35/枚）。不穿墙、不清空命中记录；贯穿激光、连锁闪电与引力场不适用。',
  },
  {
    id: 'bounce', name: '弹射', kind: 'mod', color: '#fbbf24', requires: ['projectile'],
    short: '碰实墙镜面反射', rarity: 'rare', order: 25,
    desc: '右侧飞行弹丸碰到实墙时镜面反射：每枚多 1 次反射机会，最多 2 层（×1.25/枚）。不重置寿命、伤害与命中记录，不复制弹丸；深渊不触发。',
  },
  {
    id: 'boomerang', name: '回旋', kind: 'mod', color: '#e879f9', requires: ['projectile'],
    short: '飞到中途后返回发射点', rarity: 'rare', order: 26,
    desc: '右侧飞行弹丸在寿命 50% 时仅一次回头，朝发射时固定起点转向，之后按原速度直飞；追踪不再覆盖返程方向。不增加寿命或弹体，不穿墙、不重置命中记录。重复只生效 1 层，×1.3。',
  },
  {
    id: 'knockback', name: '击退', kind: 'mod', color: '#fb7185', requires: ['direct'],
    short: '直接命中推开敌人', rarity: 'common', order: 27,
    desc: '右侧直接命中攻击（飞行弹丸、光束、电弧）每枚推开敌人 24px，最多 48px（×1.2/枚）。精英减半、Boss 不动；碰障碍停止，不击入深渊，不追加伤害或撞墙触发。引力场持续伤害不适用。',
  },

  // ── Day3 芯片扩充 · 条件触发（2）────────────────────────────
  {
    id: 'delay', name: '延时', kind: 'trigger', trigger: 'delay', color: '#fcd34d',
    short: '发射片刻后，在起点执行后段', rarity: 'rare', order: 28,
    desc: '绑定左侧上一段攻击：每个真实攻击组发出时登记一次 300ms 计时，到时在原攻击起点与当时方向执行右侧子段。父段提前消散或未命中仍会执行；不按弹丸或目标数量复制，暂停不流逝，切房/死亡取消。',
  },
  {
    id: 'periodic', name: '周期', kind: 'trigger', trigger: 'tick', requires: ['persistent'], color: '#22d3ee',
    short: '攻击存续期间，定期执行后段', rarity: 'rare', order: 29,
    desc: '绑定左侧持续型攻击（弹丸、飞刃、引力场）：每 300ms 至多 3 次，在仍存活的该组代表实体（第一枚有效弹体/场中心）处执行右侧子段。实体消失即取消，不换其它弹、不因每弹或每目标重复；瞬时激光与电弧无效。',
  },
]

export const CHIP_DEFS: Record<string, ChipDef> = Object.fromEntries(defs.map(d => [d.id, d]))
export const CHIP_IDS: string[] = defs.map(d => d.id)
/** Day3 扩充的 12 枚芯片 ID（按稀有度写入正式奖励池，见 REWARD_POOL）。 */
export const EXPANSION_CHIP_IDS: string[] = [
  'rocket', 'arc', 'frost', 'gravityField', 'reverse', 'ring', 'pierce', 'bounce', 'boomerang', 'knockback', 'delay', 'periodic',
]
/**
 * 历史「首章芯片池」（Day2 口径，16 枚）：仅保留给旧商店随机芯片分支与历史对照测试；
 * Day3 的正式奖励已统一走 REWARD_POOL（含扩充 12 枚），不再按此池分流。
 */
export const FIRST_CHAPTER_IDS = CHIP_IDS.filter(id => id !== 'returnWall' && !EXPANSION_CHIP_IDS.includes(id))
export const ALL_CHIPS: ChipDef[] = defs

/** 攻击芯片参数表（refire 复用上一段攻击，不在表内）。 */
export const ATTACK_DEFS: Record<string, AttackDef> = Object.fromEntries(
  defs.filter(d => d.attack).map(d => [d.id, d.attack!]),
)

export function chipDef(id: string): ChipDef {
  const d = CHIP_DEFS[id]
  if (!d) throw new Error(`unknown chip id: ${id}`)
  return d
}

/** 生成一份新的芯片对象（同一 id 可以有多份副本，分属背包/槽位）。 */
export function makeChip(id: string): Chip {
  const d = chipDef(id)
  const c: Chip = {id: d.id, name: d.name, kind: d.kind}
  if (d.trigger) c.trigger = d.trigger
  if (d.count !== undefined) c.count = d.count
  if (d.appliesTo) c.appliesTo = [...d.appliesTo]
  if (d.requires) c.requires = [...d.requires]
  if (d.provides) c.provides = [...d.provides]
  return c
}

/** 初始构筑：星火平台（4 槽）预装一枚可拆卸的「脉冲弹」。 */
export function starterSlots(slotCount = 4): Slots {
  return [makeChip('pulse'), ...new Array(Math.max(0, slotCount - 1)).fill(null)]
}

/** 最大平台槽位数（spin 6 槽）；UI / 背包校验上限。 */
export const SLOT_COUNT = 6

/**
 * 奖励三选一池（按稀有度加权：common 1.35 / rare 1.0 / epic 0.55）。
 * Day3：12 枚扩充芯片已按稀有度加入正式奖励池，正常流程（三章奖励三选一）均可获得；
 * 每房选项数、刷新次数与维修站成长决策均不变。
 */
export const LEGACY_REWARD_POOL: string[] = [
  'triple', 'triple', 'widen', 'widen', 'focus', 'focus', 'split', 'split', 'track', 'blast', 'blast', 'amp',
  'hit', 'hit', 'expire', 'expire', 'kill', 'refire', 'refire', 'loop', 'scatter', 'scatter', 'laser', 'laser', 'blade', 'pulse',
]
/** Day3 正式奖励池 = 历史冻结的 Day2 池 + 扩充 12 枚（按稀有度入池，权重沿用 RARITY_WEIGHT）。 */
export const REWARD_POOL: string[] = [
  ...LEGACY_REWARD_POOL,
  'frost', 'reverse', 'pierce', 'knockback',
  'rocket', 'arc', 'gravityField', 'ring', 'bounce', 'boomerang', 'delay', 'periodic',
]

export const CHIP_RARITY_COLOR: Record<Rarity, string> = {
  common: '#7dd3fc', rare: '#fbbf24', epic: '#e879f9',
}
