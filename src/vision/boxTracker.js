/** 카메라 영상 한 장에서 상자가 맵의 어디에 있는지 찾는다. 원리: 네 모서리 마커로 "사진 → 맵 좌표" 변환을 구한다. */
import mapData from '../data/map.json' with {type: 'json'};
import {AR} from './aruco.js';

// OpenCV DICT_4X4_50의 0~4번만 쓴다. 0번 = 상자, 1~4번 = 맵 모서리
AR.DICTIONARIES.ZERO_DRAIN = {nBits: 16, tau: 2, codeList: [[181, 50], [15, 154], [51, 45], [153, 70], [84, 158]]};
const BOX_ID = mapData.box.marker.id;
const BOX_LENGTH = mapData.box.top_size_mm[1], MARKER_SIZE = mapData.box.marker.size_mm;
const MARKER_EDGE_GAP = 4;   // 상자 뒤쪽 끝과 마커 사이(build_map.py draw_box_page)
const MARKER_TO_BOX_CENTER = BOX_LENGTH / 2 - MARKER_EDGE_GAP - MARKER_SIZE / 2;

/** 가우스 소거로 A·x = b를 푼다. 풀 수 없으면 null. O(n³), n = 8. */
function solveLinear(matrix, values) {
  const rows = matrix.map((row, i) => [...row, values[i]]), n = rows.length;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(rows[r][col]) > Math.abs(rows[pivot][col])) pivot = r;
    if (Math.abs(rows[pivot][col]) < 1e-9) return null;
    [rows[col], rows[pivot]] = [rows[pivot], rows[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = rows[r][col] / rows[col][col];
      for (let c = col; c <= n; c++) rows[r][c] -= factor * rows[col][c];
    }
  }
  return rows.map((row, i) => row[n] / row[i]);
}

/** 네 점의 대응으로 사진 좌표를 맵 좌표(mm)로 바꾸는 3×3 변환(호모그래피)을 구한다. */
export function findHomography(imagePoints, mapPoints) {
  const matrix = [], values = [];
  imagePoints.forEach(({x, y}, i) => {
    const [u, v] = mapPoints[i];
    matrix.push([x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]);
    values.push(u, v);
  });
  const h = solveLinear(matrix, values);
  return h && [...h, 1];
}

export function applyHomography(h, {x, y}) {
  const w = h[6] * x + h[7] * y + h[8];
  return {x: (h[0] * x + h[1] * y + h[2]) / w, y: (h[3] * x + h[4] * y + h[5]) / w};
}

/** 마커 가운데 = 두 대각선이 만나는 점. 비스듬히 찍혀도 맞다. */
function markerCenter([a, b, c, d]) {
  const denominator = (a.x - c.x) * (b.y - d.y) - (a.y - c.y) * (b.x - d.x);
  const t = ((a.x - b.x) * (b.y - d.y) - (a.y - b.y) * (b.x - d.x)) / denominator;
  return {x: a.x + t * (c.x - a.x), y: a.y + t * (c.y - a.y)};
}

/** 빨간색 성분만 남긴 영상. 상자의 빨간 테이프가 흰색처럼 밝아져 검은 마커 테두리와 붙어 보이지 않는다. */
function keepRedOnly(image) {
  const data = new Uint8ClampedArray(image.data);
  for (let i = 0; i < data.length; i += 4) data[i + 1] = data[i + 2] = data[i];
  return {width: image.width, height: image.height, data};
}

/**
 * detect(영상)를 부를 때마다 {cornersSeen, calibrated, boxSeen, box}를 준다. boxSeen은 맵을 못 찾았어도 상자 마커가 보이면 참.
 * 네 모서리가 한 번 다 보이면 변환을 기억하므로, 손이 모서리를 잠깐 가려도 계속 추적한다(카메라는 고정).
 */
export function createBoxTracker(cameraHeightMm) {
  const detector = new AR.Detector({dictionaryName: 'ZERO_DRAIN'});
  let homography = null;

  function locateBox(corners, image) {
    const seen = applyHomography(homography, markerCenter(corners));
    const [topLeft, topRight, bottomRight, bottomLeft] = corners.map(point => applyHomography(homography, point));
    const forwardX = topLeft.x + topRight.x - bottomLeft.x - bottomRight.x, forwardY = topLeft.y + topRight.y - bottomLeft.y - bottomRight.y;
    const length = Math.hypot(forwardX, forwardY) || 1;
    // 상자 윗면은 바닥보다 카메라에 가까워 바깥으로 밀려 보인다. 카메라 바로 아래 점 쪽으로 되돌린다
    const below = applyHomography(homography, {x: image.width / 2, y: image.height / 2});
    const shrink = 1 - mapData.box.height_mm / cameraHeightMm;
    return {
      x: below.x + (seen.x - below.x) * shrink + forwardX / length * MARKER_TO_BOX_CENTER,
      y: below.y + (seen.y - below.y) * shrink + forwardY / length * MARKER_TO_BOX_CENTER,
      headingDeg: Math.atan2(forwardY, forwardX) * 180 / Math.PI,
    };
  }

  return function detect(image) {
    const markers = new Map(detector.detect(keepRedOnly(image)).map(marker => [marker.id, marker.corners]));
    // 빨간 조명 등으로 놓친 마커가 있으면 보통 흑백으로 한 번 더 찾는다
    if (!markers.has(BOX_ID) || (!homography && markers.size < 5)) {
      for (const marker of detector.detect(image)) if (!markers.has(marker.id)) markers.set(marker.id, marker.corners);
    }
    const found = mapData.corner_markers.filter(corner => markers.has(corner.id));
    if (found.length === 4) {
      homography = findHomography(found.map(corner => markerCenter(markers.get(corner.id))), found.map(corner => corner.center_mm)) ?? homography;
    }
    const boxCorners = markers.get(BOX_ID);
    return {cornersSeen: found.length, calibrated: homography !== null, boxSeen: Boolean(boxCorners), box: homography && boxCorners ? locateBox(boxCorners, image) : null};
  };
}
