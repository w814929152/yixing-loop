import {CHIP_IDS} from '../src/content/chips'
import {expect,it} from 'vitest'
import {compileLoadout,createChipRuntime} from '../src/core/chips'
import {slotsOf,makeTestRoom,makeSim,addDummyEnemy,step} from './fixtures'
import {FIXED_DT} from '../src/engine/types'
import type {Shot} from '../src/contracts'

it('回流每次恰好等待三个60Hz步，连续运行不因浮点误差多等一帧',()=>{
  const shots:Shot[]=[]
  const rt=createChipRuntime({spawn:s=>shots.push(s),active:()=>0,spend:()=>true,overload:()=>{throw Error('unexpected overload')}},1)
  rt.cast(compileLoadout(slotsOf('laser','expire','loop')),{x:0,y:0},0)
  for(let n=1;n<=100;n++){
    rt.trigger(shots[n-1],'expire',{x:n,y:0},0)
    rt.step(FIXED_DT)
    rt.step(FIXED_DT)
    expect(shots).toHaveLength(n)
    rt.step(FIXED_DT)
    expect(shots).toHaveLength(n+1)
    expect(shots[n].pos.x).toBe(n)
  }
})

it('回流前插入修饰后，断开的触发和回流都灰显，后面的独立攻击仍受修饰',()=>{
  const g=compileLoadout(slotsOf('pulse','hit','triple','loop','blade'),'spin')
  expect(g.errors.map(e=>e.slot).sort()).toEqual([1,3])
  expect(g.roots.map(r=>r.slot)).toEqual([0,4])
  expect(g.shotCosts).toEqual([4,18])
})

it('再次开火继承前段攻击，按自身位置应用新增修饰，回流不污染首段',()=>{
  const g=compileLoadout(slotsOf('pulse','hit','triple','refire','expire','loop'),'spin')
  const first=g.roots[0], child=first.next!.node
  expect(child.chip.id).toBe('pulse')
  expect(child.mods.map(m=>m.id)).toEqual(['triple'])
  expect(child.next!.node).toBe(first)
  expect(first.mods).toEqual([])
  expect(g.castCost).toBe(12)
})

it('四槽自由排列中每个非空槽都实际连入攻击图，或明确标为无效',()=>{
  const pool=[null,...CHIP_IDS]
  for(const a of pool)for(const b of pool)for(const c of pool)for(const d of pool){
    const slots=slotsOf(a,b,c,d).slice(0,4)
    const g=compileLoadout(slots)
    const active=new Set(g.roots.map(r=>r.slot))
    for(const {from,to} of g.links){active.add(from);active.add(to)}
    for(let i=0;i<slots.length;i++){
      if(!slots[i])continue
      if(active.has(i)===g.errors.some(e=>e.slot===i)){
        throw Error(JSON.stringify({a,b,c,d,i,errors:g.errors,links:g.links}))
      }
    }
  }
})

it('三重散射在一组弹丸中途触顶只报一次过载，本根不再触发回流',()=>{
  const sim=makeSim(makeTestRoom(),slotsOf('triple','scatter','hit','loop'))
  const active=sim.active.bind(sim)
  sim.active=()=>1999+active()
  sim.runtime.cast(sim.graph,{x:200,y:200},0)
  expect(sim.projectiles).toHaveLength(1)
  expect(sim.counters.overloads).toBe(1)
  sim.active=active
  sim.runtime.trigger(sim.projectiles[0].shot,'hit',{x:300,y:200},0)
  sim.runtime.step(50)
  expect(sim.counters.loops).toBe(0)
  sim.dispose()
})

it('五槽三段命中链：四类攻击任意换序，打空不追加，命中逐段展开，试射实战一致',()=>{
  const attacks=['pulse','laser','scatter','blade']
  for(const a of attacks)for(const b of attacks)for(const c of attacks){
    const slots=slotsOf(a,'hit',b,'hit',c).slice(0,5)
    for(const hit of [true,false])for(const mode of ['battle','trial'] as const){
      const sim=makeSim(makeTestRoom(),slots,{weaponId:'void',mode})
      if(hit)addDummyEnemy(sim,360,272).radius=80
      step(sim,1,{aimAngle:0,fireHeld:true})
      step(sim,45,{aimAngle:0,fireHeld:false})
      const groups=[a,b,c].map(id=>id==='scatter'?5:1)
      const [x,y,z]=groups
      const label=[a,b,c,hit,mode].join('/')
      expect(sim.counters.shots,label).toBe(hit?x+x*y+x*y*z:x)
      expect(sim.spawnLog[0].origin,label).toBe('muzzle')
      expect(new Set(sim.spawnLog.map(s=>s.rootId)).size,label).toBe(1)
      sim.dispose()
    }
  }
})

it('双扩散多两发，双聚束收窄到四分之一并增加20%伤害',()=>{
  const s=makeSim(makeTestRoom(),slotsOf('widen','widen','focus','focus','pulse'),{weaponId:'spin'})
  s.runtime.cast(s.graph,{x:200,y:272},0)
  expect(s.projectiles).toHaveLength(3)
  const p=s.projectiles[0]
  expect(Math.atan2(p.vy,p.vx)).toBeCloseTo(-0.06)
  expect(p.damage).toBeCloseTo(13.2)
  expect(s.castCost()).toBe(7)
  s.dispose()
})

it('双追踪提高转向上限，双裂变四枚碎片且碎片不再分裂',()=>{
  const s=makeSim(makeTestRoom(),slotsOf('track','track','split','split','pulse'),{weaponId:'spin'})
  addDummyEnemy(s,200,380).radius=45
  s.runtime.cast(s.graph,{x:200,y:272},0)
  step(s,1)
  const p=s.projectiles[0]
  expect(Math.atan2(p.vy,p.vx)).toBeCloseTo(9.2/60)
  step(s,35)
  expect(s.spawnLog.filter(v=>v.derived)).toHaveLength(4)
  s.dispose()
})

it('双爆裂叠面积，双增幅叠基础倍率，激光与脉冲共用同一规则',()=>{
  const s=makeSim(makeTestRoom(),slotsOf('amp','amp','blast','blast','pulse','laser'),{weaponId:'spin',curios:['gravity']})
  s.runtime.cast(s.graph,{x:200,y:272},0)
  const p=s.projectiles[0]
  expect(p.explodeRadius).toBeCloseTo(46*Math.sqrt(2)*2)
  expect(p.explodeDamage).toBeCloseTo(22)
  expect(s.pendingExplosions).toHaveLength(0)
  expect(s.castCost()).toBe(43)
  s.runtime.cast(s.graph,{x:200,y:272},0)
  expect(s.pendingExplosions).toHaveLength(1)
  expect(s.pendingExplosions[0].radius).toBeCloseTo(p.explodeRadius)
  expect(s.pendingExplosions[0].damage).toBeCloseTo(68)
  expect(s.counters.shots).toBe(2)
  expect(s.castCost()).toBe(15)
  s.dispose()
})

it('主射按链轮换，断供停在当前链，命中载荷始终属于原来的脉冲',()=>{
  const s=makeSim(makeTestRoom(),slotsOf('pulse','hit','scatter','blade'),{weaponId:'spark'})
  expect(s.graph.shotCosts).toEqual([12,9])
  s.player.energy=12
  step(s,1,{fireHeld:true})
  expect(s.counters.casts).toBe(1)
  expect(s.counters.shots).toBe(1)
  const pulse=s.projectiles[0].shot
  step(s,10,{fireHeld:true})
  expect(s.counters.casts).toBe(1)
  expect(s.castCost()).toBe(9)
  s.player.energy=100
  step(s,Math.ceil(s.player.fireCdMs/FIXED_DT)+1,{fireHeld:true})
  expect(s.counters.casts).toBe(2)
  expect(s.counters.shots).toBe(2)
  s.runtime.trigger(pulse,'hit',{x:240,y:270},0)
  expect(s.counters.shots).toBe(7)
  expect(s.castCost()).toBe(12)
  step(s,Math.ceil(s.player.fireCdMs/FIXED_DT)+1,{fireHeld:true})
  expect(s.counters.casts).toBe(3)
  expect(s.counters.shots).toBe(8)
  s.dispose()
})
