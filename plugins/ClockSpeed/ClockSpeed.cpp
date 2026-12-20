#define WIN32_LEAN_AND_MEAN
#include <cstdarg>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <windows.h>

namespace {

// GTA III v1.0 addresses (confirmed in docs/memory_addresses.md)
constexpr uintptr_t ADDR_MS_PER_GAME_MINUTE = 0x008F2C64; // uint32_t (vanilla: 1000)
constexpr uintptr_t ADDR_GAME_CLOCK_HOURS = 0x0095CDA6;   // uint8_t
constexpr uintptr_t ADDR_GAME_CLOCK_MINUTES = 0x0095CDA7; // uint8_t
constexpr uintptr_t ADDR_GAME_CLOCK_SECONDS = 0x0095CDA8; // uint8_t
constexpr uintptr_t ADDR_MENU_ACTIVE = 0x008F5AE9;        // uint8_t
constexpr uintptr_t ADDR_GAME_STATE = 0x008F5838;         // int32_t
constexpr uintptr_t ADDR_CLOCK_UPDATE = 0x00473460;       // CClock::Update()
constexpr uintptr_t ADDR_CLOCK_UPDATE_CALL = 0x0048C8EB;  // call 0x473460 in CGame::Process

constexpr uint32_t DEFAULT_MS_PER_GAME_MINUTE = 11025;
uint32_t g_targetMsPerGameMinute = DEFAULT_MS_PER_GAME_MINUTE;
char g_logPath[MAX_PATH] = {};
char g_iniPath[MAX_PATH] = {};
bool g_loggedInitialApply = false;

void WriteLog(const char *fmt, ...) {
  if (g_logPath[0] == '\0') {
    return;
  }
  FILE *f = nullptr;
  if (fopen_s(&f, g_logPath, "a") != 0 || !f) {
    return;
  }
  va_list ap;
  va_start(ap, fmt);
  std::vfprintf(f, fmt, ap);
  va_end(ap);
  std::fputc('\n', f);
  std::fclose(f);
}

void InitPathsAndConfig(HMODULE hModule) {
  char modDir[MAX_PATH] = {};
  if (GetModuleFileNameA(hModule, modDir, sizeof(modDir)) > 0) {
    char *slash = std::strrchr(modDir, '\\');
    if (!slash) {
      slash = std::strrchr(modDir, '/');
    }
    if (slash) {
      slash[1] = '\0';
      std::snprintf(g_logPath, sizeof(g_logPath), "%sClockSpeed.log", modDir);
      std::snprintf(g_iniPath, sizeof(g_iniPath), "%sClockSpeed.ini", modDir);
    }
  }
  if (g_logPath[0] == '\0') {
    std::snprintf(g_logPath, sizeof(g_logPath), "ClockSpeed.log");
  }

  // Truncate log at game boot
  FILE *f = nullptr;
  if (fopen_s(&f, g_logPath, "w") == 0 && f) {
    std::fclose(f);
  }

  const char *resolvedIni = nullptr;
  if (g_iniPath[0] != '\0' &&
      GetFileAttributesA(g_iniPath) != INVALID_FILE_ATTRIBUTES) {
    resolvedIni = g_iniPath;
  } else if (GetFileAttributesA("ClockSpeed.ini") != INVALID_FILE_ATTRIBUTES) {
    resolvedIni = "ClockSpeed.ini";
  }

  if (resolvedIni) {
    const UINT val = GetPrivateProfileIntA(
        "Clock", "MsPerGameMinute", DEFAULT_MS_PER_GAME_MINUTE, resolvedIni);
    g_targetMsPerGameMinute =
        (val >= 100) ? static_cast<uint32_t>(val) : 100u;
    WriteLog("Loaded %s: MsPerGameMinute=%u", resolvedIni,
             g_targetMsPerGameMinute);
  } else {
    g_targetMsPerGameMinute = DEFAULT_MS_PER_GAME_MINUTE;
    WriteLog("ClockSpeed.ini not found; using default MsPerGameMinute=%u",
             g_targetMsPerGameMinute);
  }
}

void __cdecl Hook_ClockUpdate() {
  auto &msPerMin = *reinterpret_cast<uint32_t *>(ADDR_MS_PER_GAME_MINUTE);
  const uint32_t prev = msPerMin;
  if (prev != g_targetMsPerGameMinute) {
    const uint8_t hh = *reinterpret_cast<const uint8_t *>(ADDR_GAME_CLOCK_HOURS);
    const uint8_t mm =
        *reinterpret_cast<const uint8_t *>(ADDR_GAME_CLOCK_MINUTES);
    const uint8_t ss =
        *reinterpret_cast<const uint8_t *>(ADDR_GAME_CLOCK_SECONDS);
    const uint8_t menuActive =
        *reinterpret_cast<const uint8_t *>(ADDR_MENU_ACTIVE);
    const int32_t gameState =
        *reinterpret_cast<const int32_t *>(ADDR_GAME_STATE);

    msPerMin = g_targetMsPerGameMinute;
    if (!g_loggedInitialApply) {
      g_loggedInitialApply = true;
      WriteLog("Initial clock speed applied: %u -> %u (clock=%02u:%02u:%02u, menu=%u, gs=%d)",
               prev, g_targetMsPerGameMinute, hh, mm, ss, menuActive, gameState);
    } else {
      WriteLog("Clock speed drift corrected: %u -> %u (clock=%02u:%02u:%02u, menu=%u, gs=%d)",
               prev, g_targetMsPerGameMinute, hh, mm, ss, menuActive, gameState);
    }
  }

  reinterpret_cast<void(__cdecl *)()>(ADDR_CLOCK_UPDATE)();

  // Re-check after CClock::Update() in case anything inside it changed the rate
  if (msPerMin != g_targetMsPerGameMinute) {
    const uint32_t post = msPerMin;
    msPerMin = g_targetMsPerGameMinute;
    WriteLog("Post-update clock speed drift corrected: %u -> %u", post,
             g_targetMsPerGameMinute);
  }
}

bool InstallClockHook() {
  auto *const site = reinterpret_cast<uint8_t *>(ADDR_CLOCK_UPDATE_CALL);
  if (site[0] != 0xE8) {
    WriteLog("ERROR: Expected E8 call at 0x%08X, found 0x%02X",
             static_cast<unsigned>(ADDR_CLOCK_UPDATE_CALL), site[0]);
    return false;
  }
  const int32_t curRel = *reinterpret_cast<const int32_t *>(site + 1);
  const uintptr_t target =
      ADDR_CLOCK_UPDATE_CALL + 5 + static_cast<uintptr_t>(curRel);
  if (target != ADDR_CLOCK_UPDATE) {
    WriteLog("ERROR: Call at 0x%08X targets 0x%08X, expected 0x%08X",
             static_cast<unsigned>(ADDR_CLOCK_UPDATE_CALL),
             static_cast<unsigned>(target),
             static_cast<unsigned>(ADDR_CLOCK_UPDATE));
    return false;
  }

  DWORD oldProtect = 0;
  if (!VirtualProtect(site, 5, PAGE_EXECUTE_READWRITE, &oldProtect)) {
    WriteLog("ERROR: VirtualProtect failed at 0x%08X",
             static_cast<unsigned>(ADDR_CLOCK_UPDATE_CALL));
    return false;
  }

  const int32_t newRel = static_cast<int32_t>(
      reinterpret_cast<uintptr_t>(&Hook_ClockUpdate) -
      (ADDR_CLOCK_UPDATE_CALL + 5));
  *reinterpret_cast<int32_t *>(site + 1) = newRel;
  VirtualProtect(site, 5, oldProtect, &oldProtect);
  FlushInstructionCache(GetCurrentProcess(), site, 5);
  WriteLog("Hooked CClock::Update call at 0x%08X -> 0x%08X",
           static_cast<unsigned>(ADDR_CLOCK_UPDATE_CALL),
           static_cast<unsigned>(ADDR_CLOCK_UPDATE));
  return true;
}

} // namespace

BOOL APIENTRY DllMain(HMODULE hModule, DWORD reason, LPVOID /*lpReserved*/) {
  if (reason == DLL_PROCESS_ATTACH) {
    DisableThreadLibraryCalls(hModule);
    InitPathsAndConfig(hModule);
    InstallClockHook();
  }
  return TRUE;
}
