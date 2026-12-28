"""실험용·발명품 회로 배선도를 docs/circuits/*.svg로 만든다. 실행: python tools/build_circuit_diagrams.py"""
from pathlib import Path

OUTPUT = Path(__file__).resolve().parent.parent / "docs" / "circuits"
RED, BLACK, ORANGE, BLUE, GREEN, PURPLE, WINE = "#d62828", "#222222", "#e07a00", "#1769c2", "#16845b", "#7b3fb5", "#8a1c4a"


def text(x, y, value, size=18, anchor="middle", weight="400", color="#1c2430"):
    return f'<text x="{x}" y="{y}" font-size="{size}" text-anchor="{anchor}" font-weight="{weight}" fill="{color}">{value}</text>'


def box(x, y, width, height, title, left=(), right=(), fill="#ffffff", note=""):
    """부품 상자. left·right는 (핀 이름, y) 목록."""
    parts = [f'<rect x="{x}" y="{y}" width="{width}" height="{height}" rx="10" fill="{fill}" stroke="#38424f" stroke-width="2"/>',
             text(x + width / 2, y - 12, title, 20, weight="700")]
    for names, edge, anchor, shift in ((left, x, "start", 14), (right, x + width, "end", -14)):
        for name, pin_y in names:
            parts.append(f'<circle cx="{edge}" cy="{pin_y}" r="6" fill="#38424f"/>' + text(edge + shift, pin_y + 6, name, 17, anchor, "600"))
    if note:
        parts.append(text(x + width / 2, y + height + 24, note, 15, color="#566273"))
    return "".join(parts)


def wire(color, *points, dots=()):
    path = " ".join(f"{x},{y}" for x, y in points)
    return (f'<polyline points="{path}" fill="none" stroke="{color}" stroke-width="4" stroke-linejoin="round"/>'
            + "".join(f'<circle cx="{x}" cy="{y}" r="7" fill="{color}"/>' for x, y in dots))


def save(name, title, wires, parts, notes, height):
    legend = "".join(text(60, height - 24 * (len(notes) - i), note, 17, "start") for i, note in enumerate(notes))
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 {height}" width="1280" height="{height}" font-family="Malgun Gothic, sans-serif">'
           f'<rect width="1280" height="{height}" fill="#f4f6f8"/>' + text(60, 42, title, 26, "start", "700") + "".join(wires) + "".join(parts) + legend + "</svg>")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    (OUTPUT / f"{name}.svg").write_text(svg, encoding="utf-8")


def cell(x, y, plus_right=True):
    return (f'<rect x="{x}" y="{y}" width="200" height="60" rx="8" fill="#2a66ad"/>' + text(x + 100, y + 37, "18650", 20, weight="700", color="#fff")
            + text(x + 180, y + 38, "+" if plus_right else "−", 24, weight="700", color="#fff")
            + text(x + 20, y + 38, "−" if plus_right else "+", 24, weight="700", color="#fff"))


def build_experiment():
    wires = [
        wire(RED, (290, 200), (520, 200)),
        wire(WINE, (520, 340), (430, 340)), wire(WINE, (310, 340), (260, 340)),
        wire(BLACK, (150, 340), (40, 340), (40, 210), (90, 210)),
        wire(BLACK, (90, 190), (40, 190), (40, 90), (900, 90), (900, 640), (740, 640)),
        wire(BLACK, (740, 260), (900, 260), dots=[(900, 260)]), wire(BLACK, (900, 280), (980, 280), dots=[(900, 280)]),
        wire(ORANGE, (740, 200), (980, 200)), wire(ORANGE, (800, 200), (800, 590), (740, 590), dots=[(800, 200)]),
        wire(BLUE, (740, 320), (840, 320), (840, 360), (980, 360)),
        wire(GREEN, (740, 380), (840, 380), (840, 420), (980, 420)),
        wire(PURPLE, (740, 690), (940, 690), (940, 500), (980, 500)),
    ]
    parts = [
        cell(90, 170), text(190, 156, "셀 1개만", 20, weight="700"),
        '<rect x="310" y="318" width="120" height="44" rx="6" fill="#e9e4da" stroke="#38424f" stroke-width="2"/>', text(370, 346, "4.7Ω 5W", 18, weight="700"),
        text(370, 386, "시멘트 저항", 15, color="#566273"),
        '<rect x="150" y="318" width="110" height="44" rx="6" fill="#fff3bf" stroke="#38424f" stroke-width="2" stroke-dasharray="7 4"/>', text(205, 346, "악어클립", 18, weight="700"),
        text(205, 386, "잴 때 2초만 붙임", 15, color="#566273"),
        box(520, 150, 220, 270, "INA219", [("VIN+", 200), ("VIN−", 340)], [("VCC", 200), ("GND", 260), ("SDA", 320), ("SCL", 380)]),
        box(520, 550, 220, 180, "DS18B20 모듈", (), [("VCC", 590), ("GND", 640), ("DAT", 690)], note="프로브는 셀 옆면에 테이프로 붙임"),
        box(980, 150, 220, 400, "ESP32", [("3V3", 200), ("GND", 280), ("GPIO21", 360), ("GPIO22", 420), ("GPIO4", 500)], note="노트북 USB로만 켬 · 5V 핀은 비움"),
    ]
    save("circuit_experiment", "실험용 회로 — 배터리 내부 저항", wires, parts, [
        "● 점이 있는 곳만 이어진 선이다. 점 없이 겹친 선은 그냥 지나간다. 핀은 위치가 아니라 보드에 인쇄된 이름으로 찾는다.",
        "셀(−)에서 나가는 선은 둘이다: 저항(악어클립)으로 하나, GND로 하나. 셀(+)는 INA219 VIN+에만 잇는다.",
        "쓰지 않는 것: 두 번째 셀, MP1584, MPU-6050"], 880)


def build_product():
    wires = [
        wire(RED, (300, 190), (420, 190)), wire(BLACK, (300, 300), (420, 300)),
        wire(RED, (620, 190), (980, 190)), wire(RED, (680, 190), (680, 430), (620, 430), dots=[(680, 190)]),
        wire(BLACK, (620, 300), (980, 300)), wire(BLACK, (730, 300), (730, 710), (620, 710), dots=[(730, 300)]),
        wire(BLACK, (620, 470), (730, 470), dots=[(730, 470)]),
        wire(BLUE, (620, 510), (800, 510), (800, 400), (980, 400)), wire(GREEN, (620, 550), (840, 550), (840, 450), (980, 450)),
        wire(ORANGE, (620, 670), (890, 670), (890, 540), (980, 540)), wire(PURPLE, (620, 750), (930, 750), (930, 620), (980, 620)),
    ]
    parts = [
        box(60, 150, 240, 190, "2구 직렬 홀더 (스위치)", (), [("+", 190), ("−", 300)], note="셀 2개, 7.4~8.4V"),
        cell(76, 165).replace('width="200"', 'width="190"'), cell(76, 265, plus_right=False).replace('width="200"', 'width="190"'),
        box(420, 150, 200, 190, "MP1584", [("IN+", 190), ("IN−", 300)], [("OUT+", 190), ("OUT−", 300)], fill="#e3f3e8"),
        text(520, 250, "출력 5.0V로 조정", 16, weight="700"),
        box(420, 400, 200, 180, "MPU-6050", (), [("VCC", 430), ("GND", 470), ("SDA", 510), ("SCL", 550)]),
        box(420, 640, 200, 140, "DS18B20 모듈", (), [("VCC", 670), ("GND", 710), ("DAT", 750)]),
        box(980, 150, 220, 520, "ESP32", [("5V (VIN)", 190), ("GND", 300), ("GPIO21", 400), ("GPIO22", 450), ("3V3", 540), ("GPIO4", 620)]),
    ]
    save("circuit_product", "발명품 회로 — 센서 상자", wires, parts, [
        "● 점이 있는 곳만 이어진 선이다. 점 없이 겹친 선은 그냥 지나간다. 핀은 위치가 아니라 보드에 인쇄된 이름으로 찾는다.",
        "MP1584는 ESP32를 잇기 전에 멀티미터로 5.0V에 맞춘다. USB로 업로드할 때는 홀더 스위치를 끈다.",
        "DS18B20 모듈의 VCC는 3V3이다(5V 금지). 쓰지 않는 것: INA219, 4.7Ω 저항"], 890)


if __name__ == "__main__":
    build_experiment()
    build_product()
