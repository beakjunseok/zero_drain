#pragma once
#include "config.h"

enum class PulseEvent { None, Connected, Captured, Released, Overtime, ContactBroken, NoBaseline, Timeout };

/**
 * 저항을 붙였다 떼는 과정을 전류로 알아낸다. 붙이기 직전의 평균(V1, I1)과
 * 붙이고 1.5~2초 사이의 평균(V2, I2)을 구한다. 시간은 밖에서 받아 PC에서도 시험할 수 있다.
 */
class LoadPulse {
 public:
  float v1 = 0, i1 = 0, v2 = 0, i2 = 0;

  void begin(unsigned long now) { *this = LoadPulse(); startedAt_ = now; }

  PulseEvent add(unsigned long now, float volts, float amps) {
    switch (state_) {
      case State::Baseline: return addBaseline(now, volts, amps);
      case State::Loaded: return addLoaded(now, volts, amps);
      case State::Releasing: return addReleasing(now, amps);
      default: return PulseEvent::None;
    }
  }

 private:
  enum class State { Baseline, Loaded, Releasing, Finished };
  static constexpr int CAPACITY = 6;

  PulseEvent finish(PulseEvent event) { state_ = State::Finished; return event; }

  PulseEvent addBaseline(unsigned long now, float volts, float amps) {
    if (amps >= CONNECTED_A) {
      // 마지막 값은 붙이는 순간과 겹쳤을 수 있어 평균에서 뺀다.
      const int used = (count_ < CAPACITY ? count_ : CAPACITY) - 1;
      if (used < 3) return finish(PulseEvent::NoBaseline);
      for (int i = 2; i <= used + 1; i++) {
        v1 += volts_[(count_ - i) % CAPACITY] / used;
        i1 += amps_[(count_ - i) % CAPACITY] / used;
      }
      connectedAt_ = now;
      state_ = State::Loaded;
      return PulseEvent::Connected;
    }
    if (amps < RELEASED_A) {
      volts_[count_ % CAPACITY] = volts;
      amps_[count_ % CAPACITY] = amps;
      count_++;
    }
    return now - startedAt_ > CONNECT_TIMEOUT_MS ? finish(PulseEvent::Timeout) : PulseEvent::None;
  }

  PulseEvent addLoaded(unsigned long now, float volts, float amps) {
    if (amps < CONNECTED_A) return finish(PulseEvent::ContactBroken);
    const unsigned long elapsed = now - connectedAt_;
    if (elapsed < LOAD_AVERAGE_FROM_MS) return PulseEvent::None;
    v2 += volts;
    i2 += amps;
    loadedCount_++;
    if (elapsed < LOAD_READ_MS) return PulseEvent::None;
    v2 /= loadedCount_;
    i2 /= loadedCount_;
    state_ = State::Releasing;
    warnedAt_ = connectedAt_ + LOAD_LIMIT_MS - 1000;
    return PulseEvent::Captured;
  }

  PulseEvent addReleasing(unsigned long now, float amps) {
    if (amps < RELEASED_A) return finish(PulseEvent::Released);
    if (static_cast<long>(now - warnedAt_) < 1000) return PulseEvent::None;
    warnedAt_ = now;
    return PulseEvent::Overtime;
  }

  State state_ = State::Baseline;
  float volts_[CAPACITY] = {}, amps_[CAPACITY] = {};
  int count_ = 0, loadedCount_ = 0;
  unsigned long startedAt_ = 0, connectedAt_ = 0, warnedAt_ = 0;
};

enum class VoltageCheck { Ok, OutOfCellRange, NoDrop };

/** 셀 1개 범위를 벗어나거나 전압이 떨어지지 않았으면 계산하지 않는다(음수 저항 방지). */
inline VoltageCheck checkVoltages(float v1, float v2) {
  if (!(v1 >= CELL_MIN_V && v1 <= CELL_MAX_V && v2 >= CELL_MIN_V && v2 <= CELL_MAX_V)) return VoltageCheck::OutOfCellRange;
  return v1 > v2 ? VoltageCheck::Ok : VoltageCheck::NoDrop;
}
