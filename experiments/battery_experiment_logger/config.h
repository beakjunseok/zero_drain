#pragma once
#include <stdint.h>
// 실험 설정값. 숫자를 바꿀 때는 이 파일만 고친다.

constexpr int TEMPERATURE_PIN = 4;                     // DS18B20 모듈 DAT. VCC는 반드시 3V3
constexpr unsigned long SERIAL_BAUD = 115200;

constexpr int I2C_SDA_PIN = 21, I2C_SCL_PIN = 22;
constexpr uint8_t INA219_ADDRESS = 0x40;
constexpr float SHUNT_OHM = 0.1f;                      // INA219 모듈의 R100 저항
constexpr unsigned long METER_PERIOD_MS = 150;         // 전압·전류 변환 시간(약 137ms)보다 길어야 함

constexpr float NOMINAL_LOAD_OHM = 4.7f;               // 잰 저항과 크게 다르면 접촉 불량으로 보고 알린다
constexpr float LOAD_TOLERANCE = 0.15f;
constexpr float CONNECTED_A = 0.2f, RELEASED_A = 0.02f;
constexpr unsigned long CONNECT_TIMEOUT_MS = 30000;
constexpr unsigned long LOAD_AVERAGE_FROM_MS = 1500;   // 연결 뒤 1.5~2초의 평균을 V2로 쓴다
constexpr unsigned long LOAD_READ_MS = 2000;
constexpr unsigned long LOAD_LIMIT_MS = 3000;
constexpr unsigned long REST_MS = 60000;               // 측정 사이 쉬는 시간
constexpr int TRIALS_PER_CONDITION = 5;

constexpr unsigned long TEMPERATURE_PERIOD_MS = 1000;  // DS18B20 12비트 변환(750ms)보다 길어야 함
constexpr unsigned long STABILITY_SAMPLE_MS = 10000;
constexpr unsigned long PILOT_LOG_MS = 60000;
constexpr float STABLE_RANGE_C = 0.5f;
constexpr int FIRST_WINDOW_MINUTES = 5;
constexpr int EXTENDED_WINDOW_MINUTES = 10;
constexpr int CONFIRM_MINUTES = 10;

constexpr float REMOVE_HOT_PACK_C = 37.0f;
constexpr float WARNING_C = 40.0f;
constexpr float DANGER_C = 45.0f;

// 셀 1개의 정상 범위. 벗어나면 잘못 적었거나 2구 직렬 홀더로 잰 것이다.
constexpr float CELL_MIN_V = 2.5f;
constexpr float CELL_MAX_V = 4.3f;
