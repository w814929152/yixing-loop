export interface CurioDef {
  id: string
  name: string
  tagline: string
  desc: string
  color: string
}

/**
 * 奇物池（Day3 扩充后 12 件）。
 * 数值均为第一轮试值（见 docs/Day3-奇物扩充设计-银枝-r1.md），非正式平衡。
 * 所有奇物只挂接既有成功事件：不新增攻击根/弹丸/触发/回流/爆炸/分裂，不改扣费与预算。
 */
export const CURIOS: CurioDef[] = [
  {
    id: 'gravity', name: '引力残骸', color: '#a78bfa',
    tagline: '爆炸前短暂内吸',
    desc: '你的爆炸在引爆前 0.28 秒产生一次短促内吸，把周围敌人拉向爆心，再一并引爆。',
  },
  {
    id: 'entropy', name: '逆熵电池', color: '#34d399',
    tagline: '击杀回复能量',
    desc: '每击杀一个敌人回复 8 点能量。不会重置回流的递增耗能，也不会增加根事件预算。',
  },
  {
    id: 'accumulator', name: '静默蓄压器', color: '#fde047',
    tagline: '停火蓄压，下一击更重',
    desc: '连续 1.2 秒未成功主射后蓄压；下一次成功付费主射的首个直接命中伤害 +35%，射空即消耗。每次只能储存一份，触发子段与回流不重新蓄压。',
  },
  {
    id: 'beacon', name: '跃迁信标', color: '#38bdf8',
    tagline: '冲刺标记，回身一击更重',
    desc: '成功冲刺结束时标记视线内 96px 内最近的普通/精英敌人（Boss 不标记），持续 2 秒；标记内首个玩家直接命中伤害 +30% 并消耗。4 秒冷却，一次仅一个标记。',
  },
  {
    id: 'polarPrism', name: '偏振棱镜', color: '#818cf8',
    tagline: '激光串敌，第二击更重',
    desc: '每次成功付费主射的第一束直接贯穿激光，对沿射线命中的第二个不同敌人 +30% 伤害；每根一次，不复制光束，不给第三个目标或机关附伤。',
  },
  {
    id: 'returnLens', name: '折返镜片', color: '#fb923c',
    tagline: '撞墙折返，回打更疼',
    desc: '每个根事件首次真实「撞墙折返」产生的子段，其首个直接命中伤害 +35%；射空或后续折返不加成，不新增折返次数。',
  },
  {
    id: 'frostWheel', name: '冷凝飞轮', color: '#67e8f9',
    tagline: '飞刃擦过，短暂减速',
    desc: '每根首个符合条件的旋转飞刃命中使普通敌人移动减速 30%，持续 0.8 秒；同敌 2 秒内不重复、不叠层。不减 Boss/机关移动或招式计时，不影响子弹速度。',
  },
  {
    id: 'loopSeal', name: '闭环校验片', color: '#e879f9',
    tagline: '首轮回流，命中更重',
    desc: '每个根事件第一次实际成功扣费的回流执行，其首个直接命中伤害 +25%；该轮射空即失效，后续回流不加成。没有回流、断供、预算耗尽都不触发。',
  },
  {
    id: 'heatTile', name: '耐热陶片', color: '#f97316',
    tagline: '环境机关伤害减免 35%',
    desc: '由环境机关（地形熔岩、激光栅栏、能源罐爆炸等）实际受到的伤害减免 35%，最低仍受 1 点。不减敌人枪弹、接触或 Boss 攻击，不改变敌人承伤。',
  },
  {
    id: 'repairBadge', name: '遗址维修徽章', color: '#34d399',
    tagline: '拆掉机关，顺手修复',
    desc: '每普通战斗房首次破坏有效激光控制器或非 Boss 供能节点，回复 6 点生命（不超过上限），每房一次；桶、敌人、试射靶、Boss 部件不计，全血不延后。',
  },
  {
    id: 'tempoWheel', name: '节拍飞轮', color: '#f0abfc',
    tagline: '装填排热后，下一枪更快',
    desc: '破晓实际补弹装填或虚空实际排热/冷却恢复完成（有真实供能缺口）后点亮，6 秒冷却；下一次成功付费主射的射击冷却缩短 30%。换枪免费回满、电池回充、试射取消不算，换枪清除蓄势。',
  },
  {
    id: 'phaseFilm', name: '偏相护膜', color: '#60a5fa',
    tagline: '每房首次中弹，伤害减半',
    desc: '每普通战斗房首次实际受到敌人弹丸伤害减免 50%（至少 1 点）并消耗护膜；无敌、冲刺、试射或环境伤害不消费，不抵消接触与激光机关，Boss 房不生效。',
  },
]

export const CURIO_BY_ID: Record<string, CurioDef> = Object.fromEntries(CURIOS.map(c => [c.id, c]))

// ── 已实装：引力残骸 / 逆熵电池 ──────────────────────────────
export const GRAVITY_PULL_RADIUS = 132
export const GRAVITY_PULL_DELAY_MS = 280
export const GRAVITY_PULL_SPEED = 460
export const ENTROPY_KILL_ENERGY = 8

// ── Day3 扩充（r1 试值）──────────────────────────────────────
/** 多个奇物命中同一次伤害时加成先相加，上限 +60%。 */
export const CURIO_BONUS_CAP = 0.6

// C01 静默蓄压器
export const ACCUMULATOR_DELAY_MS = 1200
export const ACCUMULATOR_BONUS = 0.35
/** 蓄压资格按根 ID 保留；主射弹体全部消散后自动回收（远大于飞刃等最长寿命，仅用于清理漏网项）。 */
export const ACCUMULATOR_ELIGIBILITY_TTL_MS = 5000

// C02 跃迁信标
export const BEACON_RANGE = 96
export const BEACON_MARK_MS = 2000
export const BEACON_BONUS = 0.3
export const BEACON_CD_MS = 4000

// C03 偏振棱镜
export const PRISM_BONUS = 0.3

// C04 折返镜片
export const RETURN_LENS_BONUS = 0.35

// C05 冷凝飞轮
export const FROST_WHEEL_SLOW_MS = 800
export const FROST_WHEEL_SLOW_MUL = 0.7
export const FROST_WHEEL_IMMUNITY_MS = 2000

// C06 闭环校验片
export const LOOP_SEAL_BONUS = 0.25

// C07 耐热陶片
export const HEAT_TILE_REDUCTION = 0.35
export const HEAT_TILE_MIN = 1

// C08 遗址维修徽章
export const REPAIR_BADGE_HEAL = 6

// C09 节拍飞轮
export const TEMPO_WHEEL_CD_MS = 6000
export const TEMPO_WHEEL_COOLDOWN_MUL = 0.7

// C10 偏相护膜
export const PHASE_FILM_REDUCTION = 0.5
export const PHASE_FILM_MIN = 1
