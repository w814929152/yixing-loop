// Pure Web Audio API retro-cyber SFX synthesizer (zero external assets, offline-safe).

export type WeaponSoundKind = 'rapid' | 'shotgun' | 'rail' | 'disc' | 'pulse' | 'scatter' | 'laser' | 'beam' | 'blade'

class SoundEngine {
  private ctx: AudioContext | null = null
  private masterGain: GainNode | null = null
  private muted = false
  private lastPlayed = new Map<string, number>()

  constructor() {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('yxh_muted') : null
      if (saved === '1') this.muted = true
    } catch {
      // Storage may be blocked in offline/sandbox contexts
    }
  }

  unlock(): void {
    if (typeof window === 'undefined') return
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
        if (!AC) return
        this.ctx = new AC()
        this.masterGain = this.ctx.createGain()
        this.masterGain.gain.value = this.muted ? 0 : 0.28
        this.masterGain.connect(this.ctx.destination)
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {})
      }
    } catch {
      // Ignore audio errors on headless/restricted browsers
    }
  }

  isMuted(): boolean {
    return this.muted
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(muted ? 0 : 0.28, this.ctx.currentTime)
    }
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem('yxh_muted', muted ? '1' : '0')
    } catch {
      // ignore
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted)
    return this.muted
  }

  private canPlay(key: string, minIntervalMs: number): AudioContext | null {
    if (this.muted) return null
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return null
    const now = performance.now()
    const last = this.lastPlayed.get(key) ?? 0
    if (now - last < minIntervalMs) return null
    this.lastPlayed.set(key, now)
    return this.ctx
  }

  private tone(
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    duration: number,
    gainPeak: number,
    delay = 0
  ): void {
    const ctx = this.ctx
    const out = this.masterGain
    if (!ctx || !out || this.muted || ctx.state !== 'running') return
    const t0 = ctx.currentTime + delay
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(Math.max(20, freqStart), t0)
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration)
    }
    gain.gain.setValueAtTime(0.0001, t0)
    gain.gain.linearRampToValueAtTime(gainPeak, t0 + Math.min(0.012, duration * 0.2))
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration)
    osc.connect(gain)
    gain.connect(out)
    osc.start(t0)
    osc.stop(t0 + duration + 0.02)
  }

  private noiseBurst(duration: number, gainPeak: number, filterFreq: number, delay = 0): void {
    const ctx = this.ctx
    const out = this.masterGain
    if (!ctx || !out || this.muted || ctx.state !== 'running') return
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration))
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount)
    }
    const src = ctx.createBufferSource()
    src.buffer = buffer
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = filterFreq
    filter.Q.value = 1.1
    const gain = ctx.createGain()
    const t0 = ctx.currentTime + delay
    gain.gain.setValueAtTime(gainPeak, t0)
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration)
    src.connect(filter)
    filter.connect(gain)
    gain.connect(out)
    src.start(t0)
  }

  playShoot(kind: WeaponSoundKind = 'pulse'): void {
    if (!this.canPlay(`shoot_${kind}`, 42)) return
    switch (kind) {
      case 'rapid':
        this.tone('square', 920 + Math.random() * 140, 260, 0.06, 0.14)
        this.tone('triangle', 480, 180, 0.05, 0.08)
        break
      case 'scatter':
      case 'shotgun':
        this.noiseBurst(0.11, 0.34, 900)
        this.tone('sawtooth', 260, 68, 0.12, 0.24)
        break
      case 'laser':
      case 'beam':
      case 'rail':
        this.tone('sawtooth', 1240, 110, 0.22, 0.22)
        this.tone('square', 620, 1860, 0.09, 0.14)
        this.noiseBurst(0.16, 0.22, 2200)
        break
      case 'blade':
      case 'disc':
        this.tone('triangle', 320, 680, 0.14, 0.18)
        this.tone('sine', 640, 420, 0.18, 0.12, 0.03)
        break
      default:
        this.tone('square', 680 + Math.random() * 80, 210, 0.075, 0.15)
        this.tone('triangle', 340, 140, 0.07, 0.1)
        break
    }
  }

  playAttack(attackId: string): void {
    const id = attackId.toLowerCase()
    if (id === 'scatter' || id === 'shotgun' || id === 'dawn') this.playShoot('scatter')
    else if (id === 'laser' || id === 'beam' || id === 'rail' || id === 'void') this.playShoot('laser')
    else if (id === 'blade' || id === 'disc' || id === 'spin') this.playShoot('blade')
    else if (id === 'rocket' || id === 'arc') this.playShoot('laser')
    else if (id === 'gravityfield') this.playShoot('blade')
    else this.playShoot('pulse')
  }

  playTriggerOrigin(trigger: 'hit' | 'expire' | 'tick' | 'kill' | 'wall' | 'loop' | 'delay'): void {
    if (!this.canPlay(`trig_${trigger}`, 58)) return
    switch (trigger) {
      case 'hit':
        this.tone('sine', 1120, 1520, 0.055, 0.1)
        break
      case 'expire':
        this.tone('triangle', 620, 1180, 0.085, 0.12)
        this.tone('sine', 920, 1380, 0.06, 0.07, 0.03)
        break
      case 'loop':
        this.tone('sine', 520, 980, 0.09, 0.14)
        this.tone('triangle', 780, 1420, 0.075, 0.1, 0.035)
        break
      case 'kill':
        this.tone('square', 740, 1320, 0.07, 0.11)
        break
      case 'wall':
        this.tone('triangle', 540, 320, 0.055, 0.09)
        break
      case 'delay':
        this.tone('triangle', 660, 990, 0.06, 0.09)
        this.tone('sine', 990, 990, 0.035, 0.06, 0.05)
        break
      default:
        this.tone('sine', 840, 1080, 0.045, 0.08)
        break
    }
  }

  playHit(isCrit = false): void {
    if (!this.canPlay(isCrit ? 'crit' : 'hit', 36)) return
    if (isCrit) {
      this.tone('triangle', 1420, 560, 0.09, 0.22)
      this.tone('square', 880, 1760, 0.06, 0.12)
    } else {
      this.tone('square', 420 + Math.random() * 90, 170, 0.04, 0.09)
    }
  }

  playExplosion(scale = 1): void {
    if (!this.canPlay('explosion', 70)) return
    const dur = Math.min(0.45, 0.18 + scale * 0.1)
    this.noiseBurst(dur, Math.min(0.4, 0.26 * scale), 420)
    this.tone('sawtooth', 145, 36, dur, Math.min(0.28, 0.2 * scale))
  }

  playArc(): void {
    if (!this.canPlay('arc', 55)) return
    this.tone('sawtooth', 1580, 620, 0.07, 0.12)
    this.tone('square', 980, 2120, 0.05, 0.09, 0.025)
  }

  playLoop(loopIndex = 1): void {
    if (!this.canPlay('loop', 65)) return
    const base = 360 + Math.min(8, loopIndex) * 70
    this.tone('sine', base, base * 1.5, 0.08, 0.14)
    this.tone('triangle', base * 1.25, base * 2, 0.07, 0.1, 0.03)
  }

  playDash(): void {
    if (!this.canPlay('dash', 90)) return
    this.noiseBurst(0.11, 0.18, 1800)
    this.tone('triangle', 520, 160, 0.1, 0.14)
  }

  playShieldBreak(): void {
    if (!this.canPlay('shield_break', 180)) return
    this.noiseBurst(0.32, 0.36, 2600)
    this.tone('sawtooth', 1320, 190, 0.35, 0.26)
    this.tone('square', 880, 110, 0.38, 0.2, 0.04)
  }

  playKill(): void {
    if (!this.canPlay('kill', 55)) return
    this.tone('square', 280, 74, 0.13, 0.16)
    this.noiseBurst(0.09, 0.16, 1100)
  }

  playPickup(): void {
    if (!this.canPlay('pickup', 50)) return
    this.tone('triangle', 760, 1180, 0.07, 0.16)
    this.tone('sine', 1080, 1560, 0.08, 0.12, 0.045)
  }

  playUiClick(): void {
    if (!this.canPlay('ui_click', 35)) return
    this.tone('triangle', 700, 920, 0.045, 0.14)
  }

  playUiSwap(): void {
    if (!this.canPlay('ui_swap', 40)) return
    this.tone('square', 520, 780, 0.055, 0.1)
    this.tone('triangle', 780, 1040, 0.06, 0.1, 0.03)
  }

  playOverload(): void {
    if (!this.canPlay('overload', 250)) return
    this.tone('sawtooth', 260, 190, 0.16, 0.2)
    this.tone('sawtooth', 190, 260, 0.14, 0.18, 0.1)
  }

  playWarning(): void {
    if (!this.canPlay('warning', 220)) return
    this.tone('square', 880, 620, 0.09, 0.12)
  }

  playRoomClear(): void {
    if (!this.canPlay('clear', 300)) return
    const notes = [523.25, 659.25, 783.99, 1046.5]
    notes.forEach((f, i) => {
      this.tone('triangle', f, f * 1.02, 0.16, 0.15, i * 0.075)
    })
  }

  playReloadStart(): void {
    if (!this.canPlay('reload_start', 120)) return
    this.tone('square', 360, 150, 0.055, 0.12)
    this.noiseBurst(0.05, 0.12, 1600, 0.015)
  }

  playReloadDone(): void {
    if (!this.canPlay('reload_done', 120)) return
    this.tone('triangle', 420, 680, 0.045, 0.16)
    this.tone('square', 760, 1180, 0.055, 0.14, 0.05)
    this.noiseBurst(0.035, 0.1, 2400, 0.045)
  }

  playHeatWarn(): void {
    if (!this.canPlay('heat_warn', 260)) return
    this.tone('square', 1120, 960, 0.05, 0.1)
    this.tone('square', 1240, 1080, 0.05, 0.09, 0.075)
  }

  playOverheat(): void {
    if (!this.canPlay('overheat', 320)) return
    this.tone('sawtooth', 880, 320, 0.18, 0.18)
    this.tone('square', 1320, 920, 0.08, 0.12, 0.03)
    this.noiseBurst(0.32, 0.22, 3200, 0.06)
  }

  playVentSteam(): void {
    if (!this.canPlay('vent_steam', 180)) return
    this.noiseBurst(0.28, 0.24, 2800)
    this.tone('sine', 520, 180, 0.22, 0.08, 0.02)
  }

  playChargeReady(): void {
    if (!this.canPlay('charge_ready', 160)) return
    this.tone('sine', 940, 1380, 0.065, 0.11)
    this.tone('triangle', 1280, 1760, 0.05, 0.08, 0.035)
  }

  playChargeHold(ratio = 0.5): void {
    if (!this.canPlay('charge_hold', 95)) return
    const clamped = Math.max(0, Math.min(1, ratio))
    const base = 240 + clamped * 520
    this.tone('sine', base, base + 45, 0.085, 0.045 + clamped * 0.035)
  }
}

export const audio = new SoundEngine()

export const unlockAudio = (): void => audio.unlock()
export const setMuted = (muted: boolean): void => audio.setMuted(muted)
export const isMuted = (): boolean => audio.isMuted()
export const toggleMute = (): boolean => audio.toggleMute()
export const playShoot = (kind?: WeaponSoundKind): void => audio.playShoot(kind)
export const playHit = (isCrit?: boolean): void => audio.playHit(isCrit)
export const playExplosion = (scale?: number): void => audio.playExplosion(scale)
export const playArc = (): void => audio.playArc()
export const playLoop = (loopIndex?: number): void => audio.playLoop(loopIndex)
export const playDash = (): void => audio.playDash()
export const playShieldBreak = (): void => audio.playShieldBreak()
export const playKill = (): void => audio.playKill()
export const playPickup = (): void => audio.playPickup()
export const playUiClick = (): void => audio.playUiClick()
export const playUiSwap = (): void => audio.playUiSwap()
export const playOverload = (): void => audio.playOverload()
export const playWarning = (): void => audio.playWarning()
export const playRoomClear = (): void => audio.playRoomClear()
export const playReloadStart = (): void => audio.playReloadStart()
export const playReloadDone = (): void => audio.playReloadDone()
export const playHeatWarn = (): void => audio.playHeatWarn()
export const playOverheat = (): void => audio.playOverheat()
export const playVentSteam = (): void => audio.playVentSteam()
export const playChargeReady = (): void => audio.playChargeReady()
export const playChargeHold = (ratio?: number): void => audio.playChargeHold(ratio)
export const playAttack = (attackId: string): void => audio.playAttack(attackId)
export const playTriggerOrigin = (trigger: 'hit' | 'expire' | 'tick' | 'kill' | 'wall' | 'loop' | 'delay'): void => audio.playTriggerOrigin(trigger)
