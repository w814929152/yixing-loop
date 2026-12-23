# 遗星回路 · Day 1 实测记录（v1.8 固定供能 · 2026-12-21）

- 机器：Windows / Node v22.19.0；Chrome 159（Playwright-core 真实输入，无头 1280×720，舞台 960×540）；Edge 可用于 smoke（`YXH_BROWSER=msedge.exe`）
- 计划口径：《遗星回路-三天网页Demo开发计划.md》v1.7 §2/3/6-8（16:10）之上的 **v1.8 调整**（17:16 铆星 contracts/chips 落盘 + 指示）：修饰持续覆盖右侧全部适配攻击（含跨触发、独立段）；四平台固定供能；`Graph.castCost` 按有效攻击段一次结算；`Graph.skipped` 部分跳过；`powerForPlatform / attackCost / modifierMultiplier` 由铆星导出；取消独立供能选择/掉落，商店按平台合成；提前提供 spin/dawn。

## 1. 验证总表（v1.8，17:25–17:27 重建后）

| 命令 | 结果 | 说明 |
| --- | --- | --- |
| `npx tsc --noEmit` | **0 error** | src + tests |
| `npx vitest run` | **98/98 通过**，10 文件 | sim/chips/weapons/consistency/curios/titan/mechanisms/world/world-mechanisms/run；v1.8 规则 + 激光段修饰适配 + 超满容量预检/提交拦截 |
| `node src/world/v18-verify.mjs` | **12/12 PASS**，控制台 0 错 | 哈基米 v1.8 浏览器验证：三重在首位持续覆盖脉冲+散射（3 pulse + 9 组散射 = 12 spawn、2 条 mod 线、成本 24 电）、三重触发后仅修饰散射、检查器复用 attackCost/modifierMultiplier、部分跳过 vs 完全无效、四平台固定供能/槽位/成本、spin6→spark4 缩容退包/撤销、背包满取消、商店每平台一项、破晓 14/12 超容量禁提交+卸激光恢复、借用超容量不误阻提交 |
| `node scripts/e2e-flow.mjs` | **45/45 PASS**，错误 0 | 真实点击整链路：spark4槽脉冲清首房 → 奖励 → 试射（triple 持续覆盖 3+45 弹、独立电池 100→2.13、实战资源不变）→ 第2间 spin 掉落 → 第3间 dawn 掉落 → 草稿换 dawn 试射（弹匣 12、castCost 6 发、reload）→ 取消/提交 → 平台切换 → spin 6槽装满 → spark 缩容退 2 枚回背包（守恒）→ 商店按平台合成（spark/dawn/spin/void）→ spin6 仅第6槽 pulse 直换 spark4 被拒（前4槽无机、banner 提示、配置/背包不变）→ 移到第1槽成功 → 合成 dawn×固定 magazine（12/12）→ 商店直试 dawn → Boss 破盾/击败 → 重开/死亡 |
| `node scripts/e2e-loop-parity.mjs` | **25/25 PASS**，0 错 | 实际入口对照（见 §2） |
| `node scripts/e2e-mech.mjs` | **7/7 PASS**，0 错 | 控制节点关激光/站线无伤、能源罐 420ms 引信、重力装置吸敌 616→502 |
| `node scripts/smoke.mjs` | **8/8 PASS** | 静态站 + `file://` 断网离线版（外部请求 0）；Day 1 已测 Chrome 和 Edge，可用 `YXH_BROWSER` 复跑 |
| `node scripts/perf-check.mjs 8` | 通过 | spin 6槽 `[triple,pulse,hit,blade,expire,loop]` 8s：均 75 FPS、帧耗时均 13.33ms、p95 13.5ms、活跃弹体均 51.4/峰值 130、停火时 104；停火 2.6s 后 active=0/projectiles=0；732 发/147 回流/0 过载/0 控制台错（短探针，非长测） |
| `npx vite-node scripts/bot-run.ts 42` | **12 间通关 75.4s** | 星火×固定电池 [三重→脉冲弹→命中→散射弹]；46 杀、HP 44/100、过载 0、游戏内时间 75.4s（含 Boss 28.2s） |
| `npx vite-node scripts/boss-test.ts` | 对照完成 | 见 §5（仅自动输入机器人，不代表真人平衡） |
| `node scripts/build-offline.mjs` | 通过 | `dist/遗星回路-离线版.html` **211.0 KB（216,101 B）**，外部引用 0（17:34 重建，含超满容量拦截/试射 canFire 修正） |

## 2. 试射 vs 实战（v1.8 固定供能）实际入口对照 25/25

真实 `dist` 静态站 `?seed=42&allchips=1`：真实 `Game.startRoom(0)`（实战，高血量木桩+玩家无敌，只测回流资源）vs 真实 UI Tab→`#yxh-asm-trial`→`onTrial→startTrial` 试射；同一构筑 `[脉冲弹,命中,回流]`，各单击一次（mouse down 90ms）后自然回流到断供。

| 平台 × 固定供能（满初始资源） | 实战入口 | 试射入口 | 一致性与停止原因 |
| --- | --- | --- | --- |
| spark × battery（100/100，主射 4 电，回流 2n） | 9 轮 / 10 弹 / 1 cast / 1 root；断供后 600ms 无新弹；停后回充 | 9 轮 / 10 弹 / 1 cast / 1 root；同样停止；独立回充（42→51.6 等） | 完全一致；第 10 轮需 20 电不足 → `spend` false → dry |
| dawn × magazine（12/12，主射 ceil(4/4)=1 发，回流 n 发） | 4 轮 / 5 弹 / 1 cast；余 1/12 发；`reloading=false`；断供后无新弹 | 4 轮 / 5 弹 / 1 cast；余 1/12 发；`reloading=false` | 完全一致；1+2+3+4=10 发后第 5 轮需 5 > 余 1 → dry（不部分扣、不误触换弹） |
| void × heat（100/100，主射 4 热，回流 3n） | 7 轮 / 8 弹 / 1 cast；断供后无新弹；停后冷却、`overheated=false` | 7 轮 / 8 弹 / 1 cast；同样 | 完全一致；3+6+…+21=84 后第 8 轮需 24 > 余 → dry |

- 退出试射（Tab→Esc）后实战 `loops/shots` 不变，实战电量只按自身时间回充（如 heat 43→47.2），没有被试射扣费。
- 单测 `tests/consistency.test.ts` 同样对比三供能宽房 170 帧的 `spawnLog`/`damageLog` 逐步一致。
- `tests/weapons.test.ts` v1.8 覆盖：固定供能映射（sim 忽略外部 powerId）、平台射速 130/165/200/250ms、`Graph.castCost`（4/8/12/9；24→dawn 6 发；focus 1.1 向上取整）、battery 回充（spark16 vs spin8）、magazine 12 发/1400ms/不足自动换弹/未满超容量不反复装填、heat 强冷阈值 `max(40,castCost)`/R+45/超容量不进入过热、试射独立扣费不无限供能。

## 3. 修饰持续覆盖 & 成本（v1.8）

- `三重 → 脉冲弹 → 命中 → 散射弹`（4 槽 spark）：links = mod(0→1)、mod(0→3)、trigger(1→2)、payload(2→3)；pulse 节点与 scatter 子段节点 mods 均为 `[triple]`；runtime 首帧 3 个 pulse shot（index0/1/2 count3），每次命中触发 scatter 3 组（count3）；战斗层 spawnLog：pulse 3 + scatter 45（3 路×3 组×5 弹）= 48 发；castCost 24 电一次扣除（pulse 4×2 + scatter 8×2）。
- `脉冲弹 → 命中 → 三重 → 散射弹`：pulse 无 mods/allocation 1 组，scatter 3 组×5=15；castCost 4+16=20。
- `脉冲弹 → 命中 → 散射弹 → 命中 → 贯穿激光`：depth 0/1/2；打空不触发后两段；激光瞬发无弹体贯穿（每目标 34、线外 0）；castCost 24。
- 部分跳过：`追踪` 对脉冲有效、对激光 `graph.skipped` 记录 `{slot,target,message:'本段缺少飞行弹丸'}` 且不进 errors（v18-verify 通过）；完全无效才进 errors 并灰显。
- `Graph.skipped` 已并入 HUD `inactiveSlots`（errors + skipped 去重），UI 以「跳槽」提示部分跳过。
- 哈基米 v1.8 UI（17:23 落盘）接入：`Game.refreshHud` 已传 `castCost: sim.castCost()`（可选字段，缺省自动映射到电池刻度线）与 `resource.shotCost`，并通过 `inactiveSlots` 传 errors+skipped；编辑器/检查器/平台属性卡/商店去重使用其 v1.8 实现，重建后 `v18-verify` 12/12、`e2e-flow` 45/45。

## 4. 平台/掉落/商店/空攻击保护（v1.8）

- 平台：spark 4槽 battery 130ms cap100 regen16；dawn 5槽 magazine 165ms mag12 reload1400；void 5槽 heat 200ms cap100 regen12；spin 6槽 battery 250ms cap160 regen8。
- 初始 `run.slots=[pulse,null,null,null]`，`run.forge={gunId:'spark',ownedGuns:['spark']}`（无 powerId/ownedPowers）。
- 固定掉落：r0 hit+scatter+triple；r1 spin + track/blade/expire/loop/refire；r2 dawn + laser/widen/focus；r3 split/blast；r4 void + amp/kill。**无任何供能掉落/奖励**；奖励池只含 16 芯片。
- 商店 `forgeCombos(run)` 仅按已拥有平台生成（每平台一项，id=平台 id；board=其固定供能 id 仅展示）；合成按钮/已装备「试射」按钮、平台缩容/扩槽在 e2e 45/45 + v18-verify 12/12 中实测。
- 空攻击保护：`previewPlatformSlots(run, gun, power=powerForPlatform(gun))` 只读预检截断/补空后的 `roots`；维修站 `handleForge` 在 owned 预检后、resize/forge 前调用，拒绝时不动 forge/slots/bag/fragments/sim。e2e：spin6 仅第 6 槽 pulse → 点 spark4 被拒，banner「换平台后前 4 槽内没有有效攻击芯片：请先把攻击芯片移到前 4 槽内」，配置/背包逐项不变；移到第 1 槽后成功。
- 编辑器 `validateCommitLoadout` 先 `stripBorrowedFromSnapshot` 再校验目标平台槽数+有效攻击根，用 cleaned 快照才 `commitAssembly`；借用剥离后无主攻/槽数不符均拒绝且不写入（`tests/run.test.ts`）。
- 超容量：dawn 单枪 `castCost>12`（合成构筑 17 发）→ 不开火、不进入换弹循环、不扣弹；主动 R 换一次后仍不开火也不会自动反复装填。sim 提示含「超过弹匣容量…无法开火」；UI（v18-verify）对破晓 14/12 禁提交并给出精简/取消提示。
- 试射/实战共用规则、固定供能按平台；独立资源槽从满（spark100 / dawn12 / spin160 / void100）开始。

## 5. 幽瞳 Boss 构筑对照（`scripts/boss-test.ts`，seed 42；自动输入仅参考）

| 构筑（v1.8 固定供能） | 结果 | 用时 | 结束 HP | Boss HP |
| --- | --- | ---: | ---: | ---: |
| spark [脉冲弹] 4槽 电池（裸配） | 失败 | 76.2s | 0 | 476 |
| spark 三重→脉冲弹→命中→散射弹 4槽 电池 | 失败 | 76.2s | 0 | 419 |
| spark 脉冲弹→命中→三重→散射弹 4槽 电池 | 失败 | 76.2s | 0 | 419 |
| dawn 三重→脉冲弹→命中→散射弹 4/5槽 弹匣 | **胜利** | 33.7s | 44 | 0 |
| dawn 脉冲弹→命中→散射弹→命中→贯穿激光 5槽 弹匣 | **胜利** | 52.6s | 19 | 0 |
| void 贯穿激光 1/5槽 散热 | **胜利** | 8.9s | 75 | 0 |
| void 脉冲弹→命中→散射弹→命中→贯穿激光 5槽 散热 | **胜利** | 4.3s | 100 | 0 |
| spin 追踪→脉冲弹→命中→旋转飞刃→消散→回流 6槽 电池 | 失败 | 76.2s | 0 | 520 |
| spin 三重→脉冲弹→命中→散射弹 4/6槽 电池 | 失败 | 76.2s | 0 | 520 |
| spin 追踪+三重+爆裂→脉冲弹→命中→散射弹 6槽 +两奇物 | 失败 | 47.9s | 0 | 520 |
| spark 脉冲弹→命中→回流 3/4槽 电池 | 失败 | 76.2s | 0 | 454 |

- 说明：`boss-test` 的简化机器人不带真实玩家走位/LOS 逻辑；v1.8 spark 4 槽与电池成本使其在 Boss 房续航吃紧、spin 的慢充/慢射在简化 AI 下打不出伤害（Boss 520 未掉血、节点已清，属机器人命中/构筑问题与数值候选，非阻塞）。`bot-run` 的整章机器人（带轨道走位）用 spark 4槽同一构筑仍能通关（75.4s，HP44）。数值为第一轮候选，待真人/试玩校准；本轮未调平衡以免越界。

## 6. 与 v1.7 的接口/文件变化（大肥鱼范围）

- `content/chips.ts`：删除旧 `cost: 0` 字段（显示/检查器由 `attackCost/modifierMultiplier` 提供）；`starterSlots(slotCount=4)`；`SLOT_COUNT=6`（最大平台槽数）。
- `content/weapons.ts`：平台字段改为 `intervalMs/slotCount/capacity/regen/magSize/reloadMs/recoil`（移除 batteryCost/heatPerShot/behavior/charge）；`ForgeState={gunId,ownedGuns}`；`availableCombos` 每平台一项含固定 `powerId/powerDef`；`forgeWeapon(state,gun)` 仅平台。
- `engine/sim.ts`：`powerId = powerForPlatform(weapon.id)`（忽略 init.powerId，删除 setPower）；`castCost() = graph.castCost`；固定供能资源结算与不足/超容量边界（自动换弹一次、强冷阈值 `min(maxEnergy,max(40,castCost))`、超容量不开火不反复装填/不过热）；`setWeapon` 切到新平台固定供能并回满；`spend(round)` 保留 round×loopCostMul 与换弹/过热/不足终止；`originType` 仍直接读 `shot.originType`。
- `engine/run.ts`：固定掉落改 spin@r1、dawn@r2、void@r4、无供能；`forgeRun(run,gun)`；`previewPlatformSlots`/`validateCommitLoadout` 默认用 `powerForPlatform(gun)`。
- `engine/game.ts`：移除 ownedPowers/setPower/power 选择；商店按平台合成（id=平台 id）；assemblyMeta 只下发当前固定供能（只读）；handleForge/handleCommit/startTrial 全部按平台推导固定供能；HUD `inactiveSlots` 合并 errors+skipped。
- 测试/脚本：`tests/{run,weapons,chips,consistency}.test.ts` 按 v1.8 迁移（92/92）；`scripts/{e2e-flow,e2e-loop-parity,boss-test,bot-run,perf-check}.mjs/ts` 重写/更新；`scripts/smoke.mjs` 支持 `YXH_BROWSER`。

## 7. 未验证 / 已知缺口

- 五分钟测试已补齐，详见第 10 节。
- 真人首玩待验证。自动输入与真人计时分开记录。
- Edge 已补测，详见第 10 节。Day 1 构建未含第二、三章完整流程。
- 数值（平台成本/容量/回流倍率/新掉落顺序）为首轮候选；boss-test 中 spark/spin 的简化机器人败因已在 §5 说明，未做平衡微调。

## 8. v1.8 补充联调：激光段修饰适配（17:30）

- `sim.resolveBeam`：不再只取 `shot.angle`，按执行器 `shot.index/count` 计算扇形偏移 `tripleStep = 0.08×(focus?0.6:1)` → 三重在激光上展开三束（−0.08 / 0 / +0.08 rad；聚束时 ±0.048 rad）；偏移后的 `ang` 用于光束起止点、FX `angle`、命中检测、触发子段角度。
- `content/chips.ts`：`widen` 增加 `requires:['projectile']`（并更新描述）。对激光单独装「扩散+激光」→ `errors=[slot0]`「本段缺少飞行弹丸」，`castCost=12`（不按 ×1.2 收费）；`扩散+脉冲弹+命中+激光` → errors=[]、脉冲 root mods 含 widen、激光子段 mods 为空、`graph.skipped=[{slot:0,target:3,message:'本段缺少飞行弹丸'}]`、`castCost=ceil(4×1.2+12)=17`（扩散只对脉冲计费一次）。扩散对散射/旋转飞刃仍有效。
- `blast`/`amp` 在激光上确认生效：`[blast,laser]` castCost 18（12×1.5），命中处爆炸 radius 46 / damage 17（34×50%，`source='blast'`）并伤害附近敌人；`[amp,blast,laser]` castCost 23（12×1.5×1.25=22.5 → ceil），爆炸 radius 69 / damage 25.5；激光本体（34）与爆炸分别结算。
- 短测（`tests/weapons.test.ts` 新增 3 例，全套 95/95）：三重激光三束角度与三条光束、三靶各被对应束命中 34 伤害；扩散跳过不收费；激光爆裂/增幅参数与结算。重建后 vitest 95/95、e2e-flow 45/45、v18-verify 12/12、e2e-mech 7/7、smoke 8/8；离线版 210.4 KB（215,499 B），外部引用 0。

## 9. v1.8 关键联调：超满容量拦截 / 试射 HUD canFire / 连线无序比较（17:34）

- `run.platformCapacityInfo(gun)`：spark/spin → `{limit:capacity(100/160), unit:'电量', label:'电池容量'}`；dawn → `{limit:magSize(12), unit:'发', label:'满匣'}`；void → `{limit:capacity(100), unit:'热量', label:'散热容量'}`。
- `validateCommitLoadout`（先 `stripBorrowedFromSnapshot` 剥离借用再编译）与 `previewPlatformSlots`（换平台只读预检）在 `roots=0` 检查之后新增 `graph.castCost > limit` 拦截，错误文案含「本枪需 X 单位，<满匣/电池容量/散热容量>上限 Y 单位：超过满容量无法开火，请精简芯片或调整顺序（原配置与背包未改动）」；两入口均只读，拒绝时不动 run/forge/slots/bag。
  - 实测：破晓 5 槽 `三重+激光+激光+脉冲` castCost = 14 发 > 满匣 12 → 提交校验与换平台预检都返回 `ok:false`，错误含「14 发」「12 发」「满匣」「原配置」，run（spin 持有→预检 dawn）槽位/背包/forge 原样；卸一枚激光后 `三重+激光+脉冲` = 8 发 ≤ 12 → 两入口均通过。
  - 借用剥离：`__borrowed_triple__+激光+激光+脉冲` 原始预览 14/12，但提交校验剥离借用后为 `(12+12+4)/4 = 7 发` ≤ 12 → 通过（cleaned 槽0 为空）；真实三重保留则 14/12 被拒。
  - 单测（`tests/run.test.ts` 新增 3 例，全套 98/98）覆盖平台上限/单位、14>12 双入口拒绝且只读、卸激光 8 通过、借用剥离 7 通过 vs 真实 14 拒绝。
- `game.ts` HUD 去掉 `sim.practice` 强制：`RenderPlayer.batteryReady = sim.player.energy >= sim.castCost()`；`resource.canFire = 非换弹/非过热 && energy >= castCost`（试射、实战同一口径，资源不足/换弹/过热时 HUD 如实显示不可开火）。
- `tests/chips.test.ts` 样例1/样例2 的 `graph.links` 改为无序比较（按 `from:to:kind` 排序），不再依赖编译器输出顺序（样例1 实际 0→1 mod、0→3 mod、1→2 trigger、2→3 payload）。
- 重建后（17:34）：tsc 0；vitest 98/98；e2e-flow 45/45；v18-verify 12/12；e2e-loop-parity 25/25；smoke 8/8；离线版 211.0 KB（216,101 B），外部引用 0。未重跑长测。

## 10. 补测记录

- **持续负载**。v1.8 17:22 独立构建，Windows、i7-13700KF、无头 Chrome、1280×720，舞台 960×540。运行 `node src/core/chips/stress.mjs 300`。旋星六槽依次装入三重、脉冲弹、命中、飞刃、消散、回流。测试注入高能量、玩家无敌和高耐久目标。每分钟累计主射 225、451、676、901、1126 次，回流 1914、3939、5964、7989、10014 次。保持射击期间 43488 发，22503 帧，平均 75 FPS，rAF 间隔均值 13.33 ms、p95 13.5 ms、最大 13.8 ms。活跃弹体平均 48.8、峰值 150、停火时 47。停火后余链生成 162 发，2.6 秒和 10 秒活跃均为 0，10 秒存活弹体为 0。过载 0，控制台错误 0。该样本不用于估算正常供能下的战斗时长。
- **Edge**。17:34 版，Edge 160.0.4443.27，设置 `YXH_BROWSER` 为 msedge.exe 的完整路径。静态站和断网单文件 smoke 8/8，离线外部请求 0。e2e-flow 45/45，页面错误 0。流程测试包含调试清怪和跳房，不能用于通关计时。
- **地图抽查**。种子 1、42、20261221、314159、65535、777、13、0、119、256。按 12/14/16 房枚举三章，检查出生点与四向可走格连通。420 个房间、810 个出口、80 个泰坦节点或部件均可达，12 种模板，未发现相邻同模板。只验证网格可达性。
- **首章自动键鼠输入**。种子 20261221，临时适配首章脚本，Chrome 12 房通关，三重 → 脉冲弹 → 命中 → 散射弹，最终破晓，46 击杀、100 HP、0 过载。战斗 42.4 秒、编辑试射 9.8 秒、奖励及走门 30 秒，合计 82.2 秒。页面错误 0，断言 14/15。首次暴露已有自有三重时试射返回丢失借用标志的问题，不把该轮记录为全通过。截图在 `shots/v18-ch1/`。
 - **后续修复复测**。三章接通后，编辑器保留试射前的原始草稿。运行 node src/core/chips/editor-check.mjs，已持有三重时再借用同名芯片，试射返回逐项对比槽位与背包，借用标记保留。提交后借用槽清空、自有三重保留一枚，局部跳过的追踪未在 HUD 灰显。首章原始计时数据保持不变。
