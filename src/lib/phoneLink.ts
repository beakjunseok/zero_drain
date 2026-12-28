import Peer from 'peerjs';

const ROOM_PREFIX = 'zero-drain-quad-core-';
/** 영상은 휴대폰에서 노트북으로 바로 간다. PeerJS 서버는 둘이 서로를 찾는 데 쓰고, 직접 연결이 막힌 와이파이에서는 영상을 중계한다. */
export const roomId = (code: string) => ROOM_PREFIX + code;
export const createPeer = (id?: string) => (id ? new Peer(id) : new Peer());

export function randomCode(): string {
  return String(crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000);
}

/** 주소의 #camera-123456 에서 번호를 꺼낸다. 번호가 없으면 빈 글자. */
export const codeFromHash = (hash: string) => /^#camera-(\d{6})$/.exec(hash)?.[1] ?? '';

export function phoneLinkMessage(type: string): string {
  if (type === 'peer-unavailable') return '노트북을 찾지 못했어요. 노트북에서 "카메라"를 누르고 번호를 확인해 주세요.';
  if (type === 'browser-incompatible') return '이 브라우저는 영상 연결을 지원하지 않아요. 크롬에서 열어 주세요.';
  if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed') return '인터넷 연결을 확인해 주세요.';
  return '연결하지 못했어요. 다시 눌러 주세요.';
}
