import {describe, expect, it} from 'vitest'
import {createRoom, stepWorld} from '../src/world/index'
import {CombatSim} from '../src/engine/sim'
import {FIXED_DT, type InputFrame} from '../src/engine/types'
import {slotsOf} from './fixtures'
import {CHAPTERS, advanceChapter, applyFixedDrops, createRun, currentWeapon, forgeRun} from '../src/engine/run'

const IDLE: InputFrame = {moveX: 0, moveY: 0, aimAngle: 0, fireHeld: false, dash: false}

function simOf(chapter: number, index: number, seed = 42, slots = slotsOf('pulse')) {
  const room = createRoom(seed, chapter, index) as any
  const sim = new CombatSim({
    room, roomId: room.roomId ?? 9000 + chapter * 100 + index, mode: 'battle', weaponId: 'spark',
    slots, curios: [], seed: 42, player: {x: room.spawn.x, y: room.spawn.y, lastWalkX: room.spawn.x, lastWalkY: room.spawn.y},
  })
  return {room, sim}
}

describe('Day2 · 三章主线 12 + 14 + 16 与章节推进', () => {
  it('章节配置 12/14/16；每章末间为首领房且泰坦类型正确；三章全部房间可生成并带出口', () => {
    expect(CHAPTERS.map(c => c.rooms)).toEqual([12, 14, 16])
    const bossType: Record<number, string> = {1: 'warden', 2: 'boss_forge', 3: 'boss_corona'}
    for (const ch of [1, 2, 3]) {
      const rooms = CHAPTERS[ch - 1].rooms
      for (let i = 0; i < rooms; i++) {
        const r = createRoom(42, ch, i) as any
        expect(r.isBossRoom).toBe(i === rooms - 1)
        if (i === rooms - 1) {
          expect(r.enemies[0].type).toBe(bossType[ch])
          expect(r.objective).toBe('titan')
        } else {
          expect(r.enemies.some((e: any) => e.type.startsWith('boss_'))).toBe(false)
          expect(r.doorOptions.length).toBeGreaterThan(0)
        }
        expect(r.spawn).toBeTruthy()
      }
    }
  })

  it('advanceChapter：击败泰坦后 1→2→3 章（房间数 12→14→16，roomIndex 归零，保留构筑）；第三章后再调用返回 false', () => {
    const run = createRun(42, 1)
    expect(run.chapter).toBe(1)
    expect(run.roomCount).toBe(12)
    expect(advanceChapter(run)).toBe(true)
    expect(run.chapter).toBe(2)
    expect(run.roomCount).toBe(14)
    expect(run.roomIndex).toBe(0)
    expect(advanceChapter(run)).toBe(true)
    expect(run.chapter).toBe(3)
    expect(run.roomCount).toBe(16)
    expect(run.roomIndex).toBe(0)
    expect(advanceChapter(run)).toBe(false)
    expect(run.chapter).toBe(3)
    // 跨章固定掉落不重复：第一章已领取的索引不会在第二章再次发放
    const run2 = createRun(7, 1)
    run2.roomIndex = 0
    const first = applyFixedDrops(run2)
    expect(first.length).toBe(1)
    expect(run2.forge.ownedGuns).toEqual(['spark'])
    advanceChapter(run2)
    run2.roomIndex = 0
    expect(applyFixedDrops(run2)).toEqual([])
    // 平台/构筑保留
    run2.forge.ownedGuns.push('dawn')
    expect(forgeRun(run2, 'dawn').ok).toBe(true)
    advanceChapter(run2)
    expect(currentWeapon(run2).id).toBe('dawn')
  })
})

describe('Day2 · 第二章泰坦 锻炉巨像：击毁机械臂关闭对应招式', () => {
  it('真实 ch2 首领房：双机械臂存活时按序释放 左臂扇形烈焰(5)→右臂环形熔弹(12)→核心预警轰炸(3)；断左臂后扇形烈焰消失；双臂皆毁只剩核心轰炸', () => {
    const {room, sim} = simOf(2, 13)
    expect(room.isBossRoom).toBe(true)
    const boss = sim.boss()!
    expect(boss?.type).toBe('boss_forge')
    expect(boss.def.name).toBe('锻炉巨像')
    const armL = sim.targets.find(t => t.id === 'forge_arm_l')!
    const armR = sim.targets.find(t => t.id === 'forge_arm_r')!
    expect(armL && armR).toBeTruthy()
    expect(armL.tag).toBe('boss_part')
    expect(armL.hp).toBe(260)
    expect(armR.hp).toBe(260)
    expect(sim.shieldActive).toBe(false) // 锻炉没有节点护盾，机械臂只关招
    const firePattern = (pattern: number) => {
      boss.aiState = 'idle'
      boss.aiTimerMs = 0
      boss.aiSubTimerMs = 0
      boss.aiStep = 0
      boss.windupMs = 0
      boss.fireCdMs = 0
      boss.patternIndex = pattern
      sim.enemyBullets.length = 0
      sim.warnings.length = 0
      sim.update(FIXED_DT, IDLE)
      return {state: boss.aiState, bullets: [...sim.enemyBullets], warnings: [...sim.warnings]}
    }
    const runToIdle = (maxSteps = 90) => {
      for (let i = 0; i < maxSteps && boss.aiState !== 'idle'; i++) sim.update(FIXED_DT, IDLE)
    }
    // 0: 左臂熔焰横扫 —— 进入 sweep 连续扫射 ≥ 9 发橙色弹（phase1）
    const p0 = firePattern(0)
    expect(p0.state).toBe('sweep')
    runToIdle()
    expect(sim.enemyBullets.length).toBeGreaterThanOrEqual(9)
    expect(sim.enemyBullets.every(b => b.color === '#fb923c')).toBe(true)
    expect(sim.warnings.length).toBe(0)
    // 1: 右臂连环熔渣炮击 —— 4 个带 splatter 的阶梯预警（无即时弹幕）
    const p1 = firePattern(1)
    expect(p1.bullets.length).toBe(0)
    expect(p1.warnings.length).toBe(4)
    expect(p1.warnings.every(w => !!w.splatter)).toBe(true)
    // 2: 核心蒸汽重装冲锋 —— 进入 windup 蓄力
    const p2 = firePattern(2)
    expect(p2.state).toBe('windup')
    expect(boss.windupMs).toBeGreaterThan(0)
    // 击毁左臂（applyDamageToTarget 归零 → bossPartBroken 事件）
    expect(sim.applyDamageToTarget(armL, 999, 'pulse', {x: armL.x, y: armL.y})).toBe(true)
    expect(armL.dead).toBe(true)
    expect(sim.fxEvents.some(e => e.kind === 'bossPartBroken' && e.targetId === 'forge_arm_l')).toBe(true)
    // 断左臂后：轮换只剩 [右臂连环炮击, 核心重装冲锋]；patternIndex=0 → 4 个预警
    const q0 = firePattern(0)
    expect(q0.bullets.length).toBe(0)
    expect(q0.warnings.length).toBe(4)
    expect(q0.warnings.every(w => !!w.splatter)).toBe(true)
    const q1 = firePattern(1) // 下一招：核心重装冲锋
    expect(q1.state).toBe('windup')
    // 再击毁右臂：只剩核心重装冲锋
    expect(sim.applyDamageToTarget(armR, 999, 'pulse', {x: armR.x, y: armR.y})).toBe(true)
    expect(sim.fxEvents.some(e => e.kind === 'bossPartBroken' && e.targetId === 'forge_arm_r')).toBe(true)
    for (const pat of [0, 1, 2]) {
      const q = firePattern(pat)
      expect(q.state).toBe('windup')
    }
    // 断臂后仍可正常击杀 Boss（无护盾锁血）
    expect(sim.applyDamageToEnemy(boss, 99999, 'pulse', {x: boss.x, y: boss.y})).toBe(true)
    expect(sim.boss()).toBeNull()
  })

  it('锻炉巨像二阶段（HP≤50%）招式仍按存活机械臂过滤且节奏加快', () => {
    const {sim} = simOf(2, 13)
    const boss = sim.boss()!
    boss.hp = boss.maxHp * 0.45
    const armL = sim.targets.find(t => t.id === 'forge_arm_l')!
    sim.applyDamageToTarget(armL, 999, 'pulse', {x: armL.x, y: armL.y})
    boss.aiState = 'idle'; boss.fireCdMs = 0; boss.patternIndex = 0; sim.enemyBullets.length = 0; sim.warnings.length = 0
    sim.update(FIXED_DT, IDLE)
    // moves=[slag,charge] → 首招右臂连环炮击：二阶段 5 个带溅射预警，冷却 1450ms
    expect(sim.warnings.length).toBe(5)
    expect(sim.warnings.every(w => !!w.splatter)).toBe(true)
    expect(boss.fireCdMs).toBeGreaterThan(1000)
    expect(boss.fireCdMs).toBeLessThanOrEqual(1500)
  })
})

describe('Day2 · 第三章泰坦 裂冠核心：分裂核心护盾 + 轰炸预警', () => {
  it('真实 ch3 首领房：两个分裂核心维持护盾；击破一个仍免疫；两个全毁 → shieldBreak → Boss 可受伤', () => {
    const {room, sim} = simOf(3, 15)
    expect(room.isBossRoom).toBe(true)
    const boss = sim.boss()!
    expect(boss.type).toBe('boss_corona')
    expect(sim.shieldActive).toBe(true)
    const guards = sim.shieldTargets()
    expect(guards.map(t => t.id).sort()).toEqual(['corona_core_0', 'corona_core_1'])
    expect(guards.every(t => t.tag === 'boss_part' && t.hp === 220)).toBe(true)
    const hp0 = boss.hp
    expect(sim.applyDamageToEnemy(boss, 80, 'pulse', {x: boss.x, y: boss.y})).toBe(false)
    expect(boss.hp).toBe(hp0)
    expect(sim.damageLog.at(-1)?.blocked).toBe(true)
    const core0 = guards.find(t => t.id === 'corona_core_0')!
    const core1 = guards.find(t => t.id === 'corona_core_1')!
    expect(sim.applyDamageToTarget(core0, 999, 'pulse', {x: core0.x, y: core0.y})).toBe(true)
    expect(sim.fxEvents.some(e => e.kind === 'bossPartBroken' && e.targetId === 'corona_core_0')).toBe(true)
    sim.update(FIXED_DT, IDLE)
    expect(sim.shieldActive).toBe(true) // 还剩一个核心：护盾仍在
    expect(sim.shieldTargets().map(t => t.id)).toEqual(['corona_core_1'])
    expect(sim.applyDamageToEnemy(boss, 80, 'pulse', {x: boss.x, y: boss.y})).toBe(false)
    expect(boss.hp).toBe(hp0)
    // 击毁第二个分裂核心 → 护盾解除事件 + 可伤害
    expect(sim.applyDamageToTarget(core1, 999, 'pulse', {x: core1.x, y: core1.y})).toBe(true)
    sim.fxEvents.length = 0
    sim.update(FIXED_DT, IDLE)
    expect(sim.shieldActive).toBe(false)
    expect(sim.fxEvents.some(e => e.kind === 'shieldBreak')).toBe(true)
    sim.applyDamageToEnemy(boss, 80, 'pulse', {x: boss.x, y: boss.y}) // 返回值为「是否击杀」；此处只受伤
    expect(boss.hp).toBe(hp0 - 80)
    // 追踪弹护盾期也优先锁分裂核心（而不是免疫的 Boss）
    expect(sim.shieldTargets()).toEqual([])
  })

  it('裂冠核心 AI：旋转日冕(4光束)→双旋臂涡流(36)→耀斑锁链(5预警)→双层新星(24)；二阶段强化', () => {
    const {sim} = simOf(3, 15)
    const boss = sim.boss()!
    boss.coreAssistCdMs = 999999
    const firePattern = (pattern: number) => {
      boss.aiState = 'idle'; boss.aiStep = 0; boss.aiSubTimerMs = 0; boss.windupMs = 0
      boss.fireCdMs = 0; boss.patternIndex = pattern
      sim.enemyBullets.length = 0; sim.warnings.length = 0; sim.enemyBeams.length = 0
      sim.update(FIXED_DT, IDLE)
      return {state: boss.aiState, beams: [...sim.enemyBeams], bullets: [...sim.enemyBullets], warnings: [...sim.warnings]}
    }
    const runToIdle = (maxSteps = 90) => {
      for (let i = 0; i < maxSteps && boss.aiState !== 'idle'; i++) sim.update(FIXED_DT, IDLE)
    }
    // 0: 旋转日冕十字射线（4 条旋转光束）
    const p0 = firePattern(0)
    expect(p0.beams.length).toBe(4)
    expect(p0.beams.every(b => b.spinRate !== 0)).toBe(true)
    // 1: 双旋臂恒星涡流（6 波 × 6 发 = 36）
    const p1 = firePattern(1)
    expect(p1.state).toBe('spiral')
    runToIdle()
    expect(sim.enemyBullets.length).toBeGreaterThanOrEqual(30)
    // 2: 太阳耀斑锁链（5 个链式预警）
    const p2 = firePattern(2)
    expect(p2.bullets.length).toBe(0)
    expect(p2.warnings.length).toBe(5)
    expect(p2.warnings.every(w => w.radius === 42)).toBe(true)
    // 3: 双层新星脉冲（外环 12 + 内环 12）
    const p3 = firePattern(3)
    expect(p3.state).toBe('nova')
    runToIdle()
    expect(sim.enemyBullets.length).toBeGreaterThanOrEqual(20)
    // 二阶段强化
    boss.hp = boss.maxHp * 0.4
    expect(firePattern(0).beams.length).toBe(6)
    expect(firePattern(2).warnings.length).toBe(6)
    firePattern(1)
    runToIdle(120)
    expect(sim.enemyBullets.length).toBeGreaterThanOrEqual(40)
    firePattern(3)
    runToIdle(120)
    expect(sim.enemyBullets.length).toBeGreaterThanOrEqual(28)
  })

  it('第三章轨道轰炸（世界层 stepWorld）：先预警后结算；每个周期只造成一次 12 点范围伤害', () => {
    const room = createRoom(42, 3, 3) as any // broken_arc：bombard hazard
    const hazard = room.hazards.find((h: any) => h.kind === 'bombard')
    expect(hazard).toBeTruthy()
    room.elapsedMs = 0
    let warnings = 0
    const hits: {x: number; y: number; radius: number; amount: number; at: number}[] = []
    const dt = 20
    const total = hazard.periodMs + 1200
    for (let t = 0; t < total; t += dt) {
      stepWorld(room, dt, {
        emitWarning: () => { warnings++ },
        onHazardDamage: (pos: any, radius: number, amount: number) => { hits.push({x: pos.x, y: pos.y, radius, amount, at: room.elapsedMs}) },
      })
    }
    expect(warnings).toBeGreaterThanOrEqual(1)
    expect(hits.length).toBe(1) // 一个完整周期只结算一次
    expect(hits[0].amount).toBe(12)
    expect(hits[0].radius).toBe(hazard.radius ?? 40)
    expect(hits[0].x).toBe(hazard.x)
    expect(hits[0].y).toBe(hazard.y)
    // 预警发生在结算之前（warnMs 窗口）
    expect(hits[0].at).toBeGreaterThanOrEqual(hazard.periodMs - hazard.warnMs - hazard.activeMs)
  })

  it('首领对策目标：幽瞳仍是用供能节点维持护盾，锻炉无护盾；自动/追踪用的 shieldTargets 按泰坦类型区分', () => {
    const w = simOf(1, 11)
    expect(w.sim.boss()!.type).toBe('warden')
    expect(w.sim.shieldActive).toBe(true)
    expect(w.sim.shieldTargets().length).toBe(4)
    expect(w.sim.shieldTargets().every(t => t.kind === 'node')).toBe(true)
    const f = simOf(2, 13)
    expect(f.sim.shieldActive).toBe(false)
    expect(f.sim.shieldTargets()).toEqual([])
  })
})
