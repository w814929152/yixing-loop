import type {ChipHost, CombatEvent, Graph, Room, Shot, Slots, Trigger, Vec, WarningZone} from '../contracts'
import {powerForPlatform} from '../contracts'
import {compileLoadout, createChipRuntime} from '../core/chips'
import {chipDef} from '../content/chips'
import {POWER_BY_ID, POWERS, WEAPON_BY_ID, WEAPONS, type PowerDef, type PowerId, type WeaponDef} from '../content/weapons'
import {ATTACK_DEFS, type AttackDef} from '../content/chips'
import {ENEMY_DEFS, isBossType, normalizeEnemyType, type EnemyDef} from '../content/enemies'
import {
  ENTROPY_KILL_ENERGY, GRAVITY_PULL_DELAY_MS, GRAVITY_PULL_RADIUS, GRAVITY_PULL_SPEED,
  FROST_WHEEL_SLOW_MUL,
} from '../content/curios'
import {CurioRuntime, type DirectHit} from './curioRuntime'
import {FlowField} from '../ai/flowfield'
import {
  BOMBER_FUSE, SHIELDER_GUARD, updateBomber, updateCrawler, updateMortar, updatePrism, updateShielder, updateSpear,
  updateSpider, updateSpitter, updateTurret, type EnemyAiCtx,
} from '../ai/enemies'
import {updateCorona, updateForge, updateWarden} from '../ai/titan'
import {emitCombatEvent, registerCombatWorld, unregisterCombatWorld, type CombatWorld} from './events'
import type {
  DamageResult, EnemyBeamState, EnemyBulletState, EnemyState, FieldState, FxEvent, InputFrame, PendingExplosion, PendingSpawn, PickupState,
  PlayerDamageSource, PlayerState, ProjMods, ProjectileState, SimCounters, SimInit, TargetState, WellState,
} from './types'
import {FIXED_DT} from './types'
import {
  planAmbushSpawns, planReinforcementSpawns, SPAWN_MODE_LABELS, type SpawnMode,
  ENEMY_HP_TUNING, enemyHpMultiplier, bossFinalHp, type EnemyHpTuning,
} from './waves'
import {effectiveWeapon} from '../content/growth'
import {roomCamera} from './camera'
import {VIEWPORT_W, VIEWPORT_H} from '../world/templates'

export const DASH_SPEED = 640
export const DASH_MS = 180
export const DASH_CD_MS = 900
export const PLAYER_SPEED = 205
export const PLAYER_RADIUS = 9
/** A03 冰晶弹：非 Boss 减速 25% 持续 0.7s，同敌 2s 内不重施（与冷凝飞轮同类取高、不叠乘） */
const FROST_CHIP_SLOW_MUL = 0.75
const FROST_CHIP_SLOW_MS = 700
const FROST_CHIP_IMMUNITY_MS = 2000
/** T02 周期：每 300ms 至多 3 次 */
const PERIODIC_MS = 300
const PERIODIC_MAX = 3

type HazardSplatter = {count: number; speed: number; damage: number; color: string; radius?: number}
type HazardWarning = Omit<WarningZone, 'kind'> & {damage?: number; kind?: string; color?: string; splatter?: HazardSplatter}

let simSerial = 0

/**
 * 单房间战斗模拟（无 DOM 依赖，可在 Node 里跑测试）。
 * 负责：玩家移动/冲刺/开火、芯片执行器宿主、弹体、伤害结算、敌人 AI、泰坦、奇物、试射。
 */
export class CombatSim implements ChipHost, CombatWorld {
  readonly uid = ++simSerial
  readonly room: Room
  readonly roomId: number
  readonly mode: 'battle' | 'trial'
  readonly practice: boolean
  readonly seed: number

  weapon: WeaponDef
  powerId: PowerId
  power: PowerDef
  curios: Set<string>
  slots: Slots
  graph: Graph
  runtime: ReturnType<typeof createChipRuntime>

  player: PlayerState
  enemies: EnemyState[] = []
  targets: TargetState[] = []
  projectiles: ProjectileState[] = []
  wells: WellState[] = []
  /** A04 引力场：落点持续场（与 wells 分离，不原生爆炸） */
  fields: FieldState[] = []
  /** T02 周期：每个持续型攻击组一份代表实体与节拍（300ms / 至多 3 次） */
  private periodicGroups: {shot: Shot; rep: ProjectileState; nextAt: number; ticks: number}[] = []
  pendingExplosions: PendingExplosion[] = []
  enemyBullets: EnemyBulletState[] = []
  enemyBeams: EnemyBeamState[] = []
  pickups: PickupState[] = []
  warnings: HazardWarning[] = []
  fxEvents: FxEvent[] = []
  damageLog: {targetId: string; amount: number; source: string; step: number; blocked?: boolean; reduced?: boolean}[] = []
  /** 调试/测试：每次 host.spawn 的记录（含派生弹） */
  spawnLog: {kind: string; step: number; rootId: number; derived: boolean; origin: 'muzzle' | 'trigger' | 'loop'}[] = []

  counters: SimCounters = {
    casts: 0, shots: 0, hits: 0, kills: 0, explosions: 0, overloads: 0, loops: 0,
    damageDealt: 0, damageTaken: 0, roomsCleared: 0, elapsedMs: 0,
  }

  stepCount = 0
  timeMs = 0
  shieldActive = false
  overloadFlashMs = 0
  disposed = false
  lastCharge = 1
  wave = 1
  waveTotal = 1
  waveModes: SpawnMode[] = []
  /** Day3 敌方生命曲线配置（默认 ENEMY_HP_TUNING；基线对照传 LEGACY_ENEMY_HP_TUNING）。 */
  private hpTuning: EnemyHpTuning = ENEMY_HP_TUNING
  pendingSpawns: PendingSpawn[] = []
  lastSpawnMode: SpawnMode = 'standard'
  private waveTimerMs = 0
  private waveElapsedMs = 0
  private baseSpawns: {x: number; y: number; type: string}[] = []
  /** 重力装置等激活后产生的临时内吸区（v1.5 机关联动） */
  private pullZones: {x: number; y: number; radius: number; msLeft: number}[] = []
  private gravityDeviceAt = new Map<string, number>()
  /** Day3 奇物扩充运行时（每房间/试射独立） */
  private curioRt!: CurioRuntime
  /** C09 节拍飞轮：本次成功主射后的射击冷却倍率 */
  private lastShotCooldownMul = 1
  /** C09 节拍飞轮：虚空本次主动排热开始时是否存在真实供能缺口 */
  private heatVentFromDeficit = false

  flow: FlowField
  private serial = 0
  private rootCharge = new Map<number, number>()
  private currentCharge = 1
  private rngState: number
  private noticeCooldown = 0
  /** 瞬发光束的短暂可视化（供渲染层 view.beams 使用；originType 区分枪口/触发/回流来源） */
  beams: {from: Vec; to: Vec; color: string; width: number; bornMs: number; originType: 'muzzle' | 'trigger' | 'loop'}[] = []

  constructor(init: SimInit) {
    this.room = init.room
    this.roomId = init.roomId
    this.mode = init.mode
    this.practice = !!init.practice || init.mode === 'trial'
    this.seed = init.seed >>> 0
    this.rngState = (this.seed ^ 0x9e3779b9) >>> 0
    this.waveTotal = Math.max(1, Math.floor(init.waveTotal ?? 1))
    this.waveModes = (init.waveModes ?? []).slice()
    this.hpTuning = init.hpTuning ?? ENEMY_HP_TUNING
    this.baseSpawns = (init.room.enemies ?? []).map(e => ({x: e.x, y: e.y, type: e.type}))
    // Day3：平台属性按维修站成长等级；槽位数由调用方给足（slots.length）。
    this.weapon = effectiveWeapon(WEAPON_BY_ID[init.weaponId] ? init.weaponId : WEAPONS[0].id, {
      level: init.weaponLevel ?? 0, slotTier: init.weaponSlotTier ?? 0,
    })
    // v1.8 固定供能：供能只由平台决定（contracts.powerForPlatform），不再读取外部 powerId 选择
    this.powerId = powerForPlatform(this.weapon.id)
    this.power = POWER_BY_ID[this.powerId] ?? POWERS[0]
    this.curios = new Set(init.curios ?? [])
    this.slots = init.slots.slice()
    this.graph = compileLoadout(this.slots, this.weapon.id, this.powerId)
    this.runtime = createChipRuntime(this, init.roomId)
    registerCombatWorld(this.roomId, this)

    const sp = init.room.spawn ?? {x: 100, y: 100}
    this.player = {
      x: sp.x, y: sp.y, radius: PLAYER_RADIUS, angle: 0,
      hp: 100, maxHp: 100, energy: 100, maxEnergy: 100,
      kx: 0, ky: 0, invulnMs: 0, dashMs: 0, dashCdMs: 0, dashCdMaxMs: DASH_CD_MS,
      dashDirX: 1, dashDirY: 0, lastWalkX: sp.x, lastWalkY: sp.y, hitFlashMs: 0,
      chargeMs: 0, charging: false, fireCdMs: 0, alive: true,
      reloading: false, reloadMs: 0, reloadTotalMs: 0, overheated: false, ventingMs: 0, coolDelayMs: 0, ventCdMs: 0,
      ...(init.player ?? {}),
    }
    // 保险：外部传进来的 lastWalk 可能是 undefined
    if (!Number.isFinite(this.player.lastWalkX)) this.player.lastWalkX = this.player.x
    if (!Number.isFinite(this.player.lastWalkY)) this.player.lastWalkY = this.player.y
    // 供能资源槽：battery=电量 100；magazine=弹匣容量；heat=冷却余量（100-热量）
    if (this.powerId === 'magazine') {
      this.player.maxEnergy = this.weapon.magSize
      this.player.energy = Math.max(1, Math.min(this.player.energy || this.weapon.magSize, this.player.maxEnergy))
    } else {
      this.player.maxEnergy = this.weapon.capacity ?? 100
      this.player.energy = Math.max(0, Math.min(this.player.energy, this.player.maxEnergy))
      if (!Number.isFinite(this.player.energy)) this.player.energy = 100
    }

    this.buildEntities()
    const sim = this
    this.curioRt = new CurioRuntime({
      get timeMs() { return sim.timeMs },
      get curios() { return sim.curios },
      get player() { return sim.player },
      get enemies() { return sim.enemies },
      get targets() { return sim.targets },
      get practice() { return sim.practice },
      get mode() { return sim.mode },
      get isBossRoom() { return sim.isBossRoomScene() },
      pushFx: ev => sim.pushFx(ev),
      lineOfSight: (x1, y1, x2, y2) => sim.lineOfSight(x1, y1, x2, y2),
    })
    this.flow = new FlowField(this.room)
    this.flow.update(0, this.player.x, this.player.y, true)
    this.shieldActive = this.hasBossAlive() && this.hasAliveShieldTargets()
  }

  private rand(): number {
    let t = (this.rngState += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  private buildEntities(): void {
    const roomAny = this.room as Room & {isBossRoom?: boolean}
    let bossFromTarget: {x: number; y: number; hp: number; radius: number; id: string} | null = null
    const rawTargets = this.room.targets ?? []
    for (const t of rawTargets) {
      const tag = String(t.tag ?? '').toLowerCase()
      if (tag === 'titan' || tag === 'boss' || tag === 'warden' || tag === 'eye' || tag === 'titan_core') {
        bossFromTarget = {x: t.x, y: t.y, hp: t.hp, radius: t.radius || 26, id: t.id}
        continue
      }
      const kind: TargetState['kind'] = tag.includes('node') ? 'node'
        : (tag.includes('dummy') || tag.includes('trial') || tag.includes('target')) ? 'dummy'
          : 'other'
      this.targets.push({
        id: t.id, tag: t.tag, x: t.x, y: t.y, hp: t.hp, maxHp: t.hp,
        radius: t.radius || (kind === 'node' ? 14 : 12), hitFlashMs: 0, dead: false, kind, respawnMs: 0,
      })
    }
    let bossCount = 0
    for (let i = 0; i < (this.room.enemies ?? []).length; i++) {
      const raw = this.room.enemies[i]
      const type = normalizeEnemyType(raw.type)
      const def = ENEMY_DEFS[type] ?? ENEMY_DEFS.crawler
      const isBoss = isBossType(type)
      if (isBoss) bossCount++
      const elite = !isBoss && Boolean((raw as {elite?: boolean}).elite)
      // Day3：普通怪=基础生命×房间插值倍率（首波=房间倍率）×精英倍率；Boss 用独立最终生命，不叠乘。
      const hpMul = enemyHpMultiplier(this.room.chapter, this.room.index, 1, this.hpTuning)
      const bossHp = isBoss ? bossFinalHp(type, this.hpTuning) : undefined
      const hp = bossHp ?? Math.round(def.hp * hpMul * (elite ? this.hpTuning.eliteMul : 1))
      const radius = elite ? Math.round(def.radius * 1.2) : def.radius
      const pos = isBoss ? {x: raw.x, y: raw.y} : this.nudgeEnemyPos(raw.x, raw.y, radius, def.flying)
      this.enemies.push({
        id: `e${i}:${type}`, type, def, x: pos.x, y: pos.y,
        hp, maxHp: hp,
        radius, angle: 0, hitFlashMs: 0, dead: false,
        fireCdMs: elite && !def.fireIntervalMs ? 1800 : (def.fireIntervalMs ?? 1500) * 0.55,
        contactCdMs: 0, windupMs: 0,
        patternIndex: 0, phase: i * 1.7, isBoss, elite, spawnX: pos.x, spawnY: pos.y,
      })
    }
    if (bossFromTarget && bossCount === 0) {
      const def = ENEMY_DEFS.warden
      this.enemies.push({
        id: bossFromTarget.id || 'boss:warden', type: 'warden', def,
        x: bossFromTarget.x, y: bossFromTarget.y, hp: bossFromTarget.hp, maxHp: bossFromTarget.hp,
        radius: bossFromTarget.radius, angle: 0, hitFlashMs: 0, dead: false,
        fireCdMs: 900, contactCdMs: 0, windupMs: 0, patternIndex: 0, phase: 0, isBoss: true,
        spawnX: bossFromTarget.x, spawnY: bossFromTarget.y,
      })
      bossCount++
    }
    // 世界层标了 boss 房却没给 boss：兜底在中央附近放一只幽瞳原型
    if (roomAny.isBossRoom && bossCount === 0 && this.mode === 'battle') {
      const cols = this.room.grid[0]?.length ?? 30
      const rows = this.room.grid.length ?? 17
      let bx = (cols * 32) / 2
      let by = (rows * 32) / 2
      outer: for (let r = 0; r < 12; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
            const x = (cols * 32) / 2 + dx * 32
            const y = (rows * 32) / 2 + dy * 32
            if (this.room.canFly(x, y)) { bx = x; by = y; break outer }
          }
        }
      }
      const def = ENEMY_DEFS.warden
      this.enemies.push({
        id: 'boss:warden', type: 'warden', def, x: bx, y: by, hp: def.hp, maxHp: def.hp,
        radius: def.radius, angle: 0, hitFlashMs: 0, dead: false,
        fireCdMs: 1100, contactCdMs: 0, windupMs: 0, patternIndex: 0, phase: 0, isBoss: true,
        spawnX: bx, spawnY: by,
      })
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    unregisterCombatWorld(this.roomId, this)
    this.runtime.reset(this.roomId)
    this.projectiles.length = 0
    this.wells.length = 0
    this.fields.length = 0
    this.periodicGroups.length = 0
    this.pendingExplosions.length = 0
    this.enemyBullets.length = 0
    this.rootCharge.clear()
  }

  // ── 构筑 ─────────────────────────────────────────────────────
  setLoadout(slots: Slots): void {
    this.slots = slots.slice()
    this.graph = compileLoadout(this.slots, this.weapon.id, this.powerId)
  }

  private recompile(): void {
    this.graph = compileLoadout(this.slots, this.weapon.id, this.powerId)
  }

  /** 切换平台（换枪回满资源）。growth 为 Day3 成长等级/扩槽次数；缺省按 0 级。 */
  setWeapon(weaponId: string, growth?: {level?: number; slotTier?: number}): void {
    const w = WEAPON_BY_ID[weaponId]
    if (!w) return
    this.weapon = effectiveWeapon(w.id, {level: growth?.level ?? 0, slotTier: growth?.slotTier ?? 0})
    this.powerId = powerForPlatform(w.id)
    this.power = POWER_BY_ID[this.powerId] ?? POWERS[0]
    this.recompile()
    // 换平台后使用新平台的固定供能槽：容量由平台决定，资源回满并清掉换弹/过热状态
    const p = this.player
    p.maxEnergy = this.powerId === 'magazine' ? this.weapon.magSize : this.weapon.capacity
    p.energy = p.maxEnergy
    p.reloading = false
    p.reloadMs = 0
    p.reloadTotalMs = 0
    p.overheated = false
    p.coolDelayMs = 0
    p.ventingMs = 0
    // C09 节拍飞轮：换枪清除蓄势（不重置其它每房计次/冷却/已消费标记）
    this.curioRt.onWeaponSwitched()
  }

  /**
   * Day3 成长刷新：同一平台升级/扩槽后更新属性，不回满资源（不白送电量/弹匣/热量）。
   * 容量上限变大时保留当前资源值，只抬高 maxEnergy；弹匣换弹时长变化立即生效。
   */
  refreshWeaponGrowth(level: number, slotTier: number): void {
    const w = effectiveWeapon(this.weapon.id, {level, slotTier})
    this.weapon = w
    const cap = this.powerId === 'magazine' ? w.magSize : w.capacity
    this.player.maxEnergy = cap
    this.player.energy = Math.min(this.player.energy, cap)
    if (this.powerId === 'magazine' && this.player.reloading) {
      this.player.reloadTotalMs = w.reloadMs
    }
  }

  setCurios(curios: string[]): void {
    this.curios = new Set(curios)
  }

  /**
   * 下一枪的消耗（按槽轮换）：取 Graph.shotCosts 中运行时游标指向的独立攻击链费用，
   * 已由编译器换算到当前平台单位（电量 / 发数 / 热量），含该链所有有效段各一次。
   * 容量校验/显示峰值用 Graph.castCost；试射/实战/失败（不换链）都读同一游标。
   */
  castCost(): number {
    return this.graph.shotCosts[this.runtime.nextIndex(this.graph)] ?? 0
  }

  /** 散热核心解除强制冷却所需的冷却余量：至少 40，且要够下一枪（sim.castCost() 的当前链费用；不超过满容量，避免死锁）。 */
  private heatReleaseThreshold(): number {
    return Math.min(this.player.maxEnergy, Math.max(40, this.castCost()))
  }

  private canFire(): boolean {
    const p = this.player
    if (!p.alive) return false
    if (this.powerId === 'magazine' && p.reloading) return false
    if (this.powerId === 'heat' && p.overheated) return false
    return p.energy + 1e-9 >= this.castCost()
  }

  private startReload(): void {
    const p = this.player
    if (this.powerId !== 'magazine' || p.reloading) return
    p.reloading = true
    p.reloadMs = this.weapon.reloadMs
    p.reloadTotalMs = this.weapon.reloadMs
  }

  private handleVent(): void {
    const p = this.player
    if (p.ventCdMs > 0) return
    if (this.powerId === 'magazine') {
      if (!p.reloading && p.energy < p.maxEnergy) {
        this.startReload()
        p.ventCdMs = 250
        this.pushFx({kind: 'vent', x: p.x, y: p.y, color: '#ffd166'})
      }
    } else if (this.powerId === 'heat') {
      this.heatVentFromDeficit = p.energy < p.maxEnergy - 1e-9
      p.energy = Math.min(p.maxEnergy, p.energy + 45)
      p.coolDelayMs = 0
      p.ventingMs = 450
      p.ventCdMs = 800
      if (p.overheated && p.energy >= this.heatReleaseThreshold()) p.overheated = false
      this.pushFx({kind: 'vent', x: p.x, y: p.y, color: '#9eefff'})
    }
  }

  // ── ChipHost ─────────────────────────────────────────────────
  active(): number {
    let n = 0
    for (const p of this.projectiles) if (!p.dead) n++
    for (const w of this.wells) if (!w.dead) n++
    for (const f of this.fields) if (!f.dead) n++
    return n
  }

  /** ChipHost 可选：玩家死亡后延时/周期等计时任务与触发失效。 */
  alive(): boolean {
    return this.player.alive
  }

  /**
   * 当前镜头可见性：直接复用 Game/渲染共用的 `roomCamera(room,player)`（跟随玩家、限制在地图内、含上下 2px 裁切），
   * 视口尺寸引用 world/templates 导出的 VIEWPORT_W/H，不再自行计算镜头，避免与画面偏差。
   * 紧凑房（镜头不滚动）恒为 true，保证小房间逻辑/行为完全不变；跨屏房用于判断怪物是否在屏外（先靠近再开火）。
   */
  isOnScreen(x: number, y: number, margin = 0): boolean {
    const cam = roomCamera(this.room, this.player)
    if (!cam.scrolling) return true
    return x >= cam.x - margin && x <= cam.x + VIEWPORT_W + margin
      && y >= cam.y - margin && y <= cam.y + VIEWPORT_H + margin
  }

  spend(round: number): boolean {
    const p = this.player
    if (!p.alive) return false
    // 换弹 / 强制冷却状态：本次回流立即终止（不扣资源、不计轮数）
    if (this.powerId === 'magazine' && p.reloading) return false
    if (this.powerId === 'heat' && p.overheated) return false
    const cost = Math.max(1, Math.round(round * this.power.loopCostMul))
    // 资源不足（含弹匣剩余发数不够本轮 n 发）→ 不部分扣费，终止回流；试射与实战同一规则
    if (p.energy + 1e-9 < cost) return false
    p.energy -= cost
    if (this.powerId === 'heat') {
      p.coolDelayMs = 350
      if (p.energy <= 0) { p.energy = 0; p.overheated = true }
    } else if (this.powerId === 'magazine' && p.energy <= 0) {
      this.startReload()
    }
    this.counters.loops++
    this.pushFx({kind: 'loop', x: this.player.x, y: this.player.y, color: '#e879f9'})
    return true
  }

  overload(): void {
    this.counters.overloads++
    this.overloadFlashMs = 1500
    this.pushFx({kind: 'overload', x: this.player.x, y: this.player.y, text: '过载'})
  }

  /** 统一触发入口：只有该攻击段确实挂有对应触发边时才通知执行器，并发出「触发来源」FX 事件（Game 侧接 FX/音频）。 */
  private fireTrigger(shot: Shot, on: 'hit' | 'expire' | 'tick' | 'kill' | 'wall', pos: Vec, angle: number): void {
    if (this.disposed) return
    const edge = shot.node.next
    if (!edge || edge.on !== on) return
    this.pushFx({kind: 'trigger', x: pos.x, y: pos.y, trigger: on, chipId: shot.node.chip.id, color: '#fcd34d'})
    this.runtime.trigger(shot, on, pos, angle)
  }

  // ── 固有开火：每次 host.spawn = 一段武器攻击 ─────────────────
  spawn(shot: Shot): void {
    if (this.disposed) return
    const attackId = shot.node.chip.id
    const attack = ATTACK_DEFS[attackId]
    if (!attack) return // refire 节点已复制父攻击芯片；其它非攻击芯片不直接 spawn
    // 来源由执行器按实际发射路径赋值（cast=枪口 / 非回流触发=trigger / 回流重放=loop，含回流到中间段）
    const originType = shot.originType
    const mods: ProjMods = {
      widen: 0, split: 0, focus: 0, track: 0, blast: 0, amp: 0,
      reverse: 0, ring: 0, pierce: 0, bounce: 0, boomerang: 0, knockback: 0,
    }
    for (const {id} of shot.node.mods) {
      if (Object.hasOwn(mods, id)) mods[id as keyof ProjMods]++
    }
    const focusMul = 1 + 0.1 * mods.focus
    const baseDmg = attack.damage * focusMul
    const reversed = mods.reverse % 2 === 1
    const ring = mods.ring > 0
    // 环形散射：每发直接伤害 70%（爆炸等非直接伤害仍按基础伤害计算）
    const dmg = baseDmg * (ring ? 0.7 : 1)
    // 同一次爆炸累加面积和伤害，增幅按基础倍率相加。火箭弹原生爆炸与爆裂共用同一次爆炸。
    const amp = 1 + 0.5 * mods.amp
    let explodeRadius = 0
    let explodeDamage = 0
    if (attack.explodeRadius && attack.explodeRadius > 0) {
      explodeRadius = attack.explodeRadius * Math.sqrt(1 + mods.blast) * amp
      explodeDamage = ((attack.explodeDamage ?? 0) + baseDmg * 0.5 * mods.blast) * amp
    } else if (mods.blast > 0) {
      explodeRadius = 46 * Math.sqrt(mods.blast) * amp
      explodeDamage = baseDmg * 0.5 * mods.blast * amp
    }
    const tripleStep = 0.08 * (1 + 0.8 * mods.widen) * 0.6 ** mods.focus
    if (attack.kind === 'beam') {
      this.resolveBeam(shot, attack, dmg, tripleStep, explodeRadius, explodeDamage, reversed, mods)
      return
    }
    if (attack.kind === 'arc') {
      this.resolveArc(shot, attack, baseDmg, tripleStep, reversed, mods, explodeRadius, explodeDamage)
      return
    }
    if (attack.kind === 'field') {
      this.spawnField(shot, attack, baseDmg, tripleStep, reversed, mods, explodeRadius, explodeDamage)
      return
    }
    // 环形散射：先取「至少 6 发 / 既有弹数更多则保留」的环基，再叠加合法扩散弹数（扩散不得被 6 发下限吃掉）
    const patternCount = ring ? Math.max(6, attack.pellets) + mods.widen : attack.pellets + mods.widen
    const fan = ring ? Math.PI * 2 : (attack.pellets > 1 ? attack.fan * (1 + 0.7 * mods.widen) : 0.24 * mods.widen) * 0.5 ** mods.focus
    const tripleOffset = shot.count > 1 ? (shot.index - (shot.count - 1) / 2) * tripleStep : 0
    const baseAngle = shot.angle + (reversed ? Math.PI : 0)
    let firstProj: ProjectileState | undefined

    for (let pi = 0; pi < patternCount; pi++) {
      if (this.active() >= 2000) { this.runtime.stopAtCapacity(shot); return }
      // 环形散射：从瞄准方向起等角分布一圈（至少 6 发；既有弹数更多则保留）
      const fanOffset = ring
        ? (pi / patternCount) * Math.PI * 2
        : patternCount > 1 ? (pi / (patternCount - 1) - 0.5) * fan : 0
      const angle = baseAngle + tripleOffset + fanOffset
      const speed = attack.speed
      const radius = attack.radius
      const life = attack.lifeMs
      const pierceLeft = attack.pierceBase + mods.pierce
      const p: ProjectileState = {
        id: ++this.serial, shot, kind: attackId, x: shot.pos.x, y: shot.pos.y,
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        radius, damage: dmg, lifeMs: life, ageMs: 0, pierceLeft, hitIds: new Set(),
        color: attack.color, dead: false, derived: false, originType, mods,
        explodeRadius, explodeDamage, anchored: false, trail: [],
        bounceLeft: mods.bounce, boomerang: mods.boomerang > 0, returning: false,
        originX: shot.pos.x, originY: shot.pos.y, baseSpeed: speed,
        knockbackPx: Math.min(48, mods.knockback * 24),
      }
      this.projectiles.push(p)
      if (!firstProj) firstProj = p
      this.counters.shots++
      this.logSpawn(attackId, shot.rootId, false, originType)
    }
    // T02 周期：每组只登记一次，代表实体=第一枚有效生成弹体（不因每弹/每目标重复）
    if (firstProj && shot.node.next?.on === 'tick') {
      this.periodicGroups.push({shot, rep: firstProj, nextAt: this.timeMs + 300, ticks: 0})
    }
  }

  private logSpawn(kind: string, rootId: number, derived: boolean, origin: 'muzzle' | 'trigger' | 'loop'): void {
    this.spawnLog.push({kind, step: this.stepCount, rootId, derived, origin})
    if (this.spawnLog.length > 6000) this.spawnLog.splice(0, 2000)
  }

  // ── A02 连锁闪电：无实体弹丸，逐目标跳转 ──────────────────────
  private resolveArc(shot: Shot, attack: AttackDef, baseDmg: number, tripleStep: number, reversed: boolean, mods: ProjMods, explodeRadius = 0, explodeDamage = 0): void {
    const spec = attack.arc
    if (!spec) return
    const origin = {x: shot.pos.x, y: shot.pos.y}
    const ang0 = shot.angle + (reversed ? Math.PI : 0)
      + (shot.count > 1 ? (shot.index - (shot.count - 1) / 2) * tripleStep : 0)
    const scale = baseDmg / Math.max(1, attack.damage)
    const knockPx = Math.min(48, mods.knockback * 24)
    const attackId = shot.node.chip.id
    this.counters.shots++
    this.logSpawn(attackId, shot.rootId, false, shot.originType)
    type Cand = {id: string; x: number; y: number; radius: number; enemy?: EnemyState; target?: TargetState}
    const cands: Cand[] = []
    for (const e of this.enemies) if (!e.dead) cands.push({id: e.id, x: e.x, y: e.y, radius: e.radius, enemy: e})
    for (const t of this.targets) if (!t.dead) cands.push({id: t.id, x: t.x, y: t.y, radius: t.radius, target: t})
    // 首击：瞄准锥内、无遮挡、射程内最近的敌人；距离相同按 id 稳定排序
    const first: {c: Cand; d: number}[] = []
    for (const c of cands) {
      const dx = c.x - origin.x, dy = c.y - origin.y
      const d = Math.hypot(dx, dy)
      if (d > spec.range || d < 1e-6) continue
      let diff = Math.atan2(dy, dx) - ang0
      while (diff > Math.PI) diff -= Math.PI * 2
      while (diff < -Math.PI) diff += Math.PI * 2
      if (Math.abs(diff) > spec.cone) continue
      if (!this.lineOfSight(origin.x, origin.y, c.x, c.y)) continue
      first.push({c, d})
    }
    first.sort((a, b) => a.d - b.d || a.c.id.localeCompare(b.c.id))
    const hitSet = new Set<string>()
    const points: Vec[] = [origin]
    let current: Cand | undefined = first[0]?.c
    let lastPos: Vec = origin
    let lastAngle = ang0
    let idx = 0
    while (current && idx <= spec.jumps) {
      if (current.enemy?.dead || current.target?.dead) { current = undefined; break }
      // 每次跳跃（首击之后）都占用根预算并检查容量/过载
      if (idx > 0 && !this.runtime.reserveDerived(shot)) break
      const segAngle = Math.atan2(current.y - lastPos.y, current.x - lastPos.x)
      const dmg = (spec.damages[Math.min(idx, spec.damages.length - 1)] ?? attack.damage) * scale
      hitSet.add(current.id)
      let killed = false
      const direct: DirectHit = {shot, derived: false, via: 'arc'}
      if (current.enemy) {
        const e = current.enemy
        killed = this.applyDamageToEnemy(e, dmg, attackId, {x: e.x, y: e.y}, direct)
        if (!e.dead && knockPx > 0) this.knockbackEnemy(e, Math.cos(segAngle), Math.sin(segAngle), knockPx)
      } else if (current.target) {
        this.applyDamageToTarget(current.target, dmg, attackId, {x: current.x, y: current.y}, direct)
      }
      points.push({x: current.x, y: current.y})
      lastPos = {x: current.x, y: current.y}
      lastAngle = segAngle
      this.fireTrigger(shot, 'hit', {x: current.x, y: current.y}, segAngle)
      if (killed) this.fireTrigger(shot, 'kill', {x: current.x, y: current.y}, segAngle)
      idx++
      if (idx > spec.jumps) break
      // 下一跳：120px 内、无遮挡、未命中最近的敌人
      let next: Cand | undefined
      let nextD = Infinity
      for (const c of cands) {
        if (hitSet.has(c.id) || c.enemy?.dead || c.target?.dead) continue
        const d = Math.hypot(c.x - lastPos.x, c.y - lastPos.y)
        if (d > spec.jumpRange) continue
        if (!this.lineOfSight(lastPos.x, lastPos.y, c.x, c.y)) continue
        if (d < nextD - 1e-9 || (Math.abs(d - nextD) <= 1e-9 && (!next || c.id < next.id))) { next = c; nextD = d }
      }
      current = next
    }
    if (points.length > 1) {
      this.pushFx({kind: 'arc', x: origin.x, y: origin.y, points, color: attack.color, rootId: shot.rootId, chipId: attackId, angle: ang0})
      // 爆裂：同一次攻击组只在首个实际命中点爆炸一次
      if (explodeRadius > 0 && explodeDamage > 0) {
        const first = points[1]
        this.scheduleExplosion(first.x, first.y, explodeRadius, explodeDamage, 'blast', shot, ang0)
      }
    }
    this.fireTrigger(shot, 'expire', lastPos, lastAngle)
  }

  // ── A04 引力场：沿方向选最后合法落点，生成持续牵引场 ────────────
  private spawnField(shot: Shot, attack: AttackDef, baseDmg: number, tripleStep: number, reversed: boolean, mods: ProjMods, explodeRadius: number, explodeDamage: number): void {
    const spec = attack.field
    if (!spec) return
    const ox = shot.pos.x, oy = shot.pos.y
    const ang = shot.angle + (reversed ? Math.PI : 0)
      + (shot.count > 1 ? (shot.index - (shot.count - 1) / 2) * tripleStep : 0)
    const cos = Math.cos(ang), sin = Math.sin(ang)
    let dist = 0
    for (let d = 8; d <= spec.range; d += 8) {
      if (!this.room.canShoot(ox + cos * d, oy + sin * d)) break
      dist = d
    }
    const x = ox + cos * dist, y = oy + sin * dist
    const attackId = shot.node.chip.id
    this.fields.push({
      id: ++this.serial, shot, x, y, ageMs: 0, durationMs: spec.durationMs, radius: spec.radius,
      tickMs: spec.tickMs, ticks: spec.ticks, ticksDone: 0, dead: false, color: attack.color,
      tickDamage: baseDmg, angle: ang, pullSpeed: spec.pullSpeed, hitIds: new Set(),
      explodeRadius, explodeDamage, sourceRootId: shot.rootId,
    })
    this.counters.shots++
    this.logSpawn(attackId, shot.rootId, false, shot.originType)
    this.pushFx({kind: 'fieldOpen', x, y, radius: spec.radius, color: attack.color, rootId: shot.rootId, chipId: attackId})
  }

  // ── A04 引力场更新：伤害 tick 与周期触发共用 300ms 时钟，只发一次 ──
  private updateFields(dtMs: number): void {
    for (const f of this.fields) {
      if (f.dead) continue
      f.ageMs += dtMs
      // 持续牵引（只牵引非 Boss 敌人，遵守地形）
      this.pullEnemiesToward(f.x, f.y, f.radius, f.pullSpeed * dtMs / 1000, true)
      while (!f.dead && f.ticksDone < f.ticks && f.ageMs >= (f.ticksDone + 1) * f.tickMs) {
        f.ticksDone++
        let anyKill = false
        for (const e of [...this.enemies]) {
          if (e.dead) continue
          if (Math.hypot(e.x - f.x, e.y - f.y) > f.radius + e.radius) continue
          const firstHit = !f.hitIds.has(e.id)
          // 引力场持续伤害不属于「直接命中」：不参与蓄压/信标等奇物的直接命中加成
          const killed = this.applyDamageToEnemy(e, f.tickDamage, 'gravityField', {x: f.x, y: f.y})
          if (killed) anyKill = true
          if (firstHit) {
            f.hitIds.add(e.id)
            this.fireTrigger(f.shot, 'hit', {x: e.x, y: e.y}, f.angle)
          }
        }
        for (const t of [...this.targets]) {
          if (t.dead) continue
          if (Math.hypot(t.x - f.x, t.y - f.y) > f.radius + t.radius) continue
          const firstHit = !f.hitIds.has(t.id)
          this.applyDamageToTarget(t, f.tickDamage, 'gravityField', {x: f.x, y: f.y})
          if (firstHit) {
            f.hitIds.add(t.id)
            this.fireTrigger(f.shot, 'hit', {x: t.x, y: t.y}, f.angle)
          }
        }
        this.pushFx({kind: 'tick', x: f.x, y: f.y, radius: f.radius * 0.6, color: f.color, rootId: f.sourceRootId})
        this.fireTrigger(f.shot, 'tick', {x: f.x, y: f.y}, f.angle)
        if (anyKill) this.fireTrigger(f.shot, 'kill', {x: f.x, y: f.y}, f.angle)
      }
      if (!f.dead && f.ageMs >= f.durationMs) {
        f.dead = true
        if (f.explodeRadius > 0 && f.explodeDamage > 0) {
          this.scheduleExplosion(f.x, f.y, f.explodeRadius, f.explodeDamage, 'blast', f.shot, f.angle)
        }
        this.fireTrigger(f.shot, 'expire', {x: f.x, y: f.y}, f.angle)
      }
    }
  }

  // ── T02 周期：在仍存活的代表弹体处每 300ms 至多 3 次执行子段 ──
  private updatePeriodic(): void {
    if (!this.periodicGroups.length) return
    const remain: typeof this.periodicGroups = []
    for (const g of this.periodicGroups) {
      if (g.rep.dead || g.ticks >= PERIODIC_MAX) continue
      while (!g.rep.dead && g.ticks < PERIODIC_MAX && this.timeMs + 1e-7 >= g.nextAt) {
        g.ticks++
        g.nextAt += PERIODIC_MS
        const ang = Math.atan2(g.rep.vy, g.rep.vx)
        this.fireTrigger(g.shot, 'tick', {x: g.rep.x, y: g.rep.y}, ang)
      }
      if (!g.rep.dead && g.ticks < PERIODIC_MAX) remain.push(g)
    }
    this.periodicGroups = remain
  }

  // ── A03 冰晶弹：非 Boss 短暂减速；同敌 2 秒内不重施 ──────────
  private applyFrost(e: EnemyState): void {
    if (e.isBoss || e.dead) return
    if (this.timeMs < (e.frostReadyAtMs ?? 0)) return
    e.frostReadyAtMs = this.timeMs + FROST_CHIP_IMMUNITY_MS
    e.frostSlowMs = Math.max(e.frostSlowMs ?? 0, FROST_CHIP_SLOW_MS)
    this.pushFx({kind: 'slow', x: e.x, y: e.y, enemyId: e.id, color: '#7dd3fc', chipId: 'frost'})
  }

  // ── B06 击退：直接命中推开（精英减半、Boss 不动；碰障碍/深渊边停止）──
  private knockbackEnemy(e: EnemyState, ux: number, uy: number, px: number): void {
    if (e.isBoss || e.dead || px <= 0) return
    const len = Math.hypot(ux, uy)
    if (len < 1e-6) return
    const amount = e.elite ? px * 0.5 : px
    const flying = e.def.flying
    let moved = 0
    while (moved < amount - 1e-6) {
      const stepLen = Math.min(4, amount - moved)
      const nx = e.x + (ux / len) * stepLen
      const ny = e.y + (uy / len) * stepLen
      if (!this.enemyCanBeAt(nx, ny, e.radius, flying)) break
      e.x = nx
      e.y = ny
      moved += stepLen
    }
    if (moved > 0) this.pushFx({kind: 'knockback', x: e.x, y: e.y, enemyId: e.id, color: '#fb7185'})
  }

  // ── 贯穿激光：瞬发贯穿光束（无飞行弹丸） ─────────────────────
  private resolveBeam(shot: Shot, attack: AttackDef, dmg: number, tripleStep: number, explodeRadius: number, explodeDamage: number, reversed = false, mods?: ProjMods): void {
    const attackId = shot.node.chip.id
    const originType = shot.originType
    const fanOffset = shot.count > 1 ? (shot.index - (shot.count - 1) / 2) * tripleStep : 0
    const ang = shot.angle + (reversed ? Math.PI : 0) + fanOffset
    const cos = Math.cos(ang), sin = Math.sin(ang)
    const maxLen = attack.beamLength ?? 900
    let len = maxLen
    let hitWall = false
    for (let d = 8; d <= maxLen; d += 8) {
      if (!this.room.canShoot(shot.pos.x + cos * d, shot.pos.y + sin * d)) { len = Math.max(0, d - 8); hitWall = true; break }
    }
    const ox = shot.pos.x, oy = shot.pos.y
    const ex = ox + cos * len, ey = oy + sin * len
    const width = attack.beamWidth ?? 7
    const len2 = Math.max(1, len * len)
    const proj = (px: number, py: number) => {
      let t = ((px - ox) * (ex - ox) + (py - oy) * (ey - oy)) / len2
      t = Math.max(0, Math.min(1, t))
      const qx = ox + (ex - ox) * t, qy = oy + (ey - oy) * t
      return {t, x: qx, y: qy, d: Math.hypot(px - qx, py - qy)}
    }
    // 光束同步结算，先记录发射，避免触发子段排在母束之前。
    this.counters.shots++
    this.logSpawn(attackId, shot.rootId, false, originType)
    this.pushFx({kind: 'beam', x: ox, y: oy, points: [{x: ox, y: oy}, {x: ex, y: ey}], color: attack.color, rootId: shot.rootId, chipId: attackId, angle: ang, originType})
    this.beams.push({from: {x: ox, y: oy}, to: {x: ex, y: ey}, color: attack.color, width, bornMs: this.timeMs, originType})
    // C03 偏振棱镜：该根主射第一束直接贯穿激光（每根只判定一次）
    const prismEligible = this.curioRt.onBeamStart(shot)
    // 沿射线距离名次（保持既有伤害结算顺序不变，只把名次交给奇物判定）
    const rayRanks = new Map<EnemyState, number>()
    {
      const hits: {e: EnemyState; t: number}[] = []
      for (const e of this.enemies) {
        if (e.dead) continue
        const h = proj(e.x, e.y)
        if (h.d <= e.radius + width * 0.5) hits.push({e, t: h.t})
      }
      hits.sort((a, b) => a.t - b.t)
      hits.forEach((v, i) => rayRanks.set(v.e, i))
    }
    let firstHit: Vec | null = null
    const knockPx = Math.min(48, (mods?.knockback ?? 0) * 24)
    for (const e of [...this.enemies]) {
      if (e.dead) continue
      const h = proj(e.x, e.y)
      if (h.d <= e.radius + width * 0.5) {
        if (!firstHit) firstHit = {x: h.x, y: h.y}
        const killed = this.applyDamageToEnemy(e, dmg, attackId, {x: h.x, y: h.y},
          {shot, derived: false, via: 'beam', rayRank: rayRanks.get(e), prismEligible})
        if (!e.dead && knockPx > 0) this.knockbackEnemy(e, cos, sin, knockPx)
        this.fireTrigger(shot, 'hit', {x: e.x, y: e.y}, ang)
        if (killed) this.fireTrigger(shot, 'kill', {x: e.x, y: e.y}, ang)
      }
    }
    for (const t of [...this.targets]) {
      if (t.dead) continue
      const h = proj(t.x, t.y)
      if (h.d <= t.radius + width * 0.5) {
        if (!firstHit) firstHit = {x: h.x, y: h.y}
        this.applyDamageToTarget(t, dmg, attackId, {x: h.x, y: h.y},
          {shot, derived: false, via: 'beam', prismEligible})
        this.fireTrigger(shot, 'hit', {x: t.x, y: t.y}, ang)
      }
    }
    if (explodeRadius > 0) {
      const center = firstHit ?? {x: ex, y: ey}
      this.scheduleExplosion(center.x, center.y, explodeRadius, explodeDamage, 'blast', shot, ang)
    }
    if (hitWall) this.fireTrigger(shot, 'wall', {x: ex, y: ey}, ang + Math.PI)
    this.fireTrigger(shot, 'expire', {x: ex, y: ey}, ang)
  }

  // ── 开火（主射）：平台决定间隔与供能消耗，攻击由槽中攻击芯片决定 ──
  private fireShot(): boolean {
    if (!this.player.alive) return false
    if (this.graph.roots.length === 0) {
      if (this.noticeCooldown <= 0) {
        this.noticeCooldown = 600
        this.pushFx({kind: 'noattack', x: this.player.x, y: this.player.y, text: '请装入攻击芯片'})
      }
      this.player.fireCdMs = 200
      return false
    }
    const p = this.player
    const cost = this.castCost()
    const say = (text: string, cd = 400): false => {
      p.fireCdMs = cd
      if (this.noticeCooldown <= 0) {
        this.noticeCooldown = 500
        this.pushFx({kind: 'noenergy', x: p.x, y: p.y, text})
      }
      return false
    }
    // 资源不足 / 状态边界：本枪只扣当前（下一枪）攻击链的 shotCosts 费用；不足时按固定供能规则处理且不锁死，也不跳过当前链
    if (this.powerId === 'magazine') {
      if (p.reloading) return say('换弹中 · 可移动与冲刺', 120)
      if (p.energy + 1e-9 < cost) {
        if (cost <= p.maxEnergy + 1e-9) {
          // 剩余发数不够本枪：自动换弹一次，装填完成回满（容量≥消耗），不会反复装填
          this.startReload()
          return say(`弹匣不足（需 ${cost} 发）· 自动换弹`, 200)
        }
        // 单枪消耗超过满弹匣：无法开火，不触发/不反复装填
        return say(`本枪需 ${cost} 发，超过弹匣容量 ${p.maxEnergy} 发 · 无法开火`, 200)
      }
    } else if (this.powerId === 'heat') {
      if (p.overheated) return say('过热强制冷却中', 120)
      if (p.energy + 1e-9 < cost) {
        if (cost <= p.maxEnergy + 1e-9) {
          // 冷却余量不够下一枪：立即进入强制冷却，冷却到 releaseThreshold（≥40 且 ≥本枪消耗）自动恢复
          p.overheated = true
          p.coolDelayMs = 0
          return say(`热量不足（需 ${cost}）· 强制冷却`, 200)
        }
        // 单枪热量超过满容量：无法开火，不进入永远无法解除的过热
        return say(`本枪需 ${cost} 热量，超过散热容量 ${p.maxEnergy} · 无法开火`, 200)
      }
    } else {
      if (p.energy + 1e-9 < cost) {
        if (cost > p.maxEnergy + 1e-9) return say(`本枪需 ${cost} 电量，超过电池容量 ${p.maxEnergy} · 无法开火`, 200)
        return say('能量不足', 160)
      }
    }
    // 主射结算一次当前链的消耗（试射同样独立扣费与恢复，不无限供能；只有局内 run 资源不受影响）
    p.energy = Math.max(0, p.energy - cost)
    if (this.powerId === 'heat') {
      p.coolDelayMs = 350
      if (p.energy <= 1e-9) {
        p.energy = 0
        p.overheated = true
        this.pushFx({kind: 'overheat', x: p.x, y: p.y, color: '#ff6b6b'})
      }
    } else if (this.powerId === 'magazine' && p.energy <= 1e-9) {
      p.energy = 0
      this.startReload()
    }
    const ang = this.player.angle
    const mx = this.player.x + Math.cos(ang) * 16
    const my = this.player.y + Math.sin(ang) * 16
    const attackId = this.graph.roots[this.runtime.nextIndex(this.graph)].chip.id
    // 先结算奇物（蓄压/节拍）再 cast：贯穿激光会在 cast 内同步命中，必须在此之前点亮本次加成。
    // 蓄压资格绑定到本次主射即将建立的根 ID（peekNextRootId → cast 返回同一 ID），
    // 避免第一枪仍在飞时第二枪把它清掉，也避免旧根窃取新根资格。
    const expectedRootId = this.runtime.peekNextRootId()
    const curioShot = this.curioRt.onPrimaryShot(expectedRootId)
    const rootId = this.runtime.cast(this.graph, {x: mx, y: my}, ang)
    if (rootId !== expectedRootId) this.curioRt.rebindAccumulatorRoot(expectedRootId, rootId)
    this.lastShotCooldownMul = curioShot.cooldownMul
    this.counters.casts++
    this.player.kx -= Math.cos(ang) * this.weapon.recoil
    this.player.ky -= Math.sin(ang) * this.weapon.recoil

    const attackColor = (attackId && ATTACK_DEFS[attackId]?.color) || this.weapon.color
    this.pushFx({kind: 'muzzle', x: mx, y: my, angle: ang, color: attackColor, rootId, weaponId: this.weapon.id, chipId: attackId})
    return true
  }

  // ── 主更新 ───────────────────────────────────────────────────
  update(dtMs: number, input: InputFrame): void {
    if (this.disposed || dtMs <= 0) return
    this.timeMs += dtMs
    this.stepCount++
    this.counters.elapsedMs += dtMs
    this.curioRt.update(dtMs)
    if (this.overloadFlashMs > 0) this.overloadFlashMs = Math.max(0, this.overloadFlashMs - dtMs)
    if (this.noticeCooldown > 0) this.noticeCooldown = Math.max(0, this.noticeCooldown - dtMs)
    if (this.beams.length) this.beams = this.beams.filter(b => this.timeMs - b.bornMs < 130)

    this.runtime.step(dtMs)
    this.updatePlayer(dtMs, input)
    this.updateProjectiles(dtMs)
    this.updateFields(dtMs)
    this.updatePeriodic()
    this.updateWells(dtMs)
    this.updatePendingExplosions(dtMs)
    this.updatePendingSpawns(dtMs)
    // 重力装置：激活后短暂持续内吸普通敌人
    for (const z of this.pullZones) {
      z.msLeft -= dtMs
      this.pullEnemiesToward(z.x, z.y, z.radius, GRAVITY_PULL_SPEED * 0.8 * dtMs / 1000)
    }
    this.pullZones = this.pullZones.filter(z => z.msLeft > 0)
    this.updateEnemies(dtMs)
    this.updateEnemyBullets(dtMs)
    this.updateEnemyBeams(dtMs)
    this.updatePickups(dtMs)
    this.updateWarnings()
    this.updateTargets(dtMs)
    this.recalcShield()
    this.cleanup()

    // 增援波次：按下一波的刷怪方式触发（standard 保持 800ms 清波停顿，rush 可在残敌 ≤2 时提前压迫）
    if (this.mode === 'battle' && this.wave < this.waveTotal && this.pendingSpawns.length === 0) {
      this.waveElapsedMs += dtMs
      const mode = this.nextWaveMode()
      const aliveCount = this.enemies.filter(e => !e.dead).length
      const canRush = mode === 'rush' && aliveCount <= 2 && this.waveElapsedMs >= 1800
      const canSpawn = aliveCount === 0 || canRush
      if (canSpawn) {
        this.waveTimerMs += dtMs
        const delayMs = mode === 'standard' ? 800 : mode === 'rush' ? 400 : 450
        if (this.waveTimerMs >= delayMs) {
          this.waveTimerMs = 0
          this.wave++
          this.spawnReinforcements(mode)
        }
      } else {
        this.waveTimerMs = 0
      }
    } else {
      this.waveTimerMs = 0
    }

    if (this.practice) {
      this.player.hp = this.player.maxHp
      this.player.alive = true
    }
  }

  private playerCanBeAt(x: number, y: number, flying: boolean): boolean {
    const fn = flying ? this.room.canFly.bind(this.room) : this.room.canWalk.bind(this.room)
    if (!fn(x, y)) return false
    const r = this.player.radius * 0.7
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4
      if (!fn(x + Math.cos(a) * r, y + Math.sin(a) * r)) return false
    }
    return true
  }

  private movePlayer(dx: number, dy: number, flying: boolean): void {
    const p = this.player
    const nx = p.x + dx
    const ny = p.y + dy
    if (this.playerCanBeAt(nx, ny, flying)) { p.x = nx; p.y = ny; return }
    if (this.playerCanBeAt(nx, p.y, flying)) { p.x = nx; return }
    if (this.playerCanBeAt(p.x, ny, flying)) { p.y = ny; return }
  }

  private updatePlayer(dtMs: number, input: InputFrame): void {
    const p = this.player
    if (!p.alive) return
    if (p.invulnMs > 0) p.invulnMs = Math.max(0, p.invulnMs - dtMs)
    if (p.hitFlashMs > 0) p.hitFlashMs = Math.max(0, p.hitFlashMs - dtMs)
    if (p.dashCdMs > 0) p.dashCdMs = Math.max(0, p.dashCdMs - dtMs)
    if (p.fireCdMs > 0) p.fireCdMs = Math.max(0, p.fireCdMs - dtMs)
    if (p.ventCdMs > 0) p.ventCdMs = Math.max(0, p.ventCdMs - dtMs)

    const wasOverheated = p.overheated
    const prevVentingMs = p.ventingMs
    // 供能资源：电池回充 / 弹匣换弹 / 散热冷却（试射同样是独立扣费与恢复，不无限供能）
    if (this.powerId === 'battery') {
      p.energy = Math.min(p.maxEnergy, p.energy + this.weapon.regen * dtMs / 1000)
    } else if (this.powerId === 'magazine') {
      if (p.reloading) {
        p.reloadMs -= dtMs
        if (p.reloadMs <= 0) {
          const hadGap = p.energy < p.maxEnergy - 1e-9
          p.reloading = false; p.reloadMs = 0; p.energy = p.maxEnergy
          // C09 节拍飞轮：实际补弹装填完成（有真实供能缺口才点亮）
          if (hadGap) this.curioRt.onReloadComplete()
        }
      }
    } else if (this.powerId === 'heat') {
      if (p.ventingMs > 0) p.ventingMs = Math.max(0, p.ventingMs - dtMs)
      if (p.coolDelayMs > 0) p.coolDelayMs = Math.max(0, p.coolDelayMs - dtMs)
      else if (p.energy < p.maxEnergy) p.energy = Math.min(p.maxEnergy, p.energy + this.weapon.regen * dtMs / 1000)
      if (p.overheated && p.energy >= this.heatReleaseThreshold()) p.overheated = false
    }
    if (input.vent) this.handleVent()
    if (this.powerId === 'heat') {
      // C09 节拍飞轮：强制冷却恢复完成 / 主动排热完成（只在有真实供能缺口时）
      if (wasOverheated && !p.overheated) this.curioRt.onHeatRecoverComplete()
      if (prevVentingMs > 0 && p.ventingMs <= 0) {
        if (this.heatVentFromDeficit) this.curioRt.onHeatRecoverComplete()
        this.heatVentFromDeficit = false
      }
    }

    const rawLen = Math.hypot(input.moveX, input.moveY)
    const mx = rawLen > 0 ? input.moveX / rawLen : 0
    const my = rawLen > 0 ? input.moveY / rawLen : 0
    p.angle = input.aimAngle

    if (p.dashMs > 0) {
      p.dashMs -= dtMs
      this.movePlayer(p.dashDirX * DASH_SPEED * dtMs / 1000, p.dashDirY * DASH_SPEED * dtMs / 1000, true)
      if (p.dashMs <= 0) {
        p.dashMs = 0
        if (!this.room.canWalk(p.x, p.y)) { p.x = p.lastWalkX; p.y = p.lastWalkY }
        // C02 跃迁信标：成功冲刺结束时标记近身敌人
        this.curioRt.onDashEnd()
      }
    } else {
      if (input.dash && p.dashCdMs <= 0) {
        const dx = rawLen > 0 ? mx : Math.cos(p.angle)
        const dy = rawLen > 0 ? my : Math.sin(p.angle)
        p.dashDirX = dx
        p.dashDirY = dy
        p.dashMs = DASH_MS
        p.dashCdMs = p.dashCdMaxMs
        p.invulnMs = Math.max(p.invulnMs, DASH_MS + 10)
        this.pushFx({kind: 'dash', x: p.x, y: p.y, angle: Math.atan2(dy, dx), color: '#7dd3fc'})
      } else {
        const dx = (mx * PLAYER_SPEED + p.kx) * dtMs / 1000
        const dy = (my * PLAYER_SPEED + p.ky) * dtMs / 1000
        this.movePlayer(dx, dy, false)
      }
    }
    if (this.room.canWalk(p.x, p.y)) { p.lastWalkX = p.x; p.lastWalkY = p.y }
    const decay = Math.exp(-dtMs / 85)
    p.kx *= decay
    p.ky *= decay

    // 开火（主射）：按住按平台间隔连发；攻击形态由槽中攻击芯片决定
    if (input.fireHeld && p.fireCdMs <= 0) {
      if (this.fireShot()) p.fireCdMs = this.weapon.intervalMs * this.lastShotCooldownMul
    }
  }

  // ── 弹体 ─────────────────────────────────────────────────────
  private steerMissile(p: ProjectileState, dtMs: number): void {
    let best: {x: number; y: number; d: number} | null = null
    // 护盾期追踪弹优先索敌泰坦对策目标（幽瞳=供能节点；裂冠=分裂核心），否则会一直追着有护盾的泰坦空撞
    const guards = this.shieldActive ? this.shieldTargets() : []
    if (guards.length > 0) {
      for (const t of guards) {
        const d = Math.hypot(t.x - p.x, t.y - p.y)
        if (d < 460 && (!best || d < best.d)) best = {x: t.x, y: t.y, d}
      }
    } else {
      for (const e of this.enemies) {
        if (e.dead) continue
        const d = Math.hypot(e.x - p.x, e.y - p.y)
        if (d < 460 && (!best || d < best.d)) best = {x: e.x, y: e.y, d}
      }
      for (const t of this.targets) {
        if (t.dead || t.kind === 'other') continue
        const d = Math.hypot(t.x - p.x, t.y - p.y)
        if (d < 460 && (!best || d < best.d)) best = {x: t.x, y: t.y, d}
      }
    }
    const speed = Math.hypot(p.vx, p.vy) || 250
    let ang = Math.atan2(p.vy, p.vx)
    if (best) {
      const want = Math.atan2(best.y - p.y, best.x - p.x)
      let diff = want - ang
      while (diff > Math.PI) diff -= Math.PI * 2
      while (diff < -Math.PI) diff += Math.PI * 2
      const maxTurn = 4.6 * p.mods.track * dtMs / 1000
      ang += Math.max(-maxTurn, Math.min(maxTurn, diff))
    }
    p.vx = Math.cos(ang) * speed
    p.vy = Math.sin(ang) * speed
  }

  private findProjectileHit(p: ProjectileState): {kind: 'enemy' | 'target'; id: string} | null {
    for (const e of this.enemies) {
      if (e.dead || p.hitIds.has(e.id)) continue
      const rr = e.radius + p.radius
      if ((e.x - p.x) ** 2 + (e.y - p.y) ** 2 <= rr * rr) return {kind: 'enemy', id: e.id}
    }
    for (const t of this.targets) {
      if (t.dead || p.hitIds.has(t.id)) continue
      const rr = t.radius + p.radius
      if ((t.x - p.x) ** 2 + (t.y - p.y) ** 2 <= rr * rr) return {kind: 'target', id: t.id}
    }
    return null
  }

  private handleProjectileHit(p: ProjectileState, hit: {kind: 'enemy' | 'target'; id: string}): void {
    p.hitIds.add(hit.id)
    const pos = {x: p.x, y: p.y}
    const ang = Math.atan2(p.vy, p.vx)
    let killed = false
    const direct: DirectHit = {shot: p.shot, derived: p.derived, via: 'projectile'}
    if (hit.kind === 'enemy') {
      const e = this.enemies.find(x => x.id === hit.id)
      if (e) {
        killed = this.applyDamageToEnemy(e, p.damage, p.kind, pos, direct)
        if (!e.dead) {
          if (p.knockbackPx > 0) this.knockbackEnemy(e, Math.cos(ang), Math.sin(ang), p.knockbackPx)
          if (p.kind === 'frost') this.applyFrost(e)
        }
      }
    } else {
      const t = this.targets.find(x => x.id === hit.id)
      if (t) this.applyDamageToTarget(t, p.damage, p.kind, pos, direct)
    }
    if (p.mods.split && !p.derived) this.spawnSplit(p)
    if (!p.derived) {
      this.fireTrigger(p.shot, 'hit', pos, ang)
      if (killed) this.fireTrigger(p.shot, 'kill', pos, ang)
    }
    if (p.explodeRadius > 0 && p.explodeDamage > 0) { this.endProjectile(p, 'hit'); return }
    p.pierceLeft--
    if (p.pierceLeft < 0) this.endProjectile(p, 'hit')
  }

  private endProjectile(p: ProjectileState, _reason: string): void {
    if (p.dead) return
    p.dead = true
    const ang = Math.atan2(p.vy, p.vx)
    if (p.explodeRadius > 0 && p.explodeDamage > 0) {
      this.scheduleExplosion(p.x, p.y, p.explodeRadius, p.explodeDamage, 'blast', p.shot, ang)
    }
    if (p.derived) return
    this.fireTrigger(p.shot, 'expire', {x: p.x, y: p.y}, ang)
  }

  private spawnSplit(p: ProjectileState): void {
    const ang = Math.atan2(p.vy, p.vx)
    const speed = Math.hypot(p.vx, p.vy) * 0.92
    for (let i = 0; i < p.mods.split * 2; i++) {
      const off = (i % 2 ? 1 : -1) * (0.32 + 0.2 * Math.floor(i / 2))
      // v1.6：裂变派生弹统一走执行器 reserveDerived —— 扣共享根预算、检查 2000 上限/重置、只报一次过载
      if (!this.runtime.reserveDerived(p.shot)) return
      const a = ang + off
      this.projectiles.push({
        id: ++this.serial, shot: p.shot, kind: 'shard', x: p.x, y: p.y,
        vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, radius: p.radius * 0.75,
        damage: p.damage * 0.45, lifeMs: 520, ageMs: 0, pierceLeft: 0, hitIds: new Set(),
        color: p.color, dead: false, derived: true, originType: p.originType,
        mods: p.mods,
        explodeRadius: 0, explodeDamage: 0, anchored: false, trail: [],
        bounceLeft: 0, boomerang: false, returning: false,
        originX: p.x, originY: p.y, baseSpeed: speed, knockbackPx: 0,
      })
      this.counters.shots++
      this.logSpawn('shard', p.shot.rootId, true, p.originType)
    }
  }

  private updateProjectiles(dtMs: number): void {
    for (const p of this.projectiles) {
      if (p.dead) continue
      p.ageMs += dtMs
      if (p.ageMs >= p.lifeMs) {
        this.endProjectile(p, 'expire')
        continue
      }
      // B05 回旋：原寿命 50% 时仅一次回头，朝发射时固定起点以原速度直飞；追踪不再覆盖返程方向
      if (p.boomerang && !p.returning && p.ageMs >= p.lifeMs * 0.5) {
        p.returning = true
        const dx = p.originX - p.x, dy = p.originY - p.y
        const d = Math.hypot(dx, dy)
        if (d > 1e-6) {
          p.vx = (dx / d) * p.baseSpeed
          p.vy = (dy / d) * p.baseSpeed
        }
        this.pushFx({kind: 'boomerang', x: p.x, y: p.y, color: p.color, rootId: p.shot.rootId, chipId: p.kind})
      }
      if (p.mods.track && !p.derived && !p.returning) this.steerMissile(p, dtMs)
      const speed = Math.hypot(p.vx, p.vy)
      const total = speed * dtMs / 1000
      const steps = Math.max(1, Math.min(24, Math.ceil(total / 6)))
      for (let s = 0; s < steps && !p.dead; s++) {
        const nx = p.x + (p.vx * dtMs / 1000) / steps
        const ny = p.y + (p.vy * dtMs / 1000) / steps
        if (!this.room.canShoot(nx, ny)) {
          if (!p.derived) {
            const ang = Math.atan2(p.vy, p.vx)
            // Launch from the last free point so the new group does not spawn in solid stone.
            this.fireTrigger(p.shot, 'wall', {x: p.x, y: p.y}, ang + Math.PI)
          }
          // B04 弹射：碰实墙镜面反射，只发一次 wall 事件；不重置寿命/伤害/命中记录，不复制弹丸
          if (p.bounceLeft > 0 && !p.derived) {
            const hitX = !this.room.canShoot(nx, p.y)
            const hitY = !this.room.canShoot(p.x, ny)
            if (hitX) p.vx = -p.vx
            if (hitY) p.vy = -p.vy
            if (!hitX && !hitY) { p.vx = -p.vx; p.vy = -p.vy }
            p.bounceLeft--
            this.pushFx({kind: 'bounce', x: p.x, y: p.y, color: p.color, rootId: p.shot.rootId, chipId: p.kind})
            break
          }
          p.x = nx
          p.y = ny
          this.endProjectile(p, 'wall')
          break
        }
        p.x = nx
        p.y = ny
        const hit = this.findProjectileHit(p)
        if (hit) {
          this.handleProjectileHit(p, hit)
          if (p.dead) break
        }
      }
      if (!p.dead) {
        p.trail.push({x: p.x, y: p.y})
        if (p.trail.length > 6) p.trail.shift()
      }
    }
  }

  // ── 黑洞 ─────────────────────────────────────────────────────
  private anchorHole(p: ProjectileState): void {
    if (p.dead && p.anchored) return
    p.dead = true
    p.anchored = true
    const well: WellState = {
      id: ++this.serial, shot: p.shot, x: p.x, y: p.y, ageMs: 0, durationMs: 1600,
      radius: 112, tickMs: 320, tickAccMs: 0, dead: false, color: p.color,
      tickDamage: p.damage, explodeRadius: p.explodeRadius, explodeDamage: p.explodeDamage,
      sourceRootId: p.shot.rootId,
    }
    this.wells.push(well)
    this.pushFx({kind: 'holeOpen', x: p.x, y: p.y, radius: well.radius, color: p.color, rootId: p.shot.rootId})
  }

  private updateWells(dtMs: number): void {
    for (const w of this.wells) {
      if (w.dead) continue
      w.ageMs += dtMs
      // 持续牵引（每帧）
      this.pullEnemiesToward(w.x, w.y, w.radius, 230 * dtMs / 1000)
      w.tickAccMs += dtMs
      while (w.tickAccMs >= w.tickMs && !w.dead) {
        w.tickAccMs -= w.tickMs
        let anyKill = false
        for (const e of [...this.enemies]) {
          if (e.dead) continue
          if (Math.hypot(e.x - w.x, e.y - w.y) <= w.radius + e.radius) {
            if (this.applyDamageToEnemy(e, w.tickDamage, 'hole', {x: w.x, y: w.y})) anyKill = true
          }
        }
        this.pushFx({kind: 'tick', x: w.x, y: w.y, radius: w.radius * 0.6, color: w.color, rootId: w.sourceRootId})
        this.fireTrigger(w.shot, 'tick', {x: w.x, y: w.y}, 0)
        if (anyKill) this.fireTrigger(w.shot, 'kill', {x: w.x, y: w.y}, 0)
      }
      if (w.ageMs >= w.durationMs) {
        w.dead = true
        this.scheduleExplosion(w.x, w.y, w.explodeRadius, w.explodeDamage, 'hole', w.shot, 0)
        this.fireTrigger(w.shot, 'expire', {x: w.x, y: w.y}, 0)
      }
    }
  }

  private pullEnemiesToward(cx: number, cy: number, radius: number, maxStep: number, nonBossOnly = false): void {
    for (const e of this.enemies) {
      if (e.dead) continue
      if (nonBossOnly && e.isBoss) continue
      const dx = cx - e.x
      const dy = cy - e.y
      const d = Math.hypot(dx, dy)
      if (d > radius + e.radius || d < 8) continue
      const step = Math.min(maxStep, d - 6)
      if (step <= 0) continue
      this.moveEnemy(e, (dx / d) * step, (dy / d) * step)
    }
  }

  // ── 爆炸 / 引力残骸 ──────────────────────────────────────────
  private scheduleExplosion(x: number, y: number, radius: number, damage: number, source: string, shot: Shot | undefined, angle: number, extraDelayMs = 0): void {
    const gravity = this.curios.has('gravity')
    const delay = extraDelayMs + (gravity ? GRAVITY_PULL_DELAY_MS : 0)
    if (delay > 0) {
      this.pendingExplosions.push({
        id: ++this.serial, x, y, radius, damage, delayMs: delay, ageMs: 0,
        source, rootId: shot?.rootId ?? 0, color: source === 'hole' ? '#c084fc' : '#fb923c',
        gravity, sourceShot: shot, angle, done: false,
      })
      if (gravity) this.pushFx({kind: 'pullWarn', x, y, radius: GRAVITY_PULL_RADIUS, color: '#a78bfa'})
      return
    }
    this.detonateExplosion({
      id: ++this.serial, x, y, radius, damage, delayMs: 0, ageMs: 0,
      source, rootId: shot?.rootId ?? 0, color: source === 'hole' ? '#c084fc' : '#fb923c',
      gravity: false, sourceShot: shot, angle, done: false,
    })
  }

  private updatePendingExplosions(dtMs: number): void {
    for (const ex of this.pendingExplosions) {
      if (ex.done) continue
      ex.ageMs += dtMs
      if (ex.gravity) this.pullEnemiesToward(ex.x, ex.y, GRAVITY_PULL_RADIUS, GRAVITY_PULL_SPEED * dtMs / 1000)
      if (ex.ageMs >= ex.delayMs) {
        ex.done = true
        this.detonateExplosion(ex)
      }
    }
    this.pendingExplosions = this.pendingExplosions.filter(e => !e.done)
  }

  private detonateExplosion(ex: PendingExplosion): void {
    const ev = {
      roomId: this.roomId, rootId: ex.rootId, source: ex.source, pos: {x: ex.x, y: ex.y},
      type: 'explosion', step: this.stepCount, damage: ex.damage, radius: ex.radius,
      shot: ex.sourceShot, angle: ex.angle,
    } as CombatEvent
    emitCombatEvent(ev)
  }

  private explodeAt(x: number, y: number, radius: number, damage: number, source: string, rootId: number, shot: Shot | undefined, angle: number): void {
    this.counters.explosions++
    this.pushFx({kind: 'explosion', x, y, radius, color: source === 'hole' ? '#c084fc' : '#fb923c', rootId, chipId: source})
    let anyKill = false
    for (const e of [...this.enemies]) {
      if (e.dead) continue
      if (Math.hypot(e.x - x, e.y - y) <= radius + e.radius) {
        if (this.applyDamageToEnemy(e, damage, source, {x, y})) anyKill = true
      }
    }
    for (const t of [...this.targets]) {
      if (t.dead) continue
      if (Math.hypot(t.x - x, t.y - y) <= radius + t.radius) this.applyDamageToTarget(t, damage, source, {x, y})
    }
    // 爆炸能源罐炸伤范围内的敌我双方
    if (source === 'barrel' && this.player.alive) {
      if (Math.hypot(this.player.x - x, this.player.y - y) <= radius + this.player.radius * 0.5) {
        this.hurtPlayer(Math.max(1, Math.round(damage * 0.5)), x, y, 'barrel')
      }
    }
    if (shot && anyKill) this.fireTrigger(shot, 'kill', {x, y}, angle)
  }

  // ── 伤害结算（统一入口） ────────────────────────────────────
  resolveCombatEvent(event: CombatEvent): void {
    if (this.disposed) return
    if (event.roomId !== this.roomId) return
    if (event.type === 'damage') {
      const dmg = event.damage ?? 0
      const e = this.enemies.find(x => x.id === event.target)
      if (e) { this.applyDamageToEnemy(e, dmg, event.source, event.pos); return }
      const t = this.targets.find(x => x.id === event.target)
      if (t) this.applyDamageToTarget(t, dmg, event.source, event.pos)
    } else if (event.type === 'explosion') {
      const extra = event as CombatEvent & {radius?: number; shot?: Shot; angle?: number}
      this.explodeAt(event.pos.x, event.pos.y, extra.radius ?? 46, event.damage ?? 0, event.source, event.rootId, extra.shot, extra.angle ?? 0)
    }
  }

  applyDamageToEnemy(e: EnemyState, amount: number, source: string, pos: Vec, hit?: DirectHit): boolean {
    if (e.dead || amount <= 0) return false
    // 奇物直接命中加成：先算/先消费，再走护盾格挡（格挡也算命中，不退还已消费的「首个」）
    let finalAmount = amount
    if (hit) {
      const bonus = this.curioRt.bonusForDirectHit(e, null, hit, pos)
      if (bonus > 0) finalAmount = amount * (1 + bonus)
    }
    if (e.isBoss && this.shieldActive) {
      e.hitFlashMs = 60
      this.counters.hits++
      this.damageLog.push({targetId: e.id, amount: 0, source, step: this.stepCount, blocked: true})
      this.pushFx({kind: 'shield', x: e.x, y: e.y, blocked: true, damage: amount, targetId: e.id})
      return false
    }
    // 持盾卫士：正面 ±60° 的直接飞行弹丸只吃 25% 伤害；绕背、爆裂/黑洞/激光等不在此列。
    let reduced = false
    if (e.type === 'shielder' && (source === 'pulse' || source === 'scatter' || source === 'blade' || source === 'shard')) {
      const hx = pos.x - e.x
      const hy = pos.y - e.y
      const hl = Math.hypot(hx, hy)
      if (hl > 1e-6) {
        const facing = (Math.cos(e.angle) * hx + Math.sin(e.angle) * hy) / hl
        if (facing >= SHIELDER_GUARD.frontArcCos) {
          finalAmount = Math.max(1, Math.round(finalAmount * SHIELDER_GUARD.frontDamageMul))
          reduced = true
        }
      }
    }
    // C05 冷凝飞轮：旋转飞刃直接命中非 Boss 敌人（护盾判定之后、扣血之前）
    if (hit) this.curioRt.onBladeHit(e, hit)
    e.hp -= finalAmount
    e.hitFlashMs = 90
    this.counters.hits++
    this.counters.damageDealt += finalAmount
    this.damageLog.push({targetId: e.id, amount: finalAmount, source, step: this.stepCount, ...(reduced ? {reduced: true} : {})})
    if (this.damageLog.length > 4000) this.damageLog.splice(0, 1000)
    this.pushFx({kind: 'hit', x: pos.x, y: pos.y, damage: finalAmount, color: '#ffffff', enemyId: e.id, chipId: source})
    if (reduced) this.pushFx({kind: 'shield', x: pos.x, y: pos.y, angle: e.angle, blocked: true, damage: amount, enemyId: e.id})
    if (e.hp <= 0) {
      e.hp = 0
      e.dead = true
      this.counters.kills++
      this.pushFx({kind: 'kill', x: e.x, y: e.y, color: e.def.color, enemyId: e.id})
      if (this.curios.has('entropy')) {
        this.player.energy = Math.min(this.player.maxEnergy, this.player.energy + ENTROPY_KILL_ENERGY)
        this.pushFx({kind: 'energy', x: e.x, y: e.y, text: `+${ENTROPY_KILL_ENERGY}`, color: '#34d399'})
      }
      const dropCount = (e.def.drops ?? 0) + (e.elite ? 2 : 0)
      for (let i = 0; i < dropCount; i++) this.spawnPickup(e.x, e.y, 'energy', 4)
      if (!e.isBoss && this.rand() < (e.elite ? 0.45 : 0.07)) this.spawnPickup(e.x, e.y, 'heal', e.elite ? 8 : 6)
      if (e.elite) this.pushFx({kind: 'energy', x: e.x, y: e.y - 12, text: '精英击破!', color: '#fde047'})
      // 爆裂虫被击杀的亡语：若不在引信状态，给一个可冲刺躲避的短引信红圈；已在引信则沿用原预警，不重复挂。
      if (e.type === 'bomber' && e.aiState !== 'fuse' && this.isOnScreen(e.x, e.y)) {
        this.addWarning(e.x, e.y, BOMBER_FUSE.deathRadius, this.timeMs + BOMBER_FUSE.deathDelayMs, BOMBER_FUSE.deathDamage)
      }
      return true
    }
    return false
  }

  applyDamageToTarget(t: TargetState, amount: number, source: string, pos: Vec, hit?: DirectHit): boolean {
    if (t.dead || amount <= 0) return false
    let finalAmount = amount
    if (hit) {
      const bonus = this.curioRt.bonusForDirectHit(null, t, hit, pos)
      if (bonus > 0) finalAmount = amount * (1 + bonus)
    }
    if (t.kind === 'titan' && this.shieldActive) {
      t.hitFlashMs = 60
      this.counters.hits++
      this.damageLog.push({targetId: t.id, amount: 0, source, step: this.stepCount, blocked: true})
      this.pushFx({kind: 'shield', x: t.x, y: t.y, blocked: true, damage: amount, targetId: t.id})
      return false
    }
    t.hp -= finalAmount
    t.hitFlashMs = 80
    this.counters.hits++
    this.counters.damageDealt += finalAmount
    this.damageLog.push({targetId: t.id, amount: finalAmount, source, step: this.stepCount})
    this.pushFx({kind: 'hit', x: pos.x, y: pos.y, damage: finalAmount, color: '#ffffff', targetId: t.id, chipId: source})
    // 重力装置（tag 含 gravity/grav）：被命中即激活一次短促内吸
    if (/grav/i.test(String(t.tag))) {
      const last = this.gravityDeviceAt.get(t.id) ?? -1e9
      if (this.timeMs - last > 1500) {
        this.gravityDeviceAt.set(t.id, this.timeMs)
        this.pullZones.push({x: t.x, y: t.y, radius: GRAVITY_PULL_RADIUS, msLeft: 1200})
        this.pushFx({kind: 'gravityPulse', x: t.x, y: t.y, radius: GRAVITY_PULL_RADIUS, targetId: t.id})
      }
    }
    if (t.hp <= 0) {
      t.hp = 0
      t.dead = true
      if (t.kind === 'dummy') {
        t.respawnMs = 900
        this.pushFx({kind: 'kill', x: t.x, y: t.y, color: '#fde047', targetId: t.id})
      } else {
        this.pushFx({kind: 'kill', x: t.x, y: t.y, color: t.kind === 'node' ? '#38bdf8' : '#c084fc', targetId: t.id})
        if (t.kind === 'node') this.pushFx({kind: 'nodeBreak', x: t.x, y: t.y, color: '#38bdf8', targetId: t.id})
        if (t.kind === 'titan') this.counters.kills++
        // 泰坦部件（锻炉机械臂 / 裂冠分裂核心）：通知战斗表现层（关招/破盾提示）
        if (/boss[_\s-]?part/i.test(String(t.tag))) {
          this.pushFx({kind: 'bossPartBroken', x: t.x, y: t.y, targetId: t.id, text: t.id})
        }
        // 爆炸能源罐（tag=barrel）：击破后先亮出爆区，短暂延迟后引爆；每罐只爆一次
        if (t.kind === 'other' && String(t.tag).toLowerCase() === 'barrel') {
          this.scheduleExplosion(t.x, t.y, 72, 24, 'barrel', undefined, 0, 420)
        }
        // 激光控制节点（tag 含 laser / control / gate）：击破后通知战斗层关闭本房激光
        if (/laser|control|gate/i.test(String(t.tag))) {
          this.pushFx({kind: 'controlDestroyed', x: t.x, y: t.y, targetId: t.id, text: t.tag})
        }
      }
      // C08 遗址维修徽章：每普通战斗房首次由玩家破坏有效激光控制器或非 Boss 供能节点
      this.curioRt.onTargetDestroyed(t)
      return true
    }
    return false
  }

  // ── 敌人 ─────────────────────────────────────────────────────
  private hasBossAlive(): boolean {
    return this.enemies.some(e => e.isBoss && !e.dead) || this.targets.some(t => t.kind === 'titan' && !t.dead)
  }

  /** 是否 Boss 房（含已击破但尚未离开的房间）。 */
  private isBossRoomScene(): boolean {
    return Boolean((this.room as Room & {isBossRoom?: boolean}).isBossRoom) || this.hasBossAlive()
  }

  private hasAliveNode(): boolean {
    return this.targets.some(t => t.kind === 'node' && !t.dead)
  }

  /**
   * 泰坦对策目标（护盾/关招部件）：
   *  - 幽瞳（及默认）：存活供能节点（tag/node）维持护盾；
   *  - 裂冠核心 boss_corona：存活的分裂核心 corona_core_* 维持「裂冠护盾」；
   *  - 锻炉巨像 boss_forge：无护盾，机械臂 boss_part 只用于关闭对应招式（由 AI 读取）。
   */
  shieldTargets(): TargetState[] {
    const boss = this.enemies.find(e => e.isBoss && !e.dead)
    if (!boss) return []
    if (boss.type === 'boss_corona') return this.targets.filter(t => !t.dead && /corona[_\s-]?core/i.test(t.id))
    if (boss.type === 'boss_forge') return []
    return this.targets.filter(t => !t.dead && t.kind === 'node')
  }

  private hasAliveShieldTargets(): boolean {
    return this.shieldTargets().length > 0
  }

  private recalcShield(): void {
    const bossAlive = this.hasBossAlive()
    const now = bossAlive && this.hasAliveShieldTargets()
    const had = this.shieldActive
    this.shieldActive = now
    if (had && !now && bossAlive) {
      const boss = this.enemies.find(e => e.isBoss && !e.dead) ?? this.targets.find(t => t.kind === 'titan' && !t.dead)
      this.pushFx({kind: 'shieldBreak', x: boss?.x ?? this.player.x, y: boss?.y ?? this.player.y, color: '#c084fc'})
    }
  }

  private enemyCanBeAt(x: number, y: number, radius: number, flying: boolean): boolean {
    const fn = flying ? this.room.canFly.bind(this.room) : this.room.canWalk.bind(this.room)
    if (!fn(x, y)) return false
    const r = radius * 0.7
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4
      if (!fn(x + Math.cos(a) * r, y + Math.sin(a) * r)) return false
    }
    return true
  }

  private enemyClearanceScore(x: number, y: number, radius: number, flying: boolean): number {
    const fn = flying ? this.room.canFly.bind(this.room) : this.room.canWalk.bind(this.room)
    let score = fn(x, y) ? 1 : 0
    const r = radius * 0.7
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4
      if (fn(x + Math.cos(a) * r, y + Math.sin(a) * r)) score++
    }
    return score
  }

  private nudgeEnemyPos(x: number, y: number, radius: number, flying: boolean): Vec {
    if (this.enemyCanBeAt(x, y, radius, flying)) return {x, y}
    const cols = this.room.grid[0]?.length ?? 30
    const rows = this.room.grid.length ?? 17
    const c0 = Math.max(0, Math.min(cols - 1, Math.floor(x / 32)))
    const r0 = Math.max(0, Math.min(rows - 1, Math.floor(y / 32)))
    const center = {x: c0 * 32 + 16, y: r0 * 32 + 16}
    if (this.enemyCanBeAt(center.x, center.y, radius, flying)) return center
    for (let rad = 1; rad <= 3; rad++) {
      let best: Vec | null = null
      let bestDist = Infinity
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad; dc <= rad; dc++) {
          if (Math.max(Math.abs(dc), Math.abs(dr)) !== rad) continue
          const c = c0 + dc
          const r = r0 + dr
          if (c < 0 || c >= cols || r < 0 || r >= rows) continue
          const px = c * 32 + 16
          const py = r * 32 + 16
          if (!this.enemyCanBeAt(px, py, radius, flying)) continue
          const d = (px - x) * (px - x) + (py - y) * (py - y)
          if (d < bestDist) {
            bestDist = d
            best = {x: px, y: py}
          }
        }
      }
      if (best) return best
    }
    return {x, y}
  }

  private moveEnemy(e: EnemyState, dx: number, dy: number): void {
    // C05 冷凝飞轮 / A03 冰晶弹：同类减速取高、不叠乘；只减缓移动位移（不影响招式计时、子弹速度；Boss 永不减速）
    const wheelSlow = (e.slowMs ?? 0) > 0
    const frostSlow = (e.frostSlowMs ?? 0) > 0
    if ((wheelSlow || frostSlow) && !e.isBoss) {
      const mul = Math.min(wheelSlow ? FROST_WHEEL_SLOW_MUL : 1, frostSlow ? FROST_CHIP_SLOW_MUL : 1)
      dx *= mul
      dy *= mul
    }
    const flying = e.def.flying
    const ok = (x: number, y: number) => this.enemyCanBeAt(x, y, e.radius, flying)
    const nx = e.x + dx
    const ny = e.y + dy
    if (ok(nx, ny)) { e.x = nx; e.y = ny; return }
    if (ok(nx, e.y)) { e.x = nx; return }
    if (ok(e.x, ny)) { e.y = ny; return }

    // 边角脱困：当前位置已蹭边时，优先允许提高周围采样合法数的位移（或朝所在格中心回归）
    const cx = Math.floor(e.x / 32) * 32 + 16
    const cy = Math.floor(e.y / 32) * 32 + 16
    const tdx = cx - e.x
    const tdy = cy - e.y
    const td = Math.hypot(tdx, tdy)
    const step = Math.hypot(dx, dy)

    if (!ok(e.x, e.y)) {
      const curScore = this.enemyClearanceScore(e.x, e.y, e.radius, flying)
      const options: Vec[] = [
        {x: nx, y: ny},
        {x: nx, y: e.y},
        {x: e.x, y: ny},
      ]
      if (td > 0.5) {
        const pull = Math.min(td, Math.max(step, 1.5))
        options.push({x: e.x + (tdx / td) * pull, y: e.y + (tdy / td) * pull})
      }
      let best: Vec | null = null
      let bestScore = curScore
      for (const opt of options) {
        const s = this.enemyClearanceScore(opt.x, opt.y, e.radius, flying)
        if (s > bestScore) { bestScore = s; best = opt }
      }
      if (best) { e.x = best.x; e.y = best.y }
      return
    }

    // 拐角防卡死：当前点合法但斜向切角被阻挡时，朝所在格中心轻推一步以顺滑绕出尖角
    if (td > 1 && step > 0) {
      const pull = Math.min(td, step)
      const px = e.x + (tdx / td) * pull
      const py = e.y + (tdy / td) * pull
      if (ok(px, py)) { e.x = px; e.y = py }
    }
  }

  private makeAiCtx(dtMs: number): EnemyAiCtx {
    return {
      dtMs, timeMs: this.timeMs, room: this.room, player: this.player, enemies: this.enemies,
      flow: this.flow, practice: this.practice, shieldActive: this.shieldActive,
      moveEnemy: (e, dx, dy) => this.moveEnemy(e, dx, dy),
      hurtPlayer: (amount, fx, fy) => this.hurtPlayer(amount, fx, fy),
      fireBullet: (e, angle, speed, damage, radius, color) => this.fireBullet(e, angle, speed, damage, radius, color),
      addWarning: (x, y, radius, fireAt, damage) => this.addWarning(x, y, radius, fireAt, damage),
      fx: ev => this.pushFx(ev),
      lineOfSight: (x1, y1, x2, y2) => this.lineOfSight(x1, y1, x2, y2),
      partAlive: id => {
        const t = this.targets.find(x => x.id === id)
        return !!t && !t.dead
      },
      isOnScreen: (x, y, margin = 0) => this.isOnScreen(x, y, margin),
      addBeam: beam => this.addEnemyBeam(beam),
      fireBulletAt: (x, y, angle, speed, damage, radius, color) => this.fireBulletAt(x, y, angle, speed, damage, radius, color),
      addWarningSplatter: (x, y, radius, fireAt, damage, splatter, color) => this.addWarningSplatter(x, y, radius, fireAt, damage, splatter, color),
      teleportEnemy: (e, x, y) => this.teleportEnemy(e, x, y),
      getTargets: () => this.targets.map(t => ({id: t.id, tag: t.tag, x: t.x, y: t.y, dead: t.dead})),
    }
  }

  private updateEnemies(dtMs: number): void {
    this.flow.update(dtMs, this.player.x, this.player.y)
    const ctx = this.makeAiCtx(dtMs)
    for (const e of this.enemies) {
      if (e.dead) continue
      if (e.hitFlashMs > 0) e.hitFlashMs = Math.max(0, e.hitFlashMs - dtMs)
      if ((e.slowMs ?? 0) > 0) e.slowMs = Math.max(0, (e.slowMs ?? 0) - dtMs)
      if ((e.frostSlowMs ?? 0) > 0) e.frostSlowMs = Math.max(0, (e.frostSlowMs ?? 0) - dtMs)
      if (e.type === 'crawler') updateCrawler(e, ctx)
      else if (e.type === 'spider') updateSpider(e, ctx)
      else if (e.type === 'spear') updateSpear(e, ctx)
      else if (e.type === 'bomber') updateBomber(e, ctx)
      else if (e.type === 'shielder') updateShielder(e, ctx)
      else if (e.type === 'spitter') updateSpitter(e, ctx)
      else if (e.type === 'turret') updateTurret(e, ctx)
      else if (e.type === 'prism') updatePrism(e, ctx)
      else if (e.type === 'mortar') updateMortar(e, ctx)
      else if (e.type === 'boss_forge') updateForge(e, ctx)
      else if (e.type === 'boss_corona') updateCorona(e, ctx)
      else if (isBossType(e.type)) updateWarden(e, ctx)
      else updateCrawler(e, ctx)
    }
    // 简单分离，避免叠成一团
    for (let i = 0; i < this.enemies.length; i++) {
      const a = this.enemies[i]
      if (a.dead) continue
      for (let j = i + 1; j < this.enemies.length; j++) {
        const b = this.enemies[j]
        if (b.dead) continue
        const dx = b.x - a.x
        const dy = b.y - a.y
        const d = Math.hypot(dx, dy) || 0.01
        const min = a.radius + b.radius + 2
        if (d < min) {
          const push = (min - d) / 2
          const ux = dx / d
          const uy = dy / d
          this.moveEnemy(a, -ux * push, -uy * push)
          this.moveEnemy(b, ux * push, uy * push)
        }
      }
    }
  }

  private lineOfSight(x1: number, y1: number, x2: number, y2: number): boolean {
    const dx = x2 - x1
    const dy = y2 - y1
    const len = Math.hypot(dx, dy)
    const steps = Math.max(1, Math.ceil(len / 12))
    for (let i = 1; i < steps; i++) {
      const t = i / steps
      if (!this.room.canShoot(x1 + dx * t, y1 + dy * t)) return false
    }
    return true
  }

  private fireBullet(e: EnemyState, angle: number, speed: number, damage: number, radius = 4, color = '#fb7185'): void {
    this.fireBulletAt(
      e.x + Math.cos(angle) * (e.radius + 2),
      e.y + Math.sin(angle) * (e.radius + 2),
      angle,
      speed,
      damage,
      radius,
      color,
    )
  }

  private fireBulletAt(x: number, y: number, angle: number, speed: number, damage: number, radius = 4.5, color = '#fb7185'): void {
    this.enemyBullets.push({
      id: ++this.serial,
      x,
      y,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      radius, damage, lifeMs: 4200, ageMs: 0, color, dead: false, kind: 'enemy',
    })
  }

  private teleportEnemy(e: EnemyState, x: number, y: number): boolean {
    if (!this.enemyCanBeAt(x, y, e.radius, e.def.flying)) return false
    this.pushFx({kind: 'explosion', x: e.x, y: e.y, radius: e.radius * 1.4, color: '#c084fc'})
    e.x = x
    e.y = y
    this.pushFx({kind: 'explosion', x: e.x, y: e.y, radius: e.radius * 1.5, color: '#e879f9'})
    return true
  }

  addEnemyBeam(beam: Omit<EnemyBeamState, 'id' | 'warnTotalMs'>): void {
    this.enemyBeams.push({
      ...beam,
      id: ++this.serial,
      warnTotalMs: Math.max(1, beam.warnMs),
    })
  }

  beamEndPoint(b: EnemyBeamState): {x: number; y: number} {
    const dx = Math.cos(b.angle)
    const dy = Math.sin(b.angle)
    if (!b.hitWall) {
      return {x: b.x + dx * b.length, y: b.y + dy * b.length}
    }
    const step = 10
    let dist = step
    while (dist <= b.length) {
      const px = b.x + dx * dist
      const py = b.y + dy * dist
      if (!this.room.canShoot(px, py)) {
        return {x: b.x + dx * Math.max(0, dist - step), y: b.y + dy * Math.max(0, dist - step)}
      }
      dist += step
    }
    return {x: b.x + dx * b.length, y: b.y + dy * b.length}
  }

  private updateEnemyBeams(dtMs: number): void {
    if (this.enemyBeams.length === 0) return
    const p = this.player
    const kept: EnemyBeamState[] = []
    for (const b of this.enemyBeams) {
      const owner = this.enemies.find(e => e.id === b.ownerId && !e.dead)
      if (!owner) continue
      if (b.followOwner) {
        b.x = owner.x
        b.y = owner.y
      }
      if (b.warnMs > 0) {
        b.warnMs = Math.max(0, b.warnMs - dtMs)
        if (b.trackPlayer && b.warnMs > (b.trackStopMs ?? 200)) {
          b.angle = Math.atan2(p.y - b.y, p.x - b.x)
        }
        kept.push(b)
        continue
      }
      b.angle += b.spinRate * (dtMs / 1000)
      b.activeMs -= dtMs
      if (b.activeMs <= 0) continue
      if (!this.practice && p.alive) {
        const end = this.beamEndPoint(b)
        const d = pointToSegmentDist(p.x, p.y, b.x, b.y, end.x, end.y)
        if (d <= b.width * 0.5 + p.radius * 0.85) {
          this.hurtPlayer(b.damage, b.x, b.y, 'enemy')
        }
      }
      kept.push(b)
    }
    this.enemyBeams = kept
  }

  hurtPlayer(amount: number, _fx: number, _fy: number, source: PlayerDamageSource = 'enemy'): void {
    if (this.practice || !this.player.alive) return
    const p = this.player
    if (p.invulnMs > 0 || p.dashMs > 0) return
    // 只在真正受伤时结算/消费奇物（无敌、冲刺免伤、试射已提前返回）
    const finalAmount = this.curioRt.modifyPlayerDamage(amount, source)
    p.hp -= finalAmount
    p.invulnMs = 650
    p.hitFlashMs = 220
    this.counters.damageTaken += finalAmount
    this.pushFx({kind: 'hurt', x: p.x, y: p.y, damage: finalAmount, color: '#f87171'})
    if (p.hp <= 0) {
      p.hp = 0
      p.alive = false
      this.pushFx({kind: 'death', x: p.x, y: p.y})
    }
  }

  private updateEnemyBullets(dtMs: number): void {
    const p = this.player
    for (const b of this.enemyBullets) {
      if (b.dead) continue
      b.ageMs += dtMs
      if (b.ageMs >= b.lifeMs) { b.dead = true; continue }
      const nx = b.x + b.vx * dtMs / 1000
      const ny = b.y + b.vy * dtMs / 1000
      if (!this.room.canShoot(nx, ny)) { b.dead = true; continue }
      b.x = nx
      b.y = ny
      if (!this.practice && p.alive) {
        const rr = b.radius + p.radius * 0.8
        if ((p.x - b.x) ** 2 + (p.y - b.y) ** 2 <= rr * rr) {
          this.hurtPlayer(b.damage, b.x, b.y, 'bullet')
          b.dead = true
        }
      }
    }
  }

  private spawnPickup(x: number, y: number, type: 'energy' | 'heal' = 'energy', value = 4): void {
    const a = this.rand() * Math.PI * 2
    this.pickups.push({
      id: ++this.serial, x, y, vx: Math.cos(a) * 70, vy: Math.sin(a) * 70,
      type, value, ageMs: 0, dead: false,
    })
  }

  private updatePickups(dtMs: number): void {
    const p = this.player
    for (const k of this.pickups) {
      if (k.dead) continue
      k.ageMs += dtMs
      if (k.ageMs > 220) {
        const dx = p.x - k.x
        const dy = p.y - k.y
        const d = Math.hypot(dx, dy) || 1
        if (d < 16) {
          k.dead = true
          if (k.type === 'heal') {
            p.hp = Math.min(p.maxHp, p.hp + k.value)
            this.pushFx({kind: 'pickup', x: k.x, y: k.y, text: `+${k.value} HP`, color: '#34d399'})
          } else {
            p.energy = Math.min(p.maxEnergy, p.energy + k.value)
            this.pushFx({kind: 'pickup', x: k.x, y: k.y, text: `+${k.value}`, color: '#67e8f9'})
          }
          continue
        }
        // 直接朝玩家收敛：旧实现只在 220ms 后持续朝玩家加速、却不再减速/收敛，
        // 带切向速度时会绕着玩家打转永远进不了 16px 拾取圈（“绕圈很难吃到”）。
        // 追踪段改为把速度对准玩家（上限仍 460），保证最终进入拾取圈，不再有轨道解。
        const sp = Math.min(460, 160 + (k.ageMs - 220) * 1.8)
        k.vx = (dx / d) * sp
        k.vy = (dy / d) * sp
      } else {
        k.vx *= Math.exp(-dtMs / 160)
        k.vy *= Math.exp(-dtMs / 160)
      }
      k.x += k.vx * dtMs / 1000
      k.y += k.vy * dtMs / 1000
    }
  }

  // ── 预警 ─────────────────────────────────────────────────────
  addWarning(x: number, y: number, radius: number, fireAt: number, damage: number, kind = 'boss', color = '#f87171'): void {
    this.warnings.push({x, y, radius, fireAt, damage, kind, color})
  }

  addWarningSplatter(
    x: number,
    y: number,
    radius: number,
    fireAt: number,
    damage: number,
    splatter: HazardSplatter,
    color = '#fb923c',
  ): void {
    this.warnings.push({x, y, radius, fireAt, damage, kind: 'boss', color, splatter})
  }

  private updateWarnings(): void {
    const p = this.player
    for (const w of this.warnings) {
      if (this.timeMs >= w.fireAt) {
        if (!this.practice && p.alive) {
          if (Math.hypot(p.x - w.x, p.y - w.y) <= w.radius + p.radius * 0.5) this.hurtPlayer(w.damage ?? 14, w.x, w.y)
        }
        if (w.splatter && w.splatter.count > 0) {
          const offset = (w.fireAt * 0.001) % (Math.PI * 2)
          for (let i = 0; i < w.splatter.count; i++) {
            const a = offset + (i / w.splatter.count) * Math.PI * 2
            this.fireBulletAt(
              w.x,
              w.y,
              a,
              w.splatter.speed,
              w.splatter.damage,
              w.splatter.radius ?? 4.5,
              w.splatter.color,
            )
          }
        }
        this.pushFx({kind: 'hazardBoom', x: w.x, y: w.y, radius: w.radius, color: w.color ?? '#f87171'})
        w.fireAt = -1
      }
    }
    this.warnings = this.warnings.filter(w => w.fireAt >= 0)
  }

  private updateTargets(dtMs: number): void {
    for (const t of this.targets) {
      if (t.hitFlashMs > 0) t.hitFlashMs = Math.max(0, t.hitFlashMs - dtMs)
      if (t.kind === 'dummy' && t.dead) {
        t.respawnMs -= dtMs
        if (t.respawnMs <= 0) {
          t.dead = false
          t.hp = t.maxHp
          t.respawnMs = 0
          this.pushFx({kind: 'dummyReset', x: t.x, y: t.y, targetId: t.id})
        }
      }
    }
  }

  // ── 收尾 ─────────────────────────────────────────────────────
  private cleanup(): void {
    this.projectiles = this.projectiles.filter(p => !p.dead)
    this.wells = this.wells.filter(w => !w.dead)
    this.fields = this.fields.filter(f => !f.dead)
    if (this.periodicGroups.length) this.periodicGroups = this.periodicGroups.filter(g => !g.rep.dead && g.ticks < 3)
    this.enemyBullets = this.enemyBullets.filter(b => !b.dead)
    this.pickups = this.pickups.filter(k => !k.dead)
    this.enemies = this.enemies.filter(e => !e.dead)
  }

  private pushFx(ev: FxEvent): void {
    this.fxEvents.push(ev)
    if (this.fxEvents.length > 400) this.fxEvents.splice(0, 200)
  }

  private nextWaveMode(): SpawnMode {
    return this.waveModes[this.wave - 1] ?? 'standard'
  }

  private instantiateEnemy(raw: {x: number; y: number; type: string}, wave: number, seq: number, hpMul: number, elite = false): void {
    const type = normalizeEnemyType(raw.type)
    if (isBossType(type)) return
    const def = ENEMY_DEFS[type] ?? ENEMY_DEFS.crawler
    const hp = Math.round(def.hp * hpMul * (elite ? this.hpTuning.eliteMul : 1))
    const radius = elite ? Math.round(def.radius * 1.2) : def.radius
    const pos = this.nudgeEnemyPos(raw.x, raw.y, radius, def.flying)
    this.enemies.push({
      id: `e${wave}:${seq}:${type}`, type, def, x: pos.x, y: pos.y, hp, maxHp: hp, radius,
      angle: 0, hitFlashMs: 0, dead: false,
      fireCdMs: elite && !def.fireIntervalMs ? 1800 : (def.fireIntervalMs ?? 1500) * 0.7,
      contactCdMs: 0, windupMs: 0, patternIndex: 0, phase: seq * 1.7 + wave, isBoss: false, elite,
      spawnX: pos.x, spawnY: pos.y,
    })
  }

  private updatePendingSpawns(dtMs: number): void {
    if (!this.pendingSpawns.length) return
    const remain: PendingSpawn[] = []
    for (const ps of this.pendingSpawns) {
      ps.ageMs += dtMs
      if (ps.ageMs >= ps.delayMs) {
        this.instantiateEnemy(ps, ps.wave, ps.seq, ps.hpMul, ps.elite)
      } else {
        remain.push(ps)
      }
    }
    this.pendingSpawns = remain
  }

  private spawnReinforcements(mode: SpawnMode = 'standard'): void {
    this.waveElapsedMs = 0
    this.lastSpawnMode = mode
    // Day3：增援与首波共用同一房间生命计算（含章节插值），每波 +10%（不再漏章节倍率）。
    const hpMul = enemyHpMultiplier(this.room.chapter, this.room.index, this.wave, this.hpTuning)
    const cols = this.room.grid[0]?.length ?? 30
    const rows = this.room.grid.length ?? 17
    const plan =
      mode === 'ambush'
        ? planAmbushSpawns(this.baseSpawns, this.player.x, this.player.y, cols, rows, this.room.canWalk.bind(this.room))
        : planReinforcementSpawns(this.baseSpawns, this.player.x, this.player.y, cols, rows)

    let i = 0
    for (const raw of plan) {
      const type = normalizeEnemyType(raw.type)
      if (isBossType(type)) continue
      if (mode === 'standard') {
        this.instantiateEnemy({x: raw.x, y: raw.y, type}, this.wave, i, hpMul, false)
      } else {
        const elite =
          mode === 'elite_drop'
            ? i < (this.room.chapter >= 2 ? 2 : 1)
            : this.room.chapter >= 3 && this.wave === this.waveTotal
              ? i < 2
              : this.room.chapter >= 2 && i === 0
        const delayMs =
          mode === 'staggered'
            ? 500 + Math.floor(i / 2) * 380
            : mode === 'elite_drop'
              ? 700
              : 650
        this.pendingSpawns.push({
          x: raw.x, y: raw.y, type, hpMul, wave: this.wave, seq: i, elite, delayMs, ageMs: 0,
        })
      }
      i++
    }
    const label = mode === 'standard'
      ? `第 ${this.wave}/${this.waveTotal} 波`
      : `${SPAWN_MODE_LABELS[mode]} · 第 ${this.wave}/${this.waveTotal} 波`
    this.pushFx({kind: 'wave', x: this.player.x, y: this.player.y, text: label})
  }

  drainFx(): FxEvent[] {
    const out = this.fxEvents
    this.fxEvents = []
    return out
  }

  /** 战斗是否清场（试射永不判定清场）。 */
  isCleared(): boolean {
    if (this.mode === 'trial') return false
    if (!this.player.alive) return false
    if (this.wave < this.waveTotal) return false
    if (this.pendingSpawns.length > 0) return false
    const enemyAlive = this.enemies.some(e => !e.dead)
    const titanAlive = this.targets.some(t => t.kind === 'titan' && !t.dead)
    if (enemyAlive || titanAlive) return false
    const objective = (this.room as Room & {objective?: string}).objective
    if (objective === 'nodes' && this.targets.some(t => t.kind === 'node' && !t.dead)) return false
    return true
  }

  hasBoss(): boolean {
    return this.hasBossAlive()
  }

  aliveEnemyCount(): number {
    let n = 0
    for (const e of this.enemies) if (!e.dead) n++
    return n
  }

  boss(): EnemyState | null {
    return this.enemies.find(e => e.isBoss && !e.dead) ?? null
  }
}

function pointToSegmentDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1
  const dy = y2 - y1
  const lenSq = dx * dx + dy * dy
  if (lenSq <= 1e-6) return Math.hypot(px - x1, py - y1)
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq))
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t))
}

export {FIXED_DT}
