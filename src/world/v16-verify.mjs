import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const shotsDir = path.join(root, 'shots', 'hajimi')
fs.mkdirSync(shotsDir, {recursive: true})

const watchdog = setTimeout(() => {
  console.error('[TIMEOUT] v16-verify exceeded 60s watchdog')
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
  <title>v1.6 Verify Harness</title>
  <style>
    html, body { margin: 0; padding: 0; width: 960px; height: 540px; overflow: hidden; background: #07030f; }
    #stage { position: relative; width: 960px; height: 540px; }
    #game { width: 960px; height: 540px; display: block; }
  </style>
</head>
<body>
  <div id="stage"><canvas id="game" width="960" height="540"></canvas></div>
  <script type="module">
    import {initUI, updateHud, openAssembly, closeAssembly} from '/src/ui/index.ts'
    import {createRoom, renderWorld} from '/src/world/index.ts'
    import {createFxSystem} from '/src/fx/index.ts'
    import {audio} from '/src/audio/index.ts'
    import {compileLoadout, createChipRuntime} from '/src/core/chips/index.ts'
    import {makeChip} from '/src/content/chips.ts'
    import {WEAPONS, POWERS} from '/src/content/weapons.ts'

    const stage = document.getElementById('stage')
    const canvas = document.getElementById('game')
    const ctx = canvas.getContext('2d')
    const fx = createFxSystem()
    const room = createRoom(20261221, 1, 0)
    const dummies = [
      {id: 'd1', tag: 'dummy', x: 510, y: 272, hp: 9999, radius: 22},
      {id: 'd2', tag: 'dummy', x: 740, y: 170, hp: 9999, radius: 22},
      {id: 'd3', tag: 'dummy', x: 740, y: 374, hp: 9999, radius: 22},
    ]

    let lastCommit = null
    let lastTrial = null
    initUI(stage, {
      onCommit: (snap) => { lastCommit = snap },
      onTrial: (slots, ctxInfo) => { lastTrial = {slots, ctxInfo} },
    })

    window.__V16__ = {
      WEAPONS, POWERS, makeChip, compileLoadout, createChipRuntime, fx, audio,
      openAssembly, closeAssembly, updateHud,
      getLastCommit: () => lastCommit,
      getLastTrial: () => lastTrial,
      resetCallbacks: () => { lastCommit = null; lastTrial = null },
      renderScene(mode) {
        fx.clear()
        const base = {
          room: {...room, enemies: [], hazards: [], doorOptions: [], exits: []},
          timeMs: 1200,
          targets: dummies,
          fx,
        }
        if (mode === 'battery') {
          fx.emitChargeReady(260, 272)
          fx.update(16)
          renderWorld(ctx, {
            ...base,
            player: {x: 260, y: 272, angle: 0, hp: 90, maxHp: 100, powerId: 'battery', weaponId: 'spark', batteryRatio: 0.62, batteryReady: true},
            projectiles: [
              {x: 340, y: 272, vx: 560, vy: 0, radius: 4, weaponId: 'spark', shape: 'bolt', color: '#67e8f9'},
              {x: 420, y: 248, vx: 540, vy: -120, radius: 4, weaponId: 'spark', shape: 'bolt', color: '#67e8f9'},
              {x: 420, y: 296, vx: 540, vy: 120, radius: 4, weaponId: 'spark', shape: 'bolt', color: '#67e8f9'},
            ],
            hintText: '充能电池自动回充 · 空槽即可开火',
          })
          updateHud({
            hp: 90, maxHp: 100, energy: 62, maxEnergy: 100, fragments: 5,
            chapter: 1, roomIndex: 0, roomTitle: '断环试射场',
            weaponName: '星火速射炮', weaponId: 'spark', powerId: 'battery',
            resource: {kind: 'battery', value: 62, max: 100, shotCost: 24, canFire: true},
            slots: [makeChip('triple'), makeChip('hit'), makeChip('refire'), null, null, null, null, null],
          })
        } else if (mode === 'magazine') {
          fx.emitReloadLock(260, 272)
          fx.update(16)
          renderWorld(ctx, {
            ...base,
            player: {x: 260, y: 272, angle: 0, hp: 78, maxHp: 100, powerId: 'magazine', weaponId: 'dawn', reloadProgress: 0.58},
            projectiles: [
              {x: 360, y: 272, vx: 520, vy: 0, radius: 4, weaponId: 'dawn', shape: 'pellet', color: '#fb7185'},
              {x: 356, y: 244, vx: 490, vy: -130, radius: 4, weaponId: 'dawn', shape: 'pellet', color: '#fb7185'},
              {x: 356, y: 300, vx: 490, vy: 130, radius: 4, weaponId: 'dawn', shape: 'pellet', color: '#fb7185'},
              {x: 470, y: 220, vx: 260, vy: -60, radius: 8, weaponId: 'spin', shape: 'disc', color: '#c4b5fd'},
            ],
            hintText: '弹匣：R 提前换弹 · 打空自动换弹',
          })
          updateHud({
            hp: 78, maxHp: 100, energy: 4, maxEnergy: 6, fragments: 5,
            chapter: 1, roomIndex: 1, roomTitle: '折光试射场',
            weaponName: '破晓霰弹枪', weaponId: 'dawn', powerId: 'magazine',
            resource: {kind: 'magazine', value: 4, max: 6, reloading: false},
            slots: [makeChip('hit'), makeChip('triple'), makeChip('refire'), null, null, null, null, null],
          })
        } else if (mode === 'heat') {
          fx.emitBeam({x: 280, y: 268}, {x: 880, y: 268}, '#a5b4fc', 7)
          fx.emitSteam(274, 260, -Math.PI / 2, 10)
          fx.update(32)
          renderWorld(ctx, {
            ...base,
            player: {x: 260, y: 272, angle: 0, hp: 64, maxHp: 100, powerId: 'heat', weaponId: 'void', heatRatio: 0.92, overheated: true, venting: true, chargeRatio: 0.85},
            beams: [{from: {x: 280, y: 268}, to: {x: 880, y: 268}, color: '#a5b4fc', width: 6}],
            projectiles: [
              {x: 480, y: 342, vx: 260, vy: 20, radius: 9, weaponId: 'spin', shape: 'disc', color: '#c4b5fd'},
            ],
            hintText: '散热核心：R 主动排热 · 过热强制冷却',
          })
          updateHud({
            hp: 64, maxHp: 100, energy: 88, maxEnergy: 100, fragments: 8,
            chapter: 1, roomIndex: 2, roomTitle: '静默试射场',
            weaponName: '虚空轨道炮', weaponId: 'void', powerId: 'heat',
            resource: {kind: 'heat', value: 92, max: 100, overheated: true, venting: true},
            slots: [makeChip('track'), makeChip('triple'), makeChip('hit'), makeChip('refire'), null, null, null, null],
            inactiveSlots: [0],
          })
        }
      },
      testAudioAndFx() {
        audio.playReloadStart()
        audio.playReloadDone()
        audio.playHeatWarn()
        audio.playOverheat()
        audio.playVentSteam()
        audio.playChargeReady()
        audio.playChargeHold(0.8)
        fx.emitBeam({x: 0, y: 0}, {x: 100, y: 0})
        fx.emitSteam(10, 10)
        fx.emitReloadLock(10, 10)
        fx.emitChargeReady(10, 10)
        fx.update(16)
        return true
      },
      openAsmForTest(slotIds, weaponId = 'spark', powerId = 'battery', bagIds = []) {
        const slots = Array.from({length: 8}, (_, i) => (slotIds[i] ? makeChip(slotIds[i]) : null))
        const bag = bagIds.map(id => makeChip(id))
        const weapons = WEAPONS.map(w => ({id: w.id, name: w.name, attackSummary: w.tagline, owned: true}))
        const powers = POWERS.map(p => ({id: p.id, name: p.name, rhythmSummary: p.tagline, owned: true}))
        openAssembly({weaponId, powerId, slots, bag}, {weaponId, powerId, weapons, powers, canBorrowTriple: true})
      },
      runRuntimeOrderTest(slotIds, weaponId = 'spark', powerId = 'battery') {
        const slots = Array.from({length: 8}, (_, i) => (slotIds[i] ? makeChip(slotIds[i]) : null))
        const graph = compileLoadout(slots, weaponId, powerId)
        const shots = []
        const rt = createChipRuntime({
          spawn: s => shots.push(s),
          spend: () => true,
          active: () => shots.length,
          overload: () => {},
        }, 1)
        rt.cast(graph, {x: 0, y: 0}, 0)
        const firstBatch = shots.slice()
        for (const s of firstBatch) rt.trigger(s, 'hit', {x: 120, y: 0}, 0)
        return {
          links: graph.links.map(l => [l.from, l.to, l.kind]),
          errors: graph.errors,
          positions: shots.map(s => [s.pos.x, s.count, s.node.slot]),
        }
      },
    }
    window.__V16_READY__ = true
  </script>
</body>
</html>`

const server = await createServer({
  root,
  logLevel: 'error',
  plugins: [
    {
      name: 'v16-harness',
      configureServer(srv) {
        srv.middlewares.use(async (req, res, next) => {
          if (req.url === '/favicon.ico') {
            res.statusCode = 204
            res.end()
            return
          }
          if (req.url === '/v16-harness.html') {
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
  server: {port: 0, strictPort: false, hmr: false, watch: null},
})
await server.listen()
const port = server.httpServer.address().port
const baseUrl = `http://127.0.0.1:${port}`

let browser
try {

  browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
    args: ['--mute-audio', '--disable-gpu-sandbox'],
  })
  const page = await browser.newPage({viewport: {width: 960, height: 540}})
  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', err => consoleErrors.push(String(err)))

  await page.goto(`${baseUrl}/v16-harness.html`, {waitUntil: 'networkidle'})
  await page.waitForFunction(() => window.__V16_READY__ === true, null, {timeout: 10_000}).catch(err => {
    console.error('CONSOLE_ERRORS:', consoleErrors)
    throw err
  })

  // 1. Audio & FX smoke
  const avOk = await page.evaluate(() => window.__V16__.testAudioAndFx())
  check('音频与特效新增接口调用无异常', avOk)

  // 2. Single-resource HUD + World 3 supply states
  await page.evaluate(() => window.__V16__.renderScene('battery'))
  await page.waitForTimeout(80)
  const batCheck = await page.evaluate(() => {
    const html = document.querySelector('#yxh-hud')?.innerHTML ?? ''
    const hasTick = !!document.querySelector('.yxh-cost-tick')
    const hasR = html.includes('>R<') && (html.includes('换弹') || html.includes('排热'))
    const hasMiniGun = !!document.querySelector('.yxh-mini-gun')
    return {hasTick, hasR, hasMiniGun}
  })
  check('充能电池单资源 HUD（刻度线、无 R 提示、固定迷你枪标）', batCheck.hasTick && !batCheck.hasR && batCheck.hasMiniGun, JSON.stringify(batCheck))
  await page.screenshot({path: path.join(shotsDir, 'v16-hud-world-battery.png')})

  await page.evaluate(() => window.__V16__.renderScene('magazine'))
  await page.waitForTimeout(80)
  const magCheck = await page.evaluate(() => {
    const pips = document.querySelectorAll('.yxh-ammo-pip').length
    const pipsOn = document.querySelectorAll('.yxh-ammo-pip.on').length
    const hasRReload = (document.querySelector('.yxh-hud-bc')?.textContent ?? '').includes('换弹')
    return {pips, pipsOn, hasRReload}
  })
  check('弹匣单资源 HUD（6 格弹丸刻度 4/6 + R 换弹）', magCheck.pips === 6 && magCheck.pipsOn === 4 && magCheck.hasRReload, JSON.stringify(magCheck))
  await page.screenshot({path: path.join(shotsDir, 'v16-hud-world-magazine.png')})

  await page.evaluate(() => window.__V16__.renderScene('heat'))
  await page.waitForTimeout(80)
  const heatCheck = await page.evaluate(() => {
    const hudText = document.querySelector('#yxh-hud')?.textContent ?? ''
    const inactiveMini = document.querySelectorAll('.yxh-mini-slot.inactive').length
    return {overheated: hudText.includes('过热强冷'), hasRVent: hudText.includes('排热'), inactiveMini}
  })
  check('散热核心单资源 HUD（过热强冷、R 排热、迷你槽灰显）', heatCheck.overheated && heatCheck.hasRVent && heatCheck.inactiveMini === 1, JSON.stringify(heatCheck))
  await page.screenshot({path: path.join(shotsDir, 'v16-hud-world-heat.png')})

  // 3. Co-verification Order A: spark + [triple, hit, refire]
  await page.evaluate(() => window.__V16__.openAsmForTest(['triple', 'hit', 'refire'], 'spark', 'battery'))
  await page.waitForTimeout(120)
  const orderA = await page.evaluate(() => {
    const gunAnchor = document.querySelector('#yxh-gun-anchor[data-slot="-1"]')
    const linkCount = document.querySelectorAll('#yxh-link-svg path').length
    const rt = window.__V16__.runRuntimeOrderTest(['triple', 'hit', 'refire'], 'spark', 'battery')
    return {hasGunAnchor: !!gunAnchor, linkCount, ...rt}
  })
  check(
    '共同验收组 A（速射炮 三重→命中触发→再次开火）',
    orderA.hasGunAnchor && orderA.linkCount === 3 && orderA.errors.length === 0 && JSON.stringify(orderA.positions.map(p => p[0])) === '[0,0,0,120,120,120]',
    `links=${JSON.stringify(orderA.links)} pos=${JSON.stringify(orderA.positions)}`
  )
  await page.screenshot({path: path.join(shotsDir, 'v16-order-a.png')})

  // 4. Swap triple after hit via real UI clicks -> Order B: [hit, triple, refire]
  await page.click('.yxh-slots-row [data-slot="0"]')
  await page.click('.yxh-slots-row [data-slot="1"]')
  await page.waitForTimeout(120)
  const orderB = await page.evaluate(() => {
    const names = Array.from({length: 3}, (_, i) => document.querySelector(`.yxh-slots-row [data-slot="${i}"] .yxh-chip-name`)?.textContent ?? '')
    const linkCount = document.querySelectorAll('#yxh-link-svg path').length
    const rt = window.__V16__.runRuntimeOrderTest(['hit', 'triple', 'refire'], 'spark', 'battery')
    return {names, linkCount, ...rt}
  })
  check(
    '共同验收组 B（速射炮 命中触发→三重→再次开火）',
    orderB.names.join(',') === '命中触发,三重,再次开火' && orderB.linkCount === 3 && orderB.errors.length === 0 && JSON.stringify(orderB.positions.map(p => p[0])) === '[0,120,120,120]',
    `names=${orderB.names.join(',')} pos=${JSON.stringify(orderB.positions)}`
  )
  await page.screenshot({path: path.join(shotsDir, 'v16-order-b.png')})

  // 5. Weapon swap preserves layout + grays out incompatible track on void + recovers on spark
  await page.evaluate(() => window.__V16__.openAsmForTest(['track', 'triple', 'hit', 'refire'], 'spark', 'battery', ['blast']))
  await page.waitForTimeout(100)
  const beforeSwap = await page.evaluate(() => ({
    inactive: document.querySelectorAll('.yxh-chip-slot.inactive').length,
    errText: document.querySelector('.yxh-error-list')?.textContent ?? '',
  }))
  await page.click('[data-weapon-id="void"]')
  await page.waitForTimeout(120)
  const onVoid = await page.evaluate(() => ({
    slotNames: Array.from({length: 4}, (_, i) => document.querySelector(`.yxh-slots-row [data-slot="${i}"] .yxh-chip-name`)?.textContent ?? ''),
    inactiveIdx: Array.from(document.querySelectorAll('.yxh-slots-row .yxh-chip-slot.inactive')).map(el => Number(el.getAttribute('data-slot'))),
    errText: document.querySelector('.yxh-error-list')?.textContent ?? '',
    linkCount: document.querySelectorAll('#yxh-link-svg path').length,
  }))
  check(
    '换枪保留排列 + 追踪在轨道炮灰显并提示原因',
    beforeSwap.inactive === 0 &&
      onVoid.slotNames.join(',') === '追踪,三重,命中触发,再次开火' &&
      JSON.stringify(onVoid.inactiveIdx) === '[0]' &&
      onVoid.errText.includes('飞行弹丸') &&
      onVoid.linkCount === 3,
    JSON.stringify(onVoid)
  )
  await page.screenshot({path: path.join(shotsDir, 'v16-weapon-swap-inactive.png')})

  // Switch back to spark -> track auto-recovers
  await page.click('[data-weapon-id="spark"]')
  await page.waitForTimeout(100)
  const backSpark = await page.evaluate(() => ({
    inactive: document.querySelectorAll('.yxh-slots-row .yxh-chip-slot.inactive').length,
    slotNames: Array.from({length: 4}, (_, i) => document.querySelector(`.yxh-slots-row [data-slot="${i}"] .yxh-chip-name`)?.textContent ?? ''),
  }))
  check('换回适配武器后追踪自动恢复生效（零丢芯）', backSpark.inactive === 0 && backSpark.slotNames.join(',') === '追踪,三重,命中触发,再次开火', JSON.stringify(backSpark))

  // 6. Same-gun power supply swap + undo + commit conservation
  await page.evaluate(() => window.__V16__.resetCallbacks())
  await page.click('[data-power-id="magazine"]')
  await page.click('[data-power-id="heat"]')
  await page.click('#yxh-asm-undo')
  await page.click('#yxh-asm-commit')
  await page.waitForTimeout(80)
  const committed = await page.evaluate(() => window.__V16__.getLastCommit())
  check(
    '同枪换供能 + 撤销还原 + 提交携带 weaponId/powerId 且守恒',
    committed?.weaponId === 'spark' &&
      committed?.powerId === 'magazine' &&
      committed.slots.filter(Boolean).length === 4 &&
      committed.bag.length === 1,
    JSON.stringify({weaponId: committed?.weaponId, powerId: committed?.powerId, slotCount: committed?.slots?.filter(Boolean).length, bagCount: committed?.bag?.length})
  )

  check('浏览器控制台零报错', consoleErrors.length === 0, consoleErrors.join(' | '))
} finally {
  if (browser) await browser.close()
  await server.close()
}

const passed = checks.filter(c => c.ok).length
console.log(`\nSUMMARY: ${passed}/${checks.length} checks passed`)
if (passed !== checks.length) process.exit(1)
