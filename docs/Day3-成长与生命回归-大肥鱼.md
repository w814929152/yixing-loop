# Day3 成长与生命回归（大肥鱼）

2026-12-22 · 范围：`src/content/growth.ts`（新）、`src/engine/{run,sim,game,types,waves}.ts`、`src/core/inventory.ts`、常规测试。未改 `contracts.ts` / `src/core/chips`（铆星），未构建/打包（铆星最终集成）。

## 1. 接口（已通过 HUD 同步 哈基米 / 铆星）

- **`src/content/growth.ts`**：`WeaponGrowth{level:0..3, slotTier:0..4}`、`GrowthMap`、`MAX_WEAPON_LEVEL=3`、`MAX_SLOT_TIER=4`。
  - `UNLOCK_COST = {spark:0, spin:3, dawn:4, void:5}`；`SLOT_EXPAND_COSTS=[2,3,5,8]`（共 18）；`UPGRADE_COSTS=[2,4,6]`（共 12）。
  - `GROWTH_STATS`（0~3 级）：
    - spark `intervalMs 130/120/110/100`、`regen 16/18/20/24`（容量 100 不变）
    - dawn `magSize 12/14/16/20`、`reloadMs 1400/1300/1200/1000`
    - void `capacity 100/115/130/150`、`regen 12/15/18/22`
    - spin `capacity 160/180/210/250`、`regen 8/10/12/15`
    - 不加伤害（`WeaponDef` 无伤害字段；ATTACK_DEFS 未改）
  - `effectiveWeapon(gun,growth) -> WeaponDef`（新对象，`slotCount=base+slotTier`；不改 `WEAPON_BY_ID`）；`weaponSlotCount / maxSlotCount / expandCost / upgradeCost / weaponStatsText / nextWeaponStatsText / weaponUpgradePreview`。
- **`src/engine/run.ts`**：`RunState.growth: GrowthMap`（`createRun` 全 0，跨章保留、重开重置）。
  - `unlockWeapon(run,gun)`、`expandWeaponSlot(run,gun)`、`upgradeWeapon(run,gun)` → `{ok,message}`；均先校验、失败**不改任何状态**（碎片/拥有列表/成长/槽位）。扩槽给当前枪立即 `run.slots.push(null)`。
  - `currentWeapon(run)` 返回成长后的 `WeaponDef`；`growthOf(run,gun)`、`currentSlotCount(run,gun)`。
  - `platformCapacityInfo(gun,growth?)`、`resizeSlotsForPlatform`、`previewPlatformSlots`、`validateCommitLoadout(snapshot,gun,power?,growth?)` 全部读成长后的槽数/容量。
- **`src/engine/sim.ts`**：`SimInit.weaponLevel?` / `weaponSlotTier?`（默认 0）；`setWeapon(id,growth?)` 用成长后属性；新增 `refreshWeaponGrowth(level,slotTier)`——升级/扩槽后刷新属性但**不回满资源**（容量变大时保留当前值只抬 maxEnergy）。
- **`src/engine/game.ts`**：`buildShopState().recipes` 覆盖全部 4 平台，按哈基米 `ForgeOption` 约定下发 `owned/active/cost/slotCount/maxSlots/level/maxLevel/currentStatsText/nextStatsText/maxCapacity/intervalMs/unlock/expand/upgrade`；`ShopState.items` 仅保留 `heal`（应急修复 2）。新增回调 `onUnlockWeapon/onExpandSlot/onUpgradeWeapon` → `handleUnlockWeapon/handleExpandSlot/handleUpgradeWeapon`（成功后刷新商店；当前枪同步 `sim.refreshWeaponGrowth`+`setLoadout`，只回写 run 资源）。`startRoom` / `startTrial` / `handleForge` / `handleCommit` 传成长参数（切枪按成长后容量回满、提交按成长后槽数/容量校验）；`AssemblyMeta.weapons` 下发成长后的 slotCount/intervalMs/capacityText/recoveryText/maxCapacity/levelText/level/maxLevel/maxSlots。
- **`src/core/inventory.ts`**：新增 `MAX_SLOT_COUNT = 10`，`commitAssembly` 上限用 10（不再被旧 `SLOT_COUNT=6` 卡死 8–10 槽）。

## 2. 掉落改动（覆盖前单赠枪）

- `FIXED_DROPS` 去掉 spin/dawn/void 赠枪；仅保留首章 4 枚芯片保底（r0 `hit/scatter/triple`、r2 `loop`）与第二章第 3 房 `returnWall`（照旧）。
- 首章 r0/r1/r2 首次清房各 +1 遗产碎片（`FixedDrop.fragments`），共 3 → 首个维修站可解锁最便宜的旋星（3）。重复调用 `applyFixedDrops` 不重复发。
- `applyFixedDrops` 仍保留 `drop.gun` 兼容字段（没有表项使用）。

## 3. 敌方生命曲线（`waves.ts`，可调配置 + 旧基线）

- `ENEMY_HP_TUNING`（当前正式试玩值，由钧贺选定，见 14:19 实测记录）：普通房按房号线性插值 **ch1 1→1.7（index 0→10）、ch2 1.8→2.8（0→12）、ch3 3→4.2（0→14）**；每波 `1+0.10*(wave-1)`；精英 ×1.65 一次；Boss 独立 **1200/2400/3600**（warden/boss_eye 1200、boss_forge 2400、boss_corona 3600）不叠乘。
- **2026-12-22 晚 15:50 用户追加「怪物初始血量 ×2.5」**：`EnemyHpTuning.baseHpMul = 2.5`（仅 `ENEMY_HP_TUNING`；HIGH/LEGACY 仍为 1）。`enemyHpMultiplier` 与 `bossFinalHp` 都先乘 `baseHpMul`：普通怪/精英最终生命 ×2.5，泰坦独立最终生命 1200/2400/3600 → **3000/6000/9000**。例：基础 26 的爬行者，ch3 末房首波 109→**273**、第 5 波 153→**382**、同波精英 252→**631**；ch1 首房 26→**65**。攻击力不变。`LEGACY_ENEMY_HP_TUNING`（baseHpMul=1）与 `HIGH_ENEMY_HP_TUNING`（baseHpMul=1）保持旧对照结果。
- `HIGH_ENEMY_HP_TUNING` 保留原候选对照：1→2、2.2→4、4.5→7，Boss 1200/3000/6000（`baseHpMul=1`）。
- `LEGACY_ENEMY_HP_TUNING` 旧 Day2 基线：章节固定 1/1.18/1.36、无房间成长、增援 +15%、Boss 用 ENEMY_DEFS 原值（`baseHpMul=1`）；`day2-balance.ts` 的 A–E/G 历史对照显式传 `hpTuning: LEGACY_ENEMY_HP_TUNING`，保持旧结果不变。
- 函数：`roomHpMultiplier / enemyHpMultiplier / enemyMaxHp / bossFinalHp`。`SimInit.hpTuning?` 可切换配置。
- `sim.buildEntities`：普通怪首波用 `enemyHpMultiplier(ch,index,1)`（=初始血量倍率 × 房间倍率）×精英；Boss 用 `bossFinalHp(type)` 覆盖（含 baseHpMul，不叠房间/波次倍率）。`spawnReinforcements` 改用 `enemyHpMultiplier(ch,index,wave)`（**修复此前 `1+(wave-1)*0.15` 漏章节倍率**）；`instantiateEnemy` 共用同一 hpMul/eliteMul。攻击力（contactDamage/bulletDamage）未改。

## 4. 测试与实测

新增 `tests/day3-growth.test.ts`（14 例）+ `tests/day3-hp.test.ts`（8 例）；更新 `tests/waves.test.ts` / `tests/large-room.test.ts`（新 HP 值）、`tests/run.test.ts`（不赠枪 + 碎片；解锁后四平台）、`tests/day2-balance.test.ts`（历史 A 冻结口径；首房文案差异只比条数）、`tests/fixtures.ts`（makeSim 支持成长参数/hpTuning）。

- `npm run typecheck` → 0 error
- `npx vitest run`（15:51，×2.5 后）→ **26 文件 221/221 通过**（含 day3-hp 新断言；改前 220）
- `node scripts/e2e-growth.mjs` → **PASS**：首站只有星火、3 碎片；解锁旋星、注入 100 测试碎片后扩槽 4 次 + 升级 3 级共扣 30、免费切换、满级旋星 10 槽 / 250 电 / 15 电/秒；试射场 [10,250,15]；返回提交一致，零页面错误。
- 实测（他人记录）：种子 42/1/777/20261221 `route-growth` 清完 22/31/34/40 房，`route-blast` 27/25/42/28；`campaign-bot.ts` 已用 `expandWeaponSlot/upgradeWeapon` 与 `weaponLevel/weaponSlotTier`。

## 5. 主要边界（有单测）

- 碎片不足/未拥有/满级/满槽：失败原子（`frozen(run)` 前后完全一致）。
- 每把枪独立：扩 spark 不改 spin 的槽位数组；切换平台按各自成长槽数缩容退包；背包不足整次取消、槽位/背包不变；芯片守恒。
- 容量校验读成长：dawn Lv3 满匣 20 让 18 发构筑可提交（Lv0 12 拒绝）；旋星扩满 10 槽提交合法（旧静态 6 槽会拒）。
- 升级/扩槽不白回满资源：void 30→上限 115 仍 30；dawn 5→上限 14 仍 5。
- 跨章保留 growth；`createRun` 重置。
