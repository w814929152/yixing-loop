// Day3 敌方生命曲线：普通怪房间插值、每波 +10%、精英 ×1.65、泰坦独立最终生命、旧基线对照。
// 2026-12-22 晚追加：怪物初始血量 ×2.5（ENEMY_HP_TUNING.baseHpMul，普通怪/精英与泰坦最终生命一起乘）。
import {describe, expect, it} from 'vitest'
import {createRoom} from '../src/world/index'
import {ENEMY_DEFS} from '../src/content/enemies'
import {makeSim, makeTestRoom, slotsOf, step, IDLE} from './fixtures'
import {
  ENEMY_HP_TUNING, HIGH_ENEMY_HP_TUNING, LEGACY_ENEMY_HP_TUNING,
  roomHpMultiplier, enemyHpMultiplier, enemyMaxHp, bossFinalHp,
} from '../src/engine/waves'

describe('Day3 敌方生命曲线（试玩选定值）', () => {
  it('普通怪按房插值：ch1 1→1.7、ch2 1.8→2.8、ch3 3→4.2（首/末普通房 index 0 / 10、0 / 12、0 / 14），越界封顶', () => {
    expect(roomHpMultiplier(1, 0)).toBeCloseTo(1, 6)
    expect(roomHpMultiplier(1, 10)).toBeCloseTo(1.7, 6)
    expect(roomHpMultiplier(2, 0)).toBeCloseTo(1.8, 6)
    expect(roomHpMultiplier(2, 12)).toBeCloseTo(2.8, 6)
    expect(roomHpMultiplier(3, 0)).toBeCloseTo(3, 6)
    expect(roomHpMultiplier(3, 14)).toBeCloseTo(4.2, 6)
    // 线性插值中点
    expect(roomHpMultiplier(1, 5)).toBeCloseTo(1.35, 6)
    expect(roomHpMultiplier(2, 6)).toBeCloseTo(2.3, 6)
    expect(roomHpMultiplier(3, 7)).toBeCloseTo(3.6, 6)
    // 越过末个普通房（Boss 房等）封顶在 to；负数/缺省按首房
    expect(roomHpMultiplier(3, 99)).toBeCloseTo(4.2, 6)
    expect(roomHpMultiplier(1, -5)).toBeCloseTo(1, 6)
    // 测试默认 chapter 0 / index 0 按第 1 章首房 = 1（旧单测不受影响）
    expect(roomHpMultiplier(0, 0)).toBe(1)
  })

  it('初始血量 ×2.5 + 每波 +10%：首波 = 2.5 × 房间倍率（首波/增援共用）；精英 ×1.65 只乘一次；例：ch3 末房爬行者 273 / 第5波 382 / 精英 631', () => {
    expect(ENEMY_HP_TUNING.baseHpMul).toBe(2.5)
    expect(enemyHpMultiplier(1, 0, 1)).toBe(2.5)
    expect(enemyHpMultiplier(1, 0, 2)).toBeCloseTo(2.5 * 1.1, 6)
    expect(enemyHpMultiplier(1, 10, 5)).toBeCloseTo(2.5 * 1.7 * 1.4, 6)
    expect(enemyHpMultiplier(3, 14, 1)).toBeCloseTo(2.5 * 4.2, 6)
    expect(enemyHpMultiplier(3, 14, 5)).toBeCloseTo(2.5 * 4.2 * 1.4, 6)
    // 锚点：基础 26 的爬行者（26×2.5=65 起，较缓曲线 ×2.5 后）
    expect(enemyMaxHp(26, 3, 14, 1, false)).toBe(273)
    expect(enemyMaxHp(26, 3, 14, 5, false)).toBe(382)
    expect(enemyMaxHp(26, 3, 14, 5, true)).toBe(631)
    expect(enemyMaxHp(26, 1, 0, 1, false)).toBe(65)
    expect(enemyMaxHp(26, 1, 0, 2, false)).toBe(72) // round(26×2.5×1.1)
    // 精英只在普通倍率上乘一次 1.65（不是 1.65^2）
    expect(enemyMaxHp(26, 3, 14, 5, true)).toBe(Math.round(26 * 2.5 * 4.2 * 1.4 * 1.65))
    expect(ENEMY_HP_TUNING.eliteMul).toBe(1.65)
    // 相对旧版（×1）正好 2.5 倍（取整前）
    expect(enemyHpMultiplier(3, 14, 5) / (4.2 * 1.4)).toBeCloseTo(2.5, 6)
  })

  it('泰坦独立最终生命 1200/2400/3600 的初始血量 ×2.5 = 3000 / 6000 / 9000（不叠章节/房间/波次倍率）；攻击力字段保持原值', () => {
    expect(bossFinalHp('warden')).toBe(3000)
    expect(bossFinalHp('boss_eye')).toBe(3000)
    expect(bossFinalHp('boss_forge')).toBe(6000)
    expect(bossFinalHp('boss_corona')).toBe(9000)
    expect(bossFinalHp('crawler')).toBeUndefined()
    // 攻击力保持：敌方弹伤/接触伤害字段不变
    expect(ENEMY_DEFS.crawler.contactDamage).toBe(8)
    expect(ENEMY_DEFS.spitter.bulletDamage).toBe(7)
    expect(ENEMY_DEFS.mortar.bulletDamage).toBe(10)
    expect(ENEMY_DEFS.warden.bulletDamage).toBe(9)
    expect(ENEMY_DEFS.boss_forge.bulletDamage).toBe(10)
  })

  it('可调配置：HIGH 对照保留原候选 1→2 / 2.2→4 / 4.5→7 + 泰坦 1200/3000/6000（baseHpMul=1）；LEGACY 旧基线 1/1.18/1.36 + 每波 15%（baseHpMul=1）', () => {
    expect(HIGH_ENEMY_HP_TUNING.baseHpMul).toBe(1)
    expect(LEGACY_ENEMY_HP_TUNING.baseHpMul).toBe(1)
    expect(roomHpMultiplier(1, 10, HIGH_ENEMY_HP_TUNING)).toBeCloseTo(2, 6)
    expect(roomHpMultiplier(2, 12, HIGH_ENEMY_HP_TUNING)).toBeCloseTo(4, 6)
    expect(roomHpMultiplier(3, 14, HIGH_ENEMY_HP_TUNING)).toBeCloseTo(7, 6)
    expect(bossFinalHp('boss_forge', HIGH_ENEMY_HP_TUNING)).toBe(3000)
    expect(bossFinalHp('boss_corona', HIGH_ENEMY_HP_TUNING)).toBe(6000)
    expect(bossFinalHp('warden', HIGH_ENEMY_HP_TUNING)).toBe(1200)
    expect(enemyHpMultiplier(1, 0, 2, HIGH_ENEMY_HP_TUNING)).toBeCloseTo(1.1, 6)

    expect(roomHpMultiplier(1, 0, LEGACY_ENEMY_HP_TUNING)).toBe(1)
    expect(roomHpMultiplier(2, 5, LEGACY_ENEMY_HP_TUNING)).toBeCloseTo(1.18, 6)
    expect(roomHpMultiplier(3, 14, LEGACY_ENEMY_HP_TUNING)).toBeCloseTo(1.36, 6)
    expect(enemyHpMultiplier(3, 14, 2, LEGACY_ENEMY_HP_TUNING)).toBeCloseTo(1.36 * 1.15, 6)
    expect(bossFinalHp('warden', LEGACY_ENEMY_HP_TUNING)).toBeUndefined() // 旧基线用 ENEMY_DEFS 原值
  })
})

describe('CombatSim：首波与增援共用房间生命计算；Boss 独立最终生命', () => {
  it('三章真实房间首波非精英 hp = round(def.hp × 2.5 × roomHpMultiplier(ch,index))（含章内成长）', () => {
    for (const [ch, idx] of [[1, 5], [2, 5], [3, 6]] as const) {
      const room = createRoom(42, ch, idx)
      const sim = makeSim(room, slotsOf())
      const e = sim.enemies.find(x => !x.isBoss && !x.elite)
      expect(e, `ch${ch} idx${idx}`).toBeTruthy()
      expect(e!.maxHp).toBe(Math.round(ENEMY_DEFS[e!.type].hp * enemyHpMultiplier(ch, idx, 1)))
      sim.dispose()
    }
    // 章内成长：同章末房同种怪更硬
    const first = createRoom(42, 1, 0); const last = createRoom(42, 1, 10)
    const a = makeSim(first, slotsOf()).enemies.find(e => !e.isBoss && !e.elite)!
    const b = makeSim(last, slotsOf()).enemies.find(e => !e.isBoss && !e.elite)!
    expect(a.type).toBe(b.type) // 同种基础怪（种子固定）
    expect(b.maxHp).toBeGreaterThan(a.maxHp)
    expect(a.maxHp).toBe(Math.round(ENEMY_DEFS[a.type].hp * 2.5 * 1))
    expect(b.maxHp).toBe(Math.round(ENEMY_DEFS[b.type].hp * 2.5 * 1.7))
    expect(b.maxHp).toBeGreaterThan(Math.round(ENEMY_DEFS[a.type].hp * 1.7)) // 含 2.5 初始血量倍率
  })

  it('第 2 波增援 hp 含章节×房间×波次倍率（不再漏章节倍率）：ch3 index7 爬行者 第1波→第2波', () => {
    const room = makeTestRoom({chapter: 3, index: 7, enemies: [{x: 600, y: 272, type: 'crawler'}]})
    const sim = makeSim(room, slotsOf(), {waveTotal: 2, waveModes: ['standard']})
    const hp1 = sim.enemies[0].maxHp
    expect(hp1).toBe(Math.round(ENEMY_DEFS.crawler.hp * enemyHpMultiplier(3, 7, 1)))
    sim.enemies.forEach(e => { e.dead = true })
    step(sim, 60, IDLE)
    expect(sim.wave).toBe(2)
    const alive = sim.enemies.filter(e => !e.dead)
    expect(alive.length).toBe(1)
    expect(alive[0].type).toBe('crawler')
    expect(alive[0].maxHp).toBe(Math.round(ENEMY_DEFS.crawler.hp * enemyHpMultiplier(3, 7, 2)))
    expect(alive[0].maxHp).toBe(Math.round(hp1 * 1.10))
    expect(alive[0].maxHp).toBeGreaterThan(Math.round(ENEMY_DEFS.crawler.hp * 1.10)) // 含章节倍率，不是旧的 1.15×基础
    sim.dispose()
    // 对照：旧基线（hpTuning=LEGACY）同房第 2 波 = 基础 ×1.36 ×1.15
    const old = makeSim(makeTestRoom({chapter: 3, index: 7, enemies: [{x: 600, y: 272, type: 'crawler'}]}), slotsOf(), {
      waveTotal: 2, waveModes: ['standard'], hpTuning: LEGACY_ENEMY_HP_TUNING,
    })
    old.enemies.forEach(e => { e.dead = true })
    step(old, 60, IDLE)
    expect(old.wave).toBe(2)
    expect(old.enemies.filter(e => !e.dead)[0].maxHp).toBe(Math.round(ENEMY_DEFS.crawler.hp * 1.36 * 1.15))
    old.dispose()
  })

  it('Boss 房间：幽瞳 3000 / 锻炉巨像 6000 / 裂冠核心 9000，等于 bossFinalHp（初始血量×2.5，不叠乘）；HIGH 对照 3000/6000', () => {
    const expectBoss: [number, number, string, number][] = [
      [1, 11, 'warden', 3000], [2, 13, 'boss_forge', 6000], [3, 15, 'boss_corona', 9000],
    ]
    for (const [ch, idx, type, hp] of expectBoss) {
      const room = createRoom(42, ch, idx)
      const sim = makeSim(room, slotsOf())
      const boss = sim.enemies.find(e => e.isBoss)!
      expect(boss.type).toBe(type)
      expect(boss.maxHp).toBe(hp)
      expect(boss.maxHp).toBe(bossFinalHp(type))
      sim.dispose()
    }
    for (const [ch, idx, type, hp] of [[2, 13, 'boss_forge', 3000], [3, 15, 'boss_corona', 6000]] as const) {
      const sim = makeSim(createRoom(42, ch, idx), slotsOf(), {hpTuning: HIGH_ENEMY_HP_TUNING})
      expect(sim.enemies.find(e => e.isBoss)!.maxHp).toBe(hp)
      expect(sim.enemies.find(e => e.isBoss)!.type).toBe(type)
      sim.dispose()
    }
    // 旧基线：按 ENEMY_DEFS 原值×章节倍率（warden 520、boss_forge 640×1.18、boss_corona 700×1.36）
    const old = makeSim(createRoom(42, 2, 13), slotsOf(), {hpTuning: LEGACY_ENEMY_HP_TUNING})
    expect(old.enemies.find(e => e.isBoss)!.maxHp).toBe(Math.round(640 * 1.18))
    old.dispose()
  })

  it('精英倍率：真实房间精英 hp = round(def.hp × 2.5 × 房间倍率 ×1.65)；同房间非精英不含 1.65', () => {
    const sim = makeSim(createRoom(42, 2, 3), slotsOf())
    const elite = sim.enemies.find(e => e.elite)!
    expect(elite).toBeTruthy()
    expect(elite.maxHp).toBe(Math.round(ENEMY_DEFS[elite.type].hp * 2.5 * roomHpMultiplier(2, 3) * 1.65))
    const normal = sim.enemies.find(e => !e.elite && !e.isBoss)!
    expect(normal.maxHp).toBe(Math.round(ENEMY_DEFS[normal.type].hp * 2.5 * roomHpMultiplier(2, 3)))
    sim.dispose()
  })
})
