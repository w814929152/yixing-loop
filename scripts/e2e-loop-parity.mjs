// 实际入口对照（v1.8 固定供能）：在真实 dist 静态站里，分别通过「实战 Game.startRoom」与「编辑器 Tab→onTrial→startTrial」
// 使用同初始资源（满槽）与相同构筑 [脉冲弹 → 命中 → 回流] 触发回流直到断供，比较轮数/弹体数与停止原因。
// 固定供能：spark→battery(100)、dawn→magazine(12 发，Launch 消耗=ceil(4/4)=1 发)、void→heat(100，主射 4 热量)。
// 用法：node scripts/e2e-loop-parity.mjs
import {chromium} from 'playwright-core'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png'}
const results = []
const check = (name, ok, extra = '') => { results.push({name, ok: !!ok}); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`) }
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
const browser = await chromium.launch({executablePath: process.env.YXH_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--mute-audio']})
const page = await browser.newPage({viewport: {width: 1280, height: 720}, deviceScaleFactor: 1})
const errors = []
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()) })
page.on('pageerror', e => errors.push('pageerror: ' + (e.stack || e.message)))
const url = `http://127.0.0.1:${server.address().port}/?seed=42&allchips=1`

const state = () => page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const view = s => s ? {
    power: s.powerId, weapon: s.weapon.id, loops: s.counters.loops, shots: s.counters.shots, casts: s.counters.casts,
    energy: +s.player.energy.toFixed(3), maxEnergy: s.player.maxEnergy, reloading: s.player.reloading, overheated: s.player.overheated,
    roots: new Set(s.spawnLog.map(x => x.rootId)).size,
  } : null
  const modal = document.querySelector('#yxh-modal')
  return {battle: view(g.sim), trial: view(g.trialSim), modalVisible: !!modal && !modal.classList.contains('yxh-hidden'), autoAim: g.autoAim, paused: g.paused, forgeGun: g.run?.forge.gunId}
})
const oneClick = async () => { await page.mouse.move(640, 360); await page.mouse.down(); await page.waitForTimeout(90); await page.mouse.up() }

await page.goto(url, {waitUntil: 'load'})
await page.waitForSelector('#yxh-start-btn')
await page.locator('#yxh-start-btn').click()
await page.waitForTimeout(450)
await page.keyboard.press('j')
await page.waitForTimeout(120)
let st = await state()
check('auto-aim enabled in real game', st.autoAim === true)

// v1.8 固定供能平台：满资源、主射 castCost、断供前回流轮数（实测写死便于对照）
const cases = [
  {power: 'battery', gun: 'spark', full: 100, loops: 9},   // 100-4=96；2+4+…+18=90 → 9 轮后余 ~6+(回充)，第10轮需20断供
  {power: 'magazine', gun: 'dawn', full: 12, loops: 4},    // 12-1=11；1+2+3+4=10 → 4 轮余1；第5轮需5断供（不换弹）
  {power: 'heat', gun: 'void', full: 100, loops: 7},       // 100-4=96；3+6+…+21=84 → 7 轮余12；第8轮需24断供
]
for (const c of cases) {
  const {power, gun} = c
  // ── 实战入口：设置平台/构筑后走 Game.startRoom(0)，单次点击后自然回流至断供 ──
  await page.evaluate(({gun}) => {
    const g = window.__YIXING_GAME__
    const C = (id, name, kind, extra = {}) => ({id, name, kind, ...extra})
    if (!g.run.forge.ownedGuns.includes(gun)) g.run.forge.ownedGuns.push(gun)
    g.run.forge.gunId = gun
    g.run.slots = [C('pulse', '脉冲弹', 'emit'), C('hit', '命中触发', 'trigger', {trigger: 'hit'}), C('loop', '回流', 'loop')]
    g.run.energy = 100; g.run.maxEnergy = 100
    g.startRoom(0)
    const s = g.sim
    s.player.invulnMs = 1e9
    for (const e of s.enemies) { e.hp = 1e9; e.maxHp = 1e9; e.radius = 5000 }
    if (s.enemies[0]) { s.enemies[0].x = s.player.x + 220; s.enemies[0].y = s.player.y }
  }, {gun})
  await page.waitForTimeout(250)
  const b0 = (await state()).battle
  check(`[${power}/${gun}] battle enter: real startRoom uses fixed supply and full resource ${c.full}`, b0.power === power && b0.weapon === gun && b0.energy === c.full && b0.maxEnergy === c.full, JSON.stringify(b0))
  await oneClick()
  await page.waitForTimeout(2600)
  const b1 = (await state()).battle
  await page.waitForTimeout(600)
  const b2 = (await state()).battle
  check(`[${power}/${gun}] battle loop stops on supply exhaustion: loops=${b1.loops} shots=${b1.shots} casts=${b1.casts}`, b1.loops === c.loops && b1.shots === b1.loops + 1 && b1.casts === 1 && b1.roots === 1 && b2.shots === b1.shots && b2.loops === b1.loops, JSON.stringify({b1, b2}))

  // ── 试射入口：Tab 打开编辑器（草稿=当前平台/构筑，固定供能）→ 点「开始试射对比」走 onTrial→startTrial ──
  await page.keyboard.press('Tab')
  await page.waitForTimeout(400)
  const modal = await state()
  check(`[${power}/${gun}] Tab opens editor for trial entry`, modal.modalVisible === true && modal.paused === true && modal.forgeGun === gun)
  await page.locator('#yxh-asm-trial').click()
  await page.waitForTimeout(400)
  const t0s = await state()
  const t0 = t0s.trial
  // 实战能量只允许在开面板前按自身规则自然恢复（不得被试射扣除）
  check(`[${power}/${gun}] trial enter (UI onTrial→startTrial) uses draft platform + fixed supply, independent full ${c.full}`, t0 && t0.power === power && t0.weapon === gun && t0.energy === c.full && t0.maxEnergy === c.full && t0s.battle.energy >= b2.energy - 0.01, JSON.stringify({t0, battleEnergy: t0s.battle.energy, b2Energy: b2.energy}))
  await oneClick()
  await page.waitForTimeout(2600)
  const t1 = (await state()).trial
  await page.waitForTimeout(600)
  const t2 = (await state()).trial
  check(`[${power}/${gun}] trial loop stops on supply exhaustion: loops=${t1.loops} shots=${t1.shots} casts=${t1.casts}`, t1.loops === c.loops && t1.shots === t1.loops + 1 && t1.casts === 1 && t1.roots === 1 && t2.shots === t1.shots && t2.loops === t1.loops, JSON.stringify({t1, t2}))
  check(`[${power}/${gun}] actual entry parity battle vs trial: loops ${b1.loops}=${t1.loops}, shots ${b1.shots}=${t1.shots}, casts ${b1.casts}=${t1.casts}, same reloading/overheat, no new shots after 600ms`, b1.loops === t1.loops && b1.shots === t1.shots && b1.casts === t1.casts && b1.reloading === t1.reloading && b1.overheated === t1.overheated && b2.shots === t2.shots && b2.shots === b1.shots, JSON.stringify({battle: {loops: b1.loops, shots: b1.shots, energy: b1.energy, reloading: b1.reloading, overheated: b1.overheated}, trial: {loops: t1.loops, shots: t1.shots, energy: t1.energy, reloading: t1.reloading, overheated: t1.overheated}}))
  // 退出试射 → 编辑器 → Esc 取消 → 回实战（实战资源仍未被试射扣费，只按自身时间自然恢复）
  const realBefore = (await state()).battle
  await page.keyboard.press('Tab')
  await page.waitForTimeout(400)
  const back = await state()
  check(`[${power}/${gun}] Tab exits trial back to editor`, back.trial === null && back.modalVisible === true && back.paused === true)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(350)
  const after = await state()
  check(`[${power}/${gun}] real battle resource not consumed by trial (battle energy ${realBefore.energy} → ${after.battle.energy}; loops/shots unchanged)`, after.trial === null && after.modalVisible === false && after.paused === false && after.battle.energy >= realBefore.energy - 0.01 && after.battle.loops === realBefore.loops && after.battle.shots === realBefore.shots, JSON.stringify({realBefore, after: after.battle}))
}

console.log('\nERRORS:', JSON.stringify(errors.slice(0, 10), null, 1))
const failed = results.filter(r => !r.ok)
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`)
if (failed.length) console.log('FAILED:', failed.map(f => f.name).join(' | '))
await browser.close()
server.close()
process.exit(failed.length || errors.length ? 1 : 0)
