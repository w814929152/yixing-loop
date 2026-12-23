import {createServer} from 'vite'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const server=await createServer({server:{port:0,host:'127.0.0.1',watch:null,hmr:false}})
await server.listen()
const browser=await chromium.launch({executablePath:process.env.YXH_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe'})
try{
 const page=await browser.newPage({viewport:{width:1280,height:720}})
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',err=>errors.push(err.message))
 await page.goto(server.resolvedUrls.local[0]+'?seed=42&allchips=1')
 await page.click('#yxh-start-btn')
 await page.keyboard.press('Tab')
 const slot=i=>page.locator('.yxh-chip-slot[data-slot="'+i+'"]')
 const put=async(name,i)=>{
   await page.locator('[data-bag]').filter({hasText:name}).first().click()
   await slot(i).click()
 }
 await put('命中触发',1)
 await put('三重',2)
 await put('散射弹',3)
 const check=async(id,n,unit,cost)=>{
   await page.click('[data-weapon-id="'+id+'"]')
   assert.equal(await page.locator('.yxh-chip-slot[data-slot]').count(),n)
   assert.equal(await page.locator('[data-power-id]').count(),0)
   const text=await page.innerText('#yxh-cast-cost')
   console.log(id,n,text)
   assert.ok(text.includes(String(cost)))
   await page.click('#yxh-asm-trial')
   await page.waitForFunction(()=>!!window.__YIXING_GAME__.trialSim)
   const result=await page.evaluate(()=>{
     const s=window.__YIXING_GAME__.trialSim
     return [s.weapon.id,s.powerId,s.castCost(),s.slots.length]
   })
   assert.deepEqual(result,[id,unit,cost,n])
   await page.keyboard.press('Tab')
   await page.waitForSelector('#yxh-asm-commit')
 }
 await check('spark',4,'battery',20)
 await slot(0).click();await slot(2).click()
 await slot(1).click();await slot(2).click()
 await check('spark',4,'battery',24)
 await check('dawn',5,'magazine',6)
 await check('void',5,'heat',24)
 await check('spin',6,'battery',24)
 await page.screenshot({path:'shots/v18-platform-review.png'})
 await page.click('#yxh-asm-commit')
 const final=await page.evaluate(()=>{
   const s=window.__YIXING_GAME__.sim
   return [s.weapon.id,s.powerId,s.castCost(),s.slots.length]
 })
 assert.deepEqual(final,['spin','battery',24,6])
 // Trial must preserve item identity even when a borrowed and owned triple coexist.
 await page.keyboard.press('Tab')
 await put('追踪',0)
 await put('贯穿激光',3)
 await page.click('#yxh-asm-borrow')
 await page.locator('[data-bag].borrow').first().click()
 await slot(4).click()
 await put('旋转飞刃',5)
 const draft=()=>page.locator('[data-bag],.yxh-chip-slot[data-slot]').evaluateAll(nodes=>
   nodes.map(n=>[n.dataset.slot ?? n.dataset.bag,n.textContent.trim(),n.classList.contains('borrow')]))
 const before=await draft()
 await page.click('#yxh-asm-trial')
 await page.waitForFunction(()=>!!window.__YIXING_GAME__.trialSim)
 await page.keyboard.press('Tab')
 await page.waitForSelector('#yxh-asm-commit')
 assert.ok(await slot(4).evaluate(n=>n.classList.contains('borrow')),'borrowed triple lost its tag')
 assert.deepEqual(await draft(),before)
 await page.click('#yxh-asm-commit')
 await page.waitForFunction(()=>window.__YIXING_GAME__.sim.slots[0]?.id==='track')
 const retained=await page.evaluate(()=>{
   const g=window.__YIXING_GAME__
   return [g.sim.slots[4],g.run.bag.filter(c=>c.id==='triple').length,
     g.sim.graph.skipped.map(s=>s.target),document.querySelector('.yxh-mini-slot')?.classList.contains('inactive')]
 })
 assert.deepEqual(retained,[null,1,[3],false])
 // In a clean four-slot trial, a beam reaches the far wall behind the dummy.
 await page.reload()
 await page.click('#yxh-start-btn')
 await page.keyboard.press('Tab')
 await put('贯穿激光',0)
 await put('撞墙折返',1)
 await put('散射弹',2)
 await page.click('#yxh-asm-trial')
 await page.waitForFunction(()=>!!window.__YIXING_GAME__.trialSim)
 const box=await page.evaluate(()=>{
   const r=window.__YIXING_GAME__.canvas.getBoundingClientRect()
   return [r.left+r.width*.75,r.top+r.height/2]
 })
 await page.mouse.move(...box)
 await page.mouse.down()
 await page.waitForFunction(()=>window.__YIXING_GAME__.trialSim.counters.casts>0)
 await page.mouse.up()
 const group=await page.evaluate(()=>window.__YIXING_GAME__.trialSim.projectiles
   .filter(p=>p.kind==='scatter').map(p=>[p.vx,p.originType]))
 assert.equal(group.length,5)
 assert.ok(group.every(([vx,origin])=>vx<0&&origin==='trigger'))
 await page.screenshot({path:'shots/return-wall.png'})
 assert.deepEqual(errors,[])
 console.log('v1.8 editor -> trial -> commit passed')
}finally{await browser.close();await server.close()}
