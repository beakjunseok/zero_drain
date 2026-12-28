import {AlertTriangle, CheckCircle2} from 'lucide-react';
import {getKT, nameOf, pathMeters, type Decision, type TripPlan} from '../lib/zeroDrain';
import {EnergyBar} from './EnergyBar';
import {RouteMap} from './RouteMap';
import {ScreenHeader} from './ScreenHeader';

interface CompareScreenProps {
  origin: string;
  dest: string;
  tempC: number;
  decision: Decision;
  viaStation: boolean;
  onChangeViaStation: (via: boolean) => void;
  onStartDrive: (plan: TripPlan) => void;
  onBack: () => void;
}

function bannerOf(decision: Decision): string {
  const station = decision.chosen?.station.name;
  switch (decision.status) {
    case 'ok': return '최단경로로 끝까지 갈 수 있어요';
    case 'swap': return decision.reason === 'after' ? `배달은 되지만 그 뒤가 모자라요 → ${station} 먼저` : `배터리가 모자라요 → ${station} 먼저`;
    case 'emergency': return '여유가 없어요. 출발 전에 배터리를 바꾸세요';
    case 'impossible': return '어느 교환소에도 갈 수 없어요. 출발하지 마세요';
    default: return '이어진 길이 없어요';
  }
}

export function CompareScreen({origin, dest, tempC, decision, viaStation, onChangeViaStation, onStartDrive, onBack}: CompareScreenProps) {
  const {route, afterDelivery, needWh, availableWh, chosen, swapPath, status} = decision;
  const via = viaStation && !!chosen && !!swapPath;
  const path = via ? swapPath : route.path;
  const isGood = status === 'ok' || via;
  const cardClass = (active: boolean) => `w-full text-left rounded-xl border-2 p-3.5 transition cursor-pointer ${active ? 'border-[#e11d48] bg-rose-50/50' : 'border-[#111827] bg-white hover:bg-slate-50'}`;

  return (
    <div className="space-y-4">
      <ScreenHeader title="경로 비교" onBack={onBack} />
      <div className="grid gap-4 lg:grid-cols-[3fr_2fr] lg:grid-rows-[auto_1fr] lg:gap-x-6">
        <div role="status" className={`lg:col-start-2 rounded-xl border-2 px-3.5 py-2.5 text-xs font-extrabold flex items-center justify-center gap-1.5 text-center ${isGood ? 'border-[#16a34a] bg-emerald-50 text-[#15803d]' : 'border-[#e11d48] bg-rose-50 text-[#e11d48]'}`}>
          {isGood ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
          <span>{via ? `${chosen.station.name}에서 배터리를 바꾸고 가요` : bannerOf(decision)}</span>
        </div>
        <div className="min-w-0 lg:col-start-1 lg:row-start-1 lg:row-span-2">
          <RouteMap origin={origin} dest={dest} path={path} dimmedPath={via ? route.path : undefined} />
        </div>

        <div className="min-w-0 space-y-4 lg:col-start-2">
        <div className="space-y-2.5">
          <button type="button" aria-pressed={!via} onClick={() => onChangeViaStation(false)} className={cardClass(!via)}>
            <div className="flex justify-between gap-2 text-xs font-extrabold tabular-nums">
              <span>최단경로 {Math.round(route.meters)} m</span>
              <span className="text-[#e11d48] whitespace-nowrap">필요 {needWh.toFixed(1)} Wh</span>
            </div>
            <div className="text-xs font-medium text-slate-600 mt-1">
              {route.path.map(nameOf).join(' → ')} · 오르막 {route.climbMeters.toFixed(0)} m
              <br />({route.energyWh.toFixed(1)} + 도착 뒤 {afterDelivery.station.name}까지 {afterDelivery.energyWh.toFixed(1)}) × 1.1
            </div>
          </button>
          {chosen && swapPath && (
            <button type="button" aria-pressed={via} onClick={() => onChangeViaStation(true)} className={cardClass(via)}>
              <div className="flex justify-between gap-2 text-xs font-extrabold tabular-nums">
                <span>{chosen.station.name} 거쳐 가기 {Math.round(pathMeters(swapPath))} m</span>
                <span className="text-[#15803d] whitespace-nowrap">+{Math.round(pathMeters(swapPath) - route.meters)} m</span>
              </div>
              <div className="text-xs font-medium text-slate-600 mt-1">
                {chosen.onRoute ? '가는 길에 있는 교환소' : '지금 갈 수 있는 교환소 중 가장 가까운 곳'} · 교환소까지 {(chosen.energyWh * 1.1).toFixed(1)} Wh 필요
              </div>
            </button>
          )}
        </div>

        <div className="rounded-xl border-2 border-[#111827] bg-white p-3.5">
          <EnergyBar label="꺼내 쓸 수 있는 양" usableWh={availableWh} needWh={via ? chosen.energyWh * 1.1 : needWh} />
          <div className="text-xs text-slate-600 font-medium mt-2">{tempC.toFixed(0)}℃에서 쓸 수 있는 비율 {getKT(tempC).toFixed(2)} · 차량 값은 예시</div>
        </div>
      <button type="button" disabled={status === 'impossible' || status === 'emergency'} onClick={() => onStartDrive({path, stationId: via ? chosen.station.id : null})} className="tactile-cta w-full min-h-[52px] py-3.5 px-6 rounded-2xl border-2 border-[#111827] bg-[#fce7f3] text-[#111827] font-extrabold text-base disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer">
        이 경로로 출발
      </button>
        </div>
      </div>
    </div>
  );
}
