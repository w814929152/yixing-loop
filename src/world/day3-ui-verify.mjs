import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const shotsDir = path.join(root, 'shots', 'hajimi', 'day3')
fs.mkdirSync(shotsDir, {recursive: true})

const watchdog = setTimeout(() => {
  console.error('[TIMEOUT] day3-ui-verify exceeded 60s watchdog')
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
  <title>Day 3 UI Verify Harness</title>
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #07030f; }
    #stage { position: relative; width: 100vw; height: 100vh; }
    #game { width: 100%; height: 100%; display: block; object-fit: cover; }
  </style>
</head>
<body>
  <div id="stage"><canvas id="game" width="960" height="540"></canvas></div>
  <script type="module">
    import {initUI, updateHud, openAssembly, closeAssembly, openShop} from '/src/ui/index.ts'
    import {createRoom, renderWorld} from '/src/world/index.ts'
    import {createFxSystem} from '/src/fx/index.ts'
    import {powerForPlatform} from '/src/contracts.ts'
    import {compileLoadout} from '/src/core/chips/index.ts'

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
      loop: {id: 'loop', name: '回流', kind: 'loop'},
    }
    const chip = (id) => ({
      ...CHIPS[id],
      requires: CHIPS[id].requires ? [...CHIPS[id].requires] : undefined,
      provides: CHIPS[id].provides ? [...CHIPS[id].provides] : undefined,
    })

    const PLATFORMS_10 = [
      {id: 'spark', name: '星火速射炮', attackSummary: '4→8槽 · 充能电池', fireRateText: '130ms', capacityText: '100', maxCapacity: 100, recoveryText: '25/s', slotCount: 4, maxSlots: 8, level: 0, maxLevel: 3, levelText: 'Lv.0', owned: true},
      {id: 'dawn', name: '破晓霰弹枪', attackSummary: '5→9槽 · 弹匣', fireRateText: '165ms', capacityText: '20发', maxCapacity: 20, recoveryText: '1.0s装填', slotCount: 9, maxSlots: 9, level: 3, maxLevel: 3, levelText: 'Lv.3', owned: true},
      {id: 'void', name: '虚空轨道炮', attackSummary: '5→9槽 · 散热核心', fireRateText: '200ms', capacityText: '130', maxCapacity: 130, recoveryText: '18/s', slotCount: 7, maxSlots: 9, level: 2, maxLevel: 3, levelText: 'Lv.2', owned: true},
      {id: 'spin', name: '旋星发射器', attackSummary: '6→10槽 · 大容电池', fireRateText: '250ms', capacityText: '250', maxCapacity: 250, recoveryText: '15/s', slotCount: 10, maxSlots: 10, level: 3, maxLevel: 3, levelText: 'Lv.3', owned: true},
    ]

    const stage = document.getElementById('stage')
    const ctx = document.getElementById('game').getContext('2d')
    const fx = createFxSystem()
    const room = createRoom(20261222, 2, 3)
    renderWorld(ctx, {room: {...room, enemies: [], hazards: [], doorOptions: [], exits: []}, timeMs: 800, fx, player: {x: 240, y: 380, angle: 0, hp: 100, maxHp: 100}})

    const events = {commits: [], trials: [], unlocks: [], expands: [], upgrades: [], forges: []}
    initUI(stage, {
      onCommit: (snap) => events.commits.push(snap),
      onTrial: (slots, context) => events.trials.push({slots, context}),
      onUnlockWeapon: (gunId) => events.unlocks.push(gunId),
      onExpandSlot: (gunId) => events.expands.push(gunId),
      onUpgradeWeapon: (gunId) => events.upgrades.push(gunId),
      onForge: (parts) => events.forges.push(parts),
    })

    window.__D3__ = {
      events,
      resetEvents() {
        events.commits = []; events.trials = []; events.unlocks = []; events.expands = []; events.upgrades = []; events.forges = []
      },
      compileCount(slotIds, weaponId = 'spin') {
        const g = compileLoadout(slotIds.map(id => (id ? chip(id) : null)), weaponId)
        return {links: g.links.length, shotCosts: g.shotCosts, errors: g.errors, skipped: g.skipped}
      },
      open10SlotAsm(slotIds, weaponId = 'spin', bagIds = [], extraMeta = {}) {
        const plat = PLATFORMS_10.find(p => p.id === weaponId) ?? PLATFORMS_10[3]
        const slots = Array.from({length: plat.slotCount}, (_, i) => (slotIds[i] ? chip(slotIds[i]) : null))
        const bag = bagIds.map(id => chip(id))
        openAssembly(
          {weaponId, powerId: powerForPlatform(weaponId), slots, bag},
          {weaponId, weapons: PLATFORMS_10, bagCapacity: extraMeta.bagCapacity ?? 12, ...extraMeta}
        )
      },
      reopenDraft(draft, extraMeta = {}) {
        openAssembly(draft, {weaponId: draft.weaponId ?? 'spin', weapons: PLATFORMS_10, bagCapacity: 12, ...extraMeta})
      },
      closeAsm: () => closeAssembly(),
      show10SlotHud(slotIds) {
        updateHud({
          hp: 100, maxHp: 100, energy: 210, maxEnergy: 250, fragments: 18,
          chapter: 2, roomIndex: 3, roomTitle: '锻炉运输场',
          weaponName: '旋星发射器 · 充能电池', weaponId: 'spin', powerId: 'battery',
          castCost: 29,
          slots: slotIds.map(id => (id ? chip(id) : null)),
          inactiveSlots: [],
          objectiveText: '波次 2/4',
        })
      },
      openDay3Shop() {
        openShop({
          title: '废弃维修站 · 平台解锁/扩槽/升级',
          fragments: 3,
          bagFree: 10,
          currentSlots: ['pulse', 'hit', 'scatter', null, null].map(id => (id ? chip(id) : null)),
          items: [
            {id: 'heal', name: '应急修复', desc: '回复 30 点生命。', cost: 2, kind: 'heal'},
          ],
          recipes: [
            {
              id: 'spark', name: '星火速射炮', emitter: 'spark', board: 'battery',
              desc: '高射速电池平台', cost: 0, canForge: true, owned: true, active: true,
              slotCount: 5, maxSlots: 8, level: 1, maxLevel: 3,
              maxCapacity: 100, intervalMs: 120,
              currentStatsText: '间隔 0.12 秒 · 容量 100 · 回充 18/秒',
              nextStatsText: '间隔 120→110ms · 回充 18→20/s',
              expand: {cost: 3, previewText: '5槽 → 6槽'},
              upgrade: {cost: 4, previewText: '间隔 120→110ms · 回充 18→20/s'},
            },
            {
              id: 'dawn', name: '破晓霰弹枪', emitter: 'dawn', board: 'magazine',
              desc: '弹匣平台', cost: 0, canForge: true, owned: true, active: false,
              slotCount: 9, maxSlots: 9, level: 3, maxLevel: 3,
              maxCapacity: 20, intervalMs: 165,
              currentStatsText: '间隔 0.165 秒 · 弹量 20 发 · 换弹 1.0 秒',
              expand: {maxed: true},
              upgrade: {maxed: true},
            },
            {
              id: 'void', name: '虚空轨道炮', emitter: 'void', board: 'heat',
              desc: '重型散热平台', cost: 4, canForge: false, owned: false, active: false,
              slotCount: 5, maxSlots: 9, level: 0, maxLevel: 3,
              maxCapacity: 100, intervalMs: 200,
              currentStatsText: '间隔 0.2 秒 · 热量上限 100 · 散热 12/秒',
              nextStatsText: '上限 100→115 · 散热 12→15/s',
              unlock: {cost: 4},
            },
            {
              id: 'spin', name: '旋星发射器', emitter: 'spin', board: 'battery',
              desc: '大容量慢充平台', cost: 3, canForge: false, owned: false, active: false,
              slotCount: 6, maxSlots: 10, level: 0, maxLevel: 3,
              maxCapacity: 160, intervalMs: 250,
              currentStatsText: '间隔 0.25 秒 · 容量 160 · 回充 8/秒',
              nextStatsText: '容量 160→180 · 回充 8→10/s',
              unlock: {cost: 3},
            },
          ],
        })
      },
    }
    window.__D3_READY__ = true
  </script>
</body>
</html>`

const server = await createServer({
  root,
  logLevel: 'error',
  plugins: [
    {
      name: 'day3-ui-harness',
      configureServer(srv) {
        srv.middlewares.use(async (req, res, next) => {
          if (req.url === '/favicon.ico') { res.statusCode = 204; res.end(); return }
          if (req.url === '/day3-harness.html') {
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

const CORE_10 = ['track', 'pulse', 'hit', 'laser', 'hit', 'blade', 'triple', 'scatter', 'hit', 'loop']

let browser
try {
  browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
    args: ['--mute-audio', '--disable-gpu-sandbox'],
  })
  const page = await browser.newPage({viewport: {width: 1280, height: 720}, deviceScaleFactor: 1})
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()) })
  page.on('pageerror', err => consoleErrors.push(String(err)))

  await page.goto(`${baseUrl}/day3-harness.html`, {waitUntil: 'networkidle'})
  await page.waitForFunction(() => window.__D3_READY__ === true, null, {timeout: 10_000})

  // ── 1. 10-slot assembly (Codex tests/day3-chips.test.ts) ──
  await page.evaluate((slots) => window.__D3__.open10SlotAsm(slots, 'spin'), CORE_10)
  await page.waitForTimeout(150)
  await page.click('#yxh-breakdown-toggle')
  await page.waitForTimeout(100)
  const asm10 = await page.evaluate((slots) => {
    const compiled = window.__D3__.compileCount(slots, 'spin')
    const wrapRect = document.querySelector('#yxh-slots-wrap')?.getBoundingClientRect()
    const slotEls = Array.from(document.querySelectorAll('.yxh-slots-row .yxh-chip-slot'))
    const allInside = wrapRect ? slotEls.every(el => {
      const r = el.getBoundingClientRect()
      return r.left >= wrapRect.left - 1 && r.right <= wrapRect.right + 1
    }) : false
    const orders = slotEls.map(el => el.querySelector('.yxh-slot-order-tag')?.textContent?.trim() ?? '')
    return {
      slotCount: slotEls.length,
      allInside,
      dense: document.querySelector('.yxh-slots-row')?.classList.contains('dense-slots') ?? false,
      anchorText: document.querySelector('#yxh-gun-anchor')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      costText: document.querySelector('#yxh-cast-cost')?.textContent ?? '',
      linkCount: document.querySelectorAll('#yxh-link-svg .yxh-link-path').length,
      loopLinks: document.querySelectorAll('#yxh-link-svg .yxh-link-path[data-link-kind="loop"]').length,
      skipLinks: document.querySelectorAll('#yxh-link-svg .yxh-skip-path').length,
      partialTag: document.querySelector('.yxh-slots-row [data-slot="0"] .yxh-slot-partial-tag')?.textContent ?? '',
      bdText: document.querySelector('#yxh-asm-breakdown')?.textContent ?? '',
      orders,
      compiled,
    }
  }, CORE_10)
  await page.screenshot({path: path.join(shotsDir, 'day3-10slot-assembly.png')})
  check(
    '10槽旋星重组与大跨度连线（29 → 20 / 250 电量，槽2第1枪/槽8第2枪，槽1跳槽4，回流弧10→8，无水平溢出）',
    asm10.slotCount === 10 &&
      asm10.allInside &&
      asm10.dense &&
      asm10.anchorText.includes('Lv.3') &&
      asm10.costText === '主射成本：29 → 20 / 250 电量' &&
      asm10.linkCount === asm10.compiled.links &&
      asm10.loopLinks === 1 &&
      asm10.skipLinks >= 1 &&
      asm10.partialTag.includes('4') &&
      asm10.orders[1] === '第1枪' &&
      asm10.orders[7] === '第2枪' &&
      asm10.bdText.includes('29') &&
      asm10.bdText.includes('20'),
    JSON.stringify({slotCount: asm10.slotCount, allInside: asm10.allInside, costText: asm10.costText, linkCount: asm10.linkCount, expectedLinks: asm10.compiled.links, loopLinks: asm10.loopLinks, skipLinks: asm10.skipLinks, order1: asm10.orders[1], order7: asm10.orders[7]})
  )

  // ── 2. Slot 9 & Slot 10 real click selection, swap, invalid hint & undo ──
  await page.click('.yxh-slots-row [data-slot="8"]')
  await page.click('.yxh-slots-row [data-slot="9"]')
  await page.waitForTimeout(120)
  const swap910 = await page.evaluate(() => ({
    slot8Name: document.querySelector('.yxh-slots-row [data-slot="8"] .yxh-chip-name')?.textContent?.trim() ?? '',
    slot9Name: document.querySelector('.yxh-slots-row [data-slot="9"] .yxh-chip-name')?.textContent?.trim() ?? '',
    slot8Inactive: document.querySelector('.yxh-slots-row [data-slot="8"]')?.classList.contains('inactive') ?? false,
    slot9Inactive: document.querySelector('.yxh-slots-row [data-slot="9"]')?.classList.contains('inactive') ?? false,
    errText: document.querySelector('.yxh-error-list')?.textContent ?? '',
  }))
  await page.screenshot({path: path.join(shotsDir, 'day3-10slot-invalid9-10.png')})
  await page.click('#yxh-asm-undo')
  await page.waitForTimeout(100)
  const afterUndo = await page.evaluate(() => ({
    costText: document.querySelector('#yxh-cast-cost')?.textContent ?? '',
    inactiveCount: document.querySelectorAll('.yxh-slots-row .yxh-chip-slot.inactive').length,
  }))
  check(
    '第9/第10槽点击换序触发无效提示，撤销恢复 29 → 20 无错',
    swap910.slot8Name.includes('回流') &&
      swap910.slot9Name.includes('命中触发') &&
      swap910.slot8Inactive &&
      swap910.slot9Inactive &&
      swap910.errText.includes('完全无效') &&
      afterUndo.costText === '主射成本：29 → 20 / 250 电量' &&
      afterUndo.inactiveCount === 0,
    JSON.stringify({swap910, afterUndo})
  )

  // ── 3. 10-slot HUD anti-overlap at 1280×720 and 960×540 ──
  await page.evaluate((slots) => {
    window.__D3__.closeAsm()
    window.__D3__.show10SlotHud(slots)
  }, CORE_10)
  await page.waitForTimeout(100)
  const hud1280 = await page.evaluate(() => {
    const bl = document.querySelector('.yxh-hud-bl')?.getBoundingClientRect()
    const bc = document.querySelector('.yxh-hud-bc')?.getBoundingClientRect()
    return {
      slots: document.querySelectorAll('.yxh-hud-bl .yxh-mini-slot').length,
      blRight: Math.round(bl?.right ?? 0),
      bcLeft: Math.round(bc?.left ?? 0),
      noOverlap: !!bl && !!bc && bl.right < bc.left,
    }
  })
  await page.screenshot({path: path.join(shotsDir, 'day3-10slot-hud.png')})

  await page.setViewportSize({width: 960, height: 540})
  await page.waitForTimeout(100)
  const hud960 = await page.evaluate(() => {
    const bl = document.querySelector('.yxh-hud-bl')?.getBoundingClientRect()
    const bc = document.querySelector('.yxh-hud-bc')?.getBoundingClientRect()
    return {
      blRight: Math.round(bl?.right ?? 0),
      bcLeft: Math.round(bc?.left ?? 0),
      noOverlap: !!bl && !!bc && bl.right < bc.left,
    }
  })
  await page.setViewportSize({width: 1280, height: 720})
  check(
    '10槽 HUD 在 1280×720 与 960×540 下均零重叠',
    hud1280.slots === 10 && hud1280.noOverlap && hud960.noOverlap,
    JSON.stringify({hud1280, hud960})
  )

  // ── 4. 10-slot -> 4-slot shrink overflow return, undo & bag-full block ──
  await page.evaluate((slots) => window.__D3__.open10SlotAsm(slots, 'spin', [], {bagCapacity: 12}), CORE_10)
  await page.click('[data-weapon-id="spark"]')
  await page.waitForTimeout(80)
  const shrunk = await page.evaluate(() => ({
    slots: document.querySelectorAll('.yxh-slots-row .yxh-chip-slot').length,
    bag: document.querySelectorAll('[data-bag]').length,
  }))
  await page.click('#yxh-asm-undo')
  await page.waitForTimeout(80)
  const undone = await page.evaluate(() => document.querySelectorAll('.yxh-slots-row .yxh-chip-slot').length)

  await page.evaluate((slots) => window.__D3__.open10SlotAsm(slots, 'spin', ['pulse', 'pulse', 'pulse', 'pulse', 'pulse', 'pulse', 'pulse'], {bagCapacity: 12}), CORE_10)
  await page.click('[data-weapon-id="spark"]')
  await page.waitForTimeout(80)
  const blocked = await page.evaluate(() => ({
    slots: document.querySelectorAll('.yxh-slots-row .yxh-chip-slot').length,
    banner: document.querySelector('#yxh-banner')?.textContent ?? '',
  }))
  check(
    '10槽→4槽缩容退 6 枚回包守恒、撤销还原 10 槽、背包满时拦截并提示',
    shrunk.slots === 4 && shrunk.bag === 6 && undone === 10 && blocked.slots === 10 && blocked.banner.includes('背包空间不足'),
    JSON.stringify({shrunk, undone, blocked})
  )

  // ── 5. 10-slot borrowed chip trial & draft return ──
  await page.evaluate((slots) => {
    window.__D3__.resetEvents()
    window.__D3__.open10SlotAsm(slots, 'spin', [])
  }, CORE_10)
  await page.click('#yxh-asm-borrow')
  await page.click('[data-bag="0"]')
  await page.click('.yxh-slots-row [data-slot="0"]')
  await page.click('#yxh-asm-trial')
  await page.waitForTimeout(80)
  const trialInfo = await page.evaluate(() => {
    const t = window.__D3__.events.trials[0]
    return {
      trialLen: t?.slots?.length ?? 0,
      trialHasBorrowed: t?.slots?.some(c => c?.id?.startsWith('__borrowed_')) ?? true,
      draftHasBorrowed: t?.context?.draft?.slots?.some(c => c?.id?.startsWith('__borrowed_')) ?? false,
      draftSlot0Id: t?.context?.draft?.slots?.[0]?.id ?? '',
    }
  })
  await page.evaluate(() => {
    const d = window.__D3__.events.trials[0].context.draft
    window.__D3__.reopenDraft(d, {isTrial: true})
  })
  await page.waitForTimeout(80)
  const retBtn = await page.textContent('#yxh-asm-borrow')
  await page.click('#yxh-asm-commit')
  await page.waitForTimeout(80)
  const commitInfo = await page.evaluate(() => {
    const c = window.__D3__.events.commits[0]
    const total = (c?.slots?.filter(Boolean).length ?? 0) + (c?.bag?.length ?? 0)
    return {
      slotLen: c?.slots?.length ?? 0,
      hasBorrowed: [...(c?.slots ?? []), ...(c?.bag ?? [])].some(x => x?.id?.startsWith('__borrowed_')),
      totalRealChips: total,
    }
  })
  check(
    '10槽借用试射保留 draft 标记，返回仍显「归还」，提交后借用剥离且 10 枚真实芯片守恒',
    trialInfo.trialLen === 10 &&
      !trialInfo.trialHasBorrowed &&
      trialInfo.draftHasBorrowed &&
      trialInfo.draftSlot0Id === '__borrowed_triple__' &&
      (retBtn ?? '').includes('归还') &&
      commitInfo.slotLen === 10 &&
      !commitInfo.hasBorrowed &&
      commitInfo.totalRealChips === 10,
    JSON.stringify({trialInfo, retBtn, commitInfo})
  )

  // ── 6. Day 3 Shop growth cards (unlock / expand / upgrade / maxed / insufficient balance) ──
  await page.evaluate(() => {
    window.__D3__.resetEvents()
    window.__D3__.openDay3Shop()
  })
  await page.waitForTimeout(140)
  const shopCheck = await page.evaluate(() => {
    const closeRect = document.querySelector('#yxh-shop-close')?.getBoundingClientRect()
    const sparkText = document.querySelector('[data-shop-platform="spark"]')?.textContent ?? ''
    const dawnText = document.querySelector('[data-shop-platform="dawn"]')?.textContent ?? ''
    const voidText = document.querySelector('[data-shop-platform="void"]')?.textContent ?? ''
    return {
      platCount: document.querySelectorAll('[data-shop-platform]').length,
      sparkHasNext: sparkText.includes('下一级') && sparkText.includes('120→110ms') && sparkText.includes('5槽 → 6槽'),
      sparkExpDisabled: document.querySelector('[data-expand-slot="spark"]')?.disabled ?? true,
      sparkUpgDisabled: document.querySelector('[data-upgrade-weapon="spark"]')?.disabled ?? false,
      dawnMaxed: dawnText.includes('已满槽') && dawnText.includes('已满级') && (document.querySelector('[data-expand-slot="dawn"]')?.disabled ?? false) && (document.querySelector('[data-upgrade-weapon="dawn"]')?.disabled ?? false),
      voidLockedReason: (document.querySelector('[data-unlock-weapon="void"]')?.disabled ?? false) && voidText.includes('需 4 / 余 3') && voidText.includes('差 1'),
      spinUnlockEnabled: !(document.querySelector('[data-unlock-weapon="spin"]')?.disabled ?? true),
      closeInViewport: !!closeRect && closeRect.bottom <= 720 && closeRect.top >= 0,
    }
  })
  await page.screenshot({path: path.join(shotsDir, 'day3-shop-growth.png')})
  await page.click('[data-expand-slot="spark"]')
  await page.click('[data-unlock-weapon="spin"]')
  const cbCheck = await page.evaluate(() => ({
    expands: window.__D3__.events.expands,
    unlocks: window.__D3__.events.unlocks,
    upgrades: window.__D3__.events.upgrades,
  }))
  check(
    'Day3 维修站解锁/扩槽/升级/满级/余额不足与当前→下一级属性准确显示并派发回调',
    shopCheck.platCount === 4 &&
      shopCheck.sparkHasNext &&
      !shopCheck.sparkExpDisabled &&
      shopCheck.sparkUpgDisabled &&
      shopCheck.dawnMaxed &&
      shopCheck.voidLockedReason &&
      shopCheck.spinUnlockEnabled &&
      shopCheck.closeInViewport &&
      JSON.stringify(cbCheck.expands) === '["spark"]' &&
      JSON.stringify(cbCheck.unlocks) === '["spin"]' &&
      cbCheck.upgrades.length === 0,
    JSON.stringify({shopCheck, cbCheck})
  )

  check('浏览器控制台零报错', consoleErrors.length === 0, consoleErrors.join(' | '))
} finally {
  if (browser) await browser.close()
  await server.close()
}

const passed = checks.filter(c => c.ok).length
console.log(`\nSUMMARY: ${passed}/${checks.length} checks passed`)
if (passed !== checks.length) process.exit(1)