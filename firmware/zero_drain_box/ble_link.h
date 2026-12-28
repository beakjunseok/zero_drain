#pragma once
void beginBleLink();
void sendToWeb(const char *message);
/** 휴대폰이 보낸 위치를 연결된 모든 화면에 전달한다. */
void updateBleRelay();
/** 웹이 기울기 0점을 요청했으면 한 번만 true. */
bool takeLevelRequest();
