#include <cassert>
#include <cmath>
#include <cstdio>

#include "../Radio/PortlandBuildings.hpp"
#include "../Radio/RadioTunnelMath.hpp"
#include "../WeaponSprint/WeaponSprintMath.hpp"

int main() {
  // 1. PortlandBuildings AABB sanity
  for (const auto &b : kPortlandBuildings) {
    assert(std::isfinite(b.x1) && std::isfinite(b.x2));
    assert(std::isfinite(b.y1) && std::isfinite(b.y2));
    assert(std::isfinite(b.z1) && std::isfinite(b.z2));
    assert(b.x1 <= b.x2);
    assert(b.y1 <= b.y2);
    assert(b.z1 <= b.z2);
  }

  // 2. RadioTunnelMath underground/tunnel propagation
  assert(ComputeUndergroundDepth(0.0f, 0.0f, 20.0f, true) == 0.0f);
  assert(ComputeUndergroundDepth(0.0f, 0.0f, -20.0f, false) == 1.0f);
  const float stauntonMid = ComputeUndergroundDepth(404.47f, -201.84f, -21.0f, true);
  assert(stauntonMid > 0.1f && stauntonMid <= 1.0f);
  const float eastShoreside = ComputeUndergroundDepth(-395.0f, 585.0f, 132.0f, true);
  assert(std::fabs(eastShoreside - kTunnelKnee) < 1e-4f);
  const float westShoreside = ComputeUndergroundDepth(-713.48f, 867.24f, 138.84f, true);
  assert(std::fabs(westShoreside - kTunnelKnee) < 1e-4f);

  // 3. WeaponSprintMath exponential sprint ramp
  assert(ComputeSprintMult(0.0f) == 1.0f);
  assert(ComputeSprintMult(RAMP_DELAY_S) == 1.0f);
  const float mid = ComputeSprintMult(RAMP_DELAY_S + 1.5f);
  assert(mid > 1.0f && mid < MAX_SPEED_MULT);
  assert(std::fabs(ComputeSprintMult(MAX_SPRINT_TIME_S) - MAX_SPEED_MULT) < 1e-4f);
  assert(ComputeSprintMult(10.0f) == MAX_SPEED_MULT);

  std::printf("All C++ host unit tests passed.\n");
  return 0;
}
