import {TEMP_PRESETS, getKT, nameOf, type DriveState, type TripPlan} from '../lib/zeroDrain';
import {EnergyBar} from './EnergyBar';
import {RouteMap} from './RouteMap';

interface DriveScreenProps {
  plan: TripPlan;
  state: DriveState;
  tempC: number;
  sensorSlopeDeg: number | null;
  sensorConnected: boolean;
  alertDismissed: boolean;
  onApplyTemp: (tempC: number) => void;
  onReroute: () => void;
  onDismissAlert: () => void;
  onOpenEndModal: () => void;
}

const slopeText = (degrees: number) => `${Math.abs(degrees).toFixed(1)}° ${degrees > 0.5 ? '↑' : degrees < -0.5 ? '↓' : '→'}`;

export function DriveScreen({plan, state, tempC, sensorSlopeDeg, sensorConnected, alertDismissed, onApplyTemp, onReroute, onDismissAlert, onOpenEndModal}: DriveScreenProps) {
  const chosen = state.reroute?.chosen;
  const cell = 'rounded-2xl border-2 border-[#111827] bg-white p-3 text-center';
  const choice = 'min-h-[44px] py-2 rounded-xl border-2 border-[#111827] text-xs font-extrabold transition cursor-pointer';

  return (
    <div className="flex flex-col flex-1 gap-3.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-extrabold">{state.arrived ? `${nameOf(plan.path[plan.path.length - 1])} 도착` : '주행 중 (모의 주행)'}</h2>
        <button type="button" onClick={onOpenEndModal} className="min-h-[44px] px-4 rounded-xl border-2 border-[#111827] bg-white hover:bg-rose-50 text-xs font-extrabold cursor-pointer">주행 끝</button>
      </div>

      {state.isShort && !state.arrived && !alertDismissed && (
        <div role="alert" className="rounded-2xl border-2 border-[#e11d48] bg-rose-50 p-3.5 text-center space-y-2.5">
          <div className="text-xs font-extrabold text-[#e11d48]">배터리가 모자라요</div>
          <div className="text-xs font-semibold text-slate-700">
            {chosen ? `${nameOf(state.nextNode)}에서 ${chosen.station.name}(으)로 바꿀까요? 거기서 ${Math.round(chosen.meters)} m예요.` : '바꿔 갈 수 있는 교환소가 없어요. 안전한 곳에 멈추세요.'}
          </div>
          <div className={`grid gap-2.5 ${chosen ? 'grid-cols-2' : ''}`}>
            {chosen && <button type="button" onClick={onReroute} className={`${choice} bg-[#fce7f3] hover:bg-[#fbcfe8]`}>바꾸기</button>}
            <button type="button" onClick={onDismissAlert} className={`${choice} bg-white hover:bg-slate-100`}>{chosen ? '그대로' : '확인'}</button>
          </div>
        </div>
      )}
      {plan.stationId && (
        <div role="status" className="rounded-xl border-2 border-[#16a34a] bg-emerald-50 px-3.5 py-2.5 text-center text-xs font-extrabold text-[#15803d]">
          {state.swapped ? `${nameOf(plan.stationId)}에서 배터리를 바꿨어요` : `${nameOf(plan.stationId)}(으)로 가는 중`}
        </div>
      )}

      <RouteMap origin={plan.path[0]} dest={plan.path[plan.path.length - 1]} path={plan.path} marker={state} />

      <div className="grid grid-cols-3 gap-2.5 tabular-nums">
        <div className={cell}>
          <div className="text-[11px] font-bold text-slate-600">맵 설계 경사</div>
          <div className="text-base font-extrabold mt-1">{slopeText(state.slopeDeg)}</div>
        </div>
        <div className={cell}>
          <div className="text-[11px] font-bold text-slate-600">센서 기울기</div>
          <div className="text-base font-extrabold mt-1">{sensorConnected && sensorSlopeDeg !== null ? slopeText(sensorSlopeDeg) : '연결 안 됨'}</div>
        </div>
        <div className={cell}>
          <div className="text-[11px] font-bold text-slate-600">온도</div>
          <div className="text-base font-extrabold text-[#e11d48] mt-1">{tempC.toFixed(1)}℃</div>
          <div className="text-[11px] font-bold text-slate-600">비율 {getKT(tempC).toFixed(2)}</div>
        </div>
      </div>

      <div className="rounded-2xl border-2 border-[#111827] bg-white p-3.5">
        <EnergyBar label={plan.stationId && !state.swapped ? '교환소까지' : '쓸 수 있는 양'} usableWh={state.usableWh} needWh={state.needWh} />
      </div>

      {!sensorConnected && (
        <div className="rounded-xl border border-slate-300 bg-slate-50 p-3">
          <div className="text-[11px] font-bold text-slate-600 mb-2">온도 바꿔 보기 (센서 없이)</div>
          <div className="grid grid-cols-3 gap-1.5">
            {TEMP_PRESETS.map(preset => (
              <button key={preset.tempC} type="button" aria-pressed={tempC === preset.tempC} onClick={() => onApplyTemp(preset.tempC)} className={`min-h-[44px] text-[11px] font-bold px-1.5 rounded-lg border leading-tight cursor-pointer ${tempC === preset.tempC ? 'border-[#e11d48] bg-rose-50 text-[#e11d48]' : 'border-slate-300 bg-white text-slate-700 hover:border-[#e11d48]'}`}>{preset.label}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
