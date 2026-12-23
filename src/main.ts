import {Game} from './engine/game'

function boot(): void {
  const canvas = document.getElementById('game') as HTMLCanvasElement | null
  const ui = document.getElementById('ui') as HTMLElement | null
  if (!canvas || !ui) {
    console.error('[遗星回路] 找不到 #game / #ui 容器')
    return
  }
  try {
    const game = new Game(canvas, ui)
    document.getElementById('boot-note')?.remove()
    ;(window as unknown as {__YIXING_GAME__?: Game}).__YIXING_GAME__ = game
  } catch (err) {
    console.error('[遗星回路] 启动失败', err)
    const box = document.createElement('pre')
    box.style.cssText = 'position:fixed;left:16px;top:16px;color:#ff9aa8;background:#1a0b16;padding:12px;z-index:999;white-space:pre-wrap;'
    box.textContent = `启动失败：${err instanceof Error ? err.message : String(err)}`
    document.body.appendChild(box)
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot)
else boot()
