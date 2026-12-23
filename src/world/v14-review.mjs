import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {dirname, resolve} from 'node:path'
import fs from 'node:fs'
import path from 'node:path'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const shotsDir = path.join(root, 'shots', 'hajimi')
fs.mkdirSync(shotsDir, {recursive: true})

const watchdog = setTimeout(() => {
  console.error('[TIMEOUT] v14-review exceeded 120s watchdog')
  process.exit(2)
}, 120_000)
watchdog.unref()

// Extensionless TS import hook for Node 22 compiler check section
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\.[a-z]+$/i.test(specifier) &&
      context.parentURL?.startsWith('file:')
    ) {
      const parentDir = dirname(fileURLToPath(context.parentURL))
      const tsCandidate = resolve(parentDir, `${specifier}.ts`)
      if (existsSync(tsCandidate)) return {url: pathToFileURL(tsCandidate).href, shortCircuit: true}
      const idxCandidate = resolve(parentDir, specifier, 'index.ts')
      if (existsSync(idxCandidate)) return {url: pathToFileURL(idxCandidate).href, shortCircuit: true}
    }
    return nextResolve(specifier, context)
  },
})

const {compileLoadout} = await import('../core/chips/index.ts')
const {makeChip} = await import('../content/chips.ts')

const SEED = 20261221
const TILE = 32
const CROP_TOP = 2
const VIEWPORT_W = 960
const VIEWPORT_H = 540
const checks = []
const errors = []
const check = (name, ok, detail = '') => {
  checks.push({name, ok: !!ok, detail})
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ' — ' + detail : ''}`)
}
const shot = async (page, file) => {
  await page.screenshot({path: path.join(shotsDir, file)})
  console.log(`[SHOT] shots/hajimi/${file}`)
}

// ── Part C: Node compileLoadout non-preset & incompatible mod checks ─────
const wallChain = compileLoadout(['pierce', 'pulse', 'wall', 'triple', 'arc'].map(id => makeChip(id)))
assert.equal(wallChain.errors.length, 0)
assert.equal(wallChain.roots.length, 1)
assert.equal(wallChain.links.length, 4)

const dualChain = compileLoadout(['swift', 'heavy', 'pulse', 'hit', 'arc', 'widen', 'missile'].map(id => makeChip(id)))
assert.equal(dualChain.errors.length, 0)
assert.equal(dualChain.roots.length, 2, 'dual non-preset chain must have 2 independent roots')

const badMod = compileLoadout([makeChip('split'), makeChip('arc')])
assert.ok(badMod.errors.some(e => e.slot === 0), 'incompatible split+arc must flag slot 0')
check('非预设组合编译（撞墙链/双链/不兼容修饰报错）', true, `wallLinks=${wallChain.links.length} dualRoots=${dualChain.roots.length} badModErrSlot=${badMod.errors[0].slot}`)

// ── Helpers for real-input play ──────────────────────────────────────────
const readState = (page) =>
  page.evaluate(() => {
    const g = window.__YIXING_GAME__
    const sim = g.trialSim ?? g.sim
    const room = g.room
    const rect = g.canvas?.getBoundingClientRect()
    const grid = room?.grid ?? []
    let floorTiles = 0, wallInterior = 0, pitInterior = 0
    for (let r = 1; r < grid.length - 1; r++) {
      for (let c = 1; c < grid[0].length - 1; c++) {
        if (grid[r][c] === 0) floorTiles++
        else if (grid[r][c] === 1) wallInterior++
        else pitInterior++
      }
    }
    return {
      mode: g.mode,
      paused: g.paused,
      cleared: !!g.clearedHandled,
      roomIndex: g.run?.roomIndex ?? -1,
      templateId: room?.templateId ?? '',
      title: room?.title ?? '',
      props: (room?.props ?? []).map(p => p.kind),
      hazardKinds: (room?.hazards ?? []).map(h => h.kind),
      hasNodes: (room?.targets ?? []).some(t => t.tag === 'node'),
      floorTiles, wallInterior, pitInterior,
      grid,
      rect: rect ? {x: rect.x, y: rect.y, w: rect.width, h: rect.height} : null,
      player: sim ? {x: sim.player.x, y: sim.player.y, hp: sim.player.hp, energy: sim.player.energy} : null,
      enemies: (sim?.enemies ?? []).filter(e => !e.dead).map(e => ({x: e.x, y: e.y, type: e.type})),
      doors: (room?.doorOptions ?? []).map(d => ({kind: d.kind, x: d.x, y: d.y, unlocked: !!d.unlocked})),
      rewardIds: [...document.querySelectorAll('[data-reward-id]')].map(el => el.dataset.rewardId),
      linkCount: document.querySelectorAll('#yxh-link-svg path').length,
      errorSlotCount: document.querySelectorAll('.yxh-chip-slot.error').length,
      errorText: document.querySelector('.yxh-error-list')?.textContent?.trim() ?? '',
      inspectorText: document.querySelector('#yxh-chip-inspector')?.textContent?.trim() ?? '',
      slots: (g.run?.slots ?? []).map(c => c ? {id: c.id, name: c.name} : null),
      bag: (g.run?.bag ?? []).map(c => ({id: c.id, name: c.name})),
      dmgPulse: sim ? (sim.damageLog ?? []).filter(d => d.source === 'pulse').length : 0,
      dmgArc: sim ? (sim.damageLog ?? []).filter(d => d.source === 'arc').length : 0,
      damageLogLen: sim?.damageLog?.length ?? 0,
      bullets: (sim?.enemyBullets ?? []).filter(b => !b.dead).map(b => ({x: b.x, y: b.y, vx: b.vx, vy: b.vy})),
    }
  })

function hasLOS(grid, x1, y1, x2, y2) {
  const d = Math.hypot(x2 - x1, y2 - y1)
  const steps = Math.max(2, Math.ceil(d / 14))
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    const r = Math.floor((y1 + (y2 - y1) * t) / TILE)
    const c = Math.floor((x1 + (x2 - x1) * t) / TILE)
    if (r < 0 || r >= grid.length || c < 0 || c >= grid[0].length || grid[r][c] === 1) return false
  }
  return true
}

function bfsNext(grid, sx, sy, tx, ty) {
  const rows = grid.length, cols = grid[0].length
  const sc = Math.max(0, Math.min(cols - 1, Math.floor(sx / TILE)))
  const sr = Math.max(0, Math.min(rows - 1, Math.floor(sy / TILE)))
  let tc = Math.max(0, Math.min(cols - 1, Math.floor(tx / TILE)))
  let tr = Math.max(0, Math.min(rows - 1, Math.floor(ty / TILE)))
  if (grid[tr][tc] !== 0) {
    for (let rad = 1; rad <= 2; rad++) {
      let found = false
      for (let r = Math.max(0, tr - rad); r <= Math.min(rows - 1, tr + rad) && !found; r++) {
        for (let c = Math.max(0, tc - rad); c <= Math.min(cols - 1, tc + rad); c++) {
          if (grid[r][c] === 0) { tc = c; tr = r; found = true; break }
        }
      }
      if (found) break
    }
  }
  if (sc === tc && sr === tr) return {x: tx, y: ty}
  const seen = new Uint8Array(rows * cols)
  const prev = new Int32Array(rows * cols).fill(-1)
  const q = [sr * cols + sc]; seen[sr * cols + sc] = 1
  const goal = tr * cols + tc
  for (let h = 0; h < q.length; h++) {
    const cur = q[h]
    if (cur === goal) break
    const r = Math.floor(cur / cols), c = cur % cols
    for (const [dc, dr] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nc = c + dc, nr = r + dr
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue
      const ni = nr * cols + nc
      if (!seen[ni] && grid[nr][nc] === 0) { seen[ni] = 1; prev[ni] = cur; q.push(ni) }
    }
  }
  if (!seen[goal]) return null
  let step = goal
  while (prev[step] !== -1 && prev[step] !== sr * cols + sc) step = prev[step]
  return {x: (step % cols) * TILE + 16, y: Math.floor(step / cols) * TILE + 16}
}

async function fightRoom(page, shotName, maxMs = 25000) {
  const t0 = Date.now()
  let shotDone = false
  let losBlockedSamples = 0
  let minX = 9999, maxX = 0, minY = 9999, maxY = 0
  const held = new Set()
  const setDir = async (dx, dy) => {
    const want = new Set()
    if (dx < -0.25) want.add('a')
    if (dx > 0.25) want.add('d')
    if (dy < -0.25) want.add('w')
    if (dy > 0.25) want.add('s')
    for (const k of [...held]) if (!want.has(k)) { await page.keyboard.up(k); held.delete(k) }
    for (const k of want) if (!held.has(k)) { await page.keyboard.down(k); held.add(k) }
  }
  while (Date.now() - t0 < maxMs) {
    const st = await readState(page)
    if (st.cleared) break
    if (st.player) {
      minX = Math.min(minX, st.player.x); maxX = Math.max(maxX, st.player.x)
      minY = Math.min(minY, st.player.y); maxY = Math.max(maxY, st.player.y)
    }
    if (!shotDone && Date.now() - t0 > 950) {
      shotDone = true
      await shot(page, shotName)
    }
    const target = [...st.enemies].sort((a, b) => Math.hypot(a.x - st.player.x, a.y - st.player.y) - Math.hypot(b.x - st.player.x, b.y - st.player.y))[0]
    if (target && st.rect) {
      const los = hasLOS(st.grid, st.player.x, st.player.y, target.x, target.y)
      if (!los) losBlockedSamples++
      const sx = st.rect.x + (target.x / VIEWPORT_W) * st.rect.w
      const sy = st.rect.y + ((target.y - CROP_TOP) / VIEWPORT_H) * st.rect.h
      await page.mouse.move(sx, sy)
      if (los) await page.mouse.down()
      else await page.mouse.up()
      // Strafe / seek LOS while dodging bullets
      let fx = 0, fy = 0
      for (const b of st.bullets) {
        const d = Math.hypot(st.player.x - b.x, st.player.y - b.y)
        if (d < 85) { fx += (st.player.x - b.x) / (d || 1) * 3; fy += (st.player.y - b.y) / (d || 1) * 3 }
      }
      if (!los) {
        const wp = bfsNext(st.grid, st.player.x, st.player.y, target.x, target.y)
        if (wp) { fx += (wp.x - st.player.x) / 32; fy += (wp.y - st.player.y) / 32 }
      } else {
        const sign = Math.floor((Date.now() - t0) / 1100) % 2 === 0 ? 1 : -1
        fx += Math.cos(Math.atan2(target.y - st.player.y, target.x - st.player.x) + Math.PI / 2 * sign) * 0.9
        fy += Math.sin(Math.atan2(target.y - st.player.y, target.x - st.player.x) + Math.PI / 2 * sign) * 0.9
      }
      await setDir(fx, fy)
    }
    await page.waitForTimeout(55)
  }
  await page.mouse.up()
  for (const k of [...held]) await page.keyboard.up(k)
  const end = await readState(page)
  return {
    templateId: end.templateId,
    title: end.title,
    cleared: end.cleared,
    ms: Date.now() - t0,
    floorTiles: end.floorTiles,
    wallInterior: end.wallInterior,
    pitInterior: end.pitInterior,
    uniqueProps: [...new Set(end.props)],
    hazardKinds: [...new Set(end.hazardKinds)],
    hasNodes: end.hasNodes,
    losBlockedSamples,
    moveSpan: `${Math.round(maxX - minX)}x${Math.round(maxY - minY)}px`,
    dmgPulse: end.dmgPulse,
    dmgArc: end.dmgArc,
  }
}

async function enterDoor(page, preferred = 'chip') {
  const held = new Set()
  const setDir = async (dx, dy) => {
    const want = new Set()
    if (dx < -0.25) want.add('a')
    if (dx > 0.25) want.add('d')
    if (dy < -0.25) want.add('w')
    if (dy > 0.25) want.add('s')
    for (const k of [...held]) if (!want.has(k)) { await page.keyboard.up(k); held.delete(k) }
    for (const k of want) if (!held.has(k)) { await page.keyboard.down(k); held.add(k) }
  }
  for (let i = 0; i < 160; i++) {
    const st = await readState(page)
    const door = st.doors.find(d => d.unlocked && d.kind === preferred) ?? st.doors.find(d => d.unlocked)
    if (!door) break
    if (Math.hypot(door.x - st.player.x, door.y - st.player.y) < 38) {
      for (const k of [...held]) await page.keyboard.up(k)
      await page.keyboard.press('e')
      await page.waitForTimeout(280)
      return door
    }
    const wp = bfsNext(st.grid, st.player.x, st.player.y, door.x, door.y)
    if (wp) await setDir(wp.x - st.player.x, wp.y - st.player.y)
    await page.waitForTimeout(55)
  }
  for (const k of [...held]) await page.keyboard.up(k)
  return null
}

let srv = null, browser = null
try {
  srv = await createServer({root, server: {host: '127.0.0.1', port: 0, hmr: false, watch: null}, logLevel: 'error'})
  await srv.listen()
  const url = `http://127.0.0.1:${srv.httpServer.address().port}/?seed=${SEED}`
  browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
    args: ['--mute-audio', '--disable-gpu-sandbox'],
  })
  const page = await browser.newPage({viewport: {width: 1280, height: 720}})
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()) })
  page.on('pageerror', e => errors.push('pageerror: ' + (e.stack || e.message)))

  await page.goto(url, {waitUntil: 'load'})
  await page.locator('#yxh-start-btn').click()
  await page.waitForTimeout(350)

  // Room 1: double_island
  const r1 = await fightRoom(page, 'v14-room1-double-island.png')
  check('R1 双岛战斗房正常清房', r1.cleared && r1.templateId === 'double_island', JSON.stringify({ms: r1.ms, moveSpan: r1.moveSpan, wall: r1.wallInterior, pit: r1.pitInterior, hasNodes: r1.hasNodes}))
  await enterDoor(page, 'chip')
  if ((await page.locator('[data-reward-id]').count()) > 0) {
    await page.keyboard.press('1')
    await page.waitForTimeout(320)
  }

  // Room 2: Free non-preset assembly test before fighting octagon_plaza
  const preSt = await readState(page)
  const preChips = preSt.slots.filter(Boolean).length + preSt.bag.length
  await page.keyboard.press('Tab')
  await page.waitForTimeout(240)
  const clearAll = async () => {
    for (let s = 0; s < 8; s++) {
      const f = await page.locator(`[data-slot="${s}"]`).evaluate(el => el.classList.contains('filled'))
      if (f) { await page.locator(`[data-slot="${s}"]`).click({button: 'right'}); await page.waitForTimeout(55) }
    }
  }
  const equipBag = async (pred, slotIdx) => {
    const idx = await page.evaluate((p) => {
      const els = [...document.querySelectorAll('[data-bag]')]
      const h = els.find(el => p === 'borrow' ? el.classList.contains('borrow') : !el.classList.contains('borrow') && (el.querySelector('.yxh-chip-name')?.textContent || '').includes(p))
      return h ? Number(h.dataset.bag) : -1
    }, pred)
    if (idx < 0) return false
    await page.locator(`[data-bag="${idx}"]`).click(); await page.waitForTimeout(60)
    await page.locator(`[data-slot="${slotIdx}"]`).click(); await page.waitForTimeout(80)
    return true
  }

  // 1) Intentional error check: trigger in slot 0
  await clearAll()
  await equipBag('命中触发', 0)
  await page.waitForTimeout(150)
  const errSt = await readState(page)
  check('非法布局精确高亮报错槽位', errSt.errorSlotCount === 1 && errSt.errorText.includes('槽 1'), errSt.errorText)

  // 2) Non-preset stacked double-modifier + trigger chain: [pierce, borrowed triple, pulse, hit, arc]
  await clearAll()
  await page.locator('#yxh-asm-borrow').click(); await page.waitForTimeout(100)
  await equipBag('穿透', 0)
  await equipBag('borrow', 1)
  await equipBag('脉冲弹', 2)
  await equipBag('命中触发', 3)
  await equipBag('电弧', 4)
  // Hover away from slots so all 4 SVG links render at full 0.95 opacity!
  await page.mouse.move(100, 80)
  await page.waitForTimeout(220)
  const asmSt = await readState(page)
  await shot(page, 'v14-free-assembly.png')
  check('非预设双修饰触发链连线完整无错', asmSt.linkCount === 4 && asmSt.errorSlotCount === 0, `links=${asmSt.linkCount} inspector="${asmSt.inspectorText.slice(0, 38)}"`)

  // 3) Trial fire this non-preset combo
  await page.locator('#yxh-asm-trial').click(); await page.waitForTimeout(250)
  const tr0 = await readState(page)
  await page.mouse.move(tr0.rect.x + 600 / VIEWPORT_W * tr0.rect.w, tr0.rect.y + 270 / VIEWPORT_H * tr0.rect.h)
  await page.mouse.down(); await page.waitForTimeout(220); await page.mouse.up()
  await page.waitForTimeout(1050)
  const tr1 = await readState(page)
  await shot(page, 'v14-free-trial.png')
  check('非预设组合试射实弹命中并触发电弧', tr1.dmgPulse > 0 && tr1.dmgArc > 0, `pulse=${tr1.dmgPulse} arc=${tr1.dmgArc}`)

  // 4) Return via Tab, test swap + Undo restores layout, then commit and verify conservation
  await page.keyboard.press('Tab'); await page.waitForTimeout(200)
  const beforeUndo = await page.evaluate(() => [...document.querySelectorAll('[data-slot]')].slice(0,5).map(e => e.querySelector('.yxh-chip-name')?.textContent?.trim()).join('→'))
  await page.locator('[data-slot="0"]').click(); await page.waitForTimeout(60)
  await page.locator('[data-slot="2"]').click(); await page.waitForTimeout(100)
  await page.locator('#yxh-asm-undo').click(); await page.waitForTimeout(120)
  const afterUndo = await page.evaluate(() => [...document.querySelectorAll('[data-slot]')].slice(0,5).map(e => e.querySelector('.yxh-chip-name')?.textContent?.trim()).join('→'))
  check('换位后撤销精准复原', beforeUndo === afterUndo, `${beforeUndo} == ${afterUndo}`)

  await page.locator('#yxh-asm-commit').click(); await page.waitForTimeout(220)
  const committed = await readState(page)
  const afterChips = committed.slots.filter(Boolean).length + committed.bag.length
  const hasBorrowed = [...committed.slots.filter(Boolean), ...committed.bag].some(c => c.id === '__borrowed_triple__')
  check('提交后归还借用芯片且总数守恒', !hasBorrowed && afterChips === preChips, `chips ${preChips}->${afterChips} slots=${committed.slots.filter(Boolean).map(c=>c.name).join('→')}`)

  // Room 2: octagon_plaza fighting with the committed non-preset combo!
  const r2 = await fightRoom(page, 'v14-room2-octagon-plaza.png')
  check('R2 八角中庭实战清房（携带非预设组合）', r2.cleared && r2.templateId === 'octagon_plaza' && r2.dmgPulse > 0 && r2.dmgArc > 0, JSON.stringify({ms: r2.ms, moveSpan: r2.moveSpan, wall: r2.wallInterior, pit: r2.pitInterior, dmgPulse: r2.dmgPulse, dmgArc: r2.dmgArc}))
  await enterDoor(page, 'fragment')

  // Room 3: cross_bridges (laser + narrow arms)
  const r3 = await fightRoom(page, 'v14-room3-cross-bridges.png')
  check('R3 十字星桥战斗房正常清房', r3.cleared && r3.templateId === 'cross_bridges', JSON.stringify({ms: r3.ms, moveSpan: r3.moveSpan, wall: r3.wallInterior, pit: r3.pitInterior, hazards: r3.hazardKinds}))

  console.log('\n=== V1.4 THREE-ROOM COMPARISON ===')
  console.log(JSON.stringify({rooms: [r1, r2, r3], consoleErrors: errors, checksPassed: checks.filter(c=>c.ok).length, checksTotal: checks.length}, null, 2))
  if (errors.length > 0 || checks.some(c => !c.ok)) process.exitCode = 1
} finally {
  if (browser) await browser.close().catch(() => {})
  if (srv) await srv.close().catch(() => {})
}
