#include "ble_link.h"
#include "config.h"
#include <BLE2902.h>
#include <BLEDevice.h>
#include <BLEServer.h>

namespace {
constexpr size_t MAX_MESSAGE_LENGTH = 20;  // 블루투스 알림 하나에 들어가는 크기
constexpr char LEVEL_COMMAND[] = "level";

BLEServer *server = nullptr;
BLECharacteristic *telemetry = nullptr;
BLECharacteristic *relay = nullptr;

// 블루투스 작업과 loop()가 함께 쓰는 값이라 잠그고 읽고 쓴다
portMUX_TYPE relayLock = portMUX_INITIALIZER_UNLOCKED;
char pendingPosition[MAX_MESSAGE_LENGTH + 1] = "";
bool levelRequested = false;

class ConnectionEvents : public BLEServerCallbacks {
  /** 노트북과 휴대폰이 함께 연결되도록, 한 대가 연결된 뒤에도 계속 광고한다. */
  void onConnect(BLEServer *) override { BLEDevice::startAdvertising(); }
  void onDisconnect(BLEServer *) override { BLEDevice::startAdvertising(); }
};

/** 위치 메시지는 "x,y,방향" 정수 세 개(예: 285,385,90)만 받는다. */
bool isPositionMessage(const String &text) {
  int commas = 0;
  for (const char letter : text) {
    if (letter == ',') commas++;
    else if (!isDigit(letter) && letter != '-') return false;
  }
  return commas == 2;
}

class RelayEvents : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *characteristic) override {
    const String text = characteristic->getValue();
    if (text.length() > MAX_MESSAGE_LENGTH) return;
    const bool isLevel = text == LEVEL_COMMAND;
    if (!isLevel && !isPositionMessage(text)) return;
    portENTER_CRITICAL(&relayLock);
    if (isLevel) levelRequested = true;
    else strlcpy(pendingPosition, text.c_str(), sizeof(pendingPosition));
    portEXIT_CRITICAL(&relayLock);
  }
};
}

void beginBleLink() {
  BLEDevice::init(BLE_DEVICE_NAME);
  server = BLEDevice::createServer();
  server->setCallbacks(new ConnectionEvents());
  BLEService *service = server->createService(BLE_SERVICE_UUID);
  telemetry = service->createCharacteristic(BLE_CHARACTERISTIC_UUID, BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
  telemetry->addDescriptor(new BLE2902());
  relay = service->createCharacteristic(BLE_RELAY_UUID, BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_NOTIFY);
  relay->addDescriptor(new BLE2902());
  relay->setCallbacks(new RelayEvents());
  service->start();
  BLEDevice::getAdvertising()->addServiceUUID(BLE_SERVICE_UUID);
  BLEDevice::getAdvertising()->setScanResponse(true);
  BLEDevice::startAdvertising();
}

void sendToWeb(const char *message) {
  if (server->getConnectedCount() == 0) return;
  telemetry->setValue(message);
  telemetry->notify();
}

void updateBleRelay() {
  char position[sizeof(pendingPosition)];
  portENTER_CRITICAL(&relayLock);
  strlcpy(position, pendingPosition, sizeof(position));
  pendingPosition[0] = '\0';
  portEXIT_CRITICAL(&relayLock);
  if (position[0] == '\0') return;
  relay->setValue(position);
  relay->notify();
}

bool takeLevelRequest() {
  portENTER_CRITICAL(&relayLock);
  const bool requested = levelRequested;
  levelRequested = false;
  portEXIT_CRITICAL(&relayLock);
  return requested;
}
