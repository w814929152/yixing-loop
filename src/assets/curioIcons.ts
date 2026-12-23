/**
 * Day3 新增奇物的 32×32 可辨认轮廓占位图标（SVG data URL）。
 * 正式美术待设计定稿后另行批做；这里只保证名称/效果在 HUD、重组页与结算页可辨认。
 */
const svgUrl = (color: string, inner: string): string => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32" fill="none" stroke-linecap="round" stroke-linejoin="round">'
  + `<rect x="1" y="1" width="30" height="30" rx="7" fill="#0b1220" stroke="${color}" stroke-opacity="0.55" stroke-width="1.5"/>`
  + inner
  + '</svg>'
)

export const CURIO_ICON_URLS: Record<string, string> = {
  // 蓄压线圈 + 闪电
  accumulator: svgUrl('#fde047',
    '<path d="M11 25c-4-3 4-4 0-8s4-5 0-9" stroke="#fde047" stroke-width="2.4"/>'
    + '<path d="M16 25c-4-3 4-4 0-8s4-5 0-9" stroke="#fde047" stroke-width="2.4" opacity="0.72"/>'
    + '<path d="M24 6l-5 9h4l-2 11" stroke="#ffffff" stroke-width="2"/>'),
  // 冲刺箭头 + 信标靶环
  beacon: svgUrl('#38bdf8',
    '<circle cx="22" cy="10" r="5" stroke="#38bdf8" stroke-width="2"/>'
    + '<circle cx="22" cy="10" r="1.6" fill="#38bdf8" stroke="none"/>'
    + '<path d="M6 26l11-11" stroke="#38bdf8" stroke-width="2.4" stroke-dasharray="3 3"/>'
    + '<path d="M11 15h6v6" stroke="#ffffff" stroke-width="2.2"/>'),
  // 双棱柱 + 贯穿射线
  polarPrism: svgUrl('#818cf8',
    '<path d="M9 25L16 7l7 18z" stroke="#818cf8" stroke-width="2"/>'
    + '<path d="M18 25l5-12 5 12z" stroke="#ffffff" stroke-width="1.8" opacity="0.82"/>'
    + '<path d="M2 16h28" stroke="#818cf8" stroke-width="1.8" stroke-dasharray="2 2"/>'),
  // 折返 U 形箭头 + 墙面
  returnLens: svgUrl('#fb923c',
    '<path d="M7 25V14a8 8 0 0 1 16 0v11" stroke="#fb923c" stroke-width="2.4"/>'
    + '<path d="M18 20l5 5 5-5" stroke="#ffffff" stroke-width="2.2"/>'
    + '<rect x="27" y="6" width="3" height="20" fill="#fb923c" opacity="0.7" stroke="none"/>'),
  // 结霜飞轮
  frostWheel: svgUrl('#67e8f9',
    '<circle cx="16" cy="16" r="8.5" stroke="#67e8f9" stroke-width="2.2"/>'
    + '<path d="M16 5v22M5 16h22M8.2 8.2l15.6 15.6M23.8 8.2L8.2 23.8" stroke="#67e8f9" stroke-width="1.4" opacity="0.55"/>'
    + '<circle cx="16" cy="16" r="2.6" fill="#ffffff" stroke="none"/>'),
  // 闭环印 + 对勾
  loopSeal: svgUrl('#e879f9',
    '<path d="M25.5 16a9.5 9.5 0 1 1-3.2-7.1" stroke="#e879f9" stroke-width="2.4"/>'
    + '<path d="M22 5l3.2 4.2-5.2 1" stroke="#e879f9" stroke-width="2.2"/>'
    + '<path d="M11.5 16.5l3 3 6-6" stroke="#ffffff" stroke-width="2.2"/>'),
  // 蜂窝陶片
  heatTile: svgUrl('#f97316',
    '<path d="M16 4l10.4 6v12L16 28 5.6 22V10z" stroke="#f97316" stroke-width="2.2" fill="#f97316" fill-opacity="0.14"/>'
    + '<path d="M16 10l5.2 3v6L16 22l-5.2-3v-6z" stroke="#ffffff" stroke-width="1.5" opacity="0.75"/>'),
  // 维修徽记（十字徽章）
  repairBadge: svgUrl('#34d399',
    '<rect x="6" y="5" width="20" height="22" rx="4" stroke="#34d399" stroke-width="2.2" fill="#34d399" fill-opacity="0.12"/>'
    + '<path d="M16 10v12M10 16h12" stroke="#ffffff" stroke-width="2.6"/>'),
  // 节拍盘
  tempoWheel: svgUrl('#f0abfc',
    '<circle cx="16" cy="17" r="9" stroke="#f0abfc" stroke-width="2.2"/>'
    + '<path d="M16 17V10" stroke="#ffffff" stroke-width="2.2"/>'
    + '<path d="M16 5v2M9 8l1.5 1.5M23 8l-1.5 1.5" stroke="#f0abfc" stroke-width="1.8"/>'
    + '<circle cx="16" cy="17" r="1.8" fill="#f0abfc" stroke="none"/>'),
  // 单片护膜（半相盾）
  phaseFilm: svgUrl('#60a5fa',
    '<path d="M16 4l9 3.5v8.5c0 6-4 9.6-9 12-5-2.4-9-6-9-12V7.5z" stroke="#60a5fa" stroke-width="2.2" fill="#60a5fa" fill-opacity="0.12"/>'
    + '<path d="M16 5v22" stroke="#ffffff" stroke-width="1.6" opacity="0.7" stroke-dasharray="2.5 2.5"/>'
    + '<path d="M11 13l10 8" stroke="#60a5fa" stroke-width="1.8" opacity="0.85"/>'),
}
