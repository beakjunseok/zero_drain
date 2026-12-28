import {AIR_DRAG, PHYSICS, VERIFIED_VEHICLES, climbMetersOf, computedRangeKm, energyShareOf, getKT} from '../lib/zeroDrain';
import {ScreenHeader} from './ScreenHeader';

const card = 'rounded-2xl border-2 border-[#111827] bg-white p-4';

function RangeTable() {
  if (!VERIFIED_VEHICLES.length) {
    return <p className="text-xs text-slate-700 leading-relaxed">실제 차종의 공식 제원과 출처를 모으는 중이에요. 확인한 차종만 여기에 넣어요.</p>;
  }
  return (
    <table className="w-full text-center text-xs tabular-nums">
      <thead><tr className="border-b-2 border-[#111827]">{['차종', '계산', '공인', '오차'].map(title => <th key={title} className="py-2">{title}</th>)}</tr></thead>
      <tbody>
        {VERIFIED_VEHICLES.map(vehicle => {
          const computed = computedRangeKm(vehicle);
          const errorPercent = (computed - vehicle.certified_range_km) / vehicle.certified_range_km * 100;
          return (
            <tr key={vehicle.name} className="border-b border-slate-200">
              <td className="py-2"><a className="underline" href={vehicle.source_url} target="_blank" rel="noreferrer">{vehicle.name}</a></td>
              <td>{computed.toFixed(0)} km</td><td>{vehicle.certified_range_km} km</td>
              <td className="font-extrabold">{errorPercent > 0 ? '+' : ''}{errorPercent.toFixed(0)}%</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** 거리가 같은 두 길(498m)의 에너지. 공기 저항을 뺀 값과 넣은 값을 나란히 보인다. */
function SameDistanceTable() {
  const rows = [0, ...AIR_DRAG.speeds_kmh].map(speed => ({
    speed, flat: energyShareOf('SHOP', 'LIBRARY', speed), hill: energyShareOf('SHOP', 'MALL', speed),
  }));
  const {climbWh, rollingWh} = rows[0].hill;
  return (
    <>
      <table className="w-full text-center text-xs tabular-nums">
        <thead>
          <tr className="border-b-2 border-[#111827]">
            <th className="py-2 text-left">공기 저항</th><th>도서관<br />평지</th><th>상가<br />언덕 {climbMetersOf('SHOP', 'MALL').toFixed(1)} m</th><th>차이</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({speed, flat, hill}) => (
            <tr key={speed} className={`border-b border-slate-200 ${speed === PHYSICS.driving_speed_kmh ? 'font-extrabold bg-rose-50' : ''}`}>
              <td className="py-2 text-left">{speed ? `${speed} km/h${speed === PHYSICS.driving_speed_kmh ? ' (앱 기본)' : ''}` : '뺌'}</td>
              <td>{flat.totalWh.toFixed(1)} Wh</td><td>{hill.totalWh.toFixed(1)} Wh</td><td>{(hill.totalWh - flat.totalWh).toFixed(1)} Wh</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-slate-700 leading-relaxed mt-2">
        언덕길은 오르막에 {climbWh.toFixed(1)} Wh, 구름 저항에 {rollingWh.toFixed(1)} Wh가 들어요. 공기 저항을 넣으면 두 길 모두 늘지만, 언덕 때문에 생기는 차이는 거의 그대로예요.
        공기 저항 계수는 <a className="underline" href={AIR_DRAG.source_url} target="_blank" rel="noreferrer">EU 134/2014</a> 시험용 값(150 kg)이라 실제 오토바이와 다를 수 있어요.
      </p>
    </>
  );
}

function TemperatureChart({tempC}: {tempC: number}) {
  const x = (t: number) => 40 + (Math.max(-20, Math.min(25, t)) + 20) / 45 * 250;
  const y = (ratio: number) => 110 - (ratio - 0.5) / 0.5 * 90;
  const line = [-20, ...PHYSICS.temperature_ratio_points.map(point => point[0]), 25].map(t => `${x(t)},${y(getKT(t))}`).join(' ');
  return (
    <svg viewBox="0 0 310 138" className="w-full h-auto" role="img" aria-label={`온도별 쓸 수 있는 비율. 지금 ${tempC}도에서 ${getKT(tempC).toFixed(2)}`}>
      {[0.5, 0.75, 1].map(ratio => (
        <g key={ratio}><line x1="40" x2="290" y1={y(ratio)} y2={y(ratio)} stroke="#e2e8f0" /><text x="34" y={y(ratio) + 4} textAnchor="end" fontSize="11" fill="#475569">{ratio}</text></g>
      ))}
      {[-20, -10, 0, 10, 20].map(t => <text key={t} x={x(t)} y="130" textAnchor="middle" fontSize="11" fill="#475569">{t}℃</text>)}
      <polyline points={line} fill="none" stroke="#e11d48" strokeWidth="3" />
      <circle cx={x(tempC)} cy={y(getKT(tempC))} r="6" fill="#111827" stroke="#fff" strokeWidth="2" />
    </svg>
  );
}

export function VerifyScreen({tempC, onBack}: {tempC: number; onBack: () => void}) {
  return (
    <div className="space-y-4">
      <ScreenHeader title="공식 검증" onBack={onBack} />
      <div className="grid gap-4 lg:grid-cols-2 lg:gap-x-6 lg:items-start">
      <section className={card}><h3 className="text-xs font-extrabold mb-2">같은 498 m, 필요한 에너지</h3><SameDistanceTable /></section>
      <section className={card}><h3 className="text-xs font-extrabold mb-2">계산과 공인 주행거리</h3><RangeTable /></section>
      <section className={card}>
        <h3 className="text-xs font-extrabold mb-2">온도별 쓸 수 있는 비율 (예시 값)</h3>
        <TemperatureChart tempC={tempC} />
      </section>
      <section className="rounded-2xl border border-slate-300 bg-slate-50 p-4 space-y-2.5 text-xs text-slate-700 leading-relaxed">
        <h3 className="font-extrabold text-[#111827]">공식과 한계</h3>
        <p className="rounded-lg bg-white border border-slate-200 px-3 py-2.5 text-[#111827]">에너지 = (무게 × 오르막 높이 + 구름 저항 × 거리 + 공기 저항 × 거리) ÷ 모터 효율</p>
        <ul className="space-y-1 list-disc pl-4">
          <li>기본 값은 예시예요: {PHYSICS.total_mass_kg} kg, {PHYSICS.battery_capacity_wh} Wh, 모터 효율 {PHYSICS.motor_efficiency}, 구름 저항 {PHYSICS.rolling_resistance}.</li>
          <li>공기 저항은 {PHYSICS.driving_speed_kmh} km/h로 일정하게 달린다고 보고 넣었어요. 더 빨리 달리거나 자주 멈추면 실제로는 더 많이 들어요.</li>
          <li>회생제동은 확인된 자료가 없어 0으로 두었어요.</li>
          <li>필요한 에너지에는 여유 10%를 더했어요.</li>
        </ul>
      </section>
      </div>
    </div>
  );
}
