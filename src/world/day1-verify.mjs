import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {dirname, resolve} from 'node:path'

// Built-in watchdog so verification can never hang indefinitely.
const watchdog = setTimeout(() => {
  console.error('day1-verify TIMEOUT after 15s')
  process.exit(1)
}, 15000)
watchdog.unref()

// Allow Node 22 type-stripping to resolve extensionless relative TS imports.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\.[a-z]+$/i.test(specifier) &&
      context.parentURL?.startsWith('file:')
    ) {
      const parentDir = dirname(fileURLToPath(context.parentURL))
      const tsCandidate = resolve(parentDir, `${specifier}.ts`)
      if (existsSync(tsCandidate)) {
        return {url: pathToFileURL(tsCandidate).href, shortCircuit: true}
      }
      const indexCandidate = resolve(parentDir, specifier, 'index.ts')
      if (existsSync(indexCandidate)) {
        return {url: pathToFileURL(indexCandidate).href, shortCircuit: true}
      }
    }
    return nextResolve(specifier, context)
  },
})

const {createRoom, finishRoom} = await import('./index.ts')
const {compileLoadout} = await import('../core/chips/index.ts')
const {makeChip} = await import('../content/chips.ts')
const {CombatSim} = await import('../engine/sim.ts')
const {fx} = await import('../fx/index.ts')
const {audio} = await import('../audio/index.ts')
const ui = await import('../ui/index.ts')

const IDLE = {moveX: 0, moveY: 0, aimAngle: 0, fireHeld: false, dash: false}
const stepSim = (sim, frames, input = {}) => {
  const inp = {...IDLE, ...input}
  for (let i = 0; i < frames; i++) sim.update(1000 / 60, inp)
}
const slotsOf = (...ids) => [
  ...ids.map(id => (id ? makeChip(id) : null)),
  ...new Array(Math.max(0, 4 - ids.length)).fill(null),
]

// ── 1. 双岛过桥 + 冲刺越坑 ────────────────────────────────────────────────
const r0 = createRoom(42, 1, 0)
assert.equal(r0.templateId, 'double_island', 'chapter 1 index 0 should be double_island')
assert.equal(r0.isDoubleIsland, true)
assert.equal(r0.grid.length, 17)
assert.equal(r0.grid[0].length, 30)
assert.equal(r0.grid[8][14], 2, 'chasm col 14 row 8 must be pit')
assert.equal(r0.grid[8][15], 2, 'chasm col 15 row 8 must be pit')
assert.equal(r0.grid[5][14], 0, 'north bridge must be floor')
assert.equal(r0.grid[11][14], 0, 'south bridge must be floor')
assert.ok(r0.enemies.some(e => e.type === 'crawler'), 'double_island should include crawler')
assert.ok(r0.enemies.some(e => e.type === 'spitter'), 'double_island should include spitter')
assert.ok(r0.targets.some(t => t.tag === 'node'), 'double_island should include tag=node targets')

const simBridge = new CombatSim({
  room: r0, roomId: 101, mode: 'battle', weaponId: 'spark', slots: [], curios: [], seed: 42,
})
const crawler = simBridge.enemies.find(e => e.type === 'crawler')
assert.ok(crawler, 'CombatSim must spawn crawler')
assert.ok(crawler.x >= 16 * 32, 'crawler starts on right island')
// Keep spitter passive so only crawler bridge navigation is measured
for (const e of simBridge.enemies) {
  if (e !== crawler) {
    e.def = {...e.def, speed: 0, fireIntervalMs: 999999}
    e.fireCdMs = 999999
  }
}
let crossedToLeft = false
let usedBridge = false
for (let i = 0; i < 900; i++) {
  simBridge.update(1000 / 60, IDLE)
  assert.equal(r0.canWalk(crawler.x, crawler.y), true, `crawler stepped off floor at (${crawler.x.toFixed(1)}, ${crawler.y.toFixed(1)})`)
  if (crawler.x >= 14 * 32 && crawler.x <= 16 * 32) usedBridge = true
  if (crawler.x < 14 * 32) crossedToLeft = true
  if (simBridge.player.hp < 100) break
}
assert.equal(usedBridge, true, 'crawler must traverse bridge tiles')
assert.equal(crossedToLeft, true, 'crawler must cross chasm onto left island')
simBridge.dispose()

// Dash across the 2-tile chasm (cols 14..15)
const simDash = new CombatSim({
  room: r0, roomId: 102, mode: 'battle', weaponId: 'spark', slots: [], curios: [], seed: 42,
  player: {x: 13 * 32 + 20, y: 8 * 32 + 16, lastWalkX: 13 * 32 + 20, lastWalkY: 8 * 32 + 16},
})
for (const e of simDash.enemies) {
  e.def = {...e.def, speed: 0, fireIntervalMs: 999999}
  e.fireCdMs = 999999
}
stepSim(simDash, 1, {moveX: 1, dash: true})
stepSim(simDash, 20, {moveX: 1})
assert.ok(simDash.player.x >= 16 * 32, `dash should land on right island, got x=${simDash.player.x}`)
assert.equal(r0.canWalk(simDash.player.x, simDash.player.y), true, 'dash landing must be walkable')
simDash.dispose()
console.log('[PASS] 1. 双岛过桥 + 冲刺越坑:', {crawlerEndX: Number(crawler.x.toFixed(1)), dashLandX: Number(simDash.player.x.toFixed(1))})

// ── 2. 跨坑射击 ──────────────────────────────────────────────────────────
const pitX = 14 * 32 + 16
const pitY = 8 * 32 + 16
assert.equal(r0.canWalk(pitX, pitY), false)
assert.equal(r0.canFly(pitX, pitY), true)
assert.equal(r0.canShoot(pitX, pitY), true)
assert.equal(r0.canWalk(16, 16), false)
assert.equal(r0.canFly(16, 16), false)
assert.equal(r0.canShoot(16, 16), false)
assert.equal(r0.canWalk(6 * 32 + 16, 8 * 32 + 16), true)
assert.equal(r0.canFly(6 * 32 + 16, 8 * 32 + 16), true)
assert.equal(r0.canShoot(6 * 32 + 16, 8 * 32 + 16), true)

const simShoot = new CombatSim({
  room: r0, roomId: 103, mode: 'battle', weaponId: 'spark', slots: slotsOf('pulse'), curios: [], seed: 42,
})
for (const e of simShoot.enemies) {
  e.def = {...e.def, speed: 0, fireIntervalMs: 999999}
  e.fireCdMs = 999999
}
const nodeA = simShoot.targets.find(t => t.tag === 'node')
assert.ok(nodeA, 'nodeA must exist on right island')
const aimToNode = Math.atan2(nodeA.y - simShoot.player.y, nodeA.x - simShoot.player.x)
const nodeHp0 = nodeA.hp
stepSim(simShoot, 120, {aimAngle: aimToNode, fireHeld: true})
assert.ok(nodeA.hp < nodeHp0, `cross-chasm shot must damage node, hp ${nodeHp0} -> ${nodeA.hp}`)
simShoot.dispose()
console.log('[PASS] 2. 跨坑射击:', {nodeId: nodeA.id, hpBefore: nodeHp0, hpAfter: nodeA.hp})

// ── 3. 两组换序 (compileLoadout + CombatSim 试射模式) ────────────────────
const runSwapCase = (ids) => {
  const slots = slotsOf(...ids)
  const graph = compileLoadout(slots)
  assert.deepEqual(graph.errors, [], `unexpected compile errors for ${ids.join(',')}`)
  const sim = new CombatSim({
    room: createRoom(42, 1, 0), roomId: 104, mode: 'trial', practice: true,
    weaponId: 'spark', slots, curios: [], seed: 42,
    player: {x: 180, y: 272, lastWalkX: 180, lastWalkY: 272},
  })
  sim.enemies.length = 0
  sim.targets.length = 0
  sim.targets.push({id: 't1', tag: 'dummy', x: 320, y: 272, hp: 9999, maxHp: 9999, radius: 30, hitFlashMs: 0, dead: false, kind: 'dummy', respawnMs: 0})
  stepSim(sim, 1, {aimAngle: 0, fireHeld: true})
  const initialPulses = sim.projectiles.filter(p => p.kind === 'pulse').length
  stepSim(sim, 30, {aimAngle: 0, fireHeld: false})
  const scatter = sim.spawnLog.filter(s => s.kind === 'scatter' && s.origin === 'trigger').length
  const hits = sim.damageLog.filter(d => d.source === 'scatter').length
  assert.equal(sim.counters.casts, 1)
  assert.ok(hits > 0, 'scatter must damage the dummy')
  sim.dispose()
  return {graph, result: {pulses: initialPulses, scatter, cost: graph.castCost}}
}

const a = runSwapCase(['triple', 'pulse', 'hit', 'scatter'])
const b = runSwapCase(['pulse', 'hit', 'triple', 'scatter'])
for (const [graph, links] of [
  [a.graph, ['0:1:mod','0:3:mod','1:2:trigger','2:3:payload']],
  [b.graph, ['0:1:trigger','1:3:payload','2:3:mod']],
]) {
  assert.deepEqual(graph.links.map(l => [l.from,l.to,l.kind].join(':')).sort(), links)
}
assert.deepEqual(a.result, {pulses: 3, scatter: 45, cost: 24})
assert.deepEqual(b.result, {pulses: 1, scatter: 15, cost: 20})
console.log('[PASS] 3. 两组换序', a.result, b.result)

// ── 4. 节点破盾 + 房间幂等结算 + 首章轮廓去重 ────────────────────────────
const bossRoom = createRoom(42, 1, 11)
assert.equal(bossRoom.isBossRoom, true)
assert.ok(bossRoom.enemies.some(e => e.type === 'warden'), 'boss room ch1 must spawn warden')
const bossNodes = bossRoom.targets.filter(t => t.tag === 'node')
assert.equal(bossNodes.length, 4, 'boss room ch1 must have 4 tag=node targets')

const simBoss = new CombatSim({
  room: bossRoom, roomId: 112, mode: 'battle', weaponId: 'spark', slots: slotsOf('pulse'), curios: [], seed: 42,
})
const bosses = simBoss.enemies.filter(e => e.isBoss)
assert.equal(bosses.length, 1, `expected exactly 1 boss, got ${bosses.length}`)
const boss = bosses[0]
assert.equal(simBoss.shieldActive, true, 'warden shield must be active while nodes live')
const hpBefore = boss.hp
simBoss.applyDamageToEnemy(boss, 50, 'pulse', {x: boss.x, y: boss.y})
assert.equal(boss.hp, hpBefore, 'shielded boss must block damage')
assert.equal(simBoss.damageLog.at(-1)?.blocked, true)

for (const n of simBoss.targets.filter(t => t.tag === 'node')) {
  simBoss.applyDamageToTarget(n, 200, 'pulse', {x: n.x, y: n.y})
}
stepSim(simBoss, 1)
assert.equal(simBoss.shieldActive, false, 'shield must drop after all nodes destroyed')
assert.ok(simBoss.fxEvents.some(f => f.kind === 'shieldBreak'), 'shieldBreak fx must emit')
simBoss.applyDamageToEnemy(boss, 50, 'pulse', {x: boss.x, y: boss.y})
assert.equal(boss.hp, hpBefore - 50, 'unshielded boss must take damage')
simBoss.dispose()

const doors1 = finishRoom(bossRoom)
const doors2 = finishRoom(bossRoom)
assert.equal(bossRoom.isCleared, true)
assert.ok(doors1.length > 0 && doors1.every(d => d.unlocked === true))
assert.equal(doors1, doors2, 'finishRoom must be idempotent')

let prevTpl = ''
for (let i = 0; i < 12; i++) {
  const rm = createRoom(42, 1, i)
  if (i > 0) assert.notEqual(rm.templateId, prevTpl, `room ${i} duplicated template ${prevTpl}`)
  prevTpl = rm.templateId
}
console.log('[PASS] 4. 节点破盾 + 幂等结算 + 12房轮廓去重')

// ── 5. FX / Audio / UI 无头导入与基本调用 ───────────────────────────────
fx.emitShieldBreak(480, 270, 50)
fx.update(16)
assert.ok(fx.particleCount > 0)
fx.clear()
assert.equal(fx.particleCount, 0)
audio.playShieldBreak()
assert.equal(typeof audio.isMuted(), 'boolean')
assert.equal(typeof ui.openAssembly, 'function')
console.log('[PASS] 5. FX / Audio / UI 无头检查')
console.log('DAY1 CROSS-VALIDATION PASSED')

