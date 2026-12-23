import { AI_SPRITE_URLS, CHIP_SPRITE_KEY, CURIO_SPRITE_KEY, POWER_SPRITE_KEY, WEAPON_SPRITE_KEY } from '../assets/aiSprites'
import { CURIO_ICON_URLS } from '../assets/curioIcons'
import { PLAYER_AVATAR_DATA_URL } from '../assets/playerSprite'
import { audio } from '../audio'
import { powerForPlatform } from '../contracts'
import type { AssemblySnapshot, Behavior, Chip, Graph, PowerId, Slots } from '../contracts'
import { attackCost, compileLoadout, modifierMultiplier } from '../core/chips'
import { BAG_CAPACITY } from '../core/inventory'
import { CHIP_DEFS } from '../content/chips'
import { CURIO_BY_ID, CURIOS } from '../content/curios'
import { POWER_BY_ID, WEAPON_BY_ID } from '../content/weapons'
import { UI_CSS } from './styles'

export type PowerSupplyKind = PowerId

export interface RewardOption {
  id: string
  category: string
  name: string
  desc: string
  color?: string
  icon?: string
}

export interface RewardMeta {
  title?: string
  rerollCost?: number
  canReroll?: boolean
}

export interface ShopItem {
  id: string
  name: string
  desc: string
  cost: number
  disabledReason?: string
  sold?: boolean
  kind?: string
}

export interface ShopActionOption {
  cost?: number
  maxed?: boolean
  disabledReason?: string
  previewText?: string
  progressText?: string
  label?: string
}

export interface ForgeOption {
  id: string
  name: string
  emitter: string
  board: string
  desc: string
  cost: number
  canForge: boolean
  active?: boolean
  owned?: boolean
  slotCount?: number
  maxSlots?: number
  level?: number
  maxLevel?: number
  currentStatsText?: string
  nextStatsText?: string
  maxCapacity?: number
  intervalMs?: number
  switchDisabledReason?: string
  unlock?: ShopActionOption
  expand?: ShopActionOption
  upgrade?: ShopActionOption
}

export interface ShopState {
  currentSlots?: (Chip | null)[]
  bagFree?: number
  fragments: number
  items: ShopItem[]
  recipes?: ForgeOption[]
  ownedCurios?: string[]
  title?: string
}

export interface EventOption {
  id: string
  label: string
  desc: string
  tone?: 'primary' | 'warn' | 'danger'
}

export interface EventData {
  title: string
  desc: string
  options: EventOption[]
}

export interface BossHudState {
  name: string
  hp: number
  maxHp: number
  shielded?: boolean
}

export interface WeaponResourceHud {
  kind: PowerId
  label?: string
  value: number
  max: number
  shotCost?: number
  reloading?: boolean
  reloadProgress?: number
  venting?: boolean
  overheated?: boolean
  canFire?: boolean
  actionHint?: string
}

export interface HudState {
  hp: number
  maxHp: number
  energy: number
  maxEnergy: number
  fragments: number
  chapter: number
  roomIndex: number
  roomTitle: string
  weaponName: string
  weaponId?: string
  powerId?: PowerId
  castCost?: number
  resource?: WeaponResourceHud
  slots: Slots
  inactiveSlots?: number[]
  boss?: BossHudState | null
  muted?: boolean
  autoAim?: boolean
  paused?: boolean
  isTrial?: boolean
  overloadCount?: number
  activeProjectiles?: number
  objectiveText?: string
  curios?: string[]
}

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

export interface AssemblyPowerOption {
  id: PowerId
  name: string
  rhythmSummary: string
  icon?: string
  color?: string
  owned?: boolean
}

export interface AssemblyMeta {
  weaponId?: string
  powerId?: PowerId
  weaponName?: string
  weaponAttackSummary?: string
  powerName?: string
  weapons?: AssemblyWeaponOption[]
  powers?: AssemblyPowerOption[]
  compile?: (slots: Slots, weaponId: string, powerId: PowerId) => Graph
  bagCapacity?: number
  allowEmptyCommit?: boolean
  trialBorrowChips?: Chip[]
  isTrial?: boolean
  canBorrowTriple?: boolean
  hint?: string
  curios?: string[]
}

export interface StartMeta {
  title?: string
  subtitle?: string
  hint?: string
}

export interface EndSummary {
  victory: boolean
  timeSec?: number
  chapter?: number
  roomIndex?: number
  seed?: number
  overloadCount?: number
  weaponName?: string
  curios?: string[]
  notes?: string
}

export interface CodexData {
  chips: string[]
  curios: string[]
}

export interface UICallbacks {
  onCommit?(snapshot: AssemblySnapshot): void
  onCancel?(): void
  onTrial?(slots: Slots, context?: { weaponId?: string; powerId?: PowerId; draft?: AssemblySnapshot }): void
  onCloseTrial?(): void
  onRewardPick?(id: string): void
  onRewardReroll?(): void
  onForge?(parts: { emitter: string; board: string; id?: string }): void
  onUnlockWeapon?(gunId: string): void
  onExpandSlot?(gunId: string): void
  onUpgradeWeapon?(gunId: string): void
  onShopBuy?(id: string): void
  onEventPick?(id: string): void
  onStart?(): void
  onOpenCodex?(): void
  onCloseCodex?(): void
  onRestart?(): void
  onPauseChange?(paused: boolean): void
  onToggleMute?(): void
  onToggleAutoAim?(): void
}

export interface UIHandle {
  destroy(): void
}

const KIND_LABEL: Record<Chip['kind'], string> = {
  emit: '发射',
  mod: '修饰',
  trigger: '触发',
  loop: '回流'
}

const BEHAVIOR_LABEL: Record<Behavior, string> = {
  projectile: '飞行弹丸',
  beam: '光束',
  explosion: '爆炸',
  disc: '能量盘',
  arc: '电弧',
  field: '引力场',
  persistent: '持续存在',
  direct: '直接命中'
}

const DEFAULT_WEAPON_INFO: Record<string, { name: string; attackSummary: string; icon: string; fireRateText: string; capacityText: string; recoveryText: string; slotCount: number }> = {
  spark: { name: '星火平台', attackSummary: '高速充能 · 4槽', icon: '⚡', fireRateText: '130ms', capacityText: '100', recoveryText: '快回充', slotCount: 4 },
  dawn: { name: '破晓平台', attackSummary: '弹匣平台 · 5槽', icon: '✺', fireRateText: '165ms', capacityText: '12发', recoveryText: 'R换弹', slotCount: 5 },
  spin: { name: '旋星平台', attackSummary: '大容慢充 · 6槽', icon: '✦', fireRateText: '250ms', capacityText: '160', recoveryText: '慢回充', slotCount: 6 },
  void: { name: '虚空平台', attackSummary: '散热平台 · 5槽', icon: '━', fireRateText: '200ms', capacityText: '100%', recoveryText: 'R排热', slotCount: 5 }
}

function platformCapacity(weaponId: string): number {
  const optCap = assemblyMeta.weapons?.find(w => w.id === weaponId)?.maxCapacity
  if (optCap !== undefined && optCap > 0) return optCap
  const w = WEAPON_BY_ID[weaponId]
  if (w) {
    return powerForPlatform(weaponId) === 'magazine' ? Math.max(1, w.magSize) : Math.max(1, w.capacity)
  }
  const parsed = parseInt(DEFAULT_WEAPON_INFO[weaponId]?.capacityText ?? '100', 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 100
}

const POWER_COST_UNIT: Record<PowerId, string> = {
  battery: '电量',
  magazine: '发',
  heat: '热量'
}

const FALLBACK_CHIP_DESC: Record<string, string> = {
  pulse: '直线高速脉冲弹（飞行弹丸）。可被追踪、穿透、三重等修饰，也可作为触发子段。',
  scatter: '扇形多弹散射（飞行弹丸）。放在触发后可从命中位置向目标方向展开散射。',
  laser: '瞬时贯穿激光（光束）。没有飞行弹丸，追踪对其无效（灰显或跳过）。',
  blade: '缓慢旋转飞刃（飞行弹丸 + 能量盘）。持续接触命中，可接消散触发回流。',
  triple: '持续覆盖右侧全部适配攻击（含跨触发、独立段）。放在首位则每路命中后仍受三重影响。',
  refire: '再次执行：触发后沿用上一段攻击芯片定义再次发射（不强制切换平台）。'
}

let guideCollapsed = false
let breakdownExpanded = false

const DEFAULT_POWER_INFO: Record<PowerId, { name: string; rhythmSummary: string; icon: string }> = {
  battery: { name: '充能电池', rhythmSummary: '耗电开火，停火自动回充，无需按 R', icon: '🔋' },
  magazine: { name: '弹匣', rhythmSummary: '主射扣弹，R 提前换弹或打空自动换弹', icon: '▣' },
  heat: { name: '散热核心', rhythmSummary: '射击升温，R 主动排热，过热强制冷却', icon: '♨' }
}

function rawChipId(c: Chip): string {
  return c.id.replace(/^__borrowed_(.+)__$/, '$1')
}

function chipKindLabel(c: Chip): string {
  if (isBorrowed(c)) return `借用·${KIND_LABEL[c.kind]}`
  if (c.kind === 'emit' && c.id === 'refire') return '再次开火'
  return KIND_LABEL[c.kind]
}

const LINK_COLORS: Record<string, string> = {
  mod: '#4bf2ff',
  trigger: '#ffd166',
  payload: '#ff64d6',
  loop: '#ff9f43'
}

const BORROWED_CHIP_ID = '__borrowed_triple__'

let rootEl: HTMLElement | null = null
let hudEl: HTMLElement | null = null
let pauseLayerEl: HTMLElement | null = null
let modalLayerEl: HTMLElement | null = null
let bannerEl: HTMLElement | null = null
let bannerTimer: number | null = null
let callbacks: UICallbacks = {}

let currentModal: 'none' | 'assembly' | 'reward' | 'shop' | 'event' | 'start' | 'end' | 'codex' = 'none'
let lastPaused = false
let pauseReason: 'manual' | 'blur' = 'manual'
let lastHudState: HudState | null = null
let lastPauseRenderKey = ''
let styleInjected = false

// Assembly editing state (always works on a detached copy)
let draftWeaponId = 'spark'
let draftPowerId: PowerId = 'battery'
let draftSlots: Slots = []
let draftBag: Chip[] = []
let undoStack: AssemblySnapshot[] = []
let selectedRef: { where: 'slot' | 'bag'; index: number } | null = null
let hoverSlot: number | null = null
type SlotChainInfo = { chainIdx: number; isRoot: boolean; rootSlot: number; rootName: string }
let lastCompiledErrBySlot = new Map<number, string>()
let lastCompiledSkipsBySlot = new Map<number, { target: number; message: string }[]>()
let lastCompiledChainBySlot = new Map<number, SlotChainInfo>()
let lastCompiledShotCosts: number[] = []
let lastCompiledRootCount = 0
let lastCompiledCostUnit = '电量'
let trialActive = false
let borrowedChipActive = false
let assemblyMeta: AssemblyMeta = {}
let lastRewardOptions: RewardOption[] = []
let lastRewardMeta: RewardMeta = {}
let lastOnRewardRerollAllowed = true
let keyBound = false

function cloneChip(c: Chip | null): Chip | null {
  return c
    ? {
        ...c,
        appliesTo: c.appliesTo ? [...c.appliesTo] : undefined,
        requires: c.requires ? [...c.requires] : undefined,
        provides: c.provides ? [...c.provides] : undefined
      }
    : null
}

function cloneSnapshot(s: AssemblySnapshot): AssemblySnapshot {
  return {
    weaponId: s.weaponId,
    powerId: s.powerId,
    slots: s.slots.map(cloneChip),
    bag: s.bag.map(c => cloneChip(c)!)
  }
}

function isBorrowed(c: Chip | null | undefined): boolean {
  return Boolean(c && c.id.startsWith('__borrowed_'))
}

function stripBorrowedFrom(slots: Slots, bag: Chip[]): { slots: Slots; bag: Chip[] } {
  return {
    slots: slots.map(c => (isBorrowed(c) ? null : c)),
    bag: bag.filter(c => !isBorrowed(c))
  }
}

function shortChipLabel(c: Chip): string {
  return c.name.slice(0, 2)
}

function injectStyles(): void {
  if (styleInjected || typeof document === 'undefined') return
  const style = document.createElement('style')
  style.id = 'yxh-ui-styles'
  style.textContent = UI_CSS
  document.head.appendChild(style)
  styleInjected = true
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function renderCurioBadges(ids?: string[], showName = false): string {
  if (!ids?.length) return ''
  const badges = ids.map(id => {
    const def = CURIO_BY_ID[id]
    const key = CURIO_SPRITE_KEY[id]
    const imgUrl = key ? AI_SPRITE_URLS[key] : (CURIO_ICON_URLS[id] ?? '')
    const title = def ? `${def.name} · ${def.tagline}：${def.desc}` : id
    const border = def?.color ? ` style="border-color:${escapeHtml(def.color)};"` : ''
    const iconHtml = imgUrl ? `<img src="${imgUrl}" alt="${escapeHtml(def?.name ?? id)}" />` : ''
    const nameHtml = showName ? `<span>${escapeHtml(def?.name ?? id)}</span>` : ''
    return `<span class="yxh-curio-badge${showName ? '' : ' compact'}"${border} title="${escapeHtml(title)}">${iconHtml}${nameHtml}</span>`
  }).join('')
  return `<div class="yxh-curio-row">${badges}</div>`
}

function syncPauseOverlay(): void {
  if (!pauseLayerEl) return
  const visible = lastPaused && currentModal === 'none'
  if (!visible) {
    pauseLayerEl.classList.add('yxh-hidden')
    lastPauseRenderKey = ''
    return
  }
  const s = lastHudState
  const stageCode = s ? `${String(s.chapter).padStart(2, '0')}-${s.roomIndex + 1}` : ''
  const renderKey = [
    pauseReason,
    stageCode,
    s?.roomTitle ?? '',
    s?.weaponName ?? '',
    s?.isTrial ? '1' : '0'
  ].join('|')
  if (renderKey === lastPauseRenderKey) {
    pauseLayerEl.classList.remove('yxh-hidden')
    return
  }
  lastPauseRenderKey = renderKey
  const isBlur = pauseReason === 'blur'
  const isTrial = Boolean(s?.isTrial)
  const subText = isBlur
    ? '窗口失去焦点，已自动暂停'
    : isTrial
      ? '试射模式已暂停'
      : '战斗已暂停'
  const stageText = s
    ? `${stageCode} ${s.roomTitle}${s.weaponName ? ` · ${s.weaponName}` : ''}`
    : ''
  const hintText = isTrial
    ? '按 P 或点击继续 · Esc 返回编辑'
    : '按 P / Esc 或点击继续恢复'
  pauseLayerEl.innerHTML = `
    <div class="yxh-pause-card" role="dialog" aria-label="游戏已暂停">
      <div class="yxh-pause-badge">${isBlur ? 'AUTO PAUSE' : 'PAUSED'}</div>
      <h2 class="yxh-pause-title">已暂停</h2>
      <p class="yxh-pause-sub${isBlur ? ' blur' : ''}">${subText}</p>
      ${stageText ? `<div class="yxh-pause-stage">${escapeHtml(stageText)}</div>` : ''}
      <div class="yxh-pause-actions">
        <button id="yxh-btn-resume" class="yxh-btn yxh-btn-primary" type="button">▶ 继续游戏</button>
      </div>
      <div class="yxh-pause-hints">${hintText}</div>
    </div>
  `
  pauseLayerEl.querySelector('#yxh-btn-resume')?.addEventListener('click', () => {
    audio.unlock()
    audio.playUiClick()
    pauseReason = 'manual'
    callbacks.onPauseChange?.(false)
  })
  pauseLayerEl.classList.remove('yxh-hidden')
}

function clearModal(notifyResume = true): void {
  const wasOpen = currentModal !== 'none'
  currentModal = 'none'
  if (modalLayerEl) {
    modalLayerEl.innerHTML = ''
    modalLayerEl.classList.add('yxh-hidden')
  }
  selectedRef = null
  hoverSlot = null
  if (wasOpen && notifyResume) {
    pauseReason = 'manual'
    callbacks.onPauseChange?.(false)
  }
  syncPauseOverlay()
}

function setModalContent(kind: typeof currentModal, html: string, pause = true): void {
  if (!modalLayerEl) return
  currentModal = kind
  modalLayerEl.innerHTML = html
  modalLayerEl.classList.remove('yxh-hidden')
  syncPauseOverlay()
  if (pause) callbacks.onPauseChange?.(true)
  syncPauseOverlay()
}

function handleKeyDown(e: KeyboardEvent): void {
  if (currentModal === 'reward') {
    if (e.key === '1' || e.key === '2' || e.key === '3') {
      const idx = Number(e.key) - 1
      const opt = lastRewardOptions[idx]
      if (opt) {
        e.preventDefault()
        audio.playUiClick()
        clearModal(true)
        callbacks.onRewardPick?.(opt.id)
      }
    } else if ((e.key === 'q' || e.key === 'Q') && lastOnRewardRerollAllowed && (lastRewardMeta.canReroll ?? true)) {
      e.preventDefault()
      audio.playUiSwap()
      callbacks.onRewardReroll?.()
    }
  } else if (currentModal === 'assembly') {
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault()
      handleAssemblyCancel()
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      undoAssembly()
    }
  }
}

function handleBlur(): void {
  if (currentModal === 'none') {
    pauseReason = 'blur'
    lastPaused = true
    callbacks.onPauseChange?.(true)
    syncPauseOverlay()
  }
}

export function bindUI(next: UICallbacks): void {
  callbacks = { ...callbacks, ...next }
}

export function initUI(host: HTMLElement, nextCallbacks?: UICallbacks): UIHandle {
  injectStyles()
  if (nextCallbacks) bindUI(nextCallbacks)

  if (rootEl && rootEl.parentElement) rootEl.parentElement.removeChild(rootEl)

  rootEl = document.createElement('div')
  rootEl.className = 'yxh-root'
  rootEl.innerHTML = `
    <div id="yxh-hud"></div>
    <div id="yxh-banner" class="yxh-banner yxh-hidden"></div>
    <div id="yxh-pause" class="yxh-pause-mask yxh-hidden"></div>
    <div id="yxh-modal" class="yxh-modal-mask yxh-hidden"></div>
  `
  host.appendChild(rootEl)
  hudEl = rootEl.querySelector('#yxh-hud')
  bannerEl = rootEl.querySelector('#yxh-banner')
  pauseLayerEl = rootEl.querySelector('#yxh-pause')
  modalLayerEl = rootEl.querySelector('#yxh-modal')

  // First gesture unlocks Web Audio
  const onFirstInput = () => {
    audio.unlock()
  }
  window.addEventListener('pointerdown', onFirstInput, { once: true })
  window.addEventListener('keydown', onFirstInput, { once: true })

  if (!keyBound) {
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('blur', handleBlur)
    keyBound = true
  }

  return {
    destroy() {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('blur', handleBlur)
      keyBound = false
      if (rootEl?.parentElement) rootEl.parentElement.removeChild(rootEl)
      rootEl = null
      hudEl = null
      bannerEl = null
      pauseLayerEl = null
      modalLayerEl = null
      currentModal = 'none'
      lastPaused = false
      pauseReason = 'manual'
      lastHudState = null
      lastPauseRenderKey = ''
    }
  }
}

export function isModalOpen(): boolean {
  return currentModal !== 'none'
}

export function showBanner(text: string, tone: 'info' | 'warn' | 'boss' | 'ok' = 'info'): void {
  if (!bannerEl) return
  bannerEl.textContent = text
  bannerEl.className = `yxh-banner ${tone}`
  if (bannerTimer !== null) window.clearTimeout(bannerTimer)
  bannerTimer = window.setTimeout(() => {
    bannerEl?.classList.add('yxh-hidden')
  }, 2400)
}

export function updateHud(state: HudState): void {
  if (!hudEl) return
  lastHudState = state
  lastPaused = Boolean(state.paused)
  if (!lastPaused) pauseReason = 'manual'
  const hp = Math.max(0, Math.round(state.hp))
  const maxHp = Math.max(1, Math.round(state.maxHp))
  const segTotal = 10
  const segOn = Math.ceil((hp / maxHp) * segTotal)
  const stageCode = `${String(state.chapter).padStart(2, '0')}-${state.roomIndex + 1}`

  // Single-resource HUD strictly matching platform's fixed power supply
  const defaultPower = state.powerId ?? powerForPlatform(state.weaponId ?? 'spark')
  const res: WeaponResourceHud = state.resource ?? {
    kind: defaultPower,
    value: state.energy,
    max: state.maxEnergy,
    shotCost: state.castCost,
    canFire: state.castCost !== undefined ? state.energy >= state.castCost : state.energy > 0
  }
  const activePower: PowerId = res.kind
  const effectiveShotCost = res.shotCost ?? state.castCost
  const powerInfo = DEFAULT_POWER_INFO[activePower]
  const weaponInfo = state.weaponId ? DEFAULT_WEAPON_INFO[state.weaponId] : undefined
  const resMax = Math.max(1, res.max)
  const resVal = Math.max(0, Math.min(resMax, res.value))
  const resPct = (resVal / resMax) * 100

  let resourceHtml = ''
  if (activePower === 'magazine') {
    const curAmmo = Math.max(0, Math.round(res.value))
    const maxAmmo = Math.max(1, Math.round(res.max))
    const reloading = Boolean(res.reloading)
    const rProg = Math.max(0, Math.min(1, res.reloadProgress ?? 0))
    const lowForNext = !reloading && curAmmo < maxAmmo && effectiveShotCost !== undefined && curAmmo < effectiveShotCost
    const action = reloading
      ? `<span class="yxh-res-action warn">换弹 ${Math.round(rProg * 100)}%</span>`
      : lowForNext
        ? `<span class="yxh-res-action warn">需${effectiveShotCost}发·R换弹</span>`
        : curAmmo < maxAmmo
          ? `<span class="yxh-res-action">${escapeHtml(res.actionHint ?? 'R 换弹')}</span>`
          : `<span class="yxh-res-action">满弹</span>`
    const body = reloading
      ? `<div class="yxh-res-track"><div class="yxh-res-fill magazine reloading" style="width:${(rProg * 100).toFixed(1)}%"></div></div>`
      : maxAmmo <= 16
        ? `<div class="yxh-ammo-pips">${Array.from({ length: maxAmmo }, (_, i) => `<div class="yxh-ammo-pip ${i < curAmmo ? 'on' : ''}"></div>`).join('')}</div>`
        : `<div class="yxh-res-track"><div class="yxh-res-fill magazine" style="width:${resPct.toFixed(1)}%"></div></div>`
    const magTitle = effectiveShotCost !== undefined ? ` title="下一枪需 ${effectiveShotCost} 发"` : ''
    resourceHtml = `<div class="yxh-res-head"${magTitle}><span>${escapeHtml(res.label ?? '弹匣')} ${curAmmo}/${maxAmmo}</span>${action}</div>${body}`
  } else if (activePower === 'heat') {
    const pctInt = Math.round(resPct)
    const cls = res.overheated ? 'overheated' : res.venting ? 'venting' : ''
    const action = res.overheated
      ? `<span class="yxh-res-action danger">过热强冷</span>`
      : res.venting
        ? `<span class="yxh-res-action">排热中</span>`
        : pctInt > 0
          ? `<span class="yxh-res-action warn">${escapeHtml(res.actionHint ?? 'R 排热')}</span>`
          : `<span class="yxh-res-action">散热良好</span>`
    const heatTitle = effectiveShotCost !== undefined ? ` title="下一枪需 ${effectiveShotCost} 热量"` : ''
    resourceHtml = `<div class="yxh-res-head"${heatTitle}><span>${escapeHtml(res.label ?? '热量')} ${pctInt}%</span>${action}</div><div class="yxh-res-track"><div class="yxh-res-fill heat ${cls}" style="width:${resPct.toFixed(1)}%"></div></div>`
  } else {
    const canFire = res.canFire ?? (effectiveShotCost !== undefined ? res.value >= effectiveShotCost : res.value > 0)
    const costPct = effectiveShotCost !== undefined ? Math.max(0, Math.min(100, (effectiveShotCost / resMax) * 100)) : null
    const tickHtml = costPct !== null ? `<div class="yxh-cost-tick ${canFire ? '' : 'low'}" style="left:${costPct.toFixed(1)}%" title="下一枪所需电量"></div>` : ''
    const action = canFire
      ? `<span class="yxh-res-action">${escapeHtml(res.actionHint ?? '自动回充')}</span>`
      : `<span class="yxh-res-action warn">${escapeHtml(res.actionHint ?? '回充中')}</span>`
    resourceHtml = `<div class="yxh-res-head"><span>${escapeHtml(res.label ?? '电量')} ${Math.round(resVal)}/${Math.round(resMax)}</span>${action}</div><div class="yxh-res-track"><div class="yxh-res-fill battery ${canFire ? '' : 'low'}" style="width:${resPct.toFixed(1)}%"></div>${tickHtml}</div>`
  }

  const inactiveSet = new Set(state.inactiveSlots ?? [])
  const segHtml = Array.from({ length: segTotal }, (_, i) => `<div class="yxh-hp-seg ${i < segOn ? 'on' : ''}"></div>`).join('')
  const slotsHtml = state.slots
    .map((c, i) => {
      const inactiveCls = inactiveSet.has(i) ? 'inactive' : ''
      return `<div class="yxh-mini-slot ${c ? c.kind : ''} ${inactiveCls}" title="${c ? escapeHtml(c.name) : '空槽'}${inactiveCls ? '（当前不生效）' : ''}">${c ? escapeHtml(shortChipLabel(c)) : '-'}</div>`
    })
    .join('')

  const bossHtml = state.boss
    ? `<div class="yxh-panel yxh-boss-bar">
         <div class="yxh-boss-name">${escapeHtml(state.boss.name)}${state.boss.shielded ? ' · 护盾中' : ''}</div>
         <div class="yxh-boss-track"><div class="yxh-boss-fill ${state.boss.shielded ? 'shielded' : ''}" style="width:${Math.max(0, Math.min(100, (state.boss.hp / Math.max(1, state.boss.maxHp)) * 100))}%"></div></div>
       </div>`
    : ''

  const statusPills: string[] = []
  if (state.isTrial) statusPills.push(`<div class="yxh-pill-warn" style="border-color:#4bf2ff;background:rgba(16,44,68,0.92);color:#ccf9ff;">试射模式 · 不扣局内资源</div>`)
  if ((state.overloadCount ?? 0) > 0) statusPills.push(`<div class="yxh-pill-warn">过载 ×${state.overloadCount}</div>`)
  const skipDupShieldHint = Boolean(state.boss?.shielded && state.objectiveText?.includes('供能节点'))
  if (state.objectiveText && !skipDupShieldHint) statusPills.push(`<div class="yxh-pill-warn" style="border-color:#ffd166;background:rgba(48,34,16,0.92);color:#ffe7a1;">${escapeHtml(state.objectiveText)}</div>`)

  const rHint = activePower === 'magazine' ? `<span><span class="yxh-keycap">R</span> 换弹</span>` : activePower === 'heat' ? `<span><span class="yxh-keycap">R</span> 排热</span>` : ''

  const hasAnyAttackChip = state.slots.some(c => c && c.kind === 'emit' && c.id !== 'refire')
  const noAttackTag = hasAnyAttackChip ? '' : `<span class="yxh-no-attack-pill">未装攻击</span>`

  hudEl.innerHTML = `
    <div class="yxh-hud-tl">
      <div class="yxh-panel yxh-hp-card">
        <img class="yxh-avatar" src="${PLAYER_AVATAR_DATA_URL}" alt="角色头像" />
        <div class="yxh-bars">
          <div class="yxh-hp-label"><span>HP</span><span>${String(hp).padStart(3, '0')} / ${maxHp}</span></div>
          <div class="yxh-hp-segs">${segHtml}</div>
          <div>${resourceHtml}</div>
        </div>
      </div>
      <div class="yxh-tl-meta">
        <div class="yxh-panel yxh-shard-pill"><div class="yxh-diamond"></div><span>${String(state.fragments).padStart(2, '0')}</span></div>
        ${renderCurioBadges(state.curios, false)}
      </div>
    </div>

    ${bossHtml}
    ${statusPills.length ? `<div class="yxh-hud-status">${statusPills.join('')}</div>` : ''}

    <div class="yxh-hud-tr">
      <div class="yxh-panel yxh-stage-pill"><span class="yxh-stage-code">${stageCode}</span><span>${escapeHtml(state.roomTitle)}</span></div>
      <button id="yxh-btn-mute" class="yxh-btn yxh-icon-btn" title="静音">${state.muted ? '🔇' : '🔊'}</button>
      <button id="yxh-btn-pause" class="yxh-btn yxh-icon-btn" title="${state.paused ? '继续 (P / Esc)' : '暂停 (P / Esc)'}">${state.paused ? '▶' : '⏸'}</button>
    </div>

    <div class="yxh-panel yxh-hud-bl">
      <div class="yxh-weapon-title">
        <span>${escapeHtml(state.weaponName)}</span>
        <span style="display:flex;gap:4px;align-items:center;">${noAttackTag}<span class="yxh-power-chip ${activePower}">${escapeHtml(powerInfo.name)}</span></span>
      </div>
      <div class="yxh-mini-slots${state.slots.length >= 7 ? ' many-slots' : ''}">
        <div class="yxh-mini-gun" title="${escapeHtml(state.weaponName)}（武器平台 · 攻击由槽中芯片决定）">平台</div>
        <div class="yxh-mini-divider"></div>
        ${slotsHtml}
      </div>
    </div>

    <div class="yxh-panel yxh-hud-bc">
      <span><span class="yxh-keycap">WASD</span> 移动</span>
      <span><span class="yxh-keycap">左键</span> 开炮</span>
      ${rHint}
      <span><span class="yxh-keycap">SPACE</span> 冲刺</span>
      <span><span class="yxh-keycap">J</span> ${state.autoAim ? '自瞄开' : '自瞄关'}</span>
      <span><span class="yxh-keycap">E</span> 交互</span>
    </div>

    <div class="yxh-hud-br">
      <button id="yxh-btn-assembly" class="yxh-btn yxh-btn-primary"><span class="yxh-keycap">TAB</span> 重组</button>
    </div>
  `

  hudEl.querySelector('#yxh-btn-mute')?.addEventListener('click', () => {
    audio.unlock()
    if (callbacks.onToggleMute) callbacks.onToggleMute()
    else audio.toggleMute()
    audio.playUiClick()
  })
  hudEl.querySelector('#yxh-btn-pause')?.addEventListener('click', () => {
    audio.playUiClick()
    pauseReason = 'manual'
    callbacks.onPauseChange?.(!state.paused)
  })
  hudEl.querySelector('#yxh-btn-assembly')?.addEventListener('click', () => {
    audio.playUiClick()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
  })
  syncPauseOverlay()
}

// =========================================================================
// Chip Assembly Modal (uses compileLoadout from src/core/chips directly!)
// =========================================================================
function pushUndo(): void {
  undoStack.push(cloneSnapshot({ weaponId: draftWeaponId, powerId: draftPowerId, slots: draftSlots, bag: draftBag }))
  if (undoStack.length > 20) undoStack.shift()
}

function undoAssembly(): void {
  const prev = undoStack.pop()
  if (!prev) return
  if (prev.weaponId) draftWeaponId = prev.weaponId
  draftPowerId = powerForPlatform(draftWeaponId)
  draftSlots = prev.slots
  draftBag = prev.bag
  borrowedChipActive = draftSlots.some(isBorrowed) || draftBag.some(isBorrowed)
  selectedRef = null
  audio.playUiSwap()
  renderAssembly()
}

function swapRefs(a: { where: 'slot' | 'bag'; index: number }, b: { where: 'slot' | 'bag'; index: number }): void {
  if (a.where === b.where && a.index === b.index) return
  pushUndo()
  if (a.where === 'slot' && b.where === 'slot') {
    const tmp = draftSlots[a.index]
    draftSlots[a.index] = draftSlots[b.index]
    draftSlots[b.index] = tmp
  } else if (a.where === 'slot' && b.where === 'bag') {
    const fromSlot = draftSlots[a.index]
    const fromBag = draftBag[b.index]
    draftSlots[a.index] = fromBag
    if (fromSlot) draftBag[b.index] = fromSlot
    else draftBag.splice(b.index, 1)
  } else if (a.where === 'bag' && b.where === 'slot') {
    swapRefs(b, a)
    undoStack.pop()
    return
  }
  audio.playUiSwap()
  selectedRef = null
  renderAssembly()
}

function removeSlotToBag(slotIdx: number): void {
  const chip = draftSlots[slotIdx]
  if (!chip) return
  if (!isBorrowed(chip)) {
    const bagCap = assemblyMeta.bagCapacity ?? BAG_CAPACITY
    const realBagCount = draftBag.filter(c => !isBorrowed(c)).length
    if (realBagCount >= bagCap) {
      showBanner('背包已满，无法卸下芯片', 'warn')
      return
    }
  }
  pushUndo()
  draftSlots[slotIdx] = null
  if (!isBorrowed(chip)) {
    draftBag.push(chip)
  } else {
    borrowedChipActive = draftSlots.some(isBorrowed) || draftBag.some(isBorrowed)
  }
  audio.playUiSwap()
  selectedRef = null
  renderAssembly()
}

function handleAssemblyCancel(): void {
  const hadTrial = trialActive
  const cleaned = stripBorrowedFrom(draftSlots, draftBag)
  draftSlots = cleaned.slots
  draftBag = cleaned.bag
  borrowedChipActive = false
  trialActive = false
  audio.playUiClick()
  clearModal(true)
  if (hadTrial) callbacks.onCloseTrial?.()
  callbacks.onCancel?.()
}

function resolveWeaponDisplay(id: string): { name: string; attackSummary: string; icon: string; fireRateText: string; capacityText: string; recoveryText: string; levelText?: string; slotCount: number } {
  const opt = assemblyMeta.weapons?.find(w => w.id === id)
  const def = DEFAULT_WEAPON_INFO[id]
  return {
    name: opt?.name ?? (id === assemblyMeta.weaponId && assemblyMeta.weaponName ? assemblyMeta.weaponName : def?.name ?? id),
    attackSummary: opt?.attackSummary ?? (id === assemblyMeta.weaponId && assemblyMeta.weaponAttackSummary ? assemblyMeta.weaponAttackSummary : def?.attackSummary ?? '攻击由芯片决定'),
    icon: opt?.icon ?? def?.icon ?? '✦',
    fireRateText: opt?.fireRateText ?? def?.fireRateText ?? '中射速',
    capacityText: opt?.capacityText ?? def?.capacityText ?? '100',
    recoveryText: opt?.recoveryText ?? def?.recoveryText ?? '自动恢复',
    levelText: opt?.levelText,
    slotCount: opt?.slotCount ?? draftSlots.length
  }
}

function resolvePowerDisplay(id: PowerId): { name: string; rhythmSummary: string; icon: string } {
  const opt = assemblyMeta.powers?.find(p => p.id === id)
  const def = DEFAULT_POWER_INFO[id]
  return {
    name: opt?.name ?? (id === assemblyMeta.powerId && assemblyMeta.powerName ? assemblyMeta.powerName : def.name),
    rhythmSummary: opt?.rhythmSummary ?? def.rhythmSummary,
    icon: opt?.icon ?? def.icon
  }
}

function drawAssemblyLinks(graph: Graph): void {
  if (!modalLayerEl) return
  const svg = modalLayerEl.querySelector('#yxh-link-svg') as SVGSVGElement | null
  const wrap = modalLayerEl.querySelector('#yxh-slots-wrap') as HTMLElement | null
  if (!svg || !wrap) return
  const wr = wrap.getBoundingClientRect()
  const rectOf = (idx: number) => {
    if (idx < 0) return null
    const el = wrap.querySelector(`[data-slot="${idx}"]`) as HTMLElement | null
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { cx: r.left - wr.left + r.width / 2, top: r.top - wr.top, bottom: r.bottom - wr.top }
  }

  let paths = ''
  const modSeqByFrom = new Map<number, number>()
  for (const link of graph.links) {
    const from = rectOf(link.from)
    const to = rectOf(link.to)
    if (!from || !to) continue
    const col = LINK_COLORS[link.kind] ?? '#4bf2ff'
    const highlighted = hoverSlot === null || hoverSlot === link.from || hoverSlot === link.to
    const alpha = highlighted ? 0.95 : 0.34
    const sw = highlighted ? 3.0 : 1.6
    if (link.kind === 'loop') {
      const midX = (from.cx + to.cx) / 2
      const peakY = Math.min(from.top, to.top) - Math.max(24, Math.min(46, Math.abs(to.cx - from.cx) * 0.1 + 20))
      paths += `<path class="yxh-link-path" data-link-kind="loop" d="M ${from.cx} ${from.top} Q ${midX} ${peakY} ${to.cx} ${to.top}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-dasharray="5 3" stroke-opacity="${alpha}" />`
      paths += `<circle cx="${to.cx}" cy="${to.top}" r="4" fill="${col}" fill-opacity="${alpha}" />`
    } else if (link.kind === 'mod') {
      const seq = modSeqByFrom.get(link.from) ?? 0
      modSeqByFrom.set(link.from, seq + 1)
      const midX = (from.cx + to.cx) / 2
      const span = Math.abs(to.cx - from.cx)
      const bendY = Math.min(from.top, to.top) - Math.max(16, Math.min(48, span * 0.11 + seq * 10))
      paths += `<path class="yxh-link-path" data-link-kind="mod" d="M ${from.cx} ${from.top} Q ${midX} ${bendY} ${to.cx} ${to.top}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-opacity="${alpha}" />`
      paths += `<circle cx="${to.cx}" cy="${to.top}" r="3.5" fill="${col}" fill-opacity="${alpha}" />`
    } else if (link.kind === 'trigger') {
      const midX = (from.cx + to.cx) / 2
      const span = Math.abs(to.cx - from.cx)
      const bendY = Math.max(from.bottom, to.bottom) + Math.max(16, Math.min(34, span * 0.12))
      paths += `<path class="yxh-link-path" data-link-kind="trigger" d="M ${from.cx} ${from.bottom} Q ${midX} ${bendY} ${to.cx} ${to.bottom}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-opacity="${alpha}" />`
      paths += `<circle cx="${to.cx}" cy="${to.bottom}" r="3.5" fill="${col}" fill-opacity="${alpha}" />`
    } else {
      const midX = (from.cx + to.cx) / 2
      const span = Math.abs(to.cx - from.cx)
      const bendY = Math.min(from.top, to.top) - Math.max(18, Math.min(36, span * 0.14))
      paths += `<path class="yxh-link-path" data-link-kind="payload" d="M ${from.cx} ${from.top} Q ${midX} ${bendY} ${to.cx} ${to.top}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-opacity="${alpha}" />`
      paths += `<circle cx="${to.cx}" cy="${to.top}" r="3.5" fill="${col}" fill-opacity="${alpha}" />`
    }
  }
  // Partially skipped modifier arcs (dotted amber with × marker on skipped target)
  for (const sk of graph.skipped ?? []) {
    const from = rectOf(sk.slot)
    const to = rectOf(sk.target)
    if (!from || !to) continue
    const highlighted = hoverSlot === null || hoverSlot === sk.slot || hoverSlot === sk.target
    const alpha = highlighted ? 0.88 : 0.28
    const midX = (from.cx + to.cx) / 2
    const span = Math.abs(to.cx - from.cx)
    const bendY = Math.max(from.bottom, to.bottom) + Math.max(16, Math.min(34, span * 0.12))
    paths += `<path class="yxh-skip-path" data-skip-from="${sk.slot}" data-skip-to="${sk.target}" d="M ${from.cx} ${from.bottom} Q ${midX} ${bendY} ${to.cx} ${to.bottom}" fill="none" stroke="#ffb84d" stroke-width="${highlighted ? 2.2 : 1.4}" stroke-dasharray="3 4" stroke-opacity="${alpha}" />`
    paths += `<g stroke="#ffb84d" stroke-width="2" stroke-opacity="${alpha}"><line x1="${to.cx - 4}" y1="${to.bottom - 4}" x2="${to.cx + 4}" y2="${to.bottom + 4}" /><line x1="${to.cx + 4}" y1="${to.bottom - 4}" x2="${to.cx - 4}" y2="${to.bottom + 4}" /></g>`
  }
  svg.innerHTML = paths
}

function formatIntervalSec(intervalMs: number): string {
  const sec = intervalMs / 1000
  const raw = intervalMs % 10 === 0 ? sec.toFixed(2).replace(/\.?0+$/, '') : sec.toFixed(3).replace(/0+$/, '')
  return `${raw} 秒`
}

function platformSustainText(weaponId: string): string {
  const opt = assemblyMeta.weapons?.find(w => w.id === weaponId)
  if (opt?.sustainText) return opt.sustainText
  if (opt?.capacityText && opt?.recoveryText) return `容量 ${opt.capacityText} · ${opt.recoveryText}`
  const w = WEAPON_BY_ID[weaponId]
  const p = powerForPlatform(weaponId)
  if (!w) {
    const fallback = DEFAULT_WEAPON_INFO[weaponId]
    return fallback ? `容量 ${fallback.capacityText} · ${fallback.recoveryText}` : ''
  }
  if (p === 'magazine') return `弹量 ${w.magSize} 发 · 换弹 ${(w.reloadMs / 1000).toFixed(1)} 秒`
  if (p === 'heat') return `热量上限 ${w.capacity} · 散热 ${w.regen}/秒 · R排热+45`
  return `容量 ${w.capacity} · 回充 ${w.regen}/秒`
}

function platformCompactDiffBadges(
  targetId: string,
  activeId: string | null,
  targetOpt?: ForgeOption,
  activeOpt?: ForgeOption
): string {
  if (!activeId || targetId === activeId) return ''
  const cur = WEAPON_BY_ID[activeId]
  const nxt = WEAPON_BY_ID[targetId]
  const badges: string[] = []
  const curSlots = activeOpt?.slotCount ?? cur?.slotCount
  const nxtSlots = targetOpt?.slotCount ?? nxt?.slotCount
  if (curSlots !== undefined && nxtSlots !== undefined) {
    const slotDiff = nxtSlots - curSlots
    if (slotDiff !== 0) {
      badges.push(`<span class="yxh-diff-tag ${slotDiff > 0 ? 'up' : 'down'}">${slotDiff > 0 ? `+${slotDiff}` : slotDiff} 槽</span>`)
    }
  }
  const curMs = activeOpt?.intervalMs ?? cur?.intervalMs
  const nxtMs = targetOpt?.intervalMs ?? nxt?.intervalMs
  if (curMs !== undefined && nxtMs !== undefined) {
    const msDiff = nxtMs - curMs
    if (msDiff !== 0) {
      const secDiff = Math.abs(msDiff / 1000).toFixed(2).replace(/0$/, '')
      badges.push(`<span class="yxh-diff-tag ${msDiff < 0 ? 'up' : 'down'}">${msDiff < 0 ? `更快 -${secDiff}s` : `较慢 +${secDiff}s`}</span>`)
    }
  }
  const curP = powerForPlatform(activeId)
  const nxtP = powerForPlatform(targetId)
  if (curP === nxtP && curP !== 'magazine') {
    const curCap = activeOpt?.maxCapacity ?? cur?.capacity
    const nxtCap = targetOpt?.maxCapacity ?? nxt?.capacity
    if (curCap !== undefined && nxtCap !== undefined) {
      const capDiff = nxtCap - curCap
      if (capDiff !== 0) {
        badges.push(`<span class="yxh-diff-tag ${capDiff > 0 ? 'up' : 'down'}">容量 ${capDiff > 0 ? `+${capDiff}` : capDiff}</span>`)
      }
    }
  }
  return badges.join('')
}

function sanitizePlayerDesc(text: string): string {
  return text.replace(/Graph\.castCost/g, '单次消耗')
}

function chipShortEffect(c: Chip): string {
  const rawId = rawChipId(c)
  const def = CHIP_DEFS[rawId]
  if (def?.short) return def.short
  if (FALLBACK_CHIP_DESC[rawId]) return FALLBACK_CHIP_DESC[rawId]
  if (c.kind === 'loop') return '触发时回到本链首枚攻击'
  return '自由镶嵌以改变攻击行为'
}

function chipCostTag(c: Chip): string {
  const rawId = rawChipId(c)
  if (c.kind === 'emit' && rawId !== 'refire') {
    const bc = attackCost(rawId)
    return bc > 0 ? `基础消耗：${bc}` : ''
  }
  if (c.kind === 'mod') {
    const mul = modifierMultiplier(rawId)
    return mul !== 1 ? `消耗倍率：×${mul}` : ''
  }
  return ''
}

function chipShortBadge(c: Chip): string {
  const rawId = rawChipId(c)
  if (c.kind === 'emit' && rawId !== 'refire') {
    const bc = attackCost(rawId)
    return bc > 0 ? `${bc}` : ''
  }
  if (c.kind === 'mod') {
    const mul = modifierMultiplier(rawId)
    return mul !== 1 ? `×${mul}` : ''
  }
  return ''
}

function formatTriggerLabel(trig: string): string {
  if (trig === 'hit') return '命中'
  if (trig === 'expire') return '消散'
  if (trig === 'kill') return '击杀'
  if (trig === 'wall') return '撞墙'
  if (trig === 'tick') return '周期'
  if (trig === 'delay') return '延时'
  return trig
}

function buildBreakdownHtml(graph: Graph, costUnit: string, maxCap: number): string {
  const lines: string[] = []
  const visited = new Set<Graph['roots'][number]>()
  const walkNode = (node: Graph['roots'][number], chainIdx: number) => {
    if (visited.has(node)) return
    visited.add(node)
    const base = attackCost(rawChipId(node.chip))
    const mods = node.mods
    const modDesc = mods.length
      ? mods.map(m => `${m.name}(×${modifierMultiplier(m.id)})`).join(' · ')
      : '无修饰'
    const segRaw = mods.reduce((acc, m) => acc * modifierMultiplier(m.id), base)
    const segStr = Number.isInteger(segRaw) ? String(segRaw) : segRaw.toFixed(1)
    const chainCost = graph.shotCosts[chainIdx] ?? 0
    const roleTag = node.depth === 0 ? `第${chainIdx + 1}枪` : `链${chainIdx + 1}子段`
    const chainCostSuffix = node.depth === 0
      ? ` · 本枪 ${chainCost} ${costUnit}${chainCost > maxCap ? `（超上限 ${maxCap}）` : ''}`
      : ''
    lines.push(
      `<div class="yxh-bd-row"><span class="yxh-bd-chain">${roleTag} · 槽${node.slot + 1} ${escapeHtml(node.chip.name)}</span><span>修饰：${escapeHtml(modDesc)}</span><span class="yxh-bd-cost"${node.depth === 0 && chainCost > maxCap ? ' style="color:#ff8ea6;"' : ''}>基${base} → ${segStr}${chainCostSuffix}</span></div>`
    )
    if (node.next) {
      const trigLabel = formatTriggerLabel(node.next.on)
      if (node.next.loop) {
        lines.push(`<div class="yxh-bd-row muted">↳ ${trigLabel}后回流至槽 ${node.next.node.slot + 1}「${escapeHtml(node.next.node.chip.name)}」（每轮递增供能消耗）</div>`)
      } else {
        lines.push(`<div class="yxh-bd-row muted">↳ ${trigLabel}后触发子段（跟随第${chainIdx + 1}枪）</div>`)
        walkNode(node.next.node, chainIdx)
      }
    }
  }
  graph.roots.forEach((root, idx) => walkNode(root, idx))
  if (!lines.length) lines.push(`<div class="yxh-bd-row muted">当前无有效攻击链</div>`)
  const magNote = graph.powerId === 'magazine' ? '（弹匣按每链总和 ÷4 向上取整）' : ''
  const footSummary = graph.roots.length > 1
    ? `<span>独立主射按槽循环（各自扣费，不叠加为单枪合计）· 轮换：<strong>${graph.shotCosts.join(' → ')} ${costUnit}</strong> · 峰值 <strong>${graph.castCost}/${maxCap} ${costUnit}</strong>${magNote}</span>`
    : `<span>单链主射 · 本枪消耗：<strong>${graph.shotCosts[0] ?? 0} / ${maxCap} ${costUnit}</strong>${magNote}</span>`
  return `<div id="yxh-asm-breakdown" class="yxh-asm-breakdown">
    ${lines.join('')}
    <div class="yxh-bd-foot">
      ${footSummary}
      <span class="yxh-bd-legend">青=修饰 · 黄=触发 · 粉=子段 · 橙虚线=回流 · 琥珀点线=跳槽 · 灰=无效</span>
    </div>
  </div>`
}

function chipInspectorText(c: Chip | null, slotIndex?: number): string {
  if (slotIndex === -1) {
    const w = resolveWeaponDisplay(draftWeaponId)
    const p = resolvePowerDisplay(draftPowerId)
    return `<strong>【${escapeHtml(w.name)}】</strong><span>${escapeHtml(p.name)} · ${draftSlots.length}槽 · ${escapeHtml(w.fireRateText)} · ${escapeHtml(platformSustainText(draftWeaponId))}</span>`
  }
  if (!c) return '<span>悬停或选中芯片查看作用与代价 · 点击右侧「消耗明细」展开各链轮换与消耗拆解</span>'
  const tag = chipKindLabel(c)
  const metaParts: string[] = [chipShortEffect(c)]
  const costTxt = chipCostTag(c)
  if (costTxt) metaParts.push(costTxt)
  if (c.requires?.length) metaParts.push(`需：${c.requires.map(b => BEHAVIOR_LABEL[b] ?? b).join('、')}`)
  if (c.provides?.length) metaParts.push(`赋予：${c.provides.map(b => BEHAVIOR_LABEL[b] ?? b).join('、')}`)
  const errMsg = slotIndex !== undefined ? lastCompiledErrBySlot.get(slotIndex) : undefined
  if (errMsg) {
    return `<strong>【${tag} · ${escapeHtml(c.name)}】</strong><span style="color:#ffd166;">完全无效：${escapeHtml(errMsg)}</span><span> · ${escapeHtml(metaParts.join(' · '))}</span>`
  }
  const chainInfo = slotIndex !== undefined && slotIndex >= 0 ? lastCompiledChainBySlot.get(slotIndex) : undefined
  const roleBadge = chainInfo
    ? chainInfo.isRoot && lastCompiledRootCount > 1
      ? `<span style="color:#7ef9ff;">第 ${chainInfo.chainIdx + 1} 枪主射（本枪 ${lastCompiledShotCosts[chainInfo.chainIdx] ?? 0} ${lastCompiledCostUnit}，按槽循环 · 资源不足不切枪）</span><span> · </span>`
      : !chainInfo.isRoot
        ? `<span style="color:#ffd98a;">触发子段（跟随第 ${chainInfo.chainIdx + 1} 枪「${escapeHtml(chainInfo.rootName)}」，不单独占主射轮次）</span><span> · </span>`
        : ''
    : ''
  const skips = slotIndex !== undefined ? lastCompiledSkipsBySlot.get(slotIndex) : undefined
  if (skips?.length) {
    const skipStr = skips.map(s => `槽${s.target + 1}「${escapeHtml(draftSlots[s.target]?.name ?? '')}」${escapeHtml(s.message)}`).join('；')
    return `<strong>【${tag} · ${escapeHtml(c.name)}】</strong>${roleBadge}<span class="yxh-skip-note">部分跳过：${skipStr}</span><span> · ${escapeHtml(metaParts.join(' · '))}</span>`
  }
  return `<strong>【${tag} · ${escapeHtml(c.name)}】</strong>${roleBadge}<span>${escapeHtml(metaParts.join(' · '))}</span>`
}

function updateChipInspector(c: Chip | null, slotIndex?: number): void {
  const box = modalLayerEl?.querySelector('#yxh-chip-inspector')
  if (box) box.innerHTML = chipInspectorText(c, slotIndex)
}

function renderAssembly(): void {
  draftPowerId = powerForPlatform(draftWeaponId)
  const compiler = assemblyMeta.compile ?? compileLoadout
  const graph = compiler(draftSlots, draftWeaponId, draftPowerId)
  const errBySlot = new Map<number, string>()
  for (const er of graph.errors) {
    if (!errBySlot.has(er.slot)) errBySlot.set(er.slot, er.message)
  }
  const skipsBySlot = new Map<number, { target: number; message: string }[]>()
  for (const sk of graph.skipped ?? []) {
    const arr = skipsBySlot.get(sk.slot) ?? []
    arr.push({ target: sk.target, message: sk.message })
    skipsBySlot.set(sk.slot, arr)
  }
  const costUnit = POWER_COST_UNIT[graph.powerId] ?? '电量'
  const rootIndexBySlot = new Map<number, number>()
  const chainBySlot = new Map<number, SlotChainInfo>()
  const visitedNodes = new Set<Graph['roots'][number]>()
  const indexChain = (node: Graph['roots'][number], chainIdx: number, rootSlot: number, rootName: string, isRoot: boolean) => {
    if (visitedNodes.has(node)) return
    visitedNodes.add(node)
    chainBySlot.set(node.slot, { chainIdx, isRoot, rootSlot, rootName })
    if (node.next && !node.next.loop) {
      indexChain(node.next.node, chainIdx, rootSlot, rootName, false)
    }
  }
  graph.roots.forEach((root, idx) => {
    rootIndexBySlot.set(root.slot, idx)
    indexChain(root, idx, root.slot, root.chip.name, true)
  })
  lastCompiledErrBySlot = errBySlot
  lastCompiledSkipsBySlot = skipsBySlot
  lastCompiledChainBySlot = chainBySlot
  lastCompiledShotCosts = [...graph.shotCosts]
  lastCompiledRootCount = graph.roots.length
  lastCompiledCostUnit = costUnit

  const wInfo = resolveWeaponDisplay(draftWeaponId)
  const pInfo = resolvePowerDisplay(draftPowerId)
  const maxCap = platformCapacity(draftWeaponId)
  const draftOverCap = graph.castCost > maxCap

  // Evaluate commit safety on borrowed-stripped loadout so trial borrow never falsely blocks commit
  const hasAnyBorrowed = draftSlots.some(isBorrowed) || draftBag.some(isBorrowed)
  const cleanedForCommit = stripBorrowedFrom(draftSlots, draftBag)
  const commitGraph = hasAnyBorrowed ? compiler(cleanedForCommit.slots, draftWeaponId, draftPowerId) : graph
  const commitHasValidAttack = commitGraph.roots.length > 0
  const commitOverCap = commitGraph.castCost > maxCap
  const commitBlocked = (!commitHasValidAttack && !assemblyMeta.allowEmptyCommit) || commitOverCap
  const commitBlockTitle = commitOverCap
    ? `最高单枪成本 ${commitGraph.castCost}/${maxCap} ${costUnit} 超出平台满容量，无法提交`
    : '请先装入至少一枚攻击芯片'

  const gunAnchorHtml = `<div id="yxh-gun-anchor" class="yxh-gun-anchor" data-platform-card="1" title="武器平台 · 固定供能 · 攻击由槽中芯片决定">
    <span class="yxh-gun-tag">武器平台</span>
    <div class="yxh-gun-name">${escapeHtml(wInfo.name)}${wInfo.levelText ? ` ${escapeHtml(wInfo.levelText)}` : ''}</div>
    <div class="yxh-gun-stats">${escapeHtml(wInfo.fireRateText)} · ${draftSlots.length}槽</div>
    <div class="yxh-gun-stats">容量${escapeHtml(wInfo.capacityText)} · ${escapeHtml(wInfo.recoveryText)}</div>
    <div class="yxh-gun-power">${escapeHtml(pInfo.name)}</div>
  </div><div class="yxh-gun-sep">→</div>`

  const weaponButtonsHtml = (assemblyMeta.weapons?.length
    ? assemblyMeta.weapons
    : [{ id: draftWeaponId, name: wInfo.name, attackSummary: wInfo.attackSummary, owned: true }]
  )
    .map(w => {
      const active = w.id === draftWeaponId
      const disabled = w.owned === false
      const fixedP = powerForPlatform(w.id)
      const pName = DEFAULT_POWER_INFO[fixedP].name
      const wKey = WEAPON_SPRITE_KEY[w.id]
      const iconImg = wKey
        ? `<img src="${AI_SPRITE_URLS[wKey]}" alt="" style="width:28px;height:18px;object-fit:contain;image-rendering:pixelated;vertical-align:middle;margin-right:4px;" />`
        : ''
      return `<button class="yxh-switch-pill ${active ? 'active' : ''}" data-weapon-id="${escapeHtml(w.id)}" ${disabled ? 'disabled' : ''} title="${escapeHtml(w.attackSummary)} · 固定${escapeHtml(pName)}">${iconImg}${escapeHtml(w.name)}</button>`
    })
    .join('')

  const costTitle = graph.roots.length > 1
    ? `多条独立主射按槽循环，依次扣除每枪消耗；满容量按最高单枪（${graph.castCost}/${maxCap} ${costUnit}）校验`
    : `单链主射，每次开火扣除 ${graph.castCost}/${maxCap} ${costUnit}`
  const costBadgeHtml = `<span id="yxh-cast-cost" class="yxh-cost-pill ${graph.powerId} ${draftOverCap ? 'warn' : ''}" title="${escapeHtml(costTitle)}">主射成本：${graph.shotCosts.join(' → ') || 0} / ${maxCap} ${costUnit}</span>`
  const pSpriteKey = POWER_SPRITE_KEY[graph.powerId]
  const pIconImg = pSpriteKey ? `<img src="${AI_SPRITE_URLS[pSpriteKey]}" alt="" style="width:15px;height:15px;object-fit:contain;image-rendering:pixelated;vertical-align:-2px;margin-right:3px;" />` : ''
  const powerReadonlyHtml = `<span class="yxh-power-chip ${graph.powerId}" title="${escapeHtml(pInfo.rhythmSummary)}">${pIconImg}固定：${escapeHtml(pInfo.name)}</span>${costBadgeHtml}`

  const slotsHtml = draftSlots
    .map((c, idx) => {
      const err = errBySlot.get(idx)
      const skips = !err ? skipsBySlot.get(idx) : undefined
      const sel = selectedRef?.where === 'slot' && selectedRef.index === idx
      const rootIdx = rootIndexBySlot.get(idx)
      const rootOver = rootIdx !== undefined && (graph.shotCosts[rootIdx] ?? 0) > maxCap
      const cls = [
        'yxh-chip-slot',
        c ? `filled ${c.kind}` : '',
        sel ? 'selected' : '',
        err ? 'inactive' : skips?.length ? 'partial' : '',
        isBorrowed(c) ? 'borrow' : ''
      ]
        .filter(Boolean)
        .join(' ')
      const cKey = c ? CHIP_SPRITE_KEY[rawChipId(c)] : undefined
      const chipImg = cKey
        ? `<img src="${AI_SPRITE_URLS[cKey]}" alt="" />`
        : ''
      const body = c
        ? `<div class="yxh-chip-kind">${chipKindLabel(c)}</div>
           <div class="yxh-chip-name">${chipImg}<span>${escapeHtml(c.name)}</span></div>`
        : `<div class="yxh-chip-name" style="color:#5c6c94;">空槽</div>`
      const orderTagHtml = graph.roots.length > 1 && rootIdx !== undefined
        ? `<span class="yxh-slot-order-tag${rootOver ? ' over' : ''}" data-root-order="${rootIdx + 1}">第${rootIdx + 1}枪</span>`
        : ''
      const badgeHtml = err
        ? `<span class="yxh-slot-inactive-tag">无效</span>`
        : skips?.length
          ? `<span class="yxh-slot-partial-tag">跳槽${skips.map(s => s.target + 1).join('/')}</span>`
          : ''
      const titleText = err
        ? err
        : skips?.length
          ? `部分跳过：${skips.map(s => `槽${s.target + 1} ${s.message}`).join('；')}`
          : ''
      const rootAttr = rootIdx !== undefined ? ` data-root-chain="${rootIdx}"` : ''
      return `<div class="${cls}" data-slot="${idx}"${rootAttr} draggable="${c ? 'true' : 'false'}" ${titleText ? `title="${escapeHtml(titleText)}"` : ''}>
                <span class="yxh-slot-idx">${idx + 1}</span>
                ${orderTagHtml}
                ${body}
                ${badgeHtml}
              </div>`
    })
    .join('')

  const rotationBarHtml = graph.roots.length > 1
    ? `<div id="yxh-rotation-bar" class="yxh-rotation-bar">
         <strong style="color:#7ef9ff;">主射轮换：</strong>
         ${graph.roots.map((r, i) => {
           const c = graph.shotCosts[i] ?? 0
           const over = c > maxCap
           return `<span class="yxh-rot-pill${over ? ' over' : ''}">第${i + 1}枪 槽${r.slot + 1} ${escapeHtml(r.chip.name)} · ${c}${costUnit}</span>`
         }).join('<span class="yxh-rot-arrow">→</span>')}
         <span class="yxh-rot-note">按槽循环 · 触发跟父链 · 断供不切枪 · 峰值 ${graph.castCost}/${maxCap} ${costUnit}</span>
       </div>`
    : ''

  const bagHtml = draftBag.length
    ? draftBag
        .map((c, idx) => {
          const sel = selectedRef?.where === 'bag' && selectedRef.index === idx
          const badge = chipShortBadge(c)
          const cKey = CHIP_SPRITE_KEY[rawChipId(c)]
          const chipImg = cKey
            ? `<img src="${AI_SPRITE_URLS[cKey]}" alt="" style="width:20px;height:20px;object-fit:contain;image-rendering:pixelated;vertical-align:middle;margin-right:3px;" />`
            : ''
          return `<div class="yxh-chip-slot yxh-bag-item filled ${c.kind} ${sel ? 'selected' : ''} ${isBorrowed(c) ? 'borrow' : ''}" data-bag="${idx}" draggable="true">
                    ${badge ? `<span class="yxh-bag-cost">${escapeHtml(badge)}</span>` : ''}
                    <div class="yxh-chip-kind">${isBorrowed(c) ? '借用' : chipKindLabel(c)}</div>
                    <div class="yxh-chip-name">${chipImg}${escapeHtml(c.name)}</div>
                  </div>`
        })
        .join('')
    : `<div style="font-size:12px;color:#6c7ca3;padding:6px 0;">背包暂无闲置芯片</div>`

  const hasValidAttack = graph.roots.length > 0
  const errorLines: string[] = []
  if (commitOverCap) {
    const overChains = commitGraph.roots
      .map((r, i) => ({ idx: i, slot: r.slot, name: r.chip.name, cost: commitGraph.shotCosts[i] ?? 0 }))
      .filter(ch => ch.cost > maxCap)
    if (commitGraph.roots.length > 1 && overChains.length) {
      const overNames = overChains.map(ch => `第${ch.idx + 1}枪（槽${ch.slot + 1}「${escapeHtml(ch.name)}」${ch.cost} ${costUnit}）`).join('、')
      errorLines.push(
        `<span style="color:#ff8ea6;font-weight:900;">超满容量无法开火：${overNames} 超过平台满容量（峰值 ${commitGraph.castCost}/${maxCap} ${costUnit}，断供时不会跳过该枪），请精简芯片、调整顺序或点「取消」保留原配置</span>`
      )
    } else {
      errorLines.push(
        `<span style="color:#ff8ea6;font-weight:900;">超满容量无法开火：单枪成本 ${commitGraph.castCost} ${costUnit} 超过平台满容量（${maxCap} ${costUnit}），请精简芯片、调整顺序或点「取消」保留原配置</span>`
      )
    }
  } else if (draftOverCap) {
    errorLines.push(
      `<span class="yxh-skip-note" style="font-weight:800;">含借用试射芯片预览超满容量（预览最高 ${graph.castCost}/${maxCap} ${costUnit}，试射中超容枪次无法开火）；提交时将自动归还借用芯片（实际成本 ${commitGraph.shotCosts.join(' → ') || 0}/${maxCap} ${costUnit}，可正常提交）</span>`
    )
  }
  if (!hasValidAttack) {
    errorLines.push(
      `<span style="color:#ff8ea6;font-weight:800;">${escapeHtml(graph.hint ?? '请装入攻击芯片')}：平台不会凭空开火，请从背包装入攻击芯片，或点「取消」保留上一套可用构筑</span>`
    )
  } else if (!commitHasValidAttack) {
    errorLines.push(
      `<span style="color:#ff8ea6;font-weight:800;">仅包含借用攻击芯片：归还后将无有效攻击，请保留至少一枚自有攻击芯片或点「取消」</span>`
    )
  }
  for (const er of graph.errors) {
    const chipName = draftSlots[er.slot]?.name
    const prefix = er.slot >= 0 ? `槽 ${er.slot + 1}${chipName ? `「${escapeHtml(chipName)}」` : ''}` : '平台'
    errorLines.push(`<span style="color:#ffd166;">${prefix}完全无效：${escapeHtml(er.message)}</span>`)
  }
  for (const sk of graph.skipped ?? []) {
    const srcName = draftSlots[sk.slot]?.name ?? ''
    const dstName = draftSlots[sk.target]?.name ?? ''
    errorLines.push(
      `<span class="yxh-skip-note">槽 ${sk.slot + 1}${srcName ? `「${escapeHtml(srcName)}」` : ''}部分跳过槽 ${sk.target + 1}${dstName ? `「${escapeHtml(dstName)}」` : ''}：${escapeHtml(sk.message)}</span>`
    )
  }
  const errorListHtml = errorLines.length
    ? errorLines.join('')
    : graph.roots.length > 1
      ? `<span style="color:#69f7b5;">校验通过 · ${graph.roots.length} 条独立主射按槽循环 · 最高单枪 ${graph.castCost} / ${maxCap} ${costUnit}</span>`
      : `<span style="color:#69f7b5;">校验通过 · 单链主射（槽${graph.roots[0].slot + 1}「${escapeHtml(graph.roots[0].chip.name)}」） · 本枪 ${graph.castCost} / ${maxCap} ${costUnit}</span>`

  // Live non-blocking 4-slot swap-order guide state (compact 1-line bar)
  const slotIds = draftSlots.map(c => (c ? rawChipId(c) : ''))
  const hasScatter = slotIds.includes('scatter')
  const hasNested = graph.links.some(l => l.kind === 'trigger') && graph.links.some(l => l.kind === 'payload')
  const tripleIdx = slotIds.indexOf('triple')
  const trigIdx = draftSlots.findIndex(c => c?.kind === 'trigger')
  const hasSwapOrder = tripleIdx >= 0 && trigIdx >= 0
  const guideHtml = guideCollapsed
    ? `<div id="yxh-asm-guide" class="yxh-asm-guide"><span>换序引导（已收起）</span><button id="yxh-guide-toggle" class="yxh-btn yxh-btn-xs">展开</button></div>`
    : `<div id="yxh-asm-guide" class="yxh-asm-guide">
         <div class="yxh-guide-steps">
           <strong style="color:#7ef9ff;">引导：</strong>
           <span class="yxh-guide-step ${hasScatter ? 'done' : ''}">${hasScatter ? '✓' : '①'} 换攻击</span>
           <span class="yxh-guide-step ${hasNested ? 'done' : ''}">${hasNested ? '✓' : '②'} 跨段嵌套</span>
           <span class="yxh-guide-step ${hasSwapOrder ? 'done' : ''}">${hasSwapOrder ? '✓' : '③'} 移「三重」换序</span>
         </div>
         <button id="yxh-guide-toggle" class="yxh-btn yxh-btn-xs">收起</button>
       </div>`

  const canBorrow = assemblyMeta.canBorrowTriple ?? true
  const selectedChip = selectedRef ? (selectedRef.where === 'slot' ? draftSlots[selectedRef.index] : draftBag[selectedRef.index] ?? null) : null
  const selectedSlotIdx = selectedRef?.where === 'slot' ? selectedRef.index : undefined
  const ownedCurios = assemblyMeta.curios ?? []
  const curiosHtml = ownedCurios.length
    ? renderCurioBadges(ownedCurios, true)
    : `<span class="yxh-asm-curios-empty">暂无奇物</span>`

  setModalContent(
    'assembly',
    `<div class="yxh-panel yxh-assembly">
       <div class="yxh-assembly-head">
         <div>
           <div style="font-size:17px;font-weight:900;letter-spacing:1px;">芯片重组 · ${escapeHtml(wInfo.name)}</div>
           <div class="yxh-assembly-sub">从左到右结算 · 多个独立攻击按槽循环主射（触发跟父链，资源不足不切枪）· 单击选中/交换 · 右键卸下</div>
         </div>
         <div class="yxh-foot-group">
           <button id="yxh-asm-undo" class="yxh-btn" ${undoStack.length ? '' : 'disabled'}>撤销</button>
           ${canBorrow ? `<button id="yxh-asm-borrow" class="yxh-btn yxh-btn-warn">${borrowedChipActive ? '归还试射芯片' : '借用「三重」试射'}</button>` : ''}
         </div>
       </div>

       ${guideHtml}

       <div class="yxh-loadout-bar">
         <div class="yxh-switch-group"><span class="yxh-switch-label">平台</span>${weaponButtonsHtml}</div>
         <div class="yxh-switch-group">${powerReadonlyHtml}</div>
       </div>

       <div id="yxh-slots-wrap" class="yxh-slots-wrap">
         <svg id="yxh-link-svg" class="yxh-link-svg"></svg>
         <div class="yxh-slots-row${draftSlots.length >= 9 ? ' dense-slots' : draftSlots.length >= 7 ? ' many-slots' : ''}">${gunAnchorHtml}${slotsHtml}</div>
       </div>

       ${rotationBarHtml}

       <div class="yxh-error-list">${errorListHtml}</div>
       <div class="yxh-inspector-bar">
         <div id="yxh-chip-inspector" class="yxh-chip-inspector">${chipInspectorText(selectedChip, selectedSlotIdx)}</div>
         <button id="yxh-breakdown-toggle" class="yxh-btn yxh-btn-xs">${breakdownExpanded ? '收起明细' : '消耗明细'}</button>
       </div>
       ${breakdownExpanded ? buildBreakdownHtml(graph, costUnit, maxCap) : ''}

       <div class="yxh-bag-section">
         <div style="display:flex;justify-content:space-between;font-size:11.5px;color:#c2d2f0;">
           <span>芯片背包（${draftBag.length}）</span>
           <span style="color:#8ea5d4;">点击装入 / 交换 · 悬停看效果与代价</span>
         </div>
         <div class="yxh-bag-grid">${bagHtml}</div>
       </div>

       <div class="yxh-asm-curios">
         <span class="yxh-asm-curios-label">当前奇物（${ownedCurios.length}）</span>
         ${curiosHtml}
       </div>

       <div class="yxh-assembly-foot">
         <div class="yxh-foot-group">
           <button id="yxh-asm-trial" class="yxh-btn yxh-btn-primary">开始试射对比</button>
           ${trialActive ? `<button id="yxh-asm-end-trial" class="yxh-btn yxh-btn-danger">退出试射</button>` : ''}
         </div>
         <div class="yxh-foot-group">
           <button id="yxh-asm-cancel" class="yxh-btn">取消（保留原配置）</button>
           <button id="yxh-asm-commit" class="yxh-btn yxh-btn-primary" ${commitBlocked ? `disabled title="${escapeHtml(commitBlockTitle)}"` : ''}>确认提交</button>
         </div>
       </div>
     </div>`,
    true
  )

  // Draw SVG links after layout settles
  window.requestAnimationFrame(() => drawAssemblyLinks(graph))

  modalLayerEl?.querySelector('#yxh-guide-toggle')?.addEventListener('click', () => {
    guideCollapsed = !guideCollapsed
    renderAssembly()
  })
  modalLayerEl?.querySelector('#yxh-breakdown-toggle')?.addEventListener('click', () => {
    breakdownExpanded = !breakdownExpanded
    renderAssembly()
  })

  // Weapon platform / power supply switchers (strictly preserve chip arrangement; handle slotCount changes safely)
  modalLayerEl?.querySelectorAll('[data-weapon-id]').forEach(el => {
    el.addEventListener('click', () => {
      const nextId = (el as HTMLElement).dataset.weaponId
      if (!nextId || nextId === draftWeaponId) return
      const targetOpt = assemblyMeta.weapons?.find(w => w.id === nextId)
      const nextCount = targetOpt?.slotCount
      if (nextCount !== undefined && nextCount < draftSlots.length) {
        const overflowAll = draftSlots.slice(nextCount).filter((c): c is Chip => Boolean(c))
        const realOverflow = overflowAll.filter(c => !isBorrowed(c))
        const realBagCount = draftBag.filter(c => !isBorrowed(c)).length
        const bagCap = assemblyMeta.bagCapacity ?? BAG_CAPACITY
        if (realBagCount + realOverflow.length > bagCap) {
          showBanner(`背包空间不足（需 ${realOverflow.length} 格），已取消切换平台`, 'warn')
          return
        }
        pushUndo()
        draftSlots = draftSlots.slice(0, nextCount)
        draftBag.push(...overflowAll)
        borrowedChipActive = draftSlots.some(isBorrowed) || draftBag.some(isBorrowed)
      } else {
        pushUndo()
        if (nextCount !== undefined && nextCount > draftSlots.length) {
          while (draftSlots.length < nextCount) draftSlots.push(null)
        }
      }
      draftWeaponId = nextId
      draftPowerId = powerForPlatform(nextId)
      audio.playUiSwap()
      renderAssembly()
    })
  })

  // Fixed gun anchor hover (slot -1)
  const gunEl = modalLayerEl?.querySelector('#yxh-gun-anchor')
  gunEl?.addEventListener('mouseenter', () => {
    hoverSlot = -1
    drawAssemblyLinks(graph)
    updateChipInspector(null, -1)
  })
  gunEl?.addEventListener('mouseleave', () => {
    hoverSlot = null
    drawAssemblyLinks(graph)
    updateChipInspector(selectedChip, selectedSlotIdx)
  })

  // Bind slot clicks, hover, contextmenu & drag-and-drop (excluding fixed gun anchor -1)
  let dragRef: { where: 'slot' | 'bag'; index: number } | null = null

  modalLayerEl?.querySelectorAll('.yxh-slots-row [data-slot]').forEach(el => {
    const idx = Number((el as HTMLElement).dataset.slot)
    if (idx < 0) return
    el.addEventListener('click', () => {
      if (!selectedRef) {
        if (draftSlots[idx]) selectedRef = { where: 'slot', index: idx }
        renderAssembly()
      } else {
        swapRefs(selectedRef, { where: 'slot', index: idx })
      }
    })
    el.addEventListener('contextmenu', e => {
      e.preventDefault()
      removeSlotToBag(idx)
    })
    el.addEventListener('mouseenter', () => {
      hoverSlot = idx
      drawAssemblyLinks(graph)
      updateChipInspector(draftSlots[idx] ?? null, idx)
    })
    el.addEventListener('mouseleave', () => {
      hoverSlot = null
      drawAssemblyLinks(graph)
      updateChipInspector(selectedChip, selectedSlotIdx)
    })
    el.addEventListener('dragstart', () => {
      if (draftSlots[idx]) dragRef = { where: 'slot', index: idx }
    })
    el.addEventListener('dragover', e => e.preventDefault())
    el.addEventListener('drop', e => {
      e.preventDefault()
      if (dragRef) {
        swapRefs(dragRef, { where: 'slot', index: idx })
        dragRef = null
      }
    })
  })

  modalLayerEl?.querySelectorAll('[data-bag]').forEach(el => {
    const idx = Number((el as HTMLElement).dataset.bag)
    el.addEventListener('click', () => {
      if (!selectedRef) {
        selectedRef = { where: 'bag', index: idx }
        renderAssembly()
      } else if (selectedRef.where === 'slot') {
        swapRefs(selectedRef, { where: 'bag', index: idx })
      } else {
        selectedRef = { where: 'bag', index: idx }
        renderAssembly()
      }
    })
    el.addEventListener('mouseenter', () => {
      updateChipInspector(draftBag[idx] ?? null)
    })
    el.addEventListener('mouseleave', () => {
      updateChipInspector(selectedChip, selectedSlotIdx)
    })
    el.addEventListener('dragstart', () => {
      dragRef = { where: 'bag', index: idx }
    })
    el.addEventListener('dragover', e => e.preventDefault())
    el.addEventListener('drop', e => {
      e.preventDefault()
      if (dragRef && dragRef.where === 'slot') {
        swapRefs(dragRef, { where: 'bag', index: idx })
        dragRef = null
      }
    })
  })

  modalLayerEl?.querySelectorAll('.yxh-asm-curios .yxh-curio-badge').forEach((el, idx) => {
    const id = ownedCurios[idx]
    const def = id ? CURIO_BY_ID[id] : undefined
    if (!def) return
    el.addEventListener('mouseenter', () => {
      const box = modalLayerEl?.querySelector('#yxh-chip-inspector')
      if (!box) return
      box.innerHTML = `<strong style="color:${escapeHtml(def.color)};">奇物 · ${escapeHtml(def.name)}</strong><span>${escapeHtml(def.tagline)}</span><span style="color:#b8c8e8;">${escapeHtml(def.desc)}</span>`
    })
    el.addEventListener('mouseleave', () => {
      updateChipInspector(selectedChip, selectedSlotIdx)
    })
  })

  modalLayerEl?.querySelector('#yxh-asm-undo')?.addEventListener('click', undoAssembly)
  modalLayerEl?.querySelector('#yxh-asm-borrow')?.addEventListener('click', () => {
    pushUndo()
    if (borrowedChipActive) {
      const cleaned = stripBorrowedFrom(draftSlots, draftBag)
      draftSlots = cleaned.slots
      draftBag = cleaned.bag
      borrowedChipActive = false
    } else {
      const extras = assemblyMeta.trialBorrowChips?.length
        ? assemblyMeta.trialBorrowChips.map(c => ({ ...cloneChip(c)!, id: `__borrowed_${c.id}__` }))
        : [{ id: BORROWED_CHIP_ID, name: '三重', kind: 'mod' as const, count: 3 }]
      draftBag.unshift(...extras)
      borrowedChipActive = true
    }
    audio.playUiSwap()
    renderAssembly()
  })
  modalLayerEl?.querySelector('#yxh-asm-trial')?.addEventListener('click', () => {
    trialActive = true
    // 试射用真实芯片 ID，返回时按原草稿恢复借用标记和背包顺序。
    const draft = cloneSnapshot({ weaponId: draftWeaponId, powerId: draftPowerId, slots: draftSlots, bag: draftBag })
    const trialSlots = draftSlots.map(c => {
      if (!c || !isBorrowed(c)) return cloneChip(c)
      const realId = c.id.replace('__borrowed_', '').replace(/__$/, '')
      return { ...cloneChip(c)!, id: realId }
    })
    audio.playUiClick()
    clearModal(true)
    callbacks.onTrial?.(trialSlots, { weaponId: draftWeaponId, powerId: draftPowerId, draft })
  })
  modalLayerEl?.querySelector('#yxh-asm-end-trial')?.addEventListener('click', () => {
    trialActive = false
    const cleaned = stripBorrowedFrom(draftSlots, draftBag)
    draftSlots = cleaned.slots
    draftBag = cleaned.bag
    borrowedChipActive = false
    audio.playUiClick()
    callbacks.onCloseTrial?.()
    renderAssembly()
  })
  modalLayerEl?.querySelector('#yxh-asm-cancel')?.addEventListener('click', handleAssemblyCancel)
  modalLayerEl?.querySelector('#yxh-asm-commit')?.addEventListener('click', () => {
    if (commitBlocked) {
      showBanner(commitBlockTitle, 'warn')
      return
    }
    const hadTrial = trialActive
    trialActive = false
    const cleaned = stripBorrowedFrom(draftSlots, draftBag)
    borrowedChipActive = false
    audio.playUiSwap()
    clearModal(true)
    if (hadTrial) callbacks.onCloseTrial?.()
    callbacks.onCommit?.(
      cloneSnapshot({
        weaponId: draftWeaponId,
        powerId: powerForPlatform(draftWeaponId),
        slots: cleaned.slots,
        bag: cleaned.bag
      })
    )
  })
}

export function openAssembly(snapshot: AssemblySnapshot, meta?: AssemblyMeta): void {
  const copy = cloneSnapshot(snapshot)
  assemblyMeta = meta ?? {}
  draftWeaponId = copy.weaponId ?? meta?.weaponId ?? 'spark'
  draftPowerId = powerForPlatform(draftWeaponId)
  draftSlots = copy.slots
  draftBag = copy.bag
  undoStack = []
  selectedRef = null
  hoverSlot = null
  trialActive = Boolean(meta?.isTrial)
  borrowedChipActive = draftSlots.some(isBorrowed) || draftBag.some(isBorrowed)
  renderAssembly()
}

export function closeAssembly(): void {
  if (currentModal === 'assembly') clearModal(true)
}

// =========================================================================
// Reward Draft (Compact decision cards + on-demand rule details)
// =========================================================================
export function openRewardDraft(options: RewardOption[], meta?: RewardMeta): void {
  lastRewardOptions = options
  lastRewardMeta = meta ?? {}
  lastOnRewardRerollAllowed = Boolean(callbacks.onRewardReroll)

  const cardsHtml = options
    .map((o, i) => {
      const col = o.color ?? (i === 0 ? '#c47bff' : i === 1 ? '#ff7c66' : '#4df4ff')
      const def = CHIP_DEFS[o.id]
      const shortLine = def?.short ?? (o.id === 'fragments' ? '维修站购买补给用' : o.desc)
      const tags: string[] = []
      if (def) {
        if (def.kind === 'emit' && def.id !== 'refire') {
          const bc = attackCost(def.id)
          if (bc > 0) tags.push(`<span class="yxh-card-tag">消耗 ${bc}</span>`)
        } else if (def.kind === 'mod') {
          const mul = modifierMultiplier(def.id)
          if (mul !== 1) tags.push(`<span class="yxh-card-tag warn">消耗 ×${mul}</span>`)
        } else if (def.kind === 'loop') {
          tags.push(`<span class="yxh-card-tag warn">每轮递增消耗</span>`)
        }
        if (def.requires?.length) {
          tags.push(`<span class="yxh-card-tag limit">需：${escapeHtml(def.requires.map(b => BEHAVIOR_LABEL[b] ?? b).join('/'))}</span>`)
        }
      }
      const fullRule = sanitizePlayerDesc(o.desc || def?.desc || '')
      const showMore = fullRule && fullRule !== shortLine
      const moreHtml = showMore
        ? `<details class="yxh-card-more"><summary>规则细则</summary><div class="yxh-card-more-body">${escapeHtml(fullRule)}</div></details>`
        : ''
      return `<div class="yxh-card" data-reward-id="${escapeHtml(o.id)}" style="border-color:${col}66;">
                <div class="yxh-card-top">
                  <span class="yxh-keycap">${i + 1}</span>
                  <span style="color:${col};">${escapeHtml(o.category)}</span>
                </div>
                <div class="yxh-card-icon" style="border-color:${col};color:${col};"><span>${escapeHtml(o.icon ?? '✦')}</span></div>
                <div class="yxh-card-body">
                  <div class="yxh-card-name">${escapeHtml(o.name)}</div>
                  <div class="yxh-card-desc">${escapeHtml(shortLine)}</div>
                  ${tags.length ? `<div class="yxh-card-tags">${tags.join('')}</div>` : ''}
                  ${moreHtml}
                </div>
              </div>`
    })
    .join('')

  const rerollHtml =
    (meta?.canReroll ?? true) && lastOnRewardRerollAllowed
      ? `<button id="yxh-reroll-btn" class="yxh-btn"><span class="yxh-keycap">Q</span> 换一组${meta?.rerollCost ? `（${meta.rerollCost} 碎片）` : ''}</button>`
      : ''

  setModalContent(
    'reward',
    `<div class="yxh-modal-title">${escapeHtml(meta?.title ?? '回收遗产')}</div>
     <div class="yxh-cards-row">${cardsHtml}</div>
     ${rerollHtml}`,
    true
  )

  modalLayerEl?.querySelectorAll('.yxh-card-more').forEach(el => {
    el.addEventListener('click', e => e.stopPropagation())
  })
  modalLayerEl?.querySelectorAll('[data-reward-id]').forEach(el => {
    el.addEventListener('click', () => {
      const id = (el as HTMLElement).dataset.rewardId!
      audio.playPickup()
      clearModal(true)
      callbacks.onRewardPick?.(id)
    })
  })
  modalLayerEl?.querySelector('#yxh-reroll-btn')?.addEventListener('click', () => {
    audio.playUiSwap()
    callbacks.onRewardReroll?.()
  })
}

// =========================================================================
// Shop & Weapon Forge (Decision-first compact cards + on-demand details)
// =========================================================================
function shortSupplySummary(it: ShopItem): string {
  const k = (it.kind || it.id).toLowerCase()
  if (k === 'heal') return '生命 +30'
  if (k === 'chip') return '随机芯片 ×1（入包）'
  if (k === 'refill') return '回满供能，解除过热'
  return sanitizePlayerDesc(it.desc)
}

function formatActionReason(rawReason: string | undefined, cost: number, fragments: number, fallbackPrefix: string): string {
  if (rawReason) {
    if (cost > fragments && !rawReason.includes('余')) {
      return `${rawReason}（需 ${cost} / 余 ${fragments}，差 ${cost - fragments} 碎片）`
    }
    return rawReason
  }
  if (cost > fragments) {
    return `${fallbackPrefix}（需 ${cost} / 余 ${fragments}，差 ${cost - fragments} 碎片）`
  }
  return ''
}

export function openShop(state: ShopState): void {

  const itemsHtml = state.items
    .map(it => {
      const shortTxt = shortSupplySummary(it)
      const reason = it.sold ? '已购' : it.disabledReason
      const limitNote = !reason && state.fragments < it.cost
        ? `<span class="yxh-limit-tag warn">差 ${it.cost - state.fragments} 碎片</span>` : ''
      const btnLabel = reason ? escapeHtml(reason) : `${it.cost} 碎片`
      const canBuy = !reason && state.fragments >= it.cost
      const detailTxt = sanitizePlayerDesc(it.desc)
      const detailHtml = detailTxt && detailTxt !== shortTxt
        ? `<details class="yxh-shop-detail"><summary>细则</summary><div class="yxh-shop-detail-body">${escapeHtml(detailTxt)}</div></details>`
        : ''
      return `<div class="yxh-shop-row ${canBuy ? 'clickable' : ''}" data-shop-item="${escapeHtml(it.id)}">
                <div class="yxh-shop-info">
                  <div class="yxh-shop-head">
                    <span class="yxh-shop-name">${escapeHtml(it.name)}</span>
                    ${limitNote}
                  </div>
                  <div class="yxh-shop-metrics">${escapeHtml(shortTxt)}</div>
                  ${detailHtml}
                </div>
                <button class="yxh-btn ${canBuy ? 'yxh-btn-warn' : ''}" data-buy-id="${escapeHtml(it.id)}" ${canBuy ? '' : 'disabled'}>${btnLabel}</button>
              </div>`
    })
    .join('')

  // Deduplicate shop platform recipes strictly to 1 entry per platform with its fixed power supply
  const dedupedRecipes: ForgeOption[] = []
  const byPlatform = new Map<string, ForgeOption>()
  for (const r of state.recipes ?? []) {
    const platKey = r.emitter || r.id.split(':')[0] || r.id
    const fixedP = powerForPlatform(platKey)
    const prev = byPlatform.get(platKey)
    if (!prev || r.active || (r.board === fixedP && prev.board !== fixedP)) {
      byPlatform.set(platKey, r)
    }
  }
  for (const r of byPlatform.values()) dedupedRecipes.push(r)

  const activeRecipe = dedupedRecipes.find(r => r.active)
  const activePlatKey = activeRecipe ? (activeRecipe.emitter || activeRecipe.id.split(':')[0] || activeRecipe.id) : null
  const activeSlots = state.currentSlots

  const forgeHtml = dedupedRecipes
    .map(r => {
      const platKey = r.emitter || r.id.split(':')[0] || r.id
      const fixedP = powerForPlatform(platKey)
      const pDef = POWER_BY_ID[fixedP]
      const pName = pDef?.name ?? DEFAULT_POWER_INFO[fixedP].name
      const wCfg = WEAPON_BY_ID[platKey]
      const wFallback = DEFAULT_WEAPON_INFO[platKey]
      const isOwned = r.owned ?? r.canForge
      const slotCount = r.slotCount ?? wCfg?.slotCount ?? wFallback?.slotCount ?? 4
      const slotLabel = r.maxSlots ? `${slotCount}/${r.maxSlots} 槽` : `${slotCount} 槽`
      const intervalMs = r.intervalMs ?? wCfg?.intervalMs
      const intervalTxt = intervalMs !== undefined ? `间隔 ${formatIntervalSec(intervalMs)}` : wFallback ? `间隔 ${wFallback.fireRateText}` : ''
      const sustainTxt = platformSustainText(platKey)
      const currentStatsTxt = r.currentStatsText ?? `${intervalTxt}${sustainTxt ? ` · ${sustainTxt}` : ''}`
      const cleanName = wCfg?.name ?? (r.name.includes('×') ? r.name.split('×')[0].trim() : r.name)
      const diffBadges = platformCompactDiffBadges(platKey, activePlatKey, r, activeRecipe)
      const levelBadgeHtml = r.level !== undefined
        ? `<span class="yxh-level-badge${r.maxLevel !== undefined && r.level >= r.maxLevel ? ' maxed' : ''}">Lv.${r.level}${r.maxLevel !== undefined ? `/${r.maxLevel}` : ''}</span>`
        : ''

      // Current -> next level stats preview (all values come from backend ForgeOption)
      const nextLineParts: string[] = []
      const nextUpgradeText = r.nextStatsText ?? r.upgrade?.previewText
      if (nextUpgradeText && !r.upgrade?.maxed) {
        nextLineParts.push(`<div class="yxh-shop-next-stats"><strong>下一级 →</strong> ${escapeHtml(nextUpgradeText)}</div>`)
      } else if (r.upgrade?.maxed) {
        nextLineParts.push(`<div class="yxh-shop-next-stats maxed">属性已满级</div>`)
      }
      if (r.expand?.previewText && !r.expand?.maxed) {
        nextLineParts.push(`<div class="yxh-shop-next-stats"><strong>扩槽 →</strong> ${escapeHtml(r.expand.previewText)}</div>`)
      }
      const nextStatsHtml = nextLineParts.join('')

      // Decision-impacting constraints derived strictly from current state & backend metadata
      const limits: string[] = []
      const returnedChipNames: string[] = []
      let bagBlocked = false
      const targetCap = r.maxCapacity ?? platformCapacity(platKey)

      if (isOwned && !r.active && activeSlots) {
        if (slotCount < activeSlots.length) {
          const overflow = activeSlots.slice(slotCount).filter((c): c is Chip => Boolean(c))
          const diff = activeSlots.length - slotCount
          if (overflow.length > 0) {
            limits.push(`超出 ${overflow.length} 槽退回背包`)
            overflow.forEach(c => returnedChipNames.push(c.name))
            if (state.bagFree !== undefined && overflow.length > state.bagFree) {
              bagBlocked = true
              limits.push(`背包还需 ${overflow.length - state.bagFree} 格`)
            }
          } else {
            limits.push(`缩容 ${diff} 槽`)
          }
        }
        const previewGraph = compileLoadout(activeSlots.slice(0, slotCount), platKey, fixedP)
        if (slotCount < activeSlots.length && previewGraph.roots.length === 0) {
          limits.push(`前 ${slotCount} 槽无有效攻击`)
        }
        if (previewGraph.castCost > targetCap) {
          limits.push(`最高单枪 ${previewGraph.castCost}/${targetCap} ${POWER_COST_UNIT[fixedP]} 超容`)
        }
      }
      if (isOwned && !r.active && r.switchDisabledReason) {
        limits.push(r.switchDisabledReason)
      }

      const actionButtons: string[] = []

      if (!isOwned) {
        const unlockCost = r.unlock?.cost ?? r.cost
        const unlockReason = formatActionReason(r.unlock?.disabledReason, unlockCost, state.fragments, '余额不足')
        const unlockLabel = r.unlock?.label ?? (unlockCost > 0 ? `解锁 · ${unlockCost}碎片` : '解锁')
        const unlockDisabled = Boolean(unlockReason)
        if (unlockReason) {
          limits.push(unlockReason)
        } else if (unlockCost > 0) {
          limits.push(`解锁需 ${unlockCost} 碎片（余 ${state.fragments}）`)
        }
        actionButtons.push(
          `<button class="yxh-btn yxh-btn-warn" data-unlock-weapon="${escapeHtml(platKey)}" data-emitter="${escapeHtml(platKey)}" data-board="${escapeHtml(fixedP)}" ${unlockDisabled ? `disabled title="${escapeHtml(unlockReason)}"` : ''}>${escapeHtml(unlockLabel)}</button>`
        )
      } else {
        // Primary button: Trial (current) or Switch (owned)
        const switchReason = r.switchDisabledReason ?? (bagBlocked ? '背包空间不足' : '')
        const switchDisabled = Boolean(!r.active && (bagBlocked || r.switchDisabledReason))
        const switchLabel = r.active ? '试射' : (r.cost > 0 ? `切换 · ${r.cost}碎片` : '切换 · 免费')
        if (!r.active && r.cost > 0 && state.fragments < r.cost) {
          limits.push(`差 ${r.cost - state.fragments} 碎片`)
        }
        const finalSwitchDisabled = switchDisabled || (!r.active && r.cost > 0 && state.fragments < r.cost)
        actionButtons.push(
          `<button class="yxh-btn yxh-btn-primary" data-forge-id="${escapeHtml(r.id)}" data-emitter="${escapeHtml(platKey)}" data-board="${escapeHtml(fixedP)}" ${finalSwitchDisabled ? `disabled title="${escapeHtml(switchReason)}"` : ''}>${escapeHtml(switchLabel)}</button>`
        )

        // Expand slot button (optional, provided by backend)
        if (r.expand) {
          if (r.expand.maxed) {
            actionButtons.push(
              `<button class="yxh-btn" data-expand-slot="${escapeHtml(platKey)}" disabled>${escapeHtml(r.expand.label ?? '已满槽')}</button>`
            )
          } else {
            const expCost = r.expand.cost ?? 0
            const expReason = formatActionReason(r.expand.disabledReason, expCost, state.fragments, '扩槽碎片不足')
            const expLabel = r.expand.label ?? (expCost > 0 ? `扩槽 +1 · ${expCost}碎片` : '扩槽 +1')
            if (expReason) {
              limits.push(expReason)
            }
            actionButtons.push(
              `<button class="yxh-btn yxh-btn-warn" data-expand-slot="${escapeHtml(platKey)}" ${expReason ? `disabled title="${escapeHtml(expReason)}"` : ''}>${escapeHtml(expLabel)}</button>`
            )
          }
        }

        // Upgrade weapon button (optional, provided by backend)
        if (r.upgrade) {
          if (r.upgrade.maxed) {
            actionButtons.push(
              `<button class="yxh-btn" data-upgrade-weapon="${escapeHtml(platKey)}" disabled>${escapeHtml(r.upgrade.label ?? '已满级')}</button>`
            )
          } else {
            const upgCost = r.upgrade.cost ?? 0
            const upgReason = formatActionReason(r.upgrade.disabledReason, upgCost, state.fragments, '升级碎片不足')
            const upgLabel = r.upgrade.label ?? (upgCost > 0 ? `升级 · ${upgCost}碎片` : '升级')
            if (upgReason) {
              limits.push(upgReason)
            }
            actionButtons.push(
              `<button class="yxh-btn yxh-btn-warn" data-upgrade-weapon="${escapeHtml(platKey)}" ${upgReason ? `disabled title="${escapeHtml(upgReason)}"` : ''}>${escapeHtml(upgLabel)}</button>`
            )
          }
        }
      }

      const uniqueLimits = [...new Set(limits)]
      const limitHtml = uniqueLimits.length
        ? `<div class="yxh-shop-limits">${uniqueLimits.map(l => `<span class="yxh-limit-tag warn">${escapeHtml(l)}</span>`).join('')}</div>`
        : ''

      const detailLines: string[] = []
      if (pDef?.desc) detailLines.push(sanitizePlayerDesc(pDef.desc))
      if (returnedChipNames.length) detailLines.push(`切换后将退回背包：${returnedChipNames.join('、')}`)
      if (!isOwned) {
        const unlockCost = r.unlock?.cost ?? r.cost
        detailLines.push(`解锁价格：${unlockCost} 遗产碎片（当前余额 ${state.fragments}）`)
      } else if (r.cost > 0) {
        detailLines.push(`实际价格：${r.cost} 遗产碎片`)
      } else {
        detailLines.push('已拥有平台：免费切换，保留槽位顺序')
      }

      return `<div class="yxh-shop-row yxh-shop-plat-card ${r.active ? 'active' : ''}${!isOwned ? ' locked' : ''}" data-shop-platform="${escapeHtml(platKey)}">
                <div class="yxh-shop-info">
                  <div class="yxh-shop-head">
                    ${WEAPON_SPRITE_KEY[platKey] ? `<img src="${AI_SPRITE_URLS[WEAPON_SPRITE_KEY[platKey]]}" alt="" style="width:38px;height:24px;object-fit:contain;image-rendering:pixelated;vertical-align:middle;margin-right:4px;" />` : ''}
                    <span class="yxh-shop-plat-name">${escapeHtml(cleanName)}${r.active ? '（当前）' : !isOwned ? '（未解锁）' : ''}</span>
                    <span class="yxh-power-chip ${fixedP}">固定：${escapeHtml(pName)}</span>
                    <span class="yxh-slot-badge">${escapeHtml(slotLabel)}</span>
                    ${levelBadgeHtml}
                    ${diffBadges}
                  </div>
                  <div class="yxh-shop-metrics">${escapeHtml(currentStatsTxt)}</div>
                  ${nextStatsHtml}
                  ${limitHtml}
                  <details class="yxh-shop-detail"><summary>细则</summary><div class="yxh-shop-detail-body">${detailLines.map(d => escapeHtml(d)).join('<br/>')}</div></details>
                </div>
                <div class="yxh-shop-actions">${actionButtons.join('')}</div>
              </div>`
    })
    .join('')

  setModalContent(
    'shop',
    `<div class="yxh-shop-shell">
       <div class="yxh-shop-top">
         <div class="yxh-modal-title" style="margin-bottom:0;font-size:19px;">${escapeHtml(state.title ?? '废弃维修站')}</div>
         <div class="yxh-shop-meta-right">
           ${renderCurioBadges(state.ownedCurios, true)}
           <div class="yxh-shop-frag">可用遗产碎片：<strong>${state.fragments}</strong></div>
         </div>
       </div>
       <div class="yxh-shop-grid">
         <div class="yxh-panel yxh-shop-box">
           <div class="yxh-shop-sec-title" style="color:#ffd166;">${state.items.some(i => i.kind === 'chip' || i.id === 'chip') ? '补给与芯片' : '维修补给'}</div>
           ${itemsHtml || '<div style="font-size:12px;color:#7888ab;">暂无货品</div>'}
         </div>
         <div class="yxh-panel yxh-shop-box">
           <div class="yxh-shop-sec-title" style="color:#4bf2ff;">武器平台（固定供能）</div>
           ${forgeHtml || '<div style="font-size:12px;color:#7888ab;">暂无配方</div>'}
         </div>
       </div>
       <div class="yxh-shop-foot"><button id="yxh-shop-close" class="yxh-btn yxh-btn-primary">离开维修站</button></div>
     </div>`,
    true
  )

  modalLayerEl?.querySelectorAll('.yxh-shop-detail').forEach(el => {
    el.addEventListener('click', e => e.stopPropagation())
  })
  modalLayerEl?.querySelectorAll('[data-buy-id]').forEach(el => {
    el.addEventListener('click', e => {
      e.stopPropagation()
      const id = (el as HTMLElement).dataset.buyId!
      audio.playPickup()
      callbacks.onShopBuy?.(id)
    })
  })
  // Click anywhere on a supply row (outside details/button) opens inline confirm/cancel bar
  modalLayerEl?.querySelectorAll('[data-shop-item].clickable').forEach(rowEl => {
    rowEl.addEventListener('click', () => {
      const id = (rowEl as HTMLElement).dataset.shopItem!
      const item = state.items.find(i => i.id === id)
      if (!item || item.sold || item.disabledReason || state.fragments < item.cost) return
      const existing = rowEl.querySelector('.yxh-shop-confirm')
      if (existing) { existing.remove(); return }
      modalLayerEl?.querySelectorAll('.yxh-shop-confirm').forEach(n => n.remove())
      const bar = document.createElement('div')
      bar.className = 'yxh-shop-confirm'
      bar.innerHTML = `<span>花 ${item.cost} 碎片购买「${escapeHtml(item.name)}」？</span>
        <span style="display:flex;gap:5px;">
          <button class="yxh-btn yxh-btn-xs yxh-btn-warn" data-confirm-buy="${escapeHtml(id)}">确认</button>
          <button class="yxh-btn yxh-btn-xs" data-cancel-buy="1">取消</button>
        </span>`
      bar.addEventListener('click', e => e.stopPropagation())
      bar.querySelector('[data-confirm-buy]')?.addEventListener('click', () => {
        audio.playPickup()
        callbacks.onShopBuy?.(id)
      })
      bar.querySelector('[data-cancel-buy]')?.addEventListener('click', () => {
        audio.playUiClick()
        bar.remove()
      })
      rowEl.appendChild(bar)
    })
  })
  modalLayerEl?.querySelectorAll('[data-forge-id]').forEach(el => {
    el.addEventListener('click', () => {
      const h = el as HTMLElement
      audio.playUiSwap()
      callbacks.onForge?.({ emitter: h.dataset.emitter!, board: h.dataset.board!, id: h.dataset.forgeId })
    })
  })
  modalLayerEl?.querySelectorAll('[data-unlock-weapon]').forEach(el => {
    el.addEventListener('click', e => {
      e.stopPropagation()
      const h = el as HTMLElement
      const gunId = h.dataset.unlockWeapon!
      audio.playUiSwap()
      if (callbacks.onUnlockWeapon) callbacks.onUnlockWeapon(gunId)
      else callbacks.onForge?.({ emitter: h.dataset.emitter ?? gunId, board: h.dataset.board ?? powerForPlatform(gunId), id: gunId })
    })
  })
  modalLayerEl?.querySelectorAll('[data-expand-slot]').forEach(el => {
    el.addEventListener('click', e => {
      e.stopPropagation()
      const gunId = (el as HTMLElement).dataset.expandSlot!
      audio.playUiSwap()
      callbacks.onExpandSlot?.(gunId)
    })
  })
  modalLayerEl?.querySelectorAll('[data-upgrade-weapon]').forEach(el => {
    el.addEventListener('click', e => {
      e.stopPropagation()
      const gunId = (el as HTMLElement).dataset.upgradeWeapon!
      audio.playUiSwap()
      callbacks.onUpgradeWeapon?.(gunId)
    })
  })
  modalLayerEl?.querySelector('#yxh-shop-close')?.addEventListener('click', () => {
    audio.playUiClick()
    clearModal(true)
  })
}

export function openEvent(data: EventData): void {
  const optsHtml = data.options
    .map(
      o => `<button class="yxh-btn ${o.tone === 'danger' ? 'yxh-btn-danger' : o.tone === 'warn' ? 'yxh-btn-warn' : 'yxh-btn-primary'}" style="width:100%;text-align:left;padding:10px 12px;" data-event-id="${escapeHtml(o.id)}">
              <div style="font-size:14px;">${escapeHtml(o.label)}</div>
              <div style="font-size:11px;color:#c7d5f0;font-weight:400;margin-top:3px;">${escapeHtml(o.desc)}</div>
            </button>`
    )
    .join('')

  setModalContent(
    'event',
    `<div class="yxh-panel yxh-hero" style="text-align:left;align-items:stretch;">
       <h2 style="margin:0;color:#ff90d8;text-align:center;">${escapeHtml(data.title)}</h2>
       <p style="text-align:center;">${escapeHtml(data.desc)}</p>
       <div style="display:flex;flex-direction:column;gap:8px;width:100%;">${optsHtml}</div>
     </div>`,
    true
  )

  modalLayerEl?.querySelectorAll('[data-event-id]').forEach(el => {
    el.addEventListener('click', () => {
      audio.playUiClick()
      clearModal(true)
      callbacks.onEventPick?.((el as HTMLElement).dataset.eventId!)
    })
  })
}

export function showStartScreen(meta?: StartMeta): void {
  setModalContent(
    'start',
    `<div style="position:fixed;inset:0;background:radial-gradient(ellipse at center,rgba(14,10,28,0.45) 0%,rgba(8,6,18,0.82) 100%),url('${AI_SPRITE_URLS.titleKeyArt}') center/cover no-repeat;display:flex;align-items:center;justify-content:center;z-index:1;">
       <div class="yxh-panel yxh-hero" style="background:rgba(16,13,32,0.78);backdrop-filter:blur(4px);box-shadow:0 16px 48px rgba(0,0,0,0.55);">
         <img class="yxh-avatar" src="${PLAYER_AVATAR_DATA_URL}" alt="露娜" style="width:68px;height:68px;" />
         <h1>${escapeHtml(meta?.title ?? '遗星回路')}</h1>
         <p>${escapeHtml(meta?.subtitle ?? '平台决定射速、供能与槽位 · 攻击芯片自由组合与嵌套回流 · 挑战泰坦巨兽')}</p>
         <div class="yxh-start-actions">
           <button id="yxh-start-btn" class="yxh-btn yxh-btn-primary" style="font-size:16px;padding:10px 30px;">开始探索</button>
           <button id="yxh-codex-btn" class="yxh-btn" style="font-size:16px;padding:10px 26px;">图鉴</button>
         </div>
         <div style="font-size:11px;color:#8fa5d4;">${escapeHtml(meta?.hint ?? 'WASD 移动 · 鼠标瞄准 · 左键开火 · R 换弹/排热 · SPACE 冲刺 · TAB 重组芯片 · E 交互')}</div>
       </div>
     </div>`,
    true
  )
  modalLayerEl?.querySelector('#yxh-start-btn')?.addEventListener('click', () => {
    audio.unlock()
    audio.playUiClick()
    clearModal(true)
    callbacks.onStart?.()
  })
  modalLayerEl?.querySelector('#yxh-codex-btn')?.addEventListener('click', () => {
    audio.unlock()
    audio.playUiClick()
    callbacks.onOpenCodex?.()
  })
}

export function openCodex(data: CodexData, initialTab: 'chips' | 'curios' = 'chips'): void {
  const unlockedChips = new Set(data.chips)
  const unlockedCurios = new Set(data.curios)
  const chipList = Object.values(CHIP_DEFS).sort((a, b) => a.order - b.order)
  const chipCount = chipList.filter(c => unlockedChips.has(c.id)).length
  const curioCount = CURIOS.filter(c => unlockedCurios.has(c.id)).length
  let tab: 'chips' | 'curios' = initialTab

  const renderCards = (): string => {
    if (tab === 'chips') {
      return chipList.map(def => {
        if (!unlockedChips.has(def.id)) {
          return `<div class="yxh-codex-card locked" data-codex-item="chip:${escapeHtml(def.id)}" data-unlocked="0">
                    <div class="yxh-codex-icon locked">?</div>
                    <div class="yxh-codex-info"><div class="yxh-codex-locked-text">未解锁</div></div>
                  </div>`
        }
        const key = CHIP_SPRITE_KEY[def.id]
        const imgUrl = key ? AI_SPRITE_URLS[key] : ''
        const kindTag = def.kind === 'emit' && def.id === 'refire' ? '再次开火' : KIND_LABEL[def.kind]
        return `<div class="yxh-codex-card unlocked" style="--codex-accent:${escapeHtml(def.color)};" data-codex-item="chip:${escapeHtml(def.id)}" data-unlocked="1">
                  <div class="yxh-codex-icon">${imgUrl ? `<img src="${imgUrl}" alt="${escapeHtml(def.name)}" />` : '?'}</div>
                  <div class="yxh-codex-info">
                    <div class="yxh-codex-name-row">
                      <span class="yxh-codex-name" style="color:${escapeHtml(def.color)};">${escapeHtml(def.name)}</span>
                      <span class="yxh-codex-tag">${escapeHtml(kindTag)}</span>
                    </div>
                    <div class="yxh-codex-desc">${escapeHtml(def.desc)}</div>
                  </div>
                </div>`
      }).join('')
    }

    return CURIOS.map(def => {
      if (!unlockedCurios.has(def.id)) {
        return `<div class="yxh-codex-card locked" data-codex-item="curio:${escapeHtml(def.id)}" data-unlocked="0">
                  <div class="yxh-codex-icon locked">?</div>
                  <div class="yxh-codex-info"><div class="yxh-codex-locked-text">未解锁</div></div>
                </div>`
      }
      const key = CURIO_SPRITE_KEY[def.id]
      const imgUrl = key ? AI_SPRITE_URLS[key] : (CURIO_ICON_URLS[def.id] ?? '')
      return `<div class="yxh-codex-card unlocked" style="--codex-accent:${escapeHtml(def.color)};" data-codex-item="curio:${escapeHtml(def.id)}" data-unlocked="1">
                <div class="yxh-codex-icon">${imgUrl ? `<img src="${imgUrl}" alt="${escapeHtml(def.name)}" />` : '?'}</div>
                <div class="yxh-codex-info">
                  <div class="yxh-codex-name-row">
                    <span class="yxh-codex-name" style="color:${escapeHtml(def.color)};">${escapeHtml(def.name)}</span>
                    <span class="yxh-codex-tag">奇物</span>
                  </div>
                  <div class="yxh-codex-desc">${escapeHtml(def.desc)}</div>
                </div>
              </div>`
    }).join('')
  }

  const render = (): void => {
    setModalContent(
      'codex',
      `<div class="yxh-codex-backdrop">
         <div class="yxh-panel yxh-codex-panel">
           <div class="yxh-codex-head">
             <div class="yxh-codex-title-wrap">
               <h2>图鉴</h2>
               <span class="yxh-codex-progress">芯片 ${chipCount}/${chipList.length} · 奇物 ${curioCount}/${CURIOS.length}</span>
             </div>
             <button id="yxh-codex-close" class="yxh-btn">返回</button>
           </div>
           <div class="yxh-codex-tabs">
             <button class="yxh-btn yxh-codex-tab ${tab === 'chips' ? 'active' : ''}" data-codex-tab="chips">芯片 (${chipCount}/${chipList.length})</button>
             <button class="yxh-btn yxh-codex-tab ${tab === 'curios' ? 'active' : ''}" data-codex-tab="curios">奇物 (${curioCount}/${CURIOS.length})</button>
           </div>
           <div class="yxh-codex-grid">${renderCards()}</div>
         </div>
       </div>`,
      true
    )
    modalLayerEl?.querySelector('#yxh-codex-close')?.addEventListener('click', () => {
      audio.playUiClick()
      callbacks.onCloseCodex?.()
    })
    modalLayerEl?.querySelectorAll('[data-codex-tab]').forEach(el => {
      el.addEventListener('click', () => {
        const next = (el as HTMLElement).dataset.codexTab as 'chips' | 'curios'
        if (next === tab) return
        audio.playUiClick()
        tab = next
        render()
      })
    })
  }

  render()
}

export function showEndScreen(summary: EndSummary): void {
  const mins = summary.timeSec ? `${Math.floor(summary.timeSec / 60)}分${Math.floor(summary.timeSec % 60)}秒` : '未记录'
  setModalContent(
    'end',
    `<div class="yxh-panel yxh-hero">
       <h1 style="color:${summary.victory ? '#6dfcb5' : '#ff6b8f'};">${summary.victory ? '远古泰坦已击破' : '信号中断'}</h1>
       <p>
         抵达星域：第 ${summary.chapter ?? 1} 章 第 ${(summary.roomIndex ?? 0) + 1} 间<br/>
         使用武器：${escapeHtml(summary.weaponName ?? '未知')}<br/>
         用时：${mins} · 过载次数：${summary.overloadCount ?? 0} · 种子：${summary.seed ?? 0}
         ${summary.notes ? `<br/>${escapeHtml(summary.notes)}` : ''}
       </p>
       ${summary.curios?.length ? `<div class="yxh-end-curios"><span style="font-size:12px;color:#b8c7e6;">获得奇物：</span>${renderCurioBadges(summary.curios, true)}</div>` : ''}
       <button id="yxh-restart-btn" class="yxh-btn yxh-btn-primary" style="font-size:15px;padding:9px 26px;">重新出击</button>
     </div>`,
    true
  )
  modalLayerEl?.querySelector('#yxh-restart-btn')?.addEventListener('click', () => {
    audio.playUiClick()
    clearModal(true)
    callbacks.onRestart?.()
  })
}
