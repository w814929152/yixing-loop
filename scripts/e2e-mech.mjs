// 箱庭机关浏览器冒烟（seed 42）：进入真实 ch1 机关房，验证 Game 对 controlDestroyed / 激光关闭 / 能源罐 / 重力装置的处理。
import {chromium} from 'playwright-core'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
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
const url = `http://127.0.0.1:${server.address().port}/?seed=42`
const browser = await chromium.launch({executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--mute-audio']})
const page = await browser.newPage({viewport: {width: 1280, height: 720}, deviceScaleFactor: 1})
const errors = []
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', e => errors.push(e.stack || e.message))
const results = []
const check = (name, ok, extra = '') => { results.push({name, ok: !!ok}); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`) }
await page.goto(url, {waitUntil: 'load'})
await page.waitForTimeout(500)
await page.locator('#yxh-start-btn').click()
await page.waitForTimeout(400)

// ── 激光控制节点房（seed 42 index 2 cross_bridges）──
await page.evaluate(() => window.__YIXING_GAME__.startRoom(2))
await page.waitForTimeout(500)
const before = await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const laser = g.room.hazards.find(h => h.kind === 'laser')
  const ctrl = g.sim.targets.find(t => /laser|control/i.test(t.tag))
  const barrel = g.sim.targets.find(t => /barrel/i.test(t.tag))
  return {laserPeriod: laser?.periodMs, ctrl: ctrl && {id: ctrl.id, hp: ctrl.hp}, hasBarrel: !!barrel, hp: g.sim.player.hp}
})
check('index 2 has laser hazard + laser control node + barrel', !!before.laserPeriod && !!before.ctrl && before.hasBarrel, JSON.stringify(before))
// 等所有增援结算，并清除残留敌弹，避免将敌人伤害归给激光。
await page.waitForFunction(() => {
  const g = window.__YIXING_GAME__
  for (const e of g.sim.enemies) { e.hp = 0; e.dead = true }
  g.sim.enemyBullets.length = 0
  return g.clearedHandled
}, null, {timeout: 12000})
const mid = await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const laser = g.room.hazards.find(h => h.kind === 'laser')
  g.sim.player.x = (laser.x + (laser.x2 ?? laser.x)) / 2
  g.sim.player.y = (laser.y + (laser.y2 ?? laser.y)) / 2
  g.sim.player.hp = 100
  g.sim.player.invulnMs = 0
  return {hp: g.sim.player.hp, active: laser.active, warning: laser.warning}
})
// 关闭激光：击破控制节点 → Game 收到 controlDestroyed
await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const ctrl = g.sim.targets.find(t => /laser|control/i.test(t.tag))
  g.sim.applyDamageToTarget(ctrl, 999, 'pulse', {x: ctrl.x, y: ctrl.y})
})
await page.waitForTimeout(300)
const after = await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const laser = g.room.hazards.find(h => h.kind === 'laser')
  return {periodMs: laser.periodMs, activeMs: laser.activeMs, active: laser.active, warning: laser.warning, banner: document.querySelector('#yxh-banner')?.textContent, hp: g.sim.player.hp}
})
check('destroying control node disables nearest laser (periodMs>=1e8)', after.periodMs >= 1e8 && after.activeMs === 0 && after.active === false, JSON.stringify(after))
check('banner confirms laser disabled', (after.banner || '').includes('激光栅栏已关闭'), after.banner)
// 站在原激光线上 2 秒：不应再受伤
await page.waitForTimeout(2000)
const later = await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const laser = g.room.hazards.find(h => h.kind === 'laser')
  return {hp: g.sim.player.hp, active: laser.active, warning: laser.warning}
})
check('after disable, standing on laser line causes no damage', later.hp === 100 && !later.active && !later.warning, JSON.stringify(later))
await page.screenshot({path: path.join(root, 'shots', '30-laser-disabled.png')})

// ── 能源罐：击破 → 0.42s 引信 → 爆炸（真实房 index 0 barrel）──
await page.evaluate(() => window.__YIXING_GAME__.startRoom(0))
await page.waitForTimeout(500)
const barrelBefore = await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  for (const e of g.sim.enemies) { e.hp = 0; e.dead = true }
  const b = g.sim.targets.find(t => /barrel/i.test(t.tag))
  g.sim.applyDamageToTarget(b, 999, 'pulse', {x: b.x, y: b.y})
  return {dead: b.dead, pending: g.sim.pendingExplosions.length, delay: g.sim.pendingExplosions[0]?.delayMs, explosions: g.sim.counters.explosions}
})
check('barrel hit → 420ms fuse pending (not instant)', barrelBefore.dead && barrelBefore.pending === 1 && barrelBefore.delay === 420, JSON.stringify(barrelBefore))
await page.waitForTimeout(600)
const barrelAfter = await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  return {pending: g.sim.pendingExplosions.length, explosions: g.sim.counters.explosions}
})
check('barrel explodes after fuse', barrelAfter.explosions >= 1 && barrelAfter.pending === 0, JSON.stringify(barrelAfter))

// ── 重力装置：命中激活 → 敌人被拉近 ──
await page.evaluate(() => window.__YIXING_GAME__.startRoom(1))
await page.waitForTimeout(500)
const grav = await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  for (const e of g.sim.enemies) { e.hp = 0; e.dead = true }
  const dev = g.sim.targets.find(t => /grav/i.test(t.tag))
  const e = g.sim.enemies.length ? g.sim.enemies[0] : null
  // 放一个静止敌人在装置右侧 120px 便于观察吸附
  g.sim.enemies.push({...g.sim.enemies[0] ?? {}, id: 'probe', type: 'crawler', def: {...g.sim.enemies[0]?.def, speed: 0, contactDamage: 0, fireIntervalMs: 999999}, x: dev.x + 120, y: dev.y, hp: 1000, maxHp: 1000, radius: 10, dead: false, isBoss: false, contactCdMs: 999999, fireCdMs: 999999})
  return {dev: {x: dev.x, y: dev.y}, enemyX: dev.x + 120}
})
await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const dev = g.sim.targets.find(t => /grav/i.test(t.tag))
  g.sim.applyDamageToTarget(dev, 10, 'pulse', {x: dev.x, y: dev.y})
})
await page.waitForTimeout(500)
const gravAfter = await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const probe = g.sim.enemies.find(e => e.id === 'probe')
  return {x: probe?.x, hasFx: g.sim.fxEvents.some(f => f.kind === 'gravityPulse')}
})
check('gravity device pulls enemy closer after hit', gravAfter.x !== undefined && gravAfter.x < grav.enemyX - 10, JSON.stringify({before: grav.enemyX, after: gravAfter.x}))
await page.screenshot({path: path.join(root, 'shots', '31-gravity-device.png')})

console.log('\nERRORS:', JSON.stringify(errors.slice(0, 10)))
const failed = results.filter(r => !r.ok)
console.log(`MECH SUMMARY: ${results.length - failed.length}/${results.length} passed`)
await browser.close(); server.close()
process.exit(failed.length || errors.length ? 1 : 0)
