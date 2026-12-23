import {createServer} from 'vite'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
const server=await createServer({server:{port:0,host:'127.0.0.1',watch:null,hmr:false}})
await server.listen()
const browser=await chromium.launch({executablePath:process.env.YXH_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe'})
try {
 const page=await browser.newPage({viewport:{width:1280,height:720}})
 page.setDefaultTimeout(5000)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('console',m=>{if(m.type()==='error') errors.push(m.text())})
 await page.goto(server.resolvedUrls.local[0]+'?seed=42')
 await page.click('#yxh-start-btn')
 mkdirSync('shots/transport',{recursive:true})
 const initial=await page.evaluate(()=>{
   const g=window.__YIXING_GAME__
   g.run.chapter=2; g.run.roomCount=14; g.startRoom(3)
   return [g.room.templateId,g.room.grid[0].length,g.room.grid.length]
 })
 assert.deepEqual(initial,['forge_transport',48,24])
 await page.waitForTimeout(900)
 await page.screenshot({path:'shots/transport/entry.png'})
 // The debug jump only selects the room. Use normal keyboard movement along the catwalk.
 async function walk(key,axis,limit,sign){
   await page.keyboard.down(key)
   try {
     await page.waitForFunction(({axis,limit,sign})=>sign*(window.__YIXING_GAME__.sim.player[axis]-limit)>=0,{axis,limit,sign})
   } finally { await page.keyboard.up(key) }
 }
 await walk('w','y',155,-1)
 await walk('d','x',745,1)
 await page.waitForTimeout(100)
 const aim=await page.evaluate(()=>{
   const g=window.__YIXING_GAME__, sim=g.sim
   const t=sim.targets.find(t=>/control|laser|gate/.test(t.tag))
   if(!t) throw Error('missing laser controller')
   const {x,y}=sim.player
   const sx=t.x-Math.min(576,Math.max(0,x-480)),sy=t.y-Math.min(226,Math.max(2,y-270))
   let pit=false
   for(let i=1;i<60;i++){
     const px=x+(t.x-x)*i/60,py=y+(t.y-y)*i/60
     if(!g.room.canShoot(px,py))throw Error('sight line blocked')
     if(!g.room.canWalk(px,py))pit=true
   }
   const rect=g.canvas.getBoundingClientRect()
   return {x,y,pit,clientX:rect.left+sx*rect.width/960,clientY:rect.top+sy*rect.height/540,id:t.id,hp:t.hp}
 })
 console.log('aim',aim)
 assert.ok(aim.pit)
 await page.waitForTimeout(150)
 await page.screenshot({path:'shots/transport/north.png'})
 await page.mouse.move(aim.clientX,aim.clientY)
 await page.mouse.down()
 await page.waitForFunction(id=>window.__YIXING_GAME__.sim.targets.some(t=>t.id===id&&t.dead),aim.id)
 await page.mouse.up()
 await page.waitForFunction(()=>window.__YIXING_GAME__.room.hazards.some(h=>h.kind==='laser'&&h.periodMs>=1e9))
 await page.screenshot({path:'shots/transport/disabled.png'})
 await page.keyboard.press('Tab')
 await page.click('#yxh-asm-trial')
 await page.waitForFunction(()=>window.__YIXING_GAME__.trialSim?.room.grid[0].length===30)
 await page.keyboard.press('Tab')
 await page.waitForSelector('#yxh-asm-commit')
 await page.keyboard.press('Escape')
 assert.deepEqual(errors,[])
 console.log('camera / mouse / control / trial passed')
}finally{await browser.close();await server.close()}

