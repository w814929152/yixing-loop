import {describe, expect, it} from 'vitest'
import {CombatSim} from '../src/engine/sim'
import {makeTestRoom, doubleIslandRoom, slotsOf, makeSim, step, addDummyEnemy} from './fixtures'

describe('移动 / 冲刺 / 跨坑', () => {
  it('玩家可正常移动并被墙挡住', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('pulse'))
    step(sim, 30, {moveX: 1, moveY: 0})
    expect(sim.player.x).toBeGreaterThan(260)
    const y0 = sim.player.y
    step(sim, 30, {moveX: 0, moveY: -1})
    expect(sim.player.y).toBeLessThan(y0)
    // 撞左侧外墙：不会走出房间
    step(sim, 200, {moveX: -1, moveY: 0})
    expect(sim.player.x).toBeGreaterThan(32)
  })

  it('冲刺可越过两格宽的坑并落在对岸', () => {
    const pits: [number, number][] = []
    for (let y = 1; y < 16; y++) { pits.push([13, y], [14, y]) }
    const room = makeTestRoom({pits, spawn: {x: 400, y: 272}})
    const sim = makeSim(room, slotsOf('pulse'))
    step(sim, 1, {moveX: 1, dash: true})
    step(sim, 20, {moveX: 1})
    expect(sim.player.x).toBeGreaterThan(490)
    expect(room.canWalk(sim.player.x, sim.player.y)).toBe(true)
  })

  it('冲刺落点仍在坑里时回到最后的可站立点', () => {
    const pits: [number, number][] = []
    for (let y = 1; y < 16; y++) for (let x = 13; x <= 17; x++) pits.push([x, y])
    const room = makeTestRoom({pits, spawn: {x: 400, y: 272}})
    const sim = makeSim(room, slotsOf('pulse'))
    const startX = sim.player.x
    step(sim, 1, {moveX: 1, dash: true})
    step(sim, 25, {moveX: 1})
    expect(room.canWalk(sim.player.x, sim.player.y)).toBe(true)
    expect(sim.player.x).toBeLessThan(416) // 回到左岸，不会停在坑里
    expect(sim.player.x).toBeGreaterThanOrEqual(startX)
  })

  it('跨坑射击：子弹可飞越坑命中对岸目标', () => {
    const pits: [number, number][] = []
    for (let y = 1; y < 16; y++) { pits.push([13, y], [14, y]) }
    const room = makeTestRoom({pits, spawn: {x: 240, y: 272}})
    const sim = makeSim(room, slotsOf('pulse'))
    const enemy = addDummyEnemy(sim, 720, 272, 100)
    step(sim, 70, {aimAngle: 0, fireHeld: true})
    expect(enemy.hp).toBeLessThan(100)
    expect(sim.damageLog.some(d => d.targetId === enemy.id && d.source === 'pulse' && d.amount > 0)).toBe(true)
  })

  it('近战怪走 BFS 流场通过双岛桥抵达玩家，不会踩进坑里', () => {
    const room = doubleIslandRoom()
    const sim = makeSim(room, [])
    const e = sim.enemies[0]
    let onBridge = false
    for (let i = 0; i < 720; i++) {
      sim.update(1000 / 60, {moveX: 0, moveY: 0, aimAngle: 0, fireHeld: false, dash: false})
      if (e.dead) break
      expect(room.canWalk(e.x, e.y)).toBe(true)
      if (e.x > 400 && e.x < 500) {
        expect(e.y).toBeGreaterThanOrEqual(7 * 32 - 12)
        expect(e.y).toBeLessThanOrEqual(10 * 32 + 12)
        onBridge = true
      }
      if (sim.player.hp < 100) break
    }
    expect(onBridge).toBe(true)
    expect(sim.player.hp).toBeLessThan(100)
  })
})
