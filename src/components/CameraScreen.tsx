import {useState} from 'react';
import {Bluetooth} from 'lucide-react';
import {usePhoneSender} from '../hooks/usePhoneSender';
import type {BoxPosition} from '../lib/zeroDrain';
import {BoxCamera} from './BoxCamera';
import {ScreenHeader} from './ScreenHeader';

interface CameraScreenProps {
  initialCode: string;
  bleConnected: boolean;
  bleConnecting: boolean;
  bleMessage: string | null;
  onConnectBle: () => void;
  onBox: (box: BoxPosition) => void;
  onBack: () => void;
}

/** 맵 위에 거치한 휴대폰용 화면. 노트북에 영상을 보낸다. 인터넷이 없을 때만 아래 블루투스 방식을 쓴다: 찾은 위치를 상자(ESP32)로 보내면 상자가 노트북에 전달한다. */
export function CameraScreen({initialCode, bleConnected, bleConnecting, bleMessage, onConnectBle, onBox, onBack}: CameraScreenProps) {
  const [code, setCode] = useState(initialCode);
  const {videoRef, state, message, start, stop} = usePhoneSender();
  return (
    <div className="space-y-4 w-full max-w-2xl mx-auto">
      <ScreenHeader title="위치 카메라" onBack={onBack} />
      <form onSubmit={event => { event.preventDefault(); if (state === 'off') void start(code); else stop(); }} className="rounded-2xl border-2 border-[#111827] bg-white p-4 space-y-3">
        <label className="block text-sm font-extrabold">노트북에 나온 번호 6자리
          <input value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} disabled={state !== 'off'} inputMode="numeric" autoComplete="off" className="mt-2 w-full min-h-[48px] rounded-xl border-2 border-[#111827] px-3 text-lg font-extrabold tabular-nums text-center" />
        </label>
        <button type="submit" disabled={state === 'off' && code.length !== 6} className={`w-full min-h-[52px] rounded-2xl border-2 border-[#111827] text-sm font-extrabold cursor-pointer disabled:opacity-50 ${state === 'sending' ? 'bg-emerald-100' : 'bg-[#fce7f3]'}`}>
          {state === 'off' ? '노트북에 영상 보내기' : state === 'connecting' ? '연결하는 중... (누르면 취소)' : '보내는 중 (누르면 멈춤)'}
        </button>
        {message && <p role="alert" className="text-xs font-semibold text-[#be123c] text-center">{message}</p>}
        <video ref={videoRef} playsInline muted className={`w-full rounded-xl bg-black ${state === 'off' ? 'hidden' : ''}`} />
        <p className="text-xs text-slate-700">휴대폰을 맵 가운데 위 약 1.2 m에 가로로 고정하고, 네 모서리 마커가 모두 보이게 하세요.</p>
      </form>
      <details className="text-xs font-bold text-slate-600">
      <summary className="min-h-[44px] flex items-center cursor-pointer">영상 없이 위치만 블루투스로 보내기</summary>
      <div className="space-y-3">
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
      </details>
    </div>
  );
}
