# Day3 首章掉落与轮换主射回归（大肥鱼）

2026-12-22 · 范围：`src/engine`（除执行器）、`tests/run.test.ts`、`tests/consistency.test.ts`、`scripts/day2-balance.ts` 与 `tests/day2-balance.test.ts`。未改 `src/core/chips`、未构建 dist、未打包。

## 1. 正式掉落（钧贺确认）：首房命中/散射/三重，第三房回流，其余靠选门

- `src/engine/run.ts FIXED_DROPS`（现盘）：
  - index 0：`hit`, `scatter`, `triple`
  - index 1：仅 `gun: 'spin'`（无芯片）
  - index 2：`gun: 'dawn'` + `loop`
  - index 4：仅 `gun: 'void'`
  - 其余首章房间无固定赠品；第二章 index 2 仍给 `returnWall`（撞墙折返，照旧）。
- 12 间固定芯片合计 **4 枚**（+ 起手槽内脉冲弹 1 枚 = 5 种），固定解锁四平台（星火初始 + 旋星/破晓/虚空）。
- 新增 `tests/run.test.ts` 4 例（"Day3 正式掉落" describe）：
  1. `FIXED_DROPS` 固定表与 12 间逐房固定入包数量 `[3,0,1,0,0,0,0,0,0,0,0,0]`、不重复发；第二章折返照旧。
  2. **前 5 房实际选门入包数量**（真实 `createRoom` / `rollRewardsForRoom` / `takeReward`、每房有芯片门就选芯片门、取三选一第一项不刷新、按门 `nextIndex` 进下一房并重置本房奖励状态＝同 `Game.startRoom`）：
     - 种子 1 / 42 / 777 / 2026 同样：逐房背包 `4,5,7,8,9`；固定入包增量 `[3,0,1,0,0]`；选门奖励每房 +1（共 5 枚）。
     - **5 房后：背包 9 枚 + 槽内脉冲弹 1 枚 = 持有 10 枚**（其中固定 4 + 起手 1 + 选门 5）。
     - 实际持有种类（含起手）：seed 42 → 8 种（`hit,scatter,triple,laser,amp,loop,split,pulse`）；不再白送 16 种。
     - 种子 42 的逐房实抽（选第一项）：r1 `laser`、r2 `amp`、r3 `scatter`、r4 `split`、r5 `scatter` → 背包 `hit,scatter,triple,laser,amp,loop,scatter,split,scatter`。
     - 若改走碎片/奇物/维修站门，当房少一次芯片入包；上述为"芯片门优先"的实测口径。
  3. **撤保底芯片可达**：退出固定保底的 11 枚 = `amp, blast, blade, expire, focus, kill, laser, refire, split, track, widen`；全部仍在 `REWARD_POOL` 与 `FIRST_CHAPTER_IDS`（商店随机芯片池），并用 `rollRewardOptions` 在 seed 1..200 × 房间 0..9 × reroll 0/1 中逐一命中；对每个证据点用真实 `rollRewardsForRoom` + `takeReward` 领取成功并入包。奖励池无 `__borrowed_*` 临时 id。
  4. **借用不入包**：草稿槽与袋同时含 `__borrowed_triple__`（挡在真实芯片前后位）→ `validateCommitLoadout` 剥离借用（槽位变空、袋剔除）→ `commitAssembly(run, cleaned, 4)` 守恒写入：run.slots / run.bag 无任何 `__borrowed_*`，真实 `hit, triple, scatter` 全留，计数守恒。
  5. （同 describe 内）固定表逐房核对（见 1）。

## 2. 轮换主射（Graph.shotCosts 按链、castCost 峰值、sim.castCost() 下一枪）

- 编译器（铆星）：`compileLoadout` 输出 `shotCosts`（每条独立根链一项）与 `castCost = max(...shotCosts)`（容量校验峰值）；runtime 维护 `nextIndex` 游标，`cast()` 按槽循环 `roots`；`sim.castCost()` 读游标 = 下一枪费用。
- 我方核对（`tests/consistency.test.ts` 新增 6 例 + 既有 8 例；`tests/run.test.ts` 超容量/容量校验沿用 `graph.castCost` 峰值）：
  - **battery·spark** `[脉冲→命中→散射 | 飞刃]`：shotCosts `[12,9]`、峰值 12、开局 `sim.castCost()=12`；第一枪 pulse 扣 12 → 下一枪 9；能量 3 < 9 时按开火不成功、**游标不前进**（castCost 仍 9，资源不扣，只自然回充）；补足 9 后打飞刃 → 下一枪回到 12。只扣当前链一次。
  - **magazine·dawn** `[脉冲→命中→三重→散射 | 激光]`：`[5,6]` 发、峰值 6、容量 12；枪 1 pulse 扣 5 → 余 7；枪 2 laser 扣 6 → 余 1；下一枪 5 不够 → **自动换弹**（reloading=true，期间不 cast/不扣），装填完回满 12 后仍从原链 pulse 继续（不跳过该链），扣 5 → 7。
  - **heat·void** 同构筑 `[20,24]`，峰值 24、容量 100；4 枪轮换 pulse→laser→pulse→laser 后余 12，下一枪 20 不够 → **强制冷却**（overheated=true、不空射、不扣费、游标停原链）；冷却到 `max(40, 当前下一枪 20)=40` 解除后下一枪仍是 pulse（不换到别的链），再扣 20。
  - **试射=实战**：三供能平台各用持续按住的多链轮换（spark 300 帧 / dawn 400 帧 / void 600 帧，大靶）跑 trial 与 battle：casts、shots、loops、energy、reloading、overheated 完全相同，`spawnLog`/`damageLog` 逐步一致；`weapon/power` 固定映射正确。
  - 顺带修正 v1.8 迁移遗漏：原 `consistency.test.ts` 的"三供能回流" cases 只传 `powerId`（v1.8 已按平台固定供能，被忽略 → 三条实际都跑 spark battery）。现改为传 `weaponId`：battery/spark（9 轮回流）、magazine/dawn（4 轮）、heat/void（7 轮），并断言精确轮数；trial=battle 仍逐项一致。
- 另更新 `src/engine/sim.ts` 三处过时注释（`castCost()` 现为"下一枪/当前链费用"，容量峰值看 `Graph.castCost`），无行为改动。

## 3. 历史 A 组对照（冻结）

- `scripts/day2-balance.ts` 的脚内 `FIXED_DROPS` 仍为 Day2 A 组冻结表（15 枚）；A 标签改为「A · Day2 历史基线（冻结）」，说明注明仅首房与现盘一致。
- `tests/day2-balance.test.ts`：将原「A 与正式实现逐项等价」标题更正为历史冻结口径；新增断言：历史 A 五房后 15 枚（列名齐全）、四平台同；现盘正式仅 `hit,scatter,triple,loop` 4 枚 + 四平台；除首房外 A 与现盘固定赠品不再等价。随机三选一同种子仍与正式同算法（12 房 × reroll 0/1 逐项相等）。
- `tests/day2-balance-g.test.ts`（G 组仿真）未改，仍通过（G 是脚本内试验组，历史对照）。

## 4. 验证（2026-12-22 13:57）

| 命令 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 0 error |
| `npx vitest run` | **24 文件 198/198 通过**（改前 188；新增 4 run + 6 consistency 共 10 例，另修正原三供能回流用例） |
| `npx vitest run tests/run.test.ts` | 23/23 |
| `npx vitest run tests/consistency.test.ts` | 14/14 |
| `npx vitest run tests/day2-balance.test.ts tests/day2-balance-g.test.ts` | 21/21 |

未构建 dist（禁）、未跑浏览器 e2e（dist 未重建）。最近一次 dist 重建为 13:36 之前（他人负责）。
