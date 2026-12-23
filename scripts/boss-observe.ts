// 观察幽瞳在 6.4s 内是否能展示有效攻击（不击杀 Boss，仅统计出招/预警/敌弹）。
import {createRoom} from '../src/world/index'
import {CombatSim} from '../src/engine/sim'
import {slotsOf} from '../tests/fixtures'
import {FIXED_DT} from '../src/engine/types'

const room = createRoom(20261221, 1, 11)
const sim = new CombatSim({
  room, roomId: room.roomId, mode: 'battle', weaponId: 'spark', slots: slotsOf('pulse'), curios: [], seed: 1,
  player: {x: room.spawn.x, y: room.spawn.y, hp: 100000, maxHp: 100000, lastWalkX: room.spawn.x, lastWalkY: room.spawn.y},
})
const shots: number[] = []
const warns: number[] = []
let maxBullets = 0
for (let i = 0; i < 60 * 7; i++) {
  sim.update(FIXED_DT, {moveX: 0, moveY: 0, aimAngle: 0, fireHeld: false, dash: false})
  const fx = sim.drainFx()
  for (const e of fx) {
    if (e.kind === 'enemyShoot') shots.push(Math.round(sim.timeMs))
    if (e.kind === 'warning') warns.push(Math.round(sim.timeMs))
  }
  maxBullets = Math.max(maxBullets, sim.enemyBullets.length)
  if (i === Math.round(6.4 * 60)) {
    console.log('at 6.4s: boss shots so far', shots.length, shots, 'warning casts', warns.length, warns, 'bullets alive', sim.enemyBullets.length, 'player hp', sim.player.hp)
  }
}
console.log('7s: shots', shots.length, shots, 'warnings', warns.length, warns, 'max bullets', maxBullets, 'player hp', sim.player.hp, 'boss hp', sim.boss()?.hp)
sim.dispose()
