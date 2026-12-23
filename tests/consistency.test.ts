import {describe, expect, it} from 'vitest'
import {CombatSim} from '../src/engine/sim'
import {makeTestRoom, slotsOf, addDummyEnemy, makeSim, step} from './fixtures'

/**
 * 非预设组合的「试射 vs 实战」一致性（v1.7 平台 + 攻击芯片）：
 * 同一平台/供能/槽位/奇物/目标与站位，试射（独立世界、无限资源、练习靶）与实战（正常扣费）
 * 的弹体生成序列、伤害事件序列与计数逐项相等（选择有限触发链，避免无限资源导致回合数差异）。
 */
function runCombo(mode: 'trial' | 'battle', ids: string[], opts: {weaponId?: string; powerId?: 'battery' | 'magazine' | 'heat'; curios?: string[]; hp?: number; dummyRadius?: number; frames?: number; energy?: number; holdFrames?: number} = {}) {
  const room = makeTestRoom({spawn: {x: 200, y: 272}})
  const sim = new CombatSim({
    room, roomId: mode === 'trial' ? -777 : 777, mode, practice: mode === 'trial',
    weaponId: opts.weaponId ?? 'spark', powerId: opts.powerId ?? 'battery', slots: slotsOf(...ids), curios: opts.curios ?? [], seed: 1,
  })
  sim.enemies.length = 0
  const dummy = addDummyEnemy(sim, 360, 272, opts.hp ?? 99999, 'crawler', 0)
  dummy.radius = opts.dummyRadius ?? 56
  if (opts.energy !== undefined) sim.player.energy = opts.energy
  const frames = opts.frames ?? 150
  for (let i = 0; i < frames; i++) {
    sim.update(1000 / 60, {moveX: 0, moveY: 0, aimAngle: 0, fireHeld: i < (opts.holdFrames ?? 1), dash: false})
  }
  const out = {
    spawns: sim.spawnLog.map(s => ({kind: s.kind, step: s.step, derived: s.derived})),
    damage: sim.damageLog.map(d => ({targetId: d.targetId, amount: d.amount, source: d.source, step: d.step, blocked: d.blocked ?? false})),
    shots: sim.counters.shots, hits: sim.counters.hits, casts: sim.counters.casts, dmg: sim.counters.damageDealt,
    beams: sim.beams.length,
    loops: sim.counters.loops, energy: sim.player.energy, maxEnergy: sim.player.maxEnergy,
    reloading: sim.player.reloading, overheated: sim.player.overheated,
    // 末尾 12 帧是否已停止产生新弹（用于判定停止）
    tailSpawns: sim.spawnLog.filter(s => s.step > sim.stepCount - 12).length,
    power: sim.powerId, weapon: sim.weapon.id,
  }
  sim.dispose()
  return out
}

describe('非预设组合：试射与实战一致（v1.8）', () => {
  it('三重 → 脉冲弹 → 命中 → 散射弹（修饰持续覆盖：枪口三路，每路命中后再三组散射）', () => {
    const ids = ['triple', 'pulse', 'hit', 'scatter']
    const trial = runCombo('trial', ids)
    const battle = runCombo('battle', ids)
    expect(trial.spawns.filter(s => s.kind === 'pulse').length).toBe(3)
    expect(trial.spawns.filter(s => s.kind === 'scatter').length).toBe(45) // 3 路 × 3 组散射 × 每组 5 弹
    expect(trial.spawns).toEqual(battle.spawns)
    expect(trial.damage).toEqual(battle.damage)
    expect(trial.shots).toBe(battle.shots)
    expect(trial.hits).toBe(battle.hits)
    expect(trial.casts).toBe(battle.casts)
    expect(trial.dmg).toBe(battle.dmg)
  })

  it('脉冲弹 → 命中 → 三重 → 散射弹（命中位置展开三组散射）', () => {
    const ids = ['pulse', 'hit', 'triple', 'scatter']
    const trial = runCombo('trial', ids)
    const battle = runCombo('battle', ids)
    expect(trial.spawns.filter(s => s.kind === 'pulse').length).toBe(1)
    expect(trial.spawns.filter(s => s.kind === 'scatter').length).toBe(15)
    expect(trial.spawns).toEqual(battle.spawns)
    expect(trial.damage).toEqual(battle.damage)
    expect(trial.dmg).toBe(battle.dmg)
  })

  it('脉冲弹 → 命中 → 散射弹 → 命中 → 贯穿激光（三段逐层出现，光束无飞行弹丸）', () => {
    const ids = ['pulse', 'hit', 'scatter', 'hit', 'laser']
    const trial = runCombo('trial', ids)
    const battle = runCombo('battle', ids)
    expect(trial.spawns[0].kind).toBe('pulse')
    expect(trial.spawns.filter(s => s.kind === 'scatter').length).toBe(5)
    expect(trial.spawns.filter(s => s.kind === 'laser').length).toBeGreaterThanOrEqual(2)
    expect(trial.spawns).toEqual(battle.spawns)
    expect(trial.damage).toEqual(battle.damage)
    expect(trial.dmg).toBe(battle.dmg)
  })

  it('追踪 → 裂变 → 爆裂 → 增幅 → 脉冲弹 → 命中 → 裂变 → 散射弹（星火电池 + 引力残骸；高消耗组合 castCost 57）', () => {
    const ids = ['split', 'track', 'blast', 'amp', 'pulse', 'hit', 'split', 'scatter']
    const o = {weaponId: 'spark', powerId: 'battery' as const, curios: ['gravity']}
    const trial = runCombo('trial', ids, o)
    const battle = runCombo('battle', ids, o)
    expect(trial.spawns.filter(s => s.kind === 'pulse').length).toBe(1)
    expect(trial.spawns.filter(s => s.kind === 'scatter').length).toBe(5)
    expect(trial.spawns.some(s => s.derived)).toBe(true) // 裂变派生碎片
    expect(trial.spawns).toEqual(battle.spawns)
    expect(trial.damage).toEqual(battle.damage)
    expect(trial.dmg).toBe(battle.dmg)
  })

  it('空槽（无攻击芯片）试射与实战都不凭空开火', () => {
    const a = runCombo('trial', [])
    const b = runCombo('battle', [])
    expect(a.shots).toBe(0)
    expect(b.shots).toBe(0)
    expect(a.spawns).toEqual(b.spawns)
  })
})

describe('试射 = 独立扣费与恢复（不无限供能）：同初始资源下 trial 与 battle 回流轮数、弹体/伤害序列与停止原因一致', () => {
  // v1.8 起供能由平台固定：battery→spark、magazine→dawn、heat→void。必须把对应平台一并传入（powerId 不再生效）。
  const cases = [
    {name: '充能电池 battery（spark 容量100，主射4，回流每轮 2n）', weaponId: 'spark', powerId: 'battery' as const, minLoops: 5, expectLoops: 9},
    {name: '弹匣 magazine（dawn 容量12，主射1发，回流每轮 n 发）', weaponId: 'dawn', powerId: 'magazine' as const, minLoops: 3, expectLoops: 4},
    {name: '散热核心 heat（void 冷却100，主射4，回流每轮 3n）', weaponId: 'void', powerId: 'heat' as const, minLoops: 4, expectLoops: 7},
  ]
  for (const c of cases) {
    it(`${c.name}：脉冲弹 → 命中 → 回流（大靶持续命中）`, () => {
      const ids = ['pulse', 'hit', 'loop']
      const o = {weaponId: c.weaponId, powerId: c.powerId, dummyRadius: 5000, frames: 170}
      const trial = runCombo('trial', ids, o)
      const battle = runCombo('battle', ids, o)
      // 确实跑了多轮回流，而不是被练习模式无限供能
      expect(trial.loops).toBeGreaterThanOrEqual(c.minLoops)
      expect(trial.loops).toBe(c.expectLoops)
      expect(trial.loops).toBe(battle.loops)
      expect(trial.shots).toBe(battle.shots)
      expect(trial.casts).toBe(battle.casts)
      expect(trial.energy).toBeCloseTo(battle.energy, 6)
      expect(trial.reloading).toBe(battle.reloading)
      expect(trial.overheated).toBe(battle.overheated)
      // 弹体生成序列与伤害事件序列逐步一致
      expect(trial.spawns).toEqual(battle.spawns)
      expect(trial.damage).toEqual(battle.damage)
      // 两边都已停止产生新弹（断供终止），且剩余资源不够下一轮递增消耗
      expect(trial.tailSpawns).toBe(0)
      expect(battle.tailSpawns).toBe(0)
      // 每个成功回流恰好重放 1 枚脉冲弹：首轮 1 枚 + loops 轮，之后断供不再产生（dry）
      expect(trial.spawns.filter(s => s.kind === 'pulse').length).toBe(trial.loops + 1)
      expect(trial.loops).toBeLessThan(30)
    })
  }
})

describe('轮换主射（Day3）：独立攻击链按槽循环、每枪只收当前链费用、断供不换枪；试射与实战一致', () => {
  const ROOM = () => makeTestRoom({spawn: {x: 200, y: 272}})
  const bigDummy = (sim: CombatSim) => {
    const d = addDummyEnemy(sim, 360, 272, 1e9, 'crawler', 0)
    d.radius = 600
    return d
  }
  const muzzleKinds = (sim: CombatSim) => sim.spawnLog.filter(s => s.origin === 'muzzle').map(s => s.kind)

  it('battery·spark：两独立链 [脉冲→命中→散射 | 飞刃，费用 12|9]，每枪只扣当前链，断供游标不前进', () => {
    const sim = makeSim(ROOM(), slotsOf('pulse', 'hit', 'scatter', 'blade'), {weaponId: 'spark', roomId: 9301})
    bigDummy(sim)
    expect(sim.graph.shotCosts).toEqual([12, 9])
    expect(sim.graph.castCost).toBe(12) // 峰值（容量校验）
    expect(sim.castCost()).toBe(12) // 下一枪
    sim.player.energy = 12
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.casts).toBe(1)
    expect(muzzleKinds(sim).at(-1)).toBe('pulse') // 第一条链
    expect(sim.player.energy).toBeLessThan(1) // 只扣 12
    expect(sim.castCost()).toBe(9) // 下一枪是第二条链
    // 资源不足（3 < 9）：按开火不成功，游标不跳到别的链、不扣资源
    sim.player.energy = 3
    const e0 = sim.player.energy
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.casts).toBe(1)
    expect(sim.castCost()).toBe(9)
    expect(sim.player.energy).toBeGreaterThanOrEqual(e0)
    expect(sim.player.energy).toBeLessThan(4.5) // 只自然回充一点，没有扣费
    // 补足后从原链继续：第二条链=飞刃
    sim.player.energy = 9
    sim.player.fireCdMs = 0
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.casts).toBe(2)
    expect(muzzleKinds(sim).at(-1)).toBe('blade')
    expect(sim.castCost()).toBe(12) // 回到第一条链
    sim.dispose()
  })

  it('magazine·dawn：[脉冲→命中→三重→散射 | 激光，费用 5|6 发]，余弹不足当前链 → 自动换弹（不跳过该链），换弹后回到原链', () => {
    const sim = makeSim(ROOM(), slotsOf('pulse', 'hit', 'triple', 'scatter', 'laser'), {weaponId: 'dawn', roomId: 9302})
    bigDummy(sim)
    expect(sim.powerId).toBe('magazine')
    expect(sim.player.maxEnergy).toBe(12)
    expect(sim.graph.shotCosts).toEqual([5, 6])
    expect(sim.castCost()).toBe(5)
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.casts).toBe(1)
    expect(muzzleKinds(sim).at(-1)).toBe('pulse')
    expect(sim.player.energy).toBeCloseTo(7, 1) // 12-5，只有当前链扣一次（3 路脉冲/散射不逐弹扣）
    expect(sim.castCost()).toBe(6)
    // 等冷却间隔后发第二条链（激光，费用 6）
    step(sim, 12, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.casts).toBe(2)
    expect(muzzleKinds(sim).at(-1)).toBe('laser')
    expect(sim.player.energy).toBeCloseTo(1, 1) // 7-6
    expect(sim.castCost()).toBe(5) // 回到第一条链，余 1 发不够 5
    // 再开火（等平台射速间隔结束）：自动换弹（只一次），换弹中不扣弹/不 cast
    step(sim, 12, {aimAngle: 0, fireHeld: true})
    expect(sim.player.reloading).toBe(true)
    expect(sim.counters.casts).toBe(2)
    step(sim, 20, {aimAngle: 0, fireHeld: true})
    expect(sim.player.reloading).toBe(true)
    expect(sim.counters.casts).toBe(2)
    // 装填完成（1.4s）后回到第一条链（不是场景里更便宜的链），并且能打
    let guard = 0
    while (sim.counters.casts < 3 && guard++ < 150) step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.player.reloading).toBe(false)
    expect(sim.counters.casts).toBe(3)
    expect(sim.player.energy).toBeCloseTo(7, 1) // 12-5
    expect(muzzleKinds(sim).at(-1)).toBe('pulse')
    sim.dispose()
  })

  it('heat·void：[脉冲→命中→三重→散射 20 | 激光 24，峰值 24]，余量不足当前链 → 强制冷却到可开该链（不换链）；冷却后从原链继续', () => {
    const sim = makeSim(ROOM(), slotsOf('pulse', 'hit', 'triple', 'scatter', 'laser'), {weaponId: 'void', roomId: 9303})
    bigDummy(sim)
    expect(sim.powerId).toBe('heat')
    expect(sim.graph.shotCosts).toEqual([20, 24])
    expect(sim.graph.castCost).toBe(24)
    expect(sim.castCost()).toBe(20)
    let lastCast = 0
    const seq: string[] = []
    for (let i = 0; i < 70; i++) {
      step(sim, 1, {aimAngle: 0, fireHeld: true})
      if (sim.counters.casts !== lastCast) {
        lastCast = sim.counters.casts
        seq.push(muzzleKinds(sim).at(-1)!)
      }
      if (sim.counters.casts === 4) break
    }
    // 4 枪轮换两条链：pulse → laser → pulse → laser
    expect(seq).toEqual(['pulse', 'laser', 'pulse', 'laser'])
    expect(sim.player.energy).toBeCloseTo(12, 1) // 100-20-24-20-24
    expect(sim.castCost()).toBe(20) // 下一枪 pulse 链 / 20
    // 12 < 20：等射速间隔结束后再按开火 → 强制冷却（不空射、不扣费、游标仍停在 pulse 链）
    step(sim, 15, {aimAngle: 0, fireHeld: true})
    expect(sim.player.overheated).toBe(true)
    expect(sim.counters.casts).toBe(4)
    expect(sim.castCost()).toBe(20)
    expect(sim.player.energy).toBeGreaterThan(12) // 已在冷却中回升，但没扣
    // 冷却到 max(40,20)=40 解除后，下一枪还是 pulse（不是换到便宜的其它链）
    let guard = 0
    while ((sim.player.overheated || sim.counters.casts === 4) && guard++ < 240) step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.casts).toBe(5)
    expect(muzzleKinds(sim).at(-1)).toBe('pulse')
    expect(sim.player.energy).toBeLessThan(21)
    sim.dispose()
  })

  for (const c of [
    {name: 'battery·spark 两链 12|9', weapon: 'spark', ids: ['pulse', 'hit', 'scatter', 'blade'], frames: 300},
    {name: 'magazine·dawn 两链 5|6 发（含换弹）', weapon: 'dawn', ids: ['pulse', 'hit', 'triple', 'scatter', 'laser'], frames: 400},
    {name: 'heat·void 两链 20|24（含强制冷却）', weapon: 'void', ids: ['pulse', 'hit', 'triple', 'scatter', 'laser'], frames: 600},
  ]) {
    it(`试射=实战（持续按住轮换主射）：${c.name}`, () => {
      const o = {weaponId: c.weapon, dummyRadius: 600, frames: c.frames, holdFrames: c.frames}
      const trial = runCombo('trial', c.ids, o)
      const battle = runCombo('battle', c.ids, o)
      expect(trial.weapon).toBe(c.weapon)
      expect(trial.casts).toBeGreaterThanOrEqual(2)
      expect(trial.casts).toBe(battle.casts)
      expect(trial.shots).toBe(battle.shots)
      expect(trial.loops).toBe(battle.loops)
      expect(trial.energy).toBeCloseTo(battle.energy, 6)
      expect(trial.reloading).toBe(battle.reloading)
      expect(trial.overheated).toBe(battle.overheated)
      // 轮换顺序：前两枪分别是两条链（pulse → 第二条链），不重复只打一条
      const kinds = trial.spawns.filter(s => s.step >= 0).map(s => s.kind)
      expect(kinds[0]).toBe('pulse')
      // 逐步生成/伤害序列一致
      expect(trial.spawns).toEqual(battle.spawns)
      expect(trial.damage).toEqual(battle.damage)
    })
  }
})
