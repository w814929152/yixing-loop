// 18:31 / 18:33 真实 Game 复验（dist 静态站，headless Chrome/Edge）：
// A. 普通门进房：四平台（满级）供能按成长后满容量补满；生命保留 61，不额外回血。
// B. 打完 Boss 未进下一章不回血；实际进入下一章第一房 → hp=maxHp（含非 100 上限），供能补满，碎片/奇物/芯片/成长保留；
//    第二章 → 第三章同样；最终章结算不再触发额外回血。
// 用法：node scripts/e2e-room-entry.mjs（YXH_BROWSER 可切 Edge）
import {chromium} from 'playwright-core'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const results = []
const check = (name, ok, extra = '') => { results.push({name, ok: !!ok}); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`) }
const MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json'}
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
const browserPath = process.env.YXH_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const browser = await chromium.launch({executablePath: browserPath, headless: true, args: ['--mute-audio']})
const page = await browser.newPage({viewport: {width: 1280, height: 720}, deviceScaleFactor: 1})
const errors = []
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()) })
page.on('pageerror', e => errors.push('pageerror: ' + (e.stack || e.message)))
const url = `http://127.0.0.1:${server.address().port}/?seed=42&allchips=1`
await page.goto(url, {waitUntil: 'load'})
await page.waitForSelector('#yxh-start-btn')
await page.locator('#yxh-start-btn').click()
await page.waitForTimeout(300)

// ── A. 普通门：四平台（等级 3、扩槽 4）满级进房 ──
const normal = await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const out = []
  const slotCount = {spark: 8, dawn: 9, void: 9, spin: 10}
  const pulse = g.run.slots.find(c => c && c.id === 'pulse') || g.run.bag.find(c => c.id === 'pulse')
  for (const gun of ['spark', 'dawn', 'void', 'spin']) {
    g.run.forge.gunId = gun
    g.run.growth[gun] = {level: 3, slotTier: 4}
    const slots = new Array(slotCount[gun]).fill(null)
    slots[0] = pulse
    g.run.slots = slots
    g.startRoom(1)
    g.sim.player.energy = 3
    g.sim.player.hp = 61
    g.syncRunFromSim(g.sim)
    const before = {runEnergy: g.run.energy, runMaxEnergy: g.run.maxEnergy, runHp: g.run.hp}
    g.advanceToNextRoom(1)
    out.push({
      gun, before,
      energy: g.sim.player.energy, maxEnergy: g.sim.player.maxEnergy,
      runEnergy: g.run.energy, runMaxEnergy: g.run.maxEnergy,
      hp: g.sim.player.hp, maxHp: g.sim.player.maxHp, runHp: g.run.hp,
    })
  }
  return out
})
const expectedCap = {spark: 100, dawn: 20, void: 150, spin: 250}
for (const r of normal) {
  check(`普通门进房·${r.gun}：前房剩 3 → 进房补满 ${expectedCap[r.gun]}（run/sim 一致）`,
    r.before.runEnergy === 3 && r.before.runHp === 61 &&
    r.energy === expectedCap[r.gun] && r.maxEnergy === expectedCap[r.gun] &&
    r.runEnergy === expectedCap[r.gun] && r.runMaxEnergy === expectedCap[r.gun],
    `sim ${r.energy}/${r.maxEnergy} run ${r.runEnergy}/${r.runMaxEnergy}`)
  check(`普通门进房·${r.gun}：生命保留 61（不额外回血）`, r.hp === 61 && r.runHp === 61 && r.maxHp === 100, `hp ${r.hp}/${r.maxHp} runHp ${r.runHp}`)
}

// ── B. 章节切换（重新开始，用普通星火） ──
await page.reload({waitUntil: 'load'})
await page.waitForSelector('#yxh-start-btn')
await page.locator('#yxh-start-btn').click()
await page.waitForTimeout(300)

const chapter = await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const fresh = {energy: g.run.energy, maxEnergy: g.run.maxEnergy, hp: g.run.hp}
  // 第一章 Boss 房：打完泰坦但尚未进入下一章
  g.run.chapter = 1; g.run.roomCount = 12; g.run.roomIndex = 11
  g.startRoom(11)
  g.sim.player.hp = 61
  g.sim.player.energy = 3
  g.onRoomCleared()
  const afterBoss = {hp: g.run.hp, energy: g.run.energy, chapter: g.run.chapter}
  // 进入下一章星门（真实 enterDoor next_chapter）
  g.run.hp = 61; g.run.energy = 3; g.run.maxEnergy = 3
  g.run.fragments = 7
  g.run.curios = ['gravity', 'entropy']
  const growthBefore = JSON.stringify(g.run.growth)
  const slotsBefore = JSON.stringify(g.run.slots)
  const bagLenBefore = g.run.bag.length
  g.enterDoor({id: 'nc-test', kind: 'next_chapter', label: '下一章', x: 0, y: 0})
  const ch2 = {
    chapter: g.run.chapter, roomIndex: g.run.roomIndex, hp: g.run.hp, maxHp: g.run.maxHp,
    energy: g.run.energy, maxEnergy: g.run.maxEnergy, simHp: g.sim.player.hp, simEnergy: g.sim.player.energy,
    simMaxEnergy: g.sim.player.maxEnergy, fragments: g.run.fragments, curios: [...g.run.curios],
    growthSame: JSON.stringify(g.run.growth) === growthBefore, slotsSame: JSON.stringify(g.run.slots) === slotsBefore,
    bagSame: g.run.bag.length === bagLenBefore,
  }
  // 第二章 Boss 后 → 第三章：非 100 生命上限
  g.run.maxHp = 140
  g.run.hp = 61
  g.run.energy = 3; g.run.maxEnergy = 3
  g.enterDoor({id: 'nc-test-2', kind: 'next_chapter', label: '下一章', x: 0, y: 0})
  const ch3 = {
    chapter: g.run.chapter, roomIndex: g.run.roomIndex, hp: g.run.hp, maxHp: g.run.maxHp,
    simHp: g.sim.player.hp, simMaxHp: g.sim.player.maxHp, energy: g.run.energy, maxEnergy: g.run.maxEnergy,
  }
  // 最终章：next_chapter 不应再触发额外回血（advanceChapter false → 结算）
  g.run.hp = 61
  g.enterDoor({id: 'nc-test-3', kind: 'next_chapter', label: '下一章', x: 0, y: 0})
  const final = {mode: g.mode, hp: g.run.hp, chapter: g.run.chapter}
  return {fresh, afterBoss, ch2, ch3, final}
})

check('开局：供能满（星火 100/100）、生命 100', chapter.fresh.energy === 100 && chapter.fresh.maxEnergy === 100 && chapter.fresh.hp === 100, JSON.stringify(chapter.fresh))
check('打完 Boss 但尚未进入下一章：生命仍 61，不额外回血（也不补供能）',
  chapter.afterBoss.hp === 61 && chapter.afterBoss.chapter === 1 && chapter.afterBoss.energy === 3, JSON.stringify(chapter.afterBoss))
check('进入第二章第一房：hp 61 → 100/100，供能 3 → 100/100（run & sim）',
  chapter.ch2.chapter === 2 && chapter.ch2.roomIndex === 0 && chapter.ch2.hp === 100 && chapter.ch2.maxHp === 100 &&
  chapter.ch2.simHp === 100 && chapter.ch2.simEnergy === 100 && chapter.ch2.simMaxEnergy === 100 &&
  chapter.ch2.energy === 100 && chapter.ch2.maxEnergy === 100, JSON.stringify(chapter.ch2))
check('跨章保留：碎片 7、奇物、芯片槽位、背包、成长、平台不重置',
  chapter.ch2.fragments === 7 && chapter.ch2.curios.join(',') === 'gravity,entropy' && chapter.ch2.growthSame && chapter.ch2.slotsSame && chapter.ch2.bagSame)
check('进入第三章第一房：非 100 上限（140）也回满至 140/140；供能补满 100',
  chapter.ch3.chapter === 3 && chapter.ch3.hp === 140 && chapter.ch3.maxHp === 140 && chapter.ch3.simHp === 140 && chapter.ch3.simMaxHp === 140 &&
  chapter.ch3.energy === 100 && chapter.ch3.maxEnergy === 100, JSON.stringify(chapter.ch3))
check('最终章结算不再触发额外回血：hp 仍 61，mode=victory', chapter.final.mode === 'victory' && chapter.final.hp === 61 && chapter.final.chapter === 3, JSON.stringify(chapter.final))

// ── C. 普通房间（非 Boss、非跨章）不触发回血 ──
const plain = await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  g.run.hp = 61
  g.run.energy = 3
  g.run.chapter = 1; g.run.roomCount = 12
  g.startRoom(2)
  return {hp: g.sim.player.hp, energy: g.sim.player.energy, maxEnergy: g.sim.player.maxEnergy}
})
check('普通房间 startRoom：供能补满 100/100、生命保留 61（不额外回血）', plain.hp === 61 && plain.energy === 100 && plain.maxEnergy === 100, JSON.stringify(plain))

// ── D. 奖励门 / 维修站离开后的下一房：同口径补满供能、生命保留 ──
const flows = await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  g.run.chapter = 1; g.run.roomCount = 12
  // 奖励门：真实 handleRewardPick → advanceToNextRoom → startRoom
  g.run.roomIndex = 1
  g.startRoom(1)
  g.run.hp = 61; g.run.energy = 3; g.run.maxEnergy = 3
  g.run.rewardOptions = ['triple', 'pulse', 'hit']; g.run.rewardTaken = false; g.run.rerollsThisRoom = 0
  g.awaiting = {kind: 'reward'}
  g.handleRewardPick('triple')
  const reward = {energy: g.sim.player.energy, maxEnergy: g.sim.player.maxEnergy, hp: g.sim.player.hp, roomIndex: g.run.roomIndex, taken: g.run.rewardTaken}
  // 维修站离开：handlePauseChange(false) 是 UI 关闭商店弹窗后走的真实入口
  g.run.roomIndex = 3
  g.startRoom(3)
  g.run.hp = 61; g.run.energy = 3; g.run.maxEnergy = 3
  g.awaiting = {kind: 'shop'}; g.paused = true; g.pendingShopTrial = false
  g.handlePauseChange(false)
  const shop = {energy: g.sim.player.energy, maxEnergy: g.sim.player.maxEnergy, hp: g.sim.player.hp, roomIndex: g.run.roomIndex, paused: g.paused}
  return {reward, shop}
})
check('奖励门选奖后的下一房：供能补满 100/100、生命保留 61',
  flows.reward.energy === 100 && flows.reward.maxEnergy === 100 && flows.reward.hp === 61 && flows.reward.roomIndex === 2,
  JSON.stringify(flows.reward))
check('离开维修站后的下一房：供能补满 100/100、生命保留 61（未暂停）',
  flows.shop.energy === 100 && flows.shop.maxEnergy === 100 && flows.shop.hp === 61 && flows.shop.roomIndex === 4 && flows.shop.paused === false,
  JSON.stringify(flows.shop))

console.log('\nERRORS:', JSON.stringify(errors.slice(0, 10)))
const failed = results.filter(r => !r.ok)
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`)
if (failed.length) console.log('FAILED:', failed.map(f => f.name).join(' | '))
await browser.close()
server.close()
process.exit(failed.length || errors.length ? 1 : 0)
