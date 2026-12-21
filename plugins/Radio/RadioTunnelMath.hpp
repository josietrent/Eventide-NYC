#pragma once
#include <cmath>

constexpr float kTunnelKnee = 0.85f;

struct TunnelPt {
  float x;
  float y;
  float zDeck;
};

inline bool ProjectPointOntoTunnelSpline(float x, float y, float z,
                                         const TunnelPt *pts, int numPts,
                                         float halfWidth, float zFloorOffset,
                                         float zCeilOffset, float *outBestS,
                                         float *outTotalLen) {
  float bestDistSq = halfWidth * halfWidth;
  float bestS = 0.0f;
  bool inCorridor = false;
  float totalLen = 0.0f;

  for (int i = 0; i < numPts - 1; ++i) {
    const float x0 = pts[i].x;
    const float y0 = pts[i].y;
    const float z0 = pts[i].zDeck;
    const float sx = pts[i + 1].x - x0;
    const float sy = pts[i + 1].y - y0;
    const float lenSq = sx * sx + sy * sy;
    const float segLen = std::sqrt(lenSq);

    float t = ((x - x0) * sx + (y - y0) * sy) / lenSq;
    if (t < 0.0f) {
      t = 0.0f;
    } else if (t > 1.0f) {
      t = 1.0f;
    }

    const float px = x0 + t * sx;
    const float py = y0 + t * sy;
    const float pzDeck = z0 + t * (pts[i + 1].zDeck - z0);
    const float dx = x - px;
    const float dy = y - py;
    const float dSq = dx * dx + dy * dy;

    if (dSq <= bestDistSq && z >= pzDeck + zFloorOffset &&
        z <= pzDeck + zCeilOffset) {
      bestDistSq = dSq;
      bestS = totalLen + t * segLen;
      inCorridor = true;
    }

    totalLen += segLen;
  }

  *outBestS = bestS;
  *outTotalLen = totalLen;
  return inCorridor;
}

inline float EvalMountainTunnelDepth(float bestS, float totalLen,
                                     float entryKneeS, float exitFadeDist) {
  const float exitKneeS = totalLen - exitFadeDist;
  if (bestS <= 0.0f || bestS >= totalLen) {
    return 0.0f;
  }
  if (bestS < entryKneeS) {
    return kTunnelKnee * (bestS / entryKneeS);
  }
  if (bestS > exitKneeS) {
    return kTunnelKnee * ((totalLen - bestS) / (totalLen - exitKneeS));
  }
  return kTunnelKnee;
}

inline float ComputeUndergroundDepth(float x, float y, float z,
                                     bool useStauntonTunnelSpline) {
  if (useStauntonTunnelSpline && z <= 10.5f) {
    static constexpr TunnelPt kPts[] = {
        {289.15f, 13.18f, 8.18f},     // P0: tunl_2_cus1 north portal opening
        {377.30f, -166.21f, -21.03f}, // P1: bottom of straight ramp
        {404.47f, -201.84f, -21.03f}, // P2: tunl_2_bend #1 apex
        {443.10f, -224.40f, -21.03f}, // P3: tunl_2_bend #1 east exit
        {530.88f, -219.05f, -21.03f}, // P4: tunl_2_bend #3 west entry
        {566.46f, -191.92f, -21.03f}, // P5: tunl_2_bend #3 apex
        {589.02f, -153.29f, -21.03f}, // P6: tunl_2 south end
        {585.58f, 16.10f, -21.03f},   // P7: tunl_2_cus3 north end
        {576.78f, 59.98f, -21.03f},   // P8: tunl_2_bend #2 apex
        {551.91f, 97.21f, -21.03f},   // P9: tunl_t2 south stem
        {541.21f, 108.08f, -21.03f},  // P10: tunl_t2 T-junction center
    };
    constexpr int kNumPts = static_cast<int>(sizeof(kPts) / sizeof(kPts[0]));
    constexpr float kRampEndS = 715.0f;
    constexpr float kCutoffS = 738.0f;

    float bestS = 0.0f;
    float totalLen = 0.0f;
    if (ProjectPointOntoTunnelSpline(x, y, z, kPts, kNumPts, 22.0f, -2.5f, 4.5f,
                                     &bestS, &totalLen)) {
      if (bestS <= 0.0f) {
        return 0.0f;
      }
      if (bestS < kRampEndS) {
        return kTunnelKnee * (bestS / kRampEndS);
      }
      if (bestS < kCutoffS) {
        return kTunnelKnee + (1.0f - kTunnelKnee) *
                                 ((bestS - kRampEndS) / (kCutoffS - kRampEndS));
      }
      return 1.0f;
    }
  }

  // East North-Shoreside mountain tunnel (`hill_tunnel2` at -280.3, 456.1 up
  // through `nshore_tune` to the upper opening at -256.0, 680.0)
  if (z >= 82.0f && z <= 182.0f && x >= -420.0f && x <= -230.0f &&
      y >= 445.0f && y <= 690.0f) {
    static constexpr TunnelPt kNorthPts[] = {
        {-280.3f, 456.1f, 88.0f},  // hill_tunnel2 south entrance
        {-295.5f, 471.8f, 89.0f},  // hill_tunnel2 mid
        {-325.0f, 493.0f, 91.0f},  // hill_tunnel2 north join
        {-343.0f, 501.0f, 94.0f},  // nshore_tune entry
        {-365.0f, 520.0f, 108.0f}, // climb curve 1
        {-395.0f, 585.0f, 132.0f}, // west apex
        {-355.0f, 645.0f, 154.0f}, // climb curve 2
        {-274.0f, 652.0f, 164.5f}, // upper straight (nshore_plug)
        {-265.0f, 657.0f, 166.7f}, // upper bend start
        {-258.7f, 666.3f, 169.3f}, // upper bend exit
        {-256.0f, 680.0f, 171.5f}, // tunnel opening (near -243, 676)
    };
    constexpr int kNumNorthPts =
        static_cast<int>(sizeof(kNorthPts) / sizeof(kNorthPts[0]));

    float bestS = 0.0f;
    float totalLen = 0.0f;
    if (ProjectPointOntoTunnelSpline(x, y, z, kNorthPts, kNumNorthPts, 18.0f,
                                     -3.5f, 8.5f, &bestS, &totalLen)) {
      return EvalMountainTunnelDepth(bestS, totalLen, 35.0f, 28.0f);
    }
  }

  // West North-Shoreside mountain tunnel (`hill_tunnel1` rock-cut approach
  // from (-891.1, 505.0) through `hill_tunnel1` and `nshore_tunw1..tunw2b` up
  // to the upper West opening at (-294.7, 747.1))
  if (z >= 58.0f && z <= 182.0f && x >= -915.0f && x <= -275.0f &&
      y >= 500.0f && y <= 905.0f) {
    static constexpr TunnelPt kWestNorthPts[] = {
        {-891.10f, 505.00f, 62.90f}, // rock-cut approach start south of portal
        {-890.70f, 545.00f, 70.50f}, // mid approach canyon
        {-890.30f, 582.40f, 77.50f}, // hill_tunnel1 south concrete portal mouth
        {-890.20f, 606.10f, 77.30f}, // hill_tunnel1 center / curve entry
        {-861.76f, 632.81f, 77.07f}, // hill_tunnel1 north join -> nshore_tunw1
        {-832.07f, 660.59f, 82.01f}, // climb entry
        {-815.00f, 710.00f, 92.79f},
        {-797.10f, 753.02f, 105.63f},
        {-774.80f, 799.61f, 120.29f},
        {-747.52f, 838.04f, 131.22f},
        {-713.48f, 867.24f, 138.84f},
        {-670.64f, 880.88f, 145.81f},
        {-622.32f, 885.29f, 152.38f},
        {-570.26f, 881.77f, 158.08f},
        {-523.94f, 870.04f, 161.52f},
        {-475.86f, 851.06f, 163.86f},
        {-431.58f, 830.52f, 165.60f},
        {-387.59f, 807.37f, 167.50f},
        {-352.16f, 779.85f, 168.77f},
        {-310.12f, 754.94f, 169.97f},
        {-294.70f, 747.10f, 170.34f}, // upper west tunnel opening (x = -294.7)
    };
    constexpr int kNumWestPts =
        static_cast<int>(sizeof(kWestNorthPts) / sizeof(kWestNorthPts[0]));

    float bestS = 0.0f;
    float totalLen = 0.0f;
    if (ProjectPointOntoTunnelSpline(x, y, z, kWestNorthPts, kNumWestPts, 15.0f,
                                     -3.5f, 8.5f, &bestS, &totalLen)) {
      return EvalMountainTunnelDepth(bestS, totalLen, 110.0f, 28.0f);
    }
  }

  if (z < -2.5f) {
    float d = (-2.5f - z) / 8.0f;
    if (d < 0.0f) {
      d = 0.0f;
    } else if (d > 1.0f) {
      d = 1.0f;
    }
    return d;
  }

  return 0.0f;
}
