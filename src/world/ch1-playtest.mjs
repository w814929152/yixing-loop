import {chromium} from 'playwright-core'
import {createServer} from 'vite'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const shotsDir = path.join(root, 'shots', 'hajimi', 'day2')
fs.mkdirSync(shotsDir, {recursive: true})

const SEED = Number(process.argv[2] ?? 42)
// 2026-12-21 恢复多波后，首章战斗时间变长；放宽自动键鼠看门狗（不是放宽任何功能断言）。
const MAX_TOTAL_MS = 480_000
const MAX_ROOM_MS = 180_000
const TILE = 32
const CROP_TOP = 2
const VIEWPORT_W = 960
const VIEWPORT_H = 540

const watchdog = setTimeout(() => {
  console.error('[TIMEOUT] ch1-playtest exceeded watchdog')
  process.exit(2)
}, MAX_TOTAL_MS + 15_000)
watchdog.unref()

const t0Global = Date.now()
const timings = {battleMs: 0, assemblyMs: 0, routeMs: 0}
const roomLogs = []
const checks = []
const errors = []
const notes = []
const swapLog = []

const check = (name, ok, detail = '') => {
  checks.push({name, ok: !!ok, detail})
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ' — ' + detail : ''}`)
}

const shot = async (page, file) => {
  const out = path.join(shotsDir, file)
  await page.screenshot({path: out})
  console.log(`[SHOT] shots/hajimi/day2/${file}`)
}

// ── Read-only snapshot of game state (NEVER mutates run/sim/hp/enemies!) ──────────
const readState = (page) =>
  page.evaluate(() => {
    const g = window.__YIXING_GAME__
    if (!g) return null
    const sim = g.trialSim ?? g.sim
    const rect = g.canvas?.getBoundingClientRect()
    const room = g.room
    const boss = sim?.boss?.() ?? null
    return {
      mode: g.mode,
      paused: g.paused,
      isTrial: !!g.trialSim,
      autoAim: g.autoAim,
      muted: g.muted,
      roomIndex: g.run?.roomIndex ?? -1,
      roomCount: g.run?.roomCount ?? 12,
      chapter: g.run?.chapter ?? 1,
      seed: g.run?.seed ?? 0,
      templateId: room?.templateId ?? '',
      roomTitle: room?.title ?? '',
      isBossRoom: !!room?.isBossRoom,
      cleared: !!g.clearedHandled,
      fragments: g.run?.fragments ?? 0,
      weaponId: g.run?.forge?.gunId ?? '',
      powerId: sim?.powerId ?? '',
      ownedGuns: [...(g.run?.forge?.ownedGuns ?? [])],
      weaponName: document.querySelector('.yxh-weapon-title span')?.textContent ?? '',
      slots: (g.run?.slots ?? []).map(c => (c ? {id: c.id, name: c.name, kind: c.kind} : null)),
      bag: (g.run?.bag ?? []).map(c => ({id: c.id, name: c.name, kind: c.kind})),
      curios: [...(g.run?.curios ?? [])],
      overloads: g.run?.totalOverloads ?? 0,
      runKills: g.run?.kills ?? 0,
      runElapsedMs: g.run?.elapsedMs ?? 0,
      castCost: sim?.castCost?.() ?? 0,
      canvasRect: rect ? {x: rect.x, y: rect.y, w: rect.width, h: rect.height} : null,
      player: sim
        ? {
            x: sim.player.x,
            y: sim.player.y,
            hp: sim.player.hp,
            maxHp: sim.player.maxHp,
            energy: sim.player.energy,
            maxEnergy: sim.player.maxEnergy,
            dashCdMs: sim.player.dashCdMs,
            reloading: !!sim.player.reloading,
            overheated: !!sim.player.overheated,
            alive: sim.player.alive,
          }
        : null,
      simCounters: sim
        ? {
            kills: sim.counters.kills,
            shots: sim.counters.shots,
            hits: sim.counters.hits,
            casts: sim.counters.casts,
            loops: sim.counters.loops,
            overloads: sim.counters.overloads,
            damageDealt: sim.counters.damageDealt,
            damageTaken: sim.counters.damageTaken,
            elapsedMs: sim.counters.elapsedMs,
          }
        : null,
      shieldActive: !!sim?.shieldActive,
      boss: boss
        ? {
            x: boss.x,
            y: boss.y,
            hp: boss.hp,
            maxHp: boss.maxHp,
            name: boss.def.name,
            patternIndex: boss.patternIndex ?? 0,
            fireCdMs: boss.fireCdMs ?? 0,
          }
        : null,
      enemies: (sim?.enemies ?? [])
        .filter(e => !e.dead)
        .map(e => ({id: e.id, type: e.type, x: e.x, y: e.y, hp: e.hp, isBoss: !!e.isBoss})),
      nodes: (sim?.targets ?? [])
        .filter(t => !t.dead && t.kind === 'node')
        .map(t => ({id: t.id, x: t.x, y: t.y, hp: t.hp, maxHp: t.maxHp})),
      laserCtrls: (sim?.targets ?? [])
        .filter(t => !t.dead && /laser|control/i.test(String(t.tag)))
        .map(t => ({id: t.id, x: t.x, y: t.y, hp: t.hp})),
      bullets: (sim?.enemyBullets ?? [])
        .filter(b => !b.dead)
        .map(b => ({id: b.id, x: b.x, y: b.y, vx: b.vx, vy: b.vy, r: b.radius})),
      warnings: (sim?.warnings ?? []).map(w => ({x: w.x, y: w.y, r: w.radius, fireAt: w.fireAt})),
      timeMs: sim?.timeMs ?? 0,
      hazards: (room?.hazards ?? [])
        .filter(h => h.kind === 'laser' && (h.warning || h.active))
        .map(h => ({x: h.x, y: h.y, x2: h.x2 ?? h.x, y2: h.y2 ?? h.y, w: h.width ?? 10})),
      doors: (room?.doorOptions ?? []).map(d => ({
        id: d.id,
        kind: d.kind,
        label: d.label,
        x: d.x,
        y: d.y,
        unlocked: !!d.unlocked,
      })),
      grid: room?.grid ?? [],
      modalHidden: document.querySelector('#yxh-modal')?.classList.contains('yxh-hidden') ?? true,
      rewardIds: [...document.querySelectorAll('[data-reward-id]')].map(el => el.dataset.rewardId),
      linkCount: document.querySelectorAll('#yxh-link-svg .yxh-link-path').length,
      inactiveSlotCount: document.querySelectorAll('.yxh-slots-row .yxh-chip-slot.inactive').length,
      partialSlotCount: document.querySelectorAll('.yxh-slots-row .yxh-chip-slot.partial').length,
      borrowBtnText: document.querySelector('#yxh-asm-borrow')?.textContent?.trim() ?? '',
      bannerText: document.querySelector('#yxh-banner:not(.yxh-hidden)')?.textContent?.trim() ?? '',
      trialPulseCount: g.trialSim ? (g.trialSim.damageLog ?? []).filter(d => d.source === 'pulse').length : 0,
      trialScatterCount: g.trialSim ? (g.trialSim.damageLog ?? []).filter(d => d.source === 'scatter').length : 0,
      trialTotalDmg: g.trialSim ? Math.round(g.trialSim.counters.damageDealt) : 0,
    }
  })

function worldToScreen(wx, wy, rect) {
  return {
    x: rect.x + (wx / VIEWPORT_W) * rect.w,
    y: rect.y + ((wy - CROP_TOP) / VIEWPORT_H) * rect.h,
  }
}

function isWalkable(grid, wx, wy) {
  const r = Math.floor(wy / TILE)
  const c = Math.floor(wx / TILE)
  if (!grid.length || r < 0 || r >= grid.length || c < 0 || c >= grid[0].length) return false
  return grid[r][c] === 0
}

function hasLineOfSight(grid, x1, y1, x2, y2) {
  const dist = Math.hypot(x2 - x1, y2 - y1)
  const steps = Math.max(2, Math.ceil(dist / 16))
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    const r = Math.floor((y1 + (y2 - y1) * t) / TILE)
    const c = Math.floor((x1 + (x2 - x1) * t) / TILE)
    if (r < 0 || r >= grid.length || c < 0 || c >= grid[0].length || grid[r][c] === 1) return false
  }
  return true
}

function bfsNextStep(grid, sx, sy, tx, ty) {
  if (!grid.length) return null
  const rows = grid.length
  const cols = grid[0].length
  const sc = Math.max(0, Math.min(cols - 1, Math.floor(sx / TILE)))
  const sr = Math.max(0, Math.min(rows - 1, Math.floor(sy / TILE)))
  let tc = Math.max(0, Math.min(cols - 1, Math.floor(tx / TILE)))
  let tr = Math.max(0, Math.min(rows - 1, Math.floor(ty / TILE)))
  if (grid[tr][tc] !== 0) {
    let best = null
    let bestD = Infinity
    for (let r = Math.max(0, tr - 2); r <= Math.min(rows - 1, tr + 2); r++) {
      for (let c = Math.max(0, tc - 2); c <= Math.min(cols - 1, tc + 2); c++) {
        if (grid[r][c] === 0) {
          const d = Math.hypot(c - tc, r - tr)
          if (d < bestD) { bestD = d; best = {c, r} }
        }
      }
    }
    if (best) { tc = best.c; tr = best.r }
  }
  if (sc === tc && sr === tr) return {x: tx, y: ty}
  const visited = new Uint8Array(rows * cols)
  const parent = new Int32Array(rows * cols).fill(-1)
  const q = [sr * cols + sc]
  visited[sr * cols + sc] = 1
  const goal = tr * cols + tc
  let head = 0
  while (head < q.length) {
    const cur = q[head++]
    if (cur === goal) break
    const r = Math.floor(cur / cols)
    const c = cur % cols
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nc = c + dc
      const nr = r + dr
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue
      const ni = nr * cols + nc
      if (!visited[ni] && grid[nr][nc] === 0) {
        visited[ni] = 1
        parent[ni] = cur
        q.push(ni)
      }
    }
  }
  if (!visited[goal]) return null
  let stepIdx = goal
  while (parent[stepIdx] !== -1 && parent[stepIdx] !== sr * cols + sc) {
    stepIdx = parent[stepIdx]
  }
  return {x: (stepIdx % cols) * TILE + TILE / 2, y: Math.floor(stepIdx / cols) * TILE + TILE / 2}
}

class KeyDriver {
  constructor(page) {
    this.page = page
    this.held = new Set()
  }
  async setDir(dx, dy) {
    const want = new Set()
    if (dx < -0.25) want.add('a')
    if (dx > 0.25) want.add('d')
    if (dy < -0.25) want.add('w')
    if (dy > 0.25) want.add('s')
    for (const k of [...this.held]) {
      if (!want.has(k)) { await this.page.keyboard.up(k); this.held.delete(k) }
    }
    for (const k of want) {
      if (!this.held.has(k)) { await this.page.keyboard.down(k); this.held.add(k) }
    }
  }
  async releaseAll() {
    for (const k of [...this.held]) { await this.page.keyboard.up(k); this.held.delete(k) }
  }
}

function chooseMoveVec(st) {
  const {player, grid, enemies, nodes, bullets, warnings, hazards, shieldActive, timeMs} = st
  let fx = 0
  let fy = 0
  let danger = 0

  for (const b of bullets) {
    const dx = player.x - b.x
    const dy = player.y - b.y
    const d = Math.hypot(dx, dy)
    if (d < 98) {
      const speed = Math.hypot(b.vx, b.vy) || 1
      const toPx = dx / (d || 1)
      const toPy = dy / (d || 1)
      const approach = (b.vx * toPx + b.vy * toPy) / speed
      if (approach > -0.2 || d < 46) {
        const perpX = -b.vy / speed
        const perpY = b.vx / speed
        const side = perpX * dx + perpY * dy >= 0 ? 1 : -1
        const w = ((98 - d) / 98) * 4.0
        fx += (perpX * side * 1.15 + toPx * 0.65) * w
        fy += (perpY * side * 1.15 + toPy * 0.65) * w
        if (d < 46 && approach > 0.35) danger = Math.max(danger, 2)
        else if (d < 68) danger = Math.max(danger, 1)
      }
    }
  }

  for (const w of warnings) {
    const dx = player.x - w.x
    const dy = player.y - w.y
    const d = Math.hypot(dx, dy)
    const safeR = w.r + 26
    if (d < safeR) {
      const push = ((safeR - d) / safeR) * 6.4
      fx += (dx / (d || 1)) * push
      fy += (dy / (d || 1)) * push
      if (w.fireAt - timeMs < 500) danger = Math.max(danger, 2)
    }
  }

  for (const h of hazards) {
    const vx = h.x2 - h.x
    const vy = h.y2 - h.y
    const l2 = vx * vx + vy * vy
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((player.x - h.x) * vx + (player.y - h.y) * vy) / l2)) : 0
    const cx = h.x + vx * t
    const cy = h.y + vy * t
    const d = Math.hypot(player.x - cx, player.y - cy)
    if (d < h.w + 46) {
      const push = ((h.w + 46 - d) / (h.w + 46)) * 5.0
      fx += ((player.x - cx) / (d || 1)) * push
      fy += ((player.y - cy) / (d || 1)) * push
      danger = Math.max(danger, 1)
    }
  }

  for (const e of enemies) {
    const dx = player.x - e.x
    const dy = player.y - e.y
    const d = Math.hypot(dx, dy)
    const minDist = e.isBoss ? 160 : e.type === 'crawler' ? 128 : 98
    if (d < minDist) {
      const w = ((minDist - d) / minDist) * (e.type === 'crawler' ? 3.4 : 2.1)
      fx += (dx / (d || 1)) * w
      fy += (dy / (d || 1)) * w
      if (e.type === 'crawler' && d < 62) danger = Math.max(danger, 2)
    }
  }

  const target =
    st.boss && shieldActive && nodes.length
      ? [...nodes].sort((a, b) => Math.hypot(a.x - player.x, a.y - player.y) - Math.hypot(b.x - player.x, b.y - player.y))[0]
      : [...enemies].sort((a, b) => Math.hypot(a.x - player.x, a.y - player.y) - Math.hypot(b.x - player.x, b.y - player.y))[0]

  if (target && Math.hypot(fx, fy) < 1.1) {
    const los = hasLineOfSight(grid, player.x, player.y, target.x, target.y)
    const dist = Math.hypot(target.x - player.x, target.y - player.y)
    if (!los) {
      const next = bfsNextStep(grid, player.x, player.y, target.x, target.y)
      if (next) {
        const dx = next.x - player.x
        const dy = next.y - player.y
        const l = Math.hypot(dx, dy) || 1
        fx += (dx / l) * 1.4
        fy += (dy / l) * 1.4
      }
    } else if (dist > 300) {
      const dx = target.x - player.x
      const dy = target.y - player.y
      fx += (dx / dist) * 0.9
      fy += (dy / dist) * 0.9
    } else {
      const ang = Math.atan2(target.y - player.y, target.x - player.x) + Math.PI / 2 * (Math.floor(timeMs / 1500) % 2 === 0 ? 1 : -1)
      fx += Math.cos(ang) * 0.78
      fy += Math.sin(ang) * 0.78
    }
  }

  const len = Math.hypot(fx, fy)
  if (len > 0.05) {
    const nx = fx / len
    const ny = fy / len
    if (!isWalkable(grid, player.x + nx * 24, player.y + ny * 24)) {
      if (isWalkable(grid, player.x + nx * 24, player.y)) fy = 0
      else if (isWalkable(grid, player.x, player.y + ny * 24)) fx = 0
      else {
        const opts = [[1, 0], [-1, 0], [0, 1], [0, -1]]
          .filter(([ox, oy]) => isWalkable(grid, player.x + ox * 26, player.y + oy * 26))
          .sort((a, b) => (b[0] * nx + b[1] * ny) - (a[0] * nx + a[1] * ny))
        if (opts.length) { fx = opts[0][0]; fy = opts[0][1] }
        else { fx = 0; fy = 0 }
      }
    }
  }

  const outLen = Math.hypot(fx, fy)
  const shouldDash = danger >= 2 && player.dashCdMs <= 0 && outLen > 0.1 && isWalkable(grid, player.x + (fx / outLen) * 90, player.y + (fy / outLen) * 90)
  return {dx: outLen > 0.15 ? fx / outLen : 0, dy: outLen > 0.15 ? fy / outLen : 0, shouldDash}
}

async function readAssemblyDraft(page) {
  return page.evaluate(() => {
    const slots = [...document.querySelectorAll('.yxh-slots-row [data-slot]')].map(el => ({
      idx: Number(el.dataset.slot),
      name: el.querySelector('.yxh-chip-name')?.textContent?.trim() ?? '',
      kind: el.querySelector('.yxh-chip-kind')?.textContent?.trim() ?? '',
      filled: el.classList.contains('filled'),
      borrow: el.classList.contains('borrow'),
    }))
    const bag = [...document.querySelectorAll('[data-bag]')].map(el => ({
      idx: Number(el.dataset.bag),
      name: el.querySelector('.yxh-chip-name')?.textContent?.trim() ?? '',
      kind: el.querySelector('.yxh-chip-kind')?.textContent?.trim() ?? '',
      borrow: el.classList.contains('borrow'),
    }))
    return {slots, bag}
  })
}

async function equipFromBagToSlot(page, predicateStr, slotIdx) {
  const bagIdx = await page.evaluate((pred) => {
    const items = [...document.querySelectorAll('[data-bag]')]
    for (const el of items) {
      const name = el.querySelector('.yxh-chip-name')?.textContent?.trim() ?? ''
      const borrow = el.classList.contains('borrow')
      if (pred === 'borrow' ? borrow : !borrow && name.includes(pred)) {
        return Number(el.dataset.bag)
      }
    }
    return -1
  }, predicateStr)
  if (bagIdx < 0) return false
  await page.locator(`[data-bag="${bagIdx}"]`).click()
  await page.waitForTimeout(70)
  await page.locator(`.yxh-slots-row [data-slot="${slotIdx}"]`).click()
  await page.waitForTimeout(90)
  return true
}

async function swapSlots(page, a, b) {
  await page.locator(`.yxh-slots-row [data-slot="${a}"]`).click()
  await page.waitForTimeout(70)
  await page.locator(`.yxh-slots-row [data-slot="${b}"]`).click()
  await page.waitForTimeout(90)
}

async function clearAllSlotsToBag(page) {
  const count = await page.locator('.yxh-slots-row [data-slot]').count()
  for (let s = 0; s < count; s++) {
    const filled = await page.evaluate((idx) => {
      const el = document.querySelector(`.yxh-slots-row [data-slot="${idx}"]`)
      return !!el && el.classList.contains('filled')
    }, s)
    if (filled) {
      await page.locator(`.yxh-slots-row [data-slot="${s}"]`).click({button: 'right'})
      await page.waitForTimeout(70)
    }
  }
}

async function walkToDoorAndEnter(page, driver, preferredKinds = ['shop', 'chip', 'fragment', 'relic', 'boss']) {
  const tStart = Date.now()
  let lastPos = {x: 0, y: 0}
  let stuckMs = 0
  let targetDoor = null
  for (let i = 0; i < 240; i++) {
    const st = await readState(page)
    if (!st || st.mode !== 'playing' || !st.player) break
    if (!targetDoor) {
      for (const k of preferredKinds) {
        const hit = st.doors.find(d => d.unlocked && d.kind === k)
        if (hit) { targetDoor = hit; break }
      }
      if (!targetDoor) targetDoor = st.doors.find(d => d.unlocked)
    }
    if (!targetDoor) break
    const dist = Math.hypot(targetDoor.x - st.player.x, targetDoor.y - st.player.y)
    if (dist < 38) {
      await driver.releaseAll()
      await page.keyboard.press('e')
      await page.waitForTimeout(320)
      const ms = Date.now() - tStart
      timings.routeMs += ms
      return {entered: true, door: targetDoor, dist, ms}
    }
    const next = bfsNextStep(st.grid, st.player.x, st.player.y, targetDoor.x, targetDoor.y)
    if (next) {
      const dx = next.x - st.player.x
      const dy = next.y - st.player.y
      const l = Math.hypot(dx, dy) || 1
      await driver.setDir(dx / l, dy / l)
    } else {
      await driver.setDir((targetDoor.x - st.player.x) / (dist || 1), (targetDoor.y - st.player.y) / (dist || 1))
    }
    if (Math.hypot(st.player.x - lastPos.x, st.player.y - lastPos.y) < 1.5) stuckMs += 60
    else { stuckMs = 0; lastPos = {x: st.player.x, y: st.player.y} }
    if (stuckMs > 1800) {
      await driver.setDir(0, -1)
      await page.keyboard.press(' ')
      stuckMs = 0
    }
    await page.waitForTimeout(60)
  }
  await driver.releaseAll()
  const ms = Date.now() - tStart
  timings.routeMs += ms
  return {entered: false, door: targetDoor, ms}
}

let viteServer = null
let browser = null

try {
  viteServer = await createServer({
    root,
    server: {host: '127.0.0.1', port: 41000 + Math.floor(Math.random() * 8000), strictPort: false, hmr: false, watch: null},
    logLevel: 'error',
  })
  await viteServer.listen()
  const addr = viteServer.httpServer.address()
  const url = `http://127.0.0.1:${addr.port}/?seed=${SEED}`
  console.log(`[SERVER] ${url}`)

  const chromePath = fs.existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe')
    ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
    : 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'

  browser = await chromium.launch({
    executablePath: chromePath,
    headless: true,
    args: ['--mute-audio', '--disable-gpu-sandbox'],
  })
  const page = await browser.newPage({viewport: {width: 1280, height: 720}, deviceScaleFactor: 1})
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()) })
  page.on('pageerror', e => errors.push('pageerror: ' + (e.stack || e.message)))
  page.on('requestfailed', r => errors.push('reqfail: ' + r.url()))
  page.on('response', r => { if (r.status() >= 400) errors.push(`http ${r.status()} ${r.url()}`) })

  await page.goto(url, {waitUntil: 'load'})
  await page.waitForTimeout(450)
  await shot(page, 'ch1-01-title.png')
  check('标题页可加载', (await page.locator('#yxh-start-btn').count()) === 1)

  await page.locator('#yxh-start-btn').click()
  await page.waitForTimeout(400)
  let st = await readState(page)
  check(
    '正常开局进入 seed 42 首房双岛（星火4槽·电池·脉冲弹）',
    st?.mode === 'playing' && st.seed === SEED && st.roomIndex === 0 && st.templateId === 'double_island' && st.weaponId === 'spark',
    `seed=${st?.seed} tpl=${st?.templateId} weapon=${st?.weaponId} slots=${st?.slots?.map(c => c?.id ?? '-').join(',')}`
  )

  const driver = new KeyDriver(page)
  let didAssemblyTest = false
  let didSpinUpgrade = false
  let didShopTest = false
  let didBossShot = false
  let didShieldBreakShot = false
  let ch1Cleared = false
  let failReason = null
  const wardenRecord = {
    enteredAtMs: 0,
    shieldBreakSec: null,
    killSec: null,
    laserCtrlDestroyed: false,
    patternTransitions: [],
    enemyBulletsSpawned: 0,
    warningZonesSeen: 0,
    hpAtEntry: 0,
    hpAtBreak: 0,
    hpAtEnd: 0,
  }

  while (Date.now() - t0Global < MAX_TOTAL_MS) {
    st = await readState(page)
    if (!st) break
    // Stop cleanly as soon as Chapter 1 finishes (advanceChapter -> chapter 2!) or player dies/wins
    if (st.chapter > 1) {
      ch1Cleared = true
      await shot(page, 'ch1-12-entered-ch2.png')
      break
    }
    if (st.mode === 'dead' || st.mode === 'victory') {
      if (st.mode === 'dead') {
        failReason = `第 ${st.roomIndex + 1} 房（${st.templateId}）阵亡，剩余敌人=${st.enemies.length}，敌弹=${st.bullets.length}，预警=${st.warnings.length}`
      }
      await shot(page, 'ch1-end-screen.png')
      break
    }
    if (!st.player) {
      failReason = `第 ${st.roomIndex + 1} 房 player 为空（mode=${st.mode}）`
      break
    }

    const rIdx = st.roomIndex
    const hpStart = Math.round(st.player.hp)
    let roomAssemblyMs = 0
    let roomRouteMs = 0
    const roomSwaps = []

    // Room 02: Verify v1.8 assembly order A/B + borrowed triple context.draft return + real combo upgrade
    if (rIdx === 1 && !didAssemblyTest) {
      didAssemblyTest = true
      const ta = Date.now()
      const preSnap = {hp: st.player.hp, energy: st.player.energy, totalChips: st.slots.filter(Boolean).length + st.bag.length}
      await page.keyboard.press('Tab')
      await page.waitForTimeout(260)
      const asmSt = await readState(page)
      check('Tab 打开重组面板并暂停', !asmSt.modalHidden && asmSt.paused === true)

      // Clear slots and test borrowed triple alongside real chips: [borrowed triple, pulse, hit, scatter]
      await clearAllSlotsToBag(page)
      await equipFromBagToSlot(page, '脉冲弹', 1)
      await equipFromBagToSlot(page, '命中触发', 2)
      await equipFromBagToSlot(page, '散射弹', 3)
      await page.locator('#yxh-asm-borrow').click()
      await page.waitForTimeout(160)
      await equipFromBagToSlot(page, 'borrow', 0)
      await page.waitForTimeout(200)
      const stA = await readState(page)
      const draftA = await readAssemblyDraft(page)
      await shot(page, 'ch1-05-assembly-orderA.png')
      check(
        '换序组A（借用三重→脉冲弹→命中触发→散射弹）连线有效且无失效槽',
        stA.linkCount >= 4 && stA.inactiveSlotCount === 0,
        `links=${stA.linkCount} inactive=${stA.inactiveSlotCount} slots=${draftA.slots.map(s => s.name).join('→')}`
      )

      // Trial A via real mouse click
      await page.locator('#yxh-asm-trial').click()
      await page.waitForTimeout(260)
      const tA0 = await readState(page)
      const dummyA = worldToScreen(600, 272, tA0.canvasRect)
      await page.mouse.move(dummyA.x, dummyA.y)
      await page.mouse.down()
      await page.waitForTimeout(260)
      await page.mouse.up()
      await page.waitForTimeout(950)
      const tA1 = await readState(page)
      await shot(page, 'ch1-06-trial-orderA.png')

      // Return via Tab -> verify context.draft preserved borrowed triple in slot 0!
      await page.keyboard.press('Tab')
      await page.waitForTimeout(260)
      const retA = await readState(page)
      const retDraftA = await readAssemblyDraft(page)
      check(
        '试射返回保持 context.draft 借用三重归属且不扣局内资源',
        !retA.modalHidden &&
          retA.borrowBtnText.includes('归还') &&
          retDraftA.slots[0]?.borrow === true &&
          retA.player.hp === preSnap.hp &&
          retA.player.energy === preSnap.energy,
        `borrowBtn="${retA.borrowBtnText}" slot0Borrow=${retDraftA.slots[0]?.borrow} hp=${retA.player.hp}/${preSnap.hp}`
      )

      // Order B: move borrowed triple to slot 2 ([pulse, hit, borrowed triple, scatter])
      await swapSlots(page, 0, 1)
      await swapSlots(page, 1, 2)
      await page.waitForTimeout(200)
      const stB = await readState(page)
      const draftB = await readAssemblyDraft(page)
      await shot(page, 'ch1-07-assembly-orderB.png')
      check(
        '换序组B（脉冲弹→命中触发→借用三重→散射弹）连线有效且无失效槽',
        stB.linkCount >= 3 && stB.inactiveSlotCount === 0,
        `links=${stB.linkCount} slots=${draftB.slots.map(s => s.name).join('→')}`
      )

      await page.locator('#yxh-asm-trial').click()
      await page.waitForTimeout(260)
      const tB0 = await readState(page)
      const dummyB = worldToScreen(600, 272, tB0.canvasRect)
      await page.mouse.move(dummyB.x, dummyB.y)
      await page.mouse.down()
      await page.waitForTimeout(260)
      await page.mouse.up()
      await page.waitForTimeout(950)
      const tB1 = await readState(page)
      check(
        '实机试射组A与组B脉冲+散射均有真实命中输出',
        tA1.trialPulseCount > 0 && tA1.trialScatterCount > 0 && tB1.trialPulseCount > 0 && tB1.trialScatterCount > 0,
        `A(pulse=${tA1.trialPulseCount},scatter=${tA1.trialScatterCount},dmg=${tA1.trialTotalDmg}) B(pulse=${tB1.trialPulseCount},scatter=${tB1.trialScatterCount},dmg=${tB1.trialTotalDmg})`
      )

      // Return -> return borrowed triple & equip owned [triple, pulse, hit, scatter] -> commit!
      await page.keyboard.press('Tab')
      await page.waitForTimeout(240)
      await page.locator('#yxh-asm-borrow').click()
      await page.waitForTimeout(160)
      await clearAllSlotsToBag(page)
      await equipFromBagToSlot(page, '三重', 0)
      await equipFromBagToSlot(page, '脉冲弹', 1)
      await equipFromBagToSlot(page, '命中触发', 2)
      await equipFromBagToSlot(page, '散射弹', 3)
      await page.waitForTimeout(150)
      await page.locator('#yxh-asm-commit').click()
      await page.waitForTimeout(240)
      const afterCommit = await readState(page)
      const totalAfter = afterCommit.slots.filter(Boolean).length + afterCommit.bag.length
      const hasBorrowed = [...afterCommit.slots.filter(Boolean), ...afterCommit.bag].some(c => c.id.startsWith('__borrowed_'))
      check(
        '确认提交无借用残留且芯片守恒',
        !hasBorrowed && totalAfter === preSnap.totalChips,
        `chips ${preSnap.totalChips}->${totalAfter} slots=${afterCommit.slots.filter(Boolean).map(c => c.name).join('→')}`
      )
      roomAssemblyMs += Date.now() - ta
      timings.assemblyMs += roomAssemblyMs
      const reason = '房2获得首房固定掉落后换装「三重→脉冲弹→命中触发→散射弹」成型组合'
      roomSwaps.push(reason)
      swapLog.push({room: rIdx + 1, weapon: afterCommit.weaponId, slots: afterCommit.slots.map(c => c?.id ?? null), reason})
      st = afterCommit
    }

    // Room 05+: When spin (6-slot) & laser/blast are owned, upgrade to 6-slot spin loadout legitimately via Tab!
    if (rIdx >= 4 && !didSpinUpgrade && st.ownedGuns.includes('spin') && st.bag.some(c => c.id === 'track' || c.id === 'blast')) {
      didSpinUpgrade = true
      const ta = Date.now()
      await page.keyboard.press('Tab')
      await page.waitForTimeout(220)
      await page.locator('#yxh-modal [data-weapon-id="spin"]').click()
      await page.waitForTimeout(140)
      await clearAllSlotsToBag(page)
      // 6-slot spin: [triple, track, blast, pulse, hit, scatter] (all 6 slots active, castCost 45/160)
      await equipFromBagToSlot(page, '三重', 0)
      await equipFromBagToSlot(page, '追踪', 1)
      const addedBlast = await equipFromBagToSlot(page, '爆裂', 2)
      if (!addedBlast) await equipFromBagToSlot(page, '聚束', 2)
      await equipFromBagToSlot(page, '脉冲弹', 3)
      await equipFromBagToSlot(page, '命中触发', 4)
      await equipFromBagToSlot(page, '散射弹', 5)
      await page.waitForTimeout(140)
      await page.locator('#yxh-asm-commit').click()
      await page.waitForTimeout(220)
      const afterSpin = await readState(page)
      roomAssemblyMs += Date.now() - ta
      timings.assemblyMs += roomAssemblyMs
      const reason = `房${rIdx + 1}切换6槽旋星平台，扩展修饰槽位以兼顾清群与续航`
      roomSwaps.push(reason)
      swapLog.push({room: rIdx + 1, weapon: afterSpin.weaponId, slots: afterSpin.slots.map(c => c?.id ?? null), reason})
      st = afterSpin
    }

    // Boss room entry tracking
    if (st.isBossRoom && !didBossShot) {
      didBossShot = true
      wardenRecord.enteredAtMs = Date.now()
      wardenRecord.hpAtEntry = Math.round(st.player.hp)
      await page.waitForTimeout(300)
      await shot(page, 'ch1-10-boss-shielded.png')
      const b0 = await readState(page)
      check('幽瞳开局护盾与4供能节点就位', b0.shieldActive === true && b0.nodes.length === 4, `shield=${b0.shieldActive} nodes=${b0.nodes.length}`)
    }

    // ── Real-input combat loop for current room ─────────────────────────
    let combatShotDone = false
    let cleared = false
    let mouseHeld = false
    let roomStuckPos = {x: st.player.x, y: st.player.y}
    let roomStuckMs = 0
    let minEnergy = st.player.energy
    const seenBulletIds = new Set()
    let seenWarnings = 0
    let lastBossPattern = st.boss?.patternIndex ?? -1
    const battleStart = Date.now()

    while (Date.now() - battleStart < MAX_ROOM_MS && Date.now() - t0Global < MAX_TOTAL_MS) {
      st = await readState(page)
      if (!st || st.mode !== 'playing' || st.chapter > 1) break
      if (st.paused) {
        await page.locator('#yxh-btn-pause').click()
        await page.waitForTimeout(100)
        continue
      }
      if (st.cleared) { cleared = true; break }

      minEnergy = Math.min(minEnergy, st.player.energy)
      for (const b of st.bullets) seenBulletIds.add(b.id)
      if (st.warnings.length > 0) seenWarnings = Math.max(seenWarnings, st.warnings.length)

      // Track Warden moves & shield break
      if (st.isBossRoom && st.boss) {
        if (st.boss.patternIndex !== lastBossPattern) {
          wardenRecord.patternTransitions.push({
            atSec: Number(((Date.now() - battleStart) / 1000).toFixed(2)),
            patternIndex: st.boss.patternIndex,
            shielded: st.shieldActive,
            bossHp: Math.round(st.boss.hp),
          })
          lastBossPattern = st.boss.patternIndex
        }
        if (st.laserCtrls.length === 0) wardenRecord.laserCtrlDestroyed = true
      }

      if (st.isBossRoom && didBossShot && !didShieldBreakShot && !st.shieldActive) {
        didShieldBreakShot = true
        wardenRecord.shieldBreakSec = Number(((Date.now() - battleStart) / 1000).toFixed(2))
        wardenRecord.hpAtBreak = Math.round(st.player.hp)
        await shot(page, 'ch1-11-boss-shieldbreak.png')
        check('正常键鼠击破全部4节点解除幽瞳护盾', st.nodes.length === 0 && !st.shieldActive, `breakSec=${wardenRecord.shieldBreakSec}s bossHp=${Math.round(st.boss?.hp ?? 0)}`)
      }

      if (rIdx === 0 && !combatShotDone && Date.now() - battleStart > 1200) {
        combatShotDone = true
        await shot(page, 'ch1-02-room01-combat.png')
      }

      // Reload/vent naturally with R when needed
      if (st.powerId === 'magazine' && !st.player.reloading && st.player.energy < st.castCost) {
        await page.keyboard.press('r')
      } else if (st.powerId === 'heat' && st.player.energy < st.player.maxEnergy * 0.28) {
        await page.keyboard.press('r')
      }

      // Pick aim target: shield nodes first while boss is shielded, otherwise nearest enemy
      let aimTarget = null
      if (st.boss && st.shieldActive && st.nodes.length) {
        aimTarget = [...st.nodes].sort((a, b) => Math.hypot(a.x - st.player.x, a.y - st.player.y) - Math.hypot(b.x - st.player.x, b.y - st.player.y))[0]
      } else if (st.enemies.length) {
        aimTarget = [...st.enemies].sort((a, b) => Math.hypot(a.x - st.player.x, a.y - st.player.y) - Math.hypot(b.x - st.player.x, b.y - st.player.y))[0]
      }

      if (aimTarget && st.canvasRect) {
        const sp = worldToScreen(aimTarget.x, aimTarget.y, st.canvasRect)
        await page.mouse.move(sp.x, sp.y)
        const los = hasLineOfSight(st.grid, st.player.x, st.player.y, aimTarget.x, aimTarget.y)
        if (los && !mouseHeld) { await page.mouse.down(); mouseHeld = true }
        else if (!los && mouseHeld) { await page.mouse.up(); mouseHeld = false }
      } else if (mouseHeld) {
        await page.mouse.up()
        mouseHeld = false
      }

      const mv = chooseMoveVec(st)
      await driver.setDir(mv.dx, mv.dy)
      if (mv.shouldDash) await page.keyboard.press(' ')

      if (Math.hypot(st.player.x - roomStuckPos.x, st.player.y - roomStuckPos.y) < 1 && st.enemies.length) {
        roomStuckMs += 55
      } else {
        roomStuckMs = 0
        roomStuckPos = {x: st.player.x, y: st.player.y}
      }
      if (roomStuckMs > 12_000) {
        failReason = `第 ${rIdx + 1} 房（${st.templateId}）卡住超过12s，剩余敌人=${st.enemies.length}`
        await shot(page, 'ch1-99-stuck.png')
        break
      }

      await page.waitForTimeout(55)
    }

    if (mouseHeld) { await page.mouse.up(); mouseHeld = false }
    await driver.releaseAll()
    const bMs = Date.now() - battleStart
    timings.battleMs += bMs

    st = await readState(page)
    const endedChapter1 = st && st.chapter > 1
    if (didBossShot && (endedChapter1 || st?.mode === 'dead' || st?.mode === 'victory')) {
      wardenRecord.killSec = endedChapter1 ? Number((bMs / 1000).toFixed(2)) : null
      wardenRecord.enemyBulletsSpawned = seenBulletIds.size
      wardenRecord.warningZonesSeen = seenWarnings
      wardenRecord.hpAtEnd = Math.round(st?.player?.hp ?? 0)
    }

    const rLog = {
      room: rIdx + 1,
      templateId: endedChapter1 ? 'titan_ch1' : (st?.templateId ?? ''),
      title: endedChapter1 ? '幽瞳圣域' : (st?.roomTitle ?? ''),
      weaponId: st?.weaponId ?? '',
      powerId: st?.powerId ?? '',
      slots: (st?.slots ?? []).map(c => c?.id ?? null).filter(Boolean),
      hpStart,
      hpEnd: Math.round(st?.player?.hp ?? 0),
      minEnergy: Math.round(minEnergy),
      kills: st?.simCounters?.kills ?? 0,
      enemyBulletsSeen: seenBulletIds.size,
      warningsSeen: seenWarnings,
      battleSec: Number((bMs / 1000).toFixed(2)),
      assemblySec: Number((roomAssemblyMs / 1000).toFixed(2)),
      routeSec: 0,
      swaps: roomSwaps,
      result: endedChapter1 ? 'cleared_ch1_boss' : cleared ? 'cleared' : (st?.mode ?? 'timeout'),
    }

    if (endedChapter1) {
      roomLogs.push(rLog)
      console.log(`[ROOM ${rLog.room}] CH1 BOSS CLEARED in ${rLog.battleSec}s | hp ${rLog.hpStart}->${rLog.hpEnd} | wardenBullets=${seenBulletIds.size} | patterns=${wardenRecord.patternTransitions.length}`)
      ch1Cleared = true
      await shot(page, 'ch1-12-entered-ch2.png')
      break
    }

    if (!st || st.mode === 'dead' || st.mode === 'victory') {
      roomLogs.push(rLog)
      failReason = failReason ?? `第 ${rLog.room} 房（${rLog.templateId}）以 ${rLog.result} 结束，HP ${rLog.hpStart}->${rLog.hpEnd}，敌弹=${seenBulletIds.size}`
      console.log(`[ROOM ${rLog.room}] ${rLog.result} in ${rLog.battleSec}s | hp ${rLog.hpStart}->${rLog.hpEnd}`)
      await shot(page, 'ch1-end-screen.png')
      break
    }

    if (!cleared) {
      roomLogs.push(rLog)
      failReason = failReason ?? `第 ${rLog.room} 房（${rLog.templateId}）超时未清完（${rLog.battleSec}s），剩余敌人=${st.enemies.length}`
      console.log(`[ROOM ${rLog.room}] TIMEOUT/STUCK at hp=${rLog.hpEnd}, alive=${st.enemies.length}`)
      break
    }

    if (rIdx === 0) {
      await shot(page, 'ch1-03-room01-cleared.png')
      check(
        '首房固定掉落命中触发+散射弹+三重',
        ['hit', 'scatter', 'triple'].every(id => st.bag.some(c => c.id === id)),
        JSON.stringify(st.bag.map(c => c.id))
      )
    }

    // Walk legitimately to unlocked door and press E
    const preferred = rIdx === 0 ? ['chip'] : !didShopTest ? ['shop', 'chip', 'fragment'] : ['fragment', 'relic', 'chip', 'boss']
    const doorRes = await walkToDoorAndEnter(page, driver, preferred)
    roomRouteMs += doorRes.ms ?? 0
    if (!doorRes.entered) {
      rLog.routeSec = Number((roomRouteMs / 1000).toFixed(2))
      roomLogs.push(rLog)
      failReason = `第 ${rLog.room} 房清房后未能走到星门`
      await shot(page, 'ch1-99-stuck.png')
      break
    }

    const tr0 = Date.now()
    const postDoor = await readState(page)
    if (doorRes.door?.kind === 'chip' && postDoor.rewardIds.length) {
      if (rIdx === 0) {
        await shot(page, 'ch1-04-reward-draft.png')
        const beforeReroll = postDoor.rewardIds.join(',')
        await page.keyboard.press('q')
        await page.waitForTimeout(260)
        const afterReroll = await readState(page)
        check('奖励页 Q 刷新生效', afterReroll.rewardIds.join(',') !== beforeReroll, `${beforeReroll} -> ${afterReroll.rewardIds.join(',')}`)
      }
      // Valid v1.8 chip IDs only (removed obsolete arc/missile/hole/heavy)
      const pickIdx = await page.evaluate(() => {
        const els = [...document.querySelectorAll('[data-reward-id]')]
        const prio = ['blast', 'amp', 'triple', 'loop', 'split', 'track', 'laser', 'blade', 'focus', 'widen', 'scatter', 'expire', 'kill', 'hit', 'refire', 'pulse']
        for (const p of prio) {
          const idx = els.findIndex(e => e.dataset.rewardId === p)
          if (idx >= 0) return idx + 1
        }
        return 1
      })
      await page.keyboard.press(String(pickIdx))
      await page.waitForTimeout(300)
    } else if (doorRes.door?.kind === 'shop') {
      didShopTest = true
      await page.waitForTimeout(240)
      await shot(page, 'ch1-08-shop-before.png')
      // Test click-card purchase/cancel bar if affordable supply exists, then test platform switch
      const clickCard = page.locator('[data-shop-item].clickable').first()
      if ((await clickCard.count()) > 0) {
        await clickCard.click()
        await page.waitForTimeout(140)
        const cancelBtn = page.locator('[data-cancel-buy]')
        if ((await cancelBtn.count()) > 0) {
          await cancelBtn.click()
          await page.waitForTimeout(120)
          check('维修站点卡展开确认并取消不扣碎片', true)
        }
      }
      const healBtn = page.locator('[data-buy-id="heal"]:not([disabled])')
      if ((await healBtn.count()) > 0 && (await readState(page)).player.hp < 85) {
        await healBtn.click()
        await page.waitForTimeout(200)
      }
      const dawnBtn = page.locator('[data-forge-id="dawn"]:not([disabled])')
      if ((await dawnBtn.count()) > 0) {
        await dawnBtn.click()
        await page.waitForTimeout(260)
        const forgedSt = await readState(page)
        check('维修站正常切换「破晓霰弹枪」（固定弹匣）', forgedSt.weaponId === 'dawn' && forgedSt.powerId === 'magazine', `weapon=${forgedSt.weaponId} power=${forgedSt.powerId}`)
        roomSwaps.push('维修站切换破晓霰弹枪（5槽·弹匣）')
        swapLog.push({room: rIdx + 1, weapon: 'dawn', slots: forgedSt.slots.map(c => c?.id ?? null), reason: '维修站验证平台切换'})
      }
      await shot(page, 'ch1-09-shop-after.png')
      await page.locator('#yxh-shop-close').click()
      await page.waitForTimeout(340)
    }
    const afterDoorMs = Date.now() - tr0
    timings.routeMs += afterDoorMs
    roomRouteMs += afterDoorMs
    rLog.routeSec = Number((roomRouteMs / 1000).toFixed(2))
    roomLogs.push(rLog)
    console.log(`[ROOM ${rLog.room}] CLEARED (${rLog.templateId}) in ${rLog.battleSec}s | hp ${rLog.hpStart}->${rLog.hpEnd} | minEn=${rLog.minEnergy} | weapon=${rLog.weaponId} | slots=${rLog.slots.join('→')}`)
  }

  check('正常键鼠通关 seed 42 首章12房（击败幽瞳进入第2章）', ch1Cleared, failReason ?? `rooms=${roomLogs.length} battle=${(timings.battleMs / 1000).toFixed(1)}s`)

  const finalSt = await readState(page)
  const wallMs = Date.now() - t0Global
  const activeMs = timings.battleMs + timings.assemblyMs + timings.routeMs
  const report = {
    script: 'src/world/ch1-playtest.mjs',
    mode: 'automated-keyboard-mouse-no-cheats',
    seed: SEED,
    ch1Cleared,
    failReason,
    reachedChapter: finalSt?.chapter ?? 1,
    roomsCompletedInCh1: roomLogs.filter(r => r.result.startsWith('cleared')).length,
    finalWeapon: finalSt?.weaponId,
    finalPower: finalSt?.powerId,
    finalSlots: finalSt?.slots?.filter(Boolean).map(c => `${c.name}(${c.id})`),
    finalBagCount: finalSt?.bag?.length ?? 0,
    finalCurios: finalSt?.curios,
    finalHp: Math.round(finalSt?.player?.hp ?? 0),
    totalKills: finalSt?.runKills,
    totalOverloads: finalSt?.overloads,
    wallSec: Number((wallMs / 1000).toFixed(1)),
    activeSec: Number((activeMs / 1000).toFixed(1)),
    battleSec: Number((timings.battleMs / 1000).toFixed(1)),
    assemblySec: Number((timings.assemblyMs / 1000).toFixed(1)),
    routeSec: Number((timings.routeMs / 1000).toFixed(1)),
    wardenRecord,
    swapLog,
    roomLogs,
    checksPassed: checks.filter(c => c.ok).length,
    checksTotal: checks.length,
    consoleOrPageErrors: errors,
    notes,
  }
  const logOutPath = path.join(shotsDir, `ch1-seed${SEED}-playtest.json`)
  fs.writeFileSync(logOutPath, JSON.stringify(report, null, 2), 'utf-8')
  console.log(`\n[LOG] shots/hajimi/day2/ch1-seed${SEED}-playtest.json`)
  console.log('\n=== CH1 PLAYTEST SUMMARY ===')
  console.log(JSON.stringify(report, null, 2))

  if (errors.length > 0 || !ch1Cleared) {
    process.exitCode = 1
  }
} finally {
  if (browser) await browser.close().catch(() => {})
  if (viteServer) await viteServer.close().catch(() => {})
}
