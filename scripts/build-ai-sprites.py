"""One-stop pipeline: white-bg BFS removal -> trim -> nearest-neighbor resize -> offline-safe TS data URLs."""

import base64
from collections import deque
import io
import os
from PIL import Image

ROOT = r"g:\test\测试题-魔法工艺like"
SRC_DIR = os.path.join(ROOT, "art-source", "ai-generated")
PROC_DIR = os.path.join(ROOT, "art-source", "processed")
OUT_TS = os.path.join(ROOT, "src", "assets", "aiSprites.ts")
os.makedirs(PROC_DIR, exist_ok=True)


def remove_white_bg_bfs(img: Image.Image, threshold: int = 230, sat_max: int = 22) -> Image.Image:
    rgba = img.convert("RGBA")
    px = rgba.load()
    w, h = rgba.size
    visited = bytearray(w * h)
    q = deque()

    def is_bg(r, g, b):
        return min(r, g, b) >= threshold and (max(r, g, b) - min(r, g, b)) <= sat_max

    for x in range(w):
        for y in (0, h - 1):
            idx = y * w + x
            if not visited[idx] and is_bg(*px[x, y][:3]):
                visited[idx] = 1
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            idx = y * w + x
            if not visited[idx] and is_bg(*px[x, y][:3]):
                visited[idx] = 1
                q.append((x, y))

    while q:
        x, y = q.popleft()
        px[x, y] = (0, 0, 0, 0)
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                idx = ny * w + nx
                if not visited[idx]:
                    r, g, b, _ = px[nx, ny]
                    if is_bg(r, g, b):
                        visited[idx] = 1
                        q.append((nx, ny))
    return rgba


def remove_enclosed_pure_white(rgba: Image.Image, threshold: int = 242, sat_max: int = 12) -> Image.Image:
    px = rgba.load()
    w, h = rgba.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a > 0 and min(r, g, b) >= threshold and (max(r, g, b) - min(r, g, b)) <= sat_max:
                px[x, y] = (0, 0, 0, 0)
    return rgba


def trim_and_fit(rgba: Image.Image, max_w: int, max_h: int) -> Image.Image:
    bbox = rgba.getbbox()
    if bbox:
        rgba = rgba.crop(bbox)
    cw, ch = rgba.size
    scale = min(max_w / cw, max_h / ch)
    nw = max(1, round(cw * scale))
    nh = max(1, round(ch * scale))
    resized = rgba.resize((nw, nh), Image.Resampling.NEAREST)
    px = resized.load()
    for y in range(nh):
        for x in range(nw):
            r, g, b, a = px[x, y]
            if a < 128:
                px[x, y] = (0, 0, 0, 0)
            else:
                px[x, y] = (r, g, b, 255)
    return resized


def to_png_url(img: Image.Image) -> tuple[str, int]:
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    raw = buf.getvalue()
    return f"data:image/png;base64,{base64.b64encode(raw).decode('ascii')}", len(raw)


def to_bg_webp_url(path: str, max_w: int = 960, max_h: int = 540, quality: int = 78) -> tuple[str, int]:
    img = Image.open(path).convert("RGB").resize((max_w, max_h), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="WEBP", quality=quality, method=6)
    raw = buf.getvalue()
    return f"data:image/webp;base64,{base64.b64encode(raw).decode('ascii')}", len(raw)


# (tsKey, relPath, maxW, maxH, stripInnerWhite)
SPRITE_SPECS = [
    # 9 Normal enemies
    ("crawler", "enemies/crawler.png", 36, 36, False),
    ("spider", "enemies/spider_mech.png", 40, 40, False),
    ("spear", "enemies/spear_guardian.png", 64, 64, False),
    ("spitter", "enemies/spitter.png", 36, 36, False),
    ("turret", "enemies/turret.png", 40, 40, False),
    ("prism", "enemies/prism.png", 36, 44, False),
    ("bomber", "enemies/bomber.png", 34, 34, False),
    ("mortar", "enemies/mortar.png", 48, 48, False),
    ("shielder", "enemies/shielder.png", 52, 52, False),
    # 3 Titan bosses
    ("titanEye", "bosses/titan_eye.png", 104, 104, True),
    ("titanForge", "bosses/titan_forge.png", 112, 112, False),
    ("titanCorona", "bosses/titan_corona.png", 112, 112, False),
    # Props & floor decals
    ("canister", "props/energy_canister.png", 32, 40, False),
    ("floorCircuit", "props/floor_decal_circuit.png", 128, 128, True),
    ("floorFoundryDecal", "props/floor_decal_foundry.png", 128, 128, True),
    ("floorCoronaDecal", "props/floor_decal_corona.png", 128, 128, True),
    ("pickupFragment", "icons/pickup_fragment.png", 20, 22, False),
    ("pickupHp", "icons/pickup_hp.png", 20, 20, False),
    ("pickupShield", "icons/pickup_shield.png", 20, 22, False),
    # 4 Core pixel FX sprites (sintpixel LoRA)
    ("lavaVent", "props/lava_vent.png", 38, 28, False),
    ("dummy", "props/dummy.png", 30, 42, False),
    ("projPellet", "fx/proj_pellet.png", 16, 12, False),
    ("projBolt", "fx/proj_bolt.png", 20, 14, False),
    ("projHole", "fx/proj_hole.png", 24, 24, False),
    ("powerBattery", "icons/power_battery.png", 20, 22, False),
    ("powerMagazine", "icons/power_magazine.png", 20, 22, False),
    ("powerHeat", "icons/power_heat.png", 20, 22, False),
    ("fxBlade", "fx/fx_blade.png", 32, 32, True),
    ("fxMuzzle", "fx/fx_muzzle.png", 32, 24, False),
    ("fxBlast", "fx/fx_blast.png", 64, 64, False),
    ("fxSpark", "fx/fx_spark.png", 24, 24, False),
    ("forgeArm", "bosses/forge_arm.png", 44, 44, False),
    ("coronaCore", "bosses/corona_core.png", 34, 34, False),
    ("shieldNode", "props/shield_node.png", 34, 42, False),
    ("doorPortal", "props/door_portal.png", 52, 54, False),
    ("stairNorth", "props/stair_north.png", 104, 108, False),
    ("stairEast", "props/stair_east.png", 108, 84, False),
    ("laserSwitch", "props/laser_switch.png", 34, 34, False),
    ("laserEmitter", "props/laser_emitter.png", 24, 24, False),
    ("gravityDevice", "props/gravity_device.png", 38, 42, True),
    ("crate", "props/crate.png", 30, 30, False),
    ("obelisk", "props/obelisk.png", 40, 80, False),
    ("ruinSlab", "props/ruin_slab.png", 36, 44, False),
    ("pedestal", "props/pedestal.png", 34, 34, False),
    ("conduit", "props/conduit.png", 30, 30, False),
    ("pillar", "props/pillar.png", 42, 56, False),
    ("crystalPink", "props/crystal_pink.png", 36, 44, False),
    ("crystalCyan", "props/crystal_cyan.png", 36, 44, False),
    ("crystalGold", "props/crystal_gold.png", 36, 44, False),
    # 4 Weapon platforms
    ("weaponSpark", "weapons/weapon_spark.png", 40, 26, True),
    ("weaponDawn", "weapons/weapon_dawn.png", 42, 26, True),
    ("weaponVoid", "weapons/weapon_void.png", 48, 22, True),
    ("weaponSpin", "weapons/weapon_spin.png", 44, 26, True),
    # 12 Curios (2 original + 10 Day3 expansion)
    ("curioGravity", "icons/curio_gravity_remnant.png", 32, 32, True),
    ("curioEntropy", "icons/curio_entropy_battery.png", 32, 32, False),
    ("curioAccumulator", "icons/curio_accumulator.png", 32, 32, False),
    ("curioBeacon", "icons/curio_beacon.png", 32, 32, True),
    ("curioPolarPrism", "icons/curio_polar_prism.png", 32, 32, False),
    ("curioReturnLens", "icons/curio_return_lens.png", 32, 32, False),
    ("curioFrostWheel", "icons/curio_frost_wheel.png", 32, 32, True),
    ("curioLoopSeal", "icons/curio_loop_seal.png", 32, 32, True),
    ("curioHeatTile", "icons/curio_heat_tile.png", 32, 32, False),
    ("curioRepairBadge", "icons/curio_repair_badge.png", 32, 32, False),
    ("curioTempoWheel", "icons/curio_tempo_wheel.png", 32, 32, False),
    ("curioPhaseFilm", "icons/curio_phase_film.png", 32, 32, False),
    # 16 Chips
    ("chipPulse", "icons/chip_pulse_bolt.png", 32, 32, False),
    ("chipScatter", "icons/chip_scatter.png", 32, 32, False),
    ("chipLaser", "icons/chip_laser.png", 32, 32, False),
    ("chipBlade", "icons/chip_blade.png", 32, 32, False),
    ("chipTriple", "icons/chip_triple.png", 32, 32, False),
    ("chipWiden", "icons/chip_widen.png", 32, 32, False),
    ("chipFocus", "icons/chip_focus.png", 32, 32, False),
    ("chipTrack", "icons/chip_track.png", 32, 32, False),
    ("chipSplit", "icons/chip_split.png", 32, 32, False),
    ("chipBlast", "icons/chip_blast.png", 32, 32, False),
    ("chipAmp", "icons/chip_amp.png", 32, 32, False),
    ("chipHit", "icons/chip_hit.png", 32, 32, False),
    ("chipExpire", "icons/chip_expire.png", 32, 32, False),
    ("chipKill", "icons/chip_kill.png", 32, 32, False),
    ("chipRefire", "icons/chip_refire.png", 32, 32, False),
    ("chipLoop", "icons/chip_loop.png", 32, 32, False),
    ("chipReturnWall", "icons/chip_return_wall.png", 32, 32, False),
    # 12 Day3 expansion chips
    ("chipRocket", "icons/chip_rocket.png", 32, 32, False),
    ("chipArc", "icons/chip_arc.png", 32, 32, False),
    ("chipFrost", "icons/chip_frost.png", 32, 32, False),
    ("chipGravityField", "icons/chip_gravity_field.png", 32, 32, False),
    ("chipReverse", "icons/chip_reverse.png", 32, 32, False),
    ("chipRing", "icons/chip_ring.png", 32, 32, False),
    ("chipPierce", "icons/chip_pierce.png", 32, 32, False),
    ("chipBounce", "icons/chip_bounce.png", 32, 32, False),
    ("chipBoomerang", "icons/chip_boomerang.png", 32, 32, False),
    ("chipKnockback", "icons/chip_knockback.png", 32, 32, False),
    ("chipDelay", "icons/chip_delay.png", 32, 32, False),
    ("chipPeriodic", "icons/chip_periodic.png", 32, 32, False),
    # 7 Day3 expansion chip projectile & FX sprites
    ("projRocket", "fx/proj_rocket.png", 26, 14, False),
    ("projFrost", "fx/proj_frost.png", 24, 12, False),
    ("fxGravityField", "fx/fx_gravity_field.png", 96, 96, True),
    ("fxFrostSlow", "fx/fx_frost_slow.png", 44, 44, True),
    ("fxBounceSpark", "fx/fx_bounce_spark.png", 26, 26, False),
    ("fxBoomerangTurn", "fx/fx_boomerang_turn.png", 28, 28, False),
    ("fxDelayClock", "fx/fx_delay_clock.png", 24, 24, False),
    # Section 7 P0 FX & Spawn Pad
    ("fxSpawnPortal", "fx/fx_spawn_portal.png", 48, 48, False),
    ("fxEliteDropBeam", "fx/fx_elite_drop_beam.png", 64, 96, True),
    ("fxEliteCrown", "fx/fx_elite_crown.png", 24, 16, False),
    ("fxEliteAura", "fx/fx_elite_aura.png", 48, 48, True),
    ("projEliteStar", "fx/proj_elite_star.png", 16, 16, False),
    ("spawnPad", "props/spawn_pad.png", 64, 64, False),
    # Section 7 P1 Core Structure & Dual-State Mechanisms
    ("stairSouth", "props/stair_south.png", 104, 108, False),
    ("spireLedge", "props/spire_ledge.png", 64, 32, False),
    ("bastionLedge", "props/bastion_ledge.png", 64, 32, False),
    ("bastionPillar", "props/bastion_pillar.png", 42, 56, False),
    ("canisterBurning", "props/energy_canister_burning.png", 32, 40, False),
    ("laserSwitchBroken", "props/laser_switch_broken.png", 34, 34, False),
    ("shieldNodeOff", "props/shield_node_off.png", 34, 42, False),
    # Section 7 P1 Chapter 2 & 3 Theme Props
    ("foundryContainer", "props/foundry_container.png", 44, 36, False),
    ("foundryGear", "props/foundry_gear.png", 34, 34, True),
    ("foundrySign", "props/foundry_sign.png", 30, 38, False),
    ("foundryBarrier", "props/foundry_barrier.png", 44, 28, False),
    ("foundryPipe", "props/foundry_pipe.png", 38, 34, False),
    ("coronaObsidian", "props/corona_obsidian.png", 36, 46, False),
    ("coronaMagmaPillar", "props/corona_magma_pillar.png", 40, 56, False),
    ("coronaWreckage", "props/corona_wreckage.png", 42, 34, False),
    ("coronaShard", "props/corona_shard.png", 34, 42, False),
    ("coronaBrazier", "props/corona_brazier.png", 34, 42, False),
    # 2026-12-22 Incremental 3 sprites
    ("stairNextChapter", "props/stair_next_chapter.png", 104, 108, True),
    ("fxShieldBlock", "fx/fx_shield_block.png", 32, 32, False),
    ("projPrism", "fx/proj_prism.png", 16, 16, False),
    ("fxBombWarning", "fx/fx_bomb_warning.png", 80, 80, True),
]

BG_SPECS = [
    ("bgRing", "backgrounds/bg_broken_ring.png", 960, 540, 78),
    ("bgFoundry", "backgrounds/bg_foundry.png", 960, 540, 78),
    ("bgCorona", "backgrounds/bg_corona.png", 960, 540, 78),
    ("floorRing", "tiles/floor_ring.png", 256, 256, 82),
    ("floorFoundry", "tiles/floor_foundry.png", 384, 384, 82),
    ("floorCorona", "tiles/floor_corona.png", 256, 256, 82),
    ("titleKeyArt", "backgrounds/title_keyart.png", 960, 540, 80),
]

meta = {}
urls = {}
total = 0

for key, rel, mw, mh, strip_inner in SPRITE_SPECS:
    img = Image.open(os.path.join(SRC_DIR, rel))
    cut = remove_white_bg_bfs(img, threshold=230, sat_max=22)
    if strip_inner:
        cut = remove_enclosed_pure_white(cut, threshold=242, sat_max=12)
    fitted = trim_and_fit(cut, mw, mh)
    fitted.save(os.path.join(PROC_DIR, f"{key}.png"), optimize=True)
    url, n = to_png_url(fitted)
    meta[key] = fitted.size
    urls[key] = url
    total += n
    print(f"PNG  {key:14s} {fitted.size[0]:3d}x{fitted.size[1]:<3d} {n:6d} bytes")

for key, rel, bw, bh, q in BG_SPECS:
    url, n = to_bg_webp_url(os.path.join(SRC_DIR, rel), max_w=bw, max_h=bh, quality=q)
    meta[key] = (bw, bh)
    urls[key] = url
    total += n
    print(f"WEBP {key:14s} {bw:3d}x{bh:<3d} {n:6d} bytes")

# Crop center plate of bridge_slab into a crisp 32x32 repeating deck tile
_bs = Image.open(os.path.join(SRC_DIR, "props/bridge_slab.png")).convert("RGBA")
_bw, _bh = _bs.size
_bs_crop = _bs.crop((int(_bw * 0.34), int(_bh * 0.34), int(_bw * 0.66), int(_bh * 0.66))).resize((32, 32), Image.Resampling.NEAREST)
_bs_url, _bs_n = to_png_url(_bs_crop)
meta["bridgeSlab"] = (32, 32)
urls["bridgeSlab"] = _bs_url
total += _bs_n
print(f"PNG  {'bridgeSlab':14s}  32x32  {_bs_n:6d} bytes")

# Preserve spire_bridge_slab full width (includes cyan vertical side rails) as a crisp 32x32 tile
_sb = Image.open(os.path.join(SRC_DIR, "props/spire_bridge_slab.png")).convert("RGBA")
_sb_fit = _sb.resize((32, 32), Image.Resampling.NEAREST)
_sb_fit.save(os.path.join(PROC_DIR, "spireBridgeSlab.png"), optimize=True)
_sb_url, _sb_n = to_png_url(_sb_fit)
meta["spireBridgeSlab"] = (32, 32)
urls["spireBridgeSlab"] = _sb_url
total += _sb_n
print(f"PNG  {'spireBridgeSlab':14s}  32x32  {_sb_n:6d} bytes")

# 3 Chapter cover wall blocks (full-bleed 32x32; remove tiny corner white pixels if any)
for _wk, _wf in [
    ("wallBlockRing", "tiles/wall_block_ring.png"),
    ("wallBlockFoundry", "tiles/wall_block_foundry.png"),
    ("wallBlockCorona", "tiles/wall_block_corona.png"),
]:
    _wimg = Image.open(os.path.join(SRC_DIR, _wf)).convert("RGBA")
    _wcut = remove_white_bg_bfs(_wimg, threshold=232, sat_max=20)
    _wfit = _wcut.resize((32, 32), Image.Resampling.NEAREST)
    _wfit.save(os.path.join(PROC_DIR, f"{_wk}.png"), optimize=True)
    _wurl, _wn = to_png_url(_wfit)
    meta[_wk] = (32, 32)
    urls[_wk] = _wurl
    total += _wn
    print(f"PNG  {_wk:16s} 32x32  {_wn:6d} bytes")

# Seamless large-scale molten lava texture for Chapter 3 pits (crop 1/2 period => 2x larger chunks, still seamless)
_lv = Image.open(os.path.join(SRC_DIR, "tiles/lava_corona.png")).convert("RGB")
_lvw, _lvh = _lv.size
_lv_crop = _lv.crop((0, 0, _lvw // 2, _lvh // 2)).resize((256, 256), Image.Resampling.LANCZOS)
_lv_buf = io.BytesIO()
_lv_crop.save(_lv_buf, format="WEBP", quality=80, method=6)
_lv_raw = _lv_buf.getvalue()
meta["lavaPoolCorona"] = (256, 256)
urls["lavaPoolCorona"] = f"data:image/webp;base64,{base64.b64encode(_lv_raw).decode('ascii')}"
total += len(_lv_raw)
print(f"WEBP {'lavaPoolCorona':16s} 256x256 {len(_lv_raw):6d} bytes")

all_keys = list(meta.keys())
lines = [
    "// Auto-generated by scripts/build-ai-sprites.py from art-source/ai-generated/.",
    "// Offline-safe inline data URLs (zero runtime fetch, zero CORS issues).",
    "",
    "export type AiSpriteKey =",
    *[f"  | '{k}'" for k in all_keys],
    "",
    "export const AI_SPRITE_META: Record<AiSpriteKey, { width: number; height: number }> = {",
    *[f"  {k}: {{ width: {meta[k][0]}, height: {meta[k][1]} }}," for k in all_keys],
    "}",
    "",
    "export const AI_SPRITE_URLS: Record<AiSpriteKey, string> = {",
    *[f"  {k}: '{urls[k]}'," for k in all_keys],
    "}",
    "",
    "export const CHIP_SPRITE_KEY: Record<string, AiSpriteKey> = {",
    "  pulse: 'chipPulse',",
    "  scatter: 'chipScatter',",
    "  laser: 'chipLaser',",
    "  blade: 'chipBlade',",
    "  triple: 'chipTriple',",
    "  widen: 'chipWiden',",
    "  focus: 'chipFocus',",
    "  track: 'chipTrack',",
    "  split: 'chipSplit',",
    "  blast: 'chipBlast',",
    "  amp: 'chipAmp',",
    "  hit: 'chipHit',",
    "  expire: 'chipExpire',",
    "  kill: 'chipKill',",
    "  refire: 'chipRefire',",
    "  loop: 'chipLoop',",
    "  returnWall: 'chipReturnWall',",
    "  rocket: 'chipRocket',",
    "  arc: 'chipArc',",
    "  frost: 'chipFrost',",
    "  gravityField: 'chipGravityField',",
    "  reverse: 'chipReverse',",
    "  ring: 'chipRing',",
    "  pierce: 'chipPierce',",
    "  bounce: 'chipBounce',",
    "  boomerang: 'chipBoomerang',",
    "  knockback: 'chipKnockback',",
    "  delay: 'chipDelay',",
    "  periodic: 'chipPeriodic',",
    "}",
    "",
    "export const CURIO_SPRITE_KEY: Record<string, AiSpriteKey> = {",
    "  gravity: 'curioGravity',",
    "  entropy: 'curioEntropy',",
    "  accumulator: 'curioAccumulator',",
    "  beacon: 'curioBeacon',",
    "  polarPrism: 'curioPolarPrism',",
    "  returnLens: 'curioReturnLens',",
    "  frostWheel: 'curioFrostWheel',",
    "  loopSeal: 'curioLoopSeal',",
    "  heatTile: 'curioHeatTile',",
    "  repairBadge: 'curioRepairBadge',",
    "  tempoWheel: 'curioTempoWheel',",
    "  phaseFilm: 'curioPhaseFilm',",
    "}",
    "",
    "export const WEAPON_SPRITE_KEY: Record<string, AiSpriteKey> = {",
    "  spark: 'weaponSpark',",
    "  dawn: 'weaponDawn',",
    "  void: 'weaponVoid',",
    "  spin: 'weaponSpin',",
    "}",
    "",
    "export const POWER_SPRITE_KEY: Record<string, AiSpriteKey> = {",
    "  battery: 'powerBattery',",
    "  magazine: 'powerMagazine',",
    "  heat: 'powerHeat',",
    "}",
    "",
    "const imageCache: Partial<Record<AiSpriteKey, HTMLImageElement>> = {}",
    "",
    "export function getAiSpriteImage(key: AiSpriteKey): HTMLImageElement | null {",
    "  if (typeof Image === 'undefined') return null",
    "  let img = imageCache[key]",
    "  if (!img) {",
    "    img = new Image()",
    "    img.decoding = 'async'",
    "    img.src = AI_SPRITE_URLS[key]",
    "    imageCache[key] = img",
    "  }",
    "  return img",
    "}",
    "",
    "export function isAiSpriteReady(key: AiSpriteKey): boolean {",
    "  const img = getAiSpriteImage(key)",
    "  return Boolean(img && img.complete && img.naturalWidth > 0)",
    "}",
    "",
    "export function drawAiSpriteIfReady(",
    "  ctx: CanvasRenderingContext2D,",
    "  key: AiSpriteKey,",
    "  cx: number,",
    "  cy: number,",
    "  drawW?: number,",
    "  drawH?: number,",
    "): boolean {",
    "  const img = getAiSpriteImage(key)",
    "  if (!img || !img.complete || img.naturalWidth === 0) return false",
    "  const m = AI_SPRITE_META[key]",
    "  const w = drawW ?? m.width",
    "  const h = drawH ?? m.height",
    "  const prevSmooth = ctx.imageSmoothingEnabled",
    "  ctx.imageSmoothingEnabled = false",
    "  ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h)",
    "  ctx.imageSmoothingEnabled = prevSmooth",
    "  return true",
    "}",
    "",
]

with open(OUT_TS, "w", encoding="utf-8") as f:
    f.write("\n".join(lines))
print(f"TOTAL raw bytes: {total} ({total / 1024:.1f} KB) across {len(all_keys)} sprites")
print(f"WROTE {OUT_TS}")
