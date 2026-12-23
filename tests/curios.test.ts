import {describe, expect, it} from 'vitest'
import {makeTestRoom, slotsOf, makeSim, step, addDummyEnemy, IDLE} from './fixtures'

describe('奇物联动（v1.7）', () => {
  it('引力残骸：爆裂 → 散射弹，爆炸前 0.28 秒内吸，把敌人拉进爆区后再结算', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('blast', 'scatter'), {curios: ['gravity']})
    const dummy = addDummyEnemy(sim, 360, 272, 99999, 'crawler', 0)
    dummy.radius = 70
    const far = addDummyEnemy(sim, 330, 380, 500, 'crawler', 0)
    far.radius = 10
    const x0 = far.x
    const y0 = far.y
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    let guard = 0
    while (sim.pendingExplosions.length === 0 && guard++ < 120) sim.update(1000 / 60, IDLE)
    expect(sim.pendingExplosions.length).toBeGreaterThanOrEqual(1)
    expect(sim.pendingExplosions[0].source).toBe('blast')
    expect(far.hp).toBe(500) // 尚未引爆
    expect(sim.counters.explosions).toBe(0)
    step(sim, 20) // 约 333ms：内吸 + 引爆
    expect(Math.hypot(far.x - x0, far.y - y0)).toBeGreaterThan(30) // 被拉向爆心
    expect(sim.counters.explosions).toBeGreaterThanOrEqual(1)
    expect(far.hp).toBeLessThan(500)
    expect(sim.damageLog.some(d => d.targetId === far.id && d.source === 'blast' && d.amount > 0)).toBe(true)
  })

  it('没有引力残骸时爆炸立即结算，不内吸（远离爆区的敌人不受影响）', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('blast', 'scatter'), {curios: []})
    const dummy = addDummyEnemy(sim, 360, 272, 99999, 'crawler', 0)
    dummy.radius = 70
    const far = addDummyEnemy(sim, 330, 380, 500, 'crawler', 0)
    far.radius = 10
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 60)
    expect(sim.pendingExplosions.length).toBe(0)
    expect(far.x).toBe(330)
    expect(far.y).toBe(380)
    expect(far.hp).toBe(500)
    expect(sim.counters.explosions).toBeGreaterThanOrEqual(1)
  })

  it('逆熵电池：击杀回复 8 点资源（按当前供能），且不重置回流递增消耗', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const withBattery = makeSim(room, slotsOf('pulse'), {curios: ['entropy'], roomId: 11})
    const target = addDummyEnemy(withBattery, 300, 272, 3, 'crawler', 0)
    target.def.drops = 0
    withBattery.player.energy = 40
    step(withBattery, 1, {aimAngle: 0, fireHeld: true})
    step(withBattery, 30)
    expect(target.dead).toBe(true)
    const energyWithBattery = withBattery.player.energy

    const without = makeSim(room, slotsOf('pulse'), {curios: [], roomId: 12})
    const target2 = addDummyEnemy(without, 300, 272, 3, 'crawler', 0)
    target2.def.drops = 0
    without.player.energy = 40
    step(without, 1, {aimAngle: 0, fireHeld: true})
    step(without, 30)
    expect(target2.dead).toBe(true)
    const diff = energyWithBattery - without.player.energy
    expect(diff).toBeGreaterThan(7.5)
    expect(diff).toBeLessThan(8.5)
  })

  it('逆熵电池回流：回流按供能递增扣费（电池 ×2），资源不足即终止，回能也不重置递增', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('pulse', 'hit', 'loop'), {curios: ['entropy'], roomId: 13})
    const dummy = addDummyEnemy(sim, 360, 272, 99999, 'crawler', 0)
    dummy.radius = 5000
    sim.player.energy = 30
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 260)
    // 主射 4 → 余 26；回流 2,4,6,8,10 → 约 4~5 轮后断供终止
    expect(sim.counters.loops).toBeGreaterThanOrEqual(3)
    const loops = sim.counters.loops
    const shots = sim.counters.shots
    step(sim, 150)
    expect(sim.counters.loops).toBe(loops)
    expect(sim.counters.shots).toBe(shots)
  })
})
