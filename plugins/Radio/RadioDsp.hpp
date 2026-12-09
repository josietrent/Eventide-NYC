#pragma once

// DSP biquads, wait-free mixer slot table, and Mss32.dll MIXER_merge /
// cSampleManager::SetStreamedVolume hooks shared by Radio.cpp.

inline bool ReadDspSlotSnapshot(const DspChannelSlot &slot,
                                DspTargetParams *out) {
  for (int tries = 0; tries < 4; ++tries) {
    const LONG s1 = slot.seq;
    if ((s1 & 1) != 0) {
      continue;
    }
    _ReadWriteBarrier();
    const DspTargetParams copy = slot.target;
    _ReadWriteBarrier();
    const LONG s2 = slot.seq;
    if (s1 == s2) {
      *out = copy;
      return true;
    }
  }
  return false;
}

inline DspChannelSlot *
FindActiveDspSlot(uint32_t hSample, DspTargetParams *outSnap, int *outIndex) {
  if (hSample == 0 || g_shuttingDown) {
    return nullptr;
  }
  for (int i = 0; i < DSP_SLOT_COUNT; ++i) {
    DspTargetParams snap;
    if (!ReadDspSlotSnapshot(g_dspSlots[i], &snap)) {
      continue;
    }
    if (snap.hSample == hSample && snap.enabled != 0) {
      *outSnap = snap;
      if (outIndex) {
        *outIndex = i;
      }
      return &g_dspSlots[i];
    }
  }
  return nullptr;
}

inline uint32_t MatchActiveDspCandidate(uint32_t cand1, uint32_t cand2,
                                        uint32_t cand3, uint32_t cand4,
                                        uint32_t cand5, int *outSource) {
  const uint32_t cands[5] = {cand1, cand2, cand3, cand4, cand5};
  for (int i = 0; i < DSP_SLOT_COUNT; ++i) {
    DspTargetParams snap;
    if (!ReadDspSlotSnapshot(g_dspSlots[i], &snap) || snap.enabled == 0 ||
        snap.hSample == 0) {
      continue;
    }
    for (int k = 0; k < 5; ++k) {
      if (cands[k] == snap.hSample) {
        if (outSource) {
          *outSource = k + 1;
        }
        return cands[k];
      }
    }
  }
  if (outSource) {
    *outSource = 0;
  }
  return 0;
}

inline void ComputeProgramDspParams(uint32_t hSample, uint32_t sampleRate,
                                    float progGain, float staticGain,
                                    bool onFoot, DspTargetParams *out) {
  DspTargetParams p;
  p.hSample = hSample;
  p.sampleRate = sampleRate;

  const float clarity = Clamp01(progGain * (1.0f - 0.30f * staticGain));
  const float deg = 1.0f - clarity;

  float signalLpfHz = 0.0f;
  if (deg > 0.06f) {
    const float u = Clamp01((deg - 0.06f) / 0.86f);
    signalLpfHz = 16000.0f * std::pow(1150.0f / 16000.0f, u);
  }

  float signalMono = 0.0f;
  if (deg > 0.08f) {
    signalMono = Clamp01((deg - 0.08f) / 0.44f);
  }

  if (onFoot) {
    constexpr float kPortableLpfHz = 5600.0f;
    p.hpfCutoffHz = 850.0f;
    p.peakDb = 7.5f;
    p.lpfCutoffHz = (signalLpfHz > 0.0f && signalLpfHz < kPortableLpfHz)
                        ? signalLpfHz
                        : kPortableLpfHz;
    p.monoMix = 1.0f;
    p.enabled = (hSample != 0) ? 1u : 0u;
  } else {
    p.hpfCutoffHz = 0.0f;
    p.peakDb = 0.0f;
    p.lpfCutoffHz = signalLpfHz;
    p.monoMix = signalMono;
    p.enabled =
        (hSample != 0 && (signalLpfHz > 0.0f || signalMono > 0.005f)) ? 1u : 0u;
  }

  *out = p;
}

inline void ComputeStaticDspParams(uint32_t hSample, uint32_t sampleRate,
                                   float progGain, float staticGain,
                                   bool onFoot, DspTargetParams *out) {
  DspTargetParams p;
  p.hSample = hSample;
  p.sampleRate = sampleRate;

  const float clarity = Clamp01(progGain * (1.0f - 0.30f * staticGain));
  const float deg = 1.0f - clarity;
  const float signalMono =
      (deg > 0.15f) ? Clamp01((deg - 0.15f) / 0.55f) * 0.65f : 0.0f;

  if (onFoot) {
    p.hpfCutoffHz = 850.0f;
    p.peakDb = 5.0f;
    p.lpfCutoffHz = 6000.0f;
    p.monoMix = 1.0f;
    p.enabled = (hSample != 0) ? 1u : 0u;
  } else {
    p.hpfCutoffHz = 0.0f;
    p.peakDb = 0.0f;
    p.lpfCutoffHz = (deg > 0.78f) ? 7800.0f : 0.0f;
    p.monoMix = signalMono;
    p.enabled = (hSample != 0 && (p.lpfCutoffHz > 0.0f || signalMono > 0.005f))
                    ? 1u
                    : 0u;
  }

  *out = p;
}

inline void UpdateBiquadsIfNeeded(DspRuntimeState &rt,
                                  const DspTargetParams &target,
                                  bool snapImmediately) {
  const double sr = (target.sampleRate >= 8000u && target.sampleRate <= 192000u)
                        ? static_cast<double>(target.sampleRate)
                        : 44100.0;
  const double maxFreq = sr * 0.44;
  const double targetLpf = (target.lpfCutoffHz > 20.0f)
                               ? static_cast<double>(target.lpfCutoffHz)
                               : maxFreq;
  const double targetHpf = (target.hpfCutoffHz > 5.0f)
                               ? static_cast<double>(target.hpfCutoffHz)
                               : 0.0;
  const double targetPeak = static_cast<double>(target.peakDb);
  const double targetMono = static_cast<double>(target.monoMix);

  if (snapImmediately) {
    rt.curLpfHz = targetLpf;
    rt.curHpfHz = targetHpf;
    rt.curPeakDb = targetPeak;
    rt.curMonoMix = targetMono;
  } else {
    constexpr double kSlew = 0.25;
    rt.curLpfHz += kSlew * (targetLpf - rt.curLpfHz);
    rt.curHpfHz += kSlew * (targetHpf - rt.curHpfHz);
    rt.curPeakDb += kSlew * (targetPeak - rt.curPeakDb);
    rt.curMonoMix += kSlew * (targetMono - rt.curMonoMix);
  }

  if (rt.curHpfHz > 5.0) {
    rt.hpf.SetHighPass(sr, rt.curHpfHz);
    rt.hpf2.SetHighPass(sr, rt.curHpfHz);
  } else {
    rt.hpf.SetIdentity();
    rt.hpf2.SetIdentity();
  }

  if (std::fabs(rt.curPeakDb) >= 0.05) {
    rt.peak.SetPeaking(sr, 1850.0, 1.25, rt.curPeakDb);
  } else {
    rt.peak.SetIdentity();
  }

  if (rt.curLpfHz < sr * 0.42) {
    rt.lpf.SetLowPass(sr, rt.curLpfHz);
  } else {
    rt.lpf.SetIdentity();
  }
}

inline void ProcessDspBlock(DspRuntimeState &rt, const DspTargetParams &target,
                            bool stereoDest, int32_t *samples,
                            size_t numFrames) {
  const bool resetNeeded = !rt.wasEnabled || rt.lastHandle != target.hSample ||
                           rt.lastSampleRate != target.sampleRate;
  if (resetNeeded) {
    rt.Reset();
    rt.lastHandle = target.hSample;
    rt.lastSampleRate = target.sampleRate;
    rt.wasEnabled = true;
    UpdateBiquadsIfNeeded(rt, target, true);
  }

  constexpr size_t kSubBlock = 64;
  size_t pos = 0;
  while (pos < numFrames) {
    const size_t n =
        (numFrames - pos > kSubBlock) ? kSubBlock : (numFrames - pos);
    UpdateBiquadsIfNeeded(rt, target, false);

    const double mono = (rt.curMonoMix < 0.0)
                            ? 0.0
                            : (rt.curMonoMix > 1.0 ? 1.0 : rt.curMonoMix);

    if (stereoDest) {
      for (size_t i = 0; i < n; ++i) {
        const size_t idx = (pos + i) * 2;
        double l = static_cast<double>(samples[idx]);
        double r = static_cast<double>(samples[idx + 1]);

        l = rt.hpf.ProcessL(l);
        r = rt.hpf.ProcessR(r);
        l = rt.hpf2.ProcessL(l);
        r = rt.hpf2.ProcessR(r);
        l = rt.peak.ProcessL(l);
        r = rt.peak.ProcessR(r);
        l = rt.lpf.ProcessL(l);
        r = rt.lpf.ProcessR(r);

        if (mono > 0.001) {
          const double mid = 0.5 * (l + r);
          l += mono * (mid - l);
          r += mono * (mid - r);
        }

        if (l > 2147483647.0) {
          l = 2147483647.0;
        } else if (l < -2147483648.0) {
          l = -2147483648.0;
        }
        if (r > 2147483647.0) {
          r = 2147483647.0;
        } else if (r < -2147483648.0) {
          r = -2147483648.0;
        }

        samples[idx] = static_cast<int32_t>(l);
        samples[idx + 1] = static_cast<int32_t>(r);
      }
    } else {
      for (size_t i = 0; i < n; ++i) {
        const size_t idx = pos + i;
        double m = static_cast<double>(samples[idx]);
        m = rt.hpf.ProcessL(m);
        m = rt.hpf2.ProcessL(m);
        m = rt.peak.ProcessL(m);
        m = rt.lpf.ProcessL(m);
        if (m > 2147483647.0) {
          m = 2147483647.0;
        } else if (m < -2147483648.0) {
          m = -2147483648.0;
        }
        samples[idx] = static_cast<int32_t>(m);
      }
    }

    pos += n;
  }
}

void __stdcall Hook_MixerMerge(const void **srcPtr, uint32_t *srcFract,
                               const void *srcEnd, int32_t **destPtr,
                               const void *destEnd, int32_t *leftVal,
                               int32_t *rightVal, int32_t playbackRatio,
                               int32_t scaleLeft, int32_t scaleRight,
                               uint32_t operation, int32_t reverb) {
  struct ScopedMixerRef {
    ScopedMixerRef() { InterlockedIncrement(&g_mixerHookActive); }
    ~ScopedMixerRef() { InterlockedDecrement(&g_mixerHookActive); }
  } ref;

  InterlockedIncrement(&g_mixerMergeCallCount);

  MixerMergeFn orig = g_origMixerMerge;
  if (!orig) {
    return;
  }

  if (g_shuttingDown || !destPtr || !*destPtr || !destEnd ||
      *destPtr >= destEnd) {
    orig(srcPtr, srcFract, srcEnd, destPtr, destEnd, leftVal, rightVal,
         playbackRatio, scaleLeft, scaleRight, operation, reverb);
    return;
  }

  // Try direct HSAMPLE+0x38 pointer deduction first; if filter pipeline
  // (e.g. Reverb3.flt) copied leftVal/rightVal onto the stack, fall back
  // to the TLS HSAMPLE captured at SS_merge / 0x21112378 entry.
  DspTargetParams snap{};
  int slotIdx = -1;
  DspChannelSlot *slot = nullptr;
  uint32_t directSample = 0;

  if (leftVal && rightVal &&
      (reinterpret_cast<uintptr_t>(rightVal) -
       reinterpret_cast<uintptr_t>(leftVal)) == 4u) {
    directSample =
        static_cast<uint32_t>(reinterpret_cast<uintptr_t>(leftVal) - 0x38u);
    slot = FindActiveDspSlot(directSample, &snap, &slotIdx);
  }

  const uint32_t tlsSample = GetCurrentMixSample();
  if (!slot && tlsSample != 0) {
    slot = FindActiveDspSlot(tlsSample, &snap, &slotIdx);
  }

  if (!slot || !snap.enabled) {
    if (g_dspAppliedMask == 0 && !g_shuttingDown) {
      g_lastMissedDirectSample = directSample;
      g_lastMissedLeftVal =
          static_cast<uint32_t>(reinterpret_cast<uintptr_t>(leftVal));
      g_lastMissedRightVal =
          static_cast<uint32_t>(reinterpret_cast<uintptr_t>(rightVal));
      g_lastMissedTlsSample = tlsSample;
      g_lastMissedOp = operation;
    }
    orig(srcPtr, srcFract, srcEnd, destPtr, destEnd, leftVal, rightVal,
         playbackRatio, scaleLeft, scaleRight, operation, reverb);
    return;
  }

  if (slotIdx >= 0 && slotIdx < DSP_SLOT_COUNT) {
    InterlockedOr(&g_dspAppliedMask, 1L << slotIdx);
  }

  const bool stereoDest = (operation & 0x01u) != 0;
  const size_t channels = stereoDest ? 2u : 1u;
  const size_t frameBytes = channels * sizeof(int32_t);
  constexpr size_t kMaxChunkFrames = 2048;
  int32_t scratch[kMaxChunkFrames * 2];

  uint8_t *curByte = reinterpret_cast<uint8_t *>(*destPtr);
  const uint8_t *endByte = reinterpret_cast<const uint8_t *>(destEnd);

  while (curByte < endByte) {
    const size_t remBytes = static_cast<size_t>(endByte - curByte);
    const size_t maxBytes = kMaxChunkFrames * frameBytes;
    size_t chunkBytes = (remBytes < maxBytes) ? remBytes : maxBytes;
    chunkBytes = (chunkBytes / frameBytes) * frameBytes;
    if (chunkBytes == 0) {
      int32_t *tailPtr = reinterpret_cast<int32_t *>(curByte);
      orig(srcPtr, srcFract, srcEnd, &tailPtr, destEnd, leftVal, rightVal,
           playbackRatio, scaleLeft, scaleRight, operation, reverb);
      curByte = reinterpret_cast<uint8_t *>(tailPtr);
      break;
    }

    std::memset(scratch, 0, chunkBytes);
    int32_t *scratchPtr = scratch;
    const void *scratchEnd =
        reinterpret_cast<const uint8_t *>(scratch) + chunkBytes;

    orig(srcPtr, srcFract, srcEnd, &scratchPtr, scratchEnd, leftVal, rightVal,
         playbackRatio, scaleLeft, scaleRight, operation, reverb);

    const size_t writtenBytes =
        static_cast<size_t>(reinterpret_cast<const uint8_t *>(scratchPtr) -
                            reinterpret_cast<const uint8_t *>(scratch));
    const size_t writtenFrames = writtenBytes / frameBytes;
    if (writtenFrames == 0) {
      break;
    }

    ProcessDspBlock(slot->runtime, snap, stereoDest, scratch, writtenFrames);

    int32_t *outSamples = reinterpret_cast<int32_t *>(curByte);
    const size_t totalInts = writtenFrames * channels;
    for (size_t i = 0; i < totalInts; ++i) {
      const int64_t sum = static_cast<int64_t>(outSamples[i]) +
                          static_cast<int64_t>(scratch[i]);
      if (sum > 2147483647LL) {
        outSamples[i] = 2147483647;
      } else if (sum < -2147483647LL - 1LL) {
        outSamples[i] = -2147483647 - 1;
      } else {
        outSamples[i] = static_cast<int32_t>(sum);
      }
    }

    curByte += writtenFrames * frameBytes;
    if (writtenBytes < chunkBytes) {
      break;
    }
  }

  *destPtr = reinterpret_cast<int32_t *>(curByte);
}

void __fastcall Hook_SetStreamedVolume(void *self, uintptr_t, uint8_t vol,
                                       uint8_t pan, uint8_t isAmbience,
                                       int32_t channel) {
  if (channel == 0 && isAmbience == 0) {
    g_lastNativeCh0Vol = vol;
    g_lastNativeCh0Pan = pan;
    const uint8_t playing = MusicU8(
        reinterpret_cast<void *>(ADDR_MUSIC_MANAGER), OFF_MUSIC_PLAYING_TRACK);

    const auto isObsTrack = [](uint8_t id) -> bool {
      // Stations 1..4 (Double Clef, K-Jah, Rise, Lips 106) and 6..8 (MSX,
      // Flashback, Chatterbox)
      return (id > 0 && id != GAME_FM && id <= 8);
    };

    const bool isHeadNative =
        (playing == HEAD_RADIO || (g_currentStation == HEAD_RADIO &&
                                   playing > STREAMED_SOUND_WATER_AMBIENT)) &&
        !IsCustomHeadActive();

    const bool isGameFm =
        (playing == GAME_FM || (g_currentStation == GAME_FM &&
                                playing > STREAMED_SOUND_WATER_AMBIENT));

    const bool isObsNative =
        isObsTrack(playing) || (isObsTrack(g_currentStation) &&
                                playing > STREAMED_SOUND_WATER_AMBIENT);

    const bool nativeSignalStation = isHeadNative || isGameFm || isObsNative;

    if (nativeSignalStation) {
      int32_t scaled = static_cast<int32_t>(
          static_cast<float>(vol) * g_nativeProgGain + 0.5f);
      if (scaled < 0) {
        scaled = 0;
      }
      if (scaled > 127) {
        scaled = 127;
      }
      const uint8_t clampedVol = static_cast<uint8_t>(scaled);
      g_lastAppliedHeadVol = clampedVol;
      g_origSetStreamedVolume(self, clampedVol, pan, isAmbience, channel);
      return;
    }
  }
  g_origSetStreamedVolume(self, vol, pan, isAmbience, channel);
}
