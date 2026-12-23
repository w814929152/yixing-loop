import {describe, expect, it} from 'vitest'
import {createRoom, stepWorld} from '../src/world/index'
import {CombatSim} from '../src/engine/sim'
import {slotsOf, addDummyEnemy, step, makeSim} from './fixtures'

/**
 * 世界层 ch1 模板已加入首批箱庭机关（能源罐/重力装置/激光控制节点）。
 * 这里用真实 createRoom(42,1,index) 房间验证战斗层联动。
 */
describe('真实 ch1 房间的箱庭机关联动（seed 42）', () => {
  it('index 0 双岛房有能源罐；击破后 0.42s 引信爆炸', () => {
    const room = createRoom(42, 1, 0)
    const barrelDef = room.targets.find(t => /barrel/i.test(t.tag))
    expect(barrelDef).toBeTruthy()
    const sim = new CombatSim({room, roomId: room.roomId, mode: 'battle', weaponId: 'spark', slots: slotsOf('pulse'), curios: [], seed: 42})
    for (const e of sim.enemies) { e.def = {...e.def, speed: 0, fireIntervalMs: 999999}; e.fireCdMs = 999999 }
    const barrel = sim.targets.find(t => /barrel/i.test(t.tag))!
    expect(barrel.hp).toBeGreaterThan(0)
    sim.applyDamageToTarget(barrel, 999, 'pulse', {x: barrel.x, y: barrel.y})
    expect(barrel.dead).toBe(true)
    expect(sim.pendingExplosions.length).toBe(1)
    expect(sim.pendingExplosions[0].delayMs).toBe(420)
    const ex0 = sim.counters.explosions
    step(sim, 10)
    expect(sim.counters.explosions).toBe(ex0) // 引信未到
    step(sim, 25)
    expect(sim.counters.explosions).toBeGreaterThan(ex0)
    sim.dispose()
  })

  it('index 1 八角中庭有重力装置；命中激活内吸，把普通敌人拉向装置', () => {
    const room = createRoom(42, 1, 1)
    const gDef = room.targets.find(t => /grav/i.test(t.tag))
    expect(gDef).toBeTruthy()
    const sim = new CombatSim({room, roomId: room.roomId, mode: 'battle', weaponId: 'spark', slots: slotsOf('pulse'), curios: [], seed: 42})
    for (const e of sim.enemies) { e.def = {...e.def, speed: 0, fireIntervalMs: 999999}; e.fireCdMs = 999999 }
    const g = sim.targets.find(t => /grav/i.test(t.tag))!
    const enemy = addDummyEnemy(sim, g.x + 120, g.y, 100000, 'crawler', 0)
    sim.applyDamageToTarget(g, 10, 'pulse', {x: g.x, y: g.y})
    expect(sim.fxEvents.some(f => f.kind === 'gravityPulse')).toBe(true)
    step(sim, 30)
    expect(enemy.x).toBeLessThan(g.x + 120)
    sim.dispose()
  })

  it('index 2 十字星桥有激光 + 控制节点；击破节点后关闭最近激光，stepWorld 不再激活/预警', () => {
    const room = createRoom(42, 1, 2)
    const ctrlDef = room.targets.find(t => /laser|control/i.test(t.tag))
    const laser = room.hazards.find(h => h.kind === 'laser')
    expect(ctrlDef).toBeTruthy()
    expect(laser).toBeTruthy()
    const sim = new CombatSim({room, roomId: room.roomId, mode: 'battle', weaponId: 'spark', slots: slotsOf('pulse'), curios: [], seed: 42})
    for (const e of sim.enemies) { e.def = {...e.def, speed: 0, fireIntervalMs: 999999}; e.fireCdMs = 999999 }
    const ctrl = sim.targets.find(t => /laser|control/i.test(t.tag))!
    sim.applyDamageToTarget(ctrl, 999, 'pulse', {x: ctrl.x, y: ctrl.y})
    expect(ctrl.dead).toBe(true)
    expect(sim.fxEvents.some(f => f.kind === 'controlDestroyed')).toBe(true)
    // 与 Game 相同的处理：关闭离节点最近的 laser hazard
    laser!.periodMs = 1e9
    laser!.warnMs = 0
    laser!.activeMs = 0
    laser!.phaseMs = 0
    let everActive = false
    let everWarn = false
    for (let i = 0; i < 600; i++) {
      const out = stepWorld(room, 1000 / 60)
      if (laser!.active) everActive = true
      if (laser!.warning) everWarn = true
      if (out.activeHazards.includes(laser!)) everActive = true
    }
    expect(everActive).toBe(false)
    expect(everWarn).toBe(false)
    expect(laser!.active).toBe(false)
    sim.dispose()
  })

  it('index 11 首领房也有激光 + 控制节点（关闭后可安全输出）', () => {
    const room = createRoom(42, 1, 11)
    const ctrlDef = room.targets.find(t => /laser|control/i.test(t.tag))
    const laser = room.hazards.find(h => h.kind === 'laser')
    expect(ctrlDef).toBeTruthy()
    expect(laser).toBeTruthy()
    const sim = new CombatSim({room, roomId: room.roomId, mode: 'battle', weaponId: 'spark', slots: slotsOf('pulse'), curios: [], seed: 42})
    const ctrl = sim.targets.find(t => /laser|control/i.test(t.tag))!
    sim.applyDamageToTarget(ctrl, 999, 'pulse', {x: ctrl.x, y: ctrl.y})
    expect(sim.fxEvents.some(f => f.kind === 'controlDestroyed')).toBe(true)
    sim.dispose()
  })
})
