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
  gatt?: BleServerLike;
}

interface NavigatorWithBluetooth extends Navigator {
  bluetooth?: {
    requestDevice: (options: {
      filters: Array<{ name: string }>;
      optionalServices: string[];
    }) => Promise<BleDeviceLike>;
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

export function useEsp32Ble(onData: (payload: BleTelemetryPayload) => void, onPosition: (box: BoxPosition) => void) {
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const onDataRef = useRef(onData);
  const onPositionRef = useRef(onPosition);
  const relayRef = useRef<BleCharacteristicLike | null>(null);
  const writingRef = useRef(false);
  const deviceRef = useRef<BleDeviceLike | null>(null);
  const charRef = useRef<BleCharacteristicLike | null>(null);
  const listenerRef = useRef<((ev: Event) => void) | null>(null);

  useEffect(() => {
    onDataRef.current = onData;
    onPositionRef.current = onPosition;
  }, [onData, onPosition]);

  const disconnect = useCallback(() => {
    if (charRef.current && listenerRef.current) {
      charRef.current.removeEventListener('characteristicvaluechanged', listenerRef.current);
    }
    if (deviceRef.current?.gatt?.connected && deviceRef.current.gatt.disconnect) {
      deviceRef.current.gatt.disconnect();
    }
    deviceRef.current = null;
    charRef.current = null;
    relayRef.current = null;
    listenerRef.current = null;
    setConnected(false);
    setMessage(null);
  }, []);

  useEffect(() => disconnect, [disconnect]);

  const connect = useCallback(async () => {
    setMessage(null);

    if (connected) {
      disconnect();
      return;
    }

    const nav = navigator as NavigatorWithBluetooth;
    if (!nav.bluetooth) {
      setMessage(
        '이 브라우저는 블루투스 연결을 지원하지 않아요. 노트북이나 안드로이드의 크롬에서 열어 주세요.',
      );
      return;
    }

    try {
      setConnecting(true);
      const device = await nav.bluetooth.requestDevice({
        filters: [{ name: BLE_DEVICE_NAME }],
        optionalServices: [BLE_SERVICE_UUID],
      });

      if (!device.gatt) {
        throw new Error('GATT server unavailable');
      }

      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(BLE_SERVICE_UUID);
      const characteristic = await service.getCharacteristic(BLE_CHAR_UUID);

      await characteristic.startNotifications();
      const handleChanged = (event: Event) => {
        const target = event.target as BleCharacteristicLike | null;
        if (!target?.value) return;
        const raw = new TextDecoder().decode(target.value);
        onDataRef.current(parseTelemetry(raw));
      };

      characteristic.addEventListener('characteristicvaluechanged', handleChanged);
      device.addEventListener('gattserverdisconnected', () => {
        relayRef.current = null;
        setConnected(false);
        setMessage('센서 연결이 끊겼어요. 다시 연결하거나 직접 입력하세요.');
      });

      const relay = await service.getCharacteristic(BLE_RELAY_UUID);
      await relay.startNotifications();
      relay.addEventListener('characteristicvaluechanged', (event) => {
        const value = (event.target as BleCharacteristicLike).value;
        const box = value && parsePosition(new TextDecoder().decode(value));
        if (box) onPositionRef.current(box);
      });
      relayRef.current = relay;

      deviceRef.current = device;
      charRef.current = characteristic;
      listenerRef.current = handleChanged;
      setConnected(true);
    } catch {
      setMessage(
        '센서를 찾지 못했어요. 상자 전원을 확인하고 다시 눌러 주세요.',
      );
    } finally {
      setConnecting(false);
    }
  }, [connected, disconnect]);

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

  return { connected, connecting, message, connect, disconnect, sendPosition, levelBox };
}
