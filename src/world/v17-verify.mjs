import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const shotsDir = path.join(root, 'shots', 'hajimi')
fs.mkdirSync(shotsDir, {recursive: true})

const watchdog = setTimeout(() => {
  console.error('[TIMEOUT] v17-verify exceeded 60s watchdog')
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
  <title>v1.7 Verify Harness</title>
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
    import {BAG_CAPACITY} from '/src/core/inventory.ts'

    // v1.7 chip factory using exact Codex contracts
    const CHIPS = {
      pulse: {id: 'pulse', name: '脉冲弹', kind: 'emit', provides: ['projectile']},
      scatter: {id: 'scatter', name: '散射弹', kind: 'emit', provides: ['projectile']},
      laser: {id: 'laser', name: '贯穿激光', kind: 'emit', provides: ['beam']},
      blade: {id: 'blade', name: '旋转飞刃', kind: 'emit', provides: ['projectile', 'disc']},
      refire: {id: 'refire', name: '再次执行', kind: 'emit'},
      triple: {id: 'triple', name: '三重', kind: 'mod', count: 3},
      track: {id: 'track', name: '追踪', kind: 'mod', requires: ['projectile']},
      blast: {id: 'blast', name: '爆裂', kind: 'mod', provides: ['explosion']},
      amp: {id: 'amp', name: '增幅', kind: 'mod', requires: ['explosion']},
      hit: {id: 'hit', name: '命中触发', kind: 'trigger', trigger: 'hit'},
      expire: {id: 'expire', name: '消散触发', kind: 'trigger', trigger: 'expire'},
      loop: {id: 'loop', name: '回流', kind: 'loop'},
    }
    const chip = (id) => ({...CHIPS[id], requires: CHIPS[id].requires ? [...CHIPS[id].requires] : undefined, provides: CHIPS[id].provides ? [...CHIPS[id].provides] : undefined})

    const PLATFORMS = [
      {id: 'spark', name: '星火平台', attackSummary: '高速平台', fireRateText: '高射速', capacityText: '100', recoveryText: '快回充', slotCount: 8, powerId: 'battery', owned: true},
      {id: 'dawn', name: '破晓平台', attackSummary: '弹匣平台', fireRateText: '中射速', capacityText: '6发', recoveryText: 'R换弹', slotCount: 8, powerId: 'magazine', owned: true},
      {id: 'void', name: '虚空平台', attackSummary: '散热平台', fireRateText: '慢射速', capacityText: '100%', recoveryText: 'R排热', slotCount: 6, powerId: 'heat', owned: true},
      {id: 'spin', name: '旋星平台', attackSummary: '均衡平台', fireRateText: '中射速', capacityText: '110', recoveryText: '快回充', slotCount: 8, powerId: 'battery', owned: true},
    ]

    const stage = document.getElementById('stage')
    const canvas = document.getElementById('game')
    const ctx = canvas.getContext('2d')
    const fx = createFxSystem()
    const room = createRoom(20261221, 1, 0)
    const dummies = [
      {id: 'd1', tag: 'dummy', x: 470, y: 272, hp: 9999, radius: 22},
      {id: 'd2', tag: 'dummy', x: 700, y: 175, hp: 9999, radius: 22},
      {id: 'd3', tag: 'dummy', x: 700, y: 365, hp: 9999, radius: 22},
    ]

    let lastCommit = null
    let lastTrial = null
    let lastCancel = 0
    initUI(stage, {
      onCommit: (snap) => { lastCommit = snap },
      onTrial: (slots, ctxInfo) => { lastTrial = {slots, ctxInfo} },
      onCancel: () => { lastCancel++ },
    })

    window.__V17__ = {
      BAG_CAPACITY,
      getLastCommit: () => lastCommit,
      getLastTrial: () => lastTrial,
      getCancelCount: () => lastCancel,
      resetCb: () => { lastCommit = null; lastTrial = null },
      testAudioAndFx() {
        for (const a of ['pulse', 'scatter', 'laser', 'blade']) audio.playAttack(a)
        for (const t of ['hit', 'expire', 'tick', 'kill', 'wall', 'loop']) {
          audio.playTriggerOrigin(t)
          fx.emitTriggerOrigin(100, 100, t)
        }
        fx.emitBeam({x: 100, y: 100}, {x: 300, y: 100}, '#a5b4fc', 6)
        fx.update(16)
        return true
      },
      renderWorld4Attacks() {
        fx.clear()
        // Golden hit trigger origin on near dummy + upper dummy where laser fires out
        fx.emitTriggerOrigin(470, 272, 'hit')
        fx.emitTriggerOrigin(700, 175, 'hit')
        fx.emitBeam({x: 700, y: 175}, {x: 910, y: 132}, '#a5b4fc', 6)
        fx.update(20)
        renderWorld(ctx, {
          room: {...room, enemies: [], hazards: [], doorOptions: [], exits: []},
          timeMs: 1400,
          targets: dummies,
          fx,
          player: {x: 240, y: 272, angle: 0, hp: 92, maxHp: 100, powerId: 'battery', weaponId: 'spark', batteryRatio: 0.68, batteryReady: true},
          projectiles: [
            {x: 325, y: 272, vx: 560, vy: 0, radius: 4, chipId: 'pulse', originType: 'muzzle'},
            {x: 545, y: 240, vx: 480, vy: -190, radius: 4, chipId: 'scatter', originType: 'trigger'},
            {x: 560, y: 272, vx: 520, vy: 0, radius: 4, chipId: 'scatter', originType: 'trigger'},
            {x: 545, y: 304, vx: 480, vy: 190, radius: 4, chipId: 'scatter', originType: 'trigger'},
            {x: 615, y: 205, vx: 480, vy: -170, radius: 4, chipId: 'scatter', originType: 'trigger'},
            {x: 625, y: 332, vx: 260, vy: 90, radius: 8, chipId: 'blade', originType: 'trigger'},
          ],
          beams: [
            {from: {x: 700, y: 175}, to: {x: 910, y: 132}, color: '#a5b4fc', width: 6, originType: 'trigger'},
          ],
          hintText: '脉冲弹(青) → 命中金环 → 散射弹(橙) → 贯穿激光(起点金核)',
        })
        updateHud({
          hp: 92, maxHp: 100, energy: 68, maxEnergy: 100, fragments: 6,
          chapter: 1, roomIndex: 0, roomTitle: '断环试射场',
          weaponName: '星火平台', weaponId: 'spark', powerId: 'battery',
          resource: {kind: 'battery', value: 68, max: 100, shotCost: 22, canFire: true},
          slots: [chip('pulse'), chip('hit'), chip('scatter'), chip('hit'), chip('laser'), null, null, null],
        })
      },
      renderWorldLoop() {
        fx.clear()
        fx.emitTriggerOrigin(520, 272, 'hit')
        fx.emitTriggerOrigin(690, 272, 'expire')
        fx.emitTriggerOrigin(690, 272, 'loop')
        fx.update(28)
        renderWorld(ctx, {
          room: {...room, enemies: [], hazards: [], doorOptions: [], exits: []},
          timeMs: 1800,
          targets: dummies,
          fx,
          player: {x: 240, y: 272, angle: 0, hp: 74, maxHp: 100, powerId: 'heat', weaponId: 'void', heatRatio: 0.72, venting: true},
          projectiles: [
            {x: 340, y: 272, vx: 560, vy: 0, radius: 4, chipId: 'pulse', originType: 'muzzle'},
            {x: 605, y: 272, vx: 260, vy: 0, radius: 9, chipId: 'blade', originType: 'trigger'},
            {x: 758, y: 244, vx: 520, vy: -140, radius: 4.5, chipId: 'pulse', originType: 'loop'},
          ],
          hintText: '追踪脉冲 → 命中金环 → 飞刃(紫旋) → 消散回流紫橙环 → 再发脉冲',
        })
        updateHud({
          hp: 74, maxHp: 100, energy: 72, maxEnergy: 100, fragments: 9,
          chapter: 1, roomIndex: 1, roomTitle: '折光试射场',
          weaponName: '虚空平台', weaponId: 'void', powerId: 'heat',
          resource: {kind: 'heat', value: 72, max: 100, venting: true},
          slots: [chip('track'), chip('pulse'), chip('hit'), chip('blade'), chip('expire'), chip('loop'), null, null],
        })
      },
      openAsm(slotIds, weaponId = 'spark', powerId = 'battery', bagIds = [], extraMeta = {}) {
        const plat = PLATFORMS.find(p => p.id === weaponId) ?? PLATFORMS[0]
        const slots = Array.from({length: plat.slotCount}, (_, i) => (slotIds[i] ? chip(slotIds[i]) : null))
        const bag = bagIds.map(id => chip(id))
        openAssembly(
          {weaponId, powerId, slots, bag},
          {weaponId, powerId, weapons: PLATFORMS, bagCapacity: extraMeta.bagCapacity ?? BAG_CAPACITY, trialBorrowChips: [chip('triple')], ...extraMeta}
        )
      },
      runCases() {
        const makeSlots = (ids) => ids.map(id => (id ? chip(id) : null))
        // Case 1A: triple -> pulse -> hit -> scatter
        const g1a = compileLoadout(makeSlots(['triple', 'pulse', 'hit', 'scatter']), 'spark', 'battery')
        let shots = []
        const rt = createChipRuntime({spawn: s => shots.push(s), spend: () => true, active: () => shots.length, overload: () => {}}, 1)
        rt.cast(g1a, {x: 0, y: 0}, 0)
        shots.slice().forEach((s, i) => rt.trigger(s, 'hit', {x: 100 + i, y: 0}, 0))
        const c1a = {links: g1a.links.map(l => [l.from, l.to]), errors: g1a.errors, ids: shots.map(s => s.node.chip.id), pos: shots.map(s => [s.pos.x, s.count])}

        // Case 1B: pulse -> hit -> triple -> scatter
        const g1b = compileLoadout(makeSlots(['pulse', 'hit', 'triple', 'scatter']), 'spark', 'battery')
        shots = []
        rt.cast(g1b, {x: 0, y: 0}, 0)
        rt.trigger(shots[0], 'hit', {x: 120, y: 0}, 0)
        const c1b = {links: g1b.links.map(l => [l.from, l.to]), errors: g1b.errors, ids: shots.map(s => s.node.chip.id), pos: shots.map(s => [s.pos.x, s.count])}

        // Case 2: pulse -> hit -> scatter -> hit -> laser
        const g2 = compileLoadout(makeSlots(['pulse', 'hit', 'scatter', 'hit', 'laser']), 'spark', 'battery')
        shots = []
        rt.cast(g2, {x: 0, y: 0}, 0)
        rt.trigger(shots.at(-1), 'wall', {x: 5, y: 0}, 0)
        const missCount = shots.length
        rt.trigger(shots.at(-1), 'hit', {x: 10, y: 0}, 0)
        rt.trigger(shots.at(-1), 'hit', {x: 20, y: 0}, 0)
        const c2 = {links: g2.links.map(l => [l.from, l.to]), errors: g2.errors, missCount, ids: shots.map(s => s.node.chip.id), depths: shots.map(s => s.node.depth), xs: shots.map(s => s.pos.x)}

        // Case 3: track -> pulse -> hit -> blade -> expire -> loop (>4 rounds with finite energy=21)
        const g3 = compileLoadout(makeSlots(['track', 'pulse', 'hit', 'blade', 'expire', 'loop']), 'spark', 'battery')
        let energy = 21
        const costs = []
        shots = []
        const rtLoop = createChipRuntime({
          spawn: s => shots.push(s),
          active: () => shots.length,
          overload: () => {},
          spend: n => { if (n > energy) return false; costs.push(n); energy -= n; return true },
        }, 1)
        rtLoop.cast(g3, {x: 0, y: 0}, 0)
        const trace = []
        for (let i = 1; i <= 6; i++) {
          rtLoop.trigger(shots.at(-1), 'hit', {x: i * 10, y: 0}, 0)
          rtLoop.trigger(shots.at(-1), 'expire', {x: i * 10 + 2, y: 0}, 0)
          rtLoop.step(50)
          trace.push({round: i, bladeX: i * 10, replayX: shots.at(-1).pos.x, replayId: shots.at(-1).node.chip.id, energyLeft: energy})
        }
        // Try one more when energy=0 -> must stop and NOT resume even after refill
        rtLoop.trigger(shots.at(-1), 'hit', {x: 90, y: 0}, 0)
        rtLoop.trigger(shots.at(-1), 'expire', {x: 92, y: 0}, 0)
        rtLoop.step(50)
        energy = 999
        rtLoop.trigger(shots.at(-1), 'expire', {x: 95, y: 0}, 0)
        rtLoop.step(100)
        const c3 = {links: g3.links.map(l => [l.from, l.to, l.kind]), errors: g3.errors, costs, trace, finalShots: shots.length, stoppedReason: 'insufficient_energy_no_resume'}
        return {c1a, c1b, c2, c3}
      },
    }
    window.__V17_READY__ = true
  </script>
</body>
</html>`

const server = await createServer({
  root,
  logLevel: 'error',
  plugins: [
    {
      name: 'v17-harness',
      configureServer(srv) {
        srv.middlewares.use(async (req, res, next) => {
          if (req.url === '/favicon.ico') {
            res.statusCode = 204
            res.end()
            return
          }
          if (req.url === '/v17-harness.html') {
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

  await page.goto(`${baseUrl}/v17-harness.html`, {waitUntil: 'networkidle'})
  await page.waitForFunction(() => window.__V17_READY__ === true, null, {timeout: 10_000})

  // 1. AV API smoke
  const avOk = await page.evaluate(() => window.__V17__.testAudioAndFx())
  check('v1.7 四攻击音效与触发来源特效调用无异常', avOk)

  // 2. Normal camera 4 attacks + trigger origins
  await page.evaluate(() => window.__V17__.renderWorld4Attacks())
  await page.waitForTimeout(80)
  const w1 = await page.evaluate(() => ({
    hasPlatformBadge: (document.querySelector('.yxh-mini-gun')?.textContent ?? '') === '平台',
    hasCostTick: !!document.querySelector('.yxh-cost-tick'),
    hasNoR: !(document.querySelector('.yxh-hud-bc')?.textContent ?? '').includes('换弹') && !(document.querySelector('.yxh-hud-bc')?.textContent ?? '').includes('排热'),
  }))
  check('正常视距四攻击与触发来源 + 充能电池平台 HUD', w1.hasPlatformBadge && w1.hasCostTick && w1.hasNoR, JSON.stringify(w1))
  await page.screenshot({path: path.join(shotsDir, 'v17-world-4attacks.png')})

  await page.evaluate(() => window.__V17__.renderWorldLoop())
  await page.waitForTimeout(80)
  await page.screenshot({path: path.join(shotsDir, 'v17-world-loop.png')})

  // 3. Runtime 3 core test cases
  const cases = await page.evaluate(() => window.__V17__.runCases())
  check(
    '必测组 1A（三重→脉冲弹→命中→散射弹）',
    cases.c1a.errors.length === 0 &&
      JSON.stringify(cases.c1a.links) === '[[0,1],[1,2],[2,3]]' &&
      JSON.stringify(cases.c1a.ids) === '["pulse","pulse","pulse","scatter","scatter","scatter"]',
    JSON.stringify(cases.c1a)
  )
  const sortLinks = (arr) => arr.map(l => `${l[0]}->${l[1]}`).sort().join(',')
  check(
    '必测组 1B（脉冲弹→命中→三重→散射弹）',
    cases.c1b.errors.length === 0 &&
      sortLinks(cases.c1b.links) === '0->1,1->3,2->3' &&
      JSON.stringify(cases.c1b.ids) === '["pulse","scatter","scatter","scatter"]',
    JSON.stringify(cases.c1b)
  )
  check(
    '必测组 2（脉冲弹→命中→散射弹→命中→贯穿激光，首发打空不触发）',
    cases.c2.errors.length === 0 &&
      cases.c2.missCount === 1 &&
      JSON.stringify(cases.c2.ids) === '["pulse","scatter","laser"]' &&
      JSON.stringify(cases.c2.depths) === '[0,1,2]',
    JSON.stringify(cases.c2)
  )
  check(
    '必测组 3（追踪→脉冲弹→命中→旋转飞刃→消散→回流，超过 4 轮且断供停止）',
    cases.c3.errors.length === 0 &&
      cases.c3.costs.length === 6 &&
      JSON.stringify(cases.c3.costs) === '[1,2,3,4,5,6]' &&
      cases.c3.finalShots === 14 &&
      cases.c3.trace.every(t => t.replayId === 'pulse'),
    `costs=${JSON.stringify(cases.c3.costs)} finalShots=${cases.c3.finalShots} trace=${JSON.stringify(cases.c3.trace)}`
  )

  // 4. UI Order A & B swap + live 3-minute guide + no data-slot="-1"
  await page.evaluate(() => window.__V17__.openAsm(['triple', 'pulse', 'hit', 'scatter'], 'spark', 'battery'))
  await page.waitForTimeout(100)
  const uiA = await page.evaluate(() => ({
    hasNegSlot: !!document.querySelector('[data-slot="-1"]'),
    pathCount: document.querySelectorAll('#yxh-link-svg path').length,
    platformText: document.querySelector('#yxh-gun-anchor')?.textContent ?? '',
    readOnlyPower: document.querySelectorAll('[data-power-id]').length === 0,
  }))
  check('编辑器无 -1 隐含槽 + 平台属性卡 + 供能随平台只读', !uiA.hasNegSlot && uiA.pathCount === 3 && uiA.platformText.includes('武器平台') && uiA.readOnlyPower, JSON.stringify(uiA))
  await page.screenshot({path: path.join(shotsDir, 'v17-order-a.png')})

  // Click swap slot 0 <-> 2 (actually swap triple(0) with hit(1), then triple(1) with pulse(0)? Let's move triple(0) to slot 2: pulse(1)->slot0, hit(2)->slot1, triple->slot2)
  await page.click('.yxh-slots-row [data-slot="0"]') // select triple
  await page.click('.yxh-slots-row [data-slot="2"]') // swap with hit -> [hit, pulse, triple, scatter]
  await page.click('.yxh-slots-row [data-slot="0"]') // select hit
  await page.click('.yxh-slots-row [data-slot="1"]') // swap with pulse -> [pulse, hit, triple, scatter]
  await page.waitForTimeout(120)
  const uiB = await page.evaluate(() => ({
    names: Array.from({length: 4}, (_, i) => document.querySelector(`.yxh-slots-row [data-slot="${i}"] .yxh-chip-name`)?.textContent ?? ''),
    pathCount: document.querySelectorAll('#yxh-link-svg path').length,
    doneSteps: document.querySelectorAll('.yxh-guide-step.done').length,
  }))
  check('UI 实点换序为 1B + 前三分钟引导 3/3 勾选', uiB.names.join(',') === '脉冲弹,命中触发,三重,散射弹' && uiB.pathCount === 3 && uiB.doneSteps === 3, JSON.stringify(uiB))
  await page.screenshot({path: path.join(shotsDir, 'v17-order-b.png')})

  // Loop chain screenshot
  await page.evaluate(() => window.__V17__.openAsm(['track', 'pulse', 'hit', 'blade', 'expire', 'loop'], 'spark', 'battery'))
  await page.waitForTimeout(120)
  const uiLoop = await page.evaluate(() => ({
    pathCount: document.querySelectorAll('#yxh-link-svg path').length,
    hasDashedLoop: !!document.querySelector('#yxh-link-svg path[stroke-dasharray]'),
  }))
  check('回流链 SVG 连线（6 条含橙虚线回流）', uiLoop.pathCount === 6 && uiLoop.hasDashedLoop, JSON.stringify(uiLoop))
  await page.screenshot({path: path.join(shotsDir, 'v17-loop-chain.png')})

  // 5. Per-segment gray-out + swap single attack chip recovers
  await page.evaluate(() => window.__V17__.openAsm(['track', 'pulse', 'hit', 'track', 'triple', 'laser'], 'spark', 'battery', ['scatter']))
  await page.waitForTimeout(100)
  const segBefore = await page.evaluate(() => ({
    inactive: Array.from(document.querySelectorAll('.yxh-slots-row .yxh-chip-slot.inactive')).map(e => Number(e.getAttribute('data-slot'))),
    errText: document.querySelector('.yxh-error-list')?.textContent ?? '',
  }))
  await page.screenshot({path: path.join(shotsDir, 'v17-segment-inactive.png')})
  // Swap bag scatter(0) into slot 5 (laser)
  await page.click('[data-bag="0"]')
  await page.click('.yxh-slots-row [data-slot="5"]')
  await page.waitForTimeout(100)
  const segAfter = await page.evaluate(() => ({
    inactiveCount: document.querySelectorAll('.yxh-slots-row .yxh-chip-slot.inactive').length,
    slot5: document.querySelector('.yxh-slots-row [data-slot="5"] .yxh-chip-name')?.textContent ?? '',
    bag0: document.querySelector('[data-bag="0"] .yxh-chip-name')?.textContent ?? '',
  }))
  check(
    '同链逐段灰显（槽 3 追踪灰显）且仅替换激光即恢复（零丢芯）',
    JSON.stringify(segBefore.inactive) === '[3]' &&
      segBefore.errText.includes('飞行弹丸') &&
      segAfter.inactiveCount === 0 &&
      segAfter.slot5 === '散射弹' &&
      segAfter.bag0 === '贯穿激光',
    JSON.stringify({segBefore, segAfter})
  )

  // 6. Platform shrink overflow to bag + undo + bag full block
  await page.evaluate(() => window.__V17__.openAsm(['pulse', null, null, null, null, null, 'triple', 'laser'], 'spark', 'battery'))
  await page.waitForTimeout(80)
  await page.click('[data-weapon-id="void"]') // 8 -> 6 slots
  await page.waitForTimeout(80)
  const shrunk = await page.evaluate(() => ({
    slotCount: document.querySelectorAll('.yxh-slots-row .yxh-chip-slot').length,
    bagCount: document.querySelectorAll('[data-bag]').length,
    powerBadge: document.querySelector('#yxh-gun-anchor .yxh-gun-power')?.textContent ?? '',
  }))
  await page.click('#yxh-asm-undo')
  await page.waitForTimeout(80)
  const undoneCount = await page.evaluate(() => document.querySelectorAll('.yxh-slots-row .yxh-chip-slot').length)
  check('换平台缩容（8→6）超出芯片退包 + 供能随平台 + 撤销还原', shrunk.slotCount === 6 && shrunk.bagCount === 2 && shrunk.powerBadge === '散热核心' && undoneCount === 8, JSON.stringify({...shrunk, undoneCount}))

  // Bag full blocks shrink
  await page.evaluate(() => window.__V17__.openAsm(['pulse', null, null, null, null, null, 'triple', 'laser'], 'spark', 'battery', ['pulse'], {bagCapacity: 2}))
  await page.waitForTimeout(80)
  await page.click('[data-weapon-id="void"]') // needs 2 slots, only 1 free
  await page.waitForTimeout(80)
  const blocked = await page.evaluate(() => ({
    slotCount: document.querySelectorAll('.yxh-slots-row .yxh-chip-slot').length,
    banner: document.querySelector('#yxh-banner')?.textContent ?? '',
  }))
  check('背包空间不足时整次取消换平台并提示', blocked.slotCount === 8 && blocked.banner.includes('背包空间不足'), JSON.stringify(blocked))

  // 7. Empty attack blocks commit, keeps cancel
  await page.evaluate(() => window.__V17__.openAsm([null, 'triple'], 'spark', 'battery'))
  await page.waitForTimeout(80)
  const emptyUi = await page.evaluate(() => ({
    hint: document.querySelector('.yxh-error-list')?.textContent ?? '',
    commitDisabled: document.querySelector('#yxh-asm-commit')?.disabled ?? false,
    cancelDisabled: document.querySelector('#yxh-asm-cancel')?.disabled ?? true,
  }))
  check('无攻击芯片时提示「请装入攻击芯片」并禁止提交、保留取消', emptyUi.hint.includes('请装入攻击芯片') && emptyUi.commitDisabled && !emptyUi.cancelDisabled, JSON.stringify(emptyUi))

  // 8. Trial borrow stripped on commit
  await page.evaluate(() => {
    window.__V17__.resetCb()
    window.__V17__.openAsm(['pulse'], 'spark', 'battery')
  })
  await page.click('#yxh-asm-borrow')
  await page.click('[data-bag="0"]')
  await page.click('.yxh-slots-row [data-slot="1"]') // slot borrowed triple into slot 1
  await page.click('#yxh-asm-commit')
  await page.waitForTimeout(80)
  const afterCommit = await page.evaluate(() => window.__V17__.getLastCommit())
  check('借用试射芯片在提交后 100% 剥离不入背包', afterCommit?.slots?.filter(Boolean).length === 1 && afterCommit?.bag?.length === 0, JSON.stringify({slots: afterCommit?.slots?.filter(Boolean).length, bag: afterCommit?.bag?.length}))

  check('浏览器控制台零报错', consoleErrors.length === 0, consoleErrors.join(' | '))
} finally {
  if (browser) await browser.close()
  await server.close()
}

const passed = checks.filter(c => c.ok).length
console.log(`\nSUMMARY: ${passed}/${checks.length} checks passed`)
if (passed !== checks.length) process.exit(1)
