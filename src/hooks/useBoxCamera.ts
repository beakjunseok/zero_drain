import {useCallback, useEffect, useRef, useState} from 'react';
import camera from '../config/camera.json';
import type {BoxPosition} from '../lib/zeroDrain';
import {createBoxTracker} from '../vision/boxTracker.js';

export interface CameraStatus { cornersSeen: number; calibrated: boolean; box: BoxPosition | null }

function messageOf(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError') return '카메라 권한이 꺼져 있어요. 주소창 왼쪽 버튼에서 카메라를 허용해 주세요.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return '쓸 수 있는 카메라가 없어요.';
  if (name === 'NotReadableError') return '다른 앱이 카메라를 쓰고 있어요. 그 앱을 닫고 다시 켜 주세요.';
  return '카메라를 켜지 못했어요. 크롬에서 https 주소로 열었는지 확인해 주세요.';
}

const CAMERA_CHOICE_KEY = 'zero-drain-camera';

/** 저장소를 막아 둔 브라우저에서도 카메라는 켜지도록 실패를 넘긴다. */
export function readCameraChoice(): string {
  try { return localStorage.getItem(CAMERA_CHOICE_KEY) ?? ''; } catch { return ''; }
}
function saveCameraChoice(deviceId: string) {
  try { localStorage.setItem(CAMERA_CHOICE_KEY, deviceId); } catch { /* 다음에 다시 고르면 된다 */ }
}

/** 고른 카메라를 연다. 그 카메라가 빠져 있으면 기본 카메라로 연다. */
async function openCamera(deviceId: string): Promise<MediaStream> {
  const size = {width: {ideal: 1920}, height: {ideal: 1080}};
  const openDefault = () => navigator.mediaDevices.getUserMedia({audio: false, video: {...size, facingMode: {ideal: 'environment'}}});
  if (!deviceId) return openDefault();
  try {
    return await navigator.mediaDevices.getUserMedia({audio: false, video: {...size, deviceId: {exact: deviceId}}});
  } catch (error) {
    if (error instanceof DOMException && (error.name === 'OverconstrainedError' || error.name === 'NotFoundError')) return openDefault();
    throw error;
  }
}

/** 카메라를 켜고 정해진 간격마다 상자 위치를 찾아 onBox로 알려 준다. */
export function useBoxCamera(onBox: (box: BoxPosition) => void) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  // 켜는 도중에 끄거나 다른 카메라를 고르면, 늦게 열린 앞의 카메라를 버리기 위한 번호
  const requestRef = useRef(0);
  const onBoxRef = useRef(onBox);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [status, setStatus] = useState<CameraStatus>({cornersSeen: 0, calibrated: false, box: null});
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [cameraId, setCameraId] = useState('');
  onBoxRef.current = onBox;

  const stop = useCallback(() => {
    requestRef.current++;
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    setRunning(false);
    setStatus({cornersSeen: 0, calibrated: false, box: null});
  }, []);

  const start = useCallback(async (deviceId = readCameraChoice()) => {
    stop();
    setMessage(null);
    const request = requestRef.current;
    try {
      const stream = await openCamera(deviceId);
      if (request !== requestRef.current || !videoRef.current) return stream.getTracks().forEach(track => track.stop());
      streamRef.current = stream;
      stream.getVideoTracks()[0].addEventListener('ended', () => { stop(); setMessage('카메라가 꺼졌어요. 다시 켜 주세요.'); });
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      setRunning(true);
      setCameraId(stream.getVideoTracks()[0].getSettings().deviceId ?? '');
      // 카메라 이름은 권한을 받은 뒤에만 보인다
      const devices = await navigator.mediaDevices.enumerateDevices();
      setCameras(devices.filter(device => device.kind === 'videoinput'));
    } catch (error) {
      if (request !== requestRef.current) return;
      stop();
      setMessage(messageOf(error));
    }
  }, [stop]);

  const chooseCamera = useCallback((deviceId: string) => {
    saveCameraChoice(deviceId);
    void start(deviceId);
  }, [start]);

  useEffect(() => stop, [stop]);

  useEffect(() => {
    if (!running) return;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', {willReadFrequently: true});
    const detect = createBoxTracker(camera.camera_height_mm);
    let smooth: BoxPosition | null = null;
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (!context || !video?.videoWidth) return;
      const width = Math.min(camera.processing_width_px, video.videoWidth);
      const height = Math.round(video.videoHeight * width / video.videoWidth);
      if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, {width, height});
      context.drawImage(video, 0, 0, width, height);
      const result: CameraStatus = detect(context.getImageData(0, 0, width, height));
      if (result.box) {
        const keep: number = smooth ? camera.smoothing : 0;
        smooth = {
          x: result.box.x * (1 - keep) + (smooth?.x ?? 0) * keep,
          y: result.box.y * (1 - keep) + (smooth?.y ?? 0) * keep,
          headingDeg: result.box.headingDeg,
        };
        onBoxRef.current(smooth);
      }
      setStatus(result);
    }, camera.detection_period_ms);
    // 거치해 둔 휴대폰 화면이 꺼지면 카메라도 멈추므로 켜 둔다(지원하지 않는 브라우저는 그냥 넘어간다)
    let wakeLock: WakeLockSentinel | null = null;
    navigator.wakeLock?.request('screen').then(lock => { wakeLock = lock; }).catch(() => {});
    return () => { window.clearInterval(timer); wakeLock?.release().catch(() => {}); };
  }, [running]);

  return {videoRef, running, message, status, cameras, cameraId, start, stop, chooseCamera};
}
