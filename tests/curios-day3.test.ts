import {describe, expect, it} from 'vitest'
import {makeSim, makeTestRoom, slotsOf, step, addDummyEnemy, IDLE} from './fixtures'
import {CURIOS} from '../src/content/curios'
import {hashSeed} from '../src/core/rng'
import type {CombatSim} from '../src/engine/sim'
import type {InputFrame} from '../src/engine/types'

function stepUntil(sim: CombatSim, cond: () => boolean, maxFrames = 400, input: Partial<InputFrame> = {}): boolean {
  for (let i = 0; i < maxFrames; i++) {
    step(sim, 1, input)
    if (cond()) return true
  }
  return cond()
}

const DASH_RIGHT = (sim: CombatSim): void => {
  step(sim, 1, {moveX: 1, dash: true, aimAngle: 0})
  step(sim, 11, {moveX: 1, aimAngle: 0}) // 11 帧冲刺位移（180ms）
  step(sim, 2) // 冲刺结束落定，不再继续行走
}

describe('Day3 奇物池', () => {
  it('扩充到 12 件（2 已有 + 10 新增），id 唯一、字段齐全', () => {
    expect(CURIOS).toHaveLength(12)
    expect(new Set(CURIOS.map(c => c.id)).size).toBe(12)
    for (const c of CURIOS) {
      expect(c.name.length).toBeGreaterThan(1)
      expect(c.tagline.length).toBeGreaterThan(3)
      expect(c.desc.length).toBeGreaterThan(10)
      expect(c.color).toMatch(/^#[0-9a-f]{6}$/i)
    }
    expect(CURIOS.map(c => c.id)).toEqual(expect.arrayContaining([
      'accumulator', 'beacon', 'polarPrism', 'returnLens', 'frostWheel',
      'loopSeal', 'heatTile', 'repairBadge', 'tempoWheel', 'phaseFilm',
    ]))
  })
})

describe('Day3 奇物 · C01 静默蓄压器', () => {
  it('连续 1.2 秒无成功主射后蓄压，下一次付费主射首个直接命中 +35%，只一份', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pulse'), {curios: ['accumulator']})
    const e = addDummyEnemy(sim, 300, 272, 100000, 'crawler', 0)
    step(sim, 71)
    expect(sim.fxEvents.some(f => f.kind === 'curioReady' && f.text === '蓄压')).toBe(false)
    step(sim, 1)
    expect(sim.fxEvents.some(f => f.kind === 'curioReady' && f.text === '蓄压')).toBe(true)
    // 只储存一份：蓄压后继续等待更久，不会重复点亮
    step(sim, 150)
    expect(sim.fxEvents.filter(f => f.kind === 'curioReady' && f.text === '蓄压')).toHaveLength(1)
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 20)
    const hits = sim.damageLog.filter(d => d.targetId === e.id && d.source === 'pulse')
    expect(hits).toHaveLength(1)
    expect(hits[0].amount).toBeCloseTo(11 * 1.35, 5)
    // 后续主射正常
    step(sim, 20)
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 20)
    const hits2 = sim.damageLog.filter(d => d.targetId === e.id && d.source === 'pulse')
    expect(hits2.length).toBeGreaterThan(1)
    expect(hits2[1].amount).toBeCloseTo(11, 5)
  })

  it('射空也消耗蓄压，下一枪不继承', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pulse'), {curios: ['accumulator']})
    const e = addDummyEnemy(sim, 300, 272, 100000, 'crawler', 0)
    step(sim, 72)
    step(sim, 1, {aimAngle: -Math.PI / 2, fireHeld: true})
    step(sim, 30)
    expect(sim.damageLog).toHaveLength(0)
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 20)
    const hits = sim.damageLog.filter(d => d.targetId === e.id && d.source === 'pulse')
    expect(hits).toHaveLength(1)
    expect(hits[0].amount).toBeCloseTo(11, 5)
  })

  it('成功主射重置蓄压计时', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pulse'), {curios: ['accumulator']})
    addDummyEnemy(sim, 300, 272, 100000, 'crawler', 0)
    step(sim, 60) // 1000ms，还没蓄压
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.fxEvents.some(f => f.kind === 'curioReady' && f.text === '蓄压')).toBe(false)
    step(sim, 65) // 自成功主射起约 1083ms
    expect(sim.fxEvents.some(f => f.kind === 'curioReady' && f.text === '蓄压')).toBe(false)
    step(sim, 10)
    expect(sim.fxEvents.some(f => f.kind === 'curioReady' && f.text === '蓄压')).toBe(true)
  })

  it('回流不重新获得蓄压，主射加成不传给回流命中；爆炸不吃直接命中加成', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pulse', 'hit', 'loop'), {curios: ['accumulator']})
    const e = addDummyEnemy(sim, 300, 272, 100000, 'crawler', 0)
    e.radius = 30
    step(sim, 72)
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 60)
    const hits = sim.damageLog.filter(d => d.targetId === e.id && d.source === 'pulse')
    expect(hits.length).toBeGreaterThan(2)
    expect(hits[0].amount).toBeCloseTo(11 * 1.35, 5)
    expect(hits.filter(h => h.amount > 11.5)).toHaveLength(1)
    for (const h of hits.slice(1)) expect(h.amount).toBeCloseTo(11, 5)

    const sim2 = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('blast', 'pulse'), {curios: ['accumulator']})
    const e2 = addDummyEnemy(sim2, 300, 272, 100000, 'crawler', 0)
    step(sim2, 72)
    step(sim2, 1, {aimAngle: 0, fireHeld: true})
    step(sim2, 20)
    const pulse = sim2.damageLog.filter(d => d.targetId === e2.id && d.source === 'pulse')
    const blast = sim2.damageLog.filter(d => d.targetId === e2.id && d.source === 'blast')
    expect(pulse[0].amount).toBeCloseTo(11 * 1.35, 5)
    expect(blast[0].amount).toBeCloseTo(5.5, 5) // 爆炸仍为原有直接伤害，不继承 +35%
  })

  it('试射与实战状态隔离（各自独立蓄压）', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const battle = makeSim(room, slotsOf('pulse'), {curios: ['accumulator'], roomId: 9101})
    const trial = makeSim(room, slotsOf('pulse'), {curios: ['accumulator'], roomId: 9102, mode: 'trial', practice: true})
    step(trial, 72)
    expect(trial.fxEvents.some(f => f.kind === 'curioReady' && f.text === '蓄压')).toBe(true)
    expect(battle.fxEvents.some(f => f.kind === 'curioReady' && f.text === '蓄压')).toBe(false)
  })
})

describe('Day3 奇物 · C02 跃迁信标', () => {
  it('成功冲刺结束时标记 96px 内最近敌人，标记内首个直接命中 +30% 并消耗', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pulse'), {curios: ['beacon']})
    const e = addDummyEnemy(sim, 330, 272, 100000, 'crawler', 0)
    DASH_RIGHT(sim)
    expect(sim.fxEvents.some(f => f.kind === 'curioMark')).toBe(true)
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 20)
    const hits = sim.damageLog.filter(d => d.targetId === e.id)
    expect(hits).toHaveLength(1)
    expect(hits[0].amount).toBeCloseTo(11 * 1.3, 5)
    step(sim, 20)
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 20)
    const hits2 = sim.damageLog.filter(d => d.targetId === e.id)
    expect(hits2).toHaveLength(2)
    expect(hits2[1].amount).toBeCloseTo(11, 5)
  })

  it('4 秒冷却内重复冲刺不叠标记，冷却结束后可再次标记', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pulse'), {curios: ['beacon']})
    addDummyEnemy(sim, 330, 272, 100000, 'crawler', 0)
    DASH_RIGHT(sim)
    expect(sim.fxEvents.filter(f => f.kind === 'curioMark')).toHaveLength(1)
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 20)
    step(sim, 40) // 冲刺冷却已好，但仍在信标 4 秒冷却内
    sim.player.x = 300; sim.player.y = 272; sim.player.lastWalkX = 300; sim.player.lastWalkY = 272
    DASH_RIGHT(sim)
    expect(sim.fxEvents.filter(f => f.kind === 'curioMark')).toHaveLength(1)
    step(sim, 180) // 越过 4 秒冷却
    sim.player.x = 300; sim.player.y = 272; sim.player.lastWalkX = 300; sim.player.lastWalkY = 272
    DASH_RIGHT(sim)
    expect(sim.fxEvents.filter(f => f.kind === 'curioMark')).toHaveLength(2)
  })

  it('跨墙不标记；Boss 不标记；精英可以标记', () => {
    const open = makeTestRoom({spawn: {x: 200, y: 272}})
    const simOpen = makeSim(open, slotsOf('pulse'), {curios: ['beacon']})
    addDummyEnemy(simOpen, 380, 272, 100000, 'crawler', 0)
    DASH_RIGHT(simOpen)
    expect(simOpen.fxEvents.some(f => f.kind === 'curioMark')).toBe(true)

    const blocked = makeTestRoom({spawn: {x: 200, y: 272}, walls: [[10, 8]]})
    const simBlocked = makeSim(blocked, slotsOf('pulse'), {curios: ['beacon']})
    addDummyEnemy(simBlocked, 380, 272, 100000, 'crawler', 0)
    DASH_RIGHT(simBlocked)
    expect(simBlocked.fxEvents.some(f => f.kind === 'curioMark')).toBe(false)

    const simBoss = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pulse'), {curios: ['beacon']})
    const boss = addDummyEnemy(simBoss, 330, 272, 100000, 'crawler', 0)
    boss.isBoss = true
    DASH_RIGHT(simBoss)
    expect(simBoss.fxEvents.some(f => f.kind === 'curioMark')).toBe(false)

    const simElite = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pulse'), {curios: ['beacon']})
    const elite = addDummyEnemy(simElite, 330, 272, 100000, 'crawler', 0)
    elite.elite = true
    DASH_RIGHT(simElite)
    expect(simElite.fxEvents.some(f => f.kind === 'curioMark')).toBe(true)
  })

  it('标记 2 秒后过期，过期命中无加成', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pulse'), {curios: ['beacon']})
    const e = addDummyEnemy(sim, 330, 272, 100000, 'crawler', 0)
    DASH_RIGHT(sim)
    expect(sim.fxEvents.some(f => f.kind === 'curioMark')).toBe(true)
    step(sim, 130)
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 20)
    const hits = sim.damageLog.filter(d => d.targetId === e.id)
    expect(hits).toHaveLength(1)
    expect(hits[0].amount).toBeCloseTo(11, 5)
  })
})

describe('Day3 奇物 · C03 偏振棱镜', () => {
  it('第一束直接激光对沿射线第二个不同敌人 +30%，第三个、线外与机关不加', () => {
    const room = makeTestRoom({
      spawn: {x: 200, y: 272},
      targets: [{id: 'node-1', tag: 'node', x: 360, y: 272, hp: 500, radius: 12}],
    })
    const sim = makeSim(room, slotsOf('laser'), {curios: ['polarPrism']})
    const a = addDummyEnemy(sim, 440, 272, 100000, 'crawler', 0); a.radius = 14
    const b = addDummyEnemy(sim, 540, 272, 100000, 'crawler', 0); b.radius = 14
    const c = addDummyEnemy(sim, 640, 272, 100000, 'crawler', 0); c.radius = 14
    const off = addDummyEnemy(sim, 440, 340, 100000, 'crawler', 0); off.radius = 14
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(500 - sim.targets[0].hp).toBeCloseTo(34, 5) // 机关不是「第二个敌人」，也不附伤
    expect(100000 - a.hp).toBeCloseTo(34, 5)
    expect(100000 - b.hp).toBeCloseTo(34 * 1.3, 5)
    expect(100000 - c.hp).toBeCloseTo(34, 5)
    expect(off.hp).toBe(100000)
  })

  it('第二个敌人按沿射线距离判定，而不是敌人数组顺序；每根一次（每次主射重新判定）', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('laser'), {curios: ['polarPrism']})
    const far = addDummyEnemy(sim, 540, 272, 100000, 'crawler', 0); far.radius = 14
    const near = addDummyEnemy(sim, 440, 272, 100000, 'crawler', 0); near.radius = 14
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(100000 - near.hp).toBeCloseTo(34, 5)
    expect(100000 - far.hp).toBeCloseTo(34 * 1.3, 5)
    step(sim, 10)
    step(sim, 1, {aimAngle: 0, fireHeld: true}) // 第二根：仍可对第二个敌人加成
    expect(100000 - far.hp).toBeCloseTo(34 * 1.3 * 2, 5)
  })

  it('只有一个敌人无加成；触发子段激光无加成', () => {
    const simOne = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('laser'), {curios: ['polarPrism']})
    const only = addDummyEnemy(simOne, 440, 272, 100000, 'crawler', 0); only.radius = 14
    step(simOne, 1, {aimAngle: 0, fireHeld: true})
    expect(100000 - only.hp).toBeCloseTo(34, 5)

    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pulse', 'hit', 'laser'), {curios: ['polarPrism']})
    const a = addDummyEnemy(sim, 300, 272, 100000, 'crawler', 0); a.radius = 14
    const b = addDummyEnemy(sim, 500, 272, 100000, 'crawler', 0); b.radius = 14
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 40)
    expect(100000 - b.hp).toBeCloseTo(34, 5) // 命中触发出来的激光不是「直接主射」
  })
})

describe('Day3 奇物 · C04 折返镜片', () => {
  it('首次真实撞墙折返子段的首个直接命中 +35%，不新增折返次数', () => {
    const room = makeTestRoom({walls: [[10, 8]]})
    const sim = makeSim(room, slotsOf('laser', 'returnWall', 'scatter'), {curios: ['returnLens']})
    const e = addDummyEnemy(sim, 280, 272, 100000, 'crawler', 0); e.radius = 30
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 30)
    const scatter = sim.damageLog.filter(d => d.targetId === e.id && d.source === 'scatter')
    expect(scatter.length).toBeGreaterThan(0)
    expect(scatter[0].amount).toBeCloseTo(6 * 1.35, 5)
    expect(scatter.slice(1).every(d => Math.abs(d.amount - 6) < 1e-6)).toBe(true)
    const kinds = sim.spawnLog.map(s => s.kind)
    expect(kinds.filter(k => k === 'laser')).toHaveLength(1)
    expect(kinds.filter(k => k === 'scatter')).toHaveLength(5)

    const plain = makeSim(makeTestRoom({walls: [[10, 8]]}), slotsOf('laser', 'returnWall', 'scatter'))
    const e2 = addDummyEnemy(plain, 280, 272, 100000, 'crawler', 0); e2.radius = 30
    step(plain, 1, {aimAngle: 0, fireHeld: true})
    step(plain, 30)
    const scatter2 = plain.damageLog.filter(d => d.targetId === e2.id && d.source === 'scatter')
    expect(scatter2.length).toBe(scatter.length)
    expect(scatter2.every(d => Math.abs(d.amount - 6) < 1e-6)).toBe(true)
  })

  it('消散触发不是撞墙折返，不加成', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pulse', 'expire', 'scatter'), {curios: ['returnLens']})
    const e = addDummyEnemy(sim, 300, 272, 100000, 'crawler', 0); e.radius = 30
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 30)
    const scatter = sim.damageLog.filter(d => d.targetId === e.id && d.source === 'scatter')
    expect(scatter.length).toBeGreaterThan(0)
    expect(scatter.every(d => Math.abs(d.amount - 6) < 1e-6)).toBe(true)
  })
})

describe('Day3 奇物 · C05 冷凝飞轮', () => {
  it('旋转飞刃命中非 Boss 敌人施加 0.8 秒减速，位移按 30% 缩减', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const withC = makeSim(room, slotsOf('blade'), {curios: ['frostWheel'], roomId: 5201})
    const eWith = addDummyEnemy(withC, 280, 272, 100000, 'crawler', 60)
    const ctrl = makeSim(room, slotsOf('blade'), {curios: [], roomId: 5202})
    const eCtrl = addDummyEnemy(ctrl, 280, 272, 100000, 'crawler', 60)
    let hitFrame = -1
    for (let i = 0; i < 60; i++) {
      step(withC, 1, {aimAngle: 0, fireHeld: i === 0})
      step(ctrl, 1, {aimAngle: 0, fireHeld: i === 0})
      if (hitFrame < 0 && (eWith.slowMs ?? 0) > 0) { hitFrame = i; break }
    }
    expect(hitFrame).toBeGreaterThanOrEqual(0)
    expect(eCtrl.slowMs ?? 0).toBe(0)
    const xw = eWith.x, xc = eCtrl.x
    step(withC, 20); step(ctrl, 20)
    const dw = Math.abs(eWith.x - xw), dc = Math.abs(eCtrl.x - xc)
    expect(dc).toBeGreaterThan(1)
    expect(dw / dc).toBeCloseTo(0.7, 1)
  })

  it('每根只减速第一个符合条件的飞刃命中；Boss 不减速', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('blade'), {curios: ['frostWheel']})
    const a = addDummyEnemy(sim, 280, 272, 100000, 'crawler', 0); a.radius = 12
    const b = addDummyEnemy(sim, 320, 272, 100000, 'crawler', 0); b.radius = 12
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 30)
    expect(a.slowMs ?? 0).toBeGreaterThan(0)
    expect(b.slowMs ?? 0).toBe(0)

    const simBoss = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('blade'), {curios: ['frostWheel']})
    const boss = addDummyEnemy(simBoss, 280, 272, 100000, 'crawler', 0); boss.radius = 12; boss.isBoss = true
    step(simBoss, 1, {aimAngle: 0, fireHeld: true})
    step(simBoss, 30)
    expect(boss.slowMs ?? 0).toBe(0)
  })

  it('同敌 2 秒内不重复施加、不叠层', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('blade'), {curios: ['frostWheel']})
    const e = addDummyEnemy(sim, 300, 272, 100000, 'crawler', 0); e.radius = 14
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    let guard = 0
    while ((e.slowMs ?? 0) <= 0 && guard++ < 80) step(sim, 1)
    expect(e.slowMs ?? 0).toBeGreaterThan(0)
    const t0 = sim.timeMs
    while ((e.slowMs ?? 0) > 0 && guard++ < 300) step(sim, 1)
    // 0.8 秒后第一次减速结束，立刻再射：命中时距上次施加 < 2 秒 → 不重复施加
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    const before = sim.damageLog.filter(d => d.source === 'blade').length
    while (sim.damageLog.filter(d => d.source === 'blade').length === before && guard++ < 200) step(sim, 1)
    expect(sim.timeMs - t0).toBeLessThan(2000)
    expect(e.slowMs ?? 0).toBe(0)
    // 越过 2 秒免疫后再命中 → 可再次施加
    while (sim.timeMs - t0 < 2050 && guard++ < 300) step(sim, 1)
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    while ((e.slowMs ?? 0) <= 0 && guard++ < 200) step(sim, 1)
    expect(e.slowMs ?? 0).toBeGreaterThan(0)
  })
})

describe('Day3 奇物 · C06 闭环校验片', () => {
  it('每个根事件第一次实际成功扣费的回流执行，首个直接命中 +25%；后续回流不加成', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pulse', 'hit', 'loop'), {curios: ['loopSeal']})
    const e = addDummyEnemy(sim, 300, 272, 100000, 'crawler', 0); e.radius = 24
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 80)
    const hits = sim.damageLog.filter(d => d.source === 'pulse')
    expect(hits.length).toBeGreaterThan(3)
    expect(hits[0].amount).toBeCloseTo(11, 5)
    expect(hits[1].amount).toBeCloseTo(11 * 1.25, 5)
    expect(hits.filter(h => h.amount > 12)).toHaveLength(1)
    for (const h of hits.slice(2)) expect(h.amount).toBeCloseTo(11, 5)
  })

  it('没有回流/断供不触发', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pulse'), {curios: ['loopSeal']})
    const e = addDummyEnemy(sim, 300, 272, 100000, 'crawler', 0); e.radius = 24
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 30)
    expect(sim.damageLog[0].amount).toBeCloseTo(11, 5)

    // 破晓弹匣：只带 1 发，主射后立即进入换弹；命中触发回流时 spend 被换弹挡住（断供）
    const sim2 = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pulse', 'hit', 'loop'), {curios: ['loopSeal'], weaponId: 'dawn'})
    const e2 = addDummyEnemy(sim2, 300, 272, 100000, 'crawler', 0); e2.radius = 24
    sim2.player.energy = 1
    step(sim2, 1, {aimAngle: 0, fireHeld: true})
    step(sim2, 40)
    expect(sim2.counters.loops).toBe(0)
    const hits = sim2.damageLog.filter(d => d.source === 'pulse')
    expect(hits).toHaveLength(1)
    expect(hits[0].amount).toBeCloseTo(11, 5)
  })
})

describe('Day3 奇物 · C07 耐热陶片', () => {
  it('环境机关伤害减免 35%，最低 1；不减敌弹/接触，不减无奇物伤害', () => {
    const sim = makeSim(makeTestRoom(), slotsOf('pulse'), {curios: ['heatTile'], player: {hp: 100, maxHp: 100}})
    sim.hurtPlayer(12, 0, 0, 'hazard')
    expect(sim.player.hp).toBe(100 - Math.round(12 * 0.65))
    expect(sim.counters.damageTaken).toBe(Math.round(12 * 0.65))
    expect(sim.fxEvents.some(f => f.kind === 'curioProc' && f.text === '陶片')).toBe(true)

    sim.player.invulnMs = 0
    sim.hurtPlayer(12, 0, 0, 'barrel')
    expect(sim.player.hp).toBe(100 - 8 - 8)

    sim.player.invulnMs = 0
    sim.hurtPlayer(12, 0, 0, 'bullet') // 敌弹不减
    expect(sim.player.hp).toBe(100 - 8 - 8 - 12)

    sim.player.invulnMs = 0
    sim.hurtPlayer(12, 0, 0) // 默认接触/敌人攻击不减
    expect(sim.player.hp).toBe(100 - 8 - 8 - 12 - 12)

    sim.player.invulnMs = 0
    sim.hurtPlayer(1, 0, 0, 'hazard') // 最低仍受 1 点
    expect(sim.player.hp).toBe(100 - 8 - 8 - 12 - 12 - 1)

    const plain = makeSim(makeTestRoom(), slotsOf('pulse'), {player: {hp: 100, maxHp: 100}})
    plain.hurtPlayer(12, 0, 0, 'hazard')
    expect(plain.player.hp).toBe(88)
  })
})

describe('Day3 奇物 · C08 遗址维修徽章', () => {
  const targets = () => [
    {id: 'laser_ctrl_0', tag: 'laser_control', x: 400, y: 200, hp: 10, radius: 14},
    {id: 'node_a', tag: 'node', x: 400, y: 300, hp: 10, radius: 14},
    {id: 'barrel_0', tag: 'barrel', x: 400, y: 350, hp: 10, radius: 14},
    {id: 'dummy_0', tag: 'dummy', x: 400, y: 380, hp: 10, radius: 14},
    {id: 'boss_part_x', tag: 'boss_part', x: 400, y: 420, hp: 10, radius: 14},
  ]

  it('每普通战斗房首次破坏激光控制器或供能节点回复 6 HP，每房一次', () => {
    const room = makeTestRoom({targets: targets()})
    const sim = makeSim(room, slotsOf('pulse'), {curios: ['repairBadge'], player: {hp: 50, maxHp: 100}})
    const byId = (id: string) => sim.targets.find(t => t.id === id)!
    sim.applyDamageToTarget(byId('laser_ctrl_0'), 999, 'pulse', {x: 400, y: 200})
    expect(sim.player.hp).toBe(56)
    expect(sim.fxEvents.some(f => f.kind === 'curioHeal')).toBe(true)
    sim.applyDamageToTarget(byId('node_a'), 999, 'pulse', {x: 400, y: 300})
    expect(sim.player.hp).toBe(56) // 每房一次

    // 另一间房的 sim 重新计数
    const sim2 = makeSim(makeTestRoom({targets: targets()}), slotsOf('pulse'), {curios: ['repairBadge'], player: {hp: 50, maxHp: 100}, roomId: 88})
    sim2.applyDamageToTarget(sim2.targets.find(t => t.id === 'node_a')!, 999, 'pulse', {x: 400, y: 300})
    expect(sim2.player.hp).toBe(56)
  })

  it('桶、试射靶、Boss 部件不触发；Boss 房与试射不生效；全血不延后', () => {
    const sim = makeSim(makeTestRoom({targets: targets()}), slotsOf('pulse'), {curios: ['repairBadge'], player: {hp: 50, maxHp: 100}})
    for (const id of ['barrel_0', 'dummy_0', 'boss_part_x']) {
      const t = sim.targets.find(x => x.id === id)!
      sim.applyDamageToTarget(t, 999, 'pulse', {x: t.x, y: t.y})
    }
    expect(sim.player.hp).toBe(50)

    const bossRoom = makeSim(makeTestRoom({isBossRoom: true, targets: targets()}), slotsOf('pulse'), {curios: ['repairBadge'], player: {hp: 50, maxHp: 100}, roomId: 89})
    bossRoom.applyDamageToTarget(bossRoom.targets.find(t => t.id === 'laser_ctrl_0')!, 999, 'pulse', {x: 400, y: 200})
    expect(bossRoom.player.hp).toBe(50)

    const trial = makeSim(makeTestRoom({targets: targets()}), slotsOf('pulse'), {curios: ['repairBadge'], mode: 'trial', practice: true, player: {hp: 50, maxHp: 100}, roomId: 90})
    trial.applyDamageToTarget(trial.targets.find(t => t.id === 'laser_ctrl_0')!, 999, 'pulse', {x: 400, y: 200})
    expect(trial.player.hp).toBe(50)

    const full = makeSim(makeTestRoom({targets: targets()}), slotsOf('pulse'), {curios: ['repairBadge'], player: {hp: 100, maxHp: 100}, roomId: 91})
    full.applyDamageToTarget(full.targets.find(t => t.id === 'laser_ctrl_0')!, 999, 'pulse', {x: 400, y: 200})
    expect(full.player.hp).toBe(100)
    full.player.hp = 50
    full.applyDamageToTarget(full.targets.find(t => t.id === 'node_a')!, 999, 'pulse', {x: 400, y: 300})
    expect(full.player.hp).toBe(50) // 全血时已消费本次每房机会，不延后
  })
})

describe('Day3 奇物 · C09 节拍飞轮', () => {
  it('破晓实际装填完成后点亮，下一次成功主射射击冷却 -30%；无奇物为原间隔', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('pulse'), {weaponId: 'dawn', curios: ['tempoWheel']})
    step(sim, 1, {aimAngle: 0, fireHeld: true}) // 消耗 1 发，出现真实缺口
    step(sim, 1, {vent: true}) // 提前换弹
    expect(sim.player.reloading).toBe(true)
    expect(stepUntil(sim, () => sim.fxEvents.some(f => f.kind === 'curioReady' && f.text === '节拍'), 120)).toBe(true)
    step(sim, 1, {fireHeld: true})
    expect(sim.player.fireCdMs).toBeCloseTo(165 * 0.7, 3)

    const plain = makeSim(room, slotsOf('pulse'), {weaponId: 'dawn', roomId: 99})
    step(plain, 1, {aimAngle: 0, fireHeld: true})
    step(plain, 1, {vent: true})
    step(plain, 90)
    step(plain, 1, {fireHeld: true})
    expect(plain.player.fireCdMs).toBeCloseTo(165, 3)
  })

  it('6 秒冷却；换枪清除蓄势；电池平台回充不触发', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('pulse'), {weaponId: 'dawn', curios: ['tempoWheel']})
    step(sim, 1, {fireHeld: true})
    step(sim, 1, {vent: true})
    expect(stepUntil(sim, () => sim.fxEvents.filter(f => f.kind === 'curioReady' && f.text === '节拍').length === 1, 120)).toBe(true)
    // 冷却内再换弹完成：不点亮
    step(sim, 1, {fireHeld: true})
    step(sim, 1, {vent: true})
    step(sim, 90)
    expect(sim.fxEvents.filter(f => f.kind === 'curioReady' && f.text === '节拍')).toHaveLength(1)
    // 越过 6 秒冷却后再换弹完成：点亮
    step(sim, 260)
    step(sim, 1, {fireHeld: true})
    step(sim, 1, {vent: true})
    expect(stepUntil(sim, () => sim.fxEvents.filter(f => f.kind === 'curioReady' && f.text === '节拍').length === 2, 120)).toBe(true)

    // 换枪清除蓄势
    sim.setWeapon('spark')
    sim.setWeapon('dawn')
    step(sim, 1, {fireHeld: true})
    expect(sim.player.fireCdMs).toBeCloseTo(165, 3)

    const spark = makeSim(room, slotsOf('pulse'), {curios: ['tempoWheel'], roomId: 100})
    step(spark, 300)
    step(spark, 1, {fireHeld: true})
    step(spark, 200)
    expect(spark.fxEvents.some(f => f.kind === 'curioReady' && f.text === '节拍')).toBe(false)
  })

  it('虚空实际排热完成点亮；满供能空按 R 不算；过热强制冷却恢复也点亮', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('pulse'), {weaponId: 'void', curios: ['tempoWheel']})
    step(sim, 1, {aimAngle: 0, fireHeld: true}) // 100 → 96
    step(sim, 1, {vent: true}) // 有缺口，开始排热
    expect(stepUntil(sim, () => sim.fxEvents.some(f => f.kind === 'curioReady' && f.text === '节拍'), 60)).toBe(true)
    step(sim, 1, {fireHeld: true})
    expect(sim.player.fireCdMs).toBeCloseTo(200 * 0.7, 3)

    const full = makeSim(room, slotsOf('pulse'), {weaponId: 'void', curios: ['tempoWheel'], roomId: 101})
    step(full, 1, {vent: true}) // 满供能：没有真实缺口
    step(full, 60)
    expect(full.fxEvents.some(f => f.kind === 'curioReady' && f.text === '节拍')).toBe(false)

    const over = makeSim(room, slotsOf('pulse'), {weaponId: 'void', curios: ['tempoWheel'], roomId: 102})
    over.player.energy = 0
    step(over, 1, {fireHeld: true}) // 能量不足 → 进入强制冷却
    expect(over.player.overheated).toBe(true)
    expect(stepUntil(over, () => over.fxEvents.some(f => f.kind === 'curioReady' && f.text === '节拍'), 300)).toBe(true)
    expect(over.player.overheated).toBe(false)
    step(over, 1, {fireHeld: true})
    expect(over.player.fireCdMs).toBeCloseTo(200 * 0.7, 3)
  })
})

describe('Day3 奇物 · C10 偏相护膜', () => {
  it('每普通战斗房首次实际中敌弹减半（至少 1）并消耗；第二次正常', () => {
    const sim = makeSim(makeTestRoom(), slotsOf('pulse'), {curios: ['phaseFilm'], player: {hp: 100, maxHp: 100}})
    sim.hurtPlayer(10, 0, 0, 'bullet')
    expect(sim.player.hp).toBe(95)
    expect(sim.fxEvents.some(f => f.kind === 'curioProc' && f.text === '护膜')).toBe(true)
    sim.player.invulnMs = 0
    sim.hurtPlayer(10, 0, 0, 'bullet')
    expect(sim.player.hp).toBe(85)

    const one = makeSim(makeTestRoom(), slotsOf('pulse'), {curios: ['phaseFilm'], player: {hp: 100, maxHp: 100}, roomId: 111})
    one.hurtPlayer(1, 0, 0, 'bullet')
    expect(one.player.hp).toBe(99) // 至少 1 点
  })

  it('环境伤害、接触伤害不消费；无敌/冲刺免伤不消费；Boss 房与试射不生效', () => {
    const sim = makeSim(makeTestRoom(), slotsOf('pulse'), {curios: ['phaseFilm'], player: {hp: 100, maxHp: 100}})
    sim.hurtPlayer(10, 0, 0, 'hazard')
    expect(sim.player.hp).toBe(90)
    sim.player.invulnMs = 0
    sim.hurtPlayer(10, 0, 0, 'enemy')
    expect(sim.player.hp).toBe(80)
    sim.player.invulnMs = 0
    sim.hurtPlayer(10, 0, 0, 'barrel')
    expect(sim.player.hp).toBe(70)
    sim.player.invulnMs = 0
    // 无敌期间中弹：不受伤也不消费
    sim.player.invulnMs = 100
    sim.hurtPlayer(10, 0, 0, 'bullet')
    expect(sim.player.hp).toBe(70)
    sim.player.invulnMs = 0
    // 冲刺免伤：不消费
    sim.player.dashMs = 100
    sim.hurtPlayer(10, 0, 0, 'bullet')
    expect(sim.player.hp).toBe(70)
    sim.player.dashMs = 0
    // 此时护膜仍在：首次敌弹减半
    sim.hurtPlayer(10, 0, 0, 'bullet')
    expect(sim.player.hp).toBe(65)

    const boss = makeSim(makeTestRoom({isBossRoom: true}), slotsOf('pulse'), {curios: ['phaseFilm'], player: {hp: 100, maxHp: 100}, roomId: 112})
    boss.hurtPlayer(10, 0, 0, 'bullet')
    expect(boss.player.hp).toBe(90)
    boss.player.invulnMs = 0
    boss.hurtPlayer(10, 0, 0, 'bullet')
    expect(boss.player.hp).toBe(80)

    const trial = makeSim(makeTestRoom(), slotsOf('pulse'), {curios: ['phaseFilm'], mode: 'trial', practice: true, player: {hp: 100, maxHp: 100}, roomId: 113})
    trial.hurtPlayer(10, 0, 0, 'bullet')
    expect(trial.player.hp).toBe(100) // 试射不扣血
  })
})

describe('Day3 奇物 · 边界与组合', () => {
  it('多个奇物命中同一次伤害：先相加、封顶 +60%', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pulse'), {curios: ['accumulator', 'beacon']})
    const e = addDummyEnemy(sim, 330, 272, 100000, 'crawler', 0)
    step(sim, 72) // 蓄压
    DASH_RIGHT(sim) // 标记
    expect(sim.fxEvents.some(f => f.kind === 'curioMark')).toBe(true)
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 20)
    const hit = sim.damageLog.find(d => d.targetId === e.id && d.source === 'pulse')!
    // 0.35 + 0.30 = 0.65 → 封顶 0.60
    expect(hit.amount).toBeCloseTo(11 * 1.6, 5)
  })

  it('换枪不会重置每房已消费状态（C10 护膜），也不改已有冷却状态', () => {
    const sim = makeSim(makeTestRoom(), slotsOf('pulse'), {curios: ['phaseFilm'], player: {hp: 100, maxHp: 100}})
    sim.hurtPlayer(10, 0, 0, 'bullet')
    expect(sim.player.hp).toBe(95)
    sim.player.invulnMs = 0
    sim.setWeapon('spin')
    sim.hurtPlayer(10, 0, 0, 'bullet')
    expect(sim.player.hp).toBe(85) // 护膜已消费，换枪不刷新
  })

  it('奇物不新增攻击根/弹丸/触发/回流/爆炸：有奇物与无奇物的发射序列一致', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const ids = CURIOS.map(c => c.id)
    const slots = slotsOf('pulse', 'hit', 'scatter', 'hit', 'laser')
    const simA = makeSim(room, slots, {curios: ids, roomId: 7701})
    const simB = makeSim(room, slots, {curios: [], roomId: 7702})
    for (const s of [simA, simB]) {
      const a = addDummyEnemy(s, 300, 272, 100000, 'crawler', 0); a.radius = 24
      const b = addDummyEnemy(s, 480, 272, 100000, 'crawler', 0); b.radius = 24
    }
    for (let i = 0; i < 90; i++) {
      step(simA, 1, {aimAngle: 0, fireHeld: true})
      step(simB, 1, {aimAngle: 0, fireHeld: true})
    }
    expect(simA.spawnLog.map(s => s.kind)).toEqual(simB.spawnLog.map(s => s.kind))
    expect(simA.counters.shots).toBe(simB.counters.shots)
    expect(simA.counters.casts).toBe(simB.counters.casts)
    expect(simA.counters.loops).toBe(simB.counters.loops)
    expect(simA.counters.explosions).toBe(simB.counters.explosions)
  })

  it('护膜+耐热按伤害类型分工：环境伤害由陶片减免且不消费护膜，首个敌弹才消耗护膜', () => {
    const sim = makeSim(makeTestRoom(), slotsOf('pulse'), {curios: ['heatTile', 'phaseFilm'], player: {hp: 100, maxHp: 100}})
    sim.hurtPlayer(12, 0, 0, 'hazard')
    expect(sim.player.hp).toBe(92) // 12 × 0.65 = 7.8 → 8
    sim.player.invulnMs = 0
    sim.hurtPlayer(10, 0, 0, 'bullet')
    expect(sim.player.hp).toBe(87) // 10 × 0.5 = 5，护膜消费
    sim.player.invulnMs = 0
    sim.hurtPlayer(10, 0, 0, 'bullet')
    expect(sim.player.hp).toBe(77) // 第二次敌弹不减
    sim.player.invulnMs = 0
    sim.hurtPlayer(12, 0, 0, 'hazard')
    expect(sim.player.hp).toBe(69) // 环境仍按陶片减免
  })

  it('逆熵+闭环：高血目标无击杀时回流轮数与扣费完全一致（奇物不改供能守恒）', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const slots = slotsOf('pulse', 'hit', 'loop')
    const withSeal = makeSim(room, slots, {curios: ['entropy', 'loopSeal'], roomId: 8801})
    const without = makeSim(room, slots, {curios: ['entropy'], roomId: 8802})
    for (const s of [withSeal, without]) {
      const e = addDummyEnemy(s, 300, 272, 100000, 'crawler', 0)
      e.radius = 24
    }
    for (let i = 0; i < 80; i++) {
      step(withSeal, 1, {aimAngle: 0, fireHeld: i === 0})
      step(without, 1, {aimAngle: 0, fireHeld: i === 0})
    }
    expect(withSeal.counters.loops).toBeGreaterThan(2)
    expect(withSeal.counters.loops).toBe(without.counters.loops)
    expect(withSeal.player.energy).toBeCloseTo(without.player.energy, 6)
  })

  it('单击封顶 +60%：蓄压+信标+折返+闭环同击先相加（1.25）后封顶，不逐件乘积', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pulse'), {
      curios: ['accumulator', 'beacon', 'returnLens', 'loopSeal'],
    })
    const e = addDummyEnemy(sim, 330, 272, 100000, 'crawler', 0)
    step(sim, 72)
    DASH_RIGHT(sim)
    expect(sim.fxEvents.some(f => f.kind === 'curioMark')).toBe(true)
    const rt = (sim as any).curioRt
    rt.onPrimaryShot(9901) // 蓄压消费并绑定到本次主射根 9901
    const bonus = rt.bonusForDirectHit(e, null, {
      shot: {
        originType: 'muzzle', roomId: sim.roomId, rootId: 9901, node: sim.graph.roots[0],
        pos: {x: e.x, y: e.y}, angle: 0, index: 0, count: 1,
        via: 'wall', firstWall: true, firstLoop: true, emitId: 9901,
      },
      derived: false, via: 'projectile',
    }, {x: e.x, y: e.y})
    // 0.35 + 0.30 + 0.35 + 0.25 = 1.25 → 封顶 0.60（若按乘积将是 2.96 倍）
    expect(bonus).toBeCloseTo(0.6, 6)
  })

  it('节拍飞轮：换枪清蓄势但不重置 6 秒冷却，冷却内换枪+换弹不再点亮', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('pulse'), {weaponId: 'dawn', curios: ['tempoWheel']})
    const readyCount = () => sim.fxEvents.filter(f => f.kind === 'curioReady' && f.text === '节拍').length
    step(sim, 1, {fireHeld: true})
    step(sim, 1, {vent: true})
    expect(stepUntil(sim, () => readyCount() === 1, 120)).toBe(true)
    const firstArmAt = sim.timeMs
    sim.setWeapon('spark')
    sim.setWeapon('dawn') // 换枪回满并清除蓄势
    step(sim, 1, {fireHeld: true})
    step(sim, 1, {vent: true})
    step(sim, 90)
    expect(sim.timeMs - firstArmAt).toBeLessThan(6000)
    expect(readyCount()).toBe(1) // 冷却未因换枪重置
    step(sim, 280)
    step(sim, 1, {fireHeld: true})
    step(sim, 1, {vent: true})
    expect(stepUntil(sim, () => readyCount() === 2, 120)).toBe(true)
  })

  it('奇物池 12 件按房号领取：多组种子 12 次全不重复，集齐后池空（门给 +1 碎片）', () => {
    for (const seed of [1, 42, 777, 20261222]) {
      for (const roomIndex of [0, 2, 5, 11]) {
        const owned: string[] = []
        for (let i = 0; i < 12; i++) {
          const pool = CURIOS.filter(c => !owned.includes(c.id))
          expect(pool).toHaveLength(12 - i)
          const r = hashSeed(seed, 'relic', roomIndex)
          owned.push(pool[r % pool.length].id)
        }
        expect(new Set(owned).size).toBe(12)
        expect(CURIOS.filter(c => !owned.includes(c.id))).toHaveLength(0)
      }
    }
  })
})

describe('Day3 奇物 · C01 静默蓄压器 · 跨主射归属回归', () => {
  it('蓄压后连续开两枪：第一枪仍在飞时，第二枪不得清掉第一枪的 +35%（[14.85, 11]）', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pulse'), {curios: ['accumulator']})
    const e = addDummyEnemy(sim, 520, 272, 100000, 'crawler', 0)
    step(sim, 72)
    step(sim, 10, {aimAngle: 0, fireHeld: true})
    step(sim, 45)
    expect(sim.counters.casts).toBe(2)
    const hits = sim.damageLog.filter(d => d.targetId === e.id && d.source === 'pulse')
    expect(hits).toHaveLength(2)
    expect(hits[0].amount).toBeCloseTo(11 * 1.35, 5)
    expect(hits[1].amount).toBeCloseTo(11, 5)
  })

  it('旧根飞刃飞行中不能窃取新根蓄压；新枪射空消耗后旧根命中仍为 12', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('blade'), {curios: ['accumulator']})
    const e = addDummyEnemy(sim, 575, 272, 100000, 'crawler', 0)
    step(sim, 1, {aimAngle: 0, fireHeld: true}) // 根 1：未蓄压的飞刃还在飞
    step(sim, 72) // 停火 1.2 秒蓄压
    expect(sim.fxEvents.some(f => f.kind === 'curioReady' && f.text === '蓄压')).toBe(true)
    step(sim, 1, {aimAngle: -Math.PI / 2, fireHeld: true}) // 根 2：向上射空，消耗蓄压
    step(sim, 30)
    expect(sim.counters.casts).toBe(2)
    let hits = sim.damageLog.filter(d => d.targetId === e.id && d.source === 'blade')
    expect(hits).toHaveLength(1)
    expect(hits[0].amount).toBeCloseTo(12, 5) // 旧根 1 不吃新根 2 的蓄压
    // 根 2 已射空：趁未重新蓄压立刻再向右射一枪（根 3），命中仍为 12
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 90)
    hits = sim.damageLog.filter(d => d.targetId === e.id && d.source === 'blade')
    expect(hits.length).toBeGreaterThanOrEqual(2)
    expect(hits[1].amount).toBeCloseTo(12, 5)
  })

  it('同一根三重脉冲只给首个直接命中 +35%，同根其余弹正常', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('triple', 'pulse'), {curios: ['accumulator']})
    const e = addDummyEnemy(sim, 300, 272, 100000, 'crawler', 0)
    e.radius = 40
    step(sim, 72)
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 30)
    expect(sim.counters.casts).toBe(1)
    const hits = sim.damageLog.filter(d => d.targetId === e.id && d.source === 'pulse')
    expect(hits).toHaveLength(3)
    expect(hits.filter(h => h.amount > 12)).toHaveLength(1)
    const sorted = hits.map(h => h.amount).sort((a, b) => b - a)
    expect(sorted[0]).toBeCloseTo(11 * 1.35, 5)
    expect(sorted[1]).toBeCloseTo(11, 5)
    expect(sorted[2]).toBeCloseTo(11, 5)
  })

  it('蓄压资格按根回收：射空后 5 秒清理，不会无限累积', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('pulse'), {curios: ['accumulator']})
    step(sim, 72)
    step(sim, 1, {aimAngle: -Math.PI / 2, fireHeld: true}) // 射空
    const rt = (sim as any).curioRt
    expect(rt.accumulatorRoots.size).toBe(1)
    step(sim, 310) // 约 5.17 秒：超过 5 秒资格 TTL
    expect(rt.accumulatorRoots.size).toBe(0)
  })

  it('同一根贯穿激光只给沿射线首个敌人 +35%，第二个敌人正常', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('laser'), {curios: ['accumulator']})
    const a = addDummyEnemy(sim, 420, 272, 100000, 'crawler', 0); a.radius = 14
    const b = addDummyEnemy(sim, 520, 272, 100000, 'crawler', 0); b.radius = 14
    step(sim, 72)
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    const hits = sim.damageLog.filter(d => d.source === 'laser')
    expect(hits.find(h => h.targetId === a.id)!.amount).toBeCloseTo(34 * 1.35, 5)
    expect(hits.find(h => h.targetId === b.id)!.amount).toBeCloseTo(34, 5)
  })

  it('切房（新 CombatSim / 新 CurioRuntime）不继承上一房的蓄压资格', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const simA = makeSim(room, slotsOf('pulse'), {curios: ['accumulator'], roomId: 9911})
    step(simA, 72)
    step(simA, 1, {aimAngle: -Math.PI / 2, fireHeld: true}) // 根 1 射空，资格仍挂在上一房根 1
    const simB = makeSim(room, slotsOf('pulse'), {curios: ['accumulator'], roomId: 9912})
    const e = addDummyEnemy(simB, 300, 272, 100000, 'crawler', 0)
    step(simB, 1, {aimAngle: 0, fireHeld: true})
    step(simB, 20)
    const hits = simB.damageLog.filter(d => d.targetId === e.id && d.source === 'pulse')
    expect(hits).toHaveLength(1)
    expect(hits[0].amount).toBeCloseTo(11, 5)
  })
})
