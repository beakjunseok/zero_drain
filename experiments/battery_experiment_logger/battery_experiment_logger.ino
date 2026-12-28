/**
 * 18650 내부 저항 실험 기록기. 셀 온도를 재고, 측정할 때를 알려 주고, 결과를 CSV로 출력한다.
 * 전압·전류는 INA219, 온도는 DS18B20으로 읽는다. ESP32는 USB로만 켠다.
 * 셀(+)→VIN+, VIN-→4.7Ω→악어클립→셀(-). 셀(-)는 INA219 GND와도 잇는다.
 * 라이브러리: OneWire, DallasTemperature. 보드: ESP32 Dev Module. 시리얼 모니터: 115200, 새 줄(NL).
 */
#include <OneWire.h>
#include <DallasTemperature.h>
#include "config.h"
#include "stability_tracker.h"
#include "load_pulse.h"
#include "ina219_meter.h"

struct Condition { const char* id; const char* label; float minimumC; float maximumC; };
const Condition CONDITIONS[] = {
  {"room", "실내", 10, 35}, {"ice_pack", "아이스팩", 0, 10}, {"freezer", "냉동실", -40, 0},
  {"hot_pack", "핫팩", 35, 40}, {"room_repeat", "다시 실내", 10, 35},
};
constexpr int CONDITION_COUNT = sizeof(CONDITIONS) / sizeof(CONDITIONS[0]);
constexpr int HOT_PACK_INDEX = 3;

struct PilotRow { int condition; int minute; float temperature; };
struct TrialRow { int condition; int trial; float before; float after; float v1; float v2; float deltaAmps; bool stable; };
enum class TrialStep { Idle, Pulse, WaitAfterTemperature };

constexpr int MAX_PILOT_ROWS = 900, MAX_TRIAL_ROWS = 100;
PilotRow pilotRows[MAX_PILOT_ROWS];
TrialRow trialRows[MAX_TRIAL_ROWS];
int pilotCount = 0, trialCount = 0;
int trialsDone[CONDITION_COUNT] = {};

OneWire oneWire(TEMPERATURE_PIN);
DallasTemperature sensors(&oneWire);
StabilityTracker tracker;
Ina219Meter meter;
LoadPulse pulse;

int condition = -1;
float temperature = NAN;
bool sensorFound = false, firstReadDone = false, hotPackNoticeShown = false;
unsigned long temperatureRequestedAt = 0, conditionStartedAt = 0, lastStabilityAt = 0, lastPilotAt = 0, lastAlarmAt = 0;
unsigned long meterReadAt = 0, meterRetryAt = 0;

TrialStep trialStep = TrialStep::Idle;
TrialRow currentTrial;
unsigned long trialStepAt = 0, restStartedAt = 0;
bool resting = false;
String inputLine;

void printHelp() {
  Serial.println("\n[명령] 1 실내  2 아이스팩  3 냉동실  4 핫팩  5 다시 실내  (셀을 그 조건에 둔 순간 입력)");
  Serial.println("       m 측정 시작   x 측정 취소   s 지금 값 보기");
  Serial.println("       p 결과 전체 출력   h 도움말\n");
}

void startCondition(int index) {
  if (trialStep != TrialStep::Idle) { Serial.println("측정 중입니다. 끝날 때까지 기다리거나 x로 취소하세요."); return; }
  condition = index;
  tracker.reset();
  hotPackNoticeShown = false;
  conditionStartedAt = lastStabilityAt = millis();
  lastPilotAt = millis() - PILOT_LOG_MS;
  Serial.printf("\n== %s 시작. 셀 온도를 1분마다 기록합니다. ==\n", CONDITIONS[index].label);
}

/** DS18B20을 멈추지 않고 읽는다. -127(끊김)과 85(변환 전 초기값)는 버린다. */
bool pollTemperature() {
  if (millis() - temperatureRequestedAt < TEMPERATURE_PERIOD_MS) return false;
  const float value = sensors.getTempCByIndex(0);
  const bool valid = value > -55 && value < 84.9f;
  if (valid != sensorFound || !firstReadDone) {
    firstReadDone = true;
    Serial.println(valid ? "온도 센서 연결됨" : "★ 온도 센서를 못 읽습니다. DAT=GPIO4, VCC=3V3, GND를 확인하세요.");
    if (!valid) tracker.clearSamples();
  }
  sensorFound = valid;
  temperature = valid ? value : NAN;
  if (!valid) sensors.begin();
  sensors.setWaitForConversion(false);
  sensors.requestTemperatures();
  temperatureRequestedAt = millis();
  return valid;
}

void checkHeat() {
  if (condition == HOT_PACK_INDEX && !hotPackNoticeShown && temperature >= REMOVE_HOT_PACK_C) {
    hotPackNoticeShown = true;
    Serial.printf("★ %.1f℃: 핫팩을 빼세요. 감싼 것은 그대로 둡니다.\n", temperature);
  }
  if (temperature < 35) hotPackNoticeShown = false;
  if (temperature < WARNING_C || millis() - lastAlarmAt < 5000) return;
  lastAlarmAt = millis();
  Serial.printf(temperature >= DANGER_C ? "★★★ %.1f℃ 위험! 핫팩을 떼고 실험을 멈추세요.\n" : "★ %.1f℃: 40℃를 넘었습니다. 핫팩을 떼세요.\n", temperature);
}

void announce(StabilityEvent event) {
  switch (event) {
    case StabilityEvent::BecameStable:
      Serial.printf(">> %d분 동안 0.5℃ 이하로 변했습니다. %d분 더 지켜봅니다.\n", tracker.windowMinutes(), CONFIRM_MINUTES); break;
    case StabilityEvent::Confirmed:
      Serial.printf(">> 확인 끝! 기준 %d분이 맞습니다. m을 입력해 측정하세요.\n", tracker.windowMinutes()); break;
    case StabilityEvent::ConfirmFailed:
      Serial.printf(">> 지켜보는 동안 다시 변했습니다. 기준을 %d분으로 하여 다시 확인합니다. (기록할 것)\n", tracker.windowMinutes()); break;
    case StabilityEvent::LostStability:
      Serial.println(">> 온도가 다시 변합니다. 안정될 때까지 기다리세요."); break;
    default: break;
  }
}

void updateStability() {
  if (condition < 0 || isnan(temperature) || millis() - lastStabilityAt < STABILITY_SAMPLE_MS) return;
  lastStabilityAt = millis();
  const Condition& target = CONDITIONS[condition];
  if (temperature < target.minimumC || temperature > target.maximumC) { tracker.clearSamples(); return; }
  announce(tracker.add(temperature));
}

void logPilot() {
  if (condition < 0 || isnan(temperature) || millis() - lastPilotAt < PILOT_LOG_MS) return;
  lastPilotAt = millis();
  const int minute = (millis() - conditionStartedAt + 500) / 60000;
  if (pilotCount < MAX_PILOT_ROWS) pilotRows[pilotCount++] = {condition, minute, temperature};
  else Serial.println("★ 온도 기록 공간이 찼습니다. p로 출력해 저장한 뒤 다시 켜세요.");
  const Condition& target = CONDITIONS[condition];
  Serial.printf("%s %3d분  %.2f℃", target.label, minute, temperature);
  if (temperature < target.minimumC || temperature > target.maximumC)
    Serial.printf("  (목표 %.0f~%.0f℃ 밖)", target.minimumC, target.maximumC);
  else if (tracker.windowFilled()) Serial.printf("  최근 %d분 변화 %.2f℃", tracker.windowMinutes(), tracker.range());
  Serial.println();
}

void startTrial() {
  if (condition < 0) { Serial.println("먼저 1~5로 조건을 고르세요."); return; }
  if (trialStep != TrialStep::Idle) { Serial.println("이미 측정 중입니다."); return; }
  if (isnan(temperature)) { Serial.println("★ 온도를 읽지 못해 측정할 수 없습니다."); return; }
  if (!meter.connected()) { Serial.println("★ INA219를 읽지 못해 측정할 수 없습니다."); return; }
  if (meter.amps >= RELEASED_A) { Serial.println("★ 이미 전류가 흐릅니다. 저항을 먼저 떼세요."); return; }
  if (meter.volts < CELL_MIN_V || meter.volts > CELL_MAX_V) {
    Serial.printf("★ 전압이 %.3fV입니다. 셀 1개가 아니거나 연결이 잘못됐습니다.\n", meter.volts); return;
  }
  if (temperature >= WARNING_C) { Serial.println("★ 셀이 너무 뜨겁습니다. 식힌 뒤 재세요."); return; }
  if (trialCount >= MAX_TRIAL_ROWS) { Serial.println("★ 기록 공간이 찼습니다. p로 출력해 저장하세요."); return; }
  if (resting) { Serial.printf("아직 쉬는 시간입니다. %lu초 남음\n", (REST_MS - (millis() - restStartedAt)) / 1000 + 1); return; }
  const bool stable = tracker.phase() == StabilityPhase::Ready;
  if (!stable) Serial.println("※ 온도 안정 확인이 끝나지 않았습니다. stable=0으로 기록합니다. 취소는 x");
  currentTrial = {condition, trialsDone[condition] + 1, temperature, NAN, 0, 0, 0, stable};
  pulse.begin(millis());
  trialStep = TrialStep::Pulse;
  Serial.printf("[%s %d번] 2초쯤 기다렸다가 저항을 연결하세요. 떼라고 할 때까지 붙입니다.\n", CONDITIONS[condition].label, currentTrial.trial);
}

void startRest() { resting = true; restStartedAt = millis(); }

void abortTrial(const char* reason) {
  Serial.printf("★ %s 이번 값은 버립니다. 저항을 떼고 1분 뒤 m으로 다시 하세요.\n", reason);
  trialStep = TrialStep::Idle;
  startRest();
}

void handlePulse(PulseEvent event) {
  switch (event) {
    case PulseEvent::Connected: currentTrial.before = temperature; Serial.println("연결됨. 그대로 붙이고 있으세요..."); break;
    case PulseEvent::Captured: Serial.println(">>> 지금 떼세요! <<<"); break;
    case PulseEvent::Overtime: Serial.println("★★★ 아직 전류가 흐릅니다. 바로 떼세요!"); break;
    case PulseEvent::Released: trialStep = TrialStep::WaitAfterTemperature; trialStepAt = millis(); break;
    case PulseEvent::ContactBroken: abortTrial("재는 도중 접촉이 떨어졌습니다."); break;
    case PulseEvent::NoBaseline: abortTrial("너무 빨리 연결해 V1을 재지 못했습니다."); break;
    case PulseEvent::Timeout: abortTrial("30초 동안 연결되지 않았습니다."); break;
    default: break;
  }
}

/** INA219를 읽는다. 끊기면 재던 값을 버리고 5초마다 다시 연결한다. */
void pollMeter() {
  if (!meter.connected()) {
    if (millis() - meterRetryAt < 5000) return;
    meterRetryAt = millis();
    Serial.println(meter.begin() ? "INA219 연결됨" : "★ INA219를 못 찾습니다. VCC=3V3, SDA=GPIO21, SCL=GPIO22, GND를 확인하세요.");
    return;
  }
  if (millis() - meterReadAt < METER_PERIOD_MS) return;
  meterReadAt = millis();
  if (!meter.read()) {
    if (trialStep == TrialStep::Pulse) abortTrial("INA219 연결이 끊겼습니다.");
    return;
  }
  if (trialStep == TrialStep::Pulse) handlePulse(pulse.add(millis(), meter.volts, meter.amps));
  else if (meter.amps >= CONNECTED_A && millis() - lastAlarmAt >= 2000) {
    lastAlarmAt = millis();
    Serial.println("★★★ 측정 중이 아닌데 전류가 흐릅니다. 저항을 떼세요!");
  }
}

void saveTrial() {
  currentTrial.after = temperature;
  currentTrial.v1 = pulse.v1;
  currentTrial.v2 = pulse.v2;
  currentTrial.deltaAmps = pulse.i2 - pulse.i1;
  const VoltageCheck check = checkVoltages(pulse.v1, pulse.v2);
  if (check != VoltageCheck::Ok) {
    abortTrial(check == VoltageCheck::NoDrop ? "전압이 떨어지지 않았습니다. 배선을 확인하세요." : "셀 1개의 전압 범위가 아닙니다.");
    return;
  }
  trialRows[trialCount++] = currentTrial;
  trialsDone[condition]++;
  trialStep = TrialStep::Idle;
  startRest();
  Serial.printf("저장: V1 %.3fV, V2 %.3fV, 전류 %.3fA, %.2f℃ → %.2f℃, R = %.4f Ω (%d/%d번)\n", currentTrial.v1, currentTrial.v2,
                currentTrial.deltaAmps, currentTrial.before, currentTrial.after,
                (currentTrial.v1 - currentTrial.v2) / currentTrial.deltaAmps, trialsDone[condition], TRIALS_PER_CONDITION);
  const float seenLoadOhm = pulse.v2 / pulse.i2 - SHUNT_OHM;
  if (fabsf(seenLoadOhm / NOMINAL_LOAD_OHM - 1) > LOAD_TOLERANCE)
    Serial.printf("※ 저항이 %.2fΩ으로 보입니다. 4.7Ω과 차이가 크니 클립 접촉을 확인하세요.\n", seenLoadOhm);
  if (trialsDone[condition] == TRIALS_PER_CONDITION) Serial.println("이 조건은 끝났습니다. p로 출력해 복사해 두고 다음 조건으로 가세요.");
}

/** 뗀 뒤 2초가 지나 새로 읽은 온도로 저장한다. 센서가 10초 넘게 끊기면 버린다. */
void updateTrial(bool freshTemperature) {
  if (trialStep == TrialStep::WaitAfterTemperature) {
    const unsigned long elapsed = millis() - trialStepAt;
    if (elapsed >= 2000 && freshTemperature) saveTrial();
    else if (elapsed >= 10000) abortTrial("온도를 읽지 못했습니다.");
  }
  if (resting && millis() - restStartedAt >= REST_MS) {
    resting = false;
    Serial.println("1분 쉬었습니다. m으로 다음 측정을 할 수 있습니다.");
  }
}

void printStatus() {
  Serial.printf("온도 %.2f℃, 전압 %.3fV, 전류 %.3fA%s\n", temperature, meter.volts, meter.amps, meter.connected() ? "" : " (INA219 끊김)");
}

void printResults() {
  Serial.println("\n--- battery_temperature_pilot.csv ---\ncondition,elapsed_min,temp_c");
  for (int i = 0; i < pilotCount; i++)
    Serial.printf("%s,%d,%.2f\n", CONDITIONS[pilotRows[i].condition].id, pilotRows[i].minute, pilotRows[i].temperature);
  Serial.println("\n--- battery_internal_resistance.csv ---\ncondition,trial,temp_c,temp_after_c,v1,v2,delta_v,delta_i,r_ohm,stable");
  for (int i = 0; i < trialCount; i++) {
    const TrialRow& row = trialRows[i];
    const float deltaVolts = row.v1 - row.v2;
    Serial.printf("%s,%d,%.2f,%.2f,%.4f,%.4f,%.4f,%.4f,%.4f,%d\n", CONDITIONS[row.condition].id, row.trial, row.before, row.after,
                  row.v1, row.v2, deltaVolts, row.deltaAmps, deltaVolts / row.deltaAmps, row.stable);
  }
  Serial.println("--- 끝. 전원을 끄면 지워지니 복사해 저장하세요. ---\n");
}

void cancelTrial() {
  if (trialStep == TrialStep::Idle) return;
  startRest();
  trialStep = TrialStep::Idle;
  Serial.println("이번 측정을 취소했습니다. 저항을 떼었는지 확인하고, 취소한 이유를 적어 두세요.");
}

void handleCommand(String line) {
  line.trim();
  if (line.isEmpty()) return;
  const char command = line[0];
  if (command >= '1' && command < '1' + CONDITION_COUNT && line.length() == 1) startCondition(command - '1');
  else if (command == 'm') startTrial();
  else if (command == 's') printStatus();
  else if (command == 'x') cancelTrial();
  else if (command == 'p') printResults();
  else printHelp();
}

void readSerial() {
  while (Serial.available()) {
    const char character = Serial.read();
    if (character == '\n' || character == '\r') { handleCommand(inputLine); inputLine = ""; }
    else if (inputLine.length() < 60) inputLine += character;
  }
}

void setup() {
  Serial.begin(SERIAL_BAUD);
  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);
  if (!meter.begin()) Serial.println("★ INA219를 못 찾습니다. 5초마다 다시 찾습니다.");
  sensors.begin();
  sensors.setWaitForConversion(false);
  sensors.requestTemperatures();
  temperatureRequestedAt = millis();
  Serial.println("\nZero Drain 배터리 실험 기록기");
  printHelp();
}

void loop() {
  readSerial();
  pollMeter();
  const bool freshTemperature = pollTemperature();
  if (freshTemperature) {
    checkHeat();
    updateStability();
    logPilot();
  }
  updateTrial(freshTemperature);
}
