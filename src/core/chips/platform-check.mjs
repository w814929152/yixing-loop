// Run with vite-node against the real platform definitions and battle simulation.
import assert from 'node:assert/strict'
import {makeSim,makeTestRoom,step,addDummyEnemy} from '../../../tests/fixtures'
import {makeChip} from '../../content/chips'
import {WEAPON_BY_ID} from '../../content/weapons'
import {compileLoadout} from './index'

const platforms=[
 ['spark',4,'battery',24,20],['dawn',5,'magazine',6,5],
 ['spin',6,'battery',24,20],['void',5,'heat',24,20]
]
for(const [id,size,power,a,b] of platforms){
 assert.equal(WEAPON_BY_ID[id].slotCount,size)
 for(const [order,cost,shots] of [['triple pulse hit scatter',a,48],['pulse hit triple scatter',b,16]]){
  for(const mode of ['battle','trial']){
   const slots=order.split(' ').map(makeChip)
   while(slots.length<size)slots.push(null)
   const sim=makeSim(makeTestRoom(),slots,{weaponId:id,mode})
   const dummy=addDummyEnemy(sim,320,272)
   dummy.radius=48
   assert.equal(sim.powerId,power)
   assert.equal(sim.castCost(),cost)
   const energy=sim.player.energy=sim.player.maxEnergy
   step(sim,1,{fireHeld:true})
   assert.equal(sim.player.energy,energy-cost)
   step(sim,20)
   assert.equal(sim.counters.casts,1)
   assert.equal(sim.counters.shots,shots)
   sim.dispose()
  }
 }
 console.log(id,size,power,'costs',a,b,'shots 48/16 passed')
}
for(const [id,size] of platforms){
 const graph=compileLoadout(['track','laser','pulse'].map(makeChip),id)
 assert.equal(graph.castCost,id==='dawn'?5:17)
 assert.equal(graph.skipped[0].target,1)
 const sim=makeSim(makeTestRoom(),['pulse','hit','triple','scatter'].map(makeChip),{weaponId:id})
 sim.player.energy=sim.player.maxEnergy
 step(sim,600,{fireHeld:true})
 console.log(id,'10s casts',sim.counters.casts)
 assert.ok(sim.counters.casts>Math.floor(sim.player.maxEnergy/sim.castCost()))
 sim.dispose()
}


