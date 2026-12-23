import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const outDir = path.join(root, 'shots', 'hajimi', 'day2')
fs.mkdirSync(outDir, {recursive: true})

const args = new Map(
  process.argv.slice(2).map(a => {
    const [k, v] = a.replace(/^--/, '').split('=')
    return [k, v ?? 'true']
  })
)
const phase = args.get('phase') ?? 'before' // 'before' | 'after'
const recordVideo = args.get('video') === 'true'
const SEED = 42

const watchdog = setTimeout(() => {
  console.error(`[TIMEOUT] d2-capture (${phase}) exceeded 90s watchdog`)
  process.exit(2)
}, 90_000)
watchdog.unref()

async function saveGrayscalePng(page, srcPath, dstPath) {
  const b64 = fs.readFileSync(srcPath).toString('base64')
  const grayB64 = await page.evaluate(async (dataUrl) => {
    const img = new Image()
    img.src = dataUrl
    await new Promise((res, rej) => {
      img.onload = res
      img.onerror = rej
    })
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    const ctx = c.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const id = ctx.getImageData(0, 0, c.width, c.height)
    const d = id.data
    for (let i = 0; i < d.length; i += 4) {
      const y = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2])
      d[i] = y
      d[i + 1] = y
      d[i + 2] = y
    }
    ctx.putImageData(id, 0, 0)
    return c.toDataURL('image/png').split(',')[1]
  }, `data:image/png;base64,${b64}`)
  fs.writeFileSync(dstPath, Buffer.from(grayB64, 'base64'))
}

async function shot(page, name, alsoGray = false) {
  const p = path.join(outDir, `${phase}-${name}.png`)
  await page.screenshot({path: p})
  console.log(`[SHOT] shots/hajimi/day2/${phase}-${name}.png`)
  if (alsoGray) {
    const gp = path.join(outDir, `${phase}-${name}-desat.png`)
    await saveGrayscalePng(page, p, gp)
    console.log(`[SHOT] shots/hajimi/day2/${phase}-${name}-desat.png`)
  }
  return p
}

// Harness HTML for deterministic enemy-silhouette lineup on real room floor (1280x720)
const lineupHtml = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>D2 Enemy Silhouette Lineup</title>
  <style>
    html, body { margin: 0; padding: 0; width: 1280px; height: 720px; overflow: hidden; background: #07030f; display: grid; place-items: center; }
    #stage { position: relative; width: 1280px; height: 720px; }
    #game { width: 1280px; height: 720px; display: block; image-rendering: pixelated; }
  </style>
</head>
<body>
  <div id="stage"><canvas id="game" width="960" height="540"></canvas></div>
  <script type="module">
    import {createRoom, renderWorld} from '/src/world/index.ts'
    import {createFxSystem} from '/src/fx/index.ts'
    const ctx = document.getElementById('game').getContext('2d')
    const fx = createFxSystem()
    const room = createRoom(42, 1, 1) // octagon_plaza
    // Render 2 rows of enemies + elite row + mechanisms on real octagon floor (no UI text clutter, clean visual test)
    const enemies = [
      // Row 1: Melee & fast & tank
      {id: 'e1', type: 'crawler', x: 180, y: 150, hp: 26, maxHp: 26, radius: 11, angle: 0},
      {id: 'e2', type: 'spider', x: 290, y: 150, hp: 26, maxHp: 26, radius: 11, angle: 0},
      {id: 'e3', type: 'spear', x: 400, y: 150, hp: 38, maxHp: 38, radius: 12, angle: 0},
      {id: 'e4', type: 'shielder', x: 520, y: 150, hp: 46, maxHp: 46, radius: 13, angle: 0},
      {id: 'e5', type: 'bomber', x: 640, y: 150, hp: 20, maxHp: 20, radius: 11, angle: 0},
      // Row 2: Ranged & Elite
      {id: 'e6', type: 'spitter', x: 180, y: 270, hp: 18, maxHp: 18, radius: 11, angle: 0},
      {id: 'e7', type: 'turret', x: 290, y: 270, hp: 22, maxHp: 22, radius: 12, angle: 0.25},
      {id: 'e8', type: 'mortar', x: 400, y: 270, hp: 30, maxHp: 30, radius: 13, angle: -0.3},
      {id: 'e9', type: 'prism', x: 520, y: 270, hp: 24, maxHp: 24, radius: 11, angle: 0},
      {id: 'e10', type: 'spear', x: 640, y: 270, hp: 76, maxHp: 76, radius: 13, elite: true, angle: 0},
      {id: 'e11', type: 'turret', x: 750, y: 270, hp: 50, maxHp: 50, radius: 13, elite: true, angle: Math.PI},
    ]
    const targets = [
      {id: 't_barrel', tag: 'barrel', x: 240, y: 390, hp: 24, radius: 13},
      {id: 't_ctrl', tag: 'laser_control', x: 400, y: 390, hp: 35, radius: 14},
      {id: 't_grav', tag: 'gravity_device', x: 600, y: 390, hp: 160, radius: 15},
    ]
    const roomCopy = {
      ...room,
      enemies: [],
      targets,
      hazards: [{
        id: 'demo_laser',
        kind: 'laser',
        x: 340, y: 455, x2: 470, y2: 455,
        width: 8, periodMs: 5600, warnMs: 1100, activeMs: 900, phaseMs: 0,
        active: true, warning: false,
      }],
      doorOptions: [],
      exits: [],
    }
    const draw = () => {
      renderWorld(ctx, {
        room: roomCopy,
        timeMs: 1200,
        fx,
        player: {x: 110, y: 270, angle: 0, hp: 100, maxHp: 100, weaponId: 'spark', powerId: 'battery'},
        enemies,
        targets,
      })
    }
    draw()
    setTimeout(() => { draw(); window.__LINEUP_READY__ = true }, 260)
  </script>
</body>
</html>`

const server = await createServer({
  root,
  logLevel: 'error',
  plugins: [
    {
      name: 'd2-lineup',
      configureServer(srv) {
        srv.middlewares.use(async (req, res, next) => {
          if (req.url === '/d2-lineup.html') {
            const html = await srv.transformIndexHtml(req.url, lineupHtml)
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

const chromePath = fs.existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe')
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  : 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'

let browser
try {
  browser = await chromium.launch({
    executablePath: chromePath,
    headless: true,
    args: ['--mute-audio', '--disable-gpu-sandbox'],
  })

  // 1. Enemy + Mechanism silhouette lineup (color + desaturated)
  const lineupPage = await browser.newPage({viewport: {width: 1280, height: 720}, deviceScaleFactor: 1})
  await lineupPage.goto(`${baseUrl}/d2-lineup.html`, {waitUntil: 'load'})
  await lineupPage.waitForFunction(() => window.__LINEUP_READY__ === true, null, {timeout: 10_000})
  await shot(lineupPage, 'lineup-enemies-mech', true)
  await lineupPage.close()

  // 2. Real game seed 42 same-room same-camera captures (1280x720)
  const page = await browser.newPage({viewport: {width: 1280, height: 720}, deviceScaleFactor: 1})
  const errors = []
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()) })
  page.on('pageerror', e => errors.push('pageerror: ' + (e.stack || e.message)))

  await page.goto(`${baseUrl}/?seed=${SEED}&allchips=1`, {waitUntil: 'load'})
  await page.waitForSelector('#yxh-start-btn')
  await page.locator('#yxh-start-btn').click()
  await page.waitForTimeout(350)

  // Helper: freeze simulation at deterministic room + tick for identical before/after camera & entities
  const captureRoom = async (chapter, index, name, opts = {}) => {
    const meta = await page.evaluate(({ch, idx, stepFrames, destroyLaserCtrl, addDenseFire, stopOnWarnings}) => {
      const g = window.__YIXING_GAME__
      g.paused = true
      g.run.chapter = ch
      g.run.roomCount = ch === 1 ? 12 : ch === 2 ? 14 : 16
      g.startRoom(idx)
      g.paused = true
      // Deterministic steps using real CombatSim + Game.stepHazards (no custom judgement!)
      const dt = 1000 / 60
      if (addDenseFire) {
        const make = (id, name, kind, extra = {}) => ({id, name, kind, ...extra})
        g.run.forge.gunId = 'spin'
        g.sim.setWeapon('spin')
        g.run.slots = [
          make('triple', '三重', 'mod', {count: 3}),
          make('blast', '爆裂', 'mod', {provides: ['explosion']}),
          make('amp', '增幅', 'mod', {requires: ['explosion']}),
          make('scatter', '散射弹', 'emit', {provides: ['projectile']}),
          make('hit', '命中触发', 'trigger', {trigger: 'hit'}),
          make('laser', '贯穿激光', 'emit', {provides: ['beam']}),
        ]
        g.sim.setLoadout(g.run.slots)
      }
      for (let i = 0; i < (stepFrames ?? 20); i++) {
        const aimTarget = g.sim.enemies.find(e => !e.dead) ?? g.sim.targets.find(t => !t.dead)
        const aimAngle = aimTarget ? Math.atan2(aimTarget.y - g.sim.player.y, aimTarget.x - g.sim.player.x) : 0
        g.stepHazards(dt)
        g.sim.update(dt, {moveX: 0, moveY: 0, aimAngle, fireHeld: !!addDenseFire, dash: false, vent: false})
        g.handleFx(g.sim.drainFx(), g.sim)
        g.sim.player.hp = Math.max(50, g.sim.player.hp)
        if (stopOnWarnings && i > 60 && g.sim.warnings.length > 0) break
      }
      if (destroyLaserCtrl) {
        const ctrl = g.sim.targets.find(t => /laser|control/i.test(t.tag) && !t.dead)
        if (ctrl) {
          g.sim.applyDamageToTarget(ctrl, 999, 'pulse', {x: ctrl.x, y: ctrl.y})
          g.handleFx(g.sim.drainFx(), g.sim)
          g.stepHazards(dt)
        }
      }
      g.refreshHud(true)
      g.render(performance.now())
      return {
        templateId: g.room.templateId,
        title: g.room.title,
        enemies: g.sim.enemies.filter(e => !e.dead).map(e => ({type: e.type, x: Math.round(e.x), y: Math.round(e.y)})),
        targets: g.sim.targets.map(t => ({id: t.id, tag: t.tag, hp: t.hp, dead: t.dead})),
        hazards: g.room.hazards.map(h => ({id: h.id, kind: h.kind, periodMs: h.periodMs, active: h.active, warning: h.warning})),
        warnings: g.sim.warnings.length,
        enemyBullets: g.sim.enemyBullets.filter(b => !b.dead).length,
      }
    }, {ch: chapter, idx: index, ...opts})
    await page.waitForTimeout(120)
    await shot(page, name, !!opts.alsoGray)
    return meta
  }

  // Room 0 (double_island), Room 1 (octagon_plaza w/ gravity + barrels), Room 2 (cross_bridges w/ laser ctrl active + disabled)
  const r0 = await captureRoom(1, 0, 'ch1-room0', {stepFrames: 25, alsoGray: true})
  const r1 = await captureRoom(1, 1, 'ch1-room1-grav', {stepFrames: 25, alsoGray: true})
  const r2a = await captureRoom(1, 2, 'ch1-room2-laser-on', {stepFrames: 200}) // laser active/warning phase
  const r2b = await captureRoom(1, 2, 'ch1-room2-laser-off', {stepFrames: 200, destroyLaserCtrl: true})

  // Ch2 Titan (forge) with warnings + enemy bullets (exact same frame as before + extra frame stopped on bomb warnings)
  const ch2 = await captureRoom(2, 13, 'ch2-forge-warning', {stepFrames: 255, alsoGray: true})
  const ch2Bomb = await captureRoom(2, 13, 'ch2-forge-bombard', {stepFrames: 600, stopOnWarnings: true, alsoGray: true})
  // Ch3 Titan (corona) with split cores + warnings + enemy bullets
  const ch3 = await captureRoom(3, 15, 'ch3-corona-warning', {stepFrames: 270, alsoGray: true})
  // Ch3 Room 0 & Room 2 (for inspecting identical outline & hazards!)
  const ch3r0 = await captureRoom(3, 0, 'ch3-room0', {stepFrames: 18})
  const ch3r2 = await captureRoom(3, 2, 'ch3-room2', {stepFrames: 18})

  // High-firepower dense combat frame (ch2 forge + triple/blast/amp/scatter/hit/laser)
  await captureRoom(2, 13, 'dense-fire-ch2', {stepFrames: 255, addDenseFire: true})

  // Shop 4 platforms (normal 1280x720 + narrow 900x560)
  await page.evaluate(() => {
    const g = window.__YIXING_GAME__
    g.run.chapter = 1
    g.startRoom(2)
    g.paused = true
    g.run.fragments = 8
    g.run.hp = 80
    g.sim.player.hp = 80
    g.shopSold.clear()
    g.awaiting = {kind: 'shop'}
    g.enterDoor({id: 'd_shop', kind: 'shop', label: '维修', x: 0, y: 0, unlocked: true})
  })
  await page.waitForTimeout(200)
  await shot(page, 'shop-4platforms')

  // Narrow viewport shop check (820x540)
  await page.setViewportSize({width: 820, height: 540})
  await page.waitForTimeout(150)
  await shot(page, 'shop-narrow')

  // Restore 1280x720 for reward + assembly shots
  await page.setViewportSize({width: 1280, height: 720})
  await page.evaluate(() => {
    const g = window.__YIXING_GAME__
    g.awaiting = null
    g.enterDoor({id: 'd_chip', kind: 'chip', label: '芯片', x: 0, y: 0, unlocked: true})
  })
  await page.waitForTimeout(160)
  await shot(page, 'reward-draft')

  await page.keyboard.press('1')
  await page.waitForTimeout(250)
  await page.evaluate(() => {
    const g = window.__YIXING_GAME__
    const make = (id, name, kind, extra = {}) => ({id, name, kind, ...extra})
    g.run.slots = [
      make('widen', '扩散', 'mod', {requires: ['projectile']}),
      make('pulse', '脉冲弹', 'emit', {provides: ['projectile']}),
      make('hit', '命中触发', 'trigger', {trigger: 'hit'}),
      make('laser', '贯穿激光', 'emit', {provides: ['beam']}),
    ]
    g.sim.setLoadout(g.run.slots)
    g.openAssemblyEditor()
  })
  await page.waitForTimeout(200)
  await shot(page, 'assembly-partial')

  // Optional dense combat short WebM video via native canvas.captureStream + MediaRecorder (zero external ffmpeg dependency)
  if (recordVideo) {
    const vPage = await browser.newPage({viewport: {width: 1280, height: 720}, deviceScaleFactor: 1})
    await vPage.goto(`${baseUrl}/?seed=${SEED}&allchips=1`, {waitUntil: 'load'})
    await vPage.waitForSelector('#yxh-start-btn')
    await vPage.locator('#yxh-start-btn').click()
    await vPage.waitForTimeout(250)
    await vPage.evaluate(() => {
      const g = window.__YIXING_GAME__
      const make = (id, name, kind, extra = {}) => ({id, name, kind, ...extra})
      g.run.chapter = 3
      g.run.roomCount = 16
      g.run.forge.gunId = 'spin'
      g.run.slots = [
        make('triple', '三重', 'mod', {count: 3}),
        make('blast', '爆裂', 'mod', {provides: ['explosion']}),
        make('amp', '增幅', 'mod', {requires: ['explosion']}),
        make('scatter', '散射弹', 'emit', {provides: ['projectile']}),
        make('hit', '命中触发', 'trigger', {trigger: 'hit'}),
        make('laser', '贯穿激光', 'emit', {provides: ['beam']}),
      ]
      g.startRoom(15)
      g.autoAim = true
      const stream = g.canvas.captureStream(30)
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm'
      const rec = new MediaRecorder(stream, {mimeType: mime, videoBitsPerSecond: 2_500_000})
      const chunks = []
      rec.ondataavailable = e => { if (e.data && e.data.size > 0) chunks.push(e.data) }
      window.__D2_REC__ = {
        rec,
        done: new Promise(res => {
          rec.onstop = async () => {
            const blob = new Blob(chunks, {type: mime})
            const buf = await blob.arrayBuffer()
            const bytes = new Uint8Array(buf)
            let bin = ''
            for (let i = 0; i < bytes.length; i += 8192) {
              bin += String.fromCharCode(...bytes.subarray(i, i + 8192))
            }
            res(btoa(bin))
          }
        }),
      }
      rec.start(250)
    })
    // Record ~6s of intense live Ch3 Titan dense combat with real movement/dash/firing
    await vPage.mouse.move(720, 320)
    await vPage.mouse.down()
    const keys = ['w', 'd', 's', 'a']
    for (let i = 0; i < 12; i++) {
      const k = keys[i % keys.length]
      await vPage.keyboard.down(k)
      await vPage.waitForTimeout(480)
      await vPage.keyboard.up(k)
      if (i % 4 === 2) await vPage.keyboard.press(' ')
      if (i === 4) {
        await vPage.screenshot({path: path.join(outDir, `${phase}-dense-combat-frame1.png`)})
        console.log(`[SHOT] shots/hajimi/day2/${phase}-dense-combat-frame1.png`)
      }
      if (i === 8) {
        await vPage.screenshot({path: path.join(outDir, `${phase}-dense-combat-frame2.png`)})
        console.log(`[SHOT] shots/hajimi/day2/${phase}-dense-combat-frame2.png`)
      }
      await vPage.evaluate(() => {
        const g = window.__YIXING_GAME__
        if (g.sim && g.sim.player.hp < 35) g.sim.player.hp = 60
      })
    }
    await vPage.mouse.up()
    const webmB64 = await vPage.evaluate(async () => {
      window.__D2_REC__.rec.stop()
      return await window.__D2_REC__.done
    })
    const destVid = path.join(outDir, `${phase}-dense-combat.webm`)
    fs.writeFileSync(destVid, Buffer.from(webmB64, 'base64'))
    await vPage.close()
    console.log(`[VIDEO] shots/hajimi/day2/${phase}-dense-combat.webm (${Math.round(fs.statSync(destVid).size / 1024)} KB)`)
  }

  console.log('\n=== CAPTURE META ===')
  console.log(JSON.stringify({phase, r0, r1, r2a, r2b, ch2, ch3, ch3r0, ch3r2, errors}, null, 2))
  if (errors.length) process.exitCode = 1
} finally {
  if (browser) await browser.close().catch(() => {})
  await server.close().catch(() => {})
}
