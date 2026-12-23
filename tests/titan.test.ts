import {describe, expect, it} from 'vitest'
import {makeTestRoom, slotsOf, makeSim, step, addDummyEnemy, IDLE} from './fixtures'

function bossRoom() {
  const room = makeTestRoom({
    spawn: {x: 240, y: 272}, isBossRoom: true,
    enemies: [{x: 700, y: 272, type: 'warden'}],
    targets: [
      {id: 'node-a', tag: 'node', x: 700, y: 150, hp: 30, radius: 14},
      {id: 'node-b', tag: 'node', x: 760, y: 380, hp: 30, radius: 14},
    ],
  })
  return room
}

describe('幽瞳原型 · 供能节点破盾', () => {
  it('护盾存在时泰坦不掉血；节点全灭后护盾解除', () => {
    const room = bossRoom()
    const sim = makeSim(room, slotsOf('pulse'))
    const boss = sim.enemies.find(e => e.isBoss)!
    // 固定住 boss，便于断言
    boss.def = {...boss.def, speed: 0, fireIntervalMs: 999999}
    boss.fireCdMs = 999999
    expect(sim.shieldActive).toBe(true)

    const hp0 = boss.hp
    expect(sim.applyDamageToEnemy(boss, 50, 'pulse', {x: boss.x, y: boss.y})).toBe(false)
    expect(boss.hp).toBe(hp0)
    expect(sim.damageLog.at(-1)?.blocked).toBe(true)

    // 打掉第一个节点：护盾仍在
    const a = sim.targets.find(t => t.id === 'node-a')!
    expect(sim.applyDamageToTarget(a, 40, 'pulse', {x: a.x, y: a.y})).toBe(true)
    sim.update(1000 / 60, IDLE)
    expect(sim.shieldActive).toBe(true)

    // 打掉第二个节点：护盾解除
    const b = sim.targets.find(t => t.id === 'node-b')!
    expect(sim.applyDamageToTarget(b, 40, 'pulse', {x: b.x, y: b.y})).toBe(true)
    sim.update(1000 / 60, IDLE)
    expect(sim.shieldActive).toBe(false)
    expect(sim.fxEvents.some(f => f.kind === 'shieldBreak')).toBe(true)

    // 破盾后伤害生效
    expect(sim.applyDamageToEnemy(boss, 50, 'pulse', {x: boss.x, y: boss.y})).toBe(false)
    expect(boss.hp).toBe(hp0 - 50)
  })

  it('实弹射击：护盾期打泰坦无效，打节点有效；破盾后可伤泰坦', () => {
    const room = bossRoom()
    const sim = makeSim(room, slotsOf('pulse'))
    const boss = sim.enemies.find(e => e.isBoss)!
    boss.def = {...boss.def, speed: 0, fireIntervalMs: 999999}
    boss.fireCdMs = 999999
    const hp0 = boss.hp

    // 朝泰坦射击 1.5 秒
    const angBoss = Math.atan2(boss.y - sim.player.y, boss.x - sim.player.x)
    step(sim, 90, {aimAngle: angBoss, fireHeld: true})
    expect(sim.damageLog.some(d => d.targetId === boss.id && d.blocked)).toBe(true)
    expect(boss.hp).toBe(hp0)

    // 朝节点 A 射击：3 发脉冲弹（每发 11）击破 30 血节点
    const a = sim.targets.find(t => t.id === 'node-a')!
    const angA = Math.atan2(a.y - sim.player.y, a.x - sim.player.x)
    step(sim, 160, {aimAngle: angA, fireHeld: true})
    expect(a.dead).toBe(true)
    expect(sim.shieldActive).toBe(true) // B 还在

    // 朝节点 B 射击
    const b = sim.targets.find(t => t.id === 'node-b')!
    const angB = Math.atan2(b.y - sim.player.y, b.x - sim.player.x)
    step(sim, 200, {aimAngle: angB, fireHeld: true})
    expect(b.dead).toBe(true)
    step(sim, 2)
    expect(sim.shieldActive).toBe(false)
    expect(sim.fxEvents.some(f => f.kind === 'shieldBreak')).toBe(true)

    // 破盾后朝泰坦射击
    step(sim, 100, {aimAngle: angBoss, fireHeld: true})
    expect(boss.hp).toBeLessThan(hp0)
  })

  it('泰坦会给出预警并在 fireAt 时刻结算伤害', () => {
    const room = makeTestRoom({spawn: {x: 240, y: 272}, enemies: [{x: 700, y: 272, type: 'warden'}]})
    const sim = makeSim(room, slotsOf('pulse'))
    const boss = sim.enemies[0]
    boss.def = {...boss.def, speed: 0}
    sim.addWarning(sim.player.x, sim.player.y, 40, sim.timeMs + 500, 14)
    step(sim, 20)
    expect(sim.player.hp).toBe(100) // 还没到 fireAt
    step(sim, 20)
    expect(sim.player.hp).toBe(86)
  })

  it('无节点时泰坦无护盾（兜底）', () => {
    const room = makeTestRoom({spawn: {x: 240, y: 272}, enemies: [{x: 700, y: 272, type: 'warden'}]})
    const sim = makeSim(room, slotsOf('pulse'))
    expect(sim.shieldActive).toBe(false)
    const boss = sim.enemies[0]
    sim.applyDamageToEnemy(boss, 30, 'pulse', {x: boss.x, y: boss.y})
    expect(boss.hp).toBeLessThan(boss.maxHp)
  })
})

describe('守门者·幽瞳 —— 凝视激光与空间闪现', () => {
  it('凝视激光先预警后激活，可对路径上的玩家造成伤害；二阶段升级为三叉射线', () => {
    const room = makeTestRoom({spawn: {x: 240, y: 272}, enemies: [{x: 680, y: 272, type: 'warden'}]})
    const sim = makeSim(room, slotsOf('pulse'))
    const boss = sim.enemies[0]
    boss.def = {...boss.def, speed: 0}
    boss.fireCdMs = 0
    boss.patternIndex = 0
    step(sim, 1)
    expect(sim.enemyBeams.length).toBe(1)
    expect(sim.enemyBeams[0].warnMs).toBeGreaterThan(0)
    expect(sim.player.hp).toBe(100) // 预警期不伤人

    // 推进过 750ms 预警期进入激活期
    step(sim, 50)
    expect(sim.player.hp).toBeLessThan(100)

    // 二阶段触发三叉折光射线
    sim.enemyBeams = []
    boss.hp = Math.floor(boss.maxHp * 0.4)
    boss.fireCdMs = 0
    boss.patternIndex = 0
    step(sim, 1)
    expect(sim.enemyBeams.length).toBe(3)
  })

  it('凝视激光会被墙体/石柱截断', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}, enemies: [{x: 640, y: 272, type: 'warden'}]})
    // 在玩家与 Boss 之间放置一堵实心墙（tile x = 12..13, y = 7..9）
    for (let r = 7; r <= 9; r++) {
      room.grid[r][12] = 1
      room.grid[r][13] = 1
    }
    const sim = makeSim(room, slotsOf('pulse'))
    const boss = sim.enemies[0]
    boss.def = {...boss.def, speed: 0}
    boss.fireCdMs = 0
    boss.patternIndex = 0
    step(sim, 1)
    const beam = sim.enemyBeams[0]
    expect(beam.hitWall).toBe(true)
    const end = sim.beamEndPoint(beam)
    // 墙体在 x = 13*32 + 32 = 448 处阻挡，终点必须停在墙体右侧附近，打不到 x=200 的玩家
    expect(end.x).toBeGreaterThan(420)
    step(sim, 55)
    expect(sim.player.hp).toBe(100)
  })

  it('空间闪现蓄力结束后瞬移至新合法位置并释放星环弹', () => {
    const room = makeTestRoom({spawn: {x: 240, y: 272}, enemies: [{x: 700, y: 272, type: 'warden'}]})
    const sim = makeSim(room, slotsOf('pulse'))
    const boss = sim.enemies[0]
    boss.def = {...boss.def, speed: 0}
    const x0 = boss.x
    const y0 = boss.y
    boss.fireCdMs = 0
    boss.patternIndex = 3
    step(sim, 1)
    expect(boss.aiState).toBe('blink')
    expect(boss.windupMs).toBeGreaterThan(0)
    step(sim, 27) // 完成 450ms 蓄力立刻瞬移释放 10 发星环
    expect(boss.aiState).toBe('idle')
    expect(Math.hypot(boss.x - x0, boss.y - y0)).toBeGreaterThan(80)
    expect(sim.enemyBullets.length).toBeGreaterThanOrEqual(10)
  })
})

describe('锻炉巨像 —— 拆解机械臂与撞柱僵直', () => {
  function forgeRoom() {
    return makeTestRoom({
      spawn: {x: 240, y: 272},
      isBossRoom: true,
      enemies: [{x: 680, y: 272, type: 'boss_forge'}],
      targets: [
        {id: 'forge_arm_l', tag: 'boss_part', x: 620, y: 210, hp: 100, radius: 18},
        {id: 'forge_arm_r', tag: 'boss_part', x: 740, y: 210, hp: 100, radius: 18},
      ],
    })
  }

  it('左臂熔焰横扫连射多发；右臂连环熔渣炮击带落点溅射弹', () => {
    const sim = makeSim(forgeRoom(), slotsOf('pulse'))
    const boss = sim.enemies.find(e => e.isBoss)!
    boss.def = {...boss.def, speed: 0}
    // 0: 左臂 sweep
    boss.fireCdMs = 0
    boss.patternIndex = 0
    step(sim, 1)
    expect(boss.aiState).toBe('sweep')
    step(sim, 60)
    expect(boss.aiState).toBe('idle')
    expect(sim.enemyBullets.length).toBeGreaterThanOrEqual(9)

    // 1: 右臂 slag（阶梯预警 + 溅射）
    sim.enemyBullets = []
    sim.warnings = []
    boss.fireCdMs = 0
    boss.patternIndex = 1
    step(sim, 1)
    expect(sim.warnings.length).toBe(4)
    expect(sim.warnings.every(w => !!w.splatter)).toBe(true)
    step(sim, 95)
    expect(sim.enemyBullets.length).toBeGreaterThanOrEqual(12)
  })

  it('击毁左臂和右臂后只保留核心冲锋招式', () => {
    const sim = makeSim(forgeRoom(), slotsOf('pulse'))
    const boss = sim.enemies.find(e => e.isBoss)!
    boss.def = {...boss.def, speed: 0}
    for (const t of sim.targets) {
      sim.applyDamageToTarget(t, 200, 'pulse', {x: t.x, y: t.y})
    }
    boss.fireCdMs = 0
    boss.patternIndex = 0
    step(sim, 1)
    expect(boss.aiState).toBe('windup') // 直接进入核心重装冲锋蓄力
  })

  it('核心冲锋撞到石柱/墙体后会进入 stun 过热僵直', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}, enemies: [{x: 420, y: 272, type: 'boss_forge'}]})
    // 在 Boss 左侧紧邻处放石柱（tile col 10..11, row 7..9）
    for (let r = 7; r <= 9; r++) {
      room.grid[r][10] = 1
      room.grid[r][11] = 1
    }
    const sim = makeSim(room, slotsOf('pulse'))
    const boss = sim.enemies[0]
    boss.def = {...boss.def, speed: 0}
    // 强制直接发起核心冲锋（patternIndex = 2, 无臂限制时默认走 charge）
    for (const id of ['forge_arm_l', 'forge_arm_r']) {
      sim.targets.push({id, tag: 'boss_part', x: 100, y: 100, hp: 0, maxHp: 100, radius: 16, hitFlashMs: 0, dead: true, kind: 'other', respawnMs: 0})
    }
    boss.fireCdMs = 0
    boss.patternIndex = 0
    step(sim, 1)
    expect(boss.aiState).toBe('windup')
    step(sim, 50) // 完成 680ms 蓄力并撞上石柱
    expect(boss.aiState).toBe('stun')
  })
})

describe('裂冠核心 —— 旋转日冕十字射线、双旋臂螺旋与核心协同弹幕', () => {
  function coronaRoom() {
    return makeTestRoom({
      spawn: {x: 220, y: 272},
      isBossRoom: true,
      enemies: [{x: 480, y: 272, type: 'boss_corona'}],
      targets: [
        {id: 'corona_core_0', tag: 'boss_part', x: 480, y: 130, hp: 200, radius: 18},
        {id: 'corona_core_1', tag: 'boss_part', x: 480, y: 410, hp: 200, radius: 18},
      ],
    })
  }

  it('旋转日冕生成 4 条（二阶段 6 条）带 spinRate 的光束并随时间旋转', () => {
    const sim = makeSim(coronaRoom(), slotsOf('pulse'))
    const boss = sim.enemies.find(e => e.isBoss)!
    boss.def = {...boss.def, speed: 0}
    boss.fireCdMs = 0
    boss.patternIndex = 0
    step(sim, 1)
    expect(sim.enemyBeams.length).toBe(4)
    const a0 = sim.enemyBeams[0].angle
    step(sim, 65) // 经过 850ms 预警 + 约 230ms 旋转激活
    expect(sim.enemyBeams[0].warnMs).toBe(0)
    expect(Math.abs(sim.enemyBeams[0].angle - a0)).toBeGreaterThan(0.05)

    // 二阶段升级为 6 条
    sim.enemyBeams = []
    boss.hp = Math.floor(boss.maxHp * 0.4)
    boss.fireCdMs = 0
    boss.patternIndex = 0
    step(sim, 1)
    expect(sim.enemyBeams.length).toBe(6)
  })

  it('存活分裂核心会周期性协同发射弹幕', () => {
    const sim = makeSim(coronaRoom(), slotsOf('pulse'))
    const boss = sim.enemies.find(e => e.isBoss)!
    boss.def = {...boss.def, speed: 0}
    boss.fireCdMs = 999999 // 禁止本体发招，只验证分裂核心协同弹幕
    step(sim, 150) // 2.5s > 2200ms 初始冷却
    expect(sim.enemyBullets.length).toBeGreaterThanOrEqual(4) // 2 颗核心各发射 2 发
  })

  it('双旋臂恒星涡流连续释放交错双螺旋弹幕', () => {
    const sim = makeSim(coronaRoom(), slotsOf('pulse'))
    const boss = sim.enemies.find(e => e.isBoss)!
    boss.def = {...boss.def, speed: 0}
    boss.coreAssistCdMs = 999999
    boss.fireCdMs = 0
    boss.patternIndex = 1
    step(sim, 1)
    expect(boss.aiState).toBe('spiral')
    step(sim, 60)
    expect(boss.aiState).toBe('idle')
    expect(sim.enemyBullets.length).toBeGreaterThanOrEqual(36) // 6 波 * 6 发
  })
})
