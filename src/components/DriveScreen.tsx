import {useState, type ReactNode} from 'react';
import {describePlace, getKT, nameOf, type BoxPosition, type DriveState, type TripPlan} from '../lib/zeroDrain';
import {withDirection} from '../lib/voiceMessages';
import {BoxCamera} from './BoxCamera';
import {PhoneInvite} from './PhoneInvite';
import {EnergyBar} from './EnergyBar';
import {RouteMap} from './RouteMap';

interface DriveScreenProps {
  plan: TripPlan;
  state: DriveState;
  tempC: number;
  sensorSlopeDeg: number | null;
  sensorConnected: boolean;
  bleConnecting: boolean;
  bleReconnecting: boolean;
  bleMessage: string | null;
  onConnectBle: () => void;
  /** 상자가 출발지에 놓여 주행이 시작됐는지 */
  atStart: boolean;
  box: BoxPosition | null;
  alertDismissed: boolean;
  onBox: (box: BoxPosition) => void;
  tempSource: 'sensor' | 'manual';
  demoControls: ReactNode;
  onReroute: () => void;
  onDismissAlert: () => void;
  onOpenEndModal: () => void;
  phone: {code: string; ready: boolean; stream: MediaStream | null; message: string | null};
}

const slopeText = (degrees: number) => `${Math.abs(degrees).toFixed(1)}° ${degrees > 0.5 ? '↑' : degrees < -0.5 ? '↓' : '→'}`;

export function DriveScreen({plan, state, tempC, sensorSlopeDeg, sensorConnected, bleConnecting, bleReconnecting, bleMessage, onConnectBle, atStart, box, alertDismissed, onBox, tempSource, demoControls, onReroute, onDismissAlert, onOpenEndModal, phone}: DriveScreenProps) {
  const chosen = state.reroute?.chosen;
  const [videoRunning, setVideoRunning] = useState(false);
  const [useOwnCamera, setUseOwnCamera] = useState(false);
  const place = box && describePlace(box);
  const startName = nameOf(plan.path[0]);
  const guide = !box ? ((phone.stream || useOwnCamera) && videoRunning ? '상자를 찾는 중이에요. 네 모서리 마커와 상자 윗면이 모두 보여야 해요.' : '휴대폰 카메라를 연결하면 상자 위치가 맵에 나와요.')
    : !atStart ? `상자를 ${startName}에 놓으면 주행을 시작해요.` : null;
  const cell = 'rounded-2xl border-2 border-[#111827] bg-white p-3 text-center';
  const choice = 'min-h-[44px] py-2 rounded-xl border-2 border-[#111827] text-xs font-extrabold transition cursor-pointer';

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-extrabold">{state.arrived ? `${nameOf(plan.path[plan.path.length - 1])} 도착` : '주행 중'}</h2>
        <button type="button" onClick={onOpenEndModal} className="min-h-[44px] px-4 rounded-xl border-2 border-[#111827] bg-white hover:bg-rose-50 text-xs font-extrabold cursor-pointer">주행 끝</button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[3fr_2fr] lg:grid-rows-[auto_1fr] lg:gap-x-6">
      <div className="min-w-0 space-y-4 lg:col-start-2">
      {state.isShort && !state.arrived && !alertDismissed && (
        <div role="alert" className="rounded-2xl border-2 border-[#e11d48] bg-rose-50 p-3.5 text-center space-y-2.5">
          <div className="text-xs font-extrabold text-[#e11d48]">배터리가 모자라요</div>
          <div className="text-xs font-semibold text-slate-700">
            {chosen ? `${nameOf(state.nextNode)}에서 ${withDirection(chosen.station.name)} 바꿀까요? 거기서 ${Math.round(chosen.meters)} m예요.` : '바꿔 갈 수 있는 교환소가 없어요. 안전한 곳에 멈추세요.'}
          </div>
          <div className={`grid gap-2.5 ${chosen ? 'grid-cols-2' : ''}`}>
            {chosen && <button type="button" onClick={onReroute} className={`${choice} bg-[#fce7f3] hover:bg-[#fbcfe8]`}>바꾸기</button>}
            <button type="button" onClick={onDismissAlert} className={`${choice} bg-white hover:bg-slate-100`}>{chosen ? '그대로' : '확인'}</button>
          </div>
        </div>
      )}
      {plan.stationId && (
        <div role="status" className="rounded-xl border-2 border-[#16a34a] bg-emerald-50 px-3.5 py-2.5 text-center text-xs font-extrabold text-[#15803d]">
          {state.swapped ? `${nameOf(plan.stationId)}에서 배터리를 바꿨어요` : `${withDirection(nameOf(plan.stationId))} 가는 중`}
        </div>
      )}

      </div>

      <div className="min-w-0 space-y-3 lg:col-start-1 lg:row-start-1 lg:row-span-2">
      <RouteMap origin={plan.path[0]} dest={plan.path[plan.path.length - 1]} path={plan.path} marker={box ?? state} headingDeg={box?.headingDeg ?? state.headingDeg} />
      <div role="status" className="rounded-xl border-2 border-[#111827] bg-white px-3.5 py-2.5 text-center">
        <div className="text-sm font-extrabold">상자 위치: {place ?? '아직 못 찾음'}</div>
        {guide && <p className="text-xs font-semibold text-slate-600 mt-1">{guide}</p>}
      </div>
      </div>

      <div className="min-w-0 space-y-4 lg:col-start-2">

      <div className="rounded-2xl border-2 border-[#111827] bg-white p-3.5">
        <EnergyBar label={plan.stationId && !state.swapped ? '교환소까지' : '쓸 수 있는 양'} usableWh={state.usableWh} needWh={state.needWh} />
      </div>

      <div className="space-y-2">
      {phone.stream || useOwnCamera
        ? <BoxCamera onBox={onBox} selectable remoteStream={phone.stream} onRunningChange={setVideoRunning} />
        : <PhoneInvite code={phone.code} ready={phone.ready} message={phone.message} />}
      {!phone.stream && (
        <button type="button" onClick={() => { setUseOwnCamera(!useOwnCamera); setVideoRunning(false); }} className="w-full min-h-[44px] text-xs font-bold text-slate-600 underline cursor-pointer">{useOwnCamera ? '휴대폰 카메라 연결하기' : '노트북에 연결된 카메라 쓰기'}</button>
      )}
      </div>

      {!sensorConnected && (
        <div className="space-y-1.5">
          <button type="button" onClick={onConnectBle} disabled={bleConnecting} className={`${choice} w-full bg-[#fce7f3] hover:bg-[#fbcfe8] disabled:opacity-60`}>{bleConnecting ? '상자 찾는 중...' : bleReconnecting ? '다시 연결하는 중... (누르면 직접 고르기)' : '상자 연결 (블루투스)'}</button>
          {bleMessage && <p role="alert" className="text-xs font-semibold text-[#be123c] text-center">{bleMessage}</p>}
        </div>
      )}
      <div className="grid grid-cols-3 gap-2.5 tabular-nums">
        <div className={cell}>
          <div className="text-xs font-bold text-slate-600">맵 설계 경사</div>
          <div className="text-base font-extrabold mt-1">{slopeText(state.slopeDeg)}</div>
        </div>
        <div className={cell}>
          <div className="text-xs font-bold text-slate-600">센서 기울기</div>
          <div className="text-base font-extrabold mt-1">{sensorConnected && sensorSlopeDeg !== null ? slopeText(sensorSlopeDeg) : sensorConnected ? '센서 오류' : bleReconnecting ? '연결 중' : '연결 안 됨'}</div>
        </div>
        <div className={cell}>
          <div className="text-xs font-bold text-slate-600">{tempSource === 'sensor' ? '센서 온도' : '조절한 온도'}</div>
          <div className="text-base font-extrabold text-[#e11d48] mt-1">{tempC.toFixed(1)}℃</div>
          <div className="text-xs font-bold text-slate-600">비율 {getKT(tempC).toFixed(2)}</div>
        </div>
      </div>


      {demoControls}
      </div>
      </div>
    </div>
  );
}
