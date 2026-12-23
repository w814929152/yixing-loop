import {CHIP_DEFS, REWARD_POOL} from '../content/chips'
import {hashSeed, mulberry32} from './rng'

const RARITY_WEIGHT: Record<string, number> = {common: 1.35, rare: 1.0, epic: 0.55}

/**
 * 用种子+房间+重roll次数确定性地抽取 n 个不重复芯片。
 * poolIds 缺省为正式 REWARD_POOL；历史对照（如 scripts/day2-balance.ts）可传冻结池 LEGACY_REWARD_POOL。
 */
export function rollRewardOptions(seed: number, roomIndex: number, reroll: number, count = 3, poolIds: string[] = REWARD_POOL): string[] {
  const rng = mulberry32(hashSeed(seed, 'reward', roomIndex, reroll))
  const pool = [...new Set(poolIds)]
  const weighted = pool.map(id => ({item: id, weight: RARITY_WEIGHT[CHIP_DEFS[id]?.rarity ?? 'common'] ?? 1}))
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

export function rewardOptionInfo(id: string): {id: string; name: string; desc: string; rarity: string; color: string; kind: string} {
  if (id === 'fragments') {
    return {id, name: '遗产碎片 ×2', desc: '用于维修站合成武器与兑换缺件。选择碎片门则放弃本次芯片。', rarity: 'common', color: '#fbbf24', kind: 'fragment'}
  }
  const d = CHIP_DEFS[id]
  if (!d) return {id, name: id, desc: '', rarity: 'common', color: '#94a3b8', kind: 'chip'}
  return {id, name: d.name, desc: d.desc, rarity: d.rarity, color: d.color, kind: d.kind}
}
