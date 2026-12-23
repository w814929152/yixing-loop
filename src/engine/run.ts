import {hashSeed} from '../core/rng'
import {powerForPlatform, type PowerId} from '../contracts.ts'
import type {AssemblySnapshot, Chip, Slots} from '../contracts'
import {
  availableCombos, forgeWeapon, initialForge, POWER_BY_ID, WEAPON_BY_ID,
  type ForgeCombo, type ForgeState, type GunId, type PowerDef, type WeaponDef,
} from '../content/weapons'
import {makeChip, SLOT_COUNT, starterSlots} from '../content/chips'
import {BAG_CAPACITY, addChipToBag} from '../core/inventory'
import {rollRewardOptions} from '../core/rewards'
import {compileLoadout} from '../core/chips'
import {
  UNLOCK_COST, SLOT_EXPAND_COSTS, UPGRADE_COSTS, MAX_SLOT_TIER, MAX_WEAPON_LEVEL,
  defaultGrowth, emptyGrowth, effectiveWeapon, weaponSlotCount, clampGrowth,
  type GrowthMap, type WeaponGrowth,
} from '../content/growth'

export interface ChapterInfo {
  id: number
  name: string
  rooms: number
  tagline: string
}

export const CHAPTERS: ChapterInfo[] = [
  {id: 1, name: '断环遗址', rooms: 12, tagline: '蓝紫浮岛 · 双桥 · 周期激光 · 幽瞳'},
  {id: 2, name: '锈蚀星港', rooms: 14, tagline: '工业回廊 · 传送带 · 油桶 · 锻炉巨像'},
  {id: 3, name: '日冕裂谷', rooms: 16, tagline: '破碎环台 · 熔岩 · 轨道轰炸 · 分裂核心'},
]

export interface RunState {
  seed: number
  chapter: number
  roomIndex: number
  roomCount: number
  hp: number
  maxHp: number
  energy: number
  maxEnergy: number
  slots: Slots
  bag: Chip[]
  forge: ForgeState
  curios: string[]
  fragments: number
  rerollsThisRoom: number
  rewardOptions: string[] | null
  rewardTaken: boolean
  fixedApplied: number[]
  elapsedMs: number
  kills: number
  roomsCleared: number
  totalCasts: number
  totalShots: number
  totalOverloads: number
  totalLoops: number
  /** 每把枪独立的升级等级与扩槽次数，死亡重试时连同枪械解锁一起继承。 */
  growth: GrowthMap
  finished: boolean
  won: boolean
  notices: string[]
}

export function createRun(seed: number, chapter = 1, retry?: Pick<RunState, 'forge' | 'growth'>): RunState {
  const info = CHAPTERS.find(c => c.id === chapter) ?? CHAPTERS[0]
  const forge = initialForge()
  if (retry) forge.ownedGuns = [...retry.forge.ownedGuns]
  const growth = retry ? normalizeGrowth(retry.growth) : emptyGrowth()
  const starter = effectiveWeapon(forge.gunId, growth[forge.gunId])
  return {
    seed: seed >>> 0,
    chapter,
    roomIndex: 0,
    roomCount: info.rooms,
    hp: 100,
    maxHp: 100,
    energy: starter.capacity,
    maxEnergy: starter.capacity,
    slots: starterSlots(starter.slotCount),
    bag: [],
    forge,
    curios: [],
    fragments: 0,
    rerollsThisRoom: 0,
    rewardOptions: null,
    rewardTaken: false,
    fixedApplied: [],
    elapsedMs: 0,
    kills: 0,
    roomsCleared: 0,
    totalCasts: 0,
    totalShots: 0,
    totalOverloads: 0,
    totalLoops: 0,
    growth,
    finished: false,
    won: false,
    notices: [],
  }
}

export interface FixedDrop {
  chips?: string[]
  gun?: GunId
  curio?: string
  /** Day3：首章前三间首次清房各 +1 遗产碎片，保证首个维修站能解锁最便宜的枪（旋星 3）。 */
  fragments?: number
  message: string
}

/**
 * 首章固定掉落（Day3：取消赠枪；维修站用碎片解锁平台）。
 *  - 初始：星火速射炮（4 槽 · 充能电池）+ 预装可拆「脉冲弹」。
 *  - 清完 index 0：命中触发 + 散射弹 + 三重（4 槽可摆 三重→脉冲弹→命中→散射弹）+ 1 碎片。
 *  - 清完 index 1：1 碎片；清完 index 2：回流 + 1 碎片（前三间清完共 3 碎片，可在首个维修站解锁旋星 3）。
 *  - 旋星/破晓/虚空不再赠送，需在维修站用碎片解锁（3/4/5）；首章 4 枚芯片保底与第二章折返照旧。
 */
export const FIXED_DROPS: Record<number, FixedDrop> = {
  0: {chips: ['hit', 'scatter', 'triple'], fragments: 1, message: '固定掉落：命中触发 + 散射弹 + 三重（Tab 重组：三重→脉冲弹→命中→散射弹 / 脉冲弹→命中→三重→散射弹） · 首章保障：遗产碎片 +1'},
  1: {fragments: 1, message: '首章保障：遗产碎片 +1'},
  2: {chips: ['loop'], fragments: 1, message: '固定掉落：回流 · 试试脉冲弹 → 命中触发 → 回流 · 首章保障：遗产碎片 +1'},
}

export function applyFixedDrops(run: RunState): string[] {
  // Keep first-chapter keys stable. Later rooms use their position in the full run.
  const idx = run.roomIndex + CHAPTERS.slice(0, run.chapter - 1).reduce((sum, c) => sum + c.rooms, 0)
  const drop: FixedDrop | undefined = run.chapter === 1 ? FIXED_DROPS[idx]
    : run.chapter === 2 && run.roomIndex === 2
      ? {chips: ['returnWall'], message: '获得撞墙折返 · 试试 贯穿激光 → 撞墙折返 → 散射弹'}
      : undefined
  const msgs: string[] = []
  if (!drop || run.fixedApplied.includes(idx)) return msgs
  run.fixedApplied.push(idx)
  if (drop.chips) {
    for (const id of drop.chips) {
      if (run.bag.length < BAG_CAPACITY) run.bag.push(makeChip(id))
    }
  }
  if (drop.gun && !run.forge.ownedGuns.includes(drop.gun)) run.forge.ownedGuns.push(drop.gun)
  if (drop.curio && !run.curios.includes(drop.curio)) run.curios.push(drop.curio)
  if (drop.fragments) run.fragments += drop.fragments
  msgs.push(drop.message)
  run.notices.push(...msgs)
  return msgs
}

export function rollRewardsForRoom(run: RunState): string[] {
  const seed = run.chapter === 1 ? run.seed : hashSeed(run.seed, 'chapter', run.chapter)
  const chips = rollRewardOptions(seed, run.roomIndex, run.rerollsThisRoom, 3)
  run.rewardOptions = chips
  return run.rewardOptions
}

/** Q 刷新：每房一次。 */
export function rerollRewards(run: RunState): string[] | null {
  if (run.rerollsThisRoom >= 1 || !run.rewardOptions) return null
  run.rerollsThisRoom++
  return rollRewardsForRoom(run)
}

export function takeReward(run: RunState, optionId: string): {ok: boolean; message: string} {
  if (run.rewardTaken) return {ok: false, message: '本房奖励已领取'}
  if (!run.rewardOptions?.includes(optionId)) return {ok: false, message: '该奖励不在本次选项中'}
  if (run.bag.length >= BAG_CAPACITY) return {ok: false, message: '背包已满'}
  addChipToBag(run, optionId)
  run.rewardTaken = true
  return {ok: true, message: `获得芯片：${makeChip(optionId).name}`}
}

/** 商店按平台合成：只切平台，供能由 powerForPlatform 固定。 */
export function forgeRun(run: RunState, gun: GunId): {ok: boolean; weapon?: WeaponDef; powerDef?: PowerDef; message: string} {
  try {
    const c = forgeWeapon(run.forge, gun)
    return {ok: true, weapon: c.weapon, powerDef: c.powerDef, message: `合成成功：${c.weapon.name}（固定供能：${c.powerDef.name}）`}
  } catch (e) {
    return {ok: false, message: e instanceof Error ? e.message : '合成失败'}
  }
}

export function currentWeapon(run: RunState): WeaponDef {
  const gun = run.forge.gunId
  return effectiveWeapon(WEAPON_BY_ID[gun] ? gun : 'spark', growthOf(run, gun))
}

/** 读取某把枪的成长（缺省 0 级 0 扩槽）。 */
export function growthOf(run: RunState, gun: string): WeaponGrowth {
  return (run.growth as Record<string, WeaponGrowth> | undefined)?.[gun] ?? defaultGrowth()
}

/** 当前平台成长后的槽位数（base + 扩槽次数）。 */
export function currentSlotCount(run: RunState, gun: GunId = run.forge.gunId): number {
  return weaponSlotCount(gun, growthOf(run, gun))
}

/**
 * 进房供能补满（18:31 真人反馈「进入新地图能量不满」的修复口径）：
 * 进入新房间（开局 / 普通门 / 跨章第一房）时，按当前平台成长后的满容量重设 energy / maxEnergy。
 * 只改供能两字段；生命、碎片、芯片、成长、奇物均不动。
 * 战斗中切枪回满、升级不回满、试射独立资源等既有规则不变。
 */
export function refillRoomEnergy(run: RunState): number {
  const w = currentWeapon(run)
  const capacity = powerForPlatform(run.forge.gunId) === 'magazine' ? w.magSize : w.capacity
  run.maxEnergy = capacity
  run.energy = capacity
  return capacity
}

/** 固定供能：由当前平台唯一决定（contracts.powerForPlatform）。 */
export function currentPower(run: RunState): PowerDef {
  return POWER_BY_ID[powerForPlatform(run.forge.gunId)] ?? POWER_BY_ID.battery
}

/** HUD / 面板显示用：平台名 · 固定供能名 */
export function weaponLabel(run: RunState): string {
  return `${currentWeapon(run).name} · ${currentPower(run).name}`
}

export function forgeCombos(run: RunState): ForgeCombo[] {
  return availableCombos(run.forge)
}

/**
 * 换平台时调整槽位数：缩容把超出新槽数的芯片按原顺序退回背包（背包不足则整体取消，不改任何状态）；
 * 扩容在末尾补空槽。芯片守恒由调用方/背包补位保证。
 */
export function resizeSlotsForPlatform(run: RunState, gun: GunId): {ok: boolean; error?: string; moved: number} {
  const count = WEAPON_BY_ID[gun] ? weaponSlotCount(gun, growthOf(run, gun)) : undefined
  if (!count || count === run.slots.length) return {ok: true, moved: 0}
  if (count < run.slots.length) {
    const overflow = run.slots.slice(count).filter(Boolean) as Chip[]
    if (run.bag.length + overflow.length > BAG_CAPACITY) {
      return {ok: false, error: `背包空间不足（需 ${overflow.length} 格），已取消换平台`, moved: 0}
    }
    for (const c of overflow) run.bag.push({...c})
    run.slots = run.slots.slice(0, count)
    return {ok: true, moved: overflow.length}
  }
  const padded: (Chip | null)[] = new Array(count - run.slots.length).fill(null)
  run.slots = [...run.slots, ...padded]
  return {ok: true, moved: 0}
}

/** v1.8 固定供能满容量上限：magazine=满匣发数；battery=电池容量（电量）；heat=散热容量（冷却余量/热量）。 */
export function platformCapacityInfo(gun: GunId, growth?: Partial<WeaponGrowth> | null): {limit: number; unit: string; label: string} {
  const w = effectiveWeapon(gun, growth ?? defaultGrowth())
  const power = powerForPlatform(gun)
  if (power === 'magazine') return {limit: w?.magSize ?? 0, unit: '发', label: '满匣'}
  if (power === 'heat') return {limit: w?.capacity ?? 0, unit: '热量', label: '散热容量'}
  return {limit: w?.capacity ?? 0, unit: '电量', label: '电池容量'}
}

/** 超满容量拦截文案（含本枪需要多少、平台上限多少）。 */
function overCapacityMessage(gun: GunId, castCost: number, growth?: Partial<WeaponGrowth> | null): string {
  const cap = platformCapacityInfo(gun, growth)
  return `本枪需 ${castCost} ${cap.unit}，${cap.label}上限 ${cap.limit} ${cap.unit}：超过满容量无法开火，请精简芯片或调整顺序（原配置与背包未改动）`
}

/**
 * 换平台前的只读预检：按目标平台槽数截断/补空后，用编译器确认仍有至少一个有效攻击根。
 * 典型拦截：唯一攻击芯片在末槽，换到更少槽平台会被截掉 → 无主攻，必须提示玩家先前移。
 * 不修改 run / 背包 / 槽位。
 */
export function previewPlatformSlots(run: RunState, gun: GunId, power: PowerId = powerForPlatform(gun)): {ok: boolean; error?: string; slots: Slots} {
  const growth = growthOf(run, gun)
  const count = WEAPON_BY_ID[gun] ? weaponSlotCount(gun, growth) : run.slots.length
  let slots: Slots
  if (count < run.slots.length) slots = run.slots.slice(0, count)
  else if (count > run.slots.length) slots = [...run.slots, ...new Array(count - run.slots.length).fill(null)]
  else slots = run.slots.slice()
  const g = compileLoadout(slots, gun, power)
  if (g.roots.length === 0) {
    return {ok: false, error: `换平台后前 ${count} 槽内没有有效攻击芯片：请先把攻击芯片移到前 ${count} 槽内`, slots}
  }
  // 超过目标平台固定供能满容量：一旦换过去就永远无法开火 → 预检拦截（只读，不改任何状态）
  const cap = platformCapacityInfo(gun, growth)
  if (g.castCost > cap.limit) {
    return {ok: false, error: overCapacityMessage(gun, g.castCost, growth), slots}
  }
  return {ok: true, slots}
}

/** 剥离编辑器快照里的试射借用芯片（借用 id 以 __borrowed_ 开头：槽位变空、背包剔除）。 */
export function stripBorrowedFromSnapshot(snapshot: AssemblySnapshot): AssemblySnapshot {
  const isBorrowed = (c: Chip | null | undefined): boolean => Boolean(c && c.id.startsWith('__borrowed_'))
  const out: AssemblySnapshot = {
    ...snapshot,
    slots: snapshot.slots.map(c => (isBorrowed(c) ? null : c)),
    bag: snapshot.bag.filter(c => !isBorrowed(c)),
  }
  return out
}

/**
 * 编辑器提交前校验（先于 commitAssembly 写入）：
 *  ① 剥离试射借用芯片后，槽数必须等于目标平台槽数；
 *  ② 用目标平台（固定供能由 powerForPlatform 决定）编译，剥离借用后必须仍有有效攻击根。
 * 不修改 run / 背包；返回 cleaned 供 commitAssembly 写入。
 */
export function validateCommitLoadout(snapshot: AssemblySnapshot, gun: GunId, power: PowerId = powerForPlatform(gun), growth?: Partial<WeaponGrowth> | null): {ok: boolean; error?: string; cleaned: AssemblySnapshot} {
  const cleaned = stripBorrowedFromSnapshot(snapshot)
  const targetCount = WEAPON_BY_ID[gun] ? weaponSlotCount(gun, growth ?? defaultGrowth()) : cleaned.slots.length
  if (cleaned.slots.length !== targetCount) return {ok: false, error: '槽位数量与目标平台不一致', cleaned}
  const g = compileLoadout(cleaned.slots, gun, power)
  if (g.roots.length === 0) {
    return {ok: false, error: '提交后槽中没有有效攻击芯片：请先装入或前移攻击芯片（原配置与背包未改动）', cleaned}
  }
  // 剥离借用后再校验满容量：超过平台上限的构筑不可提交（提交后无法开火）
  const cap = platformCapacityInfo(gun, growth)
  if (g.castCost > cap.limit) {
    return {ok: false, error: overCapacityMessage(gun, g.castCost, growth), cleaned}
  }
  return {ok: true, cleaned}
}

export function advanceRoom(run: RunState): boolean {
  if (run.roomIndex + 1 >= run.roomCount) {
    run.finished = true
    return false
  }
  run.roomIndex++
  run.rerollsThisRoom = 0
  run.rewardOptions = null
  run.rewardTaken = false
  return true
}

/** 章节推进（12 → 14 → 16 间）：击败本章泰坦后进入下一章第 1 间；已到最后一章返回 false。 */
export function advanceChapter(run: RunState): boolean {
  if (run.chapter >= CHAPTERS.length) return false
  run.chapter += 1
  const info = chapterInfo(run.chapter)
  run.roomCount = info.rooms
  run.roomIndex = 0
  run.rerollsThisRoom = 0
  run.rewardOptions = null
  run.rewardTaken = false
  // 钧贺 18:33 裁定：通关泰坦并真正进入下一章第一房时恢复至当前 maxHp；只随成功跨章触发一次。
  run.hp = run.maxHp
  // 跨章供能同样补满（与通用进房恢复同一口径）。
  refillRoomEnergy(run)
  run.notices.push(`进入第 ${run.chapter} 章：${info.name}`)
  return true
}

export function chapterInfo(chapter: number): ChapterInfo {
  return CHAPTERS.find(c => c.id === chapter) ?? CHAPTERS[0]
}

export function loadoutText(slots: Slots): string {
  return slots.filter(Boolean).map(c => c!.name).join(' → ') || '（空槽·裸枪）'
}

export const SLOT_TOTAL = SLOT_COUNT

// ─────────────────────────────────────────────────────────────
// Day3 维修站成长：解锁 / 扩槽 / 升级（每次操作先校验，失败不改任何状态）
// ─────────────────────────────────────────────────────────────

function ensureGrowth(run: RunState, gun: GunId): WeaponGrowth {
  if (!run.growth) run.growth = emptyGrowth()
  if (!run.growth[gun]) run.growth[gun] = defaultGrowth()
  return run.growth[gun]
}

export function unlockWeapon(run: RunState, gun: GunId): {ok: boolean; message: string} {
  if (!WEAPON_BY_ID[gun]) return {ok: false, message: '未知平台'}
  if (run.forge.ownedGuns.includes(gun)) return {ok: false, message: '已拥有该平台'}
  const cost = UNLOCK_COST[gun] ?? 0
  if (run.fragments < cost) return {ok: false, message: `遗产碎片不足：解锁需 ${cost}，余 ${run.fragments}`}
  run.fragments -= cost
  run.forge.ownedGuns.push(gun)
  ensureGrowth(run, gun)
  const msg = `解锁平台：${WEAPON_BY_ID[gun].name}（-${cost} 碎片）`
  run.notices.push(msg)
  return {ok: true, message: msg}
}

/** 扩槽 +1（每把枪独立，最多 4 次）。当前平台扩槽会立即在槽位末尾补一个空槽。 */
export function expandWeaponSlot(run: RunState, gun: GunId): {ok: boolean; message: string} {
  if (!WEAPON_BY_ID[gun]) return {ok: false, message: '未知平台'}
  if (!run.forge.ownedGuns.includes(gun)) return {ok: false, message: '尚未拥有该平台，不能扩槽'}
  const g = ensureGrowth(run, gun)
  if (g.slotTier >= MAX_SLOT_TIER) return {ok: false, message: '该平台已扩满槽'}
  const cost = SLOT_EXPAND_COSTS[g.slotTier]
  if (run.fragments < cost) return {ok: false, message: `遗产碎片不足：扩槽需 ${cost}，余 ${run.fragments}`}
  run.fragments -= cost
  g.slotTier += 1
  if (run.forge.gunId === gun) run.slots = [...run.slots, null]
  const msg = `${WEAPON_BY_ID[gun].name} 扩槽：${weaponSlotCount(gun, g) - 1}→${weaponSlotCount(gun, g)} 槽（-${cost} 碎片）`
  run.notices.push(msg)
  return {ok: true, message: msg}
}

/** 升级 +1 级（每把枪独立，最高 3 级；只改射速/回能/容量/弹匣/换弹，不加伤害）。 */
export function upgradeWeapon(run: RunState, gun: GunId): {ok: boolean; message: string} {
  if (!WEAPON_BY_ID[gun]) return {ok: false, message: '未知平台'}
  if (!run.forge.ownedGuns.includes(gun)) return {ok: false, message: '尚未拥有该平台，不能升级'}
  const g = ensureGrowth(run, gun)
  if (g.level >= MAX_WEAPON_LEVEL) return {ok: false, message: '该平台已满级'}
  const cost = UPGRADE_COSTS[g.level]
  if (run.fragments < cost) return {ok: false, message: `遗产碎片不足：升级需 ${cost}，余 ${run.fragments}`}
  run.fragments -= cost
  g.level += 1
  const msg = `${WEAPON_BY_ID[gun].name} 升级 Lv.${g.level}（-${cost} 碎片）`
  run.notices.push(msg)
  return {ok: true, message: msg}
}

/** 统一规范成长数值（读档/外部注入时用）。 */
export function normalizeGrowth(growth: Partial<Record<GunId, Partial<WeaponGrowth>>> | undefined): GrowthMap {
  const out = emptyGrowth()
  for (const gun of Object.keys(out) as GunId[]) {
    out[gun] = clampGrowth(growth?.[gun] ?? out[gun])
  }
  return out
}
