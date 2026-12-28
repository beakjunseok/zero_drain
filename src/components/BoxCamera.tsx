import {useEffect} from 'react';
import {Camera} from 'lucide-react';
import {readCameraChoice, useBoxCamera} from '../hooks/useBoxCamera';
import type {BoxPosition} from '../lib/zeroDrain';

interface BoxCameraProps {
  onBox: (box: BoxPosition) => void;
  /** 노트북처럼 카메라가 여러 개일 때 고르게 한다. 한 번 고른 카메라는 다음부터 바로 켜진다. */
  selectable?: boolean;
  onRunningChange?: (running: boolean) => void;
  /** 휴대폰이 보낸 영상. 있으면 이 기기의 카메라 대신 보여 준다. */
  remoteStream?: MediaStream | null;
}

/** 카메라 영상과 마커 인식 상태. 상자를 찾을 때마다 onBox를 부른다. */
export function BoxCamera({onBox, selectable = false, onRunningChange, remoteStream = null}: BoxCameraProps) {
  const {videoRef, running, message, status, cameras, cameraId, start, stop, chooseCamera, showStream} = useBoxCamera(onBox);
  useEffect(() => {
    if (remoteStream) { void showStream(remoteStream); return stop; }
    if (selectable && readCameraChoice()) void start();
  }, [remoteStream, selectable, start, stop, showStream]);
  useEffect(() => { onRunningChange?.(running); }, [running, onRunningChange]);
  const steps = [
    {done: status.calibrated, text: status.calibrated ? '맵 찾음' : `맵 모서리 ${status.cornersSeen}/4`},
    {done: status.box !== null, text: status.box ? '상자 찾음' : status.boxSeen ? '상자 보임 · 맵 필요' : '상자 안 보임'},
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
      {selectable && !remoteStream && running && cameras.length > 1 && (
        <label className="flex items-center gap-2 text-xs font-bold text-white">
          <span className="shrink-0">쓸 카메라</span>
          <select value={cameraId} onChange={event => chooseCamera(event.target.value)} className="min-w-0 flex-1 min-h-[44px] rounded-xl bg-white text-[#111827] px-3">
            {cameras.map((device, i) => <option key={device.deviceId} value={device.deviceId}>{device.label || `카메라 ${i + 1}`}</option>)}
          </select>
        </label>
      )}
      {message && <p role="alert" className="text-xs font-semibold text-rose-300 text-center px-2">{message}</p>}
      {!remoteStream && <button type="button" onClick={() => { if (running) stop(); else void start(); }} className="w-full min-h-[44px] rounded-xl bg-white text-[#111827] text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer">
        <Camera className="w-4 h-4" />{running ? '카메라 끄기' : '카메라 켜기'}
      </button>}
    </div>
  );
}
