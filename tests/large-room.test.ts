// Day2 大地图试做（48×24 跨屏房）引擎/寻路/增援/屏外开火适配回归。小房间（≤30×17）行为保持不变。
import {describe, expect, it} from 'vitest'
import {FlowField} from '../src/ai/flowfield'
import {CombatSim} from '../src/engine/sim'
import {roomCamera} from '../src/engine/camera'
import {VIEWPORT_W, VIEWPORT_H, CROP_TOP} from '../src/world/templates'
import {planReinforcementSpawns, isLargeGrid, wavesForRoom} from '../src/engine/waves'
import {makeTestRoom, makeSim, slotsOf, step, IDLE} from './fixtures'
import {ENEMY_DEFS} from '../src/content/enemies'
import {createRoom} from '../src/world/index'

const ENEMY_BASE_HP: Record<string, number> = {
  crawler: ENEMY_DEFS.crawler.hp,
  spitter: ENEMY_DEFS.spitter.hp,
}

const LARGE = {cols: 48, rows: 24}

describe('大地图 · 动态网格尺寸与镜头可见性', () => {
  it('48×24 网格：FlowField 按真实行列数构建并绕坑寻路（路线经缺口，20 秒内抵达玩家）', () => {
    const cols = 48, rows = 24
    const pits: [number, number][] = []
    // 第 23..25 列挖一道纵向坑，只留第 10..12 行缺口；右侧敌人必须绕到缺口过坑
    for (let y = 1; y < rows - 1; y++) for (let x = 23; x <= 25; x++) if (y < 10 || y > 12) pits.push([x, y])
    const room = makeTestRoom({...LARGE, pits, spawn: {x: 220, y: 400}, enemies: [{x: 1380, y: 400, type: 'crawler'}]})
    const ff = new FlowField(room)
    expect(ff.cols).toBe(48)
    expect(ff.rows).toBe(24)
    ff.update(0, 220, 400, true)
    expect(ff.distAtTile(46, 22)).toBeGreaterThanOrEqual(0) // 大网格右下方内格可索引/可达（47,23 是外墙）
    expect(ff.distAtTile(23, 5)).toBe(-1) // 坑格不可走
    expect(ff.distAtTile(24, 11)).toBeGreaterThanOrEqual(0) // 缺口可走
    expect(ff.distAtTile(46, 22)).toBeGreaterThan(0)
    // 右侧敌人按流场逐格绕行，比直线距离更长但仍能到玩家
    const sim = makeSim(room, slotsOf(), {mode: 'trial', practice: true, roomId: 9101})
    const e = sim.enemies[0]
    let minDist = Infinity
    let crossed = false
    for (let i = 0; i < 1250; i++) {
      sim.update(1000 / 60, IDLE)
      const d = Math.hypot(e.x - sim.player.x, e.y - sim.player.y)
      if (d < minDist) minDist = d
      if (e.x < 23 * 32) crossed = true
      if (minDist < 70) break
    }
    expect(crossed).toBe(true) // 经缺口绕到坑左侧
    expect(minDist).toBeLessThan(90) // 抵达玩家附近（未卡在坑边/墙边）
    expect(e.x).toBeLessThan(1380)
  })

  it('镜头可见性：大房间按跟随玩家且 clamp 在地图内（960×540）；小房间直接全图可见，坐标不串格', () => {
    // 把玩家放在大房间左侧/右侧/底部，验证 clamp 与屏外判定
    const large = makeSim(makeTestRoom({...LARGE, spawn: {x: 200, y: 300}}), slotsOf(), {mode: 'trial', practice: true, roomId: 9102})
    expect(VIEWPORT_W).toBe(960)
    expect(VIEWPORT_H).toBe(540)
    large.player.x = 200; large.player.y = 300 // roomCamera: x=0, y=2+28=30
    expect(roomCamera(large.room, large.player)).toMatchObject({x: 0, y: 30, scrolling: true})
    expect(large.isOnScreen(200, 300)).toBe(true)
    expect(large.isOnScreen(959, 300)).toBe(true) // 可见区 x [0,960)
    expect(large.isOnScreen(961, 300)).toBe(false) // 屏外右侧
    expect(large.isOnScreen(300, 569)).toBe(true) // camY=30 → 可见 y [30,570)
    expect(large.isOnScreen(300, 600)).toBe(false) // 屏外下方
    large.player.x = 1300; large.player.y = 700 // roomCamera: x=maxX=576, y=2+maxY(224)=226
    expect(roomCamera(large.room, large.player)).toMatchObject({x: 576, y: 226, scrolling: true})
    expect(large.isOnScreen(1300, 700)).toBe(true)
    expect(large.isOnScreen(1530, 765)).toBe(true) // 贴右下角仍可见（y≤766）
    expect(large.isOnScreen(1300, 767)).toBe(false) // 底部 2px 裁切（y 上限 766，768-2）
    expect(large.isOnScreen(550, 700)).toBe(false) // 左侧屏外（x<576）
    expect(large.isOnScreen(1300, 220)).toBe(false) // 上方屏外（y<226）
    expect(large.isOnScreen(1300, 220, 200)).toBe(true) // 边缘余量可调（渲染/预警缓冲）
    // 小房间（30×17 = 960×544）：roomCamera 不滚动（含裁切恰好完整），全部直接可见，逻辑不变
    const small = makeSim(makeTestRoom({spawn: {x: 100, y: 100}}), slotsOf(), {mode: 'trial', practice: true, roomId: 9103})
    expect(roomCamera(small.room, small.player).scrolling).toBe(false)
    expect(CROP_TOP).toBe(2)
    for (const [x, y] of [[32, 32], [928, 32], [32, 512], [928, 512], [480, 272], [900, 520]]) {
      expect(small.isOnScreen(x, y)).toBe(true)
    }
    // 只有一边超出也算跨屏
    expect(isLargeGrid(30, 17)).toBe(false)
    expect(isLargeGrid(48, 24)).toBe(true)
    expect(isLargeGrid(31, 17)).toBe(true)
    expect(isLargeGrid(30, 18)).toBe(true)
  })
})

describe('大地图 · 屏外远程怪先靠近、不在远处/无预警开火（小房间不变）', () => {
  it('48×24：屏外 spitter（距离<460 且有视线）不开火，先靠近到进入画面后才开第一枪', () => {
    // 玩家在 (900,384)：camY=384 → 可见 y∈[114,654]；敌人放在 (900,720)：距离 336<460、竖直无遮挡，但在画面下方之外
    const room = makeTestRoom({...LARGE, spawn: {x: 900, y: 384}, enemies: [{x: 900, y: 720, type: 'spitter'}]})
    const sim = makeSim(room, slotsOf(), {roomId: 9110})
    const e = sim.enemies[0]
    expect(e.type).toBe('spitter')
    expect(Math.hypot(e.x - sim.player.x, e.y - sim.player.y)).toBeLessThan(460)
    expect(sim.isOnScreen(e.x, e.y)).toBe(false)
    e.fireCdMs = 0
    // 起手 30 帧（0.5s）仍在屏外：未发一弹，且朝玩家靠近（y 减小）
    step(sim, 30, IDLE)
    expect(sim.enemyBullets.length).toBe(0)
    expect(e.y).toBeLessThan(720 - 20)
    expect(sim.isOnScreen(e.x, e.y)).toBe(false)
    // 记录第一发子弹出现的帧：那一刻敌人必须已在屏内；不能出现「屏外时开枪」
    let firstShot: {frame: number; visible: boolean; y: number; bullets: number} | null = null
    for (let i = 0; i < 180 && !firstShot; i++) {
      step(sim, 1, IDLE)
      if (sim.enemyBullets.length > 0) firstShot = {frame: i, visible: sim.isOnScreen(e.x, e.y), y: e.y, bullets: sim.enemyBullets.length}
    }
    expect(firstShot).not.toBeNull()
    expect(firstShot!.visible).toBe(true)
    expect(firstShot!.y).toBeLessThanOrEqual(654 + 1) // 进入 camY+270 后才开火
    expect(e.y).toBeLessThan(720)
  })

  it('小房间（30×17）：同样的 spitter 位置关系全部在画面内，按原规则立即开火（行为不变）', () => {
    const room = makeTestRoom({spawn: {x: 500, y: 272}, enemies: [{x: 850, y: 272, type: 'spitter'}]})
    const sim = makeSim(room, slotsOf(), {roomId: 9111})
    const e = sim.enemies[0]
    expect(sim.isOnScreen(e.x, e.y)).toBe(true)
    e.fireCdMs = 0
    step(sim, 1, IDLE)
    expect(sim.enemyBullets.length).toBe(1) // 距离 350<460、有视线 → 同旧行为第一帧即开火
    expect(sim.enemyBullets[0].color).toBe('#fb7185')
  })
})

describe('大地图 · 增援刷新点规划（小房间按原规则；跨屏房远点分散且不贴脸）', () => {
  it('小房间 planReinforcementSpawns 与旧逻辑逐项一致（近点换第一个 ≥90 的备用点，允许重复）', () => {
    const base = [
      {x: 320, y: 272, type: 'crawler'},
      {x: 600, y: 272, type: 'spitter'},
      {x: 500, y: 400, type: 'turret'},
    ]
    const plan = planReinforcementSpawns(base, 300, 272, 30, 17)
    expect(plan).toEqual([
      {x: 600, y: 272, type: 'crawler'}, // 原 20px <90 → 第一个 ≥90 的备用点（x600）
      {x: 600, y: 272, type: 'spitter'},
      {x: 500, y: 400, type: 'turret'},
    ])
    // 没有 ≥90 的备用点：保留原点（旧行为）
    expect(planReinforcementSpawns([{x: 310, y: 272, type: 'crawler'}], 300, 272, 30, 17)).toEqual([{x: 310, y: 272, type: 'crawler'}])
  })

  it('跨屏房 planReinforcementSpawns：优先远离玩家的原始点、避免同点堆叠、不把增援刷在玩家身边', () => {
    const base = Array.from({length: 8}, (_, i) => ({x: 100 + i * 180, y: i % 2 ? 620 : 180, type: 'crawler'}))
    const plan = planReinforcementSpawns(base, 140, 200, 48, 24)
    expect(plan.length).toBe(base.length)
    const baseKeys = new Set(base.map(s => `${s.x},${s.y}`))
    const counts = new Map<string, number>()
    for (const p of plan) {
      expect(baseKeys.has(`${p.x},${p.y}`)).toBe(true)
      expect(Math.hypot(p.x - 140, p.y - 200)).toBeGreaterThan(120) // 不会贴脸刷新（近点 100,180 被弃用）
      counts.set(`${p.x},${p.y}`, (counts.get(`${p.x},${p.y}`) ?? 0) + 1)
    }
    // 7 个安全点先各用一次（最远优先），第 8 只宁可重复远端也不落在近点
    expect(counts.size).toBe(7)
    expect(counts.has('100,180')).toBe(false)
    expect(Math.max(...counts.values())).toBe(2)
    expect(counts.has('1360,620')).toBe(true)
  })

  it('48×24 多波增援：第 2 波按新规划在远端/分散点刷新，波次/HP 成长不变；远处增援不会立刻射击', () => {
    const seeds = [
      {x: 220, y: 272, type: 'crawler'}, // 玩家出生点附近
      {x: 420, y: 272, type: 'crawler'},
      {x: 1300, y: 200, type: 'crawler'},
      {x: 1360, y: 640, type: 'crawler'},
      {x: 900, y: 680, type: 'spitter'},
    ]
    const room = makeTestRoom({...LARGE, spawn: {x: 220, y: 272}, enemies: seeds})
    const sim = makeSim(room, slotsOf(), {roomId: 9120})
    expect(wavesForRoom(3, false, seeds.length)).toBe(3) // 多波规则本身不变（index 3 → 3 波）
    sim.waveTotal = 3
    sim.wave = 1
    const hp1 = sim.enemies[0].maxHp
    sim.enemies.forEach(e => { e.dead = true })
    step(sim, 49, IDLE) // 800ms 波间停顿后刷第 2 波（刷出当帧尚未移动）
    expect(sim.wave).toBe(2)
    const alive = sim.enemies.filter(e => !e.dead)
    expect(alive.length).toBe(seeds.length)
    const keys = seeds.map(s => `${s.x},${s.y}`)
    for (const e of alive) {
      expect(keys).toContain(`${Math.round(e.x)},${Math.round(e.y)}`)
      expect(Math.hypot(e.x - sim.player.x, e.y - sim.player.y)).toBeGreaterThanOrEqual(90) // 不刷在玩家身边（原近点被弃用）
    }
    // 远端优先：至少 4 只落在远端三点（1360,640 / 1300,200 / 900,680 / 420,272）之一，最远点被使用
    const farUsed = alive.filter(e => Math.hypot(e.x - sim.player.x, e.y - sim.player.y) > 600).length
    expect(farUsed).toBeGreaterThanOrEqual(3)
    expect(alive.some(e => e.x === 1360 && e.y === 640)).toBe(true)
    // Day3 HP 成长：初始血量 ×2.5 × 房间倍率（本章第 1 间 ×1.0）× 第 2 波 +10%
    const hp2 = Math.round(ENEMY_BASE_HP.crawler * 2.5 * 1.10)
    expect(alive.filter(e => e.type === 'crawler').every(e => e.maxHp === hp2)).toBe(true)
    // 刷出瞬间（可能屏外）不会立即射击；跑 8 帧仍无子弹
    step(sim, 8, IDLE)
    expect(sim.enemyBullets.length).toBe(0)
    expect(hp1).toBe(Math.round(ENEMY_BASE_HP.crawler * 2.5))
  })
})

describe('大地图 · 世界层联调兼容（第二章 index=3）', () => {
  it('createRoom(seed,2,3) 可直接接入引擎；世界层 forge_transport(48×24) 落盘后即按跨屏房生效', () => {
    const room = createRoom(42, 2, 3) as any
    const dims = {cols: room.grid[0]?.length ?? 0, rows: room.grid.length}
    // 真实世界房直接交给引擎（当前紧凑模板或已合入的 48×24 大图都必须能加载）
    const sim = new CombatSim({
      room, roomId: room.roomId ?? 9200, mode: 'battle', weaponId: 'spark', slots: slotsOf('pulse'), curios: [], seed: 42,
      player: {x: room.spawn.x, y: room.spawn.y, lastWalkX: room.spawn.x, lastWalkY: room.spawn.y},
    })
    expect(sim.enemies.length).toBeGreaterThanOrEqual(0)
    step(sim, 5, IDLE)
    // 若哈基米已合入 forge_transport 48×24：断言模板/尺寸/可见性按跨屏房生效
    if (dims.cols !== 30 || dims.rows !== 17) {
      expect(room.templateId).toBe('forge_transport')
      expect(dims).toEqual({cols: 48, rows: 24})
      // 玩家在入口附近时，地图右侧远端不在 960×540 画面内
      expect(sim.isOnScreen(room.spawn.x, room.spawn.y)).toBe(true)
      expect(sim.isOnScreen(46 * 32, 12 * 32)).toBe(false)
    } else {
      // 世界层尚未合入本房：现模板为紧凑房，小房间全图可见保持旧行为；引擎侧 48×24 由上方合成房测试覆盖
      expect(sim.isOnScreen(46 * 32, 12 * 32)).toBe(true)
    }
    sim.dispose()
  })
})
