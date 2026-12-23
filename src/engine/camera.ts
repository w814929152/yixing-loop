import type {Room, Vec} from '../contracts'
import {CROP_TOP, TILE_SIZE, VIEWPORT_W as W, VIEWPORT_H as H} from '../world/templates'

/** World coordinates at the viewport's upper left, including the legacy 2 px crop. */
export function roomCamera(room: Room, player: Vec) {
  const maxX = Math.max(0, room.grid[0].length * TILE_SIZE - W)
  const maxY = Math.max(0, room.grid.length * TILE_SIZE - H - 2 * CROP_TOP)
  return {
    x: Math.min(maxX, Math.max(0, Math.round(player.x - W / 2))),
    y: CROP_TOP + Math.min(maxY, Math.max(0, Math.round(player.y - H / 2 - CROP_TOP))),
    scrolling: maxX > 0 || maxY > 0,
  }
}

export function edgeMarker(camera: Vec, target: Vec) {
  const x = target.x - camera.x, y = target.y - camera.y
  if (x >= 0 && x < W && y >= 0 && y < H) return
  const dx = x - W / 2, dy = y - H / 2
  const scale = 1 / Math.max(Math.abs(dx) / (W / 2 - 21), Math.abs(dy) / (H / 2 - 68))
  return {x: W / 2 + dx * scale, y: H / 2 + dy * scale, angle: Math.atan2(dy, dx)}
}

export function drawDirections(ctx: CanvasRenderingContext2D, camera: Vec, targets: Vec[], doors: boolean) {
  const marked: Vec[] = []
  for (const target of targets) {
    const m = edgeMarker(camera, target)
    if (!m || marked.some(p => Math.hypot(p.x - m.x, p.y - m.y) < 25)) continue
    marked.push(m)
    ctx.save()
    ctx.translate(m.x, m.y)
    ctx.rotate(m.angle)
    ctx.fillStyle = doors ? '#55ffed' : '#ff8263'
    ctx.strokeStyle = '#130f26'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(10, 0)
    ctx.lineTo(-7, 8)
    ctx.lineTo(-3, 0)
    ctx.lineTo(-7, -8)
    ctx.closePath()
    ctx.stroke()
    ctx.fill()
    ctx.restore()
  }
}
