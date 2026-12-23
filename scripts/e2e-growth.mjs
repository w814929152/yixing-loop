import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright-core'

const browser = await chromium.launch({
  executablePath: process.env.YXH_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
})
try {
  const page = await browser.newPage({viewport: {width: 1280, height: 720}})
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(6000)
  await page.context().setOffline(true)
  await page.goto(pathToFileURL(resolve('dist/遗星回路-离线版.html')).href + '?seed=42')
  await page.click('#yxh-start-btn')
  for (const [index, kind] of ['chip', 'chip', 'shop'].entries()) {
    await page.waitForFunction(i => window.__YIXING_GAME__.run.roomIndex === i, index)
    // 只跳过战斗，奖励、门、商店和试射都走游戏入口。
    await page.waitForFunction(() => {
      const game = window.__YIXING_GAME__
      for (const enemy of game.sim.enemies) {
        enemy.hp = 0
        enemy.dead = true
      }
      return game.room.doorOptions.some(door => door.unlocked)
    }, undefined, {timeout: 16000})
    await page.evaluate(k => {
      const game = window.__YIXING_GAME__
      const door = game.room.doorOptions.find(d => d.kind === k)
      game.sim.player.x = door.x
      game.sim.player.y = door.y
    }, kind)
    await page.keyboard.press('e')
    if (kind === 'chip') {
      await page.waitForFunction(() => window.__YIXING_GAME__.run.rewardOptions?.length)
      await page.keyboard.press('1')
    }
  }
  const snapshot = () => page.evaluate(() => {
    const {run, sim} = window.__YIXING_GAME__
    return {owned: run.forge.ownedGuns, gun: run.forge.gunId, slots: run.slots.length,
      fragments: run.fragments, capacity: sim.player.maxEnergy, regen: sim.weapon.regen}
  })
  const capture = async name => {
    if (process.env.YXH_SCREENSHOTS) {
      await page.screenshot({path: resolve(process.env.YXH_SCREENSHOTS, name + '.png')})
    }
  }
  const start = await snapshot()
  await capture('first-shop')
  console.log('首站', start)
  assert.deepEqual(start.owned, ['spark'])
  const affordable = page.locator('[data-unlock-weapon]:enabled').first()
  const gun = await affordable.getAttribute('data-unlock-weapon')
  await affordable.click()
  const bought = await snapshot()
  assert.ok(bought.owned.includes(gun) && bought.fragments < start.fragments)
  // 单独注入测试预算，验证满级边界，不计入正常路线收入。
  await page.evaluate(() => {
    const game = window.__YIXING_GAME__
    game.run.fragments = 100
    game.enterDoor(game.room.doorOptions.find(d => d.kind === 'shop'))
  })
  const unlock = page.locator('[data-unlock-weapon="spin"]')
  if (await unlock.count()) await unlock.click()
  const expand = page.locator('[data-expand-slot="spin"]')
  const upgrade = page.locator('[data-upgrade-weapon="spin"]')
  const before = await snapshot()
  for (let i = 0; i < 4; i++) await expand.click()
  for (let i = 0; i < 3; i++) await upgrade.click()
  assert.ok(await expand.isDisabled() && await upgrade.isDisabled())
  const after = await snapshot()
  assert.equal(before.fragments - after.fragments, 30)
  const spin = page.locator('[data-forge-id="spin"]')
  if (after.gun !== 'spin') await spin.click()
  const equipped = await snapshot()
  assert.equal(equipped.fragments, after.fragments)
  assert.equal(equipped.slots, 10)
  assert.equal(equipped.capacity, 250)
  assert.equal(equipped.regen, 15)
  await capture('full-shop')
  await spin.click()
  await page.waitForFunction(() => window.__YIXING_GAME__.trialSim)
  const trial = await page.evaluate(() => {
    const sim = window.__YIXING_GAME__.trialSim
    return [sim.slots.length, sim.player.maxEnergy, sim.weapon.regen]
  })
  assert.deepEqual(trial, [10, 250, 15])
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !window.__YIXING_GAME__.trialSim)
  assert.deepEqual(await snapshot(), equipped)
  await page.click('.yxh-slots-row [data-slot="0"]')
  await page.click('.yxh-slots-row [data-slot="9"]')
  await page.click('#yxh-asm-commit')
  const positions = await page.evaluate(() => {
    const {run, sim} = window.__YIXING_GAME__
    return [run.slots[9]?.id, sim.graph.roots[0]?.slot, run.fragments]
  })
  assert.deepEqual(positions, ['pulse', 9, after.fragments])
  // Force a defeat, then use the actual end-screen button twice.
  for (let n = 0; n < 2; n++) {
    await page.evaluate(() => {
      const {sim} = window.__YIXING_GAME__
      sim.player.hp = 0
      sim.player.alive = false
    })
    await page.click('#yxh-restart-btn')
    await page.waitForFunction(() => window.__YIXING_GAME__.mode === 'playing')
    const retry = await snapshot()
    assert.deepEqual(retry.owned, equipped.owned)
    assert.equal(retry.fragments, 0)
    assert.equal(retry.gun, 'spark')
    assert.deepEqual(await page.evaluate(() => {
      const {run} = window.__YIXING_GAME__
      return [run.growth.spin.level, run.growth.spin.slotTier, run.bag.length, run.slots[0]?.id, run.roomsCleared]
    }), [3, 4, 0, 'pulse', 0])
    await page.keyboard.press('Tab')
    await page.click('[data-weapon-id="spin"]')
    await page.click('#yxh-asm-commit')
    assert.deepEqual(await snapshot(), {...equipped, fragments: 0})
  }
  assert.deepEqual(errors, [])
  console.log('PASS', equipped)
} finally {
  await browser.close()
}
