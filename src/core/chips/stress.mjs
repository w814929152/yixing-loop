// 持续连锁压测：静态站真实浏览器内运行极端连锁构筑，采样 rAF 帧间隔与活跃对象。
// 用法：node src/core/chips/stress.mjs 300
import {chromium} from 'playwright-core'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const dist = process.env.YXH_DIST || path.join(root, 'dist')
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
// 旋星六槽：三重同时作用于脉冲和飞刃，飞刃消散时重放本链。
await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const C = (id, name, kind, extra = {}) => ({id, name, kind, ...extra})
  g.run.slots = [
    C('triple', '三重', 'mod', {count: 3}), C('pulse', '脉冲弹', 'emit'),
    C('hit', '命中触发', 'trigger', {trigger: 'hit'}), C('blade', '旋转飞刃', 'emit'),
    C('expire', '消散', 'trigger', {trigger: 'expire'}), C('loop', '回流', 'loop'),
  ]
  g.run.forge.gunId = 'spin'
  g.sim.setWeapon('spin'); g.sim.setLoadout(g.run.slots)
  if(g.sim.weapon.slotCount!==6 || g.sim.graph.castCost!==26)throw Error('请先构建 v1.8')
  g.sim.player.invulnMs = 1e9; g.sim.player.maxEnergy = 1e9; g.sim.player.energy = 1e9
  // 保持靶场敌人存活，保证连锁持续（仅测试注入）
  window.__perfKeep = setInterval(() => { for (const e of g.sim.enemies) { e.hp = 1e9; e.dead = false } }, 40)
  window.__perf = {ts: [], active: [], maxActive: 0, shots0: g.sim.counters.shots}
  const loop = t => {
    const p = window.__perf
    p.ts.push(t)
    const s = window.__YIXING_GAME__.sim
    if (s) { const a = s.active(); p.active.push(a); if (a > p.maxActive) p.maxActive = a }
    p.raf = requestAnimationFrame(loop)
  }
  p_loop: { window.__perf.raf = requestAnimationFrame(loop) }
})
await page.keyboard.press('j')
await page.mouse.move(640, 360)
await page.mouse.down()
for(let i=1;i<=5;i++){
  await page.waitForTimeout(seconds*200)
  console.log(i,await page.evaluate(()=>{
    const s=window.__YIXING_GAME__.sim
    return {casts:s.counters.casts,loops:s.counters.loops,active:s.active()}
  }))
}
const during = await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const p = window.__perf
  return {frames: p.ts.length, active: g.sim.active(), shots: g.sim.counters.shots - p.shots0, overloads: g.sim.counters.overloads, loops: g.sim.counters.loops, energy: g.sim.player.energy, maxActive: p.maxActive, ts: p.ts.slice(), activeSamples: p.active.slice()}
})
await page.mouse.up()
await page.waitForTimeout(2600); console.log("active at 2.6s",await page.evaluate(()=>window.__YIXING_GAME__.sim.active())); await page.waitForTimeout(7400)
const after = await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  clearInterval(window.__perfKeep)
  cancelAnimationFrame(window.__perf.raf)
  return {active: g.sim.active(), projectiles: g.sim.projectiles.filter(p => !p.dead).length, shots: g.sim.counters.shots, overloads: g.sim.counters.overloads}
})
const deltas = during.ts.slice(1).map((t, i) => t - during.ts[i]).sort((a, b) => a - b)
const mean = deltas.reduce((a, b) => a + b, 0) / Math.max(1, deltas.length)
const p95 = deltas[Math.min(deltas.length - 1, Math.ceil(deltas.length * 0.95) - 1)] ?? 0
const fps = 1000 / mean
const avgActive = during.activeSamples.reduce((a, b) => a + b, 0) / Math.max(1, during.activeSamples.length)
console.log(JSON.stringify({
  browser: browserPath, viewport: '1280x720 (stage 960x540)', seconds,
  maxGapMs:deltas.at(-1), frames: during.frames, fpsAvg: +fps.toFixed(1), frameMsMean: +mean.toFixed(2), frameMsP95: +p95.toFixed(2),
  activeProjectilesAvg: +avgActive.toFixed(1), activeMax: during.maxActive, activeAtStop: during.active,
  shots: during.shots, loops: during.loops, overloadsDuring: during.overloads,
  afterStop: {active: after.active, projectiles: after.projectiles, shotsDelta: after.shots - during.shots, overloads: after.overloads},
  consoleErrors: errors.slice(0, 5),
}, null, 1))
await browser.close()
server.close()
process.exit(errors.length ? 1 : 0)


