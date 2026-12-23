// Day3 维修站成长（大肥鱼）：解锁 / 扩槽 / 升级、数值表、原子失败与跨章重置。
import {describe, expect, it} from 'vitest'
import {
  UNLOCK_COST, SLOT_EXPAND_COSTS, UPGRADE_COSTS, MAX_WEAPON_LEVEL, MAX_SLOT_TIER,
  effectiveWeapon, weaponSlotCount, maxSlotCount, emptyGrowth, clampGrowth, weaponUpgradePreview,
} from '../src/content/growth'
import {
  createRun, applyFixedDrops, unlockWeapon, expandWeaponSlot, upgradeWeapon, growthOf,
  currentSlotCount, currentWeapon, resizeSlotsForPlatform, forgeRun, previewPlatformSlots,
  validateCommitLoadout, platformCapacityInfo, advanceChapter, rollRewardsForRoom, takeReward,
} from '../src/engine/run'
import {assemblySnapshot, chipCounts} from '../src/core/inventory'
import {compileLoadout} from '../src/core/chips'
import {WEAPON_BY_ID, WEAPONS} from '../src/content/weapons'
import {ATTACK_DEFS, makeChip} from '../src/content/chips'
import {createRoom} from '../src/world/index'
import {makeSim, makeTestRoom, slotsOf, addDummyEnemy} from './fixtures'
import type {Slots} from '../src/contracts'

function frozen(run: ReturnType<typeof createRun>) {
  return JSON.stringify({
    fragments: run.fragments, gunId: run.forge.gunId, owned: [...run.forge.ownedGuns],
    growth: run.growth, slots: run.slots.map(c => c?.id ?? null), bag: run.bag.map(c => c.id),
  })
}

describe('Day3 成长数值表（不加伤害）', () => {
  it('价格表：解锁 3/4/5（星火免费）、扩槽 2/3/5/8 共 18、升级 2/4/6 共 12；每把枪最多 4 次扩槽 / 3 级', () => {
    expect(UNLOCK_COST).toEqual({spark: 0, spin: 3, dawn: 4, void: 5})
    expect([...SLOT_EXPAND_COSTS]).toEqual([2, 3, 5, 8])
    expect(SLOT_EXPAND_COSTS.reduce((a, b) => a + b, 0)).toBe(18)
    expect([...UPGRADE_COSTS]).toEqual([2, 4, 6])
    expect(UPGRADE_COSTS.reduce((a, b) => a + b, 0)).toBe(12)
    expect(MAX_SLOT_TIER).toBe(4)
    expect(MAX_WEAPON_LEVEL).toBe(3)
  })

  it('0～3 级属性：spark 间隔 130/120/110/100 回能 25/28/31/38；dawn 弹匣 12/14/16/20 换弹 1400/1300/1200/1000；void 上限 100/115/130/150 散热 12/15/18/22；spin 容量 160/180/210/250 回能 8/10/12/15', () => {
    for (let lv = 0; lv <= 3; lv++) {
      const s = effectiveWeapon('spark', {level: lv, slotTier: 0})
      expect([s.intervalMs, s.regen]).toEqual([[130, 120, 110, 100][lv], [25, 28, 31, 38][lv]])
      const d = effectiveWeapon('dawn', {level: lv, slotTier: 0})
      expect([d.magSize, d.reloadMs]).toEqual([[12, 14, 16, 20][lv], [1400, 1300, 1200, 1000][lv]])
      const v = effectiveWeapon('void', {level: lv, slotTier: 0})
      expect([v.capacity, v.regen]).toEqual([[100, 115, 130, 150][lv], [12, 15, 18, 22][lv]])
      const p = effectiveWeapon('spin', {level: lv, slotTier: 0})
      expect([p.capacity, p.regen]).toEqual([[160, 180, 210, 250][lv], [8, 10, 12, 15][lv]])
    }
    // 基础表未被修改（成长返回新对象）
    expect(WEAPON_BY_ID.spark.intervalMs).toBe(130)
    expect(WEAPON_BY_ID.spark.regen).toBe(25)
    expect(WEAPON_BY_ID.spin.capacity).toBe(160)
    expect(WEAPON_BY_ID.dawn.magSize).toBe(12)
    // 不加伤害：成长后的 WeaponDef 没有伤害字段，攻击芯片伤害表也不变
    expect('damage' in effectiveWeapon('spark', {level: 3, slotTier: 4})).toBe(false)
    expect(ATTACK_DEFS.pulse.damage).toBe(11)
    expect(ATTACK_DEFS.scatter.damage).toBe(6)
  })

  it('槽位：基础 4/5/5/6 → 扩满 8/9/9/10；未扩槽数不变；clamp 越界值', () => {
    for (const g of ['spark', 'dawn', 'void', 'spin'] as const) {
      expect(weaponSlotCount(g)).toBe(WEAPON_BY_ID[g].slotCount)
      expect(weaponSlotCount(g, {level: 0, slotTier: 4})).toBe(WEAPON_BY_ID[g].slotCount + 4)
      expect(maxSlotCount(g)).toBe(WEAPON_BY_ID[g].slotCount + 4)
      expect(effectiveWeapon(g, {level: 3, slotTier: 4}).slotCount).toBe(maxSlotCount(g))
    }
    expect(maxSlotCount('spark')).toBe(8)
    expect(maxSlotCount('dawn')).toBe(9)
    expect(maxSlotCount('void')).toBe(9)
    expect(maxSlotCount('spin')).toBe(10)
    expect(clampGrowth({level: 99, slotTier: -3})).toEqual({level: 3, slotTier: 0})
    expect(emptyGrowth().spin).toEqual({level: 0, slotTier: 0})
  })

  it('weaponUpgradePreview：当前属性与下一级变化文案；满级无 nextStatsText', () => {
    const p = weaponUpgradePreview('spark', {level: 0, slotTier: 0})
    expect(p.currentStatsText).toContain('0.13')
    expect(p.currentStatsText).toContain('回充 25/秒')
    expect(p.nextStatsText).toContain('130→120ms')
    expect(p.nextStatsText).toContain('25→28')
    const max = weaponUpgradePreview('dawn', {level: 3, slotTier: 0})
    expect(max.nextStatsText).toBeUndefined()
    expect(max.currentStatsText).toContain('20')
  })
})

describe('维修站：解锁 / 扩槽 / 升级与失败原子性', () => {
  it('解锁：不足碎片失败且不改任何状态；3 碎片解锁旋星，已拥有后再解锁失败；切换免费', () => {
    const run = createRun(42, 1)
    expect(run.growth).toEqual(emptyGrowth())
    const before = frozen(run)
    expect(unlockWeapon(run, 'spin').ok).toBe(false)
    expect(frozen(run)).toBe(before) // 原子：无任何写入
    expect(unlockWeapon(run, 'dawn').ok).toBe(false)
    expect(unlockWeapon(run, 'void').ok).toBe(false)
    run.fragments = 3
    expect(unlockWeapon(run, 'spin').ok).toBe(true)
    expect(run.fragments).toBe(0)
    expect(run.forge.ownedGuns).toEqual(['spark', 'spin'])
    expect(run.forge.gunId).toBe('spark') // 解锁不强制切换
    const afterUnlock = frozen(run)
    expect(unlockWeapon(run, 'spin').ok).toBe(false)
    expect(frozen(run)).toBe(afterUnlock)
    // 已拥有平台切换免费（forgeRun 不扣碎片）
    expect(resizeSlotsForPlatform(run, 'spin').ok).toBe(true)
    expect(forgeRun(run, 'spin').ok).toBe(true)
    expect(run.fragments).toBe(0)
    expect(run.forge.gunId).toBe('spin')
  })

  it('首章前三间各 +1 碎片（不重复）→ 首个维修站前 3 碎片，刚好可解锁旋星 3', () => {
    const run = createRun(42, 1)
    const frags: number[] = []
    for (let i = 0; i < 3; i++) {
      run.roomIndex = i
      applyFixedDrops(run)
      frags.push(run.fragments)
      applyFixedDrops(run) // 重复调用不再发
    }
    expect(frags).toEqual([1, 2, 3])
    expect(run.fragments).toBe(3)
    expect(run.bag.map(c => c.id)).toEqual(['hit', 'scatter', 'triple', 'loop'])
    const room = createRoom(42, 1, 2)
    expect(room.doorOptions.some(d => d.kind === 'shop')).toBe(true) // 第三间维修站
    expect(unlockWeapon(run, 'spin').ok).toBe(true)
    expect(run.fragments).toBe(0)
  })

  it('扩槽：每把枪独立 4 次，价格 2/3/5/8；当前枪扩槽立即加槽位；满槽后再扩失败原子；非当前枪扩槽不改 run.slots', () => {
    const run = createRun(42, 1)
    run.fragments = 100
    expect(unlockWeapon(run, 'spin').ok).toBe(true)
    expect(resizeSlotsForPlatform(run, 'spin').ok).toBe(true)
    expect(forgeRun(run, 'spin').ok).toBe(true)
    expect(run.slots.length).toBe(6)
    let spent = 0
    for (let i = 0; i < 4; i++) {
      const beforeFrag = run.fragments
      expect(expandWeaponSlot(run, 'spin').ok).toBe(true)
      spent += beforeFrag - run.fragments
      expect(beforeFrag - run.fragments).toBe(SLOT_EXPAND_COSTS[i])
      expect(run.slots.length).toBe(6 + i + 1)
      expect(growthOf(run, 'spin').slotTier).toBe(i + 1)
    }
    expect(spent).toBe(18)
    expect(currentSlotCount(run, 'spin')).toBe(10)
    expect(currentWeapon(run).slotCount).toBe(10)
    const afterMax = frozen(run)
    expect(expandWeaponSlot(run, 'spin').ok).toBe(false) // 已满槽
    expect(frozen(run)).toBe(afterMax)
    // 其他枪独立：spark 仍 0 扩槽，扩它只改自己的成长与价格，不改当前 spin 的槽位数组
    expect(growthOf(run, 'spark').slotTier).toBe(0)
    expect(expandWeaponSlot(run, 'spark').ok).toBe(true)
    expect(growthOf(run, 'spark').slotTier).toBe(1)
    expect(run.slots.length).toBe(10) // 当前平台仍是 spin
    expect(currentSlotCount(run, 'spark')).toBe(5)
    // 未拥有平台不能扩槽
    const fresh = createRun(1, 1)
    fresh.fragments = 100
    const before = frozen(fresh)
    expect(expandWeaponSlot(fresh, 'spin').ok).toBe(false)
    expect(frozen(fresh)).toBe(before)
    // 余额不足：原子失败
    run.fragments = 1 // 下一次扩槽 spark 需 3
    const poor = frozen(run)
    expect(expandWeaponSlot(run, 'spark').ok).toBe(false)
    expect(frozen(run)).toBe(poor)
  })

  it('升级：独立三级 2/4/6；满级后再升失败原子；升级后当前武器属性成长（不回满资源）；未拥有/碎片不足失败原子', () => {
    const run = createRun(42, 1)
    run.fragments = 100
    expect(unlockWeapon(run, 'spin').ok).toBe(true)
    expect(resizeSlotsForPlatform(run, 'spin').ok).toBe(true)
    expect(forgeRun(run, 'spin').ok).toBe(true)
    for (let lv = 0; lv < 3; lv++) {
      const before = run.fragments
      expect(upgradeWeapon(run, 'spin').ok).toBe(true)
      expect(before - run.fragments).toBe(UPGRADE_COSTS[lv])
      expect(growthOf(run, 'spin').level).toBe(lv + 1)
    }
    expect(currentWeapon(run).capacity).toBe(250)
    expect(currentWeapon(run).regen).toBe(15)
    expect(run.fragments).toBe(100 - 3 - 12)
    const maxed = frozen(run)
    expect(upgradeWeapon(run, 'spin').ok).toBe(false)
    expect(frozen(run)).toBe(maxed)
    // 未拥有/碎片不足
    const fresh = createRun(1, 1)
    expect(upgradeWeapon(fresh, 'dawn').ok).toBe(false)
    fresh.fragments = 1
    const before = frozen(fresh)
    expect(upgradeWeapon(fresh, 'spark').ok).toBe(false) // 需 2
    expect(frozen(fresh)).toBe(before)
  })

  it('死亡重开继承每枪已购强化，背包和剩余碎片清零，前后两局互不引用', () => {
    const old = createRun(42)
    old.fragments = 100
    for (const gun of ['spin','void','dawn'] as const) expect(unlockWeapon(old,gun).ok).toBe(true)
    for (const gun of ['spark','spin','void','dawn'] as const) {
      expect(expandWeaponSlot(old,gun).ok).toBe(true)
      expect(upgradeWeapon(old,gun).ok).toBe(true)
    }
    old.forge.gunId = 'void'
    old.hp = 0
    const retry = createRun(77, 1, old)
    expect(retry.forge.ownedGuns).toEqual(old.forge.ownedGuns)
    expect(retry.forge.ownedGuns).not.toBe(old.forge.ownedGuns)
    expect(retry.growth).toEqual(old.growth)
    expect(retry.growth.spin).not.toBe(old.growth.spin)
    expect(retry.slots.map(c=>c?.id ?? null)).toEqual(['pulse',null,null,null,null])
    expect([retry.hp,retry.fragments,retry.bag.length,retry.forge.gunId]).toEqual([100,0,0,'spark'])
  })

  it('成长跨章保留，独立新局不继承；跨章切换平台后按该枪成长后的槽数/容量', () => {
    const run = createRun(42, 1)
    run.fragments = 100
    expect(unlockWeapon(run, 'spin').ok).toBe(true)
    expect(upgradeWeapon(run, 'spin').ok).toBe(true)
    expect(expandWeaponSlot(run, 'spin').ok).toBe(true)
    expect(advanceChapter(run)).toBe(true)
    expect(run.chapter).toBe(2)
    expect(growthOf(run, 'spin')).toEqual({level: 1, slotTier: 1})
    expect(run.forge.ownedGuns).toContain('spin')
    expect(run.fragments).toBe(100 - 3 - 2 - 2)
    // 新开局重置
    expect(createRun(42, 1).growth).toEqual(emptyGrowth())
    expect(createRun(42, 1).forge.ownedGuns).toEqual(['spark'])
    // 切换平台用成长后槽数（spin 6+1=7）
    expect(resizeSlotsForPlatform(run, 'spin').ok).toBe(true)
    expect(run.slots.length).toBe(7)
    expect(forgeRun(run, 'spin').ok).toBe(true)
    expect(currentWeapon(run).slotCount).toBe(7)
  })

  it('容量/槽数校验读成长：破晓 Lv3 满匣 20 让 18 发构筑可提交（Lv0 12 发拒绝）；10 槽提交上限放开，7 槽在旋星未扩槽时拒绝', () => {
    // dawn Lv3: triple+triple+blast+laser = 18 发（见既有超容量回归）
    const run = createRun(1, 1)
    run.forge.ownedGuns.push('dawn')
    const slots: Slots = [makeChip('triple'), makeChip('triple'), makeChip('blast'), makeChip('laser'), null]
    expect(validateCommitLoadout({weaponId: 'dawn', slots, bag: []}, 'dawn').ok).toBe(false) // Lv0 上限 12
    expect(platformCapacityInfo('dawn').limit).toBe(12)
    run.growth.dawn = {level: 3, slotTier: 0}
    expect(platformCapacityInfo('dawn', growthOf(run, 'dawn')).limit).toBe(20)
    expect(validateCommitLoadout({weaponId: 'dawn', slots, bag: []}, 'dawn', 'magazine', growthOf(run, 'dawn')).ok).toBe(true)
    expect(compileLoadout(slots, 'dawn').castCost).toBe(18)
    // 旋星 10 槽（扩满）提交：snapshot 10 槽合法；不带成长信息则按 6 槽拒绝
    const s = createRun(2, 1)
    s.fragments = 100
    expect(unlockWeapon(s, 'spin').ok).toBe(true)
    expect(resizeSlotsForPlatform(s, 'spin').ok).toBe(true)
    expect(forgeRun(s, 'spin').ok).toBe(true)
    for (let i = 0; i < 4; i++) expect(expandWeaponSlot(s, 'spin').ok).toBe(true)
    expect(s.slots.length).toBe(10)
    const snap = assemblySnapshot(s)
    expect(validateCommitLoadout(snap, 'spin', 'battery', growthOf(s, 'spin')).ok).toBe(true)
    expect(validateCommitLoadout(snap, 'spin').ok).toBe(false) // 旧静态 6 槽
    expect(validateCommitLoadout({...snap, slots: snap.slots.slice(0, 6)}, 'spin', 'battery', growthOf(s, 'spin')).ok).toBe(false)
  })

  it('预览/缩容退包按目标枪成长槽数：满扩 spin(10槽) → 未扩 spark(4槽) 会把 6 枚退回背包；背包不足则整次取消不改状态', () => {
    const s = createRun(3, 1)
    s.fragments = 100
    expect(unlockWeapon(s, 'spin').ok).toBe(true)
    expect(resizeSlotsForPlatform(s, 'spin').ok).toBe(true)
    expect(forgeRun(s, 'spin').ok).toBe(true)
    for (let i = 0; i < 4; i++) expect(expandWeaponSlot(s, 'spin').ok).toBe(true)
    // 放 10 枚芯片（用已有的 hit 等 + 允许重复的 makeChip）
    s.slots = Array.from({length: 10}, (_, i) => makeChip(i === 0 ? 'pulse' : 'hit'))
    s.bag = []
    // 预览目标 spark 4 槽：只剩 1 枚 pulse 有效，有根 → 允许
    const preview = previewPlatformSlots(s, 'spark')
    expect(preview.ok).toBe(true)
    expect(preview.slots.length).toBe(4)
    // 实际缩容：10→4，退回 6 枚到背包
    const before = chipCounts(s)
    const fit = resizeSlotsForPlatform(s, 'spark')
    expect(fit.ok).toBe(true)
    expect(fit.moved).toBe(6)
    expect(s.slots.length).toBe(4)
    expect(s.bag.length).toBe(6)
    expect(chipCounts(s)).toEqual(before) // 守恒不丢芯
    // 背包不足：回滚并保持原槽位
    const s2 = createRun(4, 1)
    s2.fragments = 100
    expect(unlockWeapon(s2, 'spin').ok).toBe(true)
    expect(resizeSlotsForPlatform(s2, 'spin').ok).toBe(true)
    expect(forgeRun(s2, 'spin').ok).toBe(true)
    for (let i = 0; i < 4; i++) expect(expandWeaponSlot(s2, 'spin').ok).toBe(true)
    s2.slots = Array.from({length: 10}, (_, i) => makeChip(i === 0 ? 'pulse' : 'hit'))
    s2.bag = new Array(46).fill(null).map(() => makeChip('hit')) // 2 格空位，不够退 6 枚
    const stateBefore = JSON.stringify({slots: s2.slots.map(c => c?.id ?? null), bag: s2.bag.map(c => c.id), gun: s2.forge.gunId})
    const fit2 = resizeSlotsForPlatform(s2, 'spark')
    expect(fit2.ok).toBe(false)
    expect(JSON.stringify({slots: s2.slots.map(c => c?.id ?? null), bag: s2.bag.map(c => c.id), gun: s2.forge.gunId})).toBe(stateBefore)
  })
})

describe('成长在战斗/试射中生效（同一份 effective 数据）', () => {
  it('CombatSim 读取 weaponLevel/weaponSlotTier：满级 spark 间隔 100ms、回能 38；满扩 spin 槽数 10', () => {
    const spark = makeSim(makeTestRoom(), slotsOf('pulse'), {weaponId: 'spark', weaponLevel: 3})
    expect(spark.weapon.intervalMs).toBe(100)
    expect(spark.weapon.regen).toBe(38)
    expect(spark.player.maxEnergy).toBe(100)
    spark.dispose()
    const spin = makeSim(makeTestRoom(), slotsOf('pulse'), {weaponId: 'spin', weaponLevel: 0, weaponSlotTier: 4})
    expect(spin.weapon.slotCount).toBe(10)
    expect(spin.weapon.capacity).toBe(160)
    spin.dispose()
    const dawn = makeSim(makeTestRoom(), slotsOf('pulse'), {weaponId: 'dawn', weaponLevel: 3})
    expect(dawn.weapon.magSize).toBe(20)
    expect(dawn.player.maxEnergy).toBe(20)
    expect(dawn.weapon.reloadMs).toBe(1000)
    dawn.dispose()
    const voidSim = makeSim(makeTestRoom(), slotsOf('pulse'), {weaponId: 'void', weaponLevel: 2})
    expect(voidSim.weapon.capacity).toBe(130)
    expect(voidSim.player.maxEnergy).toBe(130)
    expect(voidSim.weapon.regen).toBe(18)
    voidSim.dispose()
  })

  it('refreshWeaponGrowth 升级/扩槽不白回满资源：void 30 余量升 Lv1 → 上限 115、余量仍 30；dawn 5 发升 Lv1 → 上限 14、仍 5 发', () => {
    const v = makeSim(makeTestRoom(), slotsOf('pulse'), {weaponId: 'void'})
    v.player.energy = 30
    v.refreshWeaponGrowth(1, 0)
    expect(v.player.maxEnergy).toBe(115)
    expect(v.player.energy).toBe(30)
    expect(v.weapon.regen).toBe(15)
    v.dispose()
    const d = makeSim(makeTestRoom(), slotsOf('pulse'), {weaponId: 'dawn'})
    d.player.energy = 5
    d.refreshWeaponGrowth(1, 0)
    expect(d.player.maxEnergy).toBe(14)
    expect(d.player.energy).toBe(5)
    expect(d.weapon.reloadMs).toBe(1300)
    d.dispose()
    const s = makeSim(makeTestRoom(), slotsOf('pulse'), {weaponId: 'spark'})
    s.player.energy = 12
    s.refreshWeaponGrowth(3, 0)
    expect(s.weapon.intervalMs).toBe(100)
    expect(s.weapon.regen).toBe(38)
    expect(s.player.energy).toBe(12) // 不白送电
    s.dispose()
  })

  it('试射与实战用同一份成长属性：满级 spark 同帧开火序列一致（interval 100ms）', () => {
    const run = createRun(42, 1)
    const opts = {weaponId: 'spark', weaponLevel: 3, weaponSlotTier: 0, dummyRadius: 600, frames: 120, holdFrames: 120}
    const ids = ['pulse', 'hit', 'scatter', 'blade']
    const mk = (mode: 'trial' | 'battle') => {
      const sim = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf(...ids), {...opts, mode, roomId: mode === 'trial' ? -9310 : 9310})
      sim.enemies.length = 0
      const d = addDummyEnemy(sim, 360, 272, 1e9, 'crawler', 0)
      d.radius = 600
      for (let i = 0; i < opts.frames; i++) sim.update(1000 / 60, {moveX: 0, moveY: 0, aimAngle: 0, fireHeld: true, dash: false})
      const out = {casts: sim.counters.casts, shots: sim.counters.shots, energy: sim.player.energy, spawns: sim.spawnLog.map(s => `${s.step}:${s.kind}`), damage: sim.damageLog.map(dd => `${dd.step}:${dd.amount}`)}
      sim.dispose()
      return out
    }
    const a = mk('trial')
    const b = mk('battle')
    expect(a.casts).toBeGreaterThan(0)
    expect(a.casts).toBe(b.casts)
    expect(a.spawns).toEqual(b.spawns)
    expect(a.damage).toEqual(b.damage)
    expect(a.energy).toBeCloseTo(b.energy, 6)
    expect(run.growth.spark.level).toBe(0)
  })
})
