// 遗星回路 · Day2 D2-01 / D2-02 首章奖励与供能对照（独立实验脚本）
// 运行：npx vite-node scripts/day2-balance.ts [--seed 42] [--out docs/day2-balance]
//
// 原则：本脚本不修改正式数值 / 怪物 / 芯片 / 跨章奖励；A–E/G 均为脚内对照（其固定赠品用下方冻结的 Day2 基线表，不读现盘 FIXED_DROPS）；
//       试验参数只存在于本脚本的 GroupTuning 中（B 的固定赠品裁撤、C 的权重、D 的拾取倍率、E 的电池回能倍率、
//       G 的固定赠品重排 / 前三间清房碎片 / 旋星首次合成）。G 的汇总由 scripts/day2-balance-g.ts 运行。
//       战斗复用真实 CombatSim（按 Game.tick 的次序先 stepWorld 机关、再 sim.update、再 drainFx），
//       奖励/合成复用真实 RunState / applyFixedDrops / rollRewardOptions / takeReward。
//       A–E 用同一套参照策略：星火 4 槽「三重→脉冲弹→命中→散射弹」、同一门路（有芯片门就走芯片门）、
//       同一选奖规则（取三选一第一项、不刷新）、同一走位/开火 bot；暂缓 F（不组合）。
import {createRoom, finishRoom, stepWorld, type WorldRoom} from '../src/world/index'
import {CombatSim} from '../src/engine/sim'
import {LEGACY_ENEMY_HP_TUNING} from '../src/engine/waves'
import {
  createRun, rollRewardsForRoom, takeReward, type RunState,
} from '../src/engine/run'
import {rollRewardOptions} from '../src/core/rewards'
import {hashSeed, mulberry32} from '../src/core/rng'
// Day2 历史对照冻结奖励池：正式 REWARD_POOL 在 Day3 已加入 12 枚扩充芯片，本脚本的历史数字仍按当时的池复现。
import {CHIP_DEFS, LEGACY_REWARD_POOL, makeChip} from '../src/content/chips'
import {WEAPON_BY_ID, type GunId} from '../src/content/weapons'
import {BAG_CAPACITY} from '../src/core/inventory'
import {CURIOS, ENTROPY_KILL_ENERGY} from '../src/content/curios'
import {FIXED_DT, type InputFrame} from '../src/engine/types'
import type {Chip, PowerId, Slots} from '../src/contracts'

// 本工程的 tsconfig 不带 Node 类型（只有 DOM/vite）；CLI 需要的 process/fs 在运行期从 globalThis 取，避免给 tsc 添 Node 依赖。
const proc: {argv: string[]; env: Record<string, string | undefined>; exit(code?: number): void} = (globalThis as any).process

// ─────────────────────────────────────────────────────────────
// 0. 常量与试验参数（仅本脚本）
// ─────────────────────────────────────────────────────────────
export const SEED = 42
export const CH1_ROOMS = 12
export type Rarity = 'common' | 'rare' | 'epic'
/** 与 src/core/rewards.ts 的 RARITY_WEIGHT 一致（正式值；不在本脚本外生效）。 */
export const BASE_RARITY_WEIGHT: Record<Rarity, number> = {common: 1.35, rare: 1.0, epic: 0.55}
/** C 组：前期（清房 1–5 后的随机抽取，roomIndex 0..4）稀有 / 史诗权重减半；普通与后期不变。 */
export const C_EARLY_ROOMS = 5
export const C_EARLY_WEIGHT: Record<Rarity, number> = {common: 1.35, rare: 0.5, epic: 0.275}
/** B 组：房 2–5 固定赠品 12 → 9（−25%），首房三枚与所有平台不变；裁撤位：再次开火、聚束、击杀触发。 */
export const B_FIXED_DROP_CUT: Record<number, string[]> = {
  1: ['refire'], // 房 2
  2: ['focus'],  // 房 3
  4: ['kill'],   // 房 5
}
/** B2 敏感性诊断（非 A–E 组）：拆掉旋星回流组合的三件关键件（追踪 / 消散 / 回流）。 */
export const B2_FIXED_DROP_CUT: Record<number, string[]> = {
  1: ['track', 'expire', 'loop'],
}
export const D_PICKUP_MUL = 0.7       // 4 → 2.8
export const E_BATTERY_REGEN_MUL = 0.8 // 16 → 12.8/s（旋星 8 → 6.4/s；容量不变）

/**
 * G 组（2026-12-21 晚已批准，未实装）：首章固定赠送重排 + 旋星首次碎片合成。
 * 只在本脚本的仿真里生效。见 docs/遗星回路-首章奖励G组方案.md。
 *  - 第 2 间只送 追踪/飞刃/消散（旋星改合成、回流移第 3 间、再次开火回奖励池）
 *  - 第 3 间送 破晓 + 激光 + 回流（扩散/聚束回奖励池）
 *  - 第 5 间送 虚空 + 增幅（击杀触发回奖励池）
 */
export interface FixedDropOverride {
  chips?: string[]
  gun?: GunId | null
  curio?: string | null
  message?: string
}
export const G_FIXED_DROP_OVERRIDE: Record<number, FixedDropOverride> = {
  0: {chips: ['hit', 'scatter', 'triple'], gun: null, message: '固定掉落（G）：命中触发 + 散射弹 + 三重'},
  1: {chips: ['track', 'blade', 'expire'], gun: null, message: '固定掉落（G）：追踪 / 旋转飞刃 / 消散'},
  2: {chips: ['laser', 'loop'], gun: 'dawn', message: '固定掉落（G）：破晓霰弹枪 + 贯穿激光 + 回流'},
  3: {chips: ['split', 'blast'], gun: null, message: '固定掉落（G）：裂变 / 爆裂'},
  4: {chips: ['amp'], gun: 'void', message: '固定掉落（G）：虚空轨道炮 + 增幅'},
}
/** G：前三间每间首次清房 +1 碎片（仅仿真）。 */
export const G_CLEAR_FRAGMENT_ROOMS = 3
/** G：旋星首次解锁价（仅仿真）。 */
export const G_SPIN_CRAFT_COST = 3

export type GroupId = 'A' | 'B' | 'C' | 'D' | 'E' | 'G'
export type TuningId = GroupId | 'B2'

export interface GroupTuning {
  id: TuningId
  label: string
  description: string
  fixedDropCut?: Record<number, string[]>
  cEarlyWeights?: boolean
  pickupEnergyMul: number
  batteryRegenMul: number
  /** G：整表覆盖固定赠品（重排 / 搬移 / 去掉旋星）；优先于 fixedDropCut。 */
  fixedDropOverride?: Record<number, FixedDropOverride>
  /** G：前 N 间清房各 +1 碎片（仿真；正式逻辑未改）。 */
  clearFragmentRooms?: number
  /** G：旋星首次合成价；仅在 doorPolicy='craft-spin' 走进维修站时扣费解锁。 */
  spinCraftCost?: number
}

export const GROUPS: Record<TuningId, GroupTuning> = {
  A: {id: 'A', label: 'A · Day2 历史基线（冻结）', description: 'Day2 v1.8 原样：脚内冻结的 15 枚固定赠品/四平台；仅首房与现盘 Day3 正式掉落一致，用于历史数据复现', pickupEnergyMul: 1, batteryRegenMul: 1},
  B: {id: 'B', label: 'B · 房2–5固定赠品 12→9（−25%，保留首组）', description: '首房不动；去掉再次开火、聚束、击杀触发；平台/权重/三选一宽度不变', fixedDropCut: B_FIXED_DROP_CUT, pickupEnergyMul: 1, batteryRegenMul: 1},
  C: {id: 'C', label: 'C · 仅调前期高收益权重', description: '清房 1–5 后的随机抽取：稀有 1.0→0.5，史诗 0.55→0.275；普通 1.35 与后期不变；固定掉落绕过权重', cEarlyWeights: true, pickupEnergyMul: 1, batteryRegenMul: 1},
  D: {id: 'D', label: 'D · 战斗能量拾取 −30%', description: '普通敌人掉落能量拾取物 4→2.8；频率/数量不变；治疗拾取不变', pickupEnergyMul: D_PICKUP_MUL, batteryRegenMul: 1},
  E: {id: 'E', label: 'E · 电池回能 −20%', description: '仅 battery 平台自然回充：星火 16→12.8/s、旋星 8→6.4/s；容量不变；弹匣/散热不受影响', pickupEnergyMul: 1, batteryRegenMul: E_BATTERY_REGEN_MUL},
  G: {id: 'G', label: 'G · 固定赠送收紧 + 旋星首次碎片合成', description: '固定芯片 15→11 枚；第 2 间仅追踪/飞刃/消散；回流移第 3 间；去掉再次开火/扩散/聚束/击杀触发；旋星首次 3 碎片，前三间清房各 +1 碎片', fixedDropOverride: G_FIXED_DROP_OVERRIDE, clearFragmentRooms: G_CLEAR_FRAGMENT_ROOMS, spinCraftCost: G_SPIN_CRAFT_COST, pickupEnergyMul: 1, batteryRegenMul: 1},
  B2: {id: 'B2', label: 'B2 · 敏感性：拆旋星回流三件（追踪/消散/回流）', description: '非正式组，仅用于回答“拿掉哪些”对成型的影响', fixedDropCut: B2_FIXED_DROP_CUT, pickupEnergyMul: 1, batteryRegenMul: 1},
}

/** 随机奖励权重表（按房）。A/B/D/E 走正式函数；C 用此表走同算法。 */
export function rewardRaritiesFor(tuning: GroupTuning, roomIndex: number): Record<Rarity, number> {
  if (tuning.cEarlyWeights && roomIndex < C_EARLY_ROOMS) return C_EARLY_WEIGHT
  return BASE_RARITY_WEIGHT
}

export function rewardWeightTable(): {chip: string; name: string; rarity: Rarity; base: number; cEarly: number; cLate: number; cChanged: boolean}[] {
  const ids = [...new Set(LEGACY_REWARD_POOL)]
  return ids.map(id => {
    const d = CHIP_DEFS[id]
    const r = d.rarity
    return {chip: id, name: d.name, rarity: r, base: BASE_RARITY_WEIGHT[r], cEarly: C_EARLY_WEIGHT[r], cLate: BASE_RARITY_WEIGHT[r], cChanged: C_EARLY_WEIGHT[r] !== BASE_RARITY_WEIGHT[r]}
  })
}

/**
 * 与 src/core/rewards.ts 的 rollRewardOptions 同一抽法（同一 RNG 入种、同一无放回加权循环），
 * 只把权重换成入参表；用于 C 组且供单测核对「基线权重下与正式函数逐项相同」。
 */
export function rollRewardOptionsWithWeights(seed: number, roomIndex: number, reroll: number, count: number, weightOf: (id: string) => number): string[] {
  const rng = mulberry32(hashSeed(seed, 'reward', roomIndex, reroll))
  const pool = [...new Set(LEGACY_REWARD_POOL)]
  const weighted = pool.map(id => ({item: id, weight: weightOf(id)}))
  const out: string[] = []
  let guard = 0
  while (out.length < count && weighted.length > 0 && guard++ < 200) {
    let total = 0
    for (const w of weighted) total += w.weight
    let x = rng() * total
    let idx = 0
    for (let i = 0; i < weighted.length; i++) {
      x -= weighted[i].weight
      if (x <= 0) { idx = i; break }
      idx = i
    }
    out.push(weighted[idx].item)
    weighted.splice(idx, 1)
  }
  return out
}

/** 本脚本的随机三选一：A/B/D/E 直接调用正式 rollRewardOptions；C 用同算法 + 试验权重。 */
export function rollRewardOptionsTuned(seed: number, roomIndex: number, reroll: number, count: number, tuning: GroupTuning): string[] {
  if (!tuning.cEarlyWeights) return rollRewardOptions(seed, roomIndex, reroll, count, LEGACY_REWARD_POOL)
  const w = rewardRaritiesFor(tuning, roomIndex)
  return rollRewardOptionsWithWeights(seed, roomIndex, reroll, count, id => w[CHIP_DEFS[id]?.rarity ?? 'common'] ?? 1)
}

export interface EffectiveFixedDrop {
  exists: boolean
  chips: string[]
  removed: string[]
  added: string[]
  gun: GunId | null
  curio: string | null
  message: string
}

// 冻结 Day 2 A 组，避免后续正式掉落改动污染历史对照。
const FIXED_DROPS: typeof import('../src/engine/run').FIXED_DROPS = {
  0: {chips: ['hit', 'scatter', 'triple'], message: '固定掉落：命中触发 + 散射弹 + 三重（Tab 重组：三重→脉冲弹→命中→散射弹 / 脉冲弹→命中→三重→散射弹）'},
  1: {gun: 'spin', chips: ['track', 'blade', 'expire', 'loop', 'refire'], message: '固定掉落：旋星发射器（6槽·充能电池·大容量慢恢复）+ 追踪 / 旋转飞刃 / 消散 / 回流 / 再次开火'},
  2: {gun: 'dawn', chips: ['laser', 'widen', 'focus'], message: '固定掉落：破晓霰弹枪（5槽·弹匣）+ 贯穿激光 / 扩散 / 聚束'},
  3: {chips: ['split', 'blast'], message: '固定掉落：裂变 / 爆裂'},
  4: {gun: 'void', chips: ['amp', 'kill'], message: '固定掉落：虚空轨道炮（5槽·散热核心）+ 增幅 / 击杀触发（四平台 16 芯片集齐）'},
}

/** 把 fixedDropOverride / fixedDropCut 叠在Day 2 FIXED_DROPS 上，得到本组该房真正送出的内容。 */
export function effectiveFixedDrop(tuning: GroupTuning, idx: number): EffectiveFixedDrop {
  const base = FIXED_DROPS[idx]
  const ov = tuning.fixedDropOverride?.[idx]
  if (!base && !ov) return {exists: false, chips: [], removed: [], added: [], gun: null, curio: null, message: ''}
  const baseChips = base?.chips ?? []
  const cut = new Set(tuning.fixedDropCut?.[idx] ?? [])
  const chips = ov?.chips !== undefined ? [...ov.chips] : baseChips.filter(id => !cut.has(id))
  const gun = ov && ov.gun !== undefined ? ov.gun : (base?.gun ?? null)
  const curio = ov && ov.curio !== undefined ? ov.curio : (base?.curio ?? null)
  return {
    exists: true,
    chips,
    removed: baseChips.filter(id => !chips.includes(id)),
    added: chips.filter(id => !baseChips.includes(id)),
    gun,
    curio,
    message: ov?.message ?? base?.message ?? '',
  }
}

/**
 * 与正式 applyFixedDrops 等价（逐行同逻辑），唯一差别：可按 tuning 去掉指定芯片。
 * 默认 tuning 使用 Day 2 赠送表。
 */
export function applyFixedDropsTuned(run: RunState, tuning: GroupTuning): string[] {
  const idx = run.roomIndex
  const drop = effectiveFixedDrop(tuning, idx)
  const msgs: string[] = []
  if (!drop.exists || run.fixedApplied.includes(idx)) return msgs
  run.fixedApplied.push(idx)
  for (const id of drop.chips) {
    if (run.bag.length < BAG_CAPACITY) run.bag.push(makeChip(id))
  }
  if (drop.gun && !run.forge.ownedGuns.includes(drop.gun)) run.forge.ownedGuns.push(drop.gun)
  if (drop.curio && !run.curios.includes(drop.curio)) run.curios.push(drop.curio)
  msgs.push(drop.message)
  run.notices.push(...msgs)
  return msgs
}

/** 按房统计的固定赠品（用于报告与 B/G 的核对）。added = 相对 A 新拿到该房的芯片（例如 G 的回流移房）。 */
export function fixedDropSchedule(tuning: GroupTuning): {room: number; chips: string[]; removed: string[]; added: string[]; gun: GunId | null; curio: string | null}[] {
  const rows: {room: number; chips: string[]; removed: string[]; added: string[]; gun: GunId | null; curio: string | null}[] = []
  for (let i = 0; i < 5; i++) {
    const d = effectiveFixedDrop(tuning, i)
    rows.push({room: i + 1, chips: d.chips, removed: d.removed, added: d.added, gun: d.gun, curio: d.curio})
  }
  return rows
}

// ─────────────────────────────────────────────────────────────
// 1. 走位 / 开火 bot（与 scripts/bot-run.ts 同一套走位、瞄准、闪避；补上弹匣/散热的 R 键策略）
// ─────────────────────────────────────────────────────────────
export function pickTarget(sim: CombatSim): {x: number; y: number} | null {
  const p = sim.player
  if (sim.boss() && sim.shieldActive) {
    let best: {x: number; y: number; d: number} | null = null
    for (const t of sim.targets) if (!t.dead && t.kind === 'node') { const d = Math.hypot(t.x - p.x, t.y - p.y); if (!best || d < best.d) best = {x: t.x, y: t.y, d} }
    if (best) return best
  }
  let best: {x: number; y: number; d: number} | null = null
  for (const e of sim.enemies) if (!e.dead) { const d = Math.hypot(e.x - p.x, e.y - p.y); if (!best || d < best.d) best = {x: e.x, y: e.y, d} }
  if (best) return best
  for (const t of sim.targets) if (!t.dead && t.hp > 0 && t.kind === 'node') { const d = Math.hypot(t.x - p.x, t.y - p.y); if (!best || d < best.d) best = {x: t.x, y: t.y, d} }
  return best
}

/** 出招输入：有目标且资源/状态允许即按住开火；弹匣不足时按 R（自动换弹），散热不足/过热时按 R 排热。 */
export function botInput(sim: CombatSim): InputFrame {
  const p = sim.player
  const tgt = pickTarget(sim)
  const aimAngle = tgt ? Math.atan2(tgt.y - p.y, tgt.x - p.x) : 0
  let mx = 0, my = 0
  for (const b of sim.enemyBullets) {
    if (b.dead) continue
    const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy)
    if (d < 110) { const w = (110 - d) / 110; mx += (dx / (d || 1)) * w * 2.2; my += (dy / (d || 1)) * w * 2.2 }
  }
  for (const e of sim.enemies) {
    if (e.dead || e.def.flying) continue
    const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy)
    if (d < 150) { const w = (150 - d) / 150; mx += (dx / (d || 1)) * w * 1.8; my += (dy / (d || 1)) * w * 1.8 }
  }
  const boss = sim.boss()
  if (boss) {
    const dx = p.x - boss.x, dy = p.y - boss.y, d = Math.hypot(dx, dy) || 1
    mx += (-dy / d) * 0.9 + (dx / d) * (d < 190 ? 0.7 : 0)
    my += (dx / d) * 0.9 + (dy / d) * (d < 190 ? 0.7 : 0)
  }
  for (const w of sim.warnings) {
    const dx = p.x - w.x, dy = p.y - w.y, d = Math.hypot(dx, dy)
    if (d < w.radius + 26) { mx += (dx / (d || 1)) * 2.4; my += (dy / (d || 1)) * 2.4 }
  }
  if (!mx && !my && tgt) {
    const dx = tgt.x - p.x, dy = tgt.y - p.y, d = Math.hypot(dx, dy) || 1
    mx = -dy / d * 0.5; my = dx / d * 0.5
  }
  const ml = Math.hypot(mx, my); if (ml > 0) { mx /= ml; my /= ml }
  if (tgt) {
    const dx = tgt.x - p.x, dy = tgt.y - p.y, dist = Math.hypot(dx, dy) || 1
    const hasLos = (ox: number, oy: number) => {
      const tx = tgt.x - ox, ty = tgt.y - oy
      for (let i = 1; i < 10; i++) if (!sim.room.canShoot(ox + tx * i / 10, oy + ty * i / 10)) return false
      return true
    }
    if (!hasLos(p.x, p.y)) {
      const ux = dx / dist, uy = dy / dist
      const lx = -uy, ly = ux, rx = uy, ry = -ux
      const candidates: [number, number][] = [
        [lx, ly],
        [rx, ry],
        [(ux + lx) * 0.7071, (uy + ly) * 0.7071],
        [(ux + rx) * 0.7071, (uy + ry) * 0.7071],
        [ux, uy],
      ]
      let chosen: [number, number] | null = null
      for (const [vx, vy] of candidates) {
        if (!sim.room.canWalk(p.x + vx * 28, p.y + vy * 28)) continue
        if (!chosen) chosen = [vx, vy]
        if (hasLos(p.x + vx * 48, p.y + vy * 48)) { chosen = [vx, vy]; break }
      }
      if (chosen) { mx = chosen[0]; my = chosen[1] }
      else { mx = ux; my = uy }
    }
  }
  const cost = sim.castCost()
  let fireHeld: boolean
  if (sim.powerId === 'battery') fireHeld = p.energy + 1e-9 >= cost
  else if (sim.powerId === 'magazine') fireHeld = !p.reloading
  else fireHeld = !p.overheated && p.energy + 1e-9 >= cost
  let vent = false
  if (sim.powerId === 'magazine') vent = !p.reloading && p.energy + 1e-9 < cost
  else if (sim.powerId === 'heat') vent = p.ventCdMs <= 0 && (p.overheated || p.energy + 1e-9 < cost)
  return {moveX: mx, moveY: my, aimAngle, fireHeld, dash: false, vent}
}

function distPointSeg(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy
  if (len2 <= 1e-6) return Math.hypot(px - x1, py - y1)
  let t = ((px - x1) * dx + (py - y1) * dy) / len2
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t))
}

/** 与 src/engine/game.ts 的 stepHazards 同逻辑同次序（Game.tick 先 stepHazards 再 sim.update）。 */
export function stepRoomHazards(sim: CombatSim, room: WorldRoom, dt: number): void {
  if (!room.hazards?.length) return
  const out = stepWorld(room, dt, {
    playerPos: {x: sim.player.x, y: sim.player.y},
    targets: sim.targets,
    onHazardDamage: (pos, radius, amount) => {
      if (Math.hypot(sim.player.x - pos.x, sim.player.y - pos.y) <= radius + sim.player.radius * 0.5) sim.hurtPlayer(amount, pos.x, pos.y, 'hazard')
    },
  })
  const push = out.pushAt(sim.player.x, sim.player.y)
  if (push.x || push.y) {
    const nx = sim.player.x + push.x * dt / 1000
    const ny = sim.player.y + push.y * dt / 1000
    if (room.canWalk(nx, sim.player.y)) sim.player.x = nx
    if (room.canWalk(sim.player.x, ny)) sim.player.y = ny
  }
  for (const h of room.hazards) {
    if (h.kind !== 'laser' || !h.active || h.warning) continue
    const d = distPointSeg(sim.player.x, sim.player.y, h.x, h.y, h.x2 ?? h.x, h.y2 ?? h.y)
    if (d <= (h.width ?? 10) / 2 + sim.player.radius) sim.hurtPlayer(12, h.x, h.y, 'hazard')
  }
}

// ─────────────────────────────────────────────────────────────
// 2. 单房战斗：遥测账本（全部只在本进程的 sim 实例 / 本脚本变量里，不写正式模块）
// ─────────────────────────────────────────────────────────────
export interface RoomLedger {
  castCount: number; castSpend: number
  loopCount: number; loopSpend: number; loopDenied: number
  pickupCount: number; pickupAttempted: number; pickupActual: number; pickupOverflow: number
  pickupSpawned: number; pickupSpawnedValue: number
  entropyActual: number; entropyOverflow: number; entropyKills: number
  ventPresses: number; ventActual: number; ventOverflow: number
  regenPotential: number; naturalActual: number; naturalOverflow: number
  reloadRefill: number; reloadCount: number; reloadMs: number; overheatCount: number; overheatMs: number
  blockedMs: number; blockedEnergyMs: number; blockedReloadMs: number; blockedHeatMs: number
  minEnergy: number; energyZeroFrames: number
  enemyShoots: number; warningActions: number; hurtEvents: number
  frames: number; death: boolean; cleared: boolean; timeout: boolean
  wardenMoves: {tMs: number; move: string; color: string}[]; phase2AtMs: number | null; firstActionMs: number | null
  shieldBreakAtMs: number | null; bossFirstPhaseAtMs: number | null
}

function newLedger(startEnergy: number): RoomLedger {
  return {
    castCount: 0, castSpend: 0, loopCount: 0, loopSpend: 0, loopDenied: 0,
    pickupCount: 0, pickupAttempted: 0, pickupActual: 0, pickupOverflow: 0, pickupSpawned: 0, pickupSpawnedValue: 0,
    entropyActual: 0, entropyOverflow: 0, entropyKills: 0,
    ventPresses: 0, ventActual: 0, ventOverflow: 0,
    regenPotential: 0, naturalActual: 0, naturalOverflow: 0,
    reloadRefill: 0, reloadCount: 0, reloadMs: 0, overheatCount: 0, overheatMs: 0,
    blockedMs: 0, blockedEnergyMs: 0, blockedReloadMs: 0, blockedHeatMs: 0,
    minEnergy: startEnergy, energyZeroFrames: 0,
    enemyShoots: 0, warningActions: 0, hurtEvents: 0,
    frames: 0, death: false, cleared: false, timeout: false,
    wardenMoves: [], phase2AtMs: null, firstActionMs: null, shieldBreakAtMs: null, bossFirstPhaseAtMs: null,
  }
}

/** 在一场真 CombatSim 上装好只属于本脚本的遥测（实例级，绝不改原型/模块）。 */
function instrument(sim: CombatSim, led: RoomLedger, tuning: GroupTuning): void {
  const anySim = sim as any
  // D：普通敌人击杀掉落的能量拾取物 4 → 4×0.7；治疗拾取与其他不动。
  // 同时统计「掉落了多少」（掉落来自敌人 drops；清房瞬间停表 → 只统计实际捡到的）。
  const origSpawn = anySim.spawnPickup.bind(sim)
  anySim.spawnPickup = (x: number, y: number, type: 'energy' | 'heal' = 'energy', value = 4) => {
    const v = type === 'energy' ? value * tuning.pickupEnergyMul : value
    if (type === 'energy') { led.pickupSpawned++; led.pickupSpawnedValue += v }
    return origSpawn(x, y, type, v)
  }
  // E：仅 battery 平台自然回充 ×0.8（副本对象，不动 WEAPON_BY_ID 里的正式定义）。
  if (tuning.batteryRegenMul !== 1 && sim.powerId === 'battery') {
    sim.weapon = {...sim.weapon, regen: sim.weapon.regen * tuning.batteryRegenMul}
  }
  // 主射一次 = Graph.castCost 扣费（fireShot 返回 true 即已扣费）。
  const origFireShot = anySim.fireShot.bind(sim)
  anySim.fireShot = () => {
    const cost = sim.castCost()
    const ok = origFireShot()
    if (ok) { led.castCount++; led.castSpend += cost }
    return ok
  }
  // 回流每一轮按 n × loopCostMul 扣费；失败即「断供」（dry）。
  const origSpend = sim.spend.bind(sim)
  sim.spend = (round: number) => {
    const ok = origSpend(round)
    if (ok) { led.loopCount++; led.loopSpend += Math.max(1, Math.round(round * sim.power.loopCostMul)) } else led.loopDenied++
    return ok
  }
  // 逆熵电池：击杀直接 +8（被封顶截断的部分记溢出）。只在真正发生击杀时统计。
  const origDmg = sim.applyDamageToEnemy.bind(sim)
  sim.applyDamageToEnemy = (e, amount, source, pos) => {
    const before = sim.player.energy
    const killed = origDmg(e, amount, source, pos)
    if (killed && sim.curios.has('entropy')) {
      const gained = Math.max(0, sim.player.energy - before)
      led.entropyKills++; led.entropyActual += gained; led.entropyOverflow += Math.max(0, ENTROPY_KILL_ENERGY - gained)
    }
    return killed
  }
  // 能量拾取物：220ms 后吸附、接触才入账，封顶截断。updatePickups 内只有拾取会改 energy。
  const origPick = anySim.updatePickups.bind(sim)
  anySim.updatePickups = (dtMs: number) => {
    const e0 = sim.player.energy
    const ids = new Map<number, number>()
    for (const k of sim.pickups) if (!k.dead && k.type === 'energy') ids.set(k.id, k.value)
    origPick(dtMs)
    let attempted = 0
    let collected = 0
    for (const k of sim.pickups) if (k.dead && ids.has(k.id)) { attempted += ids.get(k.id)!; collected++ }
    const gained = Math.max(0, sim.player.energy - e0)
    led.pickupAttempted += attempted; led.pickupActual += gained; led.pickupOverflow += Math.max(0, attempted - gained); led.pickupCount += collected
  }
  // 散热核心 R：+45 冷却余量（可被上限截断）；弹匣 R 只开换弹，不计入回能。
  const origVent = anySim.handleVent.bind(sim)
  anySim.handleVent = () => {
    const before = sim.player.energy
    origVent()
    const gained = Math.max(0, sim.player.energy - before)
    led.ventPresses++
    if (gained > 0) { led.ventActual += gained; led.ventOverflow += Math.max(0, 45 - gained) }
  }
}

const WARDEN_MOVE: Record<string, string> = {
  '#c084fc': '折光棱镜阵(慢球)',
  '#f0abfc': '折光棱镜阵(快针)',
  '#e879f9': '落地星环',
}
const WARDEN_WARNING_BY_COLOR: Record<string, string> = {
  '#e879f9': '凝视激光',
  '#f0abfc': '缺口虚空圈',
  '#c084fc': '空间闪现',
}

function runRoomLoop(sim: CombatSim, room: WorldRoom, led: RoomLedger, tuning: GroupTuning): void {
  instrument(sim, led, tuning)
  const maxFrames = 60 * 240
  while (led.frames < maxFrames) {
    const p = sim.player
    const inp = botInput(sim)
    const wantFire = pickTarget(sim) != null && p.alive
    const cost = sim.castCost()
    // 阻塞归类（按供能机制优先）：弹匣换弹中 → 换弹阻塞；散热过热中 → 过热阻塞；其余资源不足 → 能量/余量不足。
    // 仅当「有目标想开火」才计（空等 = 想开火却因供能受限、没有其他有效操作的时间；bot 无冲刺/手动停火决策）。
    const blockedReload = wantFire && sim.powerId === 'magazine' && p.reloading
    const blockedHeat = wantFire && sim.powerId === 'heat' && p.overheated
    const blockedEnergy = wantFire && !blockedReload && !blockedHeat && p.energy + 1e-9 < cost
    if (blockedReload) { led.blockedReloadMs += FIXED_DT; led.blockedMs += FIXED_DT; led.reloadMs += FIXED_DT }
    else if (blockedHeat) { led.blockedHeatMs += FIXED_DT; led.blockedMs += FIXED_DT; led.overheatMs += FIXED_DT }
    else if (blockedEnergy) { led.blockedEnergyMs += FIXED_DT; led.blockedMs += FIXED_DT }

    const snap = {castSpend: led.castSpend, loopSpend: led.loopSpend, pickupActual: led.pickupActual, entropyActual: led.entropyActual, ventActual: led.ventActual}
    const e0 = p.energy
    const wasReloading = p.reloading, wasOverheated = p.overheated
    const shieldWas = sim.shieldActive
    stepRoomHazards(sim, room, FIXED_DT)
    sim.update(FIXED_DT, inp)
    led.frames++
    const e1 = sim.player.energy
    const dCast = led.castSpend - snap.castSpend, dLoop = led.loopSpend - snap.loopSpend
    const dPick = led.pickupActual - snap.pickupActual, dEnt = led.entropyActual - snap.entropyActual, dVent = led.ventActual - snap.ventActual
    // 能量守恒的残差项 = 本帧自然入账（电池回充 / 散热冷却 / 弹匣换弹补满）。
    const natural = (e1 - e0) + dCast + dLoop - dPick - dEnt - dVent
    if (sim.powerId === 'battery') { led.naturalActual += natural; led.regenPotential += sim.weapon.regen * FIXED_DT / 1000 }
    else if (sim.powerId === 'magazine') led.reloadRefill += natural
    else led.naturalActual += natural
    if (!wasReloading && p.reloading) led.reloadCount++
    if (!wasOverheated && p.overheated) led.overheatCount++
    const boss = sim.boss()
    if (boss) {
      if (led.phase2AtMs == null && boss.hp <= boss.maxHp * 0.5) led.phase2AtMs = sim.timeMs
      if (shieldWas && !sim.shieldActive && boss) led.shieldBreakAtMs = sim.timeMs
    }
    if (p.energy < led.minEnergy) led.minEnergy = p.energy
    if (p.energy <= 1e-9) led.energyZeroFrames++
    for (const fx of sim.drainFx()) {
      if (fx.kind === 'enemyShoot') {
        led.enemyShoots++
        if (boss) {
          if (led.firstActionMs == null) led.firstActionMs = sim.timeMs
          led.wardenMoves.push({tMs: Math.round(sim.timeMs), move: WARDEN_MOVE[fx.color ?? ''] ?? ('未知出招 ' + (fx.color ?? '?')), color: fx.color ?? ''})
        }
      } else if (fx.kind === 'warning') {
        led.warningActions++
        if (boss) {
          if (led.firstActionMs == null) led.firstActionMs = sim.timeMs
          led.wardenMoves.push({tMs: Math.round(sim.timeMs), move: WARDEN_WARNING_BY_COLOR[fx.color ?? ''] ?? '预警动作', color: fx.color ?? ''})
        }
      } else if (fx.kind === 'hurt') led.hurtEvents++
    }
    if (!p.alive) { led.death = true; break }
    if (sim.isCleared()) { led.cleared = true; break }
  }
  if (!led.death && !led.cleared) led.timeout = true
  if (sim.powerId === 'battery') led.naturalOverflow = Math.max(0, led.regenPotential - led.naturalActual)
}

// ─────────────────────────────────────────────────────────────
// 3. 装配阶梯 / 整章流程
// ─────────────────────────────────────────────────────────────
export type Loadout = {gun: GunId; order: string[]}
export interface BuildStep extends Loadout {afterRooms: number}

export const CORE_BUILD = ['triple', 'pulse', 'hit', 'scatter'] as const
export const SPIN_LOOP_BUILD = ['track', 'pulse', 'hit', 'blade', 'expire', 'loop'] as const
export const BEAM_CHAIN_BUILD = ['pulse', 'hit', 'scatter', 'hit', 'laser'] as const

/** A–E 共用的参照策略：房 1 清房后（拿到首组）→ 星火 4 槽 三重→脉冲弹→命中→散射弹，此后不再换装。 */
export const MAIN_STEPS: BuildStep[] = [{afterRooms: 1, gun: 'spark', order: [...CORE_BUILD]}]

/** G 补充策略：房 1 清房后装首组；清完第 3 间进维修站用 3 碎片合成旋星，第 4 间起打六槽回流。 */
export const G_CRAFT_STEPS: BuildStep[] = [
  {afterRooms: 1, gun: 'spark', order: [...CORE_BUILD]},
  {afterRooms: 3, gun: 'spin', order: [...SPIN_LOOP_BUILD]},
]

const SLOT_COUNT: Record<string, number> = {spark: 4, spin: 6, dawn: 5, void: 5}
const CAPACITY: Record<string, number> = {spark: 100, spin: 160, dawn: 12, void: 100}

/** 尝试把 run 的构筑改成 Loadout：芯片必须已拥有（槽+背包里找得到，数量按需求）；平台必须已拥有。 */
export function equipRunLoadout(run: RunState, step: Loadout): {ok: boolean; reason?: string; switched?: boolean} {
  if (!run.forge.ownedGuns.includes(step.gun)) return {ok: false, reason: `平台 ${step.gun} 尚未拥有`}
  const pool: Chip[] = [...run.slots.filter(Boolean) as Chip[], ...run.bag]
  const picked: Chip[] = []
  for (const id of step.order) {
    const i = pool.findIndex(c => c.id === id)
    if (i < 0) return {ok: false, reason: `缺少芯片 ${id}`}
    picked.push(pool.splice(i, 1)[0])
  }
  // 目标平台的编译校验（与正式 validateCommitLoadout 同一真编译器）：必须有攻击根、且不超过满容量。
  const slots = [...picked, ...new Array(Math.max(0, SLOT_COUNT[step.gun] - picked.length)).fill(null)] as Slots
  const graph = compileFor(slots, step.gun)
  if (graph.roots.length === 0) return {ok: false, reason: '目标构筑没有有效攻击根'}
  if (graph.castCost > CAPACITY[step.gun]) return {ok: false, reason: `目标构筑 castCost ${graph.castCost} 超过容量 ${CAPACITY[step.gun]}`}
  const switched = step.gun !== run.forge.gunId
  run.forge.gunId = step.gun
  run.slots = slots
  run.bag = pool
  return {ok: true, switched}
}

// 编译器只在构造时用到；为了不引入对内部实现的额外假设，直接用生产 compileLoadout。
import {compileLoadout} from '../src/core/chips'
function compileFor(slots: Slots, gun: GunId) {
  const pid: PowerId | undefined = undefined
  return compileLoadout(slots, gun, pid)
}

export interface WardenInfo {
  firstActionMs: number | null
  phase2AtMs: number | null
  shieldBreakAtMs: number | null
  moves: {tMs: number; move: string; color: string}[]
  moveCounts: Record<string, number>
}

export interface RoomRecord {
  room: number; roomIndex: number; templateId: string; isBoss: boolean
  gun: GunId; powerId: PowerId; maxEnergy: number; castCost: number
  loadout: string[]; loadoutText: string
  status: 'cleared' | 'dead' | 'timeout'
  seconds: number; frames: number
  hpStart: number; hpEnd: number
  kills: number; casts: number; shots: number; loops: number; loopDenied: number; overloads: number
  damageDealt: number; damageTaken: number; hurtEvents: number
  enemyShoots: number; warningActions: number; enemyActions: number
  energyStart: number; energyEnd: number; minEnergy: number; energyZeroFrames: number
  blockedMs: number; blockedEnergyMs: number; blockedReloadMs: number; blockedHeatMs: number
  ledger: Omit<RoomLedger, 'frames' | 'death' | 'cleared' | 'timeout' | 'wardenMoves'>
  warden: WardenInfo | null
  gains: {
    fixedChips: string[]; fixedRemoved: string[]; fixedGun: GunId | null; fixedCurio: string | null
    ownerGunAfter: GunId | null
    fragmentsFromClear: number
    craft: {gun: GunId; cost: number; fragmentsBefore: number; fragmentsAfter: number} | null
    doorChosen: string | null; doorKinds: string[]
    rewardOptions: string[] | null; rewardPicked: string | null
    fragmentsAfter: number; curiosAfter: string[]; ownedGunsAfter: GunId[]
    heldAfter: number; distinctAfter: number
  }
  planApplied: {gun: GunId; order: string[]} | null
  planSkipped: string | null
  switchedPlatform: boolean
  switchRefill: boolean
  nextLoadout: {gun: GunId; order: (string | null)[]} | null
}

export interface ChapterSummary {
  tuning: TuningId; strategy: string
  roomsCleared: number; status: 'victory' | 'dead' | 'timeout'
  totalSeconds: number; totalBlockedSeconds: number; blockedShare: number
  totalBlockedEnergySec: number; totalBlockedReloadSec: number; totalBlockedHeatSec: number
  totalFrames: number
  totalCasts: number; totalShots: number; totalLoops: number; totalLoopDenied: number; totalOverloads: number
  totalCastSpend: number; totalLoopSpend: number
  totalRegenPotential: number; totalRegenActual: number; totalRegenOverflow: number
  totalPickupAttempted: number; totalPickupActual: number; totalPickupOverflow: number; totalPickupCount: number
  totalPickupSpawned: number; totalPickupSpawnedValue: number
  totalEntropyActual: number; totalEntropyOverflow: number; totalEntropyKills: number
  totalVentActual: number; totalVentOverflow: number; totalVentPresses: number
  totalReloadRefill: number; totalReloads: number; totalReloadMs: number; totalOverheats: number; totalOverheatMs: number
  totalDamageDealt: number; totalDamageTaken: number; totalKills: number; totalEnemyActions: number; totalHurtEvents: number
  endHp: number; endEnergy: number
  startEnergy: number; crossRoomRounding: number; switchRefillTotal: number
  formationRoom: number | null; formationText: string
  warden: WardenInfo | null
  ledgerCheck: {ok: boolean; residual: number}
}

export interface ChapterResult {summary: ChapterSummary; rooms: RoomRecord[]}

function round2(x: number): number { return Math.round(x * 100) / 100 }
function round1(x: number): number { return Math.round(x * 10) / 10 }

function buildWardenInfo(led: RoomLedger): WardenInfo {
  const moveCounts: Record<string, number> = {}
  for (const m of led.wardenMoves) moveCounts[m.move] = (moveCounts[m.move] ?? 0) + 1
  return {firstActionMs: led.firstActionMs, phase2AtMs: led.phase2AtMs, shieldBreakAtMs: led.shieldBreakAtMs, moves: led.wardenMoves.map(m => ({...m})), moveCounts}
}

export interface PlayConfig {
  tuning: GroupTuning
  steps: BuildStep[]
  injected?: Loadout
  /** 门路策略：'chip-first' = 有芯片门就走芯片门（三选一），否则走第一扇门；'craft-spin' = 旋星未拥有且付得起时走维修站合成旋星。 */
  doorPolicy?: 'chip-first' | 'craft-spin'
  /** 选奖：三选一取第一项，不刷新。 */
  rewardPolicy?: 'first'
  takeRewards?: boolean
  /** 补充探针用：开局即持有这些奇物（假设已获得；A–E 主对照不传）。 */
  grantCurios?: string[]
}

/** 整章 12 房：从 createRun(seed,1) 起，清房→固定赠品→（门）→三选一→装配→下一房。 */
export function playChapter(seed: number, cfg: PlayConfig): ChapterResult {
  const tuning = cfg.tuning
  const run: RunState = createRun(seed, 1)
  if (cfg.grantCurios?.length) run.curios = [...new Set([...run.curios, ...cfg.grantCurios])]
  const strategyName = cfg.injected ? '沙盘·固定构筑' : cfg.doorPolicy === 'craft-spin' ? 'G·维修站合成回流' : '参照S·星火三重散射'
  if (cfg.injected) {
    if (!run.forge.ownedGuns.includes(cfg.injected.gun)) run.forge.ownedGuns = [...run.forge.ownedGuns, cfg.injected.gun]
    run.forge.gunId = cfg.injected.gun
    run.slots = [...cfg.injected.order.map(id => makeChip(id)), ...new Array(Math.max(0, SLOT_COUNT[cfg.injected.gun] - cfg.injected.order.length)).fill(null)] as Slots
    run.bag = []
    run.energy = CAPACITY[cfg.injected.gun]; run.maxEnergy = CAPACITY[cfg.injected.gun]
  }
  const rooms: RoomRecord[] = []
  let formationRoom: number | null = null
  let dead = false
  for (let index = 0; index < CH1_ROOMS; index++) {
    if (dead) break
    run.roomIndex = index
    const room = createRoom(seed, 1, index) as WorldRoom
    const hpStart = run.hp
    const sim = new CombatSim({
      room, roomId: room.roomId, mode: 'battle', weaponId: run.forge.gunId, slots: run.slots, curios: run.curios,
      // D2 历史单波对照口径；2026-12-21 23:10 正式游戏已恢复多波（见 src/engine/waves.ts），本脚本不用于当前节奏。
      // Day3 起正式生命曲线已改（房间插值/每波+10%/Boss 独立）；A–E/G 历史对照统一用冻结的 Day2 旧基线曲线。
      hpTuning: LEGACY_ENEMY_HP_TUNING,
      seed: hashSeed(seed, 'room', index), waveTotal: 1,
      player: {x: room.spawn.x, y: room.spawn.y, hp: run.hp, maxHp: run.maxHp, energy: run.energy, maxEnergy: run.maxEnergy, lastWalkX: room.spawn.x, lastWalkY: room.spawn.y},
    })
    // 固定 Day 2 星火回能基线，避免正式升级数值改变历史对照。
    if (sim.weapon.id === "spark") sim.weapon = {...sim.weapon, regen: 16}
    const energyStart = sim.player.energy
    const led = newLedger(energyStart)
    runRoomLoop(sim, room, led, tuning)
    const sec = led.frames * FIXED_DT / 1000
    if (formationRoom == null && !cfg.injected) {
      // 「参照成型」自动判定：首次以 三重→脉冲弹→命中→散射弹 出战（不代替玩家认可）
      const ids = sim.slots.filter(Boolean).map(c => c!.id)
      const g = compileFor(sim.slots, sim.weapon.id)
      if (sim.weapon.id === 'spark' && ids.join() === CORE_BUILD.join() && g.castCost === 24) formationRoom = index + 1
    }
    if (formationRoom == null && cfg.injected && cfg.injected.order.join() === CORE_BUILD.join()) formationRoom = index + 1
    const loadoutIds = sim.slots.filter(Boolean).map(c => c!.id)
    const warden = index === CH1_ROOMS - 1 ? buildWardenInfo(led) : null
    const rec: RoomRecord = {
      room: index + 1, roomIndex: index, templateId: room.templateId, isBoss: !!room.isBossRoom,
      gun: sim.weapon.id as GunId, powerId: sim.powerId, maxEnergy: sim.player.maxEnergy, castCost: sim.castCost(),
      loadout: loadoutIds, loadoutText: sim.slots.filter(Boolean).map(c => c!.name).join(' → ') || '（空）',
      status: led.cleared ? 'cleared' : led.death ? 'dead' : 'timeout',
      seconds: round2(sec), frames: led.frames, hpStart, hpEnd: Math.round(sim.player.hp),
      kills: sim.counters.kills, casts: led.castCount, shots: sim.counters.shots, loops: led.loopCount, loopDenied: led.loopDenied, overloads: sim.counters.overloads,
      damageDealt: round2(sim.counters.damageDealt), damageTaken: round2(sim.counters.damageTaken), hurtEvents: led.hurtEvents,
      enemyShoots: led.enemyShoots, warningActions: led.warningActions, enemyActions: led.enemyShoots + led.warningActions,
      energyStart: round2(energyStart), energyEnd: round2(sim.player.energy), minEnergy: round2(led.minEnergy), energyZeroFrames: led.energyZeroFrames,
      blockedMs: Math.round(led.blockedMs), blockedEnergyMs: Math.round(led.blockedEnergyMs), blockedReloadMs: Math.round(led.blockedReloadMs), blockedHeatMs: Math.round(led.blockedHeatMs),
      ledger: {
        castCount: led.castCount, castSpend: led.castSpend, loopCount: led.loopCount, loopSpend: led.loopSpend, loopDenied: led.loopDenied,
        pickupCount: led.pickupCount, pickupAttempted: round2(led.pickupAttempted), pickupActual: round2(led.pickupActual), pickupOverflow: round2(led.pickupOverflow),
        pickupSpawned: led.pickupSpawned, pickupSpawnedValue: round2(led.pickupSpawnedValue),
        entropyActual: round2(led.entropyActual), entropyOverflow: round2(led.entropyOverflow), entropyKills: led.entropyKills,
        ventPresses: led.ventPresses, ventActual: round2(led.ventActual), ventOverflow: round2(led.ventOverflow),
        regenPotential: round2(led.regenPotential), naturalActual: round2(led.naturalActual), naturalOverflow: round2(led.naturalOverflow),
        reloadRefill: round2(led.reloadRefill), reloadCount: led.reloadCount, reloadMs: round2(led.reloadMs), overheatCount: led.overheatCount, overheatMs: round2(led.overheatMs),
        blockedMs: Math.round(led.blockedMs), blockedEnergyMs: Math.round(led.blockedEnergyMs), blockedReloadMs: Math.round(led.blockedReloadMs), blockedHeatMs: Math.round(led.blockedHeatMs),
        minEnergy: round2(led.minEnergy), energyZeroFrames: led.energyZeroFrames,
        enemyShoots: led.enemyShoots, warningActions: led.warningActions, hurtEvents: led.hurtEvents,
        phase2AtMs: led.phase2AtMs, firstActionMs: led.firstActionMs, shieldBreakAtMs: led.shieldBreakAtMs, bossFirstPhaseAtMs: led.bossFirstPhaseAtMs,
      },
      warden,
      gains: {
        fixedChips: [], fixedRemoved: [], fixedGun: null, fixedCurio: null, ownerGunAfter: null, fragmentsFromClear: 0, craft: null,
        doorChosen: null, doorKinds: room.doorOptions.map(d => d.kind), rewardOptions: null, rewardPicked: null,
        fragmentsAfter: run.fragments, curiosAfter: [...run.curios], ownedGunsAfter: [...run.forge.ownedGuns], heldAfter: 0, distinctAfter: 0,
      },
      planApplied: null, planSkipped: null, switchedPlatform: false, switchRefill: false, nextLoadout: null,
    }
    rooms.push(rec)

    if (!led.cleared) { dead = true; sim.dispose(); break }

    // —— 以下是真实 Game.onRoomCleared 的等价流程 ——
    finishRoom(room)
    run.hp = Math.max(1, Math.round(sim.player.hp))
    run.energy = Math.round(sim.player.energy)
    run.kills += sim.counters.kills
    run.elapsedMs += sim.counters.elapsedMs
    run.totalCasts += sim.counters.casts
    run.totalShots += sim.counters.shots
    run.totalOverloads += sim.counters.overloads
    run.totalLoops += sim.counters.loops
    run.roomsCleared += 1
    // G：前三间每间首次清房 +1 碎片（仅脚本试验；正式 run 仍无此收入）
    const clearFrag = tuning.clearFragmentRooms != null && index < tuning.clearFragmentRooms ? 1 : 0
    if (clearFrag > 0) run.fragments += clearFrag
    rec.gains.fragmentsFromClear = clearFrag
    const ownedBefore = [...run.forge.ownedGuns]
    // 固定赠品（先给）
    const fixedDrop = effectiveFixedDrop(tuning, index)
    rec.gains.fixedRemoved = fixedDrop.removed
    rec.gains.fixedChips = fixedDrop.chips
    rec.gains.fixedGun = fixedDrop.gun
    rec.gains.fixedCurio = fixedDrop.curio
    applyFixedDropsTuned(run, tuning)
    rec.gains.ownerGunAfter = run.forge.ownedGuns.find(g => !ownedBefore.includes(g)) ?? null
    if (room.isBossRoom) {
      // 首章 Boss 胜利 → 结束（三章推进不在本试验范围；只在首章内按 run.advanceChapter 语义不触发）
      rec.gains.fragmentsAfter = run.fragments; rec.gains.curiosAfter = [...run.curios]; rec.gains.ownedGunsAfter = [...run.forge.ownedGuns]
      rec.gains.heldAfter = run.slots.filter(Boolean).length + run.bag.length
      rec.gains.distinctAfter = new Set([...run.slots.filter(Boolean).map(c => c!.id), ...run.bag.map(c => c.id)]).size
      sim.dispose()
      break
    }
    // 门路：有芯片门就走芯片门，否则走第一扇门（第 11 房只有 boss 门）
    const doors = room.doorOptions
    const spinCost = tuning.spinCraftCost
    const wantSpinShop = cfg.doorPolicy === 'craft-spin' && spinCost != null && !run.forge.ownedGuns.includes('spin') && run.fragments >= spinCost
    const door = (wantSpinShop ? doors.find(d => d.kind === 'shop') : undefined) ?? doors.find(d => d.kind === 'chip') ?? doors[0]
    rec.gains.doorChosen = door?.kind ?? null
    if (door && door.kind === 'chip') {
      const opts = rollRewardOptionsTuned(seed, run.roomIndex, run.rerollsThisRoom, 3, tuning)
      run.rewardOptions = opts
      rec.gains.rewardOptions = [...opts]
      const pick = opts[0] // 参照选奖：三选一第一项（不刷新）
      const res = takeReward(run, pick)
      if (res.ok) { rec.gains.rewardPicked = pick; run.rewardTaken = false; run.rewardOptions = null }
    } else if (door && door.kind === 'shop' && spinCost != null && !run.forge.ownedGuns.includes('spin') && run.fragments >= spinCost) {
      // G 的维修站首次合成：仅仿真。扣 3 碎片、解锁旋星；此后切换免费。
      const fragmentsBefore = run.fragments
      run.fragments -= spinCost
      run.forge.ownedGuns.push('spin')
      rec.gains.craft = {gun: 'spin', cost: spinCost, fragmentsBefore, fragmentsAfter: run.fragments}
    }
    // 装配阶梯（在固定赠品与奖励之后、进入下一房之前；等价于玩家在编辑器提交）
    const clearedCount = index + 1
    let planned: BuildStep | null = null
    for (const s of cfg.steps) if (s.afterRooms <= clearedCount) planned = s
    if (planned) {
      const eq = equipRunLoadout(run, planned)
      if (eq.ok) {
        rec.planApplied = {gun: planned.gun, order: [...planned.order]}
        if (eq.switched) rec.switchedPlatform = true
      } else {
        rec.planSkipped = eq.reason ?? '未满足'
      }
    }
    // 模拟「换平台回满」：编辑器提交不同平台 → sim.setWeapon 把新平台资源回满（同 Game.handleCommit）。
    // 注意：本步对 run 的 energy 写入只影响下一房起点，与正式 Game 的 run.energy=Math.round(sim.player.energy) 一致。
    if (rec.switchedPlatform) {
      run.energy = CAPACITY[run.forge.gunId]
      run.maxEnergy = CAPACITY[run.forge.gunId]
      rec.switchRefill = true
    }
    rec.gains.fragmentsAfter = run.fragments; rec.gains.curiosAfter = [...run.curios]; rec.gains.ownedGunsAfter = [...run.forge.ownedGuns]
    rec.gains.heldAfter = run.slots.filter(Boolean).length + run.bag.length
    rec.gains.distinctAfter = new Set([...run.slots.filter(Boolean).map(c => c!.id), ...run.bag.map(c => c.id)]).size
    rec.nextLoadout = {gun: run.forge.gunId, order: run.slots.map(c => c ? c.id : null)}
    sim.dispose()
  }

  const last = rooms[rooms.length - 1]
  const totalSeconds = rooms.reduce((a, r) => a + r.seconds, 0)
  const sum = (pick: (r: RoomRecord) => number) => rooms.reduce((a, r) => a + pick(r), 0)
  const totalBlocked = sum(r => r.blockedMs) / 1000
  // 账本球账：每房 期末 = 期初 + 自然 − 主射 − 回流 + 拾取 + 逆熵 + 排热 + 换弹补满
  let residual = 0
  for (const r of rooms) {
    const l = r.ledger
    const delta = r.energyEnd - r.energyStart
    const expect = l.naturalActual - l.castSpend - l.loopSpend + l.pickupActual + l.entropyActual + l.ventActual + l.reloadRefill
    residual += delta - expect
  }
  // 跨房：Game 在清房时把 sim.player.energy 四舍五入写回 run.energy（run.energy = Math.round(...)）。
  // 换平台回满的角色另记（切平台后的下一房起点 − 上一房期末）。
  let crossRoomRounding = 0
  let switchRefillTotal = 0
  for (let i = 1; i < rooms.length; i++) {
    const d = rooms[i].energyStart - rooms[i - 1].energyEnd
    if (rooms[i - 1].switchRefill) switchRefillTotal += d
    else crossRoomRounding += d
  }
  const victory = !!last && last.isBoss && last.status === 'cleared'
  const summary: ChapterSummary = {
    tuning: tuning.id, strategy: strategyName,
    roomsCleared: sum(r => r.status === 'cleared' ? 1 : 0), status: victory ? 'victory' : (dead ? 'dead' : 'timeout'),
    totalSeconds: round2(totalSeconds), totalBlockedSeconds: round2(totalBlocked), blockedShare: totalSeconds > 0 ? round2(totalBlocked / totalSeconds) : 0,
    totalBlockedEnergySec: round2(sum(r => r.blockedEnergyMs) / 1000), totalBlockedReloadSec: round2(sum(r => r.blockedReloadMs) / 1000), totalBlockedHeatSec: round2(sum(r => r.blockedHeatMs) / 1000),
    totalFrames: sum(r => r.frames),
    totalCasts: sum(r => r.casts), totalShots: sum(r => r.shots), totalLoops: sum(r => r.loops), totalLoopDenied: sum(r => r.loopDenied), totalOverloads: sum(r => r.overloads),
    totalCastSpend: sum(r => r.ledger.castSpend), totalLoopSpend: sum(r => r.ledger.loopSpend),
    totalRegenPotential: round2(sum(r => r.ledger.regenPotential)), totalRegenActual: round2(sum(r => r.ledger.naturalActual)), totalRegenOverflow: round2(sum(r => r.ledger.naturalOverflow)),
    totalPickupAttempted: round2(sum(r => r.ledger.pickupAttempted)), totalPickupActual: round2(sum(r => r.ledger.pickupActual)), totalPickupOverflow: round2(sum(r => r.ledger.pickupOverflow)), totalPickupCount: sum(r => r.ledger.pickupCount),
    totalPickupSpawned: sum(r => r.ledger.pickupSpawned), totalPickupSpawnedValue: round2(sum(r => r.ledger.pickupSpawnedValue)),
    totalEntropyActual: round2(sum(r => r.ledger.entropyActual)), totalEntropyOverflow: round2(sum(r => r.ledger.entropyOverflow)), totalEntropyKills: sum(r => r.ledger.entropyKills),
    totalVentActual: round2(sum(r => r.ledger.ventActual)), totalVentOverflow: round2(sum(r => r.ledger.ventOverflow)), totalVentPresses: sum(r => r.ledger.ventPresses),
    totalReloadRefill: round2(sum(r => r.ledger.reloadRefill)), totalReloads: sum(r => r.ledger.reloadCount), totalReloadMs: round2(sum(r => r.ledger.reloadMs)), totalOverheats: sum(r => r.ledger.overheatCount), totalOverheatMs: round2(sum(r => r.ledger.overheatMs)),
    totalDamageDealt: round2(sum(r => r.damageDealt)), totalDamageTaken: round2(sum(r => r.damageTaken)), totalKills: sum(r => r.kills), totalEnemyActions: sum(r => r.enemyActions), totalHurtEvents: sum(r => r.hurtEvents),
    endHp: last?.hpEnd ?? 0, endEnergy: last?.energyEnd ?? 0,
    startEnergy: rooms[0]?.energyStart ?? 0,
    crossRoomRounding: round2(crossRoomRounding), switchRefillTotal: round2(switchRefillTotal),
    formationRoom, formationText: formationRoom ? '三重→脉冲弹→命中→散射弹（星火·4 槽）' : '未成型',
    warden: rooms.find(r => r.warden)?.warden ?? null,
    ledgerCheck: {ok: Math.abs(residual) <= 0.05, residual: round2(residual)},
  }
  return {summary, rooms}
}

// ─────────────────────────────────────────────────────────────
// 4. 经济审计：固定赠送 / 门 / 碎片 / 合成 / 回能来源（不改游戏，只是把现状量清）
// ─────────────────────────────────────────────────────────────
export interface EconomyAudit {
  fixed: {room: number; chips: {id: string; name: string}[]; gun: GunId | null; curio: string | null}[]
  fixedFirstGrant: string
  startingChip: string[]
  doorKinds: {room: number; kinds: string[]}[]
  fragmentDoors: number[]
  relicDoors: number[]
  shopDoors: number[]
  fragmentSources: {code: string; detail: string}[]
  fragmentRoute: {
    chipFirstFragments: number
    ifTakeEveryFragmentDoor: number
    shopRooms: number[]
    shopItemCosts: {id: string; name: string; cost: number}[]
    spinForgeAtRoom3: {ownedWithoutSpending: boolean; ok: boolean; fragmentsSpent: 0; ownedAfter: string[]}
    platformSourceByFixed: {gun: GunId; name: string; firstOwnedAfterRoom: number}[]
    conclusion: string
  }
  energySources: {id: string; name: string; detail: string; applicableInMainRun: boolean}[]
  mainRunAccounting: {regen: number; pickup: number; entropy: number; vent: number; reloadRefill: number; castSpend: number; loopSpend: number; pickupOverflow: number; regenOverflow: number}
  curios: {id: string; name: string; desc: string}[]
  entropyHypothetical: {kills: number; theoretical: number}
}

export function auditEconomy(seed: number, groupA: ChapterResult): EconomyAudit {
  const runProbe = createRun(seed, 1)
  const doors: {room: number; kinds: string[]}[] = []
  for (let i = 0; i < CH1_ROOMS; i++) doors.push({room: i + 1, kinds: createRoom(seed, 1, i).doorOptions.map(d => d.kind)})
  const fixed: EconomyAudit['fixed'] = []
  for (let i = 0; i < 5; i++) {
    const d = FIXED_DROPS[i]
    fixed.push({room: i + 1, chips: (d.chips ?? []).map(id => ({id, name: CHIP_DEFS[id].name})), gun: d.gun ?? null, curio: d.curio ?? null})
  }
  // 碎片路线：若每扇碎片门都走 → 每扇 +2；芯片优先路线（A 的路线）→ 0
  const fragmentRooms = doors.filter(d => d.kinds.includes('fragment')).map(d => d.room)
  const relicRooms = doors.filter(d => d.kinds.includes('relic')).map(d => d.room)
  const shopRooms = doors.filter(d => d.kinds.includes('shop')).map(d => d.room)
  // 用真实函数验证「房 2 清房拿到旋星后，到维修站切换不花碎片」
  const r2 = createRun(seed, 1)
  r2.roomIndex = 1
  applyFixedDropsTuned(r2, GROUPS.A)
  const ownedAfterRoom2 = [...r2.forge.ownedGuns]
  const fragBefore = r2.fragments
  let forgeOk = false; let forgeMsg = ''
  try {
    // 用真实 run.ts 的 forgeRun（动态 import 避免顶层名字冲突）
    const res = forgeRunProbe(r2, 'spin')
    forgeOk = res.ok; forgeMsg = res.message
  } catch (e) { forgeMsg = e instanceof Error ? e.message : String(e) }
  const platformSource = [] as EconomyAudit['fragmentRoute']['platformSourceByFixed']
  {
    const r = createRun(seed, 1)
    const firstOwned: Partial<Record<GunId, number>> = {spark: 0}
    for (let i = 0; i < 5; i++) {
      r.roomIndex = i
      applyFixedDropsTuned(r, GROUPS.A)
      for (const g of r.forge.ownedGuns) if (firstOwned[g] === undefined) firstOwned[g] = i + 1
    }
    for (const g of ['spark', 'spin', 'dawn', 'void'] as GunId[]) platformSource.push({gun: g, name: WEAPON_BY_ID[g].name, firstOwnedAfterRoom: firstOwned[g] ?? -1})
  }
  const s = groupA.summary
  return {
    fixed,
    fixedFirstGrant: '初始 星火速射炮（4 槽·电池 100·16/s）＋ 预装脉冲弹（可拆）',
    startingChip: runProbe.slots.filter(Boolean).map(c => c!.id),
    doorKinds: doors,
    fragmentDoors: fragmentRooms,
    relicDoors: relicRooms,
    shopDoors: shopRooms,
    fragmentSources: [
      {code: 'game.enterDoor: fragment', detail: '碎片门：+2 碎片（无其他消耗）'},
      {code: 'game.enterDoor: relic', detail: '奇物门：先拿未拥有奇物；奇物全部拥有后再给 +1 碎片（首章共 2 件奇物，正常首章一般不会溢出）'},
      {code: 'createRun', detail: '初始碎片 0'},
    ],
    fragmentRoute: {
      chipFirstFragments: 0,
      ifTakeEveryFragmentDoor: fragmentRooms.length * 2,
      shopRooms,
      shopItemCosts: [
        {id: 'heal', name: '应急修复（+30 HP）', cost: 2},
        {id: 'chip', name: '随机芯片（直接入背包）', cost: 3},
        {id: 'refill', name: '供能补给（回满并解除过热）', cost: 2},
      ],
      spinForgeAtRoom3: {ownedWithoutSpending: ownedAfterRoom2.includes('spin'), ok: forgeOk, fragmentsSpent: 0, ownedAfter: [...r2.forge.ownedGuns]},
      platformSourceByFixed: platformSource,
      conclusion: '固定赠品已依次送齐 旋星(房2清房)、破晓(房3清房)、虚空(房5清房)；维修站/编辑器的 forgeWeapon 只接受已拥有平台且不扣碎片，配方标价 0。因此“消耗碎片合成新平台”在本基线没有可发生路径（旋星在进房3维修站之前已由固定赠品拥有，两处维修站房 3/7 都无需碎片即可切换）。芯片优先路线全程 0 碎片。若要满足 D2 计划的碎片合成题意，需另立改动，不应混入本对照。',
    },
    energySources: [
      {id: 'battery-regen', name: '电池自然回充', detail: 'battery 平台每秒回充：星火 16/s（100 上限）、旋星 8/s（160 上限）；开火中同样回充（不是“停火才回”）；无冷却延迟', applicableInMainRun: true},
      {id: 'kill-pickup', name: '击杀能量拾取物', detail: '每个普通敌人（drops=1）死亡时掉 1 个 +4 能量；约 220ms 后吸附，接触才入账，上限截断；首领 drops=0', applicableInMainRun: true},
      {id: 'entropy', name: '逆熵电池（奇物）', detail: '每击杀 +8 能量（先加后截断）；需要走奇物门并拿到；A 路线（芯片优先）不经过奇物门 → 本局 0 入账', applicableInMainRun: false},
      {id: 'switch-refill', name: '切平台回满', detail: '编辑器提交/维修站切换到不同平台 → setWeapon 把目标平台资源回满并清空换弹/过热（如星火余 X 切旋星=160）；同平台改造不触发', applicableInMainRun: false},
      {id: 'shop-refill', name: '维修站供能补给', detail: '花 2 碎片把当前平台资源回满并解除过热；A 路线不进维修站、无碎片', applicableInMainRun: false},
      {id: 'reload-refill', name: '弹匣换弹补满', detail: '破晓：打空自动换弹或 R 提前换弹，装填 1.4s 完成瞬间整匣回满（12 发）；弹匣平台没有自然回充', applicableInMainRun: false},
      {id: 'heat-vent', name: '散热排热 R', detail: '虚空：R 主动排热 +45 冷却余量（800ms 冷却时间），停火冷却延迟 350ms 后自然 +12/s；过热后必须冷却到 max(40, 本枪消耗) 才解除', applicableInMainRun: false},
      {id: 'trial', name: '试射场独立资源', detail: '试射/练习用独立满资源副本，不写入 run 的能量（不计入实战回能来源）', applicableInMainRun: false},
    ],
    mainRunAccounting: {regen: s.totalRegenActual, pickup: s.totalPickupActual, entropy: s.totalEntropyActual, vent: s.totalVentActual, reloadRefill: s.totalReloadRefill, castSpend: s.totalCastSpend, loopSpend: s.totalLoopSpend, pickupOverflow: s.totalPickupOverflow, regenOverflow: s.totalRegenOverflow},
    curios: CURIOS.map(c => ({id: c.id, name: c.name, desc: c.desc})),
    entropyHypothetical: {kills: s.totalKills, theoretical: s.totalKills * ENTROPY_KILL_ENERGY},
  }
}

// 单独包一层，避免与 run.ts 的 forgeRun 名字/循环依赖的顾虑（这里动态取真实函数）
import {forgeRun as realForgeRun} from '../src/engine/run'
function forgeRunProbe(run: RunState, gun: GunId) { return realForgeRun(run, gun) }

// ─────────────────────────────────────────────────────────────
// 5. 平台对照（沙盘：同种子同房间、开局即假设拥有平台与芯片，全程固定构筑；只用于对照平台供能与同构筑强度）
// ─────────────────────────────────────────────────────────────
export interface PlatformCase {id: string; label: string; gun: GunId; order: string[]; group: 'same-build' | 'adapted' | 'extra'}
export const PLATFORM_CASES: PlatformCase[] = [
  {id: 'spark-core', label: '星火 · 三重→脉冲→命中→散射（同构筑）', gun: 'spark', order: [...CORE_BUILD], group: 'same-build'},
  {id: 'spin-core', label: '旋星 · 同构筑 三重→脉冲→命中→散射（6 槽用 4）', gun: 'spin', order: [...CORE_BUILD], group: 'same-build'},
  {id: 'dawn-core', label: '破晓 · 同构筑 三重→脉冲→命中→散射（弹匣）', gun: 'dawn', order: [...CORE_BUILD], group: 'same-build'},
  {id: 'void-core', label: '虚空 · 同构筑 三重→脉冲→命中→散射（散热）', gun: 'void', order: [...CORE_BUILD], group: 'same-build'},
  {id: 'spin-loop', label: '旋星 · 6 槽回流 追踪→脉冲→命中→飞刃→消散→回流', gun: 'spin', order: [...SPIN_LOOP_BUILD], group: 'adapted'},
  {id: 'spin-track-triple', label: '旋星 · 6 槽 追踪→三重→脉冲→命中→散射', gun: 'spin', order: ['track', 'triple', 'pulse', 'hit', 'scatter'], group: 'extra'},
  {id: 'dawn-beams', label: '破晓 · 脉冲→命中→散射→命中→激光', gun: 'dawn', order: [...BEAM_CHAIN_BUILD], group: 'adapted'},
  {id: 'dawn-triple-laser', label: '破晓 · 三重→脉冲→命中→激光', gun: 'dawn', order: ['triple', 'pulse', 'hit', 'laser'], group: 'extra'},
  {id: 'void-laser', label: '虚空 · 贯穿激光（单槽，最适配候选）', gun: 'void', order: ['laser'], group: 'adapted'},
  {id: 'void-beam-chain', label: '虚空 · 脉冲→命中→散射→命中→激光', gun: 'void', order: [...BEAM_CHAIN_BUILD], group: 'extra'},
  {id: 'void-triple-laser', label: '虚空 · 三重→激光', gun: 'void', order: ['triple', 'laser'], group: 'extra'},
]

/** 自然进度换装（在 A 的门路/奖励上，从平台拿到手后的下一房起切过去并保持；用真实固定赠品/所有权）。 */
export interface LadderCase {id: string; label: string; steps: BuildStep[]}
export const LADDER_CASES: LadderCase[] = [
  {id: 'spark-core', label: '星火 · 参照策略（首组→三重散射）', steps: MAIN_STEPS},
  {id: 'spin-core', label: '旋星 · 同构筑（房2清后切旋星·三重散射）', steps: [{afterRooms: 1, gun: 'spark', order: [...CORE_BUILD]}, {afterRooms: 2, gun: 'spin', order: [...CORE_BUILD]}]},
  {id: 'spin-loop', label: '旋星 · 适配（房2清后切旋星·回流 6 槽）', steps: [{afterRooms: 1, gun: 'spark', order: [...CORE_BUILD]}, {afterRooms: 2, gun: 'spin', order: [...SPIN_LOOP_BUILD]}]},
  {id: 'dawn-core', label: '破晓 · 房3清后切破晓·三重散射', steps: [{afterRooms: 1, gun: 'spark', order: [...CORE_BUILD]}, {afterRooms: 3, gun: 'dawn', order: [...CORE_BUILD]}]},
  {id: 'void-core', label: '虚空 · 房5清后切虚空·三重散射', steps: [{afterRooms: 1, gun: 'spark', order: [...CORE_BUILD]}, {afterRooms: 5, gun: 'void', order: [...CORE_BUILD]}]},
]

export function runPlatformMatrix(seed: number): {sandbox: {id: string; label: string; gun: GunId; order: string[]; group: string; result: ChapterResult}[]; naturalLadder: {id: string; label: string; result: ChapterResult}[]} {
  const sandbox = PLATFORM_CASES.map(c => ({id: c.id, label: c.label, gun: c.gun, order: c.order, group: c.group, result: playChapter(seed, {tuning: GROUPS.A, steps: [], injected: {gun: c.gun, order: c.order}})}))
  const naturalLadder = LADDER_CASES.map(c => ({id: c.id, label: c.label, result: playChapter(seed, {tuning: GROUPS.A, steps: c.steps})}))
  return {sandbox, naturalLadder}
}

// ─────────────────────────────────────────────────────────────
// 6. 输出：原始 JSON + 自动表格（给 docs/Day2-奖励供能对照.md 取数）
// ─────────────────────────────────────────────────────────────
const L = (id: string) => CHIP_DEFS[id]?.name ?? id

function fmtLoadout(r: RoomRecord): string {
  return r.loadout.map(L).join('→') || '—'
}
function fmtFixed(chips: string[], gun: GunId | null): string {
  const parts: string[] = []
  if (gun) parts.push(WEAPON_BY_ID[gun].name)
  for (const c of chips) parts.push(L(c))
  return parts.join('、') || '—'
}

export function roomTableMarkdown(rooms: RoomRecord[]): string {
  const head = '| 房 | 固定赠品（清房后） | 三选一 → 取 | 装配（本房出战） | 持有（槽+袋） | 清房 s | 敌人出手 | 伤害 出/受 | 最低余能 | 阻塞 s（占本房） | 自然回能/拾取 | 溢出 |\n|---:|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|'
  const lines = [head]
  for (const r of rooms) {
    const gain = fmtFixed(r.gains.fixedChips, r.gains.fixedGun)
    const reward = r.gains.rewardOptions ? `${r.gains.rewardOptions.map(L).join(' / ')} → **${L(r.gains.rewardPicked ?? '')}**` : (r.gains.doorChosen === 'boss' ? '（Boss 门，无奖励）' : '—')
    const blk = (r.blockedMs / 1000)
    lines.push(`| ${r.room} | ${gain} | ${reward} | ${r.gun === 'spark' ? '' : WEAPON_BY_ID[r.gun].name + ' · '}${fmtLoadout(r)} | ${r.gains.heldAfter || '—'} | ${r.seconds.toFixed(2)} | ${r.enemyActions} | ${Math.round(r.damageDealt)} / ${Math.round(r.damageTaken)} | ${r.minEnergy}/${r.maxEnergy} | ${blk.toFixed(2)}（${r.seconds > 0 ? Math.round(blk / r.seconds * 100) : 0}%） | ${Math.round(r.ledger.naturalActual + r.ledger.reloadRefill + r.ledger.ventActual)} / ${r.ledger.pickupActual.toFixed(1)} | ${Math.round(r.ledger.naturalOverflow + r.ledger.pickupOverflow)} |`)
  }
  return lines.join('\n')
}

function wardenText(w: WardenInfo | null): string {
  if (!w) return '—'
  const seq = w.moves.map(m => `${(m.tMs / 1000).toFixed(1)}s ${m.move}`).join(' → ')
  return seq || '—'
}

// ─────────────────────────────────────────────────────────────
// 7. CLI
// ─────────────────────────────────────────────────────────────
async function main(): Promise<void> {
  const argv = proc.argv.slice(2)
  const get = (name: string, def: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : def }
  const seed = Number(get('--seed', String(SEED))) >>> 0
  const outDir = get('--out', 'docs/day2-balance')
  console.log(`[day2-balance] seed=${seed} out=${outDir}`)
  const t0 = Date.now()
  const groups: Partial<Record<TuningId, ChapterResult>> = {}
  for (const id of ['A', 'B', 'C', 'D', 'E'] as GroupId[]) {
    const res = playChapter(seed, {tuning: GROUPS[id], steps: MAIN_STEPS})
    groups[id] = res
    console.log(`${GROUPS[id].label}: status=${res.summary.status} rooms=${res.summary.roomsCleared} time=${res.summary.totalSeconds.toFixed(2)}s blocked=${res.summary.totalBlockedSeconds.toFixed(2)}s (${(res.summary.blockedShare * 100).toFixed(1)}%) hpEnd=${res.summary.endHp} dmg=${Math.round(res.summary.totalDamageDealt)} casts=${res.summary.totalCasts} ledger=${res.summary.ledgerCheck.ok ? 'OK' : 'RESIDUAL ' + res.summary.ledgerCheck.residual}`)
  }
  // B2 敏感性（旋星回流阶梯）：只做诊断，不进 A–E
  const b2 = {id: 'B2', label: GROUPS.B2.label, tuning: GROUPS.B2, strategy: '旋星回流阶梯（房2清后切旋星·回流 6 槽）', steps: [{afterRooms: 1, gun: 'spark' as GunId, order: [...CORE_BUILD]}, {afterRooms: 2, gun: 'spin' as GunId, order: [...SPIN_LOOP_BUILD]}], result: playChapter(seed, {tuning: GROUPS.B2, steps: [{afterRooms: 1, gun: 'spark', order: [...CORE_BUILD]}, {afterRooms: 2, gun: 'spin', order: [...SPIN_LOOP_BUILD]}]})}
  const spinLoopA = playChapter(seed, {tuning: GROUPS.A, steps: [{afterRooms: 1, gun: 'spark', order: [...CORE_BUILD]}, {afterRooms: 2, gun: 'spin', order: [...SPIN_LOOP_BUILD]}]})
  console.log(`敏感性·旋星回流阶梯 A: status=${spinLoopA.summary.status} rooms=${spinLoopA.summary.roomsCleared} time=${spinLoopA.summary.totalSeconds.toFixed(2)}s hpEnd=${spinLoopA.summary.endHp}`)
  console.log(`敏感性·旋星回流阶梯 B2(拆回流三件): status=${b2.result.summary.status} rooms=${b2.result.summary.roomsCleared} time=${b2.result.summary.totalSeconds.toFixed(2)}s hpEnd=${b2.result.summary.endHp}`)
  // 补充探针（非 A–E）：假设开局已持有「逆熵电池」奇物，同一策略看击杀直回 +8 的影响。
  const entropyProbe = playChapter(seed, {tuning: GROUPS.A, steps: MAIN_STEPS, grantCurios: ['entropy']})
  console.log(`补充探针·假设持有逆熵电池: status=${entropyProbe.summary.status} rooms=${entropyProbe.summary.roomsCleared} time=${entropyProbe.summary.totalSeconds.toFixed(2)}s blocked=${entropyProbe.summary.totalBlockedSeconds.toFixed(2)}s hpEnd=${entropyProbe.summary.endHp} entropyActual=${entropyProbe.summary.totalEntropyActual} entropyOverflow=${entropyProbe.summary.totalEntropyOverflow}`)

  // 附加稳健性（非验收口径）：同策略、种子 1..N 的 A/D/E 汇总（只存摘要，不存逐房）
  const multiSeeds = Number(get('--multiseeds', '10'))
  const pickSummary = (s: ChapterSummary) => ({
    status: s.status, roomsCleared: s.roomsCleared, totalSeconds: s.totalSeconds, totalBlockedSeconds: s.totalBlockedSeconds, blockedShare: s.blockedShare,
    endHp: s.endHp, totalRegenActual: s.totalRegenActual, totalPickupActual: s.totalPickupActual, totalCastSpend: s.totalCastSpend, totalCasts: s.totalCasts,
    totalDamageDealt: s.totalDamageDealt, totalDamageTaken: s.totalDamageTaken,
  })
  const multiSeed: {seed: number; A: ReturnType<typeof pickSummary>; D: ReturnType<typeof pickSummary>; E: ReturnType<typeof pickSummary>}[] = []
  for (let s = 1; s <= multiSeeds; s++) {
    if (s === seed) continue
    const ra = playChapter(s, {tuning: GROUPS.A, steps: MAIN_STEPS}).summary
    const rd = playChapter(s, {tuning: GROUPS.D, steps: MAIN_STEPS}).summary
    const re = playChapter(s, {tuning: GROUPS.E, steps: MAIN_STEPS}).summary
    multiSeed.push({seed: s, A: pickSummary(ra), D: pickSummary(rd), E: pickSummary(re)})
  }
  {
    const w = (k: 'A' | 'D' | 'E') => multiSeed.filter(x => x[k].status === 'victory').length
    console.log(`附加稳健性 seed1..${multiSeeds}: A 胜 ${w('A')}/${multiSeed.length}, D 胜 ${w('D')}/${multiSeed.length}, E 胜 ${w('E')}/${multiSeed.length}`)
    const mean = (k: 'A' | 'D' | 'E', f: (s: ReturnType<typeof pickSummary>) => number) => multiSeed.reduce((n, x) => n + f(x[k]), 0) / Math.max(1, multiSeed.length)
    console.log(`  平均阻塞 s: A ${mean('A', x => x.totalBlockedSeconds).toFixed(1)} / D ${mean('D', x => x.totalBlockedSeconds).toFixed(1)} / E ${mean('E', x => x.totalBlockedSeconds).toFixed(1)}; 平均时长 s: A ${mean('A', x => x.totalSeconds).toFixed(1)} / D ${mean('D', x => x.totalSeconds).toFixed(1)} / E ${mean('E', x => x.totalSeconds).toFixed(1)}`)
  }

  const platform = runPlatformMatrix(seed)
  for (const p of platform.sandbox) console.log(`沙盘 ${p.id.padEnd(18)} ${p.result.summary.status} rooms=${p.result.summary.roomsCleared} time=${p.result.summary.totalSeconds.toFixed(1)}s hpEnd=${p.result.summary.endHp} blocked=${p.result.summary.totalBlockedSeconds.toFixed(1)}s reloads=${p.result.summary.totalReloads} overheats=${p.result.summary.totalOverheats} vent=${p.result.summary.totalVentActual}`)
  for (const p of platform.naturalLadder) console.log(`自然 ${p.id.padEnd(18)} ${p.result.summary.status} rooms=${p.result.summary.roomsCleared} time=${p.result.summary.totalSeconds.toFixed(1)}s hpEnd=${p.result.summary.endHp} blocked=${p.result.summary.totalBlockedSeconds.toFixed(1)}s reloads=${p.result.summary.totalReloads} overheats=${p.result.summary.totalOverheats}`)

  const economy = auditEconomy(seed, groups.A as ChapterResult)

  // 只落盘本脚本自己的产物
  const raw = {
    meta: {seed, chapter: 1, rooms: CH1_ROOMS, artifact: 'docs/day2-balance/seed42-raw.json', script: 'scripts/day2-balance.ts', generatedAt: new Date().toISOString(), engine: 'v1.8 (工作区当前源码；未改正式数值)', note: '自动模拟≠真人试玩；F 暂缓；试验参数仅在本脚本'},
    groups: {A: groups.A, B: groups.B, C: groups.C, D: groups.D, E: groups.E},
    sensitivity: {spinLoopA, spinLoopB2: b2.result, entropyProbe},
    tuning: {B_FIXED_DROP_CUT, B2_FIXED_DROP_CUT, C_EARLY_ROOMS, C_EARLY_WEIGHT, BASE_RARITY_WEIGHT, D_PICKUP_MUL, E_BATTERY_REGEN_MUL},
    rewardWeights: rewardWeightTable(),
    fixedDropSchedule: {A: fixedDropSchedule(GROUPS.A), B: fixedDropSchedule(GROUPS.B)},
    platform,
    economy,
    multiSeed,
  }
  // 仅 CLI 主流程会走到这里：动态取 node:fs（非字面量说明符 → tsc 不要求 Node 类型；vitest 导入不会执行）。
  const fs: {mkdirSync: (p: string, o?: {recursive?: boolean}) => void; writeFileSync: (p: string, d: string, e?: string) => void} = await import('node:' + 'fs')
  fs.mkdirSync(outDir, {recursive: true})
  const rawPath = `${outDir}/seed${seed}-raw.json`
  fs.writeFileSync(rawPath, JSON.stringify(raw, null, 2), 'utf8')
  console.log(`raw → ${rawPath} (${(JSON.stringify(raw).length / 1024).toFixed(0)} KB)`)

  // 自动表格（供文档核对）
  const md: string[] = []
  md.push(`# seed ${seed} · D2-01/D2-02 自动对照表（由 scripts/day2-balance.ts 生成，勿手改）`, '')
  md.push('自动模拟：参照策略=星火 4 槽「三重→脉冲弹→命中→散射弹」（房 1 清房后装备并保持），门路=有芯片门就进芯片门，三选一取第一项不刷新；同 bot/bot走位同开火规则；`最低余能` 为原始资源单位（电池=电量，弹匣=发，散热=冷却余量）。', '')
  md.push('## 总览', '', '| 组 | 结果 | 清房数 | 总时长 s | 阻塞 s（占比）[能量不足/换弹/过热] | 自然回能 | 拾取入账 | 主射耗能 | 回流耗能 | 击杀/伤害 | 末HP | 末能量 | 账本校验 |', '|---|---|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---|')
  for (const id of ['A', 'B', 'C', 'D', 'E'] as GroupId[]) {
    const s = (groups[id] as ChapterResult).summary
    md.push(`| ${GROUPS[id].label} | ${s.status} | ${s.roomsCleared}/12 | ${s.totalSeconds.toFixed(2)} | ${s.totalBlockedSeconds.toFixed(2)}（${(s.blockedShare * 100).toFixed(1)}%）[${s.totalBlockedEnergySec.toFixed(2)}/${s.totalBlockedReloadSec.toFixed(2)}/${s.totalBlockedHeatSec.toFixed(2)}] | ${s.totalRegenActual.toFixed(0)} | ${s.totalPickupActual.toFixed(1)} | ${s.totalCastSpend.toFixed(0)} | ${s.totalLoopSpend.toFixed(0)} | ${s.totalKills} / ${Math.round(s.totalDamageDealt)} | ${s.endHp} | ${s.endEnergy} | ${s.ledgerCheck.ok ? 'OK' : '残差 ' + s.ledgerCheck.residual} |`)
  }
  md.push('', '## 逐房', '')
  for (const id of ['A', 'B', 'C', 'D', 'E'] as GroupId[]) {
    const res = groups[id] as ChapterResult
    md.push(`### 组 ${GROUPS[id].label}`, '', roomTableMarkdown(res.rooms), '', `幽瞳出招：${wardenText(res.summary.warden)}`, '')
  }
  md.push('## 敏感性（旋星回流阶梯；非 A–E 主对照）', '')
  md.push('| 情形 | 状态 | 清房数 | 总时长 s | 末HP | 逐房装配 |', '|---|---|---:|---:|---:|---|')
  for (const [label, res] of [['A + 旋星回流阶梯', spinLoopA], ['B2(拆回流三件) + 旋星回流阶梯', b2.result]] as [string, ChapterResult][]) {
    md.push(`| ${label} | ${res.summary.status} | ${res.summary.roomsCleared}/12 | ${res.summary.totalSeconds.toFixed(2)} | ${res.summary.endHp} | ${res.rooms.map(r => `${r.room}:${r.gun}[${r.loadout.join(' ')}]`).join('；')} |`)
  }
  md.push('', '### 补充探针：假设开局已持有「逆熵电池」（非 A–E；只回答“若有击杀直回 +8 会怎样”）', '')
  md.push('| 情形 | 状态 | 清房数 | 总时长 s | 阻塞 s（占比） | 逆熵电池入账 | 溢出 | 主射耗能 | 末HP | 末能量 |', '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|')
  {
    const s = entropyProbe.summary
    md.push(`| A 同策略 + 逆熵电池 | ${s.status} | ${s.roomsCleared}/12 | ${s.totalSeconds.toFixed(2)} | ${s.totalBlockedSeconds.toFixed(2)}（${(s.blockedShare * 100).toFixed(1)}%） | ${s.totalEntropyActual.toFixed(0)}（${s.totalEntropyKills} 杀） | ${s.totalEntropyOverflow.toFixed(1)} | ${s.totalCastSpend.toFixed(0)} | ${s.endHp} | ${s.endEnergy} |`)
  }
  md.push('', '## 平台对照（沙盘：开局即给平台与构筑，同种子/房间/机器人；只作平台供能同构筑对比，非正常进度）', '')
  md.push('| 用例 | 组 | 状态 | 清房 | 总 s | 末HP | 阻塞 s[能量/换弹/过热] | 换弹次数 | 换弹阻塞 s | 过热次数 | 过热阻塞 s | 换弹补满 | 排热入账 | 自然回能 | 拾取 | 溢出 |', '|---|---|---|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
  for (const p of platform.sandbox) {
    const s = p.result.summary
    md.push(`| ${p.label} | ${p.group} | ${s.status} | ${s.roomsCleared}/12 | ${s.totalSeconds.toFixed(1)} | ${s.endHp} | ${s.totalBlockedSeconds.toFixed(1)}[${s.totalBlockedEnergySec.toFixed(1)}/${s.totalBlockedReloadSec.toFixed(1)}/${s.totalBlockedHeatSec.toFixed(1)}] | ${s.totalReloads} | ${(s.totalReloadMs / 1000).toFixed(1)} | ${s.totalOverheats} | ${(s.totalOverheatMs / 1000).toFixed(1)} | ${s.totalReloadRefill.toFixed(0)} | ${s.totalVentActual.toFixed(0)} | ${s.totalRegenActual.toFixed(0)} | ${s.totalPickupActual.toFixed(1)} | ${(s.totalRegenOverflow + s.totalPickupOverflow).toFixed(1)} |`)
  }
  md.push('', '## 自然进度换装（同一门路/奖励/策略，到平台入手后的下一房切换并保持）', '')
  md.push('| 路线 | 状态 | 清房 | 总 s | 末HP | 阻塞 s[能量/换弹/过热] | 换弹次数 | 换弹补满 | 过热次数 | 排热入账 | 逐房 gun |', '|---|---|---:|---:|---:|---|---:|---:|---:|---:|---|')
  for (const p of platform.naturalLadder) {
    const s = p.result.summary
    md.push(`| ${p.label} | ${s.status} | ${s.roomsCleared}/12 | ${s.totalSeconds.toFixed(1)} | ${s.endHp} | ${s.totalBlockedSeconds.toFixed(1)}[${s.totalBlockedEnergySec.toFixed(1)}/${s.totalBlockedReloadSec.toFixed(1)}/${s.totalBlockedHeatSec.toFixed(1)}] | ${s.totalReloads} | ${s.totalReloadRefill.toFixed(0)} | ${s.totalOverheats} | ${s.totalVentActual.toFixed(0)} | ${p.result.rooms.map(r => `${r.room}:${r.gun}`).join(' ')} |`)
  }
  md.push('', `## 附加稳健性（非验收口径）：种子 1–${multiSeeds}，只用同一参照策略跑 A/D/E 摘要`, '')
  md.push('| 种子 | A 状态/房/秒/阻塞/末HP | D 状态/房/秒/阻塞/末HP | E 状态/房/秒/阻塞/末HP |', '|---:|---|---|---|')
  for (const x of multiSeed) md.push(`| ${x.seed} | ${x.A.status}/${x.A.roomsCleared}/${x.A.totalSeconds.toFixed(1)}/${x.A.totalBlockedSeconds.toFixed(1)}/${x.A.endHp} | ${x.D.status}/${x.D.roomsCleared}/${x.D.totalSeconds.toFixed(1)}/${x.D.totalBlockedSeconds.toFixed(1)}/${x.D.endHp} | ${x.E.status}/${x.E.roomsCleared}/${x.E.totalSeconds.toFixed(1)}/${x.E.totalBlockedSeconds.toFixed(1)}/${x.E.endHp} |`)
  md.push('')
  const mdPath = `${outDir}/seed${seed}-tables.md`
  fs.writeFileSync(mdPath, md.join('\n'), 'utf8')
  console.log(`tables → ${mdPath}`)
  console.log(`[day2-balance] done in ${((Date.now() - t0) / 1000).toFixed(1)}s`)
}

// 这个前端工程没装 @types/node：用运行期取到的 process；落盘用非字面量动态 import（仅 CLI 主流程会执行，单测导入不会触发）。
// 被 tests 或其他脚本（day2-balance-g.ts）导入时不要自动跑 A–F CLI main()。
const isTestRunner = !!(proc.env.VITEST) || proc.env.NODE_ENV === 'test' || !!proc.env.DAY2_BALANCE_NO_MAIN
if (!isTestRunner) {
  main().catch(err => { console.error(err); proc.exit(1) })
}
