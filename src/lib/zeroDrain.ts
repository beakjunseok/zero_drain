/** 화면이 쓰는 계산 모음. 판단은 routeDecision.js, 상수는 physics.json, 맵은 map.json 한 곳에서만 가져온다. */
import mapData from '../data/map.json';
import physics from '../config/physics.json';
import vehicleData from '../config/vehicles.json';
import demoConfig from '../config/demo.json';
import cameraConfig from '../config/camera.json';
import airDrag from '../../experiments/air_drag_reference.json';
import {buildGraph, calculateAirDragNewton, calculateSegmentEnergyWh, decideRoute, usableRatio} from '../routing/routeDecision.js';

export type ScreenId = 'start' | 'compare' | 'drive' | 'verify' | 'camera';
/** 카메라가 찾은 상자 위치. 맵 좌표(mm), 방향은 동쪽 0°, 남쪽 90°. */
export interface BoxPosition { x: number; y: number; headingDeg: number }
export type PlaceIconKey = 'store' | 'building' | 'shop' | 'battery';
export interface MapNode { id: string; x_mm: number; y_mm: number; name: string; kind: string | null; station: string | null }
interface Link {
  edge: {profile: number[][]; module: string | null};
  to: string; horizontalMeters: number; surfaceMeters: number; climbMeters: number; descentMeters: number; forward: boolean;
}
interface Leg { path: string[]; meters: number; climbMeters: number; energyWh: number }
export interface StationOption extends Leg { station: MapNode; next: Leg; onRoute: boolean; tier: string }
export interface Decision {
  status: 'ok' | 'swap' | 'emergency' | 'impossible' | 'unconnected';
  reason?: 'direct' | 'after';
  route: Leg; afterDelivery: Leg & {station: MapNode}; needWh: number; availableWh: number;
  stations: StationOption[]; chosen?: StationOption; swapPath?: string[];
}
export interface Vehicle { name: string; total_mass_kg: number; battery_wh: number; certified_range_km: number; source_url: string }
export interface TripPlan { path: string[]; stationId: string | null }

export const PHYSICS = physics;
export const DEMO = demoConfig;
/** 시연 조절로 바꿀 수 있는 차량 값. 나머지 상수는 physics.json 그대로 쓴다. */
export interface DemoVehicle { battery_capacity_wh: number; total_mass_kg: number; driving_speed_kmh: number }
export const DEFAULT_VEHICLE: DemoVehicle = {
  battery_capacity_wh: physics.battery_capacity_wh, total_mass_kg: physics.total_mass_kg, driving_speed_kmh: physics.driving_speed_kmh,
};
export const NODES = mapData.nodes as MapNode[];
export const EDGES = mapData.edges;
export const MAP_SIZE = mapData.map_size_mm;
export const VERIFIED_VEHICLES = (vehicleData.vehicles as Vehicle[]).filter(v => v.source_url && v.certified_range_km > 0);
const METERS_PER_MM = mapData.scale.real_meters_per_map_mm;
const graph = buildGraph(mapData);

export const BLE_SERVICE_UUID = '4fafc201-1fb5-459e-8fcc-c5c9c331914b';
export const BLE_CHAR_UUID = 'beb5483e-36e1-4688-b7f5-ea07361b26a8';
export const BLE_RELAY_UUID = 'beb5483f-36e1-4688-b7f5-ea07361b26a8';
export const BLE_DEVICE_NAME = 'ZeroDrain-ESP32';

export const TEMP_PRESETS = [
  {tempC: 20, label: '상온·교실 20℃'},
  {tempC: 4, label: '냉장 아이스팩 4℃'},
  {tempC: -18, label: '냉동 아이스팩 -18℃'},
] as const;

export const PLACES = NODES.filter(node => node.kind).map(node => ({
  id: node.id,
  name: node.name,
  category: node.station ? '배터리 교환소' : node.kind === 'start' ? '출발 추천' : '배달지',
  icon: (node.station ? 'battery' : node.kind === 'start' ? 'store' : node.id === 'MALL' ? 'shop' : 'building') as PlaceIconKey,
}));

export const nodeOf = (id: string): MapNode => graph.nodeById[id];
export const nameOf = (id: string) => nodeOf(id).name;
export const getKT = (tempC: number): number => usableRatio(tempC, physics.temperature_ratio_points);
export const batteryToWh = (percent: number, vehicle: DemoVehicle) => vehicle.battery_capacity_wh * percent / 100;
const wattHoursAfterSwap = (vehicle: DemoVehicle) => vehicle.battery_capacity_wh * physics.state_of_charge_after_swap;

export function getTempEnvLabel(tempC: number): string {
  if (tempC >= 18) return '상온';
  if (tempC >= 0) return '쌀쌀함';
  return '영하';
}

/** 남은 에너지(온도 보정 전 Wh)로 from → to 를 판단한다. */
export function decide(from: string, to: string, remainingWh: number, tempC: number, vehicle: DemoVehicle = DEFAULT_VEHICLE): Decision {
  const ratio = getKT(tempC);
  return decideRoute(graph, from, to, remainingWh * ratio, wattHoursAfterSwap(vehicle) * ratio, {...physics, ...vehicle}) as Decision;
}

function linksOf(path: string[]): Link[] {
  return path.slice(1).map((to, i) => graph.neighbors[path[i]].find((link: Link) => link.to === to) as Link);
}

export const pathMeters = (path: string[]) => linksOf(path).reduce((sum, link) => sum + link.horizontalMeters, 0);

/** 구간 안의 [출발에서 거리(m), 높이(m)] 목록. 거꾸로 가면 단면을 뒤집는다. */
function profileOf(link: Link): number[][] {
  const points = link.edge.profile.map(([s, z]) => [s * METERS_PER_MM, z * METERS_PER_MM]);
  return link.forward ? points : points.map(([s, z]) => [link.horizontalMeters - s, z]).reverse();
}

export interface TripPosition { x: number; y: number; headingDeg: number; slopeDeg: number; spentWh: number; nextNode: string; nodesPassed: number }

/** 경로 위 meters 지점의 위치·맵 경사·여기까지 쓴 에너지. O(구간 수). */
export function positionAt(path: string[], meters: number, vehicle: DemoVehicle = DEFAULT_VEHICLE): TripPosition {
  const vehiclePhysics = {...physics, ...vehicle};
  const links = linksOf(path);
  let left = Math.max(0, meters), spentWh = 0;
  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    if (left >= link.horizontalMeters && i < links.length - 1) {
      left -= link.horizontalMeters;
      spentWh += calculateSegmentEnergyWh(link, vehiclePhysics);
      continue;
    }
    const along = Math.min(left, link.horizontalMeters), fraction = along / link.horizontalMeters;
    let climbMeters = 0, descentMeters = 0, slopeDeg = 0;
    const points = profileOf(link);
    for (let p = 1; p < points.length; p++) {
      const [s0, z0] = points[p - 1], [s1, z1] = points[p];
      if (along <= s0 && p > 1) break;
      const rise = (z1 - z0) * Math.min(1, Math.max(0, (along - s0) / (s1 - s0)));
      if (rise > 0) climbMeters += rise; else descentMeters -= rise;
      slopeDeg = Math.atan2(z1 - z0, s1 - s0) * 180 / Math.PI;
    }
    spentWh += calculateSegmentEnergyWh({...link, climbMeters, descentMeters, surfaceMeters: link.surfaceMeters * fraction}, vehiclePhysics);
    const a = nodeOf(path[i]), b = nodeOf(path[i + 1]);
    return {x: a.x_mm + (b.x_mm - a.x_mm) * fraction, y: a.y_mm + (b.y_mm - a.y_mm) * fraction, headingDeg: Math.atan2(b.y_mm - a.y_mm, b.x_mm - a.x_mm) * 180 / Math.PI, slopeDeg, spentWh, nextNode: path[i + 1], nodesPassed: i + 1};
  }
  const only = nodeOf(path[0]);
  return {x: only.x_mm, y: only.y_mm, headingDeg: 0, slopeDeg: 0, spentWh: 0, nextNode: path[0], nodesPassed: 1};
}

/**
 * 상자 위치를 경로에 내려 출발부터의 거리(m)로 바꾼다. 도로에서 벗어났으면 null.
 * 갈림길처럼 두 구간이 겹치는 곳에서는 지난 위치와 가까운 쪽을 고른다. O(구간 수).
 */
export function progressOnPath(path: string[], box: BoxPosition, previousMeters: number): number | null {
  let start = 0, best: number | null = null;
  linksOf(path).forEach((link, i) => {
    const a = nodeOf(path[i]), b = nodeOf(path[i + 1]);
    const dx = b.x_mm - a.x_mm, dy = b.y_mm - a.y_mm;
    const fraction = Math.min(1, Math.max(0, ((box.x - a.x_mm) * dx + (box.y - a.y_mm) * dy) / (dx * dx + dy * dy)));
    if (Math.hypot(box.x - a.x_mm - dx * fraction, box.y - a.y_mm - dy * fraction) <= cameraConfig.off_route_mm) {
      let meters = start + link.horizontalMeters * fraction;
      if (meters - start < cameraConfig.node_snap_m) meters = start;
      if (start + link.horizontalMeters - meters < cameraConfig.node_snap_m) meters = start + link.horizontalMeters;
      if (best === null || Math.abs(meters - previousMeters) < Math.abs(best - previousMeters)) best = meters;
    }
    start += link.horizontalMeters;
  });
  return best;
}

const PLACE_RADIUS_MM = 62;   // 교차로 가운데에서 이 거리 안이면 그 장소에 있다고 본다

/** 상자가 맵의 어디에 있는지 말로 바꾼다. 경로가 아닌 도로도 알려 준다. O(장소 수 + 도로 수). */
export function describePlace(box: BoxPosition): string {
  const nearest = NODES.map(node => ({name: node.name, distance: Math.hypot(box.x - node.x_mm, box.y - node.y_mm)})).sort((a, b) => a.distance - b.distance)[0];
  if (nearest.distance <= PLACE_RADIUS_MM) return nearest.name;
  let best = {distance: Infinity, text: ''};
  for (const edge of EDGES) {
    const a = nodeOf(edge.from), b = nodeOf(edge.to), dx = b.x_mm - a.x_mm, dy = b.y_mm - a.y_mm;
    const fraction = Math.min(1, Math.max(0, ((box.x - a.x_mm) * dx + (box.y - a.y_mm) * dy) / (dx * dx + dy * dy)));
    const distance = Math.hypot(box.x - a.x_mm - dx * fraction, box.y - a.y_mm - dy * fraction);
    if (distance < best.distance) best = {distance, text: `${a.name}–${b.name} 사이`};
  }
  return best.distance <= cameraConfig.off_route_mm ? best.text : '도로 밖';
}

export interface DriveState extends TripPosition {
  remainingWh: number; usableWh: number; needWh: number; isShort: boolean; arrived: boolean; swapped: boolean; reroute: Decision | null;
}

/** 주행 중 상태. 교환소에 닿으면 배터리가 새것이 되고, 모자라면 다음 갈림길에서 다시 판단한다. */
export function driveStateAt(plan: TripPlan, startWh: number, meters: number, tempC: number, vehicle: DemoVehicle): DriveState {
  const {path, stationId} = plan;
  const total = pathMeters(path), ratio = getKT(tempC), margin = 1 + physics.safety_margin;
  const here = positionAt(path, Math.min(meters, total), vehicle);
  const totalWh = positionAt(path, total, vehicle).spentWh;
  const stationMeters = stationId ? pathMeters(path.slice(0, path.indexOf(stationId) + 1)) : Infinity;
  const stationWh = stationId ? positionAt(path, stationMeters, vehicle).spentWh : 0;
  const swapped = meters >= stationMeters;
  const remainingWh = Math.max(0, swapped ? wattHoursAfterSwap(vehicle) - (here.spentWh - stationWh) : startWh - here.spentWh);
  const destination = path[path.length - 1];
  const afterWh = decide(destination, destination, 0, tempC, vehicle).afterDelivery.energyWh;
  const needWh = (stationId && !swapped ? stationWh - here.spentWh : totalWh - here.spentWh + afterWh) * margin;
  const usableWh = remainingWh * ratio, isShort = usableWh < needWh;
  let reroute: Decision | null = null;
  if (isShort && !stationId && here.nextNode !== destination) {
    const toNextWh = positionAt(path, pathMeters(path.slice(0, here.nodesPassed + 1)), vehicle).spentWh - here.spentWh;
    reroute = decide(here.nextNode, destination, Math.max(0, remainingWh - toNextWh), tempC, vehicle);
  }
  return {...here, remainingWh, usableWh, needWh, isShort, arrived: meters >= total, swapped, reroute};
}

/** 평지 정속 기준 계산 주행거리(km) = 배터리 에너지 × 모터 효율 ÷ (구름 저항 + 공기 저항). */
export function computedRangeKm(vehicle: Pick<Vehicle, 'battery_wh' | 'total_mass_kg'>): number {
  const force = physics.rolling_resistance * vehicle.total_mass_kg * physics.gravity + calculateAirDragNewton(physics);
  return vehicle.battery_wh * 3600 * physics.motor_efficiency / force / 1000;
}

export const AIR_DRAG = airDrag;
export interface EnergyShare { climbWh: number; rollingWh: number; airWh: number; totalWh: number }

/** 최단경로에서 올라가는 높이의 합(m). */
export const climbMetersOf = (from: string, to: string) => decide(from, to, 0, 20).route.climbMeters;

/** 최단경로 에너지를 오르막·구름 저항·공기 저항 몫으로 나눈다. speedKmh가 0이면 공기 저항을 뺀 값. */
export function energyShareOf(from: string, to: string, speedKmh: number): EnergyShare {
  const links = linksOf(decide(from, to, 0, 20).route.path);
  const sum = (pick: (link: Link) => number) => links.reduce((total, link) => total + pick(link), 0);
  const withoutAir = {...physics, driving_speed_kmh: 0};
  const rollingWh = sum(link => calculateSegmentEnergyWh({...link, climbMeters: 0}, withoutAir));
  const climbWh = sum(link => calculateSegmentEnergyWh(link, withoutAir)) - rollingWh;
  const totalWh = sum(link => calculateSegmentEnergyWh(link, {...physics, driving_speed_kmh: speedKmh}));
  return {climbWh, rollingWh, airWh: totalWh - climbWh - rollingWh, totalWh};
}
