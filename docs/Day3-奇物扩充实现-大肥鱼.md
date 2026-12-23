# 遗星回路 · Day3 奇物扩充实现（大肥鱼）

2026-12-22 · 依据 [Day3-奇物扩充设计-银枝-r1](./Day3-奇物扩充设计-银枝-r1.md)（r1 试值）
范围：新增 10 件候选（P0 六件 + P1 四件），奇物池由 2 件扩到 **12 件**；不改门、掉落权重、奖励数量与持有算法。

## 1. 实装清单

| ID / 名称 | 实装要点 | 反馈 |
| --- | --- | --- |
| `accumulator` 静默蓄压器 | 连续 1.2s 无成功主射蓄压；下一次成功付费主射首个直接命中 +35%，射空也消耗；每次一份；触发子段/回流不蓄压也不消费 | 蓄压点亮 `curioReady`；开火时「蓄压」 |
| `beacon` 跃迁信标 | 冲刺结束标记视线内 96px 最近非 Boss 敌人（含精英），2s；标记内首个玩家直接命中 +30% 并消耗；4s 冷却，一次一枚 | 标记 `curioMark`；命中「信标」 |
| `polarPrism` 偏振棱镜 | 每根主射第一束直接贯穿激光，沿射线第二个不同敌人 +30%；每根一次；不复制光束、不附伤第三目标或机关 | 命中「棱镜」 |
| `returnLens` 折返镜片 | 每个根事件首次真实「撞墙折返」产生的子段，其首个直接命中 +35%；不新增折返；自然消散/命中不算 | 命中「折返」 |
| `frostWheel` 冷凝飞轮 | 每根首个符合条件的旋转飞刃直接命中使非 Boss 敌人移动 -30% 持续 0.8s；同敌 2s 内不重施、不叠层；不影响招式计时/子弹速度 | 命中「冷凝」 |
| `loopSeal` 闭环校验片 | 每个根事件第一次实际成功扣费的回流执行，其首个直接命中 +25%；该轮射空失效，后续回流不加成；断供/预算耗尽不触发 | 命中「闭环」 |
| `heatTile` 耐热陶片 | 环境机关伤害（激光栅栏、轨道轰炸、能源罐爆炸）减免 35%，最低 1；不减敌弹/接触/Boss 攻击 | 受伤「陶片」 |
| `repairBadge` 遗址维修徽章 | 每普通战斗房首次破坏有效激光控制器或非 Boss 供能节点回复 6 HP（不超上限）；每房一次；桶/敌人/试射靶/Boss 部件不计；全血不延后 | `curioHeal` +6 |
| `tempoWheel` 节拍飞轮 | 破晓实际装填 / 虚空实际排热或强制冷却恢复完成（有真实供能缺口）点亮，6s 冷却；下一次成功付费主射的射击冷却 ×0.7；换枪清除蓄势；电池回充/免费回满/试射取消不算 | 点亮 `curioReady`；开火「节拍」 |
| `phaseFilm` 偏相护膜 | 每普通战斗房首次实际受到敌人弹丸伤害减半（最低 1）并消耗；无敌/冲刺/试射/环境伤害不消费；接触/激光机关不减；Boss 房不生效 | 受伤「护膜」 |

原有 `gravity` 引力残骸、`entropy` 逆熵电池数值与规则未动。

## 2. 代码位置

- [src/content/curios.ts](../src/content/curios.ts)：12 件 `CurioDef` 与全部试值常量。
- [src/engine/curioRuntime.ts](../src/engine/curioRuntime.ts)：每房间/试射独立的 `CurioRuntime` 状态机（蓄压、信标、每根/每组消费、每房计次、冷却、护膜、维修徽章、节拍）。
- [src/engine/sim.ts](../src/engine/sim.ts)：
  - `applyDamageToEnemy / applyDamageToTarget` 新增可选 `hit?: DirectHit`，直接命中加成先相加封顶 +60% 再走原护盾/持盾减伤；爆炸/黑洞/外部事件不带 `DirectHit`，不吃加成。
  - 贯穿激光按沿射线距离给敌人排名（保持原结算顺序不变，只把名次交给奇物判定）。
  - `updatePlayer`：冲刺结束钩子、弹匣真实装填完成、虚空排热完成/强制冷却恢复、主射射击冷却倍率。
  - `hurtPlayer(amount, x, y, source)`：`enemy`（默认，接触/Boss/警告）、`bullet`（敌弹）、`hazard`（环境机关）、`barrel`（能源罐）。
  - `moveEnemy` 对 `slowMs > 0` 的非 Boss 敌人位移 ×0.7；`updateEnemies` 衰减。
  - `setWeapon` 只清除节拍飞轮蓄势，不重置其它每房计次/冷却/已消费标记。
- [src/contracts.ts](../src/contracts.ts) + [src/core/chips/index.ts](../src/core/chips/index.ts)：`Shot` 增加 `via? / firstWall? / firstLoop? / emitId?`，由 runtime 在真实触发/扣费成功发射时填写。
- [src/engine/types.ts](../src/engine/types.ts)：`PlayerDamageSource`、`EnemyState.slowMs?`。
- [src/engine/game.ts](../src/engine/game.ts)：`stepHazards` 传 `'hazard'`；新 FX `curioReady / curioMark / curioProc / curioHeal`。
- [src/assets/curioIcons.ts](../src/assets/curioIcons.ts) + [src/ui/index.ts](../src/ui/index.ts)：开发期 10 个 32×32 SVG 轮廓占位（现保留为缺图回退）；正式 10 个 32×32 AI 图标由哈基米出图并挂接 `CURIO_SPRITE_KEY` → `AI_SPRITE_URLS`（`curioAccumulator` … `curioPhaseFilm`），沿用 HUD / 重组页 / 结算页显示。
- [tests/curios-day3.test.ts](../tests/curios-day3.test.ts)：31 个用例（10 件正反例、试射隔离、冷却/计次、换枪、组合封顶、不新增发射序列）。

## 3. 边界与解释（待评审确认）

- **直接命中**：`projectile / beam / arc` 的直接伤害；`derived`（裂变碎片）、爆炸、黑洞 tick、外部伤害事件、引力场持续 tick 不带 `DirectHit`，不吃加成。加成不传给爆炸/裂变/后续子段，不额外触发事件。
- **C01 首个直接命中**：贯穿激光按沿射线距离第一个敌人；散射/飞刃等按实际结算的首个命中。蓄压的消费发生在成功付费主射时，射空不退。
- **C03 第二个不同敌人**：只数敌人（Boss 也是敌人），机关/试射靶不计、不排序；按射线投影距离而非敌人数组顺序。触发子段/回流的激光不算「直接主射」。
- **C05「普通敌人」**：按非 Boss 敌人处理（含精英）；Boss/机关/泰坦目标不减速。仅缩放位移，不改变 AI 计时/子弹速度；与冰晶弹等同类减速由后续接入方统一取高不叠乘。
- **C07 环境机关**：当前代码没有「地形熔岩伤害」这一伤害源；实装覆盖现有机关伤害源：激光栅栏、轨道轰炸（`bombard` hazard）、能源罐爆炸。若后续新增熔岩伤害，请走 `hurtPlayer(..., 'hazard')` 即可被陶片减免。
- **C09「排热/冷却恢复完成」**：破晓的实际装填完成（换弹/自动换弹）、虚空主动排热（`ventingMs` 结束）与过热强制冷却恢复（`overheated` 解除）触发；普通自然冷却回满不单独触发。三者都要求有真实供能缺口；换枪免费回满不算。换枪清除已点亮的蓄势，但不重置 6 秒冷却。
- **C10**：只对 `source='bullet'` 的敌人弹丸生效；Boss 房由房间标记或存活 Boss 判定，整房不生效；无敌人弹丸伤害（无敌/冲刺/试射）时不消费。
- **时钟与状态**：全部用 `CombatSim.timeMs` / `update(dtMs)`；不读墙钟。新房间/新试射即新 `CombatSim` → 新 `CurioRuntime`，每房计次与冷却清零；`run.curios` 跨房/跨章保留。
- **门/池**：`CURIOS` 变 12 件后 `pickCurio` 自动从未拥有池取；集齐后仍 +1 碎片，未改权重。
- 并发说明：同工作区另一会话的芯片扩充新增 arc/field 等；本实现的 `DirectHit.via` 已扩为 `projectile|beam|arc|field`。按双方确认的语义：arc 的每次实际命中算直接命中；引力场（field）的持续 tick 不算直接命中，芯片侧不传 `DirectHit`。

## 4. 验证

2026-12-22 16:50 首轮（与同工作区芯片扩充 12 枚新芯片合并后）；**17:14 最终状态见本节末尾「收尾再验收」**：

- `npm run verify`（typecheck → vitest → offline → smoke → e2e）全绿：
  - `tsc --noEmit` 0 error
  - `vitest run`：**28 文件 287/287 通过**，其中 `tests/curios-day3.test.ts` **31/31**（10 件奇物正反例、试射/实战隔离、冷却与计次、换枪清除蓄势、多奇物相加封顶 +60%、有/无奇物发射序列一致）
  - `npm run offline`：`dist/遗星回路-离线版.html` **1103.7 KB**，外部引用 0
  - `npm run smoke`：**8/8**（Chrome 静态站 + 离线版断网）
  - `npm run e2e`：**45/45**
- 额外真实离线浏览器检查（1280×720，`file://` 离线单页）：注入 12 件持有奇物后 HUD 与重组页各显示 12 个图标，全部为 AI PNG 且 `naturalWidth > 0`（28–32px 宽），重组页悬停「静默蓄压器」正确显示名称/短句/限制说明，控制台错误 0。
- 合并期间同工作区另一会话在做芯片扩充：`DirectHit.via` 联合类型扩为 `projectile|beam|arc|field`；arc 每次实际命中按直接命中接入奇物判定，引力场持续 tick 不传 `DirectHit`（不算直接命中）；冰晶弹减速与冷凝飞轮 `slowMs` 取高不叠乘。奇物文件未被对方改动。
- 正式美术：开发收尾后已通过 Agent HUD 向哈基米派单并完成——10 件 32×32 透明底 AI 像素图标（Colab `sintpixel` LoRA，暗色底/22px HUD 验收），挂接 `CURIO_SPRITE_KEY`（`curioAccumulator`/`curioBeacon`/`curioPolarPrism`/`curioReturnLens`/`curioFrostWheel`/`curioLoopSeal`/`curioHeatTile`/`curioRepairBadge`/`curioTempoWheel`/`curioPhaseFilm`）。`src/assets/aiSprites.ts` 112 → **122 张**（原始字节 590.7 KB），原图与元数据在 `art-source/ai-generated/icons/curio_*.png`，联系表 `art-source/processed/sheet_curios_10.png`，美术资源清单/README 已同步；`npm run offline` 已重建（**1131.3 KB**），`npm run smoke` 8/8；大肥鱼终检 `tsc --noEmit` 0 error、`vitest` 28 文件 287/287、离线浏览器 12/12 AI PNG 图标加载且 0 控制台错误。`curioIcons.ts` 的 SVG 保留为缺图回退。

### 收尾再验收（17:14，最终）

- `tests/curios-day3.test.ts` 追加 5 项：护膜＋耐热按伤害类型分工、逆熵＋闭环扣费/轮数不变、蓄压＋信标＋折返＋闭环同击 1.25 加成封顶 0.60（非乘积）、节拍换枪不重置 6 秒冷却、12 件池多组种子/房号 12 次领取无重复且集齐后池空。该文件 **36/36**；全量 **28 文件 292/292**。
- 新增离线浏览器验收脚本 `scripts/day3-curios-verify.mjs`（`node scripts/day3-curios-verify.mjs`，**14/14**）：
  - 实际 `pickCurio` 连续 12 次得到 12 个不同 id、第 13 次 null；已集齐进奇物门 `+1` 碎片且不重复发奇物；已有 11 件时门补最后一件、碎片不变。
  - 1280×720 / 960×540：HUD 12 个奇物 AI PNG 全加载且不越界；重组页 12 个奇物显示、确认提交/开始试射/取消在视口内可见；结算页 12 个奇物 + 重新出击按钮可见；无横向滚动、控制台 0 错误。
- **540p 布局问题与修复**：12 件奇物加 29 枚芯片后，960×540 重组页内容 572px > 可视 491px，「确认提交」原在 y=545–578（视口外）。在 [src/ui/styles.ts](../src/ui/styles.ts) 将 `.yxh-assembly-foot` 改为吸底（`position: sticky; bottom: -10px` + 渐隐背景、留白），修复后按钮在 y=472–505 可见，滚动到底（最大 81px）时 12 枚奇物全部位于页脚上方；1280×720 无需滚动。仅 CSS 改动，未动奇物数值/逻辑。
- 最终 `npm run verify`（在哈基米补完 12 枚芯片图标/贴图后）全绿：typecheck 0 error、vitest 292/292、offline **1196.5 KB**（外部引用 0）、smoke 8/8、e2e 45/45；`node scripts/day3-curios-verify.mjs` 14/14。

### C01 跨主射归属修复（17:22，银枝独立验收复现项）

问题（[Day3-独立工程验收-银枝-2026-12-22.md](./Day3-独立工程验收-银枝-2026-12-22.md) 未通过项 C01）：
- A：蓄压后按住连开两枪，第一枪仍在飞时第二枪把全局 `accumulatorPending` 覆盖为 false → 伤害 [11, 11]，应为 [14.85, 11]。
- B：先射一把飞刃（未蓄压）、停火 1.2s 蓄压、再向上射空一把，旧飞刃命中却吃到新枪的蓄压（16.2 而非 12）。

根因：`curioRuntime.ts` 的 `accumulatorPending` 是每房全局布尔，`onPrimaryShot()` 每次覆盖，`bonusForDirectHit` 只检查 `originType==='muzzle'`，不校验 `rootId`。

修复（不改变已约定的同步顺序）：
- `curioRuntime.ts`：`accumulatorPending: boolean` → `accumulatorRoots: Map<rootId, 资格到期的模拟时刻>`。`onPrimaryShot(rootId)` 在蓄压时把资格绑到根 ID；`bonusForDirectHit` 要求 `shot.originType==='muzzle' && accumulatorRoots.has(shot.rootId)`，消费时只删本根。后续主射不再覆盖前一根资格，旧根也无资格。
- `src/core/chips/index.ts`：runtime 新增 `peekNextRootId()`（下一次 cast 将建立的根 ID）；`sim.fireShot` 在 `runtime.cast` 前用预取 rootId 调 `onPrimaryShot(rootId)`，cast 返回不一致时 `rebindAccumulatorRoot` 兜底（正常恒等）。这样同步激光/电弧在 cast 内命中也能先绑定本根资格。
- 生命周期：资格随根回收，未命中的根条目在 5 秒 TTL（`ACCUMULATOR_ELIGIBILITY_TTL_MS = 5000`，远大于飞刃等主射弹体最长寿命，只作漏网清理）后 `update()` 删除；新房间/新试射是新 `CurioRuntime`，不跨房残留。
- 回归用例（`tests/curios-day3.test.ts` 新增 6 项，文件 **42/42**）：连续两枪 [14.85, 11]；旧飞刃不窃取新根资格（12，新枪射空后下一枪仍 12）；同根三重脉冲只首个直接命中 +35%；同一根贯穿激光只沿射线首个敌人 +35%；切房（新 CombatSim）不继承资格；射空后 5 秒资格条目清理。
- 修复后复验（17:25）：`tsc --noEmit` 0 error；vitest **28 文件 304/304**（含奇物 42/42）；`npm run offline` 重建 **1196.9 KB**、外链 0；`smoke` 8/8；`e2e` 45/45；`node scripts/day3-curios-verify.mjs` 14/14。C01 两项独立复现已转正。
