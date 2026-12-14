#define WIN32_LEAN_AND_MEAN
#include <cmath>
#include <cstdint>
#include <cstring>
#include <string>
#include <windows.h>

namespace {

// GTA III v1.0 addresses
constexpr uintptr_t ADDR_CALL_SCRIPTS_PROCESS = 0x0048C5DE; // inside CGame::Process()
constexpr uintptr_t ADDR_FN_SCRIPTS_PROCESS = 0x00439040;

constexpr uintptr_t ADDR_SCRIPT_SPACE = 0x0074B248; // CTheScripts::ScriptSpace
constexpr int32_t VAR_IDX_GALINDA_DONE = 4908;      // $GalindaMissionDone
constexpr int32_t VAR_IDX_HORTIC_DONE = 4911;       // $HorticMissionDone
constexpr int32_t VAR_IDX_CULT_DONE = 4931;         // $CultMissionDone
constexpr int32_t VAR_IDX_INTRO_PASSED = 5005;      // $Intro_Passed
constexpr int32_t VAR_IDX_BARRIER_IND = 5012;       // $BarrierIND (0 = Staunton open)
constexpr int32_t VAR_IDX_BARRIER_COM = 5038;       // $BarrierCOM (0 = Shoreside open)

constexpr uintptr_t ADDR_MENU_ACTIVE = 0x008F5AE9; // uint8_t
constexpr uintptr_t ADDR_USER_PAUSE = 0x0095CD7C;  // uint8_t
constexpr uintptr_t ADDR_CODE_PAUSE = 0x0095CDB1;  // uint8_t

constexpr uintptr_t ADDR_FIND_PLAYER_PED = 0x004A1150;
constexpr size_t OFF_ENTITY_POS = 0x34; // float[3] m_matrix.pos

constexpr uintptr_t ADDR_RUBBISH_TEXTURES = 0x006F0738; // RwTexture* gpRubbishTexture[4]
constexpr uintptr_t ADDR_PARTICLE_ADD = 0x0050D140;     // CParticle::AddParticle
constexpr int32_t PARTICLE_TREE_LEAVES = 53;            // TREE_LEAVES in particle.cfg

constexpr uintptr_t ADDR_SPRITE_SET_TEXTURE = 0x0051EA40;
constexpr uintptr_t ADDR_TXD_ADD_SLOT = 0x005274E0;
constexpr uintptr_t ADDR_TXD_FIND_SLOT = 0x005275D0;
constexpr uintptr_t ADDR_TXD_LOAD = 0x005276B0;
constexpr uintptr_t ADDR_TXD_SET_CURRENT = 0x005278C0;
constexpr uintptr_t ADDR_TXD_PUSH_CURRENT = 0x00527900;
constexpr uintptr_t ADDR_TXD_POP_CURRENT = 0x00527910;
constexpr uintptr_t ADDR_TXD_ADD_REF = 0x00527930;

struct CVector {
  float x;
  float y;
  float z;
};

struct RwRaster {
  void *parent;
  uint8_t *cpPixels;
  uint8_t *palette;
  int32_t width;
  int32_t height;
};

struct RwTexture {
  RwRaster *raster;
};

struct CSprite2d {
  RwTexture *m_pTexture = nullptr;
};

using ScriptsProcessFn = void(__cdecl *)();
using FindPlayerPedFn = void *(__cdecl *)();
using ParticleAddFn = void *(__cdecl *)(int32_t type, const CVector &pos,
                                        const CVector &dir, void *entity,
                                        float size, int32_t rotSpeed,
                                        int32_t rot, int32_t curFrame,
                                        int32_t lifeSpan);

using SpriteSetTexFn = void(__thiscall *)(CSprite2d *self, const char *name,
                                          const char *mask);
using TxdFindSlotFn = int32_t(__cdecl *)(const char *name);
using TxdAddSlotFn = int32_t(__cdecl *)(const char *name);
using TxdLoadFn = bool(__cdecl *)(int32_t slot, const char *filename);
using TxdSetCurrentFn = void(__cdecl *)(int32_t slot);
using TxdPushPopFn = void(__cdecl *)();
using TxdAddRefFn = void(__cdecl *)(int32_t slot);

enum SeasonStage {
  STAGE_SUMMER = 0, // Portland locked ($BarrierIND != 0)
  STAGE_AUTUMN = 1, // Staunton unlocked ($BarrierIND == 0 && $BarrierCOM != 0)
  STAGE_WINTER = 2  // Shoreside unlocked ($BarrierCOM == 0)
};

HMODULE g_module = nullptr;
std::string g_txdPath;
ScriptsProcessFn g_origScriptsProcess = nullptr;

int32_t g_seasonsTxdSlot = -1;
bool g_assetsAttempted = false;
bool g_assetsReady = false;

RwTexture *g_leafTex[4] = {nullptr, nullptr, nullptr, nullptr};
RwTexture *g_snowTex = nullptr;

RwTexture *g_origRubbishTex[4] = {nullptr, nullptr, nullptr, nullptr};
bool g_origRubbishSaved = false;

RwTexture *g_particleLeafTex[2] = {nullptr, nullptr};
RwRaster *g_origParticleLeafRaster[2] = {nullptr, nullptr};
bool g_origParticleSaved = false;

SeasonStage g_appliedStage = STAGE_SUMMER;
uint32_t g_rngState = 0x51A7E29Du;
ULONGLONG g_lastTickMs = 0;
float g_spawnAccum = 0.0f;

float Rand01() {
  g_rngState = g_rngState * 1664525u + 1013904223u;
  return static_cast<float>((g_rngState >> 8) & 0xFFFFFFu) / 16777216.0f;
}

float RandRange(float lo, float hi) { return lo + (hi - lo) * Rand01(); }

RwTexture *FindTextureInSlot(int32_t slot, const char *name) {
  if (slot < 0)
    return nullptr;
  auto pushCurrent = reinterpret_cast<TxdPushPopFn>(ADDR_TXD_PUSH_CURRENT);
  auto popCurrent = reinterpret_cast<TxdPushPopFn>(ADDR_TXD_POP_CURRENT);
  auto setCurrent = reinterpret_cast<TxdSetCurrentFn>(ADDR_TXD_SET_CURRENT);
  auto setTex = reinterpret_cast<SpriteSetTexFn>(ADDR_SPRITE_SET_TEXTURE);

  CSprite2d sprite;
  pushCurrent();
  setCurrent(slot);
  setTex(&sprite, name, nullptr);
  popCurrent();
  return sprite.m_pTexture;
}

void EnsureAssetsLoaded() {
  if (g_assetsReady || g_assetsAttempted)
    return;
  g_assetsAttempted = true;

  if (GetFileAttributesA(g_txdPath.c_str()) == INVALID_FILE_ATTRIBUTES)
    return;

  auto findSlot = reinterpret_cast<TxdFindSlotFn>(ADDR_TXD_FIND_SLOT);
  auto addSlot = reinterpret_cast<TxdAddSlotFn>(ADDR_TXD_ADD_SLOT);
  auto loadTxd = reinterpret_cast<TxdLoadFn>(ADDR_TXD_LOAD);
  auto addRef = reinterpret_cast<TxdAddRefFn>(ADDR_TXD_ADD_REF);

  int32_t slot = findSlot("evseasons");
  if (slot == -1) {
    slot = addSlot("evseasons");
  }
  if (slot == -1 || !loadTxd(slot, g_txdPath.c_str()))
    return;

  addRef(slot);
  g_seasonsTxdSlot = slot;

  const char *leafNames[4] = {"leaf_orange", "leaf_gold", "leaf_crimson",
                              "leaf_russet"};
  for (int i = 0; i < 4; ++i) {
    g_leafTex[i] = FindTextureInSlot(slot, leafNames[i]);
    if (!g_leafTex[i])
      return;
  }
  g_snowTex = FindTextureInSlot(slot, "snow_flake");
  if (!g_snowTex)
    return;

  auto **rubbish = reinterpret_cast<RwTexture **>(ADDR_RUBBISH_TEXTURES);
  if (!g_origRubbishSaved) {
    for (int i = 0; i < 4; ++i) {
      g_origRubbishTex[i] = rubbish[i];
    }
    g_origRubbishSaved = (g_origRubbishTex[0] != nullptr);
  }

  const int32_t particleSlot = findSlot("particle");
  if (particleSlot >= 0 && !g_origParticleSaved) {
    g_particleLeafTex[0] = FindTextureInSlot(particleSlot, "gameleaf01_64");
    g_particleLeafTex[1] = FindTextureInSlot(particleSlot, "gameleaf02_64");
    if (g_particleLeafTex[0] && g_particleLeafTex[1]) {
      g_origParticleLeafRaster[0] = g_particleLeafTex[0]->raster;
      g_origParticleLeafRaster[1] = g_particleLeafTex[1]->raster;
      g_origParticleSaved = true;
    }
  }

  g_assetsReady = g_origRubbishSaved;
}

void ApplyStage(SeasonStage stage) {
  if (!g_assetsReady || stage == g_appliedStage)
    return;

  auto **rubbish = reinterpret_cast<RwTexture **>(ADDR_RUBBISH_TEXTURES);

  if (stage == STAGE_SUMMER) {
    for (int i = 0; i < 4; ++i) {
      if (g_origRubbishTex[i])
        rubbish[i] = g_origRubbishTex[i];
    }
    if (g_origParticleSaved) {
      g_particleLeafTex[0]->raster = g_origParticleLeafRaster[0];
      g_particleLeafTex[1]->raster = g_origParticleLeafRaster[1];
    }
  } else if (stage == STAGE_AUTUMN) {
    // Replace both newspapers (0,1) and green leaves (2,3) with autumn leaves
    for (int i = 0; i < 4; ++i) {
      if (g_leafTex[i])
        rubbish[i] = g_leafTex[i];
    }
    if (g_origParticleSaved) {
      g_particleLeafTex[0]->raster = g_leafTex[0]->raster; // orange maple
      g_particleLeafTex[1]->raster = g_leafTex[2]->raster; // crimson oak
    }
  } else if (stage == STAGE_WINTER) {
    // Restore newspapers (0,1) and keep russet/crimson fallen leaves (2,3)
    if (g_origRubbishTex[0])
      rubbish[0] = g_origRubbishTex[0];
    if (g_origRubbishTex[1])
      rubbish[1] = g_origRubbishTex[1];
    if (g_leafTex[3])
      rubbish[2] = g_leafTex[3];
    if (g_leafTex[2])
      rubbish[3] = g_leafTex[2];

    if (g_origParticleSaved && g_snowTex && g_snowTex->raster) {
      g_particleLeafTex[0]->raster = g_snowTex->raster;
      g_particleLeafTex[1]->raster = g_snowTex->raster;
    }
  }

  g_appliedStage = stage;
}

void SpawnSeasonalParticles(SeasonStage stage, int32_t stauntonProgress,
                            float dtSec) {
  if (stage == STAGE_SUMMER || !g_origParticleSaved)
    return;

  auto findPlayer = reinterpret_cast<FindPlayerPedFn>(ADDR_FIND_PLAYER_PED);
  void *player = findPlayer();
  if (!player)
    return;

  const auto *posPtr = reinterpret_cast<const float *>(
      reinterpret_cast<const uint8_t *>(player) + OFF_ENTITY_POS);
  const float px = posPtr[0];
  const float py = posPtr[1];
  const float pz = posPtr[2];

  // Skip underground/subway depths where neither leaves nor snow belong
  if (pz < -2.0f)
    return;

  float ratePerSec = 0.0f;
  if (stage == STAGE_AUTUMN) {
    // Ramp up leaf fall as Staunton story progresses
    if (stauntonProgress <= 0)
      ratePerSec = 2.5f;
    else if (stauntonProgress <= 3)
      ratePerSec = 6.5f;
    else
      ratePerSec = 12.0f;
  } else if (stage == STAGE_WINTER) {
    ratePerSec = 28.0f;
  }

  g_spawnAccum += ratePerSec * dtSec;
  int32_t count = static_cast<int32_t>(g_spawnAccum);
  if (count > 8)
    count = 8;
  g_spawnAccum -= static_cast<float>(count);

  if (count <= 0)
    return;

  auto addParticle = reinterpret_cast<ParticleAddFn>(ADDR_PARTICLE_ADD);
  for (int32_t i = 0; i < count; ++i) {
    const float angle = RandRange(0.0f, 6.2831853f);
    const float radius =
        (stage == STAGE_WINTER) ? RandRange(2.0f, 28.0f) : RandRange(3.5f, 24.0f);
    CVector spawnPos;
    spawnPos.x = px + std::cos(angle) * radius;
    spawnPos.y = py + std::sin(angle) * radius;
    spawnPos.z = pz + ((stage == STAGE_WINTER) ? RandRange(4.0f, 13.0f)
                                               : RandRange(4.5f, 10.5f));

    CVector dir;
    if (stage == STAGE_WINTER) {
      dir.x = RandRange(-0.018f, 0.018f);
      dir.y = RandRange(-0.018f, 0.018f);
      dir.z = RandRange(-0.065f, -0.035f);
      const float size = RandRange(0.08f, 0.16f);
      addParticle(PARTICLE_TREE_LEAVES, spawnPos, dir, nullptr, size, 0, 0, 0,
                  2600);
    } else {
      dir.x = RandRange(-0.035f, 0.035f);
      dir.y = RandRange(-0.035f, 0.035f);
      dir.z = RandRange(-0.055f, -0.025f);
      const float size = RandRange(0.16f, 0.28f);
      const int32_t rotSpeed = static_cast<int32_t>(RandRange(-8.0f, 8.0f));
      const int32_t rot = static_cast<int32_t>(RandRange(0.0f, 360.0f));
      addParticle(PARTICLE_TREE_LEAVES, spawnPos, dir, nullptr, size, rotSpeed,
                  rot, 0, 2800);

      // Extra ground-skimming leaf litter (safe with Particles = unlimited)
      for (int32_t g = 0; g < 2; ++g) {
        const float gAng = RandRange(0.0f, 6.2831853f);
        const float gRad = RandRange(1.5f, 18.0f);
        CVector gPos = {px + std::cos(gAng) * gRad, py + std::sin(gAng) * gRad,
                        pz + RandRange(0.05f, 0.55f)};
        CVector gDir = {RandRange(-0.045f, 0.045f), RandRange(-0.045f, 0.045f),
                        RandRange(-0.012f, -0.002f)};
        const float gSize = RandRange(0.20f, 0.34f);
        const int32_t gRotSpd = static_cast<int32_t>(RandRange(-6.0f, 6.0f));
        const int32_t gRot = static_cast<int32_t>(RandRange(0.0f, 360.0f));
        addParticle(PARTICLE_TREE_LEAVES, gPos, gDir, nullptr, gSize, gRotSpd,
                    gRot, 0, 3400);
      }
    }
  }
}

void __cdecl HookedScriptsProcess() {
  if (g_origScriptsProcess) {
    g_origScriptsProcess();
  }

  const bool paused = (*reinterpret_cast<const uint8_t *>(ADDR_MENU_ACTIVE) != 0) ||
                      (*reinterpret_cast<const uint8_t *>(ADDR_USER_PAUSE) != 0) ||
                      (*reinterpret_cast<const uint8_t *>(ADDR_CODE_PAUSE) != 0);
  if (paused) {
    g_lastTickMs = GetTickCount64();
    return;
  }

  const auto *scriptSpace =
      reinterpret_cast<const int32_t *>(ADDR_SCRIPT_SPACE);
  if (scriptSpace[VAR_IDX_INTRO_PASSED] == 0)
    return;

  EnsureAssetsLoaded();
  if (!g_assetsReady)
    return;

  const int32_t barrierInd = scriptSpace[VAR_IDX_BARRIER_IND];
  const int32_t barrierCom = scriptSpace[VAR_IDX_BARRIER_COM];

  SeasonStage targetStage = STAGE_SUMMER;
  if (barrierCom == 0) {
    targetStage = STAGE_WINTER;
  } else if (barrierInd == 0) {
    targetStage = STAGE_AUTUMN;
  }

  ApplyStage(targetStage);

  const ULONGLONG nowMs = GetTickCount64();
  float dtSec = 0.0f;
  if (g_lastTickMs != 0 && nowMs > g_lastTickMs) {
    dtSec = static_cast<float>(nowMs - g_lastTickMs) / 1000.0f;
    if (dtSec > 0.1f)
      dtSec = 0.1f;
  }
  g_lastTickMs = nowMs;

  if (dtSec > 0.0f) {
    const int32_t stauntonProgress = scriptSpace[VAR_IDX_GALINDA_DONE] +
                                     scriptSpace[VAR_IDX_HORTIC_DONE] +
                                     scriptSpace[VAR_IDX_CULT_DONE];
    SpawnSeasonalParticles(targetStage, stauntonProgress, dtSec);
  }
}

void InstallHook() {
  const auto *callSite =
      reinterpret_cast<const uint8_t *>(ADDR_CALL_SCRIPTS_PROCESS);
  if (callSite[0] != 0xE8)
    return;

  const int32_t rel = *reinterpret_cast<const int32_t *>(callSite + 1);
  g_origScriptsProcess = reinterpret_cast<ScriptsProcessFn>(
      ADDR_CALL_SCRIPTS_PROCESS + 5 + rel);

  DWORD oldProt = 0;
  if (VirtualProtect(reinterpret_cast<void *>(ADDR_CALL_SCRIPTS_PROCESS), 5,
                     PAGE_EXECUTE_READWRITE, &oldProt)) {
    const int32_t newRel =
        static_cast<int32_t>(reinterpret_cast<uintptr_t>(&HookedScriptsProcess) -
                             (ADDR_CALL_SCRIPTS_PROCESS + 5));
    *reinterpret_cast<int32_t *>(ADDR_CALL_SCRIPTS_PROCESS + 1) = newRel;
    VirtualProtect(reinterpret_cast<void *>(ADDR_CALL_SCRIPTS_PROCESS), 5,
                   oldProt, &oldProt);
  }
}

} // namespace

BOOL APIENTRY DllMain(HMODULE hModule, DWORD reason, LPVOID /*reserved*/) {
  if (reason == DLL_PROCESS_ATTACH) {
    DisableThreadLibraryCalls(hModule);
    g_module = hModule;

    char pathBuf[MAX_PATH] = {};
    if (GetModuleFileNameA(hModule, pathBuf, MAX_PATH) > 0) {
      std::string dir(pathBuf);
      const size_t slash = dir.find_last_of("\\/");
      if (slash != std::string::npos) {
        dir = dir.substr(0, slash + 1);
      }
      g_txdPath = dir + "eventide_seasons.txd";
    }

    InstallHook();
  } else if (reason == DLL_PROCESS_DETACH) {
    ApplyStage(STAGE_SUMMER);
  }
  return TRUE;
}
