import {describe, expect, it} from 'vitest'
import {compileLoadout, createChipRuntime} from '../src/core/chips'
import type {ChipHost, Shot, Slots} from '../src/contracts'
import {makeTestRoom, slotsOf, makeSim, step, addDummyEnemy} from './fixtures'
import {emitCombatEvent} from '../src/engine/events'
import {makeChip} from '../src/content/chips'

function mockRuntime() {
  const shots: Shot[] = []
  const costs: number[] = []
  let over = 0
  let active = 0
  let energy = 100000
  const host: ChipHost = {
    spawn: s => { shots.push(s); active++ },
    spend: n => { if (n > energy) return false; costs.push(n); energy -= n; return true },
    active: () => active,
    overload: () => { over++ },
  }
  const rt = createChipRuntime(host, 1)
  return {shots, costs, rt, get over() { return over }, setEnergy: (n: number) => { energy = n }, setActive: (n: number) => { active = n }}
}

function fire(rt: ReturnType<typeof mockRuntime>['rt'], ids: string[], weaponId = 'spark', powerId: 'battery' | 'magazine' | 'heat' = 'battery', pos = {x: 0, y: 0}, angle = 0) {
  const g = compileLoadout(slotsOf(...ids), weaponId, powerId)
  expect(g.errors).toEqual([])
  const rootId = rt.cast(g, pos, angle)
  return {g, rootId}
}

describe('v1.7 平台 + 攻击芯片：五组必测样例（执行器 + 战斗 host）', () => {
  it('样例1（v1.8 修饰持续覆盖）：三重 → 脉冲弹 → 命中 → 散射弹 = 枪口三路，每路命中后再展开三组散射', () => {
    const m = mockRuntime()
    const {g} = fire(m.rt, ['triple', 'pulse', 'hit', 'scatter'])
    // 修饰持续覆盖右侧全部适配攻击：三重同时挂到脉冲弹(1)与触发子段散射弹(3)
    // 连线按无序集合比较（编译器输出顺序不是接口契约）
    expect(g.links.map(l => [l.from, l.to, l.kind].join(':')).sort()).toEqual(
      [[0, 1, 'mod'], [0, 3, 'mod'], [1, 2, 'trigger'], [2, 3, 'payload']].map(x => x.join(':')).sort(),
    )
    expect(g.roots.length).toBe(1)
    expect(g.roots[0].slot).toBe(1)
    expect(g.roots[0].mods.map(c => c.id)).toEqual(['triple'])
    expect(g.roots[0].next?.node.mods.map(c => c.id)).toEqual(['triple']) // 子段散射弹同样被三重覆盖
    // 枪口三路：三发都从枪口 (0,0)，index 0/1/2 count 3，都是脉冲弹
    expect(m.shots.length).toBe(3)
    expect(m.shots.map(s => [s.index, s.count, s.pos.x, s.node.chip.id, s.node.depth])).toEqual([
      [0, 3, 0, 'pulse', 0], [1, 3, 0, 'pulse', 0], [2, 3, 0, 'pulse', 0],
    ])
    // 每一路实际命中 → 从各自的命中位置展开三组散射（每组散射 5 弹由宿主展开）
    const first = m.shots.slice()
    first.forEach((s, i) => m.rt.trigger(s, 'hit', {x: 120 + i, y: 0}, 0))
    expect(m.shots.length).toBe(12) // 3 脉冲 + 3 路命中 × 3 组散射
    const expected: (string | number)[][] = []
    for (let i = 0; i < 3; i++) for (let g2 = 0; g2 < 3; g2++) expected.push([120 + i, 0, g2, 3, 'scatter', 1])
    expect(m.shots.slice(3).map(s => [s.pos.x, s.pos.y, s.index, s.count, s.node.chip.id, s.node.depth])).toEqual(expected)
  })

  it('样例2：脉冲弹 → 命中 → 三重 → 散射弹 = 枪口一路，命中位置展开三组散射', () => {
    const m = mockRuntime()
    const {g} = fire(m.rt, ['pulse', 'hit', 'triple', 'scatter'])
    expect(g.links.map(l => [l.from, l.to, l.kind].join(':')).sort()).toEqual(
      [[2, 3, 'mod'], [0, 1, 'trigger'], [1, 3, 'payload']].map(x => x.join(':')).sort(),
    )
    expect(m.shots.length).toBe(1)
    expect(m.shots[0].node.chip.id).toBe('pulse')
    expect(m.shots[0].count).toBe(1)
    m.rt.trigger(m.shots[0], 'hit', {x: 120, y: 0}, 0)
    expect(m.shots.length).toBe(4)
    expect(m.shots.slice(1).map(s => [s.pos.x, s.index, s.count, s.node.chip.id, s.node.depth])).toEqual([
      [120, 0, 3, 'scatter', 1], [120, 1, 3, 'scatter', 1], [120, 2, 3, 'scatter', 1],
    ])
  })

  it('样例3：脉冲弹 → 命中 → 散射弹 → 命中 → 贯穿激光 = 三段不同攻击逐层出现，打空不触发后两段', () => {
    const m = mockRuntime()
    const {g} = fire(m.rt, ['pulse', 'hit', 'scatter', 'hit', 'laser'])
    expect(g.roots.length).toBe(1)
    expect(m.shots.length).toBe(1)
    // 打空：不命中则不会出现后两段
    m.rt.trigger(m.shots[0], 'expire', {x: 5, y: 0}, 0)
    expect(m.shots.length).toBe(1)
    m.rt.trigger(m.shots[0], 'hit', {x: 10, y: 0}, 0)
    expect(m.shots.length).toBe(2)
    expect(m.shots[1].node.chip.id).toBe('scatter')
    expect(m.shots[1].node.depth).toBe(1)
    expect(m.shots[1].pos.x).toBe(10)
    m.rt.trigger(m.shots[1], 'hit', {x: 20, y: 0}, 0)
    expect(m.shots.length).toBe(3)
    expect(m.shots[2].node.chip.id).toBe('laser')
    expect(m.shots[2].node.depth).toBe(2)
    expect(m.shots[2].pos.x).toBe(20)
    expect(new Set(m.shots.map(s => s.rootId)).size).toBe(1)
  })

  it('样例4：追踪 → 脉冲弹 → 命中 → 旋转飞刃 → 消散 → 回流 = 超过四轮、递增耗能，断供终止', () => {
    const m = mockRuntime()
    const {g} = fire(m.rt, ['track', 'pulse', 'hit', 'blade', 'expire', 'loop'])
    const pulseNode = g.roots[0]
    expect(pulseNode.slot).toBe(1)
    expect(pulseNode.mods.map(c => c.id)).toEqual(['track'])
    expect(pulseNode.next?.on).toBe('hit')
    expect(pulseNode.next?.node.chip.id).toBe('blade')
    expect(pulseNode.next?.node.next?.on).toBe('expire')
    // 回流回到本链首枚攻击（脉冲弹节点），loop 边指向 slot 1
    expect(pulseNode.next?.node.next?.node).toBe(pulseNode)
    expect(pulseNode.next?.node.next?.loop).toBe(true)
    // 首轮：脉冲弹命中 → 旋转飞刃；飞刃消散 → 50ms 后回流重放脉冲弹
    m.rt.trigger(m.shots[0], 'hit', {x: 10, y: 0}, 0)
    expect(m.shots.length).toBe(2)
    expect(m.shots[1].node.chip.id).toBe('blade')
    expect(m.shots[1].pos.x).toBe(10)
    m.rt.trigger(m.shots[1], 'expire', {x: 30, y: 0}, 0)
    m.rt.step(49)
    expect(m.shots.length).toBe(2)
    m.rt.step(1)
    expect(m.shots.length).toBe(3)
    expect(m.shots[2].node.chip.id).toBe('pulse')
    expect(m.shots[2].pos.x).toBe(30)
    expect(m.shots[2].rootId).toBe(m.shots[0].rootId)
    // 连续命中超过 4 轮：每轮回流 → spend(1,2,3,...)
    for (let round = 1; round <= 6; round++) {
      const pulse = m.shots.at(-1)!
      expect(pulse.node.chip.id).toBe('pulse')
      const pos = 30 + round * 10
      m.rt.trigger(pulse, 'hit', {x: pos, y: 0}, 0)
      const blade = m.shots.at(-1)!
      expect(blade.node.chip.id).toBe('blade')
      const n = m.shots.length
      m.rt.trigger(blade, 'expire', {x: pos + 5, y: 0}, 0)
      m.rt.step(50)
      expect(m.shots.length).toBe(n + 1)
      expect(m.shots.at(-1)!.node.chip.id).toBe('pulse')
    }
    expect(m.costs).toEqual([1, 2, 3, 4, 5, 6, 7])
    // 断供：spend false → 终止该根回流，不自动续接
    m.setEnergy(0)
    const last = m.shots.at(-1)!
    m.rt.trigger(last, 'hit', {x: 999, y: 0}, 0)
    const blade2 = m.shots.at(-1)!
    const before = m.shots.length
    m.rt.trigger(blade2, 'expire', {x: 1000, y: 0}, 0)
    m.rt.step(100)
    expect(m.shots.length).toBe(before)
    m.setEnergy(100000)
    m.rt.step(200)
    expect(m.shots.length).toBe(before)
  })

  it('过载：回流跑满根事件预算 256 → overload 仅一次并停止', () => {
    const m = mockRuntime()
    fire(m.rt, ['pulse', 'hit', 'loop'])
    let guard = 0
    while (m.shots.length < 200 && guard++ < 3000) {
      // [pulse, hit, loop]：命中后回流回到脉冲弹
      m.rt.trigger(m.shots.at(-1)!, 'hit', {x: guard, y: 0}, 0)
      m.rt.step(50)
    }
    expect(m.over).toBe(1)
    expect(m.shots.length).toBeLessThanOrEqual(129)
    const n = m.shots.length
    m.rt.trigger(m.shots.at(-1)!, 'hit', {x: 1, y: 0}, 0)
    m.rt.step(200)
    expect(m.shots.length).toBe(n)
    expect(m.over).toBe(1)
  })

  it('空槽无有效攻击 → 不凭空开火（roots 空 + hint 请装入攻击芯片）；再次开火必须紧接触发', () => {
    const empty = compileLoadout([null, null, null, null, null, null, null, null], 'spark', 'battery')
    expect(empty.roots.length).toBe(0)
    expect(empty.hint).toContain('请装入攻击芯片')
    const onlyRefire = compileLoadout(slotsOf('refire'), 'spark', 'battery')
    expect(onlyRefire.errors.map(e => e.slot)).toEqual([0])
    expect(onlyRefire.errors[0].message).toContain('再次执行需要前置触发')
    const refireAfterAttack = compileLoadout(slotsOf('pulse', 'refire'), 'spark', 'battery')
    expect(refireAfterAttack.errors.length).toBe(1) // 无触发不能再次执行
    const chain = compileLoadout(slotsOf('pulse', 'hit', 'refire'), 'spark', 'battery')
    expect(chain.errors).toEqual([])
    expect(chain.roots[0].next?.node.chip.id).toBe('pulse') // 再次开火沿用上一段攻击定义
  })

  it('三重的 count 是攻击组数：三重→散射弹在宿主层只发 3 次 spawn（3 组），每组自行扇形展开 5 发=15 枚', () => {
    // 执行器层：cast 发 3 次 host.spawn，index 0/1/2、count=3，载荷都是散射弹
    const m = mockRuntime()
    const {g} = fire(m.rt, ['triple', 'scatter'])
    expect(g.errors).toEqual([])
    expect(m.shots.map(s => [s.node.chip.id, s.index, s.count])).toEqual([
      ['scatter', 0, 3], ['scatter', 1, 3], ['scatter', 2, 3],
    ])
    // 战斗层：3 组 × 5 弹扇形 = 15 枚；每个弹体伤害 6、组间有 0.08rad 间隔
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('triple', 'scatter'))
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.casts).toBe(1)
    expect(sim.counters.shots).toBe(15)
    expect(sim.spawnLog.filter(s => s.kind === 'scatter').length).toBe(15)
    expect(sim.projectiles.length).toBe(15)
    expect(sim.projectiles.every(p => p.damage === 6)).toBe(true)
    const angles = sim.projectiles.map(p => Math.atan2(p.vy, p.vx)).sort((a, b) => a - b)
    // 3 组各自的扇形中心应分别落在 -0.08 / 0 / +0.08（每组中间一发），三组彼此错开、各自展开 5 发
    for (const center of [-0.08, 0, 0.08]) {
      expect(angles.some(a => Math.abs(a - center) < 0.005), `missing group center ${center}`).toBe(true)
    }
    expect(new Set(angles.map(a => a.toFixed(3))).size).toBe(15)
    expect(Math.max(...angles)).toBeCloseTo(0.27, 3)
    expect(Math.min(...angles)).toBeCloseTo(-0.27, 3)
  })

  it('攻击芯片可显式传 provides 覆盖默认行为：pulse+provides[beam] 使追踪失效；blade 默认 projectile+disc 允许追踪/裂变', () => {
    const override = {...makeChip('pulse'), provides: ['beam' as const]}
    const bad = compileLoadout([makeChip('track'), override], 'spark', 'battery')
    expect(bad.errors.map(e => e.slot)).toEqual([0])
    expect(bad.errors[0].message).toContain('飞行弹丸')
    expect(bad.roots.length).toBe(1)
    expect(bad.roots[0].chip.provides).toEqual(['beam'])
    // 默认（不传 provides）脉冲弹提供 projectile → 追踪有效
    expect(compileLoadout(slotsOf('track', 'pulse'), 'spark', 'battery').errors).toEqual([])
    // blade 默认行为 projectile + disc → 追踪/裂变都有效
    const blade = compileLoadout(slotsOf('track', 'split', 'blade'), 'spark', 'battery')
    expect(blade.errors).toEqual([])
    expect(blade.roots[0].mods.map(c => c.id)).toEqual(['track', 'split'])
    // blade 显式覆盖为仅 beam → 需要 projectile 的修饰变灰显
    const bladeBeam = compileLoadout([makeChip('track'), {...makeChip('blade'), provides: ['beam' as const]}], 'spark', 'battery')
    expect(bladeBeam.errors.map(e => e.slot)).toEqual([0])
  })

  it('行为适配：追踪对贯穿激光灰显报错，不影响同组其他有效修饰；换回脉冲弹恢复', () => {
    const bad = compileLoadout(slotsOf('track', 'laser'), 'spark', 'battery')
    expect(bad.errors.map(e => e.slot)).toEqual([0])
    expect(bad.errors[0].message).toContain('飞行弹丸')
    expect(bad.roots.length).toBe(1)
    expect(bad.roots[0].chip.id).toBe('laser')
    expect(bad.roots[0].mods).toEqual([])
    // 同组：track(有效) + triple(有效) 放到激光前：track 无效，triple 仍生效
    const mixed = compileLoadout(slotsOf('track', 'triple', 'laser'), 'spark', 'battery')
    expect(mixed.errors.map(e => e.slot)).toEqual([0])
    expect(mixed.roots[0].mods.map(c => c.id)).toEqual(['triple'])
    // 换成脉冲弹 → 追踪恢复
    const ok = compileLoadout(slotsOf('track', 'triple', 'pulse'), 'spark', 'battery')
    expect(ok.errors).toEqual([])
    expect(ok.roots[0].mods.map(c => c.id)).toEqual(['track', 'triple'])
    // 增幅需要爆炸：爆裂提供 explosion（同组内可排前/排后）
    expect(compileLoadout(slotsOf('amp', 'pulse'), 'spark', 'battery').errors.map(e => e.slot)).toEqual([0])
    expect(compileLoadout(slotsOf('amp', 'blast', 'pulse'), 'spark', 'battery').errors).toEqual([])
    expect(compileLoadout(slotsOf('blast', 'amp', 'pulse'), 'spark', 'battery').errors).toEqual([])
  })

  it('缺前驱/缺载荷/连续触发/嵌套超过四层的逐槽报错', () => {
    expect(compileLoadout(slotsOf('hit', 'pulse'), 'spark', 'battery').errors[0].message).toContain('缺少前置攻击')
    expect(compileLoadout(slotsOf('pulse', 'hit'), 'spark', 'battery').errors[0].slot).toBe(1)
    expect(compileLoadout(slotsOf('pulse', 'hit', 'hit', 'scatter'), 'spark', 'battery').errors.length).toBeGreaterThan(0)
    // 最短触发对需要载荷：slot0[hit] 缺前驱；slot1 触发无效；正确处理：pulse,hit,triple,hit...
    const errs = compileLoadout(slotsOf('pulse', 'hit', 'scatter', 'hit', 'laser'), 'spark', 'battery')
    expect(errs.errors).toEqual([])
  })

  it('reserveDerived：共享根预算（扣 root.left）、2000 上限、只报一次过载、重置后失效', () => {
    const m = mockRuntime()
    fire(m.rt, ['pulse', 'hit', 'refire'])
    const shot = m.shots[0]
    // 首射已占 1 → 剩 255
    for (let i = 0; i < 255; i++) expect(m.rt.reserveDerived(shot)).toBe(true)
    expect(m.rt.reserveDerived(shot)).toBe(false)
    expect(m.over).toBe(1)
    m.rt.reset(1)
    expect(m.rt.reserveDerived(shot)).toBe(false)
    fire(m.rt, ['pulse'])
    m.setActive(2000)
    expect(m.rt.reserveDerived(m.shots.at(-1)!)).toBe(false)
    expect(m.over).toBe(2)
  })

  it('切房/重置：旧 Shot 的 trigger/reserveDerived 全部失效，新根从 256 预算开始', () => {
    const m = mockRuntime()
    fire(m.rt, ['pulse', 'hit', 'loop'])
    m.rt.trigger(m.shots[0], 'hit', {x: 1, y: 0}, 0)
    m.rt.reset(2)
    m.rt.trigger(m.shots[0], 'hit', {x: 2, y: 0}, 0)
    m.rt.step(200)
    expect(m.shots.length).toBe(1)
    expect(m.rt.reserveDerived(m.shots[0])).toBe(false)
    fire(m.rt, ['pulse'])
    expect(m.rt.reserveDerived(m.shots.at(-1)!)).toBe(true)
  })
})

describe('战斗层接入（CombatSim · 平台 + 攻击芯片）', () => {
  it('样例1实战：三重→脉冲弹→命中→散射弹，枪口 3 枚；每枚命中后从命中位置展开散射 5 弹', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('triple', 'pulse', 'hit', 'scatter'))
    const dummy = addDummyEnemy(sim, 420, 272, 99999, 'crawler', 0)
    dummy.radius = 70
    sim.player.energy = 100
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.shots).toBe(3) // 枪口三路各 1 枚脉冲弹
    // Graph.castCost：pulse 4×2(triple)=8 + scatter 8×2(triple)=16 → 24；主射只扣一次 24
    expect(sim.player.energy).toBeLessThan(80)
    expect(sim.player.energy).toBeGreaterThan(74)
    step(sim, 60)
    // 3 枚脉冲弹命中 → 各自从命中位置展开 3 组散射（修饰持续覆盖：每组 5 弹 → 3×3×5=45 枚）
    const scatterSpawns = sim.spawnLog.filter(s => s.kind === 'scatter')
    expect(scatterSpawns.length).toBe(45)
    expect(sim.counters.shots).toBe(3 + 45)
    expect(sim.counters.casts).toBe(1)
    expect(sim.counters.damageDealt).toBeGreaterThan(3 * 11)
    // 主射只扣一次资源
    expect(sim.player.energy).toBeGreaterThan(85) // 停火后回充
  })

  it('样例2实战：脉冲弹→命中→三重→散射弹，枪口 1 枚；命中位置展开 3 组散射', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('pulse', 'hit', 'triple', 'scatter'))
    const dummy = addDummyEnemy(sim, 420, 272, 99999, 'crawler', 0)
    dummy.radius = 70
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    expect(sim.counters.shots).toBe(1)
    step(sim, 60)
    expect(sim.spawnLog.filter(s => s.kind === 'scatter').length).toBe(15) // 3 组 × 5 弹
    expect(sim.counters.casts).toBe(1)
  })

  it('样例3实战：脉冲弹→命中→散射弹→命中→贯穿激光（三段依次出现，光束无飞行弹丸）', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('pulse', 'hit', 'scatter', 'hit', 'laser'))
    const dummy = addDummyEnemy(sim, 420, 272, 99999, 'crawler', 0)
    dummy.radius = 70
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 80, {aimAngle: 0, fireHeld: false})
    const kinds = sim.spawnLog.map(s => s.kind)
    expect(kinds[0]).toBe('pulse')
    expect(kinds).toContain('scatter')
    expect(kinds).toContain('laser')
    expect(sim.counters.shots).toBe(kinds.length)
    // 激光为瞬发光束：不产生 laser 弹体
    expect(sim.projectiles.some(p => p.kind === 'laser')).toBe(false)
  })

  it('样例4实战：追踪→脉冲弹→命中→旋转飞刃→消散→回流，能量充足时超过四轮，断能终止', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    // 宽房（120 列 = 3840px）让飞刃每轮飞满 416px 自然消散，验证 5+ 轮回流不撞墙
    const wide = makeTestRoom({spawn: {x: 480, y: 272}, cols: 120})
    const sim = makeSim(wide, slotsOf('track', 'pulse', 'hit', 'blade', 'expire', 'loop'))
    const dummy = addDummyEnemy(sim, 800, 272, 99999, 'crawler', 0)
    dummy.radius = 6000
    sim.player.energy = 80
    sim.player.maxEnergy = 200
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 700)
    expect(sim.counters.casts).toBe(1) // 回流不重新 cast
    expect(sim.counters.loops).toBeGreaterThanOrEqual(5)
    const roots = new Set(sim.spawnLog.map(s => s.rootId))
    expect(roots.size).toBe(1)
    const pulses = sim.spawnLog.filter(s => s.kind === 'pulse').length
    const blades = sim.spawnLog.filter(s => s.kind === 'blade').length
    expect(pulses).toBeGreaterThanOrEqual(6) // 首轮 + >4 轮回流
    expect(blades).toBeGreaterThanOrEqual(6)
    // 断供后停止：把资源槽清零（上限也清零防回充）并推进，不再产生新脉冲/回流
    sim.player.maxEnergy = 0
    sim.player.energy = 0
    const loops = sim.counters.loops
    const pulsesBefore = sim.spawnLog.filter(s => s.kind === 'pulse').length
    step(sim, 180)
    expect(sim.counters.loops).toBe(loops)
    expect(sim.spawnLog.filter(s => s.kind === 'pulse').length).toBe(pulsesBefore)
  })

  it('样例5：高分裂回流（裂变+追踪+脉冲+命中+飞刃+消散+回流）运行中切房/重置 → 旧事件全部失效、无残弹/幽灵伤害/持续扣费', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('track', 'split', 'pulse', 'hit', 'blade', 'expire', 'loop'), {roomId: 77})
    const dummy = addDummyEnemy(sim, 360, 272, 99999, 'crawler', 0)
    dummy.radius = 5000
    sim.player.maxEnergy = 1e6
    sim.player.energy = 1e6
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 200)
    expect(sim.counters.loops).toBeGreaterThan(0)
    expect(sim.spawnLog.some(s => s.derived)).toBe(true) // 裂变派生碎片
    const hpAtDispose = dummy.hp
    const logLen = sim.damageLog.length
    const spawnLen = sim.spawnLog.length
    const energyAtDispose = sim.player.energy
    sim.dispose()
    emitCombatEvent({roomId: 77, rootId: 1, source: 'pulse', target: dummy.id, pos: {x: 300, y: 272}, type: 'damage', step: 0, damage: 50})
    expect(dummy.hp).toBe(hpAtDispose)
    expect(sim.damageLog.length).toBe(logLen)
    expect(sim.spawnLog.length).toBe(spawnLen)
    expect(sim.player.energy).toBe(energyAtDispose)
    const sim2 = makeSim(room, slotsOf('pulse'), {roomId: 78})
    expect(sim2.projectiles.length).toBe(0)
    expect(sim2.enemies.length).toBe(0)
    step(sim2, 30)
    expect(sim2.damageLog.length).toBe(0)
  })

  it('触发来源 FX 事件：muzzle 携带攻击芯片 id/颜色；trigger 只在攻击段挂有对应触发边时发出并注明来源', () => {
    // 样例1：三次脉冲命中各发出一条 hit 触发来源事件；散射段无后续触发边不产生 trigger 事件
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('triple', 'pulse', 'hit', 'scatter'))
    const dummy = addDummyEnemy(sim, 420, 272, 99999, 'crawler', 0)
    dummy.radius = 90
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 80, {aimAngle: 0, fireHeld: false})
    const muzzle = sim.fxEvents.find(e => e.kind === 'muzzle')
    expect(muzzle?.chipId).toBe('pulse')
    expect(muzzle?.color).toBe('#67e8f9')
    const triggers = sim.fxEvents.filter(e => e.kind === 'trigger')
    expect(triggers.length).toBe(3)
    expect(triggers.every(e => e.trigger === 'hit' && e.chipId === 'pulse')).toBe(true)
    expect(triggers.every(e => e.x > 200 && e.color === '#fcd34d')).toBe(true)

    // 无后续触发的攻击段：再多次命中也不产生 trigger 事件
    const simPlain = makeSim(room, slotsOf('pulse'), {roomId: 301})
    addDummyEnemy(simPlain, 420, 272, 99999, 'crawler', 0).radius = 90
    step(simPlain, 1, {aimAngle: 0, fireHeld: true})
    step(simPlain, 60)
    expect(simPlain.fxEvents.filter(e => e.kind === 'trigger').length).toBe(0)

    // 击杀触发来源：脉冲弹击杀时发出 kill 来源事件
    const simKill = makeSim(room, slotsOf('pulse', 'kill', 'scatter'), {roomId: 302})
    const victim = addDummyEnemy(simKill, 300, 272, 5, 'crawler', 0)
    victim.radius = 12
    step(simKill, 1, {aimAngle: 0, fireHeld: true})
    step(simKill, 30)
    const killTrig = simKill.fxEvents.filter(e => e.kind === 'trigger')
    expect(killTrig.some(e => e.trigger === 'kill' && e.chipId === 'pulse')).toBe(true)

    // 消散触发来源：弹丸撞墙结束时发出 expire 来源事件
    const roomW = makeTestRoom({spawn: {x: 200, y: 272}, walls: [[13, 8]]})
    const simExpire = makeSim(roomW, slotsOf('pulse', 'expire', 'scatter'), {roomId: 303})
    step(simExpire, 1, {aimAngle: 0, fireHeld: true})
    step(simExpire, 40, {aimAngle: 0, fireHeld: false})
    const expTrig = simExpire.fxEvents.filter(e => e.kind === 'trigger')
    expect(expTrig.some(e => e.trigger === 'expire' && e.chipId === 'pulse')).toBe(true)

    // 回流：成功 spend 时发出 loop 事件（供 Game 侧 playLoop + 循环脉冲特效）
    const roomWide = makeTestRoom({spawn: {x: 480, y: 272}, cols: 120})
    const simLoop = makeSim(roomWide, slotsOf('pulse', 'hit', 'loop'), {roomId: 304})
    addDummyEnemy(simLoop, 800, 272, 99999, 'crawler', 0).radius = 6000
    step(simLoop, 1, {aimAngle: 0, fireHeld: true})
    step(simLoop, 30)
    expect(simLoop.counters.loops).toBeGreaterThanOrEqual(1)
    expect(simLoop.fxEvents.filter(e => e.kind === 'loop').length).toBe(simLoop.counters.loops)
  })
})

describe('攻击来源标记 originType（供世界层起点光核区分枪口/触发/回流）', () => {
  it('弹体：根段=muzzle、触发子段=trigger、回流重放=loop；裂变派生继承父弹来源', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    // 根段（三重→脉冲弹）→ 命中触发子段（散射弹）
    const sim = makeSim(room, slotsOf('triple', 'pulse', 'hit', 'scatter'))
    const dummy = addDummyEnemy(sim, 420, 272, 99999, 'crawler', 0)
    dummy.radius = 90
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    const roots = sim.projectiles.filter(p => p.kind === 'pulse')
    expect(roots.length).toBe(3)
    expect(roots.every(p => p.originType === 'muzzle')).toBe(true)
    step(sim, 80, {aimAngle: 0, fireHeld: false})
    const pulseLogs = sim.spawnLog.filter(s => s.kind === 'pulse')
    expect(pulseLogs.length).toBe(3)
    expect(pulseLogs.every(s => s.origin === 'muzzle')).toBe(true)
    const scatterLogs = sim.spawnLog.filter(s => s.kind === 'scatter')
    expect(scatterLogs.length).toBe(45) // 3 路命中 × 3 组散射 × 每组 5 弹
    expect(scatterLogs.every(s => s.origin === 'trigger')).toBe(true)
    // 回流重放：脉冲弹 → 命中 → 流转飞刃 → 消散 → 回流
    const wide = makeTestRoom({spawn: {x: 480, y: 272}, cols: 120})
    const simLoop = makeSim(wide, slotsOf('track', 'pulse', 'hit', 'blade', 'expire', 'loop'))
    const big = addDummyEnemy(simLoop, 800, 272, 99999, 'crawler', 0)
    big.radius = 6000
    step(simLoop, 1, {aimAngle: 0, fireHeld: true})
    step(simLoop, 260)
    expect(simLoop.counters.loops).toBeGreaterThanOrEqual(1)
    const loopPulseLogs = simLoop.spawnLog.filter(s => s.kind === 'pulse')
    const bladeLogs = simLoop.spawnLog.filter(s => s.kind === 'blade')
    expect(loopPulseLogs.some(s => s.origin === 'muzzle')).toBe(true)
    expect(loopPulseLogs.some(s => s.origin === 'loop')).toBe(true) // 回流重放的根段标为 loop
    expect(bladeLogs.length).toBeGreaterThan(0)
    expect(bladeLogs.every(s => s.origin === 'trigger')).toBe(true)
    // 裂变派生弹继承父弹来源（裂变→脉冲弹：根段 muzzle → 碎片也 muzzle）
    const simSplit = makeSim(makeTestRoom({spawn: {x: 200, y: 272}}), slotsOf('split', 'pulse'), {roomId: 321})
    const d2 = addDummyEnemy(simSplit, 360, 272, 99999, 'crawler', 0)
    d2.radius = 30
    step(simSplit, 1, {aimAngle: 0, fireHeld: true})
    step(simSplit, 30)
    const shards = simSplit.spawnLog.filter(s => s.derived)
    expect(shards.length).toBeGreaterThanOrEqual(2)
    expect(shards.every(s => s.kind === 'shard' && s.origin === 'muzzle')).toBe(true) // 派生弹继承父弹 muzzle 来源
  })

  it('光束：根段激光=muzzle，命中触发出的第二段激光=trigger', () => {
    const room = makeTestRoom({spawn: {x: 200, y: 272}})
    const sim = makeSim(room, slotsOf('laser', 'hit', 'laser'))
    const dummy = addDummyEnemy(sim, 420, 272, 99999, 'crawler', 0)
    dummy.radius = 30
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    const origins = sim.beams.map(b => b.originType)
    expect(origins).toContain('muzzle')
    expect(origins).toContain('trigger')
    expect(sim.counters.shots).toBeGreaterThanOrEqual(2) // 根激光 + 命中触发的子激光
    const beamFx = sim.fxEvents.filter(e => e.kind === 'beam')
    expect(beamFx.some(e => e.originType === 'muzzle')).toBe(true)
    expect(beamFx.some(e => e.originType === 'trigger')).toBe(true)
    // 注：光束在命中后同步触发子段，子激光先入日志；来源集合应为 muzzle + trigger
    expect(new Set(sim.spawnLog.filter(s => s.kind === 'laser').map(s => s.origin))).toEqual(new Set(['muzzle', 'trigger']))
  })

  it('回流目标为非首段（中间段 depth>0）：重放弹来源取执行器 shot.originType=loop，不误标 trigger', () => {
    // 脉冲弹 → 命中 → 旋转飞刃（slot2）→ 消散 → 回流（target=2 回到中间段飞刃，而非首段脉冲弹）
    const slots = slotsOf('pulse', 'hit', 'blade', 'expire', 'loop')
    slots[4] = {...slots[4]!, target: 2}
    const g = compileLoadout(slots, 'spark', 'battery')
    expect(g.errors).toEqual([])
    const bladeNode = g.roots[0].next!.node
    expect(bladeNode.chip.id).toBe('blade')
    expect(bladeNode.depth).toBeGreaterThan(0)
    expect(bladeNode.next?.loop).toBe(true)
    expect(bladeNode.next?.node).toBe(bladeNode) // 回流回到中间段飞刃自身
    const wide = makeTestRoom({spawn: {x: 480, y: 272}, cols: 120})
    const sim = makeSim(wide, slots)
    const dummy = addDummyEnemy(sim, 800, 272, 99999, 'crawler', 0)
    dummy.radius = 6000
    step(sim, 1, {aimAngle: 0, fireHeld: true})
    step(sim, 300)
    expect(sim.counters.casts).toBe(1)
    expect(sim.counters.loops).toBeGreaterThanOrEqual(1)
    const pulseLogs = sim.spawnLog.filter(s => s.kind === 'pulse')
    expect(pulseLogs.map(s => s.origin)).toEqual(['muzzle']) // 首段脉冲弹只由枪口发射一次
    const bladeLogs = sim.spawnLog.filter(s => s.kind === 'blade')
    expect(bladeLogs[0].origin).toBe('trigger') // 首次飞刃由命中触发
    expect(bladeLogs.some(s => s.origin === 'loop')).toBe(true) // 回流重放的中间段飞刃 = loop
    expect(new Set(bladeLogs.map(s => s.origin))).toEqual(new Set(['trigger', 'loop']))
  })
})
