// v1.8 整链路真实浏览器回归（dist 静态站）：固定供能平台 + 修饰持续覆盖 + 试射独立资源 + 草稿换平台 + 维修站平台合成/保护 + 首章通关
import {chromium} from 'playwright-core'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const shots = path.join(root, 'shots')
fs.mkdirSync(shots, {recursive: true})
const MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json'}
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
const url = `http://127.0.0.1:${server.address().port}/?seed=42`
const browser = await chromium.launch({executablePath: process.env.YXH_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--mute-audio']})
const page = await browser.newPage({viewport: {width: 1280, height: 720}, deviceScaleFactor: 1})
const errors = []
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()) })
page.on('pageerror', e => errors.push('pageerror: ' + (e.stack || e.message)))

const snap = () => page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const s = g.trialSim ?? g.sim
  const modal = document.querySelector('#yxh-modal')
  return {
    mode: g.mode, paused: g.paused, idx: g.run?.roomIndex, seed: g.run?.seed,
    hp: s?.player.hp, energy: s?.player.energy, maxEnergy: s?.player.maxEnergy,
    cleared: g.clearedHandled, kills: s?.counters.kills, shots: s?.counters.shots, hits: s?.counters.hits,
    casts: s?.counters.casts, dmg: s?.counters.damageDealt,
    modalVisible: !!modal && !modal.classList.contains('yxh-hidden'),
    rewardOpts: [...document.querySelectorAll('[data-reward-id]')].map(e => e.dataset.rewardId),
    bag: g.run?.bag.map(c => c.id), slots: g.run?.slots.map(c => c?.id ?? null),
    gun: g.run?.forge.gunId, power: g.sim?.powerId, ownedGuns: g.run?.forge.ownedGuns,
    trial: !!g.trialSim, trialShots: g.trialSim?.counters.shots, trialDmg: g.trialSim?.counters.damageDealt,
    trialGun: g.trialSim?.weapon.id, trialPower: g.trialSim?.powerId,
    realEnergy: g.sim?.player.energy, runEnergy: g.run?.energy, trialEnergy: g.trialSim?.player.energy,
    realShots: g.sim?.counters.shots, trialReloading: g.trialSim?.player.reloading, trialOverheated: g.trialSim?.player.overheated,
    simGun: g.sim?.weapon.id, simPower: g.sim?.powerId, simMaxEnergy: g.sim?.player.maxEnergy,
    banner: document.querySelector('.yxh-banner')?.textContent ?? '',
    bannerShown: !!document.querySelector('.yxh-banner:not(.yxh-hidden)'),
    shield: g.sim?.shieldActive, bossHp: g.sim?.boss()?.hp, bossType: g.sim?.boss()?.type ?? null,
    nodeHp: g.sim?.targets.filter(t => t.kind === 'node' || t.tag === 'boss_part').map(t => t.hp),
  }
})
const shot = async name => page.screenshot({path: path.join(shots, name)})
const clearByDebug = async () => {
  for (let round = 0; round < 8; round++) {
    await page.evaluate(() => { const g = window.__YIXING_GAME__; for (const e of g.sim.enemies) { e.hp = 0; e.dead = true } })
    await page.waitForTimeout(1000)
    const s = await snap()
    if (s.cleared) return s
  }
  return await snap()
}
const useDoor = async (kind) => {
  const ok = await page.evaluate(k => {
    const g = window.__YIXING_GAME__
    const d = g.room.doorOptions.find(d => d.kind === k) || g.room.doorOptions[0]
    g.sim.player.x = d.x; g.sim.player.y = d.y
    return d.kind
  }, kind)
  await page.keyboard.press('e')
  await page.waitForTimeout(380)
  return ok
}

await page.goto(url, {waitUntil: 'load'})
await page.waitForTimeout(400)
check('start screen visible', (await page.locator('#yxh-start-btn').count()) === 1)
await page.locator('#yxh-start-btn').click()
await page.waitForTimeout(400)
let st = await snap()
check('run starts: spark platform (4 slots, fixed battery) with preinstalled pulse', st.mode === 'playing' && st.idx === 0 && st.gun === 'spark' && st.power === 'battery' && JSON.stringify(st.slots) === JSON.stringify(['pulse', null, null, null]) && st.energy === 100, JSON.stringify({gun: st.gun, power: st.power, energy: st.energy, slots: st.slots}))

// ── 真实输入清首房（脉冲弹）→ 固定掉落 hit/scatter/triple ──
await page.keyboard.press('j')
await page.mouse.move(640, 360)
await page.mouse.down()
let cleared = false
// 2026-12-22 晚：怪物初始血量 ×2.5 后，首房初始脉冲弹清场约需 30s（旧 20s 预算会超时）；放宽到 60s 仍只等真实清场。
for (let i = 0; i < 240; i++) {
  await page.waitForTimeout(250)
  const s = await snap()
  if (s.cleared || s.mode !== 'playing') { cleared = true; break }
}
await page.mouse.up()
st = await snap()
check('room 0 cleared with real input (spark 4-slot + pulse, battery)', cleared && st.cleared && st.casts > 0 && st.shots > 0, `casts=${st.casts} shots=${st.shots} hp=${st.hp} energy=${Math.round(st.energy)}`)
check('fixed drop after first battle: hit + scatter + triple (no power drop)', JSON.stringify(st.bag) === JSON.stringify(['hit', 'scatter', 'triple']), JSON.stringify(st.bag))
await shot('50-v18-cleared-room0.png')

// ── 芯片门 → 三选一 → Q刷新 → 1 领取 → 第 2 间 ──
await useDoor('chip')
st = await snap()
check('reward modal opens with 3 chip options (chips only)', st.rewardOpts.length === 3 && st.modalVisible, JSON.stringify(st.rewardOpts))
const beforeOpts = st.rewardOpts.join(',')
await page.keyboard.press('q')
await page.waitForTimeout(350)
st = await snap()
check('Q reroll gives a fresh set', st.rewardOpts.length === 3 && st.rewardOpts.join(',') !== beforeOpts, JSON.stringify(st.rewardOpts))
await page.keyboard.press('1')
await page.waitForTimeout(500)
st = await snap()
check('picking reward advances to room 1', st.idx === 1 && st.mode === 'playing' && !st.modalVisible, JSON.stringify({idx: st.idx, bag: st.bag}))

// ── 装入 三重→脉冲弹→命中→散射弹（4 槽星火），试射：固定电池独立扣费 ──
await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const pool = [...g.run.slots.filter(Boolean), ...g.run.bag]
  g.run.slots = ['triple', 'pulse', 'hit', 'scatter'].map(id => {
    const index = pool.findIndex(chip => chip.id === id)
    if (index < 0) throw Error('missing starter chip ' + id)
    return pool.splice(index, 1)[0]
  })
  g.run.bag = pool
  g.sim.setLoadout(g.run.slots)
})
await page.keyboard.press('Tab')
await page.waitForTimeout(350)
st = await snap()
check('Tab opens v1.8 assembly editor with fixed platform anchor', st.modalVisible && st.paused === true && (await page.locator('#yxh-gun-anchor').count()) === 1)
await shot('51-v18-assembly.png')
await page.locator('#yxh-asm-trial').click()
await page.waitForTimeout(400)
st = await snap()
check('trial starts with draft platform + fixed battery, full independent resource 100', st.trial === true && st.paused === false && st.trialGun === 'spark' && st.trialPower === 'battery' && st.trialEnergy === 100, JSON.stringify({trialGun: st.trialGun, trialPower: st.trialPower, trialEnergy: st.trialEnergy}))
const real0 = {energy: st.realEnergy, run: st.runEnergy, shots: st.realShots}
await page.mouse.move(640, 360)
await page.mouse.down()
await page.waitForTimeout(1400)
await page.mouse.up()
st = await snap()
check('Order A in trial: triple→pulse→hit→scatter (v1.8 triple persists: each route hit → 3 scatter groups)', (st.trialShots ?? 0) >= 20 && (st.trialDmg ?? 0) > 0, `trialShots=${st.trialShots} trialDmg=${st.trialDmg}`)
check('trial spends its own castCost (24) from fixed battery, not infinite', st.trialEnergy < 96 && st.trialEnergy >= 0, `trialEnergy=${st.trialEnergy?.toFixed(2)} (started 100, castCost 24)`)
check('trial leaves real battle resource/state untouched', st.realEnergy === real0.energy && st.runEnergy === real0.run && st.realShots === real0.shots, JSON.stringify({realEnergy: st.realEnergy, runEnergy: st.runEnergy}))
await shot('52-v18-trial.png')
await page.keyboard.press('Tab')
await page.waitForTimeout(400)
st = await snap()
check('Tab returns to editor, slots preserved', st.trial === false && st.modalVisible === true && st.paused === true && JSON.stringify(st.slots) === JSON.stringify(['triple', 'pulse', 'hit', 'scatter']), JSON.stringify(st.slots))
await page.locator('#yxh-asm-cancel').click()
await page.waitForTimeout(400)
st = await snap()
check('cancel trial edit: real battle still spark×battery, not drained by trial', st.modalVisible === false && st.paused === false && st.gun === 'spark' && st.power === 'battery' && st.realEnergy >= real0.energy - 0.01 && st.runEnergy === real0.run && st.realShots === real0.shots, JSON.stringify({gun: st.gun, power: st.power, realEnergy: st.realEnergy}))

// 第二房只结算门奖励。
st = await clearByDebug()
check('room 1 cleared (debug fast-forward)', st.cleared === true && st.idx === 1)
check('second room grants no platform or extra chips', st.ownedGuns.length === 1 && st.bag.length === 1, JSON.stringify(st.bag))
await useDoor('chip')
st = await snap()
if (st.rewardOpts.length) { await page.keyboard.press('1'); await page.waitForTimeout(450); st = await snap() }
check('door from room 1 leads to room 2', st.idx === 2 && st.mode === 'playing', `idx=${st.idx}`)

// 第三房保底回流。
st = await clearByDebug()
check('room 2 cleared', st.cleared === true && st.idx === 2)
check('third room grants loop only, no free platforms', st.ownedGuns.length === 1 && st.bag.length === 3 && st.bag.at(-1) === 'loop', JSON.stringify(st.bag))
// 下半段使用已解锁存量做换枪回归。购买路径由 e2e-growth.mjs 从空白局验证。
await page.evaluate(() => window.__YIXING_GAME__.run.forge.ownedGuns.push('dawn', 'spin'))

// ── 编辑器草稿换平台（未提交）→ 实际试射用 dawn+固定 magazine（上限 12，castCost 6 发/枪）──
check('equipped before draft test is spark×battery', st.gun === 'spark' && st.power === 'battery' && st.slots.length === 4)
await page.keyboard.press('Tab')
await page.waitForTimeout(350)
await page.locator('#yxh-modal [data-weapon-id="dawn"]').click()
await page.waitForTimeout(250)
await page.locator('#yxh-asm-trial').click()
await page.waitForTimeout(400)
st = await snap()
check('trial after uncommitted draft switch uses draft platform dawn + fixed magazine (max 12)', st.trial === true && st.trialGun === 'dawn' && st.trialPower === 'magazine' && st.maxEnergy === 12, JSON.stringify({trialGun: st.trialGun, trialPower: st.trialPower, maxEnergy: st.maxEnergy}))
const real1 = {energy: st.realEnergy, run: st.runEnergy, shots: st.realShots}
await page.mouse.move(640, 360)
await page.mouse.down()
await page.waitForTimeout(2300)
await page.mouse.up()
st = await snap()
check('dawn draft trial fires and spends own magazine (castCost 6 bullets; reload/consume) with real sim untouched', (st.trialShots ?? 0) > 0 && (st.trialEnergy < 12 || st.trialReloading) && st.realEnergy === real1.energy && st.runEnergy === real1.run && st.realShots === real1.shots, JSON.stringify({trialShots: st.trialShots, trialEnergy: st.trialEnergy, trialReloading: st.trialReloading, realEnergy: st.realEnergy}))
await page.keyboard.press('Tab')
await page.waitForTimeout(400)
st = await snap()
const draftWeapon = await page.evaluate(() => document.querySelector('#yxh-modal [data-weapon-id].active')?.dataset.weaponId)
check('Tab returns to editor with draft dawn selected; real config still spark×battery', st.trial === false && st.modalVisible === true && draftWeapon === 'dawn' && st.gun === 'spark' && st.power === 'battery' && st.realEnergy === real1.energy, JSON.stringify({draftWeapon, gun: st.gun, power: st.power}))
await page.locator('#yxh-asm-cancel').click()
await page.waitForTimeout(400)
st = await snap()
check('cancel discards draft platform switch: battle remains spark×battery, no trial cost written back', st.modalVisible === false && st.paused === false && st.gun === 'spark' && st.power === 'battery' && st.realEnergy >= real1.energy - 0.01 && st.runEnergy === real1.run && st.realShots === real1.shots, JSON.stringify({gun: st.gun, power: st.power, realEnergy: st.realEnergy, runEnergy: st.runEnergy}))

// 提交草稿换平台 dawn：sim 切到 dawn×固定 magazine（maxEnergy 12）；再切回 spark×固定 battery（100）
await page.keyboard.press('Tab'); await page.waitForTimeout(350)
await page.locator('#yxh-modal [data-weapon-id="dawn"]').click(); await page.waitForTimeout(150)
await page.locator('#yxh-asm-commit').click(); await page.waitForTimeout(400)
st = await snap()
check('committing draft dawn applies dawn×magazine to run & real sim (maxEnergy 12)', st.modalVisible === false && st.paused === false && st.gun === 'dawn' && st.power === 'magazine' && st.simGun === 'dawn' && st.simPower === 'magazine' && st.simMaxEnergy === 12, JSON.stringify({gun: st.gun, power: st.power, simGun: st.simGun, simPower: st.simPower, maxEnergy: st.simMaxEnergy}))
await page.keyboard.press('Tab'); await page.waitForTimeout(350)
await page.locator('#yxh-modal [data-weapon-id="spark"]').click(); await page.waitForTimeout(150)
await page.locator('#yxh-asm-commit').click(); await page.waitForTimeout(400)
st = await snap()
check('committing switch back restores spark×battery on run & real sim', st.gun === 'spark' && st.power === 'battery' && st.simGun === 'spark' && st.simPower === 'battery' && st.simMaxEnergy === 100 && st.slots.length === 4, JSON.stringify({gun: st.gun, power: st.power, simGun: st.simGun, simPower: st.simPower, maxEnergy: st.simMaxEnergy, slotLen: st.slots.length}))

// ── 平台槽位差异：spark(4) → spin(6 扩容补空) → 填两枚芯片 → spark(4) 缩容退 2 枚回背包；守恒 ──
await page.keyboard.press('Tab'); await page.waitForTimeout(350)
await page.locator('#yxh-modal [data-weapon-id="spin"]').click(); await page.waitForTimeout(200)
await page.locator('#yxh-asm-commit').click(); await page.waitForTimeout(400)
st = await snap()
check('commit spin platform (6 slots, battery capacity 160): slots expand 4→6 with empty slots', st.gun === 'spin' && st.power === 'battery' && st.simMaxEnergy === 160 && st.slots.length === 6 && st.slots.slice(4).every(x => x === null), JSON.stringify({gun: st.gun, power: st.power, maxEnergy: st.simMaxEnergy, slots: st.slots}))
await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  for (let i = 4; i < 6; i++) if (!g.run.slots[i] && g.run.bag.length) g.run.slots[i] = g.run.bag.shift()
  g.sim.setLoadout(g.run.slots)
})
st = await snap()
const bagBeforeShrink = st.bag.length
check('spin 6 slots filled for shrink test', st.slots.length === 6 && st.slots.filter(Boolean).length === 6, JSON.stringify({slots: st.slots, bag: st.bag.length}))
await page.keyboard.press('Tab'); await page.waitForTimeout(350)
await page.locator('#yxh-modal [data-weapon-id="spark"]').click(); await page.waitForTimeout(200)
await page.locator('#yxh-asm-commit').click(); await page.waitForTimeout(400)
st = await snap()
check('commit spark 4 slots from spin: 2 overflow chips returned to bag (conserved), sim.spark capacity 100', st.gun === 'spark' && st.power === 'battery' && st.simMaxEnergy === 100 && st.slots.length === 4 && st.slots.every(Boolean) && st.bag.length === bagBeforeShrink + 2, JSON.stringify({gun: st.gun, power: st.power, maxEnergy: st.simMaxEnergy, slotLen: st.slots.length, bag: st.bag.length, bagBefore: bagBeforeShrink}))

// ── 维修站（按平台合成、固定供能）：直换平台空攻击保护 + dawn 合成/商店直试 ──
const shopKind = await useDoor('shop')
st = await snap()
check('room 2 offers a shop door; shop opens with platform recipes only', shopKind === 'shop' && st.modalVisible && st.paused === true && (await page.locator('[data-forge-id="dawn"]').count()) === 1 && (await page.locator('[data-forge-id="spin"]').count()) === 1, JSON.stringify({shopKind, modal: st.modalVisible}))
await shot('53-v18-shop.png')
check('shop active trial button marks equipped platform spark as 试射 (no spark:power combo ids)', ((await page.locator('[data-forge-id="spark"]').textContent()) ?? '').includes('试射') && st.gun === 'spark' && st.power === 'battery', JSON.stringify({gun: st.gun, power: st.power}))
// 空攻击保护：spin 6 槽仅第 6 槽放脉冲弹 → 直换 spark 4 槽会被截掉唯一攻击 → 任何写入前拒绝
await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const pulse = g.run.slots.find(c => c && c.id === 'pulse') ?? {id: 'pulse', name: '脉冲弹', kind: 'emit'}
  g.run.forge.gunId = 'spin'; g.sim.setWeapon('spin')
  g.run.slots = [null, null, null, null, null, pulse]
  g.sim.setLoadout(g.run.slots)
})
const bypassBefore = await snap()
await page.locator('[data-forge-id="spark"]').click()
await page.waitForTimeout(350)
st = await snap()
check('shop spin(6)→spark(4) rejected when truncation would remove only attack chip (slot 6 pulse): config/bag preserved + hint', st.gun === 'spin' && st.simGun === 'spin' && st.slots.length === 6 && st.slots[5] === 'pulse' && st.slots.slice(0, 5).every(x => x === null) && JSON.stringify(st.bag) === JSON.stringify(bypassBefore.bag) && st.bannerShown && st.banner.includes('没有有效攻击芯片') && st.banner.includes('前 4 槽'), JSON.stringify({gun: st.gun, slotLen: st.slots.length, slot6: st.slots[5], bag: st.bag.length, banner: st.banner}))
// 把脉冲弹移到第 1 槽后同一按钮即可成功切回 spark×battery
await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const pulse = g.run.slots[5]
  g.run.slots = [pulse, null, null, null, null, null]
  g.sim.setLoadout(g.run.slots)
})
await page.locator('[data-forge-id="spark"]').click()
await page.waitForTimeout(400)
st = await snap()
check('after moving pulse to slot 1, shop switch spin→spark succeeds (4 slots, battery capacity 100, shop reopens)', st.gun === 'spark' && st.power === 'battery' && st.simGun === 'spark' && st.slots.length === 4 && st.slots[0] === 'pulse' && st.simMaxEnergy === 100 && st.modalVisible, JSON.stringify({gun: st.gun, power: st.power, slotLen: st.slots.length, maxEnergy: st.simMaxEnergy, modal: st.modalVisible}))
// 商店按平台合成 dawn（固定 magazine，容量 12）
await page.locator('[data-forge-id="dawn"]').click()
await page.waitForTimeout(400)
st = await snap()
check('shop forge dawn platform → dawn×magazine fixed supply (maxEnergy 12, full 12), shop reopens', st.gun === 'dawn' && st.power === 'magazine' && st.simGun === 'dawn' && st.simMaxEnergy === 12 && st.energy === 12 && st.modalVisible, JSON.stringify({gun: st.gun, power: st.power, energy: st.energy, max: st.maxEnergy}))
check('shop shows dawn as equipped trial button, spark remains available', ((await page.locator('[data-forge-id="dawn"]').textContent()) ?? '').includes('试射') && (await page.locator('[data-forge-id="spark"]').count()) === 1)
await shot('54-v18-shop-dawn.png')
// 商店直试：用已装备 dawn×magazine
await page.locator('[data-forge-id="dawn"]').click()
await page.waitForTimeout(500)
st = await snap()
check('shop active-platform trial enters trial with equipped dawn×magazine', st.trial === true && st.paused === false && st.trialGun === 'dawn' && st.trialPower === 'magazine' && st.maxEnergy === 12, JSON.stringify({trial: st.trial, gun: st.trialGun, power: st.trialPower}))
await page.keyboard.press('Tab'); await page.waitForTimeout(400)
st = await snap()
check('shop trial returns to assembly via Tab', st.trial === false && st.paused === true && st.modalVisible)
await page.keyboard.press('Escape'); await page.waitForTimeout(400)
st = await snap()
check('cancel returns to cleared room 2, shop closed, equipped still dawn×magazine', st.trial === false && st.paused === false && st.idx === 2 && st.gun === 'dawn' && st.power === 'magazine')
await useDoor('shop')
st = await snap()
check('shop reopens after trial', st.paused === true && st.modalVisible)
await page.locator('#yxh-shop-close').click()
await page.waitForTimeout(500)
st = await snap()
check('closing shop advances to room 3 and resumes', st.idx === 3 && st.paused === false && st.mode === 'playing', `idx=${st.idx}`)
await shot('55-v18-room3.png')

// ── 终章首领房（第 3 章 16 间）：裂冠核心 → 击破两个分裂核心破盾 → 击败 → 通关（前两章在 e2e-campaign 中验证）──
await page.evaluate(() => { const g = window.__YIXING_GAME__; g.run.chapter = 3; g.run.roomCount = 16; g.startRoom(15) })
await page.waitForTimeout(600)
st = await snap()
check('final boss room (ch3): corona core shielded by 2 split cores (each 220), shield blocks boss', st.shield === true && st.bossType === 'boss_corona' && st.nodeHp?.length === 2 && st.nodeHp.every(h => h === 220) && st.bossHp === 9000, JSON.stringify({shield: st.shield, type: st.bossType, cores: st.nodeHp, bossHp: st.bossHp}))
await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  for (const t of g.sim.targets.filter(t => t.id.startsWith('corona_core'))) g.sim.applyDamageToTarget(t, 999, 'pulse', {x: t.x, y: t.y})
})
await page.waitForTimeout(300)
st = await snap()
check('destroying both split cores breaks the corona shield', st.shield === false, JSON.stringify({shield: st.shield}))
await page.evaluate(() => {
  const g = window.__YIXING_GAME__
  const b = g.sim.boss()
  if (b) g.sim.applyDamageToEnemy(b, 99999, 'pulse', {x: b.x, y: b.y})
})
await page.waitForTimeout(500)
st = await snap()
check('boss defeat shows victory screen', st.mode === 'victory' && (await page.locator('#yxh-restart-btn').count()) === 1, `mode=${st.mode}`)
await shot('56-v18-victory.png')

// ── 重开 → 死亡结算 ──
await page.locator('#yxh-restart-btn').click()
await page.waitForTimeout(500)
st = await snap()
check('restart begins a fresh v1.8 run: spark 4 slots [pulse,null,null,null] + battery', st.mode === 'playing' && st.idx === 0 && st.hp === 100 && st.gun === 'spark' && st.power === 'battery' && JSON.stringify(st.slots) === JSON.stringify(['pulse', null, null, null]))
await page.evaluate(() => { const g = window.__YIXING_GAME__; g.sim.hurtPlayer(999, g.sim.player.x, g.sim.player.y) })
await page.waitForTimeout(400)
st = await snap()
check('player death shows defeat screen', st.mode === 'dead' && (await page.locator('#yxh-restart-btn').count()) === 1, `mode=${st.mode}`)

console.log('\nERRORS:', JSON.stringify(errors.slice(0, 20), null, 1))
const failed = results.filter(r => !r.ok)
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`)
if (failed.length) console.log('FAILED:', failed.map(f => f.name).join(' | '))
await browser.close()
server.close()
process.exit(failed.length || errors.length ? 1 : 0)
