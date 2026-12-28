"""
Zero Drain 미니어처 맵 생성기 (v4).
설계 데이터 하나에서 map.json, 인쇄용 PDF, 3D 미리보기용 인쇄 배치(print_layout.json)를 만든다.
- 도로망: 자유 좌표 노드 9개와 직선 도로 10개(사선 허용). 모든 출발·도착 쌍의 최단거리 경로가 하나뿐이어야 한다.
- 지형 모듈: 언덕 통과(H1·H2), 고지대(아파트), 고지대 진입 경사로(RW).
- 모든 간선은 높이 단면 profile([시작 노드에서 수평 거리, 윗면 높이] 목록)을 가진다.
- 지도 전체를 맵 좌표(mm)로 한 번 그리고, 타일·고지대 페이지마다 그 부분만 잘라 인쇄한다.
설계 근거: docs/map_v4_design.md
"""
import json
import math
import os
import sys

import cv2
from reportlab.lib.colors import HexColor, white, black
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

OUTPUT_DIRECTORY = sys.argv[1] if len(sys.argv) > 1 else "out"

# ---------- 설계 상수 (mm) ----------
TILE_WIDTH, TILE_HEIGHT = 280.0, 200.0
GRID_COLUMNS, GRID_ROWS = 3, 3
MAP_WIDTH, MAP_HEIGHT = TILE_WIDTH * GRID_COLUMNS, TILE_HEIGHT * GRID_ROWS
ROAD_WIDTH = 80.0                  # 상자 폭 60(프로브 받침 포함 68) + 양옆 여유
PLANK_WIDTH = 90.0                 # 경사판·꼭대기판 폭 = 도로 + 양옆 보도
SIDEWALK = (PLANK_WIDTH - ROAD_WIDTH) / 2
EDGE_LINE = 3.0
WOODROCK_THICKNESS = 5.0
SURFACE_BOARD_THICKNESS = 2.0      # 경사면 표면판(하드보드지·2mm 폼보드). 5mm 우드락보다 낮은 끝 턱이 작다
REAL_METERS_PER_MM = 1.0
PAGE_OFFSET_X = (297.0 - TILE_WIDTH) / 2
PAGE_OFFSET_Y = (210.0 - TILE_HEIGHT) / 2
CORNER_MARKER_SIZE = 40.0
BOX_MARKER_SIZE = 40.0
BOX_TOP_WIDTH, BOX_TOP_LENGTH = 60.0, 100.0
BOX_HEIGHT = 72.0
BOX_WIDTH_WITH_PROBE_REST = 68.0
BOX_TURN_RADIUS = math.hypot(BOX_WIDTH_WITH_PROBE_REST / 2, BOX_TOP_LENGTH / 2)   # 60.5
JUNCTION_CLEARANCE = 62.0          # 교차로 중심에서 이 거리 안에는 3mm 넘는 물체(경사·건물)를 두지 않는다
MINIMUM_HILL_TOP = 20.0
MAX_BUILDING_HEIGHT = 60.0         # 상자(72)보다 낮아야 상자 윗면 마커를 가리지 않는다

C_GROUND = HexColor("#E9EDE3")
C_BLOCK = HexColor("#DCE3D3")
C_SIDEWALK = HexColor("#C9CDD2")
C_ASPHALT = HexColor("#4B5057")
C_CENTER = HexColor("#F2C230")
C_CUT = HexColor("#9AA0A6")
C_HILL = HexColor("#D9534F")
C_RAMP = HexColor("#E07B00")
C_PLATEAU = HexColor("#E8D3AE")
C_PLATEAU_EDGE = HexColor("#8A5A2B")
C_TREE = HexColor("#8DBF7A")
C_HOUSE = HexColor("#F1E3C8")
C_ROOF = HexColor("#C98B5E")
C_NOTE = HexColor("#6B7280")
PLACE_COLORS = {"start": HexColor("#2E6BD6"), "destination": HexColor("#C2410C"), "station": HexColor("#1F8A70")}

# 노드: 맵 좌표(mm). 공원→상가와 공원→도서관은 길이가 정확히 290으로 같다(언덕 유무만 다른 비교).
PLACES = {
    "SHOP": {"name": "치킨집", "x": 80.0, "y": 350.0, "kind": "start"},
    "PARK": {"name": "공원", "x": 285.0, "y": 385.0},
    "STATION_B": {"name": "교환소 B", "x": 115.0, "y": 90.0, "kind": "station", "station": "B"},
    "SCHOOL": {"name": "학교", "x": 330.0, "y": 80.0, "kind": "destination"},
    "MALL": {"name": "상가", "x": 459.0, "y": 153.0, "kind": "destination"},
    "LIBRARY": {"name": "도서관", "x": 575.0, "y": 385.0, "kind": "destination"},
    "STATION_A": {"name": "교환소 A", "x": 420.0, "y": 500.0, "kind": "station", "station": "A"},
    "STATION_C": {"name": "교환소 C", "x": 700.0, "y": 130.0, "kind": "station", "station": "C"},
    "APARTMENT": {"name": "아파트", "x": 700.0, "y": 500.0, "kind": "destination"},
}
ROADS = [
    ("SHOP", "STATION_B"), ("STATION_B", "SCHOOL"), ("SCHOOL", "MALL"), ("SHOP", "PARK"), ("PARK", "MALL"),
    ("PARK", "LIBRARY"), ("PARK", "STATION_A"), ("STATION_A", "APARTMENT"), ("MALL", "STATION_C"), ("LIBRARY", "STATION_C"),
]
MINIMUM_ROUTE_GAP = 40.0           # 최단경로와 두 번째 경로의 최소 거리 차. 이보다 작으면 '길이 하나'라고 보기 어렵다

# 언덕 통과. 과장 없이 실제 도로 수준인 7°(12.3%). 높이 7 = 우드락 5 + 표면판 2. start_offset_mm을 주면 from 쪽 교차로에서 그만큼 띄운다(좁은 각도로 갈라지는 도로를 피함). 없으면 가운데.
THROUGH_HILLS = [
    {"id": "H1", "from": "SHOP", "to": "STATION_B", "angle_deg": 7.0, "height_mm": 7.0},
    {"id": "H2", "from": "PARK", "to": "MALL", "angle_deg": 7.0, "height_mm": 7.0, "start_offset_mm": 90.0},
]
# 고지대·RW는 v3과 같은 치수(이미 만든 모듈을 다시 쓸 수 있음). 동쪽 끝 780: 모서리 마커 4를 평지에 둔다.
PLATEAU = {"id": "PLATEAU", "node": "APARTMENT", "x_mm": 605.0, "y_mm": 450.0, "width_mm": 175.0, "depth_mm": 150.0,
           "height_mm": 15.0}
PLATEAU_RAMPS = [
    {"id": "RW", "from": "STATION_A", "to": "APARTMENT", "angle_deg": 7.0},
]

KOREAN_FONT = "KoreanFont"


def register_korean_font():
    """OS별 한글 TrueType 글꼴을 찾아 등록한다 (Windows: 맑은 고딕, Linux: WenQuanYi)."""
    candidates = [("C:/Windows/Fonts/malgun.ttf", None), ("/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc", 0),
                  ("/System/Library/Fonts/AppleSDGothicNeo.ttc", 0)]
    for path, index in candidates:
        if os.path.exists(path):
            font = TTFont(KOREAN_FONT, path) if index is None else TTFont(KOREAN_FONT, path, subfontIndex=index)
            pdfmetrics.registerFont(font)
            return
    raise FileNotFoundError("한글 TrueType 글꼴을 찾지 못함: register_korean_font()의 경로 목록에 추가할 것")


register_korean_font()


# ---------- 그래프 ----------
def tile_id(row, col):
    return f"R{row}C{col}"


def node_position(identifier):
    return PLACES[identifier]["x"], PLACES[identifier]["y"]


def all_links():
    return ROADS


def link_frame(start_id, end_id):
    """간선 시작점·단위 방향·수평 길이. O(1)"""
    (x0, y0), (x1, y1) = node_position(start_id), node_position(end_id)
    length = math.dist((x0, y0), (x1, y1))
    return (x0, y0), ((x1 - x0) / length, (y1 - y0) / length), length


def neighbor_directions(identifier):
    """노드에서 나가는 도로 방향(라디안)."""
    result = []
    for start, end in all_links():
        if identifier in (start, end):
            other = end if identifier == start else start
            _, (ux, uy), _ = link_frame(identifier, other)
            result.append(math.atan2(uy, ux))
    return result


# ---------- 다각형 (겹침 검사와 그리기 공용) ----------
def strip_polygon(start_id, end_id, begin, end, width):
    """도로 방향으로 begin~end, 폭 width인 띠의 네 꼭짓점."""
    (x0, y0), (ux, uy), _ = link_frame(start_id, end_id)
    half = width / 2
    return [(x0 + ux * s - uy * o, y0 + uy * s + ux * o) for s, o in ((begin, -half), (end, -half), (end, half), (begin, half))]


def rectangle_polygon(x, y, w, h):
    return [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]


def circle_polygon(x, y, radius, count=32):
    outer = radius / math.cos(math.pi / count)
    return [(x + outer * math.cos(2 * math.pi * k / count), y + outer * math.sin(2 * math.pi * k / count)) for k in range(count)]


def polygons_overlap(a, b):
    """볼록 다각형 겹침(분리축 정리). O((n+m)²)"""
    for polygon in (a, b):
        for (x0, y0), (x1, y1) in zip(polygon, polygon[1:] + polygon[:1]):
            nx, ny = y1 - y0, x0 - x1
            pa = [nx * x + ny * y for x, y in a]
            pb = [nx * x + ny * y for x, y in b]
            if max(pa) <= min(pb) + 1e-6 or max(pb) <= min(pa) + 1e-6:
                return False
    return True


# ---------- 높이 단면 ----------
def profile_height(profile, distance):
    """단면 위 수평 거리에서 윗면 높이(선형 보간). O(점 수)"""
    for (s0, z0), (s1, z1) in zip(profile, profile[1:]):
        if distance <= s1:
            return z0 if s1 == s0 else z0 + (z1 - z0) * (distance - s0) / (s1 - s0)
    return profile[-1][1]


def measure_profile(profile):
    """단면의 경사면 길이, 시작→끝 오르막 합, 내리막 합. 꺾은선이라 정확히 계산된다. O(점 수)"""
    surface = climb = descent = 0.0
    for (s0, z0), (s1, z1) in zip(profile, profile[1:]):
        surface += math.hypot(s1 - s0, z1 - z0)
        climb += max(z1 - z0, 0.0)
        descent += max(z0 - z1, 0.0)
    return surface, climb, descent


def reverse_profile(profile):
    length = profile[-1][0]
    return [[round(length - s, 2), z] for s, z in reversed(profile)]


def rail_dimensions(height, angle_rad):
    """표면판 아래 삼각 레일: 높은 끝에서 표면판 윗면이 height가 되도록 판 두께만큼 낮춘다.
    bevel은 표면판 낮은 끝 아랫면을 비스듬히 갈아야 하는 길이."""
    rail_height = height - SURFACE_BOARD_THICKNESS / math.cos(angle_rad)
    return {"rail_height_mm": round(rail_height, 1), "rail_base_mm": round(rail_height / math.tan(angle_rad), 1),
            "low_end_bevel_mm": round(SURFACE_BOARD_THICKNESS / math.tan(angle_rad), 1)}


def through_hill_geometry(hill):
    """언덕 통과 모듈의 치수와 단면. 교차로 여유를 양쪽에 두고 남는 길이에 경사 2개 + 꼭대기. O(1)"""
    _, _, link_length = link_frame(hill["from"], hill["to"])
    angle = math.radians(hill["angle_deg"])
    height = hill["height_mm"]
    run = height / math.tan(angle)
    start = hill.get("start_offset_mm", JUNCTION_CLEARANCE)
    top = link_length - start - JUNCTION_CLEARANCE - 2 * run
    if top < MINIMUM_HILL_TOP:
        raise ValueError(f"{hill['id']}: 간선이 짧아 언덕이 들어가지 않음 (꼭대기 {top:.1f}mm)")
    ramp_length = height / math.sin(angle)
    return {
        **hill, "kind": "through_hill", "link_length_mm": round(link_length, 2),
        "start_offset_mm": start, "ramp_run_mm": round(run, 2), "ramp_length_mm": round(ramp_length, 1),
        "top_length_mm": round(top, 2), "top_block_sheets": height / WOODROCK_THICKNESS,
        "box_fits_on_ramp": ramp_length >= BOX_TOP_LENGTH, **rail_dimensions(height, angle),
        "profile": [[0, 0], [start, 0], [round(start + run, 2), height], [round(start + run + top, 2), height],
                    [round(start + 2 * run + top, 2), 0], [round(link_length, 2), 0]],
    }


def plateau_contains(x, y):
    return (PLATEAU["x_mm"] <= x <= PLATEAU["x_mm"] + PLATEAU["width_mm"]
            and PLATEAU["y_mm"] <= y <= PLATEAU["y_mm"] + PLATEAU["depth_mm"])


def distance_to_plateau_edge(start_id, end_id):
    """평지 노드에서 간선을 따라 고지대 가장자리까지 수평 거리. 간선은 가로 또는 세로뿐. O(1)"""
    (x0, y0), (ux, uy), _ = link_frame(start_id, end_id)
    left, top = PLATEAU["x_mm"], PLATEAU["y_mm"]
    right, bottom = left + PLATEAU["width_mm"], top + PLATEAU["depth_mm"]
    if plateau_contains(x0, y0):
        raise ValueError(f"{start_id}: 경사로 낮은 쪽 노드가 고지대 위에 있음")
    if min(abs(ux), abs(uy)) > 1e-9:
        raise ValueError(f"{start_id}-{end_id}: 고지대 진입로는 가로나 세로 도로여야 함")
    if ux > 0:
        return left - x0
    if ux < 0:
        return x0 - right
    return top - y0 if uy > 0 else y0 - bottom


def plateau_ramp_geometry(ramp):
    """고지대 진입 경사로: 높은 끝을 고지대 가장자리에 맞추고 낮은 끝 위치를 거꾸로 계산한다. O(1)"""
    _, _, link_length = link_frame(ramp["from"], ramp["to"])
    if not plateau_contains(*node_position(ramp["to"])):
        raise ValueError(f"{ramp['id']}: to 노드가 고지대 위에 있지 않음")
    angle = math.radians(ramp["angle_deg"])
    height = PLATEAU["height_mm"]
    run = height / math.tan(angle)
    edge = distance_to_plateau_edge(ramp["from"], ramp["to"])
    low_end = edge - run
    landing = link_length - edge
    if low_end < JUNCTION_CLEARANCE:
        raise ValueError(f"{ramp['id']}: 경사 낮은 끝이 교차로에 너무 가까움 ({low_end:.1f} < {JUNCTION_CLEARANCE})")
    if landing < BOX_TOP_LENGTH / 2:
        raise ValueError(f"{ramp['id']}: 고지대 노드까지 평평한 길이 {landing:.1f} < 상자 반 길이")
    ramp_length = height / math.sin(angle)
    return {
        **ramp, "kind": "plateau_ramp", "link_length_mm": round(link_length, 2),
        "height_mm": height, "low_end_offset_mm": round(low_end, 2), "high_end_offset_mm": round(edge, 2),
        "ramp_run_mm": round(run, 2), "ramp_length_mm": round(ramp_length, 1), "landing_mm": round(landing, 2),
        "box_fits_on_ramp": ramp_length >= BOX_TOP_LENGTH, **rail_dimensions(height, angle),
        "profile": [[0, 0], [round(low_end, 2), 0], [round(edge, 2), height], [link_length, height]],
    }


def node_height(identifier):
    return PLATEAU["height_mm"] if identifier == PLATEAU["node"] else 0.0


def build_modules():
    modules = {hill["id"]: through_hill_geometry(hill) for hill in THROUGH_HILLS}
    modules.update({ramp["id"]: plateau_ramp_geometry(ramp) for ramp in PLATEAU_RAMPS})
    return modules


def build_edges(modules):
    """간선마다 단면을 붙이고 길이·오르막·내리막을 단면에서 계산한다. 양 끝 높이가 노드 높이와 다르면 오류. O(간선)"""
    module_by_link = {frozenset((m["from"], m["to"])): m for m in modules.values()}
    edges = []
    for start, end in all_links():
        _, _, length = link_frame(start, end)
        length = round(length, 2)
        module = module_by_link.get(frozenset((start, end)))
        if module is None:
            profile = [[0, 0], [length, 0]]
        else:
            profile = module["profile"] if module["from"] == start else reverse_profile(module["profile"])
        if abs(profile[0][1] - node_height(start)) > 1e-6 or abs(profile[-1][1] - node_height(end)) > 1e-6:
            raise ValueError(f"{start}-{end}: 단면 양 끝 높이가 노드 높이와 다름 (도로가 끊김)")
        surface, climb, descent = measure_profile(profile)
        edges.append({
            "from": start, "to": end,
            "kind": module["kind"] if module else "flat", "module": module["id"] if module else None,
            "angle_deg": module["angle_deg"] if module else 0.0,
            "horizontal_length_mm": length, "surface_length_mm": round(surface, 1),
            "climb_mm_from_to": round(climb, 1), "descent_mm_from_to": round(descent, 1),
            "elevation_change_mm": round(profile[-1][1] - profile[0][1], 1), "profile": profile,
        })
    return edges


MARGIN = 8.0
CORNER_MARKERS = {
    1: (MARGIN, MARGIN),
    2: (MAP_WIDTH - MARGIN - CORNER_MARKER_SIZE, MARGIN),
    3: (MARGIN, MAP_HEIGHT - MARGIN - CORNER_MARKER_SIZE),
    4: (MAP_WIDTH - MARGIN - CORNER_MARKER_SIZE, MAP_HEIGHT - MARGIN - CORNER_MARKER_SIZE),
}


def build_map_data():
    modules = build_modules()
    edges = build_edges(modules)
    for identifier in PLACES:
        if identifier != PLATEAU["node"] and plateau_contains(*node_position(identifier)):
            raise ValueError(f"{identifier}: 고지대 위에 다른 노드가 있음")
    nodes = []
    for identifier, place in PLACES.items():
        x, y = node_position(identifier)
        nodes.append({"id": identifier, "x_mm": x, "y_mm": y, "z_mm": node_height(identifier), "name": place["name"],
                      "kind": place.get("kind"), "station": place.get("station")})
    markers = [{"id": marker_id, "dictionary": "DICT_4X4_50", "size_mm": CORNER_MARKER_SIZE, "z_mm": 0.0,
                "center_mm": [x + CORNER_MARKER_SIZE / 2, y + CORNER_MARKER_SIZE / 2]}
               for marker_id, (x, y) in CORNER_MARKERS.items()]
    return {
        "version": 4,
        "units": "mm, x는 동쪽, y는 남쪽(아래)으로 증가, z는 위",
        "scale": {"real_meters_per_map_mm": REAL_METERS_PER_MM},
        "map_size_mm": [MAP_WIDTH, MAP_HEIGHT],
        "tile_size_mm": [TILE_WIDTH, TILE_HEIGHT],
        "grid": [GRID_COLUMNS, GRID_ROWS],
        "road_width_mm": ROAD_WIDTH,
        "plank_width_mm": PLANK_WIDTH,
        "woodrock_thickness_mm": WOODROCK_THICKNESS,
        "surface_board_thickness_mm": SURFACE_BOARD_THICKNESS,
        "junction_clearance_mm": JUNCTION_CLEARANCE,
        "nodes": nodes,
        "edges": edges,
        "modules": modules,
        "plateau": PLATEAU,
        "default_route": {"start": "SHOP", "destination": "MALL"},
        "corner_markers": markers,
        "box": {"marker": {"id": 0, "dictionary": "DICT_4X4_50", "size_mm": BOX_MARKER_SIZE},
                "top_size_mm": [BOX_TOP_WIDTH, BOX_TOP_LENGTH], "height_mm": BOX_HEIGHT,
                "turn_radius_mm": round(BOX_TURN_RADIUS, 1)},
        "notes": "각도·높이는 설계값. 조립 후 우드락 두께·경사 각도를 실측해 THROUGH_HILLS·PLATEAU를 고치고 다시 생성할 것. "
                 "profile은 [from 노드에서 수평 거리, 윗면 높이] 목록.",
    }


# ---------- 경로 검증 ----------
def all_simple_routes(edges, start, goal):
    """start→goal 단순 경로 전부를 수평 거리순으로. 노드 9개라 전수 탐색. O(경로 수 × 길이)"""
    neighbors = {}
    for edge in edges:
        neighbors.setdefault(edge["from"], []).append((edge["to"], edge["horizontal_length_mm"]))
        neighbors.setdefault(edge["to"], []).append((edge["from"], edge["horizontal_length_mm"]))
    found = []

    def walk(path, length):
        if path[-1] == goal:
            found.append((length, path))
            return
        for nxt, step in neighbors[path[-1]]:
            if nxt not in path:
                walk(path + [nxt], length + step)

    walk([start], 0.0)
    return sorted(found)


def validate_unique_shortest_routes(edges):
    """모든 쌍에서 최단경로가 두 번째 경로보다 MINIMUM_ROUTE_GAP 이상 짧은지 검사하고 가장 작은 차이를 돌려준다."""
    smallest = math.inf
    for start in PLACES:
        for goal in PLACES:
            if start == goal:
                continue
            routes = all_simple_routes(edges, start, goal)
            if not routes:
                raise ValueError(f"{start}→{goal}: 길이 없음")
            gap = routes[1][0] - routes[0][0] if len(routes) > 1 else math.inf
            if gap < MINIMUM_ROUTE_GAP:
                raise ValueError(f"{start}→{goal}: 최단경로가 하나로 정해지지 않음 (차이 {gap:.0f}mm)")
            smallest = min(smallest, gap)
    return smallest


# ---------- 그리기 도구: 맵 좌표(mm, y 아래로) ----------
class MapPainter:
    """reportlab 캔버스를 맵 좌표로 감싼다. origin은 페이지 위 맵 원점의 위치(mm)."""

    def __init__(self, pdf, origin_x, origin_y):
        self.pdf, self.ox, self.oy = pdf, origin_x, origin_y

    def p(self, x, y):
        return (self.ox + x) * mm, (210.0 - (self.oy + y)) * mm

    def rect(self, x, y, w, h, fill=None, stroke=None, width=0.3, dash=None):
        self.pdf.saveState()
        if fill is not None:
            self.pdf.setFillColor(fill)
        if stroke is not None:
            self.pdf.setStrokeColor(stroke)
            self.pdf.setLineWidth(width * mm)
        if dash:
            self.pdf.setDash([d * mm for d in dash])
        px, py = self.p(x, y + h)
        self.pdf.rect(px, py, w * mm, h * mm, fill=fill is not None, stroke=stroke is not None)
        self.pdf.restoreState()

    def round_rect(self, x, y, w, h, radius, fill):
        self.pdf.saveState()
        self.pdf.setFillColor(fill)
        px, py = self.p(x, y + h)
        self.pdf.roundRect(px, py, w * mm, h * mm, radius * mm, fill=1, stroke=0)
        self.pdf.restoreState()

    def line(self, points, color, width, cap=0, join=1, dash=None):
        self.pdf.saveState()
        self.pdf.setStrokeColor(color)
        self.pdf.setLineWidth(width * mm)
        self.pdf.setLineCap(cap)
        self.pdf.setLineJoin(join)
        if dash:
            self.pdf.setDash([d * mm for d in dash])
        path = self.pdf.beginPath()
        path.moveTo(*self.p(*points[0]))
        for point in points[1:]:
            path.lineTo(*self.p(*point))
        self.pdf.drawPath(path, stroke=1, fill=0)
        self.pdf.restoreState()

    def polygon(self, points, fill, stroke=None, width=0.3):
        self.pdf.saveState()
        self.pdf.setFillColor(fill)
        if stroke is not None:
            self.pdf.setStrokeColor(stroke)
            self.pdf.setLineWidth(width * mm)
        path = self.pdf.beginPath()
        path.moveTo(*self.p(*points[0]))
        for point in points[1:]:
            path.lineTo(*self.p(*point))
        path.close()
        self.pdf.drawPath(path, stroke=stroke is not None, fill=1)
        self.pdf.restoreState()

    def circle(self, x, y, radius, fill, stroke=None, width=0.5):
        self.pdf.saveState()
        self.pdf.setFillColor(fill)
        if stroke is not None:
            self.pdf.setStrokeColor(stroke)
            self.pdf.setLineWidth(width * mm)
        px, py = self.p(x, y)
        self.pdf.circle(px, py, radius * mm, fill=1, stroke=stroke is not None)
        self.pdf.restoreState()

    def text(self, x, y, string, size=3.5, color=black, anchor="left"):
        self.pdf.saveState()
        self.pdf.setFillColor(color)
        self.pdf.setFont(KOREAN_FONT, size * mm)
        px, py = self.p(x, y)
        {"center": self.pdf.drawCentredString, "right": self.pdf.drawRightString}.get(anchor, self.pdf.drawString)(px, py, string)
        self.pdf.restoreState()

    def text_along(self, x, y, angle, string, size, color):
        """맵 좌표 각도(라디안)를 따라 가운데 맞춤으로 쓴다. 글자가 뒤집히면 180° 돌린다."""
        if math.cos(angle) < -1e-6:
            angle += math.pi
        self.pdf.saveState()
        self.pdf.setFillColor(color)
        self.pdf.setFont(KOREAN_FONT, size * mm)
        self.pdf.translate(*self.p(x, y))
        self.pdf.rotate(-math.degrees(angle))
        self.pdf.drawCentredString(0, -size * mm * 0.35, string)
        self.pdf.restoreState()

    def clip(self, x, y, w, h):
        path = self.pdf.beginPath()
        px, py = self.p(x, y + h)
        path.rect(px, py, w * mm, h * mm)
        self.pdf.clipPath(path, stroke=0, fill=0)


def draw_aruco(painter, marker_id, x, y, size):
    """ArUco 마커를 벡터 칸으로 그린다(흰 여백 포함). O(36)"""
    dictionary = cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_4X4_50)
    bits = cv2.aruco.generateImageMarker(dictionary, marker_id, 6, borderBits=1)
    quiet = size * 0.12
    painter.rect(x - quiet, y - quiet, size + 2 * quiet, size + 2 * quiet, fill=white)
    cell = size / 6.0
    for row in range(6):
        for col in range(6):
            if bits[row, col] < 128:
                painter.rect(x + col * cell, y + row * cell, cell + 0.05, cell + 0.05, fill=black)


# ---------- 맵 표면(인쇄 그림) ----------
# 시설 그림 자리(x, y, 폭, 높이). 평평한 인쇄 그림이라 회전 여유 규칙과 무관하다.
LANDMARK_BOXES = {"SHOP": (20, 430, 84, 48), "STATION_B": (175, 205, 84, 48), "SCHOOL": (255, 143, 84, 48),
                  "MALL": (485, 215, 84, 48), "LIBRARY": (655, 330, 84, 48), "STATION_C": (742, 182, 84, 48),
                  "STATION_A": (378, 549, 84, 48)}
APARTMENT_BUILDING = (612, 553, 40, 40)   # 고지대 위 실제 건물 자리(높이 MAX_BUILDING_HEIGHT 이하)


def road_polygons():
    """도로+보도 띠와 교차로 원. O(간선 + 노드)"""
    polygons = [strip_polygon(a, b, 0, link_frame(a, b)[2], PLANK_WIDTH) for a, b in all_links()]
    return polygons + [circle_polygon(*node_position(n), PLANK_WIDTH / 2) for n in PLACES]


def module_range(module):
    if module["kind"] == "through_hill":
        return module["start_offset_mm"], module["profile"][-2][0]
    return module["low_end_offset_mm"], module["high_end_offset_mm"]


def module_polygon(module):
    return strip_polygon(module["from"], module["to"], *module_range(module), PLANK_WIDTH)


def plateau_polygon():
    return rectangle_polygon(PLATEAU["x_mm"], PLATEAU["y_mm"], PLATEAU["width_mm"], PLATEAU["depth_mm"])


def marker_polygons():
    quiet = CORNER_MARKER_SIZE * 0.12
    return [rectangle_polygon(x - quiet, y - quiet, CORNER_MARKER_SIZE + 2 * quiet, CORNER_MARKER_SIZE + 2 * quiet)
            for x, y in CORNER_MARKERS.values()]


def validate_layout(modules):
    """상자 통행과 인쇄 배치 검사: 회전 원, 맵 경계, 모듈끼리·다른 도로·마커·시설 겹침. O(모듈 × 도로)"""
    problems = []
    markers = marker_polygons()
    solids = [(m["id"], module_polygon(m), {m["from"], m["to"]}) for m in modules.values()]
    solids.append(("고지대", plateau_polygon(), {PLATEAU["node"]}))
    for identifier in PLACES:
        x, y = node_position(identifier)
        if min(x, y, MAP_WIDTH - x, MAP_HEIGHT - y) < BOX_TURN_RADIUS:
            problems.append(f"{identifier}: 상자가 돌 때 맵 밖으로 나감")
        turn = circle_polygon(x, y, BOX_TURN_RADIUS)
        for name, polygon, _ in solids:
            if not (name == "고지대" and identifier == PLATEAU["node"]) and polygons_overlap(turn, polygon):
                problems.append(f"{identifier}: 회전 원 안에 {name}")
    for name, polygon, own in solids:
        for start, end in all_links():
            if name == "고지대" and PLATEAU["node"] in (start, end) or {start, end} == own:
                continue
            if polygons_overlap(polygon, strip_polygon(start, end, 0, link_frame(start, end)[2], PLANK_WIDTH)):
                problems.append(f"{name}이 {start}-{end} 도로를 덮음")
    for index, (name, polygon, _) in enumerate(solids):
        for other_name, other, _ in solids[index + 1:]:
            if polygons_overlap(polygon, other):
                problems.append(f"{name}과 {other_name}이 겹침")
    links = all_links()
    for index, (a, b) in enumerate(links):
        for c, d in links[index + 1:]:
            if not {a, b} & {c, d} and polygons_overlap(strip_polygon(a, b, 0, link_frame(a, b)[2], PLANK_WIDTH),
                                                       strip_polygon(c, d, 0, link_frame(c, d)[2], PLANK_WIDTH)):
                problems.append(f"만나지 않아야 할 도로가 겹침: {a}-{b}, {c}-{d}")
    obstacles = road_polygons() + [polygon for _, polygon, _ in solids]
    for marker in markers:
        if any(polygons_overlap(marker, o) for o in obstacles):
            problems.append("모서리 마커가 덮임")
    for name, box in LANDMARK_BOXES.items():
        if any(polygons_overlap(rectangle_polygon(*box), o) for o in obstacles + markers):
            problems.append(f"시설 그림 {name}이 도로·모듈·마커와 겹침")
    building = rectangle_polygon(*APARTMENT_BUILDING)
    if not all(plateau_contains(x, y) for x, y in building):
        problems.append("아파트 건물이 고지대 밖으로 나감")
    if polygons_overlap(building, circle_polygon(*node_position(PLATEAU["node"]), JUNCTION_CLEARANCE)):
        problems.append("아파트 건물이 회전 원 안에 있음")
    if any(polygons_overlap(building, road) for road in road_polygons()):
        problems.append("아파트 건물이 도로를 덮음")
    if problems:
        raise ValueError("배치 오류:\n" + "\n".join(problems))


def scenery_positions():
    """도로·시설을 피해 집과 나무를 놓을 자리를 격자로 훑어 고른다. 난수가 없어 항상 같은 그림. O(격자 × 장애물)"""
    occupied = road_polygons() + marker_polygons() + [plateau_polygon()]
    occupied += [rectangle_polygon(x - 4, y - 4, w + 8, h + 8) for x, y, w, h in LANDMARK_BOXES.values()]
    result, index = [], 0
    for y in range(12, int(MAP_HEIGHT) - 40, 42):
        for x in range(12, int(MAP_WIDTH) - 34, 46):
            box = rectangle_polygon(x - 4, y - 11, 34, 35)
            if not any(polygons_overlap(box, o) for o in occupied):
                result.append(("house" if index % 3 == 0 else "tree", x, y))
                index += 1
    return result


def draw_scenery(painter):
    for kind, x, y in scenery_positions():
        if kind == "house":
            painter.rect(x, y, 26, 20, fill=C_HOUSE)
            painter.polygon([(x - 2, y), (x + 13, y - 9), (x + 28, y)], C_ROOF)
        else:
            painter.circle(x + 13, y + 8, 8, C_TREE)


def draw_plateau_ground(painter):
    painter.rect(PLATEAU["x_mm"], PLATEAU["y_mm"], PLATEAU["width_mm"], PLATEAU["depth_mm"], fill=C_PLATEAU)


def crosswalk_offsets():
    count = int((ROAD_WIDTH - 2 * EDGE_LINE - 6) // 9.3) + 1
    first = -(count - 1) * 9.3 / 2
    return [first + k * 9.3 for k in range(count)]


def crosswalk_distance(identifier, direction):
    """이웃 도로와 좁은 각도로 갈라지면 도로가 완전히 나뉜 뒤에 횡단보도를 둔다."""
    angles = [abs(math.remainder(other - direction, 2 * math.pi)) for other in neighbor_directions(identifier)]
    angles = [a for a in angles if a > 1e-6]
    half = ROAD_WIDTH / 2
    return half + 2 if not angles else max(half + 2, half / math.tan(min(min(angles), math.pi / 2) / 2) + 2)


def draw_roads(painter):
    """보도 → 흰 차선 → 아스팔트 → 중앙선 → 횡단보도 순서로 그려 교차로가 자연스럽게 합쳐지게 한다."""
    links = all_links()
    layers = [(C_SIDEWALK, ROAD_WIDTH + 2 * SIDEWALK), (white, ROAD_WIDTH), (C_ASPHALT, ROAD_WIDTH - 2 * EDGE_LINE)]
    for color, width in layers:
        for start, end in links:
            painter.line([node_position(start), node_position(end)], color, width, cap=0)
        for identifier in PLACES:
            painter.circle(*node_position(identifier), width / 2, color)
    for start, end in links:
        (x0, y0), (ux, uy), length = link_frame(start, end)
        near = crosswalk_distance(start, math.atan2(uy, ux))
        far = length - crosswalk_distance(end, math.atan2(-uy, -ux))
        if far - near > 40:
            painter.line([(x0 + ux * s, y0 + uy * s) for s in (near + 13, far - 13)], C_CENTER, 1.6, dash=(10, 8))
        stripes = ((near, near + 9), (far - 9, far)) if far - near > 40 else (((near + far - 9) / 2, (near + far + 9) / 2),)
        for begin, finish in stripes:
            for offset in crosswalk_offsets():
                painter.polygon([(x0 + ux * s - uy * o, y0 + uy * s + ux * o) for s, o in
                                 ((begin, offset - 2.5), (finish, offset - 2.5), (finish, offset + 2.5), (begin, offset + 2.5))], white)


def draw_landmark_icon(painter, kind, bx, by):
    color = PLACE_COLORS[kind]
    if kind == "start":
        painter.polygon([(bx + 5, by + 15), (bx + 21, by + 6), (bx + 37, by + 15)], HexColor("#FFD27A"))
        painter.rect(bx + 9, by + 15, 24, 24, fill=white)
        painter.rect(bx + 17, by + 27, 8, 12, fill=color)
    elif kind == "destination":
        painter.rect(bx + 7, by + 10, 30, 30, fill=white)
        for col in range(3):
            painter.rect(bx + 10 + col * 9, by + 14, 6, 10, fill=color)
        painter.rect(bx + 16, by + 28, 12, 12, fill=color)
    else:
        painter.line([(bx + 26, by + 7), (bx + 15, by + 25), (bx + 25, by + 25), (bx + 17, by + 42)], white, 2.6, cap=1)


def draw_landmarks(painter):
    """출발·도착·교환소: 도로 위 큰 원 + 블록의 시설 그림. 아파트는 고지대 위 건물 자리."""
    for identifier, place in PLACES.items():
        kind = place.get("kind")
        if not kind:
            x, y = node_position(identifier)   # 노드가 타일 이음매 옆이라 글자가 잘리지 않게 동쪽으로 옮긴다
            painter.text(x + 45, y + 3, place["name"], size=9, color=white, anchor="center")
            continue
        color = PLACE_COLORS[kind]
        cx, cy = node_position(identifier)
        circle_text = {"start": "출발", "destination": place["name"]}.get(kind, place.get("station", ""))
        painter.circle(cx, cy, 21, color, stroke=white, width=1.6)
        painter.text(cx, cy + 3.0, circle_text, size={"station": 11, "start": 8.5}.get(kind, 7.5), color=white, anchor="center")
        if identifier in LANDMARK_BOXES:
            bx, by, bw, bh = LANDMARK_BOXES[identifier]
            painter.round_rect(bx, by, bw, bh, 4, color)
            draw_landmark_icon(painter, kind, bx, by)
            title = {"start": "출발", "destination": "도착"}.get(kind, f"교환소 {place.get('station', '')}")
            subtitle = place["name"] if kind != "station" else "배터리 교환"
            painter.text(bx + 61, by + 22, title, size=6 if kind != "station" else 5.2, color=white, anchor="center")
            painter.text(bx + 61, by + 35, subtitle, size=4.4, color=white, anchor="center")
    bx, by, bw, bh = APARTMENT_BUILDING
    color = PLACE_COLORS["destination"]
    painter.rect(bx, by, bw, bh, fill=color)
    for floor in range(3):
        for col in range(3):
            painter.rect(bx + 5 + col * 11, by + 4 + floor * 8, 7, 5, fill=white)
    painter.text(bx + bw / 2, by + 36, "아파트", size=3.4, color=white, anchor="center")


def draw_map_surface(painter):
    """바닥·고지대 윗면·경사판에 공통으로 쓰는 지도 그림(지형 모듈 표시 없음)."""
    painter.rect(0, 0, MAP_WIDTH, MAP_HEIGHT, fill=C_GROUND)
    draw_scenery(painter)
    draw_plateau_ground(painter)
    draw_roads(painter)
    draw_landmarks(painter)
    for marker_id, (x, y) in CORNER_MARKERS.items():
        draw_aruco(painter, marker_id, x, y, CORNER_MARKER_SIZE)


def draw_rails_on_floor(painter, module, color, a, ux, uy, high_offset, length_sign):
    """레일 자리(보도 아래 양옆)를 바닥에 실선으로 표시한다. length_sign은 높은 끝에서 레일이 뻗는 방향."""
    base = module["rail_base_mm"]
    for side in (-1, 1):
        offset = side * (PLANK_WIDTH / 2 - WOODROCK_THICKNESS / 2)
        hx, hy = a[0] + ux * high_offset, a[1] + uy * high_offset
        lx, ly = hx - ux * base * length_sign, hy - uy * base * length_sign
        painter.line([(hx - uy * offset, hy + ux * offset), (lx - uy * offset, ly + ux * offset)], color, 1.2)


def draw_module_footprints(painter, modules):
    """타일 위에 지형 모듈을 올릴 자리를 점선으로, 높은 끝·낮은 끝 높이를 글자로 표시한다."""
    plateau = PLATEAU
    painter.rect(plateau["x_mm"], plateau["y_mm"], plateau["width_mm"], plateau["depth_mm"],
                 stroke=C_PLATEAU_EDGE, width=0.6, dash=(4, 2))
    for k in range(1, 12):
        x = plateau["x_mm"] + k * plateau["width_mm"] / 12
        painter.line([(x, plateau["y_mm"] + 2), (x, plateau["y_mm"] + 6)], C_PLATEAU_EDGE, 0.3)
    painter.text(plateau["x_mm"] + 60, plateau["y_mm"] + 142, f"고지대 자리 (윗면 z={plateau['height_mm']:.0f}mm)",
                 size=3.0, color=C_PLATEAU_EDGE)
    for module in modules.values():
        color = C_HILL if module["kind"] == "through_hill" else C_RAMP
        polygon = module_polygon(module)
        painter.line(polygon + polygon[:1], color, 0.5, dash=(3, 2))
        (x0, y0), (ux, uy), _ = link_frame(module["from"], module["to"])
        height = f"z={module['height_mm']:.0f}"
        if module["kind"] == "through_hill":
            start, run, top = module["start_offset_mm"], module["ramp_run_mm"], module["top_length_mm"]
            draw_rails_on_floor(painter, module, color, (x0, y0), ux, uy, start + run, 1)
            draw_rails_on_floor(painter, module, color, (x0, y0), ux, uy, start + run + top, -1)
            caption = f"{module['id']} 언덕 {module['angle_deg']:.0f}° · 꼭대기 {height}"
        else:
            draw_rails_on_floor(painter, module, color, (x0, y0), ux, uy, module["high_end_offset_mm"], 1)
            caption = f"{module['id']} 고지대 진입 {module['angle_deg']:.0f}° (왼쪽 z=0 → 오른쪽 {height})"
        begin, end = module_range(module)
        middle, side = (begin + end) / 2, -(PLANK_WIDTH / 2 + 5)
        painter.text_along(x0 + ux * middle - uy * side, y0 + uy * middle + ux * side, math.atan2(uy, ux), caption, 3.0, color)


def draw_full_map(painter, modules):
    draw_map_surface(painter)
    draw_module_footprints(painter, modules)


# ---------- 인쇄 페이지 ----------
class PrintLayout:
    """페이지 번호를 세고, 3D 미리보기가 잘라 쓸 영역(페이지 기준 mm, PAGE_OFFSET 기준)을 기록한다."""

    def __init__(self, pdf):
        self.pdf, self.page, self.regions = pdf, 0, {}

    def record(self, key, x, y, w, h):
        self.regions[key] = {"page": self.page, "x_mm": x, "y_mm": y, "width_mm": w, "height_mm": h}

    def finish_page(self):
        self.pdf.showPage()
        self.page += 1


def draw_tile_page(layout, row, col, modules):
    """맵 전체를 그리되 이 타일 영역만 잘라 A4 한 장에 실제 크기로 인쇄한다."""
    pdf = layout.pdf
    tile_x, tile_y = col * TILE_WIDTH, row * TILE_HEIGHT
    painter = MapPainter(pdf, PAGE_OFFSET_X - tile_x, PAGE_OFFSET_Y - tile_y)
    pdf.saveState()
    painter.clip(tile_x, tile_y, TILE_WIDTH, TILE_HEIGHT)
    draw_full_map(painter, modules)
    pdf.restoreState()
    local = MapPainter(pdf, PAGE_OFFSET_X, PAGE_OFFSET_Y)
    local.rect(0, 0, TILE_WIDTH, TILE_HEIGHT, stroke=C_CUT, width=0.2)
    label = f"타일 {tile_id(row, col)} · ↑북쪽"
    if (row, col) == (GRID_ROWS - 1, GRID_COLUMNS - 1):
        local.text(4, TILE_HEIGHT - 3, label, size=3, color=C_NOTE)
    else:
        local.text(TILE_WIDTH - 4, TILE_HEIGHT - 3, label, size=3, color=C_NOTE, anchor="right")
    layout.record(tile_id(row, col), 0.1, 0.1, TILE_WIDTH - 0.2, TILE_HEIGHT - 0.2)
    layout.finish_page()


def draw_plank(painter, x, y, length, label, note=None, note_color=C_HILL):
    """경사판·꼭대기판 인쇄물. 도로는 판의 긴 방향으로 이어진다."""
    w, h = length, PLANK_WIDTH
    painter.rect(x, y, w, h, fill=C_SIDEWALK)
    inset = SIDEWALK
    painter.rect(x, y + inset, w, ROAD_WIDTH, fill=white)
    painter.rect(x, y + inset + EDGE_LINE, w, ROAD_WIDTH - 2 * EDGE_LINE, fill=C_ASPHALT)
    painter.line([(x, y + h / 2), (x + w, y + h / 2)], C_CENTER, 1.6, dash=(10, 8))
    painter.rect(x, y, w, h, stroke=C_CUT, width=0.25)
    painter.text(x, y - 2.5, label, size=3.2)
    if note:
        painter.text(x, y + h + 4.5, note, size=2.8, color=note_color)


def draw_rail_template(painter, x, y, base, height, high_on_right, label, color):
    """삼각 레일 재단 도안(실제 크기). 우드락에 붙여 자른 뒤 세로로 세운다. 직각인 세로변이 높은 끝."""
    bottom = y + height
    if high_on_right:
        points = [(x, bottom), (x + base, bottom), (x + base, y)]
    else:
        points = [(x, bottom), (x + base, bottom), (x, y)]
    painter.polygon(points, HexColor("#FBE3C8"), stroke=color, width=0.4)
    painter.text(x, y - 2, label, size=2.8, color=color)


def module_notes_common():
    return [
        "표면판: 하드보드지 또는 2mm 폼보드에 도안을 붙여 자른다. 5mm 우드락을 쓰면 낮은 끝 턱이 커지니 비스듬히 깎을 것.",
        "레일: 5mm 우드락에 도안을 붙여 자르고, 세로로 세워 판 양옆(보도 아래)에 바깥면을 판 가장자리에 맞춰 붙인다.",
        "조립 후 휴대폰 기울기 앱으로 실제 각도, 자로 높이를 재서 build_map.py에 적고 다시 생성한다.",
    ]


def draw_through_hill_page(layout, module):
    pdf = layout.pdf
    painter = MapPainter(pdf, PAGE_OFFSET_X, PAGE_OFFSET_Y)
    ramp, top, height = module["ramp_length_mm"], module["top_length_mm"], module["height_mm"]
    name = f"{module['id']} 언덕 통과 {module['angle_deg']:.0f}° ({PLACES[module['from']]['name']} ↔ {PLACES[module['to']]['name']})"
    painter.text(0, 5, f"{name} · 실제 크기 · 꼭대기 윗면 z={height:.0f}mm", size=4.4)
    bevel = module["low_end_bevel_mm"]
    draw_plank(painter, 0, 16, ramp, f"경사판 1 · {ramp:.1f}×{PLANK_WIDTH:.0f}", note=f"◀ 왼쪽 끝 바닥 · 아랫면 {bevel:.0f}mm 비스듬히")
    draw_plank(painter, ramp + 14, 16, ramp, f"경사판 2 · {ramp:.1f}×{PLANK_WIDTH:.0f}", note=f"오른쪽 끝 바닥 ▶ · {bevel:.0f}mm 비스듬히")
    draw_plank(painter, 2 * ramp + 28, 16, top, f"꼭대기 윗면 · {top:.1f}×{PLANK_WIDTH:.0f}")
    layout.record(f"{module['id']}_ramp", 0.2, 16.2, ramp - 0.4, PLANK_WIDTH - 0.4)
    layout.record(f"{module['id']}_top", 2 * ramp + 28.2, 16.2, top - 0.4, PLANK_WIDTH - 0.4)
    base, rail_height = module["rail_base_mm"], module["rail_height_mm"]
    for index in range(4):
        draw_rail_template(painter, index * (base + 10), 126, base, rail_height, index < 2,
                           f"레일 {index + 1} · {base:.0f}×{rail_height:.1f}", C_HILL)
    sheets = module["top_block_sheets"]
    core = (height - SURFACE_BOARD_THICKNESS) / WOODROCK_THICKNESS
    sheet_text = f"{sheets:.0f}장" if abs(sheets - round(sheets)) < 1e-6 else f"{core:.0f}장 + 표면판({SURFACE_BOARD_THICKNESS:.0f}mm) 1장" if abs(core - round(core)) < 1e-6 else f"{sheets:.1f}장 분량(두께가 맞지 않음: 실측 후 조정)"
    notes = [
        f"꼭대기 블록: 우드락 {top:.1f}×{PLANK_WIDTH:.0f}mm를 {sheet_text} 쌓아 높이 {height:.0f}mm, 윗면에 '꼭대기 윗면' 도안.",
        f"경사판 위쪽 끝은 꼭대기 블록 윗모서리에, 레일(1·2는 오르막, 3·4는 내리막)의 직각 세로변은 블록 옆면에 맞댄다.",
        *module_notes_common(),
        "타일을 다 붙인 뒤 빨간 점선 자리에 올린다(바닥의 빨간 실선 = 레일 자리). 운반 때는 모듈째 떼어 낸다.",
    ]
    for index, line in enumerate(notes):
        painter.text(0, 152 + index * 7.2, f"· {line}", size=3.1)
    layout.finish_page()


def draw_plateau_ramps_page(layout, ramps):
    pdf = layout.pdf
    painter = MapPainter(pdf, PAGE_OFFSET_X, PAGE_OFFSET_Y)
    painter.text(0, 5, f"고지대 진입 경사로 · 실제 크기 · 높은 끝 z={PLATEAU['height_mm']:.0f}mm (고지대 윗면과 같은 높이)", size=4.4)
    x = 0.0
    for ramp in ramps:
        length = ramp["ramp_length_mm"]
        fits = "상자가 경사면에 온전히 올라감" if ramp["box_fits_on_ramp"] else "경사면 < 상자 길이 100: 기울기 측정 시연에 쓰지 않음"
        draw_plank(painter, x, 16, length, f"{ramp['id']} 표면판 {ramp['angle_deg']:.0f}° · {length:.1f}×{PLANK_WIDTH:.0f}",
                   note=f"◀ 낮은 끝(z=0) · 아랫면 {ramp['low_end_bevel_mm']:.0f}mm 비스듬히   높은 끝 ▶", note_color=C_RAMP)
        painter.text(x, 16 + PLANK_WIDTH + 10, fits, size=2.8, color=C_NOTE)
        layout.record(f"{ramp['id']}_ramp", x + 0.2, 16.2, length - 0.4, PLANK_WIDTH - 0.4)
        base, rail_height = ramp["rail_base_mm"], ramp["rail_height_mm"]
        for index in range(2):
            draw_rail_template(painter, x + index * 0, 130 + index * (rail_height + 9), base, rail_height, True,
                               f"{ramp['id']} 레일 {index + 1} · {base:.0f}×{rail_height:.1f}", C_RAMP)
        x += max(length, base) + 20
    notes = [
        "높은 끝을 고지대 옆면에 맞대고, 표면판 윗면이 고지대 윗면과 턱 없이 이어지게 한다. 레일 직각 세로변도 고지대 옆면에 붙인다.",
        "RW = 교환소 A → 아파트(7°). 바닥의 주황 점선·실선 자리에 맞춘다. v3의 RW와 치수가 같다.",
        *module_notes_common(),
    ]
    for index, line in enumerate(notes):
        painter.text(0, 177 + index * 6.0, f"· {line}", size=3.0)
    layout.finish_page()


def draw_plateau_page(layout):
    """고지대 윗면 도안: 맵 표면 그림에서 고지대 영역만 실제 크기로 잘라 인쇄한다."""
    pdf = layout.pdf
    left, top = 8.0, 14.0
    px, py, width, depth = PLATEAU["x_mm"], PLATEAU["y_mm"], PLATEAU["width_mm"], PLATEAU["depth_mm"]
    painter = MapPainter(pdf, PAGE_OFFSET_X + left - px, PAGE_OFFSET_Y + top - py)
    pdf.saveState()
    painter.clip(px, py, width, depth)
    draw_map_surface(painter)
    pdf.restoreState()
    local = MapPainter(pdf, PAGE_OFFSET_X, PAGE_OFFSET_Y)
    local.rect(left, top, width, depth, stroke=C_CUT, width=0.25)
    local.text(0, 6, f"고지대 윗면 · 실제 크기 {width:.0f}×{depth:.0f}mm · 높이 {PLATEAU['height_mm']:.0f}mm", size=4.4)
    layout.record("PLATEAU_top", left + 0.2, top + 0.2, width - 0.4, depth - 0.4)
    sheets = PLATEAU["height_mm"] / WOODROCK_THICKNESS
    bx, by, bw, bh = APARTMENT_BUILDING
    notes = [
        f"우드락 {width:.0f}×{depth:.0f}mm {sheets:.0f}장을 본드로 쌓고",
        "  윗면에 이 도안을 붙인다.",
        "타일 R2C2의 갈색 점선 자리에 올린다",
        f"  (x {px:.0f}~{px + width:.0f}, y {py:.0f}~{py + depth:.0f}).",
        "왼쪽 변(서쪽)에 RW 경사로가 붙는다.",
        "도로가 없는 가장자리는 낭떠러지: 상자가 지나가지 않는다.",
        f"아파트 건물: 우드락 상자 {bw:.0f}×{bh:.0f}mm,",
        f"  높이 {MAX_BUILDING_HEIGHT:.0f}mm 이하(상자 72mm보다 낮게).",
        "  도안의 주황 사각형 자리에 붙인다.",
        "동쪽 끝을 맵 끝까지 늘리지 말 것:",
        "  모서리 마커 4가 평지(z=0)에 있어야 위치 변환이 맞다.",
        "쌓은 뒤 실제 높이를 재서 PLATEAU height_mm에 적는다.",
    ]
    for index, line in enumerate(notes):
        local.text(left + width + 8, top + 6 + index * 7.6, line, size=3.1)
    layout.finish_page()


def draw_motorcycle(painter, x, y, width, length):
    """위에서 본 오토바이 단순 도형."""
    cx = x + width / 2
    painter.rect(cx - 4, y + 2, 8, 9, fill=HexColor("#222222"))
    painter.rect(cx - 4, y + length - 11, 8, 9, fill=HexColor("#222222"))
    painter.rect(cx - 6, y + 10, 12, length - 21, fill=HexColor("#C2410C"))
    painter.line([(cx - 14, y + 14), (cx + 14, y + 14)], HexColor("#222222"), 2.2, cap=1)
    painter.rect(cx - 5, y + length * 0.45, 10, length * 0.25, fill=HexColor("#111111"))


def draw_box_page(layout):
    painter = MapPainter(layout.pdf, PAGE_OFFSET_X, PAGE_OFFSET_Y)
    painter.text(0, 6, "상자 윗면 (실제 크기) · 회색 선대로 잘라 상자 윗면에 붙이기", size=4.5)
    for index in range(3):
        x, y = 10 + index * 85, 20
        painter.rect(x, y, BOX_TOP_WIDTH, BOX_TOP_LENGTH, fill=white, stroke=C_CUT, width=0.25)
        draw_motorcycle(painter, x + 5, y + 3, BOX_TOP_WIDTH - 10, 38)
        draw_aruco(painter, 0, x + (BOX_TOP_WIDTH - BOX_MARKER_SIZE) / 2, y + BOX_TOP_LENGTH - BOX_MARKER_SIZE - 4, BOX_MARKER_SIZE)
        painter.text(x + BOX_TOP_WIDTH / 2, y + BOX_TOP_LENGTH + 6, "▲ 앞" if index == 0 else "예비", size=3.2, anchor="center")
    layout.record("box_top", 10.2, 20.2, BOX_TOP_WIDTH - 0.4, BOX_TOP_LENGTH - 0.4)
    notes = [f"마커 ID 0, {BOX_MARKER_SIZE:.0f}mm (DICT_4X4_50). 인쇄 후 한 변이 정확히 {BOX_MARKER_SIZE:.0f}mm인지 자로 확인.",
             "오토바이 사진을 쓰려면 위쪽 그림 자리에만 붙이고, 마커와 흰 여백은 가리지 말 것.",
             "무광 종이에 인쇄 (광택지는 조명 반사로 마커 인식 실패). 손은 상자 옆면 아래쪽을 잡아 마커를 가리지 않게."]
    for index, line in enumerate(notes):
        painter.text(10, 145 + index * 9, f"· {line}", size=3.5)
    layout.finish_page()


def draw_guide_page(layout, map_data):
    pdf, modules = layout.pdf, map_data["modules"]
    painter = MapPainter(pdf, PAGE_OFFSET_X, PAGE_OFFSET_Y)
    painter.text(0, 8, "Zero Drain 미니어처 맵 v4 · 조립 안내", size=7)
    scale = 0.21
    pdf.saveState()
    pdf.translate(PAGE_OFFSET_X * mm, (210 - PAGE_OFFSET_Y - 16 - MAP_HEIGHT * scale) * mm)
    pdf.scale(scale, scale)
    full = MapPainter(pdf, 0, 0)
    full.p = lambda x, y: (x * mm, (MAP_HEIGHT - y) * mm)
    draw_full_map(full, modules)
    for row in range(GRID_ROWS):
        for col in range(GRID_COLUMNS):
            full.rect(col * TILE_WIDTH, row * TILE_HEIGHT, TILE_WIDTH, TILE_HEIGHT, stroke=HexColor("#555555"), width=1.2)
            full.text(col * TILE_WIDTH + 60, row * TILE_HEIGHT + 22, tile_id(row, col), size=14, color=HexColor("#333333"))
    pdf.restoreState()
    right = MAP_WIDTH * scale + 8
    lines = [
        "인쇄: 가로 방향, 배율 '실제 크기(100%)'. 페이지 맞춤 금지.",
        f"타일 9장: 회색 선대로 잘라 {TILE_WIDTH:.0f}×{TILE_HEIGHT:.0f}mm 우드락에 붙이기.",
        "배치: 왼쪽 그림처럼 3×3 (타일 번호 R행C열). 뒷면 벨크로·자석.",
        f"도로 폭 {ROAD_WIDTH:.0f}mm, 교차로 중심 반지름 {JUNCTION_CLEARANCE:.0f}mm 안에는 경사·건물 금지.",
        "",
        f"고지대(아파트): {PLATEAU['width_mm']:.0f}×{PLATEAU['depth_mm']:.0f}, 높이 {PLATEAU['height_mm']:.0f}mm (우드락 쌓기)",
    ]
    for module in modules.values():
        a, b = PLACES[module["from"]]["name"], PLACES[module["to"]]["name"]
        if module["kind"] == "through_hill":
            lines.append(f"  {module['id']} 언덕 통과 {module['angle_deg']:.0f}°/{module['height_mm']:.0f}mm {a}↔{b}: "
                         f"경사판 {module['ramp_length_mm']:.0f}×2, 꼭대기 {module['top_length_mm']:.0f}")
        else:
            lines.append(f"  {module['id']} 고지대 진입 {module['angle_deg']:.0f}° {a}→{b}: "
                         f"표면판 {module['ramp_length_mm']:.0f}, 레일 {module['rail_base_mm']:.0f}×{module['rail_height_mm']:.0f}")
    lines += ["",
              "빨강 점선 = 언덕 통과(올라갔다 내려옴), 주황 점선 = 고지대 진입로,",
              "갈색 점선 = 고지대 자리. 모든 교차로는 같은 높이에서 연결(입체 교차 없음).",
              "파랑 = 출발(치킨집), 주황 = 도착(아파트·상가·학교·도서관),",
              "초록 = 배터리 교환소 A·B·C. 네 모서리 = 카메라 기준 마커 ID 1~4.",
              f"축척: 맵 1mm = 실제 {REAL_METERS_PER_MM:.0f}m. 높이도 같은 축척(과장 없음).",
              "  모든 언덕은 7°(12.3%)로 실제 도로 수준이다."]
    for index, line in enumerate(lines):
        painter.text(right, 22 + index * 7.0, line, size=2.95)
    layout.finish_page()


def build_pdf(map_data, path):
    """인쇄물 15쪽: 안내 1, 타일 9, 언덕 통과 2, 고지대 진입로 1, 고지대 윗면 1, 상자 윗면 1."""
    modules = map_data["modules"]
    pdf = canvas.Canvas(path, pagesize=landscape(A4))
    pdf.setTitle("Zero Drain 미니어처 맵 v4 인쇄물")
    layout = PrintLayout(pdf)
    draw_guide_page(layout, map_data)
    for row in range(GRID_ROWS):
        for col in range(GRID_COLUMNS):
            draw_tile_page(layout, row, col, modules)
    for module in modules.values():
        if module["kind"] == "through_hill":
            draw_through_hill_page(layout, module)
    draw_plateau_ramps_page(layout, [m for m in modules.values() if m["kind"] == "plateau_ramp"])
    draw_plateau_page(layout)
    draw_box_page(layout)
    pdf.save()
    return layout.regions


def main():
    os.makedirs(OUTPUT_DIRECTORY, exist_ok=True)
    map_data = build_map_data()
    validate_layout(map_data["modules"])
    route_gap = validate_unique_shortest_routes(map_data["edges"])
    regions = build_pdf(map_data, os.path.join(OUTPUT_DIRECTORY, "quadcore_map_print.pdf"))
    with open(os.path.join(OUTPUT_DIRECTORY, "map.json"), "w", encoding="utf-8") as handle:
        json.dump(map_data, handle, ensure_ascii=False, indent=2)
    with open(os.path.join(OUTPUT_DIRECTORY, "print_layout.json"), "w", encoding="utf-8") as handle:
        json.dump(regions, handle, ensure_ascii=False, indent=2)
    for module in map_data["modules"].values():
        print(f"{module['id']} {module['kind']} {module['angle_deg']:.0f}° 경사면 {module['ramp_length_mm']} "
              f"레일 {module['rail_base_mm']}×{module['rail_height_mm']} 상자 온전히={module['box_fits_on_ramp']}")
    print(f"\n모든 쌍의 최단경로가 하나뿐임 (두 번째 경로와 최소 {route_gap:.0f}mm 차이)")
    for goal in PLACES:
        if goal != "SHOP":
            length, path = all_simple_routes(map_data["edges"], "SHOP", goal)[0]
            print(f"  치킨집 → {PLACES[goal]['name']}: {length:.0f}mm  {' → '.join(PLACES[n]['name'] for n in path)}")



if __name__ == "__main__":
    main()
