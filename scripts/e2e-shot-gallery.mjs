import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({executablePath:process.env.YXH_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe'})
try {
  const page = await browser.newPage({viewport:{width:1280,height:720}})
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(new URL('../dist/遗星回路-离线版.html',import.meta.url).href)
  await page.locator('#yxh-start-btn').click()
  await page.waitForTimeout(500)
  for (const [id,name,cost] of [['pulse','脉冲弹',4],['scatter','散射弹',8],['laser','贯穿激光',12],['blade','旋转飞刃',9],['triple-laser','贯穿激光',24]]) {
    const actual = await page.evaluate(({id,name})=>{
      const g=window.__YIXING_GAME__
      const attack={id:id.split('-').pop(),name,kind:'emit'}
      const slots=id.startsWith('triple')?[{id:'triple',name:'三重',kind:'mod',count:3},attack]:[attack]
      while(slots.length<4) slots.push(null)
      g.startTrial(slots)
      return g.trialSim.graph.castCost
    },{id,name})
    assert.equal(actual,cost)
    await page.mouse.move(1120,360)
    await page.mouse.down()
    await page.waitForFunction(()=>window.__YIXING_GAME__.trialSim.player.energy<100,null,{timeout:2000})
    await page.waitForTimeout(id.includes('laser')?10:90)
    await page.screenshot({path:'shots/day2/'+id+'.png'})
    await page.mouse.up()
    console.log(id,actual)
  }
  // 同平台比较重复修饰。关掉持续输入，在一次主射内核对数量与成本。
  for (const [id,name,shots,cost] of [['widen','扩散',3,6],['triple','三重',9,16]]) {
    const actual = await page.evaluate(({id,name})=>{
      const g=window.__YIXING_GAME__
      const mod={id,name,kind:'mod',...(id==='triple'?{count:3}:{requires:['projectile']})}
      g.startTrial([mod,{...mod},{id:'pulse',name:'脉冲弹',kind:'emit'},null])
      const s=g.trialSim
      s.update(1000/60,{moveX:0,moveY:0,aimAngle:0,fireHeld:true,dash:false})
      return [s.counters.shots,s.graph.castCost,s.player.maxEnergy-s.player.energy]
    },{id,name})
    assert.deepEqual(actual,[shots,cost,cost])
    await page.waitForTimeout(260)
    await page.screenshot({path:'shots/day2/double-'+id+'.png'})
    console.log(id,actual)
  }
  assert.deepEqual(errors,[])
} finally {await browser.close()}
