export function EnergyBar({label, usableWh, needWh}: {label: string; usableWh: number; needWh: number}) {
  const isShort = usableWh < needWh;
  const width = needWh > 0 ? Math.min(100, usableWh / needWh * 100) : 100;
  return (
    <div>
      <div className="flex items-center justify-between gap-2 text-xs font-extrabold mb-2 tabular-nums">
        <span>{label} {usableWh.toFixed(1)} Wh</span>
        <span className={isShort ? 'text-[#e11d48]' : 'text-[#15803d]'}>{isShort ? '부족' : '충분'} (필요 {needWh.toFixed(1)} Wh)</span>
      </div>
      <div className="w-full h-3 rounded-full bg-slate-100 border border-[#111827] overflow-hidden">
        <div className={`h-full ${isShort ? 'bg-[#e11d48]' : 'bg-[#16a34a]'}`} style={{width: `${width}%`}} />
      </div>
    </div>
  );
}
