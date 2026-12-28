import {useCallback, useEffect, useRef, useState} from 'react';
import type Peer from 'peerjs';
import {createPeer, phoneLinkMessage, roomId} from '../lib/phoneLink';
import {cameraErrorMessage} from './useBoxCamera';

const MAX_BITRATE = 6_000_000;
type SendState = 'off' | 'connecting' | 'sending';

/** 휴대폰 쪽. 뒤쪽 카메라를 켜서 번호가 같은 노트북으로 영상을 보낸다. */
export function usePhoneSender() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const peerRef = useRef<Peer | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  // 연결하는 도중에 멈추면 늦게 열린 카메라를 버리기 위한 번호
  const requestRef = useRef(0);
  const [state, setState] = useState<SendState>('off');
  const [message, setMessage] = useState<string | null>(null);

  const stop = useCallback((reason: string | null = null) => {
    requestRef.current++;
    peerRef.current?.destroy();
    peerRef.current = null;
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    wakeLockRef.current?.release().catch(() => {});
    wakeLockRef.current = null;
    setState('off');
    setMessage(reason);
  }, []);

  const start = useCallback(async (code: string) => {
    stop();
    const request = requestRef.current;
    setState('connecting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: false, video: {facingMode: {ideal: 'environment'}, width: {ideal: 1920}, height: {ideal: 1080}}});
      if (request !== requestRef.current) { stream.getTracks().forEach(track => track.stop()); return; }
      streamRef.current = stream;
      const track = stream.getVideoTracks()[0];
      track.contentHint = 'detail';   // 움직임보다 마커가 선명한 것이 중요하다
      track.addEventListener('ended', () => stop('카메라가 꺼졌어요. 다시 눌러 주세요.'));
      if (videoRef.current) { videoRef.current.srcObject = stream; void videoRef.current.play().catch(() => {}); }
      navigator.wakeLock?.request('screen').then(lock => { if (request === requestRef.current) wakeLockRef.current = lock; else void lock.release(); }).catch(() => {});

      const peer = createPeer();
      peerRef.current = peer;
      peer.on('error', error => { if (peerRef.current === peer) stop(phoneLinkMessage(error.type)); });
      peer.on('open', () => {
        const call = peer.call(roomId(code), stream);
        const connection = call.peerConnection;
        connection.addEventListener('connectionstatechange', () => {
          if (peerRef.current !== peer) return;
          if (connection.connectionState === 'connected') {
            setState('sending');
            const sender = connection.getSenders().find(item => item.track?.kind === 'video');
            if (!sender) return;
            const parameters = sender.getParameters();
            parameters.degradationPreference = 'maintain-resolution';
            parameters.encodings?.forEach(encoding => { encoding.maxBitrate = MAX_BITRATE; });
            sender.setParameters(parameters).catch(() => {});
          } else if (connection.connectionState === 'failed') stop('와이파이가 연결을 막는 것 같아요. 휴대폰 핫스팟에 노트북을 연결하고 다시 눌러 주세요.');
        });
        call.on('close', () => { if (peerRef.current === peer) stop('노트북과 연결이 끊겼어요. 다시 눌러 주세요.'); });
      });
    } catch (error) {
      if (request === requestRef.current) stop(cameraErrorMessage(error));
    }
  }, [stop]);

  useEffect(() => () => stop(), [stop]);
  return {videoRef, state, message, start, stop};
}
