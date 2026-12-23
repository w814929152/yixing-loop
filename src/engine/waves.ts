import {TILE_SIZE} from '../world/templates'

export type SpawnMode = 'standard' | 'ambush' | 'staggered' | 'rush' | 'elite_drop'

export const SPAWN_MODE_LABELS: Record<SpawnMode, string> = {
  standard: '常规增援',
  ambush: '四面伏击',
  staggered: '连续增援',
  rush: '提前压迫',
  elite_drop: '精英空投',
}

/**
 * 为第 2..waveTotal 波挑选差异化刷怪方式（返回长度 = max(0, waveTotal - 1)）。
 * - 首章首房（教学）固定全部 standard，不惊吓新玩家；
 * - 其余房间按章节渐进解锁 ambush / staggered / rush / elite_drop，并错开相邻波次。
 */
export function pickWaveModes(
  seed: number,
  chapter: number,
  roomIndex: number,
  isBossRoom: boolean,
  waveTotal: number,
): SpawnMode[] {
  const waves = Math.max(0, Math.floor(waveTotal) - 1)
  if (isBossRoom || waves <= 0) return []
  if (chapter === 1 && roomIndex === 0) return new Array(waves).fill('standard')

  const pool: SpawnMode[] =
    chapter <= 1
      ? ['standard', 'staggered', 'ambush']
      : chapter === 2
        ? ['ambush', 'staggered', 'rush', 'elite_drop']
        : ['rush', 'ambush', 'staggered', 'elite_drop']

  const out: SpawnMode[] = []
  let prev: SpawnMode | null = null
  for (let i = 0; i < waves; i++) {
    const isLast = i === waves - 1
    let mode: SpawnMode
    if (isLast && (chapter >= 3 || (chapter === 1 && roomIndex >= 4))) {
      mode = 'elite_drop'
    } else {
      let h = (Math.imul(seed ^ 0x9e3779b9, 2654435761) ^ Math.imul(chapter * 131 + roomIndex * 37 + i * 17, 2246822519)) >>> 0
      h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0
      let idx = h % pool.length
      mode = pool[idx]
      if (prev !== null && mode === prev && pool.length > 1) {
        idx = (idx + 1) % pool.length
        mode = pool[idx]
      }
      // 第 2 章末波优先精英空投或提前压迫
      if (isLast && chapter === 2 && mode !== 'elite_drop' && mode !== 'rush') {
        mode = 'elite_drop'
      }
    }
    out.push(mode)
    prev = mode
  }
  return out
}

/**
 * 每房波次数（2026-12-21 钧贺确认：多波用于控制关卡节奏，不是拖时长）。
 *
 * 普通战斗房按房号递增：第 1–4 间 3 波 → 第 5–8 间 4 波 → 第 9 间起 5 波；
 * Boss 房与无敌人房仍为 1 波。后续波由 CombatSim.spawnReinforcements 生成（每波 HP +10%）。
 * 不按章节额外乘波次：后两章本身敌人池/数量更高。
 */
export function wavesForRoom(index: number, isBossRoom: boolean, enemyCount: number): number {
  if (isBossRoom || enemyCount <= 0) return 1
  return Math.min(5, 3 + Math.floor(index / 4))
}

// ─────────────────────────────────────────────────────────────
// Day3 敌方生命曲线（可调配置 + 旧基线对照）
// ─────────────────────────────────────────────────────────────

export interface EnemyHpTuning {
  /** 每章普通房：首个普通房（index 0）→ 末个普通房的倍率，中间按房间序号线性插值。 */
  chapterCurve: Record<number, {from: number; to: number}>
  /** 每章「末个普通房」的 room index（插值终点；其后封顶在 to）。 */
  lastNormalIndex: Record<number, number>
  /** 每多一波的乘数增量（0.10 = 每波 +10%）。 */
  perWave: number
  /** 精英额外乘数（一次，不在每波之外再叠）。 */
  eliteMul: number
  /** 泰坦的独立最终生命（按 boss 类型；命中即不再叠章节/房间/波次倍率）。 */
  bossHp: Record<string, number>
  /**
   * 全局「初始血量」倍率（2026-12-22 晚追加）：在房间插值、每波成长、精英倍率之前统一乘一次，
   * 同时作用于普通怪/精英的最终生命与泰坦独立最终生命。缺省 1。
   * 旧基线 LEGACY 与 7 倍候选 HIGH 固定为 1，不受当前正式值影响。
   */
  baseHpMul?: number
}

/**
 * Day3 高生命对照：普通怪按房插值（第1章 1→2、第2章 2.2→4、第3章 4.5→7），
 * 首波与增援共用同一房间倍率，每波 +10%，精英 ×1.65 只乘一次；泰坦固定 1200/3000/6000 不叠乘。
 * 攻击力（弹伤/接触伤害）保持不变。
 */
export const HIGH_ENEMY_HP_TUNING: EnemyHpTuning = {
  chapterCurve: {1: {from: 1, to: 2}, 2: {from: 2.2, to: 4}, 3: {from: 4.5, to: 7}},
  lastNormalIndex: {1: 10, 2: 12, 3: 14},
  perWave: 0.10,
  eliteMul: 1.65,
  bossHp: {warden: 1200, boss_eye: 1200, boss_forge: 3000, boss_corona: 6000},
  baseHpMul: 1,
}

// Day 3 试玩采用较缓曲线，沿用相同的波次与精英倍率。
// 2026-12-22 晚用户追加：怪物初始血量 ×2.5（baseHpMul），普通怪/精英与泰坦最终生命一起乘。
export const ENEMY_HP_TUNING: EnemyHpTuning = {
  ...HIGH_ENEMY_HP_TUNING,
  chapterCurve: {1: {from: 1, to: 1.7}, 2: {from: 1.8, to: 2.8}, 3: {from: 3, to: 4.2}},
  bossHp: {warden: 1200, boss_eye: 1200, boss_forge: 2400, boss_corona: 3600},
  baseHpMul: 2.5,
}

/**
 * 旧基线（Day2 v1.8 用于历史 A–G 对照）：章节固定倍率 1 / 1.18 / 1.36（=1+(ch-1)*0.18），
 * 房间不加成、增援每波 +15%、Boss 用 ENEMY_DEFS 原值。仅作对照，不改正式默认。
 */
export const LEGACY_ENEMY_HP_TUNING: EnemyHpTuning = {
  chapterCurve: {1: {from: 1, to: 1}, 2: {from: 1.18, to: 1.18}, 3: {from: 1.36, to: 1.36}},
  lastNormalIndex: {1: 10, 2: 12, 3: 14},
  perWave: 0.15,
  eliteMul: 1.65,
  bossHp: {},
  baseHpMul: 1,
}

function chapterKey(chapter: number): number {
  const ch = Math.floor(Number(chapter) || 0)
  return Math.max(1, Math.min(3, ch || 1))
}

/** 房间倍率：按章内房间序号线性插值（不按波次）。chapter 0（测试默认）按第 1 章、index 0 = 1.0。 */
export function roomHpMultiplier(chapter: number, roomIndex: number, tuning: EnemyHpTuning = ENEMY_HP_TUNING): number {
  const ch = chapterKey(chapter)
  const curve = tuning.chapterCurve[ch] ?? {from: 1, to: 1}
  const last = Math.max(1, tuning.lastNormalIndex[ch] ?? 10)
  const t = Math.max(0, Math.min(1, (Number(roomIndex) || 0) / last))
  return curve.from + (curve.to - curve.from) * t
}

/** 普通怪完整倍率 = 初始血量倍率 × 房间插值 × (1 + perWave*(wave-1))；首波 wave=1 时即 初始血量倍率 × 房间倍率（首波/增援共用）。 */
export function enemyHpMultiplier(chapter: number, roomIndex: number, wave = 1, tuning: EnemyHpTuning = ENEMY_HP_TUNING): number {
  const w = Math.max(1, Math.floor(wave) || 1)
  return (tuning.baseHpMul ?? 1) * roomHpMultiplier(chapter, roomIndex, tuning) * (1 + tuning.perWave * (w - 1))
}

/** 普通怪（或精英）最终生命：round(基础生命 × 倍率 × (精英? eliteMul : 1))。 */
export function enemyMaxHp(baseHp: number, chapter: number, roomIndex: number, wave = 1, elite = false, tuning: EnemyHpTuning = ENEMY_HP_TUNING): number {
  return Math.round(baseHp * enemyHpMultiplier(chapter, roomIndex, wave, tuning) * (elite ? tuning.eliteMul : 1))
}

/** 泰坦独立最终生命（含全局初始血量倍率 baseHpMul）；未配置的 boss 返回 undefined（用 ENEMY_DEFS 原值，仅旧基线/测试用）。 */
export function bossFinalHp(type: string, tuning: EnemyHpTuning = ENEMY_HP_TUNING): number | undefined {
  const v = tuning.bossHp[type]
  return typeof v === 'number' && v > 0 ? Math.round(v * (tuning.baseHpMul ?? 1)) : undefined
}

export interface ReinforcementSeed {
  x: number
  y: number
  type: string
}

/** 紧凑房基准网格（30×17）；任一边超出即视为跨屏大地图（如第二章 forge_transport 48×24）。 */
export const COMPACT_COLS = 30
export const COMPACT_ROWS = 17

export function isLargeGrid(cols: number, rows: number): boolean {
  return cols > COMPACT_COLS || rows > COMPACT_ROWS
}

/**
 * 增援刷新点规划：
 *  - 小房间（≤30×17）：保持原规则逐只处理——原刷新点离玩家 <90px 时改用第一个离玩家 ≥90px 的备用点；否则原样。
 *  - 跨屏房：把每个增援分配给离玩家更远、且尽量不重叠的原始刷新点（玩家附近 <90px 的点尽量不用）。
 *    远点刷出的增援先由 AI 走近取得视野/屏内后再开火（见 updateSpitter），不会在屏外直接射击。
 * 只改变分配到的刷新点坐标，不改变兵种/顺序/数量/波次。
 */
export function planReinforcementSpawns(
  baseSpawns: ReadonlyArray<ReinforcementSeed>, playerX: number, playerY: number, cols: number, rows: number,
): ReinforcementSeed[] {
  if (!baseSpawns.length) return []
  if (!isLargeGrid(cols, rows)) {
    return baseSpawns.map(raw => {
      let x = raw.x
      let y = raw.y
      if (Math.hypot(x - playerX, y - playerY) < 90) {
        for (const alt of baseSpawns) {
          if (Math.hypot(alt.x - playerX, alt.y - playerY) >= 90) { x = alt.x; y = alt.y; break }
        }
      }
      return {x, y, type: raw.type}
    })
  }
  // 跨屏房：候选按离玩家距离降序（同距按原始序稳定），逐个取「距离 - 重复堆叠罚分」最大的点
  const ranked = baseSpawns
    .map((s, i) => ({x: s.x, y: s.y, type: s.type, d: Math.hypot(s.x - playerX, s.y - playerY), i}))
    .sort((a, b) => (b.d - a.d) || (a.i - b.i))
  const used = new Map<string, number>()
  // 距玩家 <120px 的原始刷新点视为「贴脸点」，只有在没有其他安全点可重复使用时才会最后考虑
  const MIN_SAFE = 120
  return baseSpawns.map(raw => {
    let best = ranked[0]
    let bestScore = -Infinity
    for (const c of ranked) {
      const key = `${Math.round(c.x)},${Math.round(c.y)}`
      const stack = used.get(key) ?? 0
      // 三档：未用过的安全点（最优先、越远越高） > 已用安全点的重复（优先较远且堆放较少） > 贴脸点（最后手段）
      const score = c.d < MIN_SAFE
        ? c.d - 1_000_000
        : (stack === 0 ? 100_000 + c.d : 10_000 + c.d - stack * 1800)
      if (score > bestScore) { bestScore = score; best = c }
    }
    const key = `${Math.round(best.x)},${Math.round(best.y)}`
    used.set(key, (used.get(key) ?? 0) + 1)
    return {x: best.x, y: best.y, type: raw.type}
  })
}

/**
 * 四面伏击刷怪点规划：围绕玩家按 12 个方位角 × 多档半径寻找可行走地板点，
 * 优先分散在不同方向；若周围地形无法提供足够安全点，回退到 planReinforcementSpawns 的对应点位。
 */
export function planAmbushSpawns(
  baseSpawns: ReadonlyArray<ReinforcementSeed>,
  playerX: number,
  playerY: number,
  cols: number,
  rows: number,
  canWalk: (x: number, y: number) => boolean,
): ReinforcementSeed[] {
  if (!baseSpawns.length) return []
  const fallback = planReinforcementSpawns(baseSpawns, playerX, playerY, cols, rows)
  const worldW = cols * TILE_SIZE
  const worldH = rows * TILE_SIZE
  const margin = 48
  const safeR = 13 // 覆盖精英最大体型半径（16 * 0.7 = 11.2px）留出余量
  const isSafeWalkable = (x: number, y: number): boolean => {
    if (!canWalk(x, y)) return false
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4
      if (!canWalk(x + Math.cos(a) * safeR, y + Math.sin(a) * safeR)) return false
    }
    return true
  }
  const radii = [185, 235, 150, 275]
  const sectors = 12
  const candidates: {x: number; y: number; sector: number}[] = []
  const seenTile = new Set<string>()

  for (let s = 0; s < sectors; s++) {
    const angle = (s / sectors) * Math.PI * 2
    for (const rad of radii) {
      const px = playerX + Math.cos(angle) * rad
      const py = playerY + Math.sin(angle) * rad
      const col = Math.floor(px / TILE_SIZE)
      const row = Math.floor(py / TILE_SIZE)
      const x = col * TILE_SIZE + TILE_SIZE / 2
      const y = row * TILE_SIZE + TILE_SIZE / 2
      if (x < margin || x > worldW - margin || y < margin || y > worldH - margin) continue
      const key = `${col},${row}`
      if (seenTile.has(key)) continue
      if (isSafeWalkable(x, y)) {
        seenTile.add(key)
        candidates.push({x, y, sector: s})
        break
      }
    }
  }

  const usedSectors = new Set<number>()
  return baseSpawns.map((raw, i) => {
    const free = candidates.filter(c => !usedSectors.has(c.sector))
    if (free.length > 0) {
      // 间隔选取扇区，让首批伏击敌人尽量围成一圈
      const pick = free[(i * 3) % free.length]
      usedSectors.add(pick.sector)
      return {x: pick.x, y: pick.y, type: raw.type}
    }
    return fallback[i] ?? {x: raw.x, y: raw.y, type: raw.type}
  })
}
