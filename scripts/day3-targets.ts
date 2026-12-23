// 同距离、满资源、单目标。固定敌人位置，排除走位造成的命中率差异。
import {makeSim, makeTestRoom, slotsOf, step} from '../tests/fixtures'

const builds = {
  初始: ['pulse'],
  四槽: ['triple', 'pulse', 'hit', 'scatter'],
  六槽: ['track', 'blast', 'triple', 'pulse', 'hit', 'scatter'],
}
for (const [chapter, index] of [[1, 0], [1, 10], [2, 12], [3, 14]]) {
  for (const [name, chips] of Object.entries(builds)) {
    const room = makeTestRoom({chapter, index, enemies: [{type: 'crawler', x: 460, y: 272}]})
    for (const single of [true, false]) {
      const sim = makeSim(room, slotsOf(...chips).slice(0, name === '六槽' ? 6 : 4), {
        weaponId: name === '六槽' ? 'spin' : 'spark',
      })
      const target = sim.enemies[0]
      target.def = {...target.def, speed: 0}
      let frames = 0
      while (!target.dead && frames < (single ? 120 : 1800)) {
        step(sim, 1, {fireHeld: !single || frames === 0})
        frames++
      }
      if (single) process.stdout.write(`单枪剩余 ${Math.max(0, target.hp)} | `)
      else console.log(chapter, index + 1, name, target.maxHp, sim.counters.casts,
        target.dead ? (frames / 60).toFixed(2) : '超时', sim.counters.overloads)
      sim.dispose()
    }
  }
}
