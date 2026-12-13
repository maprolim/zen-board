"""Render the Zen Board icon PNGs from the geometry in zenboard-icon.svg (keep both in sync).

Run from the repo root: python assets/icon/render.py   (needs Pillow)
Outputs: tv/icon.png (660x360, 11:6 like the Q80R apps-bar tiles; the documented 512x423 showed too square) and the HA brand icons (square badge, 256 and 512).
"""
from pathlib import Path
from PIL import Image, ImageDraw

BLUE, WHITE = "#18BCF2", "#F2F4F9"
HOUSE = [(256, 70), (400, 184), (400, 340), (112, 340), (112, 184)]  # outline drawn 24 px wide, round joins
RECTS = [  # x, y, w, h, radius, color, in SVG order
    (166, 194, 180, 112, 16, BLUE),  # TV screen
    (244, 304, 24, 14, 0, BLUE),  # neck
    (212, 316, 88, 12, 6, BLUE),  # base
    (180, 208, 58, 84, 8, WHITE),  # dashboard tiles
    (250, 208, 82, 36, 8, WHITE),
    (250, 256, 82, 36, 8, WHITE),
]
CENTER = (256, 205)  # middle of the mark
SS = 4  # supersampling for smooth edges
ROOT = Path(__file__).resolve().parents[2]
BRAND = ROOT / "integration/custom_components/zenboard/brand"


def draw(w, h, scale, badge_radius=None):
    k = scale * SS
    cx, cy = w * SS / 2, h * SS / 2
    pt = lambda x, y: (cx + (x - CENTER[0]) * k, cy + (y - CENTER[1]) * k)
    img = Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if badge_radius is None:
        d.rectangle((0, 0, w * SS, h * SS), fill=BLUE)
    else:
        d.rounded_rectangle((0, 0, w * SS - 1, h * SS - 1), radius=badge_radius * SS, fill=BLUE)
    house = [pt(*p) for p in HOUSE]
    d.polygon(house, fill=WHITE)
    d.line(house + house[:2], fill=WHITE, width=round(24 * k), joint="curve")
    for x, y, rw, rh, r, color in RECTS:
        d.rounded_rectangle((*pt(x, y), *pt(x + rw, y + rh)), radius=r * k, fill=color)
    return img.resize((w, h), Image.LANCZOS)


def save(img, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, optimize=True)
    print(path.relative_to(ROOT), img.size, path.stat().st_size, "bytes")


save(draw(660, 360, 0.95).convert("RGB"), ROOT / "tv/icon.png")
badge = draw(512, 512, 1.25, badge_radius=112)
save(badge, BRAND / "icon@2x.png")
save(badge.resize((256, 256), Image.LANCZOS), BRAND / "icon.png")
