"""
웹 앱 지도의 배경 그림을 만든다. 인쇄한 미니어처 맵과 같은 그리기 함수를 쓰므로 그림이 똑같다.
사용: python tools/build_app_map.py   →  src/assets/map_surface.webp
"""
import io
import os
import sys

import pypdfium2
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas

sys.path.insert(0, os.path.dirname(__file__))
import build_map  # noqa: E402

PIXELS_PER_MM = 1.5
OUTPUT_PATH = os.path.join(os.path.dirname(__file__), "..", "src", "assets", "map_surface.webp")
PAINTER_PAGE_HEIGHT = 210.0   # MapPainter가 기준으로 삼는 A4 가로 높이(mm)


def render_map_surface():
    """맵 전체를 한 쪽짜리 PDF로 그린 뒤 이미지로 바꾼다."""
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=(build_map.MAP_WIDTH * mm, build_map.MAP_HEIGHT * mm))
    build_map.draw_map_surface(build_map.MapPainter(pdf, 0, PAINTER_PAGE_HEIGHT - build_map.MAP_HEIGHT))
    pdf.save()
    page = pypdfium2.PdfDocument(buffer.getvalue())[0]
    return page.render(scale=PIXELS_PER_MM * mm ** -1).to_pil().convert("RGB")


if __name__ == "__main__":
    os.makedirs(os.path.dirname(OUTPUT_PATH), exist_ok=True)
    image = render_map_surface()
    image.save(OUTPUT_PATH, quality=72, method=6)
    print(image.size, os.path.getsize(OUTPUT_PATH), "bytes")
