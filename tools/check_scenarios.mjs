/**
 * 시연 상황이 현재 맵과 physics.json 값으로 모두 재현되는지 검사한다. 하나라도 안 되면 종료 코드 1.
 * 실행: node tools/check_scenarios.mjs [map.json 경로]
 */
import {readFileSync} from 'node:fs';
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const root = new URL('../', import.meta.url);
const source = readFileSync(new URL('src/routing/routeDecision.js', root), 'utf8');
const logic = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
const map = read(process.argv[2] ?? new URL('src/data/map.json', root));
const physics = read(new URL('src/config/physics.json', root));
const graph = logic.buildGraph(map);
const name = id => graph.nodeById[id].name;
let failed = 0;
const comparison = {...physics, regeneration_efficiency: physics.comparison_regeneration_efficiency};
for (const scenario of logic.SCENARIOS) {
  const range = logic.findScenarioEnergy(graph, scenario, physics);
  if (!range) { failed++; console.log(`${scenario.id}. ${scenario.title}: 재현 안 됨`); continue; }
  if (!logic.findScenarioEnergy(graph, scenario, comparison)) { failed++; console.log(`${scenario.id}. ${scenario.title}: 회생제동 비교 조건에서 재현 안 됨`); }
  const energy = (range.low + range.high) / 2, percent = value => (value / physics.battery_capacity_wh * 100).toFixed(2);
  console.log(`${scenario.id}. ${scenario.title} | 배터리 ${percent(range.low)}~${percent(range.high)}%, 시연 값 ${percent(energy)}%`);
  for (const step of scenario.steps) {
    const d = logic.decideStep(graph, step, energy, physics);
    console.log(`     ${name(step.from)}→${name(step.to)} ${step.temperature ?? 20}℃: ${d.status}${d.reason ? '/' + d.reason : ''}`
      + ` | ${(d.swapPath ?? d.route.path).map(name).join('→')} | 필요 ${d.needWh.toFixed(1)} 가능 ${d.availableWh.toFixed(1)} Wh`);
  }
}
for (const goal of ['LIBRARY', 'SCHOOL', 'MALL', 'APARTMENT']) {
  const [zero, compared] = [physics, comparison].map(p => logic.shortestRoute(graph, 'SHOP', goal, p).energyWh);
  console.log(`회생제동 0% / ${comparison.regeneration_efficiency * 100}%: 치킨집→${name(goal)} ${zero.toFixed(2)} / ${compared.toFixed(2)} Wh (${((compared / zero - 1) * 100).toFixed(1)}%)`);
}
console.log(failed ? `실패 ${failed}개` : `시연 상황 ${logic.SCENARIOS.length}개 모두 재현됨`);
process.exit(failed ? 1 : 0);
