"""
Draws an app's installer artwork, and writes the palette its installer is
painted with, from one file: the app's src-tauri/installer/theme.json.

Run it from the app's folder:

    python node_modules/rblibrary/installer/generate-installer-art.py

WHY THESE EXIST. The NSIS installer Tauri builds is the stock Modern UI wizard,
and left alone it wears NSIS's own 1990s artwork: a gray gradient sidebar and an
empty white header. Nothing about it says which app you are installing.

  sidebar.bmp  164x314, the Welcome and Finish pages. Full-bleed brand art.
               This is the one the eye actually lands on.

  header.bmp   150x57, the strip across the top of every other page. It sits at
               the RIGHT end of that strip (MUI_HEADERIMAGE_RIGHT in theme.nsh),
               with the page title in the empty space to its left, so unlike
               the usual arrangement this one can be dark edge to edge: nothing
               is ever written over it.

  palette.nsh  The THEME_* defines theme.nsh paints every page with. The app's
               hooks file includes it. Written here, from the same colors as the
               bitmaps, because the two meet on screen and a mismatch of a few
               points shows as a seam down the side of the sidebar.

WHERE THE COLORS COME FROM. theme.json, which holds them as the app's icon has
them: the near-black it sits on (ink), the two accents it is lit by, and the
text. The washes behind both bitmaps are the icon itself, blurred past
recognition and darkened, so what shows through is the icon's real light.
Change the icon or the colors and rerun this; the artwork follows.

WHY BMP. NSIS reads BMP and nothing else for these two slots. 24-bit, no alpha:
MUI composites them itself and an alpha channel is either ignored or renders as
black depending on the build.

WHY A SCRIPT rather than two files somebody made once in an image editor. The
output IS committed in each app, the same way src-tauri/icons is, because a
release build must not need Python. The script is kept so the artwork can be
rebuilt from the app's own colors instead of redrawn from memory.
"""

import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

APP = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path.cwd()
ICON = APP / "src-tauri" / "icons" / "icon.png"
OUT = APP / "src-tauri" / "installer"
THEME_FILE = OUT / "theme.json"

FONT_BOLD = "C:/Windows/Fonts/segoeuib.ttf"
FONT_SEMI = "C:/Windows/Fonts/seguisb.ttf"
FONT_REG = "C:/Windows/Fonts/segoeui.ttf"

COLOR_KEYS = ("ink", "text", "textDim", "log", "accentStart", "accentEnd")


def rgb(value: str):
    """A "#RRGGBB" color as an (r, g, b) tuple."""
    value = value.lstrip("#")
    if len(value) != 6:
        raise SystemExit(f"{THEME_FILE}: {value!r} is not a #RRGGBB color")
    return tuple(int(value[i : i + 2], 16) for i in (0, 2, 4))


def load_theme() -> dict:
    if not THEME_FILE.exists():
        raise SystemExit(f"{THEME_FILE} is missing. docs/installer.md in RBLibrary says what goes in it.")
    theme = json.loads(THEME_FILE.read_text(encoding="utf-8"))
    for key in ("name", "copyright", "colors"):
        if key not in theme:
            raise SystemExit(f"{THEME_FILE} has no {key!r}")
    for key in COLOR_KEYS:
        if key not in theme["colors"]:
            raise SystemExit(f"{THEME_FILE} has no colors.{key}")
    return theme


THEME = load_theme()
COLORS = {key: rgb(THEME["colors"][key]) for key in COLOR_KEYS}
INK = COLORS["ink"]
ACCENT_START = COLORS["accentStart"]
ACCENT_END = COLORS["accentEnd"]
TEXT = COLORS["text"]
TEXT_DIM = COLORS["textDim"]


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    """A real font, or PIL's bitmap default if Windows is not underfoot."""
    try:
        return ImageFont.truetype(path, size)
    except OSError:
        return ImageFont.load_default()


def lerp(a, b, t: float):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def wash(size, crop: float, darken: float) -> Image.Image:
    """The icon, blurred past recognition and darkened, filling `size`.

    Using the icon itself rather than hand-mixed gradients is the whole point:
    the light lands where the icon's light lands, and it keeps doing so when the
    icon changes. `crop` trims the rounded-square border off first, because that
    border is a bright ring and scaled up it reads as a stripe rather than as
    light.
    """
    src = Image.open(ICON).convert("RGB")
    w, h = src.size
    inset = round(w * crop)
    src = src.crop((inset, inset, w - inset, h - inset))

    # Cover, not fit: fill the target and lose the overflow, so there is never
    # a bar of dead color down one side.
    tw, th = size
    scale = max(tw / src.width, th / src.height)
    src = src.resize((round(src.width * scale), round(src.height * scale)), Image.LANCZOS)
    left = (src.width - tw) // 2
    top = (src.height - th) // 2
    src = src.crop((left, top, left + tw, top + th))

    src = src.filter(ImageFilter.GaussianBlur(max(tw, th) / 7))
    src = ImageEnhance.Color(src).enhance(1.6)
    return Image.blend(src, Image.new("RGB", size, INK), darken)


def accent_rule(draw: ImageDraw.ImageDraw, x0: int, y0: int, x1: int, y1: int) -> None:
    """A rule from one accent to the other, drawn along whichever axis is longer."""
    horizontal = (x1 - x0) >= (y1 - y0)
    span = (x1 - x0) if horizontal else (y1 - y0)
    for i in range(max(1, span)):
        c = lerp(ACCENT_START, ACCENT_END, i / max(1, span - 1))
        if horizontal:
            draw.line([(x0 + i, y0), (x0 + i, y1)], fill=c)
        else:
            draw.line([(x0, y0 + i), (x1, y0 + i)], fill=c)


def paste_icon(canvas: Image.Image, box: int, at) -> None:
    """The app icon, scaled and composited onto an opaque canvas."""
    icon = Image.open(ICON).convert("RGBA").resize((box, box), Image.LANCZOS)
    canvas.paste(icon, at, icon)


def build_sidebar() -> Image.Image:
    w, h = 164, 314
    img = wash((w, h), crop=0.10, darken=0.55)

    # The whole block is centered vertically rather than hung from the top:
    # icon, rule, name and copyright come to about 165 of the panel's 314, so
    # hugging either end leaves a visibly dead third. `top` is where the icon
    # starts, and everything below it is placed from there.
    top = 74

    paste_icon(img, 96, ((w - 96) // 2, top))

    draw = ImageDraw.Draw(img)
    title = font(FONT_BOLD, 18)
    sub = font(FONT_REG, 10)

    # The rule goes ABOVE the name, not between the name and the copyright.
    # Below it, eight pixels under a baseline, it stops reading as a divider
    # and starts reading as an underline on the name.
    accent_rule(draw, (w - 56) // 2, top + 114, (w + 56) // 2, top + 115)

    # The name is one line: at 18px bold, "Swiss RB Knife" is 124 of the
    # panel's 164.
    for line, y, f, fill in (
        (THEME["name"], top + 128, title, TEXT),
        (THEME["copyright"], top + 154, sub, TEXT_DIM),
    ):
        tw = draw.textbbox((0, 0), line, font=f)[2]
        if tw > w - 8:
            raise SystemExit(f"{line!r} is {tw}px wide, too wide for the {w}px sidebar")
        draw.text(((w - tw) // 2, y), line, font=f, fill=fill)

    # The panel ends on purpose rather than just running out.
    accent_rule(draw, 0, h - 3, w, h - 1)
    return img


def build_header() -> Image.Image:
    w, h = 150, 57
    img = wash((w, h), crop=0.10, darken=0.45)

    paste_icon(img, 36, (10, (h - 36) // 2))

    # The name is one line, centered on the strip by its ink rather than its
    # line box. At 13px "Swiss RB Knife" is 86 wide, which is why the icon is
    # 36 and sits 10 in: at 41 and 14 in, the name only fit as two lines.
    draw = ImageDraw.Draw(img)
    name = font(FONT_SEMI, 13)
    label = THEME["name"]
    left, top, right, bottom = draw.textbbox((0, 0), label, font=name)
    if 54 + right > w - 4:
        raise SystemExit(f"{label!r} is {right}px wide, too wide for the header strip")
    draw.text((54, (h - (bottom - top)) // 2 - top), label, font=name, fill=TEXT)

    # The left edge butts against the header's white background, so it gets a
    # rule of its own: without one the join reads as a rendering fault rather
    # than as an edge.
    accent_rule(draw, 0, 0, 2, h)
    accent_rule(draw, 0, h - 2, w, h - 1)
    return img


def hex_css(color) -> str:
    return "".join(f"{c:02X}" for c in color)


def hex_ref(color) -> str:
    """A COLORREF: the same color with its bytes reversed, as 0xBBGGRR."""
    return "0x" + "".join(f"{c:02X}" for c in reversed(color))


def palette_nsh() -> str:
    return "\n".join(
        [
            "; Written by RBLibrary's installer/generate-installer-art.py from theme.json.",
            "; Do not edit: change theme.json and rerun the script.",
            f'!define THEME_BG   "{hex_css(INK)}"',
            f'!define THEME_TEXT "{hex_css(TEXT)}"',
            f'!define THEME_DIM  "{hex_css(TEXT_DIM)}"',
            f'!define THEME_LOG  "{hex_css(COLORS["log"])}"',
            f"!define THEME_BAR_REF {hex_ref(ACCENT_START)}",
            f"!define THEME_BG_REF  {hex_ref(INK)}",
            "",
        ]
    )


def main() -> None:
    if not ICON.exists():
        raise SystemExit(f"{ICON} is missing: the artwork is drawn from the app's icon")
    OUT.mkdir(parents=True, exist_ok=True)
    for name, image in (("sidebar.bmp", build_sidebar()), ("header.bmp", build_header())):
        path = OUT / name
        # 24-bit, no alpha. See the note at the top.
        image.convert("RGB").save(path, format="BMP")
        print(f"{path.relative_to(APP)}  {image.size[0]}x{image.size[1]}")
    palette = OUT / "palette.nsh"
    palette.write_text(palette_nsh(), encoding="utf-8", newline="\n")
    print(palette.relative_to(APP))


if __name__ == "__main__":
    main()
