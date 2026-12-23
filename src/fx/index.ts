import { drawAiSpriteIfReady, type AiSpriteKey } from '../assets/aiSprites'
import type { CombatEvent, Vec } from '../contracts'

interface Particle {
  active: boolean
  x: number
  y: number
  vx: number
  vy: number
  size: number
  color: string
  life: number
  maxLife: number
  drag: number
  glow: boolean
}

interface Ring {
  active: boolean
  x: number
  y: number
  radius: number
  maxRadius: number
  color: string
  lineWidth: number
  life: number
  maxLife: number
}

interface ArcBolt {
  active: boolean
  points: Vec[]
  color: string
  life: number
  maxLife: number
  width: number
}

interface FloatText {
  active: boolean
  x: number
  y: number
  vy: number
  text: string
  color: string
  life: number
  maxLife: number
  crit: boolean
}

interface Afterimage {
  active: boolean
  x: number
  y: number
  angle: number
  color: string
  life: number
  maxLife: number
}

interface BeamFx {
  active: boolean
  fromX: number
  fromY: number
  toX: number
  toY: number
  color: string
  width: number
  life: number
  maxLife: number
}

export interface FxRenderOptions {
  dense?: boolean
}

export interface FxSystem {
  emitMuzzle(x: number, y: number, angle: number, color?: string, scale?: number): void
  emitHit(x: number, y: number, color?: string, angle?: number, count?: number): void
  emitExplosion(x: number, y: number, radius?: number, color?: string): void
  emitArc(from: Vec, to: Vec, color?: string, width?: number): void
  emitBeam(from: Vec, to: Vec, color?: string, width?: number): void
  emitSteam(x: number, y: number, angle?: number, count?: number): void
  emitReloadLock(x: number, y: number): void
  emitChargeReady(x: number, y: number): void
  emitTriggerOrigin(x: number, y: number, trigger: 'hit' | 'expire' | 'tick' | 'kill' | 'wall' | 'loop' | 'delay', color?: string): void
  emitKill(x: number, y: number, color?: string): void
  emitDash(x: number, y: number, angle?: number, color?: string): void
  emitShieldBreak(x: number, y: number, radius?: number): void
  emitShieldBlock(x: number, y: number, angle?: number): void
  emitFrostSlow(x: number, y: number): void
  emitBounceSpark(x: number, y: number): void
  emitBoomerangTurn(x: number, y: number): void
  emitLoopPulse(x: number, y: number, color?: string): void
  emitDamageNumber(x: number, y: number, amount: number | string, crit?: boolean, color?: string): void
  emitFromCombatEvent(event: CombatEvent, prevPos?: Vec): void
  addShake(intensity: number): void
  getShakeOffset(): Vec
  update(dtMs: number): void
  render(ctx: CanvasRenderingContext2D, options?: FxRenderOptions): void
  clear(): void
  readonly particleCount: number
}

const MAX_PARTICLES = 420
interface SpriteBurst {
  active: boolean
  key: AiSpriteKey
  x: number
  y: number
  angle: number
  sizeFrom: number
  sizeTo: number
  life: number
  maxLife: number
}

const MAX_RINGS = 48
const MAX_SPRITES = 36
const MAX_ARCS = 36
const MAX_TEXTS = 64
const MAX_AFTERIMAGES = 24
const MAX_BEAMS = 24

export function createFxSystem(): FxSystem {
  const particles: Particle[] = Array.from({ length: MAX_PARTICLES }, () => ({
    active: false, x: 0, y: 0, vx: 0, vy: 0, size: 2, color: '#45f5ff', life: 0, maxLife: 1, drag: 0.92, glow: true
  }))
  const rings: Ring[] = Array.from({ length: MAX_RINGS }, () => ({
    active: false, x: 0, y: 0, radius: 4, maxRadius: 24, color: '#45f5ff', lineWidth: 2, life: 0, maxLife: 1
  }))
  const spriteBursts: SpriteBurst[] = Array.from({ length: MAX_SPRITES }, () => ({
    active: false, key: 'fxSpark', x: 0, y: 0, angle: 0, sizeFrom: 16, sizeTo: 24, life: 0, maxLife: 0.12
  }))
  let sCursor = 0
  function spawnSpriteBurst(key: AiSpriteKey, x: number, y: number, angle: number, sizeFrom: number, sizeTo: number, maxLife: number): void {
    const sb = spriteBursts[sCursor]
    sCursor = (sCursor + 1) % MAX_SPRITES
    sb.active = true
    sb.key = key
    sb.x = x
    sb.y = y
    sb.angle = angle
    sb.sizeFrom = sizeFrom
    sb.sizeTo = sizeTo
    sb.life = maxLife
    sb.maxLife = maxLife
  }
  const arcs: ArcBolt[] = Array.from({ length: MAX_ARCS }, () => ({
    active: false, points: [], color: '#58f2ff', life: 0, maxLife: 1, width: 2
  }))
  const texts: FloatText[] = Array.from({ length: MAX_TEXTS }, () => ({
    active: false, x: 0, y: 0, vy: -32, text: '', color: '#ffffff', life: 0, maxLife: 1, crit: false
  }))
  const afterimages: Afterimage[] = Array.from({ length: MAX_AFTERIMAGES }, () => ({
    active: false, x: 0, y: 0, angle: 0, color: '#45f5ff', life: 0, maxLife: 1
  }))
  const beams: BeamFx[] = Array.from({ length: MAX_BEAMS }, () => ({
    active: false, fromX: 0, fromY: 0, toX: 0, toY: 0, color: '#a5b4fc', width: 5, life: 0, maxLife: 1
  }))

  let pCursor = 0
  let rCursor = 0
  let aCursor = 0
  let tCursor = 0
  let iCursor = 0
  let bCursor = 0
  let activeParticles = 0
  let shake = 0
  let shakeX = 0
  let shakeY = 0
  let lastDense = false

  function allocParticle(): Particle {
    const p = particles[pCursor]
    pCursor = (pCursor + 1) % MAX_PARTICLES
    if (!p.active) activeParticles++
    p.active = true
    return p
  }

  function spawnParticle(
    x: number,
    y: number,
    vx: number,
    vy: number,
    size: number,
    color: string,
    maxLife: number,
    drag = 0.9,
    glow = true
  ): void {
    const p = allocParticle()
    p.x = x
    p.y = y
    p.vx = vx
    p.vy = vy
    p.size = size
    p.color = color
    p.life = maxLife
    p.maxLife = maxLife
    p.drag = drag
    p.glow = glow
  }

  function spawnRing(x: number, y: number, radius: number, maxRadius: number, color: string, maxLife: number, lineWidth = 2): void {
    const r = rings[rCursor]
    rCursor = (rCursor + 1) % MAX_RINGS
    r.active = true
    r.x = x
    r.y = y
    r.radius = radius
    r.maxRadius = maxRadius
    r.color = color
    r.lineWidth = lineWidth
    r.life = maxLife
    r.maxLife = maxLife
  }

  const sys: FxSystem = {
    get particleCount() {
      return activeParticles
    },

    emitMuzzle(x, y, angle, color = '#4ff3ff', scale = 1) {
      const count = lastDense ? 2 : 5
      for (let i = 0; i < count; i++) {
        const spread = (Math.random() - 0.5) * 0.7
        const speed = (65 + Math.random() * 95) * scale
        spawnParticle(
          x + Math.cos(angle) * 6,
          y + Math.sin(angle) * 6,
          Math.cos(angle + spread) * speed,
          Math.sin(angle + spread) * speed,
          2 + Math.random() * 2 * scale,
          i === 0 ? '#ffffff' : color,
          0.11 + Math.random() * 0.08,
          0.84,
          true
        )
      }
      spawnRing(x + Math.cos(angle) * 4, y + Math.sin(angle) * 4, 3, 12 * scale, color, 0.1, 2)
      spawnSpriteBurst('fxMuzzle', x + Math.cos(angle) * 10 * scale, y + Math.sin(angle) * 10 * scale, angle, 18 * scale, 26 * scale, 0.095)
    },

    emitHit(x, y, color = '#7ff7ff', angle, count = 6) {
      const n = lastDense ? Math.max(2, Math.floor(count * 0.4)) : count
      for (let i = 0; i < n; i++) {
        const a = angle !== undefined ? angle + Math.PI + (Math.random() - 0.5) * 1.4 : Math.random() * Math.PI * 2
        const speed = 50 + Math.random() * 120
        spawnParticle(x, y, Math.cos(a) * speed, Math.sin(a) * speed, 2 + Math.random() * 2, i % 3 === 0 ? '#ffffff' : color, 0.16 + Math.random() * 0.12, 0.88, true)
      }
      if (!lastDense) {
        spawnSpriteBurst('fxSpark', x, y, Math.random() * Math.PI * 2, 14, 24, 0.12)
      }
    },

    emitExplosion(x, y, radius = 44, color = '#ff58c7') {
      const amplified = radius >= 56
      // Crisp outer blast-radius boundary ring (matches real damage radius 46 vs amp 69)
      spawnRing(x, y, radius * 0.88, radius, amplified ? '#fff0a6' : '#ffd166', amplified ? 0.3 : 0.24, amplified ? 3.2 : 2.4)
      spawnRing(x, y, 6, radius * 0.78, color, 0.22, 2.4)
      spawnSpriteBurst('fxBlast', x, y, Math.random() * Math.PI * 2, radius * 0.75, radius * 1.75, amplified ? 0.26 : 0.21)
      if (amplified) {
        // Distinct inner hyper-core pulse for 爆裂+增幅
        spawnRing(x, y, 4, radius * 0.42, '#ffffff', 0.18, 3.2)
      }
      const count = lastDense ? (amplified ? 8 : 5) : (amplified ? 20 : 14)
      for (let i = 0; i < count; i++) {
        const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35
        const speed = radius * (1.7 + Math.random() * 2.1)
        const c = i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#ffd166' : color
        spawnParticle(x, y, Math.cos(a) * speed, Math.sin(a) * speed, 2.2 + Math.random() * (amplified ? 3.2 : 2.4), c, 0.22 + Math.random() * 0.16, 0.9, true)
      }
      sys.addShake(Math.min(6.5, radius * 0.085))
    },

    emitArc(from, to, color = '#61f7ff', width = 2) {
      const bolt = arcs[aCursor]
      aCursor = (aCursor + 1) % MAX_ARCS
      bolt.active = true
      bolt.color = color
      bolt.width = width
      bolt.life = 0.14
      bolt.maxLife = 0.14
      const pts: Vec[] = [{ x: from.x, y: from.y }]
      const dx = to.x - from.x
      const dy = to.y - from.y
      const dist = Math.hypot(dx, dy)
      const segs = Math.max(3, Math.min(8, Math.floor(dist / 22)))
      const nx = dist > 0.001 ? -dy / dist : 0
      const ny = dist > 0.001 ? dx / dist : 1
      for (let i = 1; i < segs; i++) {
        const t = i / segs
        const jitter = (Math.random() - 0.5) * 18
        pts.push({ x: from.x + dx * t + nx * jitter, y: from.y + dy * t + ny * jitter })
      }
      pts.push({ x: to.x, y: to.y })
      bolt.points = pts
    },

    emitBeam(from, to, color = '#a5b4fc', width = 6) {
      const b = beams[bCursor]
      bCursor = (bCursor + 1) % MAX_BEAMS
      b.active = true
      b.fromX = from.x
      b.fromY = from.y
      b.toX = to.x
      b.toY = to.y
      b.color = color
      b.width = width
      b.life = 0.16
      b.maxLife = 0.16
      spawnRing(from.x, from.y, 4, 16, color, 0.12, 2.2)
      spawnRing(from.x, from.y, 2, 24, '#ffd166', 0.18, 2.6)
      const hitAngle = Math.atan2(to.y - from.y, to.x - from.x)
      if (!lastDense) {
        for (let i = 0; i < 4; i++) {
          const a = hitAngle + Math.PI + (Math.random() - 0.5) * 1.9
          spawnParticle(from.x, from.y, Math.cos(a) * 65, Math.sin(a) * 65, 2.4, i % 2 === 0 ? '#ffffff' : color, 0.14, 0.86, true)
        }
      }
      sys.emitHit(to.x, to.y, color, hitAngle, lastDense ? 3 : 7)
    },

    emitTriggerOrigin(x, y, trigger, color) {
      const col =
        color ??
        (trigger === 'hit'
          ? '#ffd166'
          : trigger === 'expire'
            ? '#e879f9'
            : trigger === 'loop'
              ? '#ff9f43'
              : trigger === 'kill'
                ? '#ff6b8b'
                : trigger === 'wall'
                  ? '#cbd5e1'
                  : '#67e8f9')
      if (trigger === 'hit') {
        spawnRing(x, y, 4, 24, col, 0.22, 2.8)
        spawnRing(x, y, 2, 14, '#ffffff', 0.14, 1.8)
        const n = lastDense ? 2 : 6
        for (let i = 0; i < n; i++) {
          const a = (Math.PI * 2 * i) / n + Math.PI / 4
          spawnParticle(x, y, Math.cos(a) * 78, Math.sin(a) * 78, 2.6, i % 2 === 0 ? '#ffffff' : col, 0.18, 0.88, true)
        }
      } else if (trigger === 'expire') {
        spawnRing(x, y, 20, 6, col, 0.2, 2.4)
        spawnRing(x, y, 5, 26, '#f5d0fe', 0.26, 2.2)
        const n = lastDense ? 2 : 6
        for (let i = 0; i < n; i++) {
          const a = (Math.PI * 2 * i) / n
          spawnParticle(x + Math.cos(a) * 14, y + Math.sin(a) * 14, -Math.cos(a) * 48, -Math.sin(a) * 48, 2.4, col, 0.2, 0.92, true)
        }
      } else if (trigger === 'loop') {
        spawnRing(x, y, 24, 7, col, 0.24, 2.8)
        spawnRing(x, y, 6, 30, '#e879f9', 0.28, 2.0)
        const n = lastDense ? 2 : 5
        for (let i = 0; i < n; i++) {
          const a = (Math.PI * 2 * i) / n
          spawnParticle(x + Math.cos(a) * 16, y + Math.sin(a) * 16, -Math.cos(a) * 60, -Math.sin(a) * 60, 2.5, col, 0.22, 0.93, true)
        }
      } else if (trigger === 'delay') {
        // 延时触发：两圈金色钟摆环 + 小沙漏标记，短促不遮挡预警
        spawnRing(x, y, 5, 17, '#fcd34d', 0.16, 2.0)
        spawnRing(x, y, 11, 5, col, 0.22, 1.8)
        spawnSpriteBurst('fxDelayClock', x, y - 4, 0, 18, 22, 0.28)
      } else {
        spawnRing(x, y, 4, 20, col, 0.18, 2.2)
      }
    },

    emitSteam(x, y, angle = -Math.PI / 2, count = 7) {
      const n = lastDense ? Math.max(2, Math.floor(count * 0.45)) : count
      for (let i = 0; i < n; i++) {
        const a = angle + (Math.random() - 0.5) * 1.15
        const speed = 26 + Math.random() * 58
        spawnParticle(
          x + (Math.random() - 0.5) * 8,
          y + (Math.random() - 0.5) * 6,
          Math.cos(a) * speed,
          Math.sin(a) * speed - 12,
          3.5 + Math.random() * 3.5,
          i % 3 === 0 ? '#e6f9ff' : '#9fb8d4',
          0.32 + Math.random() * 0.2,
          0.92,
          false
        )
      }
    },

    emitReloadLock(x, y) {
      spawnRing(x, y, 5, 22, '#ffd166', 0.19, 2.2)
      if (!lastDense) {
        for (let i = 0; i < 4; i++) {
          const a = (Math.PI * 2 * i) / 4 + Math.PI / 4
          spawnParticle(x, y, Math.cos(a) * 52, Math.sin(a) * 52, 2.2, i % 2 === 0 ? '#fff2b2' : '#7ef9ff', 0.16, 0.88, true)
        }
      }
    },

    emitChargeReady(x, y) {
      spawnRing(x, y, 8, 24, '#54f5ff', 0.2, 2)
      if (!lastDense) {
        for (let i = 0; i < 5; i++) {
          const a = (Math.PI * 2 * i) / 5
          spawnParticle(x + Math.cos(a) * 10, y + Math.sin(a) * 10, Math.cos(a) * 32, Math.sin(a) * 32, 2, '#9cf8ff', 0.16, 0.9, true)
        }
      }
    },

    emitKill(x, y, color = '#ffb84d') {
      spawnRing(x, y, 4, 28, color, 0.22, 2.5)
      const count = lastDense ? 6 : 14
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2
        const speed = 45 + Math.random() * 145
        spawnParticle(x, y, Math.cos(a) * speed, Math.sin(a) * speed, 3 + Math.random() * 3, i % 4 === 0 ? '#ffffff' : i % 2 === 0 ? color : '#ff4ec3', 0.28 + Math.random() * 0.22, 0.91, false)
      }
      sys.addShake(2.2)
    },

    emitDash(x, y, angle = 0, color = '#45f5ff') {
      const img = afterimages[iCursor]
      iCursor = (iCursor + 1) % MAX_AFTERIMAGES
      img.active = true
      img.x = x
      img.y = y
      img.angle = angle
      img.color = color
      img.life = 0.2
      img.maxLife = 0.2
      if (!lastDense) {
        for (let i = 0; i < 4; i++) {
          spawnParticle(
            x + (Math.random() - 0.5) * 12,
            y + (Math.random() - 0.5) * 12,
            -Math.cos(angle) * 35 + (Math.random() - 0.5) * 28,
            -Math.sin(angle) * 35 + (Math.random() - 0.5) * 28,
            2.5,
            color,
            0.18 + Math.random() * 0.08,
            0.88,
            true
          )
        }
      }
    },

    emitShieldBreak(x, y, radius = 64) {
      spawnRing(x, y, 16, radius * 1.4, '#ffd166', 0.42, 4)
      spawnRing(x, y, 8, radius, '#ff53c7', 0.32, 3)
      for (let i = 0; i < 24; i++) {
        const a = (Math.PI * 2 * i) / 24
        const speed = 90 + Math.random() * 140
        spawnParticle(x + Math.cos(a) * radius * 0.4, y + Math.sin(a) * radius * 0.4, Math.cos(a) * speed, Math.sin(a) * speed, 4, i % 2 === 0 ? '#ffd166' : '#58f2ff', 0.42 + Math.random() * 0.16, 0.92, true)
      }
      sys.addShake(7.5)
    },

    emitShieldBlock(x, y, angle = 0) {
      spawnSpriteBurst('fxShieldBlock', x, y, angle, 26, 38, 0.18)
      spawnRing(x, y, 5, 20, '#58f2ff', 0.16, 2)
      if (!lastDense) {
        for (let i = 0; i < 5; i++) {
          const a = angle + (Math.random() - 0.5) * 1.4
          const speed = 65 + Math.random() * 95
          spawnParticle(x, y, Math.cos(a) * speed, Math.sin(a) * speed, 2.2, i % 2 === 0 ? '#ffffff' : '#58f2ff', 0.14 + Math.random() * 0.08, 0.88, true)
        }
      }
    },

    emitFrostSlow(x, y) {
      spawnSpriteBurst('fxFrostSlow', x, y, Math.random() * Math.PI * 2, 22, 34, 0.26)
      spawnRing(x, y, 6, 22, '#7dd3fc', 0.2, 1.8)
    },

    emitBounceSpark(x, y) {
      spawnSpriteBurst('fxBounceSpark', x, y, Math.random() * Math.PI * 2, 16, 26, 0.16)
      if (!lastDense) {
        for (let i = 0; i < 3; i++) {
          const a = Math.random() * Math.PI * 2
          spawnParticle(x, y, Math.cos(a) * 80, Math.sin(a) * 80, 2.2, '#fde68a', 0.14, 0.88, true)
        }
      }
    },

    emitBoomerangTurn(x, y) {
      spawnSpriteBurst('fxBoomerangTurn', x, y, Math.random() * Math.PI * 2, 22, 32, 0.2)
      spawnRing(x, y, 6, 20, '#e879f9', 0.18, 2)
    },

    emitLoopPulse(x, y, color = '#ff6ae3') {
      spawnRing(x, y, 22, 6, color, 0.18, 2.2)
      if (!lastDense) {
        for (let i = 0; i < 4; i++) {
          const a = Math.random() * Math.PI * 2
          spawnParticle(x + Math.cos(a) * 14, y + Math.sin(a) * 14, -Math.cos(a) * 55, -Math.sin(a) * 55, 2.2, color, 0.18, 0.95, true)
        }
      }
    },

    emitDamageNumber(x, y, amount, crit = false, color) {
      const t = texts[tCursor]
      tCursor = (tCursor + 1) % MAX_TEXTS
      t.active = true
      t.x = x + (Math.random() - 0.5) * 14
      t.y = y - 10 + (Math.random() - 0.5) * 6
      t.vy = crit ? -48 : -34
      t.text = typeof amount === 'number' ? String(Math.round(amount)) : amount
      t.crit = crit
      t.color = color ?? (crit ? '#ffd166' : '#eefbff')
      t.life = crit ? 0.65 : 0.48
      t.maxLife = t.life
    },

    emitFromCombatEvent(event, prevPos) {
      switch (event.type) {
        case 'damage':
        case 'hit':
          sys.emitHit(event.pos.x, event.pos.y)
          if (event.damage !== undefined) {
            sys.emitDamageNumber(event.pos.x, event.pos.y, event.damage, event.damage >= 25)
          }
          break
        case 'explosion':
          sys.emitExplosion(event.pos.x, event.pos.y, 46)
          break
        case 'kill':
          sys.emitKill(event.pos.x, event.pos.y)
          break
        case 'tick':
          if (prevPos) sys.emitArc(prevPos, event.pos)
          else sys.emitLoopPulse(event.pos.x, event.pos.y, '#5cf2ff')
          break
        case 'expire':
          spawnRing(event.pos.x, event.pos.y, 3, 18, '#b97aff', 0.16, 1.8)
          break
        case 'wall':
          sys.emitHit(event.pos.x, event.pos.y, '#ffe08a', undefined, 4)
          break
      }
    },

    addShake(intensity) {
      shake = Math.min(10, Math.max(shake, intensity))
    },

    getShakeOffset() {
      return { x: shakeX, y: shakeY }
    },

    update(dtMs) {
      const dt = Math.min(0.05, Math.max(0, dtMs / 1000))
      if (shake > 0.1) {
        shakeX = (Math.random() * 2 - 1) * shake
        shakeY = (Math.random() * 2 - 1) * shake
        shake *= Math.pow(0.001, dt)
      } else {
        shake = 0
        shakeX = 0
        shakeY = 0
      }

      let count = 0
      for (const p of particles) {
        if (!p.active) continue
        p.life -= dt
        if (p.life <= 0) {
          p.active = false
          continue
        }
        p.x += p.vx * dt
        p.y += p.vy * dt
        const d = Math.pow(p.drag, dt * 60)
        p.vx *= d
        p.vy *= d
        count++
      }
      activeParticles = count

      for (const r of rings) {
        if (!r.active) continue
        r.life -= dt
        if (r.life <= 0) {
          r.active = false
          continue
        }
        const t = 1 - r.life / r.maxLife
        r.radius = r.radius + (r.maxRadius - r.radius) * Math.min(1, t * 0.35 + dt * 10)
      }

      for (const sb of spriteBursts) {
        if (!sb.active) continue
        sb.life -= dt
        if (sb.life <= 0) sb.active = false
      }

      for (const a of arcs) {
        if (!a.active) continue
        a.life -= dt
        if (a.life <= 0) a.active = false
      }

      for (const b of beams) {
        if (!b.active) continue
        b.life -= dt
        if (b.life <= 0) b.active = false
      }

      for (const img of afterimages) {
        if (!img.active) continue
        img.life -= dt
        if (img.life <= 0) img.active = false
      }

      for (const t of texts) {
        if (!t.active) continue
        t.life -= dt
        if (t.life <= 0) {
          t.active = false
          continue
        }
        t.y += t.vy * dt
        t.vy *= 0.94
      }
    },

    render(ctx, options) {
      lastDense = Boolean(options?.dense)
      ctx.save()

      // Dash afterimages
      for (const img of afterimages) {
        if (!img.active) continue
        const alpha = (img.life / img.maxLife) * 0.48
        ctx.fillStyle = img.color
        ctx.globalAlpha = alpha
        ctx.beginPath()
        ctx.arc(img.x, img.y, 11, 0, Math.PI * 2)
        ctx.fill()
      }

      // Additive rings & glowing sparks (switch to source-over when dense so dense bursts never white-out threats)
      let activeBeamCount = 0
      for (const b of beams) if (b.active) activeBeamCount++
      const suppressGlare = lastDense || activeBeamCount >= 4
      ctx.globalCompositeOperation = suppressGlare ? 'source-over' : 'lighter'
      for (const r of rings) {
        if (!r.active) continue
        const alpha = (r.life / r.maxLife) * (suppressGlare ? 0.58 : 0.82)
        ctx.globalAlpha = alpha
        ctx.strokeStyle = r.color
        ctx.lineWidth = suppressGlare ? Math.min(2.2, r.lineWidth) : r.lineWidth
        ctx.beginPath()
        ctx.arc(r.x, r.y, Math.max(1, r.radius), 0, Math.PI * 2)
        ctx.stroke()
      }

      for (const p of particles) {
        if (!p.active || !p.glow) continue
        const alpha = (p.life / p.maxLife) * (suppressGlare ? 0.42 : 0.85)
        ctx.globalAlpha = alpha
        ctx.fillStyle = p.color
        const s = Math.max(1, p.size * (0.4 + 0.6 * (p.life / p.maxLife)))
        ctx.fillRect(p.x - s * 0.5, p.y - s * 0.5, s, s)
      }

      // Arc bolts
      for (const a of arcs) {
        if (!a.active || a.points.length < 2) continue
        const alpha = a.life / a.maxLife
        ctx.globalAlpha = alpha * (suppressGlare ? 0.65 : 0.88)
        ctx.strokeStyle = a.color
        ctx.lineWidth = a.width + (suppressGlare ? 1 : 2)
        ctx.beginPath()
        ctx.moveTo(a.points[0].x, a.points[0].y)
        for (let i = 1; i < a.points.length; i++) ctx.lineTo(a.points[i].x, a.points[i].y)
        ctx.stroke()
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = Math.max(1, a.width * 0.6)
        ctx.stroke()
      }

      // Instant piercing rail beams (attenuated under multi-beam bursts so Boss/bullets/warnings stay visible!)
      const beamAlphaScale = activeBeamCount >= 8 ? 0.26 : activeBeamCount >= 4 ? 0.42 : lastDense ? 0.52 : 0.86
      const beamWidthScale = activeBeamCount >= 8 ? 0.55 : activeBeamCount >= 4 ? 0.72 : 1
      for (const b of beams) {
        if (!b.active) continue
        const t = b.life / b.maxLife
        ctx.globalAlpha = t * beamAlphaScale
        ctx.strokeStyle = b.color
        ctx.lineWidth = (b.width * (0.65 + t * 0.65) + (suppressGlare ? 2 : 4)) * beamWidthScale
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(b.fromX, b.fromY)
        ctx.lineTo(b.toX, b.toY)
        ctx.stroke()
        ctx.globalAlpha = t * Math.min(0.75, beamAlphaScale * 1.25)
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = Math.max(1.2, b.width * 0.36 * t * beamWidthScale)
        ctx.stroke()
      }

      ctx.globalCompositeOperation = 'source-over'
      // Pixel FX sprite bursts (muzzle flash, impact sparks, blast core)
      for (const sb of spriteBursts) {
        if (!sb.active) continue
        const p = 1 - sb.life / sb.maxLife
        const size = sb.sizeFrom + (sb.sizeTo - sb.sizeFrom) * p
        ctx.save()
        ctx.translate(sb.x, sb.y)
        ctx.rotate(sb.angle)
        ctx.globalAlpha = Math.max(0, (1 - p) * (suppressGlare ? 0.45 : 0.92))
        drawAiSpriteIfReady(ctx, sb.key, 0, 0, size, size)
        ctx.restore()
      }
      // Non-glowing debris
      for (const p of particles) {
        if (!p.active || p.glow) continue
        const alpha = p.life / p.maxLife
        ctx.globalAlpha = alpha
        ctx.fillStyle = p.color
        ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size)
      }

      // Damage numbers
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      for (const t of texts) {
        if (!t.active) continue
        const alpha = Math.min(1, (t.life / t.maxLife) * 1.6)
        ctx.globalAlpha = alpha
        ctx.font = t.crit ? 'bold 13px monospace' : 'bold 10px monospace'
        ctx.fillStyle = '#0c081a'
        ctx.fillText(t.text, t.x + 1, t.y + 1)
        ctx.fillStyle = t.color
        ctx.fillText(t.text, t.x, t.y)
      }

      ctx.restore()
    },

    clear() {
      for (const p of particles) p.active = false
      for (const r of rings) r.active = false
      for (const a of arcs) a.active = false
      for (const b of beams) b.active = false
      for (const t of texts) t.active = false
      for (const img of afterimages) img.active = false
      activeParticles = 0
      shake = 0
      shakeX = 0
      shakeY = 0
    }
  }

  return sys
}

export const fx = createFxSystem()
