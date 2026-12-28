/** 같은 498m 두 길의 에너지를 공기 저항을 뺀 값과 넣은 값으로 비교한다. 실행: node tools/compare_air_drag.mjs */
import {readFileSync} from 'node:fs';
import {buildGraph, shortestRoute, calculateSegmentEnergyWh, usableRatio} from '../src/routing/routeDecision.js';

const readJson = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const physics = readJson('../src/config/physics.json');
const drag = readJson('../experiments/air_drag_reference.json');
const graph = buildGraph(readJson('../src/data/map.json'));

/** 경로의 오르막·구름 저항·공기 저항 몫(Wh). speedKmh가 0이면 공기 저항을 뺀 값. */
function describeRoute(from, to, speedKmh) {
  const {path} = shortestRoute(graph, from, to, physics);
  const links = path.slice(1).map((id, index) => graph.neighbors[path[index]].find(link => link.to === id));
  const sum = pick => links.reduce((total, link) => total + pick(link), 0);
  const withoutAir = {...physics, driving_speed_kmh: 0};
  const rollingWh = sum(link => calculateSegmentEnergyWh({...link, climbMeters: 0}, withoutAir));
  const climbWh = sum(link => calculateSegmentEnergyWh(link, withoutAir)) - rollingWh;
  const totalWh = sum(link => calculateSegmentEnergyWh(link, {...physics, driving_speed_kmh: speedKmh}));
  return {climbWh, rollingWh, airWh: totalWh - climbWh - rollingWh, totalWh};
}

const format = value => value.toFixed(2);
for (const speed of [0, ...drag.speeds_kmh]) {
  const flat = describeRoute('SHOP', 'LIBRARY', speed), hill = describeRoute('SHOP', 'MALL', speed);
  console.log(speed ? `공기 저항 포함 ${speed}km/h` : '공기 저항 뺌');
  for (const [name, route] of [['평지(도서관)', flat], ['언덕(상가)', hill]])
    console.log(`  ${name}: 오르막 ${format(route.climbWh)} + 구름 ${format(route.rollingWh)} + 공기 ${format(route.airWh)} = ${format(route.totalWh)} Wh`);
  console.log(`  언덕 ÷ 평지 = ${format(hill.totalWh / flat.totalWh)}배, 차이 ${format(hill.totalWh - flat.totalWh)} Wh`);
  const needWh = (hill.totalWh + describeRoute('MALL', 'STATION_C', speed).totalWh) * (1 + physics.safety_margin);
  console.log(`  화면 1·2의 필요한 에너지(상가 + 교환소 C, 여유 10%) = ${format(needWh)} Wh`);
}
