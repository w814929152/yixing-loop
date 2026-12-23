// 幽瞳 Boss 房构筑对照（v1.6）：不同枪/供能/芯片组合的无头挑战结果。
import {createRoom} from '../src/world/index'
import {CombatSim} from '../src/engine/sim'
import {slotsOf} from '../tests/fixtures'
import {FIXED_DT, type InputFrame} from '../src/engine/types'

function botInput(sim: CombatSim, frame: number): InputFrame {
  const p = sim.player
  let best: {x: number; y: number; d: number} | null = null
  if (sim.shieldActive) {
    for (const t of sim.targets) if (!t.dead && t.kind === 'node') { const d = Math.hypot(t.x - p.x, t.y - p.y); if (!best || d < best.d) best = {x: t.x, y: t.y, d} }
  } else {
    const b = sim.boss()
    if (b) best = {x: b.x, y: b.y, d: 0}
  }
  const aimAngle = best ? Math.atan2(best.y - p.y, best.x - p.x) : 0
  let mx = 0, my = 0
  for (const b of sim.enemyBullets) {
    if (b.dead) continue
    const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy)
    if (d < 110) { const w = (110 - d) / 110; mx += dx / (d || 1) * w * 2.2; my += dy / (d || 1) * w * 2.2 }
  }
  const boss = sim.boss()
  if (boss) { const dx = p.x - boss.x, dy = p.y - boss.y, d = Math.hypot(dx, dy) || 1; mx += -dy / d * 0.9 + dx / d * (d < 190 ? 0.8 : 0); my += dx / d * 0.9 + dy / d * (d < 190 ? 0.8 : 0) }
  for (const w of sim.warnings) { const dx = p.x - w.x, dy = p.y - w.y, d = Math.hypot(dx, dy); if (d < w.radius + 28) { mx += dx / (d || 1) * 2.6; my += dy / (d || 1) * 2.6 } }
  const ml = Math.hypot(mx, my); if (ml > 0) { mx /= ml; my /= ml }
  let fireHeld = sim.castCost() <= sim.player.energy + 1e-6
  if (sim.powerId === 'magazine') fireHeld = fireHeld && !sim.player.reloading
  if (sim.powerId === 'heat') fireHeld = fireHeld && !sim.player.overheated
  const vent = sim.powerId === 'magazine'
    ? (sim.player.energy < sim.castCost() && !sim.player.reloading)
    : sim.powerId === 'heat'
      ? (sim.player.ventCdMs <= 0 && (sim.player.overheated || sim.player.energy < sim.castCost()))
      : false
  return {moveX: mx, moveY: my, aimAngle, fireHeld, dash: false, vent}
}

// v1.8：固定供能（spark/spin=电池，dawn=弹匣，void=散热），每构筑槽数不超过平台槽位
const builds: {name: string; ids: string[]; weapon: string; curios?: string[]}[] = [
  {name: 'spark [脉冲弹] 4槽 电池', ids: ['pulse'], weapon: 'spark'},
  {name: 'spark 三重→脉冲弹→命中→散射弹 4槽 电池', ids: ['triple', 'pulse', 'hit', 'scatter'], weapon: 'spark'},
  {name: 'spark 脉冲弹→命中→三重→散射弹 4槽 电池', ids: ['pulse', 'hit', 'triple', 'scatter'], weapon: 'spark'},
  {name: 'dawn 三重→脉冲弹→命中→散射弹 4/5槽 弹匣', ids: ['triple', 'pulse', 'hit', 'scatter'], weapon: 'dawn'},
  {name: 'dawn 脉冲弹→命中→散射弹→命中→贯穿激光 5槽 弹匣', ids: ['pulse', 'hit', 'scatter', 'hit', 'laser'], weapon: 'dawn'},
  {name: 'void 贯穿激光 1/5槽 散热', ids: ['laser'], weapon: 'void'},
  {name: 'void 脉冲弹→命中→散射弹→命中→贯穿激光 5槽 散热', ids: ['pulse', 'hit', 'scatter', 'hit', 'laser'], weapon: 'void'},
  {name: 'spin 追踪→脉冲弹→命中→旋转飞刃→消散→回流 6槽 电池', ids: ['track', 'pulse', 'hit', 'blade', 'expire', 'loop'], weapon: 'spin'},
  {name: 'spin 三重→脉冲弹→命中→散射弹 4/6槽 电池', ids: ['triple', 'pulse', 'hit', 'scatter'], weapon: 'spin'},
  {name: 'spin 追踪+三重+爆裂→脉冲弹→命中→散射弹 6槽 +两奇物', ids: ['track', 'triple', 'blast', 'pulse', 'hit', 'scatter'], weapon: 'spin', curios: ['gravity', 'entropy']},
  {name: 'spark 脉冲弹→命中→回流 3/4槽 电池', ids: ['pulse', 'hit', 'loop'], weapon: 'spark'},
]
for (const b of builds) {
  const room = createRoom(42, 1, 11)
  const sim = new CombatSim({room, roomId: 5000 + Math.floor(Math.random() * 1000), mode: 'battle', weaponId: b.weapon, slots: slotsOf(...b.ids), curios: b.curios ?? [], seed: 42})
  let frames = 0
  while (frames < 60 * 180) {
    sim.update(FIXED_DT, botInput(sim, frames)); sim.drainFx(); frames++
    if (!sim.player.alive || sim.isCleared()) break
  }
  const nodesDead = sim.targets.filter(t => t.kind === 'node' && t.dead).length
  console.log(`${b.name.padEnd(46)} ${sim.isCleared() ? 'WIN ' : sim.player.alive ? 'TIME' : 'DEAD'} ${(frames * FIXED_DT / 1000).toFixed(1)}s hp=${Math.round(sim.player.hp)} bossHp=${Math.round(sim.boss()?.hp ?? 0)} nodesDead=${nodesDead}/4 shield=${sim.shieldActive} casts=${sim.counters.casts} shots=${sim.counters.shots} hits=${sim.counters.hits} dmg=${Math.round(sim.counters.damageDealt)} taken=${sim.counters.damageTaken} loops=${sim.counters.loops} over=${sim.counters.overloads}`)
  sim.dispose()
}
