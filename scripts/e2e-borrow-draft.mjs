// v1.8 联调回归：试射草稿归属。真实 dist 静态站 + Game.startTrial/exitTrialToAssembly + 真实 UI 返回编辑器。
// 复现：首房已给真实三重；草稿中另有借用的三重（__borrowed_triple__）排在真实三重之前并用于试射。
// 期望：trialDraft 原样保留借用标记（不被按数量猜归属换错）；trialSim 用标准化 trialSlots（借用已换成真实 id）独立试射；
// 返回编辑器时 UI 仍显示借用芯片与「归还试射芯片」。另验证商店无草稿回退（assemblySnapshot(run)+平台/固定供能）。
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

// ── ① 带 context.draft 的实际试射入口（模拟 UI 传参：borrowed 排在真实三重之前）──
const started = await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const C = (id, name, kind, extra = {}) => ({id, name, kind, ...extra})
  // 首房固定掉落：真实三重已在手中（1 枚）；另借 1 枚用于试射
  const realTriple = C('triple', '三重', 'mod', {count: 3})
  const borrowed = {...C('triple', '三重', 'mod', {count: 3}), id: '__borrowed_triple__'}
  const pulse = C('pulse', '脉冲弹', 'emit')
  const scatter = C('scatter', '散射弹', 'emit')
  g.run.slots = [realTriple, pulse, null, null]
  const draft = {weaponId: 'spark', powerId: 'battery', slots: [borrowed, realTriple, pulse, scatter], bag: [{...borrowed}]}
  // UI 标准化：借用芯片换回真实 id 仅供试射
  const trialSlots = [realTriple, {...realTriple}, pulse, scatter]
  g.startTrial(trialSlots, {weaponId: 'spark', powerId: 'battery', draft})
  // 试后篡改外部对象，确认 trialDraft 是深拷贝
  draft.slots[0].id = 'tampered'
  draft.bag.length = 0
  return {
    draftSlots: g.trialDraft?.slots.map(c => c?.id ?? null),
    draftBag: g.trialDraft?.bag.map(c => c?.id ?? null),
    trialSlots: g.trialSim?.slots.map(c => c?.id ?? null),
    trialRoots: g.trialSim?.graph.roots.length,
    trialErrors: g.trialSim?.graph.errors.length,
    weaponId: g.trialDraft?.weaponId, powerId: g.trialDraft?.powerId,
    realSlots: g.run.slots.map(c => c?.id ?? null),
  }
})
check('① trialDraft 优先采用 context.draft 且深拷贝：借用标记保留在原位（borrowed 在前，真实三重在后）', JSON.stringify(started.draftSlots) === JSON.stringify(['__borrowed_triple__', 'triple', 'pulse', 'scatter']) && JSON.stringify(started.draftBag) === JSON.stringify(['__borrowed_triple__']), JSON.stringify(started))
check('② 实际试射使用标准化 trialSlots（借用换回真实 id，两枚 triple；脉冲弹与散射弹为两个独立有效根），编译无错且不写回 run', JSON.stringify(started.trialSlots) === JSON.stringify(['triple', 'triple', 'pulse', 'scatter']) && started.trialRoots === 2 && started.trialErrors === 0 && JSON.stringify(started.realSlots) === JSON.stringify(['triple', 'pulse', null, null]), JSON.stringify(started))

// 真实 UI：Tab 退出试射 → exitTrialToAssembly 用 trialDraft 重新打开编辑器
await page.keyboard.press('Tab')
await page.waitForTimeout(450)
const back = await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const slots = [...document.querySelectorAll('#yxh-modal .yxh-chip-slot[data-slot]')]
  return {
    trial: !!g.trialSim, modal: !!document.querySelector('#yxh-modal:not(.yxh-hidden)'),
    slot0Class: slots[0]?.className ?? '', slot0Text: slots[0]?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    slot1Class: slots[1]?.className ?? '', slot1Text: slots[1]?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    borrowBtn: document.querySelector('#yxh-asm-borrow')?.textContent?.trim() ?? '',
    draftSlots: g.trialDraft?.slots.map(c => c?.id ?? null),
  }
})
check('③ Tab 返回编辑器：用的是 trialDraft（槽0 仍为借用三重 borrow 样式，槽1 为真实三重）', back.trial === false && back.modal === true && back.slot0Class.includes('borrow') && back.slot0Text.includes('借用') && !back.slot1Class.includes('borrow') && back.slot1Text.includes('三重') && !back.slot1Text.includes('借用'), JSON.stringify(back))
check('④ 返回后 UI 借用状态保持：按钮仍为「归还试射芯片」', back.borrowBtn.includes('归还'), back.borrowBtn)
await page.keyboard.press('Escape')
await page.waitForTimeout(350)

// ── ② 商店直试无草稿：回退 assemblySnapshot(run) + 本次平台/固定供能 ──
const fallback = await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const C = (id, name, kind, extra = {}) => ({id, name, kind, ...extra})
  g.run.slots = [C('pulse', '脉冲弹', 'emit'), C('triple', '三重', 'mod', {count: 3}), null, null]
  g.run.bag = [C('scatter', '散射弹', 'emit')]
  g.startTrial(g.run.slots) // 无 context：等同商店直试
  return {
    draftSlots: g.trialDraft?.slots.map(c => c?.id ?? null), draftBag: g.trialDraft?.bag.map(c => c?.id ?? null),
    weaponId: g.trialDraft?.weaponId, powerId: g.trialDraft?.powerId,
    trialSlots: g.trialSim?.slots.map(c => c?.id ?? null), roots: g.trialSim?.graph.roots.length,
  }
})
check('⑤ 商店直试无草稿回退：trialDraft = assemblySnapshot(run)+平台/固定供能，无借用标记；试射仍独立', JSON.stringify(fallback.draftSlots) === JSON.stringify(['pulse', 'triple', null, null]) && JSON.stringify(fallback.draftBag) === JSON.stringify(['scatter']) && fallback.weaponId === 'spark' && fallback.powerId === 'battery' && JSON.stringify(fallback.trialSlots) === JSON.stringify(['pulse', 'triple', null, null]) && fallback.roots === 1, JSON.stringify(fallback))
await page.keyboard.press('Tab')
await page.waitForTimeout(350)
const back2 = await page.evaluate(() => ({
  borrowBtn: document.querySelector('#yxh-asm-borrow')?.textContent?.trim() ?? '',
  slot0: document.querySelector('#yxh-modal .yxh-chip-slot[data-slot="0"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
  slot0Borrow: !!document.querySelector('#yxh-modal .yxh-chip-slot[data-slot="0"]')?.className.includes('borrow'),
}))
check('⑥ 商店直试返回：编辑器显示 run 的真实构筑（无借用芯片、按钮为「借用」）', back2.borrowBtn.includes('借用') && !back2.borrowBtn.includes('归还') && back2.slot0.includes('脉冲弹') && !back2.slot0Borrow, JSON.stringify(back2))

console.log('\nERRORS:', JSON.stringify(errors.slice(0, 10), null, 1))
const failed = results.filter(r => !r.ok)
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`)
if (failed.length) console.log('FAILED:', failed.map(f => f.name).join(' | '))
await browser.close()
server.close()
process.exit(failed.length || errors.length ? 1 : 0)
