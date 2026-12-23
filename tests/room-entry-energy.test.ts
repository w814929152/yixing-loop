import {describe, expect, it} from 'vitest'
import {advanceChapter, createRun, refillRoomEnergy} from '../src/engine/run'

const BASE_CAP: Record<string, number> = {spark: 100, dawn: 12, void: 100, spin: 160}
const MAX_CAP: Record<string, number> = {spark: 100, dawn: 20, void: 150, spin: 250}

describe('18:31 进房供能回满（普通门 / 跨章 / 开局同口径）', () => {
  it('四平台按当前成长后满容量重设 energy/maxEnergy（0 级与满级），不触碰生命', () => {
    for (const gun of ['spark', 'dawn', 'void', 'spin'] as const) {
      for (const level of [0, 3] as const) {
        const run = createRun(42, 1)
        run.forge.gunId = gun
        run.growth = {...run.growth, [gun]: {level, slotTier: 0}}
        run.hp = 61
        run.energy = 3
        run.maxEnergy = 3
        const cap = refillRoomEnergy(run)
        expect(cap, `${gun} Lv${level}`).toBe(level === 0 ? BASE_CAP[gun] : MAX_CAP[gun])
        expect(run.energy, gun).toBe(cap)
        expect(run.maxEnergy, gun).toBe(cap)
        expect(run.hp, gun).toBe(61) // 生命保留，不额外回血
      }
    }
  })

  it('成长后容量变化即时生效：满级旋星 250、虚空 150、破晓 20、星火 100', () => {
    const run = createRun(7, 1)
    run.hp = 61
    for (const gun of ['spin', 'void', 'dawn', 'spark'] as const) {
      run.forge.gunId = gun
      run.growth = {...run.growth, [gun]: {level: 3, slotTier: 4}}
      run.energy = 1
      run.maxEnergy = 1
      expect(refillRoomEnergy(run), gun).toBe(MAX_CAP[gun])
      expect(run.energy, gun).toBe(MAX_CAP[gun])
      expect(run.maxEnergy, gun).toBe(MAX_CAP[gun])
    }
  })

  it('只改供能两字段：碎片、奇物、槽位、成长、平台、maxHp 均不动', () => {
    const run = createRun(9, 1)
    run.forge.gunId = 'spin'
    run.growth.spin = {level: 2, slotTier: 2}
    run.fragments = 9
    run.curios = ['gravity', 'entropy']
    run.maxHp = 130
    run.hp = 61
    run.energy = 4
    run.maxEnergy = 4
    const before = JSON.stringify({slots: run.slots, growth: run.growth, bag: run.bag, fragments: run.fragments, curios: run.curios})
    expect(refillRoomEnergy(run)).toBe(210) // spin Lv2 容量
    expect(JSON.stringify({slots: run.slots, growth: run.growth, bag: run.bag, fragments: run.fragments, curios: run.curios})).toBe(before)
    expect(run.maxHp).toBe(130)
    expect(run.hp).toBe(61)
  })
})

describe('18:33 跨章恢复生命（均值/非 100 上限/仅成功跨章一次）', () => {
  it('advanceChapter 成功 → hp=maxHp 且供能补满；第三章后返回 false 不再触发回血', () => {
    const run = createRun(42, 1)
    run.maxHp = 140
    run.hp = 61
    run.energy = 3
    run.maxEnergy = 3
    expect(advanceChapter(run)).toBe(true)
    expect(run.chapter).toBe(2)
    expect(run.hp).toBe(140) // 非 100 上限：回满至当前 maxHp
    expect(run.energy).toBe(100)
    expect(run.maxEnergy).toBe(100)

    run.hp = 61
    expect(advanceChapter(run)).toBe(true)
    expect(run.chapter).toBe(3)
    expect(run.hp).toBe(140)

    run.hp = 61
    expect(advanceChapter(run)).toBe(false) // 最终章：不触发额外回血
    expect(run.hp).toBe(61)
    expect(run.chapter).toBe(3)
  })

  it('默认 100 上限：61 → 100；跨章保留碎片/奇物/芯片/平台成长/槽位/maxHp', () => {
    const run = createRun(42, 1)
    run.forge.gunId = 'spin'
    run.growth.spin = {level: 2, slotTier: 1}
    run.fragments = 7
    run.curios = ['gravity', 'entropy']
    run.hp = 61
    const snapshot = JSON.stringify({slots: run.slots, bag: run.bag, growth: run.growth, fragments: run.fragments, curios: run.curios, gun: run.forge.gunId})
    expect(advanceChapter(run)).toBe(true)
    expect(run.hp).toBe(100)
    expect(run.energy).toBe(210) // spin Lv2 满容量
    expect(run.maxEnergy).toBe(210)
    expect(JSON.stringify({slots: run.slots, bag: run.bag, growth: run.growth, fragments: run.fragments, curios: run.curios, gun: run.forge.gunId})).toBe(snapshot)
    expect(run.roomIndex).toBe(0)
    expect(run.chapter).toBe(2)
    expect(run.roomCount).toBe(14)
  })

  it('跨章供能也按成长后容量：破晓满级 20 发、虚空满级 150', () => {
    const a = createRun(42, 1)
    a.forge.gunId = 'dawn'
    a.growth = {...a.growth, dawn: {level: 3, slotTier: 0}}
    a.hp = 61
    a.energy = 1
    a.maxEnergy = 1
    expect(advanceChapter(a)).toBe(true)
    expect(a.energy).toBe(20)
    expect(a.maxEnergy).toBe(20)
    expect(a.hp).toBe(100)

    const b = createRun(42, 1)
    b.forge.gunId = 'void'
    b.growth = {...b.growth, void: {level: 3, slotTier: 0}}
    b.hp = 61
    b.energy = 1
    b.maxEnergy = 1
    expect(advanceChapter(b)).toBe(true)
    expect(b.energy).toBe(150)
    expect(b.maxEnergy).toBe(150)
    expect(b.hp).toBe(100)
  })
})
