// 普通怪特异化招式：第 2/3 章近战/远程各自的行为、预警、精英兼容与跨屏屏外限制。
import {describe, expect, it} from 'vitest'
import {
  BOMBER_FUSE, MORTAR_SHELL, PRISM_REFRACT, SHIELDER_GUARD, SPIDER_POUNCE, SPEAR_CHARGE, TURRET_BURST,
} from '../src/ai/enemies'
import {IDLE, makeSim, makeTestRoom, slotsOf, step} from './fixtures'

const LARGE = {cols: 48, rows: 24}

function anglesOf(sim: ReturnType<typeof makeSim>): number[] {
  return sim.enemyBullets.map(b => Math.atan2(b.vy, b.vx))
}

function nearAngle(a: number, b: number): boolean {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 0.01
}

describe('近战特异化：蚀甲蛛机扑跃', () => {
  it('靠近后先 windup 不动，再短促突进，扑空进入 recover 僵直', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 300, y: 272}, enemies: [{x: 420, y: 272, type: 'spider'}]}), slotsOf(), {roomId: 9401})
    const e = sim.enemies[0]
    step(sim, 1, IDLE)
    expect(e.aiState).toBe('windup')
    expect(e.windupMs).toBeGreaterThan(0)
    expect(e.x).toBe(420) // 前摇期间停下
    let sawDash = false
    for (let i = 0; i < 90; i++) {
      step(sim, 1, IDLE)
      if (e.aiState === 'dash') sawDash = true
      if (e.aiState === 'recover') break
    }
    expect(sawDash).toBe(true)
    expect(e.x).toBeLessThan(420 - 30) // 确实扑出去了
    expect(e.aiState).toBe('recover')
    expect(e.windupMs).toBe(0)
    sim.dispose()
  })
})

describe('近战特异化：长矛守卫冲锋', () => {
  it('中距 windup 锁方向后直线突刺', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 300, y: 272}, enemies: [{x: 450, y: 272, type: 'spear'}]}), slotsOf(), {roomId: 9402})
    const e = sim.enemies[0]
    step(sim, 1, IDLE)
    expect(e.aiState).toBe('windup')
    expect(e.windupMs).toBeGreaterThan(0)
    expect(e.x).toBe(450)
    let dashX = 0
    for (let i = 0; i < 90; i++) {
      step(sim, 1, IDLE)
      if (e.aiState === 'dash') { dashX = e.x; break }
    }
    expect(dashX).toBeGreaterThan(300)
    step(sim, 3, IDLE)
    expect(e.x).toBeLessThan(dashX - 20) // 500px/s 的直线突刺
    sim.dispose()
  })

  it('冲锋遇坑边缘停下，不会掉进坑里', () => {
    const room = makeTestRoom({spawn: {x: 300, y: 272}, pits: [[12, 8]], enemies: [{x: 450, y: 272, type: 'spear'}]})
    const sim = makeSim(room, slotsOf(), {roomId: 9403})
    const e = sim.enemies[0]
    let sawDash = false
    for (let i = 0; i < 120; i++) {
      step(sim, 1, IDLE)
      if (e.aiState === 'dash') sawDash = true
      if (sawDash && e.aiState === 'recover') break
    }
    expect(sawDash).toBe(true)
    expect(e.aiState).toBe('recover')
    expect(e.x).toBeGreaterThan(416) // 坑 x=384..416：停在边缘（含身形半径）
    expect(room.canWalk(e.x, e.y)).toBe(true)
    sim.dispose()
  })
})

describe('近战特异化：爆裂虫引信自爆与亡语', () => {
  it('贴近后停下引信并挂红圈预警，700ms 后爆炸伤到范围内玩家', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 300, y: 272}, enemies: [{x: 356, y: 272, type: 'bomber'}]}), slotsOf(), {roomId: 9404})
    const e = sim.enemies[0]
    step(sim, 1, IDLE)
    expect(e.aiState).toBe('fuse')
    expect(e.windupMs).toBeGreaterThan(0)
    expect(sim.warnings.length).toBe(1)
    expect(sim.warnings[0].x).toBeCloseTo(356)
    expect(sim.warnings[0].radius).toBe(BOMBER_FUSE.blastRadius)
    expect(sim.warnings[0].fireAt - sim.timeMs).toBeGreaterThan(500)
    const hp0 = sim.player.hp
    step(sim, 50, IDLE)
    expect(e.dead).toBe(true)
    expect(sim.player.hp).toBe(hp0 - BOMBER_FUSE.blastDamage)
    sim.dispose()
  })

  it('被击杀时留 320ms 短引信亡语红圈；玩家不离开会被炸到', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 300, y: 272}, enemies: [{x: 520, y: 272, type: 'bomber'}]}), slotsOf(), {roomId: 9405})
    const e = sim.enemies[0]
    sim.applyDamageToEnemy(e, 9999, 'pulse', {x: e.x - 6, y: e.y})
    expect(e.dead).toBe(true)
    expect(sim.warnings.length).toBe(1)
    expect(sim.warnings[0].radius).toBe(BOMBER_FUSE.deathRadius)
    expect(sim.warnings[0].fireAt - sim.timeMs).toBeCloseTo(BOMBER_FUSE.deathDelayMs, -1)
    sim.player.x = 520
    sim.player.y = 272
    const hp0 = sim.player.hp
    step(sim, 25, IDLE) // 416ms > 320ms
    expect(sim.player.hp).toBe(hp0 - BOMBER_FUSE.deathDamage)
    sim.dispose()
  })

  it('引信期间被击杀沿用原预警，不重复挂第二圈', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 300, y: 272}, enemies: [{x: 356, y: 272, type: 'bomber'}]}), slotsOf(), {roomId: 9406})
    const e = sim.enemies[0]
    step(sim, 1, IDLE)
    expect(e.aiState).toBe('fuse')
    expect(sim.warnings.length).toBe(1)
    sim.applyDamageToEnemy(e, 9999, 'pulse', {x: e.x - 6, y: e.y})
    expect(sim.warnings.length).toBe(1)
    sim.dispose()
  })
})

describe('近战特异化：持盾卫士正面减伤', () => {
  it('正面 ±60° 的直接弹丸只吃 25% 伤害；背面与爆裂溅射吃满', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 300, y: 272}, enemies: [{x: 520, y: 272, type: 'shielder'}]}), slotsOf(), {roomId: 9407})
    const e = sim.enemies[0]
    e.hp = 100
    e.maxHp = 100
    e.angle = Math.PI // 面向左侧玩家
    sim.applyDamageToEnemy(e, 20, 'pulse', {x: e.x - 10, y: e.y})
    expect(e.hp).toBe(100 - Math.round(20 * SHIELDER_GUARD.frontDamageMul))
    expect(sim.damageLog.at(-1)?.amount).toBe(5)
    expect(sim.damageLog.at(-1)?.reduced).toBe(true)
    sim.applyDamageToEnemy(e, 20, 'pulse', {x: e.x + 10, y: e.y}) // 背后
    expect(e.hp).toBe(75)
    expect(sim.damageLog.at(-1)?.reduced).toBeUndefined()
    sim.applyDamageToEnemy(e, 20, 'blast', {x: e.x - 10, y: e.y}) // 爆裂溅射无视盾
    expect(e.hp).toBe(55)
    sim.dispose()
  })
})

describe('远程特异化：哨戒炮台双发', () => {
  it('每次开火两发交叉弹（±0.07rad），不是旧单发', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 300, y: 272}, enemies: [{x: 520, y: 272, type: 'turret'}]}), slotsOf(), {roomId: 9408})
    const e = sim.enemies[0]
    e.fireCdMs = 0
    step(sim, 1, IDLE)
    expect(sim.enemyBullets.length).toBe(2)
    const angles = anglesOf(sim).sort((a, b) => a - b)
    const apart = Math.abs(Math.atan2(Math.sin(angles[1] - angles[0]), Math.cos(angles[1] - angles[0])))
    expect(apart).toBeCloseTo(TURRET_BURST.spread * 2, 2)
    expect(typeof e.fireCdMs).toBe('number')
    expect(e.fireCdMs).toBeGreaterThan(1000)
    sim.dispose()
  })
})

describe('远程特异化：棱晶哨兵十字/X 弹幕', () => {
  it('偶数轮十字四向，奇数轮 X 四向', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 300, y: 272}, enemies: [{x: 520, y: 272, type: 'prism'}]}), slotsOf(), {roomId: 9409})
    const e = sim.enemies[0]
    e.fireCdMs = 0
    step(sim, 1, IDLE)
    expect(sim.enemyBullets.length).toBe(4)
    const cross = anglesOf(sim)
    for (let k = 0; k < 4; k++) expect(cross.some(a => nearAngle(a, k * Math.PI / 2))).toBe(true)
    sim.enemyBullets.length = 0
    e.fireCdMs = 0
    step(sim, 1, IDLE)
    expect(sim.enemyBullets.length).toBe(4)
    const ex = anglesOf(sim)
    for (let k = 0; k < 4; k++) expect(ex.some(a => nearAngle(a, Math.PI / 4 + k * Math.PI / 2))).toBe(true)
    sim.dispose()
  })
})

describe('远程特异化：迫击炮台落点预警', () => {
  it('开炮先 addWarning 红圈，约 950ms 后范围伤害；提前离开可躲', () => {
    const sim = makeSim(makeTestRoom({spawn: {x: 300, y: 272}, enemies: [{x: 520, y: 272, type: 'mortar'}]}), slotsOf(), {roomId: 9410})
    const e = sim.enemies[0]
    e.fireCdMs = 0
    step(sim, 1, IDLE)
    expect(sim.enemyBullets.length).toBe(0)
    expect(sim.warnings.length).toBe(1)
    expect(sim.warnings[0].x).toBeCloseTo(300)
    expect(sim.warnings[0].y).toBeCloseTo(272)
    expect(sim.warnings[0].radius).toBe(MORTAR_SHELL.radius)
    const hp0 = sim.player.hp
    step(sim, 60, IDLE)
    expect(sim.player.hp).toBe(hp0 - MORTAR_SHELL.damage)
    sim.dispose()

    const dodge = makeSim(makeTestRoom({spawn: {x: 300, y: 272}, enemies: [{x: 520, y: 272, type: 'mortar'}]}), slotsOf(), {roomId: 9411})
    dodge.enemies[0].fireCdMs = 0
    step(dodge, 1, IDLE)
    dodge.player.x = 440 // 离开红圈
    const hp1 = dodge.player.hp
    step(dodge, 60, IDLE)
    expect(dodge.player.hp).toBe(hp1)
    dodge.dispose()
  })
})

describe('精英兼容：特异化招式仍保有精英弹幕', () => {
  it('精英蛛机扑跃时仍放 6 发金弹；精英炮台 = 双发 + 3 连金扇', () => {
    const spiderSim = makeSim(makeTestRoom({spawn: {x: 300, y: 272}, enemies: [{x: 420, y: 272, type: 'spider', elite: true}]}), slotsOf(), {roomId: 9412})
    const se = spiderSim.enemies[0]
    se.fireCdMs = 0
    step(spiderSim, 1, IDLE)
    expect(se.aiState).toBe('windup')
    expect(spiderSim.enemyBullets.length).toBe(6)
    expect(spiderSim.enemyBullets.every(b => b.color === '#fbbf24')).toBe(true)
    spiderSim.dispose()

    const turretSim = makeSim(makeTestRoom({spawn: {x: 300, y: 272}, enemies: [{x: 520, y: 272, type: 'turret', elite: true}]}), slotsOf(), {roomId: 9413})
    const te = turretSim.enemies[0]
    te.fireCdMs = 0
    step(turretSim, 1, IDLE)
    expect(turretSim.enemyBullets.length).toBe(5)
    expect(turretSim.enemyBullets.filter(b => b.color === '#fde047').length).toBe(3)
    turretSim.dispose()
  })
})

describe('跨屏房：新招式不在屏外开火/挂预警', () => {
  it.each(['turret', 'prism', 'mortar'])('%s 屏外零弹零预警，进入画面后才起手', (type) => {
    const room = makeTestRoom({...LARGE, spawn: {x: 900, y: 384}, enemies: [{x: 900, y: 720, type}]})
    const sim = makeSim(room, slotsOf(), {roomId: 9420})
    const e = sim.enemies[0]
    expect(sim.isOnScreen(e.x, e.y)).toBe(false)
    expect(Math.hypot(e.x - sim.player.x, e.y - sim.player.y)).toBeLessThan(MORTAR_SHELL.range)
    e.fireCdMs = 0
    step(sim, 1, IDLE)
    expect(sim.enemyBullets.length).toBe(0)
    expect(sim.warnings.length).toBe(0)
    expect(e.y).toBeLessThan(720) // 屏外先靠近
    let attacked = false
    let visibleAtAttack = false
    for (let i = 0; i < 300; i++) {
      step(sim, 1, IDLE)
      if (sim.enemyBullets.length > 0 || sim.warnings.length > 0) {
        attacked = true
        visibleAtAttack = sim.isOnScreen(e.x, e.y)
        break
      }
    }
    expect(attacked).toBe(true)
    expect(visibleAtAttack).toBe(true)
    sim.dispose()
  })

  it('屏外长矛守卫不进入冲锋前摇', () => {
    const room = makeTestRoom({...LARGE, spawn: {x: 900, y: 384}, enemies: [{x: 900, y: 660, type: 'spear'}]})
    const sim = makeSim(room, slotsOf(), {roomId: 9421})
    const e = sim.enemies[0]
    expect(sim.isOnScreen(e.x, e.y)).toBe(false)
    expect(Math.hypot(e.x - sim.player.x, e.y - sim.player.y)).toBeLessThan(SPEAR_CHARGE.range)
    step(sim, 1, IDLE)
    expect(e.aiState).not.toBe('windup')
    expect(e.windupMs).toBe(0)
    sim.dispose()
  })
})
