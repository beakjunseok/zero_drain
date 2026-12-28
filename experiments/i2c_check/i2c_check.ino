/**
 * INA219 연결 점검. 3초마다 두 신호선의 전압 상태와 I2C 주소를 찾아 원인을 알려 준다.
 * 배터리 셀과 저항은 떼고 USB만 연결한다. 시리얼 모니터: 115200.
 */
#include <Wire.h>

constexpr int SDA_PIN = 21, SCL_PIN = 22;
constexpr uint8_t EXPECTED_ADDRESS = 0x40;
constexpr unsigned long CHECK_PERIOD_MS = 3000;
unsigned long lastCheckAt = 0;

/** 모듈의 풀업 저항이 약한 내부 풀다운을 이기면 HIGH. 선이 끊겼거나 모듈에 전원이 없으면 LOW. */
bool isPulledUp(int pin) {
  pinMode(pin, INPUT_PULLDOWN);
  delayMicroseconds(500);
  return digitalRead(pin) == HIGH;
}

/** 응답한 장치 수를 돌려주고, INA219 주소가 있으면 expectedFound를 true로 바꾼다. */
int scan(int sdaPin, int sclPin, bool& expectedFound) {
  int found = 0;
  Wire.begin(sdaPin, sclPin, 100000);
  Wire.setTimeOut(20);
  for (uint8_t address = 0x08; address < 0x78; address++) {
    Wire.beginTransmission(address);
    if (Wire.endTransmission() != 0) continue;
    Serial.printf("  장치 발견: 0x%02X\n", address);
    found++;
    if (address == EXPECTED_ADDRESS) expectedFound = true;
  }
  Wire.end();
  return found;
}

void check() {
  const bool sdaUp = isPulledUp(SDA_PIN), sclUp = isPulledUp(SCL_PIN);
  Serial.printf("\nGPIO21(SDA): %s, GPIO22(SCL): %s\n", sdaUp ? "HIGH" : "LOW", sclUp ? "HIGH" : "LOW");
  if (!sdaUp || !sclUp) {
    Serial.println("=> 결과 A: LOW인 선이 끊겼거나, 모듈에 전원이 안 들어갑니다. 핀 납땜, VCC, GND, 점퍼선을 확인하세요.");
    return;
  }
  bool expectedFound = false;
  if (scan(SDA_PIN, SCL_PIN, expectedFound) > 0) {
    Serial.println(expectedFound ? "=> 결과 B: INA219(0x40) 정상." : "=> 결과 C: 주소가 0x40이 아닙니다. 위 주소를 알려 주세요.");
    return;
  }
  if (scan(SCL_PIN, SDA_PIN, expectedFound) > 0) Serial.println("=> 결과 D: SDA와 SCL이 서로 바뀌었습니다. 두 선을 맞바꾸세요.");
  else Serial.println("=> 결과 E: 두 선은 HIGH인데 응답이 없습니다. GND 납땜이나 모듈 고장을 확인하세요.");
}

void setup() {
  Serial.begin(115200);
}

void loop() {
  if (millis() - lastCheckAt < CHECK_PERIOD_MS) return;
  lastCheckAt = millis();
  check();
}
