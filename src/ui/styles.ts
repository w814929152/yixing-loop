export const UI_CSS = `
.yxh-root {
  position: absolute;
  inset: 0;
  pointer-events: none;
  font-family: "Microsoft YaHei", "PingFang SC", system-ui, sans-serif;
  color: #f3f7ff;
  user-select: none;
  overflow: hidden;
  z-index: 20;
}
.yxh-root * { box-sizing: border-box; }
.yxh-interactive { pointer-events: auto; }

/* ---- Panels ---- */
.yxh-panel {
  background: rgba(18, 14, 34, 0.88);
  border: 2px solid #44537d;
  border-radius: 6px;
  box-shadow: 0 4px 18px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(120, 228, 255, 0.14);
}
.yxh-btn {
  pointer-events: auto;
  cursor: pointer;
  background: #231b3d;
  color: #eef9ff;
  border: 2px solid #596fa3;
  border-radius: 5px;
  padding: 6px 12px;
  font-size: 13px;
  font-weight: 700;
  transition: transform 0.08s ease, border-color 0.12s ease, background 0.12s ease;
}
.yxh-btn:hover { border-color: #54f5ff; background: #2c2450; }
.yxh-btn:active { transform: translateY(1px); }
.yxh-btn:disabled { opacity: 0.38; cursor: not-allowed; filter: grayscale(0.55); pointer-events: none; }
.yxh-btn-primary { border-color: #4bf2ff; background: #173852; color: #d8fbff; }
.yxh-btn-primary:hover { background: #1e4b6c; border-color: #8af9ff; }
.yxh-btn-warn { border-color: #ffd166; color: #ffe7a1; background: #3b2a1d; }
.yxh-btn-danger { border-color: #ff5b7f; color: #ffd1dc; background: #3b1c2d; }
.yxh-btn-xs { padding: 2px 8px; font-size: 10.5px; border-width: 1.5px; }

/* ---- HUD ---- */
.yxh-hud-tl {
  position: absolute; top: 10px; left: 10px;
  display: flex; flex-direction: column; gap: 6px;
}
.yxh-hp-card {
  display: flex; align-items: center; gap: 8px; padding: 6px 10px 6px 6px;
  min-width: 224px;
}
.yxh-avatar {
  width: 44px; height: 44px; border-radius: 5px;
  background: #271a42; border: 2px solid #6379b5;
  image-rendering: pixelated; object-fit: cover; flex-shrink: 0;
}
.yxh-bars { flex: 1; display: flex; flex-direction: column; gap: 4px; }
.yxh-hp-label { display: flex; justify-content: space-between; font-size: 11px; font-weight: 700; color: #f6e7f7; }
.yxh-hp-segs { display: flex; gap: 2px; height: 10px; }
.yxh-hp-seg { flex: 1; background: #2b1d36; border-radius: 1px; }
.yxh-hp-seg.on { background: linear-gradient(180deg, #ff66a8, #e63973); }
.yxh-en-track { height: 6px; background: #142236; border-radius: 2px; overflow: hidden; }
.yxh-en-fill { height: 100%; background: linear-gradient(90deg, #27c8ff, #6dfff7); transition: width 0.08s linear; }
.yxh-res-head { display: flex; justify-content: space-between; align-items: center; gap: 6px; font-size: 10.5px; font-weight: 800; color: #dce8ff; margin-bottom: 3px; }
.yxh-res-action { font-size: 9.5px; font-weight: 700; color: #9ec8ff; opacity: 0.92; white-space: nowrap; }
.yxh-res-action.warn { color: #ffd166; }
.yxh-res-action.danger { color: #ff6b8b; }
.yxh-res-track { position: relative; height: 8px; background: #131c30; border: 1px solid #35476e; border-radius: 3px; overflow: visible; }
.yxh-res-fill { height: 100%; border-radius: 2px; transition: width 0.07s linear; }
.yxh-res-fill.battery { background: linear-gradient(90deg, #23b8ff, #6dfff7); box-shadow: 0 0 6px rgba(84, 245, 255, 0.45); }
.yxh-res-fill.battery.low { background: linear-gradient(90deg, #3c5470, #6482a3); box-shadow: none; }
.yxh-res-fill.magazine { background: linear-gradient(90deg, #ffba42, #ffe588); }
.yxh-res-fill.magazine.reloading { background: linear-gradient(90deg, #ffd166, #fff2b2); animation: yxhPulse 0.45s infinite alternate; }
.yxh-res-fill.heat { background: linear-gradient(90deg, #ffba42, #ff683b); }
.yxh-res-fill.heat.venting { background: linear-gradient(90deg, #54f5ff, #bdfaff); }
.yxh-res-fill.heat.overheated { background: linear-gradient(90deg, #ff335c, #ff859d); animation: yxhPulse 0.25s infinite alternate; }
.yxh-cost-tick {
  position: absolute; top: -2px; bottom: -2px; width: 2px;
  background: #ffffff; box-shadow: 0 0 5px #4bf2ff; border-radius: 1px; z-index: 2; pointer-events: none;
}
.yxh-cost-tick.low { background: #ffd166; box-shadow: 0 0 6px #ff6b6b; }
.yxh-ammo-pips { display: flex; gap: 2px; height: 8px; align-items: center; }
.yxh-ammo-pip { flex: 1; height: 7px; border-radius: 1.5px; background: #1e243a; border: 1px solid #3c4666; }
.yxh-ammo-pip.on { background: linear-gradient(180deg, #ffe588, #f2a93b); border-color: #fff2b2; }
@keyframes yxhPulse { from { opacity: 0.68; } to { opacity: 1; } }
.yxh-shard-pill {
  display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; width: fit-content;
  font-size: 13px; font-weight: 800; color: #ffe588;
}
.yxh-diamond { width: 10px; height: 10px; background: #ffd166; transform: rotate(45deg); box-shadow: 0 0 6px #ffaa2b; }
.yxh-tl-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; max-width: 280px; }
.yxh-curio-row { display: inline-flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.yxh-curio-badge {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 2px 5px; border-radius: 4px;
  background: rgba(24, 18, 44, 0.9);
  border: 1.5px solid #6b5fa8;
  font-size: 11px; font-weight: 700; color: #e8e0ff;
  pointer-events: auto; cursor: help;
}
.yxh-curio-badge img { width: 22px; height: 22px; image-rendering: pixelated; object-fit: contain; display: block; }
.yxh-curio-badge.compact { padding: 2px; }
.yxh-shop-meta-right { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.yxh-end-curios { display: flex; justify-content: center; align-items: center; gap: 6px; margin-top: 8px; flex-wrap: wrap; }

.yxh-hud-tr {
  position: absolute; top: 10px; right: 10px;
  display: flex; align-items: center; gap: 6px;
  z-index: 35;
}
.yxh-stage-pill { display: flex; align-items: center; gap: 10px; padding: 7px 14px; font-size: 14px; font-weight: 700; }
.yxh-stage-code { color: #54f5ff; font-family: monospace; font-size: 13px; }
.yxh-icon-btn { width: 34px; height: 34px; padding: 0; display: grid; place-items: center; font-size: 15px; }

.yxh-boss-bar {
  position: absolute; top: 10px; left: 50%; transform: translateX(-50%);
  width: 360px; padding: 6px 14px 8px; text-align: center;
}
.yxh-boss-name { font-size: 13px; font-weight: 800; margin-bottom: 5px; letter-spacing: 1px; color: #fff0f5; }
.yxh-boss-track { height: 10px; background: #261428; border: 1px solid #6b3c58; border-radius: 2px; overflow: hidden; }
.yxh-boss-fill { height: 100%; background: linear-gradient(90deg, #ff3e73, #ff7eb6); transition: width 0.08s linear; }
.yxh-boss-fill.shielded { background: linear-gradient(90deg, #ffae2b, #ffe585); }

.yxh-hud-bl {
  position: absolute; bottom: 10px; left: 10px; padding: 6px 8px;
}
.yxh-weapon-title { font-size: 11.5px; font-weight: 800; color: #eef8ff; margin-bottom: 4px; display: flex; justify-content: space-between; align-items: center; gap: 6px; }
.yxh-power-chip { font-size: 9px; font-weight: 800; padding: 1px 5px; border-radius: 3px; background: #1e2c4a; border: 1px solid #5678b5; color: #a7dcff; white-space: nowrap; }
.yxh-power-chip.magazine { border-color: #ffd166; color: #ffe599; background: #362814; }
.yxh-power-chip.heat { border-color: #ff7c5c; color: #ffcabd; background: #381e1a; }
.yxh-mini-slots { display: flex; gap: 3px; align-items: center; }
.yxh-mini-slots.many-slots { gap: 2px; }
.yxh-mini-slots.many-slots .yxh-mini-slot { width: 22px; height: 24px; font-size: 8.5px; }
@media (max-width: 1060px) {
  .yxh-mini-slots.many-slots .yxh-mini-gun { min-width: 24px; font-size: 9px; padding: 0 3px; }
  .yxh-mini-slots.many-slots .yxh-mini-slot { width: 20px; height: 22px; font-size: 8px; }
  .yxh-hud-bc { gap: 6px; padding: 4px 8px; font-size: 10px; }
}
.yxh-mini-gun {
  min-width: 28px; height: 24px; padding: 0 4px; border-radius: 4px;
  background: linear-gradient(180deg, #1b3652, #122138); border: 1.5px solid #58f2ff;
  display: grid; place-items: center; font-size: 10px; font-weight: 900; color: #d8fbff;
  box-shadow: inset 0 0 8px rgba(84, 245, 255, 0.25); flex-shrink: 0;
}
.yxh-mini-divider { width: 1.5px; height: 16px; background: #4a5b88; margin: 0 1px; flex-shrink: 0; }
.yxh-mini-slot {
  width: 24px; height: 24px; border-radius: 3px; background: #141028; border: 1.5px solid #495782;
  display: grid; place-items: center; font-size: 9px; font-weight: 800; color: #6f7fa8;
}
.yxh-mini-slot.emit { border-color: #4bf2ff; color: #6cf8ff; background: #142a40; }
.yxh-mini-slot.mod { border-color: #ff6cd2; color: #ff9be2; background: #2e1638; }
.yxh-mini-slot.trigger { border-color: #ffd166; color: #ffe194; background: #332515; }
.yxh-mini-slot.loop { border-color: #ff9f43; color: #ffd49c; background: #362013; }
.yxh-mini-slot.inactive { opacity: 0.42; filter: grayscale(0.88); border-style: dashed; border-color: #7c879e; }

.yxh-hud-br {
  position: absolute; bottom: 10px; right: 10px;
  display: flex; align-items: center; gap: 6px;
}
.yxh-keycap {
  display: inline-block; padding: 1px 5px; border-radius: 3px;
  background: #eff7ff; color: #161029; font-family: monospace; font-size: 10px; font-weight: 800;
}
.yxh-hud-bc {
  position: absolute; bottom: 10px; left: 50%; transform: translateX(-50%);
  padding: 5px 10px; display: flex; gap: 9px; align-items: center; font-size: 10.5px; font-weight: 700; color: #d8e5ff;
  white-space: nowrap;
}
.yxh-hud-status {
  position: absolute; top: 68px; left: 50%; transform: translateX(-50%);
  display: flex; gap: 8px;
}
.yxh-pill-warn {
  padding: 3px 10px; border-radius: 999px; background: rgba(102, 22, 42, 0.92);
  border: 1.5px solid #ff5879; font-size: 11px; font-weight: 800; color: #ffd7e0;
}
.yxh-banner {
  position: absolute; top: 102px; left: 50%; transform: translateX(-50%);
  padding: 8px 20px; border-radius: 6px; font-size: 15px; font-weight: 800; letter-spacing: 1px;
  background: rgba(16, 12, 32, 0.94); border: 2px solid #54f5ff; color: #eefcff;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.6); transition: opacity 0.2s ease;
}
.yxh-banner.warn { border-color: #ffd166; color: #ffe7a1; }
.yxh-banner.boss { border-color: #ff4e79; color: #ffd0dc; }
.yxh-banner.ok { border-color: #5cf29c; color: #d2ffe4; }

/* ---- Modal Backdrop ---- */
.yxh-modal-mask {
  position: absolute; inset: 0; pointer-events: auto;
  background: rgba(10, 6, 22, 0.78); backdrop-filter: blur(2px);
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  padding: 12px; z-index: 40;
}
.yxh-modal-title {
  font-size: 22px; font-weight: 900; letter-spacing: 2px; margin-bottom: 12px;
  color: #f4fbff; text-shadow: 0 0 14px rgba(84, 245, 255, 0.45);
  display: flex; align-items: center; gap: 12px;
}
.yxh-modal-title::before, .yxh-modal-title::after {
  content: ""; width: 42px; height: 2px; background: linear-gradient(90deg, transparent, #54f5ff);
}
.yxh-modal-title::after { background: linear-gradient(270deg, transparent, #54f5ff); }

/* ---- Assembly (Chip Editor) ---- */
.yxh-assembly {
  width: min(936px, 100%); max-height: 96%; overflow-y: auto; display: flex; flex-direction: column; gap: 6px;
  padding: 10px 14px;
}
.yxh-assembly > * { flex-shrink: 0; }
.yxh-assembly-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.yxh-assembly-sub { font-size: 11.5px; color: #b5c6eb; }
.yxh-loadout-bar {
  display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px;
  padding: 6px 9px; background: rgba(13, 12, 30, 0.88); border: 1px solid #354770; border-radius: 6px;
}
.yxh-switch-group { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.yxh-switch-label { font-size: 10.5px; font-weight: 800; color: #8fa5d4; margin-right: 2px; }
.yxh-switch-pill {
  pointer-events: auto; cursor: pointer; font-size: 11px; font-weight: 800;
  padding: 3px 8px; border-radius: 4px; background: #1a1633; color: #b9c9eb;
  border: 1.5px solid #445582; transition: border-color 0.1s ease, background 0.1s ease, color 0.1s ease;
}
.yxh-switch-pill:hover { border-color: #6df2ff; color: #ffffff; }
.yxh-switch-pill.active { border-color: #4bf2ff; background: #173c57; color: #e2fcff; box-shadow: 0 0 8px rgba(75, 242, 255, 0.35); }
.yxh-switch-pill.power.active { border-color: #ffd166; background: #3b2b15; color: #fff1bf; box-shadow: 0 0 8px rgba(255, 209, 102, 0.3); }
.yxh-switch-pill:disabled { opacity: 0.35; cursor: not-allowed; filter: grayscale(0.7); }
.yxh-slots-wrap {
  position: relative; padding: 32px 8px 24px; background: rgba(11, 8, 24, 0.92);
  border: 1.5px solid #3c4d7a; border-radius: 6px;
}
.yxh-link-svg {
  position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; z-index: 3;
}
.yxh-slots-row { position: relative; display: flex; gap: 7px; justify-content: center; align-items: center; flex-wrap: nowrap; z-index: 2; }
.yxh-gun-anchor {
  width: 118px; height: 90px; border-radius: 7px; flex-shrink: 0;
  background: linear-gradient(180deg, #1b3652 0%, #121c33 100%);
  border: 2px solid #54f5ff; box-shadow: 0 0 14px rgba(84, 245, 255, 0.25), inset 0 1px 0 rgba(255,255,255,0.2);
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
  padding: 13px 5px 4px; text-align: center; cursor: default; position: relative;
  transition: box-shadow 0.12s ease, transform 0.12s ease;
}
.yxh-gun-anchor:hover { box-shadow: 0 0 18px rgba(84, 245, 255, 0.52); transform: translateY(-1px); }
.yxh-gun-tag { position: absolute; top: 3px; left: 4px; font-size: 7.5px; font-weight: 900; background: #54f5ff; color: #0e1628; padding: 0 4px; border-radius: 2px; white-space: nowrap; }
.yxh-gun-icon { font-size: 14px; line-height: 1; }
.yxh-gun-name { font-size: 11px; font-weight: 900; color: #eefcff; line-height: 1.15; }
.yxh-gun-attack { font-size: 8.5px; color: #9de5ff; line-height: 1.15; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.yxh-gun-power { font-size: 8.5px; font-weight: 800; color: #ffe588; background: rgba(0,0,0,0.42); padding: 1px 4px; border-radius: 3px; margin-top: 1px; }
.yxh-gun-stats { font-size: 8px; color: #b7d8ff; line-height: 1.2; text-align: center; }
.yxh-no-attack-pill {
  font-size: 9px; font-weight: 800; padding: 1px 5px; border-radius: 3px;
  background: #3d2415; border: 1px solid #ff9f43; color: #ffe0a3; white-space: nowrap;
}
.yxh-asm-guide {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
  padding: 5px 9px; background: rgba(18, 28, 48, 0.9); border: 1px solid #3f6d8f; border-radius: 5px;
  font-size: 10.5px; color: #d6ecff;
}
.yxh-guide-steps { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
.yxh-guide-step { color: #8faed4; display: inline-flex; align-items: center; gap: 3px; }
.yxh-guide-step.done { color: #69f7b5; font-weight: 800; }
.yxh-gun-sep { display: flex; align-items: center; color: #54f5ff; font-size: 13px; font-weight: 900; opacity: 0.78; flex-shrink: 0; }
.yxh-chip-slot {
  width: 72px; height: 82px; border-radius: 6px; background: #17122d;
  border: 2px dashed #4a5b88; display: flex; flex-direction: column; align-items: center; justify-content: center;
  cursor: pointer; position: relative; padding: 13px 3px 4px; text-align: center; flex-shrink: 0;
  transition: border-color 0.1s ease, transform 0.1s ease, box-shadow 0.1s ease, opacity 0.12s ease, filter 0.12s ease;
}
.yxh-chip-slot.filled { border-style: solid; }
.yxh-chip-slot.emit { border-color: #4bf2ff; background: #11293f; }
.yxh-chip-slot.mod { border-color: #ff6cd2; background: #2d1437; }
.yxh-chip-slot.trigger { border-color: #ffd166; background: #332412; }
.yxh-chip-slot.loop { border-color: #ff9f43; background: #351f12; }
.yxh-chip-slot.selected { box-shadow: 0 0 0 3px #ffffff, 0 0 16px #54f5ff; transform: translateY(-2px); }
.yxh-chip-slot.inactive {
  filter: grayscale(0.84); opacity: 0.62; border-style: dashed !important; border-color: #8490a8 !important;
  background-image: repeating-linear-gradient(-45deg, rgba(255,255,255,0.04) 0, rgba(255,255,255,0.04) 4px, transparent 4px, transparent 8px);
}
.yxh-chip-slot.partial {
  border-color: #ffb84d !important;
  border-style: solid;
  box-shadow: 0 0 10px rgba(255, 184, 77, 0.35), inset 0 0 0 1px rgba(255, 209, 102, 0.4);
}
.yxh-chip-slot.partial::after {
  content: ""; position: absolute; top: 4px; right: 4px; width: 6px; height: 6px;
  border-radius: 50%; background: #ffb84d; box-shadow: 0 0 6px #ff9f43;
}
.yxh-chip-slot.error { border-color: #ff5b7f !important; box-shadow: 0 0 10px rgba(255, 68, 104, 0.45); }
.yxh-chip-slot.borrow { border-style: double; border-color: #ffe588; }
.yxh-slot-idx { position: absolute; top: 3px; left: 5px; font-size: 9px; color: #8fa3cf; font-family: monospace; }
.yxh-chip-kind { font-size: 9px; font-weight: 800; padding: 1px 4px; border-radius: 3px; margin-bottom: 4px; background: rgba(0,0,0,0.4); }
.yxh-chip-name {
  display: flex; flex-direction: column; align-items: center; gap: 2px;
  font-size: 10.5px; font-weight: 800; line-height: 1.15; color: #f6fbff; white-space: nowrap;
}
.yxh-chip-name img { width: 20px; height: 20px; object-fit: contain; image-rendering: pixelated; }
.yxh-slots-row.many-slots { gap: 5px; }
.yxh-slots-row.many-slots .yxh-gun-anchor { width: 104px; padding: 12px 4px 4px; }
.yxh-slots-row.many-slots .yxh-chip-slot { width: 69px; height: 82px; }
.yxh-slots-row.dense-slots { gap: 4px; }
.yxh-slots-row.dense-slots .yxh-gun-anchor { width: 96px; height: 84px; padding: 12px 3px 4px; }
.yxh-slots-row.dense-slots .yxh-gun-sep { font-size: 11px; }
.yxh-slots-row.dense-slots .yxh-chip-slot { width: 67px; height: 80px; padding: 12px 2px 4px; }
.yxh-slots-row.dense-slots .yxh-chip-name { font-size: 10px; }
.yxh-slots-row.dense-slots .yxh-chip-name img { width: 18px; height: 18px; }
.yxh-slots-row.dense-slots .yxh-slot-order-tag { font-size: 7.5px; padding: 0 2px; }
.yxh-slot-err-dot, .yxh-slot-inactive-tag, .yxh-slot-partial-tag {
  position: absolute; bottom: -9px; left: 50%; transform: translateX(-50%);
  font-size: 8.5px; font-weight: 800; padding: 1px 4px; border-radius: 3px; white-space: nowrap;
}
.yxh-slot-err-dot { background: #ff3e64; color: #fff; }
.yxh-slot-inactive-tag { background: #4d556b; color: #ffe7a1; border: 1px solid #8f9bb5; }
.yxh-slot-partial-tag { background: #422b12; color: #ffd98a; border: 1px solid #ffb84d; }
.yxh-slot-order-tag {
  position: absolute; top: 2px; right: 3px;
  font-size: 8px; font-weight: 900; line-height: 1.35;
  padding: 0 3px; border-radius: 3px;
  background: rgba(16, 46, 72, 0.94); border: 1px solid #4bf2ff; color: #9df9ff;
  white-space: nowrap;
}
.yxh-slot-order-tag.over {
  background: #4d1929; border-color: #ff5b7f; color: #ffd4df;
}
.yxh-rotation-bar {
  display: flex; align-items: center; gap: 5px; flex-wrap: wrap;
  padding: 4px 8px; border-radius: 5px;
  background: rgba(14, 24, 46, 0.92); border: 1px solid #3c6591;
  font-size: 10.5px; color: #cde8ff; line-height: 1.3;
}
.yxh-rot-pill {
  display: inline-flex; align-items: center; gap: 3px;
  padding: 1px 6px; border-radius: 4px;
  background: rgba(20, 44, 68, 0.92); border: 1px solid #4bf2ff; color: #dffbff;
  font-weight: 800; white-space: nowrap;
}
.yxh-rot-pill.over {
  background: rgba(74, 22, 38, 0.95); border-color: #ff5b7f; color: #ffd4df;
}
.yxh-rot-arrow { color: #78d8ff; font-weight: 900; }
.yxh-rot-note { color: #8faed4; font-size: 10px; }
.yxh-cost-pill {
  display: inline-flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 900;
  padding: 2px 8px; border-radius: 4px; background: #142c44; border: 1.5px solid #4bf2ff; color: #d8fbff; white-space: nowrap;
}
.yxh-cost-pill.magazine { background: #362814; border-color: #ffd166; color: #ffe7a1; }
.yxh-cost-pill.heat { background: #381e1a; border-color: #ff7c5c; color: #ffd2c7; }
.yxh-cost-pill.warn { background: #441926; border-color: #ff5b7f; color: #ffd6e0; }
.yxh-skip-note { color: #ffcc70; }
.yxh-shop-platform-badges { display: flex; gap: 4px; align-items: center; flex-wrap: wrap; margin-top: 2px; }
.yxh-bag-section {
  background: rgba(13, 10, 26, 0.85); border: 1.5px solid #354268; border-radius: 6px; padding: 8px 10px;
}
.yxh-asm-curios {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  background: rgba(18, 14, 34, 0.85); border: 1px solid #3e3a66; border-radius: 6px;
  padding: 5px 10px; font-size: 11px; color: #cfc6f2;
}
.yxh-asm-curios-label { font-weight: 800; color: #a79ee0; white-space: nowrap; }
.yxh-asm-curios-empty { color: #7f87a8; }
.yxh-bag-grid { display: flex; flex-wrap: wrap; gap: 7px; max-height: 86px; overflow-y: auto; margin-top: 5px; }
.yxh-bag-item { width: 78px; height: 58px; font-size: 11px; padding: 6px 3px 4px; }
.yxh-bag-item .yxh-chip-name { flex-direction: row; gap: 3px; font-size: 11px; }
.yxh-bag-item .yxh-chip-name img { width: 18px; height: 18px; }
.yxh-bag-cost {
  position: absolute; top: 2px; right: 4px; font-size: 8.5px; font-weight: 900;
  color: #a9e7ff; font-family: monospace; opacity: 0.9;
}
.yxh-error-list { font-size: 11px; color: #ff8ca4; min-height: 16px; display: flex; flex-wrap: wrap; gap: 10px; }
.yxh-inspector-bar { display: flex; gap: 6px; align-items: stretch; }
.yxh-chip-inspector {
  flex: 1; font-size: 11.5px; color: #dce8ff; background: rgba(16, 20, 42, 0.88);
  border: 1px solid #3c5488; border-radius: 5px; padding: 5px 10px; min-height: 28px;
  display: flex; align-items: center; flex-wrap: wrap; gap: 6px;
}
.yxh-chip-inspector strong { color: #7ef9ff; }
.yxh-asm-breakdown {
  background: rgba(11, 14, 30, 0.94); border: 1px solid #344a75; border-radius: 5px;
  padding: 6px 10px; display: flex; flex-direction: column; gap: 4px; font-size: 10.5px; color: #c7d8f7;
  max-height: 112px; overflow-y: auto;
}
.yxh-bd-row { display: flex; justify-content: space-between; gap: 10px; align-items: center; flex-wrap: wrap; }
.yxh-bd-row.muted { color: #91a5cf; font-size: 10px; }
.yxh-bd-chain { font-weight: 800; color: #8af4ff; }
.yxh-bd-cost { font-family: monospace; color: #ffe588; font-weight: 800; }
.yxh-bd-foot {
  border-top: 1px solid #2b3c60; padding-top: 4px; margin-top: 2px;
  display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; font-size: 10px; color: #9cb4df;
}
.yxh-bd-foot strong { color: #7ef9ff; }
.yxh-bd-legend { color: #8096c4; }
.yxh-assembly-foot {
  display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;
  /* 12 件奇物/29 枚芯片后内容变长：页脚吸底，保证 540p 下「确认提交/开始试射/取消」始终可见 */
  position: sticky; bottom: -10px; z-index: 5;
  margin: 0 -14px -10px; padding: 8px 14px 10px;
  background: linear-gradient(180deg, rgba(15,12,30,0) 0%, rgba(15,12,30,0.96) 38%);
}
.yxh-foot-group { display: flex; gap: 8px; align-items: center; }

/* ---- Reward Cards (Compact decision-first) ---- */
.yxh-cards-row { display: flex; gap: 14px; justify-content: center; flex-wrap: wrap; margin: 4px 0 12px; }
.yxh-card {
  width: 204px; min-height: 204px; padding: 12px 13px; cursor: pointer;
  display: flex; flex-direction: column; align-items: center; text-align: center; justify-content: space-between;
  background: rgba(24, 20, 42, 0.94); border: 2px solid #4d5d8a; border-radius: 8px;
  transition: transform 0.12s ease, border-color 0.12s ease, box-shadow 0.12s ease;
}
.yxh-card:hover { transform: translateY(-4px); border-color: #ff8066; box-shadow: 0 8px 24px rgba(255, 112, 92, 0.35); }
.yxh-card-top { width: 100%; display: flex; justify-content: space-between; align-items: center; font-size: 11px; font-weight: 800; }
.yxh-card-icon {
  width: 48px; height: 48px; border: 2px solid #54f5ff; transform: rotate(45deg);
  display: grid; place-items: center; margin: 10px 0; background: rgba(16, 12, 30, 0.8);
}
.yxh-card-icon span { transform: rotate(-45deg); font-size: 17px; font-weight: 900; }
.yxh-card-body { width: 100%; display: flex; flex-direction: column; align-items: center; gap: 5px; }
.yxh-card-name { font-size: 15.5px; font-weight: 900; color: #f7fbff; }
.yxh-card-desc { font-size: 11.5px; color: #d5e2f8; line-height: 1.38; }
.yxh-card-tags { display: flex; gap: 4px; flex-wrap: wrap; justify-content: center; }
.yxh-card-tag {
  font-size: 10px; font-weight: 800; padding: 1px 6px; border-radius: 3px;
  background: #172d47; border: 1px solid #4c88b8; color: #c4f4ff;
}
.yxh-card-tag.warn { background: #362514; border-color: #d99b38; color: #ffe299; }
.yxh-card-tag.limit { background: #381b2c; border-color: #d45b7f; color: #ffd0de; }
.yxh-card-more { width: 100%; margin-top: 2px; text-align: left; }
.yxh-card-more summary {
  cursor: pointer; list-style: none; text-align: center; font-size: 10px; color: #8da7d9;
  padding: 2px 4px; border-radius: 3px;
}
.yxh-card-more summary:hover { color: #d8f2ff; background: rgba(255,255,255,0.06); }
.yxh-card-more-body {
  margin-top: 4px; padding: 5px 6px; border-radius: 4px; background: rgba(10, 8, 22, 0.88);
  border: 1px solid #35446b; font-size: 10.5px; color: #b5c6e8; line-height: 1.4;
}

/* ---- Shop / Forge (Decision-first compact cards, narrow-viewport safe) ---- */
.yxh-shop-shell {
  width: min(940px, 100%); max-height: calc(100% - 8px);
  display: flex; flex-direction: column; align-items: center; gap: 8px;
}
.yxh-shop-top {
  width: 100%; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;
}
.yxh-shop-frag {
  font-size: 13px; color: #ffe588; font-weight: 800;
  padding: 4px 10px; border-radius: 5px; background: rgba(44, 32, 16, 0.9); border: 1.5px solid #ffd166;
}
.yxh-shop-grid {
  display: grid; grid-template-columns: minmax(220px, 0.72fr) minmax(440px, 1.48fr); gap: 10px;
  width: 100%; min-height: 0; overflow-y: auto; padding-right: 2px;
}
.yxh-shop-box { padding: 10px; display: flex; flex-direction: column; gap: 7px; }
.yxh-shop-sec-title { font-size: 13px; font-weight: 900; letter-spacing: 0.5px; }
.yxh-shop-row {
  display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px;
  padding: 7px 9px; background: rgba(12, 9, 24, 0.86); border: 1px solid #3c4d7a; border-radius: 5px;
  font-size: 12px;
}
.yxh-shop-row.clickable { cursor: pointer; }
.yxh-shop-row.clickable:hover { border-color: #ffd166; background: rgba(24, 18, 40, 0.94); }
.yxh-shop-plat-card.active { border-color: #4bf2ff; background: rgba(15, 32, 52, 0.88); }
.yxh-shop-plat-card.locked { border-color: #53466b; background: rgba(18, 12, 30, 0.86); }
.yxh-level-badge {
  font-size: 10px; font-weight: 800; padding: 1px 5px; border-radius: 3px;
  background: #232044; border: 1px solid #7e74c4; color: #dcd6ff; white-space: nowrap;
}
.yxh-level-badge.maxed { background: #163b2f; border-color: #4ee09c; color: #9effcc; }
.yxh-shop-next-stats {
  font-size: 10.5px; color: #ffdca8; line-height: 1.35;
}
.yxh-shop-next-stats strong { color: #7ef9ff; }
.yxh-shop-next-stats.maxed { color: #8ff5c3; }
.yxh-shop-actions {
  display: flex; align-items: center; gap: 5px; flex-wrap: wrap; justify-content: flex-end;
  flex-shrink: 0;
}
.yxh-shop-actions .yxh-btn { padding: 5px 9px; font-size: 11.5px; min-width: 0; }
.yxh-action-reason {
  font-size: 9.5px; font-weight: 700; color: #ffb599;
  background: rgba(68, 30, 22, 0.88); border: 1px solid #ff8c5c;
  border-radius: 3px; padding: 1px 5px; white-space: nowrap;
}
.yxh-shop-info { flex: 1; min-width: 160px; display: flex; flex-direction: column; gap: 3px; }
.yxh-shop-head { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.yxh-shop-name { font-weight: 800; color: #eef8ff; font-size: 12.5px; }
.yxh-shop-plat-name { font-weight: 900; color: #7ef9ff; font-size: 13px; }
.yxh-slot-badge {
  font-size: 10px; font-weight: 800; padding: 1px 5px; border-radius: 3px;
  background: #1a2442; border: 1px solid #5670a6; color: #dceaff;
}
.yxh-diff-tag {
  font-size: 9.5px; font-weight: 800; padding: 1px 5px; border-radius: 3px; white-space: nowrap;
}
.yxh-diff-tag.up { background: rgba(20, 68, 48, 0.9); border: 1px solid #4ee09c; color: #9effcc; }
.yxh-diff-tag.down { background: rgba(68, 28, 34, 0.9); border: 1px solid #ff7b89; color: #ffc7cf; }
.yxh-shop-metrics { font-size: 11.5px; color: #c7d9f6; line-height: 1.35; }
.yxh-shop-limits { display: flex; gap: 4px; flex-wrap: wrap; }
.yxh-limit-tag {
  font-size: 10px; font-weight: 800; padding: 1px 5px; border-radius: 3px;
  background: #28243d; border: 1px solid #7987ad; color: #d5def5;
}
.yxh-limit-tag.warn { background: #44221b; border-color: #ff9c54; color: #ffdca8; }
.yxh-shop-detail { margin-top: 1px; }
.yxh-shop-detail summary {
  cursor: pointer; font-size: 10px; color: #88a4d6; display: inline-block; padding: 1px 4px; border-radius: 3px;
}
.yxh-shop-detail summary:hover { color: #d8f4ff; background: rgba(255,255,255,0.06); }
.yxh-shop-detail-body {
  margin-top: 4px; padding: 5px 7px; border-radius: 4px; background: rgba(8, 10, 22, 0.9);
  border: 1px solid #304166; font-size: 10.5px; color: #b5c8eb; line-height: 1.42;
}
.yxh-shop-confirm {
  width: 100%; margin-top: 4px; padding-top: 5px; border-top: 1px dashed #4a5a85;
  display: flex; justify-content: space-between; align-items: center; gap: 6px;
  font-size: 11px; color: #ffe7a1;
}
.yxh-shop-row .yxh-btn { white-space: nowrap; flex-shrink: 0; min-width: 72px; }
.yxh-shop-foot { margin-top: 2px; flex-shrink: 0; }
@media (max-width: 720px) {
  .yxh-shop-grid { grid-template-columns: 1fr; }
}

/* ---- Pause Overlay ---- */
.yxh-pause-mask {
  position: absolute; inset: 0; pointer-events: auto;
  background: rgba(8, 5, 18, 0.72); backdrop-filter: blur(3px);
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  padding: 16px; z-index: 30;
}
.yxh-pause-card {
  width: 90%; max-width: 360px; padding: 22px 24px; border-radius: 10px;
  text-align: center;
  background: linear-gradient(180deg, rgba(20, 26, 48, 0.96) 0%, rgba(12, 10, 28, 0.98) 100%);
  border: 1.5px solid rgba(84, 245, 255, 0.65);
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.55), 0 0 24px rgba(84, 245, 255, 0.16);
  display: flex; flex-direction: column; align-items: center; gap: 10px;
}
.yxh-pause-badge {
  font-size: 11px; font-weight: 800; letter-spacing: 2px;
  color: #54f5ff; background: rgba(84, 245, 255, 0.12);
  border: 1px solid rgba(84, 245, 255, 0.35);
  border-radius: 999px; padding: 2px 10px;
}
.yxh-pause-title {
  margin: 0; font-size: 26px; font-weight: 900; letter-spacing: 4px;
  color: #eefcff; text-shadow: 0 0 14px rgba(84, 245, 255, 0.35);
}
.yxh-pause-sub {
  margin: 0; font-size: 13px; color: #c9d6f4; line-height: 1.5;
}
.yxh-pause-sub.blur {
  color: #ffe28a; font-weight: 700;
}
.yxh-pause-stage {
  font-size: 12px; color: #9db4dc;
  background: rgba(10, 14, 28, 0.72); border: 1px solid rgba(120, 150, 210, 0.25);
  border-radius: 6px; padding: 5px 12px; max-width: 100%;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.yxh-pause-actions {
  display: flex; gap: 10px; justify-content: center; margin-top: 6px; width: 100%;
}
.yxh-pause-actions .yxh-btn {
  min-width: 156px; padding: 9px 20px; font-size: 14px; font-weight: 800; letter-spacing: 1px;
}
.yxh-pause-hints {
  font-size: 11px; color: #8ea4cc; margin-top: 2px;
}

/* ---- Start / End Overlay ---- */
.yxh-hero {
  text-align: center; padding: 28px 34px; max-width: 560px;
  display: flex; flex-direction: column; align-items: center; gap: 14px;
}
.yxh-hero h1 { margin: 0; font-size: 38px; letter-spacing: 5px; color: #7ef9ff; text-shadow: 0 0 22px rgba(84, 245, 255, 0.5); }
.yxh-hero p { margin: 0; font-size: 13px; color: #c9d6f4; line-height: 1.6; }
.yxh-start-actions { display: flex; align-items: center; justify-content: center; gap: 12px; flex-wrap: wrap; }

/* ---- Codex Overlay ---- */
.yxh-codex-backdrop {
  position: fixed; inset: 0; z-index: 2;
  background: radial-gradient(ellipse at center, rgba(16, 12, 34, 0.88) 0%, rgba(7, 5, 16, 0.96) 100%);
  display: flex; align-items: center; justify-content: center; padding: 14px;
}
.yxh-codex-panel {
  width: min(860px, 95vw); max-height: 88vh;
  display: flex; flex-direction: column; gap: 12px;
  padding: 16px 18px;
  background: rgba(16, 13, 32, 0.94);
  border: 2px solid #4d6396;
  box-shadow: 0 18px 56px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(120, 228, 255, 0.16);
}
.yxh-codex-head {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding-bottom: 10px; border-bottom: 1px solid rgba(110, 140, 200, 0.28);
}
.yxh-codex-title-wrap { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
.yxh-codex-title-wrap h2 {
  margin: 0; font-size: 22px; font-weight: 900; letter-spacing: 3px; color: #7ef9ff;
}
.yxh-codex-progress { font-size: 12px; font-weight: 700; color: #b7c9ec; }
.yxh-codex-tabs { display: flex; gap: 8px; }
.yxh-codex-tab {
  padding: 6px 14px; font-size: 13px; font-weight: 800;
  border-color: #465884; background: #1d1734; color: #b7c8eb;
}
.yxh-codex-tab.active {
  border-color: #4bf2ff; background: #173852; color: #e2fcff;
  box-shadow: 0 0 12px rgba(75, 242, 255, 0.25);
}
.yxh-codex-grid {
  flex: 1; min-height: 0; overflow-y: auto; padding-right: 4px;
  display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  grid-auto-rows: max-content;
  gap: 10px; align-content: start;
}
.yxh-codex-card {
  display: flex; gap: 10px; align-items: flex-start;
  padding: 11px 11px 12px; border-radius: 6px;
  background: rgba(25, 20, 46, 0.9);
  border: 1.5px solid #485b8a;
  min-height: 82px;
}
.yxh-codex-card.unlocked {
  border-color: var(--codex-accent, #4bf2ff);
  box-shadow: inset 0 0 18px rgba(75, 242, 255, 0.06);
}
.yxh-codex-card.locked {
  background: rgba(14, 12, 26, 0.85);
  border: 1.5px dashed #354160;
  align-items: center;
}
.yxh-codex-icon {
  width: 44px; height: 44px; border-radius: 6px; flex-shrink: 0;
  display: grid; place-items: center;
  background: rgba(11, 10, 22, 0.9);
  border: 1.5px solid rgba(110, 140, 200, 0.35);
}
.yxh-codex-icon img {
  width: 34px; height: 34px; object-fit: contain; image-rendering: pixelated; display: block;
}
.yxh-codex-icon.locked {
  font-size: 20px; font-weight: 900; color: #526183;
  border-color: #2b3550; background: rgba(10, 9, 18, 0.9);
}
.yxh-codex-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.yxh-codex-name-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.yxh-codex-name { font-size: 13.5px; font-weight: 800; color: #eef7ff; }
.yxh-codex-tag {
  font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 999px;
  color: #cfe8ff; background: rgba(84, 245, 255, 0.12); border: 1px solid rgba(84, 245, 255, 0.28);
  white-space: nowrap;
}
.yxh-codex-desc { font-size: 11px; color: #b7c8e8; line-height: 1.45; }
.yxh-codex-locked-text { font-size: 13px; font-weight: 800; color: #617092; letter-spacing: 1px; }

.yxh-hidden { display: none !important; }
`
