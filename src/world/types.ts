import type { PowerId, Room, TargetEntity, Vec, WarningZone } from '../contracts'
import type { FxSystem } from '../fx'

export type PowerSupplyKind = PowerId
export interface RenderBeam {
  from: Vec
  to: Vec
  color?: string
  width?: number
  alpha?: number
  originType?: 'muzzle' | 'trigger' | 'loop'
}

export type BiomeId = 'ring' | 'foundry' | 'corona'
export type RoomFlow = 'ltr' | 'rtl' | 'btt' | 'ttb' | 'center' | 'diag'
export type DoorKind = 'chip' | 'fragment' | 'relic' | 'shop' | 'event' | 'boss' | 'next_chapter'

export interface RoomProp extends Vec {
  kind:
    | 'pillar'
    | 'obelisk'
    | 'ruin_slab'
    | 'pedestal'
    | 'crystal_pink'
    | 'crystal_cyan'
    | 'crystal_gold'
    | 'crate'
    | 'conduit'
    | 'lava_vent'
    | 'foundry_container'
    | 'foundry_gear'
    | 'foundry_sign'
    | 'foundry_barrier'
    | 'foundry_pipe'
    | 'corona_obsidian'
    | 'corona_magma_pillar'
    | 'corona_wreckage'
    | 'corona_shard'
    | 'corona_brazier'
  w?: number
  h?: number
  variant?: number
}

export interface RoomHazard {
  id: string
  kind: 'laser' | 'bombard' | 'conveyor'
  x: number
  y: number
  x2?: number
  y2?: number
  radius?: number
  width?: number
  height?: number
  vx?: number
  vy?: number
  periodMs: number
  warnMs: number
  activeMs: number
  phaseMs: number
  active?: boolean
  warning?: boolean
}

export interface DoorOption extends Vec {
  id: string
  kind: DoorKind
  label: string
  nextIndex?: number
  unlocked?: boolean
}

export interface WorldRoom extends Room {
  roomId: number
  templateId: string
  biome: BiomeId
  title: string
  isBossRoom: boolean
  isDoubleIsland: boolean
  flow: RoomFlow
  objective: 'clear' | 'nodes' | 'titan' | 'beacon' | 'survive'
  hazards: RoomHazard[]
  props: RoomProp[]
  doorOptions: DoorOption[]
  isCleared: boolean
  elapsedMs: number
  lastWarnings: WarningZone[]
}

export interface WorldStepContext {
  playerPos?: Vec
  targets?: TargetEntity[]
  emitWarning?: (zone: WarningZone) => void
  onHazardDamage?: (pos: Vec, radius: number, amount: number) => void
}

export interface WorldStepOutput {
  warnings: WarningZone[]
  activeHazards: RoomHazard[]
  pushAt(x: number, y: number): Vec
}

export interface FinishRoomResult {
  cleared?: boolean
  nextDoors?: DoorKind[]
}

export interface RenderPlayer {
  x: number
  y: number
  angle?: number
  hp?: number
  maxHp?: number
  dashing?: boolean
  hitFlash?: number
  recoil?: number
  moving?: boolean
  shield?: number
  maxShield?: number
  satellites?: number
  weaponId?: string
  powerId?: PowerSupplyKind
  reloadProgress?: number
  heatRatio?: number
  overheated?: boolean
  venting?: boolean
  chargeRatio?: number
  batteryRatio?: number
  batteryReady?: boolean
}

export interface RenderEnemy {
  id?: string
  type: string
  x: number
  y: number
  hp?: number
  maxHp?: number
  radius?: number
  hitFlash?: number
  elite?: boolean
  shielded?: boolean
  angle?: number
  /** 特异化招式前摇剩余 ms（>0 时画黄色预警环） */
  windupMs?: number
  /** 招式状态（如 Boss 冲锋蓄力 windup / 过热僵直 stun） */
  aiState?: string
  /** 锁定方向（用于冲锋路径预警带） */
  aiDirX?: number
  aiDirY?: number
}

export interface RenderProjectile {
  x: number
  y: number
  vx?: number
  vy?: number
  radius?: number
  fromEnemy?: boolean
  friendly?: boolean
  chipId?: string
  color?: string
  depth?: number
  life?: number
  weaponId?: string
  shape?: 'bolt' | 'pellet' | 'disc' | 'missile' | 'frost' | 'hole'
  originType?: 'muzzle' | 'trigger' | 'loop'
}

export interface RenderPickup {
  x: number
  y: number
  kind?: string
  color?: string
  label?: string
}

export interface RenderEnemyBeam {
  x: number
  y: number
  x2: number
  y2: number
  width: number
  color: string
  warning: boolean
  ratio: number
}

export interface RenderBoss {
  name?: string
  kind?: 'eye' | 'forge' | 'corona' | string
  x: number
  y: number
  hp?: number
  maxHp?: number
  shielded?: boolean
  phase?: number
  radius?: number
  windupMs?: number
  aiState?: string
  aiDirX?: number
  aiDirY?: number
}

export interface WorldRenderView {
  room: WorldRoom
  timeMs: number
  player?: RenderPlayer
  enemies?: RenderEnemy[]
  projectiles?: RenderProjectile[]
  beams?: RenderBeam[]
  enemyBeams?: RenderEnemyBeam[]
  pickups?: RenderPickup[]
  warnings?: WarningZone[]
  targets?: TargetEntity[]
  exits?: Vec[]
  doors?: DoorOption[]
  boss?: RenderBoss | null
  fx?: FxSystem
  isTrial?: boolean
  shieldActive?: boolean
  overload?: boolean
  hintText?: string
}
