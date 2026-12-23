import {it,expect} from 'vitest'
import {makeSim, makeTestRoom, slotsOf, step} from './fixtures'
import {createRun,applyFixedDrops} from '../src/engine/run'

it('运输场前领取一次，首章同号房不占用名额',()=>{
  const run=createRun(42)
  run.roomIndex=2
  applyFixedDrops(run)
  expect(run.bag.some(c=>c.id==='returnWall')).toBe(false)
  run.chapter=2
  expect(applyFixedDrops(run)[0]).toContain('撞墙折返')
  expect(applyFixedDrops(run)).toEqual([])
  run.chapter=3
  expect(applyFixedDrops(run)).toEqual([])
  expect(run.bag.filter(c=>c.id==='returnWall')).toHaveLength(1)
})

it.each(['laser','pulse'])('%s 跨坑撞墙后在墙外展开反向散射', attack => {
  for (const practice of [false,true]) {
    const room=makeTestRoom({pits:[[8,8]],walls:[[10,8]]})
    const sim=makeSim(room,slotsOf(attack,'returnWall','scatter'),{practice,mode:practice?'trial':'battle'})
    step(sim,1,{fireHeld:true})
    for(let frame=0;frame<20&&!sim.projectiles.some(p=>p.kind==='scatter');frame++)step(sim,1)
    const fan=sim.projectiles.filter(p=>p.kind==='scatter')
    expect(fan).toHaveLength(5)
    expect(fan.every(p=>p.x>288 && p.x<320 && p.vx<0 && p.originType==='trigger')).toBe(true)
    expect(sim.counters.casts).toBe(1)
    step(sim,8)
    expect(fan.every(p=>p.x<256)).toBe(true)
  }
})

it('脉冲命中目标而没有撞墙时不派生',()=>{
  const sim=makeSim(makeTestRoom({targets:[{id:'a',tag:'node',x:270,y:272,hp:60,radius:12}]}),slotsOf('pulse','returnWall','laser'))
  step(sim,1,{fireHeld:true})
  step(sim,30)
  expect(sim.targets[0].hp).toBeLessThan(60)
  expect(sim.spawnLog.map(s=>s.kind)).toEqual(['pulse'])
})

it('两墙间回流稳定反向，断供后停止',()=>{
  const room=makeTestRoom({walls:[[5,8],[10,8]]})
  const sim=makeSim(room,slotsOf('laser','returnWall','loop'))
  step(sim,1,{fireHeld:true})
  step(sim,60)
  expect(sim.counters.loops).toBeGreaterThan(4)
  const n=sim.spawnLog.length
  step(sim,120)
  expect(sim.spawnLog.length).toBe(n)
  expect(sim.counters.casts).toBe(1)
})
