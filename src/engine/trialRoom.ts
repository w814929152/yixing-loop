import type {Room, TargetEntity} from '../contracts'

export const TRIAL_COLS = 30
export const TRIAL_ROWS = 17
export const TRIAL_TILE = 32
export const TRIAL_ROOM_ID = -1000

/**
 * 试射场：独立世界与资源。
 * 空旷的 30×17 格试验场，三只高血量试射靶；不含敌人，不参与房间结算。
 */
export function createTrialRoom(): Room {
  const grid: number[][] = []
  for (let y = 0; y < TRIAL_ROWS; y++) {
    const row: number[] = []
    for (let x = 0; x < TRIAL_COLS; x++) {
      const border = x === 0 || y === 0 || x === TRIAL_COLS - 1 || y === TRIAL_ROWS - 1
      // 两块矮掩体，方便验证撞墙触发
      const pillar = (x === 11 && (y === 3 || y === 4)) || (x === 11 && (y === 12 || y === 13))
      row.push(border || pillar ? 1 : 0)
    }
    grid.push(row)
  }
  const tile = (x: number, y: number): number => {
    const tx = Math.floor(x / TRIAL_TILE)
    const ty = Math.floor(y / TRIAL_TILE)
    if (tx < 0 || ty < 0 || tx >= TRIAL_COLS || ty >= TRIAL_ROWS) return 1
    return grid[ty][tx]
  }
  const targets: TargetEntity[] = [
    {id: 'dummy-center', tag: 'dummy', x: 600, y: 272, hp: 99999, radius: 26},
    {id: 'dummy-top', tag: 'dummy', x: 760, y: 160, hp: 99999, radius: 22},
    {id: 'dummy-bottom', tag: 'dummy', x: 760, y: 384, hp: 99999, radius: 22},
  ]
  return {
    seed: 0, chapter: 0, index: 0, grid,
    spawn: {x: 180, y: 272}, enemies: [], targets, exits: [],
    canWalk: (x, y) => tile(x, y) === 0,
    canFly: (x, y) => tile(x, y) !== 1,
    canShoot: (x, y) => tile(x, y) !== 1,
  }
}
