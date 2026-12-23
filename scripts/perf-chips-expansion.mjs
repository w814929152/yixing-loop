// Day3 芯片扩充 5 分钟高密构筑压测（真实浏览器、静态站 dist）：
// 构筑：三重 → 环形散射 → 扩散 → 旋转飞刃 → 周期 → 散射弹（旋星 6 槽）。
// 用途：验证新芯片（环形/周期/弹射等）在高密持续开火下的 300 秒存活、未暂停、帧率与新对象停火回收。
// 用法：node scripts/perf-chips-expansion.mjs [秒数，默认 300]；需要 Edge 时设 YXH_BROWSER。
// 说明：依既有 perf-check 惯例注入大量耐久/供能并保持靶场敌人存活（仅压测，不代表经济平衡或难度验收）。
import {chromium} from 'playwright-core'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const seconds = Number(process.argv[2] ?? 300)
const MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png'}
const server = await new Promise(resolve => {
  const s = http.createServer((req, res) => {
    const u = decodeURIComponent((req.url || '/').split('?')[0])
    const rel = u === '/' ? 'index.html' : u.replace(/^\/+/, '')
    const file = path.join(dist, rel)
    if (!file.startsWith(dist) || !fs.existsSync(file)) { res.statusCode = 404; res.end('not found'); return }
    res.setHeader('content-type', MIME[path.extname(file)] || 'application/octet-stream')
    fs.createReadStream(file).pipe(res)
  })
  s.listen(0, '127.0.0.1', () => resolve(s))
})
const url = `http://127.0.0.1:${server.address().port}/?seed=42&allchips=1`
const browserPath = process.env.YXH_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const browser = await chromium.launch({executablePath: browserPath, headless: true, args: ['--mute-audio']})
const page = await browser.newPage({viewport: {width: 1280, height: 720}, deviceScaleFactor: 1})
const errors = []
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', e => errors.push(String(e)))
await page.goto(url, {waitUntil: 'load'})
await page.waitForSelector('#yxh-start-btn')
await page.locator('#yxh-start-btn').click()
await page.waitForTimeout(400)

const BUILD = ['triple', 'ring', 'widen', 'blade', 'periodic', 'scatter']
const setup = await page.evaluate((ids) => {
  const g = window.__YIXING_GAME__
  if (!g || !g.sim || !g.run) return {ok: false, why: 'no game/sim/run'}
  const take = id => g.run.bag.find(c => c.id === id)
  const missing = ids.filter(id => !take(id))
  if (missing.length) return {ok: false, why: 'missing in bag: ' + missing.join(',')}
  g.run.slots = ids.map(id => take(id))
  g.run.forge.gunId = 'spin'
  g.sim.setWeapon('spin')
  g.sim.setLoadout(g.run.slots)
  g.sim.player.maxHp = 1e9; g.sim.player.hp = 1e9
  g.sim.player.maxEnergy = 1e9; g.sim.player.energy = 1e9
  window.__perfKeep = setInterval(() => { for (const e of g.sim.enemies) { e.hp = 1e9; e.dead = false } }, 40)
  window.__perf = {ts: [], active: [], maxActive: 0, fieldsMax: 0, shots0: g.sim.counters.shots}
  const loop = t => {
    const p = window.__perf
    p.ts.push(t)
    const s = window.__YIXING_GAME__.sim
    if (s) {
      const a = s.active(); p.active.push(a); if (a > p.maxActive) p.maxActive = a
      if (s.fields.length > p.fieldsMax) p.fieldsMax = s.fields.length
    }
    p.raf = requestAnimationFrame(loop)
  }
  window.__perf.raf = requestAnimationFrame(loop)
  return {ok: true, errors: g.sim.graph.errors, cost: g.sim.graph.castCost, roots: g.sim.graph.roots.map(r => r.chip.id)}
}, BUILD)
if (!setup.ok) { console.error('setup failed', setup); await browser.close(); server.close(); process.exit(1) }

await page.keyboard.press('j')
await page.mouse.move(640, 360)
await page.mouse.down()
await page.waitForTimeout(seconds * 1000)
const during = await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const p = window.__perf
  return {
    alive: g.sim.player.alive, paused: g.paused, elapsed: g.sim.timeMs, frames: p.ts.length,
    active: g.sim.active(), shots: g.sim.counters.shots - p.shots0, overloads: g.sim.counters.overloads,
    loops: g.sim.counters.loops, maxActive: p.maxActive, fieldsMax: p.fieldsMax,
    ts: p.ts.slice(), activeSamples: p.active.slice(),
  }
})
await page.mouse.up()
await page.waitForTimeout(2600)
const after = await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  clearInterval(window.__perfKeep)
  cancelAnimationFrame(window.__perf.raf)
  return {
    active: g.sim.active(),
    projectiles: g.sim.projectiles.filter(p => !p.dead).length,
    fields: g.sim.fields.filter(f => !f.dead).length,
    periodicGroups: g.sim.periodicGroups ? g.sim.periodicGroups.length : -1,
    pending: g.sim.runtime.pending ? g.sim.runtime.pending() : null,
    shots: g.sim.counters.shots, overloads: g.sim.counters.overloads,
  }
})
const deltas = during.ts.slice(1).map((t, i) => t - during.ts[i]).sort((a, b) => a - b)
const mean = deltas.reduce((a, b) => a + b, 0) / Math.max(1, deltas.length)
const p95 = deltas[Math.min(deltas.length - 1, Math.ceil(deltas.length * 0.95) - 1)] ?? 0
const fps = 1000 / mean
const avgActive = during.activeSamples.reduce((a, b) => a + b, 0) / Math.max(1, during.activeSamples.length)
console.log(JSON.stringify({
  build: BUILD.join(' → '), browser: browserPath, viewport: '1280x720 (stage 960x540)', seconds,
  setup: {cost: setup.cost, roots: setup.roots, errors: setup.errors},
  alive: during.alive, paused: during.paused, simMs: Math.round(during.elapsed), frames: during.frames,
  fpsAvg: +fps.toFixed(1), frameMsMean: +mean.toFixed(2), frameMsP95: +p95.toFixed(2),
  activeAvg: +avgActive.toFixed(1), activeMax: during.maxActive, fieldsMax: during.fieldsMax, activeAtStop: during.active,
  shots: during.shots, loops: during.loops, overloadsDuring: during.overloads,
  afterStop: {...after, shotsDelta: after.shots - during.shots},
  consoleErrors: errors.slice(0, 5),
}, null, 1))
await browser.close()
server.close()
const clean = after.active === 0 && after.projectiles === 0 && after.fields === 0 && after.periodicGroups === 0
  && after.pending && after.pending.timers === 0 && after.pending.queue === 0
const valid = during.alive && !during.paused && during.elapsed >= seconds * 990 && during.shots > 0 && clean && errors.length === 0
process.exit(valid ? 0 : 1)
