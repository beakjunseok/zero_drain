#include "battery_temp.h"
#include "config.h"
#include <DallasTemperature.h>
#include <OneWire.h>

namespace {
constexpr float POWER_ON_VALUE = 85.0f;  // 변환 전에 읽으면 나오는 값이라 버린다
OneWire oneWire(PIN_BATTERY_TEMP);
DallasTemperature sensors(&oneWire);
bool sensorFound = false;
bool valueReady = false;
float latestCelsius = 0;
uint32_t lastReadMs = 0, lastRetryMs = 0;

void findSensor() {
  sensors.begin();
  sensorFound = sensors.getDeviceCount() > 0;
  sensors.setWaitForConversion(false);
  if (sensorFound) sensors.requestTemperatures();
  lastReadMs = millis();
}
}

void beginBatteryTemperature() {
  findSensor();
  Serial.println(sensorFound ? "DS18B20 찾음" : "DS18B20 없음: DAT(4)·VCC(3V3)·GND 확인");
}

/** 1초마다 지난번에 요청한 값을 읽고 다음 변환을 요청한다. 변환을 기다리지 않는다. */
void updateBatteryTemperature() {
  const uint32_t now = millis();
  if (!sensorFound) {
    if (now - lastRetryMs >= SENSOR_RETRY_MS) {
      lastRetryMs = now;
      findSensor();
    }
    return;
  }
  if (now - lastReadMs < TEMPERATURE_PERIOD_MS) return;
  lastReadMs = now;
  const float celsius = sensors.getTempCByIndex(0);
  if (celsius <= DEVICE_DISCONNECTED_C) {
    sensorFound = valueReady = false;
    lastRetryMs = now;
    return;
  }
  if (celsius != POWER_ON_VALUE) {
    latestCelsius = celsius;
    valueReady = true;
  }
  sensors.requestTemperatures();
}

bool readBatteryTemperature(float &celsius) {
  celsius = latestCelsius;
  return valueReady;
}
