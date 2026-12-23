# 遗星回路 · Day 2 实测记录（三章主线 12 + 14 + 16 · v1.8）

> 说明：README 与《实测记录-Day1.md》自本轮起由铆星/龙娘接管更新；本文件独立记录大肥鱼本轮 Day2 改动与实测。时间：2026-12-21 18:43–18:52；环境同 Day1（Windows / Node v22.19.0 / Chrome 159 无头 1280×720，舞台 960×540）。

## 1. 本轮实现（大肥鱼边界内：engine / ai / content / core 除 chips / tests / scripts / 打包）

### 1.1 `inactiveSlots` 只含完全无效
- `Game.refreshHud`：`inactiveSlots = graph.errors.map(e=>e.slot)` 去重；**不再把 `graph.skipped` 的 slot 混入**。部分跳过（如 `widen+pulse+hit+laser` 中 widen 对激光跳过但仍作用于脉冲）只由 UI 读取 `graph.skipped` 标「跳槽」，不会整段灰掉；完全无效才进 errors/灰显。

### 1.2 三章主线 12 → 14 → 16 与计时/重开
- `run.ts` 新增 `advanceChapter(run)`：`chapter 1→2→3`、`roomCount = 12/14/16`、`roomIndex=0`、清奖励/刷新状态、不清 `fixedApplied`/构筑/生命。
- `Game.onRoomCleared`：首领房清场后 `advanceChapter(run)` 为 true → 提示新章节并 `startRoom(0)`；第三章泰坦击败后才 `onVictory()`。
- 计时：`syncRunFromSim` 每房累计 `elapsedMs`（`run.elapsedMs`），结算 `timeSec = elapsedMs/1000`；`startNewRun` 重置为 0；`recordRoom` 内存 + localStorage `yixing:last-run-log`。
- 战后奖励沿用星门：chip 门→三选一（只芯片）；fragment +2；relic 奇物；shop；`advanceToNextRoom(door.nextIndex)`。
- 死亡/重开：`onPlayerDeath` 记录计时并显示失败结算；重开 `startNewRun` 新局第 1 章 12 间、计时/统计清零。

### 1.3 第二章泰坦 · 锻炉巨像（断臂关招）
- `ai/titan.ts` 新增 `updateForge(e, ctx)`；`EnemyAiCtx` 新增可选 `partAlive?(id)`，`sim.makeAiCtx` 用存活 targets 实现。
- 招式轮换由存活机械臂决定：
  - `forge_arm_l` 存活 → 「扇形烈焰」（5 发 / 二阶段 7 发，橙色 `#fb923c`）；
  - `forge_arm_r` 存活 → 「环形熔弹」（12 发 / 二阶段 18 发，`#f97316`）；
  - 核心「熔核落点轰炸」始终保留（3/4 个 900ms 后落点预警，半径 46，伤害 14/17）。
  - 逐臂击毁后对应招式从轮换移除；双臂皆毁只剩核心轰炸（不再浪费回合放空招）。
- `sim.applyDamageToTarget` 对 tag `boss_part` 的部件归零时发 `bossPartBroken` FX（targetId=部件 id）；`Game.handleFx` 显示横幅（“锻炉巨像左臂已击毁 · 扇形烈焰已关闭”等）+ 爆炸/震动音效。
- 锻炉无节点护盾（`shieldActive=false`）；`shieldTargets()` 返回 `[]`。

### 1.4 第三章泰坦 · 裂冠核心（分裂核心护盾 + 轨道轰炸）
- `ai/titan.ts` 新增 `updateCorona(e, ctx)`：日冕扇形（5/7）→ 日珥环爆（14/20）→ 轨道轰炸预警（4/5 个 900ms 落点、半径 46、伤害 15/18）→ 裂冠螺旋（3×3=9 发）；HP≤50% 二阶段数量/射速提升。
- `sim.shieldTargets()` 按泰坦类型给出对策目标：幽瞳=`kind==='node'` 供能节点；`boss_corona`=`corona_core_*` 分裂核心；`boss_forge`=无。
- `recalcShield/steerMissile/Game.autoAimAngle` 统一改用 `shieldTargets()`：裂冠核心在两个分裂核心都存活/剩一个时 `shieldActive=true`，Boss 免疫（`applyDamageToEnemy` 返回 false、damageLog blocked）；击毁两个核心 → `shieldBreak` FX/横幅「裂冠护盾已破」，Boss 可受伤。
- 第三章世界层既有 `bombard` hazard（周期预警 + `onHazardDamage` 12 点范围伤害）由 `Game.stepHazards → stepWorld` 驱动；本轮补测试确认先预警、每周期只结算一次。
- `Game` 新增 `bossHint(sim)` 动态提示/目标文本：锻炉按存活机械臂提示关闭了哪招；裂冠提示「击破分裂核心，解除裂冠护盾 / 裂冠护盾已破 · 躲避轨道轰炸并击败裂冠核心」；幽瞳保持原提示。

## 2. 验证结果（18:48–18:52）

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| `npx tsc --noEmit` | **0 error** | src + tests |
| `npx vitest run` | **106/106 通过，11 文件** | 原 10 文件 98 例 + 新 `tests/day2.test.ts` 8 例 |
| `node scripts/e2e-campaign.mjs` | **13/13 PASS**，0 控制台错 | 真实 dist 静态站 `?seed=42`：完整 12+14+16 三章主线（见 §3） |
| `node scripts/e2e-flow.mjs` | **45/45 PASS**，0 错 | 终章首领段改为第 3 章裂冠核心（两核心护盾→破盾→通关）；其余同前 |
| `node scripts/e2e-loop-parity.mjs` | **25/25 PASS** | battery spark 9 轮 / magazine dawn 4 轮 / heat void 7 轮，trial=battle |
| `node scripts/e2e-mech.mjs` | **7/7 PASS** | 箱庭机关（Ch1 激光/油桶/重力装置） |
| `node scripts/smoke.mjs` | **8/8 PASS** | 静态站 + `file://` 断网离线版（本轮 Chrome） |
| `node src/world/v18-verify.mjs` | **12/12 PASS** | 哈基米 v1.8 UI/平台/编辑/超容量验证 |
| `npx vite-node scripts/bot-run.ts 42` | Ch1 12 间通关 **75.4s** | 星火×电池 `[三重→脉冲弹→命中→散射弹]`，46 杀，HP 44，过载 0（仅第一章） |
| `node scripts/build-offline.mjs` | 通过 | `dist/遗星回路-离线版.html` **216.0 KB（221,156 B）**，外部引用 0（18:48 构建） |

### 2.1 `tests/day2.test.ts`（8 例，全部通过）
1. 章节配置 12/14/16；每章末间 `isBossRoom` 且泰坦分别为 `warden / boss_forge / boss_corona`；三章全部房间可生成、非首领房有出口、无 Boss 混入普通房。
2. `advanceChapter`：1→2→3 房间数 12→14→16、`roomIndex` 归零、第三章后再调用 false；跨章固定掉落不重复、已合成平台保留。
3. 锻炉巨像（真实 ch2 首领房 `createRoom(42,2,13)`）：双机械臂 `forge_arm_l/r` tag `boss_part` hp 260；招式为左臂扇形 5 橙弹 → 右臂环爆 12 弹 → 核心 3 个 900ms 预警；击毁左臂（`bossPartBroken` FX）后轮换只余 12 发环形弹/核心轰炸；双臂皆毁只剩核心轰炸；最终可击杀。
4. 锻炉二阶段（HP≤50%）：断左臂后首招环形熔弹 18 发、冷却 1400ms。
5. 裂冠核心（真实 ch3 首领房 `createRoom(42,3,15)`）：两核心 hp 220 维持护盾；打 Boss 免疫；破一个仍免疫；破两个 → `shieldBreak` FX、可受伤 80；`shieldTargets` 清空。
6. 裂冠 AI：5 金弹 → 14 弹环爆 → 4 个 900ms 预警 → 9 发螺旋；二阶段 7/20/5/… 更密。
7. 轨道轰炸（`createRoom(42,3,3)` broken_arc 的 bombard）：1200ms 预警窗口发出 warning；一个完整周期只触发一次 `onHazardDamage`（12 点、radius=44、位置=落点），结算发生在预警之后。
8. 对策目标区分：幽瞳 `shieldTargets` 为 4 个供能节点（kind node）、锻炉无护盾/无护盾目标。

## 3. 三章主线真实入口（`scripts/e2e-campaign.mjs` 13/13）

真实 `dist` 静态站 `?seed=42`（普通流程，不注入全芯片）：开始→逐房调试清场（不计通关/操作时长）→通过真实 `Game.enterDoor` 走 chip/fragment/relic/shop 门并真实收取奖励→Boss 房按机制拆部件再击杀→章节自动推进→最终通关→重开→死亡→再重开。

- 三章房间统计：`chapters = {1:{roomsDone:12, roomCount:12}, 2:{roomsDone:14, roomCount:14}, 3:{roomsDone:16, roomCount:16}}`，共 **42 间**；`roomsCleared=42`、`debugLog` 42 条记录、`mode=victory`、`finished/won=true`、`chapter=3`。
- 星门/奖励统计：`doors = {chip:29, boss:3, relic:5, shop:1, fragment:1}`；chip 门奖励全部成功入包（`chipRewards=29`，只出芯片、无供能奖励）；relic 5 次、fragment 1 次、shop 1 次均正常推进；最终背包 44 格（未溢出）。
- 章节切换节点：
  - Ch1 幽瞳：4 供能节点全毁 → 盾破；击败 → `mode=playing, chapter=2, roomCount=14, roomIndex=0, roomsCleared=12, elapsedMs≈1333ms`（保留构筑/生命/累计统计）。
  - Ch2 锻炉巨像：`forge_arm_l/r` 存在并击毁（断臂关招前置）；击败 → `chapter=3, roomCount=16, roomIndex=0, roomsCleared=26, elapsedMs≈2950ms`。
  - Ch3 裂冠核心：Boss HP 952（章节倍率），初始 `shield=true`；直接打 Boss 返回 blocked false；击破 `corona_core_0/1` 后 `shield=false`；击败 → `mode=victory, roomsCleared=42, elapsedMs≈5583ms, #yxh-restart-btn 可见`，结算界面文案包含通关/用时/构筑信息。
- 重开/死亡：通关后点重开 → `mode=playing, chapter=1, roomCount=12, roomIndex=0, roomsCleared=0, elapsedMs=0, 背包 0`；第一章被击杀 → `mode=dead, finished=true, won=false, endVisible=true, elapsedMs≈483ms`；再点重开 → 新局第一章、计时/统计清零。
- 计时：`run.elapsedMs` 每房累加（本轮调试清场每房约 100–200ms，合计 5.58s 仅证明累计/清零/结算链路；**不是真人/正常战斗时长**）；`recordRoom` 42 条；localStorage 读写不抛错。
- 控制台 0 错。

## 4. 未验证 / 已知缺口（Day2）
- 本章节三章流程用**调试击杀**加速，未做 42 间真实战斗的完整通关计时；`bot-run` 仅跑第一章（75.4s/HP44），第二、三章的真实战斗/数值/难度与三章总时长仍待真人或完整自动试玩验证。
- 锻炉/裂冠 AI 与部件机制已通过真实房间单测 + 战役脚本拆部件/击杀验证；尚未由真人正常视角完整打穿两场 Boss（招式节奏/难度/可读性待试玩）；世界层 ch2/ch3 既有模板未改动（按约定由哈基米维护）。
- 三章性能、Edge 复跑、v1.8 5 分钟压测、可选项（事件房/存档/局外养成/独立素材批次）本轮未做。
- 真实 `boss_corona` 的 `corona` 房间 bombard hazard 与 Boss 预警轰炸叠加频率、ch3 岩浆地形通路仅通过 createRoom/stepWorld 单测验证，待实玩校准。

## 5. 联调补充：试射草稿归属 `context.draft`（18:52–18:55，v1.8 首房已给三重后的借用修复）

- 问题：首房固定掉落已有真实「三重」，玩家再借第二枚三重试射；旧 `startTrial → reconstructDraft` 按芯片数量/槽序猜哪一枚是借用，借用排在真实三重之前时会把原物误认成借用，返回编辑器后借用标志消失/错位。
- 修复（`src/engine/game.ts`）：
  - `startTrial(trialSlots, context?: {weaponId?, powerId?, draft?: AssemblySnapshot})` —— UI `onTrial` 第二参可带 `draft`（UI 草稿快照，保留 `__borrowed_*` 标记与未提交改动）。
  - `this.trialDraft = context?.draft ? cloneDraftSnapshot(context.draft, wid, pid) : {...assemblySnapshot(run), weaponId: wid, powerId: pid}`：**优先 deep-clone context.draft**；商店直试等无草稿调用回退当前已装备快照 run + 本次平台/固定供能。
  - 删除 `reconstructDraft`（不再按数量猜归属）；实际试射模拟仍用 UI 标准化后的 `trialSlots`（借用 id 已换回真实 id、独立运行、不写 run/草稿）。`exitTrialToAssembly` 用 `trialDraft` 重开编辑器。
  - 注：哈基米 UI 的 `onTrial` 传 `context.draft` 改动尚未落盘；本轮在真实 Game 入口以显式 context.draft 验证契约，UI 落盘后同一路径即生效（无需再改 Game）。
- 新短测 `scripts/e2e-borrow-draft.mjs`（真实 dist 静态站 + Game.startTrial/exitTrialToAssembly + 真实编辑器渲染）**6/6 PASS，0 错**：
  1. 草稿槽 `[__borrowed_triple__, triple, pulse, scatter]`、袋 `[__borrowed_triple__]` → `trialDraft` 原样保留（借用在前、真实三重在后不被误认），且为深拷贝（随后篡改外部 draft 不影响 trialDraft）。
  2. 试射模拟用标准化 `trialSlots=[triple,triple,pulse,scatter]`（errors 0、两个独立有效根），run 槽 `[triple,pulse,null,null]` 未变。
  3. 真实 UI 按 Tab 退出试射 → 编辑器槽 0 为 `borrow` 样式「借用·修饰 三重」、槽 1 为真实「修饰 三重」。
  4. 返回后借用按钮仍为「归还试射芯片」。
  5. 无草稿回退（`startTrial(run.slots)` 模拟商店直试）：`trialDraft` = assemblySnapshot(run) + spark/battery，无借用标记，试射独立正常。
  6. 商店直试返回编辑器：显示真实构筑（无借用芯片，按钮为「借用『三重』试射」）。
- 回归：tsc 0；vitest 11 文件 106/106；e2e-flow 45/45；e2e-loop-parity 25/25（修正一处自然回充导致的对战能量严格相等 flaky，改为允许自身回充不低于基线）；其他 e2e-campaign/e2e-mech/smoke/v18-verify 未受此改动影响（Game 仅 startTrial 草稿来源改动）。
- 重建离线版：**215.5 KB（220,693 B）**，外部引用 0（18:52 构建；较 221,156 B 减少因删除 reconstructDraft）。

## 6. 铆星复测 · 跨章奖励与正常镜头
- 首章随机序列不变，后两章用章节派生种子，首次抽取与 Q 刷新共用同一路径。修复同号房必然重复，仍允许随机重复。未调整固定掉落或能耗。
- Vitest threads 107/107，构建与离线内联通过。Chrome 设置 YXH_CAPTURE=1 后执行 node scripts/e2e-campaign.mjs，种子 42，13/13。改用实际点卡消除调试选奖残留遮罩，仍用调试清怪，不作计时。
- shots/day2 下 ch2、ch3 各前三房与泰坦预警，1280×720。二章桥面、双传送带、中央掩体差异明显。三章第 1、3 房轮廓重复。锻炉三圈、裂冠四圈可见，裂冠弱点与场景方块造型相似。满屏弹幕下可读性及真人躲避待测。
- Chrome 离线执行 node scripts/e2e-shot-gallery.mjs，直接注入试射槽，鼠标开火，验证电量下降与编译费用。星火脉冲弹 4、散射弹 8、贯穿激光 12、旋转飞刃 9、三重激光 24。三重激光截图三束分明，中路近靶显示 34，电量 76。未覆盖手动装配。

## 7. 铆星 · Day 2 芯片独立回归（联合验收前）

- 复现连续激光消散回流第 4 轮延迟一帧。修正时间比较的浮点误差，60 Hz 下连续 100 轮各等待三步，扣费和根事件上限不变。
- 触发与回流之间插入修饰会断开回路。现在触发、回流都明确标无效，后续独立攻击仍能拿到它左边的修饰。三重说明与跨段覆盖对齐。
- 1999 枚活动弹体时发射三重散射，第一枚填满上限。修复同一根重复报告过载，已有弹体后续命中也不会重启该根回流。
- 激光的发射日志与光束特效移至同步命中结算前，避免子段记录抢在母束之前。
- tests/day2-chip-links.test.ts 覆盖 16 种芯片与空位的 83,521 种四槽排列，只检查图中槽位归属与报错互斥。另用虚空五槽、固定耐久靶，64 种三段命中链 × 命中/打空 × 试射/战斗，共 256 个场景，核对发射总数、首发来源及根 ID。再次开火按自身槽位取修饰，回流不污染首段。
- npm run typecheck、npm test -- --pool=threads --maxWorkers=2 --minWorkers=1（128/128）、node --experimental-strip-types src/core/chips/smoke.mjs、node_modules/.bin/vite-node.cmd src/core/chips/platform-check.mjs 通过。四平台两种换序在试射与实战分别产生 48/16 枚弹，破晓耗 6/5 发，其他平台耗 24/20。以上为自动化检查。

## 8. Day 2 联合验收 · 2026-12-22 多波版

本次构建保留多波、拾取吸附、A 组正式数值及 62 张内联美术。原 Day 2 奖励与供能对照及 G 组测试使用单波基线。首房固定给三重、命中与散射的规则仍在，调整随机池权重无法延后这组搭配。暂未把 G 组或回能削减写入正式配置。

### 芯片与画面

- 同名修饰按各自效果叠加，三重叠乘。扩散增加弹数和角度，聚束缩角加伤，追踪提高转速，裂变每枚增加两个不递归的碎片。多枚爆裂把面积与伤害合在一次爆炸里，增幅按未增幅值逐枚增加 50% 半径和伤害。保留逐枚费用及对不适配攻击跳过的规则。
- 在离线试射场用同一把星火和脉冲弹注入双扩散、双三重，第一步分别扣 6、16 电，实际发射 3、9 枚。截图时已自动回电。见 [双扩散](shots/day2/double-widen.png)、[双三重](shots/day2/double-triple.png)。
- 1280×720 截图复核，[锻炉](shots/day2/ch2-warning.png)双臂有独立血条和连杆，三处轰炸区可辨；[裂冠](shots/day2/ch3-warning.png)两枚分裂核心有青色标记和连接线，四处轰炸区有虚线与准星。上方核心靠近本体时仍有遮挡风险。第三章种子 42 的第 1、3 房重复桥面与机关布置，未改抽图规则。精英标记仅有绘制支持，实战没有可核实的精英字段。
- 维修站使用游戏当前槽位、背包余量和禁用原因，移除 HUD 快照和界面自记购买状态。满血、已购、满包分开显示，换小平台退槽空间不足时禁止点击。首次机关脚本漏掉增援，站在已关闭的激光线上仍受敌人伤害。改为等待各波结算并清掉敌弹后 7/7 通过，未改激光判伤。
- 复核结算时发现第三章仍显示首章击败目标、破盾提示写死幽瞳。最终版清场隐藏目标，存活时读取实际泰坦名，破盾后提示直接攻击泰坦。

### 回归口径

- 类型检查通过，17 文件 140 项单测通过。Chrome 流程 45/45、机关 7/7、试射与实战回流 25/25、借用草稿 6/6、界面和机关复核 11/11。编辑器切换四平台、试射、提交流程通过。离线 HTML 内联外部引用检查为 0。
- 战役脚本逐波调试清怪，点击真实奖励卡，拆除泰坦部件并检查转章、结算和重开。只作流程验证。首章正常键鼠多波实测见[多波记录](docs/多波恢复-2026-12-21.md)。多波三章普通输入通关、真人首次体验与动态辨识仍待测。
- 最终版 Chrome 与 Edge 各 8/8 冒烟、14/14 多波战役通过。Chrome 六槽持续压测在最后两处泰坦提示词修正前启动，战斗代码相同。注入高能量和耐久靶，300 秒平均 75 FPS、P95 帧间隔 13.5 ms，回流 10,011 次，峰值活动弹体 150，过载和控制台错误均为 0。停火后连锁收尾追加 162 发，2.6 秒检查时活动弹体归零。详见 [压测日志](shots/d2-stress.log)。
