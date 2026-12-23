import type {Shot, Vec} from '../contracts'
import {
  ACCUMULATOR_BONUS, ACCUMULATOR_DELAY_MS, ACCUMULATOR_ELIGIBILITY_TTL_MS, BEACON_BONUS, BEACON_CD_MS, BEACON_MARK_MS, BEACON_RANGE,
  CURIO_BONUS_CAP, CURIO_BY_ID, FROST_WHEEL_IMMUNITY_MS, FROST_WHEEL_SLOW_MS, HEAT_TILE_MIN, HEAT_TILE_REDUCTION,
  LOOP_SEAL_BONUS, PHASE_FILM_MIN, PHASE_FILM_REDUCTION, PRISM_BONUS, REPAIR_BADGE_HEAL, RETURN_LENS_BONUS,
  TEMPO_WHEEL_CD_MS, TEMPO_WHEEL_COOLDOWN_MUL,
} from '../content/curios'
import type {EnemyState, FxEvent, PlayerDamageSource, PlayerState, TargetState} from './types'

/** 直接命中上下文：只有真实攻击段（非爆炸/黑洞/外部事件）的直接伤害才带。 */
export interface DirectHit {
  shot: Shot
  derived: boolean
  via: 'projectile' | 'beam' | 'arc' | 'field'
  /** 贯穿激光：按沿射线距离排序后的名次（0 起），只对敌人填充。 */
  rayRank?: number
  /** 本次光束是否该根主射的第一束直接贯穿激光（由 onBeamStart 判定）。 */
  prismEligible?: boolean
}

export interface CurioHost {
  readonly timeMs: number
  readonly curios: Set<string>
  readonly player: PlayerState
  readonly enemies: EnemyState[]
  readonly targets: TargetState[]
  readonly practice: boolean
  readonly mode: 'battle' | 'trial'
  readonly isBossRoom: boolean
  pushFx(ev: FxEvent): void
  lineOfSight(x1: number, y1: number, x2: number, y2: number): boolean
}

const COLOR = (id: string): string => CURIO_BY_ID[id]?.color ?? '#fde047'

/**
 * Day3 奇物扩充的运行时状态（每房间/试射独立实例）。
 * 只挂接既有成功事件；不产生新的攻击根、弹丸、触发、回流、爆炸或分裂。
 * 所有时钟都随 CombatSim.update 的模拟时间推进。
 */
export class CurioRuntime {
  // C01 静默蓄压器
  private quietMs = 0
  private accCharged = false
  /** 蓄压资格从属主射根：rootId → 资格回收时刻（ms）。后续主射不得改写前一根的资格。 */
  private accumulatorRoots = new Map<number, number>()
  // C02 跃迁信标
  private mark: {enemyId: string; until: number} | null = null
  private beaconCdUntil = -1
  // C03 偏振棱镜（每根主射第一束直接激光只判定一次）
  private prismRoots = new Set<number>()
  // C04 折返镜片 / C06 闭环校验片（按 emit 组消费首个直接命中）
  private lensConsumed = new Set<number>()
  private loopConsumed = new Set<number>()
  // C05 冷凝飞轮
  private frostRoots = new Set<number>()
  private slowAppliedAt = new Map<string, number>()
  // C08 遗址维修徽章
  private repairUsed = false
  // C09 节拍飞轮
  private tempoCharged = false
  private tempoCooldownMs = 0
  // C10 偏相护膜
  private filmUsed = false

  constructor(private readonly host: CurioHost) {}

  private has(id: string): boolean {
    return this.host.curios.has(id)
  }

  // 只读观测（测试/调试用）
  isAccumulatorCharged(): boolean { return this.accCharged }
  getAccumulatorQuietMs(): number { return this.quietMs }
  getBeaconMark(): string | null { return this.mark?.enemyId ?? null }
  isTempoCharged(): boolean { return this.tempoCharged }
  isPhaseFilmUsed(): boolean { return this.filmUsed }
  isRepairBadgeUsed(): boolean { return this.repairUsed }
  getSlowAppliedAt(enemyId: string): number | undefined { return this.slowAppliedAt.get(enemyId) }

  /** 每个模拟步推进奇物时钟（菜单/暂停不调用 update，因此不推进）。 */
  update(dtMs: number): void {
    if (this.accumulatorRoots.size > 0) {
      for (const [rootId, expiresAtMs] of this.accumulatorRoots) {
        if (this.host.timeMs > expiresAtMs) this.accumulatorRoots.delete(rootId)
      }
    }
    if (this.has('accumulator')) {
      if (this.host.player.alive) {
        this.quietMs += dtMs
        if (!this.accCharged && this.quietMs >= ACCUMULATOR_DELAY_MS - 1e-9) {
          this.accCharged = true
          this.host.pushFx({
            kind: 'curioReady', x: this.host.player.x, y: this.host.player.y, text: '蓄压', color: COLOR('accumulator'),
          })
        }
      }
    }
    if (this.has('tempoWheel') && this.tempoCooldownMs > 0) {
      this.tempoCooldownMs = Math.max(0, this.tempoCooldownMs - dtMs)
    }
    if (this.mark) {
      const alive = this.host.enemies.some(e => e.id === this.mark!.enemyId && !e.dead)
      if (!alive || this.host.timeMs > this.mark.until) this.mark = null
    }
  }

  /**
   * 成功付费主射：在 runtime.cast 之前调用（贯穿激光/电弧会同步命中）。
   * rootId 是该次主射即将建立的根 ID（由 runtime.peekNextRootId 预取）。
   * 蓄压资格绑到这一根上：第一枪在飞时第二枪开火不会清除第一枪的资格，旧根也不能吃新根的资格。
   */
  onPrimaryShot(rootId: number): {cooldownMul: number} {
    let cooldownMul = 1
    if (this.has('accumulator')) {
      this.quietMs = 0
      if (this.accCharged) {
        this.accCharged = false
        this.accumulatorRoots.set(rootId, this.host.timeMs + ACCUMULATOR_ELIGIBILITY_TTL_MS)
        this.host.pushFx({
          kind: 'curioProc', x: this.host.player.x, y: this.host.player.y, text: '蓄压', color: COLOR('accumulator'),
        })
      }
    }
    if (this.has('tempoWheel') && this.tempoCharged) {
      this.tempoCharged = false
      cooldownMul = TEMPO_WHEEL_COOLDOWN_MUL
      this.host.pushFx({
        kind: 'curioProc', x: this.host.player.x, y: this.host.player.y, text: '节拍', color: COLOR('tempoWheel'),
      })
    }
    return {cooldownMul}
  }

  /** runtime.cast 实际分配的根 ID 与预取不一致时的保护（正常恒等）。 */
  rebindAccumulatorRoot(fromRootId: number, toRootId: number): void {
    const expiresAtMs = this.accumulatorRoots.get(fromRootId)
    if (expiresAtMs === undefined) return
    this.accumulatorRoots.delete(fromRootId)
    if (toRootId > 0) this.accumulatorRoots.set(toRootId, expiresAtMs)
  }

  /** 冲刺真正结束（已落回可站立点）。标记视线内 96px 最近的非 Boss 敌人。 */
  onDashEnd(): void {
    if (!this.has('beacon')) return
    if (this.host.timeMs < this.beaconCdUntil) return
    const p = this.host.player
    let best: EnemyState | null = null
    let bestD = Infinity
    for (const e of this.host.enemies) {
      if (e.dead || e.isBoss) continue
      const d = Math.hypot(e.x - p.x, e.y - p.y)
      if (d > BEACON_RANGE || d >= bestD) continue
      if (!this.host.lineOfSight(p.x, p.y, e.x, e.y)) continue
      best = e
      bestD = d
    }
    if (!best) return
    this.mark = {enemyId: best.id, until: this.host.timeMs + BEACON_MARK_MS}
    this.beaconCdUntil = this.host.timeMs + BEACON_CD_MS
    this.host.pushFx({kind: 'curioMark', x: best.x, y: best.y, text: '信标', color: COLOR('beacon')})
  }

  /** 每次贯穿激光开始结算时调用：该根主射的第一束直接激光（只判定一次）返回 true。 */
  onBeamStart(shot: Shot): boolean {
    if (!this.has('polarPrism')) return false
    if (shot.originType !== 'muzzle') return false
    if (shot.node.chip.id !== 'laser') return false
    if (this.prismRoots.has(shot.rootId)) return false
    this.prismRoots.add(shot.rootId)
    return true
  }

  /**
   * 直接命中时的奇物加成：多个候选先相加、上限 +60%，返回小数倍率（0.35 = +35%）。
   * 消费类状态只在这里扣（同一击多个奇物可同时生效）。
   */
  bonusForDirectHit(enemy: EnemyState | null, _target: TargetState | null, hit: DirectHit, pos: Vec): number {
    let bonus = 0
    const procs: string[] = []
    const shot = hit.shot
    if (!hit.derived) {
      // C01：只认下一次成功付费主射的枪口直发；贯穿激光只给沿射线第一个敌人。
      if (this.has('accumulator') && shot.originType === 'muzzle' && this.accumulatorRoots.has(shot.rootId)) {
        const firstAlongRay = hit.via !== 'beam' || hit.rayRank === undefined || hit.rayRank === 0
        if (firstAlongRay) {
          this.accumulatorRoots.delete(shot.rootId)
          bonus += ACCUMULATOR_BONUS
          procs.push('accumulator')
        }
      }
      // C02：标记敌人身上的首个玩家直接命中。
      if (this.has('beacon') && enemy && this.mark && this.mark.enemyId === enemy.id && this.host.timeMs <= this.mark.until) {
        this.mark = null
        bonus += BEACON_BONUS
        procs.push('beacon')
      }
      // C03：该根第一束直接激光沿射线的第二个不同敌人。
      if (enemy && this.has('polarPrism') && hit.prismEligible && hit.rayRank === 1) {
        bonus += PRISM_BONUS
        procs.push('polarPrism')
      }
      // C04：每个根事件首次真实撞墙折返产生的子段，其首个直接命中。
      if (this.has('returnLens') && shot.via === 'wall' && shot.firstWall
        && shot.emitId !== undefined && !this.lensConsumed.has(shot.emitId)) {
        this.lensConsumed.add(shot.emitId)
        bonus += RETURN_LENS_BONUS
        procs.push('returnLens')
      }
      // C06：每个根事件首次实际扣费成功的回流执行，其首个直接命中。
      if (this.has('loopSeal') && shot.firstLoop && shot.emitId !== undefined && !this.loopConsumed.has(shot.emitId)) {
        this.loopConsumed.add(shot.emitId)
        bonus += LOOP_SEAL_BONUS
        procs.push('loopSeal')
      }
    }
    if (bonus > CURIO_BONUS_CAP) bonus = CURIO_BONUS_CAP
    for (const id of procs) {
      this.host.pushFx({kind: 'curioProc', x: pos.x, y: pos.y, text: shortName(id), color: COLOR(id)})
    }
    return bonus
  }

  /** C05：旋转飞刃直接命中（在护盾判定后、扣血前调用）。 */
  onBladeHit(enemy: EnemyState, hit: DirectHit): void {
    if (!this.has('frostWheel')) return
    if (hit.derived || hit.via !== 'projectile') return
    if (hit.shot.node.chip.id !== 'blade') return
    if (enemy.isBoss) return
    if (this.frostRoots.has(hit.shot.rootId)) return
    const last = this.slowAppliedAt.get(enemy.id)
    if (last !== undefined && this.host.timeMs - last < FROST_WHEEL_IMMUNITY_MS) return
    this.frostRoots.add(hit.shot.rootId)
    this.slowAppliedAt.set(enemy.id, this.host.timeMs)
    enemy.slowMs = FROST_WHEEL_SLOW_MS
    this.host.pushFx({kind: 'curioProc', x: enemy.x, y: enemy.y, text: shortName('frostWheel'), color: COLOR('frostWheel')})
  }

  /** C07 耐热陶片 / C10 偏相护膜：玩家实际受伤前的减免（无敌/冲刺/试射已由 hurtPlayer 提前返回）。 */
  modifyPlayerDamage(amount: number, source: PlayerDamageSource): number {
    let final = amount
    if (this.has('heatTile') && (source === 'hazard' || source === 'barrel')) {
      final = Math.max(HEAT_TILE_MIN, Math.round(final * (1 - HEAT_TILE_REDUCTION)))
      this.host.pushFx({
        kind: 'curioProc', x: this.host.player.x, y: this.host.player.y - 8, text: shortName('heatTile'), color: COLOR('heatTile'),
      })
    }
    if (this.has('phaseFilm') && source === 'bullet' && !this.filmUsed && !this.host.isBossRoom
      && this.host.mode === 'battle' && !this.host.practice) {
      this.filmUsed = true
      final = Math.max(PHASE_FILM_MIN, Math.round(final * (1 - PHASE_FILM_REDUCTION)))
      this.host.pushFx({
        kind: 'curioProc', x: this.host.player.x, y: this.host.player.y - 8, text: shortName('phaseFilm'), color: COLOR('phaseFilm'),
      })
    }
    return final
  }

  /** C08：目标被破坏（applyDamageToTarget 扣血到 0 后调用）。 */
  onTargetDestroyed(t: TargetState): boolean {
    if (!this.has('repairBadge') || this.repairUsed) return false
    if (this.host.mode !== 'battle' || this.host.practice || this.host.isBossRoom) return false
    const text = `${t.tag} ${t.id}`
    const laserControl = /laser/i.test(text) && /(control|ctrl)/i.test(text)
    const energyNode = t.kind === 'node' && !/boss[_\s-]?part/i.test(t.tag)
    if (!laserControl && !energyNode) return false
    this.repairUsed = true
    const p = this.host.player
    const before = p.hp
    p.hp = Math.min(p.maxHp, p.hp + REPAIR_BADGE_HEAL)
    if (p.hp > before) {
      this.host.pushFx({
        kind: 'curioHeal', x: p.x, y: p.y, text: `+${Math.round(p.hp - before)} HP`, color: COLOR('repairBadge'),
      })
    }
    return true
  }

  /** C09：破晓实际补弹装填完成 / 虚空实际排热或强制冷却恢复完成（有真实供能缺口）。 */
  onReloadComplete(): void { this.armTempo() }
  onHeatRecoverComplete(): void { this.armTempo() }

  private armTempo(): void {
    if (!this.has('tempoWheel')) return
    if (this.tempoCharged || this.tempoCooldownMs > 0) return
    this.tempoCharged = true
    this.tempoCooldownMs = TEMPO_WHEEL_CD_MS
    this.host.pushFx({
      kind: 'curioReady', x: this.host.player.x, y: this.host.player.y, text: '节拍', color: COLOR('tempoWheel'),
    })
  }

  /** 换枪：只清除节拍飞轮的蓄势；每房计次/冷却/已消费标记不重置。 */
  onWeaponSwitched(): void {
    this.tempoCharged = false
  }
}

function shortName(id: string): string {
  switch (id) {
    case 'accumulator': return '蓄压'
    case 'beacon': return '信标'
    case 'polarPrism': return '棱镜'
    case 'returnLens': return '折返'
    case 'frostWheel': return '冷凝'
    case 'loopSeal': return '闭环'
    case 'heatTile': return '陶片'
    case 'repairBadge': return '徽章'
    case 'tempoWheel': return '节拍'
    case 'phaseFilm': return '护膜'
    default: return CURIO_BY_ID[id]?.name ?? id
  }
}
