// 离线冒烟：dist 静态站 + dist/遗星回路-离线版.html（断网 file:// 双击场景）
// 用本机 Chrome 无头 + playwright-core 驱动真实输入（开始 → 自瞄 → 按住左键 → 确认造成伤害）。
import {chromium} from 'playwright-core'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const chrome = [
  process.env.YXH_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean).find(p => fs.existsSync(p))
if (!chrome) throw new Error('未找到 Chrome/Edge 可执行文件')
console.log(`[smoke] browser: ${chrome}`)
const staticIndex = path.join(dist, 'index.html')
const offlineFile = path.join(dist, '遗星回路-离线版.html')
if (!fs.existsSync(staticIndex)) throw new Error('dist/index.html 不存在，请先运行 npm run build')
if (!fs.existsSync(offlineFile)) throw new Error('离线 HTML 不存在，请先运行 npm run offline')

const MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon'}
const server = await new Promise(resolve => {
  const s = http.createServer((req, res) => {
    const u = decodeURIComponent((req.url || '/').split('?')[0])
    const rel = u === '/' ? 'index.html' : u.replace(/^\/+/, '')
    const file = path.join(dist, rel)
    if (!file.startsWith(dist) || !fs.existsSync(file)) { res.statusCode = 404; res.end('not found'); return }
    res.setHeader('content-type', MIME[path.extname(file)] || 'application/octet-stream')
    fs.createReadStream(file).pipe(res)
  })
  s.listen(0, '127.0.0.1', () => resolve(s))
})
const httpUrl = `http://127.0.0.1:${server.address().port}/?seed=42`
const fileUrl = pathToFileURL(offlineFile).href

const browser = await chromium.launch({executablePath: chrome, headless: true, args: ['--mute-audio']})
const results = []
const check = (name, ok, extra = '') => { results.push({name, ok: !!ok}); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`) }

async function playCheck(label, page) {
  const errors = []
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()) })
  page.on('pageerror', e => errors.push('pageerror: ' + (e.stack || e.message)))
  await page.waitForSelector('#yxh-start-btn', {timeout: 15000})
  await page.locator('#yxh-start-btn').click()
  await page.waitForTimeout(500)
  const boot = await page.evaluate(() => {
    const g = window.__YIXING_GAME__
    return g ? {mode: g.mode, idx: g.run?.roomIndex, seed: g.run?.seed, room: g.room?.templateId, canvas: [g.canvas.width, g.canvas.height]} : null
  })
  check(`${label}: 启动并进入首房`, boot && boot.mode === 'playing' && boot.idx === 0 && boot.room === 'double_island', JSON.stringify(boot))
  await page.keyboard.press('j')
  await page.mouse.move(640, 360)
  await page.mouse.down()
  await page.waitForTimeout(2600)
  await page.mouse.up()
  const st = await page.evaluate(() => {
    const g = window.__YIXING_GAME__
    const s = g.sim
    return {mode: g.mode, hp: s?.player.hp, shots: s?.counters.shots, hits: s?.counters.hits, dmg: s?.counters.damageDealt, kills: s?.counters.kills, cleared: g.clearedHandled, energy: Math.round(s?.player.energy ?? 0)}
  })
  check(`${label}: 移动/射击/命中结算正常`, st.shots > 0 && st.hits > 0 && st.dmg > 0, JSON.stringify(st))
  check(`${label}: 无控制台错误`, errors.length === 0, errors.slice(0, 4).join(' | '))
  return errors
}

// 1) 静态站（http）
{
  const page = await browser.newPage({viewport: {width: 1280, height: 720}})
  const requests = []
  page.on('request', r => requests.push(r.url()))
  await page.goto(httpUrl, {waitUntil: 'load'})
  await playCheck('静态站', page)
  check('静态站: 仅加载本地资源', requests.every(u => u.startsWith(httpUrl.replace(/\?.*$/, '')) || u.startsWith('data:')), `requests=${requests.length}`)
  await page.close()
}

// 2) 离线单文件（file:// + 断网上下文）
{
  const context = await browser.newContext({viewport: {width: 1280, height: 720}, offline: true})
  const page = await context.newPage()
  const requests = []
  page.on('request', r => requests.push(r.url()))
  await page.goto(fileUrl, {waitUntil: 'load'})
  await playCheck('离线版', page)
  const external = requests.filter(u => !u.startsWith('file:') && !u.startsWith('data:') && !u.startsWith('blob:'))
  check('离线版: 断网下零外部请求（脚本/样式/角色图全内联）', external.length === 0, `requests=${requests.length}, external=${external.slice(0, 3).join(',')}`)
  await context.close()
}

await browser.close()
server.close()
const failed = results.filter(r => !r.ok)
console.log(`\nSMOKE SUMMARY: ${results.length - failed.length}/${results.length} passed`)
if (failed.length) { console.log('FAILED: ' + failed.map(f => f.name).join(' | ')); process.exit(1) }
console.log('OFFLINE SMOKE PASSED')
