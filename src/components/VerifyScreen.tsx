import {PHYSICS, VERIFIED_VEHICLES, computedRangeKm, getKT} from '../lib/zeroDrain';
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
    <div className="flex flex-col flex-1 gap-4">
      <ScreenHeader title="공식 검증" onBack={onBack} />
      <section className={card}><h3 className="text-xs font-extrabold mb-2">계산과 공인 주행거리</h3><RangeTable /></section>
      <section className={card}>
        <h3 className="text-xs font-extrabold mb-2">온도별 쓸 수 있는 비율 (예시 값)</h3>
        <TemperatureChart tempC={tempC} />
      </section>
      <section className="rounded-2xl border border-slate-300 bg-slate-50 p-4 space-y-2.5 text-xs text-slate-700 leading-relaxed">
        <h3 className="font-extrabold text-[#111827]">공식과 한계</h3>
        <p className="rounded-lg bg-white border border-slate-200 px-3 py-2.5 text-[#111827]">에너지 = 무게 × (오르막 높이 + 구름 저항 계수 × 거리) ÷ 모터 효율</p>
        <ul className="space-y-1 list-disc pl-4">
          <li>지금 값은 예시예요: {PHYSICS.total_mass_kg} kg, {PHYSICS.battery_capacity_wh} Wh, 모터 효율 {PHYSICS.motor_efficiency}, 구름 저항 {PHYSICS.rolling_resistance}.</li>
          <li>공기 저항은 뺐어요. 평지에서는 실제보다 적게 계산하고, 빠를수록 차이가 커져요.</li>
          <li>회생제동은 확인된 자료가 없어 0으로 두었어요.</li>
          <li>필요한 에너지에는 여유 10%를 더했어요.</li>
        </ul>
      </section>
    </div>
  );
}
