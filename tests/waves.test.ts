// 多波增援：波次节奏回归（2026-12-21 钧贺确认恢复多波控制关卡节奏）。
import {describe, expect, it} from 'vitest'
import {pickWaveModes, wavesForRoom, roomHpMultiplier} from '../src/engine/waves'
import {createRoom} from '../src/world/index'
import {ENEMY_DEFS} from '../src/content/enemies'
import {makeSim, makeTestRoom, slotsOf, step, IDLE} from './fixtures'

describe('每房波次数 wavesForRoom', () => {
  it('普通房按房号 3→4→5 波；Boss 房 / 无敌人房为 1 波', () => {
    expect([0, 1, 2, 3].map(i => wavesForRoom(i, false, 3))).toEqual([3, 3, 3, 3])
    expect([4, 5, 6, 7].map(i => wavesForRoom(i, false, 4))).toEqual([4, 4, 4, 4])
    expect([8, 9, 10, 11, 12, 13, 14, 15].map(i => wavesForRoom(i, false, 5))).toEqual([5, 5, 5, 5, 5, 5, 5, 5])
    expect(wavesForRoom(10, true, 1)).toBe(1) // Boss 房
    expect(wavesForRoom(10, false, 0)).toBe(1) // 无敌人房
  })
})

describe('CombatSim 多波增援', () => {
  it('清完一波不会直接判定清场；800ms 后刷下一波（Day3：房间倍率 ×1.0，每波 +10%），全部波次清完才 isCleared', () => {
    const sim = makeSim(makeTestRoom({enemies: [{x: 600, y: 272, type: 'crawler'}]}), slotsOf())
    sim.waveTotal = 3
    expect(sim.wave).toBe(1)
    const hp1 = sim.enemies[0].maxHp
    sim.enemies.forEach(e => { e.dead = true })
    expect(sim.isCleared()).toBe(false)
    step(sim, 30, IDLE) // 500ms：还在波间停顿
    expect(sim.wave).toBe(1)
    expect(sim.enemies.filter(e => !e.dead).length).toBe(0)
    step(sim, 30, IDLE) // 累计 1000ms > 800ms：增援抵达
    expect(sim.wave).toBe(2)
    expect(sim.enemies.filter(e => !e.dead).length).toBe(1)
    expect(sim.enemies.find(e => !e.dead)?.maxHp).toBe(Math.round(hp1 * 1.10))
    expect(sim.isCleared()).toBe(false)
    sim.enemies.forEach(e => { e.dead = true })
    step(sim, 60, IDLE)
    expect(sim.wave).toBe(3)
    expect(sim.enemies.filter(e => !e.dead).length).toBe(1)
    expect(sim.enemies.find(e => !e.dead)?.maxHp).toBe(Math.round(hp1 * 1.20))
    sim.enemies.forEach(e => { e.dead = true })
    expect(sim.isCleared()).toBe(true)
  })
})

describe('多样化刷怪方式（ambush / staggered / rush / elite_drop）', () => {
  it('pickWaveModes：首章首房全 standard，后段与第 2/3 章解锁多种方式', () => {
    expect(pickWaveModes(42, 1, 0, false, 3)).toEqual(['standard', 'standard'])
    expect(pickWaveModes(42, 1, 11, true, 1)).toEqual([])
    const ch1Mid = pickWaveModes(42, 1, 5, false, 4)
    expect(ch1Mid.length).toBe(3)
    expect(ch1Mid[ch1Mid.length - 1]).toBe('elite_drop')
    const ch2 = pickWaveModes(42, 2, 4, false, 4)
    expect(ch2.some(m => m !== 'standard')).toBe(true)
    const ch3 = pickWaveModes(42, 3, 8, false, 5)
    expect(ch3.length).toBe(4)
    expect(ch3[ch3.length - 1]).toBe('elite_drop')
    expect(new Set(ch3).size).toBeGreaterThanOrEqual(2)
  })

  it('ambush：清波后先进入 pendingSpawns（期间未清场），预警结束后围攻玩家且全在可行走地板上', () => {
    const room = makeTestRoom({
      spawn: {x: 480, y: 272},
      enemies: [
        {x: 200, y: 272, type: 'crawler'},
        {x: 760, y: 272, type: 'crawler'},
        {x: 480, y: 120, type: 'spitter'},
        {x: 480, y: 420, type: 'spitter'},
      ],
    })
    const sim = makeSim(room, slotsOf(), {waveTotal: 2, waveModes: ['ambush']})
    sim.enemies.forEach(e => { e.dead = true })
    step(sim, 30, IDLE) // 500ms > 450ms，触发伏击但仍在预警中
    expect(sim.wave).toBe(2)
    expect(sim.pendingSpawns.length).toBe(4)
    expect(sim.enemies.filter(e => !e.dead).length).toBe(0)
    expect(sim.isCleared()).toBe(false)

    step(sim, 42, IDLE) // 再走 700ms，伏击落地
    expect(sim.pendingSpawns.length).toBe(0)
    const alive = sim.enemies.filter(e => !e.dead)
    expect(alive.length).toBe(4)
    for (const e of alive) {
      expect(room.canWalk(e.x, e.y)).toBe(true)
    }
    const xs = alive.map(e => e.x)
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(150)
  })

  it('staggered：连续增援分批落地，而不是同一帧全部刷出', () => {
    const room = makeTestRoom({
      enemies: [
        {x: 700, y: 180, type: 'crawler'},
        {x: 700, y: 240, type: 'crawler'},
        {x: 700, y: 300, type: 'crawler'},
        {x: 700, y: 360, type: 'crawler'},
      ],
    })
    const sim = makeSim(room, slotsOf(), {waveTotal: 2, waveModes: ['staggered']})
    sim.enemies.forEach(e => { e.dead = true })
    step(sim, 30, IDLE) // 500ms 触发 staggered
    expect(sim.pendingSpawns.length).toBe(4)
    step(sim, 32, IDLE) // 533ms：第 1 批（2 只）落地，第 2 批仍在等待
    expect(sim.enemies.filter(e => !e.dead).length).toBe(2)
    expect(sim.pendingSpawns.length).toBe(2)
    step(sim, 30, IDLE) // 再走 500ms：第 2 批全部落地
    expect(sim.enemies.filter(e => !e.dead).length).toBe(4)
    expect(sim.pendingSpawns.length).toBe(0)
  })

  it('rush：残敌 ≤2 且持续 ≥1.8s 时提前触发下一波（双波交叠压迫）', () => {
    const room = makeTestRoom({
      enemies: [
        {x: 700, y: 272, type: 'spitter'},
        {x: 760, y: 272, type: 'spitter'},
      ],
    })
    const sim = makeSim(room, slotsOf(), {waveTotal: 2, waveModes: ['rush']})
    // 不清掉敌人，仅运行 2.3s（1.8s 阈值 + 0.4s 延迟）
    for (const e of sim.enemies) { e.def = {...e.def, speed: 0, fireIntervalMs: 999999}; e.fireCdMs = 999999 }
    step(sim, 145, IDLE)
    expect(sim.wave).toBe(2)
    expect(sim.lastSpawnMode).toBe('rush')
    expect(sim.pendingSpawns.length + sim.enemies.filter(e => !e.dead).length).toBeGreaterThan(2)
  })

  it('elite_drop：第 1 只增援带有 elite 标记且血量高于普通增援', () => {
    const room = makeTestRoom({
      enemies: [
        {x: 700, y: 220, type: 'crawler'},
        {x: 700, y: 320, type: 'crawler'},
      ],
    })
    const sim = makeSim(room, slotsOf(), {waveTotal: 2, waveModes: ['elite_drop']})
    const baseHp = sim.enemies[0].maxHp
    sim.enemies.forEach(e => { e.dead = true })
    step(sim, 30, IDLE) // 触发 elite_drop
    expect(sim.pendingSpawns.some(ps => ps.elite)).toBe(true)
    step(sim, 48, IDLE) // 落地
    const alive = sim.enemies.filter(e => !e.dead)
    const elite = alive.find(e => e.elite)
    const normal = alive.find(e => !e.elite)
    expect(elite).toBeTruthy()
    expect(normal).toBeTruthy()
    expect(elite!.maxHp).toBeGreaterThan(normal!.maxHp)
    expect(elite!.maxHp).toBe(Math.round(baseHp * 1.10 * 1.65))
  })

  it('精英怪强化：第 2/3 章首波带精英、远程 3 连扇形弹、近战 6 发星芒弹、击杀掉 3 枚能量球', () => {
    const ch2Room = createRoom(42, 2, 3)
    const ch3Room = createRoom(42, 3, 4)
    expect(ch2Room.enemies.filter(e => e.elite).length).toBeGreaterThanOrEqual(2)
    expect(ch3Room.enemies.filter(e => e.elite).length).toBeGreaterThanOrEqual(3)

    const ch2Sim = makeSim(ch2Room, slotsOf())
    const ch2Elite = ch2Sim.enemies.find(e => e.elite)!
    expect(ch2Elite).toBeTruthy()
    // Day3 房间插值（试玩选定曲线）：第2章 index=3 → 1.8 + (2.8-1.8)*3/12 = 2.05；
    // 2026-12-22 晚：怪物初始血量 ×2.5，再乘房间插值与精英 ×1.65。
    expect(roomHpMultiplier(2, 3)).toBeCloseTo(2.05, 6)
    expect(ch2Elite.maxHp).toBe(Math.round(ENEMY_DEFS[ch2Elite.type].hp * 2.5 * 2.05 * 1.65))
    ch2Sim.dispose()

    // 远程精英 3 连扇形弹 vs 普通远程 1 发
    const spitterRoom = makeTestRoom({
      spawn: {x: 300, y: 272},
      enemies: [{x: 520, y: 272, type: 'spitter', elite: true}],
    })
    const spSim = makeSim(spitterRoom, slotsOf())
    const se = spSim.enemies[0]
    se.fireCdMs = 0
    step(spSim, 1, IDLE)
    expect(spSim.enemyBullets.length).toBe(3)
    spSim.dispose()

    const normalSpSim = makeSim(
      makeTestRoom({spawn: {x: 300, y: 272}, enemies: [{x: 520, y: 272, type: 'spitter'}]}),
      slotsOf(),
    )
    normalSpSim.enemies[0].fireCdMs = 0
    step(normalSpSim, 1, IDLE)
    expect(normalSpSim.enemyBullets.length).toBe(1)
    normalSpSim.dispose()

    // 近战精英 6 发金色星芒弹
    const crawlerRoom = makeTestRoom({
      spawn: {x: 300, y: 272},
      enemies: [{x: 480, y: 272, type: 'crawler', elite: true}],
    })
    const crSim = makeSim(crawlerRoom, slotsOf())
    crSim.enemies[0].fireCdMs = 0
    step(crSim, 1, IDLE)
    expect(crSim.enemyBullets.length).toBe(6)

    // 击杀精英掉落 3 枚能量球 + 精英击破提示
    const eliteEnemy = crSim.enemies[0]
    crSim.applyDamageToEnemy(eliteEnemy, 9999, 'pulse', {x: eliteEnemy.x, y: eliteEnemy.y})
    expect(crSim.pickups.filter(p => p.type === 'energy').length).toBe(3)
    expect(crSim.fxEvents.some(f => f.text === '精英击破!')).toBe(true)
    crSim.dispose()
  })
})
