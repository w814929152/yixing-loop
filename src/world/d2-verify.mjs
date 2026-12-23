import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const outDir = path.join(root, 'shots', 'hajimi', 'day2')
const d3OutDir = path.join(root, 'shots', 'hajimi', 'day3')
fs.mkdirSync(outDir, {recursive: true})
fs.mkdirSync(d3OutDir, {recursive: true})

const watchdog = setTimeout(() => {
  console.error('[TIMEOUT] d2-verify exceeded 90s watchdog')
  process.exit(2)
}, 90_000)
watchdog.unref()

const checks = []
const errors = []
const check = (name, ok, detail = '') => {
  checks.push({name, ok: !!ok, detail})
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ' — ' + detail : ''}`)
}

const server = await createServer({
  root,
  logLevel: 'error',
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
  const page = await browser.newPage({viewport: {width: 1280, height: 720}, deviceScaleFactor: 1})
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()) })
  page.on('pageerror', e => errors.push('pageerror: ' + (e.stack || e.message)))

  await page.goto(`${baseUrl}/?seed=42&allchips=1`, {waitUntil: 'load'})
  await page.waitForSelector('#yxh-start-btn')
  await page.locator('#yxh-start-btn').click()
  await page.waitForTimeout(350)

  // ── 1. Shop decision card, click-card purchase / cancel, full-HP label, shrink overflow & detail expand ──
  await page.evaluate(() => {
    const g = window.__YIXING_GAME__
    g.paused = true
    g.run.fragments = 8
    g.run.hp = 70
    g.sim.player.hp = 70
    g.run.forge.ownedGuns = ['spark', 'spin', 'dawn', 'void']
    g.run.forge.gunId = 'spin'
    g.sim.setWeapon('spin')
    const make = (id, name, kind, extra = {}) => ({id, name, kind, ...extra})
    g.run.slots = [
      make('pulse', '脉冲弹', 'emit', {provides: ['projectile']}),
      make('hit', '命中触发', 'trigger', {trigger: 'hit'}),
      make('scatter', '散射弹', 'emit', {provides: ['projectile']}),
      make('triple', '三重', 'mod', {count: 3}),
      make('blast', '爆裂', 'mod', {provides: ['explosion']}),
      make('amp', '增幅', 'mod', {requires: ['explosion']}),
    ]
    g.sim.setLoadout(g.run.slots)
    g.refreshHud(true)
    g.shopSold.clear()
    g.awaiting = {kind: 'shop'}
    g.enterDoor({id: 'd_shop', kind: 'shop', label: '维修', x: 0, y: 0, unlocked: true})
  })
  await page.waitForTimeout(200)

  const blocked = await page.evaluate(() => {
    const g = window.__YIXING_GAME__
    const {bag, hp} = g.run
    const door = {id:'d_shop', kind:'shop', label:'维修', x:0, y:0, unlocked:true}
    g.run.bag = Array(bag.length + g.buildShopState().bagFree).fill(g.run.slots[0])
    g.run.hp = g.run.maxHp
    g.enterDoor(door)
    const result = {
      itemCount: document.querySelectorAll('[data-shop-item]').length,
      leftTitle: document.querySelector('.yxh-shop-sec-title')?.textContent?.trim() ?? '',
      heal: document.querySelector('[data-buy-id="heal"]').textContent.trim(),
      disabled: document.querySelector('[data-forge-id="spark"]').disabled,
      slots: document.querySelector('[data-shop-platform="spark"]').textContent.includes('背包还需 2 格'),
    }
    g.run.bag = bag
    g.run.hp = hp
    g.enterDoor(door)
    return result
  })
  check('无需刷新 HUD 即可显示满血、仅留维修补给并阻止退槽溢出', blocked.itemCount === 1 && blocked.leftTitle === '维修补给' && blocked.heal === '生命已满' && blocked.disabled && blocked.slots, JSON.stringify(blocked))
  const shopInfo = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('[data-shop-platform]')]
    const text = document.querySelector('#yxh-modal')?.textContent ?? ''
    const sparkCard = document.querySelector('[data-shop-platform="spark"]')?.textContent ?? ''
    const dawnCard = document.querySelector('[data-shop-platform="dawn"]')?.textContent ?? ''
    const voidCard = document.querySelector('[data-shop-platform="void"]')?.textContent ?? ''
    const closeRect = document.querySelector('#yxh-shop-close')?.getBoundingClientRect()
    return {
      platformCount: rows.length,
      hasInternalField: text.includes('Graph.castCost'),
      sparkCard,
      dawnCard,
      voidCard,
      closeInViewport: !!closeRect && closeRect.bottom <= window.innerHeight && closeRect.top >= 0,
    }
  })
  check(
    '维修站短卡默认显示四平台决策信息且无 Graph.castCost 内部字段、离开按钮在视口内',
    shopInfo.platformCount === 4 &&
      !shopInfo.hasInternalField &&
      shopInfo.closeInViewport &&
      shopInfo.sparkCard.includes('0.13 秒') &&
      shopInfo.sparkCard.includes('电量 100') &&
      shopInfo.sparkCard.includes('超出 2 槽退回背包') &&
      shopInfo.dawnCard.includes('弹匣 12 发') &&
      shopInfo.dawnCard.includes('换弹 1.4 秒') &&
      shopInfo.voidCard.includes('冷却上限 100'),
    JSON.stringify({platformCount: shopInfo.platformCount, hasInternalField: shopInfo.hasInternalField, closeInViewport: shopInfo.closeInViewport})
  )

  // Click supply card -> cancel -> fragments untouched!
  const frag0 = await page.evaluate(() => window.__YIXING_GAME__.run.fragments)
  await page.locator('[data-shop-item="heal"]').click()
  await page.waitForTimeout(120)
  const confirmVisible = (await page.locator('[data-confirm-buy="heal"]').count()) === 1
  await page.locator('[data-cancel-buy]').click()
  await page.waitForTimeout(120)
  const fragAfterCancel = await page.evaluate(() => window.__YIXING_GAME__.run.fragments)
  check('维修站点卡展开确认条并取消：不扣碎片', confirmVisible && fragAfterCancel === frag0, `confirm=${confirmVisible} frag ${frag0}->${fragAfterCancel}`)

  // Click supply card -> confirm buy heal -> HP +30 and fragments -2!
  await page.locator('[data-shop-item="heal"]').click()
  await page.waitForTimeout(120)
  await page.locator('[data-confirm-buy="heal"]').click()
  await page.waitForTimeout(180)
  const afterBuy = await page.evaluate(() => ({
    frag: window.__YIXING_GAME__.run.fragments,
    hp: window.__YIXING_GAME__.run.hp,
    healBtn: document.querySelector('[data-buy-id="heal"]')?.textContent?.trim(),
  }))
  check('维修站点卡确认购买应急修复：生命+30且扣2碎片、标已购', afterBuy.frag === frag0 - 2 && afterBuy.hp === 100 && afterBuy.healBtn === '已购', JSON.stringify(afterBuy))

  // Expand platform detail on demand without triggering forge
  await page.locator('[data-shop-platform="spark"] summary').click()
  await page.waitForTimeout(120)
  const detailOpen = await page.evaluate(() => {
    const det = document.querySelector('[data-shop-platform="spark"] details')
    return {open: !!det?.open, text: det?.textContent ?? '', gun: window.__YIXING_GAME__.run.forge.gunId}
  })
  check('维修站细则按需展开且不误触换平台（展示退回背包芯片名单）', detailOpen.open && detailOpen.gun === 'spin' && detailOpen.text.includes('爆裂') && detailOpen.text.includes('增幅'), JSON.stringify({open: detailOpen.open, gun: detailOpen.gun}))

  // Switch spin(6) -> spark(4) in shop: 2 overflow chips returned to bag!
  const bagBeforeSwitch = await page.evaluate(() => window.__YIXING_GAME__.run.bag.length)
  await page.locator('[data-forge-id="spark"]').click()
  await page.waitForTimeout(220)
  const afterSwitch = await page.evaluate(() => ({
    gun: window.__YIXING_GAME__.run.forge.gunId,
    slotLen: window.__YIXING_GAME__.run.slots.length,
    bagLen: window.__YIXING_GAME__.run.bag.length,
  }))
  check('维修站换平台退槽：spin(6)→spark(4) 超出2枚退回背包且守恒', afterSwitch.gun === 'spark' && afterSwitch.slotLen === 4 && afterSwitch.bagLen === bagBeforeSwitch + 2, JSON.stringify({bagBeforeSwitch, ...afterSwitch}))
  await page.locator('#yxh-shop-close').click()
  await page.waitForTimeout(250)

  // ── 2. Editor: partial skip vs full invalid + breakdown toggle + context.draft borrow return ──
  await page.evaluate(() => {
    const g = window.__YIXING_GAME__
    g.paused = true
    const make = (id, name, kind, extra = {}) => ({id, name, kind, ...extra})
    g.run.slots = [
      make('triple', '三重', 'mod', {count: 3}),
      make('pulse', '脉冲弹', 'emit', {provides: ['projectile']}),
      make('hit', '命中触发', 'trigger', {trigger: 'hit'}),
      make('laser', '贯穿激光', 'emit', {provides: ['beam']}),
    ]
    g.sim.setLoadout(g.run.slots)
    g.openAssemblyEditor()
  })
  await page.waitForTimeout(180)
  // Expand breakdown panel on demand
  await page.locator('#yxh-breakdown-toggle').click()
  await page.waitForTimeout(120)
  const bdVisible = await page.evaluate(() => ({
    exists: !!document.querySelector('#yxh-asm-breakdown'),
    text: document.querySelector('#yxh-asm-breakdown')?.textContent ?? '',
  }))
  await page.screenshot({path: path.join(outDir, 'after-assembly-breakdown.png')})
  check('编辑器按需展开「消耗明细」展示各段作用与总计', bdVisible.exists && bdVisible.text.includes('脉冲弹') && bdVisible.text.includes('贯穿激光'), bdVisible.text.slice(0, 90))

  // Borrow triple alongside ALREADY OWNED triple, place borrowed before real triple, enter trial, Tab return!
  await page.locator('#yxh-asm-borrow').click()
  await page.waitForTimeout(140)
  // Swap borrowed triple (bag 0) into slot 0, moving real triple into bag 0, then put real triple into slot 2 (replacing hit)
  await page.locator('[data-bag="0"]').click()
  await page.locator('.yxh-slots-row [data-slot="0"]').click()
  await page.waitForTimeout(140)
  await page.locator('#yxh-asm-trial').click()
  await page.waitForTimeout(260)
  const inTrial = await page.evaluate(() => ({
    trial: !!window.__YIXING_GAME__.trialSim,
    draftSlot0: window.__YIXING_GAME__.trialDraft?.slots[0]?.id,
    trialSlot0: window.__YIXING_GAME__.trialSim?.slots[0]?.id,
  }))
  await page.keyboard.press('Tab')
  await page.waitForTimeout(240)
  const retBorrow = await page.evaluate(() => ({
    trial: !!window.__YIXING_GAME__.trialSim,
    slot0Borrow: document.querySelector('.yxh-slots-row [data-slot="0"]')?.classList.contains('borrow'),
    borrowBtn: document.querySelector('#yxh-asm-borrow')?.textContent?.trim(),
  }))
  check(
    '试射通过 context.draft 保留借用草稿并在返回编辑器时完整还原',
    inTrial.trial && inTrial.draftSlot0 === '__borrowed_triple__' && inTrial.trialSlot0 === 'triple' && !retBorrow.trial && retBorrow.slot0Borrow && retBorrow.borrowBtn?.includes('归还'),
    JSON.stringify({inTrial, retBorrow})
  )
  await page.locator('#yxh-asm-cancel').click()
  await page.waitForTimeout(200)

  // ── 3. Laser control node destruction -> emitter powered off ──
  const laserOffCheck = await page.evaluate(() => {
    const g = window.__YIXING_GAME__
    g.run.chapter = 1
    g.startRoom(2) // cross_bridges
    g.paused = true
    const ctrl = g.sim.targets.find(t => /laser|control/i.test(t.tag))
    const laser = g.room.hazards.find(h => h.kind === 'laser')
    const beforePeriod = laser?.periodMs
    g.sim.applyDamageToTarget(ctrl, 999, 'pulse', {x: ctrl.x, y: ctrl.y})
    g.handleFx(g.sim.drainFx(), g.sim)
    g.stepHazards(16.67)
    return {beforePeriod, afterPeriod: laser?.periodMs, active: laser?.active, warning: laser?.warning, ctrlDead: ctrl?.dead}
  })
  check('激光节点击破后对应激光基座永久停机', laserOffCheck.ctrlDead && laserOffCheck.afterPeriod >= 1e8 && !laserOffCheck.active && !laserOffCheck.warning, JSON.stringify(laserOffCheck))

  // ── 4. Both Titans (Forge & Corona) warnings & parts verified ──
  const titanCheck = await page.evaluate(() => {
    const g = window.__YIXING_GAME__
    const dt = 1000 / 60
    // Ch2 Forge
    g.run.chapter = 2
    g.run.roomCount = 14
    g.startRoom(13)
    g.paused = true
    let forgeWarn = 0
    for (let i = 0; i < 600; i++) {
      g.sim.update(dt, {moveX: 0, moveY: 0, aimAngle: 0, fireHeld: false, dash: false, vent: false})
      g.sim.player.hp = 100
      if (g.sim.warnings.length > 0) { forgeWarn = g.sim.warnings.length; break }
    }
    const forgeParts = g.sim.targets.filter(t => t.tag === 'boss_part').map(t => t.id)

    // Ch3 Corona
    g.run.chapter = 3
    g.run.roomCount = 16
    g.startRoom(15)
    g.paused = true
    let coronaWarn = 0
    for (let i = 0; i < 600; i++) {
      g.stepHazards(dt)
      g.sim.update(dt, {moveX: 0, moveY: 0, aimAngle: 0, fireHeld: false, dash: false, vent: false})
      g.sim.player.hp = 100
      if (g.sim.warnings.length > 0) { coronaWarn = g.sim.warnings.length; break }
    }
    const coronaParts = g.sim.targets.filter(t => t.tag === 'boss_part').map(t => t.id)
    return {forgeWarn, forgeParts, coronaWarn, coronaParts, coronaShield: g.sim.shieldActive}
  })
  check(
    '两位泰坦预警与部件（锻炉双臂+3落点预警 / 裂冠双核+4落点预警）就位',
    titanCheck.forgeWarn >= 3 && titanCheck.forgeParts.length === 2 && titanCheck.coronaWarn >= 4 && titanCheck.coronaParts.length === 2 && titanCheck.coronaShield,
    JSON.stringify(titanCheck)
  )

  // ── 5. Real Game multi-root trial firing, hit-trigger ownership, stall-on-low-energy, and swap-order UI flow ──
  await page.evaluate(() => {
    const g = window.__YIXING_GAME__
    g.run.chapter = 1
    g.startRoom(0)
    g.paused = true
    const make = (id, name, kind, extra = {}) => ({id, name, kind, ...extra})
    g.run.forge.gunId = 'spark'
    g.sim.setWeapon('spark')
    g.run.slots = [
      make('pulse', '脉冲弹', 'emit', {provides: ['projectile']}),
      make('hit', '命中触发', 'trigger', {trigger: 'hit'}),
      make('scatter', '散射弹', 'emit', {provides: ['projectile']}),
      make('blade', '旋转飞刃', 'emit', {provides: ['projectile', 'disc']}),
    ]
    g.run.bag = []
    g.sim.setLoadout(g.run.slots)
    g.refreshHud(true)
    g.openAssemblyEditor()
  })
  await page.waitForTimeout(180)
  const multiAUI = await page.evaluate(() => ({
    costText: document.querySelector('#yxh-cast-cost')?.textContent ?? '',
    rotVisible: !!document.querySelector('#yxh-rotation-bar'),
    slot0Order: document.querySelector('.yxh-slots-row [data-slot="0"] .yxh-slot-order-tag')?.textContent?.trim() ?? '',
    slot2Order: document.querySelector('.yxh-slots-row [data-slot="2"] .yxh-slot-order-tag')?.textContent?.trim() ?? '',
    slot3Order: document.querySelector('.yxh-slots-row [data-slot="3"] .yxh-slot-order-tag')?.textContent?.trim() ?? '',
  }))
  await page.screenshot({path: path.join(outDir, 'multi-root-orderA.png')})
  check(
    '实机编辑器多主射顺序A展示（12 → 9 / 100 电量、双主射角标、触发子段无角标）',
    multiAUI.costText === '主射成本：12 → 9 / 100 电量' &&
      multiAUI.rotVisible &&
      multiAUI.slot0Order === '第1枪' &&
      multiAUI.slot2Order === '' &&
      multiAUI.slot3Order === '第2枪',
    JSON.stringify(multiAUI)
  )

  const preRealA = await page.evaluate(() => ({
    slots: window.__YIXING_GAME__.run.slots.map(c => c?.id ?? null),
    energy: window.__YIXING_GAME__.sim.player.energy,
  }))
  await page.locator('#yxh-asm-trial').click()
  await page.waitForTimeout(160)
  const trialAResult = await page.evaluate(() => {
    const g = window.__YIXING_GAME__
    g.paused = true
    const s = g.trialSim
    const dt = 1000 / 60
    const initialCosts = [...s.graph.shotCosts]
    const costBefore1 = s.castCost()
    const idle = {moveX: 0, moveY: 0, aimAngle: 0, fireHeld: false, dash: false, vent: false}
    const fire = {...idle, fireHeld: true}
    // Shot 1: pulse (+ hit scatter on dummy)
    s.player.fireCdMs = 0
    s.player.energy = 100
    s.update(dt, fire)
    for (let i = 0; i < 65; i++) s.update(dt, idle)
    const after1 = {
      casts: s.counters.casts,
      costNext: s.castCost(),
      muzzles: s.spawnLog.filter(l => l.origin === 'muzzle').map(l => ({kind: l.kind, rootId: l.rootId})),
      triggers: s.spawnLog.filter(l => l.origin === 'trigger').map(l => ({kind: l.kind, rootId: l.rootId})),
    }
    // Low energy stall: must NOT advance cursor!
    s.player.fireCdMs = 0
    s.player.energy = 8
    for (let i = 0; i < 6; i++) s.update(dt, fire)
    const afterStall = {casts: s.counters.casts, costNext: s.castCost()}
    // Shot 2: blade (energy restored)
    s.player.fireCdMs = 0
    s.player.energy = 100
    s.update(dt, fire)
    for (let i = 0; i < 5; i++) s.update(dt, idle)
    const after2 = {
      casts: s.counters.casts,
      costNext: s.castCost(),
      muzzles: s.spawnLog.filter(l => l.origin === 'muzzle').map(l => ({kind: l.kind, rootId: l.rootId})),
    }
    return {initialCosts, costBefore1, after1, afterStall, after2}
  })
  check(
    '实机试射顺序A：第1枪 pulse+命中scatter同父链，断供停在 9 不换枪，第2枪 blade 后循环回 12',
    JSON.stringify(trialAResult.initialCosts) === '[12,9]' &&
      trialAResult.costBefore1 === 12 &&
      trialAResult.after1.casts === 1 &&
      trialAResult.after1.costNext === 9 &&
      trialAResult.after1.muzzles[0]?.kind === 'pulse' &&
      trialAResult.after1.triggers.length > 0 &&
      trialAResult.after1.triggers.every(t => t.kind === 'scatter' && t.rootId === trialAResult.after1.muzzles[0].rootId) &&
      trialAResult.afterStall.casts === 1 &&
      trialAResult.afterStall.costNext === 9 &&
      trialAResult.after2.casts === 2 &&
      trialAResult.after2.costNext === 12 &&
      trialAResult.after2.muzzles[1]?.kind === 'blade',
    JSON.stringify(trialAResult)
  )

  // Tab back -> real UI click swap slot 0 (pulse) <-> slot 3 (blade) -> Order B
  await page.keyboard.press('Tab')
  await page.waitForTimeout(200)
  await page.locator('.yxh-slots-row [data-slot="0"]').click()
  await page.locator('.yxh-slots-row [data-slot="3"]').click()
  await page.waitForTimeout(160)
  const multiBUI = await page.evaluate(() => ({
    costText: document.querySelector('#yxh-cast-cost')?.textContent ?? '',
    slot0Name: document.querySelector('.yxh-slots-row [data-slot="0"] .yxh-chip-name')?.textContent?.trim() ?? '',
    slot3Name: document.querySelector('.yxh-slots-row [data-slot="3"] .yxh-chip-name')?.textContent?.trim() ?? '',
  }))
  await page.screenshot({path: path.join(outDir, 'multi-root-orderB.png')})
  check(
    '实机编辑器换序B（点击交换槽1与槽4）：更新为 17 → 4 / 100 电量且飞刃为第1枪',
    multiBUI.costText === '主射成本：17 → 4 / 100 电量' &&
      multiBUI.slot0Name.includes('旋转飞刃') &&
      multiBUI.slot3Name.includes('脉冲弹'),
    JSON.stringify(multiBUI)
  )

  await page.locator('#yxh-asm-trial').click()
  await page.waitForTimeout(160)
  const trialBResult = await page.evaluate(() => {
    const g = window.__YIXING_GAME__
    g.paused = true
    const s = g.trialSim
    const dt = 1000 / 60
    const idle = {moveX: 0, moveY: 0, aimAngle: 0, fireHeld: false, dash: false, vent: false}
    const fire = {...idle, fireHeld: true}
    const costBefore1 = s.castCost()
    s.player.fireCdMs = 0
    s.player.energy = 100
    s.update(dt, fire)
    for (let i = 0; i < 110; i++) s.update(dt, idle)
    const after1 = {
      costNext: s.castCost(),
      muzzles: s.spawnLog.filter(l => l.origin === 'muzzle').map(l => ({kind: l.kind, rootId: l.rootId})),
      triggers: s.spawnLog.filter(l => l.origin === 'trigger').map(l => ({kind: l.kind, rootId: l.rootId})),
    }
    s.player.fireCdMs = 0
    s.player.energy = 100
    s.update(dt, fire)
    for (let i = 0; i < 5; i++) s.update(dt, idle)
    const after2 = {
      costNext: s.castCost(),
      muzzles: s.spawnLog.filter(l => l.origin === 'muzzle').map(l => ({kind: l.kind, rootId: l.rootId})),
    }
    return {costBefore1, after1, after2}
  })
  check(
    '实机试射顺序B：第1枪反转成 blade（触发scatter跟父链）→ 4，第2枪 pulse → 回 17',
    trialBResult.costBefore1 === 17 &&
      trialBResult.after1.costNext === 4 &&
      trialBResult.after1.muzzles[0]?.kind === 'blade' &&
      trialBResult.after1.triggers.length > 0 &&
      trialBResult.after1.triggers.every(t => t.kind === 'scatter' && t.rootId === trialBResult.after1.muzzles[0].rootId) &&
      trialBResult.after2.costNext === 17 &&
      trialBResult.after2.muzzles[1]?.kind === 'pulse',
    JSON.stringify(trialBResult)
  )

  await page.keyboard.press('Tab')
  await page.waitForTimeout(180)
  await page.locator('#yxh-asm-cancel').click()
  await page.waitForTimeout(180)
  const postReal = await page.evaluate(() => ({
    slots: window.__YIXING_GAME__.run.slots.map(c => c?.id ?? null),
    energy: window.__YIXING_GAME__.sim.player.energy,
  }))
  check(
    '多主射试射取消后局内真实配置与资源未受污染',
    JSON.stringify(postReal.slots) === JSON.stringify(preRealA.slots) && postReal.energy === preRealA.energy,
    JSON.stringify({preRealA, postReal})
  )

  // ── 6. Verify current Day 3 FIXED_DROPS policy (no free guns; room 1 hit/scatter/triple, room 3 loop) ──
  const dropsCheck = await page.evaluate(async () => {
    const {FIXED_DROPS} = await import('/src/engine/run.ts')
    return {
      r0Chips: FIXED_DROPS[0]?.chips ?? [],
      r1Gun: FIXED_DROPS[1]?.gun ?? null,
      r1Chips: FIXED_DROPS[1]?.chips ?? null,
      r2Gun: FIXED_DROPS[2]?.gun ?? null,
      r2Chips: FIXED_DROPS[2]?.chips ?? [],
    }
  })
  check(
    'Day3 固定掉落口径确认：取消赠枪，首房命中/散射/三重，三房回流',
    JSON.stringify(dropsCheck.r0Chips) === '["hit","scatter","triple"]' &&
      dropsCheck.r1Gun === null &&
      dropsCheck.r1Chips === null &&
      dropsCheck.r2Gun === null &&
      JSON.stringify(dropsCheck.r2Chips) === '["loop"]',
    JSON.stringify(dropsCheck)
  )

  // ── 7. Real Game Day 3 end-to-end: unlock spin -> expand 4x -> upgrade 3x -> 10-slot assembly/trial/commit/HUD -> shrink 10->4 ──
  await page.evaluate(() => {
    const g = window.__YIXING_GAME__
    g.paused = true
    g.run.fragments = 40
    g.run.forge.ownedGuns = ['spark']
    g.run.forge.gunId = 'spark'
    g.run.growth = {
      spark: {level: 0, slotTier: 0},
      dawn: {level: 0, slotTier: 0},
      void: {level: 0, slotTier: 0},
      spin: {level: 0, slotTier: 0},
    }
    const make = (id, name, kind, extra = {}) => ({id, name, kind, ...extra})
    g.run.slots = [make('pulse', '脉冲弹', 'emit', {provides: ['projectile']}), null, null, null]
    g.run.bag = []
    g.sim.setWeapon('spark', g.run.growth.spark)
    g.sim.setLoadout(g.run.slots)
    g.refreshHud(true)
    g.shopSold.clear()
    g.awaiting = {kind: 'shop'}
    g.enterDoor({id: 'd_shop_d3', kind: 'shop', label: '维修', x: 0, y: 0, unlocked: true})
  })
  await page.waitForTimeout(160)
  // Unlock spin (cost 3 -> 37)
  await page.locator('[data-unlock-weapon="spin"]').click()
  await page.waitForTimeout(100)
  // Expand spin 4 times (2+3+5+8=18 -> 19, slotCount=10)
  for (let i = 0; i < 4; i++) {
    await page.locator('[data-expand-slot="spin"]').click()
    await page.waitForTimeout(80)
  }
  // Upgrade spin 3 times (2+4+6=12 -> 7, level=3)
  for (let i = 0; i < 3; i++) {
    await page.locator('[data-upgrade-weapon="spin"]').click()
    await page.waitForTimeout(80)
  }
  const shopAfterGrowth = await page.evaluate(() => ({
    frag: window.__YIXING_GAME__.run.fragments,
    owned: window.__YIXING_GAME__.run.forge.ownedGuns,
    spinGrowth: window.__YIXING_GAME__.run.growth.spin,
    expDisabled: document.querySelector('[data-expand-slot="spin"]')?.disabled ?? false,
    expText: document.querySelector('[data-expand-slot="spin"]')?.textContent?.trim() ?? '',
    upgDisabled: document.querySelector('[data-upgrade-weapon="spin"]')?.disabled ?? false,
    upgText: document.querySelector('[data-upgrade-weapon="spin"]')?.textContent?.trim() ?? '',
    spinCardText: document.querySelector('[data-shop-platform="spin"]')?.textContent ?? '',
  }))
  await page.screenshot({path: path.join(d3OutDir, 'live-game-shop-growth.png')})
  check(
    '真实维修站：解锁旋星(3)→扩槽4次(18)→升满3级(12)，余额 40→7，按钮锁定已满槽/已满级',
    shopAfterGrowth.frag === 7 &&
      shopAfterGrowth.owned.includes('spin') &&
      shopAfterGrowth.spinGrowth.slotTier === 4 &&
      shopAfterGrowth.spinGrowth.level === 3 &&
      shopAfterGrowth.expDisabled &&
      shopAfterGrowth.expText.includes('已满槽') &&
      shopAfterGrowth.upgDisabled &&
      shopAfterGrowth.upgText.includes('已满级') &&
      shopAfterGrowth.spinCardText.includes('10/10 槽') &&
      shopAfterGrowth.spinCardText.includes('Lv.3/3'),
    JSON.stringify({frag: shopAfterGrowth.frag, spinGrowth: shopAfterGrowth.spinGrowth, expText: shopAfterGrowth.expText, upgText: shopAfterGrowth.upgText})
  )

  // Switch to spin (10 slots) -> close shop -> open real Tab assembly with Codex 10-slot case -> trial -> commit -> HUD -> shrink to spark (4)
  await page.locator('[data-forge-id="spin"]').click()
  await page.waitForTimeout(140)
  await page.locator('#yxh-shop-close').click()
  await page.waitForTimeout(160)
  await page.evaluate(() => {
    const g = window.__YIXING_GAME__
    const C = {
      pulse: {id: 'pulse', name: '脉冲弹', kind: 'emit', provides: ['projectile']},
      scatter: {id: 'scatter', name: '散射弹', kind: 'emit', provides: ['projectile']},
      laser: {id: 'laser', name: '贯穿激光', kind: 'emit', provides: ['beam']},
      blade: {id: 'blade', name: '旋转飞刃', kind: 'emit', provides: ['projectile', 'disc']},
      triple: {id: 'triple', name: '三重', kind: 'mod', count: 3},
      track: {id: 'track', name: '追踪', kind: 'mod', requires: ['projectile']},
      hit: {id: 'hit', name: '命中触发', kind: 'trigger', trigger: 'hit'},
      loop: {id: 'loop', name: '回流', kind: 'loop'},
    }
    const copy = (id) => ({...C[id], requires: C[id].requires ? [...C[id].requires] : undefined, provides: C[id].provides ? [...C[id].provides] : undefined})
    g.run.slots = ['track', 'pulse', 'hit', 'laser', 'hit', 'blade', 'triple', 'scatter', 'hit', 'loop'].map(copy)
    g.run.bag = []
    g.sim.setLoadout(g.run.slots)
    g.refreshHud(true)
    g.openAssemblyEditor()
  })
  await page.waitForTimeout(160)
  const liveAsm10 = await page.evaluate(() => ({
    slotCount: document.querySelectorAll('.yxh-slots-row .yxh-chip-slot').length,
    costText: document.querySelector('#yxh-cast-cost')?.textContent ?? '',
    anchorText: document.querySelector('#yxh-gun-anchor')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
  }))
  await page.locator('#yxh-asm-trial').click()
  await page.waitForTimeout(160)
  const liveTrial10 = await page.evaluate(() => ({
    trialLen: window.__YIXING_GAME__.trialSim?.slots?.length ?? 0,
    trialMaxEn: window.__YIXING_GAME__.trialSim?.player?.maxEnergy ?? 0,
    trialCosts: [...(window.__YIXING_GAME__.trialSim?.graph?.shotCosts ?? [])],
  }))
  await page.keyboard.press('Tab')
  await page.waitForTimeout(160)
  await page.locator('#yxh-asm-commit').click()
  await page.waitForTimeout(160)
  const liveHud10 = await page.evaluate(() => {
    const bl = document.querySelector('.yxh-hud-bl')?.getBoundingClientRect()
    const bc = document.querySelector('.yxh-hud-bc')?.getBoundingClientRect()
    return {
      runLen: window.__YIXING_GAME__.run.slots.length,
      simMaxEn: window.__YIXING_GAME__.sim?.player?.maxEnergy ?? 0,
      miniSlots: document.querySelectorAll('.yxh-hud-bl .yxh-mini-slot').length,
      noOverlap: !!bl && !!bc && bl.right < bc.left,
    }
  })
  await page.screenshot({path: path.join(d3OutDir, 'live-game-10slot-hud.png')})

  // Shrink spin(10) -> spark(4) via real editor & commit
  await page.keyboard.press('Tab')
  await page.waitForTimeout(160)
  await page.locator('#yxh-modal [data-weapon-id="spark"]').click()
  await page.waitForTimeout(120)
  await page.locator('#yxh-asm-commit').click()
  await page.waitForTimeout(160)
  const liveShrink = await page.evaluate(() => ({
    gun: window.__YIXING_GAME__.run.forge.gunId,
    slotsLen: window.__YIXING_GAME__.run.slots.length,
    bagLen: window.__YIXING_GAME__.run.bag.length,
    simMaxEn: window.__YIXING_GAME__.sim?.player?.maxEnergy ?? 0,
  }))
  check(
    '真实 Game 10槽全链路：29→20/250、试射maxEnergy=250、提交HUD零重叠、切回4槽星火退6枚守恒',
    liveAsm10.slotCount === 10 &&
      liveAsm10.costText === '主射成本：29 → 20 / 250 电量' &&
      liveAsm10.anchorText.includes('Lv.3') &&
      liveTrial10.trialLen === 10 &&
      liveTrial10.trialMaxEn === 250 &&
      JSON.stringify(liveTrial10.trialCosts) === '[29,20]' &&
      liveHud10.runLen === 10 &&
      liveHud10.simMaxEn === 250 &&
      liveHud10.miniSlots === 10 &&
      liveHud10.noOverlap &&
      liveShrink.gun === 'spark' &&
      liveShrink.slotsLen === 4 &&
      liveShrink.bagLen === 6 &&
      liveShrink.simMaxEn === 100,
    JSON.stringify({liveAsm10, liveTrial10, liveHud10, liveShrink})
  )

  check('浏览器控制台零报错', errors.length === 0, errors.join(' | '))
} finally {
  if (browser) await browser.close().catch(() => {})
  await server.close().catch(() => {})
}

const passed = checks.filter(c => c.ok).length
console.log(`\nSUMMARY: ${passed}/${checks.length} checks passed`)
if (passed !== checks.length) process.exit(1)
