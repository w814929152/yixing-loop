import {describe, expect, it} from 'vitest'
import {createRoom} from '../src/world/index'
import {buildTemplate, mirrorTemplateHorizontal, TILE_SIZE} from '../src/world/templates'
import {isLargeGrid, planAmbushSpawns} from '../src/engine/waves'
import {roomCamera} from '../src/engine/camera'
import {ENEMY_DEFS} from '../src/content/enemies'
import {CombatSim} from '../src/engine/sim'
import type {RoomFlow} from '../src/world/types'

function bfsReachable(grid: number[][], start: {x: number; y: number}): Set<string> {
  const rows = grid.length
  const cols = grid[0]?.length ?? 0
  const c0 = Math.floor(start.x / TILE_SIZE)
  const r0 = Math.floor(start.y / TILE_SIZE)
  const seen = new Set<string>()
  if (grid[r0]?.[c0] !== 0) return seen
  const q: [number, number][] = [[c0, r0]]
  seen.add(`${c0},${r0}`)
  for (let i = 0; i < q.length; i++) {
    const [c, r] = q[i]
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nc = c + dc
      const nr = r + dr
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue
      const key = `${nc},${nr}`
      if (!seen.has(key) && grid[nr][nc] === 0) {
        seen.add(key)
        q.push([nc, nr])
      }
    }
  }
  return seen
}

describe('多方向房间流向与跨屏新大地图', () => {
  it('多种子 × 三章普通房：相邻流向不重复、每章 ≥3 种方向、全图连通', () => {
    const seeds = [0, 1, 7, 42, 777, 2026]
    const counts: Record<number, number> = {1: 11, 2: 13, 3: 15}
    for (const seed of seeds) {
      for (const ch of [1, 2, 3]) {
        const flows = new Set<RoomFlow>()
        let prevFlow: RoomFlow | null = null
        for (let i = 0; i < counts[ch]; i++) {
          const room = createRoom(seed, ch, i)
          expect(room.isBossRoom).toBe(false)
          if (prevFlow !== null) {
            expect(room.flow, `seed=${seed} ch=${ch} room=${i} (${room.templateId}) flow repeated ${prevFlow}`).not.toBe(prevFlow)
          }
          prevFlow = room.flow
          flows.add(room.flow)

          expect(room.canWalk(room.spawn.x, room.spawn.y), `spawn walkable seed=${seed} ch=${ch} i=${i}`).toBe(true)
          const reached = bfsReachable(room.grid, room.spawn)
          for (const ex of room.exits) {
            const key = `${Math.floor(ex.x / TILE_SIZE)},${Math.floor(ex.y / TILE_SIZE)}`
            expect(reached.has(key), `exit reachable seed=${seed} ch=${ch} i=${i} (${room.templateId})`).toBe(true)
          }
          for (const e of room.enemies) {
            expect(ENEMY_DEFS[e.type]).toBeTruthy()
            expect(room.canWalk(e.x, e.y), `enemy walkable seed=${seed} ch=${ch} i=${i} (${room.templateId})`).toBe(true)
          }
        }
        expect(flows.size, `seed=${seed} ch=${ch} distinct flows`).toBeGreaterThanOrEqual(3)
      }
    }
  })

  it('新增纵向跨屏大地图 spire_ascent (ch1 i=5)：30×32、南→北、支持纵向卷轴', () => {
    const room = createRoom(42, 1, 5)
    expect(room.templateId).toBe('spire_ascent')
    expect(room.flow).toBe('btt')
    expect(room.grid.length).toBe(32)
    expect(room.grid[0].length).toBe(30)
    expect(isLargeGrid(room.grid[0].length, room.grid.length)).toBe(true)
    const camSouth = roomCamera(room, room.spawn)
    const camNorth = roomCamera(room, room.exits[0])
    expect(camSouth.scrolling).toBe(true)
    expect(camSouth.y).toBeGreaterThan(camNorth.y)
    expect(room.targets.some(t => t.tag === 'laser_control')).toBe(true)
    expect(room.hazards.some(h => h.kind === 'laser')).toBe(true)
    expect(room.targets.some(t => t.tag === 'gravity_device')).toBe(true)
  })

  it('新增 L 型跨屏大地图 corona_l_bastion (ch3 i=4)：42×28、对角推进、支持双向卷轴', () => {
    const room = createRoom(42, 3, 4)
    expect(room.templateId).toBe('corona_l_bastion')
    expect(room.flow).toBe('diag')
    expect(room.grid.length).toBe(28)
    expect(room.grid[0].length).toBe(42)
    expect(isLargeGrid(room.grid[0].length, room.grid.length)).toBe(true)
    const camStart = roomCamera(room, room.spawn)
    const camEnd = roomCamera(room, room.exits[0])
    expect(camStart.scrolling).toBe(true)
    expect(camEnd.x).toBeGreaterThan(camStart.x)
    expect(camEnd.y).toBeGreaterThan(camStart.y)
    expect(room.hazards.some(h => h.kind === 'bombard')).toBe(true)
  })

  it('mirrorTemplateHorizontal 正确翻转网格、坐标、激光、传送带速度与 ltr/rtl 流向', () => {
    const di = buildTemplate('double_island', 'ring', 1, 0, 42, false)
    const diM = mirrorTemplateHorizontal(di)
    const wDi = di.grid[0].length * TILE_SIZE
    expect(di.flow).toBe('ltr')
    expect(diM.flow).toBe('rtl')
    expect(diM.spawn.x).toBe(wDi - di.spawn.x)
    expect(diM.exits[0].x).toBe(wDi - di.exits[0].x)
    expect(diM.enemies[0].x).toBe(wDi - di.enemies[0].x)
    expect(diM.targets[0].x).toBe(wDi - di.targets[0].x)
    expect(diM.grid[5][di.grid[0].length - 1 - 6]).toBe(di.grid[5][6])

    const cb = buildTemplate('conveyor_bay', 'foundry', 2, 1, 42, false)
    const cbM = mirrorTemplateHorizontal(cb)
    const c0 = cb.hazards.find(h => h.kind === 'conveyor')!
    const c0M = cbM.hazards.find(h => h.id === c0.id)!
    const wCb = cb.grid[0].length * TILE_SIZE
    expect(c0M.vx).toBe(-(c0.vx ?? 0))
    expect(c0M.x).toBe(wCb - (c0.x + (c0.width ?? 0)))

    const cr = buildTemplate('cross_bridges', 'ring', 1, 2, 42, false)
    const crM = mirrorTemplateHorizontal(cr)
    const l0 = cr.hazards.find(h => h.kind === 'laser')!
    const l0M = crM.hazards.find(h => h.id === l0.id)!
    expect(l0M.x).toBe(wCb - l0.x)
    expect(l0M.x2).toBe(wCb - (l0.x2 ?? l0.x))
  })

  it('后期关卡与跨屏大地图怪物刷新数量明显递增且全部可行走', () => {
    const ch1Start = createRoom(42, 1, 0)
    const ch1Spire = createRoom(42, 1, 5)
    const ch1End = createRoom(42, 1, 10)
    const ch2Transport = createRoom(42, 2, 3)
    const ch2End = createRoom(42, 2, 12)
    const ch3Bastion = createRoom(42, 3, 4)
    const ch3End = createRoom(42, 3, 14)

    expect(ch1Start.enemies.length).toBe(3)
    expect(ch1Spire.enemies.length).toBeGreaterThanOrEqual(6)
    expect(ch1End.enemies.length).toBeGreaterThanOrEqual(6)
    expect(ch2Transport.enemies.length).toBeGreaterThanOrEqual(8)
    expect(ch2End.enemies.length).toBeGreaterThanOrEqual(9)
    expect(ch3Bastion.enemies.length).toBeGreaterThanOrEqual(10)
    expect(ch3End.enemies.length).toBeGreaterThanOrEqual(11)

    for (const room of [ch1Start, ch1Spire, ch1End, ch2Transport, ch2End, ch3Bastion, ch3End]) {
      for (const e of room.enemies) {
        expect(room.canWalk(e.x, e.y), `${room.templateId} enemy (${e.x},${e.y}) walkable`).toBe(true)
      }
    }
  })

  it('多种子 × 三章初始刷怪与 ambush 伏击落点均满足 8 方向碰撞安全半径，且墙角刷怪自动脱困', () => {
    const ok8 = (fn: (x: number, y: number) => boolean, x: number, y: number, r: number) => {
      if (!fn(x, y)) return false
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4
        if (!fn(x + Math.cos(a) * r, y + Math.sin(a) * r)) return false
      }
      return true
    }

    for (const seed of [1, 7, 42, 777]) {
      for (const [ch, n] of [[1, 11], [2, 13], [3, 15]] as const) {
        for (let i = 0; i < n; i++) {
          const room = createRoom(seed, ch, i)
          for (const e of room.enemies) {
            const def = ENEMY_DEFS[e.type]
            const rad = (e.elite ? Math.round(def.radius * 1.2) : def.radius) * 0.7
            const fn = def.flying ? room.canFly : room.canWalk
            expect(ok8(fn, e.x, e.y, rad), `spawn safe seed=${seed} ch=${ch} i=${i} ${room.templateId} ${e.type} (${e.x},${e.y})`).toBe(true)
          }
          const amb = planAmbushSpawns(room.enemies, room.spawn.x, room.spawn.y, room.grid[0].length, room.grid.length, room.canWalk)
          for (const e of amb) {
            const def = ENEMY_DEFS[e.type]
            const rad = def.radius * 0.7
            const fn = def.flying ? room.canFly : room.canWalk
            expect(ok8(fn, e.x, e.y, rad), `ambush safe seed=${seed} ch=${ch} i=${i} ${room.templateId} ${e.type} (${e.x},${e.y})`).toBe(true)
          }
        }
      }
    }

    // 故意将近战怪刷在紧贴墙角 2px 处，验证 CombatSim 自动校准脱困并能向玩家移动
    const cornerRoom = createRoom(42, 1, 0)
    const sim = new CombatSim({
      room: {
        ...cornerRoom,
        spawn: {x: 496, y: 272},
        enemies: [{x: 2 * 32 + 2, y: 2 * 32 + 2, type: 'crawler'}],
      },
      roomId: 9901,
      mode: 'battle',
      weaponId: 'spark',
      slots: [],
      curios: [],
      seed: 42,
    })
    const c = sim.enemies[0]
    const startX = c.x
    const startY = c.y
    const dist0 = Math.hypot(c.x - sim.player.x, c.y - sim.player.y)
    for (let f = 0; f < 60; f++) {
      sim.update(1000 / 60, {moveX: 0, moveY: 0, aimAngle: 0, fireHeld: false, dash: false})
    }
    const moved = Math.hypot(c.x - startX, c.y - startY)
    const dist1 = Math.hypot(c.x - sim.player.x, c.y - sim.player.y)
    expect(moved).toBeGreaterThan(20)
    expect(dist1).toBeLessThan(dist0)
    sim.dispose()
  })
})
