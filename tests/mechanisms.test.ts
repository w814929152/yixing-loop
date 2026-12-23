import {describe, expect, it} from 'vitest'
import {makeTestRoom, slotsOf, makeSim, step, addDummyEnemy} from './fixtures'

describe('v1.5 箱庭交互机关 · 战斗层联动', () => {
  it('爆炸能源罐：击破后 0.42s 延迟引爆，炸伤敌我双方，每罐只爆一次', () => {
    const room = makeTestRoom({
      spawn: {x: 280, y: 272},
      targets: [{id: 'barrel-1', tag: 'barrel', x: 340, y: 272, hp: 8, radius: 12}],
    })
    const sim = makeSim(room, slotsOf('pulse'))
    const enemy = addDummyEnemy(sim, 340, 300, 100, 'crawler', 0)
    enemy.radius = 12
    const barrel = sim.targets[0]
    expect(sim.applyDamageToTarget(barrel, 8, 'pulse', {x: barrel.x, y: barrel.y})).toBe(true)
    expect(barrel.dead).toBe(true)
    // 不是立刻爆：先出现 420ms 的引爆预警
    expect(sim.pendingExplosions.length).toBe(1)
    expect(sim.pendingExplosions[0].delayMs).toBe(420)
    expect(sim.pendingExplosions[0].source).toBe('barrel')
    step(sim, 10)
    expect(enemy.hp).toBe(100) // 还没到引爆时间
    expect(sim.player.hp).toBe(100)
    step(sim, 20) // 约 500ms：引爆
    expect(sim.pendingExplosions.length).toBe(0)
    expect(enemy.hp).toBeLessThan(100) // 炸伤敌人
    expect(sim.player.hp).toBeLessThan(100) // 也炸伤玩家（敌我双方）
    // 每罐只爆一次：继续步进不会再次出现同一罐的爆炸
    const explosions = sim.counters.explosions
    step(sim, 60)
    expect(sim.counters.explosions).toBe(explosions)
  })

  it('爆炸能源罐连锁：相邻能源罐依次殉爆（各自只爆一次）', () => {
    const room = makeTestRoom({
      spawn: {x: 100, y: 272},
      targets: [
        {id: 'b1', tag: 'barrel', x: 340, y: 272, hp: 8, radius: 12},
        {id: 'b2', tag: 'barrel', x: 390, y: 272, hp: 8, radius: 12},
      ],
    })
    const sim = makeSim(room, slotsOf('pulse'))
    sim.applyDamageToTarget(sim.targets[0], 8, 'pulse', {x: 340, y: 272})
    step(sim, 40) // b1 爆炸（420ms）→ 波及 b2 → b2 再等 420ms
    expect(sim.targets[1].dead).toBe(true)
    step(sim, 40)
    expect(sim.counters.explosions).toBe(2)
    step(sim, 60)
    expect(sim.counters.explosions).toBe(2) // 不会重复结算
  })

  it('重力装置：被命中后激活 1.2s 内吸，把普通敌人拉向中心', () => {
    const room = makeTestRoom({
      spawn: {x: 200, y: 272},
      targets: [{id: 'g1', tag: 'gravity_device', x: 400, y: 272, hp: 100, radius: 14}],
    })
    const sim = makeSim(room, slotsOf('pulse'))
    const enemy = addDummyEnemy(sim, 520, 272, 100, 'crawler', 0)
    sim.applyDamageToTarget(sim.targets[0], 10, 'pulse', {x: 400, y: 272})
    expect(sim.fxEvents.some(f => f.kind === 'gravityPulse')).toBe(true)
    step(sim, 30)
    expect(enemy.x).toBeLessThan(520)
    expect(Math.abs(enemy.x - 400)).toBeLessThan(Math.abs(520 - 400))
    // 冷却期内重复命中不会连续触发
    sim.applyDamageToTarget(sim.targets[0], 10, 'pulse', {x: 400, y: 272})
    expect(sim.fxEvents.filter(f => f.kind === 'gravityPulse').length).toBe(1)
  })

  it('激光控制节点：被击破时发出 controlDestroyed 事件（由 Game 关闭对应激光）', () => {
    const room = makeTestRoom({
      spawn: {x: 200, y: 272},
      targets: [{id: 'laser-ctrl', tag: 'laser_control', x: 500, y: 272, hp: 10, radius: 12}],
    })
    const sim = makeSim(room, slotsOf('pulse'))
    expect(sim.applyDamageToTarget(sim.targets[0], 20, 'pulse', {x: 500, y: 272})).toBe(true)
    expect(sim.fxEvents.some(f => f.kind === 'controlDestroyed' && f.targetId === 'laser-ctrl')).toBe(true)
  })
})
