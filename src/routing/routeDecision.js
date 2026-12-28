/**
 * Zero Drain 경로·교환소 판단. 화면과 분리된 순수 함수만 둔다.
 * 규칙: 목적지까지는 최단거리 경로 하나. 배터리(온도 보정, 여유 포함)가 모자라면
 *   ① 최단경로 위의 교환소 → ② 없거나 못 닿으면 닿을 수 있는 교환소 중 거리가 가장 가까운 곳.
 */
export function buildGraph(map) {
  const metersPerMm = map.scale.real_meters_per_map_mm;
  const nodeById = Object.fromEntries(map.nodes.map(node => [node.id, node]));
  const neighbors = Object.fromEntries(map.nodes.map(node => [node.id, []]));
  for (const edge of map.edges) {
    const common = {edge, horizontalMeters: edge.horizontal_length_mm * metersPerMm, surfaceMeters: edge.surface_length_mm * metersPerMm};
    const up = edge.climb_mm_from_to * metersPerMm, down = edge.descent_mm_from_to * metersPerMm;
    neighbors[edge.from].push({...common, to: edge.to, climbMeters: up, descentMeters: down, forward: true});
    neighbors[edge.to].push({...common, to: edge.from, climbMeters: down, descentMeters: up, forward: false});
  }
  return {nodeById, neighbors, stations: map.nodes.filter(node => node.station)};
}

/** 온도 보정 k(T): 측정점 사이는 선형 보간, 범위 밖은 끝값. */
export function usableRatio(temperature, points) {
  if (temperature <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [t0, k0] = points[i - 1], [t1, k1] = points[i];
    if (temperature <= t1) return k0 + (k1 - k0) * (temperature - t0) / (t1 - t0);
  }
  return points[points.length - 1][1];
}

/** 정해진 속력으로 일정하게 달릴 때의 공기 저항(N) = 계수 × 속력². 계수 출처: experiments/air_drag_reference.json */
export function calculateAirDragNewton(physics) {
  return physics.air_drag_newton_per_kmh_squared * physics.driving_speed_kmh ** 2;
}

/** 구간 소모 = (오르막 + 구름 저항 + 공기 저항) ÷ 모터 효율 − 회수율 × 내리막 위치 에너지. 구간마다 0 미만은 0으로 자른다. */
export function calculateSegmentEnergyWh(link, physics) {
  const weight = physics.total_mass_kg * physics.gravity;
  const spent = (weight * (link.climbMeters + physics.rolling_resistance * link.surfaceMeters)
    + calculateAirDragNewton(physics) * link.surfaceMeters) / physics.motor_efficiency;
  const recovered = physics.regeneration_efficiency * weight * link.descentMeters;
  return Math.max(0, spent - recovered) / 3600;
}

/** 수평 거리 기준 다익스트라. O(V²), 노드 9개. 도달할 수 없으면 null. */
export function shortestRoute(graph, from, to, physics) {
  const distance = {[from]: 0}, previous = {}, done = new Set();
  for (;;) {
    const open = Object.keys(distance).filter(id => !done.has(id));
    if (!open.length) return null;
    const current = open.reduce((a, b) => (distance[b] < distance[a] ? b : a));
    if (current === to) break;
    done.add(current);
    for (const link of graph.neighbors[current]) {
      const candidate = distance[current] + link.horizontalMeters;
      if (candidate < (distance[link.to] ?? Infinity)) { distance[link.to] = candidate; previous[link.to] = {from: current, link}; }
    }
  }
  const path = [to], links = [];
  while (path[0] !== from) { const step = previous[path[0]]; path.unshift(step.from); links.unshift(step.link); }
  return {
    path, meters: distance[to],
    climbMeters: links.reduce((sum, link) => sum + link.climbMeters, 0),
    energyWh: links.reduce((sum, link) => sum + calculateSegmentEnergyWh(link, physics), 0),
  };
}

/**
 * status: ok(그대로 감) | swap(교환소 먼저) | emergency(여유 없이 겨우 닿음) | impossible(어느 교환소도 못 감)
 * reason: direct(목적지까지도 모자람) | after(배달은 되지만 그 뒤 교환소까지 모자람)
 */
export function decideRoute(graph, from, to, availableWh, fullUsableWh, physics) {
  const withMargin = 1 + physics.safety_margin;
  const route = shortestRoute(graph, from, to, physics);
  if (!route) return {status: 'unconnected'};
  const easiestStationFrom = id => graph.stations.map(station => ({station, ...shortestRoute(graph, id, station.id, physics)}))
    .reduce((a, b) => (b.energyWh < a.energyWh ? b : a));
  const afterDelivery = easiestStationFrom(to);
  const needWh = (route.energyWh + afterDelivery.energyWh) * withMargin;
  const stations = graph.stations.map(station => {
    const leg = shortestRoute(graph, from, station.id, physics);
    const next = shortestRoute(graph, station.id, to, physics);
    return {
      station, ...leg, next, onRoute: route.path.includes(station.id),
      tier: leg.energyWh * withMargin <= availableWh ? 'safe' : leg.energyWh <= availableWh ? 'emergency' : 'unreachable',
      enoughAfterSwap: (next.energyWh + afterDelivery.energyWh) * withMargin <= fullUsableWh,
    };
  }).sort((a, b) => a.meters - b.meters);
  const base = {route, afterDelivery, needWh, availableWh, stations};
  if (needWh <= availableWh) return {...base, status: 'ok'};
  const reason = route.energyWh * withMargin <= availableWh ? 'after' : 'direct';
  const usable = stations.filter(s => s.tier === 'safe' && s.enoughAfterSwap);
  const chosen = usable.find(s => s.onRoute) ?? usable[0];
  if (chosen) return {...base, status: 'swap', reason, chosen, swapPath: [...chosen.path, ...chosen.next.path.slice(1)]};
  return {...base, reason, status: stations.some(s => s.tier !== 'unreachable') ? 'emergency' : 'impossible'};
}

const WARM = 20, COLD = -10;
/** 시연 상황. 각 단계의 기대 판단을 적어 두고, 이를 모두 만족하는 배터리 값은 findScenarioEnergy가 찾는다. */
export const SCENARIOS = [
  {id: 1, title: '정상: 그대로 배달', steps: [{from: 'SHOP', to: 'LIBRARY', expect: {status: 'ok'}}]},
  {id: 2, title: '같은 거리·같은 배터리, 언덕만 다름', steps: [
    {from: 'SHOP', to: 'LIBRARY', expect: {status: 'ok'}}, {from: 'SHOP', to: 'MALL', expect: {status: 'swap'}}]},
  {id: 3, title: '가는 길에 교환소가 있음', steps: [{from: 'SHOP', to: 'SCHOOL', expect: {status: 'swap', station: 'B', onRoute: true}}]},
  {id: 4, title: '더 가까운 곳보다 가는 길 우선', steps: [
    {from: 'SHOP', to: 'APARTMENT', expect: {status: 'swap', station: 'A', onRoute: true, nearestSafe: 'B'}}]},
  {id: 5, title: '가는 길에 없음 → 가장 가까운 곳', steps: [
    {from: 'SHOP', to: 'MALL', expect: {status: 'swap', reason: 'direct', station: 'B', onRoute: false}}]},
  {id: 6, title: '가장 가까운 곳은 언덕 때문에 못 감 → 다음 곳', steps: [
    {from: 'SHOP', to: 'MALL', expect: {status: 'swap', station: 'A', onRoute: false}}]},
  {id: 7, title: '가는 길 교환소에 못 닿음 → 길을 벗어남', steps: [
    {from: 'SHOP', to: 'SCHOOL', expect: {status: 'swap', station: 'A', onRoute: false}}]},
  {id: 8, title: '배달은 되지만 그 뒤가 문제', steps: [{from: 'SHOP', to: 'MALL', expect: {status: 'swap', reason: 'after', station: 'B'}}]},
  {id: 9, title: '추워지면 판단이 바뀜', steps: [
    {from: 'SHOP', to: 'MALL', expect: {status: 'ok'}}, {from: 'SHOP', to: 'MALL', temperature: COLD, expect: {status: 'swap'}}]},
  {id: 10, title: '주행 중 다시 계산', steps: [
    {from: 'SHOP', to: 'MALL', expect: {status: 'ok'}},
    {from: 'PARK', to: 'MALL', departedFrom: 'SHOP', temperature: COLD, expect: {status: 'swap', station: 'A'}}]},
  {id: 11, title: '같은 길도 오르막·내리막이 다름', steps: [
    {from: 'APARTMENT', to: 'SHOP', expect: {status: 'ok'}}, {from: 'SHOP', to: 'APARTMENT', expect: {status: 'swap'}}]},
  {id: 12, title: '비상: 여유 없이 겨우 닿음', steps: [{from: 'SHOP', to: 'MALL', expect: {status: 'emergency'}}]},
  {id: 13, title: '이동 불가: 어디에도 못 감', steps: [{from: 'SHOP', to: 'MALL', expect: {status: 'impossible'}}]},
];

/** 단계 시점의 남은 에너지(온도 보정 전). departedFrom이 있으면 거기서 여기까지 쓴 만큼 뺀다. */
export function remainingAtStep(graph, step, startWh, physics) {
  return step.departedFrom ? Math.max(0, startWh - shortestRoute(graph, step.departedFrom, step.from, physics).energyWh) : startWh;
}

export function decideStep(graph, step, startWh, physics) {
  const ratio = usableRatio(step.temperature ?? WARM, physics.temperature_ratio_points);
  return decideRoute(graph, step.from, step.to, remainingAtStep(graph, step, startWh, physics) * ratio, physics.battery_capacity_wh
    * physics.state_of_charge_after_swap * ratio, physics);
}

function matches(decision, expect) {
  return decision.status === expect.status
    && (expect.reason === undefined || decision.reason === expect.reason)
    && (expect.station === undefined || decision.chosen?.station.station === expect.station)
    && (expect.onRoute === undefined || decision.chosen?.onRoute === expect.onRoute)
    && (expect.nearestSafe === undefined || decision.stations.find(s => s.tier === 'safe')?.station.station === expect.nearestSafe);
}

/** 모든 단계의 기대가 맞는 가장 넓은 배터리 구간 [low, high]Wh. 없으면 null(현재 값으로는 재현 안 됨). */
export function findScenarioEnergy(graph, scenario, physics) {
  const longestNeed = Math.max(...scenario.steps.map(step => decideStep(graph, step, 0, physics).needWh));
  const maximum = Math.min(physics.battery_capacity_wh, longestNeed * 2), count = 2000;
  let best = null, begin = null;
  for (let i = 0; i <= count + 1; i++) {
    const energy = maximum * i / count;
    const good = i <= count && scenario.steps.every(step => matches(decideStep(graph, step, energy, physics), step.expect));
    if (good && begin === null) begin = energy;
    if (!good && begin !== null) {
      const high = maximum * (i - 1) / count;
      if (!best || high - begin > best.high - best.low) best = {low: begin, high};
      begin = null;
    }
  }
  return best;
}
