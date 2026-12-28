/**
 * 실제 맵에서 잰 경사(experiments/measured_slopes.json)를 src/data/map.json에 넣는다. 실행: node tools/apply_measured_slopes.mjs
 * 언덕이 시작하고 끝나는 자리와 꼭대기 길이는 설계대로 두고, 오르막·내리막 각도가 모두 맞는 높이를 구한다.
 * tools/build_map.py를 다시 돌리면 설계값으로 돌아가므로 그 뒤에 한 번 더 실행한다.
 */
import {readFileSync, writeFileSync} from 'node:fs';

const mapUrl = new URL('../src/data/map.json', import.meta.url);
const map = JSON.parse(readFileSync(mapUrl, 'utf8'));
const {slopes_deg: slopes} = JSON.parse(readFileSync(new URL('../experiments/measured_slopes.json', import.meta.url), 'utf8'));
const tangent = degrees => Math.tan(degrees * Math.PI / 180);
const round = (value, digits) => Number(value.toFixed(digits));

/** 통과 언덕: 오르막 길이 h/tan(up) + 내리막 길이 h/tan(down)이 설계한 두 경사면 길이의 합과 같다. */
function throughHillProfile(profile, {up, down}) {
  const [start, foot, top, topEnd, end, finish] = profile.map(point => point[0]);
  const height = (top - foot + end - topEnd) / (1 / tangent(up) + 1 / tangent(down));
  const upEnd = foot + height / tangent(up);
  const heightMm = round(height, 1);
  return [[start, 0], [foot, 0], [round(upEnd, 2), heightMm], [round(upEnd + topEnd - top, 2), heightMm], [end, 0], [finish, 0]];
}

/** 고지대 진입로: 경사면의 수평 길이에 각도를 곱해 고지대 높이를 구한다. */
function rampProfile(profile, {up}) {
  const [start, foot, top, finish] = profile.map(point => point[0]);
  const heightMm = round((top - foot) * tangent(up), 1);
  return [[start, 0], [foot, 0], [top, heightMm], [finish, heightMm]];
}

for (const edge of map.edges.filter(item => item.module)) {
  const measured = slopes[edge.module];
  if (!measured) throw new Error(`${edge.module}의 잰 경사가 없습니다`);
  const profile = edge.kind === 'through_hill' ? throughHillProfile(edge.profile, measured) : rampProfile(edge.profile, measured);
  let surface = 0, climb = 0, descent = 0;
  profile.slice(1).forEach(([s, z], i) => {
    const rise = z - profile[i][1];
    surface += Math.hypot(s - profile[i][0], rise);
    if (rise > 0) climb += rise; else descent -= rise;
  });
  Object.assign(edge, {
    angle_deg: measured.up, down_angle_deg: measured.down ?? null, profile,
    surface_length_mm: round(surface, 1), climb_mm_from_to: round(climb, 1), descent_mm_from_to: round(descent, 1),
    elevation_change_mm: round(profile.at(-1)[1], 1),
  });
  const module = map.modules[edge.module];
  Object.assign(module, {angle_deg: measured.up, height_mm: Math.max(...profile.map(point => point[1])), profile});
  for (const key of ['ramp_run_mm', 'ramp_length_mm', 'rail_height_mm', 'rail_base_mm', 'low_end_bevel_mm', 'top_block_sheets']) delete module[key];
  if (edge.kind === 'plateau_ramp') {
    map.plateau.height_mm = module.height_mm;
    map.nodes.find(node => node.id === map.plateau.node).z_mm = module.height_mm;
  }
  console.log(`${edge.module}: 오르막 ${measured.up}°, 내리막 ${measured.down ?? '-'}°, 높이 ${module.height_mm} mm`);
}
map.slopes_measured = true;
map.notes = '경사는 tools/apply_measured_slopes.mjs가 넣은 실측값, 나머지는 설계값. profile은 [from 노드에서 수평 거리, 윗면 높이] 목록.';
writeFileSync(mapUrl, JSON.stringify(map, null, 2) + '\n');
