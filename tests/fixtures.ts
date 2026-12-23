import type {Room, TargetEntity} from '../src/contracts'
import {CombatSim} from '../src/engine/sim'
import type {EnemyState, InputFrame} from '../src/engine/types'
import {ENEMY_DEFS, normalizeEnemyType} from '../src/content/enemies'
import {starterSlots, makeChip} from '../src/content/chips'
import type {Slots} from '../src/contracts'

export const TILE = 32
export const COLS = 30
export const ROWS = 17

export interface RoomOpts {
  pits?: [number, number][]
  walls?: [number, number][]
  enemies?: {x: number; y: number; type: string; elite?: boolean}[]
  targets?: TargetEntity[]
  spawn?: {x: number; y: number}
  seed?: number
  chapter?: number
  index?: number
  isBossRoom?: boolean
  cols?: number
  rows?: number
}

export function makeTestRoom(opts: RoomOpts = {}): Room {
  const cols = opts.cols ?? COLS
  const rows = opts.rows ?? ROWS
  const grid: number[][] = []
  for (let y = 0; y < rows; y++) {
    const row: number[] = []
    for (let x = 0; x < cols; x++) {
      row.push(x === 0 || y === 0 || x === cols - 1 || y === rows - 1 ? 1 : 0)
    }
    grid.push(row)
  }
  for (const [x, y] of opts.walls ?? []) grid[y][x] = 1
  for (const [x, y] of opts.pits ?? []) grid[y][x] = 2
  const tile = (x: number, y: number): number => {
    const tx = Math.floor(x / TILE)
    const ty = Math.floor(y / TILE)
    if (tx < 0 || ty < 0 || tx >= cols || ty >= rows) return 1
    return grid[ty][tx]
  }
  const room: Room & {isBossRoom?: boolean} = {
    seed: opts.seed ?? 1, chapter: opts.chapter ?? 0, index: opts.index ?? 0, grid,
    spawn: opts.spawn ?? {x: 220, y: 272},
    enemies: opts.enemies ?? [],
    targets: opts.targets ?? [],
    exits: [{x: 900, y: 272}],
    canWalk: (x, y) => tile(x, y) === 0,
    canFly: (x, y) => tile(x, y) !== 1,
    canShoot: (x, y) => tile(x, y) !== 1,
  }
  if (opts.isBossRoom) room.isBossRoom = true
  return room
}

export function doubleIslandRoom(): Room {
  // 中间两列（13,14）是坑；桥在 rows 7..9（3 格宽）
  const pits: [number, number][] = []
  for (let y = 1; y < ROWS - 1; y++) {
    if (y >= 7 && y <= 9) continue
    pits.push([13, y], [14, y])
  }
  return makeTestRoom({
    pits,
    spawn: {x: 240, y: 272},
    enemies: [{x: 760, y: 272, type: 'crawler'}],
    targets: [{id: 'node-a', tag: 'node', x: 800, y: 160, hp: 40, radius: 14}],
  })
}

export const IDLE: InputFrame = {moveX: 0, moveY: 0, aimAngle: 0, fireHeld: false, dash: false}

export function step(sim: CombatSim, frames: number, input: Partial<InputFrame> = {}): void {
  const inp: InputFrame = {...IDLE, ...input}
  for (let i = 0; i < frames; i++) sim.update(1000 / 60, inp)
}

export function makeSim(room: Room, slots: Slots, opts: {weaponId?: string; powerId?: string; curios?: string[]; roomId?: number; player?: any; mode?: 'battle' | 'trial'; practice?: boolean; waveTotal?: number; waveModes?: import('../src/engine/waves').SpawnMode[]; weaponLevel?: number; weaponSlotTier?: number; hpTuning?: import('../src/engine/waves').EnemyHpTuning} = {}): CombatSim {
  return new CombatSim({
    room, roomId: opts.roomId ?? 1, mode: opts.mode ?? 'battle', weaponId: opts.weaponId ?? 'spark',
    powerId: opts.powerId ?? 'battery',
    slots, curios: opts.curios ?? [], seed: 42, player: opts.player, practice: opts.practice,
    waveTotal: opts.waveTotal, waveModes: opts.waveModes,
    weaponLevel: opts.weaponLevel, weaponSlotTier: opts.weaponSlotTier, hpTuning: opts.hpTuning,
  })
}

export function slotsOf(...ids: (string | null)[]): Slots {
  return [...ids.map(id => (id ? makeChip(id) : null)), ...new Array(Math.max(0, 8 - ids.length)).fill(null)]
}

/** 往 sim 里塞一个静止、超血的敌人（用于可控的伤害/奇物测试）。 */
export function addDummyEnemy(sim: CombatSim, x: number, y: number, hp = 100000, type = 'crawler', speed = 0): EnemyState {
  const base = ENEMY_DEFS[normalizeEnemyType(type)] ?? ENEMY_DEFS.crawler
  const def = {...base, speed, hp, contactDamage: 0, fireIntervalMs: 999999}
  const e: EnemyState = {
    id: `test-${sim.enemies.length}`, type: def.id, def, x, y, hp, maxHp: hp, radius: def.radius,
    angle: 0, hitFlashMs: 0, dead: false, fireCdMs: 999999, contactCdMs: 999999, windupMs: 0,
    patternIndex: 0, phase: 0, isBoss: false, spawnX: x, spawnY: y,
  }
  sim.enemies.push(e)
  return e
}

export {starterSlots}
