// G 组（已批准、未实装）仿真单测：固定赠送收紧 + 旋星首次碎片合成。
// 只验证 scripts/day2-balance.ts 的仿真口径；正式 FIXED_DROPS / run.ts 不改。
import {beforeAll, describe, expect, it} from 'vitest'
import {
  GROUPS, MAIN_STEPS, G_CRAFT_STEPS, SPIN_LOOP_BUILD, fixedDropSchedule, playChapter,
  applyFixedDropsTuned, equipRunLoadout, type ChapterResult,
} from '../scripts/day2-balance'
import {createRun} from '../src/engine/run'
import {FIRST_CHAPTER_IDS} from '../src/content/chips'

let A: ChapterResult
let G: ChapterResult
let Gc: ChapterResult

beforeAll(() => {
  A = playChapter(42, {tuning: GROUPS.A, steps: MAIN_STEPS})
  G = playChapter(42, {tuning: GROUPS.G, steps: MAIN_STEPS})
  Gc = playChapter(42, {tuning: GROUPS.G, steps: G_CRAFT_STEPS, doorPolicy: 'craft-spin'})
})

describe('G 组固定赠送表（试验值）', () => {
  it('15→11 枚；第 5 间后固定渠道 12/16 种；旋星不再白送；4 枚回到奖励池', () => {
    const schedA = fixedDropSchedule(GROUPS.A)
    const schedG = fixedDropSchedule(GROUPS.G)
    expect(schedG.map(r => r.chips)).toEqual([
      ['hit', 'scatter', 'triple'],
      ['track', 'blade', 'expire'],
      ['laser', 'loop'],
      ['split', 'blast'],
      ['amp'],
    ])
    expect(schedG.map(r => r.gun)).toEqual([null, null, 'dawn', null, 'void'])
    expect(schedA.reduce((n, r) => n + r.chips.length, 0)).toBe(15)
    expect(schedG.reduce((n, r) => n + r.chips.length, 0)).toBe(11)
    expect(schedG[0]).toEqual(schedA[0]) // 首房三枚不动
    expect(schedG[1].removed).toEqual(['loop', 'refire'])
    expect(schedG[2].removed).toEqual(['widen', 'focus'])
    expect(schedG[2].added).toEqual(['loop'])
    expect(schedG[4].removed).toEqual(['kill'])
    const types = new Set(['pulse', ...schedG.flatMap(r => r.chips)])
    expect(types.size).toBe(12)
    const missing = FIRST_CHAPTER_IDS.filter(id => !types.has(id)).sort()
    expect(missing).toEqual(['focus', 'kill', 'refire', 'widen'])
  })

  it('applyFixedDropsTuned(G)：背包收到 11 枚；平台只送 dawn/void（+初始 spark），不送旋星', () => {
    const run = createRun(42, 1)
    for (let i = 0; i < 5; i++) {
      run.roomIndex = i
      applyFixedDropsTuned(run, GROUPS.G)
    }
    expect(run.bag.map(c => c.id)).toEqual(['hit', 'scatter', 'triple', 'track', 'blade', 'expire', 'laser', 'loop', 'split', 'blast', 'amp'])
    expect(run.forge.ownedGuns).toEqual(['spark', 'dawn', 'void'])
    expect(run.forge.ownedGuns).not.toContain('spin')
    expect(run.fragments).toBe(0) // 固定赠品本身不给碎片；清房碎片由 playChapter 的 G tuning 记入
    expect(run.fixedApplied).toEqual([0, 1, 2, 3, 4])
    // 同一房不会重复发
    run.roomIndex = 1
    applyFixedDropsTuned(run, GROUPS.G)
    expect(run.bag.length).toBe(11)
  })
})

describe('G 组两条策略（seed 42）', () => {
  it('G 主（星火首组）与 A 参照策略同结果：第 2 间首次成型，通关/时长/HP 不变', () => {
    expect(G.summary.status).toBe('victory')
    expect(G.summary.formationRoom).toBe(2)
    expect(G.rooms.map(r => r.loadout)).toEqual(A.rooms.map(r => r.loadout))
    expect(G.summary.totalSeconds).toBe(A.summary.totalSeconds)
    expect(G.summary.totalBlockedSeconds).toBe(A.summary.totalBlockedSeconds)
    expect(G.summary.endHp).toBe(A.summary.endHp)
    expect(G.summary.totalDamageDealt).toBe(A.summary.totalDamageDealt)
    // 第 5 间后实际持有：A 16 种/四平台；G 主 12 种/三平台（没有旋星）
    expect(A.rooms[4].gains.distinctAfter).toBe(16)
    expect(G.rooms[4].gains.distinctAfter).toBe(12)
    expect(G.rooms[4].gains.ownedGunsAfter).toEqual(['spark', 'dawn', 'void'])
    expect(G.rooms[4].gains.fragmentsAfter).toBe(3)
    // 最终：随机池后补到 14 种（扩散、再次开火成为三选一的新种类），仍缺聚束/击杀触发
    expect(G.rooms[11].gains.distinctAfter).toBe(14)
  })

  it('不选维修站就不能从编辑器绕过旋星首次合成', () => {
    const run = createRun(42, 1)
    for (let i = 0; i < 5; i++) {
      run.roomIndex = i
      applyFixedDropsTuned(run, GROUPS.G)
    }
    const res = equipRunLoadout(run, {gun: 'spin', order: [...SPIN_LOOP_BUILD]})
    expect(res.ok).toBe(false)
    expect(res.reason).toContain('尚未拥有')
    expect(run.forge.gunId).toBe('spark')
    expect(run.forge.ownedGuns).not.toContain('spin')
  })

  it('G 合成：前三间清房各 +1 碎片，第 3 间维修站 3→0 解锁旋星，第 4 间起实际触发六槽回流', () => {
    expect(Gc.rooms.slice(0, 3).map(r => r.gains.fragmentsFromClear)).toEqual([1, 1, 1])
    expect(Gc.rooms.slice(3).every(r => r.gains.fragmentsFromClear === 0)).toBe(true)
    expect(A.rooms.every(r => r.gains.fragmentsFromClear === 0)).toBe(true)
    const craftRoom = Gc.rooms[2]
    expect(craftRoom.gains.doorChosen).toBe('shop')
    expect(craftRoom.gains.craft).toEqual({gun: 'spin', cost: 3, fragmentsBefore: 3, fragmentsAfter: 0})
    expect(craftRoom.gains.fragmentsAfter).toBe(0)
    expect(craftRoom.gains.rewardPicked).toBeNull() // 走维修站，本房没有三选一
    expect(craftRoom.gains.ownedGunsAfter).toEqual(['spark', 'dawn', 'spin'])
    const firstSpin = Gc.rooms.find(r => r.gun === 'spin')
    expect(firstSpin?.room).toBe(4)
    expect(firstSpin?.loadout).toEqual([...SPIN_LOOP_BUILD])
    expect(firstSpin?.gains.doorChosen).toBe('chip')
    expect(Gc.summary.totalLoops).toBeGreaterThanOrEqual(8)
    expect(Gc.summary.totalLoopSpend).toBeGreaterThan(0)
    // 旋星之前仍按星火首组打（首组成型不延后）
    expect(Gc.summary.formationRoom).toBe(2)
    expect(Gc.rooms[2].gun).toBe('spark')
  })
})
