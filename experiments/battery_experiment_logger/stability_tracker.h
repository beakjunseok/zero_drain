#pragma once
#include "config.h"

enum class StabilityPhase { Waiting, Confirming, Ready };
enum class StabilityEvent { None, BecameStable, Confirmed, ConfirmFailed, LostStability };

/**
 * 온도 안정 판단. 최근 5분의 최댓값-최솟값이 0.5도 이하면 안정으로 보고 10분 더 지켜본다.
 * 지켜보는 동안 깨지면 기준 시간을 10분으로 늘려 다시 확인한다. add()는 O(창 길이).
 */
class StabilityTracker {
 public:
  void reset() { windowMinutes_ = FIRST_WINDOW_MINUTES; clearSamples(); }

  /** 센서가 끊기거나 목표 온도를 벗어나면 모은 값을 버린다. 늘린 기준 시간은 유지한다. */
  void clearSamples() { count_ = 0; next_ = 0; confirmSamples_ = 0; phase_ = StabilityPhase::Waiting; }

  StabilityEvent add(float temperature) {
    samples_[next_] = temperature;
    next_ = (next_ + 1) % CAPACITY;
    if (count_ < CAPACITY) count_++;
    const bool stable = count_ >= windowSamples() && range() <= STABLE_RANGE_C;

    if (phase_ == StabilityPhase::Waiting) {
      if (!stable) return StabilityEvent::None;
      phase_ = StabilityPhase::Confirming;
      confirmSamples_ = 0;
      return StabilityEvent::BecameStable;
    }
    if (!stable) {
      const bool wasConfirming = phase_ == StabilityPhase::Confirming;
      if (wasConfirming) windowMinutes_ = EXTENDED_WINDOW_MINUTES;
      phase_ = StabilityPhase::Waiting;
      return wasConfirming ? StabilityEvent::ConfirmFailed : StabilityEvent::LostStability;
    }
    if (phase_ == StabilityPhase::Confirming && ++confirmSamples_ >= CONFIRM_MINUTES * SAMPLES_PER_MINUTE) {
      phase_ = StabilityPhase::Ready;
      return StabilityEvent::Confirmed;
    }
    return StabilityEvent::None;
  }

  StabilityPhase phase() const { return phase_; }
  int windowMinutes() const { return windowMinutes_; }
  bool windowFilled() const { return count_ >= windowSamples(); }

  /** 최근 기준 시간 동안의 최댓값 - 최솟값. */
  float range() const {
    const int used = count_ < windowSamples() ? count_ : windowSamples();
    if (used == 0) return 0;
    float low = 1000, high = -1000;
    for (int i = 1; i <= used; i++) {
      const float value = samples_[(next_ - i + CAPACITY) % CAPACITY];
      if (value < low) low = value;
      if (value > high) high = value;
    }
    return high - low;
  }

 private:
  static constexpr int SAMPLES_PER_MINUTE = 60000 / STABILITY_SAMPLE_MS;
  static constexpr int CAPACITY = EXTENDED_WINDOW_MINUTES * SAMPLES_PER_MINUTE + 1;
  int windowSamples() const { return windowMinutes_ * SAMPLES_PER_MINUTE + 1; }

  float samples_[CAPACITY] = {};
  int count_ = 0, next_ = 0, confirmSamples_ = 0;
  int windowMinutes_ = FIRST_WINDOW_MINUTES;
  StabilityPhase phase_ = StabilityPhase::Waiting;
};
