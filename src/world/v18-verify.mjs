import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const shotsDir = path.join(root, 'shots', 'hajimi')
fs.mkdirSync(shotsDir, {recursive: true})

const watchdog = setTimeout(() => {
  console.error('[TIMEOUT] v18-verify exceeded 60s watchdog')
  process.exit(2)
}, 60_000)
watchdog.unref()

const checks = []
const consoleErrors = []
const check = (name, ok, detail = '') => {
  checks.push({name, ok: !!ok, detail})
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ' — ' + detail : ''}`)
}

const harnessHtml = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>v1.8 Verify Harness</title>
  <style>
    html, body { margin: 0; padding: 0; width: 960px; height: 540px; overflow: hidden; background: #07030f; }
    #stage { position: relative; width: 960px; height: 540px; }
    #game { width: 960px; height: 540px; display: block; }
  </style>
</head>
<body>
  <div id="stage"><canvas id="game" width="960" height="540"></canvas></div>
  <script type="module">
    import {initUI, updateHud, openAssembly, openShop} from '/src/ui/index.ts'
    import {createRoom, renderWorld} from '/src/world/index.ts'
    import {createFxSystem} from '/src/fx/index.ts'
    import {powerForPlatform} from '/src/contracts.ts'
    import {attackCost, compileLoadout, createChipRuntime, modifierMultiplier} from '/src/core/chips/index.ts'
    import {BAG_CAPACITY} from '/src/core/inventory.ts'

    const CHIPS = {
      pulse: {id: 'pulse', name: '脉冲弹', kind: 'emit', provides: ['projectile']},
      scatter: {id: 'scatter', name: '散射弹', kind: 'emit', provides: ['projectile']},
      laser: {id: 'laser', name: '贯穿激光', kind: 'emit', provides: ['beam']},
      blade: {id: 'blade', name: '旋转飞刃', kind: 'emit', provides: ['projectile', 'disc']},
      triple: {id: 'triple', name: '三重', kind: 'mod', count: 3},
      track: {id: 'track', name: '追踪', kind: 'mod', requires: ['projectile']},
      blast: {id: 'blast', name: '爆裂', kind: 'mod', provides: ['explosion']},
      amp: {id: 'amp', name: '增幅', kind: 'mod', requires: ['explosion']},
      hit: {id: 'hit', name: '命中触发', kind: 'trigger', trigger: 'hit'},
      expire: {id: 'expire', name: '消散触发', kind: 'trigger', trigger: 'expire'},
      returnWall: {id: 'returnWall', name: '撞墙折返', kind: 'trigger', trigger: 'wall'},
      loop: {id: 'loop', name: '回流', kind: 'loop'},
    }
    const chip = (id) => ({...CHIPS[id], requires: CHIPS[id].requires ? [...CHIPS[id].requires] : undefined, provides: CHIPS[id].provides ? [...CHIPS[id].provides] : undefined})

    const PLATFORMS = [
      {id: 'spark', name: '星火平台', attackSummary: '高速充能 · 4槽', fireRateText: '130ms', capacityText: '100', recoveryText: '快回充', slotCount: 4, owned: true},
      {id: 'dawn', name: '破晓平台', attackSummary: '弹匣平台 · 5槽', fireRateText: '165ms', capacityText: '12发', recoveryText: 'R换弹', slotCount: 5, owned: true},
      {id: 'spin', name: '旋星平台', attackSummary: '大容慢充 · 6槽', fireRateText: '250ms', capacityText: '160', maxCapacity: 160, recoveryText: '慢回充', slotCount: 6, owned: true},
      {id: 'void', name: '虚空平台', attackSummary: '散热平台 · 5槽', fireRateText: '200ms', capacityText: '100%', recoveryText: 'R排热', slotCount: 5, owned: true},
    ]

    const stage = document.getElementById('stage')
    const ctx = document.getElementById('game').getContext('2d')
    const fx = createFxSystem()
    const room = createRoom(20261221, 1, 0)
    renderWorld(ctx, {room: {...room, enemies: [], hazards: [], doorOptions: [], exits: []}, timeMs: 800, fx, player: {x: 240, y: 272, angle: 0, hp: 100, maxHp: 100}})

    let lastCommit = null
    initUI(stage, {onCommit: (snap) => { lastCommit = snap }})

    window.__V18__ = {
      powerForPlatform, attackCost, modifierMultiplier,
      getLastCommit: () => lastCommit,
      resetCb: () => { lastCommit = null },
      updateHud,
      openAsm(slotIds, weaponId = 'spark', bagIds = [], extraMeta = {}) {
        const plat = PLATFORMS.find(p => p.id === weaponId) ?? PLATFORMS[0]
        const slots = Array.from({length: plat.slotCount}, (_, i) => (slotIds[i] ? chip(slotIds[i]) : null))
        const bag = bagIds.map(id => chip(id))
        openAssembly(
          {weaponId, powerId: powerForPlatform(weaponId), slots, bag},
          {weaponId, weapons: PLATFORMS, bagCapacity: extraMeta.bagCapacity ?? BAG_CAPACITY, ...extraMeta}
        )
      },
      openShopDupTest() {
        openShop({
          title: '废弃维修站 · 平台合成',
          fragments: 10,
          items: [
            {id: 'heal', name: '应急修复', desc: '回复 30 生命', cost: 2},
            {id: 'chip', name: '随机芯片', desc: '获得随机芯片放入背包', cost: 3},
          ],
          recipes: [
            {id: 'spark:battery', name: '星火平台 × 充能电池', emitter: 'spark', board: 'battery', desc: '130ms · 4槽 · 快回充', cost: 0, canForge: true, active: true},
            {id: 'spark:magazine', name: '星火平台 × 弹匣', emitter: 'spark', board: 'magazine', desc: '旧重复组合', cost: 0, canForge: true},
            {id: 'dawn:magazine', name: '破晓平台 × 弹匣', emitter: 'dawn', board: 'magazine', desc: '165ms · 5槽 · R换弹', cost: 0, canForge: true},
            {id: 'dawn:heat', name: '破晓平台 × 散热核心', emitter: 'dawn', board: 'heat', desc: '旧重复组合', cost: 0, canForge: true},
            {id: 'spin:battery', name: '旋星平台 × 充能电池', emitter: 'spin', board: 'battery', desc: '250ms · 6槽 · 大容量慢回充', cost: 0, canForge: true},
            {id: 'void:heat', name: '虚空平台 × 散热核心', emitter: 'void', board: 'heat', desc: '200ms · 5槽 · R排热', cost: 0, canForge: true},
          ],
        })
      },
      compileAndRun(slotIds, weaponId = 'spark') {
        const slots = slotIds.map(id => (id ? chip(id) : null))
        const graph = compileLoadout(slots, weaponId)
        const shots = []
        const rt = createChipRuntime({spawn: s => shots.push(s), spend: () => true, active: () => shots.length, overload: () => {}}, 1)
        rt.cast(graph, {x: 0, y: 0}, 0)
        const first = shots.slice()
        first.forEach((s, i) => rt.trigger(s, 'hit', {x: 100 + i, y: 0}, 0))
        return {
          powerId: graph.powerId,
          castCost: graph.castCost,
          links: graph.links.map(l => [l.from, l.to, l.kind]),
          errors: graph.errors,
          skipped: graph.skipped,
          ids: shots.map(s => s.node.chip.id),
          originTypes: shots.map(s => s.originType),
        }
      },
    }
    window.__V18_READY__ = true
  </script>
</body>
</html>`

const server = await createServer({
  root,
  logLevel: 'error',
  plugins: [
    {
      name: 'v18-harness',
      configureServer(srv) {
        srv.middlewares.use(async (req, res, next) => {
          if (req.url === '/favicon.ico') {
            res.statusCode = 204
            res.end()
            return
          }
          if (req.url === '/v18-harness.html') {
            const html = await srv.transformIndexHtml(req.url, harnessHtml)
            res.setHeader('Content-Type', 'text/html; charset=utf-8')
            res.end(html)
            return
          }
          next()
        })
      },
    },
  ],
  server: {host: '127.0.0.1', port: 41000 + Math.floor(Math.random() * 8000), strictPort: false, hmr: false, watch: null},
})
await server.listen()
const baseUrl = `http://127.0.0.1:${server.httpServer.address().port}`

let browser
try {
  browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
    args: ['--mute-audio', '--disable-gpu-sandbox'],
  })
  const page = await browser.newPage({viewport: {width: 960, height: 540}})
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()) })
  page.on('pageerror', err => consoleErrors.push(String(err)))

  await page.goto(`${baseUrl}/v18-harness.html`, {waitUntil: 'networkidle'})
  await page.waitForFunction(() => window.__V18_READY__ === true, null, {timeout: 10_000})

  // 1. 4-slot spark Order A: [triple, pulse, hit, scatter]
  await page.evaluate(() => window.__V18__.openAsm(['triple', 'pulse', 'hit', 'scatter'], 'spark'))
  await page.waitForTimeout(120)
  const uiA = await page.evaluate(() => {
    const rt = window.__V18__.compileAndRun(['triple', 'pulse', 'hit', 'scatter'], 'spark')
    return {
      slotCount: document.querySelectorAll('.yxh-slots-row .yxh-chip-slot').length,
      powerSwitchCount: document.querySelectorAll('[data-power-id]').length,
      costText: document.querySelector('#yxh-cast-cost')?.textContent ?? '',
      linkCount: document.querySelectorAll('#yxh-link-svg .yxh-link-path').length,
      modLinksFrom0: document.querySelectorAll('#yxh-link-svg .yxh-link-path[data-link-kind="mod"]').length,
      ...rt,
    }
  })
  check(
    '4槽 spark 三重在首位：持续覆盖脉冲+散射（3 pulse + 9 scatter = 12发，2条mod线，成本24电量，无供能切换）',
    uiA.slotCount === 4 &&
      uiA.powerSwitchCount === 0 &&
      uiA.costText === '主射成本：24 / 100 电量' &&
      uiA.modLinksFrom0 === 2 &&
      uiA.linkCount === 4 &&
      uiA.ids.length === 12 &&
      uiA.ids.filter(id => id === 'pulse').length === 3 &&
      uiA.ids.filter(id => id === 'scatter').length === 9,
    JSON.stringify({slotCount: uiA.slotCount, costText: uiA.costText, linkCount: uiA.linkCount, modLinksFrom0: uiA.modLinksFrom0, totalShots: uiA.ids.length})
  )
  await page.screenshot({path: path.join(shotsDir, 'v18-4slot-triple-first.png')})

  // Inspector cost check (hover pulse -> 基础消耗：4, hover triple -> 消耗倍率：×2)
  await page.hover('.yxh-slots-row [data-slot="1"]')
  const pulseTip = await page.textContent('#yxh-chip-inspector')
  await page.hover('.yxh-slots-row [data-slot="0"]')
  const tripleTip = await page.textContent('#yxh-chip-inspector')
  check(
    '检查器复用 attackCost/modifierMultiplier 显示消耗',
    (pulseTip ?? '').includes('基础消耗：4') && (tripleTip ?? '').includes('消耗倍率：×2'),
    `${pulseTip} | ${tripleTip}`
  )

  // 2. UI click move triple after hit -> Order B: [pulse, hit, triple, scatter]
  await page.click('.yxh-slots-row [data-slot="0"]')
  await page.click('.yxh-slots-row [data-slot="2"]')
  await page.click('.yxh-slots-row [data-slot="0"]')
  await page.click('.yxh-slots-row [data-slot="1"]')
  await page.waitForTimeout(120)
  const uiB = await page.evaluate(() => {
    const rt = window.__V18__.compileAndRun(['pulse', 'hit', 'triple', 'scatter'], 'spark')
    return {
      names: Array.from({length: 4}, (_, i) => document.querySelector(`.yxh-slots-row [data-slot="${i}"] .yxh-chip-name`)?.textContent ?? ''),
      costText: document.querySelector('#yxh-cast-cost')?.textContent ?? '',
      linkCount: document.querySelectorAll('#yxh-link-svg .yxh-link-path').length,
      doneSteps: document.querySelectorAll('.yxh-guide-step.done').length,
      ...rt,
    }
  })
  check(
    '4槽 spark 三重在触发后：仅修饰散射（1 pulse + 3 scatter = 4发，成本20电量，引导3/3）',
    uiB.names.join(',') === '脉冲弹,命中触发,三重,散射弹' &&
      uiB.costText === '主射成本：20 / 100 电量' &&
      uiB.linkCount === 3 &&
      uiB.doneSteps === 3 &&
      uiB.ids.length === 4,
    JSON.stringify({names: uiB.names, costText: uiB.costText, linkCount: uiB.linkCount, doneSteps: uiB.doneSteps, totalShots: uiB.ids.length})
  )
  await page.screenshot({path: path.join(shotsDir, 'v18-4slot-triple-after-hit.png')})

  // 3. Partial skip vs full invalid
  await page.evaluate(() => window.__V18__.openAsm(['track', 'pulse', 'hit', 'laser'], 'spark'))
  await page.waitForTimeout(120)
  const partSkip = await page.evaluate(() => ({
    inactiveCount: document.querySelectorAll('.yxh-slots-row .yxh-chip-slot.inactive').length,
    partialIdx: Array.from(document.querySelectorAll('.yxh-slots-row .yxh-chip-slot.partial')).map(e => Number(e.getAttribute('data-slot'))),
    partialTag: document.querySelector('.yxh-slot-partial-tag')?.textContent ?? '',
    skipArcCount: document.querySelectorAll('#yxh-link-svg .yxh-skip-path').length,
    errText: document.querySelector('.yxh-error-list')?.textContent ?? '',
  }))
  check(
    '部分跳过：追踪对脉冲有效、对激光跳过（不灰显，标「跳槽4」与琥珀点线弧）',
    partSkip.inactiveCount === 0 &&
      JSON.stringify(partSkip.partialIdx) === '[0]' &&
      partSkip.partialTag.includes('4') &&
      partSkip.skipArcCount === 1 &&
      partSkip.errText.includes('部分跳过') &&
      partSkip.errText.includes('飞行弹丸'),
    JSON.stringify(partSkip)
  )
  await page.screenshot({path: path.join(shotsDir, 'v18-partial-skip.png')})

  await page.evaluate(() => window.__V18__.openAsm(['track', 'laser'], 'spark'))
  await page.waitForTimeout(100)
  const fullInv = await page.evaluate(() => ({
    inactiveIdx: Array.from(document.querySelectorAll('.yxh-slots-row .yxh-chip-slot.inactive')).map(e => Number(e.getAttribute('data-slot'))),
    partialCount: document.querySelectorAll('.yxh-slots-row .yxh-chip-slot.partial').length,
    errText: document.querySelector('.yxh-error-list')?.textContent ?? '',
  }))
  check(
    '完全无效：仅追踪+激光进 errors 灰显标「无效」',
    JSON.stringify(fullInv.inactiveIdx) === '[0]' && fullInv.partialCount === 0 && fullInv.errText.includes('完全无效'),
    JSON.stringify(fullInv)
  )
  await page.screenshot({path: path.join(shotsDir, 'v18-full-invalid.png')})

  // 4. Platform fixed power, slot counts, cost units, shrink & undo, bag full cancel
  await page.evaluate(() => window.__V18__.openAsm(['pulse', 'scatter', null, null], 'spark'))
  await page.waitForTimeout(80)
  const seq = []
  for (const id of ['dawn', 'spin', 'void', 'spark']) {
    await page.click(`[data-weapon-id="${id}"]`)
    await page.waitForTimeout(60)
    const info = await page.evaluate(() => ({
      slots: document.querySelectorAll('.yxh-slots-row .yxh-chip-slot').length,
      power: document.querySelector('#yxh-gun-anchor .yxh-gun-power')?.textContent ?? '',
      cost: document.querySelector('#yxh-cast-cost')?.textContent ?? '',
    }))
    seq.push({id, ...info})
  }
  const seqOk =
    seq[0].slots === 5 && seq[0].power === '弹匣' && seq[0].cost.endsWith('发') &&
    seq[1].slots === 6 && seq[1].power === '充能电池' && seq[1].cost.endsWith('电量') &&
    seq[2].slots === 5 && seq[2].power === '散热核心' && seq[2].cost.endsWith('热量') &&
    seq[3].slots === 4 && seq[3].power === '充能电池' && seq[3].cost.endsWith('电量')
  check('四平台固定供能/槽位/主射成本单位联动正确', seqOk, JSON.stringify(seq))

  // Shrink spin(6) -> spark(4) with chips in slots 4,5
  await page.evaluate(() => window.__V18__.openAsm(['pulse', null, null, null, 'triple', 'laser'], 'spin'))
  await page.click('[data-weapon-id="spark"]')
  await page.waitForTimeout(60)
  const shrunk = await page.evaluate(() => ({
    slots: document.querySelectorAll('.yxh-slots-row .yxh-chip-slot').length,
    bag: document.querySelectorAll('[data-bag]').length,
  }))
  await page.click('#yxh-asm-undo')
  const undoneSlots = await page.evaluate(() => document.querySelectorAll('.yxh-slots-row .yxh-chip-slot').length)
  check('spin(6)→spark(4) 缩容退包并支持撤销还原', shrunk.slots === 4 && shrunk.bag === 2 && undoneSlots === 6, JSON.stringify({...shrunk, undoneSlots}))

  // Bag full blocks shrink
  await page.evaluate(() => window.__V18__.openAsm(['pulse', null, null, null, 'triple', 'laser'], 'spin', ['scatter'], {bagCapacity: 2}))
  await page.click('[data-weapon-id="spark"]')
  await page.waitForTimeout(60)
  const blocked = await page.evaluate(() => ({
    slots: document.querySelectorAll('.yxh-slots-row .yxh-chip-slot').length,
    banner: document.querySelector('#yxh-banner')?.textContent ?? '',
  }))
  check('背包满时取消缩容换平台并提示', blocked.slots === 6 && blocked.banner.includes('背包空间不足'), JSON.stringify(blocked))

  // 5. Shop 1 entry per platform
  await page.evaluate(() => window.__V18__.openShopDupTest())
  await page.waitForTimeout(100)
  const shop = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('[data-shop-platform]'))
    return {
      count: rows.length,
      keys: rows.map(r => r.getAttribute('data-shop-platform')),
      hasFixedTag: rows.every(r => (r.textContent ?? '').includes('固定：')),
    }
  })
  check('商店按平台严格每平台一项并显示固定供能', shop.count === 4 && shop.hasFixedTag, JSON.stringify(shop))
  await page.screenshot({path: path.join(shotsDir, 'v18-shop-4platforms.png')})

  // 6. Multi-root non-summed cost vs real platform capacity overcap block
  await page.evaluate(() => window.__V18__.openAsm(['triple', 'laser', 'laser', 'pulse'], 'dawn'))
  await page.waitForTimeout(100)
  const dawnMulti = await page.evaluate(() => ({
    costText: document.querySelector('#yxh-cast-cost')?.textContent ?? '',
    hasWarn: document.querySelector('#yxh-cast-cost')?.classList.contains('warn') ?? false,
    orders: Array.from(document.querySelectorAll('.yxh-slot-order-tag')).map(e => e.textContent?.trim() ?? ''),
    rotVisible: !!document.querySelector('#yxh-rotation-bar'),
    commitDisabled: document.querySelector('#yxh-asm-commit')?.disabled ?? true,
  }))
  check(
    '破晓三独立主射不合并合计（6 → 6 → 2 / 12 发，非超容可提交）',
    dawnMulti.costText === '主射成本：6 → 6 → 2 / 12 发' &&
      !dawnMulti.hasWarn &&
      JSON.stringify(dawnMulti.orders) === '["第1枪","第2枪","第3枪"]' &&
      dawnMulti.rotVisible &&
      !dawnMulti.commitDisabled,
    JSON.stringify(dawnMulti)
  )

  // Real overcap aligned with tests/run.test.ts: dawn (12) + [triple, triple, blast, laser, pulse] = [18, 6] > 12
  await page.evaluate(() => window.__V18__.openAsm(['triple', 'triple', 'blast', 'laser', 'pulse'], 'dawn'))
  await page.waitForTimeout(100)
  const overcap = await page.evaluate(() => ({
    costText: document.querySelector('#yxh-cast-cost')?.textContent ?? '',
    hasWarn: document.querySelector('#yxh-cast-cost')?.classList.contains('warn') ?? false,
    errText: document.querySelector('.yxh-error-list')?.textContent ?? '',
    commitDisabled: document.querySelector('#yxh-asm-commit')?.disabled ?? false,
    overOrderCount: document.querySelectorAll('.yxh-slot-order-tag.over').length,
  }))
  await page.screenshot({path: path.join(shotsDir, 'v18-overcap-blocked.png')})
  // Right-click remove 1 triple (slot 0) -> [9, 3] <= 12 -> commit unlocks
  await page.click('.yxh-slots-row [data-slot="0"]', {button: 'right'})
  await page.waitForTimeout(80)
  const afterDrop = await page.evaluate(() => ({
    costText: document.querySelector('#yxh-cast-cost')?.textContent ?? '',
    commitDisabled: document.querySelector('#yxh-asm-commit')?.disabled ?? true,
  }))
  check(
    '破晓真实过载拦截（18 → 6 / 12 发禁提交并指明第1枪）且卸下一枚三重后恢复可提交（9 → 3）',
    overcap.costText === '主射成本：18 → 6 / 12 发' &&
      overcap.hasWarn &&
      overcap.errText.includes('超满容量无法开火') &&
      overcap.errText.includes('第1枪') &&
      overcap.overOrderCount === 1 &&
      overcap.commitDisabled &&
      afterDrop.costText === '主射成本：9 → 3 / 12 发' &&
      !afterDrop.commitDisabled,
    JSON.stringify({overcap, afterDrop})
  )

  // 7. Borrowed trial triple must NOT falsely block commit when real loadout fits (9/12)
  await page.evaluate(() => {
    window.__V18__.resetCb()
    window.__V18__.openAsm([null, 'triple', 'blast', 'laser'], 'dawn')
  })
  await page.click('#yxh-asm-borrow')
  await page.click('[data-bag="0"]')
  await page.click('.yxh-slots-row [data-slot="0"]')
  await page.waitForTimeout(80)
  const borrowOvercap = await page.evaluate(() => ({
    costText: document.querySelector('#yxh-cast-cost')?.textContent ?? '',
    errText: document.querySelector('.yxh-error-list')?.textContent ?? '',
    commitDisabled: document.querySelector('#yxh-asm-commit')?.disabled ?? true,
  }))
  await page.click('#yxh-asm-commit')
  await page.waitForTimeout(80)
  const borrowCommit = await page.evaluate(() => window.__V18__.getLastCommit())
  check(
    '试射借用三重预览超容量不误阻提交（18/12 预览，提交自动剥离回 9/12）',
    borrowOvercap.costText === '主射成本：18 / 12 发' &&
      borrowOvercap.errText.includes('自动归还借用芯片') &&
      !borrowOvercap.commitDisabled &&
      borrowCommit?.slots?.filter(Boolean).length === 3 &&
      borrowCommit?.bag?.length === 0,
    JSON.stringify({borrowOvercap, committedSlots: borrowCommit?.slots?.filter(Boolean).length, committedBag: borrowCommit?.bag?.length})
  )

  // 8. Multi-root rotation bar, trigger payload role, breakdown non-sum wording, partial-skip coexistence, wall trigger label, 960x540 bounds
  await page.evaluate(() => window.__V18__.openAsm(['pulse', 'hit', 'scatter', 'blade'], 'spark'))
  await page.waitForTimeout(100)
  const commitFit = await page.evaluate(() => {
    const commitRect = document.querySelector('#yxh-asm-commit')?.getBoundingClientRect()
    return {
      commitInViewport: !!commitRect && commitRect.bottom <= 540,
      commitBottom: Math.round(commitRect?.bottom ?? -1),
    }
  })
  await page.click('#yxh-breakdown-toggle')
  await page.waitForTimeout(80)
  const rotUI = await page.evaluate(() => {
    const slotOrder = (i) => document.querySelector(`.yxh-slots-row [data-slot="${i}"] .yxh-slot-order-tag`)?.textContent?.trim() ?? ''
    const bdRect = document.querySelector('#yxh-asm-breakdown')?.getBoundingClientRect()
    return {
      costText: document.querySelector('#yxh-cast-cost')?.textContent ?? '',
      rotText: document.querySelector('#yxh-rotation-bar')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      bdText: document.querySelector('#yxh-asm-breakdown')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      bdHeight: Math.round(bdRect?.height ?? 0),
      slot0Order: slotOrder(0),
      slot2Order: slotOrder(2),
      slot3Order: slotOrder(3),
      ...({}),
    }
  })
  await page.hover('.yxh-slots-row [data-slot="0"]')
  const tipRoot0 = await page.textContent('#yxh-chip-inspector')
  await page.hover('.yxh-slots-row [data-slot="2"]')
  const tipChild2 = await page.textContent('#yxh-chip-inspector')
  await page.hover('.yxh-slots-row [data-slot="3"]')
  const tipRoot3 = await page.textContent('#yxh-chip-inspector')
  await page.screenshot({path: path.join(shotsDir, 'v18-multi-root-rotation.png')})
  check(
    '多主射轮换条/角标/检查器/明细（12 → 9 / 100 电量，触发跟父链，不叠加合计，960×540 不裁切）',
    rotUI.costText === '主射成本：12 → 9 / 100 电量' &&
      rotUI.slot0Order === '第1枪' &&
      rotUI.slot2Order === '' &&
      rotUI.slot3Order === '第2枪' &&
      rotUI.rotText.includes('脉冲弹') &&
      rotUI.rotText.includes('旋转飞刃') &&
      rotUI.rotText.includes('断供不切枪') &&
      rotUI.bdText.includes('不叠加为单枪合计') &&
      rotUI.bdHeight >= 60 &&
      (tipRoot0 ?? '').includes('第 1 枪主射') &&
      (tipChild2 ?? '').includes('触发子段') &&
      (tipRoot3 ?? '').includes('第 2 枪主射') &&
      commitFit.commitInViewport,
    JSON.stringify({rotUI: {...rotUI, rotText: rotUI.rotText.slice(0, 80), bdText: rotUI.bdText.slice(0, 90)}, commitFit, tipRoot0, tipChild2})
  )

  // Partial skip + rotation bar coexist
  await page.evaluate(() => window.__V18__.openAsm(['track', 'pulse', 'laser'], 'spark'))
  await page.waitForTimeout(80)
  const skipRot = await page.evaluate(() => ({
    rotVisible: !!document.querySelector('#yxh-rotation-bar'),
    partialCount: document.querySelectorAll('.yxh-slots-row .yxh-chip-slot.partial').length,
    errText: document.querySelector('.yxh-error-list')?.textContent ?? '',
  }))
  check(
    '部分跳槽与多主射轮换条共存不冲突',
    skipRot.rotVisible && skipRot.partialCount === 1 && skipRot.errText.includes('部分跳过'),
    JSON.stringify(skipRot)
  )

  // returnWall Chinese label in breakdown
  await page.evaluate(() => window.__V18__.openAsm(['laser', 'returnWall', 'scatter'], 'spark'))
  await page.waitForTimeout(80)
  const wallBd = await page.evaluate(() => document.querySelector('#yxh-asm-breakdown')?.textContent ?? '')
  check('消耗明细正确显示中文「撞墙」触发标签而非英文 wall', wallBd.includes('撞墙') && !/\bwall\b/i.test(wallBd), wallBd.slice(0, 120))

  check('浏览器控制台零报错', consoleErrors.length === 0, consoleErrors.join(' | '))
} finally {
  if (browser) await browser.close()
  await server.close()
}

const passed = checks.filter(c => c.ok).length
console.log(`\nSUMMARY: ${passed}/${checks.length} checks passed`)
if (passed !== checks.length) process.exit(1)
