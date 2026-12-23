import type {Room} from '../contracts'

/**
 * 地面怪共用：从玩家所在格起算的 BFS 流场。
 * 先按 0.2 秒刷新；敌人从当前格走向 dist 最小的邻格。
 * 双岛房：只有桥（可走格）能通过，坑（2）不可走。
 */
export class FlowField {
  readonly cols: number
  readonly rows: number
  readonly dist: Int32Array
  readonly tile = 32
  private timer = 0
  private targetTx = -1
  private targetTy = -1
  private queued: Int32Array
  private hasTarget = false
  private room: Room

  constructor(room: Room) {
    this.room = room
    this.rows = room.grid.length
    this.cols = room.grid[0]?.length ?? 0
    this.dist = new Int32Array(this.cols * this.rows).fill(-1)
    this.queued = new Int32Array(this.cols * this.rows)
  }

  private walkable(tx: number, ty: number): boolean {
    if (tx < 0 || ty < 0 || tx >= this.cols || ty >= this.rows) return false
    return this.room.canWalk(tx * this.tile + this.tile / 2, ty * this.tile + this.tile / 2)
  }

  update(dtMs: number, playerX: number, playerY: number, force = false): void {
    this.timer -= dtMs
    const ptx = Math.floor(playerX / this.tile)
    const pty = Math.floor(playerY / this.tile)
    if (!force && this.timer > 0 && ptx === this.targetTx && pty === this.targetTy) return
    this.timer = 200
    this.targetTx = ptx
    this.targetTy = pty
    this.rebuild(ptx, pty)
  }

  private rebuild(ptx: number, pty: number): void {
    const {cols, rows, dist, queued} = this
    dist.fill(-1)
    // 玩家可能悬在坑上方（冲刺中）：找最近的可行走格作为源点
    let sx = ptx
    let sy = pty
    if (!this.walkable(sx, sy)) {
      let best = Infinity
      for (let r = 1; r <= 4 && best === Infinity; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
            const x = ptx + dx
            const y = pty + dy
            if (this.walkable(x, y)) {
              const d = dx * dx + dy * dy
              if (d < best) {
                best = d
                sx = x
                sy = y
              }
            }
          }
        }
      }
      if (best === Infinity) {
        this.hasTarget = false
        return
      }
    }
    this.hasTarget = true
    let head = 0
    let tail = 0
    dist[sy * cols + sx] = 0
    queued[tail++] = sy * cols + sx
    while (head < tail) {
      const cur = queued[head++]
      const cy = Math.floor(cur / cols)
      const cx = cur - cy * cols
      const nd = dist[cur] + 1
      // 4 邻域；优先上下左右顺序
      if (cx > 0) { const n = cur - 1; if (dist[n] < 0 && this.walkable(cx - 1, cy)) { dist[n] = nd; queued[tail++] = n } }
      if (cx < cols - 1) { const n = cur + 1; if (dist[n] < 0 && this.walkable(cx + 1, cy)) { dist[n] = nd; queued[tail++] = n } }
      if (cy > 0) { const n = cur - cols; if (dist[n] < 0 && this.walkable(cx, cy - 1)) { dist[n] = nd; queued[tail++] = n } }
      if (cy < rows - 1) { const n = cur + cols; if (dist[n] < 0 && this.walkable(cx, cy + 1)) { dist[n] = nd; queued[tail++] = n } }
    }
  }

  distAtTile(tx: number, ty: number): number {
    if (tx < 0 || ty < 0 || tx >= this.cols || ty >= this.rows) return -1
    return this.dist[ty * this.cols + tx]
  }

  /**
   * 返回从 (x,y) 出发朝玩家方向应走的目标点（邻格中心）；无路可走返回 null。
   */
  nextPoint(x: number, y: number): {x: number; y: number} | null {
    if (!this.hasTarget) return null
    const tx = Math.floor(x / this.tile)
    const ty = Math.floor(y / this.tile)
    const cur = this.distAtTile(tx, ty)
    if (cur < 0) return null
    if (cur === 0) return {x: this.targetTx * this.tile + 16, y: this.targetTy * this.tile + 16}
    let best = cur
    let bx = tx
    let by = ty
    // 8 邻域：允许斜向切角，但斜向必须两侧正交格都可走
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue
        const nx = tx + dx
        const ny = ty + dy
        const d = this.distAtTile(nx, ny)
        if (d < 0 || d >= best) continue
        if (dx && dy) {
          const d1 = this.distAtTile(tx + dx, ty)
          const d2 = this.distAtTile(tx, ty + dy)
          if (d1 < 0 || d2 < 0) continue
        }
        best = d
        bx = nx
        by = ny
      }
    }
    return {x: bx * this.tile + 16, y: by * this.tile + 16}
  }
}
