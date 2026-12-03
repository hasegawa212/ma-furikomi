#!/usr/bin/env python3
"""CIC PDF（実物）から座標付きテキスト取り出し、テスト用フィクスチャを作る。

使い方:
    python3 extract_fixture.py /path/to/sample_cic.pdf fixtures/sample_cic.json

出力は個人情報を含むため **リポジトリにコミットしない**（.gitignore 済み）。
ローカルの実データ検証にだけ使う。

座標は画面表示（/Rotate 適用後・左上原点・y下向き）に合わせる。
pdf.js の page.getViewport({scale:1}).transform で変換した結果と同じ系になる。

各要素: {str, x, y, width, angle}
"""
import json
import math
import sys

import pymupdf


def page_items(page):
    rot = page.rotation_matrix
    rm = pymupdf.Matrix(rot.a, rot.b, rot.c, rot.d, 0, 0)   # 方向ベクトル用
    items = []
    for block in page.get_text("dict")["blocks"]:
        for line in block.get("lines", []):
            dx, dy = line["dir"]
            d = pymupdf.Point(dx, dy) * rm
            angle = math.degrees(math.atan2(d.y, d.x))
            th = math.radians(angle)
            for span in line["spans"]:
                text = span["text"]
                if not text.strip():
                    continue
                origin = pymupdf.Point(span["origin"]) * rot
                x0, y0, x1, y1 = span["bbox"]
                p0 = pymupdf.Point(x0, y0) * rot
                p1 = pymupdf.Point(x1, y1) * rot
                bw, bh = abs(p1.x - p0.x), abs(p1.y - p0.y)
                width = abs(bw * math.cos(th)) + abs(bh * math.sin(th))
                items.append({
                    "str": text,
                    "x": round(origin.x, 2),
                    "y": round(origin.y, 2),
                    "width": round(width, 2),
                    "angle": round(angle, 2),
                })
    return items


def main():
    src = sys.argv[1]
    dst = sys.argv[2]
    doc = pymupdf.open(src)
    pages = [{"page": i + 1, "items": page_items(p)} for i, p in enumerate(doc)]
    with open(dst, "w", encoding="utf-8") as f:
        json.dump({"pages": pages}, f, ensure_ascii=False, indent=1)
    print("wrote", dst, "pages:", len(pages),
          "items:", sum(len(p["items"]) for p in pages))


if __name__ == "__main__":
    main()
