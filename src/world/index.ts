import { drawAiSpriteIfReady, getAiSpriteImage, isAiSpriteReady, type AiSpriteKey } from '../assets/aiSprites'
import { getPlayerSpriteImage } from '../assets/playerSprite'
import type { TargetEntity, Vec, WarningZone } from '../contracts'
import { fx as defaultFx } from '../fx'
import {
  BIOME_TITLES,
  CROP_TOP,
  GRID_COLS,
  GRID_ROWS,
  MIRRORABLE_TEMPLATES,
  TEMPLATE_POOL_BY_BIOME,
  TILE_SIZE,
  VIEWPORT_H,
  VIEWPORT_W,
  WORLD_H,
  WORLD_W,
  buildTemplate,
  hashSeed,
  mirrorTemplateHorizontal,
  resolveFlow,
  tileCenter
} from './templates'
import type {
  BiomeId,
  DoorKind,
  DoorOption,
  FinishRoomResult,
  RenderBoss,
  RenderEnemy,
  RenderProjectile,
  RoomFlow,
  RoomHazard,
  RoomProp,
  WorldRenderView,
  WorldRoom,
  WorldStepContext,
  WorldStepOutput
} from './types'

export { TILE_SIZE, GRID_COLS, GRID_ROWS, WORLD_W, WORLD_H, VIEWPORT_W, VIEWPORT_H }
export type {
  BiomeId,
  DoorKind,
  DoorOption,
  FinishRoomResult,
  RenderBoss,
  RenderEnemy,
  RenderPickup,
  RenderPlayer,
  RenderProjectile,
  RoomFlow,
  RoomHazard,
  RoomProp,
  WorldRenderView,
  WorldRoom,
  WorldStepContext,
  WorldStepOutput
} from './types'

interface Palette {
  bgTop: string
  bgBot: string
  nebulaA: string
  nebulaB: string
  ringDark: string
  floorBase: string
  floorAlt: string
  floorEdge: string
  cliffDark: string
  cliffMid: string
  circuit: string
  circuitGlow: string
  pitFill: string
  pitRim: string
  accent: string
  accent2: string
  crystalMain: string
  crystalHi: string
}

const PALETTES: Record<BiomeId, Palette> = {
  ring: {
    bgTop: '#160c2c',
    bgBot: '#291142',
    nebulaA: 'rgba(186, 56, 178, 0.36)',
    nebulaB: 'rgba(72, 224, 255, 0.14)',
    ringDark: '#2c1747',
    floorBase: '#214d6c',
    floorAlt: '#245374',
    floorEdge: 'rgba(18, 42, 62, 0.34)',
    cliffDark: '#100c20',
    cliffMid: '#242038',
    circuit: '#35dfff',
    circuitGlow: 'rgba(53, 223, 255, 0.35)',
    pitFill: '#120821',
    pitRim: '#3a7a9f',
    accent: '#49f2ff',
    accent2: '#ff4cc9',
    crystalMain: '#d94bff',
    crystalHi: '#6cf6ff'
  },
  foundry: {
    bgTop: '#1b141a',
    bgBot: '#332021',
    nebulaA: 'rgba(220, 128, 42, 0.28)',
    nebulaB: 'rgba(128, 70, 52, 0.22)',
    ringDark: '#312122',
    floorBase: '#42383f',
    floorAlt: '#483d44',
    floorEdge: 'rgba(34, 27, 32, 0.34)',
    cliffDark: '#140f14',
    cliffMid: '#31262b',
    circuit: '#ffb84d',
    circuitGlow: 'rgba(255, 184, 77, 0.35)',
    pitFill: '#171012',
    pitRim: '#8d6c4d',
    accent: '#ffbf47',
    accent2: '#ff6b42',
    crystalMain: '#ff9d2e',
    crystalHi: '#fff08a'
  },
  corona: {
    bgTop: '#240f26',
    bgBot: '#4d1930',
    nebulaA: 'rgba(240, 88, 66, 0.38)',
    nebulaB: 'rgba(255, 184, 62, 0.18)',
    ringDark: '#3d1730',
    floorBase: '#56334c',
    floorAlt: '#5e3853',
    floorEdge: 'rgba(42, 22, 38, 0.34)',
    cliffDark: '#1a0b17',
    cliffMid: '#3f2234',
    circuit: '#ffad4d',
    circuitGlow: 'rgba(255, 130, 62, 0.4)',
    pitFill: '#9e2420',
    pitRim: '#ff8a47',
    accent: '#ffd166',
    accent2: '#ff4e5f',
    crystalMain: '#ffba42',
    crystalHi: '#7ef9ff'
  }
}

const BOSS_INDEX_BY_CHAPTER: Record<number, number> = { 1: 11, 2: 13, 3: 15 }
const DOOR_LABELS: Record<DoorKind, string> = {
  chip: '芯片',
  fragment: '碎片',
  relic: '奇物',
  shop: '维修',
  event: '奇遇',
  boss: '泰坦',
  next_chapter: '下一章'
}
const DOOR_COLORS: Record<DoorKind, string> = {
  chip: '#4df4ff',
  fragment: '#ffd166',
  relic: '#c47bff',
  shop: '#5cf29c',
  event: '#ff6bc8',
  boss: '#ff4e5f',
  next_chapter: '#ffd166'
}

function isBossType(type: string): boolean {
  const t = type.toLowerCase()
  return t === 'warden' || t === 'titan' || t === 'boss' || t === 'eye' || t === 'youtong' || t.startsWith('boss_')
}

function isNodeTag(tag: string): boolean {
  return tag === 'node' || tag === 'shield_node'
}

function isLaserControlTag(tag: string): boolean {
  return /laser|control|gate/i.test(tag)
}

function isGravityTag(tag: string): boolean {
  return /grav/i.test(tag)
}

function isHazardDisabled(h: RoomHazard): boolean {
  return h.periodMs >= 1e8 || h.activeMs <= 0
}

export function chapterToBiome(chapter: number): BiomeId {
  if (chapter <= 1) return 'ring'
  if (chapter === 2) return 'foundry'
  return 'corona'
}

function gridCols(grid: number[][]): number {
  return grid[0]?.length ?? GRID_COLS
}

function gridRows(grid: number[][]): number {
  return grid.length || GRID_ROWS
}

function tileAt(grid: number[][], col: number, row: number): number {
  const rows = gridRows(grid)
  const cols = gridCols(grid)
  if (row < 0 || row >= rows || col < 0 || col >= cols) return 1
  return grid[row][col]
}

function findNearestFloorTile(grid: number[][], startCol: number, startRow: number): { col: number; row: number } {
  const cols = gridCols(grid)
  const rows = gridRows(grid)
  const seen = new Set<string>()
  const q: { col: number; row: number }[] = [{ col: startCol, row: startRow }]
  seen.add(`${startCol},${startRow}`)
  while (q.length) {
    const cur = q.shift()!
    if (tileAt(grid, cur.col, cur.row) === 0) return cur
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nc = cur.col + dc
      const nr = cur.row + dr
      if (nc < 1 || nc >= cols - 1 || nr < 1 || nr >= rows - 1) continue
      const k = `${nc},${nr}`
      if (!seen.has(k)) {
        seen.add(k)
        q.push({ col: nc, row: nr })
      }
    }
  }
  return { col: Math.floor(cols / 2), row: Math.floor(rows / 2) }
}

function ensureWalkableConnectivity(
  grid: number[][],
  spawn: Vec,
  exits: Vec[],
  targets: TargetEntity[],
  enemies: (Vec & { type: string })[]
): void {
  const cols = gridCols(grid)
  const rows = gridRows(grid)
  const sc = Math.max(0, Math.min(cols - 1, Math.floor(spawn.x / TILE_SIZE)))
  const sr = Math.max(0, Math.min(rows - 1, Math.floor(spawn.y / TILE_SIZE)))
  if (tileAt(grid, sc, sr) !== 0) {
    const nf = findNearestFloorTile(grid, sc, sr)
    spawn.x = tileCenter(nf.col, nf.row).x
    spawn.y = tileCenter(nf.col, nf.row).y
  }

  const reachable = new Uint8Array(cols * rows)
  const computeReachable = () => {
    reachable.fill(0)
    const c0 = Math.floor(spawn.x / TILE_SIZE)
    const r0 = Math.floor(spawn.y / TILE_SIZE)
    const q: number[] = [r0 * cols + c0]
    reachable[r0 * cols + c0] = 1
    while (q.length) {
      const idx = q.shift()!
      const r = Math.floor(idx / cols)
      const c = idx % cols
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = c + dc
        const nr = r + dr
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue
        const nIdx = nr * cols + nc
        if (!reachable[nIdx] && grid[nr][nc] === 0) {
          reachable[nIdx] = 1
          q.push(nIdx)
        }
      }
    }
  }

  const carveBridge = (from: Vec, to: Vec) => {
    let c = Math.floor(from.x / TILE_SIZE)
    let r = Math.floor(from.y / TILE_SIZE)
    const tc = Math.floor(to.x / TILE_SIZE)
    const tr = Math.floor(to.y / TILE_SIZE)
    while (c !== tc) {
      grid[r][c] = 0
      if (r + 1 < rows - 1) grid[r + 1][c] = 0
      c += c < tc ? 1 : -1
    }
    while (r !== tr) {
      grid[r][c] = 0
      if (c + 1 < cols - 1) grid[r][c + 1] = 0
      r += r < tr ? 1 : -1
    }
    grid[tr][tc] = 0
  }

  computeReachable()
  for (const ex of exits) {
    const ec = Math.max(0, Math.min(cols - 1, Math.floor(ex.x / TILE_SIZE)))
    const er = Math.max(0, Math.min(rows - 1, Math.floor(ex.y / TILE_SIZE)))
    if (!reachable[er * cols + ec]) {
      carveBridge(spawn, ex)
      computeReachable()
    }
  }

  const safeR = 12
  const isEnemyPosSafe = (x: number, y: number): boolean => {
    const isFloorAt = (px: number, py: number): boolean => {
      const c = Math.floor(px / TILE_SIZE)
      const r = Math.floor(py / TILE_SIZE)
      return c >= 0 && c < cols && r >= 0 && r < rows && grid[r][c] === 0 && reachable[r * cols + c] === 1
    }
    if (!isFloorAt(x, y)) return false
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4
      if (!isFloorAt(x + Math.cos(a) * safeR, y + Math.sin(a) * safeR)) return false
    }
    return true
  }

  const findNearestSafeEnemyTile = (startCol: number, startRow: number): { col: number; row: number } => {
    const seen = new Set<string>()
    const q: { col: number; row: number }[] = [{ col: startCol, row: startRow }]
    seen.add(`${startCol},${startRow}`)
    while (q.length) {
      const cur = q.shift()!
      const p = tileCenter(cur.col, cur.row)
      if (isEnemyPosSafe(p.x, p.y)) return cur
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = cur.col + dc
        const nr = cur.row + dr
        if (nc < 1 || nc >= cols - 1 || nr < 1 || nr >= rows - 1) continue
        const k = `${nc},${nr}`
        if (!seen.has(k)) {
          seen.add(k)
          q.push({ col: nc, row: nr })
        }
      }
    }
    return findNearestFloorTile(grid, startCol, startRow)
  }

  for (const e of enemies) {
    if (isBossType(e.type)) continue
    const ec = Math.max(1, Math.min(cols - 2, Math.floor(e.x / TILE_SIZE)))
    const er = Math.max(1, Math.min(rows - 2, Math.floor(e.y / TILE_SIZE)))
    if (!isEnemyPosSafe(e.x, e.y)) {
      const centered = tileCenter(ec, er)
      if (isEnemyPosSafe(centered.x, centered.y)) {
        e.x = centered.x
        e.y = centered.y
      } else {
        const nf = findNearestSafeEnemyTile(ec, er)
        const p = tileCenter(nf.col, nf.row)
        e.x = p.x
        e.y = p.y
      }
    }
  }

  for (const t of targets) {
    const tc = Math.max(1, Math.min(cols - 2, Math.floor(t.x / TILE_SIZE)))
    const tr = Math.max(1, Math.min(rows - 2, Math.floor(t.y / TILE_SIZE)))
    if (grid[tr][tc] === 1) {
      const nf = findNearestFloorTile(grid, tc, tr)
      const p = tileCenter(nf.col, nf.row)
      t.x = p.x
      t.y = p.y
    }
  }
}

interface RoomPlan {
  templateId: string
  mirrorX: boolean
  flow: RoomFlow
}

function getFixedTemplate(chapter: number, index: number): string | null {
  if (chapter === 1 && index === 0) return 'double_island'
  if (chapter === 1 && index === 1) return 'octagon_plaza'
  if (chapter === 1 && index === 2) return 'cross_bridges'
  if (chapter === 1 && index === 5) return 'spire_ascent'
  if (chapter === 2 && index === 3) return 'forge_transport'
  if (chapter === 3 && index === 4) return 'corona_l_bastion'
  return null
}

function pickRoomPlan(seed: number, chapter: number, index: number, biome: BiomeId): RoomPlan {
  const pool = TEMPLATE_POOL_BY_BIOME[biome]
  let prevId = ''
  let beforePrevId = ''
  let prevFlow: RoomFlow | null = null
  let chosen: RoomPlan = { templateId: pool[0], mirrorX: false, flow: resolveFlow(pool[0], false) }

  for (let i = 0; i <= index; i++) {
    const fixed = getFixedTemplate(chapter, i)
    let nextId: string
    let nextMirror = false
    let nextFlow: RoomFlow

    if (fixed) {
      nextId = fixed
      nextMirror = false
      nextFlow = resolveFlow(fixed, false)
    } else {
      const nextFixed = getFixedTemplate(chapter, i + 1)
      const avoidNextFlow = nextFixed ? resolveFlow(nextFixed, false) : null
      const rng = hashSeed(seed, chapter * 131 + i, 41)
      const start = Math.floor(rng() * pool.length)
      const preferMirror = rng() > 0.5

      const isAllowedTemplate = (id: string) =>
        id !== prevId && !(chapter > 1 && pool.length > 2 && id === beforePrevId)

      const isAllowedFlow = (f: RoomFlow) =>
        f !== prevFlow && (avoidNextFlow === null || f !== avoidNextFlow)

      const pickMirrorFor = (id: string, strictFlow: boolean): { ok: boolean; mirror: boolean; flow: RoomFlow } => {
        const candidates = MIRRORABLE_TEMPLATES.has(id)
          ? [preferMirror, !preferMirror]
          : [false]
        for (const m of candidates) {
          const f = resolveFlow(id, m)
          if (!strictFlow || isAllowedFlow(f)) return { ok: true, mirror: m, flow: f }
        }
        return { ok: false, mirror: candidates[0], flow: resolveFlow(id, candidates[0]) }
      }

      let found: RoomPlan | null = null
      // Pass 1: respect both template non-repeat and flow non-repeat (including next fixed room)
      for (let offset = 0; offset < pool.length; offset++) {
        const cand = pool[(start + offset) % pool.length]
        if (!isAllowedTemplate(cand)) continue
        const res = pickMirrorFor(cand, true)
        if (res.ok) {
          found = { templateId: cand, mirrorX: res.mirror, flow: res.flow }
          break
        }
      }
      // Pass 2: fallback avoiding only prevFlow while keeping template non-repeat
      if (!found) {
        for (let offset = 0; offset < pool.length; offset++) {
          const cand = pool[(start + offset) % pool.length]
          if (!isAllowedTemplate(cand)) continue
          const candidates = MIRRORABLE_TEMPLATES.has(cand) ? [preferMirror, !preferMirror] : [false]
          for (const m of candidates) {
            const f = resolveFlow(cand, m)
            if (f !== prevFlow) {
              found = { templateId: cand, mirrorX: m, flow: f }
              break
            }
          }
          if (found) break
        }
      }
      // Pass 3: guaranteed fallback keeping template non-repeat
      if (!found) {
        let fallback = pool[start]
        for (let offset = 1; offset < pool.length && !isAllowedTemplate(fallback); offset++) {
          fallback = pool[(start + offset) % pool.length]
        }
        const m = MIRRORABLE_TEMPLATES.has(fallback) ? preferMirror : false
        found = { templateId: fallback, mirrorX: m, flow: resolveFlow(fallback, m) }
      }

      nextId = found.templateId
      nextMirror = found.mirrorX
      nextFlow = found.flow
    }

    if (i === index) {
      chosen = { templateId: nextId, mirrorX: nextMirror, flow: nextFlow }
    }
    beforePrevId = prevId
    prevId = nextId
    prevFlow = nextFlow
  }

  return chosen
}

function buildDoorOptions(room: Pick<WorldRoom, 'chapter' | 'index' | 'isBossRoom' | 'exits' | 'seed'>, forcedKinds?: DoorKind[]): DoorOption[] {
  const rng = hashSeed(room.seed, room.chapter * 19, room.index * 37 + 7)
  const bossIdx = BOSS_INDEX_BY_CHAPTER[room.chapter] ?? 15
  const kinds: DoorKind[] = forcedKinds
    ? forcedKinds
    : room.chapter === 1 && room.index === 0
      ? ['chip', 'fragment']
    : room.isBossRoom
      ? (room.chapter < 3 ? ['next_chapter'] : ['relic', 'chip'])
      : room.index + 1 >= bossIdx
        ? ['boss']
        : room.index % 4 === 2
            ? ['shop', 'chip']
            : rng() > 0.5
              ? ['chip', 'fragment']
              : ['chip', 'relic']

  return room.exits.map((ex, i) => {
    const kind = kinds[i % kinds.length]
    return {
      id: `door_${room.chapter}_${room.index}_${i}`,
      x: ex.x,
      y: ex.y,
      kind,
      label: DOOR_LABELS[kind],
      nextIndex: room.index + 1,
      unlocked: false
    }
  })
}

export function createRoom(seed: number, chapter: number, index: number): WorldRoom {
  const safeChapter = Math.max(1, Math.min(3, Math.floor(chapter || 1)))
  const safeIndex = Math.max(0, Math.floor(index || 0))
  const biome = chapterToBiome(safeChapter)
  const bossIdx = BOSS_INDEX_BY_CHAPTER[safeChapter] ?? 15
  const isBossRoom = safeIndex >= bossIdx
  const plan = isBossRoom
    ? { templateId: `titan_ch${safeChapter}`, mirrorX: false, flow: 'ltr' as RoomFlow }
    : pickRoomPlan(seed, safeChapter, safeIndex, biome)
  const rawTpl = buildTemplate(plan.templateId, biome, safeChapter, safeIndex, seed, isBossRoom)
  const tpl = !isBossRoom && plan.mirrorX ? mirrorTemplateHorizontal(rawTpl) : rawTpl

  ensureWalkableConnectivity(tpl.grid, tpl.spawn, tpl.exits, tpl.targets, tpl.enemies)

  const titles = BIOME_TITLES[biome]
  const title = tpl.title ?? (isBossRoom ? titles[titles.length - 1] : titles[safeIndex % (titles.length - 1)])
  const roomId = safeChapter * 100 + safeIndex + 1

  const canWalk = (x: number, y: number): boolean => {
    const c = Math.floor(x / TILE_SIZE)
    const r = Math.floor(y / TILE_SIZE)
    return tileAt(tpl.grid, c, r) === 0
  }
  const canFly = (x: number, y: number): boolean => {
    const c = Math.floor(x / TILE_SIZE)
    const r = Math.floor(y / TILE_SIZE)
    const t = tileAt(tpl.grid, c, r)
    return t === 0 || t === 2
  }
  const canShoot = (x: number, y: number): boolean => canFly(x, y)

  const room: WorldRoom = {
    seed,
    chapter: safeChapter,
    index: safeIndex,
    roomId,
    templateId: tpl.id,
    biome,
    title,
    grid: tpl.grid,
    spawn: tpl.spawn,
    enemies: tpl.enemies,
    targets: tpl.targets,
    exits: tpl.exits,
    hazards: tpl.hazards,
    props: tpl.props,
    isBossRoom: tpl.isBossRoom,
    isDoubleIsland: tpl.isDoubleIsland,
    flow: tpl.flow,
    objective: tpl.objective,
    doorOptions: buildDoorOptions({ chapter: safeChapter, index: safeIndex, isBossRoom: tpl.isBossRoom, exits: tpl.exits, seed }),
    isCleared: false,
    elapsedMs: 0,
    lastWarnings: [],
    canWalk,
    canFly,
    canShoot
  }

  return room
}

export function finishRoom(room: WorldRoom, result?: FinishRoomResult): DoorOption[] {
  if (!room.isCleared) {
    room.isCleared = true
    if (result?.nextDoors && result.nextDoors.length) {
      room.doorOptions = buildDoorOptions(room, result.nextDoors)
    }
    for (const d of room.doorOptions) d.unlocked = true
  }
  return room.doorOptions
}

export function stepWorld(room: WorldRoom, dtMs: number, ctx?: WorldStepContext): WorldStepOutput {
  room.elapsedMs += Math.max(0, dtMs)
  const warnings: WarningZone[] = []
  const activeHazards: RoomHazard[] = []

  for (const h of room.hazards) {
    if (h.kind === 'conveyor') {
      h.active = true
      h.warning = false
      activeHazards.push(h)
      continue
    }
    if (isHazardDisabled(h)) {
      h.active = false
      h.warning = false
      continue
    }
    const cycle = (room.elapsedMs + h.phaseMs) % h.periodMs
    const warnStart = Math.max(0, h.periodMs - h.warnMs - h.activeMs)
    const activeStart = h.periodMs - h.activeMs
    h.warning = cycle >= warnStart && cycle < activeStart
    h.active = cycle >= activeStart

    if (h.warning) {
      const fireAt = room.elapsedMs + (activeStart - cycle)
      if (h.kind === 'bombard') {
        const zone: WarningZone = { x: h.x, y: h.y, radius: h.radius ?? 40, fireAt }
        warnings.push(zone)
        ctx?.emitWarning?.(zone)
      }
    }
    if (h.active) {
      activeHazards.push(h)
      if (h.kind === 'bombard' && ctx?.onHazardDamage && cycle - dtMs < activeStart) {
        ctx.onHazardDamage({ x: h.x, y: h.y }, h.radius ?? 40, 12)
      }
    }
  }

  room.lastWarnings = warnings

  const pushAt = (x: number, y: number): Vec => {
    let px = 0
    let py = 0
    for (const h of room.hazards) {
      if (h.kind !== 'conveyor') continue
      const w = h.width ?? 0
      const ht = h.height ?? 0
      if (x >= h.x && x <= h.x + w && y >= h.y && y <= h.y + ht) {
        px += h.vx ?? 0
        py += h.vy ?? 0
      }
    }
    return { x: px, y: py }
  }

  return { warnings, activeHazards, pushAt }
}

// =========================================================================
// Offscreen static tile cache (pixel-art cyber wasteland arena aesthetic)
// =========================================================================
const staticCache = new Map<string, HTMLCanvasElement>()

function drawPixelCrystal(ctx: CanvasRenderingContext2D, x: number, y: number, main: string, hi: string): void {
  ctx.save()
  ctx.translate(Math.round(x), Math.round(y))
  // Soft ground bounce light halo
  const glow = ctx.createRadialGradient(0, -2, 2, 0, -2, 26)
  glow.addColorStop(0, main + '66')
  glow.addColorStop(1, 'transparent')
  ctx.fillStyle = glow
  ctx.beginPath()
  ctx.arc(0, -2, 26, 0, Math.PI * 2)
  ctx.fill()
  // Base dark rock
  ctx.fillStyle = '#1b1428'
  ctx.fillRect(-13, -1, 26, 10)
  ctx.fillStyle = '#2d223f'
  ctx.fillRect(-10, -4, 20, 6)
  // Left magenta/gold shard
  ctx.fillStyle = main
  ctx.beginPath()
  ctx.moveTo(-9, 1)
  ctx.lineTo(-12, -13)
  ctx.lineTo(-4, -10)
  ctx.lineTo(-2, 1)
  ctx.closePath()
  ctx.fill()
  // Center tall shard
  ctx.fillStyle = hi
  ctx.beginPath()
  ctx.moveTo(-4, 2)
  ctx.lineTo(1, -20)
  ctx.lineTo(7, -14)
  ctx.lineTo(6, 2)
  ctx.closePath()
  ctx.fill()
  // Right shard
  ctx.fillStyle = main
  ctx.beginPath()
  ctx.moveTo(4, 2)
  ctx.lineTo(11, -11)
  ctx.lineTo(13, 2)
  ctx.closePath()
  ctx.fill()
  // Highlight edge
  ctx.fillStyle = '#ffffff'
  ctx.globalAlpha = 0.75
  ctx.fillRect(-1, -17, 2, 9)
  ctx.fillRect(-9, -11, 2, 5)
  ctx.restore()
}

function drawObelisk(ctx: CanvasRenderingContext2D, x: number, y: number, accent: string): void {
  ctx.save()
  ctx.translate(Math.round(x), Math.round(y))
  // Shadow
  ctx.fillStyle = 'rgba(0,0,0,0.45)'
  ctx.fillRect(-16, 4, 34, 10)
  // Stepped stone base
  ctx.fillStyle = '#2b263d'
  ctx.fillRect(-14, -4, 28, 12)
  ctx.fillStyle = '#47415c'
  ctx.fillRect(-12, -6, 24, 5)
  // Tall tapered obelisk shaft
  ctx.fillStyle = '#3a344c'
  ctx.beginPath()
  ctx.moveTo(-9, -5)
  ctx.lineTo(-6, -34)
  ctx.lineTo(0, -44)
  ctx.lineTo(6, -34)
  ctx.lineTo(9, -5)
  ctx.closePath()
  ctx.fill()
  // Lit right facet
  ctx.fillStyle = '#5c5570'
  ctx.beginPath()
  ctx.moveTo(0, -44)
  ctx.lineTo(6, -34)
  ctx.lineTo(9, -5)
  ctx.lineTo(0, -5)
  ctx.closePath()
  ctx.fill()
  // Glowing rune circle & line
  ctx.strokeStyle = accent
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(0, -24, 4, 0, Math.PI * 2)
  ctx.stroke()
  ctx.fillStyle = accent
  ctx.fillRect(-1, -18, 2, 11)
  ctx.fillRect(-9, 1, 4, 2)
  ctx.fillRect(5, 1, 4, 2)
  ctx.restore()
}

function drawRuinSlab(ctx: CanvasRenderingContext2D, x: number, y: number, accent: string): void {
  ctx.save()
  ctx.translate(Math.round(x), Math.round(y))
  // Ground shadow & rubble
  ctx.fillStyle = 'rgba(0,0,0,0.45)'
  ctx.fillRect(-16, 4, 34, 10)
  ctx.fillStyle = '#2d243b'
  ctx.fillRect(-15, 2, 6, 5)
  ctx.fillRect(10, 3, 5, 4)
  // Tilted ancient slab body (inspired by 游戏画面氛围渲染.png)
  ctx.fillStyle = '#363047'
  ctx.beginPath()
  ctx.moveTo(-13, 6)
  ctx.lineTo(-4, -22)
  ctx.lineTo(11, -15)
  ctx.lineTo(12, 8)
  ctx.closePath()
  ctx.fill()
  // Bright sheared stone top face
  ctx.fillStyle = '#5e5675'
  ctx.beginPath()
  ctx.moveTo(-4, -22)
  ctx.lineTo(11, -15)
  ctx.lineTo(6, -10)
  ctx.lineTo(-7, -15)
  ctx.closePath()
  ctx.fill()
  // Weathered rune strip
  ctx.strokeStyle = accent
  ctx.globalAlpha = 0.72
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(-3, -10)
  ctx.lineTo(5, -6)
  ctx.lineTo(5, 3)
  ctx.stroke()
  ctx.globalAlpha = 1
  ctx.restore()
}

function drawPedestal(ctx: CanvasRenderingContext2D, x: number, y: number, accent: string): void {
  ctx.save()
  ctx.translate(Math.round(x), Math.round(y))
  // Ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.48)'
  ctx.fillRect(-17, 6, 36, 9)
  // Thick carved stone base
  ctx.fillStyle = '#252036'
  ctx.fillRect(-15, -6, 30, 18)
  ctx.fillStyle = '#3f3854'
  ctx.fillRect(-15, -14, 30, 10)
  ctx.fillStyle = '#584e70'
  ctx.fillRect(-13, -14, 26, 3)
  // Top glowing chip-glyph square
  ctx.strokeStyle = accent
  ctx.lineWidth = 1.5
  ctx.strokeRect(-8, -11, 16, 6)
  ctx.fillStyle = accent
  ctx.fillRect(-3, -9, 6, 2)
  // Side panel rivets
  ctx.fillStyle = '#171226'
  ctx.fillRect(-11, -2, 8, 9)
  ctx.fillRect(3, -2, 8, 9)
  ctx.fillStyle = accent
  ctx.globalAlpha = 0.65
  ctx.fillRect(-9, 1, 4, 2)
  ctx.fillRect(5, 1, 4, 2)
  ctx.globalAlpha = 1
  ctx.restore()
}

function drawPillar(ctx: CanvasRenderingContext2D, x: number, y: number, accent: string, biome: BiomeId): void {
  ctx.save()
  ctx.translate(Math.round(x), Math.round(y))
  ctx.fillStyle = 'rgba(0,0,0,0.45)'
  ctx.fillRect(-15, 4, 32, 11)
  ctx.fillStyle = biome === 'foundry' ? '#3a2d32' : '#2d283f'
  ctx.fillRect(-12, -26, 24, 34)
  ctx.fillStyle = biome === 'foundry' ? '#58444a' : '#463f5d'
  ctx.fillRect(-12, -26, 24, 6)
  ctx.fillStyle = '#1d182b'
  ctx.fillRect(-8, -16, 16, 18)
  // Glowing hazard slats
  ctx.fillStyle = accent
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(-5, -13 + i * 4, 10, 2)
  }
  ctx.restore()
}

function buildStaticCanvas(room: WorldRoom): HTMLCanvasElement {
  const cols = gridCols(room.grid)
  const rows = gridRows(room.grid)
  const worldW = cols * TILE_SIZE
  const worldH = rows * TILE_SIZE
  const sxScale = worldW / WORLD_W
  const syScale = worldH / WORLD_H
  const canvas = document.createElement('canvas')
  canvas.width = worldW
  canvas.height = worldH
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingEnabled = false
  const pal = PALETTES[room.biome]
  const rng = hashSeed(room.seed, room.chapter * 17 + room.index, 999)

  // 1. Deep space nebula backdrop (use AI chapter panorama when decoded)
  const bgKey = room.biome === 'foundry' ? 'bgFoundry' : room.biome === 'corona' ? 'bgCorona' : 'bgRing'
  const usedAiRingBg = drawAiSpriteIfReady(ctx, bgKey, worldW / 2, worldH / 2, worldW, worldH)
  if (usedAiRingBg) {
    // Subtle dark vignette so foreground stone platform and projectiles always pop
    ctx.fillStyle = room.biome === 'corona' ? 'rgba(20, 8, 18, 0.28)' : 'rgba(14, 10, 28, 0.24)'
    ctx.fillRect(0, 0, worldW, worldH)
  } else {
    const bg = ctx.createLinearGradient(0, 0, 0, worldH)
    bg.addColorStop(0, pal.bgTop)
    bg.addColorStop(1, pal.bgBot)
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, worldW, worldH)

    const nebA = ctx.createRadialGradient(180 * sxScale, 260 * syScale, 20, 180 * sxScale, 260 * syScale, 320 * Math.max(sxScale, syScale))
    nebA.addColorStop(0, pal.nebulaA)
    nebA.addColorStop(1, 'transparent')
    ctx.fillStyle = nebA
    ctx.fillRect(0, 0, worldW, worldH)

    const nebB = ctx.createRadialGradient(820 * sxScale, 220 * syScale, 30, 820 * sxScale, 220 * syScale, 340 * Math.max(sxScale, syScale))
    nebB.addColorStop(0, pal.nebulaB)
    nebB.addColorStop(1, 'transparent')
    ctx.fillStyle = nebB
    ctx.fillRect(0, 0, worldW, worldH)
  }

  // Distant ruined orbital rings with truss ribs & broken gaps (inspired by 游戏画面氛围渲染.png)
  const drawRuinedRing = (cx: number, cy: number, radius: number, a0: number, a1: number, thickness: number) => {
    ctx.save()
    // Faint backlit rim glow
    ctx.strokeStyle = pal.nebulaB
    ctx.lineWidth = thickness + 10
    ctx.beginPath()
    ctx.arc(cx, cy, radius, a0, a1)
    ctx.stroke()
    // Outer ring band
    ctx.strokeStyle = pal.ringDark
    ctx.lineWidth = thickness
    ctx.beginPath()
    ctx.arc(cx, cy, radius, a0, a1)
    ctx.stroke()
    // Hollow inner track & metallic rib dividers
    ctx.strokeStyle = pal.bgTop
    ctx.lineWidth = Math.max(4, thickness - 10)
    ctx.beginPath()
    ctx.arc(cx, cy, radius, a0 + 0.04, a1 - 0.04)
    ctx.stroke()
    ctx.strokeStyle = pal.ringDark
    ctx.lineWidth = 3
    for (let a = a0; a < a1; a += 0.16) {
      ctx.beginPath()
      ctx.moveTo(cx + Math.cos(a) * (radius - thickness * 0.55), cy + Math.sin(a) * (radius - thickness * 0.55))
      ctx.lineTo(cx + Math.cos(a) * (radius + thickness * 0.55), cy + Math.sin(a) * (radius + thickness * 0.55))
      ctx.stroke()
    }
    ctx.restore()
  }
  if (!usedAiRingBg) {
    const ringScale = Math.max(sxScale, syScale)
    drawRuinedRing(72 * sxScale, 290 * syScale, 198 * ringScale, -1.05, 0.35, 22)
    drawRuinedRing(72 * sxScale, 290 * syScale, 198 * ringScale, 0.52, 1.32, 20)
    drawRuinedRing(930 * sxScale, 250 * syScale, 178 * ringScale, 1.95, 3.05, 18)
    drawRuinedRing(930 * sxScale, 250 * syScale, 178 * ringScale, 3.22, 4.18, 16)

    // Floating far-background debris silhouettes
    ctx.fillStyle = room.biome === 'corona' ? '#3d1626' : '#211036'
    for (const [fx, fy, fw, fh] of [
      [28 * sxScale, 120 * syScale, 34, 14],
      [54 * sxScale, 418 * syScale, 42, 18],
      [898 * sxScale, 396 * syScale, 38, 16],
      [912 * sxScale, 152 * syScale, 28, 12],
      [116 * sxScale, 468 * syScale, 22, 10],
    ]) {
      ctx.fillRect(fx, fy, fw, fh)
      ctx.fillRect(fx + 4, fy + fh, Math.max(4, fw - 10), 6)
    }

    // Planet silhouette on far right (seen in ref 1/4)
    ctx.fillStyle = room.biome === 'corona' ? '#7a252a' : '#2a1243'
    ctx.beginPath()
    ctx.arc(900 * sxScale, 120 * syScale, 88 * Math.min(sxScale, syScale), 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = room.biome === 'corona' ? '#b84231' : '#3e1a5e'
    ctx.beginPath()
    ctx.arc(918 * sxScale, 108 * syScale, 66 * Math.min(sxScale, syScale), 0, Math.PI * 2)
    ctx.fill()
  }

  // Two-layer background stars (fine dust + crisp pixel crosses)
  const starCount = Math.round(82 * (worldW * worldH) / (WORLD_W * WORLD_H))
  for (let i = 0; i < starCount; i++) {
    const sx = Math.floor(rng() * worldW)
    const sy = Math.floor(rng() * worldH)
    ctx.fillStyle = i % 5 === 0 ? pal.accent : i % 7 === 0 ? pal.accent2 : '#ffffff'
    ctx.globalAlpha = 0.25 + rng() * 0.65
    const sz = i % 10 === 0 ? 2 : 1
    ctx.fillRect(sx, sy, sz, sz)
    if (i % 19 === 0) {
      ctx.fillRect(sx - 2, sy, 5, 1)
      ctx.fillRect(sx, sy - 2, 1, 5)
    }
  }
  ctx.globalAlpha = 1

  // Helper: identify enclosed interior lava pockets in corona biome so outer space stays dark nebula
  const isInteriorLava = (col: number, row: number): boolean => {
    if (room.biome !== 'corona' || tileAt(room.grid, col, row) !== 2) return false
    if (col <= 2 || col >= cols - 3 || row <= 1 || row >= rows - 2) return false
    let leftF = false
    let rightF = false
    let upF = false
    let downF = false
    for (let x0 = col - 1; x0 >= 1; x0--) if (room.grid[row][x0] === 0) { leftF = true; break }
    for (let x0 = col + 1; x0 < cols - 1; x0++) if (room.grid[row][x0] === 0) { rightF = true; break }
    for (let y0 = row - 1; y0 >= 1; y0--) if (room.grid[y0][col] === 0) { upF = true; break }
    for (let y0 = row + 1; y0 < rows - 1; y0++) if (room.grid[y0][col] === 0) { downF = true; break }
    return (leftF && rightF) && (upF && downF)
  }

  // 2. Floor slabs & platform drop-wall thickness
  const floorKey = room.biome === 'foundry' ? 'floorFoundry' : room.biome === 'corona' ? 'floorCorona' : 'floorRing'
  const floorImg = isAiSpriteReady(floorKey) ? getAiSpriteImage(floorKey) : null
  const floorPattern = floorImg ? ctx.createPattern(floorImg, 'repeat') : null

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const t = room.grid[r][c]
      const x = c * TILE_SIZE
      const y = r * TILE_SIZE

      if (t === 0) {
        if (floorPattern) {
          ctx.fillStyle = floorPattern
          ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE)
        } else {
          // Low-contrast 2x2 macro-slab shading so combat entities pop immediately over floor
          const macroRoll = ((Math.floor(c / 2) * 31 + Math.floor(r / 2) * 17 + room.seed) >>> 0) % 10
          ctx.fillStyle =
            macroRoll >= 7 ? pal.floorAlt : macroRoll === 0 ? (room.biome === 'foundry' ? '#3c3339' : room.biome === 'corona' ? '#4e2e45' : '#1d4764') : pal.floorBase
          ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE)
        }
        const toneRoll = rng()
        if (!floorPattern) {
          // Soft low-contrast seams (only when procedural fallback floor is active)
          ctx.strokeStyle = pal.floorEdge
          ctx.lineWidth = 1
          ctx.beginPath()
          if (c % 2 === 0 && tileAt(room.grid, c - 1, r) === 0) {
            ctx.moveTo(x + 0.5, y)
            ctx.lineTo(x + 0.5, y + TILE_SIZE)
          }
          if (r % 2 === 0 && tileAt(room.grid, c, r - 1) === 0) {
            ctx.moveTo(x, y + 0.5)
            ctx.lineTo(x + TILE_SIZE, y + 0.5)
          }
          ctx.stroke()
          ctx.fillStyle = 'rgba(0, 0, 0, 0.08)'
          if (c % 2 === 1 && tileAt(room.grid, c - 1, r) === 0) ctx.fillRect(x, y + 4, 1, TILE_SIZE - 8)
        }
        if (r % 2 === 1 && tileAt(room.grid, c, r - 1) === 0) ctx.fillRect(x + 4, y, TILE_SIZE - 8, 1)

        // Sparse damaged slab crack / subtle weathering variant (~14%) without cluttering
        if (toneRoll > 0.86) {
          ctx.strokeStyle = 'rgba(10, 8, 20, 0.24)'
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.moveTo(x + 6, y + 8)
          ctx.lineTo(x + 13, y + 14)
          ctx.lineTo(x + 20, y + 12)
          ctx.stroke()
        } else if (toneRoll < 0.1) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.03)'
          ctx.fillRect(x + 4, y + 4, 14, 6)
        }
        // Soft ambient grounding shadow adjacent to solid cover walls (t === 1)
        if (tileAt(room.grid, c, r - 1) === 1 && r > 1) {
          ctx.fillStyle = 'rgba(8, 6, 18, 0.32)'
          ctx.fillRect(x, y, TILE_SIZE, 7)
        }
        if (tileAt(room.grid, c - 1, r) === 1) {
          ctx.fillStyle = 'rgba(8, 6, 18, 0.2)'
          ctx.fillRect(x, y, 5, TILE_SIZE)
        }

        // Rim highlight + deep multi-layer floating platform cliff thickness
        const below = tileAt(room.grid, c, r + 1)
        if (below === 2) {
          ctx.fillStyle = pal.pitRim
          ctx.fillRect(x, y + TILE_SIZE - 3, TILE_SIZE, 3)
          ctx.fillStyle = pal.cliffMid
          ctx.fillRect(x, y + TILE_SIZE, TILE_SIZE, 12)
          ctx.fillStyle = '#18142a'
          ctx.fillRect(x + 10, y + TILE_SIZE, 2, 12)
          ctx.fillRect(x + 22, y + TILE_SIZE, 2, 12)
          ctx.fillStyle = pal.cliffDark
          ctx.fillRect(x, y + TILE_SIZE + 12, TILE_SIZE, 9)
          // Hanging jagged underside steel teeth
          for (let tx = 0; tx < TILE_SIZE; tx += 4) {
            const th = 3 + ((c * 7 + tx * 3) % 9)
            ctx.fillStyle = tx % 8 === 0 ? pal.cliffMid : pal.cliffDark
            ctx.fillRect(x + tx, y + TILE_SIZE + 20, 3, th)
          }
          if (c % 2 === 0) {
            ctx.fillStyle = pal.circuit
            ctx.fillRect(x + 14, y + TILE_SIZE + 4, 4, 3)
          }
        }
        if (tileAt(room.grid, c, r - 1) === 2) {
          ctx.fillStyle = pal.pitRim
          ctx.fillRect(x, y, TILE_SIZE, 3)
          if (c % 2 === 0) {
            ctx.fillStyle = pal.accent
            ctx.fillRect(x + 14, y, 4, 2)
          }
        }
        if (tileAt(room.grid, c - 1, r) === 2) {
          ctx.fillStyle = pal.cliffMid
          ctx.fillRect(x - 3, y, 3, TILE_SIZE)
          ctx.fillStyle = pal.pitRim
          ctx.fillRect(x, y, 3, TILE_SIZE)
          if (r % 2 === 0) {
            ctx.fillStyle = pal.accent
            ctx.fillRect(x, y + 14, 2, 4)
          }
        }
        if (tileAt(room.grid, c + 1, r) === 2) {
          ctx.fillStyle = pal.cliffMid
          ctx.fillRect(x + TILE_SIZE, y, 3, TILE_SIZE)
          ctx.fillStyle = pal.pitRim
          ctx.fillRect(x + TILE_SIZE - 3, y, 3, TILE_SIZE)
          if (r % 2 === 0) {
            ctx.fillStyle = pal.accent
            ctx.fillRect(x + TILE_SIZE - 2, y + 14, 2, 4)
          }
        }
      } else if (t === 1 && (r === 0 || r === rows - 1)) {
        // Outer industrial retaining wall top/bottom frame (inspired by ref 1~4)
        ctx.fillStyle = pal.cliffMid
        ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE)
        ctx.fillStyle = pal.cliffDark
        ctx.fillRect(x, y + (r === 0 ? 22 : 0), TILE_SIZE, 10)
        // Lit wall trim circuitry
        if (c % 2 === 0 && r === 0) {
          ctx.strokeStyle = pal.circuit
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.moveTo(x + 6, y + 10)
          ctx.lineTo(x + 24, y + 10)
          ctx.lineTo(x + 24, y + 20)
          ctx.stroke()
        }
        if (r === rows - 1) {
          // Ruined underside pixel teeth
          for (let px = 0; px < TILE_SIZE; px += 4) {
            const h = 4 + Math.floor(rng() * 14)
            ctx.fillStyle = px % 8 === 0 ? pal.cliffMid : pal.cliffDark
            ctx.fillRect(x + px, y + 12, 3, h)
          }
        }
      } else if (t === 2 && room.biome === 'corona') {
        // Continuous sunken magma fissure (only enclosed interior pits; outer void stays dark space)
        if (isInteriorLava(c, r)) {
          ctx.fillStyle = '#3b0e16'
          ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE)
          const lx = x + (isInteriorLava(c - 1, r) ? 0 : 4)
          const ly = y + (isInteriorLava(c, r - 1) ? 0 : 5)
          const lw = TILE_SIZE - (isInteriorLava(c - 1, r) ? 0 : 4) - (isInteriorLava(c + 1, r) ? 0 : 4)
          const lh = TILE_SIZE - (isInteriorLava(c, r - 1) ? 0 : 5) - (isInteriorLava(c, r + 1) ? 0 : 4)
          const lavaImg = getAiSpriteImage('lavaPoolCorona')
          const lavaPat = lavaImg && lavaImg.complete && lavaImg.naturalWidth > 0 ? ctx.createPattern(lavaImg, 'repeat') : null
          if (lavaPat) {
            ctx.fillStyle = lavaPat
            ctx.fillRect(lx, ly, lw, lh)
          } else {
            ctx.fillStyle = '#7c1e22'
            ctx.fillRect(lx, ly, lw, lh)
            ctx.strokeStyle = 'rgba(235, 118, 52, 0.36)'
            ctx.lineWidth = 2
            ctx.beginPath()
            if ((c + r) % 2 === 0) {
              ctx.moveTo(x + 4, y + 18)
              ctx.quadraticCurveTo(x + 16, y + 12, x + 28, y + 20)
            } else {
              ctx.moveTo(x + 6, y + 10)
              ctx.quadraticCurveTo(x + 18, y + 22, x + 26, y + 14)
            }
            ctx.stroke()
          }
          // Subtle inner rim vignette + top rock cliff overhang shadow
          if (tileAt(room.grid, c, r - 1) === 0) {
            ctx.fillStyle = 'rgba(22, 6, 14, 0.72)'
            ctx.fillRect(x, y, TILE_SIZE, 6)
          }
        }
      } else if (t === 1) {
        // Interior cover wall block (AI biome wall tile with procedural fallback)
        const wallKey: AiSpriteKey = room.biome === 'foundry' ? 'wallBlockFoundry' : room.biome === 'corona' ? 'wallBlockCorona' : 'wallBlockRing'
        ctx.fillStyle = pal.floorBase
        ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE)
        if (!drawAiSpriteIfReady(ctx, wallKey, x + TILE_SIZE / 2, y + TILE_SIZE / 2, TILE_SIZE, TILE_SIZE)) {
          ctx.fillStyle = pal.cliffMid
          ctx.fillRect(x + 2, y - 6, TILE_SIZE - 4, TILE_SIZE + 4)
          ctx.fillStyle = pal.pitRim
          ctx.fillRect(x + 2, y - 6, TILE_SIZE - 4, 3)
        } else if (tileAt(room.grid, c, r + 1) === 0) {
          // Grounded subtle drop shadow lip along bottom edge meeting walkable floor
          ctx.fillStyle = 'rgba(8, 5, 16, 0.36)'
          ctx.fillRect(x, y + TILE_SIZE - 2, TILE_SIZE, 3)
        }
      }
    }
  }

  // 3. Central ancient glowing circuit mandala (signature landmark from ref 1/2/4)
  ctx.save()
  ctx.translate(worldW / 2, worldH / 2)
  ctx.strokeStyle = pal.circuit
  ctx.lineWidth = 2
  ctx.globalAlpha = 0.45
  if (room.isDoubleIsland) {
    // Draw twin cyber-stone/energy bridge decks & glowing side rails across the chasm (cols 14..15)
    ctx.globalAlpha = 1
    ctx.translate(-worldW / 2, -worldH / 2)
    for (const [rStart, rEnd] of [[4, 6], [10, 12]]) {
      const bx0 = 14 * TILE_SIZE
      const bw = 2 * TILE_SIZE
      const by0 = rStart * TILE_SIZE
      const bh = (rEnd - rStart + 1) * TILE_SIZE
      // Bridge planks with recessed seams
      for (let r = rStart; r <= rEnd; r++) {
        for (let c = 14; c <= 15; c++) {
          if (tileAt(room.grid, c, r) !== 0) continue
          const px = c * TILE_SIZE
          const py = r * TILE_SIZE
          if (!drawAiSpriteIfReady(ctx, 'bridgeSlab', px + TILE_SIZE / 2, py + TILE_SIZE / 2, TILE_SIZE, TILE_SIZE)) {
            ctx.fillStyle = '#2b4a66'
            ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE)
            ctx.fillStyle = '#365e80'
            ctx.fillRect(px + 1, py + 4, TILE_SIZE - 2, TILE_SIZE - 8)
            // Subtle directional chevron across bridge (reduced dense short vertical ticks)
            ctx.fillStyle = pal.circuitGlow
            ctx.globalAlpha = 0.45
            ctx.fillRect(px + 11, py + TILE_SIZE / 2 - 1.5, 10, 3)
            ctx.globalAlpha = 1
          }
        }
      }
      // Top & bottom glowing energy handrails
      ctx.fillStyle = pal.circuit
      ctx.fillRect(bx0, by0, bw, 3)
      ctx.fillRect(bx0, by0 + bh - 3, bw, 3)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)'
      ctx.fillRect(bx0 + 4, by0 + 1, bw - 8, 1)
      ctx.fillRect(bx0 + 4, by0 + bh - 2, bw - 8, 1)
      // Corner pylons
      for (const py of [by0, by0 + bh - 6]) {
        for (const px of [bx0 - 2, bx0 + bw - 4]) {
          ctx.fillStyle = '#16263a'
          ctx.fillRect(px, py, 6, 6)
          ctx.fillStyle = pal.accent
          ctx.fillRect(px + 1, py + 1, 4, 4)
        }
      }
    }
    ctx.translate(worldW / 2, worldH / 2)
  } else if (room.templateId === 'cross_bridges') {
    // Draw glowing metal walkway decks across all four arms of the cross-bridge room
    ctx.globalAlpha = 0.9
    ctx.translate(-worldW / 2, -worldH / 2)
    const arms: [number, number, number, number][] = [
      [6, 7, 9, 9], [20, 7, 23, 9], [13, 2, 16, 4], [13, 12, 16, 14],
    ]
    const bridgeFill = room.biome === 'corona' ? 'rgba(104, 58, 92, 0.52)' : room.biome === 'foundry' ? 'rgba(84, 68, 72, 0.56)' : 'rgba(45, 77, 107, 0.55)'
    for (const [c0, r0, c1, r1] of arms) {
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          if (tileAt(room.grid, c, r) !== 0) continue
          const px = c * TILE_SIZE
          const py = r * TILE_SIZE
          if (!drawAiSpriteIfReady(ctx, 'bridgeSlab', px + TILE_SIZE / 2, py + TILE_SIZE / 2, TILE_SIZE, TILE_SIZE)) {
            ctx.fillStyle = bridgeFill
            ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE)
            ctx.fillStyle = pal.circuitGlow
            ctx.globalAlpha = 0.35
            ctx.fillRect(px + 12, py + 15, 8, 2)
            ctx.globalAlpha = 0.9
          }
        }
      }
    }
    ctx.translate(worldW / 2, worldH / 2)
    ctx.globalAlpha = 0.55
    for (const s of [16, 30, 48]) ctx.strokeRect(-s / 2, -s / 2, s, s)
  } else if (room.templateId === 'forge_transport') {
    // Industrial steel bridge decks + grated north flank catwalk + overlook edge highlight
    ctx.globalAlpha = 1
    ctx.translate(-worldW / 2, -worldH / 2)

    const drawSteelBridge = (c0: number, r0: number, c1: number, r1: number, showLaserStrip: boolean) => {
      const bx0 = c0 * TILE_SIZE
      const by0 = r0 * TILE_SIZE
      const bw = (c1 - c0 + 1) * TILE_SIZE
      const bh = (r1 - r0 + 1) * TILE_SIZE
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          if (tileAt(room.grid, c, r) !== 0) continue
          const px = c * TILE_SIZE
          const py = r * TILE_SIZE
          ctx.fillStyle = '#3a3034'
          ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE)
          ctx.fillStyle = '#4c3e41'
          ctx.fillRect(px + 2, py + 3, TILE_SIZE - 4, TILE_SIZE - 6)
          ctx.fillStyle = '#272024'
          ctx.fillRect(px + 2, py + TILE_SIZE / 2 - 1, TILE_SIZE - 4, 2)
          // Subtle directional amber bar
          ctx.fillStyle = 'rgba(255, 191, 71, 0.34)'
          ctx.fillRect(px + 11, py + TILE_SIZE / 2 - 1.5, 10, 3)
        }
      }
      // Top & bottom amber handrails
      ctx.fillStyle = '#ffb84d'
      ctx.fillRect(bx0, by0, bw, 3)
      ctx.fillRect(bx0, by0 + bh - 3, bw, 3)
      ctx.fillStyle = 'rgba(255, 244, 200, 0.45)'
      ctx.fillRect(bx0 + 4, by0 + 1, bw - 8, 1)
      ctx.fillRect(bx0 + 4, by0 + bh - 2, bw - 8, 1)
      // Corner rivets / pylons
      for (const py of [by0, by0 + bh - 6]) {
        for (const px of [bx0 - 2, bx0 + bw - 4]) {
          ctx.fillStyle = '#1b141a'
          ctx.fillRect(px, py, 6, 6)
          ctx.fillStyle = pal.accent
          ctx.fillRect(px + 1, py + 1, 4, 4)
        }
      }
      // Laser gate hazard warning stripe at col 15 on the short bridge
      if (showLaserStrip) {
        const lx = 15 * TILE_SIZE + TILE_SIZE / 2
        for (let y = by0 + 4; y < by0 + bh - 4; y += 10) {
          ctx.fillStyle = ((y - by0) / 10) % 2 === 0 ? 'rgba(255, 86, 178, 0.55)' : 'rgba(24, 14, 26, 0.72)'
          ctx.fillRect(lx - 4, y, 8, 7)
        }
      }
    }

    // Route A: Short bridge & East connector bridge
    drawSteelBridge(13, 11, 18, 13, true)
    drawSteelBridge(34, 12, 36, 15, false)

    // Route B: Northwest ramp & North flank steel-grate catwalk
    for (const [c0, r0, c1, r1] of [[6, 6, 8, 7], [6, 3, 36, 5]] as [number, number, number, number][]) {
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          if (tileAt(room.grid, c, r) !== 0) continue
          const px = c * TILE_SIZE
          const py = r * TILE_SIZE
          ctx.fillStyle = '#2d2930'
          ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE)
          ctx.fillStyle = '#3b353e'
          for (let gy = 3; gy < TILE_SIZE - 2; gy += 6) {
            ctx.fillRect(px + 2, py + gy, TILE_SIZE - 4, 3)
          }
          ctx.strokeStyle = 'rgba(255, 184, 77, 0.16)'
          ctx.lineWidth = 1
          ctx.strokeRect(px + 0.5, py + 0.5, TILE_SIZE - 1, TILE_SIZE - 1)
          // Subtle directional chevron arrows along upper catwalk
          if (r === 4 && c >= 9 && c <= 34 && c % 4 === 0) {
            ctx.strokeStyle = 'rgba(255, 191, 71, 0.5)'
            ctx.lineWidth = 2
            ctx.beginPath()
            ctx.moveTo(px + 10, py + 10)
            ctx.lineTo(px + 20, py + 16)
            ctx.lineTo(px + 10, py + 22)
            ctx.stroke()
          } else if (c === 7 && r === 6) {
            ctx.strokeStyle = 'rgba(255, 191, 71, 0.5)'
            ctx.lineWidth = 2
            ctx.beginPath()
            ctx.moveTo(px + 10, py + 21)
            ctx.lineTo(px + 16, py + 11)
            ctx.lineTo(px + 22, py + 21)
            ctx.stroke()
          }
        }
      }
    }

    // Highlighted south firing edge on north flank overlook (cols 20..25, row 5)
    const ox0 = 20 * TILE_SIZE
    const oy = 6 * TILE_SIZE - 4
    ctx.fillStyle = 'rgba(255, 92, 208, 0.72)'
    ctx.fillRect(ox0, oy, 6 * TILE_SIZE, 4)
    ctx.fillStyle = 'rgba(255, 229, 248, 0.6)'
    for (let x = ox0 + 8; x < ox0 + 6 * TILE_SIZE - 8; x += 24) {
      ctx.fillRect(x, oy + 1, 10, 2)
    }

    // Subtle foundry medallion centered in the loading bay (26.5, 14)
    ctx.save()
    ctx.translate(26.5 * TILE_SIZE, 14 * TILE_SIZE)
    ctx.globalAlpha = 0.55
    if (!drawAiSpriteIfReady(ctx, 'floorFoundryDecal', 0, 0, 128, 128)) {
      ctx.globalAlpha = 0.22
      for (const s of [16, 36, 54]) ctx.strokeRect(-s / 2, -s / 2, s, s)
    }
    ctx.restore()

    ctx.translate(worldW / 2, worldH / 2)
  } else if (room.templateId === 'spire_ascent') {
    ctx.globalAlpha = 1
    ctx.translate(-worldW / 2, -worldH / 2)
    // Mid cross connector bridge deck (cols 13..16, rows 19..20)
    for (let r = 19; r <= 20; r++) {
      for (let c = 13; c <= 16; c++) {
        if (tileAt(room.grid, c, r) !== 0) continue
        const px = c * TILE_SIZE
        const py = r * TILE_SIZE
        if (!drawAiSpriteIfReady(ctx, 'spireBridgeSlab', px + TILE_SIZE / 2, py + TILE_SIZE / 2, TILE_SIZE, TILE_SIZE)) {
          ctx.fillStyle = '#2d4d6b'
          ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE)
        }
      }
    }
    // Parapet ledge accents along south landing front edge & east high-ground rim
    if (isAiSpriteReady('spireLedge')) {
      for (let c = 8; c <= 20; c += 2) {
        drawAiSpriteIfReady(ctx, 'spireLedge', (c + 1) * TILE_SIZE, 24 * TILE_SIZE + 8, 64, 32)
      }
      ctx.save()
      for (let r = 12; r <= 22; r += 2) {
        ctx.save()
        ctx.translate(17 * TILE_SIZE + 6, (r + 1) * TILE_SIZE)
        ctx.rotate(-Math.PI / 2)
        drawAiSpriteIfReady(ctx, 'spireLedge', 0, 0, 64, 24)
        ctx.restore()
      }
      ctx.restore()
    }
    // North sanctuary circuit medallion
    ctx.save()
    ctx.translate(15 * TILE_SIZE, 6 * TILE_SIZE)
    ctx.globalAlpha = 0.58
    drawAiSpriteIfReady(ctx, 'floorCircuit', 0, 0, 128, 128)
    ctx.restore()
    ctx.translate(worldW / 2, worldH / 2)
  } else if (room.templateId === 'corona_l_bastion') {
    ctx.globalAlpha = 1
    ctx.translate(-worldW / 2, -worldH / 2)
    // Twin bridges east into SE corona hall (cols 17..20, rows 19..20 & 23..24)
    for (const [r0, r1] of [[19, 20], [23, 24]] as [number, number][]) {
      for (let r = r0; r <= r1; r++) {
        for (let c = 17; c <= 20; c++) {
          if (tileAt(room.grid, c, r) !== 0) continue
          const px = c * TILE_SIZE
          const py = r * TILE_SIZE
          if (!drawAiSpriteIfReady(ctx, 'bridgeSlab', px + TILE_SIZE / 2, py + TILE_SIZE / 2, TILE_SIZE, TILE_SIZE)) {
            ctx.fillStyle = '#523446'
            ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE)
          }
        }
      }
    }
    // Corner cliff ledges overlooking the NE magma abyss
    if (isAiSpriteReady('bastionLedge')) {
      drawAiSpriteIfReady(ctx, 'bastionLedge', 14 * TILE_SIZE, 10 * TILE_SIZE, 64, 24)
      drawAiSpriteIfReady(ctx, 'bastionLedge', 16 * TILE_SIZE, 19 * TILE_SIZE, 64, 24)
      drawAiSpriteIfReady(ctx, 'bastionLedge', 21.5 * TILE_SIZE, 14.5 * TILE_SIZE, 64, 24)
      drawAiSpriteIfReady(ctx, 'bastionLedge', 38.5 * TILE_SIZE, 14.5 * TILE_SIZE, 64, 24)
    }
    // SE hall corona medallion
    ctx.save()
    ctx.translate(30 * TILE_SIZE, 20 * TILE_SIZE)
    ctx.globalAlpha = 0.56
    drawAiSpriteIfReady(ctx, 'floorCoronaDecal', 0, 0, 128, 128)
    ctx.restore()
    ctx.translate(worldW / 2, worldH / 2)
  } else {
    // Subdued chapter-specific floor medallion only when center 2x2 is solid floor (avoid floating over pits)
    const c0 = Math.floor((cols - 1) / 2)
    const c1 = Math.floor(cols / 2)
    const r0 = Math.floor((rows - 1) / 2)
    const r1 = Math.floor(rows / 2)
    const centerSolid =
      tileAt(room.grid, c0, r0) === 0 &&
      tileAt(room.grid, c1, r0) === 0 &&
      tileAt(room.grid, c0, r1) === 0 &&
      tileAt(room.grid, c1, r1) === 0
    if (centerSolid) {
      ctx.globalAlpha = 0.62
      const decalKey = room.biome === 'foundry' ? 'floorFoundryDecal' : room.biome === 'corona' ? 'floorCoronaDecal' : 'floorCircuit'
      const drewDecal = drawAiSpriteIfReady(ctx, decalKey, 0, 0, 128, 128)
      if (!drewDecal) {
        ctx.globalAlpha = 0.22
        for (const s of [16, 36, 54]) {
          ctx.strokeRect(-s / 2, -s / 2, s, s)
        }
        ctx.beginPath()
        ctx.moveTo(-120, 0); ctx.lineTo(-28, 0)
        ctx.moveTo(28, 0); ctx.lineTo(120, 0)
        ctx.moveTo(0, -160); ctx.lineTo(0, -28)
        ctx.moveTo(0, 28); ctx.lineTo(0, 100)
        ctx.stroke()
      }
    }
  }
  ctx.restore()

  // Subtle corner floor circuit accents (very low opacity so laser switch wiring stands out)
  ctx.save()
  ctx.strokeStyle = pal.circuit
  ctx.lineWidth = 1
  ctx.globalAlpha = 0.18
  const glyphSpots = [
    [6, 6], [cols - 8, rows - 4]
  ]
  for (const [gc, gr] of glyphSpots) {
    if (tileAt(room.grid, gc, gr) !== 0) continue
    const gx = gc * TILE_SIZE + 8
    const gy = gr * TILE_SIZE + 10
    ctx.beginPath()
    ctx.moveTo(gx, gy)
    ctx.lineTo(gx + 14, gy)
    ctx.lineTo(gx + 14, gy + 12)
    ctx.lineTo(gx + 26, gy + 12)
    ctx.stroke()
    ctx.strokeRect(gx - 3, gy - 3, 6, 6)
  }
  ctx.restore()

  // Entry landing pad decal marking player spawn & entry orientation
  if (isAiSpriteReady('spawnPad')) {
    ctx.save()
    ctx.globalAlpha = 0.78
    drawAiSpriteIfReady(ctx, 'spawnPad', room.spawn.x, room.spawn.y, 64, 64)
    ctx.restore()
  }

  // 4. North exit staircase (only when room actually has a north exit; skip once AI stair sprite is ready)
  const northExit = room.exits.find(ex => ex.y < 140)
  if (northExit && !isAiSpriteReady('stairNorth')) {
    const sx = Math.round(northExit.x - TILE_SIZE * 2)
    ctx.fillStyle = pal.cliffDark
    ctx.fillRect(sx, 0, TILE_SIZE * 4, TILE_SIZE * 1.5)
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#5c7c92' : '#436178'
      ctx.fillRect(sx + 6, 4 + i * 7, TILE_SIZE * 4 - 12, 5)
      ctx.fillStyle = pal.circuit
      ctx.globalAlpha = 0.3
      ctx.fillRect(sx + 6, 4 + i * 7, 4, 5)
      ctx.fillRect(sx + TILE_SIZE * 4 - 10, 4 + i * 7, 4, 5)
      ctx.globalAlpha = 1
    }
  }

  // 5. Props (obelisks, pillars, glowing crystals, crates)
  for (const prop of room.props) {
    switch (prop.kind) {
      case 'obelisk':
        if (!drawAiSpriteIfReady(ctx, 'obelisk', prop.x, prop.y - 20, 26, 78)) {
          drawObelisk(ctx, prop.x, prop.y, pal.accent)
        }
        break
      case 'ruin_slab':
        if (!drawAiSpriteIfReady(ctx, 'ruinSlab', prop.x, prop.y - 8, 32, 40)) {
          drawRuinSlab(ctx, prop.x, prop.y, pal.accent)
        }
        break
      case 'pedestal':
        if (!drawAiSpriteIfReady(ctx, 'pedestal', prop.x, prop.y - 4, 34, 32)) {
          drawPedestal(ctx, prop.x, prop.y, pal.accent)
        }
        break
      case 'pillar':
        if (room.templateId === 'corona_l_bastion' && drawAiSpriteIfReady(ctx, 'bastionPillar', prop.x, prop.y - 12, 42, 56)) {
          break
        }
        if (!drawAiSpriteIfReady(ctx, 'pillar', prop.x, prop.y - 12, 40, 54)) {
          drawPillar(ctx, prop.x, prop.y, pal.accent, room.biome)
        }
        break
      case 'crystal_pink':
        if (!drawAiSpriteIfReady(ctx, 'crystalPink', prop.x, prop.y - 10, 28, 42)) {
          drawPixelCrystal(ctx, prop.x, prop.y, pal.crystalMain, pal.crystalHi)
        }
        break
      case 'crystal_cyan':
        if (!drawAiSpriteIfReady(ctx, 'crystalCyan', prop.x, prop.y - 10, 28, 42)) {
          drawPixelCrystal(ctx, prop.x, prop.y, '#33d6ff', '#d6ffff')
        }
        break
      case 'crystal_gold':
        if (!drawAiSpriteIfReady(ctx, 'crystalGold', prop.x, prop.y - 10, 28, 42)) {
          drawPixelCrystal(ctx, prop.x, prop.y, '#ffab2e', '#fff6a1')
        }
        break
      case 'crate':
        if (!drawAiSpriteIfReady(ctx, 'crate', prop.x, prop.y - 3, 29, 30)) {
          ctx.fillStyle = '#33243b'
          ctx.fillRect(prop.x - 10, prop.y - 10, 20, 20)
          ctx.fillStyle = '#c88c46'
          ctx.fillRect(prop.x - 8, prop.y - 8, 16, 16)
          ctx.fillStyle = '#1b1428'
          ctx.fillRect(prop.x - 3, prop.y - 3, 6, 6)
          ctx.fillStyle = pal.accent
          ctx.fillRect(prop.x - 1, prop.y - 1, 2, 2)
        }
        break
      case 'conduit':
        if (!drawAiSpriteIfReady(ctx, 'conduit', prop.x, prop.y, 28, 28)) {
          ctx.fillStyle = '#2b2438'
          ctx.fillRect(prop.x - 10, prop.y - 10, 20, 20)
          ctx.strokeStyle = pal.accent
          ctx.lineWidth = 2
          ctx.strokeRect(prop.x - 7, prop.y - 7, 14, 14)
          ctx.fillStyle = pal.accent
          ctx.fillRect(prop.x - 2, prop.y - 2, 4, 4)
        }
        break
      case 'lava_vent':
        if (!drawAiSpriteIfReady(ctx, 'lavaVent', prop.x, prop.y - 4, 38, 28)) {
          ctx.fillStyle = '#2e1a24'
          ctx.beginPath()
          ctx.ellipse(prop.x, prop.y, 16, 10, 0, 0, Math.PI * 2)
          ctx.fill()
          ctx.fillStyle = '#ff5733'
          ctx.beginPath()
          ctx.ellipse(prop.x, prop.y, 11, 6, 0, 0, Math.PI * 2)
          ctx.fill()
        }
        break
      case 'foundry_container':
        drawAiSpriteIfReady(ctx, 'foundryContainer', prop.x, prop.y - 6, 44, 36)
        break
      case 'foundry_gear':
        drawAiSpriteIfReady(ctx, 'foundryGear', prop.x, prop.y, 34, 34)
        break
      case 'foundry_sign':
        drawAiSpriteIfReady(ctx, 'foundrySign', prop.x, prop.y - 8, 30, 38)
        break
      case 'foundry_barrier':
        drawAiSpriteIfReady(ctx, 'foundryBarrier', prop.x, prop.y - 4, 44, 28)
        break
      case 'foundry_pipe':
        drawAiSpriteIfReady(ctx, 'foundryPipe', prop.x, prop.y - 6, 38, 34)
        break
      case 'corona_obsidian':
        drawAiSpriteIfReady(ctx, 'coronaObsidian', prop.x, prop.y - 10, 36, 46)
        break
      case 'corona_magma_pillar':
        drawAiSpriteIfReady(ctx, 'coronaMagmaPillar', prop.x, prop.y - 14, 40, 56)
        break
      case 'corona_wreckage':
        drawAiSpriteIfReady(ctx, 'coronaWreckage', prop.x, prop.y - 4, 42, 34)
        break
      case 'corona_shard':
        drawAiSpriteIfReady(ctx, 'coronaShard', prop.x, prop.y - 8, 34, 42)
        break
      case 'corona_brazier':
        drawAiSpriteIfReady(ctx, 'coronaBrazier', prop.x, prop.y - 8, 34, 42)
        break
    }
  }

  return canvas
}

const targetMaxHp = new Map<string, number>()
let lastRoomCacheKey = ''

function propSpriteKey(kind: RoomProp['kind'], templateId: string): AiSpriteKey | null {
  switch (kind) {
    case 'pillar':
      return templateId === 'corona_l_bastion' ? 'bastionPillar' : 'pillar'
    case 'obelisk':
      return 'obelisk'
    case 'ruin_slab':
      return 'ruinSlab'
    case 'pedestal':
      return 'pedestal'
    case 'crystal_pink':
      return 'crystalPink'
    case 'crystal_cyan':
      return 'crystalCyan'
    case 'crystal_gold':
      return 'crystalGold'
    case 'crate':
      return 'crate'
    case 'conduit':
      return 'conduit'
    case 'lava_vent':
      return 'lavaVent'
    case 'foundry_container':
      return 'foundryContainer'
    case 'foundry_gear':
      return 'foundryGear'
    case 'foundry_sign':
      return 'foundrySign'
    case 'foundry_barrier':
      return 'foundryBarrier'
    case 'foundry_pipe':
      return 'foundryPipe'
    case 'corona_obsidian':
      return 'coronaObsidian'
    case 'corona_magma_pillar':
      return 'coronaMagmaPillar'
    case 'corona_wreckage':
      return 'coronaWreckage'
    case 'corona_shard':
      return 'coronaShard'
    case 'corona_brazier':
      return 'coronaBrazier'
    default:
      return null
  }
}

export function renderWorldStatic(ctx2d: CanvasRenderingContext2D, room: WorldRoom): void {
  if (typeof document === 'undefined') return
  const cols = gridCols(room.grid)
  const rows = gridRows(room.grid)
  const bgKey: AiSpriteKey = room.biome === 'foundry' ? 'bgFoundry' : room.biome === 'corona' ? 'bgCorona' : 'bgRing'
  const floorKey: AiSpriteKey = room.biome === 'foundry' ? 'floorFoundry' : room.biome === 'corona' ? 'floorCorona' : 'floorRing'
  const wallKey: AiSpriteKey = room.biome === 'foundry' ? 'wallBlockFoundry' : room.biome === 'corona' ? 'wallBlockCorona' : 'wallBlockRing'
  const decalKey: AiSpriteKey = room.biome === 'foundry' ? 'floorFoundryDecal' : room.biome === 'corona' ? 'floorCoronaDecal' : 'floorCircuit'
  const requiredKeys = new Set<AiSpriteKey>([
    bgKey,
    floorKey,
    wallKey,
    decalKey,
    'stairNorth',
    'stairSouth',
    'stairNextChapter',
    'spawnPad',
    'bridgeSlab',
    'spireBridgeSlab',
    'spireLedge',
    'bastionLedge',
  ])
  if (room.biome === 'corona') requiredKeys.add('lavaPoolCorona')
  for (const prop of room.props) {
    const pk = propSpriteKey(prop.kind, room.templateId)
    if (pk) requiredKeys.add(pk)
  }
  let allReady = true
  for (const k of requiredKeys) {
    if (!isAiSpriteReady(k)) allReady = false
  }
  const bgReady = allReady ? '1' : '0'
  const key = `${room.seed}:${room.chapter}:${room.index}:${room.templateId}:${room.flow}:${cols}x${rows}:${bgReady}`
  if (key !== lastRoomCacheKey) {
    targetMaxHp.clear()
    lastRoomCacheKey = key
  }
  let cached = staticCache.get(key)
  if (!cached) {
    if (staticCache.size > 24) {
      const oldest = staticCache.keys().next().value
      if (oldest) staticCache.delete(oldest)
    }
    cached = buildStaticCanvas(room)
    staticCache.set(key, cached)
  }
  ctx2d.imageSmoothingEnabled = false
  // Draw full cached world shifted by -CROP_TOP so outer camera translation works for any grid size
  ctx2d.drawImage(cached, 0, -CROP_TOP)
}

function drawTargetBrackets(ctx: CanvasRenderingContext2D, r: number, color: string): void {
  const b = r + 5
  const s = 5
  ctx.save()
  ctx.strokeStyle = 'rgba(10, 6, 18, 0.85)'
  ctx.lineWidth = 3
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    ctx.beginPath()
    ctx.moveTo(sx * (b - s), sy * b)
    ctx.lineTo(sx * b, sy * b)
    ctx.lineTo(sx * b, sy * (b - s))
    ctx.stroke()
  }
  ctx.strokeStyle = color
  ctx.lineWidth = 1.5
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    ctx.beginPath()
    ctx.moveTo(sx * (b - s), sy * b)
    ctx.lineTo(sx * b, sy * b)
    ctx.lineTo(sx * b, sy * (b - s))
    ctx.stroke()
  }
  ctx.restore()
}

function drawBrokenLaserControl(ctx: CanvasRenderingContext2D, t: TargetEntity): void {
  ctx.save()
  ctx.translate(Math.round(t.x), Math.round(t.y))
  // Grounded charred pedestal showing the switch was destroyed
  ctx.fillStyle = 'rgba(0,0,0,0.42)'
  ctx.beginPath()
  ctx.ellipse(0, 9, 14, 5, 0, 0, Math.PI * 2)
  ctx.fill()
  if (drawAiSpriteIfReady(ctx, 'laserSwitchBroken', 0, -4, 34, 34)) {
    ctx.restore()
    return
  }
  ctx.fillStyle = '#1f1c28'
  ctx.strokeStyle = '#534d63'
  ctx.lineWidth = 1.5
  ctx.fillRect(-11, -7, 22, 15)
  ctx.strokeRect(-11, -7, 22, 15)
  // Dark unlit lamp housing & snapped switch lever
  ctx.fillStyle = '#322e3d'
  ctx.fillRect(-6, -4, 12, 7)
  ctx.strokeStyle = '#6c667d'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(-4, -3)
  ctx.lineTo(4, 3)
  ctx.moveTo(4, -3)
  ctx.lineTo(-4, 3)
  ctx.stroke()
  ctx.restore()
}

function drawDisabledShieldNode(ctx: CanvasRenderingContext2D, t: TargetEntity): void {
  ctx.save()
  ctx.translate(Math.round(t.x), Math.round(t.y))
  ctx.fillStyle = 'rgba(0,0,0,0.38)'
  ctx.beginPath()
  ctx.ellipse(0, 12, 14, 5, 0, 0, Math.PI * 2)
  ctx.fill()
  if (!drawAiSpriteIfReady(ctx, 'shieldNodeOff', 0, -6, 33, 42)) {
    ctx.fillStyle = '#23202c'
    ctx.strokeStyle = '#555066'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(0, 0, 10, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }
  ctx.restore()
}

function drawTargetEntity(
  ctx: CanvasRenderingContext2D,
  t: TargetEntity,
  timeMs: number,
  bossPos?: Vec | null,
  activeLasers: RoomHazard[] = []
): void {
  const pulse = 0.5 + 0.5 * Math.sin(timeMs * 0.006 + t.x)
  const tagLower = String(t.tag).toLowerCase()
  const idLower = String(t.id).toLowerCase()
  const isLaserCtrl = isLaserControlTag(tagLower)
  const isGravity = isGravityTag(tagLower)
  const isForgeArm = idLower === 'forge_arm_l' || idLower === 'forge_arm_r'
  const isCoronaCore = idLower.includes('corona_core')
  ctx.save()

  if ((isNodeTag(t.tag) || isCoronaCore) && bossPos) {
    // High-contrast shield tether connecting shield node / corona split core to Titan boss
    ctx.strokeStyle = 'rgba(18, 8, 28, 0.7)'
    ctx.lineWidth = 8
    ctx.beginPath()
    ctx.moveTo(t.x, t.y)
    ctx.lineTo(bossPos.x, bossPos.y)
    ctx.stroke()
    ctx.strokeStyle = isCoronaCore ? 'rgba(255, 220, 102, 0.42)' : 'rgba(255, 192, 66, 0.34)'
    ctx.lineWidth = 5
    ctx.beginPath()
    ctx.moveTo(t.x, t.y)
    ctx.lineTo(bossPos.x, bossPos.y)
    ctx.stroke()
    ctx.strokeStyle = isCoronaCore ? '#fff3a8' : '#ffd166'
    ctx.lineWidth = 2
    ctx.setLineDash([8, 5])
    ctx.lineDashOffset = -timeMs * 0.04
    ctx.beginPath()
    ctx.moveTo(t.x, t.y)
    ctx.lineTo(bossPos.x, bossPos.y)
    ctx.stroke()
    ctx.setLineDash([])
  }

  // Articulated hydraulic arm struts linking Forge Titan body to its active mechanical arms
  if (isForgeArm && bossPos) {
    const isLeft = idLower === 'forge_arm_l'
    const shX = bossPos.x + (isLeft ? -26 : 26)
    const shY = bossPos.y + 6
    const elbowX = (shX + t.x) * 0.5 + (isLeft ? -16 : 16)
    const elbowY = (shY + t.y) * 0.5 - 8
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#120b16'
    ctx.lineWidth = 11
    ctx.beginPath()
    ctx.moveTo(shX, shY)
    ctx.lineTo(elbowX, elbowY)
    ctx.lineTo(t.x, t.y)
    ctx.stroke()
    ctx.strokeStyle = '#5c4b58'
    ctx.lineWidth = 7
    ctx.stroke()
    ctx.strokeStyle = '#ff9d3d'
    ctx.lineWidth = 2
    ctx.setLineDash([6, 4])
    ctx.lineDashOffset = -timeMs * 0.03
    ctx.stroke()
    ctx.setLineDash([])
    // Elbow joint rivet
    ctx.fillStyle = '#241a24'
    ctx.strokeStyle = '#ffb85c'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(elbowX, elbowY, 5, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.restore()
  }

  // High-contrast conduit wire linking laser control switch to BOTH emitters of its laser gate
  if (isLaserCtrl && activeLasers.length > 0) {
    let best: RoomHazard | null = null
    let bestD = Infinity
    for (const h of activeLasers) {
      const mx = (h.x + (h.x2 ?? h.x)) * 0.5
      const my = (h.y + (h.y2 ?? h.y)) * 0.5
      const d = Math.hypot(t.x - mx, t.y - my)
      if (d < bestD) { bestD = d; best = h }
    }
    if (best) {
      const ex1 = best.x
      const ey1 = best.y
      const ex2 = best.x2 ?? best.x
      const ey2 = best.y2 ?? best.y
      const nearEnd = Math.hypot(t.x - ex1, t.y - ey1) <= Math.hypot(t.x - ex2, t.y - ey2)
        ? { x: ex1, y: ey1 }
        : { x: ex2, y: ey2 }
      const midX = (t.x + nearEnd.x) * 0.5
      ctx.save()
      // Dark cable sheath under glowing conduit so it reads even when desaturated
      ctx.strokeStyle = 'rgba(12, 6, 22, 0.85)'
      ctx.lineWidth = 5
      ctx.beginPath()
      ctx.moveTo(t.x, t.y)
      ctx.lineTo(midX, t.y)
      ctx.lineTo(midX, nearEnd.y)
      ctx.lineTo(nearEnd.x, nearEnd.y)
      ctx.stroke()
      ctx.strokeStyle = '#ff5cd0'
      ctx.lineWidth = 2.2
      ctx.stroke()
      ctx.setLineDash([5, 7])
      ctx.lineDashOffset = -timeMs * 0.045
      ctx.strokeStyle = '#ffe5f8'
      ctx.lineWidth = 1.6
      ctx.stroke()
      ctx.restore()
    }
  }

  ctx.translate(Math.round(t.x), Math.round(t.y))
  if (isNodeTag(t.tag)) {
    // Octagonal glowing power node (shield generator)
    ctx.fillStyle = 'rgba(0,0,0,0.48)'
    ctx.beginPath()
    ctx.ellipse(0, 12, 15, 5.5, 0, 0, Math.PI * 2)
    ctx.fill()
    if (!drawAiSpriteIfReady(ctx, 'shieldNode', 0, -6, 33, 42)) {
      ctx.fillStyle = '#191124'
      ctx.strokeStyle = '#ffd166'
      ctx.lineWidth = 2.4
      ctx.beginPath()
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 * i) / 8 + Math.PI / 8
        const px = Math.cos(a) * 13
        const py = Math.sin(a) * 13
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = pulse > 0.5 ? '#ffe78a' : '#ffaa33'
      ctx.beginPath()
      ctx.arc(0, 0, 6.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.beginPath()
      ctx.arc(0, 0, 3, 0, Math.PI * 2)
      ctx.fill()
    }
    drawTargetBrackets(ctx, 14, '#ffd166')
  } else if (tagLower === 'barrel') {
    const prevMax = targetMaxHp.get(t.id) ?? 0
    const knownMax = Math.max(prevMax, t.hp)
    if (knownMax > prevMax) targetMaxHp.set(t.id, knownMax)
    const isBurning = t.hp < knownMax
    // Cylindrical pressurized energy canister + curved lit fuse & spark (clearly distinct from boxy bots)
    ctx.fillStyle = 'rgba(0,0,0,0.46)'
    ctx.beginPath()
    ctx.ellipse(0, 11, 13, 5, 0, 0, Math.PI * 2)
    ctx.fill()
    // Subtle attackable danger aura
    ctx.strokeStyle = isBurning
      ? `rgba(255, 168, 62, ${0.42 + pulse * 0.4})`
      : `rgba(255, 110, 82, ${0.28 + pulse * 0.28})`
    ctx.lineWidth = isBurning ? 2.2 : 1.5
    ctx.beginPath()
    ctx.arc(0, 2, t.radius + 4, 0, Math.PI * 2)
    ctx.stroke()
    const barrelKey = isBurning && isAiSpriteReady('canisterBurning') ? 'canisterBurning' : 'canister'
    if (!drawAiSpriteIfReady(ctx, barrelKey, 0, -6, isBurning ? 28 : 25, 40)) {
      // Dark outline cylinder
      ctx.fillStyle = '#160b12'
      ctx.beginPath()
      ctx.ellipse(0, 9, 11, 4.5, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillRect(-11, -9, 22, 18)
      ctx.beginPath()
      ctx.ellipse(0, -9, 11, 4.5, 0, 0, Math.PI * 2)
      ctx.fill()
      // Cylinder body (crimson/orange metal with curved highlight)
      ctx.fillStyle = '#d93d32'
      ctx.fillRect(-9, -8, 18, 16)
      ctx.beginPath()
      ctx.ellipse(0, 8, 9, 3.2, 0, 0, Math.PI)
      ctx.fill()
      // Metallic rim hoops & bright left specular stripe for cylindrical volume
      ctx.fillStyle = '#ff8a6b'
      ctx.fillRect(-7, -7, 4, 15)
      ctx.fillStyle = '#ffd166'
      ctx.fillRect(-9, -2, 18, 5)
      // High-contrast hazard diamond emblem on belly
      ctx.fillStyle = '#180c12'
      ctx.beginPath()
      ctx.moveTo(0, -4.5)
      ctx.lineTo(4.5, 0.5)
      ctx.lineTo(0, 5.5)
      ctx.lineTo(-4.5, 0.5)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = '#fff3a8'
      ctx.fillRect(-1, -2.5, 2, 3.5)
      ctx.fillRect(-1, 2, 2, 1.5)
      // Metallic top lid
      ctx.fillStyle = '#9aa8ba'
      ctx.beginPath()
      ctx.ellipse(0, -9, 9, 3.5, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#312536'
      ctx.beginPath()
      ctx.ellipse(0, -9, 4, 1.8, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    // Curved lit fuse cord rising from top cap + crackling spark star
    ctx.strokeStyle = '#180e16'
    ctx.lineWidth = 3.5
    ctx.beginPath()
    ctx.moveTo(0, -24)
    ctx.quadraticCurveTo(3, -30, 8, -31)
    ctx.stroke()
    ctx.strokeStyle = '#ffd994'
    ctx.lineWidth = 1.8
    ctx.stroke()
    const spR = 3.2 + pulse * 2.2
    ctx.fillStyle = '#fff9cc'
    ctx.beginPath()
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * i) / 4 + timeMs * 0.012
      const rad = i % 2 === 0 ? spR + 2 : spR * 0.42
      const px = 8 + Math.cos(a) * rad
      const py = -31 + Math.sin(a) * rad
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
    ctx.fill()
    drawTargetBrackets(ctx, 13, '#ff9866')
  } else if (isLaserCtrl) {
    ctx.fillStyle = 'rgba(0,0,0,0.48)'
    ctx.beginPath()
    ctx.ellipse(0, 10, 15, 5.5, 0, 0, Math.PI * 2)
    ctx.fill()
    if (!drawAiSpriteIfReady(ctx, 'laserSwitch', 0, -4, 34, 32)) {
      ctx.fillStyle = '#140c20'
      ctx.strokeStyle = '#ff5cd0'
      ctx.lineWidth = 2.2
      ctx.beginPath()
      ctx.moveTo(-13, 9)
      ctx.lineTo(-10, -8)
      ctx.lineTo(10, -8)
      ctx.lineTo(13, 9)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#2d153b'
      ctx.fillRect(-7, -3, 14, 8)
      ctx.fillStyle = pulse > 0.4 ? '#ff8ee6' : '#ff3bb3'
      ctx.fillRect(-5, -1, 4, 4)
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(1, -1, 4, 4)
      ctx.strokeStyle = '#140c20'
      ctx.lineWidth = 5
      ctx.beginPath()
      ctx.moveTo(7, -2)
      ctx.lineTo(15, -13)
      ctx.stroke()
      ctx.strokeStyle = '#dfe8ff'
      ctx.lineWidth = 2.5
      ctx.stroke()
      ctx.fillStyle = '#ff4ec3'
      ctx.beginPath()
      ctx.arc(15, -13, 3.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#6c5a85'
      ctx.fillRect(-2, -16, 4, 8)
      ctx.fillStyle = `rgba(255, 92, 208, ${0.28 + pulse * 0.32})`
      ctx.beginPath()
      ctx.arc(0, -18, 7 + pulse * 3, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.strokeStyle = '#ff3bb3'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(0, -18, 4.2, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
    drawTargetBrackets(ctx, 14, '#ff7ee0')
  } else if (isGravity) {
    // Gravity well device: unmistakable inward-suction chevrons (readable even in grayscale still!)
    ctx.save()
    ctx.setLineDash([7, 6])
    ctx.lineDashOffset = timeMs * 0.025
    ctx.strokeStyle = 'rgba(182, 162, 255, 0.44)'
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.arc(0, 0, 132, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])
    // 4 unmistakable solid inward-pointing arrows converging on the gravity core (clear even in grayscale!)
    for (let i = 0; i < 4; i++) {
      const ang = (Math.PI / 4) + i * (Math.PI / 2)
      ctx.save()
      ctx.rotate(ang)
      const shift = ((timeMs * 0.022 + i * 7) % 14)
      const tipX = 24 - shift * 0.35
      const tailX = tipX + 20
      // Dark backing stroke for high contrast
      ctx.strokeStyle = 'rgba(10, 6, 20, 0.88)'
      ctx.lineWidth = 4.5
      ctx.beginPath()
      ctx.moveTo(tailX, 0)
      ctx.lineTo(tipX + 4, 0)
      ctx.stroke()
      ctx.fillStyle = 'rgba(10, 6, 20, 0.9)'
      ctx.beginPath()
      ctx.moveTo(tipX - 2, 0)
      ctx.lineTo(tipX + 10, -7)
      ctx.lineTo(tipX + 10, 7)
      ctx.closePath()
      ctx.fill()
      // Bright violet-white inward arrow
      ctx.strokeStyle = '#c4b5fd'
      ctx.lineWidth = 2.2
      ctx.beginPath()
      ctx.moveTo(tailX, 0)
      ctx.lineTo(tipX + 5, 0)
      ctx.stroke()
      ctx.fillStyle = '#ede9fe'
      ctx.beginPath()
      ctx.moveTo(tipX, 0)
      ctx.lineTo(tipX + 8.5, -5)
      ctx.lineTo(tipX + 8.5, 5)
      ctx.closePath()
      ctx.fill()
      // Outer converging mote
      const progress = ((timeMs * 0.0008 + i * 0.25) % 1)
      const md = 118 * (1 - progress) + 52
      ctx.fillStyle = `rgba(224, 214, 255, ${0.28 + 0.68 * Math.sin(progress * Math.PI)})`
      ctx.fillRect(md - 2, -2, 4, 4)
      ctx.restore()
    }
    ctx.restore()
    // Grounded singularity pedestal
    ctx.fillStyle = 'rgba(0,0,0,0.52)'
    ctx.beginPath()
    ctx.ellipse(0, 11, 17, 6.5, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#110a20'
    ctx.strokeStyle = '#c4b5fd'
    ctx.lineWidth = 2.2
    ctx.beginPath()
    ctx.arc(0, 0, 15, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    // Counter-rotating vortex arcs
    ctx.save()
    ctx.rotate(timeMs * 0.0032)
    ctx.strokeStyle = '#a78bfa'
    ctx.lineWidth = 2.4
    ctx.beginPath()
    ctx.arc(0, 0, 11.5, 0, Math.PI * 1.35)
    ctx.stroke()
    ctx.restore()
    ctx.save()
    ctx.rotate(-timeMs * 0.0048)
    ctx.strokeStyle = '#7dd3fc'
    ctx.lineWidth = 1.8
    ctx.beginPath()
    ctx.arc(0, 0, 7.5, 0, Math.PI * 1.3)
    ctx.stroke()
    ctx.restore()
    // Black singularity center with bright event-horizon rim (or AI gravity device sprite)
    if (!drawAiSpriteIfReady(ctx, 'gravityDevice', 0, -4, 32, 42)) {
      ctx.fillStyle = '#07030f'
      ctx.strokeStyle = '#f5f3ff'
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.arc(0, 0, 4 + pulse * 1.1, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
  } else if (isForgeArm) {
    // Distinct mechanical Boss arms (left = wide tri-flamer claw, right = rotary magma drum cannon)
    const isLeft = idLower === 'forge_arm_l'
    const r = Math.max(18, t.radius)
    ctx.fillStyle = 'rgba(0,0,0,0.5)'
    ctx.beginPath()
    ctx.ellipse(0, r * 0.85, r * 0.95, 7, 0, 0, Math.PI * 2)
    ctx.fill()

    ctx.save()
    ctx.scale(isLeft ? -1 : 1, 1)
    const drewArm = drawAiSpriteIfReady(ctx, 'forgeArm', 0, 0, 44, 41)
    ctx.restore()
    if (!drewArm) {
      if (isLeft) {
        ctx.fillStyle = '#140c16'
        ctx.strokeStyle = '#ffb347'
        ctx.lineWidth = 2.4
        ctx.beginPath()
        ctx.moveTo(-r * 0.7, -r * 0.9)
        ctx.lineTo(r * 0.7, -r * 0.9)
        ctx.lineTo(r * 1.05, r * 0.25)
        ctx.lineTo(r * 0.55, r * 0.95)
        ctx.lineTo(-r * 0.55, r * 0.95)
        ctx.lineTo(-r * 1.05, r * 0.25)
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = '#4f3a47'
        ctx.fillRect(-r * 0.65, -r * 0.68, r * 1.3, r * 0.95)
        for (const ox of [-9, 0, 9]) {
          ctx.fillStyle = '#251722'
          ctx.fillRect(ox - 3, r * 0.15, 6, 11)
          ctx.fillStyle = pulse > 0.45 ? '#fff3a8' : '#ff7b2e'
          ctx.fillRect(ox - 2, r * 0.45, 4, 6)
        }
        ctx.fillStyle = '#ff6a2b'
        ctx.fillRect(-6, -7, 12, 7)
        ctx.fillStyle = '#fff5b8'
        ctx.fillRect(-4, -5, 8, 3)
      } else {
        ctx.fillStyle = '#140c16'
        ctx.strokeStyle = '#ff8c42'
        ctx.lineWidth = 2.4
        ctx.beginPath()
        for (let i = 0; i < 8; i++) {
          const a = (Math.PI * 2 * i) / 8 + Math.PI / 8
          const px = Math.cos(a) * (r * 0.98)
          const py = Math.sin(a) * (r * 0.98)
          if (i === 0) ctx.moveTo(px, py)
          else ctx.lineTo(px, py)
        }
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = '#473443'
        ctx.beginPath()
        ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2)
        ctx.fill()
        for (let i = 0; i < 6; i++) {
          const a = (Math.PI * 2 * i) / 6 + timeMs * 0.0018
          const bx = Math.cos(a) * (r * 0.46)
          const by = Math.sin(a) * (r * 0.46)
          ctx.fillStyle = '#120812'
          ctx.beginPath()
          ctx.arc(bx, by, 3.4, 0, Math.PI * 2)
          ctx.fill()
          ctx.fillStyle = '#ff9f43'
          ctx.beginPath()
          ctx.arc(bx, by, 1.8, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.fillStyle = pulse > 0.5 ? '#fff3a8' : '#ff5436'
        ctx.beginPath()
        ctx.arc(0, 0, 4.5, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    drawTargetBrackets(ctx, r + 1, '#ffd166')
  } else if (isCoronaCore) {
    // Distinct floating 3-wing solar prism split core (nothing like floor tiles or lava!)
    const r = Math.max(16, t.radius)
    const bob = Math.sin(timeMs * 0.007 + t.y) * 2.5
    ctx.fillStyle = 'rgba(0,0,0,0.48)'
    ctx.beginPath()
    ctx.ellipse(0, r + 4, r * 0.85, 5.5, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.translate(0, bob)
    ctx.save()
    ctx.rotate(timeMs * 0.0014)
    const drewCore = drawAiSpriteIfReady(ctx, 'coronaCore', 0, 0, 34, 33)
    ctx.restore()
    if (!drewCore) {
      ctx.save()
      ctx.rotate(timeMs * 0.0022)
      for (let i = 0; i < 3; i++) {
        ctx.save()
        ctx.rotate((Math.PI * 2 * i) / 3)
        ctx.fillStyle = '#1a0c24'
        ctx.strokeStyle = '#7ef9ff'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(0, -r - 5)
        ctx.lineTo(7, -6)
        ctx.lineTo(0, -2)
        ctx.lineTo(-7, -6)
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = '#d8fbff'
        ctx.beginPath()
        ctx.moveTo(0, -r - 2)
        ctx.lineTo(3.5, -7)
        ctx.lineTo(-3.5, -7)
        ctx.closePath()
        ctx.fill()
        ctx.restore()
      }
      ctx.restore()
      ctx.fillStyle = '#1f0d2b'
      ctx.strokeStyle = '#ffe57f'
      ctx.lineWidth = 2.4
      ctx.beginPath()
      ctx.moveTo(0, -11)
      ctx.lineTo(11, 0)
      ctx.lineTo(0, 11)
      ctx.lineTo(-11, 0)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = pulse > 0.5 ? '#ffffff' : '#ffe57f'
      ctx.beginPath()
      ctx.arc(0, 0, 5, 0, Math.PI * 2)
      ctx.fill()
    }
    drawTargetBrackets(ctx, r + 2, '#7ef9ff')
  } else if (t.tag === 'boss_part') {
    const r = Math.max(16, t.radius)
    ctx.fillStyle = '#241428'
    ctx.strokeStyle = '#ffb347'
    ctx.lineWidth = 2.4
    ctx.beginPath()
    ctx.moveTo(0, -r)
    ctx.lineTo(r, 0)
    ctx.lineTo(0, r)
    ctx.lineTo(-r, 0)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#ff6b57'
    ctx.beginPath()
    ctx.arc(0, 0, 6, 0, Math.PI * 2)
    ctx.fill()
    drawTargetBrackets(ctx, r + 1, '#ffd166')
  } else if (tagLower === 'dummy') {
    // Dedicated firing-range target dummy
    const tr = Math.max(14, t.radius)
    ctx.fillStyle = 'rgba(0,0,0,0.42)'
    ctx.beginPath()
    ctx.ellipse(0, tr * 0.65, tr * 0.85, 6, 0, 0, Math.PI * 2)
    ctx.fill()
    if (!drawAiSpriteIfReady(ctx, 'dummy', 0, -8, 30, 42)) {
      ctx.fillStyle = '#201833'
      ctx.fillRect(-5, tr * 0.25, 10, tr * 0.45)
      ctx.fillStyle = '#3c4b75'
      ctx.fillRect(-9, tr * 0.58, 18, 4)
      ctx.fillStyle = '#141a30'
      ctx.beginPath()
      ctx.arc(0, 0, tr, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = '#54f5ff'
      ctx.lineWidth = 2.5
      ctx.stroke()
      ctx.strokeStyle = '#ffd166'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(0, 0, tr * 0.66, 0, Math.PI * 2)
      ctx.stroke()
      ctx.fillStyle = pulse > 0.5 ? '#ff7c99' : '#ff4b72'
      ctx.beginPath()
      ctx.arc(0, 0, Math.max(4, tr * 0.34), 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#fff5f8'
      ctx.beginPath()
      ctx.arc(0, 0, Math.max(2, tr * 0.14), 0, Math.PI * 2)
      ctx.fill()
    }
  } else {
    // Destructible ruin crate
    if (!drawAiSpriteIfReady(ctx, 'crate', 0, -2, 29, 30)) {
      ctx.fillStyle = '#261d2f'
      ctx.fillRect(-11, -11, 22, 22)
      ctx.fillStyle = '#c48647'
      ctx.fillRect(-9, -9, 18, 18)
      ctx.fillStyle = '#fff0a8'
      ctx.fillRect(-3, -3, 6, 6)
    }
  }

  // Mini health bar above target (tracks peak observed hp per room so damage reads clearly)
  if (t.hp > 0 && tagLower !== 'dummy') {
    const prevMax = targetMaxHp.get(t.id) ?? 0
    const maxHp = Math.max(prevMax, t.hp)
    if (maxHp > prevMax) targetMaxHp.set(t.id, maxHp)
    const ratio = Math.max(0, Math.min(1, t.hp / Math.max(1, maxHp)))
    const bw = isForgeArm || isCoronaCore ? 36 : 26
    const by = tagLower === 'barrel'
      ? -40
      : -t.radius - (isForgeArm || isCoronaCore ? 14 : 11)
    ctx.fillStyle = '#0d0716'
    ctx.fillRect(-bw / 2 - 1, by - 1, bw + 2, 6)
    ctx.fillStyle = isNodeTag(t.tag) || isForgeArm
      ? '#ffd166'
      : isCoronaCore
        ? '#7ef9ff'
        : tagLower === 'barrel'
          ? '#ff6a52'
          : isLaserCtrl
            ? '#ff5cd0'
            : isGravity
              ? '#c4b5fd'
              : '#58f2ff'
    ctx.fillRect(-bw / 2, by, Math.max(1, Math.round(bw * ratio)), 4)
  }
  ctx.restore()
}

function drawBossEntity(ctx: CanvasRenderingContext2D, b: RenderBoss, timeMs: number): void {
  const bob = Math.sin(timeMs * 0.004) * 4
  const r = b.radius ?? 32
  ctx.save()
  ctx.translate(Math.round(b.x), Math.round(b.y + bob))

  // Ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.48)'
  ctx.beginPath()
  ctx.ellipse(0, r + 12 - bob, r * 1.05, 11, 0, 0, Math.PI * 2)
  ctx.fill()

  if (b.kind === 'forge') {
    // 锻炉巨像: heavy industrial foundry titan chassis with shoulder exhaust stacks & furnace grate
    if (!drawAiSpriteIfReady(ctx, 'titanForge', 0, -4, 112, 112)) {
      // Rear shoulder exhaust stacks
      ctx.fillStyle = '#18101a'
      ctx.strokeStyle = '#ff9a3c'
      ctx.lineWidth = 2
      ctx.fillRect(-r - 6, -r * 0.95, 11, 20)
      ctx.strokeRect(-r - 6, -r * 0.95, 11, 20)
      ctx.fillRect(r - 5, -r * 0.95, 11, 20)
      ctx.strokeRect(r - 5, -r * 0.95, 11, 20)
      // Heavy chamfered industrial chest hull
      ctx.fillStyle = '#241822'
      ctx.strokeStyle = '#ffad4d'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(-r * 1.02, -r * 0.62)
      ctx.lineTo(-r * 0.55, -r * 0.92)
      ctx.lineTo(r * 0.55, -r * 0.92)
      ctx.lineTo(r * 1.02, -r * 0.62)
      ctx.lineTo(r * 0.82, r * 0.82)
      ctx.lineTo(-r * 0.82, r * 0.82)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      // Inner armor bevel
      ctx.fillStyle = '#3d2c39'
      ctx.fillRect(-r * 0.72, -r * 0.56, r * 1.44, r * 1.05)
      // Glowing furnace core with vertical iron grate bars
      ctx.fillStyle = '#ff5436'
      ctx.fillRect(-15, -11, 30, 18)
      ctx.fillStyle = '#ffe994'
      ctx.fillRect(-11, -7, 22, 10)
      ctx.fillStyle = '#241822'
      ctx.fillRect(-5, -11, 3, 18)
      ctx.fillRect(3, -11, 3, 18)
      // Lower thruster glow
      ctx.fillStyle = '#ff8c38'
      ctx.fillRect(-14, r * 0.82, 9, 5 + (Math.sin(timeMs * 0.025) > 0 ? 3 : 0))
      ctx.fillRect(5, r * 0.82, 9, 5 + (Math.sin(timeMs * 0.025 + 1) > 0 ? 3 : 0))
    }
  } else if (b.kind === 'corona') {
    // 裂冠核心 / 日冕吞噬者: spiked solar crown + dark eclipse ring + incandescent core
    ctx.save()
    ctx.rotate(timeMs * 0.0005)
    const drewCorona = drawAiSpriteIfReady(ctx, 'titanCorona', 0, 0, 106, 112)
    ctx.restore()
    if (!drewCorona) {
      ctx.save()
      ctx.rotate(timeMs * 0.001)
      ctx.fillStyle = '#1e0b1f'
      ctx.strokeStyle = '#ffd166'
      ctx.lineWidth = 2.4
      ctx.beginPath()
      const spikes = 12
      for (let i = 0; i < spikes * 2; i++) {
        const a = (Math.PI * i) / spikes
        const rad = i % 2 === 0 ? r * 1.24 : r * 0.82
        const px = Math.cos(a) * rad
        const py = Math.sin(a) * rad
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.restore()
      // Eclipse ring & white-gold star heart
      ctx.fillStyle = '#ff6b3d'
      ctx.beginPath()
      ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#2b0f26'
      ctx.beginPath()
      ctx.arc(0, 0, r * 0.56, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#ffe885'
      ctx.beginPath()
      ctx.arc(0, 0, r * 0.34 + Math.sin(timeMs * 0.01) * 2.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.beginPath()
      ctx.arc(0, 0, r * 0.16, 0, Math.PI * 2)
      ctx.fill()
    }
  } else {
    // 守门者·幽瞳 (iconic floating violet crystal eye + golden segmented ring)
    if (!drawAiSpriteIfReady(ctx, 'titanEye', 0, 0, 102, 104)) {
      ctx.fillStyle = '#290d38'
      ctx.strokeStyle = '#e59cff'
      ctx.lineWidth = 2.2
      ctx.beginPath()
      ctx.moveTo(0, -r)
      ctx.lineTo(r * 0.72, 0)
      ctx.lineTo(0, r)
      ctx.lineTo(-r * 0.72, 0)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#a62cf2'
      ctx.beginPath()
      ctx.moveTo(0, -r * 0.78)
      ctx.lineTo(r * 0.48, 0)
      ctx.lineTo(0, r * 0.78)
      ctx.lineTo(-r * 0.48, 0)
      ctx.closePath()
      ctx.fill()
      // Glowing eye slit
      ctx.fillStyle = '#1d0826'
      ctx.beginPath()
      ctx.ellipse(0, 0, r * 0.2, r * 0.42, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#ffd4fc'
      ctx.fillRect(-2, -r * 0.3, 4, r * 0.6)
    }
  }

  // Rotating golden ring segments
  ctx.save()
  ctx.rotate(timeMs * 0.0012)
  ctx.strokeStyle = b.shielded ? '#ffd166' : 'rgba(255, 209, 102, 0.45)'
  ctx.lineWidth = b.shielded ? 4 : 2
  const segs = 8
  for (let i = 0; i < segs; i++) {
    const a0 = (Math.PI * 2 * i) / segs + 0.1
    const a1 = (Math.PI * 2 * (i + 1)) / segs - 0.1
    ctx.beginPath()
    ctx.arc(0, 0, r + 15, a0, a1)
    ctx.stroke()
  }
  ctx.restore()

  // Invulnerable shield dome
  if (b.shielded) {
    ctx.strokeStyle = 'rgba(255, 228, 128, 0.94)'
    ctx.fillStyle = 'rgba(255, 198, 70, 0.12)'
    ctx.lineWidth = 2.8
    ctx.beginPath()
    ctx.arc(0, 0, r + 23, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }

  // Boss 蓄力环 / 冲锋路径预警带（锻炉巨像重装冲锋）
  if ((b.windupMs ?? 0) > 0) {
    const pulse = 0.5 + 0.5 * Math.sin(timeMs * 0.032)
    if (b.aiState === 'windup' && (b.aiDirX !== undefined || b.aiDirY !== undefined)) {
      const ang = Math.atan2(b.aiDirY ?? 0, b.aiDirX ?? 1)
      ctx.save()
      ctx.rotate(ang)
      const len = 240
      const halfW = 18
      ctx.fillStyle = `rgba(251, 146, 60, ${0.14 + pulse * 0.14})`
      ctx.fillRect(0, -halfW, len, halfW * 2)
      ctx.strokeStyle = pulse > 0.6 ? '#fff3c4' : '#fb923c'
      ctx.lineWidth = 2.2
      ctx.setLineDash([10, 6])
      ctx.strokeRect(0, -halfW, len, halfW * 2)
      ctx.setLineDash([])
      // 箭头标线
      ctx.beginPath()
      for (const ox of [72, 140, 208]) {
        ctx.moveTo(ox - 10, -10)
        ctx.lineTo(ox + 2, 0)
        ctx.lineTo(ox - 10, 10)
      }
      ctx.stroke()
      ctx.restore()
    }
    ctx.save()
    ctx.globalAlpha = 0.62 + 0.32 * pulse
    ctx.strokeStyle = b.kind === 'forge' ? '#fb923c' : b.kind === 'corona' ? '#fde047' : '#e879f9'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(0, 0, r + 26 + pulse * 4, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  // 锻炉巨像撞柱过热僵直（stun）提示：闪烁电火花环 + 过热图标
  if (b.aiState === 'stun') {
    const flash = Math.floor(timeMs / 90) % 2 === 0
    ctx.save()
    ctx.strokeStyle = flash ? '#fef08a' : '#7ef9ff'
    ctx.lineWidth = 2.6
    ctx.setLineDash([6, 6])
    ctx.beginPath()
    ctx.arc(0, 0, r + 20, timeMs * 0.005, timeMs * 0.005 + Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])
    // 头顶三道闪烁散热星芒
    for (let i = -1; i <= 1; i++) {
      const sx = i * 16
      const sy = -r - 22 - (flash ? 2 : 0)
      ctx.fillStyle = flash ? '#fef08a' : '#38bdf8'
      ctx.beginPath()
      ctx.arc(sx, sy, 3.2, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  ctx.restore()
}

function drawEnemyEntity(ctx: CanvasRenderingContext2D, e: RenderEnemy, timeMs: number): void {
  if (isBossType(e.type)) {
    drawBossEntity(ctx, {
      kind: e.type === 'boss_forge' ? 'forge' : e.type === 'boss_corona' ? 'corona' : 'eye',
      x: e.x,
      y: e.y,
      hp: e.hp,
      maxHp: e.maxHp,
      shielded: e.shielded,
      radius: e.radius ?? 30,
      windupMs: e.windupMs,
      aiState: e.aiState,
      aiDirX: e.aiDirX,
      aiDirY: e.aiDirY,
    }, timeMs)
    return
  }

  const r = e.radius ?? 13
  const bob = Math.sin(timeMs * 0.009 + e.x * 0.1) * 1.8
  const ang = e.angle ?? 0
  const facingLeft = Math.cos(ang) < -0.15
  const flash = (e.hitFlash ?? 0) > 0
  const type = e.type.toLowerCase()
  const isFlying = type === 'spitter' || type === 'turret' || type === 'mortar' || type === 'prism'
  const eliteScale = e.elite ? 1.42 : 1

  ctx.save()
  ctx.translate(Math.round(e.x), Math.round(e.y))

  // 普通怪特殊招式的短前摇提示：黄色脉动环（windupMs 倒数期间可见）。
  if ((e.windupMs ?? 0) > 0) {
    const pulse = 0.5 + 0.5 * Math.sin(timeMs * 0.03)
    ctx.save()
    ctx.globalAlpha = 0.55 + 0.35 * pulse
    ctx.strokeStyle = '#fde047'
    ctx.lineWidth = 2.5
    ctx.beginPath()
    ctx.arc(0, 0, r + 8 + pulse * 2.5, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  // Ground shadow (offset slightly lower for hovering ranged enemies / scaled up for elites)
  ctx.fillStyle = 'rgba(6, 4, 14, 0.52)'
  ctx.beginPath()
  const shadowY = (isFlying ? r + 6 : r - 1) + (e.elite ? 2 : 0)
  const shadowRx = r * (isFlying ? 0.78 : 1.02) * (e.elite ? 1.25 : 1)
  const shadowRy = e.elite ? 6 : 4.8
  ctx.ellipse(0, shadowY, shadowRx, shadowRy, 0, 0, Math.PI * 2)
  ctx.fill()

  // Elite unique aura halo (AI sprite with procedural spiked silhouette fallback)
  if (e.elite) {
    ctx.save()
    ctx.rotate(timeMs * 0.0012)
    const auraSize = Math.round(r * 2 * 1.3 + 26)
    const drewAura = drawAiSpriteIfReady(ctx, 'fxEliteAura', 0, 2, auraSize, auraSize)
    ctx.restore()
    if (!drewAura) {
      ctx.save()
      ctx.fillStyle = 'rgba(12, 6, 24, 0.45)'
      ctx.strokeStyle = '#ffe57f'
      ctx.lineWidth = 2.2
      ctx.beginPath()
      for (let i = 0; i < 12; i++) {
        const a = (Math.PI * 2 * i) / 12 - Math.PI / 2
        const rad = i % 2 === 0 ? r * 1.3 + 10 : r * 1.3 + 5
        const px = Math.cos(a) * rad
        const py = Math.sin(a) * rad
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }
  }

  ctx.save()
  if (eliteScale !== 1) ctx.scale(eliteScale, eliteScale)

  if (type === 'spear') {
    // MELEE: Tall robed spear guardian with unmistakable protruding bright spear blade
    const dir = facingLeft ? -1 : 1
    ctx.save()
    ctx.scale(dir, 1)
    if (flash) ctx.filter = 'brightness(3) contrast(1.4)'
    const drewSpear = drawAiSpriteIfReady(ctx, 'spear', 0, -18 + bob * 0.6, 64, 63)
    ctx.restore()
    if (!drewSpear) {
      ctx.strokeStyle = '#0d0716'
      ctx.lineWidth = 3
      ctx.fillStyle = flash ? '#ffffff' : '#d5b97d'
      ctx.beginPath()
      ctx.moveTo(0, -19 + bob)
      ctx.lineTo(9, -3 + bob)
      ctx.lineTo(11, 10)
      ctx.lineTo(-10, 10)
      ctx.lineTo(-8, -3 + bob)
      ctx.closePath()
      ctx.stroke()
      ctx.fill()
      // Pointed armored helmet & visor
      ctx.fillStyle = flash ? '#ffffff' : '#261b2f'
      ctx.strokeStyle = '#0d0716'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(0, -27 + bob)
      ctx.lineTo(7, -18 + bob)
      ctx.lineTo(-7, -18 + bob)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#ffe57f'
      ctx.fillRect(-4, -21 + bob, 8, 2.5)
      // Prominent long melee spear extending well past silhouette
      ctx.strokeStyle = '#0d0716'
      ctx.lineWidth = 5
      ctx.beginPath()
      ctx.moveTo(-14 * dir, 9)
      ctx.lineTo(19 * dir, -15 + bob)
      ctx.stroke()
      ctx.strokeStyle = '#f2c96b'
      ctx.lineWidth = 2.4
      ctx.stroke()
      // Broad glowing spearhead tip
      ctx.fillStyle = '#ffffff'
      ctx.strokeStyle = '#0d0716'
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.moveTo(23 * dir, -19 + bob)
      ctx.lineTo(14 * dir, -16 + bob)
      ctx.lineTo(17 * dir, -9 + bob)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    }
  } else if (type === 'shielder') {
    // MELEE HEAVY: Armored trooper carrying a broad curved front energy riot shield
    ctx.save()
    ctx.scale(facingLeft ? -1 : 1, 1)
    if (flash) ctx.filter = 'brightness(3) contrast(1.4)'
    const drewShielder = drawAiSpriteIfReady(ctx, 'shielder', 0, -10 + bob * 0.4, 51, 52)
    ctx.restore()
    if (!drewShielder) {
      ctx.fillStyle = flash ? '#ffffff' : '#3a3456'
      ctx.strokeStyle = '#0d0716'
      ctx.lineWidth = 2.4
      ctx.beginPath()
      ctx.rect(-10, -11 + bob * 0.4, 20, 21)
      ctx.fill()
      ctx.stroke()
      // Broad shoulder pauldrons & helm visor
      ctx.fillStyle = flash ? '#ffffff' : '#8596e8'
      ctx.fillRect(-12, -10 + bob * 0.4, 24, 6)
      ctx.fillStyle = '#eef4ff'
      ctx.fillRect(-4, -8 + bob * 0.4, 8, 2.5)
      // Heavy curved front tower shield facing target angle
      ctx.save()
      ctx.rotate(ang)
      ctx.fillStyle = '#0d0716'
      ctx.beginPath()
      ctx.arc(4, 0, 15.5, -Math.PI * 0.46, Math.PI * 0.46)
      ctx.lineTo(11, 10)
      ctx.arc(1, 0, 10, Math.PI * 0.42, -Math.PI * 0.42, true)
      ctx.closePath()
      ctx.fill()
      ctx.strokeStyle = flash ? '#ffffff' : '#c7d2fe'
      ctx.lineWidth = 4.2
      ctx.beginPath()
      ctx.arc(4, 0, 13.5, -Math.PI * 0.42, Math.PI * 0.42)
      ctx.stroke()
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.arc(5, 0, 13.5, -Math.PI * 0.25, Math.PI * 0.25)
      ctx.stroke()
      ctx.restore()
    }
  } else if (type === 'bomber') {
    // FAST RUSHER: Volatile bomber bug with glowing red-orange abdomen
    ctx.save()
    ctx.scale(facingLeft ? -1 : 1, 1)
    if (flash) ctx.filter = 'brightness(3) contrast(1.4)'
    const drewBomber = drawAiSpriteIfReady(ctx, 'bomber', 0, -4 + bob * 0.5, 30, 34)
    ctx.restore()
    if (!drewBomber) {
      ctx.save()
      ctx.rotate(ang)
      const flameLen = 9 + Math.sin(timeMs * 0.04 + e.x) * 4
      ctx.fillStyle = '#0d0716'
      ctx.fillRect(-15, -7, 7, 4.5)
      ctx.fillRect(-15, 2.5, 7, 4.5)
      ctx.fillStyle = '#ff9838'
      ctx.beginPath()
      ctx.moveTo(-14, -6.5); ctx.lineTo(-14 - flameLen, -4.5); ctx.lineTo(-14, -2.5); ctx.closePath(); ctx.fill()
      ctx.beginPath()
      ctx.moveTo(-14, 2.5); ctx.lineTo(-14 - flameLen, 4.5); ctx.lineTo(-14, 6.5); ctx.closePath(); ctx.fill()
      ctx.fillStyle = '#fff9c4'
      ctx.fillRect(-17, -5.5, 4, 2)
      ctx.fillRect(-17, 3.5, 4, 2)
      ctx.fillStyle = flash ? '#ffffff' : '#2a1522'
      ctx.strokeStyle = '#0d0716'
      ctx.lineWidth = 2.2
      ctx.beginPath()
      ctx.moveTo(15, 0)
      ctx.lineTo(2, -10)
      ctx.lineTo(-11, -8)
      ctx.lineTo(-9, 0)
      ctx.lineTo(-11, 8)
      ctx.lineTo(2, 10)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = flash ? '#ffffff' : '#ff4757'
      ctx.strokeStyle = '#ffe585'
      ctx.lineWidth = 1.8
      ctx.beginPath()
      ctx.arc(-1, 0, 6.8, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#ffffff'
      ctx.beginPath()
      ctx.arc(0, 0, 2.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
  } else if (type === 'spitter') {
    // RANGED DRONE: Hovering tri-fin gun drone
    ctx.translate(0, bob)
    ctx.save()
    ctx.scale(facingLeft ? -1 : 1, 1)
    if (flash) ctx.filter = 'brightness(3) contrast(1.4)'
    const drewSpitter = drawAiSpriteIfReady(ctx, 'spitter', 0, -2, 34, 36)
    ctx.restore()
    if (!drewSpitter) {
      ctx.strokeStyle = 'rgba(255, 168, 92, 0.5)'
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.ellipse(0, 8, 9, 3.5, 0, 0, Math.PI * 2)
      ctx.stroke()
      ctx.save()
      ctx.rotate(ang)
      ctx.fillStyle = flash ? '#ffffff' : '#2b1c2e'
      ctx.strokeStyle = '#0d0716'
      ctx.lineWidth = 2.4
      ctx.beginPath()
      ctx.moveTo(8, 0)
      ctx.lineTo(-3, -11)
      ctx.lineTo(-11, -7)
      ctx.lineTo(-8, 0)
      ctx.lineTo(-11, 7)
      ctx.lineTo(-3, 11)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = flash ? '#ffffff' : '#fb923c'
      ctx.beginPath()
      ctx.arc(-1, 0, 6.2, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#150d1c'
      ctx.fillRect(4, -3.5, 14, 7)
      ctx.fillStyle = '#ffd166'
      ctx.fillRect(6, -2, 11, 4)
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(15, -2.5, 3.5, 5)
      ctx.restore()
    }
  } else if (type === 'turret') {
    // RANGED DIRECT CANNON: Floating X-frame sentinel with twin parallel barrels
    ctx.translate(0, bob * 0.4)
    ctx.save()
    ctx.scale(facingLeft ? -1 : 1, 1)
    if (flash) ctx.filter = 'brightness(3) contrast(1.4)'
    const drewTurret = drawAiSpriteIfReady(ctx, 'turret', 0, -4, 40, 36)
    ctx.restore()
    if (!drewTurret) {
      ctx.fillStyle = '#171022'
      ctx.strokeStyle = '#0b0614'
      ctx.lineWidth = 2
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        ctx.fillRect(sx * 9 - 3, sy * 9 - 3, 6, 6)
      }
      ctx.fillStyle = flash ? '#ffffff' : '#352a45'
      ctx.strokeStyle = '#0d0716'
      ctx.lineWidth = 2.2
      ctx.beginPath()
      ctx.arc(0, 0, 10.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.save()
      ctx.rotate(ang)
      ctx.fillStyle = '#0d0716'
      ctx.fillRect(2, -7.5, 16, 5.5)
      ctx.fillRect(2, 2, 16, 5.5)
      ctx.fillStyle = flash ? '#ffffff' : '#f0a63b'
      ctx.fillRect(3, -6.3, 13, 3)
      ctx.fillRect(3, 3.2, 13, 3)
      ctx.fillStyle = '#7ef9ff'
      ctx.fillRect(14, -6.5, 3, 3.4)
      ctx.fillRect(14, 3, 3, 3.4)
      ctx.fillStyle = '#ffd166'
      ctx.beginPath()
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
  } else if (type === 'mortar') {
    // RANGED ARTILLERY: Heavy wide base with thick upward-angled mortar tube
    ctx.save()
    ctx.scale(facingLeft ? -1 : 1, 1)
    if (flash) ctx.filter = 'brightness(3) contrast(1.4)'
    const drewMortar = drawAiSpriteIfReady(ctx, 'mortar', 0, -10, 48, 47)
    ctx.restore()
    if (!drewMortar) {
      ctx.fillStyle = flash ? '#ffffff' : '#2a1d2e'
      ctx.strokeStyle = '#0d0716'
      ctx.lineWidth = 2.5
      ctx.beginPath()
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 * i) / 8 + Math.PI / 8
        const px = Math.cos(a) * 14
        const py = Math.sin(a) * 11.5 + 2
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = flash ? '#ffffff' : '#ff6454'
      ctx.strokeStyle = '#0d0716'
      ctx.lineWidth = 2.2
      ctx.beginPath()
      ctx.roundRect(-8, -17, 16, 17, 4)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#ffe5a8'
      ctx.beginPath()
      ctx.ellipse(0, -15, 7.5, 4.2, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#140812'
      ctx.beginPath()
      ctx.ellipse(0, -15, 5.2, 2.8, 0, 0, Math.PI * 2)
      ctx.fill()
    }
  } else if (type === 'prism') {
    // RANGED BEAM/PRISM: Floating tall crystal spire
    ctx.translate(0, bob)
    ctx.save()
    if (flash) ctx.filter = 'brightness(3) contrast(1.4)'
    const drewPrism = drawAiSpriteIfReady(ctx, 'prism', 0, -4, 30, 44)
    ctx.restore()
    if (!drewPrism) {
      ctx.fillStyle = flash ? '#ffffff' : '#58f2ff'
      ctx.strokeStyle = '#0d0716'
      ctx.lineWidth = 2.2
      ctx.beginPath()
      ctx.moveTo(0, -16)
      ctx.lineTo(9, 0)
      ctx.lineTo(0, 16)
      ctx.lineTo(-9, 0)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = flash ? '#ffffff' : '#c4f9ff'
      ctx.beginPath()
      ctx.moveTo(-12, -8); ctx.lineTo(-16, 0); ctx.lineTo(-12, 8); ctx.closePath()
      ctx.fill(); ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(12, -8); ctx.lineTo(16, 0); ctx.lineTo(12, 8); ctx.closePath()
      ctx.fill(); ctx.stroke()
      ctx.fillStyle = '#ff57c8'
      ctx.fillRect(-3, -3, 6, 6)
      ctx.fillStyle = '#ffffff'
      ctx.beginPath()
      ctx.arc(Math.cos(ang) * 12, Math.sin(ang) * 12, 2.8, 0, Math.PI * 2)
      ctx.fill()
    }
  } else {
    // MELEE CRAWLER / SPIDER
    const isSpider = type === 'spider'
    ctx.save()
    ctx.scale(facingLeft ? -1 : 1, 1)
    if (flash) ctx.filter = 'brightness(3) contrast(1.4)'
    const drewSpider = drawAiSpriteIfReady(
      ctx,
      isSpider ? 'spider' : 'crawler',
      0,
      -4 + bob * 0.5,
      isSpider ? 40 : 36,
      isSpider ? 39 : 27,
    )
    ctx.restore()
    if (!drewSpider) {
      ctx.save()
      ctx.rotate(ang)
      // Splayed mechanical legs
      ctx.strokeStyle = '#0d0716'
      ctx.lineWidth = 3.2
      ctx.beginPath()
      for (const ly of [-1, 1]) {
        ctx.moveTo(-2, ly * 6); ctx.lineTo(-5, ly * (isSpider ? 15 : 13))
        ctx.moveTo(-7, ly * 5); ctx.lineTo(-12, ly * (isSpider ? 13 : 11))
        if (isSpider) { ctx.moveTo(3, ly * 6); ctx.lineTo(2, ly * 15) }
      }
      ctx.stroke()
      ctx.strokeStyle = isSpider ? '#d9a44b' : '#d86c6c'
      ctx.lineWidth = 1.5
      ctx.stroke()
      // Prominent sweeping curved melee pincer claws pointing forward (high contrast in grayscale!)
      ctx.strokeStyle = '#0d0716'
      ctx.lineWidth = 5
      ctx.beginPath()
      ctx.moveTo(5, -6); ctx.quadraticCurveTo(15, -11, 18, -3)
      ctx.moveTo(5, 6); ctx.quadraticCurveTo(15, 11, 18, 3)
      ctx.stroke()
      ctx.strokeStyle = flash ? '#ffffff' : isSpider ? '#ffe394' : '#ffd1dc'
      ctx.lineWidth = 2.4
      ctx.stroke()
      // Low armored carapace
      ctx.fillStyle = flash ? '#ffffff' : isSpider ? '#e0a548' : '#e0535f'
      ctx.strokeStyle = '#0d0716'
      ctx.lineWidth = 2.2
      ctx.beginPath()
      ctx.ellipse(-2, 0, 10, 7.5, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      // Glowing eye slit
      ctx.fillStyle = isSpider ? '#ff4ec3' : '#fff394'
      ctx.fillRect(2, -3.5, 4, 7)
      ctx.restore()
    }
  }

  ctx.restore()

  const headTopY = -Math.round(r * eliteScale + (e.elite ? (type === 'spear' ? 24 : 14) : 14))
  if (e.elite) {
    drawAiSpriteIfReady(ctx, 'fxEliteCrown', 0, headTopY - 12 + bob * 0.5, 28, 20)
  }

  if (e.hp !== undefined && e.maxHp && e.hp < e.maxHp) {
    const bw = e.elite ? 34 : 24
    const barY = e.elite ? headTopY + 1 : -r - 14
    const ratio = Math.max(0, Math.min(1, e.hp / e.maxHp))
    ctx.fillStyle = '#0e0718'
    ctx.fillRect(-bw / 2, barY, bw, 4)
    ctx.fillStyle = '#ff5474'
    ctx.fillRect(-bw / 2 + 1, barY + 1, (bw - 2) * ratio, 2)
  }
  ctx.restore()
}

function drawPlayer(ctx: CanvasRenderingContext2D, view: WorldRenderView): void {
  const p = view.player
  if (!p) return
  const sprite = getPlayerSpriteImage()
  const facingLeft = p.angle !== undefined && Math.cos(p.angle) < -0.1
  const bob = p.moving ? Math.sin(view.timeMs * 0.02) * 2.5 : Math.sin(view.timeMs * 0.005) * 1.2
  const recoil = p.recoil ?? 0
  const rx = p.angle !== undefined ? -Math.cos(p.angle) * recoil * 4 : 0
  const ry = p.angle !== undefined ? -Math.sin(p.angle) * recoil * 2.5 : 0

  ctx.save()
  ctx.translate(Math.round(p.x + rx), Math.round(p.y + ry))

  // Ground shadow + subtle high-contrast foot locator ring so player never gets lost in dense VFX
  ctx.fillStyle = 'rgba(0,0,0,0.48)'
  ctx.beginPath()
  ctx.ellipse(0, 14, 14, 5.5, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(10, 6, 20, 0.72)'
  ctx.lineWidth = 3.2
  ctx.beginPath()
  ctx.ellipse(0, 13, 15.5, 6.2, 0, 0, Math.PI * 2)
  ctx.stroke()
  ctx.strokeStyle = 'rgba(104, 244, 255, 0.65)'
  ctx.lineWidth = 1.4
  ctx.stroke()

  // Optional player energy shield dome (never draw Boss shieldActive on player!)
  if ((p.shield ?? 0) > 0) {
    ctx.strokeStyle = 'rgba(84, 244, 255, 0.72)'
    ctx.fillStyle = 'rgba(84, 244, 255, 0.08)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(0, -2, 22, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }

  // Battery recharge subtle arc under feet when charging
  if (p.powerId === 'battery' && p.batteryRatio !== undefined && p.batteryRatio < 0.999) {
    const br = Math.max(0, Math.min(1, p.batteryRatio))
    const ready = p.batteryReady !== false
    ctx.save()
    ctx.strokeStyle = ready ? 'rgba(75, 242, 255, 0.55)' : 'rgba(110, 145, 190, 0.48)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(0, 12, 17, Math.PI * 0.15, Math.PI * 0.15 + Math.PI * 0.7 * br)
    ctx.stroke()
    ctx.restore()
  }

  // Orbiting relic satellites
  const sats = Math.min(4, Math.max(0, p.satellites ?? 0))
  for (let i = 0; i < sats; i++) {
    const a = view.timeMs * 0.004 + (Math.PI * 2 * i) / sats
    ctx.fillStyle = '#ffd166'
    ctx.beginPath()
    ctx.arc(Math.cos(a) * 26, Math.sin(a) * 20, 3.5, 0, Math.PI * 2)
    ctx.fill()
  }

  if (p.dashing) ctx.globalAlpha = 0.78
  if (facingLeft) ctx.scale(-1, 1)

  if (sprite && sprite.complete && sprite.naturalWidth > 0) {
    ctx.imageSmoothingEnabled = false
    const w = 42
    const h = 50
    if ((p.hitFlash ?? 0) > 0) {
      ctx.filter = 'brightness(2.25) saturate(0.45)'
    }
    ctx.drawImage(sprite, -w * 0.44, -h + 15 + bob, w, h)
    ctx.filter = 'none'
  } else {
    // Fallback vector bunny scout before image decode completes
    ctx.fillStyle = (p.hitFlash ?? 0) > 0 ? '#ffffff' : '#f2eef9'
    ctx.fillRect(-8, -22 + bob, 5, 10)
    ctx.fillRect(2, -22 + bob, 5, 10)
    ctx.fillStyle = (p.hitFlash ?? 0) > 0 ? '#ffffff' : '#ff54b8'
    ctx.fillRect(-7, -11 + bob, 14, 6)
    ctx.fillStyle = '#4ff3ff'
    ctx.fillRect(4, -3 + bob, 14, 6)
  }

  if ((p.hitFlash ?? 0) > 0) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(0, -4 + bob, 19, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()

  // Unflipped world-space weapon supply & charge readouts (normal camera readability)
  const aim = p.angle ?? 0
  const mx = Math.round(p.x + rx + Math.cos(aim) * 20)
  const my = Math.round(p.y + ry + Math.sin(aim) * 14 - 4)

  // Heat core muzzle glow, overheat strobe & venting steam plume
  if ((p.heatRatio ?? 0) > 0.35 || p.overheated) {
    const hr = p.overheated ? 1 : Math.max(0, Math.min(1, p.heatRatio ?? 0))
    const strobe = p.overheated ? 0.55 + 0.45 * Math.sin(view.timeMs * 0.03) : 1
    ctx.save()
    const glow = ctx.createRadialGradient(mx, my, 1, mx, my, 8 + hr * 10)
    glow.addColorStop(0, p.overheated ? `rgba(255, 240, 220, ${0.85 * strobe})` : `rgba(255, 196, 92, ${0.55 * hr})`)
    glow.addColorStop(0.5, `rgba(255, 76, 62, ${0.58 * hr * strobe})`)
    glow.addColorStop(1, 'rgba(255, 50, 50, 0)')
    ctx.fillStyle = glow
    ctx.beginPath()
    ctx.arc(mx, my, 8 + hr * 10, 0, Math.PI * 2)
    ctx.fill()
    if (p.overheated) {
      ctx.fillStyle = strobe > 0.7 ? '#ffffff' : '#ff4d6d'
      ctx.beginPath()
      ctx.arc(mx, my - 10, 3, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }
  if (p.venting) {
    ctx.save()
    for (let i = 0; i < 3; i++) {
      const phase = ((view.timeMs * 0.004 + i * 0.33) % 1)
      ctx.globalAlpha = (1 - phase) * 0.52
      ctx.fillStyle = i % 2 === 0 ? '#e6f9ff' : '#9eefff'
      ctx.beginPath()
      ctx.arc(mx + Math.sin(view.timeMs * 0.01 + i) * 5, my - 4 - phase * 18, 3 + phase * 5, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  // Railgun / Spin charge convergence ring
  if ((p.chargeRatio ?? 0) > 0.05) {
    const cr = Math.max(0, Math.min(1, p.chargeRatio ?? 0))
    const ringR = Math.max(4, 18 * (1 - cr * 0.65))
    ctx.save()
    ctx.strokeStyle = cr > 0.9 ? '#ffffff' : '#c084fc'
    ctx.lineWidth = cr > 0.9 ? 2.5 : 1.8
    ctx.beginPath()
    ctx.arc(mx, my, ringR, 0, Math.PI * 2)
    ctx.stroke()
    ctx.fillStyle = cr > 0.9 ? '#8af9ff' : '#d8b4fe'
    ctx.beginPath()
    ctx.arc(mx, my, 2 + cr * 3, 0, Math.PI * 2)
    ctx.fill()
    if (p.weaponId === 'void' && cr > 0.25) {
      ctx.setLineDash([4, 4])
      ctx.strokeStyle = `rgba(165, 180, 252, ${0.25 + cr * 0.45})`
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.moveTo(mx, my)
      ctx.lineTo(mx + Math.cos(aim) * 140, my + Math.sin(aim) * 140)
      ctx.stroke()
    }
    ctx.restore()
  }

  // Magazine reload bar above head
  if (p.reloadProgress !== undefined && p.reloadProgress >= 0 && p.reloadProgress < 1) {
    const bw = 30
    const bx = Math.round(p.x + rx - bw / 2)
    const by = Math.round(p.y + ry - 44)
    ctx.save()
    ctx.fillStyle = 'rgba(12, 8, 24, 0.9)'
    ctx.fillRect(bx - 1, by - 1, bw + 2, 6)
    ctx.fillStyle = '#ffd166'
    ctx.fillRect(bx, by, Math.max(1, Math.round(bw * Math.max(0, Math.min(1, p.reloadProgress)))), 4)
    ctx.restore()
  }
}

function drawDoorPortals(ctx: CanvasRenderingContext2D, room: WorldRoom, doors: DoorOption[], timeMs: number): void {
  const pulse = 0.65 + 0.35 * Math.sin(timeMs * 0.006)
  const pal = PALETTES[room.biome]
  const worldW = gridCols(room.grid) * TILE_SIZE
  const worldH = gridRows(room.grid) * TILE_SIZE
  for (const d of doors) {
    const unlocked = d.unlocked ?? room.isCleared
    const color = DOOR_COLORS[d.kind] ?? pal.accent
    const isNorth = d.y < 140
    const isSouth = d.y > worldH - 120
    const isEast = !isNorth && !isSouth && d.x > worldW / 2
    ctx.save()
    ctx.translate(Math.round(d.x), Math.round(d.y))

    // Draw AI pixel stone-stairway corridor (fallback to procedural steps if still decoding)
    if (isNorth || isSouth) {
      const w = 128
      const h = 76
      const dir = isNorth ? -1 : 1
      const y0 = isNorth ? -h + 22 : -22
      ctx.save()
      ctx.translate(0, y0 + h / 2)
      let drewStair = false
      if (isSouth) {
        drewStair = drawAiSpriteIfReady(ctx, 'stairSouth', 0, 0, w, h)
        if (!drewStair) {
          ctx.scale(1, -1)
          drewStair = drawAiSpriteIfReady(ctx, 'stairNorth', 0, 0, w, h)
        }
      } else {
        if (d.kind === 'next_chapter') {
          if (unlocked) {
            ctx.save()
            ctx.globalAlpha = 0.24 + 0.14 * pulse
            const g = ctx.createRadialGradient(0, -4, 6, 0, -4, 68)
            g.addColorStop(0, '#ffe588')
            g.addColorStop(0.55, 'rgba(88, 242, 255, 0.35)')
            g.addColorStop(1, 'rgba(255, 209, 102, 0)')
            ctx.fillStyle = g
            ctx.beginPath()
            ctx.arc(0, -4, 68, 0, Math.PI * 2)
            ctx.fill()
            ctx.restore()
          }
          drewStair = drawAiSpriteIfReady(ctx, 'stairNextChapter', 0, 0, w, h)
          if (!drewStair) drewStair = drawAiSpriteIfReady(ctx, 'stairNorth', 0, 0, w, h)
        } else {
          drewStair = drawAiSpriteIfReady(ctx, 'stairNorth', 0, 0, w, h)
        }
      }
      ctx.restore()
      if (!drewStair) {
        ctx.fillStyle = '#181428'
        ctx.fillRect(-w / 2 - 4, y0 - 2, w + 8, h + 4)
        const steps = 6
        for (let i = 0; i < steps; i++) {
          const sy = isNorth ? y0 + (i * h) / steps : y0 + ((steps - 1 - i) * h) / steps
          ctx.fillStyle = i % 2 === 0 ? '#3f4c69' : '#2f3a54'
          ctx.fillRect(-w / 2 + 1, sy, w - 2, Math.ceil(h / steps))
        }
      }

      if (!unlocked) {
        // Closed low-contrast energy barrier across the stair entrance
        const gy = isNorth ? 6 : -6
        ctx.fillStyle = 'rgba(20, 14, 34, 0.58)'
        ctx.fillRect(-w / 2 + 8, gy - 4, w - 16, 8)
        ctx.fillStyle = 'rgba(130, 150, 185, 0.5)'
        ctx.fillRect(-w / 2 + 12, gy - 1, w - 24, 2)
      } else {
        // Subtle animated chevron pointing into the corridor
        const shift = ((timeMs * 0.02) % 10) * dir
        ctx.strokeStyle = color
        ctx.lineWidth = 2.4
        ctx.globalAlpha = 0.65 + 0.35 * pulse
        const cy = (isNorth ? -12 : 12) + shift * 0.6
        ctx.beginPath()
        ctx.moveTo(-10, cy - 4 * dir)
        ctx.lineTo(0, cy + 4 * dir)
        ctx.lineTo(10, cy - 4 * dir)
        ctx.stroke()
        ctx.globalAlpha = 1
      }
    } else {
      // Side corridor (east / west AI stone stair bridge)
      const dir = isEast ? 1 : -1
      const w = 96
      const h = 74
      const x0 = isEast ? -4 : -w + 4
      ctx.save()
      ctx.translate(x0 + w / 2, 0)
      if (!isEast) ctx.scale(-1, 1)
      const drewStair = drawAiSpriteIfReady(ctx, 'stairEast', 0, 0, w, h)
      ctx.restore()
      if (!drewStair) {
        ctx.fillStyle = '#181428'
        ctx.fillRect(x0 - 2, -h / 2 - 4, w + 4, h + 8)
        const steps = 6
        for (let i = 0; i < steps; i++) {
          const sx = isEast ? x0 + (i * w) / steps : x0 + ((steps - 1 - i) * w) / steps
          ctx.fillStyle = i % 2 === 0 ? '#3f4c69' : '#2f3a54'
          ctx.fillRect(sx, -h / 2 + 1, Math.ceil(w / steps), h - 2)
        }
      }

      if (!unlocked) {
        const gx = isEast ? -6 : 6
        ctx.fillStyle = 'rgba(20, 14, 34, 0.58)'
        ctx.fillRect(gx - 4, -h / 2 + 8, 8, h - 16)
        ctx.fillStyle = 'rgba(130, 150, 185, 0.5)'
        ctx.fillRect(gx - 1, -h / 2 + 12, 2, h - 24)
      } else {
        const shift = ((timeMs * 0.02) % 10) * dir
        ctx.strokeStyle = color
        ctx.lineWidth = 2.4
        ctx.globalAlpha = 0.65 + 0.35 * pulse
        const cx = (isEast ? 18 : -18) + shift * 0.6
        ctx.beginPath()
        ctx.moveTo(cx - 4 * dir, -10)
        ctx.lineTo(cx + 4 * dir, 0)
        ctx.lineTo(cx - 4 * dir, 10)
        ctx.stroke()
        ctx.globalAlpha = 1
      }
    }

    if (unlocked) {
      // Overhead label pill
      ctx.font = 'bold 11px "Microsoft YaHei", sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = 'rgba(14, 10, 28, 0.88)'
      ctx.fillRect(-22, -46, 44, 16)
      ctx.strokeStyle = color
      ctx.lineWidth = 1.5
      ctx.strokeRect(-22, -46, 44, 16)
      ctx.fillStyle = color
      ctx.fillText(d.label, 0, -38)
    }
    ctx.restore()
  }
}

export function renderWorldDynamic(ctx2d: CanvasRenderingContext2D, view: WorldRenderView): void {
  const { room, timeMs } = view
  const worldW = gridCols(room.grid) * TILE_SIZE
  const worldH = gridRows(room.grid) * TILE_SIZE
  const shake = (view.fx ?? defaultFx).getShakeOffset()

  ctx2d.save()
  ctx2d.translate(shake.x, shake.y - CROP_TOP)

  // 1. Two-layer parallax drifting nebula motes
  ctx2d.save()
  const moteCount = Math.round(24 * (worldW * worldH) / (WORLD_W * WORLD_H))
  for (let i = 0; i < moteCount; i++) {
    const fast = i % 3 === 0
    ctx2d.fillStyle = room.biome === 'corona' ? '#ffd166' : i % 4 === 0 ? '#ff6cd2' : '#58f2ff'
    const speed = fast ? 0.022 : 0.008
    const px = ((i * 83 + timeMs * speed * ((i % 3) + 1)) % worldW)
    const py = ((i * 59 + Math.sin(timeMs * 0.0012 + i) * (fast ? 22 : 12)) % worldH + worldH) % worldH
    ctx2d.globalAlpha = (fast ? 0.35 : 0.2) + 0.18 * Math.sin(timeMs * 0.004 + i)
    const sz = fast ? 2 : 1
    ctx2d.fillRect(px, py, sz, sz)
  }
  ctx2d.restore()

  // 2. Dynamic floor hazards (conveyor belts + active laser beams)
  for (const h of room.hazards) {
    if (h.kind === 'conveyor') {
      const w = h.width ?? 0
      const ht = h.height ?? 0
      ctx2d.save()
      ctx2d.fillStyle = 'rgba(30, 25, 36, 0.72)'
      ctx2d.fillRect(h.x, h.y, w, ht)
      ctx2d.strokeStyle = '#ffbe4d'
      ctx2d.lineWidth = 2
      ctx2d.strokeRect(h.x, h.y, w, ht)
      const dir = (h.vx ?? 1) >= 0 ? 1 : -1
      const offset = ((timeMs * 0.045 * dir) % 32 + 32) % 32
      ctx2d.strokeStyle = 'rgba(255, 190, 77, 0.6)'
      for (let cx = h.x + offset; cx < h.x + w - 8; cx += 32) {
        ctx2d.beginPath()
        ctx2d.moveTo(cx - 5 * dir, h.y + 8)
        ctx2d.lineTo(cx + 5 * dir, h.y + ht / 2)
        ctx2d.lineTo(cx - 5 * dir, h.y + ht - 8)
        ctx2d.stroke()
      }
      ctx2d.restore()
    } else if (h.kind === 'laser') {
      const disabled = isHazardDisabled(h)
      const x2 = h.x2 ?? h.x
      const y2 = h.y2 ?? h.y
      ctx2d.save()
      // When permanently disabled, show faint dark dead rail line + shuttered dark-gray emitters with X lock
      if (disabled) {
        ctx2d.strokeStyle = 'rgba(30, 26, 40, 0.55)'
        ctx2d.setLineDash([4, 6])
        ctx2d.lineWidth = 2
        ctx2d.beginPath()
        ctx2d.moveTo(h.x, h.y)
        ctx2d.lineTo(x2, y2)
        ctx2d.stroke()
        ctx2d.setLineDash([])
      }
      for (const [ex, ey] of [[h.x, h.y], [x2, y2]]) {
        if (!drawAiSpriteIfReady(ctx2d, 'laserEmitter', ex, ey, 24, 24)) {
          ctx2d.fillStyle = disabled ? '#191722' : '#181024'
          ctx2d.fillRect(ex - 9, ey - 9, 18, 18)
          ctx2d.strokeStyle = disabled ? '#5a556a' : h.active ? '#ff4ec3' : h.warning ? '#ff8b7c' : '#b84f9a'
          ctx2d.lineWidth = 2
          ctx2d.strokeRect(ex - 8, ey - 8, 16, 16)
        }
        if (disabled) {
          // Closed armored shutter & explicit powered-off X mark
          ctx2d.fillStyle = 'rgba(25, 23, 34, 0.82)'
          ctx2d.fillRect(ex - 7, ey - 7, 14, 14)
          ctx2d.strokeStyle = '#8b859c'
          ctx2d.lineWidth = 1.8
          ctx2d.beginPath()
          ctx2d.moveTo(ex - 4, ey - 4); ctx2d.lineTo(ex + 4, ey + 4)
          ctx2d.moveTo(ex + 4, ey - 4); ctx2d.lineTo(ex - 4, ey + 4)
          ctx2d.stroke()
        } else if (h.active || h.warning) {
          ctx2d.fillStyle = h.active ? '#ffffff' : '#ffd166'
          ctx2d.beginPath()
          ctx2d.arc(ex, ey, 3.8, 0, Math.PI * 2)
          ctx2d.fill()
        }
      }
      if (!disabled && (h.warning || h.active)) {
        ctx2d.beginPath()
        ctx2d.moveTo(h.x, h.y)
        ctx2d.lineTo(x2, y2)
        if (h.warning) {
          ctx2d.setLineDash([8, 6])
          ctx2d.strokeStyle = 'rgba(255, 78, 95, 0.9)'
          ctx2d.lineWidth = 3.2
        } else {
          ctx2d.strokeStyle = '#ff4ec3'
          ctx2d.lineWidth = (h.width ?? 10) + 4
          ctx2d.stroke()
          ctx2d.strokeStyle = '#ffffff'
          ctx2d.lineWidth = 4
        }
        ctx2d.stroke()
      }
      ctx2d.restore()
    }
  }

  // 3. Door portals
  const doors: DoorOption[] =
    view.doors ??
    (room.doorOptions.length
      ? room.doorOptions
      : (view.exits ?? room.exits).map((ex, i) => ({
          id: `ex_${i}`,
          x: ex.x,
          y: ex.y,
          kind: i === 0 ? 'chip' : 'fragment',
          label: i === 0 ? '芯片' : '碎片',
          unlocked: room.isCleared
        })))
  drawDoorPortals(ctx2d, room, doors, timeMs)

  // 4. Pickups
  if (view.pickups) {
    for (const pk of view.pickups) {
      const bob = Math.sin(timeMs * 0.008 + pk.x) * 2.5
      const col = pk.color ?? (pk.kind === 'fragment' ? '#ffd166' : pk.kind === 'heal' ? '#61ff9e' : '#58f2ff')
      ctx2d.save()
      ctx2d.translate(Math.round(pk.x), Math.round(pk.y + bob))
      const pkKey = pk.kind === 'fragment' ? 'pickupFragment' : pk.kind === 'heal' ? 'pickupHp' : 'pickupShield'
      if (!drawAiSpriteIfReady(ctx2d, pkKey, 0, 0, 20, 22)) {
        ctx2d.fillStyle = col
        ctx2d.beginPath()
        ctx2d.moveTo(0, -6)
        ctx2d.lineTo(5, 0)
        ctx2d.lineTo(0, 6)
        ctx2d.lineTo(-5, 0)
        ctx2d.closePath()
        ctx2d.fill()
        ctx2d.fillStyle = '#ffffff'
        ctx2d.fillRect(-1, -2, 2, 2)
      }
      ctx2d.restore()
    }
  }

  // 5. Boss reference position for power node energy tethers
  const bossEntity =
    view.boss ??
    (view.enemies?.find(e => isBossType(e.type))
      ? (() => {
          const be = view.enemies!.find(e => isBossType(e.type))!
          return { x: be.x, y: be.y, shielded: be.shielded }
        })()
      : null)

  // 6. Targets (power nodes, barrels, laser controls, gravity devices, boss parts, crates)
  const activeLasers = room.hazards.filter(h => h.kind === 'laser' && !isHazardDisabled(h))
  const targets = view.targets ?? room.targets
  for (const t of targets) {
    if (t.hp <= 0) {
      if (isLaserControlTag(String(t.tag))) drawBrokenLaserControl(ctx2d, t)
      else if (isNodeTag(String(t.tag))) drawDisabledShieldNode(ctx2d, t)
      continue
    }
    drawTargetEntity(ctx2d, t, timeMs, bossEntity, activeLasers)
  }

  // 7. Enemies & standalone boss
  if (view.enemies) {
    for (const e of view.enemies) drawEnemyEntity(ctx2d, e, timeMs)
  }
  if (view.boss && !view.enemies?.some(e => isBossType(e.type))) {
    drawBossEntity(ctx2d, view.boss, timeMs)
  }
  // Keep the weak point locatable behind the moving shield without hiding the boss or warnings.
  if (view.boss?.shielded && view.boss.kind === 'corona') {
    for (const t of targets) {
      if (t.hp <= 0 || !t.id.startsWith('corona_core_')) continue
      if (Math.hypot(view.boss.x - t.x, view.boss.y - t.y) > (view.boss.radius ?? 28) * 2 + t.radius + 8) continue
      ctx2d.save()
      ctx2d.translate(t.x, t.y)
      drawTargetBrackets(ctx2d, t.radius + 2, '#7ef9ff')
      ctx2d.rotate(Math.PI / 4)
      ctx2d.fillStyle = '#081633'
      ctx2d.fillRect(-10, -10, 20, 20)
      ctx2d.strokeStyle = '#7ef9ff'
      ctx2d.lineWidth = 2
      ctx2d.strokeRect(-7, -7, 14, 14)
      ctx2d.fillStyle = '#ecffff'
      ctx2d.fillRect(-3, -3, 6, 6)
      ctx2d.restore()
    }
  }

  // 8. Player sprite
  drawPlayer(ctx2d, view)

  // 9. Friendly projectiles (adaptive density throttling so enemy bullets & warnings always stay crystal clear!)
  const allProjs = view.projectiles ?? []
  const beamCount = view.beams?.length ?? 0
  const fxCount = (view.fx ?? defaultFx).particleCount
  const enemyProjs: RenderProjectile[] = []
  let friendlyCount = 0
  for (const pr of allProjs) {
    if (pr.fromEnemy) enemyProjs.push(pr)
    else friendlyCount++
  }
  const dense = friendlyCount > 36 || beamCount >= 4 || fxCount > 110
  const heavyDense = friendlyCount > 85 || beamCount >= 8

  ctx2d.save()
  ctx2d.globalAlpha = heavyDense ? 0.36 : dense ? 0.54 : 0.9
  for (const pr of allProjs) {
    if (pr.fromEnemy) continue
    const r = pr.radius ?? 4
    const idLower = String(pr.chipId ?? pr.weaponId ?? '').toLowerCase()
    const col =
      pr.color ??
      (idLower === 'scatter' || idLower === 'shotgun' || idLower === 'dawn'
        ? '#ff8566'
        : idLower === 'blade' || idLower === 'disc' || idLower === 'spin'
          ? '#d8b4fe'
          : idLower === 'laser' || idLower === 'beam' || idLower === 'void'
            ? '#a5b4fc'
            : pr.chipId === 'arc'
              ? '#6afaff'
              : pr.chipId === 'missile'
                ? '#ff64d6'
                : pr.chipId === 'hole'
                  ? '#b868ff'
                  : '#4ef2ff')
    const shape =
      pr.shape ??
      (pr.chipId === 'hole'
        ? 'hole'
        : idLower === 'blade' || idLower === 'disc' || idLower === 'spin'
          ? 'disc'
          : idLower === 'scatter' || idLower === 'shotgun' || idLower === 'dawn'
            ? 'pellet'
            : idLower === 'pulse' || idLower === 'spark'
              ? 'bolt'
              : undefined)
    if (pr.originType === 'trigger' || pr.originType === 'loop') {
      ctx2d.save()
      ctx2d.strokeStyle = pr.originType === 'loop' ? 'rgba(255, 159, 67, 0.85)' : 'rgba(255, 209, 102, 0.82)'
      ctx2d.lineWidth = 1.6
      ctx2d.beginPath()
      ctx2d.arc(pr.x, pr.y, r + 5.5, 0, Math.PI * 2)
      ctx2d.stroke()
      ctx2d.restore()
    }
    if (shape === 'disc') {
      // Rotating saw-blade disc projectile for 旋转飞刃 / 旋星发射器
      ctx2d.save()
      ctx2d.translate(pr.x, pr.y)
      ctx2d.rotate(timeMs * 0.02 + pr.x * 0.02)
      const sz = Math.max(20, (r + 5) * 2)
      if (!drawAiSpriteIfReady(ctx2d, 'fxBlade', 0, 0, sz, sz)) {
        ctx2d.strokeStyle = 'rgba(232, 121, 249, 0.45)'
        ctx2d.lineWidth = 1.5
        ctx2d.beginPath()
        ctx2d.arc(0, 0, r + 5, 0, Math.PI * 1.45)
        ctx2d.stroke()
        ctx2d.fillStyle = col
        ctx2d.beginPath()
        ctx2d.arc(0, 0, r + 2, 0, Math.PI * 2)
        ctx2d.fill()
        ctx2d.strokeStyle = '#ffffff'
        ctx2d.lineWidth = 1.6
        for (let i = 0; i < 4; i++) {
          const a = (Math.PI * i) / 2
          ctx2d.beginPath()
          ctx2d.moveTo(Math.cos(a) * (r * 0.35), Math.sin(a) * (r * 0.35))
          ctx2d.lineTo(Math.cos(a + 0.42) * (r + 5), Math.sin(a + 0.42) * (r + 5))
          ctx2d.stroke()
        }
        ctx2d.fillStyle = '#1b1136'
        ctx2d.beginPath()
        ctx2d.arc(0, 0, Math.max(2, r * 0.35), 0, Math.PI * 2)
        ctx2d.fill()
      }
      ctx2d.restore()
    } else if (shape === 'pellet') {
      // Hot diamond shotgun pellet for 破晓霰弹枪
      const ang = pr.vx !== undefined && pr.vy !== undefined ? Math.atan2(pr.vy, pr.vx) : 0
      ctx2d.save()
      ctx2d.translate(pr.x, pr.y)
      ctx2d.rotate(ang)
      if (!drawAiSpriteIfReady(ctx2d, 'projPellet', 0, 0, Math.max(14, r * 3.8), Math.max(10, r * 2.8))) {
        ctx2d.fillStyle = col
        ctx2d.beginPath()
        ctx2d.moveTo(r + 4, 0)
        ctx2d.lineTo(0, r * 0.85 + 1)
        ctx2d.lineTo(-r - 3, 0)
        ctx2d.lineTo(0, -r * 0.85 - 1)
        ctx2d.closePath()
        ctx2d.fill()
        ctx2d.fillStyle = '#fff3d6'
        ctx2d.fillRect(-2, -1.2, 5, 2.4)
      }
      ctx2d.restore()
    } else if (shape === 'bolt') {
      // Directional elongated energy bolt for 星火速射炮
      const ang = pr.vx !== undefined && pr.vy !== undefined ? Math.atan2(pr.vy, pr.vx) : 0
      ctx2d.save()
      ctx2d.translate(pr.x, pr.y)
      ctx2d.rotate(ang)
      if (!drawAiSpriteIfReady(ctx2d, 'projBolt', 0, 0, Math.max(18, r * 4.4), Math.max(12, r * 3.0))) {
        ctx2d.fillStyle = col
        ctx2d.fillRect(-r - 5, -r * 0.7, (r + 5) * 2, r * 1.4)
        ctx2d.fillStyle = '#ffffff'
        ctx2d.fillRect(-r - 1, -Math.max(1, r * 0.35), (r + 1) * 2, Math.max(2, r * 0.7))
      }
      ctx2d.restore()
    } else if (shape === 'hole') {
      // Swirling vortex for 黑洞 / 引力场
      const isField = pr.chipId === 'gravityField'
      ctx2d.save()
      ctx2d.translate(pr.x, pr.y)
      ctx2d.rotate(isField ? -timeMs * 0.0032 : timeMs * 0.008)
      let drewHole = false
      if (isField && isAiSpriteReady('fxGravityField')) {
        ctx2d.globalAlpha = 0.85
        const sz = Math.max(48, r * 2.15)
        drewHole = drawAiSpriteIfReady(ctx2d, 'fxGravityField', 0, 0, sz, sz)
      } else {
        const hs = Math.max(18, (r + 4) * 2)
        drewHole = drawAiSpriteIfReady(ctx2d, 'projHole', 0, 0, hs, hs)
      }
      ctx2d.restore()
      if (!drewHole) {
        ctx2d.fillStyle = '#210c38'
        ctx2d.beginPath()
        ctx2d.arc(pr.x, pr.y, r + 2, 0, Math.PI * 2)
        ctx2d.fill()
        ctx2d.strokeStyle = col
        ctx2d.lineWidth = 2.2
        ctx2d.stroke()
        ctx2d.strokeStyle = '#f5d0fe'
        ctx2d.lineWidth = 1.2
        ctx2d.beginPath()
        ctx2d.arc(pr.x, pr.y, Math.max(2, r * 0.52), timeMs * 0.01, timeMs * 0.01 + Math.PI * 1.4)
        ctx2d.stroke()
      }
    } else if (shape === 'missile') {
      // A01 火箭弹：优先绘制 AI 火箭弹贴图，未就绪则回退程序弹头 + 尾焰
      const ang = pr.vx !== undefined && pr.vy !== undefined ? Math.atan2(pr.vy, pr.vx) : 0
      ctx2d.save()
      ctx2d.translate(pr.x, pr.y)
      ctx2d.rotate(ang)
      if (!drawAiSpriteIfReady(ctx2d, 'projRocket', 0, 0, 26, 14)) {
        ctx2d.fillStyle = 'rgba(255, 190, 80, 0.55)'
        ctx2d.beginPath()
        ctx2d.moveTo(-r - 10 - Math.abs(Math.sin(timeMs * 0.05)) * 2, 0)
        ctx2d.lineTo(-r - 1, -r * 0.7)
        ctx2d.lineTo(-r - 1, r * 0.7)
        ctx2d.closePath()
        ctx2d.fill()
        ctx2d.fillStyle = col
        ctx2d.beginPath()
        ctx2d.moveTo(r + 7, 0)
        ctx2d.lineTo(-r, -r * 0.85)
        ctx2d.lineTo(-r * 0.5, 0)
        ctx2d.lineTo(-r, r * 0.85)
        ctx2d.closePath()
        ctx2d.fill()
        ctx2d.fillStyle = '#fff7e6'
        ctx2d.beginPath()
        ctx2d.arc(r * 0.15, 0, Math.max(1.4, r * 0.35), 0, Math.PI * 2)
        ctx2d.fill()
      }
      ctx2d.restore()
    } else if (shape === 'frost') {
      // A03 冰晶弹：优先绘制 AI 冰晶棱矛贴图
      const ang = pr.vx !== undefined && pr.vy !== undefined ? Math.atan2(pr.vy, pr.vx) : 0
      ctx2d.save()
      ctx2d.translate(pr.x, pr.y)
      ctx2d.rotate(ang)
      if (!drawAiSpriteIfReady(ctx2d, 'projFrost', 0, 0, 24, 12)) {
        ctx2d.fillStyle = '#7dd3fc'
        ctx2d.beginPath()
        ctx2d.moveTo(r + 5, 0)
        ctx2d.lineTo(0, -r * 0.7)
        ctx2d.lineTo(-r - 4, 0)
        ctx2d.lineTo(0, r * 0.7)
        ctx2d.closePath()
        ctx2d.fill()
      }
      ctx2d.restore()
    } else {
      ctx2d.fillStyle = col
      ctx2d.beginPath()
      ctx2d.arc(pr.x, pr.y, r + 2, 0, Math.PI * 2)
      ctx2d.fill()
      ctx2d.fillStyle = '#ffffff'
      ctx2d.beginPath()
      ctx2d.arc(pr.x, pr.y, Math.max(1.5, r * 0.6), 0, Math.PI * 2)
      ctx2d.fill()
    }
  }
  ctx2d.restore()

  // 9b. Instant piercing beams (e.g. 贯穿激光) with adaptive glare cap so dense bursts never white-out screen
  if (view.beams?.length) {
    ctx2d.save()
    ctx2d.lineCap = 'round'
    const beamScale = heavyDense ? 0.45 : dense ? 0.65 : 1
    for (const b of view.beams) {
      const col = b.color ?? '#a5b4fc'
      const w = (b.width ?? 6) * (heavyDense ? 0.65 : dense ? 0.8 : 1)
      const a = (b.alpha ?? 0.9) * beamScale
      ctx2d.globalAlpha = a * 0.38
      ctx2d.strokeStyle = col
      ctx2d.lineWidth = w + (heavyDense ? 2 : 5)
      ctx2d.beginPath()
      ctx2d.moveTo(b.from.x, b.from.y)
      ctx2d.lineTo(b.to.x, b.to.y)
      ctx2d.stroke()
      ctx2d.globalAlpha = Math.min(0.85, a)
      ctx2d.strokeStyle = '#ffffff'
      ctx2d.lineWidth = Math.max(1.5, w * 0.38)
      ctx2d.beginPath()
      ctx2d.moveTo(b.from.x, b.from.y)
      ctx2d.lineTo(b.to.x, b.to.y)
      ctx2d.stroke()
      // Origin marker (muted under dense beam spam to avoid white blobs)
      if (!heavyDense) {
        const originRing = b.originType === 'trigger' ? '#ffd166' : b.originType === 'loop' ? '#ff9f43' : col
        ctx2d.globalAlpha = a * 0.85
        ctx2d.strokeStyle = originRing
        ctx2d.lineWidth = 2
        ctx2d.beginPath()
        ctx2d.arc(b.from.x, b.from.y, Math.max(6, w + 2), 0, Math.PI * 2)
        ctx2d.stroke()
      }
    }
    ctx2d.restore()
  }

  // 10. FX layer (particles, arcs, rings, floating damage numbers)
  ;(view.fx ?? defaultFx).render(ctx2d, { dense: dense || heavyDense })

  // 11. TOPMOST READABILITY PASS: Danger warning zones + Enemy bullets (always cut through high firepower!)
  const allWarnings = [...(room.lastWarnings ?? []), ...(view.warnings ?? [])]
  for (const w of allWarnings) {
    const rem = Math.max(0, w.fireAt - timeMs)
    const ratio = Math.max(0.12, Math.min(1, 1 - rem / 900))
    const imminent = rem < 320 && Math.floor(timeMs / 75) % 2 === 0
    ctx2d.save()
    if (w.kind === 'spawn') {
      // Magenta/cyan void summoning portal (visually distinct from bombardment red zones)
      const portalSize = w.radius * 2.6
      ctx2d.save()
      ctx2d.translate(w.x, w.y)
      ctx2d.rotate(timeMs * 0.004)
      const drew = drawAiSpriteIfReady(ctx2d, 'fxSpawnPortal', 0, 0, portalSize, portalSize)
      ctx2d.restore()
      if (!drew) {
        ctx2d.fillStyle = 'rgba(130, 72, 255, 0.24)'
        ctx2d.beginPath()
        ctx2d.arc(w.x, w.y, w.radius, 0, Math.PI * 2)
        ctx2d.fill()
      }
      ctx2d.strokeStyle = 'rgba(12, 6, 26, 0.88)'
      ctx2d.lineWidth = 4
      ctx2d.beginPath()
      ctx2d.arc(w.x, w.y, w.radius, 0, Math.PI * 2)
      ctx2d.stroke()
      ctx2d.strokeStyle = imminent ? '#e8ffff' : '#4df4ff'
      ctx2d.lineWidth = 2
      ctx2d.beginPath()
      ctx2d.arc(w.x, w.y, Math.max(4, w.radius * ratio), 0, Math.PI * 2)
      ctx2d.stroke()
      ctx2d.restore()
      continue
    }
    if (w.kind === 'elite_drop') {
      // Vertical golden orbital beacon beam for elite reinforcement drops
      ctx2d.save()
      ctx2d.translate(w.x, w.y)
      ctx2d.rotate(timeMs * 0.005)
      ctx2d.globalAlpha = 0.72
      drawAiSpriteIfReady(ctx2d, 'fxEliteAura', 0, 0, w.radius * 2.4, w.radius * 2.4)
      ctx2d.restore()
      ctx2d.save()
      ctx2d.globalAlpha = 0.55 + 0.45 * ratio
      const beamW = 54 * (0.65 + 0.35 * ratio)
      const beamH = 96
      const drewBeam = drawAiSpriteIfReady(ctx2d, 'fxEliteDropBeam', w.x, w.y - beamH * 0.5 + 10, beamW, beamH)
      if (!drewBeam) {
        const grad = ctx2d.createLinearGradient(w.x, w.y - beamH, w.x, w.y)
        grad.addColorStop(0, 'rgba(255, 220, 96, 0)')
        grad.addColorStop(1, 'rgba(255, 212, 72, 0.75)')
        ctx2d.fillStyle = grad
        ctx2d.fillRect(w.x - 14, w.y - beamH, 28, beamH)
      }
      ctx2d.restore()
      ctx2d.strokeStyle = imminent ? '#ffffff' : '#ffd166'
      ctx2d.lineWidth = 2.4
      ctx2d.beginPath()
      ctx2d.arc(w.x, w.y, Math.max(6, w.radius * ratio), 0, Math.PI * 2)
      ctx2d.stroke()
      ctx2d.restore()
      continue
    }
    // Standard bombardment warning reticle (AI pixel reticle + crisp dynamic countdown ring)
    const bombRatio = Math.max(0.12, Math.min(1, 1 - rem / 1200))
    // Subtle translucent danger fill marking exact blast perimeter
    ctx2d.fillStyle = imminent ? 'rgba(255, 68, 88, 0.26)' : 'rgba(255, 48, 72, 0.16)'
    ctx2d.beginPath()
    ctx2d.arc(w.x, w.y, w.radius, 0, Math.PI * 2)
    ctx2d.fill()
    if (isAiSpriteReady('fxBombWarning')) {
      const sz = w.radius * 2.55
      ctx2d.save()
      ctx2d.translate(w.x, w.y)
      ctx2d.globalAlpha = imminent ? 1 : 0.92
      drawAiSpriteIfReady(ctx2d, 'fxBombWarning', 0, 0, sz, sz)
      ctx2d.restore()
    } else {
      // Fallback dashed rim if sprite not yet decoded
      ctx2d.strokeStyle = 'rgba(12, 4, 18, 0.92)'
      ctx2d.lineWidth = 5.5
      ctx2d.beginPath()
      ctx2d.arc(w.x, w.y, w.radius, 0, Math.PI * 2)
      ctx2d.stroke()
      ctx2d.strokeStyle = imminent ? '#ffffff' : '#ff4764'
      ctx2d.lineWidth = 2.6
      ctx2d.setLineDash([8, 4])
      ctx2d.beginPath()
      ctx2d.arc(w.x, w.y, w.radius, 0, Math.PI * 2)
      ctx2d.stroke()
      ctx2d.setLineDash([])
      ctx2d.strokeStyle = 'rgba(12, 4, 18, 0.85)'
      ctx2d.lineWidth = 3
      ctx2d.beginPath()
      ctx2d.moveTo(w.x - 6, w.y); ctx2d.lineTo(w.x + 6, w.y)
      ctx2d.moveTo(w.x, w.y - 6); ctx2d.lineTo(w.x, w.y + 6)
      ctx2d.stroke()
      ctx2d.strokeStyle = '#ffe585'
      ctx2d.lineWidth = 1.4
      ctx2d.stroke()
    }
    // Inner countdown progress ring driven strictly by existing w.fireAt & timeMs
    ctx2d.strokeStyle = 'rgba(12, 4, 18, 0.85)'
    ctx2d.lineWidth = 3.8
    ctx2d.beginPath()
    ctx2d.arc(w.x, w.y, Math.max(4, w.radius * bombRatio), 0, Math.PI * 2)
    ctx2d.stroke()
    ctx2d.strokeStyle = imminent ? '#ffffff' : '#ffd166'
    ctx2d.lineWidth = 2
    ctx2d.stroke()
    ctx2d.restore()
  }

  // Boss 激光（预警线 + 激活光束）
  if (view.enemyBeams && view.enemyBeams.length > 0) {
    for (const bm of view.enemyBeams) {
      ctx2d.save()
      ctx2d.lineCap = 'round'
      if (bm.warning) {
        const imminent = bm.ratio > 0.72 && Math.floor(timeMs / 65) % 2 === 0
        const gap = Math.max(2, (bm.width * 1.15) * (1 - bm.ratio))
        const ang = Math.atan2(bm.y2 - bm.y, bm.x2 - bm.x)
        const nx = -Math.sin(ang) * gap
        const ny = Math.cos(ang) * gap
        ctx2d.strokeStyle = imminent ? '#ffffff' : bm.color
        ctx2d.globalAlpha = 0.25 + 0.45 * bm.ratio
        ctx2d.lineWidth = 1.6
        ctx2d.beginPath()
        ctx2d.moveTo(bm.x + nx, bm.y + ny)
        ctx2d.lineTo(bm.x2 + nx, bm.y2 + ny)
        ctx2d.moveTo(bm.x - nx, bm.y - ny)
        ctx2d.lineTo(bm.x2 - nx, bm.y2 - ny)
        ctx2d.stroke()
        ctx2d.globalAlpha = imminent ? 0.95 : 0.72
        ctx2d.lineWidth = imminent ? 3 : 2
        ctx2d.setLineDash([10, 6])
        ctx2d.beginPath()
        ctx2d.moveTo(bm.x, bm.y)
        ctx2d.lineTo(bm.x2, bm.y2)
        ctx2d.stroke()
        ctx2d.setLineDash([])
      } else {
        // 激活态：外发光 + 主色光束 + 白芯 + 发射点光斑
        ctx2d.strokeStyle = bm.color
        ctx2d.globalAlpha = 0.28
        ctx2d.lineWidth = bm.width * 1.85
        ctx2d.beginPath()
        ctx2d.moveTo(bm.x, bm.y)
        ctx2d.lineTo(bm.x2, bm.y2)
        ctx2d.stroke()

        ctx2d.globalAlpha = 0.9
        ctx2d.lineWidth = bm.width
        ctx2d.stroke()

        ctx2d.strokeStyle = '#ffffff'
        ctx2d.globalAlpha = 0.95
        ctx2d.lineWidth = Math.max(3, bm.width * 0.36)
        ctx2d.stroke()

        ctx2d.fillStyle = '#ffffff'
        ctx2d.beginPath()
        ctx2d.arc(bm.x, bm.y, bm.width * 0.72, 0, Math.PI * 2)
        ctx2d.fill()
      }
      ctx2d.restore()
    }
  }

  for (const pr of enemyProjs) {
    const r = pr.radius ?? 5
    const spd = pr.vx !== undefined && pr.vy !== undefined ? Math.hypot(pr.vx, pr.vy) : 0
    const ang = spd > 1 ? Math.atan2(pr.vy!, pr.vx!) : 0
    const fillCol = pr.color ?? '#ff3b7c'
    ctx2d.save()
    ctx2d.translate(pr.x, pr.y)
    // Short directional wake tail showing incoming trajectory
    if (spd > 1) {
      ctx2d.save()
      ctx2d.rotate(ang)
      ctx2d.fillStyle = 'rgba(14, 4, 22, 0.85)'
      ctx2d.beginPath()
      ctx2d.moveTo(-r - 9, 0)
      ctx2d.lineTo(0, -r * 0.82)
      ctx2d.lineTo(0, r * 0.82)
      ctx2d.closePath()
      ctx2d.fill()
      ctx2d.fillStyle = fillCol
      ctx2d.beginPath()
      ctx2d.moveTo(-r - 6, 0)
      ctx2d.lineTo(-1, -r * 0.48)
      ctx2d.lineTo(-1, r * 0.48)
      ctx2d.closePath()
      ctx2d.fill()
      ctx2d.restore()
    }
    // Thick dark outer halo cuts cleanly through white lasers / additive explosions
    ctx2d.fillStyle = '#120418'
    ctx2d.beginPath()
    ctx2d.arc(0, 0, r + 3.2, 0, Math.PI * 2)
    ctx2d.fill()
    const isEliteGold = fillCol === '#fbbf24' || fillCol === '#fde047'
    if (isEliteGold && isAiSpriteReady('projEliteStar')) {
      ctx2d.save()
      ctx2d.rotate(timeMs * 0.008 + pr.x * 0.05)
      const sz = Math.max(14, r * 3.2)
      drawAiSpriteIfReady(ctx2d, 'projEliteStar', 0, 0, sz, sz)
      ctx2d.restore()
      ctx2d.restore()
      continue
    }
    const isPrismCyan = fillCol === '#58f2ff'
    if (isPrismCyan && isAiSpriteReady('projPrism')) {
      ctx2d.save()
      ctx2d.rotate(ang)
      const sz = Math.max(15, r * 3.4)
      drawAiSpriteIfReady(ctx2d, 'projPrism', 0, 0, sz, sz)
      ctx2d.restore()
      ctx2d.restore()
      continue
    }
    // Crisp white inner rim + vivid enemy core + bright pinpoint
    ctx2d.fillStyle = '#ffffff'
    ctx2d.beginPath()
    ctx2d.arc(0, 0, r + 1.4, 0, Math.PI * 2)
    ctx2d.fill()
    ctx2d.fillStyle = fillCol
    ctx2d.beginPath()
    ctx2d.arc(0, 0, r - 0.3, 0, Math.PI * 2)
    ctx2d.fill()
    ctx2d.fillStyle = '#fff5f8'
    ctx2d.fillRect(-1.5, -1.5, 3, 3)
    ctx2d.restore()
  }

  // Optional contextual in-world prompt (e.g. "击破供能节点")
  if (view.hintText) {
    ctx2d.save()
    ctx2d.font = 'bold 12px "Microsoft YaHei", sans-serif'
    ctx2d.textAlign = 'center'
    ctx2d.textBaseline = 'middle'
    const tw = ctx2d.measureText(view.hintText).width + 22
    const hx = worldW / 2
    const hy = worldH - 96
    ctx2d.fillStyle = 'rgba(18, 12, 34, 0.9)'
    ctx2d.fillRect(hx - tw / 2, hy - 13, tw, 26)
    ctx2d.strokeStyle = '#4df4ff'
    ctx2d.lineWidth = 1.5
    ctx2d.strokeRect(hx - tw / 2, hy - 13, tw, 26)
    ctx2d.fillStyle = '#e9fbff'
    ctx2d.fillText(view.hintText, hx, hy)
    ctx2d.restore()
  }

  ctx2d.restore()
}

export function renderWorld(ctx2d: CanvasRenderingContext2D, view: WorldRenderView): void {
  renderWorldStatic(ctx2d, view.room)
  renderWorldDynamic(ctx2d, view)
}
