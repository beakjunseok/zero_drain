/**
 * Zero Drain 상자 펌웨어: 배터리 온도와 기울기를 블루투스로 웹에 보낸다.
 * 메시지는 "온도,기울기"(예: 4.2,6.8). 고장 난 센서의 칸은 비운다.
 * 휴대폰 카메라가 찾은 상자 위치를 받아 노트북 화면으로 전달하는 일도 한다.
 */
#include "battery_temp.h"
#include "ble_link.h"
#include "config.h"
#include "tilt_sensor.h"

void setup() {
  Serial.begin(115200);
  beginTiltSensor();
  beginBatteryTemperature();
  beginBleLink();
}

/** 메시지는 20바이트를 넘지 않아야 블루투스 알림 하나에 들어간다. */
void sendTelemetry() {
  float celsius = 0, tiltDegrees = 0;
  const String temperatureText = readBatteryTemperature(celsius) ? String(celsius, 1) : "";
  const String tiltText = readTiltDegrees(tiltDegrees) ? String(tiltDegrees, 1) : "";
  const String message = temperatureText + "," + tiltText;
  sendToWeb(message.c_str());

  static uint32_t lastPrintMs = 0;
  if (millis() - lastPrintMs >= 1000) {
    lastPrintMs = millis();
    Serial.println(message);
  }
}

void loop() {
  updateTiltSensor();
  updateBatteryTemperature();
  updateBleRelay();
  if (takeLevelRequest()) restartLeveling();
  static uint32_t lastSendMs = 0;
  if (millis() - lastSendMs >= SEND_PERIOD_MS) {
    lastSendMs = millis();
    sendTelemetry();
  }
}
