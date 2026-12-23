import type {ChipNode, CombatEvent, Room, Shot, TargetEntity, Trigger, Vec, WarningZone} from '../contracts'
import type {EnemyDef} from '../content/enemies'
import type {SpawnMode, EnemyHpTuning} from './waves'

/** 固定步长（毫秒） */
export const FIXED_DT = 1000 / 60
export const TILE = 32

export type SimMode = 'battle' | 'trial'

/** 玩家受伤来源：普通敌人/Boss（enemy）、敌人弹丸（bullet）、环境机关（hazard）、能源罐爆炸（barrel）。 */
export type PlayerDamageSource = 'enemy' | 'bullet' | 'hazard' | 'barrel'

export interface InputFrame {
  moveX: number
  moveY: number
  aimAngle: number
  fireHeld: boolean
  dash: boolean
  /** R：弹匣提前换弹 / 散热核心主动排热 */
  vent?: boolean
}

export interface PlayerState {
  x: number
  y: number
  radius: number
  angle: number
  hp: number
  maxHp: number
  energy: number
  maxEnergy: number
  /** 后坐力/击退速度（px/s），指数衰减 */
  kx: number
  ky: number
  invulnMs: number
  dashMs: number
  dashCdMs: number
  dashCdMaxMs: number
  dashDirX: number
  dashDirY: number
  lastWalkX: number
  lastWalkY: number
  hitFlashMs: number
  /** 蓄力武器：当前蓄力时间 */
  chargeMs: number
  charging: boolean
  fireCdMs: number
  alive: boolean
  /** v1.6 供能资源：energy 是统一资源槽（电池电量 / 弹匣余弹 / 散热冷却余量 100-热量） */
  reloading: boolean
  reloadMs: number
  reloadTotalMs: number
  overheated: boolean
  ventingMs: number
  coolDelayMs: number
  ventCdMs: number
}

export interface EnemyState {
  id: string
  type: string
  def: EnemyDef
  x: number
  y: number
  hp: number
  maxHp: number
  radius: number
  angle: number
  hitFlashMs: number
  dead: boolean
  fireCdMs: number
  contactCdMs: number
  /** 攻击前摇（ms），用于预警/蓄力表现 */
  windupMs: number
  /** 0.. 循环攻击索引 */
  patternIndex: number
  /** 普通怪/泰坦招式状态（src/ai/enemies.ts & src/ai/titan.ts；缺省=idle） */
  aiState?: 'idle' | 'windup' | 'dash' | 'fuse' | 'recover' | 'charge' | 'sweep' | 'spiral' | 'blink' | 'prism' | 'nova' | 'stun'
  /** 当前招式/收招剩余 ms */
  aiTimerMs?: number
  /** 下一次主动招式的冷却 ms */
  aiCooldownMs?: number
  /** 招式内部节拍计时 ms（连射、二段延迟等） */
  aiSubTimerMs?: number
  /** 招式内部步进计数 */
  aiStep?: number
  /** 招式基准朝向（rad） */
  aiBaseAngle?: number
  /** 招式旋转/横扫方向（+1 / -1） */
  aiSpinDir?: number
  /** 分裂核心等附属部件的协同攻击冷却 ms */
  coreAssistCdMs?: number
  /** 锁定突进/冲锋方向 */
  aiDirX?: number
  aiDirY?: number
  /** 行走摆动相位 */
  phase: number
  isBoss: boolean
  elite?: boolean
  spawnX: number
  spawnY: number
  /** 冷凝飞轮：移动减速剩余时间（ms）。只影响移动，不影响招式计时与子弹速度。 */
  slowMs?: number
  /** A03 冰晶弹：移动减速剩余时间（ms）；与冷凝飞轮同类取高、不叠乘。 */
  frostSlowMs?: number
  /** A03 冰晶弹：同一敌人 2 秒内不重复施加的冷却时间戳 */
  frostReadyAtMs?: number
}

export interface PendingSpawn {
  x: number
  y: number
  type: string
  hpMul: number
  wave: number
  seq: number
  elite: boolean
  delayMs: number
  ageMs: number
}

export interface TargetState {
  id: string
  tag: string
  x: number
  y: number
  hp: number
  maxHp: number
  radius: number
  hitFlashMs: number
  dead: boolean
  /** 节点/泰坦/试射靶 */
  kind: 'node' | 'titan' | 'dummy' | 'other'
  /** 试射靶被击破后的重生倒计时 */
  respawnMs: number
}

export interface ProjMods {
  widen: number
  split: number
  focus: number
  track: number
  blast: number
  amp: number
  reverse: number
  ring: number
  pierce: number
  bounce: number
  boomerang: number
  knockback: number
}

export interface ProjectileState {
  id: number
  shot: Shot
  kind: string
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  damage: number
  lifeMs: number
  ageMs: number
  pierceLeft: number
  hitIds: Set<string>
  color: string
  dead: boolean
  /** 裂变等派生弹：不再继承触发/分裂 */
  derived: boolean
  /** 本段攻击的来源：枪口主射 / 触发子段 / 回流重放（细化以 muzzle/trigger/loop 标记起点表现） */
  originType: 'muzzle' | 'trigger' | 'loop'
  mods: ProjMods
  /** 导弹/黑洞等的爆炸参数 */
  explodeRadius: number
  explodeDamage: number
  /** 黑洞：是否已锚定为力场 */
  anchored: boolean
  trail: {x: number; y: number}[]
  /** B04 弹射：剩余镜面反射次数 */
  bounceLeft: number
  /** B05 回旋：是否带回头效果 / 是否已进入返程 */
  boomerang: boolean
  returning: boolean
  /** 回旋固定返程点与原始速度 */
  originX: number
  originY: number
  baseSpeed: number
  /** B06 击退：本次直接命中推开的像素数（0=不推） */
  knockbackPx: number
}

/** A04 引力场：落点持续场（非飞行弹丸、不原生爆炸） */
export interface FieldState {
  id: number
  shot: Shot
  x: number
  y: number
  ageMs: number
  durationMs: number
  radius: number
  tickMs: number
  ticks: number
  ticksDone: number
  dead: boolean
  color: string
  tickDamage: number
  angle: number
  pullSpeed: number
  /** 每个目标只发一次 hit */
  hitIds: Set<string>
  explodeRadius: number
  explodeDamage: number
  sourceRootId: number
}

export interface WellState {
  id: number
  shot: Shot
  x: number
  y: number
  ageMs: number
  durationMs: number
  radius: number
  tickMs: number
  tickAccMs: number
  dead: boolean
  color: string
  tickDamage: number
  explodeRadius: number
  explodeDamage: number
  sourceRootId: number
}

export interface PendingExplosion {
  id: number
  x: number
  y: number
  radius: number
  damage: number
  delayMs: number
  ageMs: number
  source: string
  rootId: number
  color: string
  /** 引力残骸：引爆前内吸 */
  gravity: boolean
  sourceShot?: Shot
  angle: number
  done?: boolean
}

export interface EnemyBulletState {
  id: number
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  damage: number
  lifeMs: number
  ageMs: number
  color: string
  dead: boolean
  kind: string
}

export interface EnemyBeamState {
  id: number
  ownerId: string
  x: number
  y: number
  angle: number
  length: number
  width: number
  color: string
  warnMs: number
  warnTotalMs: number
  activeMs: number
  spinRate: number
  trackPlayer?: boolean
  trackStopMs?: number
  followOwner?: boolean
  hitWall?: boolean
  damage: number
}

export interface PickupState {
  id: number
  x: number
  y: number
  vx: number
  vy: number
  type: 'energy' | 'heal'
  value: number
  ageMs: number
  dead: boolean
}

export interface FxEvent {
  kind: string
  x: number
  y: number
  angle?: number
  color?: string
  damage?: number
  radius?: number
  rootId?: number
  chipId?: string
  count?: number
  text?: string
  enemyId?: string
  weaponId?: string
  blocked?: boolean
  targetId?: string
  points?: {x: number; y: number}[]
  /** 触发来源（hit/expire/tick/kill/wall/loop/delay）—— 供 FX/audio 提示触发位置与来源 */
  trigger?: 'hit' | 'expire' | 'tick' | 'kill' | 'wall' | 'loop' | 'delay'
  /** 攻击来源（枪口/触发/回流）—— 光束等瞬发表现用 */
  originType?: 'muzzle' | 'trigger' | 'loop'
}

export interface DamageResult {
  targetId: string
  hp: number
  killed: boolean
  blocked?: boolean
  kind: string
}

export interface SimInit {
  room: Room
  roomId: number
  mode: SimMode
  weaponId: string
  /** v1.6 供能组件：battery | magazine | heat（默认 battery） */
  powerId?: string
  slots: (import('../contracts').Chip | null)[]
  curios: string[]
  seed: number
  player?: Partial<PlayerState>
  /** 试射：不扣能量、不掉血、靶子自动回满 */
  practice?: boolean
  /** 本房波次数（默认 1；正式游戏由 wavesForRoom 给普通房 3–5 波，Boss/无敌人/试射 1 波） */
  waveTotal?: number
  /** 第 2..waveTotal 波的刷怪方式（默认全 standard） */
  waveModes?: SpawnMode[]
  /** Day3 成长：该平台升级等级 0..3（默认 0）。槽位数组由调用方按成长后的 slotCount 提供。 */
  weaponLevel?: number
  /** Day3 成长：该平台已扩槽次数 0..4（默认 0）。 */
  weaponSlotTier?: number
  /** 敌方生命曲线配置（默认 ENEMY_HP_TUNING 正式试值；传 LEGACY_ENEMY_HP_TUNING 可复现旧基线）。 */
  hpTuning?: EnemyHpTuning
}

export interface SimCounters {
  casts: number
  shots: number
  hits: number
  kills: number
  explosions: number
  overloads: number
  loops: number
  damageDealt: number
  damageTaken: number
  roomsCleared: number
  elapsedMs: number
}

export type {Room, WarningZone, Vec, Trigger, CombatEvent, ChipNode, TargetEntity, Shot}
