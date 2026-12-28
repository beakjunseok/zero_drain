"""
가짜 카메라 사진으로 위치 인식을 검사한다. 맵 그림 위 72mm 높이에 상자 마커를 놓고, 핀홀 카메라로 본 모습을 만든다.
사용: python tools/check_camera_tracking.py <임시 폴더>   (Node.js 필요)
"""
import json
import math
import os
import subprocess
import sys

import cv2
import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
MAP = json.load(open(os.path.join(ROOT, "src/data/map.json"), encoding="utf-8"))
WIDTH, HEIGHT = 1280, 720
FOCAL = 0.78 * WIDTH          # 휴대폰 기본 카메라 정도의 화각(가로 약 65°)
PX = 3                        # 맵 그림 1mm당 화소


def project_matrix(camera, target, roll):
    """맵 좌표(mm, z 위)를 화면으로 보내는 3×4 행렬."""
    forward = np.subtract(target, camera) / np.linalg.norm(np.subtract(target, camera))
    down = np.array([math.sin(roll), math.cos(roll), 0.0])
    down -= forward * down.dot(forward)
    down /= np.linalg.norm(down)
    right = np.cross(down, forward)
    rotation = np.stack([right, down, forward])
    if np.linalg.det(rotation) < 0:      # y가 남쪽인 왼손 좌표계
        rotation[0] = -rotation[0]
    if rotation[0][0] < 0:
        rotation[0] = -rotation[0]
    intrinsic = np.array([[FOCAL, 0, WIDTH / 2], [0, FOCAL, HEIGHT / 2], [0, 0, 1]])
    return intrinsic @ np.hstack([rotation, -rotation @ np.reshape(camera, (3, 1))])


def plane(matrix, z):
    return np.stack([matrix[:, 0], matrix[:, 1], matrix[:, 2] * z + matrix[:, 3]], axis=1)


def box_top():
    """상자 윗면 60×100mm. 앞이 위쪽, 마커는 뒤쪽 끝에서 4mm."""
    top = np.full((100 * PX, 60 * PX, 3), 255, np.uint8)
    cv2.rectangle(top, (24 * PX, 6 * PX), (36 * PX, 36 * PX), (12, 65, 194), -1)
    marker = cv2.aruco.generateImageMarker(cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_4X4_50), 0, 40 * PX)
    top[56 * PX:96 * PX, 10 * PX:50 * PX] = cv2.cvtColor(marker, cv2.COLOR_GRAY2BGR)
    return top


def shoot(surface, x, y, heading, camera, target, noise):
    matrix = project_matrix(camera, target, math.radians(3))
    size = (WIDTH, HEIGHT)
    picture = cv2.warpPerspective(surface, plane(matrix, 0) @ np.diag([1 / PX, 1 / PX, 1]), size, flags=cv2.INTER_AREA, borderValue=(150, 160, 165))
    angle = math.radians(heading)
    f, r = (math.cos(angle), math.sin(angle)), (-math.sin(angle), math.cos(angle))
    place = np.array([[r[0], -f[0], x + f[0] * 50 - r[0] * 30], [r[1], -f[1], y + f[1] * 50 - r[1] * 30], [0, 0, 1]])
    warp = plane(matrix, 72) @ place @ np.diag([1 / PX, 1 / PX, 1])
    top = box_top()
    layer = cv2.warpPerspective(top, warp, size, flags=cv2.INTER_AREA)
    mask = cv2.warpPerspective(np.full(top.shape[:2], 255, np.uint8), warp, size)
    picture[mask > 128] = layer[mask > 128]
    picture = cv2.GaussianBlur(picture, (3, 3), 0).astype(np.float32) * 0.8
    return np.clip(picture + np.random.default_rng(1).normal(0, noise, picture.shape), 0, 255).astype(np.uint8)


def main(folder):
    surface = cv2.imdecode(np.fromfile(os.path.join(ROOT, "src/assets/map_surface.webp"), np.uint8), 1)
    surface = cv2.resize(surface, (840 * PX, 600 * PX), interpolation=cv2.INTER_CUBIC)
    cameras = {"위에서 1.2m": ((420, 300, 1200), (420, 300, 0)), "비스듬히 1.2m": ((420, 480, 1200), (420, 320, 0))}
    cases = []
    for name, (camera, target) in cameras.items():
        for x, y, heading in ((80, 350, -80), (182, 367, 10), (372, 269, -53), (575, 385, 0), (560, 500, 0), (700, 130, 170), (115, 90, 90)):
            path = os.path.join(folder, f"camera_{len(cases)}.rgba")
            picture = shoot(surface, x, y, heading, camera, target, 6)
            cv2.imencode(".png", picture)[1].tofile(path.replace(".rgba", ".png"))
            cv2.cvtColor(picture, cv2.COLOR_BGR2RGBA).tofile(path)
            cases.append({"name": name, "path": path, "x": x, "y": y, "heading": heading})
    listing = os.path.join(folder, "cases.json")
    json.dump({"width": WIDTH, "height": HEIGHT, "cases": cases}, open(listing, "w", encoding="utf-8"))
    sys.exit(subprocess.run(["node", os.path.join(ROOT, "tools/check_camera_tracking.mjs"), listing]).returncode)


if __name__ == "__main__":
    main(sys.argv[1])
