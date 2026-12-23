// 遗星回路 · G 组首章固定赠送收紧 + 旋星首次碎片合成 · 自动对照（仅脚本，不改正式逻辑）
// 方案：docs/遗星回路-首章奖励G组方案.md（2026-12-21 晚已批准，未实装）
// 运行：npx vite-node scripts/day2-balance-g.ts [--seed 42] [--out docs/day2-balance-g] [--multiseeds 10]
//
// 口径：A = 当前 v1.8；G 主 = 同 A 参照策略（星火首组）；G 合成 = 清完第 3 间进维修站用 3 碎片合成旋星，
//       第 4 间起打六槽回流。战斗、奖励、固定赠品、维修站门仍复用真实模块；只在本脚本的 GroupTuning 里试验。
import {CHIP_DEFS} from '../src/content/chips'
import {WEAPON_BY_ID} from '../src/content/weapons'
import type {BuildStep, ChapterResult, RoomRecord} from './day2-balance'

const proc: {argv: string[]; env: Record<string, string | undefined>; exit(code?: number): void} = (globalThis as any).process
// 复用 day2-balance.ts 的 GroupTuning 与 playChapter，但不要触发它自己的 CLI main()（避免重跑/覆盖 A–F 产物）。
proc.env.DAY2_BALANCE_NO_MAIN = '1'
const {GROUPS, MAIN_STEPS, G_CRAFT_STEPS, CORE_BUILD, SPIN_LOOP_BUILD, fixedDropSchedule, playChapter, roomTableMarkdown} = await import('./day2-balance')

/** 对照用：A 组同样从第 4 间起打六槽回流（房 3 仍拿芯片奖励；用于区分“回流流派本身弱”与“G 少送造成变弱”）。 */
const A_SPIN_FROM_ROOM4_STEPS: BuildStep[] = [
  {afterRooms: 1, gun: 'spark', order: [...CORE_BUILD]},
  {afterRooms: 3, gun: 'spin', order: [...SPIN_LOOP_BUILD]},
]

function chipNames(ids: string[]): string {
  return ids.map(id => CHIP_DEFS[id]?.name ?? id).join(' + ') || '—'
}

function loadoutText(r: RoomRecord): string {
  return `${WEAPON_BY_ID[r.gun]?.name ?? r.gun}｜${r.loadoutText}`
}

function firstLoopRoom(res: ChapterResult): number | null {
  const r = res.rooms.find(x => x.gun === 'spin' && x.loadout.join(',') === SPIN_LOOP_BUILD.join(','))
  return r?.room ?? null
}

interface Brief {
  status: string; roomsCleared: number; totalSeconds: number; totalBlockedSeconds: number; blockedShare: number; endHp: number
  totalKills: number; totalLoops: number; totalLoopSpend: number; formationRoom: number | null; firstLoopRoom: number | null
  afterRoom5: {distinct: number; held: number; guns: string[]} | null
  craft: {gun: string; cost: number; room: number; fragmentsBefore: number; fragmentsAfter: number} | null
  fragmentsEnd: number
}

function brief(res: ChapterResult): Brief {
  const s = res.summary
  const r5 = res.rooms.find(x => x.room === 5)
  const craftRoom = res.rooms.find(x => x.gains.craft)
  const last = res.rooms[res.rooms.length - 1]
  return {
    status: s.status, roomsCleared: s.roomsCleared, totalSeconds: s.totalSeconds, totalBlockedSeconds: s.totalBlockedSeconds,
    blockedShare: s.blockedShare, endHp: s.endHp, totalKills: s.totalKills, totalLoops: s.totalLoops, totalLoopSpend: s.totalLoopSpend,
    formationRoom: s.formationRoom, firstLoopRoom: firstLoopRoom(res),
    afterRoom5: r5 ? {distinct: r5.gains.distinctAfter, held: r5.gains.heldAfter, guns: [...r5.gains.ownedGunsAfter]} : null,
    craft: craftRoom?.gains.craft ? {...craftRoom.gains.craft, room: craftRoom.room} : null,
    fragmentsEnd: last?.gains.fragmentsAfter ?? 0,
  }
}

function fixedStats(sched: ReturnType<typeof fixedDropSchedule>) {
  const giftChips = sched.flatMap(r => r.chips)
  const allTypes = new Set(['pulse', ...giftChips])
  const clearGuns = sched.map(r => r.gun).filter((g): g is Exclude<typeof g, null> => !!g)
  return {
    giftChips: giftChips.length,
    typesIncludingStart: allTypes.size,
    missingTypes: Object.keys(CHIP_DEFS).filter(id => !allTypes.has(id)),
    clearGuns,
    gunsIncludingStart: ['spark', ...clearGuns],
  }
}

function gCraftTable(rooms: RoomRecord[]): string {
  const lines = [
    '| 房 | 平台 / 构筑（本房出战） | 门 | 清房碎片 | 合成 | 碎片后 | 结果 | 清房 s | 敌人出手 | 末HP |',
    '|---:|---|---|---:|---|---:|---|---:|---:|---:|',
  ]
  for (const r of rooms) {
    const g = r.gains
    const craft = g.craft ? `旋星 −${g.craft.cost}（${g.craft.fragmentsBefore}→${g.craft.fragmentsAfter}）` : '—'
    lines.push(`| ${r.room} | ${loadoutText(r)} | ${g.doorChosen ?? '—'} | +${g.fragmentsFromClear} | ${craft} | ${g.fragmentsAfter} | ${r.status} | ${r.seconds.toFixed(2)} | ${r.enemyActions} | ${r.hpEnd} |`)
  }
  return lines.join('\n')
}

function seedRow(seed: number, A: Brief, ASpin: Brief, Gmain: Brief, Gcraft: Brief): string {
  const cell = (b: Brief) => `${b.status === 'victory' ? '胜' : b.status === 'dead' ? '败' : b.status}｜${b.roomsCleared}/12｜${b.totalSeconds.toFixed(1)}s｜${b.endHp}HP`
  return `| ${seed} | ${cell(A)} | ${cell(ASpin)} | ${cell(Gmain)} | ${cell(Gcraft)} | ${Gcraft.firstLoopRoom ?? '—'} | ${Gcraft.totalLoops} |`
}

async function main(): Promise<void> {
  const argv = proc.argv.slice(2)
  const get = (name: string, def: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : def }
  const seed = Number(get('--seed', '42')) >>> 0
  const outDir = get('--out', 'docs/day2-balance-g')
  const multiseeds = Number(get('--multiseeds', '10'))
  const t0 = Date.now()

  const schedA = fixedDropSchedule(GROUPS.A)
  const schedG = fixedDropSchedule(GROUPS.G)
  const statsA = fixedStats(schedA)
  const statsG = fixedStats(schedG)

  const runAll = (s: number) => ({
    A: playChapter(s, {tuning: GROUPS.A, steps: MAIN_STEPS}),
    ASpin: playChapter(s, {tuning: GROUPS.A, steps: A_SPIN_FROM_ROOM4_STEPS}),
    GMain: playChapter(s, {tuning: GROUPS.G, steps: MAIN_STEPS}),
    GCraft: playChapter(s, {tuning: GROUPS.G, steps: G_CRAFT_STEPS, doorPolicy: 'craft-spin'}),
  })

  const atSeed = runAll(seed)
  const bA = brief(atSeed.A), bASpin = brief(atSeed.ASpin), bG = brief(atSeed.GMain), bCraft = brief(atSeed.GCraft)
  console.log(`[G seed ${seed}] A=${bA.status}/${bA.endHp}HP  A回流=${bASpin.status}/${bASpin.endHp}HP  G主=${bG.status}/${bG.endHp}HP  G合成=${bCraft.status}/${bCraft.endHp}HP firstLoop=${bCraft.firstLoopRoom} loops=${bCraft.totalLoops} craftRoom=${bCraft.craft?.room ?? '—'}`)

  const otherSeeds: number[] = []
  for (let s = 1; s <= multiseeds; s++) otherSeeds.push(s)
  if (!otherSeeds.includes(seed)) otherSeeds.push(seed)

  const multi: {seed: number; A: Brief; ASpin: Brief; GMain: Brief; GCraft: Brief}[] = []
  for (const s of otherSeeds) {
    const res = s === seed ? atSeed : runAll(s)
    multi.push({seed: s, A: brief(res.A), ASpin: brief(res.ASpin), GMain: brief(res.GMain), GCraft: brief(res.GCraft)})
    const row = multi[multi.length - 1]
    console.log(`[G seed ${s}] A=${row.A.status}/${row.A.roomsCleared}  A回流=${row.ASpin.status}/${row.ASpin.roomsCleared}  G主=${row.GMain.status}/${row.GMain.roomsCleared}  G合成=${row.GCraft.status}/${row.GCraft.roomsCleared} firstLoop=${row.GCraft.firstLoopRoom} loops=${row.GCraft.totalLoops}`)
  }

  // ── 落盘 ──
  const fs: {mkdirSync: (p: string, o?: {recursive?: boolean}) => void; writeFileSync: (p: string, d: string, e?: string) => void} = await import('node:' + 'fs')
  fs.mkdirSync(outDir, {recursive: true})
  const raw = {
    meta: {
      seed, script: 'scripts/day2-balance-g.ts', generatedAt: new Date().toISOString(), baseline: 'v1.8 A 组',
      note: 'G 组已批准但未实装；所有 G 试验参数只在脚本内。自动模拟≠真人试玩。',
    },
    fixedDropSchedule: {A: schedA, G: schedG},
    fixedCounts: {A: statsA, G: statsG},
    seed42: atSeed,
    brief: {A: bA, ASpin: bASpin, GMain: bG, GCraft: bCraft},
    multiSeed: multi,
  }
  const jsonPath = `${outDir}/seed${seed}-raw.json`
  fs.writeFileSync(jsonPath, JSON.stringify(raw, null, 2), 'utf8')

  const md: string[] = []
  md.push(`# seed ${seed} · G 组首章固定赠送收紧 + 旋星首次碎片合成（自动对照，勿手改）`, '')
  md.push('> 自动模拟，不是真人试玩；G 组已批准但尚未实装，正式逻辑与 A 组基线不变。方案见 `docs/遗星回路-首章奖励G组方案.md`。', '')
  md.push('## 1. 固定赠送表：A（v1.8）→ G（试验）', '',
    '| 清房 | A 的固定赠送 | G 的固定赠送 |', '|---:|---|---|')
  for (let i = 0; i < 5; i++) {
    const a = schedA[i], g = schedG[i]
    const as = `${chipNames(a.chips)}${a.gun ? ` + ${WEAPON_BY_ID[a.gun].name}` : ''}`
    const gs = `${chipNames(g.chips)}${g.gun ? ` + ${WEAPON_BY_ID[g.gun].name}` : ''}`
    md.push(`| 第 ${i + 1} 间 | ${as} | ${gs} |`)
  }
  md.push('', `- **芯片固定赠送**：A ${statsA.giftChips} 枚 → G ${statsG.giftChips} 枚。含初始脉冲弹的固定种类：A ${statsA.typesIncludingStart}/16 → G ${statsG.typesIncludingStart}/16。`)
  md.push(`- **G 未固定给出的芯片（回到三选一 / 商店池）**：${chipNames(statsG.missingTypes)}。`)
  md.push(`- **平台**：A 清房固定送 ${statsA.clearGuns.map(g => WEAPON_BY_ID[g].name).join('、')}（含初始星火共 ${statsA.gunsIncludingStart.length}/4）；G 清房固定送 ${statsG.clearGuns.map(g => WEAPON_BY_ID[g].name).join('、')}（含初始星火共 ${statsG.gunsIncludingStart.length}/4，旋星需 3 碎片首次合成）。`)
  md.push(`- 第 5 间清房时固定渠道合计：A ${statsA.giftChips} 枚 + 初始脉冲弹 = ${statsA.typesIncludingStart} 种；G ${statsG.giftChips} 枚 + 初始脉冲弹 = ${statsG.typesIncludingStart} 种。`, '')
  md.push('## 2. seed ' + seed + ' 对照结果', '',
    '| 情形 | 状态 | 清房 | 总时长 s | 阻塞 s（占比） | 末 HP | 总回流次数 | 首次回流房 | 回流耗能 | 首次成型房 | 第 5 间后实际种类 / 平台 | 末碎片 |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|')
  const bRow = (label: string, b: Brief) => `| ${label} | ${b.status} | ${b.roomsCleared}/12 | ${b.totalSeconds.toFixed(2)} | ${b.totalBlockedSeconds.toFixed(2)}（${(b.blockedShare * 100).toFixed(1)}%） | ${b.endHp} | ${b.totalLoops} | ${b.firstLoopRoom ?? '—'} | ${b.totalLoopSpend.toFixed(0)} | ${b.formationRoom ?? '—'} | ${b.afterRoom5 ? `${b.afterRoom5.distinct} 种 / ${b.afterRoom5.guns.join('、')}` : '—'} | ${b.fragmentsEnd} |`
  md.push(bRow('A · v1.8 参照策略', bA))
  md.push(bRow('A 回流对照 · 同样从第 4 间起旋星六槽回流', bASpin))
  md.push(bRow('G 主 · 同 A 星火首组', bG))
  md.push(bRow('G 合成 · 第 4 间起旋星六槽回流', bCraft))
  md.push('', '## 3. G 合成回流策略 · 逐房', '', gCraftTable(atSeed.GCraft.rooms), '', '### 完整逐房（自动表）', '', roomTableMarkdown(atSeed.GCraft.rooms), '')
  md.push('## 4. 多种子（A / A 回流对照 / G 主 / G 合成）', '',
    '| 种子 | A 状态｜房｜时长｜末HP | A 回流对照（同第 4 间起） | G 主 状态｜房｜时长｜末HP | G 合成 状态｜房｜时长｜末HP | 合成首次回流房 | 合成总回流次数 |',
    '|---:|---|---|---|---|---:|---:|')
  for (const row of multi) md.push(seedRow(row.seed, row.A, row.ASpin, row.GMain, row.GCraft))
  const wins = (key: 'A' | 'ASpin' | 'GMain' | 'GCraft') => multi.filter(x => x[key].status === 'victory').length
  const avg = (key: 'A' | 'ASpin' | 'GMain' | 'GCraft', f: (b: Brief) => number) => multi.reduce((n, x) => n + f(x[key]), 0) / Math.max(1, multi.length)
  md.push('', `- 种子 ${otherSeeds.join(', ')}：通关数 A ${wins('A')}/${multi.length}，A 回流对照 ${wins('ASpin')}/${multi.length}，G 主 ${wins('GMain')}/${multi.length}，G 合成 ${wins('GCraft')}/${multi.length}。`)
  md.push(`- 平均时常：A ${avg('A', b => b.totalSeconds).toFixed(1)}s，A 回流对照 ${avg('ASpin', b => b.totalSeconds).toFixed(1)}s，G 主 ${avg('GMain', b => b.totalSeconds).toFixed(1)}s，G 合成 ${avg('GCraft', b => b.totalSeconds).toFixed(1)}s；平均空等：A ${avg('A', b => b.totalBlockedSeconds).toFixed(1)}s，A 回流对照 ${avg('ASpin', b => b.totalBlockedSeconds).toFixed(1)}s，G 主 ${avg('GMain', b => b.totalBlockedSeconds).toFixed(1)}s，G 合成 ${avg('GCraft', b => b.totalBlockedSeconds).toFixed(1)}s。`)
  md.push(`- G 合成首次回流房：${multi.map(x => x.GCraft.firstLoopRoom ?? '未成型').join(' / ')}；总回流次数：${multi.map(x => x.GCraft.totalLoops).join(' / ')}。`)
  fs.writeFileSync(`${outDir}/seed${seed}-tables.md`, md.join('\n'), 'utf8')
  console.log(`raw → ${jsonPath}; tables → ${outDir}/seed${seed}-tables.md; done in ${((Date.now() - t0) / 1000).toFixed(1)}s`)
}

const isTestRunner = !!(proc.env.VITEST) || proc.env.NODE_ENV === 'test'
if (!isTestRunner) {
  main().catch(err => { console.error(err); proc.exit(1) })
}
