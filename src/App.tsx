import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { CameraScreen } from './components/CameraScreen';
import { CompareScreen } from './components/CompareScreen';
import { DemoControls } from './components/DemoControls';
import { DriveScreen } from './components/DriveScreen';
import { StartScreen } from './components/StartScreen';
import { VerifyScreen } from './components/VerifyScreen';
import { useEsp32Ble } from './hooks/useEsp32Ble';
import { usePhoneVideo } from './hooks/usePhoneVideo';
import { useVoiceGuide } from './hooks/useVoiceGuide';
import { codeFromHash } from './lib/phoneLink';
import { decisionMessage, driveMessage } from './lib/voiceMessages';
import {
  DEFAULT_VEHICLE,
  DEMO,
  batteryToWh,
  decide,
  driveStateAt,
  progressOnPath,
  type BoxPosition,
  type ScreenId,
  type TripPlan,
} from './lib/zeroDrain';

const DRIVE_TICK_MS = 100;
/** 화면에서 1초에 40m 이동(약 30km/h의 5배속). */
const DRIVE_METERS_PER_TICK = 4;
/** 이 시간 동안 새 위치가 없으면 카메라가 상자를 놓친 것으로 본다. */
const BOX_LOST_MS = 2000;

export default function App() {
  const [screen, setScreen] = useState<ScreenId>(window.location.hash.startsWith('#camera') ? 'camera' : 'start');
  const [origin, setOrigin] = useState('SHOP');
  const [dest, setDest] = useState('MALL');
  const [batteryPct, setBatteryPct] = useState(DEMO.start_battery_percent);
  const [vehicle, setVehicle] = useState(DEFAULT_VEHICLE);
  const [demoTempC, setDemoTempC] = useState(DEMO.start_temperature_c);
  const [sensorTempC, setSensorTempC] = useState<number | null>(null);
  const [preferSensorTemp, setPreferSensorTemp] = useState(true);
  const tempSource = preferSensorTemp && sensorTempC !== null ? 'sensor' : 'manual';
  const tempC = preferSensorTemp && sensorTempC !== null ? sensorTempC : demoTempC;
  const [sensorSlopeDeg, setSensorSlopeDeg] = useState<number | null>(null);
  const [viaStation, setViaStation] = useState(false);
  const [plan, setPlan] = useState<TripPlan>({ path: ['SHOP'], stationId: null });
  const [drivenMeters, setDrivenMeters] = useState(0);
  const [alertDismissed, setAlertDismissed] = useState(false);
  const [endModalOpen, setEndModalOpen] = useState(false);

  const [cameraMode, setCameraMode] = useState(false);
  const [box, setBox] = useState<BoxPosition | null>(null);
  // 한 번 카메라 모드를 켜면, 모의 주행으로 바꿔도 휴대폰 연결을 유지한다
  const [phoneWanted, setPhoneWanted] = useState(false);
  const phone = usePhoneVideo(phoneWanted);

  const ble = useEsp32Ble(useCallback((payload) => {
    if (payload.tempC !== null) setSensorTempC(payload.tempC);
    setSensorSlopeDeg(payload.slopeDeg);
  }, []), setBox);

  /** 새로 연결되면 시연용 온도 대신 센서 온도부터 보여 준다. */
  useEffect(() => { if (ble.connected) setPreferSensorTemp(true); }, [ble.connected]);

  const decision = useMemo(() => decide(origin, dest, batteryToWh(batteryPct, vehicle), tempC, vehicle), [origin, dest, batteryPct, tempC, vehicle]);
  const driveState = useMemo(() => driveStateAt(plan, batteryToWh(batteryPct, vehicle), drivenMeters, tempC, vehicle), [plan, batteryPct, drivenMeters, tempC, vehicle]);
  const waitingForChoice = driveState.isShort && !driveState.arrived && !alertDismissed;

  const voice = useVoiceGuide();
  const lastSpokenKey = useRef('');
  const spokenKeys = useRef(new Set<string>());
  const voiceMessage = useMemo(() => driveMessage(driveState, plan, waitingForChoice), [driveState, plan, waitingForChoice]);

  /** 상황이 바뀔 때만 말한다. 같은 안내를 되풀이하지 않되, 배터리 경고는 새로 뜰 때마다 말한다. */
  useEffect(() => {
    if (screen !== 'drive' || voiceMessage.key === lastSpokenKey.current) return;
    lastSpokenKey.current = voiceMessage.key;
    if (spokenKeys.current.has(voiceMessage.key) && !voiceMessage.repeatable) return;
    spokenKeys.current.add(voiceMessage.key);
    voice.speak(voiceMessage.text);
  }, [screen, voiceMessage, voice.speak]);

  /** 모의 주행. 경고가 떠 있거나 종료 확인 중이면 멈춘다. */
  useEffect(() => {
    if (screen !== 'drive' || cameraMode || driveState.arrived || waitingForChoice || endModalOpen) return;
    const timer = window.setInterval(() => setDrivenMeters((meters) => meters + DRIVE_METERS_PER_TICK), DRIVE_TICK_MS);
    return () => window.clearInterval(timer);
  }, [screen, cameraMode, driveState.arrived, waitingForChoice, endModalOpen]);

  /** 카메라 주행. 상자가 실제로 움직인 만큼만 나아가고, 뒤로 흔들린 값은 무시한다. */
  useEffect(() => {
    if (!box) return;
    if (screen === 'drive' && cameraMode) setDrivenMeters((meters) => Math.max(meters, progressOnPath(plan.path, box, meters) ?? meters));
    const timer = window.setTimeout(() => setBox(null), BOX_LOST_MS);
    return () => window.clearTimeout(timer);
  }, [box, screen, cameraMode, plan.path]);

  const handleSwapPlaces = () => {
    setOrigin(dest);
    setDest(origin);
  };

  const handleStartDrive = (nextPlan: TripPlan) => {
    lastSpokenKey.current = '';
    spokenKeys.current.clear();
    setPlan(nextPlan);
    setDrivenMeters(0);
    setAlertDismissed(false);
    setScreen('drive');
  };

  /** 지나온 길은 그대로 두고, 다음 갈림길부터 교환소를 거치는 길로 바꾼다. */
  const handleReroute = () => {
    const { reroute, nodesPassed } = driveState;
    if (!reroute?.swapPath || !reroute.chosen) return;
    setPlan({ path: [...plan.path.slice(0, nodesPassed), ...reroute.swapPath], stationId: reroute.chosen.station.id });
  };

  const handleChangeTemp = (nextTemp: number) => {
    setDemoTempC(nextTemp);
    setPreferSensorTemp(false);
    setAlertDismissed(false);
  };

  /** 주행 중에는 막대가 '지금 남은 양'이므로, 여기까지 쓴 만큼을 더해 출발할 때의 양으로 되돌린다. */
  const handleChangeBattery = (percent: number) => {
    const spentPercent = screen === 'drive' ? driveState.spentWh / vehicle.battery_capacity_wh * 100 : 0;
    setBatteryPct(percent + spentPercent);
    setAlertDismissed(false);
  };

  const handleResetDemo = () => {
    setVehicle(DEFAULT_VEHICLE);
    handleChangeTemp(DEMO.start_temperature_c);
    if (!driveState.swapped || screen !== 'drive') handleChangeBattery(DEMO.start_battery_percent);
  };

  const demoControls = (
    <DemoControls
      batteryPct={screen === 'drive' ? driveState.remainingWh / vehicle.battery_capacity_wh * 100 : batteryPct}
      tempC={tempC}
      vehicle={vehicle}
      tempSource={tempSource}
      sensorConnected={ble.connected}
      batteryAdjustable={screen !== 'drive' || !driveState.swapped}
      onChangeBattery={handleChangeBattery}
      onChangeTemp={handleChangeTemp}
      onUseSensorTemp={() => setPreferSensorTemp(true)}
      onChangeVehicle={(next) => { setVehicle(next); setAlertDismissed(false); }}
      onReset={handleResetDemo}
    />
  );

  const handleConfirmEndDrive = () => {
    setEndModalOpen(false);
    setScreen('start');
  };

  return (
    <div className="min-h-dvh bg-[#f1f5f9] text-[#111827] flex flex-col">
      <header className="bg-white border-b border-slate-200">
        <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 min-h-[48px] flex items-center justify-between text-xs font-bold text-slate-600">
          <span>Zero Drain</span>
          {voice.isSupported && screen !== 'camera' && (
            <button type="button" aria-pressed={voice.enabled} onClick={voice.toggle} className="min-h-[44px] px-2 inline-flex items-center gap-1.5 text-[#111827] cursor-pointer hover:underline">
              {voice.enabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              {voice.enabled ? (voice.hasVoice ? '음성 안내 켜짐' : '한국어 음성 없음') : '음성 안내 꺼짐'}
            </button>
          )}
          <span>팀 쿼드 코어</span>
        </div>
      </header>

      <main className="flex-1 flex flex-col w-full max-w-6xl mx-auto px-4 sm:px-6 py-4">
          {screen === 'start' && (
            <StartScreen
              batteryPct={batteryPct}
              tempC={tempC}
              origin={origin}
              dest={dest}
              bleConnected={ble.connected}
              bleConnecting={ble.connecting}
              bleMessage={ble.message}
              onConnectBle={ble.connect}
              tempSource={tempSource}
              vehicle={vehicle}
              demoControls={demoControls}
              onChangeOrigin={setOrigin}
              onChangeDest={setDest}
              onSwapPlaces={handleSwapPlaces}
              onGoCompare={() => {
                setViaStation(false);
                voice.speak(decisionMessage(decision, dest));
                setScreen('compare');
              }}
              onGoVerify={() => setScreen('verify')}
              onGoCamera={() => setScreen('camera')}
              onLevelBox={ble.levelBox}
            />
          )}
          {screen === 'compare' && (
            <CompareScreen
              origin={origin}
              dest={dest}
              tempC={tempC}
              decision={decision}
              viaStation={viaStation}
              onChangeViaStation={setViaStation}
              onStartDrive={handleStartDrive}
              onBack={() => setScreen('start')}
            />
          )}
          {screen === 'drive' && (
            <DriveScreen
              plan={plan}
              state={driveState}
              tempC={tempC}
              sensorSlopeDeg={sensorSlopeDeg}
              sensorConnected={ble.connected}
              cameraMode={cameraMode}
              box={cameraMode ? box : null}
              onChangeCameraMode={(on) => { setCameraMode(on); if (on) setPhoneWanted(true); }}
              phone={phone}
              onBox={setBox}
              alertDismissed={alertDismissed}
              tempSource={tempSource}
              demoControls={demoControls}
              onReroute={handleReroute}
              onDismissAlert={() => setAlertDismissed(true)}
              onOpenEndModal={() => setEndModalOpen(true)}
            />
          )}
          {screen === 'camera' && (
            <CameraScreen
              initialCode={codeFromHash(window.location.hash)}
              bleConnected={ble.connected}
              bleConnecting={ble.connecting}
              bleMessage={ble.message}
              onConnectBle={ble.connect}
              onBox={ble.sendPosition}
              onBack={() => setScreen('start')}
            />
          )}
          {screen === 'verify' && <VerifyScreen tempC={tempC} onBack={() => setScreen('start')} />}
      </main>

        {/* Custom Confirmation Modal */}
        {endModalOpen && (
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-5 z-50"
            role="dialog"
            aria-modal="true"
            aria-labelledby="end-modal-title"
          >
            <div className="w-full max-w-[290px] rounded-2xl border-2 border-[#111827] bg-white p-5 text-center space-y-3.5 shadow-xl">
              <div
                id="end-modal-title"
                className="text-sm font-extrabold text-[#111827]"
              >
                주행을 종료할까요?
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                시작 화면으로 돌아가며, 출발·도착 설정은 유지됩니다.
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleConfirmEndDrive}
                  className="min-h-[44px] py-2 rounded-xl border-2 border-[#111827] bg-[#fce7f3] hover:bg-[#fbcfe8] text-xs font-extrabold text-[#111827] transition cursor-pointer"
                >
                  종료
                </button>
                <button
                  type="button"
                  onClick={() => setEndModalOpen(false)}
                  className="min-h-[44px] py-2 rounded-xl border-2 border-[#111827] bg-white hover:bg-slate-100 text-xs font-extrabold text-[#111827] transition cursor-pointer"
                >
                  계속 주행
                </button>
              </div>
            </div>
          </div>
        )}
    </div>
  );
}
