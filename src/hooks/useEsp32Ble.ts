import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BLE_CHAR_UUID,
  BLE_DEVICE_NAME,
  BLE_RELAY_UUID,
  BLE_SERVICE_UUID,
  type BoxPosition,
} from '../lib/zeroDrain';

interface BleCharacteristicLike extends EventTarget {
  value?: DataView;
  startNotifications: () => Promise<BleCharacteristicLike>;
  writeValueWithResponse: (value: BufferSource) => Promise<void>;
}

interface BleServiceLike {
  getCharacteristic: (uuid: string) => Promise<BleCharacteristicLike>;
}

interface BleServerLike {
  connected?: boolean;
  connect: () => Promise<BleServerLike>;
  disconnect?: () => void;
  getPrimaryService: (uuid: string) => Promise<BleServiceLike>;
}

interface BleDeviceLike extends EventTarget {
  name?: string;
  gatt?: BleServerLike;
}

interface NavigatorWithBluetooth extends Navigator {
  bluetooth?: {
    requestDevice: (options: {
      filters: Array<{ name: string }>;
      optionalServices: string[];
    }) => Promise<BleDeviceLike>;
    /** 전에 허락한 기기 목록. 아직 지원하지 않는 크롬도 있다. */
    getDevices?: () => Promise<BleDeviceLike[]>;
  };
}

export interface BleTelemetryPayload {
  tempC: number | null;
  slopeDeg: number | null;
}

/** 상자 메시지는 "온도,기울기"(예: 4.2,6.8). 센서 고장이면 그 칸이 비어 온다. */
export function parseTelemetry(raw: string): BleTelemetryPayload {
  const [tempC = null, slopeDeg = null] = raw.split(',').map((part) => {
    const text = part.trim();
    return text !== '' && Number.isFinite(Number(text)) ? Number(text) : null;
  });
  return { tempC, slopeDeg };
}

/** 휴대폰이 보낸 위치 "x,y,방향"(예: 285,385,90). 모양이 다르면 null. */
export function parsePosition(raw: string): BoxPosition | null {
  const values = raw.split(',').map(Number);
  if (values.length !== 3 || !values.every(Number.isFinite)) return null;
  return { x: values[0], y: values[1], headingDeg: values[2] };
}

const RECONNECT_DELAY_MS = 1500;
const CONNECT_TIMEOUT_MS = 10_000;
/** 새로고침한 뒤에는 이만큼만 시도하고, 안 되면 버튼으로 고르게 한다. */
const RESTORE_ATTEMPTS = 3;

const sleep = (ms: number) => new Promise<void>(resolve => { window.setTimeout(resolve, ms); });

/** 상자가 꺼져 있으면 연결 시도가 끝없이 기다리므로, 시간이 지나면 끊고 실패로 본다. */
async function connectWithTimeout(gatt: BleServerLike): Promise<BleServerLike> {
  let timer = 0;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = window.setTimeout(() => { gatt.disconnect?.(); reject(new Error('connect timeout')); }, CONNECT_TIMEOUT_MS);
  });
  try { return await Promise.race([gatt.connect(), timeout]); } finally { window.clearTimeout(timer); }
}

export function useEsp32Ble(onData: (payload: BleTelemetryPayload) => void, onPosition: (box: BoxPosition) => void, autoRestore: boolean) {
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const onDataRef = useRef(onData);
  const onPositionRef = useRef(onPosition);
  const relayRef = useRef<BleCharacteristicLike | null>(null);
  const writingRef = useRef(false);
  const deviceRef = useRef<BleDeviceLike | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  // 직접 끊거나 다른 상자를 고르면 번호가 바뀌고, 앞의 연결 시도와 알림은 버려진다
  const sessionRef = useRef(0);

  useEffect(() => {
    onDataRef.current = onData;
    onPositionRef.current = onPosition;
  }, [onData, onPosition]);

  const disconnect = useCallback(() => {
    sessionRef.current++;
    deviceRef.current?.gatt?.disconnect?.();
    deviceRef.current = null;
    relayRef.current = null;
    setConnected(false);
    setReconnecting(false);
    setMessage(null);
  }, []);

  useEffect(() => disconnect, [disconnect]);

  /** 상자에 붙어 온도·기울기와 위치 알림을 켠다. 다시 연결할 때도 처음부터 새로 받아야 한다. */
  const openSession = useCallback(async (device: BleDeviceLike, session: number) => {
    if (!device.gatt) throw new Error('GATT server unavailable');
    const server = await connectWithTimeout(device.gatt);
    if (session !== sessionRef.current) { device.gatt.disconnect?.(); return; }
    const service = await server.getPrimaryService(BLE_SERVICE_UUID);
    const subscribe = async (uuid: string, onText: (text: string) => void) => {
      const characteristic = await service.getCharacteristic(uuid);
      characteristic.addEventListener('characteristicvaluechanged', event => {
        const value = (event.target as BleCharacteristicLike).value;
        if (value && session === sessionRef.current) onText(new TextDecoder().decode(value));
      });
      await characteristic.startNotifications();
      return characteristic;
    };
    await subscribe(BLE_CHAR_UUID, text => onDataRef.current(parseTelemetry(text)));
    const relay = await subscribe(BLE_RELAY_UUID, text => {
      const box = parsePosition(text);
      if (box) onPositionRef.current(box);
    });
    if (session !== sessionRef.current) return;
    if (!device.gatt.connected) throw new Error('disconnected while subscribing');
    relayRef.current = relay;
    setConnected(true);
    setReconnecting(false);
    setMessage(null);
  }, []);

  /** 상자가 다시 켜지거나 가까워질 때까지 되풀이해 연결한다. */
  const keepTrying = useCallback(async (device: BleDeviceLike, session: number, attempts = Infinity) => {
    setReconnecting(true);
    for (let attempt = 0; attempt < attempts; attempt++) {
      if (session !== sessionRef.current) return;
      try { return await openSession(device, session); } catch { await sleep(RECONNECT_DELAY_MS); }
    }
    if (session !== sessionRef.current) return;
    setReconnecting(false);
    setMessage('상자를 찾지 못했어요. 연결 버튼을 눌러 주세요.');
  }, [openSession]);

  /** 이 상자를 쓰기 시작한다. 끊기면 스스로 다시 연결하도록 지켜본다. */
  const adopt = useCallback((device: BleDeviceLike) => {
    const session = ++sessionRef.current;
    deviceRef.current = device;
    device.addEventListener('gattserverdisconnected', () => {
      // 연결 도중에 끊긴 것은 keepTrying이 이미 다시 시도하고 있다
      if (session !== sessionRef.current || !relayRef.current) return;
      relayRef.current = null;
      setConnected(false);
      setMessage('상자와 연결이 끊겨 다시 연결하는 중이에요. 상자 전원을 확인해 주세요.');
      void keepTrying(device, session);
    });
    return session;
  }, [keepTrying]);

  /** 새로고침한 뒤, 전에 허락한 상자가 있으면 버튼 없이 연결한다(지원하는 크롬에서만). */
  useEffect(() => {
    const bluetooth = (navigator as NavigatorWithBluetooth).bluetooth;
    if (!autoRestore || deviceRef.current || !bluetooth?.getDevices) return;
    const before = sessionRef.current;
    bluetooth.getDevices().then(devices => {
      const device = devices.find(item => item.name === BLE_DEVICE_NAME);
      if (!device || before !== sessionRef.current) return;
      void keepTrying(device, adopt(device), RESTORE_ATTEMPTS);
    }).catch(() => {});
  }, [autoRestore, adopt, keepTrying]);

  const connect = useCallback(async () => {
    setMessage(null);
    if (connected) { disconnect(); return; }

    const nav = navigator as NavigatorWithBluetooth;
    if (!nav.bluetooth) {
      setMessage('이 브라우저는 블루투스 연결을 지원하지 않아요. 노트북이나 안드로이드의 크롬에서 열어 주세요.');
      return;
    }
    disconnect();
    setConnecting(true);
    let session = sessionRef.current;
    try {
      const device = await nav.bluetooth.requestDevice({filters: [{name: BLE_DEVICE_NAME}], optionalServices: [BLE_SERVICE_UUID]});
      session = adopt(device);
      await openSession(device, session);
    } catch {
      if (session !== sessionRef.current) return;
      disconnect();
      setMessage('센서를 찾지 못했어요. 상자 전원을 확인하고 다시 눌러 주세요.');
    } finally {
      setConnecting(false);
    }
  }, [connected, disconnect, adopt, openSession]);

  /** 블루투스는 한 번에 하나만 쓸 수 있어, 앞의 쓰기가 끝나지 않았으면 이번 것은 버린다. */
  const write = useCallback(async (text: string) => {
    if (!relayRef.current || writingRef.current) return false;
    writingRef.current = true;
    try {
      await relayRef.current.writeValueWithResponse(new TextEncoder().encode(text));
      return true;
    } catch {
      return false;
    } finally {
      writingRef.current = false;
    }
  }, []);

  const sendPosition = useCallback((box: BoxPosition) => write([box.x, box.y, box.headingDeg].map(Math.round).join(',')), [write]);
  /** 상자를 평평한 곳에 두고 부르면 그 자세가 기울기 0도가 된다. */
  const levelBox = useCallback(() => write('level'), [write]);

  return { connected, connecting, reconnecting, message, connect, disconnect, sendPosition, levelBox };
}
