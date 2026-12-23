import type {AssemblySnapshot, Chip, Graph, Slots} from '../contracts'
import {compileLoadout} from './chips'
import {makeChip, SLOT_COUNT} from '../content/chips'

export const BAG_CAPACITY = 48
/** Day3 成长后最大槽位数（旋星 6+4=10）；提交校验上限用它，而不是初始 SLOT_COUNT(6)。 */
export const MAX_SLOT_COUNT = 10

export interface InventoryState {
  slots: Slots
  bag: Chip[]
}

export function emptySlots(n = SLOT_COUNT): Slots {
  return new Array(n).fill(null)
}

/** 背包+槽位的芯片 id 多重集（守恒校验用）。 */
export function chipCounts(state: InventoryState): Map<string, number> {
  const m = new Map<string, number>()
  for (const c of state.slots) if (c) m.set(c.id, (m.get(c.id) ?? 0) + 1)
  for (const c of state.bag) m.set(c.id, (m.get(c.id) ?? 0) + 1)
  return m
}

export function sameCounts(a: Map<string, number>, b: Map<string, number>): boolean {
  if (a.size !== b.size) return false
  for (const [k, v] of a) if (b.get(k) !== v) return false
  return true
}

export function cloneSlots(slots: Slots): Slots {
  return slots.map(c => (c ? {...c} : null))
}

export function cloneBag(bag: Chip[]): Chip[] {
  return bag.map(c => ({...c}))
}

export function assemblySnapshot(state: InventoryState): AssemblySnapshot {
  return {slots: cloneSlots(state.slots), bag: cloneBag(state.bag)}
}

/**
 * 确认编辑：UI 在副本上编辑后提交。
 * 只接受芯片守恒（同 id 计数一致）、槽位数符合目标平台（未指定时沿用当前槽数）的快照；否则拒绝并保留原布局。
 */
export function commitAssembly(state: InventoryState, snapshot: AssemblySnapshot, expectedSlotCount?: number): {ok: boolean; error?: string} {
  if (!snapshot || !Array.isArray(snapshot.slots) || !Array.isArray(snapshot.bag)) return {ok: false, error: '快照格式错误'}
  const wantCount = expectedSlotCount ?? state.slots.length
  if (!Number.isInteger(wantCount) || wantCount < 1 || wantCount > MAX_SLOT_COUNT) return {ok: false, error: '目标平台槽位数量无效'}
  if (snapshot.slots.length !== wantCount) return {ok: false, error: '槽位数量与目标平台不一致'}
  if (snapshot.bag.length > BAG_CAPACITY) return {ok: false, error: '背包已满'}
  if (snapshot.bag.some(c => !c || typeof c.id !== 'string') || snapshot.slots.some(c => c && typeof c.id !== 'string')) {
    return {ok: false, error: '芯片数据损坏'}
  }
  const before = chipCounts(state)
  const after = chipCounts({slots: snapshot.slots, bag: snapshot.bag})
  if (!sameCounts(before, after)) return {ok: false, error: '芯片不守恒：背包与槽位交换必须一一对应'}
  state.slots = cloneSlots(snapshot.slots)
  state.bag = cloneBag(snapshot.bag)
  return {ok: true}
}

export function addChipToBag(state: InventoryState, chipId: string): boolean {
  if (state.bag.length >= BAG_CAPACITY) return false
  state.bag.push(makeChip(chipId))
  return true
}

export function addChipObjectToBag(state: InventoryState, chip: Chip): boolean {
  if (state.bag.length >= BAG_CAPACITY) return false
  state.bag.push({...chip})
  return true
}

/** 槽位内交换（空槽也可）。 */
export function swapSlots(state: InventoryState, a: number, b: number): boolean {
  if (a === b || a < 0 || b < 0 || a >= state.slots.length || b >= state.slots.length) return false
  const t = state.slots[a]
  state.slots[a] = state.slots[b]
  state.slots[b] = t
  return true
}

export function moveSlotToBag(state: InventoryState, slotIndex: number): boolean {
  const c = state.slots[slotIndex]
  if (!c) return false
  if (state.bag.length >= BAG_CAPACITY) return false
  state.bag.push({...c})
  state.slots[slotIndex] = null
  return true
}

export function moveBagToSlot(state: InventoryState, bagIndex: number, slotIndex: number): boolean {
  const c = state.bag[bagIndex]
  if (!c) return false
  if (slotIndex < 0 || slotIndex >= state.slots.length) return false
  const old = state.slots[slotIndex]
  state.slots[slotIndex] = {...c}
  state.bag.splice(bagIndex, 1)
  if (old) state.bag.splice(bagIndex, 0, {...old})
  return true
}

/** 移除背包里第一枚指定 id 的芯片（合成消耗等）。 */
export function removeChipFromBag(state: InventoryState, chipId: string): boolean {
  const i = state.bag.findIndex(c => c.id === chipId)
  if (i < 0) return false
  state.bag.splice(i, 1)
  return true
}

export function slotErrors(slots: Slots): Graph['errors'] {
  return compileLoadout(slots).errors
}

/** 给 UI 的逐槽状态：valid / error / warning。 */
export function slotStatus(slots: Slots): {slot: number; message?: string}[] {
  const graph = compileLoadout(slots)
  const errs = new Map<number, string>()
  for (const e of graph.errors) errs.set(e.slot, e.message)
  return slots.map((_, i) => (errs.has(i) ? {slot: i, message: errs.get(i)} : {slot: i}))
}

export function loadoutSummary(slots: Slots): {roots: number; errors: number; cost: number} {
  const g = compileLoadout(slots)
  return {roots: g.roots.length, errors: g.errors.length, cost: 0}
}
