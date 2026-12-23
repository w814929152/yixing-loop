import {describe, expect, it} from 'vitest'
import {compileLoadout} from '../src/core/chips'
import {powerForPlatform} from '../src/contracts'
import {WEAPON_BY_ID} from '../src/content/weapons'
import {makeTestRoom, slotsOf, makeSim, step, addDummyEnemy} from './fixtures'

describe('v1.7 攻击芯片（脉冲弹 / 散射弹 / 贯穿激光 / 旋转飞刃）', () => {
  it('脉冲弹：直线高速弹丸，伤害 11，速度 560', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('pulse'))
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.shots).toBe(1)
    const p = sim.projectiles[0]
    expect(p.kind).toBe('pulse')
    expect(p.damage).toBe(11)
    expect(p.vx).toBeCloseTo(560, 0)
    expect(p.radius).toBe(4)
  })

  it('散射弹：一轮扇形 5 发、单发 6 伤害、扇形角约 0.38rad', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('scatter'))
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.shots).toBe(5)
    expect(sim.projectiles.every(p => p.kind === 'scatter' && p.damage === 6)).toBe(true)
    const angles = sim.projectiles.map(p => Math.atan2(p.vy, p.vx))
    expect(Math.max(...angles) - Math.min(...angles)).toBeCloseTo(0.38, 2)
  })

  it('贯穿激光：瞬发贯穿光束（无飞行弹丸），命中路径上全部目标', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('laser'))
    const a = addDummyEnemy(sim, 420, 272, 100000, 'crawler', 0); a.radius = 14
    const b = addDummyEnemy(sim, 520, 272, 100000, 'crawler', 0); b.radius = 14
    const off = addDummyEnemy(sim, 420, 340, 100000, 'crawler', 0); off.radius = 14
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.casts).toBe(1)
    expect(sim.counters.shots).toBe(1)
    expect(sim.projectiles.length).toBe(0) // 光束没有飞行弹丸
    expect(sim.beams.length).toBe(1)
    expect(100000 - a.hp).toBe(34)
    expect(100000 - b.hp).toBe(34) // 贯穿
    expect(off.hp).toBe(100000) // 不在线上
  })

  it('旋转飞刃：缓慢能量盘（伤害 12、速度 260、自带穿透 3、半径 7）', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('blade'))
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.projectiles.length).toBe(1)
    const p = sim.projectiles[0]
    expect(p.kind).toBe('blade')
    expect(p.damage).toBe(12)
    expect(p.pierceLeft).toBe(3)
    expect(p.radius).toBe(7)
    expect(Math.hypot(p.vx, p.vy)).toBeLessThan(300)
  })
})

describe('v1.7 修饰芯片（作用于右侧紧邻攻击芯片）', () => {
  it('三重：枪口三路（同一枪口 3 次攻击，按 index/count 展开）', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('triple', 'pulse'))
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.shots).toBe(3)
    const xs = sim.projectiles.map(p => p.x)
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(1) // 同一枪口出发（首帧角度不同造成亚像素差）
    const angles = sim.projectiles.map(p => Math.atan2(p.vy, p.vx))
    expect(angles[0]).toBeLessThan(0)
    expect(angles[1]).toBeCloseTo(0, 5)
    expect(angles[2]).toBeGreaterThan(0)
  })

  it('扩散/聚束：散射 5→6 发且更宽；聚束收束 50% 且伤害 +10%', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const plain = makeSim(room, slotsOf('scatter'), {roomId: 11})
    step(plain, 1, {aimAngle: 0, fireHeld: true})
    const span = (s: typeof plain) => Math.max(...s.projectiles.map(p => Math.atan2(p.vy, p.vx))) - Math.min(...s.projectiles.map(p => Math.atan2(p.vy, p.vx)))
    const wide = makeSim(room, slotsOf('widen', 'scatter'), {roomId: 12})
    step(wide, 1, {aimAngle: 0, fireHeld: true})
    expect(wide.projectiles.length).toBe(6)
    expect(span(wide)).toBeGreaterThan(span(plain) * 1.5)
    const focus = makeSim(room, slotsOf('focus', 'scatter'), {roomId: 13})
    step(focus, 1, {aimAngle: 0, fireHeld: true})
    expect(focus.projectiles.length).toBe(5)
    expect(span(focus)).toBeCloseTo(span(plain) * 0.5, 1)
    expect(focus.projectiles[0].damage).toBeCloseTo(6 * 1.1, 5)
    // 单发脉冲 + 扩散：多 1 发偏射弹
    const widePulse = makeSim(room, slotsOf('widen', 'pulse'), {roomId: 14})
    step(widePulse, 1, {aimAngle: 0, fireHeld: true})
    expect(widePulse.projectiles.length).toBe(2)
  })

  it('追踪：需要攻击芯片提供飞行弹丸；对脉冲弹生效、对贯穿激光报错灰显', () => {
    expect(compileLoadout(slotsOf('track', 'laser'), 'spark', 'battery').errors.map(e => e.slot)).toEqual([0])
    expect(compileLoadout(slotsOf('track', 'pulse'), 'spark', 'battery').errors).toEqual([])
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('track', 'pulse'))
    addDummyEnemy(sim, 520, 120, 100000, 'crawler', 0).radius = 14
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(Math.abs(sim.projectiles[0].vy)).toBeLessThan(80) // 首帧略微转向
    step(sim, 12)
    expect(sim.projectiles[0].vy).toBeLessThan(-5)
    const plain = makeSim(room, slotsOf('pulse'), {roomId: 33})
    addDummyEnemy(plain, 520, 120, 100000, 'crawler', 0).radius = 14
    step(plain, 1, {aimAngle: 0, fireHeld: true})
    step(plain, 12)
    expect(plain.projectiles[0].vy).toBe(0)
  })

  it('裂变：命中生成 2 枚 45% 伤害碎片（reserveDerived 共享根预算）', () => {
    expect(compileLoadout(slotsOf('split', 'laser'), 'spark', 'battery').errors.map(e => e.slot)).toEqual([0])
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('split', 'pulse'))
    const dummy = addDummyEnemy(sim, 360, 272, 99999, 'crawler', 0)
    dummy.radius = 30
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 30)
    const derived = sim.spawnLog.filter(s => s.derived)
    expect(derived.length).toBe(2)
    expect(derived.every(s => s.kind === 'shard')).toBe(true)
    const shard = sim.projectiles.find(p => p.derived)
    if (shard) expect(shard.damage).toBeCloseTo(11 * 0.45, 4)
  })

  it('爆裂/增幅：命中产生爆炸；增幅需要 explosion 且提高 50% 范围与伤害', () => {
    expect(compileLoadout(slotsOf('amp', 'pulse'), 'spark', 'battery').errors.map(e => e.slot)).toEqual([0])
    expect(compileLoadout(slotsOf('amp', 'blast', 'pulse'), 'spark', 'battery').errors).toEqual([])
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('blast', 'pulse'))
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.projectiles[0].explodeRadius).toBe(46)
    expect(sim.projectiles[0].explodeDamage).toBeCloseTo(11 * 0.5, 4)
    const simAmp = makeSim(room, slotsOf('amp', 'blast', 'pulse'), {roomId: 44})
    step(simAmp, 1, {aimAngle: 0, fireHeld: true})
    expect(simAmp.projectiles[0].explodeRadius).toBe(69)
    expect(simAmp.projectiles[0].explodeDamage).toBeCloseTo(11 * 0.5 * 1.5, 4)
  })
})

describe('v1.8 平台固定供能（射速/槽位/容量/恢复）与 Graph.castCost 结算', () => {
  it('四平台属性与固定供能映射：spark4槽battery130 / dawn5槽magazine165 / spin6槽battery250大容量慢恢复 / void5槽heat200', () => {
    expect(powerForPlatform('spark')).toBe('battery')
    expect(powerForPlatform('dawn')).toBe('magazine')
    expect(powerForPlatform('void')).toBe('heat')
    expect(powerForPlatform('spin')).toBe('battery')
    expect(WEAPON_BY_ID.spark).toMatchObject({slotCount: 4, intervalMs: 130, capacity: 100, regen: 25})
    expect(WEAPON_BY_ID.dawn).toMatchObject({slotCount: 5, intervalMs: 165, magSize: 12, reloadMs: 1400})
    expect(WEAPON_BY_ID.spin).toMatchObject({slotCount: 6, intervalMs: 250, capacity: 160, regen: 8})
    expect(WEAPON_BY_ID.void).toMatchObject({slotCount: 5, intervalMs: 200, capacity: 100, regen: 12})
    expect(WEAPON_BY_ID.spin.capacity).toBeGreaterThan(WEAPON_BY_ID.spark.capacity) // spin 大容量
    expect(WEAPON_BY_ID.spin.regen).toBeLessThan(WEAPON_BY_ID.spark.regen) // spin 慢恢复
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    // sim 忽略外部 powerId，一律按平台固定供能
    const d = makeSim(room, slotsOf('pulse'), {weaponId: 'dawn', powerId: 'battery'})
    expect(d.powerId).toBe('magazine')
    expect(d.player.maxEnergy).toBe(12)
    const v = makeSim(room, slotsOf('pulse'), {weaponId: 'void', powerId: 'battery'})
    expect(v.powerId).toBe('heat')
    expect(v.player.maxEnergy).toBe(100)
    // 同一枚脉冲弹：各平台一次主射消耗按 Graph.castCost 换算（battery 4 电 / magazine ceil(4/4)=1 发 / heat 4 热）
    expect(d.castCost()).toBe(1)
    expect(v.castCost()).toBe(4)
    expect(makeSim(room, slotsOf('pulse'), {weaponId: 'spark'}).castCost()).toBe(4)
    expect(makeSim(room, slotsOf('pulse'), {weaponId: 'spin'}).castCost()).toBe(4)
  })

  it('射速由平台决定：spark 130ms / dawn 165ms / void 200ms / spin 250ms（同一枚脉冲弹）', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const countAfter = (weaponId: string, frames: number) => {
      const sim = makeSim(room, slotsOf('pulse'), {weaponId})
      step(sim, 1, {aimAngle: 0, fireHeld: true})
      expect(sim.counters.casts).toBe(1)
      step(sim, frames, {aimAngle: 0, fireHeld: true})
      return sim.counters.casts
    }
    expect(countAfter('spark', 8)).toBe(2) // 首帧 + 8 帧(133ms) ≥130
    expect(countAfter('dawn', 8)).toBe(1) // 133ms < 165
    expect(countAfter('dawn', 10)).toBe(2)
    expect(countAfter('void', 11)).toBe(1) // 183ms < 200
    expect(countAfter('void', 13)).toBe(2) // 217ms ≥ 200
    expect(countAfter('spin', 14)).toBe(1) // 233ms < 250
    expect(countAfter('spin', 16)).toBe(2) // 267ms ≥ 250
  })

  it('Graph.castCost：所有有效攻击段各一次 × 修饰倍率，向上取整换算平台单位（不逐弹收费）', () => {
    expect(compileLoadout(slotsOf('pulse'), 'spark').castCost).toBe(4)
    expect(compileLoadout(slotsOf('scatter'), 'spark').castCost).toBe(8)
    expect(compileLoadout(slotsOf('laser'), 'spark').castCost).toBe(12)
    expect(compileLoadout(slotsOf('blade'), 'spark').castCost).toBe(9)
    // 三重持续覆盖：脉冲 4×2 + 散射 8×2 = 24 → battery 24 / magazine ceil(24/4)=6 / heat 24
    expect(compileLoadout(slotsOf('triple', 'pulse', 'hit', 'scatter'), 'spark').castCost).toBe(24)
    expect(compileLoadout(slotsOf('triple', 'pulse', 'hit', 'scatter'), 'dawn').castCost).toBe(6)
    expect(compileLoadout(slotsOf('triple', 'pulse', 'hit', 'scatter'), 'void').castCost).toBe(24)
    // 三段链：脉冲 4 + 散射 8 + 激光 12 = 24
    expect(compileLoadout(slotsOf('pulse', 'hit', 'scatter', 'hit', 'laser'), 'spark').castCost).toBe(24)
    expect(compileLoadout(slotsOf('pulse', 'hit', 'scatter', 'hit', 'laser'), 'dawn').castCost).toBe(6)
    expect(compileLoadout(slotsOf('pulse', 'hit', 'scatter', 'hit', 'laser'), 'void').castCost).toBe(24)
    // 聚束 1.1 倍：pulse 4.4 → battery ceil=5；dawn ceil(4.4/4)=2
    expect(compileLoadout(slotsOf('focus', 'pulse'), 'spark').castCost).toBe(5)
    expect(compileLoadout(slotsOf('focus', 'pulse'), 'dawn').castCost).toBe(2)
    // 空槽无攻击：castCost 0
    expect(compileLoadout([], 'spark').castCost).toBe(0)
  })

  it('充能电池（spark/spin）：主射按 castCost 扣一次（散射 5 弹只扣 8 一次）、停火按平台回充', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('scatter'), {weaponId: 'spark'})
    expect(sim.powerId).toBe('battery')
    expect(sim.castCost()).toBe(8)
    sim.player.energy = 80
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.shots).toBe(5) // 5 发霰弹，只扣一次 8 电
    expect(sim.player.energy).toBeLessThan(80)
    expect(sim.player.energy).toBeGreaterThan(71)
    const e1 = sim.player.energy
    step(sim, 60, {aimAngle: 0, fireHeld: false})
    expect(sim.player.energy).toBeCloseTo(e1 + 25, 6)
    for (const [level, regen] of [25, 28, 31, 38].entries()) {
      sim.refreshWeaponGrowth(level, 0)
      sim.player.energy = 0
      step(sim, 60)
      expect(sim.player.energy).toBeCloseTo(regen, 6)
    }
    // spin 大容量慢恢复
    const spin = makeSim(room, slotsOf('scatter'), {weaponId: 'spin'})
    expect(spin.player.maxEnergy).toBe(160)
    spin.player.energy = 80
    step(spin, 1, {aimAngle: 0, fireHeld: true})
    expect(spin.player.energy).toBeLessThan(80)
    expect(spin.player.energy).toBeGreaterThan(71)
    const s1 = spin.player.energy
    step(spin, 60, {aimAngle: 0, fireHeld: false})
    expect(spin.player.energy).toBeGreaterThan(s1 + 4)
    expect(spin.player.energy).toBeLessThan(s1 + 10) // 8/s：比 spark 慢
  })

  it('弹匣（dawn）：容量12/装填1400ms；主射按 castCost 扣弹（三重链 6 发）；不足自动换弹、R 提前换弹；spend 规则', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('triple', 'pulse', 'hit', 'scatter'), {weaponId: 'dawn'})
    expect(sim.powerId).toBe('magazine')
    expect(sim.player.maxEnergy).toBe(12)
    expect(sim.castCost()).toBe(6)
    sim.player.energy = 8
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.casts).toBe(1)
    expect(sim.counters.shots).toBe(3) // 枪口三路
    expect(sim.player.energy).toBe(2) // 8-6，不逐弹收费
    expect(sim.player.reloading).toBe(false)
    // 剩余 2 发 < 本枪 6 发：下一次开火自动换弹（不空射、不部分扣）
    sim.player.fireCdMs = 0
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.casts).toBe(1)
    expect(sim.player.reloading).toBe(true)
    expect(sim.player.energy).toBe(2)
    expect(sim.player.reloadMs).toBeGreaterThan(1300)
    // 换弹期间按住开火无效
    step(sim, 20, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.casts).toBe(1)
    step(sim, 75, {aimAngle: 0, fireHeld: false}) // 1400ms 完成
    expect(sim.player.reloading).toBe(false)
    expect(sim.player.energy).toBe(12)
    // R 提前换弹
    sim.player.energy = 5
    step(sim, 1, {aimAngle: 0, fireHeld: false, vent: true})
    expect(sim.player.reloading).toBe(true)
    // spend 规则：扣 round 发；不足本轮不部分扣；打空自动装填；换弹中终止
    const mag = makeSim(room, slotsOf('pulse'), {weaponId: 'dawn'})
    mag.player.energy = 2
    expect(mag.spend(1)).toBe(true)
    expect(mag.player.energy).toBe(1)
    expect(mag.spend(2)).toBe(false) // 只剩 1 发，不足 2：不扣不换弹
    expect(mag.player.energy).toBe(1)
    expect(mag.player.reloading).toBe(false)
    expect(mag.spend(1)).toBe(true) // 打空 → 自动装填
    expect(mag.player.energy).toBe(0)
    expect(mag.player.reloading).toBe(true)
    expect(mag.spend(1)).toBe(false) // 换弹中终止
    expect(mag.counters.loops).toBe(2)
  })

  it('散热核心（void）：主射按 castCost 升温一次、停火冷却、R 排热 +45；余量不足自动强冷并恢复到可开火（不锁死）', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('laser'), {weaponId: 'void'})
    expect(sim.powerId).toBe('heat')
    expect(sim.castCost()).toBe(12)
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.shots).toBe(1)
    expect(sim.beams.length).toBe(1)
    expect(sim.player.energy).toBeLessThan(100)
    expect(sim.player.energy).toBeGreaterThan(87) // 100-12 + 单帧冷却
    expect(sim.player.overheated).toBe(false)
    // 余量不足下一枪：开火请求 → 自动强制冷却（不空射、不永久锁死）
    sim.player.energy = 5
    sim.player.coolDelayMs = 0
    sim.player.fireCdMs = 0
    sim.player.overheated = false
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.shots).toBe(1) // 没有开火
    expect(sim.player.overheated).toBe(true)
    expect(sim.player.energy).toBeGreaterThanOrEqual(5) // 未扣费
    // 强制冷却到 releaseThreshold = max(40, castCost) = 40；12/s：约 3 秒
    step(sim, 185, {aimAngle: 0, fireHeld: false})
    expect(sim.player.energy).toBeGreaterThanOrEqual(40)
    expect(sim.player.overheated).toBe(false)
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.shots).toBe(2) // 恢复可开火
    // R 主动排热 +45
    sim.player.energy = 10
    sim.player.coolDelayMs = 999
    sim.player.fireCdMs = 0
    sim.player.ventCdMs = 0
    step(sim, 1, {aimAngle: 0, fireHeld: false, vent: true})
    expect(sim.player.energy).toBeGreaterThanOrEqual(54)
    expect(sim.player.ventingMs).toBeGreaterThan(0)
    // 单枪热量超过散热上限：不进入（永远解不开的）过热、也不反复触发
    const over = makeSim(room, slotsOf('triple', 'pulse', 'hit', 'scatter'), {weaponId: 'void'})
    expect(over.castCost()).toBe(24)
    over.player.maxEnergy = 20 // 测试注入：容量小于本枪消耗
    over.player.energy = 20
    step(over, 5, {aimAngle: 0, fireHeld: true})
    expect(over.counters.shots).toBe(0)
    expect(over.player.overheated).toBe(false)
    expect(over.player.energy).toBe(20)
  })

  it('弹匣超过满容量不反复装填：单枪消耗 > 弹匣容量时不开火、不进入换弹循环；余弹规则仍正常', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    // 合成构筑超过 dawn 5 槽限制仅用于触发边界：castCost 17 发 > 容量 12
    const sim = makeSim(room, slotsOf('triple', 'split', 'blast', 'amp', 'pulse', 'hit', 'scatter'), {weaponId: 'dawn'})
    expect(sim.powerId).toBe('magazine')
    expect(sim.castCost()).toBeGreaterThan(12)
    const startEnergy = sim.player.energy
    step(sim, 30, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.casts).toBe(0)
    expect(sim.counters.shots).toBe(0)
    expect(sim.player.reloading).toBe(false) // 不反复装填
    expect(sim.player.energy).toBe(startEnergy) // 不扣弹
    const notice = sim.fxEvents.filter(e => e.kind === 'noenergy')
    expect(notice.length).toBeGreaterThanOrEqual(1)
    expect(notice[0].text).toContain('超过')
    // 玩家主动 R 可以换一次弹；装填完成后仍因 17>12 无法开火，且不会自动反复装填
    step(sim, 1, {aimAngle: 0, fireHeld: false, vent: true})
    if (sim.player.reloading) step(sim, 90, {aimAngle: 0, fireHeld: false})
    expect(sim.player.reloading).toBe(false)
    expect(sim.player.energy).toBe(12)
    step(sim, 30, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.casts).toBe(0)
    expect(sim.player.reloading).toBe(false) // 不会因为 12<17 自动进入装填循环
  })

  it('试射模式：固定供能独立扣费/恢复不无限供能（spark电池耗电回充 / dawn弹匣不足自动换弹 / void散热强制冷却+R排热）', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    // 电池（spark）
    const bat = makeSim(room, slotsOf('pulse'), {weaponId: 'spark', mode: 'trial', practice: true})
    expect(bat.powerId).toBe('battery')
    bat.player.energy = 50
    step(bat, 1, {aimAngle: 0, fireHeld: true})
    expect(bat.player.energy).toBeLessThan(50)
    expect(bat.player.energy).toBeGreaterThan(45)
    const eAfter = bat.player.energy
    step(bat, 60, {aimAngle: 0, fireHeld: false})
    expect(bat.player.energy).toBeGreaterThan(eAfter + 10)
    // 弹匣（dawn）：消耗 2 发 < 容量 12；余 1 发不足 → 自动换弹，期间不能开火
    const mag = makeSim(room, slotsOf('scatter'), {weaponId: 'dawn', mode: 'trial', practice: true})
    expect(mag.powerId).toBe('magazine')
    expect(mag.player.maxEnergy).toBe(12)
    expect(mag.castCost()).toBe(2)
    mag.player.energy = 1
    step(mag, 1, {aimAngle: 0, fireHeld: true})
    expect(mag.counters.shots).toBe(0)
    expect(mag.player.reloading).toBe(true)
    step(mag, 90, {aimAngle: 0, fireHeld: false})
    expect(mag.player.reloading).toBe(false)
    expect(mag.player.energy).toBe(12)
    step(mag, 1, {aimAngle: 0, fireHeld: true})
    expect(mag.counters.shots).toBe(5)
    expect(mag.player.energy).toBe(10) // 12-2
    // 散热（void）
    const heat = makeSim(room, slotsOf('pulse'), {weaponId: 'void', mode: 'trial', practice: true})
    expect(heat.powerId).toBe('heat')
    expect(heat.castCost()).toBe(4)
    heat.player.energy = 4
    heat.player.coolDelayMs = 1000
    step(heat, 1, {aimAngle: 0, fireHeld: true})
    expect(heat.counters.shots).toBe(1)
    expect(heat.player.energy).toBe(0)
    expect(heat.player.overheated).toBe(true)
    step(heat, 15, {aimAngle: 0, fireHeld: true})
    expect(heat.counters.shots).toBe(1)
    step(heat, 1, {aimAngle: 0, fireHeld: false, vent: true})
    expect(heat.player.overheated).toBe(false)
    expect(heat.player.energy).toBeGreaterThanOrEqual(40)
  })
})

describe('同一平台替换攻击芯片（交付检查表）：四攻击 / 移除全部攻击不凭空发射 / 换回恢复', () => {
  it('星火平台上依次换 pulse / scatter / laser / blade：攻击形态由攻击芯片决定，平台射速与供能不变', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const fireOnce = (id: string, roomId: number) => {
      const sim = makeSim(room, slotsOf(id), {weaponId: 'spark', powerId: 'battery', roomId})
      const before = sim.player.energy
      step(sim, 1, {aimAngle: 0, fireHeld: true})
      return {sim, before}
    }
    // 脉冲弹：直线单发弹丸
    const a = fireOnce('pulse', 501)
    expect(a.sim.weapon.intervalMs).toBe(130)
    expect(a.sim.counters.shots).toBe(1)
    expect(a.sim.projectiles[0].kind).toBe('pulse')
    expect(a.sim.projectiles[0].damage).toBe(11)
    expect(a.sim.player.energy).toBeLessThan(a.before)
    // 散射弹：同一平台变成扇形 5 发
    const b = fireOnce('scatter', 502)
    expect(b.sim.weapon.intervalMs).toBe(130)
    expect(b.sim.counters.shots).toBe(5)
    expect(b.sim.projectiles.every(p => p.kind === 'scatter')).toBe(true)
    expect(b.sim.player.energy).toBeLessThan(b.before)
    // 贯穿激光：瞬发贯穿光束（无飞行弹丸），同平台射速不变
    const c = fireOnce('laser', 503)
    expect(c.sim.weapon.intervalMs).toBe(130)
    expect(c.sim.counters.shots).toBe(1)
    expect(c.sim.projectiles.length).toBe(0)
    expect(c.sim.beams.length).toBe(1)
    expect(c.sim.player.energy).toBeLessThan(c.before)
    // 旋转飞刃：慢速盘
    const d = fireOnce('blade', 504)
    expect(d.sim.counters.shots).toBe(1)
    expect(d.sim.projectiles[0].kind).toBe('blade')
    expect(d.sim.projectiles[0].pierceLeft).toBe(3)
    expect(Math.hypot(d.sim.projectiles[0].vx, d.sim.projectiles[0].vy)).toBeLessThan(300)
  })

  it('移除全部攻击芯片：不发射、不扣资源、给出「请装入攻击芯片」提示；装回攻击后同实例恢复开火', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, [], {weaponId: 'spark', powerId: 'battery', roomId: 510})
    sim.player.energy = 60
    step(sim, 20, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.casts).toBe(0)
    expect(sim.counters.shots).toBe(0)
    expect(sim.player.energy).toBeGreaterThanOrEqual(60) // 不发射即不扣费，只按电池自然回充
    const hints = sim.fxEvents.filter(e => e.kind === 'noattack')
    expect(hints.length).toBeGreaterThanOrEqual(1)
    expect(hints[0].text).toBe('请装入攻击芯片')
    // 同实例装回脉冲弹：下一帧即可开火
    sim.setLoadout(slotsOf('pulse'))
    sim.player.fireCdMs = 0
    sim.player.energy = 60
    sim.fxEvents.length = 0
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.casts).toBe(1)
    expect(sim.counters.shots).toBe(1)
    expect(sim.fxEvents.some(e => e.kind === 'noattack')).toBe(false)
  })
})

describe('v1.8 激光段的修饰适配：三重三束 / 扩散需要飞行弹丸（跳过不收费）/ 爆裂·增幅对激光生效', () => {
  it('三重 → 贯穿激光：按 shot.index/count 展开三束（-0.08 / 0 / +0.08 rad），三束都造成伤害', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('triple', 'laser'), {weaponId: 'spark', roomId: 601})
    expect(sim.castCost()).toBe(24) // laser 12 × triple 2
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.shots).toBe(3) // 3 束，不再重合为 1 束
    expect(sim.beams.length).toBe(3)
    const angles = sim.beams.map(b => Math.atan2(b.to.y - b.from.y, b.to.x - b.from.x)).sort((a, b) => a - b)
    expect(angles[0]).toBeCloseTo(-0.08, 3)
    expect(angles[1]).toBeCloseTo(0, 3)
    expect(angles[2]).toBeCloseTo(0.08, 3)
    expect(sim.beams.every(b => b.originType === 'muzzle')).toBe(true)
    expect(sim.spawnLog.filter(s => s.kind === 'laser').length).toBe(3)
    // 三束各自命中路径上的靶（近处上下两个靶分别被 ±0.08 束扫到，中心靶/任意束都可命中）
    const room2 = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim2 = makeSim(room2, slotsOf('triple', 'laser'), {weaponId: 'spark', roomId: 602})
    const top = addDummyEnemy(sim2, 700, 272 - Math.tan(0.08) * 484, 100000, 'crawler', 0); top.radius = 10
    const center = addDummyEnemy(sim2, 700, 272, 100000, 'crawler', 0); center.radius = 10
    const bottom = addDummyEnemy(sim2, 700, 272 + Math.tan(0.08) * 484, 100000, 'crawler', 0); bottom.radius = 10
    step(sim2, 1, {aimAngle: 0, fireHeld: true})
    // top 只被 -0.08 束命中、center 只被 0 束命中、bottom 只被 +0.08 束命中：各掉 34 一次
    expect(100000 - top.hp).toBe(34)
    expect(100000 - center.hp).toBe(34)
    expect(100000 - bottom.hp).toBe(34)
    const room3 = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim3 = makeSim(room3, slotsOf('triple', 'focus', 'laser'), {weaponId: 'spark', roomId: 603})
    step(sim3, 1, {aimAngle: 0, fireHeld: true})
    const angles3 = sim3.beams.map(b => Math.atan2(b.to.y - b.from.y, b.to.x - b.from.x)).sort((a, b) => a - b)
    expect(angles3[0]).toBeCloseTo(-0.048, 3) // 聚束：0.08×0.6
    expect(angles3[2]).toBeCloseTo(0.048, 3)
  })

  it('扩散 requires 飞行弹丸：对激光无效且不计费（单独装扩散+激光 → 完全无效；扩散+脉冲+命中+激光 → 仅脉冲生效，激光部分跳过）', () => {
    const bad = compileLoadout(slotsOf('widen', 'laser'), 'spark')
    expect(bad.errors.map(e => e.slot)).toEqual([0])
    expect(bad.errors[0].message).toContain('飞行弹丸')
    expect(bad.skipped).toEqual([])
    expect(bad.roots[0].mods).toEqual([])
    expect(bad.castCost).toBe(12) // 只付激光 12，不为无效扩散付费（不是 12×1.2）
    // 扩散对脉冲有效、对后续激光部分跳过：不进 errors，只进 skipped；激光段 mods 不含 widen
    const mixed = compileLoadout(slotsOf('widen', 'pulse', 'hit', 'laser'), 'spark')
    expect(mixed.errors).toEqual([])
    expect(mixed.roots[0].mods.map(c => c.id)).toEqual(['widen'])
    expect(mixed.roots[0].next?.node.chip.id).toBe('laser')
    expect(mixed.roots[0].next?.node.mods).toEqual([])
    expect(mixed.skipped).toEqual([{slot: 0, target: 3, message: '本段缺少飞行弹丸'}])
    expect(mixed.castCost).toBe(17) // 4×1.2 + 12 = 16.8 → ceil 17；widen 只对脉冲计费一次，不对被跳过的激光计费
    // 扩散对散射/脉冲/旋转飞刃仍有效（均提供飞行弹丸）
    expect(compileLoadout(slotsOf('widen', 'scatter'), 'spark').errors).toEqual([])
    expect(compileLoadout(slotsOf('widen', 'blade'), 'spark').errors).toEqual([])
  })

  it('爆裂/增幅在贯穿激光上有效：命中处产生爆炸（46/17 或增幅 69/25.5），激光本体与爆炸都结算', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const g1 = compileLoadout(slotsOf('blast', 'laser'), 'spark')
    expect(g1.errors).toEqual([])
    expect(g1.castCost).toBe(18) // 12×1.5
    const g2 = compileLoadout(slotsOf('amp', 'blast', 'laser'), 'spark')
    expect(g2.errors).toEqual([])
    expect(g2.castCost).toBe(23) // 12×1.5×1.25=22.5 → ceil 23
    // 不带增幅：重力奇物让爆炸先挂起 280ms，便于检查参数
    const sim = makeSim(room, slotsOf('blast', 'laser'), {weaponId: 'spark', curios: ['gravity'], roomId: 611})
    const dummy = addDummyEnemy(sim, 420, 272, 100000, 'crawler', 0); dummy.radius = 30
    const near = addDummyEnemy(sim, 450, 272, 500, 'crawler', 0); near.radius = 10
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.beams.length).toBe(1)
    expect(100000 - dummy.hp).toBe(34) // 激光本体
    expect(sim.pendingExplosions.length).toBeGreaterThanOrEqual(1)
    const pe = sim.pendingExplosions[0]
    expect(pe.source).toBe('blast')
    expect(pe.radius).toBe(46)
    expect(pe.damage).toBeCloseTo(34 * 0.5, 4) // 17
    step(sim, 20) // 333ms：引力内吸 + 爆炸结算
    expect(sim.counters.explosions).toBeGreaterThanOrEqual(1)
    expect(near.hp).toBeLessThan(500) // 附近敌人吃爆炸伤害
    expect(sim.damageLog.some(d => d.targetId === near.id && d.source === 'blast' && d.amount > 0)).toBe(true)
    // 带增幅：半径 ×1.5、伤害 ×1.5
    const simA = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('amp', 'blast', 'laser'), {weaponId: 'spark', curios: ['gravity'], roomId: 612})
    const d2 = addDummyEnemy(simA, 420, 272, 100000, 'crawler', 0); d2.radius = 30
    step(simA, 1, {aimAngle: 0, fireHeld: true})
    const pe2 = simA.pendingExplosions[0]
    expect(pe2.radius).toBe(69)
    expect(pe2.damage).toBeCloseTo(34 * 0.5 * 1.5, 4) // 25.5
  })
})
