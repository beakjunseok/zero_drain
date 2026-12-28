import {Camera} from 'lucide-react';
import {useBoxCamera} from '../hooks/useBoxCamera';
import type {BoxPosition} from '../lib/zeroDrain';

/** 카메라 영상과 마커 인식 상태. 상자를 찾을 때마다 onBox를 부른다. */
export function BoxCamera({onBox}: {onBox: (box: BoxPosition) => void}) {
  const {videoRef, running, message, status, start, stop} = useBoxCamera(onBox);
  const steps = [
    {done: status.calibrated, text: status.calibrated ? '맵 찾음' : `맵 모서리 ${status.cornersSeen}/4`},
    {done: status.box !== null, text: status.box ? '상자 찾음' : '상자 안 보임'},
  ];
  return (
    <div className="rounded-2xl border-2 border-[#111827] bg-[#111827] p-2 space-y-2">
      <video ref={videoRef} playsInline muted className={`w-full rounded-xl bg-black ${running ? '' : 'hidden'}`} />
      {running && (
        <div className="grid grid-cols-2 gap-2" role="status">
          {steps.map((step, i) => (
            <div key={i} className={`rounded-lg py-2 text-center text-xs font-extrabold ${step.done ? 'bg-[#15803d] text-white' : 'bg-slate-700 text-slate-100'}`}>{step.text}</div>
          ))}
        </div>
      )}
      {message && <p role="alert" className="text-xs font-semibold text-rose-300 text-center px-2">{message}</p>}
      <button type="button" onClick={running ? stop : start} className="w-full min-h-[44px] rounded-xl bg-white text-[#111827] text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer">
        <Camera className="w-4 h-4" />{running ? '카메라 끄기' : '카메라 켜기'}
      </button>
    </div>
  );
}
