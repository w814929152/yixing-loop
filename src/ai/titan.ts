import type {EnemyState} from '../engine/types'
import type {EnemyAiCtx} from './enemies'

function contactCheck(e: EnemyState, ctx: EnemyAiCtx, mul = 1): boolean {
  if (ctx.practice || e.contactCdMs > 0) return false
  const {player} = ctx
  const dist = Math.hypot(player.x - e.x, player.y - e.y)
  if (dist < e.radius + player.radius + 4) {
    ctx.hurtPlayer(Math.round(e.def.contactDamage * mul), e.x, e.y)
    e.contactCdMs = e.def.contactCooldownMs
    return true
  }
  return false
}

function tickTimers(e: EnemyState, dtMs: number): void {
  if (e.contactCdMs > 0) e.contactCdMs = Math.max(0, e.contactCdMs - dtMs)
  if (e.fireCdMs > 0) e.fireCdMs = Math.max(0, e.fireCdMs - dtMs)
}

function canStartMove(e: EnemyState, ctx: EnemyAiCtx): boolean {
  if (ctx.practice || e.fireCdMs > 0) return false
  if (ctx.isOnScreen && !ctx.isOnScreen(e.x, e.y)) return false
  return true
}

/**
 * 第一章泰坦：守门者·幽瞳 ——「空间闪烁 · 折光法眼」
 * - 护盾由场上存活的供能节点维持（战斗层判定 shieldActive）。
 * - 移动：缓慢悬浮漂移，配合闪现拉扯。
 * - 4 招循环：
 *   0. 凝视激光（先追踪预警后锁定，可被墙/柱阻挡；二阶段升级三叉折光射线）
 *   1. 折光棱镜阵（慢速大光球 + 240ms 后错位半格高速细针弹）
 *   2. 缺口虚空圈（环绕玩家留出一个明确缺口方向的延迟预警圈）
 *   3. 空间闪现 + 落地星环（蓄力 450ms 后瞬移至合法侧翼/对侧点并释放星芒环弹）
 */
export function updateWarden(e: EnemyState, ctx: EnemyAiCtx): void {
  const {dtMs, player, timeMs} = ctx
  tickTimers(e, dtMs)
  const dx = player.x - e.x
  const dy = player.y - e.y
  const dist = Math.hypot(dx, dy) || 1
  const aim = Math.atan2(dy, dx)
  e.angle = aim
  e.phase += dtMs * 0.004
  const phase2 = e.hp <= e.maxHp * 0.5
  const bulletSpeed = e.def.bulletSpeed ?? 190
  const bulletDamage = e.def.bulletDamage ?? 9
  const state = e.aiState ?? 'idle'

  // 进行中的多帧状态机
  if (state === 'prism') {
    e.aiSubTimerMs = (e.aiSubTimerMs ?? 0) - dtMs
    if (e.aiSubTimerMs <= 0) {
      const n = phase2 ? 6 : 4
      const base = (e.aiBaseAngle ?? aim) + Math.PI / n
      for (let i = 0; i < n; i++) {
        const a = base + (i / n) * Math.PI * 2
        ctx.fireBullet(e, a, bulletSpeed * 1.48, bulletDamage, 3.8, '#f0abfc')
      }
      ctx.fx({kind: 'enemyShoot', x: e.x, y: e.y, color: '#f0abfc'})
      e.aiState = 'idle'
      e.fireCdMs = phase2 ? 1080 : 1500
    }
    contactCheck(e, ctx)
    return
  }

  if (state === 'blink') {
    e.windupMs = Math.max(0, e.windupMs - dtMs)
    if (e.windupMs <= 0) {
      // 优先瞬移到玩家反方向 ± 侧翼的合法点（距离玩家 190..250px）
      const away = Math.atan2(e.y - player.y, e.x - player.x)
      const candidates = [
        away + Math.PI,
        away + Math.PI * 0.62,
        away - Math.PI * 0.62,
        away + Math.PI * 0.35,
        away - Math.PI * 0.35,
        away,
      ]
      const radii = [225, 200, 250]
      let blinked = false
      if (ctx.teleportEnemy) {
        outer: for (const ang of candidates) {
          for (const rad of radii) {
            const tx = player.x + Math.cos(ang) * rad
            const ty = player.y + Math.sin(ang) * rad
            if (ctx.teleportEnemy(e, tx, ty)) {
              blinked = true
              break outer
            }
          }
        }
      }
      // 落地星环（即使因极端地形未能跳变，也会在当前位置释放以保持招式完整）
      const novaCount = phase2 ? 14 : 10
      const base = blinked ? timeMs * 0.001 : aim
      for (let i = 0; i < novaCount; i++) {
        const a = base + (i / novaCount) * Math.PI * 2
        ctx.fireBullet(e, a, bulletSpeed * 0.92, bulletDamage, 5, '#e879f9')
      }
      ctx.fx({kind: 'enemyShoot', x: e.x, y: e.y, color: '#e879f9'})
      e.aiState = 'idle'
      e.windupMs = 0
      e.fireCdMs = phase2 ? 1200 : 1650
    }
    contactCheck(e, ctx)
    return
  }

  // 空闲态：缓慢悬浮漂移（不同于锻炉逼近与裂冠中枢轨移）
  const speed = e.def.speed * (phase2 ? 1.25 : 0.9)
  const driftX = Math.cos(e.phase * 0.8) * 0.55 + (dist > 290 ? (dx / dist) * 0.5 : dist < 130 ? -(dx / dist) * 0.5 : 0)
  const driftY = Math.sin(e.phase * 1.15) * 0.65 + (dist > 290 ? (dy / dist) * 0.5 : dist < 130 ? -(dy / dist) * 0.5 : 0)
  const dl = Math.hypot(driftX, driftY)
  if (dl > 0.01 && speed > 0) {
    ctx.moveEnemy(e, (driftX / dl) * speed * dtMs / 1000, (driftY / dl) * speed * dtMs / 1000)
  }

  contactCheck(e, ctx)
  if (!canStartMove(e, ctx)) return

  const pattern = e.patternIndex % 4
  e.patternIndex++

  if (pattern === 0) {
    // 凝视激光：预警 750ms（前 530ms 追踪，最后 220ms 锁定方向），激活 360ms，可被墙/柱阻挡
    if (ctx.addBeam) {
      const offsets = phase2 ? [-0.28, 0, 0.28] : [0]
      for (const off of offsets) {
        ctx.addBeam({
          ownerId: e.id,
          x: e.x,
          y: e.y,
          angle: aim + off,
          length: 560,
          width: phase2 ? 15 : 18,
          color: '#e879f9',
          warnMs: 750,
          activeMs: 360,
          spinRate: 0,
          trackPlayer: off === 0,
          trackStopMs: 220,
          followOwner: true,
          hitWall: true,
          damage: phase2 ? 16 : 13,
        })
      }
      ctx.fx({kind: 'warning', x: e.x, y: e.y, color: '#e879f9'})
    } else {
      ctx.fireBullet(e, aim, bulletSpeed * 1.3, bulletDamage + 2, 6, '#e879f9')
    }
    e.fireCdMs = phase2 ? 1450 : 1950
  } else if (pattern === 1) {
    // 折光棱镜阵：第一段慢速大光球，240ms 后第二段错位高速细针
    const n = phase2 ? 6 : 4
    const base = aim
    for (let i = 0; i < n; i++) {
      const a = base + (i / n) * Math.PI * 2
      ctx.fireBullet(e, a, bulletSpeed * 0.68, bulletDamage, 7.2, '#c084fc')
    }
    ctx.fx({kind: 'enemyShoot', x: e.x, y: e.y, color: '#c084fc'})
    e.aiState = 'prism'
    e.aiBaseAngle = base
    e.aiSubTimerMs = 240
    e.fireCdMs = phase2 ? 1300 : 1750
  } else if (pattern === 2) {
    // 缺口虚空圈：环绕玩家布置延迟预警圈，刻意留出一个缺口方向供走位/冲刺逃生
    const totalSlots = phase2 ? 6 : 5
    const gapIndex = Math.floor(Math.abs(Math.sin(timeMs * 0.003 + e.patternIndex)) * totalSlots) % totalSlots
    const baseAngle = Math.atan2(e.y - player.y, e.x - player.x)
    const fireAt = timeMs + 900
    const ringRadius = 82
    for (let i = 0; i < totalSlots; i++) {
      if (i === gapIndex) continue
      const a = baseAngle + (i / totalSlots) * Math.PI * 2
      ctx.addWarning(
        player.x + Math.cos(a) * ringRadius,
        player.y + Math.sin(a) * ringRadius,
        42,
        fireAt,
        phase2 ? 16 : 14,
      )
    }
    ctx.fx({kind: 'warning', x: player.x, y: player.y, color: '#f0abfc'})
    e.fireCdMs = phase2 ? 1450 : 2000
  } else {
    // 空间闪现 + 落地星环
    e.aiState = 'blink'
    e.windupMs = 450
    ctx.fx({kind: 'warning', x: e.x, y: e.y, color: '#c084fc'})
    e.fireCdMs = phase2 ? 1650 : 2100
  }
}

/**
 * 第二章泰坦：锻炉巨像 ——「重装冲撞 · 拆解部件」
 * - forge_arm_l（左臂）→ 熔焰横扫（连续 9/12 发扇面扫射）
 * - forge_arm_r（右臂）→ 连环熔渣炮击（阶梯落点预警 + 爆炸溅射 4 颗熔渣弹）
 * - 核心始终保留 → 蒸汽重装冲锋（蓄力锁定直线路径带 → 高速冲撞；撞柱/墙触发 900ms 过热僵直！）
 * - 移动：重步稳步逼近，不后退放风筝。
 */
export function updateForge(e: EnemyState, ctx: EnemyAiCtx): void {
  const {dtMs, player, timeMs} = ctx
  tickTimers(e, dtMs)
  const dx = player.x - e.x
  const dy = player.y - e.y
  const dist = Math.hypot(dx, dy) || 1
  const aim = Math.atan2(dy, dx)
  e.phase += dtMs * 0.0035
  const phase2 = e.hp <= e.maxHp * 0.5
  const bulletSpeed = e.def.bulletSpeed ?? 190
  const bulletDamage = e.def.bulletDamage ?? 10
  const state = e.aiState ?? 'idle'

  // 左臂：熔焰横扫
  if (state === 'sweep') {
    e.aiSubTimerMs = (e.aiSubTimerMs ?? 0) - dtMs
    if (e.aiSubTimerMs <= 0) {
      const total = phase2 ? 12 : 9
      const step = e.aiStep ?? 0
      const dir = e.aiSpinDir ?? 1
      const t = total > 1 ? step / (total - 1) : 0.5
      const a = (e.aiBaseAngle ?? aim) + (t - 0.5) * 1.3 * dir
      e.angle = a
      ctx.fireBullet(e, a, bulletSpeed * 1.28, bulletDamage, 5.2, '#fb923c')
      ctx.fx({kind: 'enemyShoot', x: e.x, y: e.y, angle: a, color: '#fb923c'})
      e.aiStep = step + 1
      e.aiSubTimerMs = 90
      if (e.aiStep >= total) {
        e.aiState = 'idle'
        e.fireCdMs = phase2 ? 1150 : 1550
      }
    }
    contactCheck(e, ctx)
    return
  }

  // 核心：蓄力重装冲锋（锁定方向，渲染层绘制冲锋路径预警带）
  if (state === 'windup') {
    e.windupMs = Math.max(0, e.windupMs - dtMs)
    if (e.windupMs <= 0) {
      e.aiState = 'charge'
      e.aiTimerMs = 420
      e.windupMs = 0
    }
    contactCheck(e, ctx)
    return
  }

  // 核心：直线高速冲撞（检测是否撞柱/撞墙触发过热僵直 stun）
  if (state === 'charge') {
    const spd = phase2 ? 470 : 420
    const expected = spd * dtMs / 1000
    const beforeX = e.x
    const beforeY = e.y
    const dirX = e.aiDirX ?? Math.cos(e.angle)
    const dirY = e.aiDirY ?? Math.sin(e.angle)
    ctx.moveEnemy(e, dirX * expected, dirY * expected)
    const moved = Math.hypot(e.x - beforeX, e.y - beforeY)
    e.aiTimerMs = Math.max(0, (e.aiTimerMs ?? 0) - dtMs)
    contactCheck(e, ctx, 1.35)

    const hitObstacle = expected > 0.5 && moved < expected * 0.7
    if (hitObstacle) {
      // 撞到石柱或墙体：触发过热僵直，给玩家黄金输出窗口，并迸出 6 向碎屑弹
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.25
        ctx.fireBullet(e, a, bulletSpeed * 0.72, bulletDamage - 2, 4.5, '#fde047')
      }
      ctx.fx({kind: 'explosion', x: e.x, y: e.y, radius: 42, color: '#fb923c'})
      e.aiState = 'stun'
      e.aiTimerMs = 900
      e.aiDirX = 0
      e.aiDirY = 0
      return
    }
    if (e.aiTimerMs <= 0) {
      // 未撞墙正常刹停：落点震荡预警 + 二阶段/双臂全毁额外排热熔弹
      ctx.addWarning(e.x, e.y, 64, timeMs + 500, phase2 ? 17 : 14)
      const leftAlive = ctx.partAlive ? ctx.partAlive('forge_arm_l') : true
      const rightAlive = ctx.partAlive ? ctx.partAlive('forge_arm_r') : true
      if (phase2 || (!leftAlive && !rightAlive)) {
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + timeMs * 0.0005
          ctx.fireBullet(e, a, bulletSpeed * 0.85, bulletDamage, 5, '#f97316')
        }
      }
      ctx.fx({kind: 'enemyShoot', x: e.x, y: e.y, color: '#f97316'})
      e.aiState = 'recover'
      e.aiTimerMs = 380
      e.aiDirX = 0
      e.aiDirY = 0
    }
    return
  }

  // 过热僵直 stun（撞柱后停机散热）
  if (state === 'stun') {
    e.aiTimerMs = Math.max(0, (e.aiTimerMs ?? 0) - dtMs)
    if (e.aiTimerMs <= 0) {
      e.aiState = 'idle'
      e.fireCdMs = phase2 ? 1100 : 1450
    }
    return
  }

  // 短暂收招
  if (state === 'recover') {
    e.aiTimerMs = Math.max(0, (e.aiTimerMs ?? 0) - dtMs)
    if (e.aiTimerMs <= 0) {
      e.aiState = 'idle'
      e.fireCdMs = phase2 ? 1050 : 1450
    }
    contactCheck(e, ctx)
    return
  }

  // 空闲态：重步稳步逼近玩家（不后退放风筝）
  e.angle = aim
  const speed = e.def.speed * (phase2 ? 1.3 : 1)
  if (dist > e.radius + player.radius + 32 && speed > 0) {
    ctx.moveEnemy(e, (dx / dist) * speed * dtMs / 1000, (dy / dist) * speed * dtMs / 1000)
  }
  contactCheck(e, ctx)
  if (!canStartMove(e, ctx)) return

  const leftAlive = ctx.partAlive ? ctx.partAlive('forge_arm_l') : true
  const rightAlive = ctx.partAlive ? ctx.partAlive('forge_arm_r') : true
  const moves: ('sweep' | 'slag' | 'charge')[] = []
  if (leftAlive) moves.push('sweep')
  if (rightAlive) moves.push('slag')
  moves.push('charge')
  const move = moves[e.patternIndex % moves.length]
  e.patternIndex++

  if (move === 'sweep') {
    // 左臂：熔焰横扫
    e.aiState = 'sweep'
    e.aiBaseAngle = aim
    e.aiSpinDir = e.patternIndex % 2 === 0 ? 1 : -1
    e.aiStep = 0
    e.aiSubTimerMs = 0
  } else if (move === 'slag') {
    // 右臂：连环熔渣炮击（阶梯落点预警 + 爆炸溅射 4 颗慢速熔渣弹）
    const count = phase2 ? 5 : 4
    const nx = dx / dist
    const ny = dy / dist
    const startDist = Math.max(70, Math.min(dist * 0.7, 170))
    const stepDist = 66
    const splatter = {count: 4, speed: bulletSpeed * 0.68, damage: Math.max(6, bulletDamage - 2), color: '#f97316', radius: 4.5}
    for (let i = 0; i < count; i++) {
      const wx = e.x + nx * (startDist + i * stepDist) + (i === 0 ? 0 : Math.sin(i * 2.1 + timeMs * 0.001) * 28)
      const wy = e.y + ny * (startDist + i * stepDist) + (i === 0 ? 0 : Math.cos(i * 2.1 + timeMs * 0.001) * 28)
      const fireAt = timeMs + 760 + i * 200
      if (ctx.addWarningSplatter) {
        ctx.addWarningSplatter(wx, wy, 44, fireAt, phase2 ? 16 : 13, splatter, '#fb923c')
      } else {
        ctx.addWarning(wx, wy, 44, fireAt, phase2 ? 16 : 13)
      }
    }
    ctx.fx({kind: 'warning', x: player.x, y: player.y, color: '#fb923c'})
    e.fireCdMs = phase2 ? 1450 : 2000
  } else {
    // 核心：蒸汽重装冲锋
    e.aiState = 'windup'
    e.windupMs = 680
    e.aiDirX = dx / dist
    e.aiDirY = dy / dist
    ctx.fx({kind: 'warning', x: e.x, y: e.y, color: '#fb923c'})
    e.fireCdMs = phase2 ? 1350 : 1850
  }
}

/**
 * 第三章泰坦：裂冠核心 ——「恒星中枢 · 旋转日冕与坍缩」
 * - 护盾期由存活分裂核心维持，且每颗存活核心周期性协同朝玩家发射一对日冕弹。
 * - 移动：围绕出生中枢（spawnX, spawnY）做缓慢椭圆轨移。
 * - 4 招循环：
 *   0. 旋转日冕十字射线（4/6 条等角光束，预警 850ms 后旋转激活 1450ms）
 *   1. 双旋臂恒星涡流（连续 6/8 波顺+逆交错双螺旋弹幕）
 *   2. 太阳耀斑锁链（沿 Boss→玩家方向依次推进的 5/6 个链式预警圈）
 *   3. 双层新星脉冲（快外环 + 220ms 后错位半格慢内环）
 */
export function updateCorona(e: EnemyState, ctx: EnemyAiCtx): void {
  const {dtMs, player, timeMs} = ctx
  tickTimers(e, dtMs)
  const dx = player.x - e.x
  const dy = player.y - e.y
  const aim = Math.atan2(dy, dx)
  e.angle = aim
  e.phase += dtMs * 0.0045
  const phase2 = e.hp <= e.maxHp * 0.5
  const bulletSpeed = e.def.bulletSpeed ?? 200
  const bulletDamage = e.def.bulletDamage ?? 10
  const state = e.aiState ?? 'idle'

  // 分裂核心护盾协同攻击（与主招式冷却独立，鼓励优先击破分裂核心）
  if (!ctx.practice && ctx.getTargets && ctx.fireBulletAt) {
    if (e.coreAssistCdMs === undefined) e.coreAssistCdMs = 2200
    e.coreAssistCdMs -= dtMs
    if (e.coreAssistCdMs <= 0) {
      const cores = ctx.getTargets().filter(t => !t.dead && t.id.startsWith('corona_core_'))
      if (cores.length > 0) {
        const visible = ctx.isOnScreen ? ctx.isOnScreen(e.x, e.y) : true
        if (visible) {
          for (const c of cores) {
            const cAim = Math.atan2(player.y - c.y, player.x - c.x)
            ctx.fireBulletAt(c.x, c.y, cAim - 0.16, bulletSpeed * 0.9, Math.max(6, bulletDamage - 2), 4.8, '#7ef9ff')
            ctx.fireBulletAt(c.x, c.y, cAim + 0.16, bulletSpeed * 0.9, Math.max(6, bulletDamage - 2), 4.8, '#7ef9ff')
            ctx.fx({kind: 'enemyShoot', x: c.x, y: c.y, angle: cAim, color: '#7ef9ff'})
          }
        }
        e.coreAssistCdMs = phase2 ? 2200 : 2600
      } else {
        e.coreAssistCdMs = 1500
      }
    }
  }

  // 进行中的多帧状态机：双旋臂恒星涡流
  if (state === 'spiral') {
    e.aiSubTimerMs = (e.aiSubTimerMs ?? 0) - dtMs
    if (e.aiSubTimerMs <= 0) {
      const total = phase2 ? 8 : 6
      const step = e.aiStep ?? 0
      const base = e.aiBaseAngle ?? aim
      const arms = 3
      for (let i = 0; i < arms; i++) {
        const a1 = base + (i / arms) * Math.PI * 2 + step * 0.34
        const a2 = base + (i / arms) * Math.PI * 2 - step * 0.34 + Math.PI / arms
        ctx.fireBullet(e, a1, bulletSpeed * 0.94, bulletDamage, 4.6, '#fde047')
        ctx.fireBullet(e, a2, bulletSpeed * 0.88, bulletDamage, 4.6, '#fb923c')
      }
      ctx.fx({kind: 'enemyShoot', x: e.x, y: e.y, color: '#fde047'})
      e.aiStep = step + 1
      e.aiSubTimerMs = 140
      if (e.aiStep >= total) {
        e.aiState = 'idle'
        e.fireCdMs = phase2 ? 1200 : 1650
      }
    }
    contactCheck(e, ctx)
    return
  }

  // 进行中的多帧状态机：双层新星脉冲
  if (state === 'nova') {
    e.windupMs = Math.max(0, e.windupMs - dtMs)
    if ((e.aiStep ?? 0) === 0) {
      if (e.windupMs <= 0) {
        const n = phase2 ? 16 : 12
        const base = e.aiBaseAngle ?? aim
        for (let i = 0; i < n; i++) {
          ctx.fireBullet(e, base + (i / n) * Math.PI * 2, bulletSpeed * 1.18, bulletDamage, 5, '#fde047')
        }
        ctx.fx({kind: 'enemyShoot', x: e.x, y: e.y, color: '#fde047'})
        e.aiStep = 1
        e.aiSubTimerMs = 220
      }
    } else {
      e.aiSubTimerMs = (e.aiSubTimerMs ?? 0) - dtMs
      if (e.aiSubTimerMs <= 0) {
        const n = phase2 ? 16 : 12
        const base = (e.aiBaseAngle ?? aim) + Math.PI / n
        for (let i = 0; i < n; i++) {
          ctx.fireBullet(e, base + (i / n) * Math.PI * 2, bulletSpeed * 0.72, bulletDamage, 5.2, '#fbbf24')
        }
        ctx.fx({kind: 'enemyShoot', x: e.x, y: e.y, color: '#fbbf24'})
        e.aiState = 'idle'
        e.windupMs = 0
        e.fireCdMs = phase2 ? 1250 : 1700
      }
    }
    contactCheck(e, ctx)
    return
  }

  // 空闲态：围绕出生中枢（spawnX, spawnY）做缓慢椭圆轨移
  const speed = e.def.speed * (phase2 ? 1.2 : 1)
  if (speed > 0) {
    const cx = e.spawnX || 480
    const cy = e.spawnY || 272
    const targetX = cx + Math.cos(e.phase * 0.45) * 95
    const targetY = cy + Math.sin(e.phase * 0.45) * 55
    const odx = targetX - e.x
    const ody = targetY - e.y
    const od = Math.hypot(odx, ody)
    if (od > 2) {
      const step = Math.min(od, speed * dtMs / 1000)
      ctx.moveEnemy(e, (odx / od) * step, (ody / od) * step)
    }
  }
  contactCheck(e, ctx)
  if (!canStartMove(e, ctx)) return

  const pattern = e.patternIndex % 4
  e.patternIndex++

  if (pattern === 0) {
    // 旋转日冕十字射线：4 条（二阶段 6 条）等角光束，预警 850ms，旋转激活 1450ms
    if (ctx.addBeam) {
      const count = phase2 ? 6 : 4
      const spinDir = e.patternIndex % 2 === 0 ? 1 : -1
      const spinRate = (phase2 ? 0.68 : 0.55) * spinDir
      const base = aim + Math.PI / count
      for (let i = 0; i < count; i++) {
        ctx.addBeam({
          ownerId: e.id,
          x: e.x,
          y: e.y,
          angle: base + (i / count) * Math.PI * 2,
          length: 440,
          width: 14,
          color: '#fde047',
          warnMs: 850,
          activeMs: 1450,
          spinRate,
          followOwner: true,
          hitWall: false,
          damage: phase2 ? 15 : 12,
        })
      }
      ctx.fx({kind: 'warning', x: e.x, y: e.y, color: '#fde047'})
    } else {
      const n = phase2 ? 16 : 12
      for (let i = 0; i < n; i++) ctx.fireBullet(e, aim + (i / n) * Math.PI * 2, bulletSpeed * 0.9, bulletDamage, 5, '#fde047')
    }
    e.fireCdMs = phase2 ? 2500 : 2900
  } else if (pattern === 1) {
    // 双旋臂恒星涡流
    e.aiState = 'spiral'
    e.aiBaseAngle = aim
    e.aiStep = 0
    e.aiSubTimerMs = 0
  } else if (pattern === 2) {
    // 太阳耀斑锁链：沿 Boss→玩家射线推进的链式预警圈
    const count = phase2 ? 6 : 5
    const nx = Math.cos(aim)
    const ny = Math.sin(aim)
    for (let i = 0; i < count; i++) {
      const distOut = 95 + i * 68
      ctx.addWarning(
        e.x + nx * distOut,
        e.y + ny * distOut,
        42,
        timeMs + 780 + i * 150,
        phase2 ? 17 : 14,
      )
    }
    ctx.fx({kind: 'warning', x: player.x, y: player.y, color: '#fbbf24'})
    e.fireCdMs = phase2 ? 1500 : 1950
  } else {
    // 双层新星脉冲（500ms 蓄力 → 快外环 → 220ms 后慢内环）
    e.aiState = 'nova'
    e.aiStep = 0
    e.aiBaseAngle = aim
    e.windupMs = 500
    ctx.fx({kind: 'warning', x: e.x, y: e.y, color: '#fbbf24'})
    e.fireCdMs = phase2 ? 1650 : 2100
  }
}
