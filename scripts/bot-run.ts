// 无头机器人整章回归（v1.6 方案 B）：裸枪空槽可开火，自动拾取固定芯片并把因子装入 8 槽。
// 用法：npx vite-node scripts/bot-run.ts [seed]
import {createRoom, finishRoom, type WorldRoom} from '../src/world/index'
import {CombatSim} from '../src/engine/sim'
import {
  createRun, applyFixedDrops, rollRewardsForRoom, takeReward, currentWeapon, currentPower, refillRoomEnergy, type RunState,
} from '../src/engine/run'
import {hashSeed} from '../src/core/rng'
import {CHIP_DEFS} from '../src/content/chips'
import type {Chip} from '../src/contracts'
import {BAG_CAPACITY} from '../src/core/inventory'
import {FIXED_DT, type InputFrame} from '../src/engine/types'
import {powerForPlatform} from '../src/contracts'
import {wavesForRoom} from '../src/engine/waves'

const seed = Number(process.argv[2] ?? 42) >>> 0
const run: RunState = createRun(seed, 1)
const log: string[] = []
let totalTime = 0

/** v1.8 固定供能机器人：留在星火 4 槽平台，排成 三重→脉冲弹→命中→散射弹（三重持续覆盖：枪口三路、每路命中再三组散射）。 */
function autoAssign(r: RunState): void {
  const bag: Chip[] = [...r.slots.filter(Boolean) as Chip[], ...r.bag]
  r.slots = new Array(r.slots.length).fill(null)
  r.bag = bag
  const order = ['triple', 'pulse', 'hit', 'scatter']
  let k = 0
  for (const id of order) {
    if (k >= r.slots.length) break
    const i = r.bag.findIndex(c => c.id === id)
    if (i >= 0) r.slots[k++] = r.bag.splice(i, 1)[0]
  }
}

function pickTarget(sim: CombatSim): {x: number; y: number} | null {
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

function botInput(sim: CombatSim, frame: number): InputFrame {
  const p = sim.player
  const tgt = pickTarget(sim)
  const aimAngle = tgt ? Math.atan2(tgt.y - p.y, tgt.x - p.x) : 0
  let mx = 0
  let my = 0
  for (const b of sim.enemyBullets) {
    if (b.dead) continue
    const dx = p.x - b.x
    const dy = p.y - b.y
    const d = Math.hypot(dx, dy)
    if (d < 110) { const w = (110 - d) / 110; mx += (dx / (d || 1)) * w * 2.2; my += (dy / (d || 1)) * w * 2.2 }
  }
  for (const e of sim.enemies) {
    if (e.dead || e.def.flying) continue
    const dx = p.x - e.x
    const dy = p.y - e.y
    const d = Math.hypot(dx, dy)
    if (d < 150) { const w = (150 - d) / 150; mx += (dx / (d || 1)) * w * 1.8; my += (dy / (d || 1)) * w * 1.8 }
  }
  const boss = sim.boss()
  if (boss) {
    const dx = p.x - boss.x
    const dy = p.y - boss.y
    const d = Math.hypot(dx, dy) || 1
    mx += (-dy / d) * 0.9 + (dx / d) * (d < 190 ? 0.7 : 0)
    my += (dx / d) * 0.9 + (dy / d) * (d < 190 ? 0.7 : 0)
  }
  for (const w of sim.warnings) {
    const dx = p.x - w.x
    const dy = p.y - w.y
    const d = Math.hypot(dx, dy)
    if (d < w.radius + 26) { mx += (dx / (d || 1)) * 2.4; my += (dy / (d || 1)) * 2.4 }
  }
  if (!mx && !my && tgt) {
    const dx = tgt.x - p.x
    const dy = tgt.y - p.y
    const d = Math.hypot(dx, dy) || 1
    mx = -dy / d * 0.5
    my = dx / d * 0.5
  }
  const ml = Math.hypot(mx, my)
  if (ml > 0) { mx /= ml; my /= ml }
  if (tgt) {
    const dx = tgt.x - p.x
    const dy = tgt.y - p.y
    const dist = Math.hypot(dx, dy) || 1
    let blocked = false
    for (let i = 1; i < 10; i++) {
      if (!sim.room.canShoot(p.x + dx * i / 10, p.y + dy * i / 10)) { blocked = true; break }
    }
    if (blocked) { mx = dx / dist; my = dy / dist }
  }
  let fireHeld = sim.castCost() <= sim.player.energy + 1e-6
  if (sim.powerId === 'magazine') fireHeld = fireHeld && !sim.player.reloading
  if (sim.powerId === 'heat') fireHeld = fireHeld && !sim.player.overheated
  const vent = sim.powerId === 'magazine' && sim.player.energy <= 0 && !sim.player.reloading
  return {moveX: mx, moveY: my, aimAngle, fireHeld, dash: false, vent}
}

for (let index = 0; index < run.roomCount; index++) {
  run.roomIndex = index
  // 进新房间供能按当前平台成长后满容量补满（与 Game.startRoom 同口径）
  refillRoomEnergy(run)
  const room = createRoom(run.seed, run.chapter, index) as WorldRoom
  const sim = new CombatSim({
    room, roomId: room.roomId, mode: 'battle', weaponId: run.forge.gunId, slots: run.slots, curios: run.curios,
    seed: hashSeed(run.seed, 'room', index),
    waveTotal: wavesForRoom(index, !!room.isBossRoom, room.enemies?.length ?? 0),
    player: {x: room.spawn.x, y: room.spawn.y, hp: run.hp, maxHp: run.maxHp, energy: run.energy, maxEnergy: run.maxEnergy, lastWalkX: room.spawn.x, lastWalkY: room.spawn.y},
  })
  let frames = 0
  let death = false
  const maxFrames = 60 * 240
  while (frames < maxFrames) {
    sim.update(FIXED_DT, botInput(sim, frames))
    sim.drainFx()
    frames++
    if (!sim.player.alive) { death = true; break }
    if (sim.isCleared()) break
  }
  const sec = frames * FIXED_DT / 1000
  totalTime += sec
  log.push(`room ${String(index + 1).padStart(2)} ${room.templateId.padEnd(16)} ${sec.toFixed(1).padStart(6)}s hp=${Math.round(sim.player.hp)}/${sim.player.maxHp} kills=${sim.counters.kills} shots=${sim.counters.shots} loops=${sim.counters.loops} over=${sim.counters.overloads} ${death ? 'DEAD' : ''}`)
  if (death) { console.log(log.join('\n')); console.log('BOT DIED at room', index + 1, 'total', totalTime.toFixed(1) + 's'); process.exit(2) }
  if (!sim.isCleared()) {
    console.log(log.join('\n'))
    console.log('BOT TIMEOUT at room', index + 1, `wave=${sim.wave}/${sim.waveTotal}`, `player=${sim.player.x.toFixed(0)},${sim.player.y.toFixed(0)}`, `walk=${sim.room.canWalk(sim.player.x, sim.player.y)}`, `hp=${sim.player.hp.toFixed(0)}`, `energy=${sim.player.energy.toFixed(1)}`, `cost=${sim.castCost()}`, `casts=${sim.counters.casts}`, `fireCd=${sim.player.fireCdMs.toFixed(0)}`, `slots=${sim.slots.filter(Boolean).map(c => c!.id).join(',')}`)
    console.log('alive enemies:', sim.enemies.filter(e => !e.dead).map(e => `${e.type}@${Math.round(e.x)},${Math.round(e.y)} hp=${Math.round(e.hp)} shoot=${sim.room.canShoot(e.x, e.y)} walk=${sim.room.canWalk(e.x, e.y)}`).join(' | ') || '（无）')
    console.log('bot target:', JSON.stringify(pickTarget(sim)), 'angle=', sim.player.angle.toFixed(2), 'bullets active=', sim.projectiles?.length)
    console.log('alive targets:', sim.targets.filter(t => !t.dead && t.hp > 0).map(t => `${t.id}@${Math.round(t.x)},${Math.round(t.y)} hp=${Math.round(t.hp)}`).join(' | ') || '（无）')
    process.exit(3)
  }
  finishRoom(room)
  run.hp = Math.max(1, Math.round(sim.player.hp))
  run.energy = Math.round(sim.player.energy)
  run.maxEnergy = sim.player.maxEnergy
  run.kills += sim.counters.kills
  run.elapsedMs += sim.counters.elapsedMs
  run.roomsCleared++
  run.totalCasts += sim.counters.casts
  run.totalShots += sim.counters.shots
  run.totalOverloads += sim.counters.overloads
  run.totalLoops += sim.counters.loops
  sim.dispose()
  applyFixedDrops(run)
  autoAssign(run)
  if (room.isBossRoom) break
  const opts = rollRewardsForRoom(run)
  if (opts[0] && run.bag.length < BAG_CAPACITY) takeReward(run, opts[0])
  autoAssign(run)
}
console.log(log.join('\n'))
console.log(`\nBOT RESULT seed=${seed}: total ${totalTime.toFixed(1)}s (${(totalTime / 60).toFixed(1)} min), rooms ${run.roomsCleared}, kills ${run.kills}, hp ${run.hp}, weapon ${currentWeapon(run).name} × ${currentPower(run).name}, overloads ${run.totalOverloads}, loops ${run.totalLoops}`)
console.log('loadout:', run.slots.filter(Boolean).map(c => CHIP_DEFS[c!.id]?.name ?? c!.id).join(' → ') || '（裸枪空槽）', '| bag:', run.bag.map(c => CHIP_DEFS[c.id]?.name ?? c.id).join(','), '| curios:', run.curios.join(','))
