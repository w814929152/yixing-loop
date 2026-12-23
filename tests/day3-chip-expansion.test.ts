import {describe, expect, it} from 'vitest'
import {attackCost, compileLoadout, modifierMultiplier} from '../src/core/chips'
import {CHIP_DEFS, CHIP_IDS, EXPANSION_CHIP_IDS, REWARD_POOL, makeChip} from '../src/content/chips'
import {makeSim, makeTestRoom, slotsOf, step, addDummyEnemy} from './fixtures'
import type {ChipHost, Shot} from '../src/contracts'
import {createChipRuntime} from '../src/core/chips'
import {createRun, rollRewardsForRoom, rerollRewards, takeReward} from '../src/engine/run'

function fire(sim: ReturnType<typeof makeSim>, aim = 0) {
  step(sim, 1, {aimAngle: aim, fireHeld: true})
}

function createMockRuntime() {
  const shots: Shot[] = []
  let over = 0
  const host: ChipHost = {
    spawn: s => { shots.push(s) },
    spend: () => true,
    active: () => 0,
    overload: () => { over++ },
  }
  const rt = createChipRuntime(host, 1)
  return {shots, rt, get over() { return over }}
}

describe('Day3 芯片扩充 · 编译 / 成本', () => {
  it('新增 12 枚芯片定义齐全：4 攻击 + 6 修饰 + 2 触发', () => {
    for (const id of ['rocket', 'arc', 'frost', 'gravityField']) expect(CHIP_DEFS[id]?.kind).toBe('emit')
    for (const id of ['reverse', 'ring', 'pierce', 'bounce', 'boomerang', 'knockback']) expect(CHIP_DEFS[id]?.kind).toBe('mod')
    expect(CHIP_DEFS.delay?.kind).toBe('trigger')
    expect(CHIP_DEFS.delay?.trigger).toBe('delay')
    expect(CHIP_DEFS.periodic?.kind).toBe('trigger')
    expect(CHIP_DEFS.periodic?.trigger).toBe('tick')
    expect(CHIP_DEFS.periodic?.requires).toEqual(['persistent'])
    expect(attackCost('rocket')).toBe(14)
    expect(attackCost('arc')).toBe(12)
    expect(attackCost('frost')).toBe(5)
    expect(attackCost('gravityField')).toBe(14)
    expect(modifierMultiplier('reverse')).toBe(1)
    expect(modifierMultiplier('ring')).toBe(2.5)
    expect(modifierMultiplier('pierce')).toBe(1.35)
    expect(modifierMultiplier('bounce')).toBe(1.25)
    expect(modifierMultiplier('boomerang')).toBe(1.3)
    expect(modifierMultiplier('knockback')).toBe(1.2)
  })

  it('五组验收用例：电池/热量基础预付与破晓弹匣换算一致', () => {
    const cases: {ids: string[]; battery: number; magazine: number}[] = [
      {ids: ['pierce', 'frost', 'hit', 'scatter'], battery: 18, magazine: 5},
      {ids: ['pulse', 'hit', 'ring', 'scatter'], battery: 24, magazine: 6},
      {ids: ['bounce', 'pulse', 'returnWall', 'scatter'], battery: 15, magazine: 4},
      {ids: ['scatter', 'delay', 'laser'], battery: 20, magazine: 5},
      {ids: ['gravityField', 'periodic', 'loop'], battery: 14, magazine: 4},
    ]
    for (const c of cases) {
      const spark = compileLoadout(slotsOf(...c.ids), 'spark')
      const dawn = compileLoadout(slotsOf(...c.ids), 'dawn')
      const voidG = compileLoadout(slotsOf(...c.ids), 'void')
      expect(spark.errors, c.ids.join('→')).toEqual([])
      expect(spark.shotCosts, c.ids.join('→')).toEqual([c.battery])
      expect(voidG.shotCosts, c.ids.join('→')).toEqual([c.battery])
      expect(dawn.errors, c.ids.join('→')).toEqual([])
      expect(dawn.shotCosts, c.ids.join('→')).toEqual([c.magazine])
    }
  })

  it('修饰只覆盖右侧、跨触发持续生效；反向 ×1.0；上下限明示且不收费', () => {
    const g1 = compileLoadout(slotsOf('pierce', 'frost', 'hit', 'scatter'), 'spark')
    expect(g1.roots[0].mods.map(m => m.id)).toEqual(['pierce'])
    expect(g1.roots[0].next?.node.mods.map(m => m.id)).toEqual(['pierce'])
    const g2 = compileLoadout(slotsOf('pulse', 'hit', 'ring', 'scatter'), 'spark')
    expect(g2.roots[0].mods).toEqual([])
    expect(g2.roots[0].next?.node.mods.map(m => m.id)).toEqual(['ring'])
    const g3 = compileLoadout(slotsOf('bounce', 'pulse', 'returnWall', 'scatter'), 'spark')
    expect(g3.roots[0].next?.on).toBe('wall')
    expect(g3.roots[0].next?.node.mods.map(m => m.id)).toEqual(['bounce'])
    const g4 = compileLoadout(slotsOf('scatter', 'delay', 'laser'), 'spark')
    expect(g4.roots[0].next?.on).toBe('delay')
    expect(g4.roots[0].next?.node.chip.id).toBe('laser')
    const g5 = compileLoadout(slotsOf('gravityField', 'periodic', 'loop'), 'spark')
    expect(g5.roots[0].next?.on).toBe('tick')
    expect(g5.roots[0].next?.loop).toBe(true)
    // 反向 ×1.0：不改变成本
    const rev = compileLoadout(slotsOf('reverse', 'pulse'), 'spark')
    expect(rev.errors).toEqual([])
    expect(rev.shotCosts).toEqual([4])
    expect(rev.roots[0].mods.map(m => m.id)).toEqual(['reverse'])
    // 穿透上限 3 层
    const pierce4 = compileLoadout(slotsOf('pierce', 'pierce', 'pierce', 'pierce', 'pulse'), 'spark')
    expect(pierce4.roots[0].mods.filter(m => m.id === 'pierce')).toHaveLength(3)
    expect(pierce4.errors.map(e => e.slot)).toEqual([3])
    expect(pierce4.errors[0].message).toContain('穿透最多叠加 3 层')
    expect(pierce4.shotCosts).toEqual([10]) // 4 × 1.35³ = 9.84 → 10；第 4 枚不收费
    // 环形散射重复不增加弹数
    const ring2 = compileLoadout(slotsOf('ring', 'ring', 'pulse'), 'spark')
    expect(ring2.roots[0].mods.filter(m => m.id === 'ring')).toHaveLength(1)
    expect(ring2.errors.map(e => e.slot)).toEqual([1])
    expect(ring2.shotCosts).toEqual([10])
    // 弹射上限 2
    const bounce3 = compileLoadout(slotsOf('bounce', 'bounce', 'bounce', 'pulse'), 'spark')
    expect(bounce3.roots[0].mods.filter(m => m.id === 'bounce')).toHaveLength(2)
    expect(bounce3.errors.map(e => e.slot)).toEqual([2])
    expect(bounce3.shotCosts).toEqual([7])
    // 回旋重复只生效 1 层
    const boom2 = compileLoadout(slotsOf('boomerang', 'boomerang', 'pulse'), 'spark')
    expect(boom2.roots[0].mods.filter(m => m.id === 'boomerang')).toHaveLength(1)
    expect(boom2.errors.map(e => e.slot)).toEqual([1])
    expect(boom2.shotCosts).toEqual([6])
    // 击退上限 2 层（48px）
    const kb3 = compileLoadout(slotsOf('knockback', 'knockback', 'knockback', 'pulse'), 'spark')
    expect(kb3.roots[0].mods.filter(m => m.id === 'knockback')).toHaveLength(2)
    expect(kb3.errors.map(e => e.slot)).toEqual([2])
    expect(kb3.shotCosts).toEqual([6])
  })

  it('适配边界：环形/穿透/弹射/回旋需弹丸；周期需持续存在；击退需直接命中', () => {
    expect(compileLoadout(slotsOf('ring', 'laser'), 'spark').errors[0].message).toContain('飞行弹丸')
    expect(compileLoadout(slotsOf('pierce', 'arc'), 'spark').errors[0].message).toContain('飞行弹丸')
    expect(compileLoadout(slotsOf('bounce', 'gravityField'), 'spark').errors[0].message).toContain('飞行弹丸')
    expect(compileLoadout(slotsOf('boomerang', 'laser'), 'spark').errors[0].message).toContain('飞行弹丸')
    expect(compileLoadout(slotsOf('ring', 'blade'), 'spark').errors).toEqual([]) // 飞刃含 projectile
    const perLaser = compileLoadout(slotsOf('laser', 'periodic', 'pulse'), 'spark')
    expect(perLaser.errors[0].slot).toBe(1)
    expect(perLaser.errors[0].message).toContain('持续存在')
    const perArc = compileLoadout(slotsOf('arc', 'periodic', 'pulse'), 'spark')
    expect(perArc.errors[0].slot).toBe(1)
    expect(perArc.errors[0].message).toContain('持续存在')
    expect(compileLoadout(slotsOf('pulse', 'periodic', 'scatter'), 'spark').errors).toEqual([])
    expect(compileLoadout(slotsOf('blade', 'periodic', 'scatter'), 'spark').errors).toEqual([])
    expect(compileLoadout(slotsOf('gravityField', 'periodic', 'scatter'), 'spark').errors).toEqual([])
    // 击退对引力场不适用：明示、跳过、不收费
    const kbField = compileLoadout(slotsOf('knockback', 'gravityField'), 'spark')
    expect(kbField.errors[0].message).toContain('直接命中')
    expect(kbField.roots[0].mods).toEqual([])
    expect(kbField.shotCosts).toEqual([14])
    expect(compileLoadout(slotsOf('knockback', 'laser'), 'spark').errors).toEqual([])
    expect(compileLoadout(slotsOf('knockback', 'arc'), 'spark').errors).toEqual([])
  })
})

describe('Day3 芯片扩充 · 攻击芯片', () => {
  it('A01 火箭弹：直击 10 + 原生爆炸 20 / 半径 64，命中只引爆一次', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('rocket'))
    const e = addDummyEnemy(sim, 420, 272, 10000, 'crawler', 0)
    e.radius = 20
    fire(sim)
    expect(sim.projectiles).toHaveLength(1)
    const p = sim.projectiles[0]
    expect(p.kind).toBe('rocket')
    expect(p.damage).toBe(10)
    expect(p.explodeRadius).toBe(64)
    expect(p.explodeDamage).toBe(20)
    expect(Math.hypot(p.vx, p.vy)).toBeCloseTo(340, 5)
    step(sim, 60)
    expect(sim.counters.explosions).toBe(1)
    expect(e.hp).toBe(10000 - 30)
    step(sim, 90)
    expect(sim.counters.explosions).toBe(1)
  })

  it('A01 火箭弹：自然寿命结束 / 撞墙各引爆一次', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('rocket'))
    fire(sim)
    step(sim, 70)
    expect(sim.counters.explosions).toBe(1)
    step(sim, 60)
    expect(sim.counters.explosions).toBe(1)

    const wallSim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}, walls: [[12, 8]]}), slotsOf('rocket'), {roomId: 11})
    fire(wallSim)
    step(wallSim, 40)
    expect(wallSim.counters.explosions).toBe(1)
    step(wallSim, 60)
    expect(wallSim.counters.explosions).toBe(1)
  })

  it('A01 火箭弹 + 爆裂 + 增幅 + 引力残骸：同一原生爆炸只结算一次', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('blast', 'amp', 'rocket'), {curios: ['gravity']})
    const e = addDummyEnemy(sim, 420, 272, 10000, 'crawler', 0)
    e.radius = 20
    fire(sim)
    const p = sim.projectiles[0]
    expect(p.explodeRadius).toBeCloseTo(64 * Math.sqrt(2) * 1.5, 4)
    expect(p.explodeDamage).toBeCloseTo((20 + 10 * 0.5) * 1.5, 4)
    step(sim, 120)
    expect(sim.counters.explosions).toBe(1)
    expect(sim.pendingExplosions).toHaveLength(0)
  })

  it('A01 火箭弹 + 弹射：反射途中不引爆，真实终止才爆一次', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}, walls: [[12, 8]]})
    const sim = makeSim(room, slotsOf('bounce', 'rocket'))
    fire(sim)
    step(sim, 35)
    expect(sim.projectiles).toHaveLength(1)
    expect(sim.projectiles[0].vx).toBeLessThan(0)
    expect(sim.counters.explosions).toBe(0)
    step(sim, 60)
    expect(sim.counters.explosions).toBe(1)
  })

  it('A02 连锁闪电：22→15→11 逐跳、无实体弹丸、不跳回已命中目标', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('arc'))
    const e1 = addDummyEnemy(sim, 300, 272, 10000)
    const e2 = addDummyEnemy(sim, 360, 272, 10000)
    const e3 = addDummyEnemy(sim, 420, 272, 10000)
    for (const e of [e1, e2, e3]) e.radius = 10
    fire(sim)
    expect(sim.projectiles).toHaveLength(0)
    expect(10000 - e1.hp).toBe(22)
    expect(10000 - e2.hp).toBe(15)
    expect(10000 - e3.hp).toBe(11)
    expect(sim.counters.shots).toBe(1)
    expect(sim.fxEvents.some(f => f.kind === 'arc' && (f.points?.length ?? 0) === 4)).toBe(true)
    step(sim, 30)
    expect(10000 - e1.hp).toBe(22) // 不会跳回已命中目标
  })

  it('A02 连锁闪电：隔墙不命中/不跳转，反向选背后目标', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}, walls: [[10, 8]]})
    const sim = makeSim(room, slotsOf('arc'))
    const e1 = addDummyEnemy(sim, 280, 272, 10000)
    const e2 = addDummyEnemy(sim, 380, 272, 10000)
    e1.radius = 8
    e2.radius = 8
    fire(sim)
    expect(10000 - e1.hp).toBe(22)
    expect(e2.hp).toBe(10000) // 墙挡住跳跃

    const sim2 = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('reverse', 'arc'), {roomId: 12})
    const behind = addDummyEnemy(sim2, 150, 272, 10000)
    behind.radius = 10
    fire(sim2)
    expect(10000 - behind.hp).toBe(22)
  })

  it('A02 三重电弧：各攻击组命中集合独立', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('triple', 'arc'))
    const es = [300, 360, 420].map(x => {
      const e = addDummyEnemy(sim, x, 272, 10000)
      e.radius = 12
      return e
    })
    fire(sim)
    expect(10000 - es[0].hp).toBe(3 * 22)
    expect(10000 - es[1].hp).toBe(3 * 15)
    expect(10000 - es[2].hp).toBe(3 * 11)
    expect(sim.counters.hits).toBe(9)
  })

  it('A02 电弧的每次实际命中触发 hit（命中 → 散射弹 每跳一组）', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('arc', 'hit', 'scatter'))
    for (const x of [300, 360]) {
      const e = addDummyEnemy(sim, x, 272, 100000)
      e.radius = 10
    }
    fire(sim)
    expect(sim.spawnLog.filter(s => s.kind === 'scatter')).toHaveLength(10) // 2 跳 × 5 弹
  })

  it('A03 冰晶弹：命中减速 25% / 0.7s，同敌 2s 内不重施；Boss 不减速', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('frost'))
    const e = addDummyEnemy(sim, 420, 272, 10000, 'crawler', 0)
    e.radius = 20
    fire(sim)
    step(sim, 50)
    expect(e.hp).toBe(10000 - 9)
    expect(e.frostSlowMs ?? 0).toBeGreaterThan(0)
    const readyAt = e.frostReadyAtMs!
    expect(readyAt).toBeGreaterThan(sim.timeMs)
    // 2 秒内再次命中不重施
    sim.runtime.cast(sim.graph, {x: 216, y: 272}, 0)
    step(sim, 40)
    expect(e.frostReadyAtMs).toBe(readyAt)
    // 超过 2 秒后再次命中可重新施加
    step(sim, 110)
    sim.runtime.cast(sim.graph, {x: 216, y: 272}, 0)
    step(sim, 40)
    expect(e.frostReadyAtMs!).toBeGreaterThan(readyAt)

    // Boss 不减速
    const simB = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('frost'), {roomId: 13})
    const boss = addDummyEnemy(simB, 420, 272, 10000, 'crawler', 0)
    boss.radius = 20
    boss.isBoss = true
    fire(simB)
    step(simB, 50)
    expect(boss.frostSlowMs ?? 0).toBe(0)
  })

  it('A03 冰晶弹：实际移动位移减少 25%（与冷凝飞轮同类取高、不叠乘）', () => {
    const mk = (slow: number) => {
      const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('frost'))
      const e = addDummyEnemy(sim, 400, 272, 100000, 'crawler', 80)
      e.frostSlowMs = slow
      e.slowMs = 0
      step(sim, 30)
      return {moved: 400 - e.x, e}
    }
    const normal = mk(0)
    const slowed = mk(700)
    expect(normal.moved).toBeGreaterThan(20)
    expect(slowed.moved / normal.moved).toBeCloseTo(0.75, 1)
    // 同时带冷凝飞轮 30% 减速：取高 0.7，不叠乘为 0.7×0.75
    const both = (() => {
      const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('frost'))
      const e = addDummyEnemy(sim, 400, 272, 100000, 'crawler', 80)
      e.frostSlowMs = 700
      e.slowMs = 700
      step(sim, 30)
      return 400 - e.x
    })()
    expect(both).toBeGreaterThan(slowed.moved * 0.85) // 0.7 而不是 0.525
    expect(both).toBeLessThan(slowed.moved * 1.15)
  })

  it('A04 引力场：沿方向 260px 内最后合法落点，76px / 0.9s / 3 次 ×6，不原生爆炸', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('gravityField'))
    fire(sim)
    expect(sim.fields).toHaveLength(1)
    const f = sim.fields[0]
    expect(f.x).toBe(216 + 256)
    expect(f.radius).toBe(76)
    expect(sim.projectiles).toHaveLength(0)
    const e = addDummyEnemy(sim, f.x + 30, 272, 100000, 'crawler', 0)
    step(sim, 18)
    expect(100000 - e.hp).toBe(6)
    step(sim, 18)
    expect(100000 - e.hp).toBe(12)
    step(sim, 18)
    expect(100000 - e.hp).toBe(18)
    expect(sim.counters.explosions).toBe(0)
    step(sim, 30)
    expect(100000 - e.hp).toBe(18)
    expect(sim.fields).toHaveLength(0)
    expect(sim.active()).toBe(0)
  })

  it('A04 引力场：落点受地形阻挡；只牵引非 Boss；首次实际命中才发 hit', () => {
    const wallRoom = makeTestRoom({spawn: {x: 200, y: 272}, walls: [[12, 8]]})
    const simW = makeSim(wallRoom, slotsOf('gravityField'))
    fire(simW)
    expect(simW.fields[0].x).toBe(216 + 160)

    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('gravityField', 'hit', 'pulse'))
    fire(sim)
    const f = sim.fields[0]
    const e = addDummyEnemy(sim, f.x + 50, 272, 100000, 'crawler', 0)
    const boss = addDummyEnemy(sim, f.x + 50, 320, 100000, 'crawler', 0)
    boss.isBoss = true
    const ex = e.x, bx = boss.x
    step(sim, 10)
    expect(e.x).toBeLessThan(ex) // 被牵引
    expect(boss.x).toBe(bx) // Boss 不牵引
    step(sim, 60)
    expect(sim.spawnLog.filter(s => s.kind === 'pulse')).toHaveLength(2) // 每个目标首次实际命中才发一次 hit（不是每 tick）
  })
})

describe('Day3 芯片扩充 · 修饰芯片', () => {
  it('B01 反向：旋转 180° 不改变出生点；两枚反向恢复', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('reverse', 'pulse'))
    fire(sim)
    expect(sim.projectiles).toHaveLength(1)
    expect(sim.projectiles[0].vx).toBeLessThan(0)
    expect(sim.projectiles[0].x).toBeLessThan(216) // 出生点仍为枪口，未因反向改变
    expect(sim.projectiles[0].x).toBeGreaterThan(200)
    const sim2 = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('reverse', 'reverse', 'pulse'), {roomId: 21})
    fire(sim2)
    expect(sim2.projectiles[0].vx).toBeGreaterThan(0)
    // 光束
    const sim3 = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('reverse', 'laser'), {roomId: 22})
    fire(sim3)
    expect(sim3.beams[0].to.x).toBeLessThan(sim3.beams[0].from.x)
    // 引力场反向落点
    const sim4 = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('reverse', 'gravityField'), {roomId: 23})
    fire(sim4)
    expect(sim4.fields[0].x).toBeLessThan(216)
    expect(sim4.fields[0].x).toBe(32)
  })

  it('B02 环形散射：每攻击组等角至少 6 发、每发 70%、扩散加弹数、三重加组、聚束不缩 360°', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('ring', 'pulse'))
    fire(sim)
    expect(sim.projectiles).toHaveLength(6)
    for (const p of sim.projectiles) expect(p.damage).toBeCloseTo(11 * 0.7, 5)
    const angles = sim.projectiles.map(p => Math.atan2(p.vy, p.vx)).sort((a, b) => a - b)
    const gaps = angles.map((a, i) => i ? a - angles[i - 1] : a + Math.PI * 2 - angles[angles.length - 1])
    for (const g of gaps) expect(g).toBeCloseTo(Math.PI / 3, 5)

    const widen = makeSim(room, slotsOf('ring', 'widen', 'scatter'), {roomId: 31})
    fire(widen)
    expect(widen.projectiles).toHaveLength(7) // 环形下限 6 发 + 扩散 1 发 = 7（扩散不能被下限吃掉）
    const widen2 = makeSim(room, slotsOf('ring', 'widen', 'widen', 'scatter'), {roomId: 32})
    fire(widen2)
    expect(widen2.projectiles).toHaveLength(8)
    const widenPulse = makeSim(room, slotsOf('ring', 'widen', 'pulse'), {roomId: 36})
    fire(widenPulse)
    expect(widenPulse.projectiles).toHaveLength(7)
    const widenBlade = makeSim(room, slotsOf('ring', 'widen', 'blade'), {roomId: 37})
    fire(widenBlade)
    expect(widenBlade.projectiles).toHaveLength(7)
    const widenTriple = makeSim(room, slotsOf('triple', 'ring', 'widen', 'scatter'), {roomId: 38})
    fire(widenTriple)
    expect(widenTriple.projectiles).toHaveLength(21) // 3 组 × 7 发
    const focus = makeSim(room, slotsOf('ring', 'focus', 'scatter'), {roomId: 33})
    fire(focus)
    expect(focus.projectiles).toHaveLength(6)
    // 费用确实对齐弹数：ring+widen+pulse 比 ring+pulse 多 1 发，且预付为 ceil(4×1.2×2.5)=12
    expect(compileLoadout(slotsOf('ring', 'widen', 'pulse'), 'spark').shotCosts).toEqual([12])
    expect(compileLoadout(slotsOf('ring', 'pulse'), 'spark').shotCosts).toEqual([10])
    expect(focus.projectiles[0].damage).toBeCloseTo(6 * 1.1 * 0.7, 5)
    const triple = makeSim(room, slotsOf('triple', 'ring', 'scatter'), {roomId: 34})
    fire(triple)
    expect(triple.projectiles).toHaveLength(18) // 3 组 × 6
    const ringScatter = makeSim(room, slotsOf('ring', 'scatter'), {roomId: 35})
    fire(ringScatter)
    expect(ringScatter.projectiles).toHaveLength(6)
    for (const p of ringScatter.projectiles) expect(p.damage).toBeCloseTo(6 * 0.7, 5)
  })

  it('B02 环形散射：枪口仍一路，真实命中点才展开圆周', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pulse', 'hit', 'ring', 'scatter'))
    const e = addDummyEnemy(sim, 420, 272, 100000)
    e.radius = 70
    fire(sim)
    expect(sim.projectiles.filter(p => p.kind === 'pulse')).toHaveLength(1)
    expect(sim.projectiles.some(p => p.kind === 'scatter')).toBe(false)
    step(sim, 40)
    expect(sim.spawnLog.filter(s => s.kind === 'scatter')).toHaveLength(6) // 一圈 6 发
  })

  it('B03 穿透：每枚多穿过 1 个敌人、不清空命中记录、不穿墙', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pierce', 'pulse'))
    const es = [300, 360, 420].map(x => {
      const e = addDummyEnemy(sim, x, 272, 10000)
      e.radius = 10
      return e
    })
    fire(sim)
    step(sim, 30)
    expect(es.map(e => 10000 - e.hp)).toEqual([11, 11, 0])
    // 3 层穿透：4 个敌人
    const sim3 = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pierce', 'pierce', 'pierce', 'pulse'), {roomId: 41})
    const es3 = [300, 360, 420, 480].map(x => {
      const e = addDummyEnemy(sim3, x, 272, 10000)
      e.radius = 10
      return e
    })
    fire(sim3)
    step(sim3, 40)
    expect(es3.map(e => 10000 - e.hp)).toEqual([11, 11, 11, 11])
  })

  it('B04 弹射：碰实墙镜面反射、只发一次 wall、不重置寿命、深渊不触发', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}, walls: [[12, 8]]})
    const sim = makeSim(room, slotsOf('bounce', 'pulse'))
    fire(sim)
    step(sim, 30)
    expect(sim.projectiles).toHaveLength(1)
    const p = sim.projectiles[0]
    expect(p.vx).toBeLessThan(0)
    expect(p.bounceLeft).toBe(0)
    expect(p.lifeMs).toBe(1100)

    const pits: [number, number][] = []
    for (let y = 1; y < 16; y++) pits.push([12, y])
    const pitRoom = makeTestRoom({spawn: {x: 200, y: 272}, pits})
    const simPit = makeSim(pitRoom, slotsOf('bounce', 'pulse'), {roomId: 42})
    fire(simPit)
    step(simPit, 30)
    expect(simPit.projectiles).toHaveLength(1)
    expect(simPit.projectiles[0].vx).toBeGreaterThan(0)
    expect(simPit.projectiles[0].bounceLeft).toBe(1)
  })

  it('B04 弹射 + 撞墙折返：父弹反射继续飞、子段沿来路反向发射，各一次', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}, walls: [[12, 8]]})
    const sim = makeSim(room, slotsOf('bounce', 'pulse', 'returnWall', 'scatter'))
    fire(sim)
    step(sim, 30)
    expect(sim.projectiles.filter(p => p.kind === 'pulse')).toHaveLength(1)
    expect(sim.projectiles.find(p => p.kind === 'pulse')!.vx).toBeLessThan(0)
    const scatters = sim.projectiles.filter(p => p.kind === 'scatter')
    expect(scatters).toHaveLength(5)
    for (const s of scatters) expect(s.vx).toBeLessThan(0)
  })

  it('B05 回旋：寿命 50% 回头朝固定起点、按原速度直飞、不重置命中记录', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pierce', 'boomerang', 'pulse'))
    const e = addDummyEnemy(sim, 300, 272, 10000)
    e.radius = 10
    fire(sim)
    const p = sim.projectiles[0]
    expect(p.returning).toBe(false)
    step(sim, 34) // > 550ms
    expect(p.returning).toBe(true)
    expect(p.vx).toBeLessThan(0)
    const toOrigin = Math.atan2(272 - p.y, 216 - p.x)
    expect(Math.atan2(p.vy, p.vx)).toBeCloseTo(toOrigin, 5)
    step(sim, 30)
    expect(e.hp).toBe(10000 - 11) // 返程不重复伤害
    expect(p.lifeMs).toBe(1100)
  })

  it('B05 回旋 + 追踪：返程方向不再被追踪覆盖', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('track', 'pierce', 'boomerang', 'pulse'))
    const dummy = addDummyEnemy(sim, 420, 420, 100000)
    dummy.radius = 20
    fire(sim)
    const p = sim.projectiles[0]
    step(sim, 34)
    expect(p.returning).toBe(true)
    const dir1 = Math.atan2(p.vy, p.vx)
    step(sim, 3)
    const dir2 = Math.atan2(p.vy, p.vx)
    expect(dir2).toBeCloseTo(dir1, 6)
  })

  it('B06 击退：每枚 24px、最多 48px；精英减半、Boss 不动；碰障碍停止、不追加伤害', () => {
    const mk = (ids: string[], x = 300) => {
      const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf(...ids))
      const e = addDummyEnemy(sim, x, 272, 10000, 'crawler', 0)
      e.radius = 10
      fire(sim)
      step(sim, 20)
      return {sim, e}
    }
    const one = mk(['knockback', 'pulse'])
    expect(one.e.x).toBeCloseTo(324, 1)
    expect(one.e.hp).toBe(10000 - 11)
    const two = mk(['knockback', 'knockback', 'pulse'])
    expect(two.e.x).toBeCloseTo(348, 1)
    // 精英减半
    const eliteSim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('knockback', 'pulse'), {roomId: 51})
    const elite = addDummyEnemy(eliteSim, 300, 272, 10000, 'crawler', 0)
    elite.radius = 10
    elite.elite = true
    fire(eliteSim)
    step(eliteSim, 20)
    expect(elite.x).toBeCloseTo(312, 1)
    // Boss 不动
    const bossSim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('knockback', 'pulse'), {roomId: 52})
    const boss = addDummyEnemy(bossSim, 300, 272, 10000, 'crawler', 0)
    boss.radius = 10
    boss.isBoss = true
    fire(bossSim)
    step(bossSim, 20)
    expect(boss.x).toBe(300)
    // 碰障碍停止（墙在 col 10 = x 320）
    const wallSim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}, walls: [[10, 8]]}), slotsOf('knockback', 'pulse'), {roomId: 53})
    const nearWall = addDummyEnemy(wallSim, 300, 272, 10000, 'crawler', 0)
    nearWall.radius = 10
    fire(wallSim)
    step(wallSim, 20)
    expect(nearWall.x).toBeGreaterThan(300)
    expect(nearWall.x).toBeLessThan(320)
    expect(nearWall.hp).toBe(10000 - 11)
  })

  it('B06 击退：光束与电弧同样生效', () => {
    const beamSim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('knockback', 'laser'), {roomId: 54})
    const be = addDummyEnemy(beamSim, 300, 272, 10000, 'crawler', 0)
    be.radius = 10
    fire(beamSim)
    expect(be.x).toBeCloseTo(324, 1)
    const arcSim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('knockback', 'arc'), {roomId: 55})
    const ae = addDummyEnemy(arcSim, 300, 272, 10000, 'crawler', 0)
    ae.radius = 10
    fire(arcSim)
    expect(ae.x).toBeCloseTo(324, 1)
  })
})

describe('Day3 芯片扩充 · 触发芯片', () => {
  it('T01 延时：每个攻击组 300ms 后在原起点/方向执行；父段未命中仍执行；不按弹丸复制', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('scatter', 'delay', 'laser'))
    fire(sim)
    expect(sim.spawnLog.filter(s => s.kind === 'scatter')).toHaveLength(5)
    step(sim, 16)
    expect(sim.spawnLog.filter(s => s.kind === 'laser')).toHaveLength(0)
    step(sim, 2)
    expect(sim.spawnLog.filter(s => s.kind === 'laser')).toHaveLength(1) // 5 发散射只登记一次
    expect(sim.beams[0].from.x).toBeCloseTo(216, 5)
    expect(sim.beams[0].from.y).toBeCloseTo(272, 5)
    expect(sim.beams[0].to.x).toBeGreaterThan(sim.beams[0].from.x)
    expect(sim.spawnLog.find(s => s.kind === 'laser')?.origin).toBe('trigger')
  })

  it('T01 延时：三重 = 3 个真实攻击组 → 3 次计时（子段也吃三重）', () => {
    const m = createMockRuntime()
    const g = compileLoadout(slotsOf('triple', 'scatter', 'delay', 'laser'))
    expect(g.errors).toEqual([])
    m.rt.cast(g, {x: 10, y: 20}, 0)
    expect(m.shots).toHaveLength(3) // 3 组散射
    m.rt.step(299)
    expect(m.shots).toHaveLength(3)
    m.rt.step(1)
    expect(m.shots).toHaveLength(3 + 9) // 3 个计时 × 子段三重 3 组
    expect(m.shots.slice(3).every(s => s.node.chip.id === 'laser' && s.pos.x === 10 && s.pos.y === 20 && s.originType === 'trigger')).toBe(true)
  })

  it('T01 延时：切房/死亡/重置取消，不产生幽灵攻击', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('scatter', 'delay', 'laser'))
    fire(sim)
    sim.player.alive = false
    step(sim, 30)
    expect(sim.spawnLog.filter(s => s.kind === 'laser')).toHaveLength(0)

    const sim2 = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('scatter', 'delay', 'laser'), {roomId: 61})
    fire(sim2)
    sim2.runtime.reset(999)
    step(sim2, 30)
    expect(sim2.spawnLog.filter(s => s.kind === 'laser')).toHaveLength(0)
  })

  it('T01 延时：暂停不流逝（不调用 step 不推进），与 50ms 回流计时互不干扰', () => {
    const m = createMockRuntime()
    const g = compileLoadout(slotsOf('pulse', 'delay', 'scatter'))
    m.rt.cast(g, {x: 0, y: 0}, 0)
    expect(m.shots).toHaveLength(1)
    // 模拟暂停：真实时间流逝但 runtime.step 不被调用
    m.rt.step(100)
    expect(m.shots).toHaveLength(1)
    m.rt.step(100)
    expect(m.shots).toHaveLength(1)
    m.rt.step(100)
    expect(m.shots).toHaveLength(2)
    expect(m.shots[1].node.chip.id).toBe('scatter')
  })

  it('T01 延时 + 回流：300ms 后按现行规则扣费回流（不跳过 spend）', () => {
    const m = createMockRuntime()
    let spent: number[] = []
    const shots: Shot[] = []
    const rt = createChipRuntime({
      spawn: s => { shots.push(s) },
      spend: n => { spent.push(n); return true },
      active: () => 0,
      overload: () => {},
    }, 1)
    const g = compileLoadout(slotsOf('pulse', 'delay', 'loop'))
    expect(g.errors).toEqual([])
    rt.cast(g, {x: 0, y: 0}, 0)
    expect(shots).toHaveLength(1)
    rt.step(299)
    expect(shots).toHaveLength(1)
    rt.step(1) // 300ms：计时到，排入 50ms 回流
    expect(shots).toHaveLength(1)
    rt.step(49)
    expect(shots).toHaveLength(1)
    rt.step(1)
    expect(shots).toHaveLength(2)
    expect(spent).toEqual([1])
    expect(shots[1].originType).toBe('loop')
    expect(shots[1].node.chip.id).toBe('pulse')
    void m
  })

  it('T02 周期：弹丸存续期间每 300ms 至多 3 次，在代表弹体处执行', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pulse', 'periodic', 'scatter'))
    fire(sim)
    const rep = sim.projectiles.find(p => p.kind === 'pulse')!
    step(sim, 16)
    expect(sim.spawnLog.filter(s => s.kind === 'scatter')).toHaveLength(0)
    step(sim, 2)
    expect(sim.spawnLog.filter(s => s.kind === 'scatter')).toHaveLength(5)
    step(sim, 18)
    expect(sim.spawnLog.filter(s => s.kind === 'scatter')).toHaveLength(10)
    step(sim, 18)
    expect(sim.spawnLog.filter(s => s.kind === 'scatter')).toHaveLength(15)
    expect(rep.dead).toBe(false)
    step(sim, 40)
    expect(sim.spawnLog.filter(s => s.kind === 'scatter')).toHaveLength(15) // 至多 3 次
  })

  it('T02 周期：不因每弹重复（散射 5 弹只有 1 个代表实体）；实体消失取消', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('scatter', 'periodic', 'pulse'))
    fire(sim)
    expect(sim.projectiles).toHaveLength(5)
    step(sim, 20)
    expect(sim.spawnLog.filter(s => s.kind === 'pulse')).toHaveLength(1)
    step(sim, 60)
    expect(sim.spawnLog.filter(s => s.kind === 'pulse').length).toBeLessThanOrEqual(3)

    const wallSim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}, walls: [[10, 8]]}), slotsOf('pulse', 'periodic', 'scatter'), {roomId: 62})
    fire(wallSim)
    step(wallSim, 40)
    expect(wallSim.spawnLog.filter(s => s.kind === 'scatter')).toHaveLength(0)
  })

  it('T02 周期 + 引力场：伤害 tick 与周期触发共用时钟只发一次；场中心执行', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('gravityField', 'periodic', 'scatter'))
    fire(sim)
    const f = sim.fields[0]
    const e = addDummyEnemy(sim, f.x, 272, 100000, 'crawler', 0)
    step(sim, 18)
    expect(sim.spawnLog.filter(s => s.kind === 'scatter')).toHaveLength(5)
    expect(f.ticksDone).toBe(1)
    expect(100000 - e.hp).toBeGreaterThanOrEqual(6)
    step(sim, 18)
    expect(sim.spawnLog.filter(s => s.kind === 'scatter')).toHaveLength(10)
    expect(f.ticksDone).toBe(2)
    step(sim, 18)
    expect(sim.spawnLog.filter(s => s.kind === 'scatter')).toHaveLength(15)
    expect(f.ticksDone).toBe(3)
    step(sim, 30)
    expect(sim.spawnLog.filter(s => s.kind === 'scatter')).toHaveLength(15)
  })

  it('T02 引力场→周期→回流：存续周期产生真实回流，按轮次递增扣费', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('gravityField', 'periodic', 'loop'))
    fire(sim)
    const before = sim.counters.loops
    step(sim, 25) // 300ms tick + 50ms 回流排程
    expect(sim.counters.loops).toBeGreaterThan(before)
    const afterFirst = sim.player.energy
    step(sim, 18)
    expect(sim.counters.loops).toBeGreaterThanOrEqual(2)
    expect(sim.player.energy).toBeLessThan(afterFirst + 10) // 每轮回流都在扣费
    expect(sim.spawnLog.filter(s => s.kind === 'gravityField').length).toBeGreaterThanOrEqual(2)
  })
})

function runParity(mode: 'trial' | 'battle', ids: string[], frames = 120) {
  const room = makeTestRoom({spawn: {x: 200, y: 272}})
  const sim = makeSim(room, slotsOf(...ids), {mode, roomId: mode === 'trial' ? -700 : 700})
  sim.player.maxEnergy = 1e9
  sim.player.energy = 1e9
  const d = addDummyEnemy(sim, 420, 272, 1e6)
  d.radius = 30
  step(sim, 1, {aimAngle: 0, fireHeld: true})
  step(sim, frames, {aimAngle: 0})
  const out = {
    spawn: sim.spawnLog.map(s => ({kind: s.kind, step: s.step, derived: s.derived, origin: s.origin})),
    dmg: sim.damageLog.map(x => ({id: x.targetId, amount: x.amount, source: x.source, step: x.step, blocked: !!x.blocked})),
    shots: sim.counters.shots, hits: sim.counters.hits, casts: sim.counters.casts,
    energy: sim.player.energy,
  }
  sim.dispose()
  return out
}

describe('Day3 芯片扩充 · 预算 / 清理 / 试射等价', () => {
  it('延时计时消耗根预算：持续回流在 256 事件处只过载一次并终止，无幽灵计时/回流', () => {
    let shots = 0
    let over = 0
    const rt = createChipRuntime({
      spawn: () => { shots++ },
      spend: () => true,
      active: () => 0,
      overload: () => { over++ },
    }, 1)
    const g = compileLoadout(slotsOf('pulse', 'delay', 'loop'))
    expect(g.errors).toEqual([])
    rt.cast(g, {x: 0, y: 0}, 0)
    let i = 0
    for (; i < 3000 && over === 0; i++) rt.step(1000 / 60)
    expect(over).toBe(1)
    expect(shots).toBeGreaterThan(10)
    expect(shots).toBeLessThan(120)
    expect(rt.pending()).toEqual({timers: 0, queue: 0})
    const n = shots
    rt.step(2000)
    expect(shots).toBe(n)
    expect(over).toBe(1)
    expect(rt.pending()).toEqual({timers: 0, queue: 0})
  })

  it('停火回收：引力场 / 周期代表 / 延时计时在停火后归零', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('gravityField', 'periodic', 'scatter'))
    fire(sim)
    expect(sim.fields.length).toBe(1)
    step(sim, 200)
    expect(sim.fields.length).toBe(0)
    expect((sim as unknown as {periodicGroups: unknown[]}).periodicGroups.length).toBe(0)
    expect(sim.active()).toBe(0)
    expect(sim.runtime.pending()).toEqual({timers: 0, queue: 0})

    const sim2 = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('scatter', 'delay', 'laser'), {roomId: 71})
    fire(sim2)
    expect(sim2.runtime.pending().timers).toBe(1)
    step(sim2, 40)
    expect(sim2.runtime.pending()).toEqual({timers: 0, queue: 0})
    step(sim2, 100)
    expect(sim2.active()).toBe(0)
  })

  it('电弧：同点叠怪稳定排序且可跳（距离 0 也算 120px 内），死目标不再被跳', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('arc'))
    const a = addDummyEnemy(sim, 300, 272, 10000)
    const b = addDummyEnemy(sim, 300, 272, 10000)
    a.radius = 10
    b.radius = 10
    fire(sim)
    expect(10000 - a.hp).toBe(22) // id 较小者先被首击
    expect(10000 - b.hp).toBe(15) // 叠在同点仍能被跳中

    const sim2 = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('arc'), {roomId: 72})
    const weak = addDummyEnemy(sim2, 300, 272, 1)
    const next = addDummyEnemy(sim2, 360, 272, 10000)
    weak.radius = 10
    next.radius = 10
    fire(sim2)
    expect(weak.dead).toBe(true)
    expect(10000 - next.hp).toBe(15) // 死目标不占用下一跳
  })

  it('弹射墙角：一次接触只结算一次 wall（子段只生成一组）且不误发 expire', () => {
    const room = makeTestRoom({spawn: {x: 360, y: 264}, walls: [[12, 8], [11, 9], [12, 9]]})
    const sim = makeSim(room, slotsOf('bounce', 'pulse', 'returnWall', 'scatter'))
    fire(sim, Math.PI / 4)
    const p = sim.projectiles.find(q => q.kind === 'pulse')!
    let bounced = false
    for (let i = 0; i < 8 && !bounced; i++) {
      step(sim, 1)
      if (p.bounceLeft === 0) bounced = true
    }
    expect(bounced).toBe(true)
    expect(p.vx).toBeLessThan(0)
    expect(p.vy).toBeLessThan(0)
    expect(sim.fxEvents.filter(e => e.kind === 'trigger' && e.trigger === 'wall')).toHaveLength(1)
    expect(sim.fxEvents.filter(e => e.kind === 'trigger' && e.trigger === 'expire')).toHaveLength(0)
    expect(sim.spawnLog.filter(s => s.kind === 'scatter')).toHaveLength(5) // 一组，不是两组
  })

  it('试射与实战等价：新芯片构筑的弹体/伤害序列、计数与资源一致', () => {
    const cases = [
      ['rocket', 'blast', 'amp'],
      ['pierce', 'boomerang', 'pulse', 'hit', 'scatter'],
      ['scatter', 'delay', 'laser'],
      ['gravityField', 'periodic', 'scatter'],
      ['triple', 'arc', 'hit', 'scatter'],
    ]
    for (const ids of cases) {
      const label = ids.join('→')
      const trial = runParity('trial', ids)
      const battle = runParity('battle', ids)
      expect(trial.spawn, label).toEqual(battle.spawn)
      expect(trial.dmg, label).toEqual(battle.dmg)
      expect(trial.shots, label).toBe(battle.shots)
      expect(trial.hits, label).toBe(battle.hits)
      expect(trial.casts, label).toBe(battle.casts)
      expect(trial.energy, label).toBeCloseTo(battle.energy, 6)
      expect(trial.shots, label).toBeGreaterThan(0)
    }
  })

  it('内容与编译器一致：每枚攻击芯片都能单独编译为根，费用等于 attackCost', () => {
    for (const d of Object.values(CHIP_DEFS)) {
      if (!d.attack) continue
      const g = compileLoadout([makeChip(d.id), null], 'spark')
      expect(g.errors, d.id).toEqual([])
      expect(g.roots[0]?.chip.id, d.id).toBe(d.id)
      expect(g.shotCosts, d.id).toEqual([attackCost(d.id)])
    }
  })

  it('正常流程可达：扩充 12 枚已写入正式奖励池，三章真实 rollRewardsForRoom / rerollRewards 都能抽到、可领取入包', () => {
    for (const id of EXPANSION_CHIP_IDS) {
      expect(REWARD_POOL, id).toContain(id)
      expect(CHIP_IDS, id).toContain(id)
      expect(CHIP_DEFS[id], id).toBeTruthy()
    }
    const evidence = new Map<string, {seed: number; chapter: number; room: number; reroll: number}>()
    const byChapter = new Map<number, Set<string>>([[1, new Set()], [2, new Set()], [3, new Set()]])
    for (let seed = 1; seed <= 200; seed++) {
      for (let chapter = 1; chapter <= 3; chapter++) {
        for (let room = 0; room < 12; room++) {
          for (const reroll of [0, 1]) {
            const run = createRun(seed, chapter)
            run.roomIndex = room
            let opts = rollRewardsForRoom(run)
            expect(opts, '每房仍为 3 个不重复选项').toHaveLength(3)
            expect(new Set(opts).size).toBe(3)
            if (reroll === 1) {
              const r = rerollRewards(run)
              expect(r).not.toBeNull()
              opts = r!
              expect(rerollRewards(run)).toBeNull() // 每房仍只刷新一次
            }
            for (const id of opts) {
              if (!EXPANSION_CHIP_IDS.includes(id)) continue
              byChapter.get(chapter)!.add(id)
              if (!evidence.has(id)) evidence.set(id, {seed, chapter, room, reroll})
            }
          }
        }
      }
    }
    expect([...evidence.keys()].sort()).toEqual([...EXPANSION_CHIP_IDS].sort())
    for (const chapter of [1, 2, 3]) {
      expect([...byChapter.get(chapter)!].sort(), `chapter ${chapter}`).toEqual([...EXPANSION_CHIP_IDS].sort())
    }
    // 抽取到的证据真实可领取入包
    for (const [id, ev] of evidence) {
      const run = createRun(ev.seed, ev.chapter)
      run.roomIndex = ev.room
      let opts = rollRewardsForRoom(run)
      if (ev.reroll === 1) opts = rerollRewards(run)!
      expect(opts, id).toContain(id)
      expect(takeReward(run, id).ok, id).toBe(true)
      expect(run.bag.at(-1)?.id, id).toBe(id)
    }
  })
})
