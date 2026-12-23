import { CHIP_DEFS } from '../content/chips'
import { CURIO_BY_ID } from '../content/curios'

export const CODEX_STORAGE_KEY = 'yixing:codex-v1'

export interface CodexState {
  chips: string[]
  curios: string[]
}

let memoryFallback: CodexState = { chips: [], curios: [] }

function sanitizeIds(raw: unknown, valid: Record<string, unknown>): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string' || !item || seen.has(item)) continue
    if (!(item in valid)) continue
    seen.add(item)
    out.push(item)
  }
  return out
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
    if (typeof localStorage !== 'undefined') return localStorage
  } catch {
    // 隐私模式或禁用存储时静默回退到内存
  }
  return null
}

function cloneState(s: CodexState): CodexState {
  return { chips: [...s.chips], curios: [...s.curios] }
}

/** 读取图鉴解锁状态（仅保留当前版本有效的芯片与奇物 ID）。 */
export function loadCodex(): CodexState {
  const storage = getStorage()
  if (!storage) return cloneState(memoryFallback)
  try {
    const raw = storage.getItem(CODEX_STORAGE_KEY)
    if (!raw) return { chips: [], curios: [] }
    const parsed = JSON.parse(raw) as Partial<CodexState>
    const state: CodexState = {
      chips: sanitizeIds(parsed?.chips, CHIP_DEFS),
      curios: sanitizeIds(parsed?.curios, CURIO_BY_ID),
    }
    memoryFallback = cloneState(state)
    return state
  } catch {
    return cloneState(memoryFallback)
  }
}

function saveCodex(state: CodexState): void {
  memoryFallback = cloneState(state)
  const storage = getStorage()
  if (!storage) return
  try {
    storage.setItem(CODEX_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // 存储配额满或被拦截时静默忽略
  }
}

export function unlockCodexChips(ids: string[]): CodexState {
  const state = loadCodex()
  const set = new Set(state.chips)
  let changed = false
  for (const id of ids) {
    if (!id || set.has(id) || !(id in CHIP_DEFS)) continue
    set.add(id)
    state.chips.push(id)
    changed = true
  }
  if (changed) saveCodex(state)
  return state
}

export function unlockCodexChip(id: string): CodexState {
  return unlockCodexChips([id])
}

export function unlockCodexCurios(ids: string[]): CodexState {
  const state = loadCodex()
  const set = new Set(state.curios)
  let changed = false
  for (const id of ids) {
    if (!id || set.has(id) || !(id in CURIO_BY_ID)) continue
    set.add(id)
    state.curios.push(id)
    changed = true
  }
  if (changed) saveCodex(state)
  return state
}

export function unlockCodexCurio(id: string): CodexState {
  return unlockCodexCurios([id])
}

export function resetCodex(): void {
  memoryFallback = { chips: [], curios: [] }
  const storage = getStorage()
  if (!storage) return
  try {
    storage.removeItem(CODEX_STORAGE_KEY)
  } catch {
    // ignore
  }
}
