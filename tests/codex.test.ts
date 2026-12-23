import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CHIP_IDS } from '../src/content/chips'
import { CURIOS } from '../src/content/curios'
import {
  CODEX_STORAGE_KEY,
  loadCodex,
  resetCodex,
  unlockCodexChip,
  unlockCodexChips,
  unlockCodexCurio,
  unlockCodexCurios,
} from '../src/core/codex'

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() { return map.size },
    clear() { map.clear() },
    getItem(k: string) { return map.has(k) ? map.get(k)! : null },
    key(i: number) { return [...map.keys()][i] ?? null },
    removeItem(k: string) { map.delete(k) },
    setItem(k: string, v: string) { map.set(k, String(v)) },
  }
}

describe('图鉴解锁持久化 (codex)', () => {
  const origLocalStorage = globalThis.localStorage

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: makeMemoryStorage(),
      configurable: true,
      writable: true,
    })
    resetCodex()
  })

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: origLocalStorage,
      configurable: true,
      writable: true,
    })
  })

  it('默认空图鉴，且可解锁并持久化芯片与奇物', () => {
    expect(loadCodex()).toEqual({ chips: [], curios: [] })

    unlockCodexChip('pulse')
    unlockCodexCurio('gravity')

    expect(loadCodex()).toEqual({ chips: ['pulse'], curios: ['gravity'] })
    const raw = globalThis.localStorage.getItem(CODEX_STORAGE_KEY)
    expect(raw).toBeTruthy()
    expect(JSON.parse(raw!)).toEqual({ chips: ['pulse'], curios: ['gravity'] })
  })

  it('自动去重并过滤无效 ID 与借用芯片 ID', () => {
    unlockCodexChips(['pulse', 'pulse', '__borrowed_triple__', 'not-a-chip', 'scatter'])
    unlockCodexCurios(['entropy', 'entropy', 'fake-curio', 'beacon'])

    expect(loadCodex()).toEqual({
      chips: ['pulse', 'scatter'],
      curios: ['entropy', 'beacon'],
    })
  })

  it('支持全部当前版本芯片与奇物 ID', () => {
    unlockCodexChips(CHIP_IDS)
    unlockCodexCurios(CURIOS.map(c => c.id))

    const loaded = loadCodex()
    expect(loaded.chips.length).toBe(CHIP_IDS.length)
    expect(loaded.curios.length).toBe(CURIOS.length)

    resetCodex()
    expect(loadCodex()).toEqual({ chips: [], curios: [] })
  })

  it('localStorage 数据损坏时静默回退而不抛错', () => {
    globalThis.localStorage.setItem(CODEX_STORAGE_KEY, '{broken-json')
    expect(() => loadCodex()).not.toThrow()
    expect(loadCodex()).toEqual({ chips: [], curios: [] })
  })
})
