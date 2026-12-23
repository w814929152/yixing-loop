import type {AssemblySnapshot, Chip, Slots, WarningZone} from '../contracts'
import {powerForPlatform} from '../contracts'
import {
  createRoom, finishRoom, stepWorld, renderWorld, VIEWPORT_W, VIEWPORT_H,
  type WorldRoom, type WorldRenderView, type DoorOption, type RenderPlayer, type RenderEnemy,
  type RenderProjectile, type RenderPickup, type RenderBoss,
} from '../world/index'
import {
  initUI, openAssembly, updateHud, openRewardDraft, openShop, showStartScreen, openCodex, showEndScreen, showBanner, isModalOpen,
  type UICallbacks, type RewardOption, type ShopState, type HudState, type ShopItem, type ForgeOption, type UIHandle,
} from '../ui/index'
import {fx} from '../fx/index'
import {audio, type WeaponSoundKind} from '../audio/index'
import {CombatSim} from './sim'
import {
  CHAPTERS, createRun, applyFixedDrops, rollRewardsForRoom, rerollRewards, takeReward, forgeRun, forgeCombos, currentWeapon,
  currentPower, weaponLabel, chapterInfo, resizeSlotsForPlatform, previewPlatformSlots, validateCommitLoadout, advanceChapter, type RunState,
  growthOf, currentSlotCount, unlockWeapon, expandWeaponSlot, upgradeWeapon, refillRoomEnergy,
} from './run'
import {assemblySnapshot, commitAssembly, BAG_CAPACITY} from '../core/inventory'
import {loadCodex, unlockCodexChips, unlockCodexCurios} from '../core/codex'
import {createTrialRoom, TRIAL_ROOM_ID} from './trialRoom'
import {makeChip, CHIP_DEFS, CHIP_IDS, FIRST_CHAPTER_IDS} from '../content/chips'
import {POWER_BY_ID, POWERS, WEAPON_BY_ID, WEAPONS, type GunId, type PowerId} from '../content/weapons'
import {compileLoadout} from '../core/chips'
import {CURIOS} from '../content/curios'
import {FIXED_DT} from './types'
import type {FxEvent, InputFrame} from './types'
import {hashSeed} from '../core/rng'
import {rollRewardOptions} from '../core/rewards'
import {pickWaveModes, wavesForRoom} from './waves'
import {
  effectiveWeapon, weaponSlotCount, maxSlotCount, weaponUpgradePreview, MAX_WEAPON_LEVEL,
  UNLOCK_COST, expandCost, upgradeCost,
} from '../content/growth'

export {wavesForRoom} from './waves'

const WEAPON_SOUND: Record<string, WeaponSoundKind> = {
  spark: 'rapid', dawn: 'shotgun', void: 'rail', spin: 'disc',
}

import {CROP_TOP} from '../world/templates'
import {roomCamera, drawDirections} from './camera'

const KIND_CATEGORY: Record<string, string> = {
  emit: '发射芯片', mod: '修饰芯片', trigger: '触发芯片', loop: '回流芯片',
}

function toRewardOption(id: string, run: RunState): RewardOption {
  if (id === 'fragments') {
    return {id, category: '遗产碎片', name: '遗产碎片 ×2', desc: '用于维修站合成与兑换。', color: '#fbbf24', icon: '◈'}
  }
  const d = CHIP_DEFS[id]
  if (!d) return {id, category: '芯片', name: id, desc: '', color: '#94a3b8', icon: '✦'}
  const equipped = run.slots.filter(c => c?.id === id).length
  const stored = run.bag.filter(c => c.id === id).length
  const stock = [equipped && '已装 ' + equipped, stored && '背包 ' + stored].filter(Boolean).join(' · ')
  const kind = id === 'refire' ? '再次执行' : KIND_CATEGORY[d.kind]
  const category = kind + ' · ' + (stock || '尚未持有')
  return {id, category, name: d.name, desc: d.desc, color: d.color, icon: d.kind === 'loop' ? '↺' : d.kind === 'trigger' ? '⚡' : d.kind === 'mod' ? '✧' : '✦'}
}

function distPointSeg(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1
  const dy = y2 - y1
  const len2 = dx * dx + dy * dy
  if (len2 <= 1e-6) return Math.hypot(px - x1, py - y1)
  let t = ((px - x1) * dx + (py - y1) * dy) / len2
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t))
}

/**
 * 游戏总控：DOM 输入、固定步长循环、局内流程（星门/奖励/维修站/试射/死亡/通关）、
 * 战斗模拟、世界层与 UI 的接线。
 */
export class Game {
  readonly canvas: HTMLCanvasElement
  readonly host: HTMLElement
  private ctx: CanvasRenderingContext2D
  private ui: UIHandle

  private run: RunState | null = null
  private room: WorldRoom | null = null
  private trialVisualRoom: WorldRoom | null = null
  private sim: CombatSim | null = null
  private trialSim: CombatSim | null = null
  private trialDraft: AssemblySnapshot | null = null

  private mode: 'title' | 'playing' | 'dead' | 'victory' = 'title'
  private paused = true
  private awaiting: null | {kind: 'reward'} | {kind: 'shop'} = null
  private clearedHandled = false
  private shopSold = new Set<string>()
  private pendingShopTrial = false

  private keys = new Set<string>()
  private mouse = {x: VIEWPORT_W / 2, y: VIEWPORT_H / 2, down: false}
  private autoAim = false
  private muted = false
  private dashQueued = false
  private ventQueued = false
  private lastReloading = false
  private lastOverheated = false
  private heatWarned = false
  private playerMoving = false

  private acc = 0
  private lastTs = 0
  private raf = 0
  private hudTimer = 0
  private hudSig = ''
  private noticeCooldown = 0
  private destroyers: (() => void)[] = []
  private debugLog: {seed: number; chapter: number; index: number; title: string; ms: number; kills: number; weapon: string; overloads: number}[] = []

  constructor(canvas: HTMLCanvasElement, host: HTMLElement) {
    this.canvas = canvas
    this.host = host
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D context unavailable')
    this.ctx = ctx
    canvas.width = VIEWPORT_W
    canvas.height = VIEWPORT_H

    const callbacks: UICallbacks = {
      onStart: () => this.startNewRun(),
      onOpenCodex: () => this.openCodexScreen(),
      onCloseCodex: () => this.showTitleScreen(),
      onRestart: () => this.startNewRun(),
      onCommit: (snap) => this.handleCommit(snap),
      onCancel: () => { /* 取消由 UI 保留原布局；战斗恢复由 onPauseChange 处理 */ },
          onTrial: (slots, context) => this.startTrial(slots, context),
      onCloseTrial: () => this.closeTrial(),
      onRewardPick: (id) => this.handleRewardPick(id),
      onRewardReroll: () => this.handleRewardReroll(),
      onForge: (parts) => this.handleForge(parts),
      onShopBuy: (id) => this.handleShopBuy(id),
      onUnlockWeapon: (gunId) => this.handleUnlockWeapon(gunId as GunId),
      onExpandSlot: (gunId) => this.handleExpandSlot(gunId as GunId),
      onUpgradeWeapon: (gunId) => this.handleUpgradeWeapon(gunId as GunId),
      onEventPick: (id) => this.handleEventPick(id),
      onPauseChange: (p) => this.handlePauseChange(p),
      onToggleMute: () => this.handleToggleMute(),
      onToggleAutoAim: () => this.handleToggleAutoAim(),
    }
    this.ui = initUI(host, callbacks)
    this.muted = audio.isMuted()

    this.bindEvents()
    this.mode = 'title'
    this.paused = true
    this.showTitleScreen()
    this.lastTs = performance.now()
    this.raf = requestAnimationFrame(this.frame)
  }

  private showTitleScreen(): void {
    this.mode = 'title'
    this.paused = true
    showStartScreen({
      title: '遗星回路',
      subtitle: '收集远古科技碎片 · 合成武器 · 自由镶嵌与循环嵌套芯片 · 挑战泰坦巨兽',
      hint: 'WASD 移动 · 鼠标瞄准 · 左键射击 · SPACE 冲刺 · TAB 重组芯片 · J 自动瞄准 · E 交互',
    })
  }

  private openCodexScreen(): void {
    this.mode = 'title'
    this.paused = true
    openCodex(loadCodex())
  }

  private syncCodexFromRun(run: RunState): void {
    const chipIds: string[] = []
    for (const c of run.slots) {
      if (c?.id && !c.id.startsWith('__borrowed_')) chipIds.push(c.id)
    }
    for (const c of run.bag) {
      if (c?.id && !c.id.startsWith('__borrowed_')) chipIds.push(c.id)
    }
    if (chipIds.length) unlockCodexChips(chipIds)
    if (run.curios.length) unlockCodexCurios(run.curios)
  }

  destroy(): void {
    cancelAnimationFrame(this.raf)
    for (const d of this.destroyers) d()
    this.destroyers.length = 0
    this.disposeSims()
    this.ui.destroy()
  }

  // ── 输入绑定 ─────────────────────────────────────────────────
  private bindEvents(): void {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
      if (isModalOpen()) return
      if (this.mode !== 'playing') return
      if (k === 'Tab') {
        e.preventDefault()
        if (this.trialSim) this.exitTrialToAssembly()
        else this.openAssemblyEditor()
        return
      }
      if (k === 'Escape') {
        if (this.trialSim) { e.preventDefault(); this.exitTrialToAssembly(); return }
        this.setPaused(!this.paused)
        return
      }
      if (k === ' ') {
        e.preventDefault()
        if (!this.paused) this.dashQueued = true
        return
      }
      if (k === 'j') { this.handleToggleAutoAim(); return }
      if (k === 'e') { this.tryInteractDoor(); return }
      if (k === 'r') {
        e.preventDefault()
        if (!this.paused) this.ventQueued = true
        return
      }
      if (k === 'p') { this.setPaused(!this.paused); return }
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        if (!this.paused) this.keys.add(k)
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
      this.keys.delete(k)
    }
    const onBlur = () => {
      this.keys.clear()
      this.mouse.down = false
    }
    const onMouseMove = (e: MouseEvent) => {
      const rect = this.canvas.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      this.mouse.x = ((e.clientX - rect.left) / rect.width) * VIEWPORT_W
      this.mouse.y = ((e.clientY - rect.top) / rect.height) * VIEWPORT_H
    }
    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return
      if (isModalOpen() || this.paused || this.mode !== 'playing') return
      this.mouse.down = true
      audio.unlock()
    }
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) this.mouse.down = false
    }
    const onContext = (e: Event) => e.preventDefault()

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    window.addEventListener('mousemove', onMouseMove)
    this.canvas.addEventListener('mousedown', onMouseDown)
    window.addEventListener('mouseup', onMouseUp)
    this.canvas.addEventListener('contextmenu', onContext)
    this.destroyers.push(() => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('mousemove', onMouseMove)
      this.canvas.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('mouseup', onMouseUp)
      this.canvas.removeEventListener('contextmenu', onContext)
    })
  }

  private setPaused(p: boolean): void {
    this.paused = p
    if (p) { this.keys.clear(); this.mouse.down = false }
    this.refreshHud(true)
  }

  private handlePauseChange(paused: boolean): void {
    this.paused = paused
    if (paused) { this.keys.clear(); this.mouse.down = false }
    if (!paused && this.awaiting?.kind === 'shop') {
      this.awaiting = null
      if (this.pendingShopTrial) {
        this.pendingShopTrial = false
        this.startTrial(this.run!.slots)
      } else {
        this.advanceToNextRoom()
      }
      return
    }
    this.refreshHud(true)
  }

  private handleToggleMute(): void {
    audio.toggleMute()
    this.muted = audio.isMuted()
    showBanner(this.muted ? '已静音' : '音效开启', 'info')
    this.refreshHud(true)
  }

  private handleToggleAutoAim(): void {
    this.autoAim = !this.autoAim
    showBanner(this.autoAim ? '自动瞄准：开（J 切换）' : '自动瞄准：关（J 切换）', 'info')
    this.refreshHud(true)
  }

  // ── 局 / 房间 ────────────────────────────────────────────────
  private disposeSims(): void {
    this.sim?.dispose()
    this.sim = null
    this.trialSim?.dispose()
    this.trialSim = null
  }

  private startNewRun(): void {
    let seed: number
    const params = new URLSearchParams(window.location.search)
    const urlSeed = params.get('seed')
    const n = urlSeed ? Number(urlSeed) : NaN
    if (Number.isFinite(n)) seed = n >>> 0
    else seed = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0
    const retry = this.mode === 'dead' ? this.run : null
    this.run = createRun(seed, 1, retry ?? undefined)
    // 先记录开局初始芯片/奇物，避免 ?allchips=1 调试辅助污染正常图鉴进度
    this.syncCodexFromRun(this.run)
    // 评审/试射辅助：?allchips=1（或 ?chips=all）开局即把 16 枚芯片全部放入背包，
    // 方便现场任选多因子、自由拆装、非预设组合试射；正常流程不受影响。
    if (params.get('allchips') === '1' || params.get('chips') === 'all') {
      for (const id of CHIP_IDS) this.run.bag.push(makeChip(id))
      // 评审辅助：同时解锁全部枪械与供能组件，方便现场任意换枪/换供能试射
      for (const g of WEAPONS) if (!this.run.forge.ownedGuns.includes(g.id)) this.run.forge.ownedGuns.push(g.id)
    }
    this.mode = 'playing'
    this.awaiting = null
    this.trialDraft = null
    this.shopSold.clear()
    this.autoAim = false
    this.clearedHandled = false
    this.startRoom(0)
  }

  private startRoom(index: number): void {
    const run = this.run
    if (!run) return
    this.disposeSims()
    this.trialVisualRoom = null
    this.trialDraft = null
    this.awaiting = null
    this.clearedHandled = false
    this.acc = 0
    this.dashQueued = false
    this.ventQueued = false
    this.lastReloading = false
    this.lastOverheated = false
    this.heatWarned = false
    this.mouse.down = false
    this.keys.clear()

    run.roomIndex = index
    run.rerollsThisRoom = 0
    run.rewardOptions = null
    run.rewardTaken = false
    // 18:31 修复：进新房间时供能按当前平台成长后的满容量补满（不再继承上一房余量）；生命保持 run.hp。
    refillRoomEnergy(run)

    const room = createRoom(run.seed, run.chapter, index) as WorldRoom
    this.room = room
    const waveTotal = wavesForRoom(index, room.isBossRoom, room.enemies?.length ?? 0)
    this.sim = new CombatSim({
      room, roomId: room.roomId, mode: 'battle', weaponId: run.forge.gunId, slots: run.slots,
      weaponLevel: growthOf(run, run.forge.gunId).level, weaponSlotTier: growthOf(run, run.forge.gunId).slotTier,
      curios: run.curios, seed: hashSeed(run.seed, 'room', index),
      waveTotal,
      waveModes: pickWaveModes(run.seed, run.chapter, index, room.isBossRoom, waveTotal),
      player: {
        x: room.spawn.x, y: room.spawn.y, hp: run.hp, maxHp: run.maxHp, energy: run.energy, maxEnergy: run.maxEnergy,
        lastWalkX: room.spawn.x, lastWalkY: room.spawn.y,
      },
    })
    fx.clear()
    this.paused = false
    showBanner(`${chapterInfo(run.chapter).name} · ${String(index + 1).padStart(2, '0')} ${room.title}`, room.isBossRoom ? 'boss' : 'info')
    this.refreshHud(true)
  }

  private syncRunFromSim(sim: CombatSim): void {
    const run = this.run
    if (!run) return
    run.hp = Math.max(1, Math.round(sim.player.hp))
    run.energy = Math.round(sim.player.energy)
    run.kills += sim.counters.kills
    run.elapsedMs += sim.counters.elapsedMs
    run.totalCasts += sim.counters.casts
    run.totalShots += sim.counters.shots
    run.totalOverloads += sim.counters.overloads
    run.totalLoops += sim.counters.loops
    run.roomsCleared += 1
  }

  private onRoomCleared(): void {
    const run = this.run
    const sim = this.sim
    const room = this.room
    if (!run || !sim || !room) return
    this.clearedHandled = true
    this.syncRunFromSim(sim)
    this.recordRoom(sim)
    finishRoom(room)
    audio.playRoomClear()
    const msgs = applyFixedDrops(run)
    this.syncCodexFromRun(run)
    if (msgs.length) showBanner(msgs[0], 'ok')
    if (room.isBossRoom) {
      // 第 1、2 章击败泰坦后解锁北侧「下一章」星门，由玩家靠近按 E 进入下一章；第 3 章后直接总通关结算。
      if (run.chapter < CHAPTERS.length) {
        showBanner(`泰坦已击破！靠近北侧星门按 E 进入第 ${run.chapter + 1} 章`, 'boss')
        this.refreshHud(true)
        return
      }
      this.onVictory()
      return
    }
    if (msgs.length > 1) showBanner(msgs.join(' · '), 'ok')
    this.refreshHud(true)
  }

  private onVictory(): void {
    const run = this.run
    if (!run) return
    run.finished = true
    run.won = true
    this.mode = 'victory'
    this.paused = true
    this.mouse.down = false
    this.keys.clear()
    showEndScreen({
      victory: true, timeSec: Math.round(run.elapsedMs / 1000), chapter: run.chapter, roomIndex: run.roomIndex,
      seed: run.seed, overloadCount: run.totalOverloads, weaponName: weaponLabel(run),
      curios: [...run.curios],
      notes: `击杀 ${run.kills} · 构筑：${run.slots.filter(Boolean).map(c => c!.name).join(' → ') || '裸枪'}`,
    })
  }

  private onPlayerDeath(): void {
    const run = this.run
    const sim = this.sim
    if (!run || !sim) return
    run.finished = true
    this.mode = 'dead'
    this.paused = true
    this.mouse.down = false
    this.keys.clear()
    run.kills += sim.counters.kills
    run.elapsedMs += sim.counters.elapsedMs
    run.totalOverloads += sim.counters.overloads
    this.recordRoom(sim)
    showEndScreen({
      victory: false, timeSec: Math.round(run.elapsedMs / 1000), chapter: run.chapter, roomIndex: run.roomIndex,
      seed: run.seed, overloadCount: run.totalOverloads, weaponName: weaponLabel(run),
      curios: [...run.curios],
      notes: `倒在：${this.room?.title ?? ''} · 击杀 ${run.kills} · 重开保留枪械解锁、等级和扩槽，剩余碎片清零`,
    })
  }

  private advanceToNextRoom(nextIndex?: number): void {
    const run = this.run
    if (!run) return
    this.awaiting = null
    const next = nextIndex ?? run.roomIndex + 1
    if (next >= run.roomCount) {
      run.roomIndex = run.roomCount - 1
      this.onVictory()
      return
    }
    this.startRoom(next)
  }

  /** 调试记录：随机种子、房间、耗时（内存 + 可选 localStorage；存储不可用时静默忽略）。 */
  private recordRoom(sim: CombatSim): void {
    const run = this.run
    if (!run || !this.room) return
    this.debugLog.push({
      seed: run.seed, chapter: run.chapter, index: run.roomIndex, title: this.room.title,
      ms: Math.round(sim.counters.elapsedMs), kills: sim.counters.kills, weapon: run.forge.gunId,
      overloads: sim.counters.overloads,
    })
    if (this.debugLog.length > 64) this.debugLog.shift()
    try {
      window.localStorage.setItem('yixing:last-run-log', JSON.stringify(this.debugLog.slice(-24)))
    } catch { /* 隐私模式 / file:// 下存储不可用：只保留内存 */ }
  }

  getDebugLog() {
    return this.debugLog.slice()
  }

  // ── 星门 / 奖励 / 商店 ──────────────────────────────────────
  private tryInteractDoor(): void {
    const sim = this.sim
    const room = this.room
    if (!sim || !room || this.trialSim || this.mode !== 'playing' || !sim.isCleared()) return
    if (this.awaiting) return
    let best: DoorOption | null = null
    let bestD = 48
    for (const d of room.doorOptions) {
      if (!d.unlocked) continue
      const dd = Math.hypot(d.x - sim.player.x, d.y - sim.player.y)
      if (dd < bestD) { bestD = dd; best = d }
    }
    if (!best) { showBanner('靠近已解锁的星门，再按 E 进入', 'info'); return }
    audio.playUiClick()
    this.enterDoor(best)
  }

  private enterDoor(door: DoorOption): void {
    const run = this.run
    if (!run) return
    switch (door.kind) {
      case 'event':
      case 'chip': {
        const opts = rollRewardsForRoom(run)
        this.awaiting = {kind: 'reward'}
        const label = door.kind === 'event' ? '事件遗赠' : door.label
        openRewardDraft(opts.map(id => toRewardOption(id, run)), {title: `${label} · 三选一`, canReroll: run.rerollsThisRoom < 1})
        break
      }
      case 'fragment': {
        run.fragments += 2
        audio.playPickup()
        showBanner('遗产碎片 ×2', 'ok')
        this.advanceToNextRoom(door.nextIndex)
        break
      }
      case 'relic': {
        const curio = this.pickCurio()
        if (curio) {
          run.curios.push(curio.id)
          this.syncCodexFromRun(run)
          showBanner(`奇物「${curio.name}」 · ${curio.tagline}`, 'ok')
        } else {
          showBanner('已收集全部奇物 · 获得遗产碎片 ×1', 'info')
          run.fragments += 1
        }
        audio.playPickup()
        this.advanceToNextRoom(door.nextIndex)
        break
      }
      case 'shop': {
        this.shopSold.clear()
        this.awaiting = {kind: 'shop'}
        openShop(this.buildShopState())
        break
      }
      case 'next_chapter': {
        if (advanceChapter(run)) {
          const nextInfo = chapterInfo(run.chapter)
          showBanner(`第 ${run.chapter} 章 · ${nextInfo.name} —— ${nextInfo.tagline}`, 'boss')
          this.startRoom(0)
        } else {
          this.onVictory()
        }
        break
      }
      case 'boss':
      default: {
        this.advanceToNextRoom(door.nextIndex)
        break
      }
    }
  }

  private pickCurio() {
    const run = this.run
    if (!run) return null
    const pool = CURIOS.filter(c => !run.curios.includes(c.id))
    if (!pool.length) return null
    const r = hashSeed(run.seed, 'relic', run.roomIndex)
    return pool[r % pool.length]
  }

  private handleRewardPick(id: string): void {
    const run = this.run
    if (!run) return
    const res = takeReward(run, id)
    if (!res.ok) { showBanner(res.message, 'warn'); return }
    this.syncCodexFromRun(run)
    showBanner(res.message, 'ok')
    audio.playPickup()
    this.awaiting = null
    this.advanceToNextRoom()
  }

  private handleRewardReroll(): void {
    const run = this.run
    if (!run || this.awaiting?.kind !== 'reward') return
    const opts = rerollRewards(run)
    if (!opts) return
    openRewardDraft(opts.map(id => toRewardOption(id, run)), {title: '芯片门 · 三选一', canReroll: run.rerollsThisRoom < 1})
  }

  private handleEventPick(_id: string): void {
    // 首章不使用事件面板；保留回调以兼容 UI
    this.advanceToNextRoom()
  }

  private buildShopState(): ShopState {
    const run = this.run!
    // Day3：保留低价维修；随机芯片/供能补给让位给成长（解锁 / 扩槽 / 升级）。
    const items: ShopItem[] = [
      {id: 'heal', name: '应急修复', desc: '回复 30 点生命。', cost: 2, sold: this.shopSold.has('heal'), disabledReason: run.hp >= run.maxHp ? '生命已满' : undefined, kind: 'heal'},
    ]
    const recipes: ForgeOption[] = WEAPONS.map(base => {
      const gun = base.id
      const g = growthOf(run, gun)
      const w = effectiveWeapon(gun, g)
      const owned = run.forge.ownedGuns.includes(gun)
      const active = run.forge.gunId === gun
      const powerId = powerForPlatform(gun)
      const pDef = POWER_BY_ID[powerId]
      const cap = powerId === 'magazine' ? w.magSize : w.capacity
      const preview = weaponUpgradePreview(gun, g)
      const expCost = expandCost(g)
      const upCost = upgradeCost(g)
      const unlockCost = UNLOCK_COST[gun]
      const recipe: ForgeOption = {
        id: gun, name: w.name, emitter: gun, board: powerId,
        desc: `[${w.tagline}] 固定供能：${pDef.name} — ${w.desc} ${pDef.desc}`,
        cost: owned ? 0 : unlockCost, canForge: owned, owned, active,
        slotCount: w.slotCount, maxSlots: maxSlotCount(gun), level: g.level, maxLevel: MAX_WEAPON_LEVEL,
        currentStatsText: preview.currentStatsText, nextStatsText: preview.nextStatsText,
        maxCapacity: cap, intervalMs: w.intervalMs,
      }
      if (!owned) {
        recipe.unlock = {cost: unlockCost}
      } else {
        recipe.expand = expCost === null ? {maxed: true} : {cost: expCost, previewText: `${w.slotCount} 槽 → ${w.slotCount + 1} 槽`}
        recipe.upgrade = upCost === null ? {maxed: true} : {cost: upCost, previewText: preview.nextStatsText}
      }
      return recipe
    })
    return {fragments: run.fragments, currentSlots: run.slots, bagFree: BAG_CAPACITY - run.bag.length, items, recipes, ownedCurios: [...run.curios], title: '废弃维修站 · 平台成长（固定供能）'}
  }

  private handleForge(parts: {emitter: string; board: string; id?: string}): void {
    const run = this.run
    if (!run || this.awaiting?.kind !== 'shop') return
    // 当前武器的「试射」按钮：关闭维修站 → 用当前构筑进试射场
    if (parts.id && (parts.id === run.forge.gunId || parts.id === `${run.forge.gunId}:${powerForPlatform(run.forge.gunId)}`)) {
      this.pendingShopTrial = true
      const btn = document.querySelector<HTMLButtonElement>('#yxh-shop-close')
      btn?.click()
      return
    }
    // v1.8：商店只合成/切换平台；供能由 powerForPlatform 固定，不读取 parts.board 选择供能
    const targetGun = (parts.emitter || parts.id) as GunId
    const targetPower = powerForPlatform(targetGun)
    if (!run.forge.ownedGuns.includes(targetGun)) { showBanner('尚未拥有该平台', 'warn'); return }
    // 空攻击保护：截断/补空后若没有任何有效攻击根（例如唯一攻击芯片在第 8 槽而目标平台只有 6 槽），
    // 必须在任何写入前拒绝——保留原平台、槽位、背包与碎片。
    const preview = previewPlatformSlots(run, targetGun, targetPower)
    if (!preview.ok) { showBanner(preview.error ?? '换平台后没有有效攻击芯片：请先移攻击芯片', 'warn'); return }
    // 换平台槽位差异：缩容时超出槽位的芯片退回背包；背包不足则整次取消耗材（不改变 forge/slots）
    const fit = resizeSlotsForPlatform(run, targetGun)
    if (!fit.ok) { showBanner(fit.error ?? '背包空间不足，已取消换平台', 'warn'); return }
    const res = forgeRun(run, targetGun)
    if (!res.ok) { showBanner(res.message, 'warn'); return }
    this.sim?.setWeapon(run.forge.gunId, growthOf(run, run.forge.gunId))
    this.sim?.setLoadout(run.slots)
    if (this.sim) {
      run.energy = Math.round(this.sim.player.energy)
      run.maxEnergy = this.sim.player.maxEnergy
    }
    showBanner(fit.moved > 0 ? `${res.message}（${fit.moved} 枚超出槽位的芯片已退回背包）` : res.message, 'ok')
    audio.playPickup()
    openShop(this.buildShopState())
  }

  private handleShopBuy(id: string): void {
    const run = this.run
    if (!run || this.awaiting?.kind !== 'shop') return
    const shop = this.buildShopState()
    const item = shop.items.find(i => i.id === id)
    if (!item || item.sold || item.disabledReason) return
    if (run.fragments < item.cost) { showBanner('遗产碎片不足', 'warn'); return }
    if (id === 'heal') {
      run.hp = Math.min(run.maxHp, run.hp + 30)
      if (this.sim) this.sim.player.hp = Math.min(this.sim.player.maxHp, this.sim.player.hp + 30)
    } else if (id === 'refill') {
      if (this.sim) {
        this.sim.player.energy = this.sim.player.maxEnergy
        this.sim.player.reloading = false
        this.sim.player.reloadMs = 0
        this.sim.player.overheated = false
        this.sim.player.coolDelayMs = 0
        run.energy = this.sim.player.energy
        run.maxEnergy = this.sim.player.maxEnergy
      }
    } else if (id === 'chip') {
      if (run.bag.length >= BAG_CAPACITY) { showBanner('背包已满', 'warn'); return }
      const rng = hashSeed(run.seed, 'shopchip', run.roomIndex, this.shopSold.size)
      const pool = run.chapter === 1 ? FIRST_CHAPTER_IDS : CHIP_IDS
      const chipId = pool[rng % pool.length]
      run.bag.push(makeChip(chipId))
      this.syncCodexFromRun(run)
      showBanner(`获得芯片：${CHIP_DEFS[chipId].name}`, 'ok')
    }
    run.fragments -= item.cost
    this.shopSold.add(id)
    audio.playPickup()
    openShop(this.buildShopState())
  }

  // ── Day3 维修站成长（解锁 / 扩槽 / 升级）──────────────────
  /** 当前平台成长变化后同步到战斗模拟：属性刷新不回满资源；槽位数组已由 run.slots 更新。 */
  private syncGrowthToSim(gun: GunId): void {
    const run = this.run
    if (!run || !this.sim) return
    if (run.forge.gunId !== gun) return
    const g = growthOf(run, gun)
    this.sim.refreshWeaponGrowth(g.level, g.slotTier)
    this.sim.setLoadout(run.slots)
    run.energy = Math.round(this.sim.player.energy)
    run.maxEnergy = this.sim.player.maxEnergy
  }

  private handleUnlockWeapon(gunId: GunId): void {
    const run = this.run
    if (!run || this.awaiting?.kind !== 'shop') return
    const res = unlockWeapon(run, gunId)
    if (!res.ok) { showBanner(res.message, 'warn'); audio.playUiClick(); return }
    showBanner(res.message, 'ok')
    audio.playPickup()
    openShop(this.buildShopState())
  }

  private handleExpandSlot(gunId: GunId): void {
    const run = this.run
    if (!run || this.awaiting?.kind !== 'shop') return
    const res = expandWeaponSlot(run, gunId)
    if (!res.ok) { showBanner(res.message, 'warn'); audio.playUiClick(); return }
    this.syncGrowthToSim(gunId)
    showBanner(res.message, 'ok')
    audio.playPickup()
    openShop(this.buildShopState())
  }

  private handleUpgradeWeapon(gunId: GunId): void {
    const run = this.run
    if (!run || this.awaiting?.kind !== 'shop') return
    const res = upgradeWeapon(run, gunId)
    if (!res.ok) { showBanner(res.message, 'warn'); audio.playUiClick(); return }
    this.syncGrowthToSim(gunId)
    showBanner(res.message, 'ok')
    audio.playPickup()
    openShop(this.buildShopState())
  }

  // ── 芯片重组 / 试射 ─────────────────────────────────────────
  private assemblyMeta(run: RunState, extra: {weaponId?: string; powerId?: PowerId; isTrial?: boolean} = {}) {
    const wid = extra.weaponId ?? run.forge.gunId
    // v1.8：供能由平台固定决定，忽略任何独立供能选择（extra.powerId 仅保留以兼容旧调用）
    const pid = powerForPlatform(wid) as PowerId
    const gun = effectiveWeapon(WEAPON_BY_ID[wid] ? wid : run.forge.gunId, growthOf(run, WEAPON_BY_ID[wid] ? wid : run.forge.gunId))
    const power = POWER_BY_ID[pid] ?? currentPower(run)
    const capText = (g: typeof gun): string => powerForPlatform(g.id) === 'magazine' ? String(g.magSize) : String(g.capacity)
    const recText = (g: typeof gun): string => powerForPlatform(g.id) === 'magazine' ? `${(g.reloadMs / 1000).toFixed(1)}s装填` : `${g.regen}/s`
    return {
      weaponId: wid, powerId: pid,
      weaponName: `${gun.name} · ${power.name}`,
      weaponAttackSummary: `${gun.tagline} — ${gun.desc}`,
      powerName: power.name,
      weapons: WEAPONS.map(base => {
        const gg = growthOf(run, base.id)
        const g = effectiveWeapon(base.id, gg)
        return {
          id: g.id, name: g.name, attackSummary: g.tagline, color: g.color, owned: run.forge.ownedGuns.includes(g.id),
          slotCount: g.slotCount, fireRateText: `${g.intervalMs}ms`, capacityText: capText(g), recoveryText: recText(g),
          maxCapacity: powerForPlatform(g.id) === 'magazine' ? g.magSize : g.capacity,
          levelText: `Lv.${gg.level}`, level: gg.level, maxLevel: MAX_WEAPON_LEVEL, maxSlots: maxSlotCount(g.id),
        }
      }),
      // 固定供能：只下发当前平台绑定的一种（只读展示，不再提供供能切换）
      powers: [{id: pid, name: power.name, rhythmSummary: `固定供能：${power.tagline}`, color: power.color, owned: true}],
      compile: compileLoadout,
      canBorrowTriple: true,
      isTrial: extra.isTrial ?? false,
      curios: [...run.curios],
    }
  }

  private openAssemblyEditor(): void {
    const run = this.run
    if (!run || this.mode !== 'playing') return
    this.mouse.down = false
    this.keys.clear()
    openAssembly({...assemblySnapshot(run), weaponId: run.forge.gunId, powerId: powerForPlatform(run.forge.gunId)}, {
      ...this.assemblyMeta(run),
      hint: '平台固定在左（供能由平台固定）。从左往右读：修饰持续作用于右侧全部适配攻击（含触发子段与独立段）；触发绑定上一段攻击，右侧为子段；回流紧接触发。无有效攻击不可提交。',
    })
  }

  private handleCommit(snapshot: AssemblySnapshot): void {
    const run = this.run
    if (!run) return
    // 先确定目标平台（面板内可切换已拥有的平台/供能），按目标平台槽数校验槽位数量与芯片守恒；
    // UI 缩容时已把超出槽位的芯片退回 draftBag、扩容时补空槽（背包不足时 UI 已取消切换）。
    const nextGun: GunId = snapshot.weaponId && run.forge.ownedGuns.includes(snapshot.weaponId as GunId) ? snapshot.weaponId as GunId : run.forge.gunId
    const nextPower: PowerId = powerForPlatform(nextGun)
    const targetSlots = currentSlotCount(run, nextGun) ?? run.slots.length
    // 剥离试射借用芯片后再校验：槽数符合目标平台（成长后）且仍有有效攻击根；不通过则不写入（原配置、背包保留）
    const validation = validateCommitLoadout(snapshot, nextGun, nextPower, growthOf(run, nextGun))
    if (!validation.ok) {
      showBanner(validation.error ?? '提交失败：槽中没有有效攻击芯片', 'warn')
      audio.playUiClick()
      this.refreshHud(true)
      return
    }
    const res = commitAssembly(run, validation.cleaned, targetSlots)
    if (!res.ok) { showBanner(res.error ?? '提交失败', 'warn'); return }
    // 面板内可切换已拥有的枪械与供能组件（保留槽位排列并重新编译适配）
    let wpChanged = false
    if (nextGun !== run.forge.gunId) {
      run.forge.gunId = nextGun
      wpChanged = true
    }
    if (this.sim) {
      if (wpChanged) {
        this.sim.setWeapon(run.forge.gunId, growthOf(run, run.forge.gunId))
        run.energy = Math.round(this.sim.player.energy)
        run.maxEnergy = this.sim.player.maxEnergy
      }
      this.sim.setLoadout(run.slots)
    }
    if (this.trialSim) this.trialSim.setLoadout(run.slots)
    showBanner(wpChanged ? '平台（含固定供能）与构筑已更新' : '构筑已更新', 'ok')
    audio.playUiSwap()
    this.refreshHud(true)
  }

  /** 深拷贝草稿快照（保留借用芯片 id/属性；作为 trialDraft 保存，后续与 UI/run 互不别名）。 */
  private cloneDraftSnapshot(d: AssemblySnapshot, weaponId: string, powerId: PowerId): AssemblySnapshot {
    const cloneChip = (c: Chip): Chip => {
      const out: Chip = {...c}
      if (c.requires) out.requires = [...c.requires]
      if (c.provides) out.provides = [...c.provides]
      if (c.appliesTo) out.appliesTo = [...c.appliesTo]
      return out
    }
    return {
      weaponId, powerId,
      slots: d.slots.map(c => (c ? cloneChip(c) : null)),
      bag: d.bag.map(cloneChip),
    }
  }

  /**
   * v1.8 联调：context 可带 UI 草稿快照 `draft`（含借用芯片标记 `__borrowed_*` 与未提交改动）。
   * trialDraft 优先采用 context.draft；商店直试（无草稿）回退 assemblySnapshot(run) + 平台/固定供能。
   * 不再用 reconstructDraft 按数量猜归属（首房已有真实三重时会把借用的那枚误认成原物，导致返回后借用标志消失）。
   * 实际试射仍使用 UI 标准化后的 trialSlots（借用芯片换回真实 id，仅用于试射，不改 run / 草稿）。
   */
  private startTrial(trialSlots: Slots, context?: {weaponId?: string; powerId?: PowerId; draft?: AssemblySnapshot}): void {
    const run = this.run
    if (!run) return
    this.trialSim?.dispose()
    const wid = context?.weaponId && run.forge.ownedGuns.includes(context.weaponId as GunId) ? context.weaponId : run.forge.gunId
    // v1.8：试射供能同样由草稿平台固定决定，忽略 context.powerId
    const pid: PowerId = powerForPlatform(wid)
    this.trialDraft = context?.draft
      ? this.cloneDraftSnapshot(context.draft, wid, pid)
      : {...assemblySnapshot(run), weaponId: wid, powerId: pid}
    const room = createTrialRoom()
    // 借用当前房间的外观做试射场渲染（网格/碰撞用独立试射场）
    if (this.room) {
      this.trialVisualRoom = {
        ...this.room,
        seed: 0, chapter: run.chapter, index: run.roomIndex, roomId: TRIAL_ROOM_ID, templateId: 'trial_range',
        title: '试射场', biome: this.room.biome, grid: room.grid, spawn: room.spawn,
        enemies: [], targets: room.targets, exits: [], hazards: [], props: [], doorOptions: [],
        isBossRoom: false, isDoubleIsland: false, objective: 'clear', isCleared: true, elapsedMs: 0, lastWarnings: [],
        canWalk: room.canWalk, canFly: room.canFly, canShoot: room.canShoot,
      }
    }
    const trialGrowth = growthOf(run, wid)
    const trialPlatform = effectiveWeapon(wid, trialGrowth)
    const trialFull = pid === 'magazine' ? trialPlatform.magSize : (trialPlatform.capacity ?? 100)
    this.trialSim = new CombatSim({
      room, roomId: TRIAL_ROOM_ID, mode: 'trial', practice: true, weaponId: wid,
      weaponLevel: trialGrowth.level, weaponSlotTier: trialGrowth.slotTier,
      slots: trialSlots, curios: run.curios, seed: 777,
      player: {x: room.spawn.x, y: room.spawn.y, lastWalkX: room.spawn.x, lastWalkY: room.spawn.y, energy: trialFull, maxEnergy: trialFull},
    })
    fx.clear()
    this.acc = 0
    this.dashQueued = false
    this.lastReloading = false
    this.lastOverheated = false
    this.heatWarned = false
    this.mouse.down = false
    this.keys.clear()
    this.paused = false
    showBanner('试射模式 · 独立世界与资源 · 按 Tab / Esc 返回编辑', 'info')
    this.refreshHud(true)
  }

  private closeTrial(): void {
    if (this.trialSim) {
      this.trialSim.dispose()
      this.trialSim = null
      this.trialVisualRoom = null
      fx.clear()
      showBanner('已退出试射 · 未消耗局内资源', 'info')
    }
    this.refreshHud(true)
  }

  private exitTrialToAssembly(): void {
    const run = this.run
    if (!run || !this.trialSim) return
    this.trialSim.dispose()
    this.trialSim = null
    this.trialVisualRoom = null
    this.lastReloading = false
    this.lastOverheated = false
    this.heatWarned = false
    fx.clear()
    this.paused = true
    this.mouse.down = false
    this.keys.clear()
    const fallbackGun = run.forge.gunId
    const snap: AssemblySnapshot = this.trialDraft ?? {...assemblySnapshot(run), weaponId: fallbackGun, powerId: powerForPlatform(fallbackGun)}
    openAssembly(snap, {
      ...this.assemblyMeta(run, {weaponId: snap.weaponId ?? run.forge.gunId, isTrial: true}),
      hint: '试射结束：调整芯片/平台（供能随平台固定）后可再次试射，或确认提交。',
    })
  }

  // ── 主循环 ───────────────────────────────────────────────────
  private frame = (ts: number): void => {
    this.raf = requestAnimationFrame(this.frame)
    let dt = ts - this.lastTs
    this.lastTs = ts
    if (!Number.isFinite(dt) || dt < 0) dt = FIXED_DT
    if (dt > 100) dt = 100

    if (this.mode === 'playing' && !this.paused) {
      this.acc += dt
      let guard = 0
      while (this.acc >= FIXED_DT && guard++ < 5) {
        this.acc -= FIXED_DT
        this.tick(FIXED_DT)
        if (this.paused || this.mode !== 'playing') break
      }
      if (this.acc > FIXED_DT * 5) this.acc = 0
    } else {
      this.acc = 0
    }
    this.render(ts)
    this.hudTimer -= dt
    if (this.hudTimer <= 0) {
      this.hudTimer = 120
      this.refreshHud()
    }
  }

  private tick(dt: number): void {
    const run = this.run
    if (!run) return
    const active = this.trialSim ?? this.sim
    if (!active) return
    if (this.noticeCooldown > 0) this.noticeCooldown = Math.max(0, this.noticeCooldown - dt)

    const moveX = (this.keys.has('d') || this.keys.has('arrowright') ? 1 : 0) - (this.keys.has('a') || this.keys.has('arrowleft') ? 1 : 0)
    const moveY = (this.keys.has('s') || this.keys.has('arrowdown') ? 1 : 0) - (this.keys.has('w') || this.keys.has('arrowup') ? 1 : 0)
    const aimAngle = this.autoAim ? this.autoAimAngle(active) : this.mouseAngle(active)
    const input: InputFrame = {
      moveX, moveY, aimAngle,
      fireHeld: this.mouse.down && !isModalOpen(),
      dash: this.dashQueued,
      vent: this.ventQueued,
    }
    this.dashQueued = false
    this.ventQueued = false
    this.playerMoving = moveX !== 0 || moveY !== 0 || active.player.dashMs > 0

    if (this.trialSim) {
      this.trialSim.update(dt, input)
      this.resourceAudio(this.trialSim)
      this.handleFx(this.trialSim.drainFx(), this.trialSim)
      fx.update(dt)
      return
    }

    if (!this.sim || !this.room) return
    this.stepHazards(dt)
    this.sim.update(dt, input)
    this.resourceAudio(this.sim)
    this.handleFx(this.sim.drainFx(), this.sim)
    fx.update(dt)

    if (!this.sim.player.alive) { this.onPlayerDeath(); return }
    if (!this.clearedHandled && this.sim.isCleared()) this.onRoomCleared()
  }

  private stepHazards(dt: number): void {
    const room = this.room
    const sim = this.sim
    if (!room || !sim || !room.hazards?.length) return
    const out = stepWorld(room, dt, {
      playerPos: {x: sim.player.x, y: sim.player.y},
      targets: sim.targets,
      onHazardDamage: (pos, radius, amount) => {
        if (Math.hypot(sim.player.x - pos.x, sim.player.y - pos.y) <= radius + sim.player.radius * 0.5) {
          sim.hurtPlayer(amount, pos.x, pos.y, 'hazard')
        }
      },
    })
    const push = out.pushAt(sim.player.x, sim.player.y)
    if (push.x || push.y) {
      const nx = sim.player.x + push.x * dt / 1000
      const ny = sim.player.y + push.y * dt / 1000
      if (room.canWalk(nx, sim.player.y)) sim.player.x = nx
      if (room.canWalk(sim.player.x, ny)) sim.player.y = ny
    }
    for (const h of room.hazards) {
      if (h.kind !== 'laser' || !h.active || h.warning) continue
      const d = distPointSeg(sim.player.x, sim.player.y, h.x, h.y, h.x2 ?? h.x, h.y2 ?? h.y)
      if (d <= (h.width ?? 10) / 2 + sim.player.radius) sim.hurtPlayer(12, h.x, h.y, 'hazard')
    }
  }

  private mouseAngle(sim: CombatSim): number {
    const camera = roomCamera(sim.room, sim.player)
    const mx = this.mouse.x + camera.x
    const my = this.mouse.y + camera.y
    return Math.atan2(my - sim.player.y, mx - sim.player.x)
  }

  private autoAimAngle(sim: CombatSim): number {
    const p = sim.player
    let best: {x: number; y: number; d: number} | null = null
    // 泰坦护盾存在时，自瞄优先锁定对策目标（幽瞳=供能节点；裂冠=分裂核心；锻炉无护盾）
    if (sim.boss() && sim.shieldActive) {
      for (const t of sim.shieldTargets()) {
        const d = Math.hypot(t.x - p.x, t.y - p.y)
        if (!best || d < best.d) best = {x: t.x, y: t.y, d}
      }
      if (best) return Math.atan2(best.y - p.y, best.x - p.x)
    }
    for (const e of sim.enemies) {
      if (e.dead) continue
      const d = Math.hypot(e.x - p.x, e.y - p.y)
      if (!best || d < best.d) best = {x: e.x, y: e.y, d}
    }
    if (!best) {
      for (const t of sim.targets) {
        if (t.dead || t.hp <= 0) continue
        if (t.kind === 'node' || t.kind === 'dummy' || t.kind === 'titan') {
          const d = Math.hypot(t.x - p.x, t.y - p.y)
          if (!best || d < best.d) best = {x: t.x, y: t.y, d}
        }
      }
    }
    if (!best) return this.mouseAngle(sim)
    return Math.atan2(best.y - p.y, best.x - p.x)
  }

  // ── 表现层事件 ───────────────────────────────────────────────
  /** 供能资源状态音效：换弹开始/完成、过热、高温预警（每帧状态跃迁触发一次）。 */
  private resourceAudio(sim: CombatSim): void {
    const p = sim.player
    if (p.reloading && !this.lastReloading) audio.playReloadStart()
    if (!p.reloading && this.lastReloading) audio.playReloadDone()
    this.lastReloading = p.reloading
    if (sim.powerId === 'heat') {
      const ratio = 1 - p.energy / Math.max(1, p.maxEnergy)
      if (p.overheated && !this.lastOverheated) audio.playOverheat()
      if (ratio >= 0.75 && !p.overheated && !this.heatWarned) {
        this.heatWarned = true
        audio.playHeatWarn()
        showBanner('散热核心高温 · 按 R 排热或停火冷却', 'warn')
      }
      if (ratio < 0.4) this.heatWarned = false
    } else {
      this.heatWarned = false
    }
    this.lastOverheated = p.overheated
  }

  private handleFx(events: FxEvent[], sim: CombatSim): void {
    for (const ev of events) {
      switch (ev.kind) {
        case 'muzzle':
          fx.emitMuzzle(ev.x, ev.y, ev.angle ?? 0, ev.color, sim.weapon.id === 'dawn' ? 1.25 : 1)
          {
            const atk = ev.chipId ?? sim.graph.roots[0]?.chip.id
            if (atk && ['pulse', 'scatter', 'laser', 'blade', 'rocket', 'arc', 'frost', 'gravityField'].includes(atk)) audio.playAttack(atk)
            else audio.playShoot(WEAPON_SOUND[sim.weapon.id] ?? 'pulse')
          }
          break
        case 'trigger': {
          const trig = ev.trigger ?? 'hit'
          fx.emitTriggerOrigin(ev.x, ev.y, trig, ev.color)
          audio.playTriggerOrigin(trig)
          break
        }
        case 'hit':
          fx.emitHit(ev.x, ev.y, '#ffffff', ev.angle, 5)
          if (ev.damage) fx.emitDamageNumber(ev.x, ev.y - 8, Math.max(1, Math.round(ev.damage)), ev.damage >= 25, ev.color ?? '#ffffff')
          audio.playHit((ev.damage ?? 0) >= 25)
          break
        case 'shield':
          if (ev.enemyId) {
            fx.emitShieldBlock(ev.x, ev.y, ev.angle ?? 0)
            fx.emitDamageNumber(ev.x, ev.y - 10, '格挡', false, '#58f2ff')
          } else {
            fx.emitHit(ev.x, ev.y, '#ffd166', 0, 4)
            fx.emitDamageNumber(ev.x, ev.y - 10, '护盾', false, '#ffd166')
          }
          break
        case 'kill':
          fx.emitKill(ev.x, ev.y, ev.color)
          audio.playKill()
          break
        case 'explosion':
          fx.emitExplosion(ev.x, ev.y, ev.radius ?? 46, ev.color)
          audio.playExplosion(Math.min(1.6, (ev.radius ?? 46) / 46))
          break
        case 'arc': {
          const pts = ev.points ?? []
          for (let i = 1; i < pts.length; i++) fx.emitArc(pts[i - 1], pts[i], '#fde047', 3)
          audio.playArc()
          break
        }
        case 'dash':
          fx.emitDash(ev.x, ev.y, ev.angle ?? 0, ev.color)
          audio.playDash()
          break
        case 'shieldBreak':
          fx.emitShieldBreak(ev.x, ev.y, 70)
          audio.playShieldBreak()
          showBanner('护盾解除 · 可直接攻击泰坦', 'ok')
          break
        case 'overload':
          audio.playOverload()
          showBanner('过载：本次施法事件预算耗尽', 'warn')
          break
        case 'bossPartBroken': {
          const id = String(ev.targetId ?? ev.text ?? '')
          const msg = id === 'forge_arm_l' ? '锻炉巨像左臂已击毁 · 熔焰横扫已关闭'
            : id === 'forge_arm_r' ? '锻炉巨像右臂已击毁 · 连环熔渣炮已关闭'
              : /corona_core/i.test(id) ? '分裂核心已击毁'
                : '泰坦部件已击毁'
          audio.playExplosion(0.85)
          fx.addShake(3)
          fx.emitExplosion(ev.x, ev.y, 32, '#fb923c')
          showBanner(msg, 'ok')
          break
        }
        case 'loop':
          fx.emitLoopPulse(ev.x, ev.y, '#e879f9')
          audio.playLoop(sim.counters.loops)
          break
        case 'hurt':
          fx.emitDamageNumber(sim.player.x, sim.player.y - 18, `-${Math.round(ev.damage ?? 0)}`, false, '#ff4b62')
          fx.addShake(4)
          audio.playHit(true)
          break
        case 'death':
          fx.emitExplosion(ev.x, ev.y, 60, '#ff4b62')
          fx.addShake(7)
          audio.playExplosion(1.2)
          break
        case 'warning':
          audio.playWarning()
          break
        case 'pickup':
          audio.playPickup()
          fx.emitHit(ev.x, ev.y, '#58f2ff', 0, 3)
          break
        case 'noenergy':
          if (this.noticeCooldown <= 0) {
            showBanner(ev.text || '能量不足', 'warn')
            this.noticeCooldown = 900
          }
          break
        case 'holeOpen':
          fx.emitLoopPulse(ev.x, ev.y, '#c084fc')
          break
        case 'fieldOpen':
          fx.emitLoopPulse(ev.x, ev.y, ev.color ?? '#a78bfa')
          fx.emitHit(ev.x, ev.y, ev.color ?? '#a78bfa', 0, 6)
          audio.playArc()
          break
        case 'slow':
          // 冰晶弹减速：短促冰蓝雪花环反馈，不遮挡危险预警
          fx.emitFrostSlow(ev.x, ev.y)
          break
        case 'bounce':
          fx.emitBounceSpark(ev.x, ev.y)
          break
        case 'boomerang':
          fx.emitBoomerangTurn(ev.x, ev.y)
          break
        case 'knockback':
          fx.emitHit(ev.x, ev.y, ev.color ?? '#fb7185', ev.angle, 4)
          break
        case 'tick':
          fx.emitHit(ev.x, ev.y, '#c084fc', 0, 2)
          break
        case 'hazardBoom':
          fx.emitExplosion(ev.x, ev.y, ev.radius ?? 46, '#ff6b6b')
          audio.playExplosion(0.7)
          break
        case 'nodeBreak':
          audio.playExplosion(0.6)
          fx.emitExplosion(ev.x, ev.y, 30, '#38bdf8')
          break
        case 'energy':
          fx.emitDamageNumber(ev.x, ev.y - 8, ev.text ?? '+8', false, ev.color ?? '#34d399')
          audio.playPickup()
          break
        case 'dummyReset':
          fx.emitLoopPulse(ev.x, ev.y, '#fde047')
          break
        case 'wave':
          audio.playWarning()
          showBanner(`增援抵达 · ${ev.text ?? ''}`, 'warn')
          break
        case 'controlDestroyed': {
          // 激光控制节点被击破：关闭离它最近的那道激光栅栏（永久）
          const room = this.room
          let best: any = null
          let bestD = Infinity
          if (room) {
            for (const h of room.hazards) {
              if (h.kind !== 'laser') continue
              const d = distPointSeg(ev.x, ev.y, h.x, h.y, h.x2 ?? h.x, h.y2 ?? h.y)
              if (d < bestD) { bestD = d; best = h }
            }
          }
          if (best) {
            best.periodMs = 1e9
            best.warnMs = 0
            best.activeMs = 0
            best.phaseMs = 0
            best.active = false
            best.warning = false
            audio.playShieldBreak()
            showBanner('激光栅栏已关闭', 'ok')
          }
          break
        }
        case 'gravityPulse':
          fx.emitLoopPulse(ev.x, ev.y, '#a78bfa')
          fx.emitHit(ev.x, ev.y, '#a78bfa', 0, 6)
          break
        case 'beam': {
          const pts = ev.points ?? []
          if (pts.length >= 2) {
            fx.emitBeam(pts[0], pts[1], ev.color ?? '#a5b4fc', 6)
            fx.addShake(1.4)
          }
          break
        }
        case 'vent':
          if (ev.color === '#ffd166') fx.emitReloadLock(ev.x, ev.y)
          else { fx.emitSteam(ev.x, ev.y, 0, 8); audio.playVentSteam() }
          break
        case 'overheat':
          audio.playOverheat()
          fx.addShake(2)
          showBanner('过热！强制冷却中', 'warn')
          break
        case 'noattack':
          if (this.noticeCooldown <= 0) { showBanner('请装入攻击芯片（按 Tab 重组）', 'warn'); this.noticeCooldown = 800 }
          break
        case 'curioReady':
          fx.emitChargeReady(ev.x, ev.y)
          break
        case 'curioMark':
          fx.emitLoopPulse(ev.x, ev.y, ev.color ?? '#38bdf8')
          fx.emitDamageNumber(ev.x, ev.y - 14, ev.text ?? '信标', false, ev.color ?? '#38bdf8')
          break
        case 'curioProc':
          fx.emitHit(ev.x, ev.y, ev.color ?? '#fde047', 0, 4)
          if (ev.text) fx.emitDamageNumber(ev.x, ev.y - 12, ev.text, false, ev.color ?? '#fde047')
          break
        case 'curioHeal':
          fx.emitHit(ev.x, ev.y, '#34d399', 0, 6)
          fx.emitDamageNumber(ev.x, ev.y - 16, ev.text ?? '+6 HP', false, ev.color ?? '#34d399')
          audio.playPickup()
          break
        default:
          break
      }
    }
  }

  // ── 渲染 ─────────────────────────────────────────────────────
  private hintText(sim: CombatSim, isTrial: boolean): string | undefined {
    if (isTrial) return '试射模式 · Tab / Esc 返回编辑'
    if (!this.room) return undefined
    if (sim.graph.roots.length === 0) return '槽中没有有效攻击芯片 · 按 Tab 装入攻击芯片'
    if (sim.isCleared()) {
      return this.room.isBossRoom
        ? `泰坦已击败 · 靠近星门按 E 进入第 ${(this.run?.chapter ?? 1) + 1} 章`
        : '星门已开启 · 靠近后按 E 进入'
    }
    // Boss and node objectives already occupy the top HUD. Reserve this area for weapon feedback.
    if (sim.powerId === 'magazine' && sim.player.reloading) return '换弹中 · 可移动与冲刺（R 提前换弹）'
    if (sim.powerId === 'heat' && sim.player.overheated) return '过热强制冷却中 · 温度降到安全线才能开火'
    if (this.room.index === 0 && sim.timeMs < 12000) return 'WASD 移动 · 左键开火 · R 换弹/排热 · 空格冲刺 · Tab 重组'
    return undefined
  }

  private render(ts: number): void {
    const ctx = this.ctx
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, VIEWPORT_W, VIEWPORT_H)
    const sim = this.trialSim ?? this.sim
    const isTrial = !!this.trialSim
    const renderRoom = isTrial ? this.trialVisualRoom : this.room
    if (!sim || !renderRoom) {
      ctx.fillStyle = '#07030f'
      ctx.fillRect(0, 0, VIEWPORT_W, VIEWPORT_H)
      return
    }
    const player: RenderPlayer = {
      x: sim.player.x, y: sim.player.y, angle: sim.player.angle, hp: sim.player.hp, maxHp: sim.player.maxHp,
      dashing: sim.player.dashMs > 0, hitFlash: sim.player.hitFlashMs,
      recoil: Math.min(1, Math.hypot(sim.player.kx, sim.player.ky) / 120),
      moving: this.playerMoving, shield: 0, maxShield: 0, satellites: 0,
      weaponId: sim.weapon.id, powerId: sim.powerId,
      reloadProgress: sim.powerId === 'magazine' && sim.player.reloading
        ? 1 - sim.player.reloadMs / Math.max(1, sim.player.reloadTotalMs) : undefined,
      heatRatio: sim.powerId === 'heat' ? 1 - sim.player.energy / Math.max(1, sim.player.maxEnergy) : undefined,
      overheated: sim.player.overheated,
      venting: sim.player.ventingMs > 0,
      batteryRatio: sim.powerId === 'battery' ? sim.player.energy / Math.max(1, sim.player.maxEnergy) : undefined,
      batteryReady: sim.player.energy >= sim.castCost(),
    }
    const enemies: RenderEnemy[] = sim.enemies.filter(e => !e.dead).map(e => ({
      id: e.id, type: e.type, x: e.x, y: e.y, hp: e.hp, maxHp: e.maxHp, radius: e.radius,
      hitFlash: e.hitFlashMs, elite: !!e.elite, shielded: e.isBoss && sim.shieldActive, angle: e.angle,
      windupMs: e.windupMs > 0 ? e.windupMs : undefined,
      aiState: e.aiState,
      aiDirX: e.aiDirX,
      aiDirY: e.aiDirY,
    }))
    const projectiles: RenderProjectile[] = []
    for (const p of sim.projectiles) {
      if (p.dead) continue
      const shape = p.kind === 'blade' ? 'disc' : p.kind === 'scatter' || p.kind === 'shard' ? 'pellet' : p.kind === 'pulse' ? 'bolt' : p.kind === 'rocket' ? 'missile' : p.kind === 'frost' ? 'frost' : undefined
      const projWeapon = p.kind === 'pulse' ? 'spark' : p.kind === 'scatter' ? 'dawn' : p.kind === 'blade' ? 'spin' : undefined
      projectiles.push({
        x: p.x, y: p.y, vx: p.vx, vy: p.vy, radius: p.radius, chipId: p.kind, color: p.color, fromEnemy: false,
        weaponId: projWeapon, shape, originType: p.originType,
      })
    }
    for (const w of sim.wells) {
      if (w.dead) continue
      projectiles.push({x: w.x, y: w.y, radius: 12 + 5 * Math.sin(w.ageMs * 0.012), chipId: 'hole', color: '#c084fc'})
    }
    for (const f of sim.fields) {
      if (f.dead) continue
      // 引力场：与黑洞同款的漩涡轮廓，半径按场半径（76px）绘制
      projectiles.push({x: f.x, y: f.y, radius: f.radius, chipId: 'gravityField', color: f.color, shape: 'hole'})
    }
    for (const ex of sim.pendingExplosions) {
      projectiles.push({x: ex.x, y: ex.y, radius: Math.max(6, ex.radius * (0.45 + 0.55 * (ex.ageMs / Math.max(1, ex.delayMs)))), chipId: 'hole', color: '#a78bfa'})
    }
    for (const b of sim.enemyBullets) {
      if (b.dead) continue
      projectiles.push({x: b.x, y: b.y, vx: b.vx, vy: b.vy, radius: b.radius, color: b.color, fromEnemy: true})
    }
    const pickups: RenderPickup[] = sim.pickups.filter(k => !k.dead).map(k => ({
      x: k.x, y: k.y, kind: k.type, color: k.type === 'heal' ? '#61ff9e' : '#58f2ff',
    }))
    const warnings: WarningZone[] = sim.warnings.map(w => ({
      x: w.x,
      y: w.y,
      radius: w.radius,
      fireAt: w.fireAt,
      kind: w.kind === 'spawn' || w.kind === 'elite_drop' ? w.kind : 'bomb',
    }))
    for (const ex of sim.pendingExplosions) {
      warnings.push({x: ex.x, y: ex.y, radius: ex.radius, fireAt: sim.timeMs + Math.max(0, ex.delayMs - ex.ageMs)})
    }
    for (const ps of sim.pendingSpawns) {
      const rem = Math.max(0, ps.delayMs - ps.ageMs)
      if (rem <= 900) {
        warnings.push({x: ps.x, y: ps.y, radius: ps.elite ? 28 : 20, fireAt: sim.timeMs + rem, kind: ps.elite ? 'elite_drop' : 'spawn'})
      }
    }
    const targets = sim.targets.map(t => ({id: t.id, tag: t.tag, x: t.x, y: t.y, hp: t.hp, radius: t.radius}))
    const boss = sim.boss()
    const bossView: RenderBoss | null = boss ? {
      name: boss.def.name, kind: boss.type === 'boss_forge' ? 'forge' : boss.type === 'boss_corona' ? 'corona' : 'eye',
      x: boss.x, y: boss.y, hp: boss.hp, maxHp: boss.maxHp, shielded: sim.shieldActive,
      phase: boss.hp <= boss.maxHp * 0.5 ? 2 : 1, radius: boss.radius,
      windupMs: boss.windupMs > 0 ? boss.windupMs : undefined,
      aiState: boss.aiState,
      aiDirX: boss.aiDirX,
      aiDirY: boss.aiDirY,
    } : null

    const enemyBeams = sim.enemyBeams.map(b => {
      const end = sim.beamEndPoint(b)
      return {
        x: b.x,
        y: b.y,
        x2: end.x,
        y2: end.y,
        width: b.width,
        color: b.color,
        warning: b.warnMs > 0,
        ratio: b.warnMs > 0 ? Math.max(0, Math.min(1, 1 - b.warnMs / b.warnTotalMs)) : 1,
      }
    })

    const camera = roomCamera(sim.room, player)
    const view: WorldRenderView = {
      room: renderRoom,
      timeMs: sim.timeMs,
      player, enemies, projectiles, pickups, warnings, targets,
      beams: sim.beams.map(b => ({from: b.from, to: b.to, color: b.color, width: b.width, originType: b.originType})),
      enemyBeams,
      exits: isTrial ? [] : renderRoom.exits,
      doors: isTrial ? [] : renderRoom.doorOptions,
      boss: bossView,
      fx,
      isTrial,
      shieldActive: sim.shieldActive,
      overload: sim.overloadFlashMs > 0,
      hintText: camera.scrolling ? undefined : this.hintText(sim, isTrial),
    }
    try {
      ctx.save()
      try {
        // Both world layers already apply the vertical crop.
        ctx.translate(-camera.x, CROP_TOP - camera.y)
        renderWorld(ctx, view)
      } finally {
        ctx.restore()
      }
      if (camera.scrolling) {
        const clear = sim.isCleared()
        drawDirections(ctx, camera, clear ? renderRoom.doorOptions.filter(d => d.unlocked) : enemies, clear)
      }
    } catch (err) {
      // 渲染层异常不应杀死主循环
      console.error('[render]', err)
    }
  }

  // ── HUD ──────────────────────────────────────────────────────
  /** 三位泰坦的对策提示（按当前存活部件/护盾动态变化）。 */
  private bossHint(sim: CombatSim): string | undefined {
    const b = sim.boss()
    if (!b) return undefined
    if (b.type === 'boss_forge') {
      const l = sim.targets.find(t => t.id === 'forge_arm_l')
      const r = sim.targets.find(t => t.id === 'forge_arm_r')
      const la = !!l && !l.dead
      const ra = !!r && !r.dead
      if (la && ra) return '拆解机械臂关闭招式（左臂=熔焰横扫 / 右臂=连环炮击）；诱导冲锋撞柱可触发过热僵直'
      if (la) return '右臂已毁：连环炮击关闭；左臂存活=熔焰横扫 · 诱撞石柱过热僵直'
      if (ra) return '左臂已毁：熔焰横扫关闭；右臂存活=连环炮击 · 诱撞石柱过热僵直'
      return '双臂已毁：炉心超载！诱导冲锋撞柱使其过热僵直'
    }
    if (b.type === 'boss_corona') {
      return sim.shieldActive ? '击破分裂核心解除护盾并中断协同弹幕' : '护盾已破 · 顺势绕行躲避旋转日冕激光，击败裂冠核心'
    }
    return sim.shieldActive ? '击破供能节点解除幽瞳护盾 · 借柱遮挡凝视激光' : '借石柱遮挡凝视激光，留意缺口虚空圈与闪现落点'
  }

  private objectiveText(): string | undefined {
    if (this.trialSim) return undefined
    if (!this.room || !this.sim) return undefined
    // 清场提示已由底部 hintText「星门已开启 · 靠近后按 E 进入」承担；
    // 不再在顶部显示胶囊，避免遮挡北侧星门的门牌（哈基米 03-room01-cleared 截图反馈）。
    if (this.sim.isCleared()) return roomCamera(this.sim.room, this.sim.player).scrolling
      ? '星门已开启 · 沿青色箭头靠近星门，按 E 进入' : undefined
    const bh = this.bossHint(this.sim)
    if (bh) return bh
    if (this.room.objective === 'nodes') return '摧毁供能节点'
    if (this.room.objective === 'titan') {
      const b = this.sim.boss()
      return b ? `击败${b.def.name}` : undefined
    }
    if (this.sim.waveTotal > 1) return `波次 ${this.sim.wave}/${this.sim.waveTotal}`
    return undefined
  }

  private refreshHud(force = false): void {
    const run = this.run
    if (!run) return
    const sim = this.trialSim ?? this.sim
    const slots = this.trialSim ? this.trialSim.slots : run.slots
    const boss = sim?.boss() ?? null
    const gunId = sim?.weapon.id ?? run.forge.gunId
    const powerId = (sim?.powerId ?? powerForPlatform(run.forge.gunId)) as PowerId
    const resource = sim ? {
      kind: sim.powerId,
      value: sim.player.energy,
      max: sim.player.maxEnergy,
      shotCost: sim.castCost(),
      reloading: sim.player.reloading,
      reloadProgress: sim.player.reloading ? 1 - sim.player.reloadMs / Math.max(1, sim.player.reloadTotalMs) : undefined,
      venting: sim.player.ventingMs > 0,
      overheated: sim.player.overheated,
      canFire: (sim.powerId !== 'magazine' || !sim.player.reloading) && (sim.powerId !== 'heat' || !sim.player.overheated) && sim.player.energy >= sim.castCost(),
      actionHint: sim.powerId === 'magazine' ? (sim.player.reloading ? '换弹中' : 'R 换弹') : sim.powerId === 'heat' ? (sim.player.overheated ? '过热冷却' : 'R 排热') : '自动回充',
    } : undefined
    // 只把「完全无效」(errors) 放入 inactiveSlots 灰显；Partial skipped（仍对其他段生效）由 UI 读 graph.skipped 标「跳槽」，
    // 不能因为某一段跳过就把整个修饰灰掉。
    const inactiveSlots = sim ? [...new Set(sim.graph.errors.map(e => e.slot).filter(s => s >= 0))] : undefined
    const weaponName = sim ? `${sim.weapon.name} · ${sim.power.name}` : weaponLabel(run)
    const state: HudState = {
      hp: sim?.player.hp ?? run.hp, maxHp: sim?.player.maxHp ?? run.maxHp,
      energy: sim?.player.energy ?? run.energy, maxEnergy: sim?.player.maxEnergy ?? run.maxEnergy,
      fragments: run.fragments, chapter: run.chapter, roomIndex: run.roomIndex,
      roomTitle: this.room?.title ?? '', weaponName, weaponId: gunId, powerId, resource, slots, inactiveSlots,
      castCost: sim?.castCost(), // v1.8：HUD 主射成本（Graph.castCost，按当前平台固定供能单位）
      boss: boss ? {name: boss.def.name, hp: boss.hp, maxHp: boss.maxHp, shielded: sim!.shieldActive} : null,
      muted: this.muted, autoAim: this.autoAim, paused: this.paused,
      isTrial: !!this.trialSim, overloadCount: sim?.counters.overloads ?? 0,
      activeProjectiles: sim?.active() ?? 0, objectiveText: this.objectiveText(),
      curios: [...run.curios],
    }
    const sig = [
      Math.round(state.hp), Math.round(state.energy), state.maxEnergy, state.fragments, state.roomIndex,
      state.paused, state.isTrial, state.autoAim, state.muted, state.roomTitle, state.weaponName, gunId, powerId,
      state.boss ? `${Math.round(state.boss.hp)}/${state.boss.maxHp}/${state.boss.shielded}` : '-',
      state.slots.map(c => c?.id ?? '-').join(','), state.overloadCount, state.objectiveText ?? '',
      resource ? `${resource.reloading}/${resource.overheated}/${resource.venting}/${resource.canFire}` : '-',
      sim?.castCost() ?? 0,
      inactiveSlots?.join(',') ?? '',
      run.curios.join(','),
    ].join('|')
    if (!force && sig === this.hudSig) return
    this.hudSig = sig
    updateHud(state)
  }
}
