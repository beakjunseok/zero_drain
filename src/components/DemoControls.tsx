import {useState} from 'react';
import {DEMO, PHYSICS, TEMP_PRESETS, type DemoVehicle} from '../lib/zeroDrain';

interface SliderProps {
  label: string; value: number; text: string;
  range: {min: number; max: number; step: number};
  onChange: (value: number) => void;
}

function Slider({label, value, text, range, onChange}: SliderProps) {
  return (
    <label className="block">
      <span className="flex items-center justify-between gap-2 text-xs font-bold text-slate-700">
        <span>{label}</span><span className="font-extrabold tabular-nums text-[#111827]">{text}</span>
      </span>
      <input type="range" {...range} value={value} aria-valuetext={text} onChange={event => onChange(Number(event.target.value))} className="zd-range w-full h-2 my-3 block" />
    </label>
  );
}

interface DemoControlsProps {
  batteryPct: number;
  tempC: number;
  vehicle: DemoVehicle;
  /** 센서 온도를 쓰는 중이면 'sensor'. 온도 막대를 움직이면 'manual'로 바뀐다. */
  tempSource: 'sensor' | 'manual';
  sensorConnected: boolean;
  /** 배터리를 바꾼 뒤처럼 남은 양을 조절할 수 없을 때 false. */
  batteryAdjustable: boolean;
  onChangeBattery: (percent: number) => void;
  onChangeTemp: (tempC: number) => void;
  onUseSensorTemp: () => void;
  onChangeVehicle: (vehicle: DemoVehicle) => void;
  onReset: () => void;
}

/** 시연용 조절 막대. 시작 화면과 주행 화면이 함께 쓴다. */
export function DemoControls({batteryPct, tempC, vehicle, tempSource, sensorConnected, batteryAdjustable, onChangeBattery, onChangeTemp, onUseSensorTemp, onChangeVehicle, onReset}: DemoControlsProps) {
  /** 넓은 화면에서는 펼친 채로, 휴대폰에서는 접은 채로 시작한다. */
  const [open, setOpen] = useState(() => window.matchMedia('(min-width: 1024px)').matches);
  const remainingWh = vehicle.battery_capacity_wh * batteryPct / 100;
  const button = 'min-h-[44px] px-1.5 rounded-lg border text-xs font-bold leading-tight cursor-pointer';
  return (
    <details open={open} onToggle={event => setOpen(event.currentTarget.open)} className="rounded-2xl border-2 border-[#111827] bg-white px-4">
      <summary className="min-h-[48px] flex items-center justify-between text-sm font-extrabold cursor-pointer">시연 조절<span className="text-xs font-bold text-slate-600">{open ? '닫기' : '열기'}</span></summary>
      <div className="pb-4 space-y-2">
        {batteryAdjustable && <Slider label="남은 배터리" value={batteryPct} text={`${batteryPct.toFixed(2)}% · ${remainingWh.toFixed(1)} Wh`} range={DEMO.battery_percent} onChange={onChangeBattery} />}
        <Slider label="배터리 온도" value={tempC} text={`${tempC.toFixed(1)}℃`} range={DEMO.temperature_c} onChange={onChangeTemp} />
        <div className="grid grid-cols-3 gap-1.5 pb-2">
          {TEMP_PRESETS.map(preset => (
            <button key={preset.tempC} type="button" aria-pressed={tempC === preset.tempC} onClick={() => onChangeTemp(preset.tempC)} className={`${button} ${tempC === preset.tempC ? 'border-[#e11d48] bg-rose-50 text-[#be123c]' : 'border-slate-300 bg-white text-slate-700 hover:border-[#e11d48]'}`}>{preset.label}</button>
          ))}
        </div>
        {sensorConnected && tempSource === 'manual' && <button type="button" onClick={onUseSensorTemp} className={`${button} w-full border-[#15803d] bg-emerald-50 text-[#166534]`}>센서 온도로 돌아가기</button>}
        <div className="sm:grid sm:grid-cols-2 sm:gap-x-5">
        <Slider label="배터리 용량" value={vehicle.battery_capacity_wh} text={`${vehicle.battery_capacity_wh} Wh`} range={DEMO.battery_capacity_wh} onChange={value => onChangeVehicle({...vehicle, battery_capacity_wh: value})} />
        <Slider label="총 무게 (사람 포함)" value={vehicle.total_mass_kg} text={`${vehicle.total_mass_kg} kg`} range={DEMO.total_mass_kg} onChange={value => onChangeVehicle({...vehicle, total_mass_kg: value})} />
        <Slider label="달리는 속력 (공기 저항)" value={vehicle.driving_speed_kmh} text={`${vehicle.driving_speed_kmh} km/h`} range={DEMO.driving_speed_kmh} onChange={value => onChangeVehicle({...vehicle, driving_speed_kmh: value})} />
        </div>
        <button type="button" onClick={onReset} className={`${button} w-full border-[#111827] text-[#111827] hover:bg-slate-100`}>처음 값으로 ({PHYSICS.battery_capacity_wh} Wh, {PHYSICS.total_mass_kg} kg, {PHYSICS.driving_speed_kmh} km/h)</button>
      </div>
    </details>
  );
}
