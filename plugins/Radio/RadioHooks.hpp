#pragma once

// x86 instruction-length decoder, detour installer, window subclassing, and
// clean hook teardown for Radio.cpp.

inline size_t DecodeX86InsnLen(const uint8_t *p) {
  size_t i = 0;
  bool opSize16 = false;
  bool addrSize16 = false;

  for (int k = 0; k < 4; ++k) {
    const uint8_t b = p[i];
    if (b == 0x66) {
      opSize16 = true;
      ++i;
    } else if (b == 0x67) {
      addrSize16 = true;
      ++i;
    } else if (b == 0xF0 || b == 0xF2 || b == 0xF3 || b == 0x26 || b == 0x2E ||
               b == 0x36 || b == 0x3E || b == 0x64 || b == 0x65) {
      ++i;
    } else {
      break;
    }
  }

  auto modrmLen = [&](const uint8_t *m) -> size_t {
    const uint8_t modrm = m[0];
    const uint8_t mod = (modrm >> 6) & 3;
    const uint8_t rm = modrm & 7;
    if (addrSize16) {
      if (mod == 0 && rm == 6) {
        return 3;
      }
      if (mod == 1) {
        return 2;
      }
      if (mod == 2) {
        return 3;
      }
      return 1;
    }
    size_t len = 1;
    if (mod != 3 && rm == 4) {
      const uint8_t sib = m[1];
      ++len;
      if (mod == 0 && (sib & 7) == 5) {
        len += 4;
      }
    } else if (mod == 0 && rm == 5) {
      len += 4;
    }
    if (mod == 1) {
      len += 1;
    } else if (mod == 2) {
      len += 4;
    }
    return len;
  };

  const uint8_t op = p[i++];
  const size_t imm32Size = opSize16 ? 2 : 4;

  if (op == 0x0F) {
    const uint8_t op2 = p[i++];
    if (op2 >= 0x80 && op2 <= 0x8F) {
      return i + 4;
    }
    if (op2 == 0xB6 || op2 == 0xB7 || op2 == 0xBE || op2 == 0xBF ||
        op2 == 0xAF || op2 == 0x40 || (op2 >= 0x41 && op2 <= 0x4F)) {
      return i + modrmLen(&p[i]);
    }
    return 0;
  }

  if ((op >= 0x50 && op <= 0x5F) || op == 0x90 || op == 0xC3) {
    return i;
  }

  if (op == 0x6A || op == 0xEB || (op >= 0x70 && op <= 0x7F)) {
    return i + 1;
  }

  if (op == 0xC2) {
    return i + 2;
  }

  if (op == 0x68 || op == 0xE8 || op == 0xE9) {
    return i + imm32Size;
  }

  if (op >= 0xB8 && op <= 0xBF) {
    return i + imm32Size;
  }
  if (op >= 0xB0 && op <= 0xB7) {
    return i + 1;
  }

  if (op >= 0xA0 && op <= 0xA3) {
    return i + (addrSize16 ? 2 : 4);
  }

  if (op == 0x04 || op == 0x0C || op == 0x14 || op == 0x1C || op == 0x24 ||
      op == 0x2C || op == 0x34 || op == 0x3C || op == 0xA8) {
    return i + 1;
  }
  if (op == 0x05 || op == 0x0D || op == 0x15 || op == 0x1D || op == 0x25 ||
      op == 0x2D || op == 0x35 || op == 0x3D || op == 0xA9) {
    return i + imm32Size;
  }

  if ((op <= 0x3B && (op & 7) <= 3) || op == 0x63 || op == 0x84 || op == 0x85 ||
      (op >= 0x88 && op <= 0x8D) || op == 0x8F || (op >= 0xD8 && op <= 0xDF)) {
    return i + modrmLen(&p[i]);
  }

  if (op == 0x6B) {
    return i + modrmLen(&p[i]) + 1;
  }
  if (op == 0x69) {
    return i + modrmLen(&p[i]) + imm32Size;
  }

  if (op == 0x80 || op == 0x82 || op == 0x83 || op == 0xC0 || op == 0xC1 ||
      op == 0xC6) {
    return i + modrmLen(&p[i]) + 1;
  }
  if (op == 0x81 || op == 0xC7) {
    return i + modrmLen(&p[i]) + imm32Size;
  }
  if (op == 0xD0 || op == 0xD1 || op == 0xD2 || op == 0xD3) {
    return i + modrmLen(&p[i]);
  }
  if (op == 0xF6) {
    const uint8_t reg = (p[i] >> 3) & 7;
    return i + modrmLen(&p[i]) + (reg <= 1 ? 1 : 0);
  }
  if (op == 0xF7) {
    const uint8_t reg = (p[i] >> 3) & 7;
    return i + modrmLen(&p[i]) + (reg <= 1 ? imm32Size : 0);
  }
  if (op == 0xFE || op == 0xFF) {
    return i + modrmLen(&p[i]);
  }

  return 0;
}

inline bool InstallCallPatch(uintptr_t callAddr, void *hookFn) {
  const uint8_t *src = reinterpret_cast<const uint8_t *>(callAddr);
  if (src[0] != 0xFF || src[1] != 0x96) {
    return false;
  }

  HookEntry entry;
  entry.addr = callAddr;
  entry.patchLen = 6;
  std::memcpy(entry.origBytes, src, 6);

  DWORD oldProt = 0;
  if (!VirtualProtect(reinterpret_cast<void *>(callAddr), 6,
                      PAGE_EXECUTE_READWRITE, &oldProt)) {
    return false;
  }

  uint8_t *dst = const_cast<uint8_t *>(src);
  dst[0] = 0xE8;
  *reinterpret_cast<int32_t *>(dst + 1) = static_cast<int32_t>(
      reinterpret_cast<uintptr_t>(hookFn) - (callAddr + 5));
  dst[5] = 0x90;
  VirtualProtect(reinterpret_cast<void *>(callAddr), 6, oldProt, &oldProt);
  FlushInstructionCache(GetCurrentProcess(), dst, 6);

  entry.active = true;
  g_hooks.push_back(entry);
  return true;
}

template <typename FnPtr>
bool InstallDetour(uintptr_t addr, void *hookFn, FnPtr *outOrig) {
  const uint8_t *src = reinterpret_cast<const uint8_t *>(addr);

  if (src[0] == 0xE9) {
    const int32_t existingRel = *reinterpret_cast<const int32_t *>(src + 1);
    const uintptr_t existingTarget = addr + 5 + existingRel;
    *outOrig = reinterpret_cast<FnPtr>(existingTarget);

    HookEntry entry;
    entry.addr = addr;
    entry.patchLen = 5;
    std::memcpy(entry.origBytes, src, 5);

    DWORD oldProt = 0;
    if (!VirtualProtect(reinterpret_cast<void *>(addr), 5,
                        PAGE_EXECUTE_READWRITE, &oldProt)) {
      return false;
    }
    *reinterpret_cast<int32_t *>(const_cast<uint8_t *>(src) + 1) =
        static_cast<int32_t>(reinterpret_cast<uintptr_t>(hookFn) - (addr + 5));
    VirtualProtect(reinterpret_cast<void *>(addr), 5, oldProt, &oldProt);
    FlushInstructionCache(GetCurrentProcess(), reinterpret_cast<void *>(addr),
                          5);
    entry.active = true;
    g_hooks.push_back(entry);
    return true;
  }

  size_t copyLen = 0;
  while (copyLen < 5) {
    const size_t insnLen = DecodeX86InsnLen(src + copyLen);
    if (insnLen == 0 || copyLen + insnLen > 16) {
      char msg[128] = {};
      std::snprintf(
          msg, sizeof(msg), "Unsupported prologue at 0x%08X (byte 0x%02X)",
          static_cast<unsigned>(addr), static_cast<unsigned>(src[copyLen]));
      WriteLog(msg);
      return false;
    }
    copyLen += insnLen;
  }

  uint8_t *tramp = static_cast<uint8_t *>(VirtualAlloc(
      nullptr, 64, MEM_COMMIT | MEM_RESERVE, PAGE_EXECUTE_READWRITE));
  if (!tramp) {
    return false;
  }

  size_t off = 0;
  size_t tOff = 0;
  while (off < copyLen) {
    const size_t insnLen = DecodeX86InsnLen(src + off);
    const uint8_t op = src[off];
    if (op == 0xEB && insnLen == 2) {
      const uintptr_t absTarget =
          addr + off + 2 + static_cast<int8_t>(src[off + 1]);
      if (absTarget > addr && absTarget < addr + copyLen) {
        VirtualFree(tramp, 0, MEM_RELEASE);
        return false;
      }
      tramp[tOff] = 0xE9;
      *reinterpret_cast<int32_t *>(tramp + tOff + 1) = static_cast<int32_t>(
          absTarget - (reinterpret_cast<uintptr_t>(tramp) + tOff + 5));
      tOff += 5;
    } else if (op >= 0x70 && op <= 0x7F && insnLen == 2) {
      const uintptr_t absTarget =
          addr + off + 2 + static_cast<int8_t>(src[off + 1]);
      if (absTarget > addr && absTarget < addr + copyLen) {
        VirtualFree(tramp, 0, MEM_RELEASE);
        return false;
      }
      tramp[tOff] = 0x0F;
      tramp[tOff + 1] = static_cast<uint8_t>(0x80 | (op & 0x0F));
      *reinterpret_cast<int32_t *>(tramp + tOff + 2) = static_cast<int32_t>(
          absTarget - (reinterpret_cast<uintptr_t>(tramp) + tOff + 6));
      tOff += 6;
    } else {
      std::memcpy(tramp + tOff, src + off, insnLen);
      if ((op == 0xE8 || op == 0xE9) && insnLen == 5) {
        const int32_t origRel =
            *reinterpret_cast<const int32_t *>(src + off + 1);
        const uintptr_t absTarget = addr + off + 5 + origRel;
        *reinterpret_cast<int32_t *>(tramp + tOff + 1) = static_cast<int32_t>(
            absTarget - (reinterpret_cast<uintptr_t>(tramp) + tOff + 5));
      }
      tOff += insnLen;
    }
    off += insnLen;
  }

  tramp[tOff] = 0xE9;
  *reinterpret_cast<int32_t *>(tramp + tOff + 1) = static_cast<int32_t>(
      (addr + copyLen) - (reinterpret_cast<uintptr_t>(tramp) + tOff + 5));
  FlushInstructionCache(GetCurrentProcess(), tramp, tOff + 5);

  HookEntry entry;
  entry.addr = addr;
  entry.patchLen = copyLen;
  entry.trampoline = tramp;
  std::memcpy(entry.origBytes, src, copyLen);

  DWORD oldProt = 0;
  if (!VirtualProtect(reinterpret_cast<void *>(addr), copyLen,
                      PAGE_EXECUTE_READWRITE, &oldProt)) {
    VirtualFree(tramp, 0, MEM_RELEASE);
    return false;
  }

  uint8_t *dst = const_cast<uint8_t *>(src);
  dst[0] = 0xE9;
  *reinterpret_cast<int32_t *>(dst + 1) =
      static_cast<int32_t>(reinterpret_cast<uintptr_t>(hookFn) - (addr + 5));
  for (size_t k = 5; k < copyLen; ++k) {
    dst[k] = 0x90;
  }
  VirtualProtect(reinterpret_cast<void *>(addr), copyLen, oldProt, &oldProt);
  FlushInstructionCache(GetCurrentProcess(), dst, copyLen);

  entry.active = true;
  g_hooks.push_back(entry);
  *outOrig = reinterpret_cast<FnPtr>(tramp);
  return true;
}

inline bool IsKeyboardRetuneDown() {
  const bool focused = !g_gameHwnd || GetForegroundWindow() == g_gameHwnd;
  return focused && ((GetAsyncKeyState('R') & 0x8000) != 0 ||
                     (GetAsyncKeyState(VK_INSERT) & 0x8000) != 0);
}

inline bool IsWheelEchoWindowActive(DWORD now) {
  return g_inRadioCarActive && g_lastWheelTick != 0 &&
         (now - g_lastWheelTick) <= 150 && !IsKeyboardRetuneDown();
}

LRESULT CALLBACK SubclassWndProc(HWND hwnd, UINT uMsg, WPARAM wParam,
                                 LPARAM lParam) {
  WNDPROC origProc = g_origWndProc;

  if (uMsg == WM_DESTROY || uMsg == WM_NCDESTROY) {
    g_shuttingDown = true;
    ResetAllDspSlots();
    if (g_radioLockInit) {
      EnterCriticalSection(&g_radioLock);
      CloseAllCustomStreams(false);
      LeaveCriticalSection(&g_radioLock);
    }
    if (origProc && GetWindowLongPtrA(hwnd, GWLP_WNDPROC) ==
                        reinterpret_cast<LONG_PTR>(SubclassWndProc)) {
      SetWindowLongPtrA(hwnd, GWLP_WNDPROC,
                        reinterpret_cast<LONG_PTR>(origProc));
    }
    g_origWndProc = nullptr;
    g_gameHwnd = nullptr;
    return CallWindowProcA(origProc, hwnd, uMsg, wParam, lParam);
  }

  if (uMsg == WM_MOUSEWHEEL) {
    if (!g_shuttingDown && g_inRadioCarActive) {
      const DWORD now = GetTickCount();
      if (g_lastWheelTick == 0 || (now - g_lastWheelTick) > 500) {
        g_wheelDeltaAccum = 0;
      }
      g_lastWheelTick = now;
      g_wheelDeltaAccum += static_cast<int32_t>(GET_WHEEL_DELTA_WPARAM(wParam));
      while (g_wheelDeltaAccum >= WHEEL_DELTA) {
        g_pendingScrollSteps += 1;
        g_wheelDeltaAccum -= WHEEL_DELTA;
      }
      while (g_wheelDeltaAccum <= -WHEEL_DELTA) {
        g_pendingScrollSteps -= 1;
        g_wheelDeltaAccum += WHEEL_DELTA;
      }
      return 0;
    }
    g_wheelDeltaAccum = 0;
  } else if (!g_shuttingDown) {
    if (uMsg == WM_ACTIVATEAPP) {
      g_windowInactive = (wParam == FALSE);
      UpdateCustomRadioStreams();
    } else if (uMsg == WM_ACTIVATE) {
      g_windowInactive = (LOWORD(wParam) == WA_INACTIVE);
      UpdateCustomRadioStreams();
    } else if (uMsg == WM_KILLFOCUS) {
      g_focusLost = true;
      UpdateCustomRadioStreams();
    } else if (uMsg == WM_SETFOCUS) {
      g_focusLost = false;
      UpdateCustomRadioStreams();
    }
  }
  return CallWindowProcA(origProc, hwnd, uMsg, wParam, lParam);
}

inline HWND GetGameHwnd() {
  HWND hwnd = nullptr;
  EnumWindows(
      [](HWND top, LPARAM lp) -> BOOL {
        DWORD pid = 0;
        GetWindowThreadProcessId(top, &pid);
        if (pid == GetCurrentProcessId() && IsWindowVisible(top)) {
          *reinterpret_cast<HWND *>(lp) = top;
          return FALSE;
        }
        return TRUE;
      },
      reinterpret_cast<LPARAM>(&hwnd));
  return hwnd;
}

inline void InstallWindowHook() {
  if (g_origWndProc) {
    return;
  }
  HWND hwnd = GetGameHwnd();
  if (hwnd) {
    g_gameHwnd = hwnd;
    g_origWndProc = reinterpret_cast<WNDPROC>(SetWindowLongPtrA(
        hwnd, GWLP_WNDPROC, reinterpret_cast<LONG_PTR>(SubclassWndProc)));
    if (g_origWndProc) {
      WriteLog("WindowProc subclass installed OK");
    }
  }
}

inline void RemoveWindowHook() {
  if (g_origWndProc && g_gameHwnd && IsWindow(g_gameHwnd)) {
    if (GetWindowLongPtrA(g_gameHwnd, GWLP_WNDPROC) ==
        reinterpret_cast<LONG_PTR>(SubclassWndProc)) {
      SetWindowLongPtrA(g_gameHwnd, GWLP_WNDPROC,
                        reinterpret_cast<LONG_PTR>(g_origWndProc));
    }
    g_origWndProc = nullptr;
    g_gameHwnd = nullptr;
  }
}

inline void RemoveAllHooks() {
  g_shuttingDown = true;
  ResetAllDspSlots();
  RemoveWindowHook();

  for (auto it = g_hooks.rbegin(); it != g_hooks.rend(); ++it) {
    if (!it->active) {
      continue;
    }
    DWORD oldProt = 0;
    if (VirtualProtect(reinterpret_cast<void *>(it->addr), it->patchLen,
                       PAGE_EXECUTE_READWRITE, &oldProt)) {
      std::memcpy(reinterpret_cast<void *>(it->addr), it->origBytes,
                  it->patchLen);
      VirtualProtect(reinterpret_cast<void *>(it->addr), it->patchLen, oldProt,
                     &oldProt);
      FlushInstructionCache(GetCurrentProcess(),
                            reinterpret_cast<void *>(it->addr), it->patchLen);
    }
    it->active = false;
  }

  for (int waitMs = 0; waitMs < 200; ++waitMs) {
    if (InterlockedCompareExchange(&g_mixerHookActive, 0, 0) == 0) {
      break;
    }
    Sleep(1);
  }

  if (g_radioLockInit) {
    EnterCriticalSection(&g_radioLock);
    CloseAllCustomStreams(false);
    LeaveCriticalSection(&g_radioLock);
  }

  for (auto &entry : g_hooks) {
    if (entry.trampoline) {
      VirtualFree(entry.trampoline, 0, MEM_RELEASE);
      entry.trampoline = nullptr;
    }
  }
  g_hooks.clear();
}
