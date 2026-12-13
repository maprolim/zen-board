"""Render the Zen Board icon PNGs from the geometry in zenboard-icon.svg (keep both in sync).

Run from the repo root: python assets/icon/render.py   (needs Pillow)
Outputs: tv/icon.png (Samsung TV, 512x423) and the HA brand icons (square badge, 256 and 512).
"""
from pathlib import Path
from PIL import Image, ImageDraw

BG, TILE, LIT = "#12343B", "#E6F2EF", "#FAC775"
# Tiles as in the SVG: (x, y, w, h, color), group box 136..376 x 91..331, corner radius 24.
TILES = [(0, 0, 110, 240, TILE), (130, 0, 110, 110, TILE), (130, 130, 110, 110, LIT)]
SS = 4  # supersampling for smooth corners
ROOT = Path(__file__).resolve().parents[2]
BRAND = ROOT / "integration/custom_components/zenboard/brand"


def draw(w, h, ox, oy, scale, badge_radius=None):
    img = Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if badge_radius is None:
        d.rectangle((0, 0, w * SS, h * SS), fill=BG)
    else:
        d.rounded_rectangle((0, 0, w * SS - 1, h * SS - 1), radius=badge_radius * SS, fill=BG)
    for x, y, tw, th, color in TILES:
        x0, y0 = (ox + x * scale) * SS, (oy + y * scale) * SS
        d.rounded_rectangle((x0, y0, x0 + tw * scale * SS, y0 + th * scale * SS), radius=24 * scale * SS, fill=color)
    return img.resize((w, h), Image.LANCZOS)


def save(img, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, optimize=True)
    print(path.relative_to(ROOT), img.size, path.stat().st_size, "bytes")


save(draw(512, 423, 136, 91, 1).convert("RGB"), ROOT / "tv/icon.png")
badge = draw(512, 512, 106, 106, 300 / 240, badge_radius=112)  # tiles 300 px wide, centered
save(badge, BRAND / "icon@2x.png")
save(badge.resize((256, 256), Image.LANCZOS), BRAND / "icon.png")
