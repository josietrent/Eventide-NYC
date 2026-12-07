#pragma once

// Spatial/underground signal propagation models and custom + native DSP
// stream servicing for Head Radio, WLSU 88.5, WTOK, and the portable radio.

constexpr float kTunnelKnee = 0.85f;

inline float ComputeUndergroundDepth(float x, float y, float z,
                                     bool useStauntonTunnelSpline) {
  if (useStauntonTunnelSpline && z <= 10.5f) {
    struct TunnelPt {
      float x;
      float y;
      float zDeck;
    };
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
    constexpr float kHalfWidth = 22.0f;
    constexpr float kRampEndS = 715.0f;
    constexpr float kCutoffS = 738.0f;

    float bestDistSq = kHalfWidth * kHalfWidth;
    float bestS = 0.0f;
    bool inCorridor = false;

    float cumS = 0.0f;
    for (int i = 0; i < kNumPts - 1; ++i) {
      const float x0 = kPts[i].x;
      const float y0 = kPts[i].y;
      const float z0 = kPts[i].zDeck;
      const float sx = kPts[i + 1].x - x0;
      const float sy = kPts[i + 1].y - y0;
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
      const float pzDeck = z0 + t * (kPts[i + 1].zDeck - z0);
      const float dx = x - px;
      const float dy = y - py;
      const float dSq = dx * dx + dy * dy;

      if (dSq <= bestDistSq && z >= pzDeck - 2.5f && z <= pzDeck + 4.5f) {
        bestDistSq = dSq;
        bestS = cumS + t * segLen;
        inCorridor = true;
      }

      cumS += segLen;
    }

    if (inCorridor) {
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

inline void ApplyUndergroundFade(float px, float py, float pz,
                                 bool useStauntonTunnelSpline,
                                 float *outProgGain, float *outStaticGain) {
  const float depth =
      ComputeUndergroundDepth(px, py, pz, useStauntonTunnelSpline);
  if (depth > 0.0f) {
    if (depth < kTunnelKnee) {
      const float u = depth / kTunnelKnee;
      *outProgGain *= (1.0f - u) * (1.0f - 0.25f * u);
      *outStaticGain += 0.85f * (1.0f - (1.0f - u) * (1.0f - u));
      if (*outStaticGain > 1.0f) {
        *outStaticGain = 1.0f;
      }
    } else {
      const float u = (depth - kTunnelKnee) / (1.0f - kTunnelKnee);
      float staticAtKnee = *outStaticGain + 0.85f;
      if (staticAtKnee > 1.0f) {
        staticAtKnee = 1.0f;
      }
      *outProgGain = 0.0f;
      *outStaticGain = staticAtKnee * (1.0f - u);
    }
  }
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
  const float dx = px - HEAD_TX_X;
  const float dy = py - HEAD_TX_Y;
  const float dist = std::sqrt(dx * dx + dy * dy);

  const float elev = Clamp01((pz - 22.0f) / 45.0f);
  const float effDist = dist * (1.0f - 0.14f * elev);

  if (effDist <= 550.0f) {
    *outProgGain = 1.0f;
    *outStaticGain = 0.0f;
  } else if (effDist <= 950.0f) {
    const float t = (effDist - 550.0f) / 400.0f;
    *outProgGain = 1.0f - 0.12f * t;
    *outStaticGain = 0.18f * t;
  } else if (effDist <= 1450.0f) {
    const float t = (effDist - 950.0f) / 500.0f;
    *outProgGain = 0.88f - 0.22f * t;
    *outStaticGain = 0.18f + 0.26f * t;
  } else if (effDist <= 1950.0f) {
    const float t = (effDist - 1450.0f) / 500.0f;
    *outProgGain = 0.66f - 0.26f * t;
    *outStaticGain = 0.44f + 0.28f * t;
  } else {
    const float t = Clamp01((effDist - 1950.0f) / 600.0f);
    *outProgGain = 0.40f - 0.16f * t;
    *outStaticGain = 0.72f + 0.16f * t;
  }

  ApplyUndergroundFade(px, py, pz, true, outProgGain, outStaticGain);
}

inline void ComputeRadialSignalMix(float px, float py, float pz, float txX,
                                   float txY, bool useStauntonTunnelSpline,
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

  ApplyUndergroundFade(px, py, pz, useStauntonTunnelSpline, outProgGain,
                       outStaticGain);
}

inline void ComputeWtokRadialMix(float px, float py, float *outProgGain,
                                 float *outStaticGain) {
  const float dx = px - WTOK_TX_X;
  const float dy = py - WTOK_TX_Y;
  const float dist = std::sqrt(dx * dx + dy * dy);

  if (dist <= 720.0f) {
    *outProgGain = 1.0f;
    *outStaticGain = 0.0f;
  } else if (dist <= 1250.0f) {
    const float t = (dist - 720.0f) / 530.0f;
    *outProgGain = 1.0f - 0.14f * t;
    *outStaticGain = 0.18f * t;
  } else if (dist <= 1850.0f) {
    const float t = (dist - 1250.0f) / 600.0f;
    *outProgGain = 0.86f - 0.32f * t;
    *outStaticGain = 0.18f + 0.36f * t;
  } else if (dist <= 2550.0f) {
    const float t = (dist - 1850.0f) / 700.0f;
    *outProgGain = 0.54f - 0.24f * t;
    *outStaticGain = 0.54f + 0.26f * t;
  } else {
    const float t = Clamp01((dist - 2550.0f) / 400.0f);
    *outProgGain = 0.30f - 0.10f * t;
    *outStaticGain = 0.80f + 0.08f * t;
  }
}

inline void ComputeWlsuPortlandMix(float px, float py, float pz,
                                   float *outProgGain, float *outStaticGain) {
  const float dx = px - WLSU_TX_X;
  const float dy = py - WLSU_TX_Y;
  const float dist = std::sqrt(dx * dx + dy * dy);

  // Tie Portland signal reach smoothly to receiver altitude (`pz`): low
  // street/waterfront basins suffer heavy clutter and drop into pure static
  // along the far east shore, while Callahan Bridge, rooftops, St. Mark's
  // crest, and Salvatore's Mansion rooftop lift reception proportionally.
  const float elev = Clamp01((pz - 5.0f) / 65.0f);
  const float effDist = dist * (1.14f - 0.22f * elev);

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

  const float lowClutter = Clamp01((24.0f - pz) / 20.0f);
  *outProgGain *= (1.0f - 0.42f * lowClutter);
  *outStaticGain =
      *outStaticGain + (0.98f - *outStaticGain) * (0.48f * lowClutter);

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
    ComputeRadialSignalMix(px, py, pz, WLSU_TX_X, WLSU_TX_Y, true, outProgGain,
                           outStaticGain);
    return;
  }

  if (coll == LEVEL_SUBURBAN) {
    const float dx = px - WLSU_TX_X;
    const float dy = py - WLSU_TX_Y;
    const float dist = std::sqrt(dx * dx + dy * dy);

    // Shoreside Vale stays buried under thick static across the island,
    // noticeably clearer than Salvatore's Mansion rooftop in Portland
    // (0.19..0.28 prog / 0.88..0.78 static) and tied smoothly to elevation +
    // distance from Liberty Campus.
    const float distNorm = Clamp01((dist - 620.0f) / 1080.0f);
    const float elevNorm = Clamp01((pz - 2.0f) / 88.0f);
    *outProgGain = 0.38f - 0.07f * distNorm + 0.11f * elevNorm;
    *outStaticGain = 0.71f + 0.06f * distNorm - 0.10f * elevNorm;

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
      ComputeRadialSignalMix(px, py, pz, WLSU_TX_X, WLSU_TX_Y, false,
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

    ApplyUndergroundFade(px, py, pz, false, outProgGain, outStaticGain);
    return;
  }

  ComputeRadialSignalMix(px, py, pz, WLSU_TX_X, WLSU_TX_Y, false, outProgGain,
                         outStaticGain);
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

  if (coll == LEVEL_INDUSTRIAL) {
    ComputeWtokRadialMix(px, py, outProgGain, outStaticGain);
    ApplyUndergroundFade(px, py, pz, false, outProgGain, outStaticGain);
    return;
  }

  if (coll == LEVEL_COMMERCIAL) {
    ComputeWtokRadialMix(px, py, outProgGain, outStaticGain);

    // East Staunton shore (px >= 380) and low/mid-rise North Staunton
    // (py >= -372: Liberty Campus courtyard, Rockford, Hospital, Stadium east)
    // keep clear line-of-sight across the East River. South of Y = -372
    // (starting at the Newport-Belleville high-rise trench corridor), dense
    // urban canyons induce heavy multipath static at street level, except
    // along the wide surface E-W avenue around Y = -932 (pz >= 24 m) and above
    // rooftops (pz >= 30 m). Liberty Memorial Coliseum (Clnm_stadium, top
    // Z = 80.86 m) similarly shadows the western/NW/SW loop road bounded by
    // (87.27, 80.25), (-92.46, -277.56), and (-187.10, -96.99).
    const float eastShadow = Clamp01((380.0f - px) / 100.0f);
    const float southShadow = Clamp01((-372.0f - py) / 30.0f);
    const float ewDist = std::fabs(py - (-932.0f));
    const float corridorSurface = Clamp01((pz - 20.5f) / 3.5f);
    const float corridorClear =
        (1.0f - Clamp01((ewDist - 26.0f) / 48.0f)) * corridorSurface;
    const float corridorMask = 1.0f - 0.92f * corridorClear;
    const float elevRelief = Clamp01((pz - 30.0f) / 60.0f);
    const float urbanShadow =
        eastShadow * southShadow * corridorMask * (1.0f - 0.85f * elevRelief);

    const float stadLineX = 95.0f + 0.50f * (py - 80.0f);
    const float stadWest = Clamp01((stadLineX + 25.0f - px) / 55.0f);
    const float stadNorth = Clamp01((105.0f - py) / 45.0f);
    const float stadSouth = Clamp01((py - (-315.0f)) / 50.0f);
    const float stadiumShadow =
        stadWest * stadNorth * stadSouth * (1.0f - 0.85f * elevRelief);

    // Lower west/NW Aspatria coastal path (around (-225.5, -29.9, Z = 2.7 m)
    // and (-126.7, 95.1, Z = 2.4 m)) hugs the base of the grassy bluff / rock
    // cliff face directly behind the stadium. Apply heavy cliff + stadium
    // interference down along the low waterfront (pz < 11.5 m), clearing
    // cleanly up on the grassy hill crest (Z >= 12 m) and NE toward Rockford.
    const float westDipX = Clamp01((40.0f - px) / 110.0f);
    const float westDipSouth = Clamp01((py - (-260.0f)) / 60.0f);
    const float westDipNorth = Clamp01((155.0f - py) / 45.0f);
    const float westDipElev = Clamp01((11.5f - pz) / 7.5f);
    const float westCliffShadow =
        westDipX * westDipSouth * westDipNorth * westDipElev;

    // Newport -> Belleville Park E-W sunken corridor from (241.13,
    // -412.47, 26.03) down com_cust_roads28 (Z = 25.1 -> 15.0 m) to (-112.68,
    // -418.19, 16.03): boxed in by tall towers on both sides (flatiron1c 122 m,
    // tenkb_builds, blok3_flats, skyscrpunbuilt2 188 m, tenmnt*ad, newblokb)
    // plus the 10 m terrain trench dip -> doubly obscured by buildings +
    // terrain.
    const float trenchEast = Clamp01((285.0f - px) / 40.0f);
    const float trenchWest = Clamp01((px - (-240.0f)) / 40.0f);
    const float trenchNorth = Clamp01((-378.0f - py) / 18.0f);
    const float trenchSouth = Clamp01((py - (-462.0f)) / 24.0f);
    const float trenchRoofRelief = 1.0f - Clamp01((pz - 28.0f) / 22.0f);
    const float trenchDip = Clamp01((25.0f - pz) / 9.0f);
    const float newportTrenchShadow = trenchEast * trenchWest * trenchNorth *
                                      trenchSouth * trenchRoofRelief *
                                      (0.75f + 0.25f * trenchDip);

    // West coastal sunken highway / concrete underpass (custom_rd1..5_ug and
    // underground_over1..15 at Z = 14.8..21 m, e.g. (-169.47, -1215.05, 15.81))
    // tucked beneath the Z = 25 m deck/overhang and east of Midtown/Bedford
    // Point skyscrapers (empirestate 416 m, csky_skyscrp26b 462 m, etc.).
    const float ugEast = Clamp01((-15.0f - px) / 45.0f);
    const float ugNorth = Clamp01((-485.0f - py) / 55.0f);
    const float ugSouth = Clamp01((py - (-1435.0f)) / 50.0f);
    const float ugElev = Clamp01((22.5f - pz) / 5.5f);
    const float westUnderpassShadow = ugEast * ugNorth * ugSouth * ugElev;

    const float lowTerrain = 0.50f * Clamp01((23.0f - pz) / 14.0f) *
                             eastShadow * southShadow * corridorMask;

    float doubleShadow = westCliffShadow;
    if (newportTrenchShadow > doubleShadow) {
      doubleShadow = newportTrenchShadow;
    }
    if (westUnderpassShadow > doubleShadow) {
      doubleShadow = westUnderpassShadow;
    }
    if (lowTerrain > doubleShadow) {
      doubleShadow = lowTerrain;
    }

    const float rawBuildingShadow =
        (stadiumShadow > urbanShadow) ? stadiumShadow : urbanShadow;
    const float cliffFloorShadow = 0.85f * westCliffShadow;
    const float buildingShadow = (cliffFloorShadow > rawBuildingShadow)
                                     ? cliffFloorShadow
                                     : rawBuildingShadow;

    *outProgGain *= (1.0f - 0.45f * buildingShadow);
    *outStaticGain =
        *outStaticGain + (0.76f - *outStaticGain) * (0.78f * buildingShadow);

    if (doubleShadow > 0.0f) {
      *outProgGain *= (1.0f - 0.58f * doubleShadow);
      *outStaticGain =
          *outStaticGain + (0.90f - *outStaticGain) * (0.80f * doubleShadow);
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

    ApplyUndergroundFade(px, py, pz, false, outProgGain, outStaticGain);
    return;
  }

  if (coll == LEVEL_SUBURBAN) {
    ComputeWtokRadialMix(px, py, outProgGain, outStaticGain);

    // Shoreside Vale reception varies smoothly across the full altitude range
    // from Cedar Grove's upper ridge (-407.36, 364.82, Z = 90.24 m -> ~7%
    // static) down past Wichita-Pike Creek Bridge (Z = 47.7 m -> ~30% static)
    // and sea-level basins (Wichita shore Z = 3.8 m, Airport Z = 10 m, Cochrane
    // Dam bottom near Pistol pickup (-1142.08, 336.33, Z = 3.41 m) -> ~76%
    // static), getting gradually worse with every meter of descent.
    const float lowShadow = Clamp01((22.0f - pz) / 18.0f);
    *outProgGain *= (1.0f - 0.24f * lowShadow);
    *outStaticGain =
        *outStaticGain + (0.86f - *outStaticGain) * (0.24f * lowShadow);

    // Lift Bridge offramp down toward Porter Tunnel portal near Airport
    // (splay_tunent01/02 around (-645, -525), Z < 21 m): slight extra
    // canyon static before entering the tunnel underground fade.
    const float offX =
        Clamp01((px - (-735.0f)) / 40.0f) * Clamp01((-545.0f - px) / 40.0f);
    const float offY =
        Clamp01((py - (-615.0f)) / 35.0f) * Clamp01((-440.0f - py) / 40.0f);
    const float offElev = Clamp01((21.0f - pz) / 10.0f);
    const float offShadow = offX * offY * offElev;
    if (offShadow > 0.0f) {
      *outProgGain *= (1.0f - 0.16f * offShadow);
      *outStaticGain =
          *outStaticGain + (0.62f - *outStaticGain) * (0.45f * offShadow);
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
    ApplyUndergroundFade(px, py, pz, false, outProgGain, outStaticGain);
    return;
  }

  ComputeWtokRadialMix(px, py, outProgGain, outStaticGain);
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

  const bool wantWlsu = inGame && !inSoundSettings && !inBus &&
                        (g_currentStation == WLSU_RADIO) && IsWlsuAvailable();
  const bool wantWtok = inGame && !inSoundSettings && !inBus &&
                        (g_currentStation == WTOK_RADIO) && IsWtokAvailable();

  const uint8_t playingNative = MusicU8(
      reinterpret_cast<void *>(ADDR_MUSIC_MANAGER), OFF_MUSIC_PLAYING_TRACK);
  const bool headSelected = (g_currentStation == HEAD_RADIO);
  const bool headCustomActive = IsCustomHeadActive();
  const bool headNativePlaying = (playingNative == HEAD_RADIO);
  const bool frontendHeadPreview =
      inSoundSettings && g_frontendCustomHeadActive &&
      (prefsRadio == HEAD_RADIO) && headCustomActive;

  float headProgGain = 1.0f;
  float headStaticGain = 0.0f;
  if (frontendHeadPreview) {
    headProgGain = 1.0f;
    headStaticGain = 0.0f;
    g_headProgGain = 1.0f;
    g_headStaticGain = 0.0f;
  } else if (inGame && !inSoundSettings && !inBus &&
             (headSelected || (!headCustomActive && headNativePlaying))) {
    if (headSelected) {
      ComputeHeadRadioSignalMix(&headProgGain, &headStaticGain);
      g_headProgGain = headProgGain;
      g_headStaticGain = headStaticGain;
    } else {
      headProgGain = g_headProgGain;
      headStaticGain = 0.0f;
      g_headStaticGain = 0.0f;
    }
  } else {
    g_headProgGain = 1.0f;
    g_headStaticGain = 0.0f;
    g_lastAppliedHeadVol = -1;
  }

  const bool wantHeadCustom =
      frontendHeadPreview || (inGame && !inSoundSettings && !inBus &&
                              headSelected && headCustomActive);
  const bool wantHeadStatic = inGame && !inSoundSettings && !inBus &&
                              headSelected && !headCustomActive &&
                              (headStaticGain > 0.005f);

  if (!wantWlsu) {
    CloseStationStreams(g_wlsuState, true);
  }
  if (!wantWtok) {
    CloseStationStreams(g_wtokState, true);
  }
  if (headCustomActive) {
    if (!wantHeadCustom) {
      CloseStationStreams(g_headState, true);
    }
  } else if (!wantHeadStatic) {
    CloseStationStreams(g_headState, false);
  }

  uint8_t musicVol = *reinterpret_cast<const uint8_t *>(ADDR_SAMPLE_MUSIC_VOL);
  if (musicVol > 127) {
    musicVol = 127;
  }

  const bool wideScreen = (*reinterpret_cast<const uint8_t *>(
                               ADDR_THE_CAMERA + OFF_CAM_WIDESCREEN) != 0) &&
                          !IsPlayerWastedOrBusted();
  float envScale = 1.0f;
  if (!frontendHeadPreview) {
    envScale = wideScreen ? 0.0f : 1.0f;
    if (!inCar) {
      envScale *= (static_cast<float>(g_onFootRadioFade) / 100.0f);
    }
    if (*reinterpret_cast<const int32_t *>(ADDR_RETUNE_COUNTER) > 0) {
      envScale *= 0.25f;
    }
  }

  if (wantWlsu || wantWtok || wantHeadCustom || wantHeadStatic) {
    EnsureAudioPathsResolved(now);
  }

  float wlsuProgGain = 1.0f;
  float wlsuStaticGain = 0.0f;
  if (wantWlsu) {
    ComputeWlsuSignalMix(&wlsuProgGain, &wlsuStaticGain);
    ServiceActiveStation(g_wlsuState, now, 17u, paused, musicVol, envScale,
                         wlsuProgGain, wlsuStaticGain);
  }

  float wtokProgGain = 1.0f;
  float wtokStaticGain = 0.0f;
  if (wantWtok) {
    ComputeWtokSignalMix(&wtokProgGain, &wtokStaticGain);
    ServiceActiveStation(g_wtokState, now, 29u, paused, musicVol, envScale,
                         wtokProgGain, wtokStaticGain);
  }

  if (wantHeadCustom) {
    ServiceActiveStation(g_headState, now, 7u, paused, musicVol, envScale,
                         headProgGain, headStaticGain * 0.78f);
  } else if (wantHeadStatic) {
    ServiceStaticOnlyStream(g_headState, now, paused, musicVol, envScale,
                            headStaticGain * 0.78f);
  }

  if (inGame && !inSoundSettings && !inBus && !paused && headSelected &&
      !headCustomActive && headNativePlaying &&
      g_origSetStreamedVolume != nullptr) {
    int32_t scaled = static_cast<int32_t>(
        static_cast<float>(g_lastNativeCh0Vol) * g_headProgGain + 0.5f);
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
                              sampleRate, headProgGain, headStaticGain,
                              headDspOnFoot, &headProgDsp);
    }
    if (g_headState.staticStream != 0) {
      ComputeStaticDspParams(AilStreamSampleHandle(g_headState.staticStream),
                             sampleRate, headProgGain, headStaticGain,
                             headDspOnFoot, &headStatDsp);
    }
  } else if (wantHeadStatic && g_headState.staticStream != 0) {
    ComputeStaticDspParams(AilStreamSampleHandle(g_headState.staticStream),
                           sampleRate, headProgGain, headStaticGain,
                           headDspOnFoot, &headStatDsp);
  }
  PublishDspSlot(DSP_HEAD_PROG, headProgDsp);
  PublishDspSlot(DSP_HEAD_STATIC, headStatDsp);

  DspTargetParams nativeDsp{};
  if (inGame && !inSoundSettings && !inBus && playingNative <= POLICE_RADIO &&
      ((!headCustomActive && headNativePlaying) || portableOnFoot)) {
    const uint32_t nativeStream =
        *reinterpret_cast<const uint32_t *>(ADDR_SAMPLE_STREAM_HANDLES);
    const uint32_t nativeSample = AilStreamSampleHandle(nativeStream);
    if (nativeSample != 0) {
      const float sigProg =
          (!headCustomActive && headNativePlaying) ? headProgGain : 1.0f;
      const float sigStatic =
          (!headCustomActive && headNativePlaying) ? headStaticGain : 0.0f;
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
      &wlsuProgDsp, &wlsuStatDsp, &wtokProgDsp, &wtokStatDsp,
      &headProgDsp, &headStatDsp, &nativeDsp};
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
