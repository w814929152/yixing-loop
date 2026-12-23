// 三章主线机器人自动通关计时（v1.8 当前正式逻辑；不是真人，不是调试清房）
// 用法：npx vite-node scripts/campaign-bot.ts [seed] [--json out.json]
// 复用 scripts/bot-run.ts 的走位/开火 bot；章节推进走真正的 advanceChapter、奖励走 rollRewardsForRoom/takeReward。
import {createRoom, finishRoom, type WorldRoom} from '../src/world/index'
import {CombatSim} from '../src/engine/sim'
import {FlowField} from '../src/ai/flowfield'
import {
  createRun, applyFixedDrops, rollRewardsForRoom, rerollRewards, takeReward, advanceChapter,
  currentWeapon, currentPower, expandWeaponSlot, upgradeWeapon, refillRoomEnergy, type RunState,
} from '../src/engine/run'
import {hashSeed} from '../src/core/rng'
import {CHIP_DEFS} from '../src/content/chips'
import type {GunId} from '../src/content/weapons'
import type {Chip} from '../src/contracts'
import {BAG_CAPACITY} from '../src/core/inventory'
import {FIXED_DT, type InputFrame} from '../src/engine/types'
import {CURIOS} from '../src/content/curios'
import {HIGH_ENEMY_HP_TUNING, pickWaveModes, wavesForRoom} from '../src/engine/waves'

const seed = Number(process.argv[2] ?? 42) >>> 0
const jsonArg = process.argv.indexOf('--json')
const jsonOut = jsonArg >= 0 ? process.argv[jsonArg + 1] : ''
const modeArg = process.argv.indexOf('--mode')
const modeName = modeArg >= 0 ? process.argv[modeArg + 1] : 'spark-core'
const seekBlast = modeName === 'route-blast'
const routeMode = modeName.startsWith('route-')
const hpTuning = process.argv.includes('--high') ? HIGH_ENEMY_HP_TUNING : undefined
const run: RunState = createRun(seed, 1)
const log: string[] = []
const SLOT_COUNT: Record<string, number> = {spark: 4, spin: 6, dawn: 5, void: 5}
const CAPACITY: Record<string, number> = {spark: 100, spin: 160, dawn: 12, void: 100}
let switched = false

/** 可选演示策略：像玩家一样换一次平台/构筑（仅用于难度对照；默认 spark-core 不换）。 */
function equipLoadout(r: RunState, gun: GunId, order: string[]): boolean {
  if (!r.forge.ownedGuns.includes(gun)) return false
  const pool: Chip[] = [...r.slots.filter(Boolean) as Chip[], ...r.bag]
  const picked: Chip[] = []
  for (const id of order) {
    const i = pool.findIndex(c => c.id === id)
    if (i < 0) return false
    picked.push(pool.splice(i, 1)[0])
  }
  r.forge.gunId = gun
  r.slots = [...picked, ...new Array(Math.max(0, (SLOT_COUNT[gun] ?? 4) - picked.length)).fill(null)]
  r.bag = pool
  r.energy = CAPACITY[gun] ?? r.energy
  r.maxEnergy = r.energy
  return true
}

/** 与 scripts/bot-run.ts 同一套 v1.8 固定策略：一直用星火 4 槽，只装首组「三重→脉冲弹→命中→散射弹」。 */
function autoAssign(r: RunState): void {
  const bag: Chip[] = [...r.slots.filter(Boolean) as Chip[], ...r.bag]
  r.slots = new Array(r.slots.length).fill(null)
  r.bag = bag
  const order = ['triple', 'pulse', 'hit', 'scatter']
  if (routeMode) {
    for (const id of ['blast', 'track', 'focus']) {
      if (order.length < r.slots.length && bag.some(chip => chip.id === id)) order.unshift(id)
    }
  }
  let k = 0
  for (const id of order) {
    if (k >= r.slots.length) break
    const i = r.bag.findIndex(c => c.id === id)
    if (i >= 0) r.slots[k++] = r.bag.splice(i, 1)[0]
  }
}

// 只选本房实际存在的门，保留历史模式供旧数据复现。
function chooseDoor(room: WorldRoom) {
  const kinds = room.doorOptions.map(door => door.kind)
  const missingBlast = ![...run.slots, ...run.bag].some(c => c?.id === 'blast')
  if (seekBlast && missingBlast && kinds.includes('chip') && !kinds.includes('shop') && !kinds.includes('relic')) {
    let choices = rollRewardsForRoom(run)
    if (!choices.includes('blast')) choices = rerollRewards(run) ?? choices
    takeReward(run, choices.includes('blast') ? 'blast' : choices[0])
  } else if (kinds.includes('shop')) {
    const balance = run.fragments
    if (modeName === 'route-growth' || seekBlast) {
      if (run.hp <= 70 && run.fragments >= 2) {
        run.hp += 30
        run.fragments -= 2
      }
      const extra = ['blast', 'track', 'focus'].filter(id =>
        [...run.slots, ...run.bag].some(chip => chip?.id === id))
      for (let i = run.slots.length - 4; i < extra.length; i++) {
        if (!expandWeaponSlot(run, 'spark').ok) break
      }
      while (run.fragments > 0) {
        if (!upgradeWeapon(run, 'spark').ok) break
      }
    }
    console.log('维修站', run.chapter, run.roomIndex + 1, balance, '→', run.fragments,
      '星火', run.growth.spark.level, '级', run.slots.length, '槽')
  } else if (kinds.includes('relic') && run.curios.length < CURIOS.length) {
    const pool = CURIOS.filter(c => !run.curios.includes(c.id))
    run.curios.push(pool[hashSeed(run.seed, 'relic', run.roomIndex) % pool.length].id)
  } else if (kinds.includes('fragment')) {
    run.fragments += 2
  } else if (kinds.includes('chip')) {
    const options = rollRewardsForRoom(run)
    const preferred = ['blast', 'track', 'focus', 'triple'].find(id => options.includes(id))
    takeReward(run, preferred ?? options[0])
  }
}

function pickTarget(sim: CombatSim): {x: number; y: number} | null {
  const p = sim.player
  if (sim.boss() && sim.shieldActive) {
    let best: {x: number; y: number; d: number} | null = null
    for (const t of sim.shieldTargets()) { const d = Math.hypot(t.x - p.x, t.y - p.y); if (!best || d < best.d) best = {x: t.x, y: t.y, d} }
    if (best) return best
  }
  let best: {x: number; y: number; d: number} | null = null
  for (const e of sim.enemies) if (!e.dead) { const d = Math.hypot(e.x - p.x, e.y - p.y); if (!best || d < best.d) best = {x: e.x, y: e.y, d} }
  if (best) return best
  for (const t of sim.targets) if (!t.dead && t.hp > 0 && t.kind === 'node') { const d = Math.hypot(t.x - p.x, t.y - p.y); if (!best || d < best.d) best = {x: t.x, y: t.y, d} }
  return best
}

function botInput(sim: CombatSim, frame: number, path: FlowField): InputFrame {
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
    const steps = Math.ceil(dist / 6)
    for (let i = 1; i < steps; i++) {
      if (!sim.room.canShoot(p.x + dx * i / steps, p.y + dy * i / steps)) { blocked = true; break }
    }
    if (blocked || !sim.isOnScreen(tgt.x, tgt.y) || dist > 350) {
      path.update(FIXED_DT, tgt.x, tgt.y)
      const step = path.nextPoint(p.x, p.y) ?? tgt
      const norm = Math.hypot(step.x - p.x, step.y - p.y) || 1
      mx = (step.x - p.x) / norm
      my = (step.y - p.y) / norm
    }
  }
  // 偶尔横移，避免在墙角沿同一格反复折返。
  if (seekBlast && frame % 300 < 24 && frame >= 300) {
    const side = frame % 600 < 300 ? 1 : -1
    mx = -Math.sin(aimAngle) * side
    my = Math.cos(aimAngle) * side
  }
  const cost = sim.castCost()
  let fireHeld: boolean
  if (sim.powerId === 'battery') fireHeld = p.energy + 1e-9 >= cost
  else if (sim.powerId === 'magazine') fireHeld = !p.reloading
  else fireHeld = !p.overheated && p.energy + 1e-9 >= cost
  let vent = false
  if (sim.powerId === 'magazine') vent = !p.reloading && p.energy + 1e-9 < cost
  else if (sim.powerId === 'heat') vent = p.ventCdMs <= 0 && (p.overheated || p.energy + 1e-9 < cost)
  return {moveX: mx, moveY: my, aimAngle, fireHeld, dash: false, vent}
}

interface ChapterRec {
  chapter: number; rooms: number; roomsCleared: number; seconds: number; kills: number
  hpStart: number; hpEnd: number; energyEnd: number; loops: number; overloads: number; damageDealt: number; damageTaken: number
  endedOn: string
}
const chapters: ChapterRec[] = []
let totalSeconds = 0
let won = false
let failed = false
let failure = ''

for (;;) {
  const ch = run.chapter
  const chapterRooms = run.roomCount
  const chStartHp = run.hp
  let chSeconds = 0
  let chKills = 0
  let chLoops = 0
  let chOverloads = 0
  let chDamageDealt = 0
  let chDamageTaken = 0
  let chCleared = 0
  let endedOn = ''
  for (let index = 0; index < run.roomCount; index++) {
    run.roomIndex = index
    // 18:31 真人反馈口径：进新房间按当前平台成长后满容量补满供能（跨章 advanceChapter 已 hp=maxHp + 补满）。
    refillRoomEnergy(run)
    const room = createRoom(run.seed, run.chapter, index) as WorldRoom
    run.rewardTaken = false
    run.rerollsThisRoom = 0
    const waveTotal = wavesForRoom(index, !!room.isBossRoom, room.enemies?.length ?? 0)
    const sim = new CombatSim({
      room, roomId: room.roomId, mode: 'battle', weaponId: run.forge.gunId, slots: run.slots, curios: run.curios,
      seed: hashSeed(run.seed, 'room', index),
      hpTuning,
      weaponLevel: run.growth[run.forge.gunId].level,
      weaponSlotTier: run.growth[run.forge.gunId].slotTier,
      waveTotal,
      waveModes: routeMode ? pickWaveModes(run.seed, ch, index, room.isBossRoom, waveTotal) : undefined,
      player: {x: room.spawn.x, y: room.spawn.y, hp: run.hp, maxHp: run.maxHp, energy: run.energy, maxEnergy: run.maxEnergy, lastWalkX: room.spawn.x, lastWalkY: room.spawn.y},
    })
    let frames = 0
    let dryFrames = 0
    let death = false
    const maxFrames = 60 * 240
    const path = new FlowField(room)
    while (frames < maxFrames) {
      const input = botInput(sim, frames, path)
      const p = sim.player
      if (p.fireCdMs <= 0 && (p.reloading || p.overheated || p.energy + 1e-9 < sim.castCost())) dryFrames++
      sim.update(FIXED_DT, input)
      sim.drainFx()
      frames++
      if (!sim.player.alive) { death = true; break }
      if (sim.isCleared()) break
    }
    const sec = frames * FIXED_DT / 1000
    if (frames >= maxFrames && !sim.isCleared()) {
      const p = sim.player
      console.warn('timeout', {player:[p.x,p.y],target:pickTarget(sim),next:path.nextPoint(p.x,p.y),wave:sim.wave})
    }
    totalSeconds += sec
    chSeconds += sec
    chKills += sim.counters.kills
    chLoops += sim.counters.loops
    chOverloads += sim.counters.overloads
    chDamageDealt += sim.counters.damageDealt
    chDamageTaken += sim.counters.damageTaken
    log.push(`ch${run.chapter} room ${String(index + 1).padStart(2)} ${room.templateId.padEnd(16)} ${sec.toFixed(1).padStart(6)}s hp=${Math.round(sim.player.hp)}/${sim.player.maxHp} dry=${(dryFrames / 60).toFixed(1)}s kills=${sim.counters.kills} loops=${sim.counters.loops} over=${sim.counters.overloads}${death ? ' DEAD' : ''}`)
    if (death) { failed = true; run.hp = Math.max(0, Math.round(sim.player.hp)); failure = `died ch${run.chapter} room ${index + 1} (${room.templateId})`; endedOn = 'dead'; sim.dispose(); break }
    if (!sim.isCleared()) { failed = true; run.hp = Math.max(0, Math.round(sim.player.hp)); failure = `timeout ch${run.chapter} room ${index + 1} (${room.templateId})`; endedOn = 'timeout'; sim.dispose(); break }
    finishRoom(room)
    chCleared++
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
    if (room.isBossRoom) {
      endedOn = 'boss'
      if (!advanceChapter(run)) won = true
      break
    }
    applyFixedDrops(run)
    if (routeMode) {
      chooseDoor(room)
      autoAssign(run)
      continue
    }
    const wantSwitch = !switched && run.chapter === 1 && (
      (modeName === 'void-laser' && index === 4) ||
      (modeName === 'dawn-core' && index === 2)
    )
    if (wantSwitch) {
      switched = modeName === 'dawn-core'
        ? equipLoadout(run, 'dawn', ['triple', 'pulse', 'hit', 'scatter'])
        : equipLoadout(run, 'void', ['laser'])
    }
    if (!switched) autoAssign(run)
    const opts = rollRewardsForRoom(run)
    if (opts[0] && run.bag.length < BAG_CAPACITY) takeReward(run, opts[0])
    if (!switched) autoAssign(run)
  }
  chapters.push({
    chapter: ch, rooms: chapterRooms, roomsCleared: chCleared, seconds: Math.round(chSeconds * 100) / 100, kills: chKills,
    hpStart: chStartHp, hpEnd: run.hp, energyEnd: run.energy, loops: chLoops, overloads: chOverloads,
    damageDealt: Math.round(chDamageDealt), damageTaken: Math.round(chDamageTaken), endedOn,
  })
  if (won || failed) break
}

for (const l of log) console.log(l)
for (const c of chapters) console.log(`CHAPTER ${c.chapter}: rooms ${c.roomsCleared}/${c.rooms} time ${c.seconds.toFixed(2)}s hp ${c.hpStart}->${c.hpEnd} kills ${c.kills} damage ${c.damageDealt}/${c.damageTaken} loops ${c.loops} overloads ${c.overloads} endedOn=${c.endedOn}`)
console.log(`CAMPAIGN RESULT seed=${seed} mode=${modeName}: ${won ? 'VICTORY' : failed ? 'FAILED ' + failure : 'INCOMPLETE'} total ${totalSeconds.toFixed(1)}s (${(totalSeconds / 60).toFixed(2)} min), rooms ${run.roomsCleared}/42, kills ${run.kills}, hp ${run.hp}, weapon ${currentWeapon(run).name} × ${currentPower(run).name}, overloads ${run.totalOverloads}, loops ${run.totalLoops}`)
console.log('loadout:', run.slots.filter(Boolean).map(c => CHIP_DEFS[c!.id]?.name ?? c!.id).join(' → ') || '（裸枪空槽）')
if (jsonOut) {
  const fs: {writeFileSync: (p: string, d: string, e?: string) => void} = await import('node:' + 'fs')
  fs.writeFileSync(jsonOut, JSON.stringify({
    seed, mode: modeName, won, failed, failure, totalSeconds: Math.round(totalSeconds * 100) / 100, roomsCleared: run.roomsCleared,
    kills: run.kills, hp: run.hp, weapon: currentWeapon(run).name, power: currentPower(run).name,
    overloads: run.totalOverloads, loops: run.totalLoops, chapters, rooms: log,
  }, null, 2), 'utf8')
}
process.exit(won ? 0 : 2)
