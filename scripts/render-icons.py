"""Render every Tide icon from one wave path. Needs rsvg-convert and Pillow.

Run from the repo root: python3 scripts/render-icons.py
"""

import io
import subprocess
from pathlib import Path

from PIL import Image

GREEN = '#427660'
# One wave in a 48-unit box: breaks to the left (crest, half-curl lip), swell to the right.
WAVE = (
    'M9.5 19.5C6.2 19.6 4.6 16.2 7.2 13.4C9.8 10.6 14.6 10.3 17.6 13'
    'C20.6 15.7 22.6 18.6 27 18.6C31 18.6 33 16.8 36.5 16.8C40 16.8 41.6 18.2 44 18'
)
WAVE_CX, WAVE_CY = 24.7, 15.3


def waves(scale, box=40, gap=9, stroke='#ffffff', back_opacity=0.55):
    """Two waves centred in a box-unit square, the lower one faded."""
    tx = box / 2 - WAVE_CX * scale
    tops = [box / 2 - gap / 2, box / 2 + gap / 2]
    paths = []
    for i, cy in enumerate(tops):
        ty = cy - WAVE_CY * scale
        opacity = f' opacity="{back_opacity}"' if i == 1 and back_opacity < 1 else ''
        paths.append(
            f'<path d="{WAVE}" transform="translate({tx:.2f} {ty:.2f}) scale({scale})"{opacity}/>'
        )
    return (
        f'<g fill="none" stroke="{stroke}" stroke-width="3" stroke-linecap="round" '
        f'stroke-linejoin="round">{"".join(paths)}</g>'
    )


def svg(body, box=40):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {box} {box}">{body}</svg>\n'


ROUNDED = svg(f'<rect x="1" y="1" width="38" height="38" rx="10" fill="{GREEN}"/>' + waves(0.67))
FULL_BLEED = svg(f'<rect width="40" height="40" fill="{GREEN}"/>' + waves(0.67))
MASKABLE = svg(f'<rect width="40" height="40" fill="{GREEN}"/>' + waves(0.56, gap=7.5))
BADGE = svg(waves(1, box=48, gap=15, back_opacity=1), box=48)


def png(source, size):
    out = subprocess.run(
        ['rsvg-convert', '-w', str(size), '-h', str(size)],
        input=source.encode(),
        capture_output=True,
        check=True,
    ).stdout
    return Image.open(io.BytesIO(out))


def main():
    app = Path('src/app')
    (app / 'icon.svg').write_text(ROUNDED)
    (app / '_pwa/badge.svg').write_text(BADGE)
    png(ROUNDED, 192).save(app / '_pwa/icon-192.png')
    png(ROUNDED, 512).save(app / '_pwa/icon-512.png')
    png(MASKABLE, 512).convert('RGB').save(app / '_pwa/icon-maskable-512.png')
    png(FULL_BLEED, 180).convert('RGB').save(app / 'apple-icon.png')
    png(BADGE, 96).save(app / '_pwa/badge-96.png')
    png(ROUNDED, 256).save(
        app / 'favicon.ico', sizes=[(16, 16), (32, 32), (48, 48), (256, 256)]
    )


if __name__ == '__main__':
    main()
