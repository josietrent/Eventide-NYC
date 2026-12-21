#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <windows.h>

namespace {

// Confirmed GTA III 1.0 addresses (see docs/memory_addresses.md)
constexpr uintptr_t ADDR_STREAMING_LOAD_SCENE = 0x0040A6D0;
constexpr uintptr_t ADDR_SCRIPTS_PROCESS = 0x00439040;
constexpr uintptr_t ADDR_FIND_PLAYER_PED = 0x004A1150;
constexpr uintptr_t ADDR_TIMER_UPDATE = 0x004ACF70;
constexpr uintptr_t ADDR_TIMER_STOP = 0x004AD480;
constexpr uintptr_t ADDR_FIND_GROUND_Z = 0x004B3A80;
constexpr uintptr_t ADDR_GET_DIST_COM_TO_BASE = 0x004755C0;
constexpr uintptr_t ADDR_MUSIC_INITIALISE = 0x0057CF70;
constexpr uintptr_t ADDR_GAME_STATE = 0x008F5838;
constexpr uintptr_t ADDR_MENU_ACTIVE = 0x008F5AE9;
constexpr uintptr_t ADDR_USER_PAUSE = 0x0095CD7C;
constexpr uintptr_t ADDR_CODE_PAUSE = 0x0095CDB1;

struct Vec3 {
  float x;
  float y;
  float z;
};

struct Checkpoint {
  const char *name;
  float x;
  float y;
  float z;
  bool requireGround;
};

constexpr Checkpoint kCheckpoints[] = {
    {"SalvatoreMansion_SaveCD", 1453.64f, -173.11f, 55.77f, true},
    {"Portland_Chinatown", 1060.0f, -350.0f, 15.0f, true},
    {"Staunton_PorterTunnel", 377.3f, -166.2f, -20.5f, true},
    {"Staunton_Stadium", 100.0f, -500.0f, 26.0f, true},
    {"Shoreside_WestTunnel", -294.7f, 747.1f, 171.0f, true},
    {"Shoreside_EastTunnel", -395.0f, 585.0f, 132.5f, true},
};
constexpr int kNumCheckpoints =
    static_cast<int>(sizeof(kCheckpoints) / sizeof(kCheckpoints[0]));

using ScriptsProcessFn = void(__cdecl *)();
using InitialiseFn = bool(__fastcall *)(void *, uintptr_t);
using FindPlayerPedFn = void *(__cdecl *)();
using StreamingLoadSceneFn = void(__cdecl *)(const Vec3 *);
using FindGroundZFn = float(__cdecl *)(float, float);
using GetDistToBaseFn = float(__thiscall *)(void *);
using TimerVoidFn = void(__cdecl *)();
using EntityTeleportFn = void(__thiscall *)(void *, Vec3);

ScriptsProcessFn g_origScriptsProcess = nullptr;
InitialiseFn g_origInitialise = nullptr;

bool g_enabled = true;
bool g_autoStart = true;
int g_toggleKey = 'L';
bool g_exitOnComplete = true;
DWORD g_timeoutMs = 90000;

bool g_hooksInstalled = false;
bool g_active = false;
bool g_finished = false;
int g_cpIdx = 0;
int g_settleFrames = 0;
bool g_warpedCurrent = false;
int g_failures = 0;
DWORD g_startTick = 0;
bool g_prevToggleDown = false;
char g_logPath[MAX_PATH] = "test_harness.log";

void WriteLogLine(const char *fmt, ...) {
  FILE *f = nullptr;
  if (fopen_s(&f, g_logPath, "a") != 0 || !f)
    return;
  va_list ap;
  va_start(ap, fmt);
  std::vfprintf(f, fmt, ap);
  va_end(ap);
  std::fputc('\n', f);
  std::fclose(f);
}

void LoadConfig(HMODULE hMod) {
  char iniPath[MAX_PATH] = {};
  const DWORD len = GetModuleFileNameA(hMod, iniPath, MAX_PATH);
  if (len > 0 && len < MAX_PATH) {
    char *slash = std::strrchr(iniPath, '\\');
    if (slash) {
      const size_t dirLen = static_cast<size_t>((slash - iniPath) + 1);
      if (dirLen + 16 < MAX_PATH) {
        std::memcpy(slash + 1, "TestHarness.ini", 16);
      }
    }
  }
  // Write test_harness.log beside gta3.exe (current working directory)
  GetCurrentDirectoryA(MAX_PATH, g_logPath);
  const size_t cwdLen = std::strlen(g_logPath);
  if (cwdLen > 0 && cwdLen + 18 < MAX_PATH) {
    if (g_logPath[cwdLen - 1] != '\\') {
      g_logPath[cwdLen] = '\\';
      g_logPath[cwdLen + 1] = '\0';
    }
    strcat_s(g_logPath, sizeof(g_logPath), "test_harness.log");
  } else {
    strcpy_s(g_logPath, sizeof(g_logPath), "test_harness.log");
  }

  g_enabled = GetPrivateProfileIntA("General", "Enabled", 1, iniPath) != 0;
  g_autoStart = GetPrivateProfileIntA("General", "AutoStart", 1, iniPath) != 0;
  g_toggleKey = GetPrivateProfileIntA("General", "ToggleKey", 'L', iniPath);
  g_exitOnComplete =
      GetPrivateProfileIntA("General", "ExitOnComplete", 1, iniPath) != 0;
  const int timeoutSec =
      GetPrivateProfileIntA("General", "TimeoutSeconds", 90, iniPath);
  g_timeoutMs = static_cast<DWORD>(timeoutSec > 5 ? timeoutSec : 5) * 1000;
  g_active = g_enabled && g_autoStart;
}

template <typename FnPtr>
bool InstallDetour(uintptr_t addr, void *hookFn, FnPtr *outOrig) {
  const uint8_t *src = reinterpret_cast<const uint8_t *>(addr);
  if (src[0] == 0xE9) {
    const int32_t existingRel = *reinterpret_cast<const int32_t *>(src + 1);
    *outOrig = reinterpret_cast<FnPtr>(addr + 5 + existingRel);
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
    return true;
  }

  // Minimal 5+ byte prologue relocation for clean entry points
  uint8_t *tramp = static_cast<uint8_t *>(VirtualAlloc(
      nullptr, 32, MEM_COMMIT | MEM_RESERVE, PAGE_EXECUTE_READWRITE));
  if (!tramp)
    return false;
  std::memcpy(tramp, src, 5);
  tramp[5] = 0xE9;
  *reinterpret_cast<int32_t *>(tramp + 6) =
      static_cast<int32_t>((addr + 5) - (reinterpret_cast<uintptr_t>(tramp) + 10));
  *outOrig = reinterpret_cast<FnPtr>(tramp);

  DWORD oldProt = 0;
  if (!VirtualProtect(reinterpret_cast<void *>(addr), 5,
                      PAGE_EXECUTE_READWRITE, &oldProt)) {
    return false;
  }
  const_cast<uint8_t *>(src)[0] = 0xE9;
  *reinterpret_cast<int32_t *>(const_cast<uint8_t *>(src) + 1) =
      static_cast<int32_t>(reinterpret_cast<uintptr_t>(hookFn) - (addr + 5));
  VirtualProtect(reinterpret_cast<void *>(addr), 5, oldProt, &oldProt);
  FlushInstructionCache(GetCurrentProcess(), reinterpret_cast<void *>(addr), 5);
  return true;
}

void StepCheckpoints() {
  if (!g_enabled || g_finished)
    return;

  const bool down = (GetAsyncKeyState(g_toggleKey) & 0x8000) != 0;
  if (down && !g_prevToggleDown) {
    g_active = !g_active;
    WriteLogLine("TOGGLE key=0x%X active=%d", g_toggleKey, g_active ? 1 : 0);
  }
  g_prevToggleDown = down;

  if (!g_active)
    return;

  const auto userPause = *reinterpret_cast<const uint8_t *>(ADDR_USER_PAUSE);
  const auto codePause = *reinterpret_cast<const uint8_t *>(ADDR_CODE_PAUSE);
  const auto menuActive = *reinterpret_cast<const uint8_t *>(ADDR_MENU_ACTIVE);
  if (userPause || codePause || menuActive)
    return;

  void *ped = reinterpret_cast<FindPlayerPedFn>(ADDR_FIND_PLAYER_PED)();
  if (!ped)
    return;

  if (g_cpIdx >= kNumCheckpoints) {
    g_finished = true;
    WriteLogLine("RESULT: %s (failures=%d)", g_failures == 0 ? "PASS" : "FAIL",
                 g_failures);
    if (g_exitOnComplete) {
      ExitProcess(g_failures == 0 ? 0u : 1u);
    }
    return;
  }

  const Checkpoint &cp = kCheckpoints[g_cpIdx];
  if (!g_warpedCurrent) {
    auto timerStop = reinterpret_cast<TimerVoidFn>(ADDR_TIMER_STOP);
    auto timerUpd = reinterpret_cast<TimerVoidFn>(ADDR_TIMER_UPDATE);
    auto loadScene =
        reinterpret_cast<StreamingLoadSceneFn>(ADDR_STREAMING_LOAD_SCENE);
    auto findGroundZ = reinterpret_cast<FindGroundZFn>(ADDR_FIND_GROUND_Z);
    auto getDistBase =
        reinterpret_cast<GetDistToBaseFn>(ADDR_GET_DIST_COM_TO_BASE);

    const Vec3 scenePos{cp.x, cp.y, cp.z};
    timerStop();
    loadScene(&scenePos);
    timerUpd();

    const float gz = findGroundZ(cp.x, cp.y);
    const float targetZ = (gz > -90.0f ? gz : cp.z) + getDistBase(ped);
    const Vec3 targetPos{cp.x, cp.y, targetZ};

    void **vtable = *reinterpret_cast<void ***>(ped);
    auto teleport = reinterpret_cast<EntityTeleportFn>(vtable[11]);
    teleport(ped, targetPos);

    const bool groundOk = !cp.requireGround || (std::isfinite(gz) && gz > -90.0f);
    if (!groundOk)
      g_failures++;
    WriteLogLine("CHECKPOINT %s: pos=(%.2f, %.2f, %.2f) groundZ=%.2f ok=%d",
                 cp.name, cp.x, cp.y, targetZ, gz, groundOk ? 1 : 0);
    g_warpedCurrent = true;
    g_settleFrames = 0;
    return;
  }

  // Let game + ASI hooks tick for 30 frames at each checkpoint
  g_settleFrames++;
  if (g_settleFrames >= 30) {
    g_cpIdx++;
    g_warpedCurrent = false;
  }
}

void __cdecl Hook_ScriptsProcess() {
  if (g_origScriptsProcess)
    g_origScriptsProcess();
  StepCheckpoints();
}

bool __fastcall Hook_Initialise(void *self, uintptr_t edx) {
  const bool ok = g_origInitialise ? g_origInitialise(self, edx) : true;
  if (!g_hooksInstalled) {
    g_hooksInstalled = true;
    InstallDetour(ADDR_SCRIPTS_PROCESS, &Hook_ScriptsProcess,
                  &g_origScriptsProcess);
    WriteLogLine("TestHarness hooks installed");
  }
  return ok;
}

DWORD WINAPI WatchdogThread(LPVOID) {
  // Auto-advance main menu if AutoStart=1 and game is still in frontend
  while (!g_finished) {
    Sleep(500);
    if (!g_enabled || !g_active)
      continue;

    const DWORD elapsed = GetTickCount() - g_startTick;
    if (elapsed > g_timeoutMs) {
      WriteLogLine("RESULT: TIMEOUT after %lu ms", elapsed);
      if (g_exitOnComplete) {
        ExitProcess(2u);
      }
      break;
    }

    const uint32_t gameState =
        *reinterpret_cast<const uint32_t *>(ADDR_GAME_STATE);
    const uint8_t menuActive =
        *reinterpret_cast<const uint8_t *>(ADDR_MENU_ACTIVE);
    if (g_autoStart && menuActive != 0 && gameState != 9) {
      keybd_event(VK_RETURN, 0, 0, 0);
      Sleep(50);
      keybd_event(VK_RETURN, 0, KEYEVENTF_KEYUP, 0);
    }
  }
  return 0;
}

} // namespace

BOOL APIENTRY DllMain(HMODULE hModule, DWORD reason, LPVOID) {
  if (reason == DLL_PROCESS_ATTACH) {
    DisableThreadLibraryCalls(hModule);
    LoadConfig(hModule);
    g_startTick = GetTickCount();
    FILE *f = nullptr;
    if (fopen_s(&f, g_logPath, "w") == 0 && f) {
      std::fprintf(f, "TestHarness started (enabled=%d auto=%d key=0x%X)\n",
                   g_enabled ? 1 : 0, g_autoStart ? 1 : 0, g_toggleKey);
      std::fclose(f);
    }
    if (g_enabled) {
      InstallDetour(ADDR_MUSIC_INITIALISE, &Hook_Initialise,
                    &g_origInitialise);
      CreateThread(nullptr, 0, &WatchdogThread, nullptr, 0, nullptr);
    }
  }
  return TRUE;
}
