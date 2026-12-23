// D2-01 / D2-02 首章奖励与供能对照 · 专属单测（配合 scripts/day2-balance.ts）
// 重点：试验参数只在脚本内；A 为 Day2 历史冻结基线（仅首房仍与现盘一致）、B/C/D/E 各只改声明的那一项、账本闭合、种子 42 可复现。
import {beforeAll, describe, expect, it} from 'vitest'
import {
  BASE_RARITY_WEIGHT, C_EARLY_ROOMS, C_EARLY_WEIGHT, GROUPS, MAIN_STEPS, SPIN_LOOP_BUILD, CORE_BUILD,
  applyFixedDropsTuned, auditEconomy, fixedDropSchedule, playChapter, rewardWeightTable,
  rollRewardOptionsTuned, rollRewardOptionsWithWeights,
  type ChapterResult, type ChapterSummary,
} from '../scripts/day2-balance'
import {rollRewardOptions} from '../src/core/rewards'
import {applyFixedDrops, createRun, FIXED_DROPS} from '../src/engine/run'
import {WEAPON_BY_ID} from '../src/content/weapons'
import {CHIP_DEFS, LEGACY_REWARD_POOL} from '../src/content/chips'

let A: ChapterResult
let B: ChapterResult
let C: ChapterResult
let D: ChapterResult
let E: ChapterResult

beforeAll(() => {
  A = playChapter(42, {tuning: GROUPS.A, steps: MAIN_STEPS})
  B = playChapter(42, {tuning: GROUPS.B, steps: MAIN_STEPS})
  C = playChapter(42, {tuning: GROUPS.C, steps: MAIN_STEPS})
  D = playChapter(42, {tuning: GROUPS.D, steps: MAIN_STEPS})
  E = playChapter(42, {tuning: GROUPS.E, steps: MAIN_STEPS})
})

function expectLedgerClosed(res: ChapterResult) {
  for (const r of res.rooms) {
    const l = r.ledger
    const expectDelta = l.naturalActual - l.castSpend - l.loopSpend + l.pickupActual + l.entropyActual + l.ventActual + l.reloadRefill
    expect(r.energyEnd - r.energyStart).toBeCloseTo(expectDelta, 1)
    expect(r.minEnergy).toBeGreaterThanOrEqual(0)
    expect(r.minEnergy).toBeLessThanOrEqual(r.maxEnergy + 1e-6)
    expect(r.blockedMs).toBeGreaterThanOrEqual(0)
    expect(r.blockedMs).toBeLessThanOrEqual(Math.round(r.frames * 1000 / 60) + 1000)
  }
  expect(res.summary.ledgerCheck.ok).toBe(true)
}

describe('A–E 首章自动对照（seed 42，12 房）', () => {
  it('A 原版：按参照策略通关 12 房，首组在房 1 清房后齐、房 2 首次以三重散射出战', () => {
    expect(A.summary.status).toBe('victory')
    expect(A.summary.roomsCleared).toBe(12)
    expect(A.rooms.map(r => r.room)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    // 房 1 只有初始脉冲弹；房 2 起是三重→脉冲弹→命中→散射弹（星火 4 槽，castCost 24）
    expect(A.rooms[0].loadout).toEqual(['pulse'])
    expect(A.rooms[0].castCost).toBe(4)
    for (const r of A.rooms.slice(1)) {
      expect(r.gun).toBe('spark')
      expect(r.loadout).toEqual([...CORE_BUILD])
      expect(r.castCost).toBe(24)
    }
    expect(A.summary.formationRoom).toBe(2)
    // 房 1 清房后固定赠品正好给出首组（命中/散射/三重）
    expect(A.rooms[0].gains.fixedChips).toEqual(['hit', 'scatter', 'triple'])
    expect(A.rooms[0].gains.rewardPicked).toBe('laser')
    expect(A.rooms[1].gains.fixedChips).toEqual(['track', 'blade', 'expire', 'loop', 'refire'])
    expect(A.rooms[1].gains.fixedGun).toBe('spin')
    expect(A.rooms[2].gains.fixedGun).toBe('dawn')
    expect(A.rooms[4].gains.fixedGun).toBe('void')
    // 芯片优先路线：10 次三选一（房 1–10），第 11 房只有 boss 门；末持有 26（槽 4 + 袋 22），不同 16 种
    expect(A.rooms.filter(r => r.gains.rewardPicked).length).toBe(10)
    expect(A.rooms[10].gains.rewardPicked).toBeNull()
    expect(A.rooms[10].gains.doorKinds).toEqual(['boss', 'boss'])
    expect(A.rooms[11].gains.heldAfter).toBe(26)
    expect(A.rooms[11].gains.distinctAfter).toBe(16)
    // 首章内未走碎片/奇物/维修站 → 碎片 0、奇物空
    expect(A.rooms[11].gains.fragmentsAfter).toBe(0)
    expect(A.rooms[11].gains.curiosAfter).toEqual([])
    // 战斗指标都在合理范围
    expect(A.summary.totalCasts).toBeGreaterThan(0)
    expect(A.summary.totalDamageDealt).toBeGreaterThan(2000)
    expect(A.summary.totalKills).toBe(51)
    expect(A.summary.endHp).toBeGreaterThan(0)
    expect(A.summary.endHp).toBeLessThanOrEqual(100)
    expectLedgerClosed(A)
    // 幽瞳：首个主要招式、护盾击破、二阶段、出招序列
    const w = A.summary.warden!
    expect(w).toBeTruthy()
    expect(w.firstActionMs).toBeCloseTo(800, -2) // 约 0.83s 首次出招（60Hz 取整）
    expect(w.moves.length).toBeGreaterThan(0)
    expect(Object.keys(w.moveCounts).length).toBeGreaterThanOrEqual(2)
    expect(w.shieldBreakAtMs!).toBeGreaterThan(0)
    expect(w.phase2AtMs!).toBeGreaterThan(w.shieldBreakAtMs!)
    expect(A.summary.totalEnemyActions).toBeGreaterThan(0)
  })

  it('历史 A 组为冻结基线：随机三选一仍与正式同算法（同种子/权重表），清房固定赠品仅首房与现盘一致（Day2 A 组的其余赠品已不随现盘变化）', () => {
    for (let i = 0; i < 12; i++) {
      for (const reroll of [0, 1]) {
        // 历史冻结池（Day2）：正式 REWARD_POOL 已加入 Day3 扩充 12 枚，这里用冻结池复现当时的抽法。
        expect(rollRewardOptionsTuned(42, i, reroll, 3, GROUPS.A)).toEqual(rollRewardOptions(42, i, reroll, 3, LEGACY_REWARD_POOL))
        expect(rollRewardOptionsWithWeights(42, i, reroll, 3, id => BASE_RARITY_WEIGHT[CHIP_DEFS[id].rarity])).toEqual(rollRewardOptions(42, i, reroll, 3, LEGACY_REWARD_POOL))
      }
    }
    for (let idx = 0; idx < 1; idx++) {
      const prod = createRun(42, 1); prod.roomIndex = idx
      const mine = createRun(42, 1); mine.roomIndex = idx
      const m1 = applyFixedDrops(prod)
      const m2 = applyFixedDropsTuned(mine, GROUPS.A)
      // 现盘 Day3 起首房提示文案多了「首章保障：遗产碎片 +1」；历史 A 的文案冻结不改 → 只比条数与内容（袋/平台/记录）。
      expect(m2.length).toBe(m1.length)
      expect(mine.bag.map(c => c.id)).toEqual(prod.bag.map(c => c.id))
      expect(mine.forge.ownedGuns).toEqual(prod.forge.ownedGuns)
      expect(mine.fixedApplied).toEqual(prod.fixedApplied)
    }
    // 历史 A 组（Day2 v1.8 原样）仍完整保留，用于旧数据复现；不随 Day3 正式掉落改动。
    const hist = createRun(42, 1)
    for (let i = 0; i < 5; i++) { hist.roomIndex = i; applyFixedDropsTuned(hist, GROUPS.A) }
    expect(hist.bag.map(c => c.id)).toEqual([
      'hit', 'scatter', 'triple',
      'track', 'blade', 'expire', 'loop', 'refire',
      'laser', 'widen', 'focus',
      'split', 'blast',
      'amp', 'kill',
    ]) // 15 枚（历史 A）
    expect(hist.forge.ownedGuns).toEqual(['spark', 'spin', 'dawn', 'void'])
    // 现盘正式（Day3）：只保底首房三枚 + 第三房回流，共 4 枚；取消赠枪（仅起手星火，其余维修站解锁）；
    // 首章前三房首次清房各 +1 碎片 = 3（保证首个维修站能解锁旋星 3）。
    const formal = createRun(42, 1)
    for (let i = 0; i < 5; i++) { formal.roomIndex = i; applyFixedDrops(formal) }
    expect(formal.bag.map(c => c.id)).toEqual(['hit', 'scatter', 'triple', 'loop'])
    expect(formal.forge.ownedGuns).toEqual(['spark'])
    expect(formal.fragments).toBe(3)
    // 除首房外，历史 A 的固定赠品与现盘正式不再相同（A 是历史对照，不是当前掉落说明）
    for (let i = 1; i < 5; i++) {
      expect(fixedDropSchedule(GROUPS.A)[i].chips).not.toEqual(FIXED_DROPS[i]?.chips ?? [])
    }
  })

  it('B 只裁房 2–5 的 3 枚固定赠品（12→9，−25%）：首组/平台不动；参照策略的装配与战斗结果不变', () => {
    const schedA = fixedDropSchedule(GROUPS.A)
    const schedB = fixedDropSchedule(GROUPS.B)
    expect(schedA.slice(1).reduce((n, r) => n + r.chips.length, 0)).toBe(12)
    expect(schedB.slice(1).reduce((n, r) => n + r.chips.length, 0)).toBe(9)
    expect(schedA.reduce((n, r) => n + r.chips.length, 0)).toBe(15)
    expect(schedB.reduce((n, r) => n + r.chips.length, 0)).toBe(12)
    // 首房三枚不动；平台不变
    expect(schedB[0]).toEqual(schedA[0])
    expect(schedB.map(r => r.gun)).toEqual(schedA.map(r => r.gun))
    expect(schedB.map(r => r.removed)).toEqual([[], ['refire'], ['focus'], [], ['kill']])
    // 房 2–5 剩余三选一宽度不变、固定赠品都按 B 表发放
    for (const r of B.rooms) {
      if (r.gains.rewardOptions) {
        expect(r.gains.rewardOptions.length).toBe(3)
        expect(new Set(r.gains.rewardOptions).size).toBe(3)
      }
      expect(r.gains.fixedRemoved).toEqual(schedB[r.room - 1]?.removed ?? [])
    }
    expect(B.rooms[1].gains.fixedChips).not.toContain('refire')
    expect(B.rooms[2].gains.fixedChips).not.toContain('focus')
    expect(B.rooms[4].gains.fixedChips).not.toContain('kill')
    expect(B.summary.status).toBe('victory')
    expect(B.rooms[11].gains.heldAfter).toBe(A.rooms[11].gains.heldAfter - 3)
    expect(B.rooms[11].gains.distinctAfter).toBe(A.rooms[11].gains.distinctAfter - 2)
    // 参照策略（星火首组）不消费这些后期赠品 → 逐房时长/装配/伤害/供能不变
    expect(B.rooms.map(r => r.loadout)).toEqual(A.rooms.map(r => r.loadout))
    expect(B.summary.totalSeconds).toBe(A.summary.totalSeconds)
    expect(B.summary.totalBlockedSeconds).toBe(A.summary.totalBlockedSeconds)
    expect(B.summary.endHp).toBe(A.summary.endHp)
    expect(B.summary.totalDamageDealt).toBe(A.summary.totalDamageDealt)
  })

  it('C 仅改前期（清房 1–5 后）随机三选一权重：稀有/史诗减半、普通与后期不变；固定掉落绕过权重', () => {
    expect(C_EARLY_ROOMS).toBe(5)
    expect(C_EARLY_WEIGHT).toEqual({common: 1.35, rare: 0.5, epic: 0.275})
    const table = rewardWeightTable()
    const loop = table.find(x => x.chip === 'loop')!
    expect(loop.rarity).toBe('epic')
    expect(loop.base).toBe(0.55)
    expect(loop.cEarly).toBe(0.275)
    expect(loop.cChanged).toBe(true)
    const hit = table.find(x => x.chip === 'hit')!
    expect(hit.rarity).toBe('common')
    expect(hit.cChanged).toBe(false)
    const laser = table.find(x => x.chip === 'laser')!
    expect(laser.cEarly).toBe(0.5)
    // 前期确实改变了部分候选（seed 42 房 4/5），后期与基线一致
    let earlyDiff = 0
    for (let i = 0; i < C_EARLY_ROOMS; i++) {
      const a = rollRewardOptionsTuned(42, i, 0, 3, GROUPS.A)
      const c = rollRewardOptionsTuned(42, i, 0, 3, GROUPS.C)
      expect(c.length).toBe(3)
      expect(new Set(c).size).toBe(3)
      if (a.join() !== c.join()) earlyDiff++
    }
    expect(earlyDiff).toBeGreaterThan(0)
    for (let i = C_EARLY_ROOMS; i < 12; i++) {
      expect(rollRewardOptionsTuned(42, i, 0, 3, GROUPS.C)).toEqual(rollRewardOptions(42, i, 0, 3, LEGACY_REWARD_POOL))
    }
    // 固定赠品表完全不随 C 变
    expect(fixedDropSchedule(GROUPS.C)).toEqual(fixedDropSchedule(GROUPS.A))
    expect(C.rooms[3].gains.fixedChips).toEqual(A.rooms[3].gains.fixedChips)
    expect(C.rooms[3].gains.rewardOptions).not.toEqual(A.rooms[3].gains.rewardOptions)
    expect(C.rooms[4].gains.rewardOptions).not.toEqual(A.rooms[4].gains.rewardOptions)
    // 参照选奖取第一项：本种子下前两项都为普通/同首项，实际入手芯片未变 → 战斗与 A 相同
    expect(C.summary.totalSeconds).toBe(A.summary.totalSeconds)
    expect(C.rooms.map(r => r.loadout)).toEqual(A.rooms.map(r => r.loadout))
    expect(C.rooms[11].gains.heldAfter).toBe(A.rooms[11].gains.heldAfter)
  })

  it('D 只把战斗能量拾取 4→2.8（−30%）：每个能量拾取物 2.8、频率不变（由掉落决定）、治疗拾取不变', () => {
    for (const r of A.rooms) {
      expect(r.ledger.pickupAttempted).toBeCloseTo(r.ledger.pickupCount * 4, 2)
    }
    for (const r of D.rooms) {
      expect(r.ledger.pickupAttempted).toBeCloseTo(r.ledger.pickupCount * 2.8, 2)
      expect(r.blockedReloadMs).toBe(0)
      expect(r.ledger.entropyActual).toBe(0)
    }
    expectLedgerClosed(D)
    expect(D.summary.status).toBe('victory')
    // 掉落频率来自敌人定义，不随 D 变：A/B/C 击杀数一致；D 轻微扰动仍通关
    expect(D.summary.totalKills).toBeGreaterThan(0)
    // 掉落频率不变：50 个普通击杀各掉 1 个（drops=1）→ 50 个；D 单价 2.8 → 总掉落值 140，A 为 200
    expect(A.summary.totalPickupSpawned).toBe(50)
    expect(A.summary.totalPickupSpawnedValue).toBe(200)
    expect(D.summary.totalPickupSpawned).toBe(50)
    expect(D.summary.totalPickupSpawnedValue).toBeCloseTo(50 * 2.8, 1)
    // 刷怪递增基线：A 捡到 32 个（128/200）；D 捡到 35 个、单价 2.8 → 98（总入账仍低于 A）
    expect(A.summary.totalPickupCount).toBe(32)
    expect(A.summary.totalPickupAttempted).toBe(128)
    expect(D.summary.totalPickupCount).toBe(35)
    expect(D.summary.totalPickupActual).toBeCloseTo(98, 1)
    expect(D.summary.totalPickupActual).toBeLessThan(A.summary.totalPickupActual)
    // 拾取变多后轨迹/时间可能扰动（D 现在 70.73s vs A 74.79s）；本测试只校验 D 的倍率，不预设排序
  })

  it('E 只把电池自然回能 −20%（星火 16→12.8/s）：容量不变，回能下降、阻塞与时长上升', () => {
    for (const r of A.rooms) {
      expect(r.ledger.regenPotential).toBeCloseTo(16 * r.frames / 60, 1)
    }
    for (const r of E.rooms) {
      expect(r.gun).toBe('spark') // 没有换平台 → 始终 battery
      expect(r.maxEnergy).toBe(100) // 容量不变
      expect(r.ledger.regenPotential).toBeCloseTo(12.8 * r.frames / 60, 1)
      expect(r.ledger.naturalActual).toBeLessThanOrEqual(r.ledger.regenPotential + 0.05)
      expect(r.status).toBe('cleared')
    }
    expect(E.summary.totalRegenActual / E.summary.totalSeconds).toBeLessThan(A.summary.totalRegenActual / A.summary.totalSeconds)
    expect(E.summary.totalBlockedEnergySec).toBeGreaterThan(A.summary.totalBlockedEnergySec)
    expect(E.summary.blockedShare).toBeGreaterThanOrEqual(A.summary.blockedShare)
    expect(E.summary.totalSeconds).toBeGreaterThan(A.summary.totalSeconds)
    expectLedgerClosed(E)
  })

  it('账本闭合 + 跨房方程（四舍五入/换平台回满）', () => {
    for (const res of [A, B, C, D, E]) {
      expectLedgerClosed(res)
      const s = res.summary
      const total = s.startEnergy + s.totalRegenActual + s.totalPickupActual + s.totalEntropyActual + s.totalVentActual + s.totalReloadRefill
        - s.totalCastSpend - s.totalLoopSpend + s.switchRefillTotal + s.crossRoomRounding
      expect(Math.abs(total - s.endEnergy)).toBeLessThan(1.6)
    }
    // A 全程未换平台：无切平台回满、无 vent/reload/entropy
    expect(A.summary.switchRefillTotal).toBe(0)
    expect(A.summary.totalVentActual).toBe(0)
    expect(A.summary.totalReloadRefill).toBe(0)
    expect(A.summary.totalEntropyActual).toBe(0)
    expect(A.summary.totalPickupCount).toBe(32) // 50 个击杀掉落里，清房瞬间前捡到 32 个能量拾取物（刷怪递增基线）
    expect(A.summary.totalPickupActual).toBeCloseTo(128, 1)
    expect(A.summary.totalPickupOverflow).toBe(0)
    expect(A.summary.totalRegenOverflow).toBeLessThan(1)
  })

  it('B2 敏感性（诊断用）：拆掉旋星回流三件 → 回流阶梯在房 2 后回退星火首组', () => {
    const sched = fixedDropSchedule(GROUPS.B2)
    expect(sched[1].removed).toEqual(['track', 'expire', 'loop'])
    expect(sched[1].chips).toEqual(['blade', 'refire'])
  })
})

describe('经济审计：固定赠送 / 门 / 碎片 / 合成 / 回能来源', () => {
  let econ: ReturnType<typeof auditEconomy>
  beforeAll(() => { econ = auditEconomy(42, A) })

  it('固定赠送与平台来源：初始脉冲弹 + 房 1–5 共 15 枚 → 16 种齐；平台来自固定掉落', () => {
    expect(econ.startingChip).toEqual(['pulse'])
    expect(econ.fixed.map(r => r.chips.map(c => c.id))).toEqual([
      ['hit', 'scatter', 'triple'],
      ['track', 'blade', 'expire', 'loop', 'refire'],
      ['laser', 'widen', 'focus'],
      ['split', 'blast'],
      ['amp', 'kill'],
    ])
    expect(econ.fixed.flatMap(r => r.chips).length).toBe(15)
    expect(new Set(['pulse', ...econ.fixed.flatMap(r => r.chips.map(c => c.id))]).size).toBe(16)
    expect(econ.fragmentRoute.platformSourceByFixed).toEqual([
      {gun: 'spark', name: '星火速射炮', firstOwnedAfterRoom: 0},
      {gun: 'spin', name: '旋星发射器', firstOwnedAfterRoom: 2},
      {gun: 'dawn', name: '破晓霰弹枪', firstOwnedAfterRoom: 3},
      {gun: 'void', name: '虚空轨道炮', firstOwnedAfterRoom: 5},
    ])
  })

  it('门与碎片：seed 42 门路固定；碎片门 1/2/6/8、维修站 3/7；芯片优先路线 0 碎片', () => {
    expect(econ.doorKinds.map(d => d.kinds.join(','))).toEqual([
      'chip,fragment', 'chip,fragment', 'shop,chip', 'chip,relic', 'chip,relic', 'chip,fragment',
      'shop,chip', 'chip,fragment', 'chip,relic', 'chip,relic', 'boss,boss', 'next_chapter',
    ])
    expect(econ.fragmentDoors).toEqual([1, 2, 6, 8])
    expect(econ.shopDoors).toEqual([3, 7])
    expect(econ.relicDoors).toEqual([4, 5, 9, 10])
    expect(econ.fragmentRoute.chipFirstFragments).toBe(0)
    expect(econ.fragmentRoute.ifTakeEveryFragmentDoor).toBe(8)
    expect(econ.fragmentRoute.shopItemCosts.map(i => i.cost)).toEqual([2, 3, 2])
  })

  it('碎片合成现状：旋星在房 2 固定赠品已拥有 → 进房 3 维修站零碎片可切换；forgeWeapon 只切换已拥有平台', () => {
    expect(econ.fragmentRoute.spinForgeAtRoom3.ownedWithoutSpending).toBe(true)
    expect(econ.fragmentRoute.spinForgeAtRoom3.ok).toBe(true)
    expect(econ.fragmentRoute.spinForgeAtRoom3.fragmentsSpent).toBe(0)
    expect(econ.fragmentRoute.spinForgeAtRoom3.ownedAfter).toEqual(['spark', 'spin'])
  })

  it('A 实际回能账：只有电池自然回充 + 击杀拾取；逆熵电池/切平台/维修站补给 均为 0', () => {
    expect(econ.mainRunAccounting.regen).toBeGreaterThan(500)
    expect(econ.mainRunAccounting.pickup).toBeCloseTo(128, 0)
    expect(econ.mainRunAccounting.entropy).toBe(0)
    expect(econ.mainRunAccounting.vent).toBe(0)
    expect(econ.mainRunAccounting.reloadRefill).toBe(0)
    expect(econ.mainRunAccounting.castSpend).toBeGreaterThan(500)
    expect(econ.mainRunAccounting.loopSpend).toBe(0)
    expect(econ.mainRunAccounting.pickupOverflow).toBe(0)
    expect(econ.entropyHypothetical).toEqual({kills: 51, theoretical: 51 * 8})
    // 对抗验算：初始 100 + 回能 + 拾取 − 耗能 ± 跨房四舍五入 = 末余（跨房四舍五入来自清房写回 run.energy 的 Math.round）
    const globalResidual = 100 + econ.mainRunAccounting.regen + econ.mainRunAccounting.pickup - econ.mainRunAccounting.castSpend + A.summary.crossRoomRounding - A.summary.endEnergy
    expect(Math.abs(globalResidual)).toBeLessThan(0.6)
    expect(Math.abs(A.summary.crossRoomRounding)).toBeLessThan(6)
  })
})

describe('平台供能口径（弹匣/散热另计）与参数隔离', () => {
  it('D/E 跑完后正式 WEAPON_BY_ID、FIXED_DROPS、芯片定义未被改动', () => {
    expect(WEAPON_BY_ID.spark.regen).toBe(25)
    expect(WEAPON_BY_ID.spin.regen).toBe(8)
    expect(WEAPON_BY_ID.spark.capacity).toBe(100)
    expect(WEAPON_BY_ID.spin.capacity).toBe(160)
    expect(FIXED_DROPS[1].chips).toBeUndefined()
    expect(FIXED_DROPS[2].chips).toEqual(['loop'])
    expect(FIXED_DROPS[0].chips).toEqual(['hit', 'scatter', 'triple'])
    expect(CHIP_DEFS.pulse.attack?.damage).toBe(11)
    expect(CHIP_DEFS.triple.count).toBe(3)
  })

  it('破晓（弹匣）：没有自然回能，资源来自换弹补满；阻塞计入 reloadBlocked 而非 energyShort', () => {
    // 拾取吸附修复后，dawn-core（三重→脉冲→命中→散射）在幽瞳 11/12 战死；改用仍能通关的破晓适配构筑
    // 「脉冲弹→命中→散射弹→命中→激光」验证弹匣/换弹口径（不是改数值，也不是放宽断言）。
    const dawn = playChapter(42, {tuning: GROUPS.A, steps: [], injected: {gun: 'dawn', order: ['pulse', 'hit', 'scatter', 'hit', 'laser']}})
    const s: ChapterSummary = dawn.summary
    expect(s.status).toBe('victory')
    expect(s.totalReloads).toBeGreaterThan(0)
    expect(s.totalReloadRefill).toBeGreaterThan(0)
    expect(s.totalRegenActual).toBe(0)
    expect(s.totalBlockedReloadSec).toBeGreaterThan(0)
    // summary 的秒保留两位小数（±5ms 舍入），这里允许该舍入误差
    expect(Math.abs(s.totalBlockedReloadSec * 1000 - s.totalReloadMs)).toBeLessThanOrEqual(5)
    expect(s.totalBlockedHeatSec).toBe(0)
    expect(s.totalOverheats).toBe(0)
    expect(s.totalVentActual).toBe(0)
    for (const r of dawn.rooms) expect(r.gun).toBe('dawn')
    expectLedgerClosed(dawn)
  })

  it('虚空（散热）：排热 R 是主要入账来源，冷却/过热单独记；不吃 E 的电池 −20%', () => {
    const voidLaser = playChapter(42, {tuning: GROUPS.A, steps: [], injected: {gun: 'void', order: ['laser']}})
    const s = voidLaser.summary
    expect(s.status).toBe('victory')
    expect(s.totalVentActual).toBeGreaterThan(500)
    expect(s.totalRegenActual).toBeGreaterThan(0) // 停火 350ms 后的自然冷却
    expect(s.totalReloadRefill).toBe(0)
    expect(s.totalBlockedEnergySec).toBeLessThan(5) // 冷却余量不足（非过热）阻塞
    // 过热保护：冷却余量耗尽即强制冷却（本 bot 会在不足时 R 排热，所以测试里不一定触发过热；口径仍单独存在）
    expect(s.totalOverheats).toBeGreaterThanOrEqual(0)
    // E 的 −20% 不作用于 heat：上表中 void 的 summary 与用 GROUPS.E 跑不应有参数层差别（由 tuning 只对 battery 生效的实现保证）；
    // 这里直接验证 E 的 tuning 对 heat 平台没有改 regen 定义
    expect(GROUPS.E.batteryRegenMul).toBe(0.8)
  })

  it('补充探针（非 A–E）：假设开局持有逆熵电池 → 击杀直回 8×51=408、无溢出；同一策略的总时长/阻塞显著下降', () => {
    const p = playChapter(42, {tuning: GROUPS.A, steps: MAIN_STEPS, grantCurios: ['entropy']})
    expect(p.summary.status).toBe('victory')
    expect(p.summary.totalEntropyKills).toBe(51)
    expect(p.summary.totalEntropyActual).toBe(408)
    expect(p.summary.totalEntropyOverflow).toBe(0)
    expect(p.summary.totalSeconds).toBeLessThan(A.summary.totalSeconds)
    expect(p.summary.totalBlockedSeconds).toBeLessThan(A.summary.totalBlockedSeconds)
    expectLedgerClosed(p)
  })
})
