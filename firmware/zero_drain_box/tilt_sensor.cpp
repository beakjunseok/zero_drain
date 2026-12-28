#include "tilt_sensor.h"
#include "config.h"
#include <Wire.h>

namespace {
constexpr uint8_t MPU_ADDRESS = 0x68;
constexpr uint8_t REGISTER_POWER = 0x6B;
constexpr uint8_t REGISTER_ACCELERATION = 0x3B;
constexpr float GYRO_LSB_PER_DEGREE = 131.0f;

bool sensorFound = false;
bool filterStarted = false;
float filteredDegrees = 0, levelSum = 0, levelDegrees = 0;
float gyroSum = 0, gyroOffset = 0;  // 멈춰 있어도 나오는 자이로 값. 빼지 않으면 각도가 한쪽으로 치우친다
int levelSamples = 0;
uint32_t lastUpdateMs = 0, lastRetryMs = 0;

/** 잠자기를 풀어 측정을 시작한다. 응답이 없으면 false. */
bool wakeSensor() {
  Wire.beginTransmission(MPU_ADDRESS);
  Wire.write(REGISTER_POWER);
  Wire.write(0);
  return Wire.endTransmission() == 0;
}

bool readRaw(int16_t (&values)[7]) {
  Wire.beginTransmission(MPU_ADDRESS);
  Wire.write(REGISTER_ACCELERATION);
  if (Wire.endTransmission(false) != 0 || Wire.requestFrom(MPU_ADDRESS, static_cast<uint8_t>(14)) != 14) return false;
  for (int16_t &value : values) {
    const int high = Wire.read();
    value = static_cast<int16_t>((high << 8) | Wire.read());
  }
  return true;
}
}

void beginTiltSensor() {
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  Wire.setTimeOut(20);
  sensorFound = wakeSensor();
  Serial.println(sensorFound ? "MPU-6050 찾음" : "MPU-6050 없음: VCC·GND·SDA(21)·SCL(22) 확인");
}

/** 상보 필터: 빠른 변화는 자이로, 느린 기준은 가속도(중력 방향)로 잡는다. */
void updateTiltSensor() {
  const uint32_t now = millis();
  if (!sensorFound) {
    if (now - lastRetryMs >= SENSOR_RETRY_MS) {
      lastRetryMs = now;
      sensorFound = wakeSensor();
      filterStarted = false;
    }
    return;
  }
  if (now - lastUpdateMs < TILT_PERIOD_MS) return;
  const float elapsedSeconds = (now - lastUpdateMs) / 1000.0f;
  lastUpdateMs = now;

  int16_t raw[7];  // 가속도 xyz, 칩 온도, 자이로 xyz
  if (!readRaw(raw) || (raw[0] == 0 && raw[1] == 0 && raw[2] == 0)) {
    sensorFound = false;
    lastRetryMs = now;
    return;
  }
  const float x = raw[0], y = raw[1], z = raw[2];
  const float upright = z >= 0 ? 1.0f : -1.0f;  // 뒤집어 붙여도 자이로 부호가 맞게
  const float gravityDegrees = degrees(FORWARD_IS_X_AXIS ? atan2f(-x, sqrtf(y * y + z * z)) : atan2f(y, sqrtf(x * x + z * z)));
  const float gyroDegreesPerSecond = ((FORWARD_IS_X_AXIS ? raw[5] : raw[4]) / GYRO_LSB_PER_DEGREE - gyroOffset) * upright;

  filteredDegrees = filterStarted
    ? GYRO_WEIGHT * (filteredDegrees + gyroDegreesPerSecond * elapsedSeconds) + (1 - GYRO_WEIGHT) * gravityDegrees
    : gravityDegrees;
  filterStarted = true;

  if (levelSamples < LEVEL_SAMPLE_COUNT) {
    levelSum += gravityDegrees;
    gyroSum += (FORWARD_IS_X_AXIS ? raw[5] : raw[4]) / GYRO_LSB_PER_DEGREE;
    if (++levelSamples == LEVEL_SAMPLE_COUNT) {
      levelDegrees = levelSum / LEVEL_SAMPLE_COUNT;
      gyroOffset = gyroSum / LEVEL_SAMPLE_COUNT;
      filterStarted = false;
    }
  }
}

void restartLeveling() {
  levelSum = gyroSum = 0;
  levelSamples = 0;
}

bool readTiltDegrees(float &result) {
  if (!sensorFound || levelSamples < LEVEL_SAMPLE_COUNT) return false;
  result = FORWARD_SIGN * (filteredDegrees - levelDegrees);
  return true;
}
