import {useEffect, useState} from 'react';
import type {MediaConnection} from 'peerjs';
import {createPeer, phoneLinkMessage, randomCode, roomId} from '../lib/phoneLink';

const RETRY_MS = 3000;

/** 노트북 쪽. enabled가 되면 번호를 만들고 기다리다가, 휴대폰이 보낸 영상을 stream으로 준다. */
export function usePhoneVideo(enabled: boolean) {
  const [code, setCode] = useState(randomCode);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const peer = createPeer(roomId(code));
    let current: MediaConnection | null = null;
    let retry = 0;
    peer.on('open', () => { setReady(true); setMessage(null); });
    // 서버와 끊겨도 받던 영상은 계속 나온다. 휴대폰이 다시 들어올 수 있게 서버에만 다시 붙는다
    peer.on('disconnected', () => { if (!peer.destroyed) retry = window.setTimeout(() => { if (!peer.destroyed && peer.disconnected) peer.reconnect(); }, RETRY_MS); });
    peer.on('error', error => {
      if (error.type === 'unavailable-id') { setCode(randomCode()); return; }
      setMessage(phoneLinkMessage(error.type));
      if (peer.destroyed) retry = window.setTimeout(() => setAttempt(count => count + 1), RETRY_MS);
    });
    peer.on('call', call => {
      const previous = current;
      current = call;
      previous?.close();
      call.on('stream', received => { if (current === call) setStream(received); });
      call.on('close', () => { if (current === call) { current = null; setStream(null); } });
      call.answer();
    });
    return () => { window.clearTimeout(retry); current = null; peer.destroy(); setReady(false); setStream(null); };
  }, [enabled, code, attempt]);

  return {code, ready, stream, message};
}
