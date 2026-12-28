"""
상자(오토바이 역할) 3D 프린트 부품 STL 생성기.
몸통(바닥 + 벽 + 선반 받침 턱 + 구멍 + 서랍 길잡이), 선반판(부품 자리 표시·받침), 배터리 서랍, 뚜껑 네 부품을 만들고,
대표 부품 크기의 가상 상자를 넣어 겹치는 곳이 없는지 검사한 뒤 STL로 내보낸다.

배치 (위에서 본 모습, x→ 길이 100mm, y↓ 폭 60mm)
  x=0 끝벽: ESP32 USB 구멍            x=100 끝벽: 배터리 서랍 입구 (서랍 앞판에 스위치 창)
  선반 위: ESP32(뒤집어서 핀이 위로, 레일 2줄 위) | MPU-6050 자리 | MP1584 | DS18B20 모듈
  바닥층: 18650 2구 홀더를 얹은 서랍. 서랍을 x=100 쪽으로 끝까지 빼서 홀더 뚜껑을 열고 셀을 바꾼다.
          홀더(92mm)가 바닥층 길이를 거의 다 써서, 선 여유 고리는 홀더 뚜껑 위 틈(약 6mm)에 눕혀
          선반 뒤 모서리 홈으로 올린다.
  y=60 옆벽 바깥: 프로브 구멍(지름 7mm) + 프로브 막대를 눕혀 끼우는 받침.

치수는 2026-12-18 실측값이다. 자리는 FIT_GAP(0.5mm)만큼 한쪽마다 크게 만든다.

사용: python build_box_stl.py <STL 출력 폴더> [회로 미리보기 HTML]
  두 번째 인자를 주면 그 HTML(docs/circuit_preview.html)에 STL과 부품 배치를 넣어 3D 그림도 함께 갱신한다.
"""
import base64
import json
import re
import sys

import trimesh
from trimesh.creation import box as cuboid
from trimesh.creation import cylinder

OUT = sys.argv[1] if len(sys.argv) > 1 else "."

# ── 상자 ──
OUTER_LENGTH, OUTER_WIDTH = 100.0, 60.0     # 윗면 인쇄물과 같은 크기
WALL, FLOOR = 2.0, 2.0
INNER_HEIGHT = 70.0
SHELF_Z = 30.0                               # 바닥 위 선반 아랫면 높이 (서랍 바닥 + 홀더 26mm + 뚜껑 여유)
SHELF_THICKNESS = 2.0
LEDGE = 2.5                                  # 선반을 받치는 턱 폭
CLEARANCE = 0.4                              # 선반·뚜껑 끼움 여유
LID_LIP_DEPTH = 3.0

# ── 실측 부품 크기 (mm, 2026-12-18 캘리퍼 측정: 가로·세로·높이) ──
# 자리(테두리·서랍·구멍)는 아래 FIT_GAP만큼 한쪽마다 크게 만든다. 실측값 자체는 고치지 말 것.
FIT_GAP = 0.5                                # 부품 자리 한쪽 여유 (FDM 0.2mm 레이어에서 손으로 끼워지는 정도)
HOLDER_SIZE = (92.0, 42.6, 22.2)             # 18650 2구 스위치 홀더
ESP32_BOARD = (48.2, 28.0)                   # 기판만
ESP32_LENGTH_WITH_USB = 49.2                 # USB 단자가 기판 끝에서 튀어나온 길이 포함
ESP32_HEIGHT = 13.0                          # 핀·부품 포함 최대 높이 (몸체 11.3)
ESP32_RAIL_HEIGHT = 6.0                      # 뒤집은 보드 윗면 부품(모듈·USB·버튼)이 선반에 안 닿는 높이
MPU_BOARD = (20.3, 15.7)                     # GY-521 기판
MPU_HEIGHT = 11.3                            # 헤더 핀 포함
MPU_HOLE_SPACING = 15.2                      # GY-521 고정 구멍 간격
MP1584_BOARD = (22.4, 17.0)
MP1584_HEIGHT = 3.8
DS18B20_MODULE = (21.2, 23.5)                # 기판 (SEN050007)
DS18B20_DEPTH_WITH_TERMINAL = 28.0           # 나사 단자가 기판 밖(큰 y)으로 튀어나온 것 포함
DS18B20_HEIGHT = 11.0                        # 단자·핀 포함 (기판 1.6)
PROBE_DIAMETER, PROBE_LENGTH = 6.0, 50.0     # DS18B20 프로브 금속 막대
JUMPER_HEIGHT = 22.0                         # 핀 위로 암 점퍼 하우징 14mm + 선 꺾임

# ── 배터리 서랍 ──
DRAWER_FLOOR = 1.5                           # 서랍 바닥판 두께
DRAWER_SIDE = 1.5                            # 서랍 옆·뒤 벽 두께
DRAWER_SIDE_HEIGHT = 6.0                     # 홀더가 옆으로 안 밀리게 하는 낮은 벽
DRAWER_GAP = FIT_GAP                         # 홀더와 서랍 벽 사이 여유
DRAWER_WIDTH = HOLDER_SIZE[1] + 2 * (DRAWER_GAP + DRAWER_SIDE)
DRAWER_FACE_HEIGHT = DRAWER_FLOOR + HOLDER_SIZE[2] + 1.0
SWITCH_WINDOW = (22.0, 15.0, 5.0)            # 앞판 스위치 창 폭·높이, 홀더 바닥에서 창 아래까지 높이
GUIDE_HEIGHT = 3.0                           # 몸통 바닥의 서랍 길잡이·멈춤턱 높이

# ── 옆벽 바깥 프로브 받침 (y=60 벽, 막대를 x 방향으로 눕혀 끼움) ──
PROBE_HOLE_DIAMETER = PROBE_DIAMETER + 1.0   # 막대째 통과할 수 있는 둥근 구멍
PROBE_GROOVE_RADIUS = PROBE_DIAMETER / 2 + 0.3
PROBE_CRADLE_WALL = 1.2
PROBE_CRADLE_LENGTH = 40.0                   # 막대보다 짧게: 양 끝이 나와 아이스팩·손이 닿는다
PROBE_LIP_ABOVE_CENTER = 1.6                 # 바깥 턱 끝 높이. 입구 폭 약 5.8mm라 6mm 막대가 살짝 눌러 끼워진다

# ── 선반 좌표계 원점(선반판 모서리)의 몸통 좌표 ──
SHELF_ORIGIN_X = WALL + CLEARANCE / 2
SHELF_ORIGIN_Y = WALL + CLEARANCE / 2
SHELF_TOP_Z = FLOOR + SHELF_Z + SHELF_THICKNESS

# 선반 위 부품 자리 (선반 좌표, 최소 모서리 x, y). ESP32는 USB 끝(x 최소)이 기준.
ESP32_AT = (0.3, 3.0)
ESP32_RAILS_Y = ((3.5, 6.5), (27.5, 30.5))   # 보드 긴 변(핀 줄 아래)만 받친다
MPU_AT = (10.0, 37.0)
MP1584_AT = (58.0, 2.0)
DS18B20_AT = (60.0, 26.0)                    # 핀은 작은 x, 나사 단자는 큰 y(프로브 구멍 쪽)
WIRE_NOTCH = (0.0, 36.0, 7.0, 12.0)          # 선반 뒤 모서리 배터리 선 홈 (x, y, 길이, 폭): ESP32와 MPU 테두리 사이


def at(mesh, x, y, z):
    """메시를 (x, y, z)가 최소 모서리가 되도록 옮긴다."""
    lower = mesh.bounds[0]
    mesh.apply_translation([x - lower[0], y - lower[1], z - lower[2]])
    return mesh


def block(length, width, height, x, y, z):
    return at(cuboid([length, width, height]), x, y, z)


def peg(diameter, height, center_x, center_y, z):
    mesh = cylinder(radius=diameter / 2, height=height, sections=32)
    mesh.apply_translation([center_x, center_y, z + height / 2])
    return mesh


def usb_center():
    """뒤집어 올린 ESP32의 USB 단자 중심 (몸통 좌표 y, z)."""
    center_y = SHELF_ORIGIN_Y + ESP32_AT[1] + ESP32_BOARD[1] / 2
    center_z = SHELF_TOP_Z + ESP32_RAIL_HEIGHT - 1.75
    return center_y, center_z


def esp32_board_x():
    """선반 좌표에서 ESP32 기판이 시작하는 x (USB 단자 돌출만큼 ESP32_AT보다 안쪽)."""
    return ESP32_AT[0] + ESP32_LENGTH_WITH_USB - ESP32_BOARD[0]


def probe_hole_center():
    """옆벽(y=60) 둥근 프로브 구멍 중심 (몸통 x, z). DS18B20 나사 단자 바로 옆, 선반 위."""
    return SHELF_ORIGIN_X + DS18B20_AT[0] + DS18B20_MODULE[0] / 2, SHELF_TOP_Z + 7


def probe_rest_center():
    """받침에 끼운 프로브 막대 중심 (몸통 x, y, z). 구멍에서 나온 선이 꺾여 막대가 -x 쪽으로 눕는다."""
    hole_x, hole_z = probe_hole_center()
    return hole_x - 6 - PROBE_LENGTH / 2, OUTER_WIDTH + PROBE_GROOVE_RADIUS + 0.1, hole_z


def x_axis_rod(radius, length, center):
    """x 방향으로 누운 원기둥."""
    mesh = cylinder(radius=radius, height=length, sections=48)
    mesh.apply_transform(trimesh.transformations.rotation_matrix(3.14159265 / 2, [0, 1, 0]))
    mesh.apply_translation(center)
    return mesh


def build_probe_cradle():
    """옆벽 바깥의 프로브 받침: 위가 열린 홈 + 그 아래 45° 경사 받침(서포트 없이 출력되게).
    벽 안쪽으로 0.5mm 묻어 몸통과 합쳐진다."""
    center_x, groove_y, center_z = probe_rest_center()
    outer_y = groove_y + PROBE_GROOVE_RADIUS + PROBE_CRADLE_WALL
    bottom_z = center_z - PROBE_GROOVE_RADIUS - PROBE_CRADLE_WALL
    top_z = center_z + PROBE_LIP_ABOVE_CENTER
    start_x = center_x - PROBE_CRADLE_LENGTH / 2
    inner_y = OUTER_WIDTH - 0.5
    solid = block(PROBE_CRADLE_LENGTH, outer_y - inner_y, top_z - bottom_z, start_x, inner_y, bottom_z)
    corners = [(x, y, z) for x in (start_x, start_x + PROBE_CRADLE_LENGTH)
               for y, z in ((inner_y, bottom_z), (outer_y, bottom_z), (inner_y, bottom_z - (outer_y - inner_y)))]
    wedge = trimesh.convex.convex_hull(corners)
    groove = x_axis_rod(PROBE_GROOVE_RADIUS, PROBE_CRADLE_LENGTH + 2, [center_x, groove_y, center_z])
    return trimesh.boolean.union([solid, wedge]).difference(groove)


def holder_origin():
    """닫힌 서랍 안 홀더의 최소 모서리 (x, y, z). 스위치가 서랍 앞판 창 쪽(x=100)을 향한다."""
    return (OUTER_LENGTH - WALL - DRAWER_GAP - HOLDER_SIZE[0], OUTER_WIDTH / 2 - HOLDER_SIZE[1] / 2,
            FLOOR + DRAWER_FLOOR)


def drawer_back_x():
    """닫힌 서랍 뒤벽의 바깥 x. 이보다 작은 x(뒤 빈칸)에 배터리 선 여유 고리를 둔다."""
    return holder_origin()[0] - DRAWER_GAP - DRAWER_SIDE


def drawer_opening():
    """x=100 끝벽의 서랍 입구 (y 시작, 폭, 높이). 바닥판 위(z=FLOOR)부터 뚫는다."""
    width = DRAWER_WIDTH + CLEARANCE
    return OUTER_WIDTH / 2 - width / 2, width, DRAWER_FACE_HEIGHT + CLEARANCE / 2


def build_body():
    """바닥·벽·선반 턱 + 서랍 길잡이·멈춤턱에 USB 구멍, 서랍 입구, 프로브 구멍을 뚫는다."""
    inner_length, inner_width = OUTER_LENGTH - 2 * WALL, OUTER_WIDTH - 2 * WALL
    shell = block(OUTER_LENGTH, OUTER_WIDTH, FLOOR + INNER_HEIGHT, 0, 0, 0)
    cavity = block(inner_length, inner_width, INNER_HEIGHT + 1, WALL, WALL, FLOOR)
    body = shell.difference(cavity)
    ledge_z = FLOOR + SHELF_Z - 3
    ledges = [block(inner_length, LEDGE, 3, WALL, WALL, ledge_z),
              block(inner_length, LEDGE, 3, WALL, OUTER_WIDTH - WALL - LEDGE, ledge_z)]
    opening_y, opening_width, opening_height = drawer_opening()
    back = drawer_back_x() - CLEARANCE / 2
    guide_start = max(back - 2, WALL - 0.5)        # 홀더가 길면 서랍 뒤가 끝벽에 거의 붙어 멈춤턱이 얇아진다
    guide_length = OUTER_LENGTH - WALL - guide_start
    guides = [block(guide_length, 1.5, GUIDE_HEIGHT, guide_start, opening_y - 1.5, FLOOR),
              block(guide_length, 1.5, GUIDE_HEIGHT, guide_start, opening_y + opening_width, FLOOR),
              block(back - guide_start, opening_width, GUIDE_HEIGHT, guide_start, opening_y, FLOOR)]  # 멈춤턱
    body = trimesh.boolean.union([body, *ledges, *guides, build_probe_cradle()])

    usb_y, usb_z = usb_center()
    probe_x, probe_z = probe_hole_center()
    probe_hole = cylinder(radius=PROBE_HOLE_DIAMETER / 2, height=WALL + 2, sections=48)
    probe_hole.apply_transform(trimesh.transformations.rotation_matrix(3.14159265 / 2, [1, 0, 0]))
    probe_hole.apply_translation([probe_x, OUTER_WIDTH - WALL / 2, probe_z])
    holes = [
        # ESP32 USB (Micro-USB·C타입 케이블 머리 약 12×8mm가 들어가게 14×13)
        block(WALL + 2, 14, 13, -1, usb_y - 7, usb_z - 6.5),
        # 배터리 서랍 입구 (x=100 끝벽, 바닥판은 남긴다)
        block(WALL + 2, opening_width, opening_height, OUTER_LENGTH - WALL - 1, opening_y, FLOOR),
        # DS18B20 프로브 구멍 (옆벽, 지름 6mm 막대째 통과하는 지름 7mm)
        probe_hole,
    ]
    for hole in holes:
        body = body.difference(hole)
    return body


def build_shelf():
    """선반판 + ESP32 레일 + MPU-6050 자리(테두리·고정 핀·헤더 땜 홈) + 뒤 모서리 배터리 선 홈."""
    length = OUTER_LENGTH - 2 * WALL - CLEARANCE
    width = OUTER_WIDTH - 2 * WALL - CLEARANCE
    top = SHELF_THICKNESS
    plate = block(length, width, top, 0, 0, 0)

    rail_length = ESP32_BOARD[0] - 5
    rails = [block(rail_length, y1 - y0, ESP32_RAIL_HEIGHT, esp32_board_x() + 2, y0, top) for y0, y1 in ESP32_RAILS_Y]

    mpu_x, mpu_y = MPU_AT
    mpu_length, mpu_width = MPU_BOARD
    gap, fence_wall, fence_height = FIT_GAP, 1.2, 1.5
    fence_outer = block(mpu_length + 2 * (gap + fence_wall), mpu_width + 2 * (gap + fence_wall), fence_height,
                        mpu_x - gap - fence_wall, mpu_y - gap - fence_wall, top)
    fence_inner = block(mpu_length + 2 * gap, mpu_width + 2 * gap, fence_height + 2, mpu_x - gap, mpu_y - gap, top - 1)
    fence = fence_outer.difference(fence_inner)
    # GY-521: 핀 줄은 ESP32 쪽(작은 y) 긴 변, 고정 구멍 2개는 반대쪽 모서리
    hole_y = mpu_y + mpu_width - 2.5
    pegs = [peg(2.6, 3.4, mpu_x + mpu_length / 2 + side * MPU_HOLE_SPACING / 2, hole_y, top) for side in (-1, 1)]

    shelf = trimesh.boolean.union([plate, *rails, fence, *pegs])
    cuts = [
        block(mpu_length, 4.5, top + 2, mpu_x, mpu_y - 0.5, -1),                       # 헤더 땜 자리 홈
        block(WIRE_NOTCH[2] + 1, WIRE_NOTCH[3], top + 2, WIRE_NOTCH[0] - 1, WIRE_NOTCH[1], -1),  # 배터리 선 홈
    ]
    for cut in cuts:
        shelf = shelf.difference(cut)
    return shelf


def build_drawer():
    """배터리 서랍: 바닥판 + 낮은 옆·뒤 벽 + 끝벽 구멍을 메우는 앞판(스위치 창 = 손잡이).
    닫힌 상태의 몸통 좌표로 만든다. 바닥판을 아래로 두고 받침 없이 출력된다."""
    _, holder_y, holder_z = holder_origin()
    back = drawer_back_x()
    face_x = OUTER_LENGTH - WALL
    left = OUTER_WIDTH / 2 - DRAWER_WIDTH / 2
    floor = block(face_x - back, DRAWER_WIDTH, DRAWER_FLOOR, back, left, FLOOR)
    wall_z = FLOOR + DRAWER_FLOOR
    walls = [block(face_x - back, DRAWER_SIDE, DRAWER_SIDE_HEIGHT, back, left, wall_z),
             block(face_x - back, DRAWER_SIDE, DRAWER_SIDE_HEIGHT, back, left + DRAWER_WIDTH - DRAWER_SIDE, wall_z),
             block(DRAWER_SIDE, DRAWER_WIDTH, DRAWER_SIDE_HEIGHT, back, left, wall_z)]
    face = block(WALL, DRAWER_WIDTH, DRAWER_FACE_HEIGHT, face_x, left, FLOOR)
    drawer = trimesh.boolean.union([floor, *walls, face])
    window_width, window_height, window_z = SWITCH_WINDOW
    window = block(WALL + 2, window_width, window_height, face_x - 1, OUTER_WIDTH / 2 - window_width / 2,
                   holder_z + window_z)
    return drawer.difference(window)


def build_lid():
    """윗면 인쇄물(오토바이 그림 + ArUco)을 붙이는 판 + 몸통 안쪽에 끼는 턱."""
    plate = block(OUTER_LENGTH, OUTER_WIDTH, 2, 0, 0, 0)
    lip_length = OUTER_LENGTH - 2 * WALL - CLEARANCE
    lip_width = OUTER_WIDTH - 2 * WALL - CLEARANCE
    lip_outer = block(lip_length, lip_width, LID_LIP_DEPTH, WALL + CLEARANCE / 2, WALL + CLEARANCE / 2, -LID_LIP_DEPTH)
    lip_inner = block(lip_length - 3, lip_width - 3, LID_LIP_DEPTH + 2,
                      WALL + CLEARANCE / 2 + 1.5, WALL + CLEARANCE / 2 + 1.5, -LID_LIP_DEPTH - 1)
    return trimesh.boolean.union([plate, lip_outer.difference(lip_inner)])


def component_envelopes():
    """조립 상태의 대표 부품 부피(몸통 좌표). 이름 → 메시."""
    ox, oy, top = SHELF_ORIGIN_X, SHELF_ORIGIN_Y, SHELF_TOP_Z
    holder_x, holder_y, holder_z = holder_origin()
    esp_x, esp_y = ox + esp32_board_x(), oy + ESP32_AT[1]
    pcb_z = top + ESP32_RAIL_HEIGHT
    usb_y, usb_z = usb_center()
    mpu_x, mpu_y = ox + MPU_AT[0], oy + MPU_AT[1]
    mpu = block(MPU_BOARD[0], MPU_BOARD[1], max(MPU_HEIGHT, 1.6 + JUMPER_HEIGHT), mpu_x, mpu_y, top + 0.1)
    for side in (-1, 1):   # 고정 구멍(지름 3mm)으로 선반의 핀이 지나간다
        mpu = mpu.difference(peg(3.0, 30, mpu_x + MPU_BOARD[0] / 2 + side * MPU_HOLE_SPACING / 2,
                                 mpu_y + MPU_BOARD[1] - 2.5, top - 1))
    return {
        "18650 홀더": block(*HOLDER_SIZE, holder_x, holder_y, holder_z),
        "ESP32 기판+점퍼": block(ESP32_BOARD[0], ESP32_BOARD[1], 1.6 + JUMPER_HEIGHT, esp_x, esp_y, pcb_z),
        "ESP32 아랫면 부품": block(ESP32_BOARD[0], 20, ESP32_RAIL_HEIGHT - 0.5, esp_x, esp_y + 4, top + 0.3),
        "ESP32 USB 단자": block(ESP32_LENGTH_WITH_USB - ESP32_BOARD[0], 8.5, 3.0, ox + ESP32_AT[0], usb_y - 4.25,
                               usb_z - 1.5),
        "USB 플러그": block(9, 8.5, 3.0, -2, usb_y - 4.25, usb_z - 1.5),
        "MPU-6050+점퍼": mpu,
        "MP1584+납땜 선": block(*MP1584_BOARD, MP1584_HEIGHT + 2.2, ox + MP1584_AT[0], oy + MP1584_AT[1], top + 0.1),
        "DS18B20 모듈+점퍼": block(DS18B20_MODULE[0], DS18B20_DEPTH_WITH_TERMINAL,
                                 max(DS18B20_HEIGHT, 1.6 + JUMPER_HEIGHT), ox + DS18B20_AT[0], oy + DS18B20_AT[1],
                                 top + 0.1),
        "온도 프로브 막대": x_axis_rod(PROBE_DIAMETER / 2, PROBE_LENGTH, probe_rest_center()),
    }


def check_fit(body, shelf, drawer, lid):
    """부품 부피끼리, 그리고 출력 부품끼리 겹치는지 검사한다. 겹치면 RuntimeError.
    서랍은 닫힌 위치(몸통 좌표)로 검사한다. O((부품 수 + 출력 부품 수) × 불리언 연산)."""
    placed_shelf = shelf.copy()
    placed_shelf.apply_translation([SHELF_ORIGIN_X, SHELF_ORIGIN_Y, FLOOR + SHELF_Z])
    placed_lid = lid.copy()
    placed_lid.apply_translation([0, 0, FLOOR + INNER_HEIGHT])
    printed = (("몸통", body), ("선반", placed_shelf), ("서랍", drawer), ("뚜껑", placed_lid))
    problems = []
    pairs = [(name, envelope, part_name, part)
             for name, envelope in component_envelopes().items() for part_name, part in printed]
    pairs += [(printed[i][0], printed[i][1], printed[j][0], printed[j][1])
              for i in range(len(printed)) for j in range(i + 1, len(printed))]
    for name, first, part_name, second in pairs:
        overlap = trimesh.boolean.intersection([first, second])
        if overlap.volume > 0.5:
            problems.append(f"{name} ↔ {part_name} {overlap.volume:.1f} mm3")
    if problems:
        raise RuntimeError("부품이 겹침: " + ", ".join(problems))
    print("부품 배치 검사 통과 (겹침 없음)")


def preview_layout():
    """회로 미리보기 HTML이 쓰는 부품 위치(몸통 좌표 x 길이, y 폭, z 높이, mm)."""
    ox, oy, top = SHELF_ORIGIN_X, SHELF_ORIGIN_Y, SHELF_TOP_Z
    holder_x, holder_y, holder_z = holder_origin()
    usb_y, usb_z = usb_center()
    return {
        "outer": [OUTER_LENGTH, OUTER_WIDTH, FLOOR + INNER_HEIGHT],
        "shelf_origin": [ox, oy, FLOOR + SHELF_Z],
        "shelf_top_z": top,
        "lid_z": FLOOR + INNER_HEIGHT,
        "holder": {"min": [holder_x, holder_y, holder_z], "size": list(HOLDER_SIZE)},
        "drawer_back_x": drawer_back_x(),
        "esp32": {"min": [ox + esp32_board_x(), oy + ESP32_AT[1], top + ESP32_RAIL_HEIGHT], "size": list(ESP32_BOARD)},
        "mpu": {"min": [ox + MPU_AT[0], oy + MPU_AT[1], top], "size": list(MPU_BOARD)},
        "mp1584": {"min": [ox + MP1584_AT[0], oy + MP1584_AT[1], top], "size": list(MP1584_BOARD)},
        "ds18b20": {"min": [ox + DS18B20_AT[0], oy + DS18B20_AT[1], top], "size": list(DS18B20_MODULE)},
        "usb": [0.0, usb_y, usb_z],
        "probe_hole": [probe_hole_center()[0], OUTER_WIDTH, probe_hole_center()[1]],
        "probe": {"center": list(probe_rest_center()), "length": PROBE_LENGTH, "diameter": PROBE_DIAMETER},
        "switch_window": [OUTER_LENGTH, OUTER_WIDTH / 2, holder_z + SWITCH_WINDOW[2] + SWITCH_WINDOW[1] / 2],
        "notch": [ox + WIRE_NOTCH[0] + WIRE_NOTCH[2] / 2, oy + WIRE_NOTCH[1] + WIRE_NOTCH[3] / 2],
    }


def embed_in_preview(html_path, parts):
    """미리보기 HTML의 `// BOX_DATA`, `// STL_DATA` 줄을 현재 배치와 STL(base64)로 바꾼다.
    HTML을 file://로 열어도 되도록 STL을 파일로 불러오지 않고 박아 넣는다."""
    with open(html_path, encoding="utf-8") as file:
        text = file.read()
    layout_line = "const BOX = " + json.dumps(preview_layout(), ensure_ascii=False) + "; // BOX_DATA"
    stl_data = {name: base64.b64encode(mesh.export(file_type="stl")).decode("ascii") for name, mesh in parts.items()}
    stl_line = "const STL_BASE64 = " + json.dumps(stl_data) + "; // STL_DATA"
    for marker, line in (("BOX_DATA", layout_line), ("STL_DATA", stl_line)):
        text, count = re.subn(rf"^const \w+ = .*// {marker}$", lambda _: line, text, flags=re.M)
        if count != 1:
            raise RuntimeError(f"{html_path}에서 '// {marker}' 줄을 찾지 못함")
    with open(html_path, "w", encoding="utf-8") as file:
        file.write(text)
    print("미리보기 갱신:", html_path)


def main():
    body, shelf, drawer, lid = build_body(), build_shelf(), build_drawer(), build_lid()
    check_fit(body, shelf, drawer, lid)
    parts = {"box_body.stl": body, "box_shelf.stl": shelf, "box_drawer.stl": drawer, "box_lid.stl": lid}
    for name, mesh in parts.items():
        if not mesh.is_watertight:
            raise RuntimeError(f"{name} 메시가 닫혀 있지 않음")
        mesh.export(f"{OUT}/{name}")
        print(name, [round(v, 1) for v in mesh.extents], f"{mesh.volume / 1000:.1f} cm3")
    if len(sys.argv) > 2:
        embed_in_preview(sys.argv[2], {"body": body, "shelf": shelf, "drawer": drawer, "lid": lid})


if __name__ == "__main__":
    main()
