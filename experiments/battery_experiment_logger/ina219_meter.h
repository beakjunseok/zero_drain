#pragma once
#include <Wire.h>
#include "config.h"

/** INA219를 라이브러리 없이 읽는다. 셀 전압 = 버스 전압(VIN-) + 션트 전압. */
class Ina219Meter {
 public:
  float volts = 0, amps = 0;

  /** 16V 범위, 션트 ±160mV, 128회 평균, 연속 측정. 값을 되읽어 연결을 확인한다. */
  bool begin() {
    Wire.beginTransmission(INA219_ADDRESS);
    Wire.write(0x00);
    Wire.write(SETTING >> 8);
    Wire.write(SETTING & 0xFF);
    uint16_t readBack = 0;
    connected_ = Wire.endTransmission() == 0 && readRegister(0x00, readBack) && readBack == SETTING;
    return connected_;
  }

  /** 새 값을 읽으면 true. 통신이 실패하면 connected()가 false가 된다. */
  bool read() {
    uint16_t shunt = 0, bus = 0;
    connected_ = readRegister(0x01, shunt) && readRegister(0x02, bus);
    if (!connected_) return false;
    const float shuntVolts = static_cast<int16_t>(shunt) * 0.00001f;
    volts = (bus >> 3) * 0.004f + shuntVolts;
    amps = shuntVolts / SHUNT_OHM;
    return true;
  }

  bool connected() const { return connected_; }

 private:
  static constexpr uint16_t SETTING = 0x17FF;
  bool connected_ = false;

  static bool readRegister(uint8_t address, uint16_t& value) {
    Wire.beginTransmission(INA219_ADDRESS);
    Wire.write(address);
    if (Wire.endTransmission() != 0 || Wire.requestFrom(INA219_ADDRESS, static_cast<uint8_t>(2)) != 2) return false;
    value = Wire.read() << 8;
    value |= Wire.read();
    return true;
  }
};
