// v1.8 Day2 三章主线真实浏览器回归（dist 静态站）：12 + 14 + 16 间、章节推进、战后奖励、三位泰坦、通关/死亡/重开与计时。
// 为控制时长，普通房间用调试击杀清场、门与奖励/商店走真实 Game 入口；Boss 房按机制拆部件再击杀。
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
await page.goto(`http://127.0.0.1:${server.address().port}/?seed=42`, {waitUntil: 'load'})
await page.waitForSelector('#yxh-start-btn')
await page.locator('#yxh-start-btn').click()
await page.waitForTimeout(450)

const state = () => page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const run = g.run
  return {
    mode: g.mode, paused: g.paused, chapter: run?.chapter, roomIndex: run?.roomIndex, roomCount: run?.roomCount,
    roomsCleared: run?.roomsCleared, elapsedMs: run?.elapsedMs, finished: run?.finished, won: run?.won,
    bags: run?.bag.length, fragments: run?.fragments, curios: run?.curios?.length, fragmentsArr: run?.fragments,
    isBoss: g.room?.isBossRoom, objective: g.room?.objective, cleared: g.clearedHandled, awaiting: g.awaiting?.kind ?? null,
    doors: g.room?.doorOptions.map(({kind, unlocked}) => ({kind, unlocked})) ?? [],
    bossType: g.sim?.boss()?.type ?? null,
    targets: g.sim?.targets.map(t => ({id: t.id, kind: t.kind, tag: t.tag, dead: t.dead, hp: t.hp})) ?? [],
    shield: g.sim?.shieldActive ?? null, nodeCount: g.sim?.targets.filter(t => t.kind === 'node').length ?? 0,
    debugLen: g.getDebugLog?.().length ?? 0, endVisible: !!document.querySelector('#yxh-restart-btn'),
    banner: document.querySelector('.yxh-banner')?.textContent ?? '',
    title: document.querySelector('#yxh-end-title')?.textContent ?? document.querySelector('.yxh-end-title')?.textContent ?? '',
    store: (() => { try { return localStorage.getItem('yixing:last-run-log')?.length ?? 0 } catch { return 0 } })(),
  }
})

const stats = {chapters: {}, chipRewards: 0, fragmentRooms: 0, relicRooms: 0, shopRooms: 0, bossRooms: 0, doors: {}, maxDebug: 0}
let finished = false

for (let guard = 0; guard < 60 && !finished; guard++) {
  let st = await state()
  if (st.mode === 'victory') { finished = true; break }
  if (st.mode !== 'playing') { console.log('unexpected mode', st.mode, JSON.stringify(st)); break }
  const ch = st.chapter
  if (!stats.chapters[ch]) stats.chapters[ch] = {roomsDone: 0, roomCount: st.roomCount, firstElapsed: st.elapsedMs}
  if (st.roomIndex >= stats.chapters[ch].roomsDone) stats.chapters[ch].roomsDone = st.roomIndex + 1

  if (process.env.YXH_CAPTURE && ch >= 2 && st.roomIndex < 3) {
    await page.waitForTimeout(350)
    await page.screenshot({path: 'shots/day2/ch'+ch+'-room'+st.roomIndex+'.png'})
  }
  if (st.isBoss) {
    stats.bossRooms++
    if (ch >= 2 && process.env.YXH_CAPTURE) {
      await page.waitForFunction(() => window.__YIXING_GAME__.sim.warnings.length > 0, null, {timeout: 12000})
      await page.screenshot({path: 'shots/day2/ch'+ch+'-warning.png'})
    }
    // 按真实泰坦机制处理：幽瞳先破供能节点；锻炉先毁机械臂；裂冠先毁分裂核心（破盾）
    const before = await page.evaluate(() => {
      const g = window.__YIXING_GAME__; const s = g.sim
      const boss = s.boss()
      const out = {type: boss?.type, bossHp0: boss?.hp, shield0: s.shieldActive, targets: s.targets.filter(t => t.tag === 'boss_part').map(t => t.id)}
      if (boss?.type === 'boss_eye' || boss?.type === 'warden') {
        for (const t of s.targets.filter(t => t.kind === 'node')) s.applyDamageToTarget(t, 99999, 'pulse', {x: t.x, y: t.y})
      } else if (boss?.type === 'boss_forge') {
        for (const t of s.targets.filter(t => t.tag === 'boss_part')) s.applyDamageToTarget(t, 99999, 'pulse', {x: t.x, y: t.y})
      } else if (boss?.type === 'boss_corona') {
        out.blockedBefore = s.applyDamageToEnemy(boss, 99999, 'pulse', {x: boss.x, y: boss.y})
        for (const t of s.targets.filter(t => t.id.startsWith('corona_core'))) s.applyDamageToTarget(t, 99999, 'pulse', {x: t.x, y: t.y})
      }
      return out
    })
    await page.waitForTimeout(140)
    let mid = await state()
    if (before.type === 'boss_corona') {
      check(`[ch${ch}] 裂冠核心：护盾期 Boss 免疫，击破两个分裂核心后 shield=false`, before.shield0 === true && before.blockedBefore === false && before.targets.length === 2 && mid.shield === false && mid.targets.filter(t => t.id.startsWith('corona_core')).every(t => t.dead), JSON.stringify({before, midShield: mid.shield, cores: mid.targets.filter(t => t.id.startsWith('corona_core')).map(t => t.dead)}))
    } else if (before.type === 'boss_forge') {
      check(`[ch${ch}] 锻炉巨像：机械臂 forge_arm_l/r 被击毁（断臂关招的前置状态）`, before.targets.sort().join(',') === 'forge_arm_l,forge_arm_r' && mid.targets.filter(t => t.tag === 'boss_part').every(t => t.dead), JSON.stringify({targets: before.targets, dead: mid.targets.filter(t => t.tag === 'boss_part').map(t => t.dead)}))
    } else {
      check(`[ch${ch}] 幽瞳：4 供能节点全毁后盾破`, before.shield0 === true && before.targets.length === 0 && mid.shield === false && mid.nodeCount === 4 && mid.targets.filter(t => t.kind === 'node').every(t => t.dead), JSON.stringify({shield0: before.shield0, midShield: mid.shield}))
    }
    // 击杀 Boss
    await page.evaluate(() => {
      const g = window.__YIXING_GAME__; const s = g.sim; const boss = s.boss()
      if (boss) s.applyDamageToEnemy(boss, 999999, 'pulse', {x: boss.x, y: boss.y})
      // 若仍有残余小怪/目标也清掉（泰坦房只有 Boss）
      for (const e of s.enemies) if (!e.dead) { e.hp = 0; e.dead = true }
    })
    await page.waitForTimeout(300)
    const after = await state()
    if (ch < 3) {
      check(`[ch${ch}] 击败本章泰坦 → 停在 Boss 房并解锁「下一章」星门`,
        after.mode === 'playing' && after.chapter === ch && after.isBoss === true && after.doors.some(d => d.unlocked && d.kind === 'next_chapter'),
        JSON.stringify({mode: after.mode, chapter: after.chapter, isBoss: after.isBoss, doors: after.doors}))
      // 玩家靠近北侧「下一章」星门并按 E 进入下一章
      await page.evaluate(() => {
        const g = window.__YIXING_GAME__
        const door = g.room?.doorOptions?.find(d => d.unlocked && d.kind === 'next_chapter')
        if (door && g.sim) { g.sim.player.x = door.x; g.sim.player.y = door.y }
      })
      await page.waitForTimeout(80)
      await page.keyboard.press('KeyE')
      await page.waitForTimeout(250)
      const nextSt = await state()
      check(`[ch${ch}] 从星门按 E 进入第 ${ch + 1} 章（roomCount=${ch === 1 ? 14 : 16}, roomIndex=0，保留构筑/生命）`,
        nextSt.mode === 'playing' && nextSt.chapter === ch + 1 && nextSt.roomIndex === 0 && nextSt.roomCount === (ch === 1 ? 14 : 16) && nextSt.roomsCleared === st.roomsCleared + 1 && nextSt.elapsedMs >= st.elapsedMs,
        JSON.stringify({mode: nextSt.mode, chapter: nextSt.chapter, roomIndex: nextSt.roomIndex, roomCount: nextSt.roomCount, roomsCleared: nextSt.roomsCleared, elapsedMs: nextSt.elapsedMs}))
    } else {
      check('[ch3] 击败裂冠核心 → 通关（victory screen, finished/won, 42 间，计时>0）',
        after.mode === 'victory' && after.finished === true && after.won === true && after.chapter === 3 && after.roomsCleared === 42 && after.endVisible === true && after.elapsedMs > 0,
        JSON.stringify({mode: after.mode, roomsCleared: after.roomsCleared, elapsedMs: after.elapsedMs, endVisible: after.endVisible, debugLen: after.debugLen}))
      finished = true
      break
    }
    continue
  }

  // 普通房：调试清场 → 等 onRoomCleared → 走真实星门
  // 每波只清当前活怪，等待游戏自身生成增援和最终结算。
  await page.waitForFunction(() => {
    const g = window.__YIXING_GAME__
    for (const e of g.sim.enemies) { e.hp = 0; e.dead = true }
    return g.clearedHandled
  }, null, {timeout: 12000})
  st = await state()
  if (!st.cleared) { check(`ch${ch} room${st.roomIndex} cleared by debug`, false, JSON.stringify(st)); break }
  // 选门：背包接近满时优先非芯片门；优先走 chip（验证奖励），否则 fragment/relic/shop
  const doorKind = await page.evaluate(visited => {
    const g = window.__YIXING_GAME__
    const doors = g.room.doorOptions.filter(d => d.unlocked !== false)
    const pick = doors.find(d => !visited[d.kind]) || doors.find(d => d.kind === 'chip') || doors[0]
    if (!pick) return null
    g.enterDoor(pick)
    return pick.kind
  }, stats.doors)
  if (!doorKind) { check(`ch${ch} room${st.roomIndex} door`, false, 'no unlocked door'); break }
  stats.doors[doorKind] = (stats.doors[doorKind] || 0) + 1
  await page.waitForTimeout(60)
  if (doorKind === 'chip' || doorKind === 'event') {
    const before = await state()
    await page.locator('[data-reward-id]').first().click({timeout: 3000})
    if ((await state()).bags > before.bags) stats.chipRewards++
    await page.waitForTimeout(70)
  } else if (doorKind === 'shop') {
    stats.shopRooms++
    await page.waitForTimeout(120)
    if (await page.locator('#yxh-shop-close').count()) { await page.locator('#yxh-shop-close').click() } else {
      await page.evaluate(() => window.__YIXING_GAME__.handlePauseChange(false))
    }
    await page.waitForTimeout(160)
  } else {
    if (doorKind === 'fragment') stats.fragmentRooms++
    if (doorKind === 'relic') stats.relicRooms++
    await page.waitForTimeout(120)
  }
}

let end = await state()
check('三章主线通关：12+14+16 共 42 间全部走完，模式 victory，3 章全部记录', finished && end.mode === 'victory' && end.chapter === 3 && end.roomsCleared === 42 && end.debugLen === 42 && stats.chapters[1]?.roomsDone === 12 && stats.chapters[2]?.roomsDone === 14 && stats.chapters[3]?.roomsDone === 16, JSON.stringify({stats, end: {mode: end.mode, chapter: end.chapter, roomsCleared: end.roomsCleared, debugLen: end.debugLen, elapsedMs: end.elapsedMs}}))
check('战后奖励：芯片门领取成功、碎片/奇物/商店门均已遇到并推进（奖励只出芯片，无供能奖励）', stats.chipRewards >= 10 && stats.fragmentRooms > 0 && stats.relicRooms > 0 && stats.shopRooms > 0 && end.bags > 0, JSON.stringify({chipRewards: stats.chipRewards, fragmentRooms: stats.fragmentRooms, relicRooms: stats.relicRooms, shopRooms: stats.shopRooms, bag: end.bags}))
check('运行计时：三章累计 elapsedMs > 0 且每房调试记录写入（内存 + localStorage 兜底）', end.elapsedMs > 0 && end.debugLen === 42 && end.store >= 0, JSON.stringify({elapsedMs: end.elapsedMs, debugLen: end.debugLen}))
// 结算屏文本包含通关/用时信息（尽力读取）
const endText = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(-400))
check('第三章通关不残留首章目标', !endText.includes('击败守门者·幽瞳'))
check('结算界面出现（含通关与用时/构筑信息）', /通关|胜利|击败|再战|重新|构筑|用时|秒/.test(endText), endText.slice(0, 180))

// ── 重开 → 新局第一章、计时清零 → 死亡 → 结算 → 再重开 ──
await page.locator('#yxh-restart-btn').click()
await page.waitForTimeout(450)
let fresh = await state()
check('通关后重开：新局 第1章/房间0/12间，roomsCleared=0、elapsedMs 清零、生命与背包重置', fresh.mode === 'playing' && fresh.chapter === 1 && fresh.roomIndex === 0 && fresh.roomCount === 12 && fresh.roomsCleared === 0 && fresh.elapsedMs === 0, JSON.stringify({mode: fresh.mode, chapter: fresh.chapter, roomIndex: fresh.roomIndex, roomCount: fresh.roomCount, roomsCleared: fresh.roomsCleared, elapsedMs: fresh.elapsedMs, bags: fresh.bags}))
await page.evaluate(() => { const g = window.__YIXING_GAME__; g.sim.hurtPlayer(9999, g.sim.player.x, g.sim.player.y) })
await page.waitForTimeout(350)
let dead = await state()
check('第一章死亡 → 失败结算界面（mode=dead, 重开按钮可见, 记录死亡房与计时）', dead.mode === 'dead' && dead.finished === true && dead.won === false && dead.endVisible === true && dead.chapter === 1 && dead.roomIndex === 0 && dead.elapsedMs > 0, JSON.stringify({mode: dead.mode, finished: dead.finished, won: dead.won, endVisible: dead.endVisible, elapsedMs: dead.elapsedMs}))
await page.locator('#yxh-restart-btn').click()
await page.waitForTimeout(450)
let afterRestart = await state()
check('死亡后重开：新局第一章/房间0/12间，elapsedMs=0、roomsCleared=0', afterRestart.mode === 'playing' && afterRestart.chapter === 1 && afterRestart.roomIndex === 0 && afterRestart.roomCount === 12 && afterRestart.elapsedMs === 0 && afterRestart.roomsCleared === 0)

console.log('\nSTATS:', JSON.stringify(stats))
console.log('ERRORS:', JSON.stringify(errors.slice(0, 15), null, 1))
const failed = results.filter(r => !r.ok)
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`)
if (failed.length) console.log('FAILED:', failed.map(f => f.name).join(' | '))
await browser.close()
server.close()
process.exit(failed.length || errors.length ? 1 : 0)
