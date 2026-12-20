#pragma once
#include "PortlandBuildings.hpp"

// Spatial/underground signal propagation models and custom + native DSP
// stream servicing for Head Radio, WLSU 88.5, WTOK, WPSA, and the portable
// radio.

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

struct OverheadDeckZone {
  float xMin, xMax, xFeather;
  float yMin, yMax, yFeather;
  float zCeiling; // height below which the lower road sits under the deck
  float zFeather; // vertical blend band up into open bridge deck space
  float weight;   // 0..1 peak overhead attenuation weight
};

inline float EvalDeckPolylineWeight(float x, float y, float z,
                                    const TunnelPt *pts, int numPts,
                                    float halfWidth, float latFeather,
                                    float zFeather, float weight) {
  float bestDist = 1.0e9f;
  float bestDeckZ = 0.0f;
  for (int i = 0; i < numPts - 1; ++i) {
    const float x0 = pts[i].x;
    const float y0 = pts[i].y;
    const float sx = pts[i + 1].x - x0;
    const float sy = pts[i + 1].y - y0;
    const float lenSq = sx * sx + sy * sy;
    if (lenSq < 1e-4f) {
      continue;
    }
    const float t = Clamp01(((x - x0) * sx + (y - y0) * sy) / lenSq);
    const float d = std::hypot(x - (x0 + t * sx), y - (y0 + t * sy));
    if (d < bestDist) {
      bestDist = d;
      bestDeckZ = pts[i].zDeck + t * (pts[i + 1].zDeck - pts[i].zDeck);
    }
  }
  const float wHoriz = 1.0f - Clamp01((bestDist - halfWidth) / latFeather);
  const float wVert =
      1.0f - Clamp01((z - (bestDeckZ - zFeather)) / zFeather);
  return weight * wHoriz * wVert;
}

inline void ApplyUnderBridgeShadow(float px, float py, float pz,
                                   float *outProgGain, float *outStaticGain) {
  if (IsPlayerInRadioBoat()) {
    return;
  }

  // Verified road-under-bridge / overpass / overhang coordinates across all 3
  // islands (from GTA III IPL + DFF collision bounds: lower road Z vs upper
  // deck Z, ensuring vehicles on top of a bridge are never attenuated).
  static constexpr OverheadDeckZone kZones[] = {
      // Staunton: Callahan Bridge western underpasses (com_1way50 &
      // com_roadkb12 under com_roadkb22/23 + kb_underpass; road Z=20.8..25.1m,
      // deck Z=27.7..38.0m)
      {289.0f, 436.0f, 16.0f, -951.0f, -911.0f, 12.0f, 27.5f, 2.5f, 0.78f},
      // Staunton: Shoreside Lift Bridge eastern deck (com_roadkb05/13/57 under
      // subbridge01/07; road Z=15.0..25.2m, deck Z=35.8..42.1m)
      {-115.0f, -23.0f, 16.0f, -650.0f, -612.0f, 12.0f, 31.0f, 4.0f, 0.78f},
      // Staunton: West coastal highway northern concrete overhang
      // (custom_rd4/5_ug under underground_over5..15; road Z=14.8..16.6m,
      // deck Z>=22.3m)
      {-96.0f, -45.0f, 14.0f, -1026.0f, -567.0f, 16.0f, 21.5f, 3.5f, 0.85f},
      // Staunton: Newport waterfront overpass (com_cust_roads22 under
      // overpasscom04; road Z=15.0..15.3m, deck Z=22.2..24.6m)
      {395.0f, 437.0f, 12.0f, -631.0f, -613.0f, 10.0f, 21.0f, 3.0f, 0.75f},
      // Staunton: Bedford Point arched building colonnade (rd_srroad2a50 under
      // archedbuilding; road Z=25.1m, arch Z=28.1m)
      {-43.0f, 27.0f, 10.0f, -1251.0f, -1159.0f, 10.0f, 27.8f, 1.8f, 0.45f},
      // Staunton: Torrington pedestrian footbridge (com_1way25 under
      // subway_footbridge; road Z=25.0m, deck Z=29.4m)
      {137.0f, 156.0f, 8.0f, -1586.0f, -1582.0f, 8.0f, 28.5f, 2.0f, 0.38f},
      // Staunton: Liberty Campus waterfront arch bridge (com_cust_roads42b
      // under arc_bridge; road Z=11.7..13.2m, deck Z=17.6..20.8m)
      {542.0f, 569.0f, 10.0f, -241.0f, -220.0f, 10.0f, 16.8f, 2.5f, 0.72f},
      // Portland: Callahan Bridge eastern waterfront underpass
      // (ind_customroad114 under bridge_support / ind_customroad003/004; road
      // Z=3.8..8.6m, deck Z=29.9..37.6m)
      {806.0f, 823.0f, 10.0f, -954.0f, -909.0f, 12.0f, 20.0f, 4.0f, 0.75f},
      // Portland: Chinatown / Red Light overpass (overpassind; road
      // Z=13.8..14.6m, deck Z=18.0..22.8m)
      {783.0f, 849.0f, 12.0f, -570.0f, -552.0f, 10.0f, 17.2f, 2.2f, 0.68f},
      // Portland: Trenton / Harbor skybridge (ind_customroad116 under
      // indbilbridge1; road Z=13.8..14.0m, deck Z=17.7..18.7m)
      {993.0f, 1079.0f, 10.0f, -1048.0f, -1014.0f, 10.0f, 16.8f, 2.0f, 0.55f},
      // Shoreside: Pike Creek / Wichita Gardens courtyard overpass
      // (rd_road1a50 under subpro_bridge; road Z=2.7..2.9m, deck Z=12.0..15.0m)
      {-592.0f, -556.0f, 12.0f, -66.0f, -30.0f, 12.0f, 11.2f, 2.5f, 0.75f},
      // Shoreside: Cochrane Dam west lower bridge (rd_slroad1b50 under
      // suburbbridge1 / undersubridge1; road Z=11.0..14.0m, deck Z=29.8..42.6m)
      {-1010.0f, -986.0f, 12.0f, 101.0f, 131.0f, 12.0f, 24.0f, 4.0f, 0.76f},
      // Shoreside: Cochrane Dam spillway bridge (custm_rd19 under
      // suburbbridge1 / undersubridge1; road Z=17.1..21.4m, deck Z=30.7..42.6m)
      {-851.0f, -803.0f, 12.0f, 188.0f, 218.0f, 12.0f, 26.0f, 4.0f, 0.76f},
      // Shoreside: Cedar Grove upper dam loop bridge (custm_rd20/21 under
      // rd_corner2 / rd_road2b50; road Z=5.8..13.1m, deck Z=25.0..27.8m)
      {-791.0f, -737.0f, 12.0f, 109.0f, 170.0f, 12.0f, 22.0f, 4.0f, 0.74f},
  };

  float peakW = 0.0f;
  for (const auto &z : kZones) {
    const float wx = Clamp01((px - (z.xMin - z.xFeather)) / z.xFeather) *
                     Clamp01(((z.xMax + z.xFeather) - px) / z.xFeather);
    const float wy = Clamp01((py - (z.yMin - z.yFeather)) / z.yFeather) *
                     Clamp01(((z.yMax + z.yFeather) - py) / z.yFeather);
    const float wz =
        1.0f - Clamp01((pz - (z.zCeiling - z.zFeather)) / z.zFeather);
    const float w = z.weight * wx * wy * wz;
    if (w > peakW) {
      peakW = w;
    }
  }

  // Staunton west coastal highway southern diagonal curve (custom_rd1..3_ug
  // under underground_over1..4; road Z=14.8..16.2m, deck Z>=21.0m)
  if (px >= -220.0f && px <= -25.0f && py >= -1315.0f && py <= -970.0f &&
      pz <= 22.0f) {
    static constexpr TunnelPt kWestUgDiag[] = {
        {-74.0f, -1026.0f, 21.5f},
        {-105.0f, -1085.0f, 21.5f},
        {-136.0f, -1140.0f, 21.5f},
        {-168.0f, -1262.0f, 21.5f},
    };
    const float wDiag = EvalDeckPolylineWeight(
        px, py, pz, kWestUgDiag,
        static_cast<int>(sizeof(kWestUgDiag) / sizeof(kWestUgDiag[0])), 28.0f,
        14.0f, 3.5f, 0.85f);
    if (wDiag > peakW) {
      peakW = wDiag;
    }
  }

  // Portland elevated El-Train viaduct (`railtrax_*` / `newtrackaaa`) running
  // above Red Light, Chinatown, Harwood, St. Mark's, and Trenton avenues.
  if (px >= 760.0f && px <= 1335.0f && py >= -875.0f && py <= 40.0f &&
      pz <= 42.0f) {
    static constexpr TunnelPt kElChinatown[] = {
        {818.5f, -500.0f, 21.3f},
        {818.5f, -310.0f, 21.3f},
    };
    static constexpr TunnelPt kElLoop[] = {
        {1003.0f, 12.0f, 21.3f},   {1052.0f, -45.0f, 21.3f},
        {1052.0f, -230.0f, 21.3f}, {1002.0f, -280.0f, 21.3f},
        {1002.0f, -460.0f, 21.3f}, {1035.0f, -496.0f, 21.3f},
        {1195.0f, -496.0f, 36.0f}, {1270.0f, -502.0f, 41.5f},
        {1298.0f, -692.0f, 32.8f}, {1215.0f, -764.0f, 26.0f},
        {1150.0f, -816.0f, 22.0f}, {995.0f, -816.0f, 26.8f},
        {845.0f, -842.0f, 22.5f},  {782.0f, -830.0f, 21.7f},
    };
    const float wEl1 = EvalDeckPolylineWeight(
        px, py, pz, kElChinatown,
        static_cast<int>(sizeof(kElChinatown) / sizeof(kElChinatown[0])), 10.0f,
        6.0f, 3.0f, 0.48f);
    const float wEl2 = EvalDeckPolylineWeight(
        px, py, pz, kElLoop,
        static_cast<int>(sizeof(kElLoop) / sizeof(kElLoop[0])), 10.0f, 6.0f,
        3.0f, 0.48f);
    if (wEl1 > peakW) {
      peakW = wEl1;
    }
    if (wEl2 > peakW) {
      peakW = wEl2;
    }
  }

  if (peakW > 0.0f) {
    *outProgGain *= (1.0f - 0.56f * peakW);
    *outStaticGain =
        *outStaticGain + (0.88f - *outStaticGain) * (0.76f * peakW);
  }
}

inline void ApplyUndergroundFade(float px, float py, float pz,
                                 bool useStauntonTunnelSpline,
                                 float *outProgGain, float *outStaticGain) {
  ApplyUnderBridgeShadow(px, py, pz, outProgGain, outStaticGain);
  const float depth =
      ComputeUndergroundDepth(px, py, pz, useStauntonTunnelSpline);
  if (depth > 0.0f) {
    const float inv = 1.0f - depth;
    const float t = 1.0f - inv * inv;
    *outProgGain *= (1.0f - 0.85f * t);
    const float targetStatic = 0.70f * t;
    if (*outStaticGain < targetStatic) {
      *outStaticGain = targetStatic;
    }
    if (*outStaticGain > 1.0f) {
      *outStaticGain = 1.0f;
    }
  }
}

inline float ComputeTropoDuctingFactor() {
  const uint8_t hour =
      *reinterpret_cast<const uint8_t *>(ADDR_GAME_CLOCK_HOURS);
  const uint8_t minute =
      *reinterpret_cast<const uint8_t *>(ADDR_GAME_CLOCK_MINUTES);
  const uint8_t second =
      *reinterpret_cast<const uint8_t *>(ADDR_GAME_CLOCK_SECONDS);

  const float timeHours = static_cast<float>(hour) +
                          static_cast<float>(minute) / 60.0f +
                          static_cast<float>(second) / 3600.0f;

  // Baseline 0.20 = normal tropospheric refraction ("4/3 Earth", always present).
  // 1.00 = strong nocturnal/marine inversion duct (over-horizon boost).
  // Real ducts form around sunset, strengthen overnight, peak near dawn over
  // coastal/marine layers, then break as morning mixing erodes the inversion.
  float diurnal = 0.20f;
  if (timeHours >= 15.0f && timeHours < 17.5f) {
    diurnal = 0.20f + 0.45f * ((timeHours - 15.0f) / 2.5f); // inversion forming
  } else if (timeHours >= 17.5f && timeHours < 20.5f) {
    diurnal = 0.65f + 0.35f * ((timeHours - 17.5f) / 3.0f); // sunset strengthening
  } else if (timeHours >= 20.5f || timeHours < 4.5f) {
    diurnal = 0.90f; // stable nocturnal duct
  } else if (timeHours >= 4.5f && timeHours < 7.5f) {
    const float dawn = 1.0f - std::fabs(timeHours - 6.0f) / 1.5f;
    diurnal = 0.90f + 0.10f * Clamp01(dawn); // dawn marine-layer peak
  } else if (timeHours >= 7.5f && timeHours < 10.5f) {
    diurnal = 0.20f + 0.70f * (1.0f - (timeHours - 7.5f) / 3.0f); // morning mixing
  }

  // Clear / calm skies favor strong inversions; fog/marine layer helps coastal
  // ducting; rain and turbulent mixing break ducts.
  const int16_t oldW =
      *reinterpret_cast<const int16_t *>(ADDR_OLD_WEATHER_TYPE);
  const int16_t newW =
      *reinterpret_cast<const int16_t *>(ADDR_NEW_WEATHER_TYPE);
  const bool clear = (oldW == 0 || newW == 0);
  const bool fog = (oldW == 3 || newW == 3);
  const bool rain = (oldW == 2 || newW == 2);

  float weatherScale = 0.55f; // Cloudy / default: weak inversion
  if (oldW == 0 && newW == 0) {
    weatherScale = 1.00f; // Clear: strong radiative cooling
  } else if (clear) {
    weatherScale = 0.78f; // Partly clear
  } else if (fog) {
    weatherScale = 0.95f; // Coastal fog / marine layer
  }
  if (rain) {
    weatherScale = 0.08f; // Rain breaks the inversion layer
  }

  return Clamp01(diurnal * weatherScale);
}

struct TerrainRidge {
  float x1, y1;
  float x2, y2;
  float zCrest;
  float endFeather; // meters of soft taper past segment endpoints
  float maxStatic;  // peak static target when deeply shadowed (0..1)
  float progAtten;  // peak program gain reduction (0..1)
};

inline void ApplyTerrainLineOfSightShadow(float txX, float txY, float txZ,
                                          float px, float py, float pz,
                                          float *outProgGain,
                                          float *outStaticGain) {
  static constexpr TerrainRidge kRidges[] = {
      // 1. Portland East Beach / St. Mark's & Harwood coastal bluff (~52 m)
      {1335.0f, -595.0f, 1315.0f, 25.0f, 52.0f, 45.0f, 0.86f, 0.44f},
      // 2. Staunton West Aspatria / Rockford coastal bluff (~36 m)
      {-145.0f, -410.0f, -95.0f, 130.0f, 36.0f, 45.0f, 0.84f, 0.48f},
      // 3. Liberty Memorial Coliseum (Clnm_stadium, ~81 m)
      {35.0f, -245.0f, 55.0f, 35.0f, 81.0f, 35.0f, 0.80f, 0.42f},
      // 4. Shoreside Cedar Grove northern mountain ridge (~95 m)
      {-930.0f, 495.0f, -260.0f, 465.0f, 95.0f, 65.0f, 0.92f, 0.56f},
      // 5. Cochrane Dam eastern rock wall (~94 m)
      {-845.0f, 260.0f, -865.0f, 510.0f, 94.0f, 45.0f, 0.90f, 0.54f},
      // 6. West Tunnel / landpart_mount4 eastern mountain wall (~104 m)
      {-852.0f, 490.0f, -822.0f, 645.0f, 104.0f, 45.0f, 0.92f, 0.56f},
      // 6. Wichita Gardens / Pike Creek bluff (~48 m)
      {-680.0f, -140.0f, -460.0f, 90.0f, 48.0f, 40.0f, 0.78f, 0.36f},
      // 7. Francis Intl Airport terminal / southern seawall (~34 m)
      {-1180.0f, -680.0f, -820.0f, -490.0f, 34.0f, 50.0f, 0.68f, 0.24f},
  };

  const float rx = px - txX;
  const float ry = py - txY;
  const float rayLen = std::hypot(rx, ry);
  if (rayLen < 1.0f) {
    return;
  }

  float peakShadow = 0.0f;
  float peakStaticTarget = 0.0f;
  float peakProgAtten = 0.0f;

  for (const auto &r : kRidges) {
    const float sx = r.x2 - r.x1;
    const float sy = r.y2 - r.y1;
    const float segLen = std::hypot(sx, sy);
    if (segLen < 1.0f) {
      continue;
    }

    const float denom = rx * sy - ry * sx;
    if (std::fabs(denom) < 1e-4f) {
      continue; // Ray parallel to ridge
    }

    const float qpx = r.x1 - txX;
    const float qpy = r.y1 - txY;
    const float s = (qpx * sy - qpy * sx) / denom; // 0..1 along tx -> player
    const float t = (qpx * ry - qpy * rx) / denom; // 0..1 along ridge segment

    // Ridge must lie strictly between transmitter and receiver
    if (s <= 0.02f || s >= 1.0f) {
      continue;
    }

    // Smooth feathering past segment endpoints (capes/coves)
    const float endMargin = r.endFeather / segLen;
    if (t < -endMargin || t > 1.0f + endMargin) {
      continue;
    }
    float endWeight = 1.0f;
    if (t < 0.0f) {
      endWeight = 1.0f - (-t / endMargin);
    } else if (t > 1.0f) {
      endWeight = 1.0f - ((t - 1.0f) / endMargin);
    }
    endWeight = Clamp01(endWeight);

    // True geometric angles from transmitter -> crest and crest -> receiver
    const float dTxToCrest = s * rayLen;
    const float dCrestToRx = (1.0f - s) * rayLen;
    if (dTxToCrest < 1.0f || dCrestToRx <= 0.0f) {
      continue;
    }
    const float postCrestRamp = Clamp01(dCrestToRx / 45.0f);

    // Angle of ray from TX to ridge crest vs. ray from crest to RX (radians)
    const float slopeTxToCrest = (r.zCrest - txZ) / dTxToCrest;
    const float slopeCrestToRx = (pz - r.zCrest) / dCrestToRx;
    const float diffAngle = slopeTxToCrest - slopeCrestToRx; // > 0 when blocked

    // Grazing Fresnel zone starts ~0.015 rad (~0.85 deg) before geometric
    // shadow
    if (diffAngle <= -0.015f) {
      continue;
    }

    // Sharp knife-edge loss close to the mountain wall (steep diffAngle) that
    // naturally recovers into listenable diffracted mono as dCrestToRx grows
    // and diffAngle flattens out
    const float knifeEdge = Clamp01((diffAngle + 0.015f) / 0.16f);
    const float w = knifeEdge * endWeight * postCrestRamp;
    if (w > peakShadow) {
      peakShadow = w;
      peakStaticTarget = r.maxStatic;
      peakProgAtten = r.progAtten;
    }
  }

  if (peakShadow > 0.0f) {
    // Tropospheric super-refraction/ducting bends rays over ridges during
    // inversions (mostly at night/dawn and in calm coastal weather), easing
    // terrain masking without erasing close-range local blockage.
    const float tropo = ComputeTropoDuctingFactor();
    const float ductEase = 1.0f - 0.35f * tropo;
    *outProgGain *= (1.0f - peakProgAtten * peakShadow * ductEase);
    *outStaticGain = *outStaticGain + (peakStaticTarget - *outStaticGain) *
                                          (0.82f * peakShadow * ductEase);
  }
}

inline float BoxShadow(float px, float py, float pz, float xMin, float xMax,
                       float xFade, float yMin, float yMax, float yFade,
                       float zCeil, float zSpan, float strength) {
  const float wx =
      Clamp01((px - xMin) / xFade) * Clamp01((xMax - px) / xFade);
  const float wy =
      Clamp01((py - yMin) / yFade) * Clamp01((yMax - py) / yFade);
  const float wz = Clamp01((zCeil - pz) / zSpan);
  return wx * wy * wz * strength;
}

inline void ApplyUrbanShadowBlend(float shadow, float staticCap,
                                  float *outProgGain, float *outStaticGain) {
  if (shadow <= 0.0f) {
    return;
  }
  *outProgGain *= (1.0f - shadow);
  *outStaticGain =
      *outStaticGain + (staticCap - *outStaticGain) * (shadow * 0.85f);
}

inline void ApplyPortlandBuildingDiffraction(float txX, float txY, float txZ,
                                             float px, float py, float pz,
                                             float weight, float *outProgGain,
                                             float *outStaticGain) {
  const int32_t coll =
      *reinterpret_cast<const int32_t *>(ADDR_COLLISION_IN_MEMORY);
  if (coll != LEVEL_INDUSTRIAL || IsPlayerInRadioBoat() || weight <= 0.0f) {
    return;
  }

  const float rx = px - txX;
  const float ry = py - txY;
  const float rayLen = std::hypot(rx, ry);
  if (rayLen < 1.0f) {
    return;
  }
  const float invRx = (std::fabs(rx) > 1e-5f) ? (1.0f / rx) : 1e5f;
  const float invRy = (std::fabs(ry) > 1e-5f) ? (1.0f / ry) : 1e5f;
  const float txSlope = (txZ - pz) / rayLen;

  float peakRayShadow = 0.0f;
  float canyonAccum = 0.0f;

  for (const auto &b : kPortlandBuildings) {
    if (b.z2 <= pz + 1.5f) {
      continue;
    }

    // Proximity multipath for narrow alleys / retaining walls within 10 m
    const float dxBox = (px < b.x1) ? (b.x1 - px) : ((px > b.x2) ? (px - b.x2) : 0.0f);
    const float dyBox = (py < b.y1) ? (b.y1 - py) : ((py > b.y2) ? (py - b.y2) : 0.0f);
    const float wallDist = std::hypot(dxBox, dyBox);
    if (wallDist > 0.25f && wallDist < 10.0f) {
      const float wallH = Clamp01((b.z2 - pz - 2.0f) / 14.0f);
      const float wallProx = (1.0f - wallDist / 10.0f) * wallH;
      canyonAccum += wallProx * 0.14f;
    }

    // Skip ray-blocking if receiver or transmitter is inside the box footprint
    // (avoids treating the transmitter's own host building/mast AABB as an obstacle)
    if ((dxBox <= 0.0f && dyBox <= 0.0f) ||
        (txX >= b.x1 && txX <= b.x2 && txY >= b.y1 && txY <= b.y2)) {
      continue;
    }

    // 2D ray-vs-AABB slab intersection from TX -> player
    float tx0 = (b.x1 - txX) * invRx;
    float tx1 = (b.x2 - txX) * invRx;
    if (tx0 > tx1) {
      const float tmp = tx0;
      tx0 = tx1;
      tx1 = tmp;
    }
    float ty0 = (b.y1 - txY) * invRy;
    float ty1 = (b.y2 - txY) * invRy;
    if (ty0 > ty1) {
      const float tmp = ty0;
      ty0 = ty1;
      ty1 = tmp;
    }
    const float tEnter = (tx0 > ty0) ? tx0 : ty0;
    const float tExit = (tx1 < ty1) ? tx1 : ty1;
    if (tExit < tEnter || tExit <= 0.02f || tEnter >= 0.995f) {
      continue;
    }

    const float exitClamped = (tExit < 1.0f) ? tExit : 1.0f;
    const float dWall = (1.0f - exitClamped) * rayLen;
    if (dWall > 180.0f) {
      continue;
    }
    const float effDist = (dWall > 6.0f) ? dWall : 6.0f;
    const float diffAngle = (b.z2 - pz) / effDist - txSlope;
    if (diffAngle <= -0.02f) {
      continue;
    }
    const float distFade = 1.0f - Clamp01((dWall - 90.0f) / 90.0f);
    const float s = Clamp01((diffAngle + 0.02f) / 0.65f) * distFade;
    if (s > peakRayShadow) {
      peakRayShadow = s;
    }
  }

  const float canyonTerm = (canyonAccum < 0.30f) ? canyonAccum : 0.30f;
  const float totalShadow =
      Clamp01((peakRayShadow * 0.42f + canyonTerm) * weight);
  ApplyUrbanShadowBlend(totalShadow, 0.92f, outProgGain, outStaticGain);
}

inline void ComputeHeadRadioSignalMix(float *outProgGain,
                                      float *outStaticGain) {
  const void *entity = GetPlayerEntity();
  if (!entity) {
    *outProgGain = 1.0f;
    *outStaticGain = 0.0f;
    return;
  }

  const float px = GetEntityPosX(entity);
  const float py = GetEntityPosY(entity);
  const float pz = GetEntityPosZ(entity);
  const int32_t coll =
      *reinterpret_cast<const int32_t *>(ADDR_COLLISION_IN_MEMORY);
  const bool inBoat = IsPlayerInRadioBoat();

  const float dx = px - HEAD_TX_X;
  const float dy = py - HEAD_TX_Y;
  const float dist = std::sqrt(dx * dx + dy * dy);

  // Sabotaged rooftop antenna on ind_newradio at (1015.29, -48.09), beacon tip
  // Z = 225.80 m: high elevation keeps the East River corridor listenable down
  // to southern Torrington, while deep mid-island canyons and Upstate valleys
  // suffer heavy static.
  const float tropo = ComputeTropoDuctingFactor();
  const float elev = Clamp01((pz - 16.0f) / 65.0f);
  const float seaFactor = inBoat ? 0.08f : 0.0f;
  const float effDist =
      dist * (1.06f - 0.12f * elev - 0.42f * tropo - seaFactor);

  if (effDist <= 620.0f) {
    *outProgGain = 1.0f;
    *outStaticGain = 0.0f;
  } else if (effDist <= 1150.0f) {
    const float t = (effDist - 620.0f) / 530.0f;
    *outProgGain = 1.0f - 0.14f * t;
    *outStaticGain = 0.18f * t;
  } else if (effDist <= 1700.0f) {
    const float t = (effDist - 1150.0f) / 550.0f;
    *outProgGain = 0.86f - 0.24f * t;
    *outStaticGain = 0.18f + 0.28f * t;
  } else if (effDist <= 2200.0f) {
    const float t = (effDist - 1700.0f) / 500.0f;
    *outProgGain = 0.62f - 0.32f * t;
    *outStaticGain = 0.46f + 0.34f * t;
  } else {
    const float t = Clamp01((effDist - 2200.0f) / 450.0f);
    *outProgGain = 0.30f - 0.16f * t;
    *outStaticGain = 0.80f + 0.14f * t;
  }

  if (coll == LEVEL_COMMERCIAL && !inBoat) {
    // Mid/south Staunton skyscraper shadow (strongest west of X = 395, lighter
    // along the eastern waterfront edge at X = 395..450)
    const float westOfShore = Clamp01((435.0f - px) / 95.0f);
    const float southOfNewport = Clamp01((-350.0f - py) / 140.0f);
    const float roofRelief = 1.0f - Clamp01((pz - 30.0f) / 45.0f);
    const float stauntonCanyon = westOfShore * southOfNewport * roofRelief;
    if (stauntonCanyon > 0.0f) {
      *outProgGain *= (1.0f - 0.24f * stauntonCanyon);
      *outStaticGain =
          *outStaticGain + (0.78f - *outStaticGain) * (0.36f * stauntonCanyon);
    }

    // Belleville Park open basin & hill (X = -45..95, Y = -890..-480):
    // reduces canyon attenuation inside the open park and clears on the ridge.
    const float parkX =
        Clamp01((px - (-48.0f)) / 18.0f) * Clamp01((98.0f - px) / 18.0f);
    const float parkY =
        Clamp01((py - (-892.0f)) / 22.0f) * Clamp01((-475.0f - py) / 25.0f);
    const float parkHill = Clamp01((pz - 25.0f) / 10.0f);
    const float parkRelief = parkX * parkY * (0.40f + 0.50f * parkHill);
    if (parkRelief > 0.0f) {
      *outProgGain =
          *outProgGain + (0.88f - *outProgGain) * (0.45f * parkRelief);
      *outStaticGain *= (1.0f - 0.55f * parkRelief);
    }

    // Tall brick towers east of the avenue & Liberty Campus courtyard
    // (X = 35..265, Y = -425..-220) block the ENE sightline from Harwood
    // (1015.29, -48.09), feathering stereo into mono along (45.86, -277.64)
    // and (91.78, -280.88) and collapsing to mono inside the campus alleys.
    const float headCampusEast = Clamp01((265.0f - px) / 25.0f);
    const float headCampusWest = Clamp01((px - 30.0f) / 25.0f);
    const float headCampusNorth = Clamp01((-215.0f - py) / 25.0f);
    const float headCampusSouth = Clamp01((py - (-425.0f)) / 25.0f);
    const float headCampusElev = 1.0f - Clamp01((pz - 28.0f) / 10.0f);
    const float headCampusShadow = headCampusEast * headCampusWest *
                                   headCampusNorth * headCampusSouth *
                                   headCampusElev;
    if (headCampusShadow > 0.0f) {
      *outProgGain *= (1.0f - 0.18f * headCampusShadow);
      *outStaticGain = *outStaticGain +
                       (0.64f - *outStaticGain) * (0.40f * headCampusShadow);
    }

    // Sunken Fort Staunton retaining-wall pocket (426.69, -410.15, Z = 20.53 m)
    const float fortPocket =
        Clamp01((460.0f - px) / 35.0f) * Clamp01((px - 375.0f) / 35.0f) *
        Clamp01((-365.0f - py) / 30.0f) * Clamp01((py - (-455.0f)) / 30.0f) *
        Clamp01((23.5f - pz) / 3.5f);
    if (fortPocket > 0.0f) {
      *outProgGain *= (1.0f - 0.16f * fortPocket);
      *outStaticGain =
          *outStaticGain + (0.58f - *outStaticGain) * (0.34f * fortPocket);
    }

  } else if (coll == LEVEL_SUBURBAN && !inBoat) {
    // Upstate (Shoreside Vale) valley dead-zone penalty from the sabotaged
    // antenna: Wichita Gardens, Pike Creek basin, Airport, and Dam floor sit in
    // thick "frying bacon" static below Z = 38 m, while climbing Cedar Grove's
    // ridge (Z = 55..90 m) or crossing the Lift Bridge deck recovers reception.
    const float valleyDepth =
        Clamp01((38.0f - pz) / 30.0f) * (1.0f - 0.48f * tropo);
    const float ridgeClimb = Clamp01((pz - 42.0f) / 46.0f);

    *outProgGain *= (1.0f - 0.58f * valleyDepth);
    *outStaticGain =
        *outStaticGain + (0.96f - *outStaticGain) * (0.72f * valleyDepth);

    // Climbing the Cedar Grove ridge restores listenable mono/blended signal
    *outProgGain = *outProgGain + (0.78f - *outProgGain) * (0.75f * ridgeClimb);
    *outStaticGain *= (1.0f - 0.68f * ridgeClimb);

    // Shoreside Lift Bridge deck sits above the valley clutter
    float bridgeW = 0.0f;
    if (IsOnLiftBridgeAfterLoop(px, py, pz)) {
      bridgeW = 1.0f;
    } else if (px >= -605.0f && px < -575.0f && py >= -662.0f &&
               py <= -560.0f && pz >= 24.0f) {
      bridgeW = Clamp01((px - (-605.0f)) / 30.0f);
    }
    if (bridgeW > 0.0f) {
      const float bridgeProg = 0.52f;
      const float bridgeStatic = 0.48f;
      *outProgGain = *outProgGain + (bridgeProg - *outProgGain) * bridgeW;
      *outStaticGain =
          *outStaticGain + (bridgeStatic - *outStaticGain) * bridgeW;
    }

    // Pocket radio on foot gets hit even harder in the Upstate valleys
    const bool onFoot =
        !IsPlayerInCityBus() &&
        !Hook_PlayerInCar(reinterpret_cast<void *>(ADDR_MUSIC_MANAGER), 0);
    if (onFoot && valleyDepth > 0.15f) {
      const float footValley = Clamp01((valleyDepth - 0.15f) / 0.65f);
      *outProgGain *= (1.0f - 0.65f * footValley);
      *outStaticGain =
          *outStaticGain + (0.98f - *outStaticGain) * (0.55f * footValley);
    }
  } else if (coll == LEVEL_INDUSTRIAL && !inBoat) {
    // Chinatown alleyway (X = 1055..1068, Y = -595..-500): ~9m-wide canyon
    // flanked by newbuildind (172.7m tall on west) and ind_tendragblk (31.2m
    // on east) plus El-Train tracks to the north — causes multipath hiss.
    float ptShadow = BoxShadow(px, py, pz, 1052.0f, 1071.0f, 5.0f, -598.0f,
                               -496.0f, 14.0f, 34.0f, 12.0f, 0.24f);
    // South shadow of newbuildind (172.7m tower at 1019.5, -560.2)
    const float towerSouth = BoxShadow(px, py, pz, 975.0f, 1068.0f, 30.0f,
                                       -690.0f, -585.0f, 25.0f, 32.0f, 14.0f,
                                       0.22f);
    if (towerSouth > ptShadow) ptShadow = towerSouth;
    // Trenton / Portland Docks low industrial block clutter
    const float docksClutter = BoxShadow(px, py, pz, 1070.0f, 1460.0f, 60.0f,
                                         -1120.0f, -620.0f, 60.0f, 24.0f,
                                         14.0f, 0.14f);
    if (docksClutter > ptShadow) ptShadow = docksClutter;
    ApplyUrbanShadowBlend(ptShadow, 0.88f, outProgGain, outStaticGain);
  }

  ApplyTerrainLineOfSightShadow(HEAD_TX_X, HEAD_TX_Y, 225.80f, px, py, pz,
                                outProgGain, outStaticGain);
  ApplyPortlandBuildingDiffraction(HEAD_TX_X, HEAD_TX_Y, 225.80f, px, py, pz,
                                   0.50f, outProgGain, outStaticGain);
  ApplyUndergroundFade(px, py, pz, true, outProgGain, outStaticGain);
}

inline void ComputeRadialSignalMix(float px, float py, float pz, float txX,
                                   float txY, float txZ,
                                   bool useStauntonTunnelSpline,
                                   float *outProgGain, float *outStaticGain) {
  const float dx = px - txX;
  const float dy = py - txY;
  const float dist = std::sqrt(dx * dx + dy * dy);

  if (dist <= 150.0f) {
    *outProgGain = 1.0f;
    *outStaticGain = 0.0f;
  } else if (dist <= 350.0f) {
    const float t = (dist - 150.0f) / 200.0f;
    *outProgGain = 1.0f - 0.12f * t;
    *outStaticGain = 0.30f * t;
  } else if (dist <= 700.0f) {
    const float t = (dist - 350.0f) / 350.0f;
    *outProgGain = 0.88f - 0.22f * t;
    *outStaticGain = 0.30f + 0.28f * t;
  } else if (dist <= 1150.0f) {
    const float t = (dist - 700.0f) / 450.0f;
    *outProgGain = 0.66f - 0.38f * t;
    *outStaticGain = 0.58f + 0.32f * t;
  } else {
    float t = (dist - 1150.0f) / 200.0f;
    if (t > 1.0f) {
      t = 1.0f;
    }
    *outProgGain = 0.28f * (1.0f - t);
    *outStaticGain = 0.90f + 0.10f * t;
  }

  ApplyTerrainLineOfSightShadow(txX, txY, txZ, px, py, pz, outProgGain,
                                outStaticGain);
  ApplyUndergroundFade(px, py, pz, useStauntonTunnelSpline, outProgGain,
                       outStaticGain);
}

inline void ComputeWtokRadialMix(float px, float py, float *outProgGain,
                                 float *outStaticGain) {
  const float dx = px - WTOK_TX_X;
  const float dy = py - WTOK_TX_Y;
  const float dist = std::sqrt(dx * dx + dy * dy);
  const float tropo = ComputeTropoDuctingFactor();
  const float seaFactor = IsPlayerInRadioBoat() ? 0.08f : 0.0f;
  const float effDist = dist * (1.02f - 0.40f * tropo - seaFactor);

  if (effDist <= 720.0f) {
    *outProgGain = 1.0f;
    *outStaticGain = 0.0f;
  } else if (effDist <= 1250.0f) {
    const float t = (effDist - 720.0f) / 530.0f;
    *outProgGain = 1.0f - 0.14f * t;
    *outStaticGain = 0.18f * t;
  } else if (effDist <= 1850.0f) {
    const float t = (effDist - 1250.0f) / 600.0f;
    *outProgGain = 0.86f - 0.32f * t;
    *outStaticGain = 0.18f + 0.36f * t;
  } else if (effDist <= 2550.0f) {
    const float t = (effDist - 1850.0f) / 700.0f;
    *outProgGain = 0.54f - 0.24f * t;
    *outStaticGain = 0.54f + 0.26f * t;
  } else {
    const float t = Clamp01((effDist - 2550.0f) / 400.0f);
    *outProgGain = 0.30f - 0.10f * t;
    *outStaticGain = 0.80f + 0.08f * t;
  }
}

inline void ComputeWlsuPortlandMix(float px, float py, float pz,
                                   float *outProgGain, float *outStaticGain) {
  const float dx = px - WLSU_TX_X;
  const float dy = py - WLSU_TX_Y;
  const float dist = std::sqrt(dx * dx + dy * dy);
  const float tropo = ComputeTropoDuctingFactor();
  const bool inBoat = IsPlayerInRadioBoat();

  // Tie Portland signal reach smoothly to receiver altitude (`pz`): low
  // street/waterfront basins suffer heavy clutter and drop into pure static
  // along the far east shore, while Callahan Bridge, rooftops, St. Mark's
  // crest, and Salvatore's Mansion rooftop lift reception proportionally.
  const float elev = Clamp01((pz - 5.0f) / 65.0f);
  const float seaFactor = inBoat ? 0.10f : 0.0f;
  const float effDist =
      dist * (1.16f - 0.18f * elev - 0.48f * tropo - seaFactor);

  if (effDist <= 150.0f) {
    *outProgGain = 1.0f;
    *outStaticGain = 0.0f;
  } else if (effDist <= 380.0f) {
    const float t = (effDist - 150.0f) / 230.0f;
    *outProgGain = 1.0f - 0.14f * t;
    *outStaticGain = 0.32f * t;
  } else if (effDist <= 760.0f) {
    const float t = (effDist - 380.0f) / 380.0f;
    *outProgGain = 0.86f - 0.26f * t;
    *outStaticGain = 0.32f + 0.30f * t;
  } else if (effDist <= 1220.0f) {
    const float t = (effDist - 760.0f) / 460.0f;
    *outProgGain = 0.60f - 0.38f * t;
    *outStaticGain = 0.62f + 0.25f * t;
  } else {
    const float t = Clamp01((effDist - 1220.0f) / 320.0f);
    *outProgGain = 0.22f * (1.0f - t);
    *outStaticGain = 0.87f + 0.13f * t;
  }

  if (!inBoat) {
    const float lowClutter = Clamp01((24.0f - pz) / 20.0f);
    *outProgGain *= (1.0f - 0.42f * lowClutter);
    *outStaticGain =
        *outStaticGain + (0.98f - *outStaticGain) * (0.48f * lowClutter);

    // Portland low-rise urban blocks + Saint Mark's leeward east slope
    float ptShadow = 0.0f;
    const float chinaX =
        Clamp01((px - 820.0f) / 50.0f) * Clamp01((1070.0f - px) / 50.0f);
    const float chinaY =
        Clamp01((py + 780.0f) / 60.0f) * Clamp01((-360.0f - py) / 60.0f);
    const float chinaS = chinaX * chinaY * Clamp01((24.0f - pz) / 14.0f) * 0.18f;
    if (chinaS > ptShadow) ptShadow = chinaS;

    const float indX =
        Clamp01((px - 1070.0f) / 60.0f) * Clamp01((1460.0f - px) / 60.0f);
    const float indY =
        Clamp01((py + 1120.0f) / 60.0f) * Clamp01((-620.0f - py) / 60.0f);
    const float indS = indX * indY * Clamp01((24.0f - pz) / 14.0f) * 0.16f;
    if (indS > ptShadow) ptShadow = indS;

    const float hillX = Clamp01((px - 1380.0f) / 60.0f);
    const float hillY =
        Clamp01((py + 460.0f) / 60.0f) * Clamp01((-40.0f - py) / 60.0f);
    const float hillS = hillX * hillY * Clamp01((26.0f - pz) / 16.0f) * 0.36f;
    if (hillS > ptShadow) ptShadow = hillS;

    if (ptShadow > 0.0f) {
      *outProgGain *= (1.0f - ptShadow);
      *outStaticGain =
          *outStaticGain + (0.98f - *outStaticGain) * (ptShadow * 0.85f);
    }
  }

  ApplyTerrainLineOfSightShadow(WLSU_TX_X, WLSU_TX_Y, 68.0f, px, py, pz,
                                outProgGain, outStaticGain);
  ApplyPortlandBuildingDiffraction(WLSU_TX_X, WLSU_TX_Y, 68.0f, px, py, pz,
                                   1.0f, outProgGain, outStaticGain);
  ApplyUndergroundFade(px, py, pz, false, outProgGain, outStaticGain);
}

inline void ComputeWlsuSignalMix(float *outProgGain, float *outStaticGain) {
  const void *entity = GetPlayerEntity();
  if (!entity) {
    *outProgGain = 1.0f;
    *outStaticGain = 0.0f;
    return;
  }

  const float px = GetEntityPosX(entity);
  const float py = GetEntityPosY(entity);
  const float pz = GetEntityPosZ(entity);
  const int32_t coll =
      *reinterpret_cast<const int32_t *>(ADDR_COLLISION_IN_MEMORY);

  if (coll == LEVEL_INDUSTRIAL) {
    ComputeWlsuPortlandMix(px, py, pz, outProgGain, outStaticGain);
    return;
  }

  if (coll == LEVEL_COMMERCIAL) {
    ComputeRadialSignalMix(px, py, pz, WLSU_TX_X, WLSU_TX_Y, 68.0f, true,
                           outProgGain, outStaticGain);
    if (!IsPlayerInRadioBoat()) {
      // WLSU_TX at 68m Z on Liberty Campus sits lower than surrounding
      // Torrington / Bedford Point skyscrapers (60..180m) and Newport towers.
      float stShadow = BoxShadow(px, py, pz, 40.0f, 410.0f, 55.0f, -1580.0f,
                                 -840.0f, 70.0f, 34.0f, 16.0f, 0.28f);
      const float stMid = BoxShadow(px, py, pz, 265.0f, 440.0f, 45.0f, -820.0f,
                                    -220.0f, 55.0f, 28.0f, 14.0f, 0.16f);
      if (stMid > stShadow) stShadow = stMid;
      ApplyUrbanShadowBlend(stShadow, 0.88f, outProgGain, outStaticGain);
    }
    return;
  }

  if (coll == LEVEL_SUBURBAN) {
    const float dx = px - WLSU_TX_X;
    const float dy = py - WLSU_TX_Y;
    const float dist = std::sqrt(dx * dx + dy * dy);
    const float tropo = ComputeTropoDuctingFactor();

    // Shoreside Vale stays buried under thick static across the island,
    // noticeably clearer than Salvatore's Mansion rooftop in Portland
    // (0.19..0.28 prog / 0.88..0.78 static) and tied smoothly to elevation +
    // distance from Liberty Campus.
    const float distNorm = Clamp01((dist - 620.0f) / 1080.0f);
    const float elevNorm =
        IsPlayerInRadioBoat() ? 0.35f : Clamp01((pz - 2.0f) / 88.0f);
    *outProgGain = 0.38f - 0.07f * distNorm + 0.11f * elevNorm + 0.45f * tropo;
    *outStaticGain =
        0.71f + 0.06f * distNorm - 0.10f * elevNorm - 0.48f * tropo;

    // Seamless transition across the Shoreside Lift Bridge deck into Staunton.
    float bridgeW = 0.0f;
    if (IsOnLiftBridgeAfterLoop(px, py, pz)) {
      bridgeW = 1.0f;
    } else if (px >= -615.0f && px < -575.0f && py >= -662.0f &&
               py <= -560.0f && pz >= 24.0f) {
      bridgeW = Clamp01((px - (-615.0f)) / 40.0f);
    }
    if (bridgeW > 0.0f) {
      float bridgeProg = 1.0f;
      float bridgeStatic = 0.0f;
      ComputeRadialSignalMix(px, py, pz, WLSU_TX_X, WLSU_TX_Y, 68.0f, false,
                             &bridgeProg, &bridgeStatic);
      *outProgGain = *outProgGain + (bridgeProg - *outProgGain) * bridgeW;
      *outStaticGain =
          *outStaticGain + (bridgeStatic - *outStaticGain) * bridgeW;
    }

    // Cedar Grove blocked tunnel entrances (`hill_tunnel2` at -280.3, 456.1
    // and `hill_tunnel1` at -890.2, 606.1) -> northern mountain hill climb
    // (`landpart_mount1..4`, `clif12_2`, `nshore_gnd01..06`): breaks up into
    // rising static near the tunnel mouth, then fades completely out as the
    // player climbs onto the northern ridge.
    const float hillMask =
        Clamp01((py - 375.0f) / 25.0f) * Clamp01((px - (-860.0f)) / 70.0f);
    const float dT2 = std::hypot(px - (-280.3f), py - 456.1f);
    const float t2Prox = Clamp01((80.0f - dT2) / 52.0f) * 0.38f;
    const float dT1 = std::hypot(px - (-890.2f), py - 606.1f);
    const float t1Prox = Clamp01((75.0f - dT1) / 50.0f) * 0.38f;
    const float tunnelFade = (t2Prox > t1Prox) ? t2Prox : t1Prox;

    const float hillClimbFade = hillMask * Clamp01((pz - 83.5f) / 44.5f);
    const float ridgeNorthFade =
        Clamp01((py - 460.0f) / 145.0f) * Clamp01((px - (-860.0f)) / 70.0f);
    float hillFade = tunnelFade;
    if (hillClimbFade > hillFade) {
      hillFade = hillClimbFade;
    }
    if (ridgeNorthFade > hillFade) {
      hillFade = ridgeNorthFade;
    }
    hillFade = Clamp01(hillFade);

    if (hillFade > 0.0f) {
      constexpr float kHillKnee = 0.65f;
      if (hillFade < kHillKnee) {
        const float u = hillFade / kHillKnee;
        *outProgGain *= (1.0f - u) * (1.0f - 0.25f * u);
        *outStaticGain = *outStaticGain + (0.94f - *outStaticGain) *
                                              (1.0f - (1.0f - u) * (1.0f - u));
      } else {
        const float u = (hillFade - kHillKnee) / (1.0f - kHillKnee);
        const float staticAtKnee =
            (*outStaticGain > 0.94f) ? *outStaticGain : 0.94f;
        *outProgGain = 0.0f;
        *outStaticGain = staticAtKnee * (1.0f - u);
      }
    }

    // Shoreside Vale building & terrain shadows (from WLSU at Liberty Campus
    // to the East)
    if (!IsPlayerInRadioBoat()) {
      float subShadow = 0.0f;
      // Wichita Gardens brick apartment canyon
      const float wgX =
          Clamp01((px + 710.0f) / 50.0f) * Clamp01((-470.0f - px) / 50.0f);
      const float wgY =
          Clamp01((py + 360.0f) / 50.0f) * Clamp01((-90.0f - py) / 50.0f);
      const float wgS = wgX * wgY * Clamp01((24.0f - pz) / 14.0f) * 0.22f;
      if (wgS > subShadow) subShadow = wgS;

      // Pike Creek industrial warehouses & silos
      const float pkX =
          Clamp01((px + 1260.0f) / 60.0f) * Clamp01((-960.0f - px) / 60.0f);
      const float pkY =
          Clamp01((py + 240.0f) / 60.0f) * Clamp01((120.0f - py) / 60.0f);
      const float pkS = pkX * pkY * Clamp01((54.0f - pz) / 14.0f) * 0.20f;
      if (pkS > subShadow) subShadow = pkS;

      // Cedar Grove west-facing slope behind mansion crest
      const float cgX =
          Clamp01((px + 760.0f) / 60.0f) * Clamp01((-520.0f - px) / 60.0f);
      const float cgY =
          Clamp01((py - 180.0f) / 50.0f) * Clamp01((390.0f - py) / 50.0f);
      const float cgS = cgX * cgY * Clamp01((72.0f - pz) / 18.0f) * 0.24f;
      if (cgS > subShadow) subShadow = cgS;

      // Cochrane Dam lower gorge floor (deeply shielded below dam crest)
      const float damX =
          Clamp01((px + 1250.0f) / 60.0f) * Clamp01((-960.0f - px) / 60.0f);
      const float damY =
          Clamp01((py - 160.0f) / 50.0f) * Clamp01((390.0f - py) / 50.0f);
      const float damS = damX * damY * Clamp01((28.0f - pz) / 16.0f) * 0.34f;
      if (damS > subShadow) subShadow = damS;

      if (subShadow > 0.0f) {
        *outProgGain *= (1.0f - subShadow);
        *outStaticGain =
            *outStaticGain + (0.98f - *outStaticGain) * (subShadow * 0.85f);
      }
    }

    ApplyTerrainLineOfSightShadow(WLSU_TX_X, WLSU_TX_Y, 68.0f, px, py, pz,
                                  outProgGain, outStaticGain);
    ApplyUndergroundFade(px, py, pz, false, outProgGain, outStaticGain);
    return;
  }

  ComputeRadialSignalMix(px, py, pz, WLSU_TX_X, WLSU_TX_Y, 68.0f, false,
                         outProgGain, outStaticGain);
}

inline void ComputeWpsaSignalMix(float *outProgGain, float *outStaticGain) {
  const void *entity = GetPlayerEntity();
  if (!entity) {
    *outProgGain = 1.0f;
    *outStaticGain = 0.0f;
    return;
  }

  const float px = GetEntityPosX(entity);
  const float py = GetEntityPosY(entity);
  const float pz = GetEntityPosZ(entity);
  const float dx = px - WPSA_TX_X;
  const float dy = py - WPSA_TX_Y;
  const float dist = std::sqrt(dx * dx + dy * dy);
  const float tropo = ComputeTropoDuctingFactor();
  const bool inBoat = IsPlayerInRadioBoat();

  // High-elevation ridge transmitter: higher receiver altitude improves
  // line-of-sight
  const float elev = Clamp01((pz - 15.0f) / 75.0f);
  const float seaFactor = inBoat ? 0.08f : 0.0f;
  const float effDist =
      dist * (1.10f - 0.15f * elev - 0.38f * tropo - seaFactor);

  if (effDist <= 1200.0f) {
    *outProgGain = 1.0f;
    *outStaticGain = 0.0f;
  } else if (effDist <= 1850.0f) {
    const float t = (effDist - 1200.0f) / 650.0f;
    *outProgGain = 1.0f - 0.14f * t;
    *outStaticGain = 0.20f * t;
  } else if (effDist <= 2550.0f) {
    const float t = (effDist - 1850.0f) / 700.0f;
    *outProgGain = 0.86f - 0.28f * t;
    *outStaticGain = 0.20f + 0.32f * t;
  } else if (effDist <= 3150.0f) {
    const float t = (effDist - 2550.0f) / 600.0f;
    *outProgGain = 0.58f - 0.26f * t;
    *outStaticGain = 0.52f + 0.28f * t;
  } else {
    const float t = Clamp01((effDist - 3150.0f) / 500.0f);
    *outProgGain = 0.32f - 0.14f * t;
    *outStaticGain = 0.80f + 0.12f * t;
  }

  // Low waterfront/valley clutter penalty on land when far from northern ridge
  if (!inBoat && dist > 800.0f) {
    const float farMask = Clamp01((dist - 800.0f) / 600.0f);
    const float lowClutter = Clamp01((22.0f - pz) / 18.0f) * farMask;
    *outProgGain *= (1.0f - 0.25f * lowClutter);
    *outStaticGain =
        *outStaticGain + (0.94f - *outStaticGain) * (0.30f * lowClutter);
  }

  if (!inBoat) {
    float wpsaShadow = 0.0f;
    // Staunton: Torrington / Bedford Point skyscraper core & Newport blocks
    const float stCore = BoxShadow(px, py, pz, 40.0f, 390.0f, 60.0f, -1550.0f,
                                   -850.0f, 80.0f, 34.0f, 16.0f, 0.30f);
    const float stMid = BoxShadow(px, py, pz, 120.0f, 420.0f, 50.0f, -800.0f,
                                  -200.0f, 60.0f, 28.0f, 14.0f, 0.18f);
    // Portland: Chinatown / Red Light, Chinatown alley, Trenton / Docks, St. Mark's
    const float ptChina = BoxShadow(px, py, pz, 820.0f, 1070.0f, 50.0f, -780.0f,
                                    -360.0f, 60.0f, 24.0f, 14.0f, 0.16f);
    const float ptAlley = BoxShadow(px, py, pz, 1052.0f, 1071.0f, 5.0f, -598.0f,
                                    -496.0f, 14.0f, 34.0f, 12.0f, 0.20f);
    const float ptInd = BoxShadow(px, py, pz, 1070.0f, 1460.0f, 60.0f, -1120.0f,
                                  -620.0f, 60.0f, 24.0f, 14.0f, 0.14f);
    const float ptHill = BoxShadow(px, py, pz, 1380.0f, 1700.0f, 60.0f, -460.0f,
                                   -40.0f, 60.0f, 26.0f, 16.0f, 0.28f);
    // Shoreside: Wichita Gardens, Pike Creek warehouses, Cochrane Dam gorge
    const float subWg = BoxShadow(px, py, pz, -660.0f, -440.0f, 45.0f, -90.0f,
                                  95.0f, 45.0f, 30.0f, 16.0f, 0.20f);
    const float subPike = BoxShadow(px, py, pz, -1240.0f, -820.0f, 60.0f,
                                    -360.0f, 80.0f, 55.0f, 22.0f, 12.0f, 0.18f);
    const float subDam = BoxShadow(px, py, pz, -1260.0f, -920.0f, 55.0f, 190.0f,
                                   480.0f, 55.0f, 28.0f, 18.0f, 0.30f);

    const float candidates[] = {stCore, stMid, ptChina, ptAlley, ptInd,
                                ptHill, subWg, subPike, subDam};
    for (float s : candidates) {
      if (s > wpsaShadow) wpsaShadow = s;
    }
    ApplyUrbanShadowBlend(wpsaShadow, 0.94f, outProgGain, outStaticGain);
  }

  ApplyTerrainLineOfSightShadow(WPSA_TX_X, WPSA_TX_Y, 165.0f, px, py, pz,
                                outProgGain, outStaticGain);
  ApplyPortlandBuildingDiffraction(WPSA_TX_X, WPSA_TX_Y, 165.0f, px, py, pz,
                                   1.0f, outProgGain, outStaticGain);
  ApplyUndergroundFade(px, py, pz, true, outProgGain, outStaticGain);
}

inline bool IsObservatoryVanillaStation(int32_t stationId) {
  // 0 = WKWS (Head Radio), 5 = WPSA (Game Radio), 9+ = WLSU / WTOK / Police /
  // Off
  if (stationId <= 0 || stationId == 5 || stationId > 8) {
    return false;
  }
  return true;
}

inline void ComputeObservatorySignalMix(float *outProgGain,
                                        float *outStaticGain) {
  const void *entity = GetPlayerEntity();
  if (!entity) {
    *outProgGain = 1.0f;
    *outStaticGain = 0.0f;
    return;
  }

  const float px = GetEntityPosX(entity);
  const float py = GetEntityPosY(entity);
  const float pz = GetEntityPosZ(entity);
  const float dx = px - OBS_TX_X;
  const float dy = py - OBS_TX_Y;
  const float dist = std::sqrt(dx * dx + dy * dy);
  const float tropo = ComputeTropoDuctingFactor();
  const bool inBoat = IsPlayerInRadioBoat();

  // High-elevation Observatory mast (~207m Z): receiver altitude improves
  // line-of-sight
  const float elev = Clamp01((pz - 15.0f) / 75.0f);
  const float seaFactor = inBoat ? 0.08f : 0.0f;
  const float effDist =
      dist * (1.10f - 0.15f * elev - 0.38f * tropo - seaFactor);

  // Calibrated slightly tighter than WPSA since (-578.87, 546.74) is
  // centrally located
  if (effDist <= 1050.0f) {
    *outProgGain = 1.0f;
    *outStaticGain = 0.0f;
  } else if (effDist <= 1650.0f) {
    const float t = (effDist - 1050.0f) / 600.0f;
    *outProgGain = 1.0f - 0.14f * t;
    *outStaticGain = 0.20f * t;
  } else if (effDist <= 2250.0f) {
    const float t = (effDist - 1650.0f) / 600.0f;
    *outProgGain = 0.86f - 0.28f * t;
    *outStaticGain = 0.20f + 0.32f * t;
  } else if (effDist <= 2850.0f) {
    const float t = (effDist - 2250.0f) / 600.0f;
    *outProgGain = 0.58f - 0.26f * t;
    *outStaticGain = 0.52f + 0.28f * t;
  } else {
    const float t = Clamp01((effDist - 2850.0f) / 500.0f);
    *outProgGain = 0.32f - 0.14f * t;
    *outStaticGain = 0.80f + 0.12f * t;
  }

  // Ground-clutter penalty in low-lying river valleys and dense downtown
  // streets
  if (!inBoat && dist > 800.0f && pz < 22.0f) {
    const float farMask = Clamp01((dist - 800.0f) / 400.0f);
    const float lowClutter = (22.0f - pz) / 18.0f;
    *outProgGain *= (1.0f - 0.25f * farMask * lowClutter);
    *outStaticGain = *outStaticGain +
                     (0.94f - *outStaticGain) * (0.30f * farMask * lowClutter);
  }

  // Staunton Island & Portland building/hillside urban-canyon shadowing
  // (Observatory mast at 207m Z arrives from NW at ~4-8 deg downward angle,
  // so tall Staunton skyscrapers and dense Portland blocks cast smooth
  // street-level SE shadows without blocking rooftops or bridges).
  if (!inBoat) {
    float urbanShadow = 0.0f;

    // Staunton: Bedford Point / Torrington skyscraper core (tallest towers ->
    // strongest urban-canyon diffraction shadow despite closer distance)
    const float stCoreX =
        Clamp01((px - 40.0f) / 60.0f) * Clamp01((390.0f - px) / 60.0f);
    const float stCoreY =
        Clamp01((py + 1550.0f) / 80.0f) * Clamp01((-850.0f - py) / 80.0f);
    const float stCoreElev = Clamp01((34.0f - pz) / 16.0f);
    const float stTowerShadow = stCoreX * stCoreY * stCoreElev * 0.34f;
    if (stTowerShadow > urbanShadow) urbanShadow = stTowerShadow;

    // Staunton: Newport / Fort Staunton mid-rise blocks
    const float stMidX =
        Clamp01((px - 120.0f) / 50.0f) * Clamp01((420.0f - px) / 50.0f);
    const float stMidY =
        Clamp01((py + 800.0f) / 60.0f) * Clamp01((-200.0f - py) / 60.0f);
    const float stMidElev = Clamp01((28.0f - pz) / 14.0f);
    const float stMidShadow = stMidX * stMidY * stMidElev * 0.20f;
    if (stMidShadow > urbanShadow) urbanShadow = stMidShadow;

    // Portland: Chinatown / Red Light District low-rise tenements (milder
    // building shadow than Staunton; distance + El-train canopy compound it)
    const float ptChinaX =
        Clamp01((px - 820.0f) / 50.0f) * Clamp01((1070.0f - px) / 50.0f);
    const float ptChinaY =
        Clamp01((py + 780.0f) / 60.0f) * Clamp01((-360.0f - py) / 60.0f);
    const float ptChinaElev = Clamp01((24.0f - pz) / 14.0f);
    const float ptChinaShadow = ptChinaX * ptChinaY * ptChinaElev * 0.18f;
    if (ptChinaShadow > urbanShadow) urbanShadow = ptChinaShadow;

    // Portland: Trenton / Portland Docks low industrial blocks
    const float ptIndX =
        Clamp01((px - 1070.0f) / 60.0f) * Clamp01((1460.0f - px) / 60.0f);
    const float ptIndY =
        Clamp01((py + 1120.0f) / 60.0f) * Clamp01((-620.0f - py) / 60.0f);
    const float ptIndElev = Clamp01((24.0f - pz) / 14.0f);
    const float ptIndShadow = ptIndX * ptIndY * ptIndElev * 0.16f;
    if (ptIndShadow > urbanShadow) urbanShadow = ptIndShadow;

    // Portland: Saint Mark's ridge leeward east slope (SE behind 50m hill)
    const float ptHillX = Clamp01((px - 1380.0f) / 60.0f);
    const float ptHillY =
        Clamp01((py + 460.0f) / 60.0f) * Clamp01((-40.0f - py) / 60.0f);
    const float ptHillElev = Clamp01((26.0f - pz) / 16.0f);
    const float ptHillShadow = ptHillX * ptHillY * ptHillElev * 0.36f;
    if (ptHillShadow > urbanShadow) urbanShadow = ptHillShadow;

    // Portland: Chinatown alleyway (9m canyon beside 172.7m newbuildind)
    const float ptAlley = BoxShadow(px, py, pz, 1052.0f, 1071.0f, 5.0f, -598.0f,
                                    -496.0f, 14.0f, 34.0f, 12.0f, 0.20f);
    if (ptAlley > urbanShadow) urbanShadow = ptAlley;

    // Shoreside Vale: Wichita Gardens, Pike Creek warehouses, Cochrane Dam gorge
    const float subWg = BoxShadow(px, py, pz, -660.0f, -440.0f, 45.0f, -90.0f,
                                  95.0f, 45.0f, 30.0f, 16.0f, 0.18f);
    if (subWg > urbanShadow) urbanShadow = subWg;
    const float subPike = BoxShadow(px, py, pz, -1240.0f, -820.0f, 60.0f,
                                    -360.0f, 80.0f, 55.0f, 22.0f, 12.0f, 0.16f);
    if (subPike > urbanShadow) urbanShadow = subPike;
    const float subDam = BoxShadow(px, py, pz, -1260.0f, -920.0f, 55.0f, 190.0f,
                                   480.0f, 55.0f, 28.0f, 18.0f, 0.28f);
    if (subDam > urbanShadow) urbanShadow = subDam;

    if (urbanShadow > 0.0f) {
      *outProgGain *= (1.0f - urbanShadow);
      *outStaticGain =
          *outStaticGain + (0.94f - *outStaticGain) * (urbanShadow * 0.85f);
    }
  }

  ApplyTerrainLineOfSightShadow(OBS_TX_X, OBS_TX_Y, 207.0f, px, py, pz,
                                outProgGain, outStaticGain);
  ApplyPortlandBuildingDiffraction(OBS_TX_X, OBS_TX_Y, 207.0f, px, py, pz,
                                   1.0f, outProgGain, outStaticGain);
  ApplyUndergroundFade(px, py, pz, true, outProgGain, outStaticGain);
}

inline void ComputeWtokSignalMix(float *outProgGain, float *outStaticGain) {
  const void *entity = GetPlayerEntity();
  if (!entity) {
    *outProgGain = 1.0f;
    *outStaticGain = 0.0f;
    return;
  }

  const float px = GetEntityPosX(entity);
  const float py = GetEntityPosY(entity);
  const float pz = GetEntityPosZ(entity);
  const int32_t coll =
      *reinterpret_cast<const int32_t *>(ADDR_COLLISION_IN_MEMORY);
  const bool inBoat = IsPlayerInRadioBoat();

  if (coll == LEVEL_INDUSTRIAL) {
    ComputeWtokRadialMix(px, py, outProgGain, outStaticGain);
    ApplyTerrainLineOfSightShadow(WTOK_TX_X, WTOK_TX_Y, 225.80f, px, py, pz,
                                  outProgGain, outStaticGain);
    ApplyUndergroundFade(px, py, pz, false, outProgGain, outStaticGain);
    return;
  }

  if (coll == LEVEL_COMMERCIAL) {
    ComputeWtokRadialMix(px, py, outProgGain, outStaticGain);

    if (inBoat) {
      ApplyTerrainLineOfSightShadow(WTOK_TX_X, WTOK_TX_Y, 225.80f, px, py, pz,
                                    outProgGain, outStaticGain);
      ApplyUndergroundFade(px, py, pz, false, outProgGain, outStaticGain);
      return;
    }

    // East Staunton waterfront promenade keeps clear line-of-sight across
    // the East River (px >= 425 north of Y = -1310.2 and south of Y =
    // -1527; shifted east to px >= 535 only alongside Kenji's Casino
    // between its NE corner (421.84, -1310.18) and south edge (417.42,
    // -1526.63)).
    const float southShoreShift = 110.0f * Clamp01((py - (-1555.0f)) / 30.0f) *
                                  Clamp01((-1310.0f - py) / 25.0f);
    const float eastShadow = Clamp01((425.0f + southShoreShift - px) / 85.0f);
    const float southShadow = Clamp01((-265.0f - py) / 35.0f);
    const float ewDist = std::fabs(py - (-935.0f));
    const float corridorSurface = Clamp01((pz - 20.5f) / 3.5f);
    // Keep the open E-W avenue clear west of X = 275, beginning to fade
    // north of Y = -912.0 (|-912.0 - (-935.0)| = 23.0 m), without clearing
    // the brick Callahan underpass at X = 290..350 (Z = 23..25 m).
    const float corridorEastCap = Clamp01((285.0f - px) / 25.0f);
    const float mainAveClear = (1.0f - Clamp01((ewDist - 23.0f) / 14.0f)) *
                               corridorSurface * corridorEastCap;
    // Cross-street opening between the Y = -812.0 building corner and the
    // next block at Y = -791.0 (21 m gap centered at Y = -801.5, west of
    // X = 285).
    const float northGapDist = std::fabs(py - (-801.5f));
    const float northGapClear = (1.0f - Clamp01((northGapDist - 6.5f) / 5.0f)) *
                                corridorSurface * corridorEastCap;
    const float corridorClear =
        (northGapClear > mainAveClear) ? northGapClear : mainAveClear;
    const float corridorMask = 1.0f - 0.68f * corridorClear;
    const float elevRelief = Clamp01((pz - 30.0f) / 60.0f);
    const float urbanShadow =
        eastShadow * southShadow * corridorMask * (1.0f - 0.85f * elevRelief);

    // Newport -> Belleville Park E-W sunken corridor & central N-S avenue
    // flanked by tall eastern buildings from Liberty Campus down to the
    // Callahan Bridge intersection at Y ~ -900:
    // 1) E-W Liberty Campus southern perimeter (X = -240..315, Y =
    // -465..-340)
    const float trenchEast = Clamp01((315.0f - px) / 35.0f);
    const float trenchWest = Clamp01((px - (-240.0f)) / 40.0f);
    const float trenchNorth = Clamp01((-340.0f - py) / 22.0f);
    const float trenchSouth = Clamp01((py - (-465.0f)) / 24.0f);
    const float trenchRoofRelief = 1.0f - Clamp01((pz - 29.0f) / 18.0f);
    const float trenchDip = Clamp01((27.0f - pz) / 11.0f);
    const float ewTrench = trenchEast * trenchWest * trenchNorth * trenchSouth;

    // 2) Central N-S avenue south of Liberty Campus (X = 105..265,
    // Y = -900..-435) shadowed by the eastern building blocks until the
    // corner opens up at (127.82, -898.91) onto the Callahan Bridge avenue.
    const float aveEast = Clamp01((265.0f - px) / 25.0f);
    const float aveWest = Clamp01((px - 105.0f) / 25.0f);
    const float aveNorth = Clamp01((-435.0f - py) / 25.0f);
    const float aveSouth = Clamp01((py - (-900.0f)) / 14.0f);
    const float nsAveTrench = aveEast * aveWest * aveNorth * aveSouth;

    const float combinedTrench =
        (nsAveTrench > ewTrench) ? nsAveTrench : ewTrench;
    const float newportTrenchShadow =
        combinedTrench * trenchRoofRelief * (0.82f + 0.18f * trenchDip);

    // Liberty Campus enclosed alleys & inner courtyard pocket (X =
    // 115..265, Y = -425..-250, Z < 29 m): walled off from the East River
    // by the eastern campus buildings even north of Y = -372.
    const float campusEast = Clamp01((265.0f - px) / 25.0f);
    const float campusWest = Clamp01((px - 115.0f) / 25.0f);
    const float campusNorth = Clamp01((-250.0f - py) / 25.0f);
    const float campusSouth = Clamp01((py - (-425.0f)) / 25.0f);
    const float campusElev = 1.0f - Clamp01((pz - 27.5f) / 8.0f);
    const float campusAlleyShadow =
        campusEast * campusWest * campusNorth * campusSouth * campusElev;

    // Torrington Casino, Staunton LCPD HQ, south Torrington/Bedford Point
    // towers, and Callahan Bridge sunken underpass walls (X = 275..535,
    // Y = -1620..-910, Z < 27.5 m).
    const float torrEast = Clamp01((425.0f + southShoreShift - px) / 45.0f);
    const float torrWest = Clamp01((px - 275.0f) / 35.0f);
    const float torrNorth = Clamp01((-910.0f - py) / 25.0f);
    const float torrSouth = Clamp01((py - (-1620.0f)) / 45.0f);
    const float torrElev = 1.0f - Clamp01((pz - 26.5f) / 4.5f);
    const float torringtonSouthShadow =
        torrEast * torrWest * torrNorth * torrSouth * torrElev;

    // Tall brick building north of the Callahan Bridge approach (SE corner
    // at (397.10, -882.36), rising above Z = 50 m) casts an ENE shadow onto
    // the western bridge approach up to X ~ 335.
    const float rampBaseX =
        Clamp01((px - 155.0f) / 25.0f) * Clamp01((335.0f - px) / 35.0f);
    const float rampBaseY =
        Clamp01((py - (-965.0f)) / 20.0f) * Clamp01((-875.0f - py) / 18.0f);
    const float rampBaseElev = 1.0f - Clamp01((pz - 38.0f) / 14.0f);
    const float callahanBaseShadow =
        0.65f * rampBaseX * rampBaseY * rampBaseElev;

    const float lowTerrain = 0.50f * Clamp01((23.0f - pz) / 14.0f) *
                             eastShadow * southShadow * corridorMask;

    // Open street-trench & courtyard multipath (Belleville E-W trench
    // com_cust_roads28, N-S avenue, campus alleys): ~50%-60% static.
    float trenchShadow = newportTrenchShadow;
    if (campusAlleyShadow > trenchShadow) {
      trenchShadow = campusAlleyShadow;
    }
    if (lowTerrain > trenchShadow) {
      trenchShadow = lowTerrain;
    }

    // Hard Torrington underpass / tower canyon obstructions (overhead bridge
    // decks such as custom_rd1..5_ug and Lift Bridge subbridge01/07 are handled
    // uniformly across every channel in ApplyUnderBridgeShadow).
    float hardUnderpassShadow = torringtonSouthShadow;

    float buildingShadow = urbanShadow;
    if (callahanBaseShadow > buildingShadow) {
      buildingShadow = callahanBaseShadow;
    }

    // Belleville Park open basin & raised hill (X = -45..95, Y =
    // -890..-480): sits west of the central skyscraper spine, so
    // street-level diffraction still softens the signal in the hollow (Z
    // ~ 25.8 m), while climbing the southern park ridge (Z ~ 34 m at
    // (47.20, -879.95)) lifts out of the canyon shadow.
    const float parkX =
        Clamp01((px - (-48.0f)) / 18.0f) * Clamp01((98.0f - px) / 18.0f);
    const float parkY =
        Clamp01((py - (-892.0f)) / 22.0f) * Clamp01((-475.0f - py) / 25.0f);
    const float parkHill = Clamp01((pz - 25.0f) / 10.0f);
    const float parkRelief = parkX * parkY * (0.35f + 0.50f * parkHill);
    if (parkRelief > 0.0f) {
      buildingShadow *= (1.0f - parkRelief);
      trenchShadow *= (1.0f - 0.85f * parkRelief);
      hardUnderpassShadow *= (1.0f - 0.85f * parkRelief);
    }

    // General downtown / Bedford Point street-level shadow (~42%-55% static)
    *outProgGain *= (1.0f - 0.26f * buildingShadow);
    *outStaticGain =
        *outStaticGain + (0.54f - *outStaticGain) * (0.85f * buildingShadow);

    // Open E-W trench (com_cust_roads28) & courtyard multipath (~50%-60%
    // static)
    if (trenchShadow > 0.0f) {
      *outProgGain *= (1.0f - 0.24f * trenchShadow);
      *outStaticGain =
          *outStaticGain + (0.60f - *outStaticGain) * (0.68f * trenchShadow);
    }

    // Roofed underpasses (75%+ static)
    if (hardUnderpassShadow > 0.0f) {
      *outProgGain *= (1.0f - 0.64f * hardUnderpassShadow);
      *outStaticGain = *outStaticGain +
                       (0.90f - *outStaticGain) * (0.82f * hardUnderpassShadow);
    }

    // Pocket radios on foot lack a car's roof whip antenna and ground
    // plane, so deep urban canyons collapse into near-total static with
    // only faint, ghosted snatches of audio bleeding through.
    const bool onFoot =
        !IsPlayerInCityBus() &&
        !Hook_PlayerInCar(reinterpret_cast<void *>(ADDR_MUSIC_MANAGER), 0);
    if (onFoot && buildingShadow > 0.25f) {
      const float pocketCanyon = Clamp01((buildingShadow - 0.25f) / 0.55f);
      *outProgGain *= (1.0f - 0.72f * pocketCanyon);
      *outStaticGain =
          *outStaticGain + (0.96f - *outStaticGain) * (0.65f * pocketCanyon);
    }

    // Northeast Staunton coastal road dip (around 507.7, -29.8, Z = 3.7 m)
    // between (565.4, -407.1, Z = 20.7 m) and (273.3, 78.2, Z = 15.6 m):
    // subtle terrain-hollow static below Z = 11.5 m while keeping the arch
    // bridge (Z = 12.4..12.9 m) and ridge ends clear.
    const float dipEast = Clamp01((px - 270.0f) / 55.0f);
    const float dipSouth = Clamp01((py - (-400.0f)) / 70.0f);
    const float dipNorth = Clamp01((80.0f - py) / 50.0f);
    const float dipElev = Clamp01((11.5f - pz) / 7.5f);
    const float dipShadow = dipEast * dipSouth * dipNorth * dipElev;
    if (dipShadow > 0.0f) {
      *outProgGain *= (1.0f - 0.16f * dipShadow);
      *outStaticGain = *outStaticGain + (0.34f - *outStaticGain) * dipShadow;
    }

    // Shoreside Lift Bridge spiral entry ramp begins clearing around
    // (18.84, -582.52, Z = 35.79 m) before joining the full elevated deck
    // west of X = -35.
    const float rampX = Clamp01((34.0f - px) / 30.0f);
    const float rampWest = Clamp01((px - (-585.0f)) / 25.0f);
    const float rampY =
        Clamp01((py - (-665.0f)) / 12.0f) * Clamp01((-560.0f - py) / 24.0f);
    const float rampZ = Clamp01((pz - 30.5f) / 3.5f);
    const float liftEntryW = rampX * rampWest * rampY * rampZ;
    const float bridgeW =
        IsOnLiftBridgeAfterLoop(px, py, pz) ? 1.0f : liftEntryW;
    if (bridgeW > 0.0f) {
      const float elev = Clamp01((pz - 34.0f) / 14.0f);
      const float bridgeProg = 0.72f + 0.16f * elev;
      const float bridgeStatic = 0.28f - 0.14f * elev;
      if (bridgeProg > *outProgGain) {
        *outProgGain = *outProgGain + (bridgeProg - *outProgGain) * bridgeW;
      }
      if (bridgeStatic < *outStaticGain) {
        *outStaticGain =
            *outStaticGain + (bridgeStatic - *outStaticGain) * bridgeW;
      }
    }

    // Brick tenement northeast of the Newport waterfront parking lot
    // (X = 460..512, Y = -695..-645, Z < 24 m): negligible in a car so
    // close to the East River, but causes noticeable multipath static on
    // foot with the portable pocket radio until stepping east past X = 512.
    const float lotEast = Clamp01((514.0f - px) / 14.0f);
    const float lotWest = Clamp01((px - 455.0f) / 18.0f);
    const float lotNorth = Clamp01((-642.0f - py) / 14.0f);
    const float lotSouth = Clamp01((py - (-698.0f)) / 14.0f);
    const float lotElev = 1.0f - Clamp01((pz - 22.0f) / 6.0f);
    const float lotMask = lotEast * lotWest * lotNorth * lotSouth * lotElev;
    if (lotMask > 0.0f) {
      const float lotStrength = onFoot ? 0.34f : 0.08f;
      *outProgGain *= (1.0f - 0.35f * lotStrength * lotMask);
      *outStaticGain =
          *outStaticGain + (0.68f - *outStaticGain) * (lotStrength * lotMask);
    }

    ApplyTerrainLineOfSightShadow(WTOK_TX_X, WTOK_TX_Y, 225.80f, px, py, pz,
                                  outProgGain, outStaticGain);
    ApplyUndergroundFade(px, py, pz, false, outProgGain, outStaticGain);
    return;
  }

  if (coll == LEVEL_SUBURBAN) {
    ComputeWtokRadialMix(px, py, outProgGain, outStaticGain);

    if (inBoat) {
      ApplyTerrainLineOfSightShadow(WTOK_TX_X, WTOK_TX_Y, 225.80f, px, py, pz,
                                    outProgGain, outStaticGain);
      ApplyUndergroundFade(px, py, pz, false, outProgGain, outStaticGain);
      return;
    }

    const float tropo = ComputeTropoDuctingFactor();
    // Shoreside Vale reception varies smoothly across the full altitude
    // range from Cedar Grove's upper ridge (-407.36, 364.82, Z = 90.24 m ->
    // ~7% static) down past Wichita-Pike Creek Bridge (Z = 47.7 m -> ~30%
    // static) and sea-level basins (Wichita shore Z = 3.8 m, Airport Z = 10
    // m, Cochrane Dam bottom near Pistol pickup (-1142.08, 336.33, Z = 3.41
    // m) -> ~76% static), getting gradually worse with every meter of descent.
    const float lowShadow =
        Clamp01((22.0f - pz) / 18.0f) * (1.0f - 0.45f * tropo);
    *outProgGain *= (1.0f - 0.24f * lowShadow);
    *outStaticGain =
        *outStaticGain + (0.86f - *outStaticGain) * (0.24f * lowShadow);

    // Lift Bridge offramp down toward Porter Tunnel portal near Airport
    // (splay_tunent01/02 around (-645, -525), Z < 21 m): slight extra
    // canyon static before entering the tunnel underground fade.
    const float offX =
        Clamp01((px - (-735.0f)) / 40.0f) * Clamp01((-545.0f - px) / 40.0f);
    const float offY =
        Clamp01((py - (-615.0f)) / 35.0f) * Clamp01((-440.0f - py) / 35.0f);
    const float offElev = Clamp01((21.0f - pz) / 10.0f);
    const float offShadow = offX * offY * offElev;
    if (offShadow > 0.0f) {
      *outProgGain *= (1.0f - 0.16f * offShadow);
      *outStaticGain =
          *outStaticGain + (0.62f - *outStaticGain) * (0.45f * offShadow);
    }

    // Wichita Gardens tenement cluster (eastern towers at X ~ -463,
    // Z = 3.86 m rising ~42-45 m; upper NW block SW corner at (-632.30,
    // 5.98, 18.86)) + concrete overpass bridge at (-595.00, -59.23, 18.30).
    // Casts an ESE shadow (toward WTOK at (1031.92, -552.36)) across the
    // lower courtyard (X = -650..-465, Y = -85..+75, Z < 47 m) and behind
    // the upper NW tenement (X = -690..-625, Y = -5..+85, Z < 62 m).
    const float wgLowerX =
        Clamp01((px - (-650.0f)) / 30.0f) * Clamp01((-462.0f - px) / 14.0f);
    const float wgLowerY =
        Clamp01((py - (-85.0f)) / 22.0f) * Clamp01((75.0f - py) / 22.0f);
    const float wgLowerElev = 1.0f - Clamp01((pz - 36.0f) / 11.0f);
    const float wgLowerShadow = wgLowerX * wgLowerY * wgLowerElev;

    const float wgUpperX =
        Clamp01((px - (-690.0f)) / 25.0f) * Clamp01((-625.0f - px) / 15.0f);
    const float wgUpperY =
        Clamp01((py - (-5.0f)) / 18.0f) * Clamp01((85.0f - py) / 20.0f);
    const float wgUpperElev = 1.0f - Clamp01((pz - 50.0f) / 12.0f);
    const float wgUpperShadow = wgUpperX * wgUpperY * wgUpperElev;

    // Concrete overpass bridge deck overhead in the lower courtyard
    // (ground (-502.92, -16.02, 3.86), deck (-595.00, -59.23, 18.30))
    const float wgBridgeX =
        Clamp01((px - (-605.0f)) / 20.0f) * Clamp01((-490.0f - px) / 20.0f);
    const float wgBridgeY =
        Clamp01((py - (-72.0f)) / 16.0f) * Clamp01((-5.0f - py) / 16.0f);
    const float wgBridgeElev = 1.0f - Clamp01((pz - 14.5f) / 3.5f);
    const float wgBridgeUnder = 0.35f * wgBridgeX * wgBridgeY * wgBridgeElev;

    float wichitaShadow =
        (wgUpperShadow > wgLowerShadow) ? wgUpperShadow : wgLowerShadow;
    wichitaShadow = Clamp01(wichitaShadow + wgBridgeUnder);

    if (wichitaShadow > 0.0f) {
      const bool onFoot =
          !IsPlayerInCityBus() &&
          !Hook_PlayerInCar(reinterpret_cast<void *>(ADDR_MUSIC_MANAGER), 0);
      const float footBoost = onFoot ? 1.32f : 1.0f;
      const float effWichita = Clamp01(wichitaShadow * footBoost);
      *outProgGain *= (1.0f - 0.56f * effWichita);
      *outStaticGain =
          *outStaticGain + (0.94f - *outStaticGain) * (0.62f * effWichita);
    }

    const float elevClear = Clamp01((pz - 10.0f) / 82.0f);
    *outProgGain = *outProgGain + (0.96f - *outProgGain) * (0.88f * elevClear);
    *outStaticGain *= (1.0f - 0.86f * elevClear);

    const float elev = Clamp01((pz - 34.0f) / 14.0f);
    const float bridgeProg = 0.68f + 0.18f * elev;
    const float bridgeStatic = 0.34f - 0.18f * elev;

    float bridgeW = 0.0f;
    if (IsOnLiftBridgeAfterLoop(px, py, pz)) {
      bridgeW = 1.0f;
    } else if (px >= -605.0f && px < -575.0f && py >= -662.0f &&
               py <= -560.0f && pz >= 24.0f) {
      bridgeW = Clamp01((px - (-605.0f)) / 30.0f);
    }

    *outProgGain = *outProgGain + (bridgeProg - *outProgGain) * bridgeW;
    *outStaticGain = *outStaticGain + (bridgeStatic - *outStaticGain) * bridgeW;

    ApplyTerrainLineOfSightShadow(WTOK_TX_X, WTOK_TX_Y, 225.80f, px, py, pz,
                                  outProgGain, outStaticGain);
    ApplyUndergroundFade(px, py, pz, false, outProgGain, outStaticGain);
    return;
  }

  ComputeWtokRadialMix(px, py, outProgGain, outStaticGain);
  if (coll == LEVEL_INDUSTRIAL && !IsPlayerInRadioBoat()) {
    // Chinatown alleyway multipath right beside WTOK's newbuildind tower &
    // Trenton/Docks low industrial clutter.
    float wtokPt = BoxShadow(px, py, pz, 1052.0f, 1071.0f, 5.0f, -598.0f,
                             -496.0f, 14.0f, 34.0f, 12.0f, 0.16f);
    const float wtokDocks = BoxShadow(px, py, pz, 1070.0f, 1460.0f, 60.0f,
                                      -1120.0f, -620.0f, 60.0f, 24.0f, 14.0f,
                                      0.12f);
    if (wtokDocks > wtokPt) wtokPt = wtokDocks;
    ApplyUrbanShadowBlend(wtokPt, 0.72f, outProgGain, outStaticGain);
  }
  ApplyTerrainLineOfSightShadow(WTOK_TX_X, WTOK_TX_Y, 225.80f, px, py, pz,
                                outProgGain, outStaticGain);
  ApplyPortlandBuildingDiffraction(WTOK_TX_X, WTOK_TX_Y, 225.80f, px, py, pz,
                                   0.50f, outProgGain, outStaticGain);
  ApplyUndergroundFade(px, py, pz, false, outProgGain, outStaticGain);
}

inline void ServiceStaticOnlyStream(CustomStationState &st, DWORD now,
                                    bool paused, uint8_t musicVol,
                                    float envScale, float staticGain) {
  const uint32_t digDriver =
      *reinterpret_cast<const uint32_t *>(ADDR_DIG_DRIVER);

  if (st.staticStream == 0 && !st.staticPath.empty() &&
      now >= st.staticRetryTick) {
    const uint32_t s = AilOpenStream(digDriver, st.staticPath.c_str());
    if (s != 0) {
      AilSetStreamLoopCount(s, 0);
      AilSetStreamVolume(s, 0);
      AilStartStream(s);
      AilPauseStream(s, paused ? 1 : 0);
      AilServiceStream(s, 0);
      st.staticStream = s;
      st.lastStaticVol = 0;
      st.paused = paused;
      std::string msg = std::string(st.tag) + " static stream";
      msg = std::string("Started ") + msg;
      WriteLog(msg.c_str());
    } else {
      st.staticRetryTick = now + 1000;
      std::string err =
          std::string(st.tag) + " static open FAILED: " + GetAilLastError();
      WriteLog(err.c_str());
    }
  }

  if (paused) {
    if (!st.paused) {
      if (st.staticStream != 0) {
        AilSetStreamVolume(st.staticStream, 0);
        AilPauseStream(st.staticStream, 1);
        st.lastStaticVol = 0;
      }
      st.paused = true;
    }
    return;
  }

  if (st.paused) {
    if (st.staticStream != 0) {
      AilPauseStream(st.staticStream, 0);
    }
    st.paused = false;
  }

  if (st.staticStream != 0 && AilStreamStatus(st.staticStream) == SMP_DONE) {
    AilSetStreamMsPosition(st.staticStream, 0);
    AilStartStream(st.staticStream);
  }

  int32_t staticVol = static_cast<int32_t>(
      static_cast<float>(musicVol) * staticGain * envScale + 0.5f);
  if (staticVol < 0) {
    staticVol = 0;
  }
  if (staticVol > 127) {
    staticVol = 127;
  }

  if (st.staticStream != 0) {
    AilServiceStream(st.staticStream, 0);
    if (staticVol != st.lastStaticVol) {
      AilSetStreamVolume(st.staticStream, staticVol);
      st.lastStaticVol = staticVol;
    }
  }
}

inline void ServiceActiveStation(CustomStationState &st, DWORD now,
                                 uint64_t seedMultiplier, bool paused,
                                 uint8_t musicVol, float envScale,
                                 float progGain, float staticGain) {
  const uint32_t digDriver =
      *reinterpret_cast<const uint32_t *>(ADDR_DIG_DRIVER);

  if (st.stream == 0 && !st.progPath.empty() && now >= st.progRetryTick) {
    const uint32_t s = AilOpenStream(digDriver, st.progPath.c_str());
    if (s != 0) {
      AilSetStreamLoopCount(s, 0);
      int32_t totalMs = 0;
      int32_t curMs = 0;
      AilStreamMsPosition(s, &totalMs, &curMs);
      if (totalMs > 0) {
        st.totalMs = totalMs;
        int32_t startMs = 0;
        if (st.hasSavedPos) {
          const uint64_t elapsed = g_radioActivePlayMs - st.anchorPlayMs;
          startMs = static_cast<int32_t>(
              (static_cast<uint64_t>(st.savedPosMs) + elapsed) %
              static_cast<uint64_t>(totalMs));
        } else {
          startMs = static_cast<int32_t>(
              (static_cast<uint64_t>(now) * seedMultiplier) %
              static_cast<uint64_t>(totalMs));
        }
        AilSetStreamMsPosition(s, startMs);
      }
      AilSetStreamVolume(s, 0);
      AilStartStream(s);
      AilPauseStream(s, paused ? 1 : 0);
      AilServiceStream(s, 0);
      st.stream = s;
      st.lastProgVol = 0;
      st.paused = paused;
      std::string msg = std::string("Started ") + st.tag + " program stream";
      WriteLog(msg.c_str());
    } else {
      st.progRetryTick = now + 1000;
      std::string err =
          std::string(st.tag) + " program open FAILED: " + GetAilLastError();
      WriteLog(err.c_str());
    }
  }

  if (st.staticStream == 0 && !st.staticPath.empty() &&
      now >= st.staticRetryTick) {
    const uint32_t s = AilOpenStream(digDriver, st.staticPath.c_str());
    if (s != 0) {
      AilSetStreamLoopCount(s, 0);
      AilSetStreamVolume(s, 0);
      AilStartStream(s);
      AilPauseStream(s, paused ? 1 : 0);
      AilServiceStream(s, 0);
      st.staticStream = s;
      st.lastStaticVol = 0;
      std::string msg = std::string("Started ") + st.tag + " static stream";
      WriteLog(msg.c_str());
    } else {
      st.staticRetryTick = now + 1000;
      std::string err =
          std::string(st.tag) + " static open FAILED: " + GetAilLastError();
      WriteLog(err.c_str());
    }
  }

  if (paused) {
    if (!st.paused) {
      if (st.stream != 0) {
        AilSetStreamVolume(st.stream, 0);
        AilPauseStream(st.stream, 1);
        st.lastProgVol = 0;
      }
      if (st.staticStream != 0) {
        AilSetStreamVolume(st.staticStream, 0);
        AilPauseStream(st.staticStream, 1);
        st.lastStaticVol = 0;
      }
      st.paused = true;
    }
    return;
  }

  if (st.paused) {
    if (st.stream != 0) {
      AilPauseStream(st.stream, 0);
    }
    if (st.staticStream != 0) {
      AilPauseStream(st.staticStream, 0);
    }
    st.paused = false;
  }

  if (st.stream != 0 && AilStreamStatus(st.stream) == SMP_DONE) {
    AilSetStreamMsPosition(st.stream, 0);
    AilStartStream(st.stream);
  }
  if (st.staticStream != 0 && AilStreamStatus(st.staticStream) == SMP_DONE) {
    AilSetStreamMsPosition(st.staticStream, 0);
    AilStartStream(st.staticStream);
  }

  int32_t progVol = static_cast<int32_t>(
      static_cast<float>(musicVol) * progGain * envScale + 0.5f);
  int32_t staticVol = static_cast<int32_t>(
      static_cast<float>(musicVol) * staticGain * envScale + 0.5f);
  if (progVol < 0)
    progVol = 0;
  if (progVol > 127)
    progVol = 127;
  if (staticVol < 0)
    staticVol = 0;
  if (staticVol > 127)
    staticVol = 127;

  if (st.stream != 0) {
    AilServiceStream(st.stream, 0);
    if (progVol != st.lastProgVol) {
      AilSetStreamVolume(st.stream, progVol);
      st.lastProgVol = progVol;
    }
  }
  if (st.staticStream != 0) {
    AilServiceStream(st.staticStream, 0);
    if (staticVol != st.lastStaticVol) {
      AilSetStreamVolume(st.staticStream, staticVol);
      st.lastStaticVol = staticVol;
    }
  }
}

void UpdateCustomRadioStreams() {
  if (!g_radioLockInit || g_shuttingDown) {
    return;
  }
  EnterCriticalSection(&g_radioLock);

  if (g_shuttingDown) {
    LeaveCriticalSection(&g_radioLock);
    return;
  }

  if (!IsMilesReady()) {
    ResetStationStreamHandles(g_wlsuState, true);
    ResetStationStreamHandles(g_wtokState, true);
    ResetStationStreamHandles(g_headState, true);
    ResetStationStreamHandles(g_lipsState, true);
    ResetAllDspSlots();
    LeaveCriticalSection(&g_radioLock);
    return;
  }

  const DWORD now = GetTickCount();
  uint32_t dt =
      (g_radioLastServiceTick != 0) ? (now - g_radioLastServiceTick) : 0;
  if (dt > 250) {
    dt = 250;
  }
  g_radioLastServiceTick = now;

  const uint8_t menuActive =
      *reinterpret_cast<const uint8_t *>(ADDR_MENU_ACTIVE);
  const int32_t menuScreen =
      *reinterpret_cast<const int32_t *>(ADDR_MENU_SCREEN);
  const int8_t prefsRadio =
      *reinterpret_cast<const int8_t *>(ADDR_PREFS_RADIO_STATION);
  const bool inSoundSettings =
      (menuActive != 0) && (menuScreen == MENUPAGE_SOUND_SETTINGS);
  if (!inSoundSettings) {
    g_frontendCustomHeadActive = false;
  }

  const bool paused = IsRadioPausedByGameState();
  if (!paused &&
      *reinterpret_cast<const int32_t *>(ADDR_GAME_STATE) == GS_PLAYING_GAME) {
    g_radioActivePlayMs += dt;
  }

  const bool inGame =
      *reinterpret_cast<const int32_t *>(ADDR_GAME_STATE) == GS_PLAYING_GAME;
  const bool inBus = IsPlayerInCityBus();
  const bool inCar =
      Hook_PlayerInCar(reinterpret_cast<void *>(ADDR_MUSIC_MANAGER), 0);
  const bool portableOnFoot = inGame && !inBus && !inCar;

  const bool frontendWlsuPreview =
      inSoundSettings && g_frontendCustomHeadActive &&
      (prefsRadio == WLSU_RADIO);
  const bool frontendWtokPreview =
      inSoundSettings && g_frontendCustomHeadActive &&
      (prefsRadio == WTOK_RADIO);
  const bool wantWlsu = frontendWlsuPreview ||
                        (inGame && !inSoundSettings && !inBus &&
                         (g_currentStation == WLSU_RADIO) && IsWlsuAvailable());
  const bool wantWtok = frontendWtokPreview ||
                        (inGame && !inSoundSettings && !inBus &&
                         (g_currentStation == WTOK_RADIO) && IsWtokAvailable());

  const uint8_t playingNative = MusicU8(
      reinterpret_cast<void *>(ADDR_MUSIC_MANAGER), OFF_MUSIC_PLAYING_TRACK);
  const bool headSelected = (g_currentStation == HEAD_RADIO);
  const bool headCustomActive = IsCustomHeadActive();
  const bool headNativePlaying = (playingNative == HEAD_RADIO);
  const bool wpsaSelected = (g_currentStation == GAME_FM);
  const bool wpsaNativePlaying = (playingNative == GAME_FM);
  const bool obsSelected = IsObservatoryVanillaStation(g_currentStation);
  const bool obsNativePlaying = IsObservatoryVanillaStation(playingNative);
  const bool lipsSelected = (g_currentStation == LIPS_106);
  const bool lipsCustomActive = IsCustomLipsActive();
  const bool nativeSignalSelected = headSelected || wpsaSelected || obsSelected;
  const bool nativeSignalPlaying = (!headCustomActive && headNativePlaying) ||
                                   wpsaNativePlaying || obsNativePlaying;

  const bool frontendHeadPreview =
      inSoundSettings && g_frontendCustomHeadActive &&
      (prefsRadio == HEAD_RADIO) && headCustomActive;

  const bool frontendLipsPreview = inSoundSettings &&
                                   g_frontendCustomHeadActive &&
                                   (prefsRadio == LIPS_106) && lipsCustomActive;
  const bool wantLipsCustom =
      frontendLipsPreview || (inGame && !inSoundSettings && !inBus &&
                              lipsSelected && lipsCustomActive);

  float nativeProgGain = 1.0f;
  float nativeStaticGain = 0.0f;
  if (frontendHeadPreview) {
    nativeProgGain = 1.0f;
    nativeStaticGain = 0.0f;
  } else if (inGame && !inSoundSettings && !inBus &&
             (nativeSignalSelected || nativeSignalPlaying)) {
    if (headSelected) {
      ComputeHeadRadioSignalMix(&nativeProgGain, &nativeStaticGain);
    } else if (wpsaSelected) {
      ComputeWpsaSignalMix(&nativeProgGain, &nativeStaticGain);
    } else if (obsSelected) {
      ComputeObservatorySignalMix(&nativeProgGain, &nativeStaticGain);
    } else {
      nativeProgGain = g_nativeProgGain;
      nativeStaticGain = 0.0f;
    }
    g_nativeProgGain = nativeProgGain;
    g_nativeStaticGain = nativeStaticGain;
  } else {
    g_nativeProgGain = 1.0f;
    g_nativeStaticGain = 0.0f;
    g_lastAppliedHeadVol = -1;
  }
  g_headProgGain = nativeProgGain;
  g_headStaticGain = nativeStaticGain;

  const bool wantHeadCustom =
      frontendHeadPreview || (inGame && !inSoundSettings && !inBus &&
                              headSelected && headCustomActive);
  const bool wantNativeStatic = inGame && !inSoundSettings && !inBus &&
                                nativeSignalSelected && !wantHeadCustom &&
                                !wantLipsCustom;

  static float s_smoothedNativeStaticGain = 0.0f;
  if (!wantNativeStatic) {
    s_smoothedNativeStaticGain = 0.0f;
  } else {
    const float diff = nativeStaticGain - s_smoothedNativeStaticGain;
    const float maxStep = 0.025f;
    if (diff > maxStep) {
      s_smoothedNativeStaticGain += maxStep;
    } else if (diff < -maxStep) {
      s_smoothedNativeStaticGain -= maxStep;
    } else {
      s_smoothedNativeStaticGain = nativeStaticGain;
    }
  }
  const float effectiveNativeStaticGain =
      (s_smoothedNativeStaticGain > 0.005f) ? s_smoothedNativeStaticGain : 0.0f;

  if (!wantWlsu) {
    CloseStationStreams(g_wlsuState, true);
  }
  if (!wantWtok) {
    CloseStationStreams(g_wtokState, true);
  }
  if (!wantHeadCustom) {
    CloseStationStreams(g_headState, headCustomActive);
  }
  if (!wantLipsCustom) {
    CloseStationStreams(g_lipsState, lipsCustomActive);
  }
  if (!wantNativeStatic) {
    CloseStationStreams(g_nativeStaticState, false);
  }

  uint8_t musicVol = *reinterpret_cast<const uint8_t *>(ADDR_SAMPLE_MUSIC_VOL);
  if (musicVol > 127) {
    musicVol = 127;
  }

  const float camFadeAlpha = *reinterpret_cast<const float *>(
      ADDR_THE_CAMERA + OFF_CAM_FADE_ALPHA);
  const float camFadeScale = Clamp01(1.0f - camFadeAlpha / 255.0f);

  const bool wideScreen = (*reinterpret_cast<const uint8_t *>(
                               ADDR_THE_CAMERA + OFF_CAM_WIDESCREEN) != 0) &&
                          !IsPlayerWastedOrBusted();
  static float s_wideScreenScale = 1.0f;
  {
    const float targetWs = wideScreen ? 0.0f : 1.0f;
    const float wsStep = static_cast<float>(dt) / 300.0f;
    if (s_wideScreenScale > targetWs) {
      s_wideScreenScale -= wsStep;
      if (s_wideScreenScale < targetWs) {
        s_wideScreenScale = targetWs;
      }
    } else if (s_wideScreenScale < targetWs) {
      s_wideScreenScale += wsStep;
      if (s_wideScreenScale > targetWs) {
        s_wideScreenScale = targetWs;
      }
    }
  }

  float envScale = 1.0f;
  if (!frontendHeadPreview && !frontendLipsPreview && !frontendWlsuPreview &&
      !frontendWtokPreview) {
    envScale = camFadeScale * s_wideScreenScale;
    if (!inCar) {
      envScale *= (static_cast<float>(g_onFootRadioFade) / 100.0f);
    }
    if (*reinterpret_cast<const int32_t *>(ADDR_RETUNE_COUNTER) > 0) {
      envScale *= 0.25f;
    }
  }

  if (wantWlsu || wantWtok || wantHeadCustom || wantLipsCustom ||
      wantNativeStatic) {
    EnsureAudioPathsResolved(now);
  }

  float wlsuProgGain = 1.0f;
  float wlsuStaticGain = 0.0f;
  if (wantWlsu) {
    if (!frontendWlsuPreview) {
      ComputeWlsuSignalMix(&wlsuProgGain, &wlsuStaticGain);
    }
    ServiceActiveStation(g_wlsuState, now, 17u, paused, musicVol, envScale,
                         wlsuProgGain, wlsuStaticGain);
  }

  float wtokProgGain = 1.0f;
  float wtokStaticGain = 0.0f;
  if (wantWtok) {
    if (!frontendWtokPreview) {
      ComputeWtokSignalMix(&wtokProgGain, &wtokStaticGain);
    }
    ServiceActiveStation(g_wtokState, now, 29u, paused, musicVol, envScale,
                         wtokProgGain, wtokStaticGain);
  }

  if (wantHeadCustom) {
    ServiceActiveStation(g_headState, now, 7u, paused, musicVol, envScale,
                         nativeProgGain, nativeStaticGain * 0.92f);
  }
  if (wantLipsCustom) {
    ServiceActiveStation(g_lipsState, now, 31u, paused, musicVol, envScale,
                         nativeProgGain, nativeStaticGain * 0.92f);
  }
  if (wantNativeStatic && !wantHeadCustom) {
    ServiceStaticOnlyStream(g_nativeStaticState, now, paused, musicVol, envScale,
                            effectiveNativeStaticGain * 0.92f);
  }

  if (inGame && !inSoundSettings && !inBus && !paused && nativeSignalSelected &&
      nativeSignalPlaying && g_origSetStreamedVolume != nullptr) {
    int32_t scaled = static_cast<int32_t>(
        static_cast<float>(g_lastNativeCh0Vol) * g_nativeProgGain *
            camFadeScale +
        0.5f);
    if (scaled < 0) {
      scaled = 0;
    }
    if (scaled > 127) {
      scaled = 127;
    }
    if (scaled != g_lastAppliedHeadVol) {
      g_lastAppliedHeadVol = scaled;
      g_origSetStreamedVolume(reinterpret_cast<void *>(ADDR_SAMPLE_MANAGER),
                              static_cast<uint8_t>(scaled), g_lastNativeCh0Pan,
                              0, 0);
    }
  }

  const uint32_t sampleRate = QueryDigitalSampleRate();

  const bool lipsDspOnFoot = portableOnFoot && !frontendLipsPreview;
  DspTargetParams lipsProgDsp{};
  DspTargetParams lipsStatDsp{};
  if (wantLipsCustom) {
    if (g_lipsState.stream != 0) {
      ComputeProgramDspParams(AilStreamSampleHandle(g_lipsState.stream),
                              sampleRate, nativeProgGain, nativeStaticGain,
                              lipsDspOnFoot, &lipsProgDsp);
    }
    if (g_lipsState.staticStream != 0) {
      ComputeStaticDspParams(AilStreamSampleHandle(g_lipsState.staticStream),
                             sampleRate, nativeProgGain, nativeStaticGain,
                             lipsDspOnFoot, &lipsStatDsp);
    }
  }
  PublishDspSlot(DSP_LIPS_PROG, lipsProgDsp);
  PublishDspSlot(DSP_LIPS_STATIC, lipsStatDsp);

  DspTargetParams wlsuProgDsp{};
  DspTargetParams wlsuStatDsp{};
  if (wantWlsu) {
    if (g_wlsuState.stream != 0) {
      ComputeProgramDspParams(AilStreamSampleHandle(g_wlsuState.stream),
                              sampleRate, wlsuProgGain, wlsuStaticGain,
                              portableOnFoot, &wlsuProgDsp);
    }
    if (g_wlsuState.staticStream != 0) {
      ComputeStaticDspParams(AilStreamSampleHandle(g_wlsuState.staticStream),
                             sampleRate, wlsuProgGain, wlsuStaticGain,
                             portableOnFoot, &wlsuStatDsp);
    }
  }
  PublishDspSlot(DSP_WLSU_PROG, wlsuProgDsp);
  PublishDspSlot(DSP_WLSU_STATIC, wlsuStatDsp);

  DspTargetParams wtokProgDsp{};
  DspTargetParams wtokStatDsp{};
  if (wantWtok) {
    if (g_wtokState.stream != 0) {
      ComputeProgramDspParams(AilStreamSampleHandle(g_wtokState.stream),
                              sampleRate, wtokProgGain, wtokStaticGain,
                              portableOnFoot, &wtokProgDsp);
    }
    if (g_wtokState.staticStream != 0) {
      ComputeStaticDspParams(AilStreamSampleHandle(g_wtokState.staticStream),
                             sampleRate, wtokProgGain, wtokStaticGain,
                             portableOnFoot, &wtokStatDsp);
    }
  }
  PublishDspSlot(DSP_WTOK_PROG, wtokProgDsp);
  PublishDspSlot(DSP_WTOK_STATIC, wtokStatDsp);

  const bool headDspOnFoot = portableOnFoot && !frontendHeadPreview;
  DspTargetParams headProgDsp{};
  DspTargetParams headStatDsp{};
  if (wantHeadCustom) {
    if (g_headState.stream != 0) {
      ComputeProgramDspParams(AilStreamSampleHandle(g_headState.stream),
                              sampleRate, nativeProgGain, nativeStaticGain,
                              headDspOnFoot, &headProgDsp);
    }
    if (g_headState.staticStream != 0) {
      ComputeStaticDspParams(AilStreamSampleHandle(g_headState.staticStream),
                             sampleRate, nativeProgGain, nativeStaticGain,
                             headDspOnFoot, &headStatDsp);
    }
  } else if (wantNativeStatic && g_nativeStaticState.staticStream != 0) {
    ComputeStaticDspParams(AilStreamSampleHandle(g_nativeStaticState.staticStream),
                           sampleRate, nativeProgGain, effectiveNativeStaticGain,
                           headDspOnFoot, &headStatDsp);
  }
  PublishDspSlot(DSP_HEAD_PROG, headProgDsp);
  PublishDspSlot(DSP_HEAD_STATIC, headStatDsp);

  DspTargetParams nativeDsp{};
  if (inGame && !inSoundSettings && !inBus && playingNative <= POLICE_RADIO &&
      (nativeSignalPlaying || portableOnFoot)) {
    const uint32_t nativeStream =
        *reinterpret_cast<const uint32_t *>(ADDR_SAMPLE_STREAM_HANDLES);
    const uint32_t nativeSample = AilStreamSampleHandle(nativeStream);
    if (nativeSample != 0) {
      const float sigProg = nativeSignalPlaying ? nativeProgGain : 1.0f;
      const float sigStatic = nativeSignalPlaying ? nativeStaticGain : 0.0f;
      ComputeProgramDspParams(nativeSample, sampleRate, sigProg, sigStatic,
                              portableOnFoot, &nativeDsp);
    }
  }
  PublishDspSlot(DSP_NATIVE_CH0, nativeDsp);

  const LONG mask = g_dspAppliedMask;
  if ((mask & ~g_loggedDspMask) != 0) {
    char msg[96] = {};
    std::snprintf(msg, sizeof(msg), "MIXER_merge DSP matched slot mask: 0x%02X",
                  static_cast<unsigned>(mask));
    WriteLog(msg);
    g_loggedDspMask = mask;
  }

  const LONG ssMatch = g_ssMergeMatchSource;
  if (ssMatch != 0 && ssMatch != g_loggedSsMatchSource) {
    char msg[96] = {};
    std::snprintf(msg, sizeof(msg),
                  "SS_merge matched active HSAMPLE via source=%ld", ssMatch);
    WriteLog(msg);
    g_loggedSsMatchSource = ssMatch;
  }

  uint32_t activeSlotSample = 0;
  int activeSlotIdx = -1;
  const DspTargetParams *activeCandidates[DSP_SLOT_COUNT] = {
      &wlsuProgDsp, &wlsuStatDsp, &wtokProgDsp, &wtokStatDsp, &headProgDsp,
      &headStatDsp, &lipsProgDsp, &lipsStatDsp, &nativeDsp};
  for (int i = 0; i < DSP_SLOT_COUNT; ++i) {
    if (activeCandidates[i]->enabled != 0) {
      activeSlotIdx = i;
      activeSlotSample = activeCandidates[i]->hSample;
      break;
    }
  }

  if (activeSlotSample != 0 && !g_loggedActiveSlotOnce) {
    g_loggedActiveSlotOnce = true;
    char msg[160] = {};
    std::snprintf(msg, sizeof(msg),
                  "DSP slot[%d] active: hSample=0x%08X sr=%u onFoot=%d "
                  "fnSampleHandle=0x%08X",
                  activeSlotIdx, static_cast<unsigned>(activeSlotSample),
                  static_cast<unsigned>(sampleRate), portableOnFoot ? 1 : 0,
                  static_cast<unsigned>(
                      reinterpret_cast<uintptr_t>(g_fnStreamSampleHandle)));
    WriteLog(msg);
  }

  if (activeSlotSample != 0 && mask == 0 && g_dspMissDiagCount < 3 &&
      (g_lastDspDiagTick == 0 || (now - g_lastDspDiagTick) >= 2000)) {
    g_lastDspDiagTick = now;
    ++g_dspMissDiagCount;
    char msg[320] = {};
    std::snprintf(
        msg, sizeof(msg),
        "DSP miss[%d]: slot[%d]=0x%08X ssCalls=%ld mix3dCalls=%ld "
        "mixCalls=%ld tls=0x%08X direct=0x%08X left=0x%08X right=0x%08X "
        "op=0x%X ss=[eax=0x%08X ecx=0x%08X edx=0x%08X esi=0x%08X arg1=0x%08X]",
        g_dspMissDiagCount, activeSlotIdx,
        static_cast<unsigned>(activeSlotSample),
        static_cast<long>(g_ssMergeCallCount),
        static_cast<long>(g_mix3dCallCount),
        static_cast<long>(g_mixerMergeCallCount),
        static_cast<unsigned>(g_lastMissedTlsSample),
        static_cast<unsigned>(g_lastMissedDirectSample),
        static_cast<unsigned>(g_lastMissedLeftVal),
        static_cast<unsigned>(g_lastMissedRightVal),
        static_cast<unsigned>(g_lastMissedOp),
        static_cast<unsigned>(g_lastSsEax), static_cast<unsigned>(g_lastSsEcx),
        static_cast<unsigned>(g_lastSsEdx), static_cast<unsigned>(g_lastSsEsi),
        static_cast<unsigned>(g_lastSsArg1));
    WriteLog(msg);
  }

  LeaveCriticalSection(&g_radioLock);
}
