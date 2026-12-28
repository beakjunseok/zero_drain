import {Bluetooth} from 'lucide-react';
import type {BoxPosition} from '../lib/zeroDrain';
import {BoxCamera} from './BoxCamera';
import {ScreenHeader} from './ScreenHeader';

interface CameraScreenProps {
  bleConnected: boolean;
  bleConnecting: boolean;
  bleMessage: string | null;
  onConnectBle: () => void;
  onBox: (box: BoxPosition) => void;
  onBack: () => void;
}

/** 맵 위에 거치한 휴대폰용 화면. 찾은 위치를 상자(ESP32)로 보내면 상자가 노트북에 전달한다. */
export function CameraScreen({bleConnected, bleConnecting, bleMessage, onConnectBle, onBox, onBack}: CameraScreenProps) {
  return (
    <div className="space-y-4 w-full max-w-2xl mx-auto">
      <ScreenHeader title="위치 카메라" onBack={onBack} />
      <button type="button" onClick={onConnectBle} disabled={bleConnecting} className={`w-full min-h-[48px] rounded-2xl border-2 border-[#111827] text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 ${bleConnected ? 'bg-emerald-100' : 'bg-[#fce7f3]'}`}>
        <Bluetooth className="w-4 h-4" />{bleConnecting ? '상자 찾는 중...' : bleConnected ? '상자에 연결됨 (누르면 해제)' : '1. 상자에 연결'}
      </button>
      {bleMessage && <p role="alert" className="text-xs font-semibold text-[#be123c] text-center">{bleMessage}</p>}
      <BoxCamera onBox={onBox} />
      <ol className="text-xs text-slate-700 leading-relaxed list-decimal pl-5 space-y-1">
        <li>상자에 연결하고 카메라를 켜요.</li>
        <li>휴대폰을 맵 가운데 위 약 1.2 m에 가로로 고정해요. 네 모서리 마커가 모두 보여야 해요.</li>
        <li>노트북에서 주행을 시작하고 "카메라"를 골라요.</li>
      </ol>
    </div>
  );
}
