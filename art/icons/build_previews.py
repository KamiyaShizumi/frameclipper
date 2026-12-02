# SPDX-License-Identifier: GPL-3.0-or-later

from pathlib import Path
import hashlib
import json

from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parent
SIZES = (16, 24, 32, 48, 64, 128, 256)
LIGHT, DARK = "#f0f4f7", "#202735"
INK, FAINT = "#172637", "#526277"
GROUPS = ("Aqua Glass", "Millennium Mascot", "Retro Multimedia")


def label(draw, point, value, size, fill=INK):
    draw.text(point, value, fill=fill, font=ImageFont.load_default(size=size))


def load_previews():
    manifest = json.loads((ROOT / "candidates.json").read_text(encoding="utf-8"))
    candidates = {}
    for record in manifest["candidates"]:
        candidate_id = record["id"]
        source = ROOT / "originals" / f"{candidate_id}.png"
        if hashlib.sha256(source.read_bytes()).hexdigest() != record["sha256"]:
            raise ValueError(f"Original checksum mismatch: {candidate_id}")
        with Image.open(source) as image:
            if image.mode != "RGBA" or image.width != image.height or image.width < 1024:
                raise ValueError(f"Expected a square RGBA original at least 1024 px: {candidate_id}")
            if image.getchannel("A").getextrema() != (0, 255):
                raise ValueError(f"Expected transparent and opaque pixels: {candidate_id}")
            preview_dir = ROOT / "previews" / candidate_id
            preview_dir.mkdir(parents=True, exist_ok=True)
            variants = {}
            for size in SIZES:
                preview = image.resize((size, size), Image.Resampling.LANCZOS)
                preview.save(preview_dir / f"{size}.png")
                variants[size] = preview
            candidates[candidate_id] = (record["concept"], variants)
    expected_ids = [f"{group}{number:02}" for group in "ABC" for number in (1, 2, 3)]
    if list(candidates) != expected_ids:
        raise ValueError("Expected three independent candidates in each of the A, B and C groups")
    return candidates


def paste_center(canvas, icon, left, top, width, height):
    point = (left + (width - icon.width) // 2, top + (height - icon.height) // 2)
    canvas.alpha_composite(icon, point)


def build_comparison(candidates):
    sheet = Image.new("RGBA", (1120, 1018), "#ffffff")
    draw = ImageDraw.Draw(sheet)
    label(draw, (42, 28), "Frame Clipper icon candidates", 38)
    label(draw, (42, 81), "ImageGen originals shown on light and dark backgrounds", 18, FAINT)
    for row, (group, name) in enumerate(zip("ABC", GROUPS)):
        top = 125 + row * 291
        label(draw, (42, top), f"{group}  {name}", 24)
        for col, number in enumerate((1, 2, 3)):
            candidate_id = f"{group}{number:02}"
            concept, variants = candidates[candidate_id]
            left = 42 + col * 350
            y = top + 37
            left_width, height = 165, 176
            draw.rectangle((left, y, left + left_width - 1, y + height - 1), fill=LIGHT)
            draw.rectangle((left + left_width, y, left + 329, y + height - 1), fill=DARK)
            paste_center(sheet, variants[128], left, y, left_width, height)
            paste_center(sheet, variants[128], left + left_width, y, left_width, height)
            label(draw, (left, y + height + 12), f"{candidate_id}  {concept}", 19)
    sheet.convert("RGB").save(ROOT / "comparison.png")


def build_size_comparison(candidates):
    widths = (29, 37, 45, 61, 77, 141, 270)
    column_width = sum(widths)
    margin, header, row_height = 27, 103, 300
    sheet = Image.new("RGBA", (2 * margin + 2 * column_width + 14, header + len(candidates) * row_height + 16), "#ffffff")
    draw = ImageDraw.Draw(sheet)
    label(draw, (margin, 16), "Frame Clipper at actual pixel sizes", 30)
    for theme, fill in enumerate((LIGHT, DARK)):
        label(draw, (margin + theme * (column_width + 14), 61), "Light" if theme == 0 else "Dark", 17, FAINT)
        for row, (candidate_id, (_, previews)) in enumerate(candidates.items()):
            left = margin + theme * (column_width + 14)
            y = header + row * row_height
            draw.rectangle((left, y, left + column_width - 1, y + 294), fill=fill)
            ink = INK if theme == 0 else "#e5edf7"
            label(draw, (left + 5, y + 4), candidate_id, 12, ink)
            for width, size in zip(widths, SIZES):
                paste_center(sheet, previews[size], left, y + 14, width, 256)
                label(draw, (left + 5, y + 275), str(size), 11, ink)
                left += width
    sheet.convert("RGB").save(ROOT / "size-check.png")


if __name__ == "__main__":
    previews = load_previews()
    build_comparison(previews)
    build_size_comparison(previews)
