import {describe, expect, it} from 'vitest'
import {
  addChipToBag, assemblySnapshot, commitAssembly, moveBagToSlot, moveSlotToBag, swapSlots, chipCounts, sameCounts,
  BAG_CAPACITY,
} from '../src/core/inventory'
import {
  advanceRoom, applyFixedDrops, createRun, forgeCombos, forgeRun, rerollRewards, rollRewardsForRoom, takeReward,
  currentWeapon, currentPower, weaponLabel, resizeSlotsForPlatform, previewPlatformSlots, validateCommitLoadout, platformCapacityInfo, stripBorrowedFromSnapshot, CHAPTERS,
  unlockWeapon, expandWeaponSlot, upgradeWeapon, growthOf, currentSlotCount,
} from '../src/engine/run'
import {rollRewardOptions} from '../src/core/rewards'
import {compileLoadout} from '../src/core/chips'
import {powerForPlatform} from '../src/contracts'
import {CHIP_IDS, FIRST_CHAPTER_IDS, REWARD_POOL, makeChip} from '../src/content/chips'
import {WEAPON_BY_ID} from '../src/content/weapons'
import {FIXED_DROPS} from '../src/engine/run'
import {createRoom} from '../src/world/index'

describe('背包与槽位守恒（v1.8 槽位数随平台 4/5/6）', () => {
  it('提交合法快照：背包 → 槽位，芯片计数守恒；四槽星火上可摆 三重→脉冲弹→命中→散射弹', () => {
    const run = createRun(1)
    addChipToBag(run, 'hit')
    addChipToBag(run, 'scatter')
    addChipToBag(run, 'triple')
    const before = chipCounts(run)
    const snap = assemblySnapshot(run)
    const take = (id: string) => snap.bag.splice(snap.bag.findIndex(c => c.id === id), 1)[0]
    const pulse = snap.slots[0]!
    snap.slots[0] = take('triple')
    snap.slots[1] = pulse
    snap.slots[2] = take('hit')
    snap.slots[3] = take('scatter')
    const res = commitAssembly(run, snap, 4) // spark 4 槽
    expect(res.ok).toBe(true)
    expect(run.slots.map(c => c?.id ?? null)).toEqual(['triple', 'pulse', 'hit', 'scatter'])
    expect(run.bag.length).toBe(0)
    expect(sameCounts(before, chipCounts(run))).toBe(true)
    const g = compileLoadout(run.slots, run.forge.gunId)
    expect(g.errors).toEqual([])
    expect(g.roots[0].chip.id).toBe('pulse')
    expect(g.roots[0].mods.map(c => c.id)).toEqual(['triple'])
    expect(g.roots[0].next?.node.chip.id).toBe('scatter')
    expect(g.roots[0].next?.node.mods.map(c => c.id)).toEqual(['triple']) // 修饰持续覆盖子段
    expect(g.castCost).toBe(24) // 4×2 + 8×2
  })

  it('提交不守恒快照（丢芯片/多芯片）会被拒绝且保留原布局', () => {
    const run = createRun(1)
    addChipToBag(run, 'hit')
    const snap = assemblySnapshot(run)
    snap.bag = []
    snap.slots[2] = {id: 'hit', name: '命中触发', kind: 'trigger', trigger: 'hit'}
    snap.slots = snap.slots.map((c, i) => (i === 2 ? null : c))
    const res = commitAssembly(run, snap)
    expect(res.ok).toBe(false)
    expect(run.slots[2]).toBeNull()
    expect(run.bag.length).toBe(1)
    const snap2 = assemblySnapshot(run)
    snap2.bag.push({id: 'loop', name: '回流', kind: 'loop'})
    expect(commitAssembly(run, snap2).ok).toBe(false)
  })

  it('槽位交换、取回背包、装回槽位都不丢失芯片', () => {
    const run = createRun(1)
    run.slots[1] = makeChip('triple')
    run.slots[2] = makeChip('hit')
    const before = chipCounts(run)
    expect(swapSlots(run, 1, 2)).toBe(true)
    expect(run.slots[1]?.id).toBe('hit')
    expect(run.slots[2]?.id).toBe('triple')
    expect(moveSlotToBag(run, 1)).toBe(true)
    expect(run.bag[0]?.id).toBe('hit')
    expect(moveBagToSlot(run, 0, 3)).toBe(true)
    expect(run.slots[3]?.id).toBe('hit')
    expect(sameCounts(before, chipCounts(run))).toBe(true)
  })

  it('背包容量上限', () => {
    const run = createRun(1)
    for (let i = 0; i < BAG_CAPACITY; i++) expect(addChipToBag(run, 'triple')).toBe(true)
    expect(addChipToBag(run, 'triple')).toBe(false)
  })
})

describe('v1.8 首章：平台固定供能、初始槽、提前给 spin/dawn、固定掉落、商店按平台合成', () => {
  it('初始：星火 4 槽（[脉冲弹,空,空,空]）+ 固定充能电池；无独立供能选择', () => {
    const run = createRun(7)
    expect(run.slots.map(c => c?.id ?? null)).toEqual(['pulse', null, null, null])
    expect(run.slots.length).toBe(4)
    expect(run.forge).toEqual({gunId: 'spark', ownedGuns: ['spark']})
    expect('powerId' in run.forge).toBe(false)
    expect('ownedPowers' in run.forge).toBe(false)
    expect(currentWeapon(run).id).toBe('spark')
    expect(currentPower(run).id).toBe(powerForPlatform('spark'))
    expect(currentPower(run).id).toBe('battery')
    expect(weaponLabel(run)).toContain('星火速射炮')
    expect(weaponLabel(run)).toContain('充能电池')
    const g = compileLoadout(run.slots, run.forge.gunId)
    expect(g.errors).toEqual([])
    expect(g.roots.length).toBe(1)
    expect(g.roots[0].slot).toBe(0)
    expect(g.roots[0].chip.id).toBe('pulse')
    expect(g.castCost).toBe(4)
    const empty = compileLoadout([], run.forge.gunId)
    expect(empty.roots.length).toBe(0)
    expect(empty.castCost).toBe(0)
    expect(empty.hint).toContain('请装入攻击芯片')
    expect(run.chapter).toBe(1)
    expect(run.roomCount).toBe(12)
    expect(CHAPTERS.length).toBe(3)
  })

  it('首房固定掉落：命中触发 + 散射弹 + 三重；4 槽星火可摆 三重→脉冲弹→命中→散射弹（三重持续覆盖散射子段）', () => {
    const run = createRun(7)
    run.roomIndex = 0
    const msgs = applyFixedDrops(run)
    expect(msgs.length).toBe(1)
    expect(run.bag.map(c => c.id)).toEqual(['hit', 'scatter', 'triple'])
    applyFixedDrops(run)
    expect(run.bag.length).toBe(3)
    const pulse = run.slots[0]!
    const triple = run.bag.find(c => c.id === 'triple')!
    const hit = run.bag.find(c => c.id === 'hit')!
    const scatter = run.bag.find(c => c.id === 'scatter')!
    run.slots = [triple, pulse, hit, scatter]
    const g = compileLoadout(run.slots, run.forge.gunId)
    expect(g.errors).toEqual([])
    expect(g.roots[0].next?.on).toBe('hit')
    expect(g.roots[0].next?.node.chip.id).toBe('scatter')
    expect(g.roots[0].next?.node.mods.map(c => c.id)).toEqual(['triple'])
    expect(g.castCost).toBe(24)
    // 换序：脉冲弹→命中→三重→散射弹 也合法（脉冲无修饰，散射三组）
    run.slots = [pulse, hit, triple, scatter]
    const g2 = compileLoadout(run.slots, run.forge.gunId)
    expect(g2.errors).toEqual([])
    expect(g2.roots[0].mods).toEqual([])
    expect(g2.roots[0].next?.node.mods.map(c => c.id)).toEqual(['triple'])
    expect(g2.castCost).toBe(4 + 16)
  })

  it('Day3：平台不再赠送（仅起手星火）；前三间清房 3 碎片 → 首个维修站解锁旋星 3，spin 6 槽可摆六槽回流；破晓/虚空解锁价 4/5', () => {
    const run = createRun(7)
    for (let i = 0; i <= 1; i++) { run.roomIndex = i; applyFixedDrops(run) }
    expect(run.forge.ownedGuns).toEqual(['spark'])
    expect(run.bag.map(c => c.id)).toEqual(['hit', 'scatter', 'triple'])
    expect(run.fragments).toBe(2)
    // 碎片不足：解锁失败且原子（ownedGuns/碎片都不变）
    const fail = unlockWeapon(run, 'spin')
    expect(fail.ok).toBe(false)
    expect(run.fragments).toBe(2)
    expect(run.forge.ownedGuns).toEqual(['spark'])
    expect(currentWeapon(run).id).toBe('spark')
    // 第 3 间清房：回流 + 第 3 枚碎片 → 可解锁旋星（3）
    run.roomIndex = 2; applyFixedDrops(run)
    expect(run.bag.map(c => c.id)).toEqual(['hit', 'scatter', 'triple', 'loop'])
    expect(run.fragments).toBe(3)
    expect(unlockWeapon(run, 'spin').ok).toBe(true)
    expect(run.forge.ownedGuns).toEqual(['spark', 'spin'])
    expect(run.fragments).toBe(0)
    expect(WEAPON_BY_ID.spin.slotCount).toBe(6)
    const pulse = run.slots[0]!
    run.slots = [makeChip('track'), pulse, run.bag.find(c => c.id === 'hit')!, makeChip('blade'), makeChip('expire'), makeChip('loop')]
    const gSpin = compileLoadout(run.slots, 'spin')
    expect(gSpin.errors).toEqual([])
    expect(gSpin.powerId).toBe('battery')
    expect(gSpin.roots[0].next?.node.chip.id).toBe('blade')
    expect(gSpin.roots[0].next?.node.next?.loop).toBe(true)
    // 同构筑放不下 spark（4 槽）时由槽数校验拒绝
    expect(validateCommitLoadout({...assemblySnapshot(run), weaponId: 'spark'}, 'spark').ok).toBe(false)
    // 破晓解锁价 4（注入测试预算，不算正常收入）：5 槽 magazine，可摆三段链
    run.fragments = 4
    expect(unlockWeapon(run, 'dawn').ok).toBe(true)
    expect(run.forge.ownedGuns).toEqual(['spark', 'spin', 'dawn'])
    expect(run.fragments).toBe(0)
    const gDawn = compileLoadout([pulse, run.bag.find(c => c.id === 'hit')!, run.bag.find(c => c.id === 'scatter')!, run.bag.find(c => c.id === 'hit')!, makeChip('laser')], 'dawn')
    expect(gDawn.errors).toEqual([])
    expect(gDawn.powerId).toBe('magazine')
    expect(gDawn.castCost).toBe(6) // (4+8+12)/4
    // 掉落中没有供能组件；第 4/5 间不再赠枪；虚空解锁价 5
    for (let i = 3; i <= 4; i++) { run.roomIndex = i; applyFixedDrops(run) }
    expect(run.forge.ownedGuns).toEqual(['spark', 'spin', 'dawn'])
    run.fragments = 5
    expect(unlockWeapon(run, 'void').ok).toBe(true)
    expect(run.forge.ownedGuns).toEqual(['spark', 'spin', 'dawn', 'void'])
    expect('ownedPowers' in run.forge).toBe(false)
  })

  it('首章固定只赠 4 枚芯片（不赠枪）：仅起手星火；解锁后每平台固定供能映射正确', () => {
    const run = createRun(7)
    for (let i = 0; i < 12; i++) { run.roomIndex = i; applyFixedDrops(run) }
    const ids = [...run.slots.filter(Boolean).map(c => c!.id), ...run.bag.map(c => c.id)]
    expect(ids).toEqual(['pulse', 'hit', 'scatter', 'triple', 'loop'])
    expect(run.forge.ownedGuns).toEqual(['spark'])
    expect(run.fragments).toBe(3) // 前三间清房各 +1；未选碎片门
    expect(unlockWeapon(run, 'spin').ok).toBe(true)
    expect(run.fragments).toBe(0)
    run.fragments = 9 // 破晓 4 + 虚空 5（测试注入预算，不算正常收入）
    expect(unlockWeapon(run, 'dawn').ok).toBe(true)
    expect(unlockWeapon(run, 'void').ok).toBe(true)
    expect(run.fragments).toBe(0)
    expect(new Set(run.forge.ownedGuns)).toEqual(new Set(['spark', 'spin', 'dawn', 'void']))
    for (const gun of ['spark', 'spin', 'dawn', 'void'] as const) {
      const res = forgeRun(run, gun)
      expect(res.ok).toBe(true)
      expect(currentWeapon(run).id).toBe(gun)
      expect(currentPower(run).id).toBe(powerForPlatform(gun))
      expect(currentPower(run).id).toBe(res.powerDef?.id)
    }
    expect(forgeRun(run, 'spin').powerDef?.id).toBe('battery')
    expect(forgeRun(run, 'dawn').powerDef?.id).toBe('magazine')
    expect(forgeRun(run, 'void').powerDef?.id).toBe('heat')
    expect(forgeCombos(run).length).toBe(4) // 仅按平台合成，不再乘供能
    expect(forgeCombos(run).map(c => c.powerId)).toEqual(['battery', 'battery', 'magazine', 'heat'])
  })

  it('未拥有的平台不能合成；forgeRun 只接受平台，不产生供能选择', () => {
    const run = createRun(7)
    expect(forgeRun(run, 'dawn').ok).toBe(false)
    expect(forgeRun(run, 'spin').ok).toBe(false)
    expect(forgeRun(run, 'void').ok).toBe(false)
    expect(run.forge.gunId).toBe('spark')
    run.forge.ownedGuns.push('dawn')
    expect(forgeRun(run, 'dawn').ok).toBe(true)
    expect(run.forge.gunId).toBe('dawn')
    expect(forgeRun(run, 'spark').ok).toBe(true)
    expect(run.forge.gunId).toBe('spark')
  })

  it('奖励三选一：只出芯片；同种子可复现；每房可刷新一次', () => {
    const run = createRun(12345)
    const opts = rollRewardsForRoom(run)
    expect(opts.length).toBe(3)
    expect(new Set(opts).size).toBe(3)
    for (const id of opts) expect(CHIP_IDS).toContain(id) // 没有供能奖励
    expect(rollRewardOptions(12345, 0, 0)).toEqual(opts)
    const r = takeReward(run, opts[0])
    expect(r.ok).toBe(true)
    expect(run.bag.at(-1)?.id).toBe(opts[0])
    expect(takeReward(run, opts[1]).ok).toBe(false)
    advanceRoom(run)
    const a = rollRewardsForRoom(run)
    const b = rerollRewards(run)!
    expect(b).not.toBeNull()
    expect(rerollRewards(run)).toBeNull()
    expect(b.length).toBe(3)
    expect(a.length).toBe(3)
    const id = b[0]
    expect(takeReward(run, id).ok).toBe(true)
    expect(run.bag.at(-1)?.id).toBe(id)
    const run2 = createRun(5)
    const options = rollRewardsForRoom(run2)
    const notOffered = ['triple', 'loop', 'refire', 'blast', 'laser'].find(id => !options.includes(id))!
    expect(takeReward(run2, notOffered).ok).toBe(false)
  })

  it('芯片池含 16 枚基础芯片、撞墙折返与 Day3 扩充的 12 枚候选（共 29 枚）', () => {
    expect(CHIP_IDS).toContain('returnWall')
    expect(CHIP_IDS.length).toBe(29)
    expect(new Set(CHIP_IDS).size).toBe(29)
    for (const id of ['pulse', 'scatter', 'laser', 'blade', 'triple', 'widen', 'focus', 'track', 'split', 'blast', 'amp', 'hit', 'expire', 'kill', 'refire', 'loop']) {
      expect(CHIP_IDS).toContain(id)
    }
    for (const id of ['rocket', 'arc', 'frost', 'gravityField', 'reverse', 'ring', 'pierce', 'bounce', 'boomerang', 'knockback', 'delay', 'periodic']) {
      expect(CHIP_IDS).toContain(id)
    }
    for (const old of ['missile', 'hole', 'swift', 'heavy']) expect(CHIP_IDS).not.toContain(old)
  })

  it('通关推进：第 12 间后结束', () => {
    const run = createRun(9)
    for (let i = 0; i < 11; i++) expect(advanceRoom(run)).toBe(true)
    expect(run.roomIndex).toBe(11)
    expect(advanceRoom(run)).toBe(false)
    expect(run.finished).toBe(true)
  })
})

describe('平台槽位差异（v1.8：spark 4 / dawn 5 / void 5 / spin 6）', () => {
  it('缩容把超出芯片按序退回背包、扩容补空槽，守恒不丢芯', () => {
    expect(WEAPON_BY_ID.spark.slotCount).toBe(4)
    expect(WEAPON_BY_ID.dawn.slotCount).toBe(5)
    expect(WEAPON_BY_ID.void.slotCount).toBe(5)
    expect(WEAPON_BY_ID.spin.slotCount).toBe(6)
    const run = createRun(1)
    expect(resizeSlotsForPlatform(run, 'spin')).toMatchObject({ok: true, moved: 0})
    expect(run.slots.length).toBe(6)
    run.slots = [makeChip('pulse'), makeChip('triple'), makeChip('hit'), makeChip('scatter'), makeChip('widen'), makeChip('focus')]
    const before = chipCounts(run)
    const r = resizeSlotsForPlatform(run, 'void') // 6→5
    expect(r).toMatchObject({ok: true, moved: 1})
    expect(run.slots.map(c => c?.id ?? null)).toEqual(['pulse', 'triple', 'hit', 'scatter', 'widen'])
    expect(run.bag.map(c => c.id)).toEqual(['focus'])
    expect(sameCounts(before, chipCounts(run))).toBe(true)
    // 5→6 spin：补 1 空槽
    expect(resizeSlotsForPlatform(run, 'spin')).toMatchObject({ok: true, moved: 0})
    expect(run.slots.length).toBe(6)
    expect(run.slots[5]).toBeNull()
    // 6→4 spark：溢出 2 个位置，真实芯片 widen 退回背包、null 忽略
    expect(resizeSlotsForPlatform(run, 'spark')).toMatchObject({ok: true, moved: 1})
    expect(run.slots.length).toBe(4)
    expect(run.slots.map(c => c?.id ?? null)).toEqual(['pulse', 'triple', 'hit', 'scatter'])
    expect(run.bag.map(c => c.id)).toEqual(['focus', 'widen'])
    expect(sameCounts(before, chipCounts(run))).toBe(true)
  })

  it('换平台背包不足：整次取消（槽位/背包/forge 都不变）；确认提交校验目标平台槽数', () => {
    const run = createRun(2)
    run.slots = [makeChip('pulse'), makeChip('triple'), makeChip('hit'), makeChip('scatter'), makeChip('widen')] // 5 槽（dawn/void）
    for (let i = 0; i < 46; i++) addChipToBag(run, 'triple') // 46/48
    const before = chipCounts(run)
    const res = resizeSlotsForPlatform(run, 'spark') // 5→4：需退回 1 → 47 ≤ 48 可；再造满
    expect(res).toMatchObject({ok: true, moved: 1})
    expect(run.slots.length).toBe(4)
    for (let i = 0; i < 2; i++) addChipToBag(run, 'triple') // 48/48
    run.slots = [makeChip('pulse'), makeChip('triple'), makeChip('hit'), makeChip('scatter'), makeChip('widen')]
    const before2 = chipCounts(run)
    const fail = resizeSlotsForPlatform(run, 'spark') // 需再退 1 → 49 > 48
    expect(fail.ok).toBe(false)
    expect(fail.error).toContain('背包空间不足')
    expect(run.slots.length).toBe(5)
    expect(run.bag.length).toBe(48)
    expect(run.forge.gunId).toBe('spark')
    expect(sameCounts(before2, chipCounts(run))).toBe(true)

    // 提交：目标 void 5 槽，但 6 槽快照 → 拒绝；正确 5 槽（溢出进背包）→ 接受
    const run2 = createRun(3)
    run2.forge.ownedGuns.push('spin', 'void')
    run2.slots = [makeChip('pulse'), makeChip('triple'), makeChip('hit'), makeChip('scatter'), makeChip('widen'), makeChip('focus')]
    const snap6 = assemblySnapshot(run2)
    snap6.weaponId = 'void'
    expect(commitAssembly(run2, snap6, 5).ok).toBe(false) // 槽数不符目标平台
    const overflow = snap6.slots.splice(5)
    snap6.bag.push(...overflow.filter(Boolean) as any)
    expect(commitAssembly(run2, snap6, 5).ok).toBe(true)
    expect(run2.slots.length).toBe(5)
    expect(run2.bag.length).toBe(1)
    // 扩容快照：补空槽到 6 后可提交给 spin
    const snap6b = assemblySnapshot(run2)
    snap6b.slots = [...snap6b.slots, null]
    snap6b.weaponId = 'spin'
    expect(commitAssembly(run2, snap6b, 6).ok).toBe(true)
    expect(run2.slots.length).toBe(6)
  })

  it('维修站直换平台空攻击保护：唯一脉冲弹在 spin 第 6 槽、前 5 槽空时切 void(5槽)/spark(4槽) 只读预检拒绝，配置/背包原样保留', () => {
    const run = createRun(4)
    run.forge.ownedGuns.push('spin', 'void')
    run.slots = [null, null, null, null, null, makeChip('pulse')] // spin 6 槽，只有末槽有攻击
    addChipToBag(run, 'triple')
    const slotsBefore = JSON.stringify(run.slots)
    const bagBefore = JSON.stringify(run.bag)
    const countsBefore = chipCounts(run)
    const pv = previewPlatformSlots(run, 'void')
    expect(pv.ok).toBe(false)
    expect(pv.error).toContain('前 5 槽内没有有效攻击芯片')
    expect(pv.error).toContain('请先把攻击芯片移到前 5 槽内')
    expect(previewPlatformSlots(run, 'spark').ok).toBe(false) // 4 槽同样截掉
    // 预检只读
    expect(run.forge.gunId).toBe('spark')
    expect(run.slots.length).toBe(6)
    expect(JSON.stringify(run.slots)).toBe(slotsBefore)
    expect(JSON.stringify(run.bag)).toBe(bagBefore)
    expect(sameCounts(countsBefore, chipCounts(run))).toBe(true)
    // 全空同样拒绝（包括当前 spark 4 槽）
    const empty = createRun(5)
    empty.slots = new Array(4).fill(null)
    expect(previewPlatformSlots(empty, 'spark').ok).toBe(false)
    // 脉冲弹移到第 1 槽后可切 void：候选为前 5 槽
    const run2 = createRun(6); run2.forge.ownedGuns.push('spin', 'void')
    run2.slots = [makeChip('pulse'), null, null, null, null, null]
    const pv2 = previewPlatformSlots(run2, 'void')
    expect(pv2.ok).toBe(true)
    expect(pv2.slots.length).toBe(5)
    expect(pv2.slots[0]?.id).toBe('pulse')
    expect(run2.slots.length).toBe(6)
  })

  it('编辑器提交剥离试射借用后无主攻：validateCommitLoadout 拒绝且给出提示；真实主攻保留时剥离借用仍可提交', () => {
    const borrowedOnly = {
      weaponId: 'spark', powerId: 'battery' as const,
      slots: [null, null, null, {id: '__borrowed_pulse__', name: '脉冲弹', kind: 'emit' as const}],
      bag: [{id: '__borrowed_triple__', name: '三重', kind: 'mod' as const, count: 3}],
    }
    const bad = validateCommitLoadout(borrowedOnly, 'spark')
    expect(bad.ok).toBe(false)
    expect(bad.error).toContain('没有有效攻击芯片')
    expect(bad.cleaned.slots[3]).toBeNull()
    expect(bad.cleaned.bag).toEqual([])
    const withReal = {
      weaponId: 'spark', powerId: 'battery' as const,
      slots: [makeChip('pulse'), {id: '__borrowed_triple__', name: '三重', kind: 'mod' as const, count: 3}, null, null],
      bag: [makeChip('hit'), {id: '__borrowed_triple__', name: '三重', kind: 'mod' as const, count: 3}],
    }
    const good = validateCommitLoadout(withReal, 'spark')
    expect(good.ok).toBe(true)
    expect(good.cleaned.slots[0]?.id).toBe('pulse')
    expect(good.cleaned.slots[1]).toBeNull()
    expect(good.cleaned.bag.map(c => c.id)).toEqual(['hit'])
    // 目标平台槽数不符（6 槽快照提交给 void 5 槽 / spark 4 槽）→ 拒绝
    const six = [makeChip('pulse'), null, null, null, null, makeChip('hit')]
    expect(validateCommitLoadout({weaponId: 'void', powerId: 'heat', slots: six, bag: []}, 'void').ok).toBe(false)
    expect(validateCommitLoadout({weaponId: 'spark', powerId: 'battery', slots: six, bag: []}, 'spark').ok).toBe(false)
    // 正确 5 槽快照 + 真实攻击 → 通过；4 槽给 spark 通过
    expect(validateCommitLoadout({weaponId: 'void', powerId: 'heat', slots: [makeChip('pulse'), null, null, null, null], bag: []}, 'void').ok).toBe(true)
    expect(validateCommitLoadout({weaponId: 'spark', powerId: 'battery', slots: [makeChip('pulse'), null, null, null], bag: []}, 'spark').ok).toBe(true)
    // 端到端只读组合：spin 第 6 槽脉冲弹既过不了截断预检，也过不了目标槽数提交校验 → 不会产生无主攻配置
    const run = createRun(7); run.forge.ownedGuns.push('spin', 'void')
    run.slots = [null, null, null, null, null, makeChip('pulse')]
    const before = chipCounts(run)
    const snap = assemblySnapshot(run)
    expect(validateCommitLoadout({...snap, weaponId: 'void'}, 'void').ok).toBe(false)
    expect(previewPlatformSlots(run, 'void').ok).toBe(false)
    expect(sameCounts(before, chipCounts(run))).toBe(true)
    expect(run.forge.gunId).toBe('spark')
  })
})

describe('v1.8 满容量预检/提交拦截（按平台固定供能上限）', () => {
  it('平台满容量与单位：spark 100 电量 / dawn 12 发 / void 100 热量 / spin 160 电量', () => {
    expect(platformCapacityInfo('spark')).toEqual({limit: 100, unit: '电量', label: '电池容量'})
    expect(platformCapacityInfo('spin')).toEqual({limit: 160, unit: '电量', label: '电池容量'})
    expect(platformCapacityInfo('dawn')).toEqual({limit: 12, unit: '发', label: '满匣'})
    expect(platformCapacityInfo('void')).toEqual({limit: 100, unit: '热量', label: '散热容量'})
  })

  it('破晓 三重+三重+爆裂+激光 = 18发 > 满匣12：提交校验与换平台预检都拒绝（提示需18/上限12），原配置不动；改为独立链后 6发通过', () => {
    const run = createRun(8)
    run.forge.ownedGuns.push('dawn', 'spin')
    // 先以 spin(6槽·电池) 持有该 5 槽构筑，再预检/提交切到 dawn（弹匣 12 发）
    run.forge.gunId = 'spin'
    run.slots = [makeChip('triple'), makeChip('triple'), makeChip('blast'), makeChip('laser'), null]
    expect(compileLoadout(run.slots, 'dawn').castCost).toBe(18)
    const before = JSON.stringify({slots: run.slots, bag: run.bag, forge: run.forge})
    const snap = {...assemblySnapshot(run), weaponId: 'dawn'}
    const v = validateCommitLoadout(snap, 'dawn')
    expect(v.ok).toBe(false)
    expect(v.error).toContain('18 发')
    expect(v.error).toContain('12 发')
    expect(v.error).toContain('满匣')
    expect(v.error).toContain('原配置')
    const pv = previewPlatformSlots(run, 'dawn')
    expect(pv.ok).toBe(false)
    expect(pv.error).toContain('18 发')
    expect(pv.error).toContain('12 发')
    expect(pv.error).toContain('满匣')
    // 两个入口都是只读预检：平台/槽位/背包不变
    expect(JSON.stringify({slots: run.slots, bag: run.bag, forge: run.forge})).toBe(before)
    expect(run.forge.gunId).toBe('spin')
    // 独立主射分开计费
    run.slots = [makeChip('triple'), makeChip('laser'), makeChip('pulse'), null, null]
    expect(compileLoadout(run.slots, 'dawn').shotCosts).toEqual([6, 2])
    const okSnap = {...assemblySnapshot(run), weaponId: 'dawn'}
    expect(validateCommitLoadout(okSnap, 'dawn').ok).toBe(true)
    expect(previewPlatformSlots(run, 'dawn').ok).toBe(true)
  })

  it('借用三重造成的预览超容量：提交校验先剥离借用再按实际构筑判定（破晓 借三重+三重+爆裂+激光 → 9/12 通过；真实三重 18/12 拒绝）', () => {
    const borrowed = {
      weaponId: 'dawn',
      slots: [{id: '__borrowed_triple__', name: '三重', kind: 'mod' as const, count: 3}, makeChip('triple'), makeChip('blast'), makeChip('laser'), null],
      bag: [],
    }
    const res = validateCommitLoadout(borrowed, 'dawn')
    expect(res.ok).toBe(true)
    expect(res.cleaned.slots[0]).toBeNull()
    expect(compileLoadout(res.cleaned.slots, 'dawn').castCost).toBe(9)
    const real = {weaponId: 'dawn', slots: [makeChip('triple'), makeChip('triple'), makeChip('blast'), makeChip('laser'), null], bag: []}
    const bad = validateCommitLoadout(real, 'dawn')
    expect(bad.ok).toBe(false)
    expect(bad.error).toContain('18 发')
    expect(bad.error).toContain('12 发')
  })
})

describe('Day3 正式掉落：首房命中散射三重、第三房回流，其余靠选门；不赠枪（维修站解锁）', () => {
  it('FIXED_DROPS：固定芯片只保底首房三枚 + 第三房回流（12 间共 4 枚）；不赠枪，前三间各 +1 碎片（3）可解锁旋星 3', () => {
    expect(FIXED_DROPS[0].chips).toEqual(['hit', 'scatter', 'triple'])
    expect(FIXED_DROPS[0].fragments).toBe(1)
    expect(FIXED_DROPS[1].chips).toBeUndefined()
    expect(FIXED_DROPS[1].fragments).toBe(1)
    expect(FIXED_DROPS[1].gun).toBeUndefined()
    expect(FIXED_DROPS[2].chips).toEqual(['loop'])
    expect(FIXED_DROPS[2].fragments).toBe(1)
    expect(FIXED_DROPS[2].gun).toBeUndefined()
    expect(FIXED_DROPS[3]).toBeUndefined()
    expect(FIXED_DROPS[4]).toBeUndefined()
    const run = createRun(42, 1)
    const perRoom: number[] = []
    const frags: number[] = []
    for (let i = 0; i < 12; i++) {
      run.roomIndex = i
      const before = run.bag.length
      const fragBefore = run.fragments
      applyFixedDrops(run)
      perRoom.push(run.bag.length - before)
      frags.push(run.fragments - fragBefore)
    }
    expect(perRoom).toEqual([3, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]) // 固定芯片只在第 1、3 房入包
    expect(frags).toEqual([1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]) // 前三间清房各 +1 碎片
    expect(run.bag.map(c => c.id)).toEqual(['hit', 'scatter', 'triple', 'loop'])
    expect(run.slots.filter(Boolean).map(c => c!.id)).toEqual(['pulse'])
    expect(run.forge.ownedGuns).toEqual(['spark']) // 不赠枪
    expect(run.fragments).toBe(3)
    expect(unlockWeapon(run, 'spin').ok).toBe(true) // 3 碎片可解锁最便宜的旋星
    expect(run.fragments).toBe(0)
    // 再走一遍不会重复发
    run.roomIndex = 2
    expect(applyFixedDrops(run)).toEqual([])
    // 平台与第二章折返照旧：第二章 index 2 仍给 returnWall
    const run2 = createRun(42, 2)
    run2.roomIndex = 2
    const msgs = applyFixedDrops(run2)
    expect(run2.bag.map(c => c.id)).toEqual(['returnWall'])
    expect(msgs[0]).toContain('撞墙折返')
    applyFixedDrops(run2)
    expect(run2.bag.length).toBe(1)
  })

  it('前5房实际选门入包数量（真实 createRoom/rollRewardsForRoom/takeReward）：固定入包 4 枚 + 选门 5 枚 = 背包 9 枚（含槽内起手脉冲弹共 10 枚）', () => {
    // 选门口径：每房有芯片门就选芯片门，取三选一第一项、不刷新；下一房按门 nextIndex 前进，重置本房奖励状态（同 Game.startRoom）。
    const seeds = [1, 42, 777, 2026]
    for (const seed of seeds) {
      const run = createRun(seed, 1)
      const bagAfter: number[] = []
      const fixedAdded: number[] = []
      const picked: string[] = []
      for (let step = 0; step < 5; step++) {
        const i = run.roomIndex
        const room = createRoom(seed, 1, i)
        expect(room.isBossRoom).toBe(false)
        const before = run.bag.length
        applyFixedDrops(run)
        fixedAdded.push(run.bag.length - before)
        const chipDoor = room.doorOptions.find(d => d.kind === 'chip')
        expect(chipDoor, `seed ${seed} room ${i + 1} must offer a chip door`).toBeTruthy()
        const opts = rollRewardsForRoom(run)
        expect(opts.length).toBe(3)
        expect(takeReward(run, opts[0]).ok).toBe(true)
        picked.push(opts[0])
        expect(run.bag.at(-1)?.id).toBe(opts[0]) // 实际入包
        // 三选一领取后不能再领（每房一次）
        expect(takeReward(run, opts[1]).ok).toBe(false)
        bagAfter.push(run.bag.length)
        expect(chipDoor!.nextIndex).toBe(i + 1) // 芯片门通向下一间
        // 进入下一房（等价 Game.startRoom 的奖励状态重置）
        const nextIdx = chipDoor!.nextIndex ?? i + 1
        run.roomIndex = nextIdx
        run.rewardOptions = null
        run.rewardTaken = false
        run.rerollsThisRoom = 0
      }
      expect(fixedAdded).toEqual([3, 0, 1, 0, 0])
      expect(bagAfter).toEqual([4, 5, 7, 8, 9])
      expect(run.bag.length).toBe(9)
      expect(run.bag.map(c => c.id)).toEqual(['hit', 'scatter', 'triple', ...picked.slice(0, 1), ...picked.slice(1, 2), 'loop', ...picked.slice(2)])
      expect(picked.length).toBe(5)
      expect(run.slots.filter(Boolean).map(c => c!.id)).toEqual(['pulse'])
      // 全部持有 = 槽内起手脉冲弹 1 + 背包 9 = 10 枚
      expect(run.bag.length + run.slots.filter(Boolean).length).toBe(10)
      expect(run.forge.ownedGuns).toEqual(['spark']) // 不赠枪
      expect(run.fragments).toBe(3) // 前三间各 +1 碎片（未选碎片门）
      expect(unlockWeapon(run, 'spin').ok).toBe(true) // 首个维修站可解锁旋星（3）
      expect(run.forge.ownedGuns).toEqual(['spark', 'spin'])
      expect(run.fragments).toBe(0)
    }
    // 固定掉落不再白送 16 种：五房后实际持有种类数在 7–9 之间（起手脉冲弹 + 4 固定 + 5 奖励）
    const kinds = (seed: number) => {
      const run = createRun(seed, 1)
      for (let i = 0; i < 5; i++) {
        run.roomIndex = i
        run.rewardOptions = null; run.rewardTaken = false; run.rerollsThisRoom = 0
        applyFixedDrops(run)
        const chip = createRoom(seed, 1, i).doorOptions.find(d => d.kind === 'chip')
        if (chip) { const o = rollRewardsForRoom(run); takeReward(run, o[0]) }
      }
      return new Set([...run.bag.map(c => c.id), ...run.slots.filter(Boolean).map(c => c!.id)]).size
    }
    // Day3 扩充 12 枚入正式奖励池后，首章五房随机结果变化；仍应落在 7–9 种、远低于原来的 16 种白送
    expect(kinds(42)).toBeGreaterThanOrEqual(7)
    expect(kinds(42)).toBeLessThanOrEqual(9)
    expect(kinds(42)).toBeLessThan(16)
  })

  it('撤保底芯片可达：11 枚退出固定保底的芯片全在奖励池与首章商店随机池，并在真实 rollRewardOptions 中可抽到、可领取入包', () => {
    const run = createRun(42, 1)
    for (let i = 0; i < 12; i++) { run.roomIndex = i; applyFixedDrops(run) }
    const everFixed = new Set([...run.bag.map(c => c.id), ...run.slots.filter(Boolean).map(c => c!.id)])
    expect(everFixed).toEqual(new Set(['pulse', 'hit', 'scatter', 'triple', 'loop']))
    const removed = FIRST_CHAPTER_IDS.filter(id => !everFixed.has(id)).sort()
    expect(removed).toEqual(['amp', 'blast', 'blade', 'expire', 'focus', 'kill', 'laser', 'refire', 'split', 'track', 'widen'].sort())
    expect(removed.length).toBe(11)
    for (const id of removed) {
      expect(REWARD_POOL).toContain(id) // 奖励池包含移出的 11 种
      expect(FIRST_CHAPTER_IDS).toContain(id) // 商店随机芯片池（chapter 1 → FIRST_CHAPTER_IDS）
    }
    const evidence = new Map<string, {seed: number; room: number; reroll: number; pick: string}>()
    for (let seed = 1; seed <= 200 && evidence.size < removed.length; seed++) {
      for (let room = 0; room < 10 && evidence.size < removed.length; room++) {
        for (const reroll of [0, 1]) {
          const opts = rollRewardOptions(seed, room, reroll, 3)
          for (const id of opts) {
            if (removed.includes(id) && !evidence.has(id)) evidence.set(id, {seed, room, reroll, pick: id})
          }
        }
      }
    }
    expect([...evidence.keys()].sort()).toEqual(removed) // 11 种都能在种子 1..200 的实际奖励抽里出现
    // 实际领取一枚曾撤保底的芯片 → 入包
    for (const id of ['track', 'blade', 'expire', 'refire', 'split', 'blast', 'focus', 'widen', 'amp', 'kill', 'laser']) {
      const ev = evidence.get(id)!
      const r = createRun(ev.seed, 1)
      r.roomIndex = ev.room
      r.rerollsThisRoom = ev.reroll
      const opts = rollRewardsForRoom(r)
      expect(opts).toContain(id)
      expect(takeReward(r, id).ok).toBe(true)
      expect(r.bag.at(-1)?.id).toBe(id)
    }
    // 奖励池/可选里不应出现借用临时 id
    expect(REWARD_POOL.some(id => id.startsWith('__borrowed_'))).toBe(false)
  })

  it('借用不入包：草稿里槽与袋的 __borrowed_* 在提交校验时被剥离，commitAssembly 守恒写入后 run 内不留借用芯片、也不多出芯片', () => {
    const run = createRun(42, 1)
    run.slots = [makeChip('pulse'), null, null, null]
    run.bag = [makeChip('hit'), makeChip('triple'), makeChip('scatter')]
    const before = chipCounts(run)
    const borrowedSlot = {id: '__borrowed_triple__', name: '三重', kind: 'mod' as const, count: 3}
    const borrowedBag = {id: '__borrowed_triple__', name: '三重', kind: 'mod' as const, count: 3}
    const draft = {
      weaponId: 'spark', powerId: 'battery' as const,
      slots: [makeChip('pulse'), borrowedSlot, null, null],
      bag: [makeChip('hit'), borrowedBag, makeChip('triple'), makeChip('scatter')],
    }
    const v = validateCommitLoadout(draft, 'spark')
    expect(v.ok).toBe(true)
    expect(v.cleaned.slots[1]).toBeNull()
    expect(v.cleaned.slots.some(c => c?.id.startsWith('__borrowed_'))).toBe(false)
    expect(v.cleaned.bag.some(c => c.id.startsWith('__borrowed_'))).toBe(false)
    expect(v.cleaned.bag.map(c => c.id)).toEqual(['hit', 'triple', 'scatter'])
    expect(v.cleaned.slots[0]?.id).toBe('pulse')
    const res = commitAssembly(run, v.cleaned, 4)
    expect(res.ok).toBe(true)
    expect(run.slots.some(c => c?.id.startsWith('__borrowed_'))).toBe(false)
    expect(run.bag.some(c => c.id.startsWith('__borrowed_'))).toBe(false)
    expect(run.slots.map(c => c?.id ?? null)).toEqual(['pulse', null, null, null])
    expect(run.bag.map(c => c.id)).toEqual(['hit', 'triple', 'scatter']) // 借用没进包、真实芯片没丢
    expect(sameCounts(before, chipCounts(run))).toBe(true)
    // 试射草稿本身仍可带借用 id（剥离只发生在提交写入前）
    expect(stripBorrowedFromSnapshot(draft).bag.length).toBe(3)
  })
})
