export type Vec = {x:number,y:number}
export type Trigger = 'hit'|'expire'|'tick'|'kill'|'wall'|'delay'
export type PowerId = 'battery'|'magazine'|'heat'
export function powerForPlatform(weaponId:string):PowerId {
  return weaponId==='dawn' ? 'magazine' : weaponId==='void' ? 'heat' : 'battery'
}
export type Behavior = 'projectile'|'beam'|'explosion'|'disc'|'arc'|'field'|'persistent'|'direct'
export interface Chip {
  requires?:Behavior[]
  provides?:Behavior[]
  id:string
  name:string
  kind:'emit'|'mod'|'trigger'|'loop'
  trigger?:Trigger
  appliesTo?:string[]
  count?:number // mod multiplicity
  target?:number // loop destination slot
}
export type Slots = (Chip|null)[]
export interface Link {from:number;to:number;kind:'mod'|'trigger'|'payload'|'loop'}
export interface ChipNode {
  weaponId:string; slot:number; chip:Chip; mods:Chip[]; depth:number
  next?:{on:Trigger;node:ChipNode;loop:boolean}
}
export interface Graph {
  hint?:string
  weaponId:string
  powerId:PowerId
  castCost:number // Highest single-shot cost for capacity checks
  shotCosts:number[]
  roots:ChipNode[]
  links:Link[]
  errors:{slot:number;message:string}[]
  skipped:{slot:number;target:number;message:string}[]
}
export interface Shot {
  originType:'muzzle'|'trigger'|'loop'
  roomId:number;rootId:number;node:ChipNode;pos:Vec;angle:number
  index:number;count:number
  /** 产生本发次的触发来源（仅 trigger / loop 子段有；奇物据此识别撞墙折返等真实事件） */
  via?:Trigger
  /** 本根事件首次「撞墙折返」真实产生的子段（同一组发射共用） */
  firstWall?:boolean
  /** 本根事件首次实际成功扣费的回流执行（同一组发射共用） */
  firstLoop?:boolean
  /** 同一次 emit 组（triple 等多份 shot 共用），奇物「首个直接命中」按组消费 */
  emitId?:number
}
export interface ChipHost {
  spawn(shot:Shot):void // one attack group per call, apply spread using index/count
  spend(round:number):boolean
  active():number
  overload():void
  /** 可选：宿主是否仍存活（玩家死亡后计时任务与触发失效；缺省视为存活） */
  alive?():boolean
}
export interface CombatEvent {
  roomId:number;rootId:number;source:string;target?:string;pos:Vec
  type:Trigger|'damage'|'explosion';step:number;damage?:number
}
export interface TargetEntity extends Vec {
  id:string;tag:string;hp:number;radius:number
}
export interface Room {
  seed:number; chapter:number; index:number
  grid:number[][] // 0 floor 1 wall 2 pit
  spawn:Vec; enemies:(Vec & {type:string; elite?:boolean})[]; targets:TargetEntity[]; exits:Vec[]
  canWalk(x:number,y:number):boolean
  canFly(x:number,y:number):boolean
  canShoot(x:number,y:number):boolean
}
export interface AssemblySnapshot {weaponId?:string; powerId?:PowerId; slots:Slots;bag:Chip[]}
export interface WarningZone extends Vec {radius:number; fireAt:number; kind?:'bomb'|'spawn'|'elite_drop'}
