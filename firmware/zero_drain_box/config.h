#pragma once
#include <Arduino.h>

// 핀: MPU-6050은 I2C, DS18B20 모듈은 DAT 한 줄
constexpr int PIN_I2C_SDA = 21;
constexpr int PIN_I2C_SCL = 22;
constexpr int PIN_BATTERY_TEMP = 4;

// 웹(src/lib/zeroDrain.ts)과 같은 값이어야 연결된다
constexpr char BLE_DEVICE_NAME[] = "ZeroDrain-ESP32";
constexpr char BLE_SERVICE_UUID[] = "4fafc201-1fb5-459e-8fcc-c5c9c331914b";
constexpr char BLE_CHARACTERISTIC_UUID[] = "beb5483e-36e1-4688-b7f5-ea07361b26a8";
// 휴대폰이 쓴 상자 위치를 노트북에 전달하는 통로. 기울기 0점 명령도 여기로 받는다
constexpr char BLE_RELAY_UUID[] = "beb5483f-36e1-4688-b7f5-ea07361b26a8";

constexpr uint32_t TILT_PERIOD_MS = 20;
constexpr uint32_t TEMPERATURE_PERIOD_MS = 1000;
constexpr uint32_t SEND_PERIOD_MS = 100;
constexpr uint32_t SENSOR_RETRY_MS = 5000;

// 센서의 X축이 상자 앞뒤 방향이면 true, Y축이면 false. 오르막에서 음수가 나오면 FORWARD_SIGN을 -1로
constexpr bool FORWARD_IS_X_AXIS = false;
constexpr float FORWARD_SIGN = -1.0f;
constexpr float GYRO_WEIGHT = 0.98f;
// 전원을 켠 뒤 이 횟수만큼 평균 낸 각도를 0도로 삼는다. 상자를 평평한 곳에 두고 켤 것
constexpr int LEVEL_SAMPLE_COUNT = 50;
