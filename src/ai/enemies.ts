import type {EnemyBeamState, EnemyState, FxEvent, PlayerState, Room} from '../engine/types'
import type {FlowField} from './flowfield'

export interface EnemyAiCtx {
  dtMs: number
  timeMs: number
  room: Room
  player: PlayerState
  enemies: EnemyState[]
  flow: FlowField
  practice: boolean
  shieldActive: boolean
  /** 敌人移动（内部处理碰撞；飞行单位忽略坑） */
  moveEnemy(e: EnemyState, dx: number, dy: number): void
  hurtPlayer(amount: number, fromX: number, fromY: number): void
  fireBullet(e: EnemyState, angle: number, speed: number, damage: number, radius?: number, color?: string): void
  addWarning(x: number, y: number, radius: number, fireAt: number, damage: number): void
  fx(ev: FxEvent): void
  lineOfSight(x1: number, y1: number, x2: number, y2: number): boolean
  /** 泰坦部件是否仍存活（锻炉机械臂 forge_arm_l / forge_arm_r 等；缺省视为存活） */
  partAlive?(id: string): boolean
  /**
   * 该点是否在当前镜头可见范围内（跟随玩家、限制在地图内的 960×540 视口，可留边缘余量）。
   * 缺省视为可见（旧调用/小房间行为不变）。跨屏房里屏外远程怪先靠近取得可见性再开火。
   */
  isOnScreen?(x: number, y: number, margin?: number): boolean
  /** Boss 专用原语：发射带预警与旋转能力的敌方激光 */
  addBeam?(beam: Omit<EnemyBeamState, 'id' | 'warnTotalMs'>): void
  /** Boss 专用原语：从指定坐标发射弹丸（如裂冠分裂核心协同射击） */
  fireBulletAt?(x: number, y: number, angle: number, speed: number, damage: number, radius?: number, color?: string): void
  /** Boss 专用原语：带落地溅射弹的延迟落点预警 */
  addWarningSplatter?(
    x: number,
    y: number,
    radius: number,
    fireAt: number,
    damage: number,
    splatter: {count: number; speed: number; damage: number; color: string; radius?: number},
    color?: string,
  ): void
  /** Boss 专用原语：合法性校验后瞬移敌人 */
  teleportEnemy?(e: EnemyState, x: number, y: number): boolean
  /** Boss 专用原语：读取当前房间所有目标实体（供分裂核心等联动） */
  getTargets?(): {id: string; tag: string; x: number; y: number; dead: boolean}[]
}

/** 近战爬行者：走 BFS 流场，可过桥，接触伤害。 */
export function updateCrawler(e: EnemyState, ctx: EnemyAiCtx): void {
  const {dtMs, player, room} = ctx
  if (e.contactCdMs > 0) e.contactCdMs -= dtMs
  const dx = player.x - e.x
  const dy = player.y - e.y
  const dist = Math.hypot(dx, dy)
  e.angle = Math.atan2(dy, dx)
  e.phase += dtMs * 0.012
  const speed = e.def.speed * (e.elite ? 1.15 : 1)
  if (e.elite && e.fireCdMs > 0) e.fireCdMs -= dtMs
  if (dist > e.radius + player.radius + 1) {
    // 直接贴近时直线追击（同格/邻格），否则沿流场走
    if (dist < 64) {
      ctx.moveEnemy(e, (dx / dist) * speed * dtMs / 1000, (dy / dist) * speed * dtMs / 1000)
    } else {
      const p = ctx.flow.nextPoint(e.x, e.y)
      if (p) {
        const nx = p.x - e.x
        const ny = p.y - e.y
        const l = Math.hypot(nx, ny) || 1
        ctx.moveEnemy(e, (nx / l) * speed * dtMs / 1000, (ny / l) * speed * dtMs / 1000)
      } else if (room.canWalk(e.x, e.y)) {
        // 流场无路（罕见）：朝玩家方向试探，由碰撞挡住
        ctx.moveEnemy(e, (dx / dist) * speed * dtMs / 1000, (dy / dist) * speed * dtMs / 1000)
      }
    }
  }
  if (!ctx.practice && e.contactCdMs <= 0 && dist < e.radius + player.radius + 4) {
    ctx.hurtPlayer(e.def.contactDamage + (e.elite ? 3 : 0), e.x, e.y)
    e.contactCdMs = e.def.contactCooldownMs
  }
  // 近战精英：周期性向外释放 6 发金色星芒冲击弹幕
  if (e.elite && !ctx.practice && e.fireCdMs <= 0 && dist < 300) {
    const visible = ctx.isOnScreen ? ctx.isOnScreen(e.x, e.y) : true
    if (visible) {
      const baseAng = e.angle
      for (let i = 0; i < 6; i++) {
        ctx.fireBullet(e, baseAng + (i * Math.PI * 2) / 6, 155, 7, 5, '#fbbf24')
      }
      e.fireCdMs = 3000
      ctx.fx({kind: 'enemyShoot', x: e.x, y: e.y, angle: baseAng, color: '#fbbf24'})
    } else {
      e.fireCdMs = 200
    }
  }
}

/**
 * 飞行远程：可越坑，保持距离并射击。
 * v1.5 地形联动：视线被柱子/墙/可破坏掩体挡住时，主动靠近并侧移绕角以重新取得射线；
 * 有视线时保持 keepRange 并环绕，被逼近则后撤 —— 掩体会真实改变它的站位与开火时机。
 */
export function updateSpitter(e: EnemyState, ctx: EnemyAiCtx): void {
  const {dtMs, player} = ctx
  if (e.contactCdMs > 0) e.contactCdMs -= dtMs
  if (e.fireCdMs > 0) e.fireCdMs -= dtMs
  const dx = player.x - e.x
  const dy = player.y - e.y
  const dist = Math.hypot(dx, dy) || 1
  e.angle = Math.atan2(dy, dx)
  e.phase += dtMs * 0.006
  const keep = e.def.keepRange ?? 190
  const speed = e.def.speed * (e.elite ? 1.12 : 1)
  const nx = dx / dist
  const ny = dy / dist
  const sign = (e.id.length % 2 === 0) ? 1 : -1
  const los = ctx.lineOfSight(e.x, e.y, player.x, player.y)
  // 跨屏房：屏外（或只在远处）时不直接开火，先朝玩家靠近；小房间全图可见 → visible 恒为 true，逻辑不变
  const visible = ctx.isOnScreen ? ctx.isOnScreen(e.x, e.y) : true
  let vx = 0
  let vy = 0
  if (!visible) {
    // 屏外：先靠近（有遮挡时仍保留侧移绕角，避免顶在柱子上）
    if (los) { vx = nx; vy = ny } else { vx = nx - ny * sign * 0.35; vy = ny + nx * sign * 0.35 }
  } else if (!los) {
    // 视线被地形遮挡：贴近 + 侧向绕行，而不是原地空转
    vx = nx - ny * sign * 0.55
    vy = ny + nx * sign * 0.55
  } else if (dist > keep + 55) {
    vx = nx
    vy = ny
  } else if (dist < keep - 45) {
    vx = -nx
    vy = -ny
  } else {
    // 绕玩家缓慢环绕
    vx = -ny * sign * 0.8
    vy = nx * sign * 0.8
  }
  const vl = Math.hypot(vx, vy)
  if (vl > 1) { vx /= vl; vy /= vl }
  ctx.moveEnemy(e, vx * speed * dtMs / 1000, vy * speed * dtMs / 1000)

  if (!ctx.practice && e.fireCdMs <= 0 && dist < 460) {
    if (los && visible) {
      const ang = Math.atan2(dy, dx)
      if (e.elite) {
        for (const off of [-0.24, 0, 0.24]) {
          ctx.fireBullet(e, ang + off, e.def.bulletSpeed ?? 215, e.def.bulletDamage ?? 7, 5, '#fde047')
        }
        e.fireCdMs = (e.def.fireIntervalMs ?? 1700) * 0.85
        ctx.fx({kind: 'enemyShoot', x: e.x, y: e.y, angle: ang, color: '#fde047'})
      } else {
        ctx.fireBullet(e, ang, e.def.bulletSpeed ?? 215, e.def.bulletDamage ?? 7, 4.5, '#fb7185')
        e.fireCdMs = e.def.fireIntervalMs ?? 1700
        ctx.fx({kind: 'enemyShoot', x: e.x, y: e.y, angle: ang, color: '#fb7185'})
      }
    } else {
      // 被遮挡或屏外：暂缓开火，继续靠近/绕角后重试
      e.fireCdMs = 120
    }
  }
}

// ─────────────────────────────────────────────────────────────
// 普通怪特异化招式（第 2/3 章）。数值集中在这里，便于试玩校准。
// 首章教学怪 crawler / spitter 的既有逻辑保持原样。
// 约定：所有新增主动招式只在 isOnScreen 可见时起手/预警；时间单位为 ms / px / rad。
// ─────────────────────────────────────────────────────────────

/** 蚀甲蛛机：短前摇扑跃，扑空后短僵直。 */
export const SPIDER_POUNCE = {
  windupMs: 340, dashMs: 180, speed: 420, recoverMs: 380, cooldownMs: 900,
  minRange: 55, range: 150, eliteCooldownMul: 0.85,
} as const

/** 长矛守卫：中距蓄力直线冲锋，遇墙/坑边缘停下。 */
export const SPEAR_CHARGE = {
  windupMs: 520, dashMs: 320, speed: 500, recoverMs: 500, cooldownMs: 1300,
  minRange: 100, range: 300, eliteCooldownMul: 0.85,
} as const

/** 爆裂虫：贴近后引信自爆；被击杀时短引信亡语爆裂。 */
export const BOMBER_FUSE = {
  fuseMs: 700, blastRadius: 56, blastDamage: 16, triggerDist: 58,
  deathRadius: 40, deathDamage: 10, deathDelayMs: 320,
} as const

/** 哨戒炮台：双管交叉双发（±0.07rad）。 */
export const TURRET_BURST = {
  intervalMs: 1800, bulletSpeed: 235, damageEach: 5, spread: 0.07, range: 440, eliteIntervalMul: 0.85,
} as const

/** 棱晶哨兵：偶数轮十字、奇数轮 X 的 4 向折光弹。 */
export const PRISM_REFRACT = {
  intervalMs: 1900, bulletSpeed: 215, damageEach: 5, range: 440, eliteIntervalMul: 0.85,
} as const

/** 迫击炮台：红圈落点轰炸（瞄准玩家当前位置，950ms 后落地）。 */
export const MORTAR_SHELL = {
  intervalMs: 2600, delayMs: 950, radius: 52, damage: 12, range: 440, eliteIntervalMul: 0.85,
} as const

/** 持盾卫士：来自正面扇形内的直接子弹只造成 25% 伤害；绕背/爆炸/激光/黑洞不在此列。 */
export const SHIELDER_GUARD = {
  frontArcCos: 0.5, // ±60° 正面扇形
  frontDamageMul: 0.25,
  turnRate: 2.4, // rad/s，玩家可绕侧/绕背
} as const

function aiVisible(e: EnemyState, ctx: EnemyAiCtx): boolean {
  return ctx.isOnScreen ? ctx.isOnScreen(e.x, e.y) : true
}

function aiContact(e: EnemyState, ctx: EnemyAiCtx): boolean {
  const p = ctx.player
  const d = Math.hypot(p.x - e.x, p.y - e.y)
  if (ctx.practice || e.contactCdMs > 0 || d >= e.radius + p.radius + 4) return false
  ctx.hurtPlayer(e.def.contactDamage + (e.elite ? 3 : 0), e.x, e.y)
  e.contactCdMs = e.def.contactCooldownMs
  return true
}

/** 与 updateCrawler 相同的 BFS 追击；不负责转向与接触结算。 */
function aiChase(e: EnemyState, ctx: EnemyAiCtx, speed: number): void {
  const {dtMs, player, room} = ctx
  const dx = player.x - e.x
  const dy = player.y - e.y
  const dist = Math.hypot(dx, dy)
  if (dist <= e.radius + player.radius + 1) return
  if (dist < 64) {
    ctx.moveEnemy(e, (dx / dist) * speed * dtMs / 1000, (dy / dist) * speed * dtMs / 1000)
    return
  }
  const p = ctx.flow.nextPoint(e.x, e.y)
  if (p) {
    const nx = p.x - e.x
    const ny = p.y - e.y
    const l = Math.hypot(nx, ny) || 1
    ctx.moveEnemy(e, (nx / l) * speed * dtMs / 1000, (ny / l) * speed * dtMs / 1000)
  } else if (room.canWalk(e.x, e.y)) {
    ctx.moveEnemy(e, (dx / dist) * speed * dtMs / 1000, (dy / dist) * speed * dtMs / 1000)
  }
}

/** 近战精英共用的 6 发金色星芒弹幕（与旧 updateCrawler 的精英逻辑逐项一致）。 */
function aiMeleeEliteBurst(e: EnemyState, ctx: EnemyAiCtx): void {
  if (!e.elite) return
  if (e.fireCdMs > 0) e.fireCdMs -= ctx.dtMs
  if (ctx.practice || e.fireCdMs > 0) return
  const dist = Math.hypot(ctx.player.x - e.x, ctx.player.y - e.y)
  if (dist >= 300) return
  if (!aiVisible(e, ctx)) {
    e.fireCdMs = 200
    return
  }
  const baseAng = e.angle
  for (let i = 0; i < 6; i++) {
    ctx.fireBullet(e, baseAng + (i * Math.PI * 2) / 6, 155, 7, 5, '#fbbf24')
  }
  e.fireCdMs = 3000
  ctx.fx({kind: 'enemyShoot', x: e.x, y: e.y, angle: baseAng, color: '#fbbf24'})
}

/** 蚀甲蛛机：流场追击；靠近后蓄力扑跃，扑空/撞墙/到时限后短暂僵直。 */
export function updateSpider(e: EnemyState, ctx: EnemyAiCtx): void {
  const {dtMs, player} = ctx
  if (e.contactCdMs > 0) e.contactCdMs -= dtMs
  const dx = player.x - e.x
  const dy = player.y - e.y
  const dist = Math.hypot(dx, dy) || 1
  const state = e.aiState ?? 'idle'
  if (state === 'windup') {
    e.windupMs = Math.max(0, e.windupMs - dtMs)
    if (e.windupMs <= 0) {
      e.aiState = 'dash'
      e.aiTimerMs = SPIDER_POUNCE.dashMs
    }
  } else if (state === 'dash') {
    const beforeX = e.x
    const beforeY = e.y
    const spd = SPIDER_POUNCE.speed
    ctx.moveEnemy(e, (e.aiDirX ?? 0) * spd * dtMs / 1000, (e.aiDirY ?? 0) * spd * dtMs / 1000)
    const moved = Math.hypot(e.x - beforeX, e.y - beforeY)
    e.aiTimerMs = Math.max(0, (e.aiTimerMs ?? 0) - dtMs)
    const hit = aiContact(e, ctx)
    if (hit || e.aiTimerMs <= 0 || moved < spd * dtMs / 1000 * 0.85) {
      e.aiState = 'recover'
      e.aiTimerMs = SPIDER_POUNCE.recoverMs
      e.windupMs = 0
    }
  } else if (state === 'recover') {
    e.windupMs = 0
    e.aiTimerMs = Math.max(0, (e.aiTimerMs ?? 0) - dtMs)
    if (e.aiTimerMs <= 0) {
      e.aiState = 'idle'
      e.aiCooldownMs = SPIDER_POUNCE.cooldownMs * (e.elite ? SPIDER_POUNCE.eliteCooldownMul : 1)
    }
  } else {
    e.aiState = 'idle'
    e.angle = Math.atan2(dy, dx)
    e.phase += dtMs * 0.012
    if ((e.aiCooldownMs ?? 0) > 0) e.aiCooldownMs = Math.max(0, (e.aiCooldownMs ?? 0) - dtMs)
    if ((e.aiCooldownMs ?? 0) <= 0 && dist >= SPIDER_POUNCE.minRange && dist <= SPIDER_POUNCE.range
      && aiVisible(e, ctx) && ctx.lineOfSight(e.x, e.y, player.x, player.y)) {
      e.aiState = 'windup'
      e.windupMs = SPIDER_POUNCE.windupMs
      e.aiDirX = dx / dist
      e.aiDirY = dy / dist
      e.angle = Math.atan2(dy, dx)
    } else {
      aiChase(e, ctx, e.def.speed * (e.elite ? 1.15 : 1))
      aiContact(e, ctx)
    }
  }
  aiMeleeEliteBurst(e, ctx)
}

/** 长矛守卫：中距锁定方向蓄力冲锋，冲刺线被墙/坑边缘/命中挡下后收招。 */
export function updateSpear(e: EnemyState, ctx: EnemyAiCtx): void {
  const {dtMs, player} = ctx
  if (e.contactCdMs > 0) e.contactCdMs -= dtMs
  const dx = player.x - e.x
  const dy = player.y - e.y
  const dist = Math.hypot(dx, dy) || 1
  const state = e.aiState ?? 'idle'
  if (state === 'windup') {
    e.windupMs = Math.max(0, e.windupMs - dtMs)
    if (e.windupMs <= 0) {
      e.aiState = 'dash'
      e.aiTimerMs = SPEAR_CHARGE.dashMs
    }
  } else if (state === 'dash') {
    const beforeX = e.x
    const beforeY = e.y
    const spd = SPEAR_CHARGE.speed
    ctx.moveEnemy(e, (e.aiDirX ?? 0) * spd * dtMs / 1000, (e.aiDirY ?? 0) * spd * dtMs / 1000)
    const moved = Math.hypot(e.x - beforeX, e.y - beforeY)
    e.aiTimerMs = Math.max(0, (e.aiTimerMs ?? 0) - dtMs)
    const hit = aiContact(e, ctx)
    if (hit || e.aiTimerMs <= 0 || moved < spd * dtMs / 1000 * 0.85) {
      e.aiState = 'recover'
      e.aiTimerMs = SPEAR_CHARGE.recoverMs
      e.windupMs = 0
    }
  } else if (state === 'recover') {
    e.windupMs = 0
    e.aiTimerMs = Math.max(0, (e.aiTimerMs ?? 0) - dtMs)
    if (e.aiTimerMs <= 0) {
      e.aiState = 'idle'
      e.aiCooldownMs = SPEAR_CHARGE.cooldownMs * (e.elite ? SPEAR_CHARGE.eliteCooldownMul : 1)
    }
  } else {
    e.aiState = 'idle'
    e.angle = Math.atan2(dy, dx)
    e.phase += dtMs * 0.012
    if ((e.aiCooldownMs ?? 0) > 0) e.aiCooldownMs = Math.max(0, (e.aiCooldownMs ?? 0) - dtMs)
    if ((e.aiCooldownMs ?? 0) <= 0 && dist >= SPEAR_CHARGE.minRange && dist <= SPEAR_CHARGE.range
      && aiVisible(e, ctx) && ctx.lineOfSight(e.x, e.y, player.x, player.y)) {
      e.aiState = 'windup'
      e.windupMs = SPEAR_CHARGE.windupMs
      e.aiDirX = dx / dist
      e.aiDirY = dy / dist
      e.angle = Math.atan2(dy, dx)
    } else {
      aiChase(e, ctx, e.def.speed * (e.elite ? 1.15 : 1))
      aiContact(e, ctx)
    }
  }
  aiMeleeEliteBurst(e, ctx)
}

/** 爆裂虫：高速贴近后停下引信自爆（addWarning 红圈 700ms）；引信期间被击杀沿用已有预警。 */
export function updateBomber(e: EnemyState, ctx: EnemyAiCtx): void {
  const {dtMs, player} = ctx
  if (e.contactCdMs > 0) e.contactCdMs -= dtMs
  const dx = player.x - e.x
  const dy = player.y - e.y
  const dist = Math.hypot(dx, dy) || 1
  if (e.aiState === 'fuse') {
    e.windupMs = Math.max(0, e.windupMs - dtMs)
    if (e.windupMs <= 0) {
      e.windupMs = 0
      e.hp = 0
      e.dead = true
      return
    }
  } else {
    e.angle = Math.atan2(dy, dx)
    e.phase += dtMs * 0.018
    if (aiVisible(e, ctx) && dist <= BOMBER_FUSE.triggerDist) {
      e.aiState = 'fuse'
      e.windupMs = BOMBER_FUSE.fuseMs
      e.aiDirX = 0
      e.aiDirY = 0
      ctx.addWarning(e.x, e.y, BOMBER_FUSE.blastRadius, ctx.timeMs + BOMBER_FUSE.fuseMs, BOMBER_FUSE.blastDamage)
    } else {
      aiChase(e, ctx, e.def.speed * (e.elite ? 1.15 : 1))
      aiContact(e, ctx)
    }
  }
  aiMeleeEliteBurst(e, ctx)
}

/** 持盾卫士：缓慢转向玩家（可被绕侧/绕背），正面减伤在 sim.applyDamageToEnemy 统一结算。 */
export function updateShielder(e: EnemyState, ctx: EnemyAiCtx): void {
  const {dtMs, player} = ctx
  if (e.contactCdMs > 0) e.contactCdMs -= dtMs
  const targetAng = Math.atan2(player.y - e.y, player.x - e.x)
  if (e.aiState === undefined) {
    e.aiState = 'idle'
    e.angle = targetAng // 首次出现时先朝向玩家，之后按 turnRate 慢转
  } else {
    let diff = targetAng - e.angle
    diff = Math.atan2(Math.sin(diff), Math.cos(diff))
    const maxTurn = SHIELDER_GUARD.turnRate * dtMs / 1000
    e.angle += Math.max(-maxTurn, Math.min(maxTurn, diff))
  }
  e.phase += dtMs * 0.012
  aiChase(e, ctx, e.def.speed * (e.elite ? 1.15 : 1))
  aiContact(e, ctx)
  aiMeleeEliteBurst(e, ctx)
}

function aiTickedRanged(e: EnemyState, ctx: EnemyAiCtx): void {
  if (e.contactCdMs > 0) e.contactCdMs -= ctx.dtMs
  if (e.fireCdMs > 0) e.fireCdMs -= ctx.dtMs
}

/** 飞行远程共用的站位/绕掩体逻辑（与 updateSpitter 相同，含 isOnScreen 屏外靠近）。 */
function aiMoveRanged(e: EnemyState, ctx: EnemyAiCtx, keep: number): {dx: number; dy: number; dist: number; ang: number; los: boolean; visible: boolean} {
  const {dtMs, player} = ctx
  const dx = player.x - e.x
  const dy = player.y - e.y
  const dist = Math.hypot(dx, dy) || 1
  e.angle = Math.atan2(dy, dx)
  e.phase += dtMs * 0.006
  const speed = e.def.speed * (e.elite ? 1.12 : 1)
  const nx = dx / dist
  const ny = dy / dist
  const sign = (e.id.length % 2 === 0) ? 1 : -1
  const los = ctx.lineOfSight(e.x, e.y, player.x, player.y)
  const visible = aiVisible(e, ctx)
  let vx = 0
  let vy = 0
  if (!visible) {
    if (los) { vx = nx; vy = ny } else { vx = nx - ny * sign * 0.35; vy = ny + nx * sign * 0.35 }
  } else if (!los) {
    vx = nx - ny * sign * 0.55
    vy = ny + nx * sign * 0.55
  } else if (dist > keep + 55) {
    vx = nx
    vy = ny
  } else if (dist < keep - 45) {
    vx = -nx
    vy = -ny
  } else {
    vx = -ny * sign * 0.8
    vy = nx * sign * 0.8
  }
  const vl = Math.hypot(vx, vy)
  if (vl > 1) { vx /= vl; vy /= vl }
  ctx.moveEnemy(e, vx * speed * dtMs / 1000, vy * speed * dtMs / 1000)
  return {dx, dy, dist, ang: Math.atan2(dy, dx), los, visible}
}

/** 远程精英共用的 3 连金色扇形弹（原 updateSpitter 的精英招式）。 */
function aiEliteRangedFan(e: EnemyState, ctx: EnemyAiCtx, ang: number): void {
  for (const off of [-0.24, 0, 0.24]) {
    ctx.fireBullet(e, ang + off, e.def.bulletSpeed ?? 215, e.def.bulletDamage ?? 7, 5, '#fde047')
  }
}

/** 哨戒炮台：双管交叉双发 ±0.07rad，每发 5 伤害；精英额外 3 连金扇。 */
export function updateTurret(e: EnemyState, ctx: EnemyAiCtx): void {
  aiTickedRanged(e, ctx)
  const info = aiMoveRanged(e, ctx, e.def.keepRange ?? 205)
  if (ctx.practice || e.fireCdMs > 0) return
  if (info.dist > TURRET_BURST.range) return
  if (!info.visible || !info.los) { e.fireCdMs = 120; return }
  for (const off of [-TURRET_BURST.spread, TURRET_BURST.spread]) {
    ctx.fireBullet(e, info.ang + off, TURRET_BURST.bulletSpeed, TURRET_BURST.damageEach, 4.5, '#f0a63b')
  }
  if (e.elite) aiEliteRangedFan(e, ctx, info.ang)
  e.fireCdMs = TURRET_BURST.intervalMs * (e.elite ? TURRET_BURST.eliteIntervalMul : 1)
  e.patternIndex++
  ctx.fx({kind: 'enemyShoot', x: e.x, y: e.y, angle: info.ang, color: '#f0a63b'})
}

/** 棱晶哨兵：偶数轮十字、奇数轮 X 的 4 向折光弹；精英额外 3 连金扇。 */
export function updatePrism(e: EnemyState, ctx: EnemyAiCtx): void {
  aiTickedRanged(e, ctx)
  const info = aiMoveRanged(e, ctx, e.def.keepRange ?? 200)
  if (ctx.practice || e.fireCdMs > 0) return
  if (info.dist > PRISM_REFRACT.range) return
  if (!info.visible || !info.los) { e.fireCdMs = 120; return }
  const base = e.patternIndex % 2 === 0 ? 0 : Math.PI / 4
  for (let k = 0; k < 4; k++) {
    ctx.fireBullet(e, base + k * Math.PI / 2, PRISM_REFRACT.bulletSpeed, PRISM_REFRACT.damageEach, 4.5, '#58f2ff')
  }
  if (e.elite) aiEliteRangedFan(e, ctx, info.ang)
  e.patternIndex++
  e.fireCdMs = PRISM_REFRACT.intervalMs * (e.elite ? PRISM_REFRACT.eliteIntervalMul : 1)
  ctx.fx({kind: 'enemyShoot', x: e.x, y: e.y, angle: info.ang, color: '#58f2ff'})
}

/** 迫击炮台：在玩家当前位置挂红圈预警，950ms 后范围轰炸；不开屏外炮。 */
export function updateMortar(e: EnemyState, ctx: EnemyAiCtx): void {
  aiTickedRanged(e, ctx)
  const info = aiMoveRanged(e, ctx, e.def.keepRange ?? 220)
  if (ctx.practice || e.fireCdMs > 0) return
  if (info.dist > MORTAR_SHELL.range) return
  if (!info.visible) { e.fireCdMs = 120; return }
  const tx = ctx.player.x
  const ty = ctx.player.y
  ctx.addWarning(tx, ty, MORTAR_SHELL.radius, ctx.timeMs + MORTAR_SHELL.delayMs, MORTAR_SHELL.damage)
  if (e.elite) aiEliteRangedFan(e, ctx, info.ang)
  e.fireCdMs = MORTAR_SHELL.intervalMs * (e.elite ? MORTAR_SHELL.eliteIntervalMul : 1)
  e.patternIndex++
  ctx.fx({kind: 'enemyShoot', x: e.x, y: e.y, angle: info.ang, color: '#ff6454'})
}
