# SPDX-License-Identifier: GPL-3.0-or-later

import argparse
import hashlib
from io import BytesIO
import json
from pathlib import Path
import struct

from PIL import Image


ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "approved"
SIZES = (16, 24, 32, 48, 64, 128, 256)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def pack_icon(master):
    entries = []
    images = []
    offset = 6 + 16 * len(SIZES)
    for size in SIZES:
        layer = master.resize((size, size), Image.Resampling.LANCZOS)
        png = BytesIO()
        layer.save(png, format="PNG")
        data = png.getvalue()
        width_byte = size % 256
        entries.append(struct.pack("<4B2H2I", width_byte, width_byte, 0, 0, 1, 32, len(data), offset))
        images.append(data)
        offset += len(data)
    return struct.pack("<3H", 0, 1, len(entries)) + b"".join(entries + images)


def verify(marked, ico, master):
    with Image.open(BytesIO(ico)) as icon:
        sizes = {(size, size) for size in SIZES}
        if icon.ico.sizes() != sizes or len(icon.ico.entry) != len(sizes):
            raise ValueError("Unexpected ICO layer sizes")
        for size in sizes:
            layer = icon.ico.getimage(size)
            expected = master.resize(size, Image.Resampling.LANCZOS)
            if layer.mode != "RGBA" or layer.tobytes() != expected.tobytes():
                raise ValueError(f"ICO layer differs from {marked} at {size}")
            if layer.getchannel("A").getextrema() != (0, 255):
                raise ValueError(f"Missing expected alpha range at {size}")


def main():
    arguments = argparse.ArgumentParser()
    arguments.add_argument("--check", action="store_true")
    options = arguments.parse_args()
    records = json.loads((ROOT / "candidates.json").read_text(encoding="utf-8"))["candidates"]
    approved = [record for record in records if record["approval"] == "approved"]
    if len(approved) != 1:
        raise ValueError("The candidate register must contain one approved icon")
    selected = approved[0]
    data = (ROOT / selected["file"]).read_bytes()
    if digest(data) != selected["sha256"]:
        raise ValueError("The approved master does not match its recorded checksum")
    with Image.open(BytesIO(data)) as master:
        if master.mode != "RGBA" or master.size != (selected["width"], selected["height"]):
            raise ValueError("Unexpected approved master dimensions or pixel format")
        ico = pack_icon(master)
        verify(selected["id"], ico, master)
    manifest = {
        "candidate": selected["id"],
        "approved_on": selected["approved_on"],
        "source": "../" + selected["file"],
        "source_sha256": selected["sha256"],
        "ico_sizes": list(SIZES),
        "files": {"frame-clipper.png": digest(data), "frame-clipper.ico": digest(ico)},
    }
    outputs = {
        "frame-clipper.png": data,
        "frame-clipper.ico": ico,
        "manifest.json": (json.dumps(manifest, indent=2) + "\n").encode("utf-8"),
    }
    if not options.check:
        OUTPUT.mkdir(exist_ok=True)
    for filename, contents in outputs.items():
        path = OUTPUT / filename
        if options.check:
            if path.read_bytes() != contents:
                raise ValueError(f"Outdated approved asset: {filename}")
        else:
            path.write_bytes(contents)
    print(f"{selected['id']} verified at {', '.join(map(str, SIZES))} px")


if __name__ == "__main__":
    main()
