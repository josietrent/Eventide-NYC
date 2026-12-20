#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <algorithm>
#include <cmath>
#include <cstdarg>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <vector>
#include <windows.h>

namespace {

// GTA III v1.0 addresses (confirmed in docs/memory_addresses.md)
constexpr uintptr_t ADDR_FN_SCRIPTS_PROCESS = 0x00439040;
constexpr uintptr_t ADDR_MUSIC_INITIALISE = 0x0057CF70;
constexpr uintptr_t ADDR_SCRIPT_SPACE = 0x0074B248;
constexpr uintptr_t ADDR_FIND_PLAYER_PED = 0x004A1150;
constexpr uintptr_t ADDR_OBJECT_POOL_PTR = 0x00880E28;
constexpr uintptr_t ADDR_STREAMING_INFO = 0x006C7090;
constexpr uintptr_t ADDR_MODEL_INFO_PTRS = 0x0083D408;
constexpr uintptr_t ADDR_WORLD_PROCESS_LINE_OF_SIGHT = 0x004AF970;
constexpr size_t OFF_POOL_OBJECTS = 0x00;
constexpr size_t OFF_POOL_BYTEMAP = 0x04;
constexpr size_t OFF_POOL_SIZE = 0x08;
constexpr size_t OBJECT_POOL_STRIDE = 0x19C;
constexpr size_t OFF_ENTITY_RW_OBJECT = 0x4C;
constexpr size_t OFF_ENTITY_MODEL_INDEX = 0x5C;
constexpr int16_t TAG_MODEL_ID = 3260;
constexpr uintptr_t ADDR_MENU_ACTIVE = 0x008F5AE9;
constexpr uintptr_t ADDR_USER_PAUSE = 0x0095CD7C;
constexpr uintptr_t ADDR_CODE_PAUSE = 0x0095CDB1;

// CEntity / CPed offsets (confirmed in FlyableHeli.cpp / WeaponSprint.cpp)
constexpr size_t OFF_ENTITY_UP = 0x14;         // CMatrix.up (forward vector, float[3])
constexpr size_t OFF_ENTITY_POS = 0x34;        // CMatrix.pos (float[3])
constexpr size_t OFF_PED_IN_VEHICLE = 0x314;   // uint8_t

// CLEO graffiti.cs shared globals (5005, 5212..5219 * 4 in ScriptSpace)
constexpr int32_t VAR_INTRO_PASSED = 5005;
constexpr int32_t VAR_TAG_STAGE = 5212;
constexpr int32_t VAR_TAG_REQ_PENDING = 5213;
constexpr int32_t VAR_TAG_HIT_X = 5214;
constexpr int32_t VAR_TAG_HIT_Y = 5215;
constexpr int32_t VAR_TAG_HIT_Z = 5216;
constexpr int32_t VAR_TAG_HIT_HEADING = 5217;
constexpr int32_t VAR_GRAFFITI_UNLOCKED = 5219;

constexpr float MAX_TAG_DIST = 3.5f;
constexpr float MIN_TAG_DIST = 0.15f;
constexpr float WALL_OFFSET = 0.12f;
constexpr float PI_F = 3.14159265358979323846f;

struct CVector {
  float x, y, z;
};

struct CColPoint {
  CVector point;
  float field_C;
  CVector normal;
  float field_1C;
  uint8_t surfaceTypeA;
  uint8_t pieceTypeA;
  uint8_t surfaceTypeB;
  uint8_t pieceTypeB;
  float depth;
  uint8_t pad[8];
};

using ProcessLineOfSightFn = bool(__cdecl *)(
    const CVector *origin, const CVector *target, CColPoint *colPoint,
    void **colEntity, bool buildings, bool vehicles, bool peds, bool objects,
    bool dummies, bool doSeeThroughCheck, bool doIgnoreCameraCheck);

HMODULE g_hModule = nullptr;
bool g_wasJDown = false;
int32_t g_lastLoggedStage = -1;
int32_t g_lastLoggedPending = -1;
wchar_t g_logPath[MAX_PATH]{};

void LogMsg(const char *fmt, ...) {
  if (g_logPath[0] == L'\0') {
    lstrcpynW(g_logPath, L"Graffiti.log", MAX_PATH);
  }
  FILE *f = nullptr;
  if (_wfopen_s(&f, g_logPath, L"a") != 0 || !f) return;
  va_list ap;
  va_start(ap, fmt);
  std::vfprintf(f, fmt, ap);
  va_end(ap);
  std::fputc('\n', f);
  std::fclose(f);
}

using ScriptsProcessFn = void(__cdecl *)();
ScriptsProcessFn g_origScriptsProcess = reinterpret_cast<ScriptsProcessFn>(ADDR_FN_SCRIPTS_PROCESS);

using MusicInitFn = bool(__thiscall *)(void *self);
MusicInitFn g_origMusicInit = nullptr;
bool g_deferredInstalled = false;

using FindPlayerPedFn = uintptr_t(__cdecl *)();

bool RaycastWalls(float ox, float oy, float oz, float dx, float dy,
                  float &outX, float &outY, float &outZ, float &outHeading) {
  const auto processLineOfSight =
      reinterpret_cast<ProcessLineOfSightFn>(ADDR_WORLD_PROCESS_LINE_OF_SIGHT);

  const CVector origin{ox, oy, oz};
  const CVector target{ox + dx * MAX_TAG_DIST, oy + dy * MAX_TAG_DIST, oz};
  CColPoint colPoint{};
  void *hitEntity = nullptr;

  const bool ok = processLineOfSight(&origin, &target, &colPoint, &hitEntity,
                                     true, false, false, true, false, false, false);
  if (!ok) {
    LogMsg("  LOS(%.2f,%.2f,%.2f -> %.2f,%.2f,%.2f) = false",
           origin.x, origin.y, origin.z, target.x, target.y, target.z);
    return false;
  }

  const float hitDist =
      std::hypot(colPoint.point.x - ox, colPoint.point.y - oy);
  if (hitDist < MIN_TAG_DIST || hitDist > MAX_TAG_DIST) {
    LogMsg("  LOS hitDist=%.2f out of range pt=(%.2f,%.2f,%.2f) n=(%.2f,%.2f,%.2f)",
           hitDist, colPoint.point.x, colPoint.point.y, colPoint.point.z,
           colPoint.normal.x, colPoint.normal.y, colPoint.normal.z);
    return false;
  }

  // Reject floors/ceilings/steep roofs; accept vertical or near-vertical walls
  if (std::fabs(colPoint.normal.z) >= 0.35f) {
    LogMsg("  LOS normal.z=%.2f rejected pt=(%.2f,%.2f,%.2f) n=(%.2f,%.2f,%.2f)",
           colPoint.normal.z, colPoint.point.x, colPoint.point.y, colPoint.point.z,
           colPoint.normal.x, colPoint.normal.y, colPoint.normal.z);
    return false;
  }

  float nx = colPoint.normal.x;
  float ny = colPoint.normal.y;
  const float nLen = std::hypot(nx, ny);
  if (nLen < 1e-4f) {
    LogMsg("  LOS nLen=%.4f rejected", nLen);
    return false;
  }
  nx /= nLen;
  ny /= nLen;
  if (nx * dx + ny * dy > 0.0f) {
    nx = -nx;
    ny = -ny;
  }

  outX = colPoint.point.x + nx * WALL_OFFSET;
  outY = colPoint.point.y + ny * WALL_OFFSET;
  outZ = oz;

  float deg = std::atan2(-nx, ny) * (180.0f / PI_F);
  if (deg < 0.0f) deg += 360.0f;
  outHeading = deg;
  return true;
}

void TickGraffiti() {

  auto *scriptI = reinterpret_cast<int32_t *>(ADDR_SCRIPT_SPACE);
  const int32_t curStage = scriptI[VAR_TAG_STAGE];
  const int32_t curPending = scriptI[VAR_TAG_REQ_PENDING];
  if (curStage != g_lastLoggedStage || curPending != g_lastLoggedPending) {
    g_lastLoggedStage = curStage;
    g_lastLoggedPending = curPending;
    LogMsg("ScriptState: pending=%d stage=%d", curPending, curStage);
    if (curStage == 5) {
      const uintptr_t pool = *reinterpret_cast<const uintptr_t *>(ADDR_OBJECT_POOL_PTR);
      if (pool) {
        const uintptr_t base = *reinterpret_cast<const uintptr_t *>(pool + OFF_POOL_OBJECTS);
        const uint8_t *bmap = *reinterpret_cast<const uint8_t *const *>(pool + OFF_POOL_BYTEMAP);
        const int32_t sz = *reinterpret_cast<const int32_t *>(pool + OFF_POOL_SIZE);
        int found = 0;
        for (int32_t i = 0; i < sz; ++i) {
          if ((bmap[i] & 0x80) != 0) continue;
          const uintptr_t obj = base + static_cast<size_t>(i) * OBJECT_POOL_STRIDE;
          const int16_t mi = *reinterpret_cast<const int16_t *>(obj + OFF_ENTITY_MODEL_INDEX);
          if (mi != TAG_MODEL_ID) continue;
          const float *opos = reinterpret_cast<const float *>(obj + OFF_ENTITY_POS);
          const uintptr_t rw = *reinterpret_cast<const uintptr_t *>(obj + OFF_ENTITY_RW_OBJECT);
          const uint32_t f50 = *reinterpret_cast<const uint32_t *>(obj + 0x50);
          const uint32_t f54 = *reinterpret_cast<const uint32_t *>(obj + 0x54);
          LogMsg("  Obj[%d]: mi=%d pos=(%.2f, %.2f, %.2f) rw=0x%08X f50=0x%08X f54=0x%08X",
                 i, mi, opos[0], opos[1], opos[2], static_cast<unsigned>(rw), f50, f54);
          ++found;
        }
        LogMsg("  Total tag objects in CObjectPool: %d", found);
        const uintptr_t miPtr = reinterpret_cast<const uintptr_t *>(ADDR_MODEL_INFO_PTRS)[TAG_MODEL_ID];
        const uintptr_t a30 = miPtr ? *reinterpret_cast<const uintptr_t *>(miPtr + 0x30) : 0;
        const uintptr_t a34 = miPtr ? *reinterpret_cast<const uintptr_t *>(miPtr + 0x34) : 0;
        const uintptr_t a38 = miPtr ? *reinterpret_cast<const uintptr_t *>(miPtr + 0x38) : 0;
        const uintptr_t a3C = miPtr ? *reinterpret_cast<const uintptr_t *>(miPtr + 0x3C) : 0;
        const uintptr_t a40 = miPtr ? *reinterpret_cast<const uintptr_t *>(miPtr + 0x40) : 0;
        LogMsg("  Model 3260: mi=0x%08X +30=0x%08X +34=0x%08X +38=0x%08X +3C=0x%08X +40=0x%08X",
               static_cast<unsigned>(miPtr), static_cast<unsigned>(a30),
               static_cast<unsigned>(a34), static_cast<unsigned>(a38),
               static_cast<unsigned>(a3C), static_cast<unsigned>(a40));
        const uintptr_t mi1271 = reinterpret_cast<const uintptr_t *>(ADDR_MODEL_INFO_PTRS)[1271];
        const uintptr_t b30 = mi1271 ? *reinterpret_cast<const uintptr_t *>(mi1271 + 0x30) : 0;
        const uintptr_t b34 = mi1271 ? *reinterpret_cast<const uintptr_t *>(mi1271 + 0x34) : 0;
        const uintptr_t b38 = mi1271 ? *reinterpret_cast<const uintptr_t *>(mi1271 + 0x38) : 0;
        const uintptr_t b3C = mi1271 ? *reinterpret_cast<const uintptr_t *>(mi1271 + 0x3C) : 0;
        const uintptr_t b40 = mi1271 ? *reinterpret_cast<const uintptr_t *>(mi1271 + 0x40) : 0;
        LogMsg("  Model 1271: mi=0x%08X +30=0x%08X +34=0x%08X +38=0x%08X +3C=0x%08X +40=0x%08X",
               static_cast<unsigned>(mi1271), static_cast<unsigned>(b30),
               static_cast<unsigned>(b34), static_cast<unsigned>(b38),
               static_cast<unsigned>(b3C), static_cast<unsigned>(b40));
      }
    }
  }

  const uint8_t menuActive = *reinterpret_cast<const uint8_t *>(ADDR_MENU_ACTIVE);
  const uint8_t userPause = *reinterpret_cast<const uint8_t *>(ADDR_USER_PAUSE);
  const uint8_t codePause = *reinterpret_cast<const uint8_t *>(ADDR_CODE_PAUSE);
  if (menuActive != 0 || userPause != 0 || codePause != 0 ||
      (scriptI[VAR_GRAFFITI_UNLOCKED] == 0 && scriptI[VAR_INTRO_PASSED] == 0)) {
    g_wasJDown = false;
    return;
  }

  const bool jDown = (GetAsyncKeyState('G') & 0x8000) != 0;
  if (!jDown) {
    g_wasJDown = false;
    return;
  }
  if (g_wasJDown) return;
  g_wasJDown = true;

  auto findPlayerPed = reinterpret_cast<FindPlayerPedFn>(ADDR_FIND_PLAYER_PED);
  const uintptr_t ped = findPlayerPed();
  if (ped == 0) return;

  const uint8_t inVeh = *reinterpret_cast<const uint8_t *>(ped + OFF_PED_IN_VEHICLE);
  if (inVeh != 0) return;

  const float *up = reinterpret_cast<const float *>(ped + OFF_ENTITY_UP);
  const float *pos = reinterpret_cast<const float *>(ped + OFF_ENTITY_POS);
  const float lenXY = std::hypot(up[0], up[1]);
  if (lenXY < 1e-4f) return;

  const float dx = up[0] / lenXY;
  const float dy = up[1] / lenXY;

  float hitX = 0.0f, hitY = 0.0f, hitZ = 0.0f, heading = 0.0f;
  bool hit = RaycastWalls(pos[0], pos[1], pos[2] + 0.35f, dx, dy, hitX, hitY, hitZ, heading);
  if (!hit) {
    hit = RaycastWalls(pos[0], pos[1], pos[2] + 0.05f, dx, dy, hitX, hitY, hitZ, heading);
  }
  if (!hit) {
    LogMsg("G pressed at (%.2f, %.2f, %.2f) dir=(%.2f, %.2f) -> NO WALL HIT",
           pos[0], pos[1], pos[2], dx, dy);
    return;
  }

  LogMsg("G pressed at (%.2f, %.2f, %.2f) dir=(%.2f, %.2f) -> HIT (%.2f, %.2f, %.2f) hdg=%.1f",
         pos[0], pos[1], pos[2], dx, dy, hitX, hitY, hitZ, heading);

  auto *scriptF = reinterpret_cast<float *>(ADDR_SCRIPT_SPACE);
  scriptF[VAR_TAG_HIT_X] = hitX;
  scriptF[VAR_TAG_HIT_Y] = hitY;
  scriptF[VAR_TAG_HIT_Z] = hitZ;
  scriptF[VAR_TAG_HIT_HEADING] = heading;
  scriptI[VAR_TAG_REQ_PENDING] = 1;
}

template <typename FnPtr>
bool InstallJmpOrTrampoline(uintptr_t addr, void *hookFn, FnPtr *outOrig, size_t prologueLen) {
  uint8_t *src = reinterpret_cast<uint8_t *>(addr);
  if (src[0] == 0xE9) {
    const int32_t existingRel = *reinterpret_cast<const int32_t *>(src + 1);
    *outOrig = reinterpret_cast<FnPtr>(addr + 5 + existingRel);
    DWORD oldProt = 0;
    if (!VirtualProtect(src, 5, PAGE_EXECUTE_READWRITE, &oldProt)) return false;
    *reinterpret_cast<int32_t *>(src + 1) =
        static_cast<int32_t>(reinterpret_cast<uintptr_t>(hookFn) - (addr + 5));
    VirtualProtect(src, 5, oldProt, &oldProt);
    FlushInstructionCache(GetCurrentProcess(), src, 5);
    return true;
  }

  uint8_t *tramp = static_cast<uint8_t *>(
      VirtualAlloc(nullptr, 32, MEM_COMMIT | MEM_RESERVE, PAGE_EXECUTE_READWRITE));
  if (!tramp) return false;
  std::memcpy(tramp, src, prologueLen);
  tramp[prologueLen] = 0xE9;
  *reinterpret_cast<int32_t *>(tramp + prologueLen + 1) =
      static_cast<int32_t>((addr + prologueLen) - (reinterpret_cast<uintptr_t>(tramp) + prologueLen + 5));
  FlushInstructionCache(GetCurrentProcess(), tramp, prologueLen + 5);
  *outOrig = reinterpret_cast<FnPtr>(tramp);

  DWORD oldProt = 0;
  if (!VirtualProtect(src, 5, PAGE_EXECUTE_READWRITE, &oldProt)) return false;
  src[0] = 0xE9;
  *reinterpret_cast<int32_t *>(src + 1) =
      static_cast<int32_t>(reinterpret_cast<uintptr_t>(hookFn) - (addr + 5));
  VirtualProtect(src, 5, oldProt, &oldProt);
  FlushInstructionCache(GetCurrentProcess(), src, 5);
  return true;
}

void __cdecl Hook_ScriptsProcess() {
  g_origScriptsProcess();
  TickGraffiti();
}

bool __fastcall Hook_MusicInit(void *self, uintptr_t) {
  const bool ok = g_origMusicInit ? g_origMusicInit(self) : true;
  if (!g_deferredInstalled) {
    g_deferredInstalled = true;
    const bool okScr = InstallJmpOrTrampoline(
        ADDR_FN_SCRIPTS_PROCESS, reinterpret_cast<void *>(&Hook_ScriptsProcess),
        &g_origScriptsProcess, 6);
    LogMsg("Deferred ScriptsProcess hook (0x%08X) -> %s",
           static_cast<unsigned>(ADDR_FN_SCRIPTS_PROCESS), okScr ? "OK" : "FAILED");
  }
  return ok;
}

void InstallHook() {
  const bool okBoot = InstallJmpOrTrampoline(
      ADDR_MUSIC_INITIALISE, reinterpret_cast<void *>(&Hook_MusicInit),
      &g_origMusicInit, 6);
  LogMsg("Boot hook (cMusicManager::Initialise 0x%08X) -> %s",
         static_cast<unsigned>(ADDR_MUSIC_INITIALISE), okBoot ? "OK" : "FAILED");
}

} // namespace

BOOL APIENTRY DllMain(HMODULE hModule, DWORD reason, LPVOID) {
  if (reason == DLL_PROCESS_ATTACH) {
    g_hModule = hModule;
    DisableThreadLibraryCalls(hModule);
    if (GetModuleFileNameW(nullptr, g_logPath, MAX_PATH) > 0) {
      wchar_t *slash = wcsrchr(g_logPath, L'\\');
      if (slash) {
        slash[1] = L'\0';
        wcsncat_s(g_logPath, MAX_PATH, L"Graffiti.log", _TRUNCATE);
      } else {
        lstrcpynW(g_logPath, L"Graffiti.log", MAX_PATH);
      }
    } else {
      lstrcpynW(g_logPath, L"Graffiti.log", MAX_PATH);
    }
    DeleteFileW(g_logPath);
    InstallHook();
  }
  return TRUE;
}
