#!/usr/bin/env python3
"""
Extract page images and measure boxes from an Audiveris .omr book, so Score Check can
highlight each measure on the original page.

  python3 -I scripts/omr-layout.py <book.omr> <song dir>

Writes <song dir>/pages/page-<n>.png and <song dir>/layout.json:
  { "pages": [{ "file", "width", "height" }],
    "measures": [{ "index": 1, "page": 1, "system": 1, "x0", "x1", "y0", "y1" }] }
Measure indices follow the order Audiveris exports them to MusicXML (1-based).
"""
import json
import os
import sys
import xml.etree.ElementTree as ET
import zipfile


def num(v):
    """Audiveris writes pixel coordinates as integers or, in newer versions, decimals."""
    return round(float(v))


def main():
    book_path, song_dir = sys.argv[1], sys.argv[2]
    pages_dir = os.path.join(song_dir, "pages")
    os.makedirs(pages_dir, exist_ok=True)
    layout = {"pages": [], "measures": []}
    index = 0
    with zipfile.ZipFile(book_path) as z:
        sheets = sorted(
            {n.split("/")[0] for n in z.namelist() if n.startswith("sheet#")},
            key=lambda s: int(s.split("#")[1]),
        )
        for page_no, sheet in enumerate(sheets, start=1):
            root = ET.fromstring(z.read(f"{sheet}/{sheet}.xml"))
            pic = root.find("picture")
            width, height = num(pic.get("width")), num(pic.get("height"))
            out = f"page-{page_no}.png"
            with open(os.path.join(pages_dir, out), "wb") as f:
                f.write(z.read(f"{sheet}/BINARY.png"))
            layout["pages"].append({"file": f"pages/{out}", "width": width, "height": height})

            for sys_el in root.iter("system"):
                ys = [
                    num(p.get("y"))
                    for staff in sys_el.iter("staff")
                    for line in staff.iter("line")
                    for p in line.iter("point")
                ]
                if not ys:
                    continue
                top, bottom = min(ys), max(ys)
                pad = (bottom - top) * 0.18
                for stack in sys_el.findall("stack"):
                    index += 1
                    layout["measures"].append({
                        "index": index,
                        "page": page_no,
                        "system": int(sys_el.get("id")),
                        "x0": num(stack.get("left")),
                        "x1": num(stack.get("right")),
                        "y0": round(top - pad),
                        "y1": round(bottom + pad),
                    })
    with open(os.path.join(song_dir, "layout.json"), "w") as f:
        json.dump(layout, f, indent=1)
        f.write("\n")
    print(f"layout.json: {len(layout['pages'])} pages, {index} measures")


if __name__ == "__main__":
    main()
