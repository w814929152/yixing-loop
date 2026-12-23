// Day3 奇物收官验收（离线单页，真实 Chrome）：
// 12 件奇物池领取不重复 → 集齐后奇物门转 +1 碎片 → 1280×720 / 960×540 HUD·重组页·结算页布局边界。
// 运行前需已 npm run offline 生成 dist/遗星回路-离线版.html。
import {chromium} from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import {fileURLToPath, pathToFileURL} from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const file = path.join(root, 'dist', '遗星回路-离线版.html')
if (!fs.existsSync(file)) throw new Error('缺 dist/遗星回路-离线版.html，请先 npm run offline')
const chrome = [
  process.env.YXH_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean).find(p => fs.existsSync(p))
if (!chrome) throw new Error('未找到 Chrome/Edge 可执行文件')

const results = []
const check = (name, ok, detail = '') => {
  results.push({name, ok: !!ok})
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

const browser = await chromium.launch({executablePath: chrome, headless: true, args: ['--mute-audio']})
const url = pathToFileURL(file).href

async function boot(viewport) {
  const page = await browser.newPage({viewport})
  const errors = []
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()) })
  page.on('pageerror', e => errors.push('pageerror: ' + (e.stack || e.message)))
  await page.goto(url, {waitUntil: 'load'})
  await page.waitForSelector('#yxh-start-btn', {timeout: 15000})
  await page.locator('#yxh-start-btn').click()
  await page.waitForTimeout(400)
  return {page, errors}
}

// 1) 奇物池：同种子/房号下连续领 12 次不重复，集齐后 pickCurio 返回 null，奇物门 +1 碎片
{
  const {page, errors} = await boot({width: 1280, height: 720})
  const pool = await page.evaluate(() => {
    const g = window.__YIXING_GAME__
    g.run.curios = []
    const order = []
    for (let i = 0; i < 20; i++) {
      const c = g.pickCurio()
      if (!c) break
      order.push(c.id)
      g.run.curios.push(c.id)
    }
    return {order, after: g.pickCurio(), count: order.length}
  })
  check('奇物池：连续领取 12 件且无重复', pool.count === 12 && new Set(pool.order).size === 12, JSON.stringify(pool.order))
  check('奇物池：集齐后 pickCurio 无候选', pool.after === null, JSON.stringify(pool.after))
  const sub = await page.evaluate(() => {
    const g = window.__YIXING_GAME__
    g.run.fragments = 0
    const curiosBefore = g.run.curios.length
    g.enterDoor({kind: 'relic', label: '奇物', nextIndex: g.run.roomIndex + 1, unlocked: true})
    return {fragments: g.run.fragments, curiosBefore, curiosAfter: g.run.curios.length, idx: g.run.roomIndex}
  })
  check('奇物池：已集齐后进奇物门 +1 碎片、不重复发奇物', sub.fragments === 1 && sub.curiosAfter === 12 && sub.curiosBefore === 12, JSON.stringify(sub))
  check('奇物池：无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '))
  await page.close()

  // 11 件时进奇物门：给最后一件，不加碎片
  const p2 = await boot({width: 1280, height: 720})
  const partial = await p2.page.evaluate((lastId) => {
    const g = window.__YIXING_GAME__
    const all = []
    g.run.curios = []
    for (let i = 0; i < 20; i++) { const c = g.pickCurio(); if (!c) break; all.push(c.id); g.run.curios.push(c.id) }
    g.run.curios = all.filter(id => id !== lastId)
    g.run.fragments = 0
    g.enterDoor({kind: 'relic', label: '奇物', nextIndex: g.run.roomIndex + 1, unlocked: true})
    return {owned: g.run.curios.length, gotLast: g.run.curios.includes(lastId), fragments: g.run.fragments}
  }, pool.order[11])
  check('奇物池：已有 11 件时奇物门补最后一件且不加碎片', partial.owned === 12 && partial.gotLast && partial.fragments === 0, JSON.stringify(partial))
  await p2.page.close()
}

// 2) 布局：HUD / 重组页 / 结算页在 720p 与 540p 下 12 件奇物 + AI 图标
for (const vp of [{width: 1280, height: 720}, {width: 960, height: 540}]) {
  const {page, errors} = await boot(vp)
  // 取 12 件 id
  const ids = await page.evaluate(() => {
    const g = window.__YIXING_GAME__
    g.run.curios = []
    const out = []
    for (let i = 0; i < 20; i++) { const c = g.pickCurio(); if (!c) break; out.push(c.id); g.run.curios.push(c.id) }
    g.refreshHud(true)
    return out
  })
  await page.waitForTimeout(200)
  const tag = `${vp.width}x${vp.height}`
  const hud = await page.evaluate(() => {
    const badges = [...document.querySelectorAll('.yxh-hud-tl .yxh-curio-badge')]
    const imgs = badges.map(b => b.querySelector('img'))
    const rect = document.querySelector('.yxh-hud-tl')?.getBoundingClientRect()
    return {
      count: badges.length,
      imgsOk: badges.length === 12 && imgs.every(i => (i?.naturalWidth ?? 0) > 0 && (i.getAttribute('src') ?? '').startsWith('data:image/png')),
      rect: rect && {l: rect.left, t: rect.top, r: rect.right, b: rect.bottom},
      inViewport: !!rect && rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight,
      noHScroll: document.documentElement.scrollWidth <= innerWidth,
    }
  })
  check(`HUD ${tag}：12 件奇物 AI PNG 全加载、不越界、无横向滚动`, hud.count === 12 && hud.imgsOk && hud.inViewport && hud.noHScroll, JSON.stringify(hud))

  await page.keyboard.press('Tab')
  await page.waitForTimeout(400)
  const asm = await page.evaluate(() => {
    const assembly = document.querySelector('.yxh-assembly')
    const badges = [...document.querySelectorAll('.yxh-asm-curios .yxh-curio-badge')]
    const imgs = badges.map(b => b.querySelector('img'))
    const commit = document.querySelector('#yxh-asm-commit')?.getBoundingClientRect()
    const cancel = document.querySelector('#yxh-asm-cancel')?.getBoundingClientRect()
    const trial = document.querySelector('#yxh-asm-trial')?.getBoundingClientRect()
    const foot = document.querySelector('.yxh-assembly-foot')?.getBoundingClientRect()
    const maxScroll = assembly ? assembly.scrollHeight - assembly.clientHeight : -1
    const r = {count: badges.length, imgsOk: badges.length === 12 && imgs.every(i => (i?.naturalWidth ?? 0) > 0 && (i.getAttribute('src') ?? '').startsWith('data:image/png'))}
    if (assembly) {
      const before = {scrollTop: assembly.scrollTop}
      assembly.scrollTop = assembly.scrollHeight
      const fr = document.querySelector('.yxh-assembly-foot')?.getBoundingClientRect()
      const bs = badges.map(b => b.getBoundingClientRect())
      r.scrolled = {
        maxScroll,
        allCuriosAboveFoot: fr ? bs.every(x => x.bottom <= fr.top + 1) : false,
        footVisibleAfterScroll: fr ? fr.bottom <= innerHeight + 1 && fr.top >= 0 : false,
      }
      assembly.scrollTop = before.scrollTop
    }
    const visibleIn = (x) => !!x && x.top >= 0 && x.bottom <= innerHeight && x.left >= 0 && x.right <= innerWidth
    return {
      ...r,
      commitVisible: visibleIn(commit),
      cancelVisible: visibleIn(cancel),
      trialVisible: visibleIn(trial),
      footVisible: !!foot && foot.bottom <= innerHeight && foot.top >= 0,
      noHScroll: document.documentElement.scrollWidth <= innerWidth,
      hasScroll: maxScroll > 0,
    }
  })
  check(`重组页 ${tag}：12 件奇物 AI PNG 显示、确认提交/试射/取消在视口内可见`, asm.count === 12 && asm.imgsOk && asm.commitVisible && asm.cancelVisible && asm.trialVisible && asm.footVisible && asm.noHScroll, JSON.stringify(asm))
  if (asm.hasScroll) {
    check(`重组页 ${tag}：滚动到底后奇物全在吸底页脚上方可见`, asm.scrolled?.allCuriosAboveFoot && asm.scrolled?.footVisibleAfterScroll, JSON.stringify(asm.scrolled))
  }

  const end = await page.evaluate(() => {
    const g = window.__YIXING_GAME__
    g.onVictory()
    return true
  })
  await page.waitForTimeout(300)
  const endInfo = await page.evaluate(() => {
    const badges = [...document.querySelectorAll('.yxh-end-curios .yxh-curio-badge')]
    const imgs = badges.map(b => b.querySelector('img'))
    const btn = document.querySelector('#yxh-restart-btn')?.getBoundingClientRect()
    const hero = document.querySelector('.yxh-hero')?.getBoundingClientRect()
    return {
      count: badges.length,
      imgsOk: badges.length === 12 && imgs.every(i => (i?.naturalWidth ?? 0) > 0),
      btnVisible: !!btn && btn.top >= 0 && btn.bottom <= innerHeight && btn.left >= 0 && btn.right <= innerWidth,
      heroInViewport: !!hero && hero.top >= 0 && hero.bottom <= innerHeight && hero.left >= 0 && hero.right <= innerWidth,
      noHScroll: document.documentElement.scrollWidth <= innerWidth,
    }
  })
  check(`结算页 ${tag}：12 件奇物 AI PNG + 重新出击按钮可见`, endInfo.count === 12 && endInfo.imgsOk && endInfo.btnVisible && endInfo.heroInViewport && endInfo.noHScroll, JSON.stringify(endInfo))
  check(`布局 ${tag}：无控制台错误`, errors.length === 0, errors.slice(0, 3).join(' | '))
  await page.close()
}

await browser.close()
const failed = results.filter(r => !r.ok)
console.log(`\nCURIOS VERIFY SUMMARY: ${results.length - failed.length}/${results.length} passed`)
if (failed.length) { console.log('FAILED: ' + failed.map(f => f.name).join(' | ')); process.exit(1) }
