import {describe, expect, it} from 'vitest'
import {createRoom, finishRoom} from '../src/world/index'
import {ENEMY_DEFS} from '../src/content/enemies'
import {CombatSim} from '../src/engine/sim'
import {makeChip} from '../src/content/chips'
import type {Slots} from '../src/contracts'

const slotsOf = (...ids: string[]): Slots => [...ids.map(id => makeChip(id)), ...new Array(Math.max(0, 8 - ids.length)).fill(null)]
const IDLE = {moveX: 0, moveY: 0, aimAngle: 0, fireHeld: false, dash: false}

describe('世界层 createRoom 联调（首章 12 间）', () => {
  it('多种子：出生点可行走、敌人类型有定义、连续房间轮廓不重复', () => {
    for (const seed of [42, 7, 2026, 12345]) {
      let prev = ''
      for (let i = 0; i < 12; i++) {
        const room = createRoom(seed, 1, i)
        expect(room.canWalk(room.spawn.x, room.spawn.y), `seed ${seed} room ${i} spawn walkable`).toBe(true)
        for (const e of room.enemies) {
          expect(ENEMY_DEFS[e.type], `seed ${seed} room ${i} enemy type ${e.type}`).toBeTruthy()
        }
        for (const t of room.targets) {
          expect(typeof t.tag).toBe('string')
          expect(t.hp).toBeGreaterThan(0)
        }
        if (i > 0) expect(room.templateId, `seed ${seed} room ${i}`).not.toBe(prev)
        prev = room.templateId
      }
    }
  })

  it('首章第 0 间固定双岛：节点 tag=node 被战斗层识别为供能节点', () => {
    const room = createRoom(42, 1, 0)
    expect(room.templateId).toBe('double_island')
    expect(room.isDoubleIsland).toBe(true)
    const sim = new CombatSim({room, roomId: room.roomId, mode: 'battle', weaponId: 'spark', slots: [], curios: [], seed: 42})
    expect(sim.enemies.some(e => e.type === 'crawler')).toBe(true)
    expect(sim.enemies.some(e => e.type === 'spitter')).toBe(true)
    const nodes = sim.targets.filter(t => t.kind === 'node')
    expect(nodes.length).toBe(2)
    expect(nodes.every(n => n.maxHp === 60)).toBe(true)
    sim.dispose()
  })

  it('真实双岛房：近战怪沿 BFS 流场过桥并抵达玩家；全程不踩坑', () => {
    const room = createRoom(42, 1, 0)
    const sim = new CombatSim({room, roomId: 9001, mode: 'battle', weaponId: 'spark', slots: [], curios: [], seed: 42})
    const crawler = sim.enemies.find(e => e.type === 'crawler')!
    for (const e of sim.enemies) {
      if (e !== crawler) { e.def = {...e.def, speed: 0, fireIntervalMs: 999999}; e.fireCdMs = 999999 }
    }
    let usedBridge = false
    let crossed = false
    for (let i = 0; i < 900; i++) {
      sim.update(1000 / 60, IDLE)
      expect(room.canWalk(crawler.x, crawler.y), `crawler off floor at frame ${i}`).toBe(true)
      if (crawler.x >= 14 * 32 && crawler.x <= 16 * 32) usedBridge = true
      if (crawler.x < 14 * 32) crossed = true
      if (sim.player.hp < 100) break
    }
    expect(usedBridge).toBe(true)
    expect(crossed).toBe(true)
    expect(sim.player.hp).toBeLessThan(100)
    sim.dispose()
  })

  it('真实双岛房：冲刺越过 2 格坑并落在对岸', () => {
    const room = createRoom(42, 1, 0)
    const sim = new CombatSim({
      room, roomId: 9002, mode: 'battle', weaponId: 'spark', slots: [], curios: [], seed: 42,
      player: {x: 13 * 32 + 20, y: 8 * 32 + 16, lastWalkX: 13 * 32 + 20, lastWalkY: 8 * 32 + 16},
    })
    for (const e of sim.enemies) { e.def = {...e.def, speed: 0, fireIntervalMs: 999999}; e.fireCdMs = 999999 }
    sim.update(1000 / 60, {moveX: 1, moveY: 0, aimAngle: 0, fireHeld: false, dash: true})
    for (let i = 0; i < 20; i++) sim.update(1000 / 60, {moveX: 1, moveY: 0, aimAngle: 0, fireHeld: false, dash: false})
    expect(sim.player.x).toBeGreaterThanOrEqual(16 * 32)
    expect(room.canWalk(sim.player.x, sim.player.y)).toBe(true)
    sim.dispose()
  })

  it('真实双岛房：跨坑脉冲弹能打掉右岛节点', () => {
    const room = createRoom(42, 1, 0)
    const sim = new CombatSim({room, roomId: 9003, mode: 'battle', weaponId: 'spark', slots: slotsOf('pulse'), curios: [], seed: 42})
    for (const e of sim.enemies) { e.def = {...e.def, speed: 0, fireIntervalMs: 999999}; e.fireCdMs = 999999 }
    const node = sim.targets.find(t => t.kind === 'node')!
    const aim = Math.atan2(node.y - sim.player.y, node.x - sim.player.x)
    const hp0 = node.hp
    for (let i = 0; i < 120; i++) sim.update(1000 / 60, {moveX: 0, moveY: 0, aimAngle: aim, fireHeld: true, dash: false})
    expect(node.hp).toBeLessThan(hp0)
    expect(sim.damageLog.some(d => d.targetId === node.id && d.source === 'pulse' && d.amount > 0)).toBe(true)
    sim.dispose()
  })

  it('真实首领房：4 个供能节点 + 幽瞳护盾；节点全灭后破盾', () => {
    const room = createRoom(42, 1, 11)
    expect(room.isBossRoom).toBe(true)
    const sim = new CombatSim({room, roomId: 9011, mode: 'battle', weaponId: 'spark', slots: slotsOf('pulse'), curios: [], seed: 42})
    const boss = sim.boss()!
    expect(boss).toBeTruthy()
    expect(boss.type).toBe('warden')
    expect(sim.targets.filter(t => t.kind === 'node').length).toBe(4)
    expect(sim.shieldActive).toBe(true)
    const hp0 = boss.hp
    expect(sim.applyDamageToEnemy(boss, 50, 'pulse', {x: boss.x, y: boss.y})).toBe(false)
    expect(boss.hp).toBe(hp0)
    for (const n of sim.targets.filter(t => t.kind === 'node')) sim.applyDamageToTarget(n, 200, 'pulse', {x: n.x, y: n.y})
    sim.update(1000 / 60, IDLE)
    expect(sim.shieldActive).toBe(false)
    expect(sim.fxEvents.some(f => f.kind === 'shieldBreak')).toBe(true)
    sim.applyDamageToEnemy(boss, 50, 'pulse', {x: boss.x, y: boss.y})
    expect(boss.hp).toBe(hp0 - 50)
    sim.dispose()
  })

  it('finishRoom 幂等：只解锁一次，返回同一批星门', () => {
    const room = createRoom(42, 1, 0)
    expect(room.doorOptions.every(d => !d.unlocked)).toBe(true)
    const d1 = finishRoom(room)
    const d2 = finishRoom(room)
    expect(d1).toBe(d2)
    expect(d1.every(d => d.unlocked)).toBe(true)
    expect(d1.map(d => d.kind)).toEqual(['chip', 'fragment'])
    expect(room.isCleared).toBe(true)
  })

  it('第 1、2 章 Boss 房清场后解锁「下一章」星门（kind=next_chapter）', () => {
    for (const [ch, bossIdx] of [[1, 11], [2, 13]] as const) {
      const room = createRoom(42, ch, bossIdx)
      expect(room.isBossRoom).toBe(true)
      expect(room.doorOptions.every(d => !d.unlocked)).toBe(true)
      const doors = finishRoom(room)
      expect(doors.length).toBeGreaterThanOrEqual(1)
      expect(doors.every(d => d.unlocked && d.kind === 'next_chapter' && d.label === '下一章')).toBe(true)
    }
  })
})
