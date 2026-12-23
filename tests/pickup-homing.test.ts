// 回归：能量/治疗拾取物在 220ms 后必须真正吸附到玩家，不能因为切向速度绕圈。
import {describe, expect, it} from 'vitest'
import {addDummyEnemy, IDLE, makeSim, makeTestRoom} from './fixtures'

describe('拾取物吸附', () => {
  it('带切向速度 300 的拾取物会进入拾取圈被吃掉，不再永远绕玩家转', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 300, y: 272}}), [])
    addDummyEnemy(sim, 800, 272, 100000, 'crawler', 0)
    const p = sim.player
    ;(sim as any).spawnPickup(p.x + 120, p.y, 'energy', 4)
    const k = sim.pickups[sim.pickups.length - 1]
    k.vx = 0
    k.vy = 300 // 纯切向：旧实现会因持续加速不收敛而绕圈
    for (let i = 0; i < 120; i++) sim.update(1000 / 60, {...IDLE})
    expect(sim.pickups.find(x => x.id === k.id)).toBeUndefined()
    expect(k.dead).toBe(true)
  })
})
