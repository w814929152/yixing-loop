# Day 3 · 维修站与 10 槽联调接口约定

> 状态：UI 侧与文档先落盘，全部新增字段均为可选（向下兼容现有 `src/engine/game.ts`）。  
> 需求依据：[Day3-维修站与战斗成长.md](Day3-维修站与战斗成长.md) 与 Codex 派工 `m-a3f8a2fd2f65` / `m-fb8bb72d1875`。

## 1. 职责与单一数值来源

- **禁止在 `src/ui` 复制数值与公式**：解锁价格、扩槽价格、升级价格、满级/满槽上限、每级射速/容量/恢复/换弹属性与下一级预览，全部由内容层/引擎层（大肥鱼）计算后随 `ShopState` 与 `AssemblyMeta` 下发。
- `src/ui` 只负责展示当前状态、`当前 → 下一级` 对照、价格/余额、禁用原因，以及在点击时派发对应回调。
- 固定供能规则不变：由 `src/contracts.ts` 的 `powerForPlatform(weaponId)` 唯一决定（星火/旋星 `battery`、破晓 `magazine`、虚空 `heat`）。

## 2. 维修站数据结构（`src/ui/index.ts` 导出）

### 2.1 `ShopActionOption`

用于描述单张平台卡上的 **解锁 / 扩槽 / 升级** 动作：

```ts
export interface ShopActionOption {
  /** 本次操作所需碎片价格；满级/满槽可省略 */
  cost?: number
  /** 是否已达到上限（已满槽 / 已满级） */
  maxed?: boolean
  /** 显式禁用原因（优先于 UI 的余额不足提示）；为空且未满且余额够时可点击 */
  disabledReason?: string
  /** 属性变化预览文案，例如「4槽 → 5槽」或「间隔 130→120ms · 回充 16→18/s」 */
  previewText?: string
  /** 可选进度文案，例如「已扩 1/4」或「Lv.1/3」 */
  progressText?: string
  /** 可选按钮主文案（缺省时 UI 自动拼装，如「解锁 · 3碎片」「扩槽 +1 · 2碎片」「升级 · 2碎片」） */
  label?: string
}
```

### 2.2 `ForgeOption`（在原有字段上增量扩展）

```ts
export interface ForgeOption {
  id: string
  name: string
  emitter: string
  board: string
  desc: string
  cost: number
  canForge: boolean
  active?: boolean

  // ── Day 3 增量可选字段 ──
  /** 是否已解锁（缺省回退 canForge） */
  owned?: boolean
  /** 当前生效槽数 / 扩满上限（例如 4 / 8、5 / 9、6 / 10） */
  slotCount?: number
  maxSlots?: number
  /** 当前升级等级 / 最大等级（例如 0 / 3） */
  level?: number
  maxLevel?: number
  /** 当前等级属性文案 */
  currentStatsText?: string
  /** 下一级属性对照文案（例如「间隔 130→120ms · 回充 16→18/s」） */
  nextStatsText?: string
  /** 当前平台真实满容量与射击间隔（用于动态切换差值与超容预检） */
  maxCapacity?: number
  intervalMs?: number
  /** 切换到该平台时的显式禁用原因（优先展示） */
  switchDisabledReason?: string
  /** 三类成长操作 */
  unlock?: ShopActionOption
  expand?: ShopActionOption
  upgrade?: ShopActionOption
}
```

### 2.3 `ShopState`

```ts
export interface ShopState {
  currentSlots?: (Chip | null)[]
  bagFree?: number
  fragments: number
  items: ShopItem[]
  /** 建议下发全部 4 把平台（含未解锁项），UI 按平台去重展示 */
  recipes?: ForgeOption[]
  ownedCurios?: string[]
  title?: string
}
```

### 2.4 禁用与余额提示约定

- 当 `isOwned = r.owned ?? r.canForge` 为 `false` 时，卡片进入未解锁态并渲染解锁按钮：
  - 优先读取 `r.unlock?.disabledReason`；若未提供且 `unlockCost > state.fragments`，UI 自动展示 `余额不足（需 ${unlockCost} / 余 ${state.fragments}，差 ${unlockCost - state.fragments} 碎片）` 并禁用按钮。
- 当 `isOwned` 为 `true` 时，渲染：
  - 主按钮（`data-forge-id`）：当前装备为「试射」，未装备为「切换 · 免费」（缩容退包空间不足或 `r.switchDisabledReason` 时禁用并展示原因；截断空攻击提示保持可点以便触发横幅提醒）。
  - 扩槽按钮（若下发 `r.expand`）：`r.expand.maxed` 显示禁用「已满槽」；否则余额不足时禁用并展示需/余/差额。
  - 升级按钮（若下发 `r.upgrade`）：`r.upgrade.maxed` 显示禁用「已满级」；否则余额不足时禁用并展示需/余/差额。
- 兼容回退：未下发 `unlock` / `expand` / `upgrade` 时，UI 完整沿用原有 `openShop` 行为（`v18-verify.mjs`、`d2-verify.mjs` 不受影响）。

## 3. 回调签名（`UICallbacks` 增量扩展）

```ts
export interface UICallbacks {
  // 既有：已解锁平台切换与当前平台试射（若未提供 onUnlockWeapon，解锁点击会回退调用 onForge）
  onForge?(parts: { emitter: string; board: string; id?: string }): void

  // ── Day 3 增量可选回调 ──
  /** 碎片解锁未拥有平台，成功后由引擎扣费并重绘 openShop */
  onUnlockWeapon?(gunId: string): void
  /** 为指定已解锁平台扩槽 +1，成功后由引擎扣费、同步槽数与试射/战斗并重绘 openShop */
  onExpandSlot?(gunId: string): void
  /** 升级指定已解锁平台属性，成功后由引擎扣费、更新属性并重绘 openShop */
  onUpgradeWeapon?(gunId: string): void
}
```

## 4. 重组面板动态属性（`AssemblyWeaponOption`）

引擎在打开重组面板时，按每把平台**当前已扩槽数与当前等级**下发：

```ts
export interface AssemblyWeaponOption {
  id: string
  name: string
  attackSummary: string
  icon?: string
  color?: string
  owned?: boolean
  fireRateText?: string
  capacityText?: string
  maxCapacity?: number
  recoveryText?: string
  sustainText?: string
  levelText?: string
  slotCount?: number
  maxSlots?: number
  level?: number
  maxLevel?: number
  powerId?: PowerId
  powerName?: string
}
```

- `src/ui` 优先使用 `sustainText` / `capacityText` / `recoveryText` / `maxCapacity` / `slotCount` / `levelText`，不回退覆盖静态基础表。
- 平台槽位扩容上限目标：星火 `4→8`、破晓 `5→9`、虚空 `5→9`、旋星 `6→10`。

## 5. 10 槽执行器与联调备注

- Codex 已在 `tests/day3-chips.test.ts` 验证 10 槽旋星核心样例：
  - 构筑：`['track', 'pulse', 'hit', 'laser', 'hit', 'blade', 'triple', 'scatter', 'hit', 'loop']`
  - 编译：`errors: []`，分链主射成本 `shotCosts = [29, 20]`，回流连线 `{ from: 9, to: 7, kind: 'loop' }`。
  - UI 侧已通过 `src/world/day3-ui-verify.mjs` 验收 10 槽布局、大跨度连线、槽 9/10 点击换序与无效提示、10 槽 HUD 防重叠、10→4 缩容退包/背包不足拦截及借用试射返回。
- **引擎侧联调提醒（供大肥鱼接入时核对）**：
  - 当前 `src/content/chips.ts` 中 `SLOT_COUNT = 6`，且 `src/core/inventory.ts:49` 按 `wantCount > SLOT_COUNT` 校验；接入扩槽至 8–10 槽时需同步放开槽位校验上限至 `10`（例如 `MAX_SLOT_COUNT = 10`）。
  - 换平台缩容预检 `previewPlatformSlots` 与 `resizeSlotsForPlatform` 应读取该平台**当前已解锁槽位数**，而非静态初始 `WEAPON_BY_ID[gun].slotCount`。
  - `validateCommitLoadout` 与 `platformCapacityInfo` 应读取该平台**当前等级**的满容量上限与槽数，确保升级后破晓（`12→20`）、虚空（`100→150`）、旋星（`160→250`）的容量校验一致。

## 6. 大肥鱼引擎侧定稿对齐（`m-b21dfefaaa5a`）

大肥鱼正在按本协议落盘引擎与内容侧（UI 侧保持零硬编码数值，100% 沿用下述字段与回调）：

- **新增 `src/content/growth.ts`**：
  - `WeaponGrowth = { level: 0..3, slotTier: 0..4 }`、`GrowthMap = Record<GunId, WeaponGrowth>`。
  - `UNLOCK_COST = { spark: 0, spin: 3, dawn: 4, void: 5 }`、`SLOT_EXPAND_COSTS = [2, 3, 5, 8]`、`UPGRADE_COSTS = [2, 4, 6]`。
  - `effectiveWeapon(gun, growth) -> WeaponDef`（`slotCount = base + slotTier`，不直接增加伤害）：
    - `spark`：间隔 `130/120/110/100ms`、回能 `16/18/20/24`
    - `dawn`：弹匣 `12/14/16/20`、换弹 `1400/1300/1200/1000ms`
    - `void`：热量上限 `100/115/130/150`、散热 `12/15/18/22`
    - `spin`：电池容量 `160/180/210/250`、回能 `8/10/12/15`
  - `weaponUpgradePreview(gun, growth) -> { currentStatsText, nextStatsText }` 供 `Game` 生成文案。
- **`src/engine/run.ts`**：
  - `RunState` 新增 `growth: GrowthMap`（`createRun` 全 0）。
  - 导出 `unlockWeapon(run, gun)`、`expandWeaponSlot(run, gun)`、`upgradeWeapon(run, gun)`（均返回 `{ ok, message }`，失败原子回退）。
  - `currentWeapon(run)` 返回成长后 `WeaponDef`；`platformCapacityInfo` / `resizeSlotsForPlatform` / `previewPlatformSlots` / `validateCommitLoadout` 均使用成长后 `slotCount` 与 `capacity`。
- **正式掉落与维修站货品**：
  - `FIXED_DROPS` 取消赠枪（仅保留首房 `hit/scatter/triple`、第 3 房 `loop`、第 2 章第 3 房 `returnWall`）；`r0 / r1 / r2` 首次清房各给 1 碎片（前三房保底 3 碎片，足够首次到站解锁旋星）。
  - `ShopState.items` 仅保留 `heal`（应急修复 2 碎片）；UI 左侧分栏标题在无芯片货品时自动显示「维修补给」。
- **`src/engine/game.ts` / `sim.ts`**：
  - `Game.buildShopState().recipes` 下发全部 4 平台，完整匹配第 2 节 `ForgeOption`；`onUnlockWeapon` / `onExpandSlot` / `onUpgradeWeapon` 对应 `data-unlock-weapon` / `data-expand-slot` / `data-upgrade-weapon`。
  - `AssemblyMeta.weapons` 下发成长后动态属性；`SimInit` 支持可选 `weaponLevel` / `weaponSlotTier`，确保试射与实战一致。

