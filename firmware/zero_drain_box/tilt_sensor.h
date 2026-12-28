#pragma once
void beginTiltSensor();
void updateTiltSensor();
/** 지금 자세를 다시 0도로 삼는다. 평평한 곳에서 부른다. */
void restartLeveling();
/** 센서가 준비됐으면 true와 함께 앞뒤 기울기(도, 오르막 +)를 준다. */
bool readTiltDegrees(float &degrees);
