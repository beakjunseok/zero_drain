import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpDown,
  BatteryCharging,
  Bluetooth,
  Building2,
  ChevronDown,
  ChevronUp,
  Settings2,
  Store,
  UtensilsCrossed,
} from 'lucide-react';
import {
  PLACES,
  TEMP_PRESETS,
  MAX_DEMO_BATTERY_PERCENT,
  PHYSICS,
  getKT,
  getTempEnvLabel,
  nameOf,
  type PlaceIconKey,
} from '../lib/zeroDrain';

function PlaceIcon({ icon }: { icon: PlaceIconKey }) {
  switch (icon) {
    case 'store':
      return <UtensilsCrossed className="w-4 h-4 text-slate-600 shrink-0" />;
    case 'building':
      return <Building2 className="w-4 h-4 text-slate-600 shrink-0" />;
    case 'shop':
      return <Store className="w-4 h-4 text-slate-600 shrink-0" />;
    case 'battery':
      return <BatteryCharging className="w-4 h-4 text-[#16a34a] shrink-0" />;
  }
}

interface StartScreenProps {
  batteryPct: number;
  tempC: number;
  origin: string;
  dest: string;
  bleConnected: boolean;
  bleConnecting: boolean;
  bleMessage: string | null;
  onConnectBle: () => void;
  onChangeBattery: (val: number) => void;
  onChangeTemp: (val: number) => void;
  onChangeOrigin: (val: string) => void;
  onChangeDest: (val: string) => void;
  onSwapPlaces: () => void;
  onGoCompare: () => void;
  onGoVerify: () => void;
  onGoCamera: () => void;
  onLevelBox: () => void;
}

export function StartScreen({
  batteryPct,
  tempC,
  origin,
  dest,
  bleConnected,
  bleConnecting,
  bleMessage,
  onConnectBle,
  onChangeBattery,
  onChangeTemp,
  onChangeOrigin,
  onChangeDest,
  onSwapPlaces,
  onGoCompare,
  onGoVerify,
  onGoCamera,
  onLevelBox,
}: StartScreenProps) {
  const [demoOpen, setDemoOpen] = useState(false);
  const [activeField, setActiveField] = useState<'origin' | 'dest' | null>(null);
  const [query, setQuery] = useState('');
  const searchBoxRef = useRef<HTMLDivElement>(null);

  const kt = getKT(tempC);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setActiveField(null);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const q = query.trim().toLowerCase();
  const filteredPlaces = PLACES.filter(
    (p) => !q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q),
  );
  const suggestionList = filteredPlaces.length ? filteredPlaces : PLACES;

  const handleSelectPlace = (id: string) => {
    if (activeField === 'origin') {
      onChangeOrigin(id);
    } else if (activeField === 'dest') {
      onChangeDest(id);
    }
    setActiveField(null);
  };

  return (
    <div className="flex flex-col flex-1 justify-between gap-5">
      <div className="space-y-4">
        <div className="text-center">
          <h1 className="text-2xl font-extrabold tracking-tight text-[#111827] text-balance">
            Zero Drain
          </h1>
          <p className="text-xs font-semibold text-slate-500 mt-1">
            언덕길·저온 방전 없는 배달 경로 경고
          </p>
        </div>

        {/* Dark Read-Only Telemetry Card */}
        <div className="rounded-2xl border-2 border-[#111827] bg-[#111827] text-white p-4">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2 min-w-0">
              <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
                <span className={`relative inline-flex rounded-full h-2.5 w-2.5 ${bleConnected ? 'bg-[#16a34a]' : 'bg-slate-500'}`} />
              </span>
              <span className="text-xs font-bold text-slate-200 truncate">
                {bleConnected ? '센서 연결됨 (실시간)' : '센서 연결 안 됨 · 직접 입력'}
              </span>
            </div>
            <span className="text-[11px] font-mono font-bold tabular-nums text-rose-400 shrink-0 whitespace-nowrap">
              쓸 수 있는 비율 {kt.toFixed(2)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-slate-800/90 p-3">
              <div className="text-[11px] font-medium text-slate-400">남은 배터리</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums text-white mt-0.5">
                {batteryPct.toFixed(2)}%
              </div>
            </div>
            <div className="rounded-xl bg-slate-800/90 p-3">
              <div className="text-[11px] font-medium text-slate-400">배터리 온도</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums text-rose-400 leading-tight mt-0.5">
                {tempC.toFixed(1)}℃
              </div>
              <div className="text-[10px] font-semibold text-slate-300 mt-0.5 truncate">
                {getTempEnvLabel(tempC)}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onConnectBle}
            disabled={bleConnecting}
            className="mt-3 w-full min-h-[44px] py-2.5 px-4 rounded-xl border border-emerald-500/50 bg-emerald-600/20 hover:bg-emerald-600/30 disabled:opacity-60 text-emerald-300 font-bold text-xs transition flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Bluetooth className="w-4 h-4 shrink-0" />
            <span>
              {bleConnecting
                ? '기기 검색 중...'
                : bleConnected
                  ? 'BLE 연결 해제'
                  : '오토바이 센서 연결 (블루투스)'}
            </span>
          </button>

          {bleConnected && (
            <button type="button" onClick={onLevelBox} className="mt-2 w-full min-h-[44px] rounded-xl border border-slate-600 text-slate-200 font-bold text-xs cursor-pointer hover:border-white">
              평평한 곳에 두고 기울기 0° 맞추기
            </button>
          )}
          {bleMessage && (
            <p className="mt-2 text-[11px] text-rose-300 text-center font-medium leading-snug">
              {bleMessage}
            </p>
          )}

          {/* Collapsible Manual Test Drawer */}
          <div className="mt-3 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setDemoOpen((prev) => !prev)}
              aria-expanded={demoOpen}
              className="w-full min-h-[36px] flex items-center justify-between text-xs font-bold text-slate-300 hover:text-white transition cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <Settings2 className="w-3.5 h-3.5" />
                직접 입력
              </span>
              <span className="inline-flex items-center gap-1 text-[11px]">
                {demoOpen ? '닫기' : '열기'}
                {demoOpen ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </span>
            </button>

            {demoOpen && (
              <div className="mt-3 space-y-3">
                <div>
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-300 mb-1.5">
                    <label htmlFor="battery-range">남은 배터리</label>
                    <span className="font-mono font-bold tabular-nums text-white">
                      {batteryPct.toFixed(2)}%
                    </span>
                  </div>
                  <input
                    id="battery-range"
                    type="range"
                    min={0}
                    max={MAX_DEMO_BATTERY_PERCENT}
                    step={0.01}
                    value={batteryPct}
                    onChange={(e) => onChangeBattery(Number(e.target.value))}
                    className="zd-range w-full h-2"
                  />
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {TEMP_PRESETS.map((preset) => {
                    const active = tempC === preset.tempC;
                    return (
                      <button
                        key={preset.tempC}
                        type="button"
                        onClick={() => onChangeTemp(preset.tempC)}
                        className={`min-h-[44px] py-1.5 px-1.5 rounded-lg border text-[10.5px] font-bold transition leading-tight cursor-pointer ${
                          active
                            ? 'bg-rose-600/25 border-rose-400 text-rose-200'
                            : 'bg-slate-800 border-slate-600 text-slate-200 hover:border-rose-400'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Vehicle & Route Search */}
        <div className="space-y-3.5">
          <p className="text-[11px] font-semibold text-slate-600 leading-snug">
            예시 차량: {PHYSICS.battery_capacity_wh} Wh, 총 {PHYSICS.total_mass_kg} kg. 맵이 1km보다 짧아서 배터리 1% 안팎에서 결과가 갈려요.
          </p>
          <div ref={searchBoxRef} className="relative">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-bold text-slate-700">경로 검색</span>
              <span className="text-[11px] font-semibold text-slate-400">
                눌러서 장소 검색
              </span>
            </div>

            <div className="rounded-2xl border-2 border-[#111827] bg-white px-3.5 py-2 flex items-center gap-3">
              {/* Route visual rail */}
              <div className="flex flex-col items-center justify-center gap-1 shrink-0 py-1" aria-hidden="true">
                <span className="w-2.5 h-2.5 rounded-full bg-[#111827]" />
                <span className="w-0.5 h-6 border-l-2 border-dotted border-slate-300" />
                <span className="w-2.5 h-2.5 rounded-full bg-[#e11d48]" />
              </div>

              {/* Inputs */}
              <div className="flex-1 min-w-0 divide-y divide-slate-200">
                <div className="flex items-center gap-2 pb-2 min-h-[38px]">
                  <span className="text-[11px] font-bold text-slate-400 shrink-0">
                    출발
                  </span>
                  <input
                    id="origin-input"
                    type="text"
                    value={activeField === 'origin' ? query : nameOf(origin)}
                    placeholder="출발지 검색"
                    autoComplete="off"
                    onFocus={() => { setQuery(''); setActiveField('origin'); }}
                    onChange={(e) => {
                      setQuery(e.target.value);
                    }}
                    className="w-full text-sm font-bold text-[#111827] bg-transparent focus:outline-none truncate"
                  />
                </div>
                <div className="flex items-center gap-2 pt-2 min-h-[38px]">
                  <span className="text-[11px] font-bold text-[#e11d48] shrink-0">
                    도착
                  </span>
                  <input
                    id="dest-input"
                    type="text"
                    value={activeField === 'dest' ? query : nameOf(dest)}
                    placeholder="도착지 검색"
                    autoComplete="off"
                    onFocus={() => { setQuery(''); setActiveField('dest'); }}
                    onChange={(e) => {
                      setQuery(e.target.value);
                    }}
                    className="w-full text-sm font-bold text-[#111827] bg-transparent focus:outline-none truncate"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={onSwapPlaces}
                title="출발·도착 바꾸기"
                aria-label="출발지와 도착지 바꾸기"
                className="min-w-[44px] min-h-[44px] rounded-xl border-2 border-slate-200 bg-slate-50 hover:border-[#111827] hover:bg-slate-100 text-slate-700 flex items-center justify-center shrink-0 transition cursor-pointer"
              >
                <ArrowUpDown className="w-4 h-4" />
              </button>
            </div>

            {activeField && (
              <div className="absolute left-0 right-0 mt-1.5 rounded-2xl border-2 border-[#111827] bg-white shadow-xl overflow-hidden z-30">
                <div className="max-h-52 overflow-y-auto divide-y divide-slate-100">
                  {suggestionList.map((place) => (
                    <button
                      key={place.id}
                      type="button"
                      onClick={() => handleSelectPlace(place.id)}
                      className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-rose-50 transition cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5 text-xs font-bold text-[#111827]">
                        <PlaceIcon icon={place.icon} />
                        <span>{place.name}</span>
                      </span>
                      <span className="text-[11px] font-semibold text-slate-400">
                        {place.category}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Primary Actions */}
      <div className="space-y-2.5 pt-1">
        <button
          type="button"
          onClick={onGoCompare}
          disabled={origin === dest}
          className="tactile-cta w-full min-h-[52px] py-3.5 px-6 rounded-2xl border-2 border-[#111827] bg-[#fce7f3] text-[#111827] font-extrabold text-base whitespace-nowrap cursor-pointer disabled:opacity-60"
        >
          {origin === dest ? '출발과 도착을 다르게 골라 주세요' : '경로 계산'}
        </button>
        <button
          type="button"
          onClick={onGoCamera}
          className="w-full min-h-[44px] rounded-2xl border-2 border-[#111827] bg-white text-xs font-extrabold hover:bg-slate-50 cursor-pointer"
        >
          이 휴대폰을 위치 카메라로 쓰기
        </button>
        <button
          type="button"
          onClick={onGoVerify}
          className="w-full min-h-[40px] py-1.5 text-xs font-bold text-slate-600 underline underline-offset-4 hover:text-[#e11d48] transition cursor-pointer"
        >
          이 계산 믿어도 되나요?
        </button>
      </div>
    </div>
  );
}
