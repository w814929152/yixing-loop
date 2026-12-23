import type { BiomeId, RoomFlow, RoomHazard, RoomProp } from './types'
import type { TargetEntity, Vec } from '../contracts'

export const TILE_SIZE = 32
export const GRID_COLS = 30
export const GRID_ROWS = 17
export const WORLD_W = GRID_COLS * TILE_SIZE // 960
export const WORLD_H = GRID_ROWS * TILE_SIZE // 544
export const VIEWPORT_W = 960
export const VIEWPORT_H = 540
export const CROP_TOP = 2 // 544 - 540 = 4px, crop 2px top & bottom

export interface TemplateOutput {
  id: string
  title?: string
  grid: number[][]
  spawn: Vec
  enemies: (Vec & { type: string; elite?: boolean })[]
  targets: TargetEntity[]
  exits: Vec[]
  hazards: RoomHazard[]
  props: RoomProp[]
  isDoubleIsland: boolean
  isBossRoom: boolean
  flow: RoomFlow
  objective: 'clear' | 'nodes' | 'titan' | 'beacon' | 'survive'
}

export const TEMPLATE_BASE_FLOW: Record<string, RoomFlow> = {
  double_island: 'ltr',
  forge_transport: 'ltr',
  octagon_plaza: 'btt',
  tiered_sanctuary: 'btt',
  spire_ascent: 'btt',
  ring_courtyard: 'ttb',
  conveyor_bay: 'ttb',
  cross_bridges: 'center',
  foundry_corridor: 'diag',
  corona_rift: 'diag',
  corona_l_bastion: 'diag',
  broken_arc: 'rtl'
}

export const MIRRORABLE_TEMPLATES = new Set<string>([
  'double_island',
  'broken_arc',
  'foundry_corridor',
  'corona_rift',
  'tiered_sanctuary',
  'conveyor_bay'
])

export function resolveFlow(templateId: string, mirrorX: boolean): RoomFlow {
  const base = TEMPLATE_BASE_FLOW[templateId] ?? 'ltr'
  if (!mirrorX) return base
  if (base === 'ltr') return 'rtl'
  if (base === 'rtl') return 'ltr'
  return base
}

export function mirrorTemplateHorizontal(tpl: TemplateOutput): TemplateOutput {
  const cols = tpl.grid[0]?.length ?? GRID_COLS
  const worldW = cols * TILE_SIZE
  const flipX = (x: number) => worldW - x

  const grid = tpl.grid.map(row => row.slice().reverse())
  const spawn: Vec = { x: flipX(tpl.spawn.x), y: tpl.spawn.y }
  const exits: Vec[] = tpl.exits.map(ex => ({ x: flipX(ex.x), y: ex.y }))
  const enemies = tpl.enemies.map(e => ({ ...e, x: flipX(e.x) }))
  const targets: TargetEntity[] = tpl.targets.map(t => ({ ...t, x: flipX(t.x) }))
  const props: RoomProp[] = tpl.props.map(p => ({ ...p, x: flipX(p.x) }))
  const hazards: RoomHazard[] = tpl.hazards.map(h => {
    if (h.kind === 'conveyor') {
      return {
        ...h,
        x: worldW - (h.x + (h.width ?? 0)),
        vx: -(h.vx ?? 0)
      }
    }
    if (h.kind === 'laser') {
      return {
        ...h,
        x: flipX(h.x),
        x2: flipX(h.x2 ?? h.x)
      }
    }
    return {
      ...h,
      x: flipX(h.x)
    }
  })

  const flow: RoomFlow = tpl.flow === 'ltr' ? 'rtl' : tpl.flow === 'rtl' ? 'ltr' : tpl.flow

  return {
    ...tpl,
    grid,
    spawn,
    exits,
    enemies,
    targets,
    props,
    hazards,
    flow
  }
}

export function tileCenter(col: number, row: number): Vec {
  return { x: col * TILE_SIZE + TILE_SIZE / 2, y: row * TILE_SIZE + TILE_SIZE / 2 }
}

export function hashSeed(a: number, b: number, c: number): () => number {
  let s = (a * 73856093) ^ (b * 19349663) ^ (c * 83492791) ^ 0x9e3779b9
  s = s >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function fillRect(g: number[][], c0: number, r0: number, c1: number, r1: number, v: number): void {
  const rows = g.length
  const cols = g[0]?.length ?? 0
  for (let r = Math.max(0, r0); r <= Math.min(rows - 1, r1); r++) {
    for (let c = Math.max(0, c0); c <= Math.min(cols - 1, c1); c++) {
      g[r][c] = v
    }
  }
}

function makeBaseGrid(defaultTile = 2, cols = GRID_COLS, rows = GRID_ROWS): number[][] {
  return Array.from({ length: rows }, () => Array.from({ length: cols }, () => defaultTile))
}

function applyOctagon(g: number[][]): void {
  // Inspired by 游戏截图参考1~4.png: wide chamfered arena platform floating in nebula void
  fillRect(g, 2, 1, 27, 15, 0)
  // Top-left chamfer
  for (let i = 0; i < 4; i++) {
    fillRect(g, 2, 1 + i, 5 - i, 1 + i, 2)
    fillRect(g, 24 + i, 1 + i, 27, 1 + i, 2)
    fillRect(g, 2, 15 - i, 5 - i, 15 - i, 2)
    fillRect(g, 24 + i, 15 - i, 27, 15 - i, 2)
  }
  // Outer retaining rim walls at top center and edge pillars
  fillRect(g, 0, 0, GRID_COLS - 1, 0, 1)
  fillRect(g, 0, GRID_ROWS - 1, GRID_COLS - 1, GRID_ROWS - 1, 1)
  // Carve north exit stairs opening
  fillRect(g, 13, 0, 16, 1, 0)
}

function addCrystalBorderProps(props: RoomProp[], biome: BiomeId, rng: () => number): void {
  const c1 = biome === 'ring' ? 'crystal_pink' : biome === 'foundry' ? 'crystal_gold' : 'crystal_gold'
  const c2 = biome === 'ring' ? 'crystal_cyan' : biome === 'foundry' ? 'conduit' : 'lava_vent'
  props.push(
    { ...tileCenter(8, 1), kind: c1, variant: 0 },
    { ...tileCenter(21, 1), kind: c1, variant: 1 },
    { ...tileCenter(3, 11), kind: c2, variant: 0 },
    { ...tileCenter(26, 11), kind: c2, variant: 1 },
    { ...tileCenter(6, 14), kind: c1, variant: 2 },
    { ...tileCenter(23, 14), kind: c1, variant: 3 }
  )
  if (rng() > 0.4) {
    props.push({ ...tileCenter(10, 14), kind: 'crate' }, { ...tileCenter(19, 14), kind: 'crate' })
  }
}

export const BIOME_TITLES: Record<BiomeId, string[]> = {
  ring: ['断环遗址', '折光回廊', '静默祭坛', '星髓裂桥', '碎环观测台', '幽瞳圣域'],
  foundry: ['锈蚀星港', '熔炉栈道', '吊臂货舱', '高压总线', '废铁装配台', '锻炉之心'],
  corona: ['日冕裂谷', '灼热环渊', '赤曜断崖', '日珥浮台', '恒星熔渠', '吞噬者王座']
}

export const TEMPLATE_POOL_BY_BIOME: Record<BiomeId, string[]> = {
  ring: ['octagon_plaza', 'double_island', 'ring_courtyard', 'cross_bridges', 'tiered_sanctuary'],
  foundry: ['foundry_corridor', 'conveyor_bay', 'double_island', 'ring_courtyard', 'cross_bridges'],
  corona: ['corona_rift', 'broken_arc', 'cross_bridges', 'double_island', 'tiered_sanctuary']
}

function buildEnemyPack(
  chapter: number,
  index: number,
  slots: Vec[],
  rng: () => number,
  isLarge = false
): (Vec & { type: string; elite?: boolean })[] {
  const pool =
    chapter === 1
      ? ['crawler', 'crawler', 'spitter', 'spitter']
      : chapter === 2
        ? ['spider', 'spear', 'turret', 'prism', 'bomber']
        : ['spear', 'prism', 'bomber', 'mortar', 'shielder']
  const baseByChapter = chapter === 1 ? 3 : chapter === 2 ? 5 : 6
  const stepDiv = chapter === 1 ? 3 : 2
  const maxGrowth = chapter === 1 ? 3 : chapter === 2 ? 4 : 5
  const largeBonus = isLarge ? 2 : 0
  const count = baseByChapter + Math.min(maxGrowth, Math.floor(index / stepDiv)) + largeBonus
  const eliteCount =
    chapter <= 1
      ? 0
      : chapter === 2
        ? index === 0
          ? 0
          : isLarge || index >= 8
            ? 2
            : 1
        : isLarge || index >= 9
          ? 3
          : 2
  const out: (Vec & { type: string; elite?: boolean })[] = []
  for (let i = 0; i < count; i++) {
    const pos = slots[i % slots.length]
    const extra = i >= slots.length
    const angle = (i - slots.length) * 2.39996
    const x = extra ? pos.x + Math.round(Math.cos(angle) * 26) : pos.x
    const y = extra ? pos.y + Math.round(Math.sin(angle) * 26) : pos.y
    const type =
      chapter === 1 && i === 0
        ? 'crawler'
        : chapter === 1 && i === 1
          ? 'spitter'
          : i === 0 && index === 0
            ? 'crawler'
            : pool[Math.floor(rng() * pool.length)]
    const elite = i < eliteCount
    out.push(elite ? { x, y, type, elite: true } : { x, y, type })
  }
  return out
}

export function buildTemplate(
  templateId: string,
  biome: BiomeId,
  chapter: number,
  index: number,
  seed: number,
  isBossRoom: boolean
): TemplateOutput {
  const rng = hashSeed(seed, chapter * 97 + index, templateId.length * 31)
  const grid =
    templateId === 'forge_transport'
      ? makeBaseGrid(2, 48, 24)
      : templateId === 'spire_ascent'
        ? makeBaseGrid(2, 30, 32)
        : templateId === 'corona_l_bastion'
          ? makeBaseGrid(2, 42, 28)
          : makeBaseGrid(2)
  const props: RoomProp[] = []
  const hazards: RoomHazard[] = []
  const targets: TargetEntity[] = []
  let customTitle: string | undefined
  let isDoubleIsland = false
  let flow: RoomFlow = TEMPLATE_BASE_FLOW[templateId] ?? 'ltr'
  let objective: TemplateOutput['objective'] = 'clear'
  let spawn = tileCenter(7, 8)
  let exits: Vec[] = [tileCenter(14, 2), tileCenter(15, 2)]
  let enemySlots: Vec[] = [tileCenter(18, 5), tileCenter(21, 9), tileCenter(16, 12), tileCenter(22, 5), tileCenter(13, 12)]

  if (isBossRoom) {
    applyOctagon(grid)
    objective = 'titan'
    spawn = tileCenter(6, 8)
    exits = [tileCenter(14, 2)]
    addCrystalBorderProps(props, biome, rng)

    if (chapter === 1) {
      // 守门者·幽瞳: 4 shield power nodes around arena
      props.push({ ...tileCenter(5, 4), kind: 'obelisk' }, { ...tileCenter(24, 12), kind: 'obelisk' })
      const nodes = [
        tileCenter(10, 4),
        tileCenter(20, 4),
        tileCenter(10, 12),
        tileCenter(20, 12)
      ]
      nodes.forEach((p, i) => {
        targets.push({ id: `shield_node_${i}`, tag: 'node', x: p.x, y: p.y, hp: 90, radius: 16 })
      })
      targets.push({ id: 'boss_laser_ctrl', tag: 'laser_control', x: tileCenter(15, 3).x, y: tileCenter(15, 3).y, hp: 55, radius: 14 })
      enemySlots = [tileCenter(15, 8)]
      hazards.push({
        id: 'boss_laser_1',
        kind: 'laser',
        x: tileCenter(3, 8).x,
        y: tileCenter(3, 8).y,
        x2: tileCenter(26, 8).x,
        y2: tileCenter(26, 8).y,
        width: 10,
        periodMs: 6500,
        warnMs: 1300,
        activeMs: 1100,
        phaseMs: 2500
      })
    } else if (chapter === 2) {
      // 锻炉巨像: destructible left/right arms + plasma barrels
      fillRect(grid, 7, 5, 8, 6, 1)
      fillRect(grid, 21, 10, 22, 11, 1)
      props.push({ ...tileCenter(7, 5), kind: 'pillar' }, { ...tileCenter(21, 10), kind: 'pillar' })
      targets.push(
        { id: 'forge_arm_l', tag: 'boss_part', x: tileCenter(13, 6).x, y: tileCenter(13, 6).y, hp: 260, radius: 20 },
        { id: 'forge_arm_r', tag: 'boss_part', x: tileCenter(18, 6).x, y: tileCenter(18, 6).y, hp: 260, radius: 20 },
        { id: 'barrel_0', tag: 'barrel', x: tileCenter(10, 10).x, y: tileCenter(10, 10).y, hp: 30, radius: 14 },
        { id: 'barrel_1', tag: 'barrel', x: tileCenter(20, 4).x, y: tileCenter(20, 4).y, hp: 30, radius: 14 },
        { id: 'barrel_2', tag: 'barrel', x: tileCenter(19, 12).x, y: tileCenter(19, 12).x * 0 + tileCenter(19, 12).y, hp: 30, radius: 14 }
      )
      enemySlots = [tileCenter(15, 7)]
    } else {
      // 日冕吞噬者: fractured ring with lava pockets + periodic orbital bombardment
      fillRect(grid, 11, 6, 12, 7, 2)
      fillRect(grid, 17, 9, 18, 10, 2)
      fillRect(grid, 6, 11, 8, 12, 2)
      fillRect(grid, 21, 4, 23, 5, 2)
      props.push({ ...tileCenter(5, 4), kind: 'obelisk' }, { ...tileCenter(24, 12), kind: 'obelisk' })
      targets.push(
        { id: 'corona_core_0', tag: 'boss_part', x: tileCenter(15, 4).x, y: tileCenter(15, 4).y, hp: 220, radius: 18 },
        { id: 'corona_core_1', tag: 'boss_part', x: tileCenter(15, 12).x, y: tileCenter(15, 12).y, hp: 220, radius: 18 }
      )
      hazards.push({
        id: 'corona_bomb_0',
        kind: 'bombard',
        x: tileCenter(15, 8).x,
        y: tileCenter(15, 8).y,
        radius: 44,
        periodMs: 4200,
        warnMs: 1200,
        activeMs: 220,
        phaseMs: 0
      })
      enemySlots = [tileCenter(15, 8)]
    }

    return {
      id: `titan_ch${chapter}`,
      grid,
      spawn,
      enemies: [{ x: enemySlots[0].x, y: enemySlots[0].y, type: chapter === 1 ? 'warden' : chapter === 2 ? 'boss_forge' : 'boss_corona' }],
      targets,
      exits,
      hazards,
      props,
      isDoubleIsland: false,
      isBossRoom: true,
      flow: 'ltr',
      objective: 'titan'
    }
  }

  switch (templateId) {
    case 'double_island': {
      // Iconic dual-island bridge showcase room: broken chamfered outer cliffs expose deep orbital rings & nebula
      isDoubleIsland = true
      fillRect(grid, 0, 0, GRID_COLS - 1, 0, 1)
      fillRect(grid, 0, GRID_ROWS - 1, GRID_COLS - 1, GRID_ROWS - 1, 1)
      // Left island (cols 2..13) with stepped broken corners
      fillRect(grid, 2, 2, 13, 14, 0)
      fillRect(grid, 2, 2, 3, 2, 2); grid[3][2] = 2
      fillRect(grid, 2, 14, 3, 14, 2); grid[13][2] = 2
      // Right island (cols 16..27) with stepped broken corners
      fillRect(grid, 16, 2, 27, 14, 0)
      fillRect(grid, 26, 2, 27, 2, 2); grid[3][27] = 2
      fillRect(grid, 26, 14, 27, 14, 2); grid[13][27] = 2
      // Upper bridge & lower bridge (3 tiles wide each so BFS flowfield never snags corners)
      fillRect(grid, 14, 4, 15, 6, 0)
      fillRect(grid, 14, 10, 15, 12, 0)
      // North exit landing
      fillRect(grid, 13, 1, 16, 3, 0)
      fillRect(grid, 14, 3, 15, 4, 0)
      // Solid cover pillars aligned 1:1 with visual props
      grid[5][6] = 1
      grid[10][23] = 1
      grid[4][24] = 1
      props.push(
        { ...tileCenter(6, 5), kind: 'obelisk' },
        { ...tileCenter(23, 10), kind: 'obelisk' },
        { ...tileCenter(24, 4), kind: 'ruin_slab' },
        { ...tileCenter(4, 13), kind: 'pedestal' },
        { ...tileCenter(4, 3), kind: 'crystal_pink' },
        { ...tileCenter(25, 13), kind: 'crystal_cyan' },
        { ...tileCenter(3, 12), kind: 'crystal_cyan' },
        { ...tileCenter(25, 3), kind: 'crystal_pink' },
        { ...tileCenter(11, 2), kind: 'crystal_pink' },
        { ...tileCenter(18, 14), kind: 'crystal_gold' }
      )
      // Demo shield/power nodes on right island so players test cross-chasm shooting & node breaking
      objective = chapter === 1 && index === 1 ? 'nodes' : 'clear'
      targets.push(
        { id: `node_a_${index}`, tag: 'node', x: tileCenter(21, 5).x, y: tileCenter(21, 5).y, hp: 60, radius: 15 },
        { id: `node_b_${index}`, tag: 'node', x: tileCenter(21, 11).x, y: tileCenter(21, 11).y, hp: 60, radius: 15 },
        { id: `barrel_di_${index}`, tag: 'barrel', x: tileCenter(23, 8).x, y: tileCenter(23, 8).y, hp: 24, radius: 13 }
      )
      spawn = tileCenter(6, 8)
      exits = [tileCenter(14, 2), tileCenter(26, 8)]
      enemySlots = [
        tileCenter(22, 8),
        tileCenter(24, 5),
        tileCenter(24, 11),
        tileCenter(19, 8),
        tileCenter(20, 4),
        tileCenter(20, 12),
        tileCenter(25, 7),
        tileCenter(25, 10)
      ]
      break
    }

    case 'ring_courtyard': {
      applyOctagon(grid)
      // Central void hole with corner pillars
      fillRect(grid, 12, 6, 17, 10, 2)
      fillRect(grid, 8, 4, 8, 4, 1)
      fillRect(grid, 21, 4, 21, 4, 1)
      fillRect(grid, 8, 12, 8, 12, 1)
      fillRect(grid, 21, 12, 21, 12, 1)
      props.push(
        { ...tileCenter(8, 4), kind: 'pillar' },
        { ...tileCenter(21, 4), kind: 'ruin_slab' },
        { ...tileCenter(8, 12), kind: 'pedestal' },
        { ...tileCenter(21, 12), kind: 'pillar' }
      )
      addCrystalBorderProps(props, biome, rng)
      targets.push(
        { id: `barrel_rc_${index}_0`, tag: 'barrel', x: tileCenter(10, 10).x, y: tileCenter(10, 10).y, hp: 24, radius: 13 },
        { id: `barrel_rc_${index}_1`, tag: 'barrel', x: tileCenter(19, 10).x, y: tileCenter(19, 10).y, hp: 24, radius: 13 },
        { id: `grav_rc_${index}`, tag: 'gravity_device', x: tileCenter(15, 13).x, y: tileCenter(15, 13).y, hp: 160, radius: 15 }
      )
      flow = 'ttb'
      spawn = tileCenter(15, 3)
      exits = [tileCenter(10, 14), tileCenter(19, 14)]
      enemySlots = [
        tileCenter(9, 11),
        tileCenter(20, 11),
        tileCenter(15, 13),
        tileCenter(7, 8),
        tileCenter(22, 8),
        tileCenter(6, 10),
        tileCenter(23, 10),
        tileCenter(12, 13)
      ]
      break
    }

    case 'cross_bridges': {
      fillRect(grid, 0, 0, GRID_COLS - 1, 0, 1)
      fillRect(grid, 0, GRID_ROWS - 1, GRID_COLS - 1, GRID_ROWS - 1, 1)
      // Center platform
      fillRect(grid, 10, 5, 19, 11, 0)
      // Four wide arms
      fillRect(grid, 13, 1, 16, 15, 0)
      fillRect(grid, 2, 7, 27, 9, 0)
      // Side pods
      fillRect(grid, 2, 4, 5, 12, 0)
      fillRect(grid, 24, 4, 27, 12, 0)
      // Solid cover obelisks aligned 1:1 with visual props at central platform corners
      grid[5][10] = 1
      grid[11][19] = 1
      props.push(
        { ...tileCenter(10, 5), kind: 'obelisk' },
        { ...tileCenter(19, 11), kind: 'obelisk' },
        { ...tileCenter(3, 5), kind: 'ruin_slab' },
        { ...tileCenter(26, 11), kind: 'pedestal' },
        { ...tileCenter(3, 4), kind: 'crystal_pink' },
        { ...tileCenter(26, 12), kind: 'crystal_cyan' },
        { ...tileCenter(4, 12), kind: 'crystal_cyan' },
        { ...tileCenter(25, 4), kind: 'crystal_pink' }
      )
      targets.push(
        { id: `barrel_cross_${index}_0`, tag: 'barrel', x: tileCenter(16, 6).x, y: tileCenter(16, 6).y, hp: 24, radius: 13 },
        { id: `barrel_cross_${index}_1`, tag: 'barrel', x: tileCenter(17, 9).x, y: tileCenter(17, 9).y, hp: 24, radius: 13 },
        { id: `laser_ctrl_${index}`, tag: 'laser_control', x: tileCenter(13, 5).x, y: tileCenter(13, 5).y, hp: 35, radius: 14 }
      )
      hazards.push({
        id: `laser_cross_${index}`,
        kind: 'laser',
        x: tileCenter(13, 4).x,
        y: tileCenter(13, 4).y,
        x2: tileCenter(16, 4).x,
        y2: tileCenter(16, 4).y,
        width: 8,
        periodMs: 5600,
        warnMs: 1100,
        activeMs: 900,
        phaseMs: 1200
      })
      flow = 'center'
      spawn = tileCenter(15, 8)
      exits = [tileCenter(15, 2), tileCenter(26, 8)]
      enemySlots = [
        tileCenter(5, 8),
        tileCenter(24, 8),
        tileCenter(15, 2),
        tileCenter(15, 14),
        tileCenter(24, 6),
        tileCenter(4, 5),
        tileCenter(4, 11),
        tileCenter(25, 11)
      ]
      break
    }

    case 'tiered_sanctuary': {
      applyOctagon(grid)
      // Horizontal twin trenches separating upper/mid/lower lanes
      fillRect(grid, 7, 5, 11, 5, 2)
      fillRect(grid, 18, 5, 22, 5, 2)
      fillRect(grid, 7, 11, 11, 11, 2)
      fillRect(grid, 18, 11, 22, 11, 2)
      grid[8][10] = 1
      grid[8][19] = 1
      props.push(
        { ...tileCenter(10, 8), kind: 'obelisk' },
        { ...tileCenter(19, 8), kind: 'pedestal' },
        { ...tileCenter(6, 3), kind: 'ruin_slab' },
        { ...tileCenter(23, 13), kind: 'ruin_slab' }
      )
      addCrystalBorderProps(props, biome, rng)
      targets.push(
        { id: `barrel_tier_${index}_0`, tag: 'barrel', x: tileCenter(21, 4).x, y: tileCenter(21, 4).y, hp: 24, radius: 13 },
        { id: `barrel_tier_${index}_1`, tag: 'barrel', x: tileCenter(21, 12).x, y: tileCenter(21, 12).y, hp: 24, radius: 13 },
        { id: `laser_ctrl_tier_${index}`, tag: 'laser_control', x: tileCenter(12, 3).x, y: tileCenter(12, 3).y, hp: 35, radius: 14 }
      )
      hazards.push({
        id: `laser_tier_${index}`,
        kind: 'laser',
        x: tileCenter(12, 6).x,
        y: tileCenter(12, 6).y,
        x2: tileCenter(17, 6).x,
        y2: tileCenter(17, 6).y,
        width: 8,
        periodMs: 5800,
        warnMs: 1100,
        activeMs: 900,
        phaseMs: 900
      })
      flow = 'btt'
      spawn = tileCenter(15, 14)
      exits = [tileCenter(10, 2), tileCenter(19, 2)]
      enemySlots = [
        tileCenter(10, 4),
        tileCenter(19, 4),
        tileCenter(8, 8),
        tileCenter(21, 8),
        tileCenter(15, 3),
        tileCenter(6, 6),
        tileCenter(23, 6),
        tileCenter(15, 7)
      ]
      break
    }

    case 'foundry_corridor': {
      applyOctagon(grid)
      // Industrial zig-zag cover bulkheads
      fillRect(grid, 8, 2, 9, 6, 1)
      fillRect(grid, 14, 9, 15, 13, 1)
      fillRect(grid, 20, 2, 21, 6, 1)
      props.push(
        { ...tileCenter(8, 5), kind: 'pillar' },
        { ...tileCenter(14, 10), kind: 'pillar' },
        { ...tileCenter(20, 5), kind: 'pillar' },
        { ...tileCenter(4, 3), kind: 'foundry_pipe' },
        { ...tileCenter(6, 14), kind: 'foundry_gear' },
        { ...tileCenter(13, 3), kind: 'foundry_sign' },
        { ...tileCenter(17, 14), kind: 'foundry_barrier' },
        { ...tileCenter(25, 13), kind: 'foundry_container' }
      )
      targets.push(
        { id: `barrel_${index}_0`, tag: 'barrel', x: tileCenter(12, 5).x, y: tileCenter(12, 5).y, hp: 28, radius: 13 },
        { id: `barrel_${index}_1`, tag: 'barrel', x: tileCenter(18, 9).x, y: tileCenter(18, 9).y, hp: 28, radius: 13 },
        { id: `barrel_${index}_2`, tag: 'barrel', x: tileCenter(24, 6).x, y: tileCenter(24, 6).y, hp: 28, radius: 13 }
      )
      flow = 'diag'
      spawn = tileCenter(5, 13)
      exits = [tileCenter(16, 2), tileCenter(25, 5)]
      enemySlots = [
        tileCenter(12, 10),
        tileCenter(17, 7),
        tileCenter(23, 5),
        tileCenter(22, 11),
        tileCenter(15, 4),
        tileCenter(11, 5),
        tileCenter(18, 12),
        tileCenter(25, 8)
      ]
      break
    }

    case 'conveyor_bay': {
      applyOctagon(grid)
      // Visual & soft-push conveyor lanes (horizontal)
      hazards.push(
        {
          id: `conv_${index}_0`,
          kind: 'conveyor',
          x: 7 * TILE_SIZE,
          y: 5 * TILE_SIZE,
          width: 16 * TILE_SIZE,
          height: 2 * TILE_SIZE,
          vx: 55,
          vy: 0,
          periodMs: 1000,
          warnMs: 0,
          activeMs: 1000,
          phaseMs: 0
        },
        {
          id: `conv_${index}_1`,
          kind: 'conveyor',
          x: 7 * TILE_SIZE,
          y: 10 * TILE_SIZE,
          width: 16 * TILE_SIZE,
          height: 2 * TILE_SIZE,
          vx: -55,
          vy: 0,
          periodMs: 1000,
          warnMs: 0,
          activeMs: 1000,
          phaseMs: 0
        }
      )
      fillRect(grid, 14, 7, 15, 9, 2)
      targets.push(
        { id: `barrel_cb_${index}_0`, tag: 'barrel', x: tileCenter(11, 8).x, y: tileCenter(11, 8).y, hp: 28, radius: 13 },
        { id: `barrel_cb_${index}_1`, tag: 'barrel', x: tileCenter(18, 8).x, y: tileCenter(18, 8).y, hp: 28, radius: 13 }
      )
      addCrystalBorderProps(props, biome, rng)
      props.push(
        { ...tileCenter(5, 3), kind: 'foundry_container' },
        { ...tileCenter(24, 3), kind: 'foundry_pipe' },
        { ...tileCenter(7, 13), kind: 'foundry_sign' },
        { ...tileCenter(22, 13), kind: 'foundry_gear' },
        { ...tileCenter(12, 3), kind: 'foundry_barrier' }
      )
      flow = 'ttb'
      spawn = tileCenter(15, 2)
      exits = [tileCenter(10, 14), tileCenter(19, 14)]
      enemySlots = [
        tileCenter(8, 12),
        tileCenter(21, 12),
        tileCenter(15, 13),
        tileCenter(9, 8),
        tileCenter(20, 8),
        tileCenter(6, 10),
        tileCenter(23, 10),
        tileCenter(15, 11)
      ]
      break
    }

    case 'corona_rift': {
      applyOctagon(grid)
      // Dramatic diagonal lava fissure pockets (keep SW spawn open)
      fillRect(grid, 10, 4, 12, 6, 2)
      fillRect(grid, 16, 10, 19, 12, 2)
      fillRect(grid, 22, 3, 24, 4, 2)
      fillRect(grid, 5, 3, 7, 4, 2)
      props.push(
        { ...tileCenter(7, 4), kind: 'corona_magma_pillar' },
        { ...tileCenter(22, 12), kind: 'corona_obsidian' },
        { ...tileCenter(10, 12), kind: 'lava_vent' },
        { ...tileCenter(20, 4), kind: 'lava_vent' },
        { ...tileCenter(4, 14), kind: 'corona_wreckage' },
        { ...tileCenter(15, 3), kind: 'corona_brazier' },
        { ...tileCenter(25, 11), kind: 'corona_shard' }
      )
      hazards.push(
        {
          id: `bomb_${index}_0`,
          kind: 'bombard',
          x: tileCenter(15, 6).x,
          y: tileCenter(15, 6).y,
          radius: 40,
          periodMs: 4600,
          warnMs: 1200,
          activeMs: 220,
          phaseMs: 600
        },
        {
          id: `bomb_${index}_1`,
          kind: 'bombard',
          x: tileCenter(20, 9).x,
          y: tileCenter(20, 9).y,
          radius: 40,
          periodMs: 4600,
          warnMs: 1200,
          activeMs: 220,
          phaseMs: 2900
        }
      )
      flow = 'diag'
      spawn = tileCenter(5, 12)
      exits = [tileCenter(16, 2), tileCenter(25, 6)]
      enemySlots = [
        tileCenter(14, 9),
        tileCenter(20, 6),
        tileCenter(23, 9),
        tileCenter(17, 4),
        tileCenter(12, 6),
        tileCenter(9, 8),
        tileCenter(24, 6),
        tileCenter(18, 13)
      ]
      break
    }

    case 'broken_arc': {
      fillRect(grid, 0, 0, GRID_COLS - 1, 0, 1)
      fillRect(grid, 0, GRID_ROWS - 1, GRID_COLS - 1, GRID_ROWS - 1, 1)
      // Arc-shaped island around a huge central star pit
      fillRect(grid, 3, 2, 26, 14, 0)
      fillRect(grid, 9, 5, 20, 11, 2)
      // Two narrow stepping slabs into the center
      fillRect(grid, 13, 5, 16, 11, 0)
      fillRect(grid, 14, 7, 15, 9, 2)
      props.push(
        { ...tileCenter(5, 3), kind: 'corona_shard' },
        { ...tileCenter(24, 3), kind: 'corona_obsidian' },
        { ...tileCenter(5, 13), kind: 'lava_vent' },
        { ...tileCenter(24, 13), kind: 'corona_wreckage' },
        { ...tileCenter(10, 3), kind: 'corona_brazier' },
        { ...tileCenter(19, 13), kind: 'corona_magma_pillar' }
      )
      hazards.push({
        id: `bomb_arc_${index}`,
        kind: 'bombard',
        x: tileCenter(15, 3).x,
        y: tileCenter(15, 3).y,
        radius: 38,
        periodMs: 4000,
        warnMs: 1100,
        activeMs: 220,
        phaseMs: 400
      })
      flow = 'rtl'
      spawn = tileCenter(24, 8)
      exits = [tileCenter(4, 8), tileCenter(15, 2)]
      enemySlots = [
        tileCenter(6, 8),
        tileCenter(15, 3),
        tileCenter(15, 13),
        tileCenter(7, 4),
        tileCenter(7, 12),
        tileCenter(5, 6),
        tileCenter(5, 10),
        tileCenter(11, 3)
      ]
      break
    }

    case 'spire_ascent': {
      // Vertical scrolling 30x32 tower room (btt: south -> north)
      customTitle = '星塔阶廊'
      flow = 'btt'
      fillRect(grid, 0, 0, 29, 0, 1)
      fillRect(grid, 0, 31, 29, 31, 1)

      // South landing platform
      fillRect(grid, 7, 24, 22, 30, 0)
      grid[24][7] = 2
      grid[24][22] = 2
      grid[30][7] = 2
      grid[30][22] = 2
      grid[26][11] = 1
      grid[26][18] = 1

      // Mid twin-lane climb (west direct stair gated by laser, east flank walkway)
      fillRect(grid, 5, 11, 12, 23, 0)
      fillRect(grid, 17, 11, 25, 23, 0)
      // Cross connector bridge between west & east lanes
      fillRect(grid, 13, 19, 16, 20, 0)
      // Cover pillars on east flank
      grid[15][21] = 1
      grid[17][22] = 1

      // Periodic laser sealing west direct lane
      hazards.push({
        id: `spire_laser_${index}`,
        kind: 'laser',
        x: 5 * TILE_SIZE + 4,
        y: tileCenter(5, 17).y,
        x2: 13 * TILE_SIZE - 4,
        y2: tileCenter(12, 17).y,
        width: 10,
        periodMs: 4800,
        warnMs: 1100,
        activeMs: 1400,
        phaseMs: 2400
      })

      // North sanctuary hall
      fillRect(grid, 4, 2, 25, 10, 0)
      fillRect(grid, 4, 2, 5, 2, 2); grid[3][4] = 2
      fillRect(grid, 24, 2, 25, 2, 2); grid[3][25] = 2
      grid[7][9] = 1
      grid[7][20] = 1

      targets.push(
        { id: `spire_laser_ctrl_${index}`, tag: 'laser_control', x: tileCenter(11, 14).x, y: tileCenter(11, 14).y, hp: 45, radius: 15 },
        { id: `spire_grav_${index}`, tag: 'gravity_device', x: tileCenter(15, 6).x, y: tileCenter(15, 6).y, hp: 160, radius: 15 },
        { id: `spire_barrel_${index}_0`, tag: 'barrel', x: tileCenter(19, 15).x, y: tileCenter(19, 15).y, hp: 26, radius: 13 },
        { id: `spire_barrel_${index}_1`, tag: 'barrel', x: tileCenter(10, 6).x, y: tileCenter(10, 6).y, hp: 26, radius: 13 }
      )

      props.push(
        { ...tileCenter(11, 26), kind: 'obelisk' },
        { ...tileCenter(18, 26), kind: 'obelisk' },
        { ...tileCenter(21, 15), kind: 'pillar' },
        { ...tileCenter(22, 17), kind: 'pillar' },
        { ...tileCenter(9, 7), kind: 'obelisk' },
        { ...tileCenter(20, 7), kind: 'obelisk' },
        { ...tileCenter(8, 29), kind: 'crystal_cyan' },
        { ...tileCenter(21, 29), kind: 'crystal_pink' },
        { ...tileCenter(24, 12), kind: 'crystal_pink' },
        { ...tileCenter(6, 22), kind: 'crystal_cyan' },
        { ...tileCenter(5, 9), kind: 'crystal_cyan' },
        { ...tileCenter(24, 9), kind: 'crystal_pink' },
        { ...tileCenter(15, 29), kind: 'pedestal' },
        { ...tileCenter(24, 21), kind: 'crate' },
        { ...tileCenter(6, 12), kind: 'crate' }
      )

      spawn = tileCenter(15, 28)
      exits = [tileCenter(9, 2), tileCenter(20, 2)]
      enemySlots = [
        tileCenter(8, 20),
        tileCenter(21, 20),
        tileCenter(20, 13),
        tileCenter(8, 13),
        tileCenter(15, 8),
        tileCenter(12, 4),
        tileCenter(18, 4),
        tileCenter(10, 16),
        tileCenter(22, 16),
        tileCenter(15, 3)
      ]
      break
    }

    case 'corona_l_bastion': {
      // L-shaped scrolling 42x28 bastion (diag: NW -> SW -> SE)
      customTitle = '日冕折翼堡'
      flow = 'diag'
      fillRect(grid, 0, 0, 41, 0, 1)
      fillRect(grid, 0, 27, 41, 27, 1)

      // NW entry terrace
      fillRect(grid, 3, 2, 14, 10, 0)
      grid[2][3] = 2
      grid[2][14] = 2
      grid[7][6] = 1
      grid[7][11] = 1

      // West vertical rift corridor leading south
      fillRect(grid, 4, 11, 13, 24, 0)
      fillRect(grid, 8, 15, 9, 16, 2)
      grid[13][11] = 1

      // SW corner plaza
      fillRect(grid, 3, 19, 16, 25, 0)
      grid[25][3] = 2
      grid[25][16] = 2
      grid[22][7] = 1

      // Twin bridges east into SE corona hall
      fillRect(grid, 17, 19, 20, 20, 0)
      fillRect(grid, 17, 23, 20, 24, 0)

      // SE corona hall (NE quadrant stays open void/lava abyss)
      fillRect(grid, 21, 14, 39, 25, 0)
      fillRect(grid, 38, 14, 39, 14, 2)
      grid[14][21] = 2
      fillRect(grid, 28, 18, 30, 19, 2)
      grid[17][25] = 1
      grid[22][33] = 1

      hazards.push(
        {
          id: `bastion_bomb_${index}_0`,
          kind: 'bombard',
          x: tileCenter(10, 19).x,
          y: tileCenter(10, 19).y,
          radius: 40,
          periodMs: 4400,
          warnMs: 1200,
          activeMs: 220,
          phaseMs: 500
        },
        {
          id: `bastion_bomb_${index}_1`,
          kind: 'bombard',
          x: tileCenter(29, 21).x,
          y: tileCenter(29, 21).y,
          radius: 42,
          periodMs: 4400,
          warnMs: 1200,
          activeMs: 220,
          phaseMs: 2600
        }
      )

      targets.push(
        { id: `bastion_barrel_${index}_0`, tag: 'barrel', x: tileCenter(11, 16).x, y: tileCenter(11, 16).y, hp: 28, radius: 13 },
        { id: `bastion_barrel_${index}_1`, tag: 'barrel', x: tileCenter(24, 21).x, y: tileCenter(24, 21).y, hp: 28, radius: 13 },
        { id: `bastion_barrel_${index}_2`, tag: 'barrel', x: tileCenter(34, 18).x, y: tileCenter(34, 18).y, hp: 28, radius: 13 }
      )

      props.push(
        { ...tileCenter(6, 7), kind: 'corona_magma_pillar' },
        { ...tileCenter(11, 7), kind: 'corona_obsidian' },
        { ...tileCenter(11, 13), kind: 'pillar' },
        { ...tileCenter(7, 22), kind: 'corona_magma_pillar' },
        { ...tileCenter(25, 17), kind: 'corona_obsidian' },
        { ...tileCenter(33, 22), kind: 'pillar' },
        { ...tileCenter(4, 3), kind: 'corona_shard' },
        { ...tileCenter(13, 9), kind: 'lava_vent' },
        { ...tileCenter(5, 24), kind: 'lava_vent' },
        { ...tileCenter(22, 15), kind: 'corona_brazier' },
        { ...tileCenter(37, 24), kind: 'lava_vent' },
        { ...tileCenter(37, 15), kind: 'corona_shard' },
        { ...tileCenter(15, 24), kind: 'corona_wreckage' },
        { ...tileCenter(26, 24), kind: 'corona_brazier' }
      )

      spawn = tileCenter(8, 5)
      exits = [tileCenter(38, 17), tileCenter(31, 25)]
      enemySlots = [
        tileCenter(6, 15),
        tileCenter(11, 20),
        tileCenter(13, 22),
        tileCenter(24, 16),
        tileCenter(26, 22),
        tileCenter(34, 17),
        tileCenter(35, 22),
        tileCenter(9, 12),
        tileCenter(28, 16),
        tileCenter(32, 23)
      ]
      break
    }

    case 'forge_transport': {
      // Fixed 48x24 scrolling foundry box-garden (chapter=2, index=3)
      customTitle = '锻炉运输场'
      fillRect(grid, 0, 0, 47, 0, 1)
      fillRect(grid, 0, 23, 47, 23, 1)

      // West Entry Dock
      fillRect(grid, 2, 8, 12, 18, 0)
      grid[8][2] = 2
      grid[17][2] = 2
      fillRect(grid, 2, 18, 3, 18, 2)
      grid[10][9] = 1
      grid[14][9] = 1

      // Route A: Direct Short Bridge (3 tiles wide, sealed by periodic laser fence)
      fillRect(grid, 13, 11, 18, 13, 0)
      hazards.push({
        id: `forge_bridge_laser_${index}`,
        kind: 'laser',
        x: tileCenter(15, 11).x,
        y: 11 * TILE_SIZE + 4,
        x2: tileCenter(15, 13).x,
        y2: 14 * TILE_SIZE - 4,
        width: 10,
        periodMs: 4800,
        warnMs: 1100,
        activeMs: 1500,
        phaseMs: 2600
      })

      // Central Foundry Loading Bay
      fillRect(grid, 19, 9, 33, 19, 0)
      grid[19][19] = 2
      grid[19][33] = 2
      // Anti-cheese wall west of laser controller so entry dock cannot snipe it directly
      fillRect(grid, 21, 9, 21, 11, 1)
      grid[12][28] = 1
      grid[14][31] = 1
      hazards.push({
        id: `forge_conv_${index}`,
        kind: 'conveyor',
        x: 22 * TILE_SIZE,
        y: 16 * TILE_SIZE,
        width: 10 * TILE_SIZE,
        height: 2 * TILE_SIZE,
        vx: 56,
        vy: 0,
        periodMs: 1000,
        warnMs: 0,
        activeMs: 1000,
        phaseMs: 0
      })

      // Route B: North Flank Catwalk & Overlook (shoot across chasm rows 6..8 to disable laser)
      fillRect(grid, 6, 6, 8, 7, 0)
      fillRect(grid, 6, 3, 36, 5, 0)
      fillRect(grid, 27, 2, 33, 6, 0)
      grid[3][30] = 1

      // East Connector Bridge & Convergence Plaza
      fillRect(grid, 34, 12, 36, 15, 0)
      fillRect(grid, 37, 3, 45, 20, 0)
      fillRect(grid, 43, 3, 45, 3, 2)
      fillRect(grid, 44, 4, 45, 4, 2)
      grid[5][45] = 2
      fillRect(grid, 43, 20, 45, 20, 2)
      fillRect(grid, 44, 19, 45, 19, 2)
      grid[18][45] = 2
      grid[20][37] = 2
      // Interior foundry pit & symmetric cover pillars
      fillRect(grid, 39, 11, 40, 12, 2)
      grid[7][39] = 1
      grid[16][39] = 1

      // Interactive targets: laser control node + 3 explosive barrels
      targets.push(
        { id: `forge_laser_ctrl_${index}`, tag: 'laser_control', x: tileCenter(23, 10).x, y: tileCenter(23, 10).y, hp: 45, radius: 15 },
        { id: `forge_barrel_${index}_0`, tag: 'barrel', x: tileCenter(26, 13).x, y: tileCenter(26, 13).y, hp: 28, radius: 13 },
        { id: `forge_barrel_${index}_1`, tag: 'barrel', x: tileCenter(31, 4).x, y: tileCenter(31, 4).y, hp: 28, radius: 13 },
        { id: `forge_barrel_${index}_2`, tag: 'barrel', x: tileCenter(41, 11).x, y: tileCenter(41, 11).y, hp: 28, radius: 13 }
      )

      // 1:1 visual props aligned with solid cover walls + perimeter accents
      props.push(
        { ...tileCenter(9, 10), kind: 'pillar' },
        { ...tileCenter(9, 14), kind: 'pillar' },
        { ...tileCenter(21, 9), kind: 'pillar' },
        { ...tileCenter(21, 10), kind: 'conduit' },
        { ...tileCenter(21, 11), kind: 'pillar' },
        { ...tileCenter(28, 12), kind: 'pillar' },
        { ...tileCenter(31, 14), kind: 'pillar' },
        { ...tileCenter(30, 3), kind: 'pillar' },
        { ...tileCenter(39, 7), kind: 'pillar' },
        { ...tileCenter(39, 16), kind: 'pillar' },
        { ...tileCenter(3, 9), kind: 'foundry_container' },
        { ...tileCenter(11, 16), kind: 'foundry_barrier' },
        { ...tileCenter(27, 2), kind: 'foundry_gear' },
        { ...tileCenter(43, 17), kind: 'foundry_container' },
        { ...tileCenter(4, 17), kind: 'foundry_pipe' },
        { ...tileCenter(20, 18), kind: 'foundry_sign' },
        { ...tileCenter(38, 4), kind: 'foundry_pipe' },
        { ...tileCenter(38, 19), kind: 'foundry_gear' },
        { ...tileCenter(11, 9), kind: 'conduit' },
        { ...tileCenter(32, 18), kind: 'conduit' },
        { ...tileCenter(43, 6), kind: 'conduit' }
      )

      spawn = tileCenter(6, 12)
      exits = [tileCenter(44, 8), tileCenter(44, 15)]
      enemySlots = [
        tileCenter(25, 13),
        tileCenter(29, 5),
        tileCenter(30, 15),
        tileCenter(42, 8),
        tileCenter(42, 15),
        tileCenter(33, 13),
        tileCenter(41, 13),
        tileCenter(23, 15),
        tileCenter(32, 4),
        tileCenter(42, 11)
      ]
      break
    }

    case 'octagon_plaza':
    default: {
      applyOctagon(grid)
      // Classic 4-landmark composition inspired by 游戏截图参考1.png, collisions 1:1 aligned with visuals
      grid[4][7] = 1
      grid[4][22] = 1
      grid[12][7] = 1
      grid[12][22] = 1
      props.push(
        { ...tileCenter(7, 4), kind: 'obelisk' },
        { ...tileCenter(22, 4), kind: 'ruin_slab' },
        { ...tileCenter(7, 12), kind: 'pedestal' },
        { ...tileCenter(22, 12), kind: 'obelisk' }
      )
      addCrystalBorderProps(props, biome, rng)
      props.push(
        { ...tileCenter(3, 6), kind: 'crystal_pink' },
        { ...tileCenter(26, 6), kind: 'crystal_cyan' }
      )
      targets.push(
        { id: `barrel_oct_${index}_0`, tag: 'barrel', x: tileCenter(18, 6).x, y: tileCenter(18, 6).y, hp: 24, radius: 13 },
        { id: `barrel_oct_${index}_1`, tag: 'barrel', x: tileCenter(19, 8).x, y: tileCenter(19, 8).y, hp: 24, radius: 13 },
        { id: `grav_oct_${index}`, tag: 'gravity_device', x: tileCenter(15, 8).x, y: tileCenter(15, 8).y, hp: 160, radius: 15 }
      )
      flow = 'btt'
      spawn = tileCenter(15, 13)
      exits = [tileCenter(11, 2), tileCenter(18, 2)]
      enemySlots = [
        tileCenter(11, 4),
        tileCenter(18, 4),
        tileCenter(15, 3),
        tileCenter(9, 6),
        tileCenter(20, 6),
        tileCenter(7, 8),
        tileCenter(22, 8),
        tileCenter(15, 6)
      ]
      break
    }
  }

  const isLarge =
    templateId === 'forge_transport' ||
    templateId === 'spire_ascent' ||
    templateId === 'corona_l_bastion'

  return {
    id: templateId,
    title: customTitle,
    grid,
    spawn,
    enemies: buildEnemyPack(chapter, index, enemySlots, rng, isLarge),
    targets,
    exits,
    hazards,
    props,
    isDoubleIsland,
    isBossRoom: false,
    flow,
    objective
  }
}
