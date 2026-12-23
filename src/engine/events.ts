import type {CombatEvent} from '../contracts'

export interface CombatWorld {
  resolveCombatEvent(event: CombatEvent): void
}

const worlds = new Map<number, CombatWorld>()

export function registerCombatWorld(roomId: number, world: CombatWorld): void {
  worlds.set(roomId, world)
}

export function unregisterCombatWorld(roomId: number, world?: CombatWorld): void {
  if (world && worlds.get(roomId) !== world) return
  worlds.delete(roomId)
}

/**
 * 战斗层统一结算入口（计划 §6 约定）。
 * 事件按 roomId 路由到对应模拟世界；切房/重开时旧世界已注销，旧事件不会命中新世界。
 */
export function emitCombatEvent(event: CombatEvent): void {
  const w = worlds.get(event.roomId)
  if (!w) return
  w.resolveCombatEvent(event)
}

export function resetCombatWorlds(): void {
  worlds.clear()
}
