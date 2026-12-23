import base64
from collections import deque
import io
import os
import re
from PIL import Image, ImageDraw

ROOT = r"g:\test\测试题-魔法工艺like"
SRC_DIR = os.path.join(ROOT, "art-source", "ai-generated")
OUT_DIR = os.path.join(ROOT, "art-source", "processed")
os.makedirs(OUT_DIR, exist_ok=True)


def remove_white_bg_bfs(img: Image.Image, threshold: int = 230, sat_max: int = 22) -> Image.Image:
    rgba = img.convert("RGBA")
    px = rgba.load()
    w, h = rgba.size
    visited = bytearray(w * h)
    q = deque()

    def is_bg(r, g, b):
        return min(r, g, b) >= threshold and (max(r, g, b) - min(r, g, b)) <= sat_max

    # Seed all border pixels that match background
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
                    r, g, b, a = px[nx, ny]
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
    # First area-downsample softly? No, hard nearest-neighbor preserves crisp pixel style best.
    resized = rgba.resize((nw, nh), Image.Resampling.NEAREST)
    # Clean faint alpha edge fringe
    px = resized.load()
    for y in range(nh):
        for x in range(nw):
            r, g, b, a = px[x, y]
            if a < 128:
                px[x, y] = (0, 0, 0, 0)
            else:
                px[x, y] = (r, g, b, 255)
    return resized


def load_player_sprite() -> Image.Image:
    ts_path = os.path.join(ROOT, "src", "assets", "playerSprite.ts")
    text = open(ts_path, "r", encoding="utf-8").read()
    m = re.search(r"PLAYER_SPRITE_DATA_URL\s*=\s*'data:image/png;base64,([^']+)'", text)
    if not m:
        raise RuntimeError("Could not extract PLAYER_SPRITE_DATA_URL")
    raw = base64.b64decode(m.group(1))
    return Image.open(io.BytesIO(raw)).convert("RGBA")


specs = [
    ("enemies/spider_mech.png", "spider_mech.png", 40, 40, False),
    ("enemies/spear_guardian.png", "spear_guardian.png", 64, 64, False),
    ("bosses/titan_eye.png", "titan_eye.png", 104, 104, True),
    ("weapons/weapon_spark.png", "weapon_spark.png", 40, 26, True),
    ("icons/chip_pulse_bolt.png", "chip_pulse_bolt.png", 32, 32, False),
    ("icons/curio_gravity_remnant.png", "curio_gravity_remnant.png", 32, 32, True),
    ("props/energy_canister.png", "energy_canister.png", 32, 40, False),
    ("props/floor_decal_circuit.png", "floor_decal_circuit.png", 128, 128, True),
]

processed = {}
for rel_in, out_name, mw, mh, strip_inner_white in specs:
    in_path = os.path.join(SRC_DIR, rel_in)
    img = Image.open(in_path)
    cut = remove_white_bg_bfs(img, threshold=230, sat_max=22)
    if strip_inner_white:
        cut = remove_enclosed_pure_white(cut, threshold=242, sat_max=12)
    fitted = trim_and_fit(cut, mw, mh)
    out_path = os.path.join(OUT_DIR, out_name)
    fitted.save(out_path)
    processed[out_name] = fitted
    print(f"OK {out_name}: {fitted.size[0]}x{fitted.size[1]}")

# Build 1280x720 in-game mockup (2x pixel zoom so you clearly see crisp pixel art at typical gameplay view)
W, H = 1280, 720
ZOOM = 2
canvas = Image.new("RGBA", (W, H), (14, 12, 28, 255))

# 1. Far background: bg_broken_ring
bg = Image.open(os.path.join(SRC_DIR, "backgrounds", "bg_broken_ring.png")).convert("RGBA")
bg_fit = bg.resize((W, H), Image.Resampling.LANCZOS)
canvas.alpha_composite(bg_fit)

# 2. Simulated playable stone arena platform (matches broken ring ruins palette)
draw = ImageDraw.Draw(canvas)
ax0, ay0, ax1, ay1 = 160, 120, 1120, 610
# Platform thickness/side wall
draw.rectangle([ax0, ay1, ax1, ay1 + 36], fill=(34, 28, 52, 255), outline=(18, 14, 30, 255), width=2)
# Floor base
draw.rectangle([ax0, ay0, ax1, ay1], fill=(48, 52, 76, 255), outline=(104, 120, 152, 255), width=4)
# Subtle tile grid (32x32 * ZOOM = 64px)
for gx in range(ax0, ax1, 64):
    draw.line([(gx, ay0), (gx, ay1)], fill=(60, 64, 92, 160), width=1)
for gy in range(ay0, ay1, 64):
    draw.line([(ax0, gy), (ax1, gy)], fill=(60, 64, 92, 160), width=1)
# Soft floor vignette border
draw.rectangle([ax0 + 4, ay0 + 4, ax1 - 4, ay1 - 4], outline=(38, 180, 210, 110), width=2)

# 3. Center floor decal (circuit sigil) blended cleanly
decal = processed["floor_decal_circuit.png"]
decal_big = decal.resize((decal.size[0] * ZOOM, decal.size[1] * ZOOM), Image.Resampling.NEAREST)
# Slight transparency so it sits into the floor tiles
da = decal_big.split()[3].point(lambda a: int(a * 0.72))
decal_big.putalpha(da)
canvas.alpha_composite(decal_big, ((W - decal_big.width) // 2, (ay0 + ay1 - decal_big.height) // 2))


def place_sprite(img: Image.Image, cx: int, cy: int, zoom: int = ZOOM, shadow: bool = True):
    big = img.resize((img.width * zoom, img.height * zoom), Image.Resampling.NEAREST)
    if shadow:
        sh = Image.new("RGBA", (big.width, 18), (0, 0, 0, 0))
        sd = ImageDraw.Draw(sh)
        sd.ellipse([6, 2, big.width - 6, 16], fill=(10, 8, 22, 120))
        canvas.alpha_composite(sh, (cx - big.width // 2, cy + big.height // 2 - 12))
    canvas.alpha_composite(big, (cx - big.width // 2, cy - big.height // 2))


# 4. Existing player sprite + new assets in true relative pixel scale
# Player sprite already contains a drawn gun, so weapon_spark is shown in the HUD weapon slot below.
player = load_player_sprite()
place_sprite(player, 350, 385, ZOOM, shadow=True)

place_sprite(processed["energy_canister.png"], 275, 255, ZOOM, shadow=True)
place_sprite(processed["spider_mech.png"], 510, 255, ZOOM, shadow=True)
place_sprite(processed["spider_mech.png"], 510, 495, ZOOM, shadow=True)
place_sprite(processed["spear_guardian.png"], 950, 295, ZOOM, shadow=True)
place_sprite(processed["titan_eye.png"], 725, 365, ZOOM, shadow=True)

# 5. Simulated bottom HUD strip showing weapon, chip & curio icons
hud_y = 636
draw.rounded_rectangle([340, hud_y - 10, 940, hud_y + 72], radius=8, fill=(18, 16, 34, 225), outline=(74, 64, 110, 255), width=2)

# Weapon thumbnail slot (Spark)
draw.rounded_rectangle([358, hud_y - 2, 466, hud_y + 66], radius=6, fill=(28, 24, 48, 255), outline=(235, 110, 170, 220), width=2)
wp = processed["weapon_spark.png"]
wp_big = wp.resize((wp.width * 2, wp.height * 2), Image.Resampling.NEAREST)
canvas.alpha_composite(wp_big, (358 + (108 - wp_big.width) // 2, hud_y - 2 + (68 - wp_big.height) // 2))

# Chip slot + Pulse Bolt
draw.rounded_rectangle([484, hud_y - 2, 556, hud_y + 66], radius=6, fill=(28, 24, 48, 255), outline=(56, 200, 220, 220), width=2)
pb = processed["chip_pulse_bolt.png"].resize((60, 60), Image.Resampling.NEAREST)
canvas.alpha_composite(pb, (490, hud_y + 2))

# Curio slot + Gravity Remnant
draw.rounded_rectangle([574, hud_y - 2, 646, hud_y + 66], radius=6, fill=(28, 24, 48, 255), outline=(220, 170, 70, 220), width=2)
gr = processed["curio_gravity_remnant.png"].resize((60, 60), Image.Resampling.NEAREST)
canvas.alpha_composite(gr, (580, hud_y + 2))

# Mini raw-scale comparison slots (actual 1x 32x32 icons!)
pb1 = processed["chip_pulse_bolt.png"]
gr1 = processed["curio_gravity_remnant.png"]
draw.rectangle([682, hud_y + 14, 722, hud_y + 54], fill=(28, 24, 48, 255), outline=(90, 84, 120, 255), width=1)
canvas.alpha_composite(pb1, (686, hud_y + 18))
draw.rectangle([738, hud_y + 14, 778, hud_y + 54], fill=(28, 24, 48, 255), outline=(90, 84, 120, 255), width=1)
canvas.alpha_composite(gr1, (742, hud_y + 18))

# Label bar
draw.text((796, hud_y + 24), "1x (32px) icons", fill=(200, 205, 225, 255))
draw.text((22, 16), "YIXING LOOP - IN-GAME SCALE PREVIEW (2x ZOOM, NO SRC EDITS)", fill=(215, 225, 245, 255))

preview_path = os.path.join(OUT_DIR, "mockup_preview.png")
canvas.save(preview_path)
print("SAVED_PREVIEW:", preview_path)
