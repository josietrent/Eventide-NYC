#pragma once
#include <algorithm>
#include <cmath>

// Exponential sprint tuning:
// Holds vanilla 1.0x sprint for RAMP_DELAY_S (2.5s), then ramps
// mult(t) = min(4.0, exp(RAMP_K * (t - RAMP_DELAY_S))) over RAMP_DURATION_S
// (3.0s), reaching 4.0x after 5.5s of sustained sprinting. Animation playback
// rate is capped at 2.5x (~4.48s into the run).
constexpr float MAX_SPEED_MULT = 4.0f;
constexpr float MAX_ANIM_MULT = 2.5f;
constexpr float RAMP_DELAY_S = 2.5f;
constexpr float RAMP_DURATION_S = 3.0f;
constexpr float MAX_SPRINT_TIME_S = RAMP_DELAY_S + RAMP_DURATION_S;
constexpr float RAMP_DECAY_RATE = 5.0f;
constexpr float AIR_DECAY_RATE = 0.5f;
constexpr float MIN_SPRINT_INPUT = 0.25f;
// Vanilla SPRINT_civi speed is ~9.456 m/s (0.1891 units per 50 Hz physics tick)
constexpr float VANILLA_SPRINT_SPEED_PER_TICK = 9.4562f / 50.0f;
// Suppress fall-slam damage & tripping on curbs/small hills while
// boosted-sprinting unless downward velocity exceeds a ~10m vertical drop
// (-0.40 units/tick).
constexpr float SAFE_SPRINT_LANDING_VZ = -0.40f;

inline float ComputeSprintMult(float sprintTime) {
  const float rampElapsed = sprintTime - RAMP_DELAY_S;
  if (rampElapsed <= 0.0f)
    return 1.0f;
  const float k = std::log(MAX_SPEED_MULT) / RAMP_DURATION_S;
  return std::min(MAX_SPEED_MULT, std::exp(k * rampElapsed));
}
