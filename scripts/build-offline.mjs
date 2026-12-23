// 离线单文件构建：先跑 vite build，再把 dist 的 JS 内联成一份可直接双击打开的 HTML。
// 产出：dist/遗星回路-离线版.html（脚本/样式/角色图全内联，无运行时 fetch、无模块跨域）。
import {build} from 'vite'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
process.chdir(root)

console.log('[offline] vite build …')
await build({logLevel: 'warn'})

const dist = path.join(root, 'dist')
let html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8')

// 内联所有 stylesheet link
html = html.replace(/<link[^>]*rel=["']stylesheet["'][^>]*>/gi, m => {
  const mm = m.match(/href=["']([^"']+)["']/)
  if (!mm) return m
  const file = path.join(dist, mm[1].replace(/^\.\//, ''))
  if (!fs.existsSync(file)) return m
  const css = fs.readFileSync(file, 'utf8').replace(/<\/style>/gi, '<\\/style>')
  return `<style>${css}</style>`
})

// 内联 module script（build.assetsInlineLimit 对入口 chunk 无效，这里手工处理）
let inlined = 0
html = html.replace(/<script([^>]*?)src=["']([^"']+)["']([^>]*)><\/script>/gi, (m, a, src, b) => {
  const file = path.join(dist, src.replace(/^\.\//, ''))
  if (!fs.existsSync(file)) return m
  let js = fs.readFileSync(file, 'utf8')
  // 防止 JS 字符串里的 </script> 提前闭合标签
  js = js.replace(/<\/script/gi, '<\\/script')
  inlined++
  const isModule = /type=["']module["']/.test(a + b) || /\btype=["']module["']/.test(m)
  return `<script${isModule ? ' type="module"' : ''}>${js}</script>`
})

// 内联 modulepreload link（如有）
html = html.replace(/<link[^>]*rel=["']modulepreload["'][^>]*>/gi, '')

// 检查残留的外部资源引用
// 模板字符串里的 ${...} 只是 JS 里的动态片段，不是真实的静态引用
const leftovers = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/gi)].map(m => m[1]).filter(u => !u.startsWith('data:') && !u.startsWith('${'))
if (leftovers.length) {
  console.warn('[offline] 仍有外部引用：', leftovers)
}
if (inlined === 0) throw new Error('[offline] 没有找到可内联的入口脚本')

const outFile = path.join(dist, '遗星回路-离线版.html')
fs.writeFileSync(outFile, html, 'utf8')
const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1)
console.log(`[offline] 已生成 ${path.relative(root, outFile)} (${kb} KB, 内联脚本 ${inlined} 个, 外部引用 ${leftovers.length} 个)`)
