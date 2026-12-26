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
constexpr uintptr_t ADDR_CENTITY_UPDATE_RWFRAME = 0x00474330;
constexpr uintptr_t ADDR_PARTICLE_ADD = 0x0050D140;
constexpr uintptr_t ADDR_SHADOWS_ADD_PERM = 0x00512FD0;
constexpr uintptr_t ADDR_CALL_PED_BLOOD_POOL = 0x004F4347; // call CShadows::AddPermanentShadow in CPed
constexpr uintptr_t ADDR_PED_POOL_PTR = 0x008F2C60;
constexpr uintptr_t ADDR_TIME_STEP = 0x008E2CB4;
constexpr uintptr_t ADDR_VTABLE_PLAYER_RENDER = 0x005FA530;
constexpr size_t OFF_POOL_OBJECTS = 0x00;
constexpr size_t OFF_POOL_BYTEMAP = 0x04;
constexpr size_t OFF_POOL_SIZE = 0x08;
constexpr size_t OBJECT_POOL_STRIDE = 0x19C;
constexpr size_t PED_POOL_STRIDE = 0x5F0;
constexpr size_t OFF_ENTITY_RW_OBJECT = 0x4C;
constexpr size_t OFF_ENTITY_MODEL_INDEX = 0x5C;
constexpr int16_t TAG_MODEL_ID = 3260;
constexpr int16_t TAG_MODEL_ZOEY = 3260;
constexpr int16_t TAG_MODEL_TONI = 3261;
constexpr int16_t TAG_MODEL_MARIE = 3262;
constexpr int16_t SPRAYCAN_MODEL_ID = 3274;
constexpr int16_t SKELETON_PED_MODEL_ID = 8; // taxi_d

constexpr int32_t TAG_COOLDOWN_MS = 250;
constexpr int32_t COMBO_WINDOW_MS = 5000;

// Mission marker & 3 target spots (Saint Mark's courtyard, St. Mark's Bistro upper deck, St. Mark's range)
constexpr float GRAFFITI_START_X = 1080.62f;
constexpr float GRAFFITI_START_Y = -395.80f;
constexpr float GRAFFITI_START_Z = 13.84f;
constexpr float SPRAY_PICKUP_X = 1436.01f;
constexpr float SPRAY_PICKUP_Y = -162.50f;
constexpr float SPRAY_PICKUP_Z = 55.20f;
constexpr float SPOT1_X = 1169.05f;
constexpr float SPOT1_Y = -271.84f;
constexpr float SPOT1_Z = 23.50f;
constexpr float SPOT2_X = 1320.00f;
constexpr float SPOT2_Y = -458.90f;
constexpr float SPOT2_Z = 53.50f;
constexpr float SPOT3_X = 1080.62f;
constexpr float SPOT3_Y = -395.80f;
constexpr float SPOT3_Z = 13.84f;

// Cop-witness graffiti fine & wanted escalation
constexpr uintptr_t ADDR_WANTED_SET_NO_DROP = 0x004ADAC0;
constexpr size_t OFF_PED_VEHICLE = 0x310;
constexpr size_t OFF_PED_TYPE = 0x32C;
constexpr size_t OFF_PLAYER_WANTED = 0x53C;
constexpr size_t OFF_WANTED_LEVEL = 0x18;
constexpr uint32_t PEDTYPE_COP = 6;
constexpr float COP_WITNESS_RADIUS = 58.0f;
constexpr float COP_WITNESS_Z_TOL = 12.0f;
constexpr int32_t TLAW_EVT_GRAFFITI_COP = 11;
constexpr int32_t GRAFFITI_FINE = 1000;

// Radar blip drawing (St. Mark's start marker)
constexpr uintptr_t ADDR_HOOK_DRAW_NORTH_CALL = 0x004A4460;
constexpr uintptr_t ADDR_DRAW_RADAR_SPRITE = 0x004A5EF0;
constexpr uintptr_t ADDR_TRANSFORM_REAL_TO_RADAR = 0x004A50D0;
constexpr uintptr_t ADDR_LIMIT_RADAR_POINT = 0x004A4F30;
constexpr uintptr_t ADDR_CALCULATE_BLIP_ALPHA = 0x004A4F90;
constexpr uintptr_t ADDR_TRANSFORM_RADAR_TO_SCREEN = 0x004A5040;
constexpr uintptr_t ADDR_RADAR_RANGE = 0x008E281C;
constexpr uintptr_t ADDR_SPRITE_SET_TEXTURE = 0x0051EA40;
constexpr uintptr_t ADDR_SPRITE_SET_ADDRESSING = 0x0051EAA0;
constexpr uintptr_t ADDR_SPRITE_DRAW = 0x0051ED50;
constexpr uintptr_t ADDR_TXD_ADD_SLOT = 0x005274E0;
constexpr uintptr_t ADDR_TXD_FIND_SLOT = 0x005275D0;
constexpr uintptr_t ADDR_TXD_LOAD = 0x005276B0;
constexpr uintptr_t ADDR_TXD_SET_CURRENT = 0x005278C0;
constexpr uintptr_t ADDR_TXD_PUSH_CURRENT = 0x00527900;
constexpr uintptr_t ADDR_TXD_POP_CURRENT = 0x00527910;
constexpr uintptr_t ADDR_TXD_ADD_REF = 0x00527930;
constexpr uintptr_t ADDR_RS_MAX_WIDTH = 0x008F436C;
constexpr uintptr_t ADDR_RS_MAX_HEIGHT = 0x008F4370;
constexpr float MAX_RADAR_DIST = 1.0f;
constexpr float MAX_WORLD_DIST = 30.0f;
constexpr int32_t PARTICLE_BLOOD = 4;
constexpr int32_t PARTICLE_BLOOD_SMALL = 5;
constexpr int32_t PARTICLE_BLOOD_SPURT = 6;
constexpr int32_t PARTICLE_GARAGEPAINT_SPRAY = 18;
constexpr int32_t PARTICLE_STEAM = 22;
constexpr int32_t PARTICLE_PAINT_SMOKE = 52;
constexpr uintptr_t ADDR_MENU_ACTIVE = 0x008F5AE9;
constexpr uintptr_t ADDR_USER_PAUSE = 0x0095CD7C;
constexpr uintptr_t ADDR_CODE_PAUSE = 0x0095CDB1;
constexpr uintptr_t ADDR_PAD_GET_PAD = 0x00492F60;
constexpr uintptr_t ADDR_PLAYER_WB_STATE = 0x009413C8;

// CEntity / CPed / CPad offsets (confirmed in FlyableHeli.cpp / WeaponSprint.cpp / Radio.cpp)
constexpr size_t OFF_ENTITY_RIGHT = 0x04;      // CMatrix.right (float[3])
constexpr size_t OFF_ENTITY_UP = 0x14;         // CMatrix.up (forward vector, float[3])
constexpr size_t OFF_ENTITY_AT = 0x24;         // CMatrix.at (float[3])
constexpr size_t OFF_ENTITY_POS = 0x34;        // CMatrix.pos (float[3])
constexpr size_t OFF_PED_FLAGS_154 = 0x154;    // bit 0 = bIsStanding
constexpr size_t OFF_PED_FLAGS_155 = 0x155;    // 0x08 Air, 0x10 Landing, 0x40 Water
constexpr size_t OFF_PED_STATE = 0x224;        // uint32_t (0=NONE, 1=IDLE)
constexpr size_t OFF_PED_MOVE_STATE = 0x22C;   // uint32_t (1=PEDMOVE_STILL)
constexpr size_t OFF_PED_HEALTH = 0x2C0;       // float
constexpr size_t OFF_PED_IN_VEHICLE = 0x314;   // uint8_t
constexpr size_t OFF_PLAYER_MOVE_SPEED = 0x544; // float
constexpr size_t OFF_PAD_DISABLE_CONTROLS = 0xDF; // uint8_t

using PadGetFn = void *(__cdecl *)(int32_t pad);

// CLEO graffiti.cs shared globals (4800..4830 * 4 in saved ScriptSpace)
constexpr int32_t VAR_ONMISSION = 5002;
constexpr int32_t VAR_INTRO_PASSED = 5005;
constexpr int32_t VAR_BARRIER_IND = 5012;
constexpr int32_t VAR_BARRIER_COM = 5038;
constexpr int32_t VAR_TRAFFIC_LAW_ACTIVE = 5153;
constexpr int32_t VAR_TRAFFIC_LAW_EVENT = 5154;
constexpr int32_t VAR_TRAFFIC_LAW_FINE = 5155;
constexpr int32_t VAR_TRAFFIC_LAW_VALUE = 5156;
constexpr int32_t VAR_TAG_STAGE = 4802;
constexpr int32_t VAR_TAG_REQ_PENDING = 4803;
constexpr int32_t VAR_TAG_HIT_X = 4804;
constexpr int32_t VAR_TAG_HIT_Y = 4805;
constexpr int32_t VAR_TAG_HIT_Z = 4806;
constexpr int32_t VAR_TAG_HIT_HEADING = 4807;
constexpr int32_t VAR_GRAFFITI_STATE = 4808;
constexpr int32_t VAR_GRAFFITI_UNLOCKED = 4809;
constexpr int32_t VAR_SPRAY_ANIM_STATE = 4811; // 0=idle, 1=start, 2=active, 3=done
constexpr int32_t VAR_SPRAYCAN_MODEL = 4812;
constexpr int32_t VAR_ACTIVE_TAG_MODEL = 4813;
constexpr int32_t VAR_START_X = 4814;
constexpr int32_t VAR_START_Y = 4815;
constexpr int32_t VAR_START_Z = 4816;
constexpr int32_t VAR_PICKUP_X = 4817;
constexpr int32_t VAR_PICKUP_Y = 4818;
constexpr int32_t VAR_PICKUP_Z = 4819;
constexpr int32_t VAR_SPOT1_X = 4820;
constexpr int32_t VAR_SPOT1_Y = 4821;
constexpr int32_t VAR_SPOT1_Z = 4822;
constexpr int32_t VAR_SPOT2_X = 4823;
constexpr int32_t VAR_SPOT2_Y = 4824;
constexpr int32_t VAR_SPOT2_Z = 4825;
constexpr int32_t VAR_SPOT3_X = 4826;
constexpr int32_t VAR_SPOT3_Y = 4827;
constexpr int32_t VAR_SPOT3_Z = 4828;
constexpr int32_t VAR_TAG_COOLDOWN_MS = 4829;
constexpr int32_t VAR_COMBO_WINDOW_MS = 4830;

constexpr float SPRAY_TOTAL_SEC = 2.55f;
constexpr float SPRAY_DRAW_END_SEC = 0.45f;
constexpr float SPRAY_AIM_END_SEC = 0.85f;
constexpr float SPRAY_TAG_POP_SEC = 1.95f;
constexpr float SPRAY_SPRAY_END_SEC = 2.05f;
constexpr float SPRAY_CAN_SHOW_SEC = 0.22f;
constexpr float SPRAY_CAN_HIDE_SEC = 2.30f;

constexpr float MAX_TAG_DIST = 3.5f;
constexpr float MIN_TAG_DIST = 0.15f;
constexpr float WALL_OFFSET = 0.12f;
constexpr float PI_F = 3.14159265358979323846f;

struct CVector {
  float x, y, z;
};

struct CVector2D {
  float x, y;
};

struct CRect {
  float left, bottom, right, top;
};

struct CRGBA {
  uint8_t r, g, b, a;
};

struct CSprite2d {
  void *m_pTexture = nullptr;
};

using WantedSetLevelNoDropFn = void(__thiscall *)(void *self, int32_t level);
using DrawRadarSpriteFn = void(__cdecl *)(uint32_t spriteId, float x, float y, uint32_t alpha);
using TransformVecFn = void(__cdecl *)(CVector2D *out, const CVector2D *in);
using LimitRadarPointFn = float(__cdecl *)(CVector2D *point);
using CalculateBlipAlphaFn = uint8_t(__cdecl *)(float dist);
using SpriteSetTextureFn = void(__thiscall *)(CSprite2d *self, const char *name);
using SpriteSetAddressingFn = void(__thiscall *)(CSprite2d *self, int32_t addressing);
using SpriteDrawFn = void(__thiscall *)(CSprite2d *self, const CRect *rect, const CRGBA *color);
using TxdAddSlotFn = int32_t(__cdecl *)(const char *name);
using TxdFindSlotFn = int32_t(__cdecl *)(const char *name);
using TxdLoadFn = bool(__cdecl *)(int32_t slot, const char *path);
using TxdSetCurrentFn = void(__cdecl *)(int32_t slot);
using TxdPushCurrentFn = void(__cdecl *)();
using TxdPopCurrentFn = void(__cdecl *)();
using TxdAddRefFn = void(__cdecl *)(int32_t slot);

char g_graffitiTxdPath[MAX_PATH] = {};
CSprite2d g_graffitiSprite{};
bool g_graffitiLoadAttempted = false;
DrawRadarSpriteFn g_origDrawNorthCall = reinterpret_cast<DrawRadarSpriteFn>(ADDR_DRAW_RADAR_SPRITE);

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

using ParticleAddFn = void(__cdecl *)(int32_t type, const CVector &pos,
                                      const CVector &dir, void *entity,
                                      float size, int32_t rotSpeed, int32_t p7,
                                      int32_t p8, int32_t lifeMs);
using UpdateRwFrameFn = void(__thiscall *)(void *self);
using PedRenderFn = void(__thiscall *)(void *self);

ParticleAddFn g_origAddParticle = reinterpret_cast<ParticleAddFn>(ADDR_PARTICLE_ADD);

struct RwMatrix {
  CVector right;
  uint32_t flags;
  CVector up;
  uint32_t pad1;
  CVector at;
  uint32_t pad2;
  CVector pos;
  uint32_t pad3;
};

HMODULE g_hModule = nullptr;
bool g_wasJDown = false;
int32_t g_lastLoggedStage = -1;
int32_t g_lastLoggedPending = -1;
wchar_t g_logPath[MAX_PATH]{};

bool g_sprayActive = false;
bool g_sprayTagPopped = false;
float g_sprayTime = 0.0f;
float g_fumeAccum = 0.0f;
uint32_t g_rngState = 0x47524146u;
CVector g_sprayHitPos{0.0f, 0.0f, 0.0f};
PedRenderFn g_origPlayerRender = nullptr;

float NextRand01() {
  g_rngState = g_rngState * 1664525u + 1013904223u;
  return static_cast<float>((g_rngState >> 8) & 0x00FFFFFFu) / 16777216.0f;
}

float RandRange(float lo, float hi) {
  return lo + (hi - lo) * NextRand01();
}

float SmoothStep(float t) {
  if (t <= 0.0f) return 0.0f;
  if (t >= 1.0f) return 1.0f;
  return t * t * (3.0f - 2.0f * t);
}

float Lerp(float a, float b, float t) {
  return a + (b - a) * t;
}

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

void RotateMatrixLocal(RwMatrix *mat, float rx, float ry, float rz) {
  if (!mat) return;
  const float cx = std::cos(rx), sx = std::sin(rx);
  const float cy = std::cos(ry), sy = std::sin(ry);
  const float cz = std::cos(rz), sz = std::sin(rz);

  // R = Rz * Ry * Rx
  const float r00 = cz * cy;
  const float r01 = cz * sy * sx - sz * cx;
  const float r02 = cz * sy * cx + sz * sx;
  const float r10 = sz * cy;
  const float r11 = sz * sy * sx + cz * cx;
  const float r12 = sz * sy * cx - cz * sx;
  const float r20 = -sy;
  const float r21 = cy * sx;
  const float r22 = cy * cx;

  const CVector r = mat->right;
  const CVector u = mat->up;
  const CVector a = mat->at;

  mat->right = {r.x * r00 + u.x * r10 + a.x * r20,
                r.y * r00 + u.y * r10 + a.y * r20,
                r.z * r00 + u.z * r10 + a.z * r20};
  mat->up = {r.x * r01 + u.x * r11 + a.x * r21,
             r.y * r01 + u.y * r11 + a.y * r21,
             r.z * r01 + u.z * r11 + a.z * r21};
  mat->at = {r.x * r02 + u.x * r12 + a.x * r22,
             r.y * r02 + u.y * r12 + a.y * r22,
             r.z * r02 + u.z * r12 + a.z * r22};
}

void *FindSprayCanObject() {
  const uintptr_t pool = *reinterpret_cast<const uintptr_t *>(ADDR_OBJECT_POOL_PTR);
  if (!pool) return nullptr;
  const uintptr_t base = *reinterpret_cast<const uintptr_t *>(pool + OFF_POOL_OBJECTS);
  const uint8_t *bmap = *reinterpret_cast<const uint8_t *const *>(pool + OFF_POOL_BYTEMAP);
  const int32_t sz = *reinterpret_cast<const int32_t *>(pool + OFF_POOL_SIZE);
  for (int32_t i = 0; i < sz; ++i) {
    if ((bmap[i] & 0x80) != 0) continue;
    const uintptr_t obj = base + static_cast<size_t>(i) * OBJECT_POOL_STRIDE;
    const int16_t mi = *reinterpret_cast<const int16_t *>(obj + OFF_ENTITY_MODEL_INDEX);
    if (mi == SPRAYCAN_MODEL_ID) {
      return reinterpret_cast<void *>(obj);
    }
  }
  return nullptr;
}

struct SprayPose {
  float rUpperY, rUpperZ;
  float rLowerY, rLowerZ;
  float rHandY, rHandZ;
  float lUpperZ, lLowerZ;
  float torsoZ, headZ;
};

SprayPose ComputeSprayPose(float t) {
  SprayPose p{};
  if (t < 0.22f) {
    // Reach right hand down to hip/side pocket
    const float k = SmoothStep(t / 0.22f);
    p.rUpperY = Lerp(0.0f, -0.12f, k);
    p.rUpperZ = Lerp(0.0f, 0.22f, k);
    p.rLowerZ = Lerp(0.0f, -0.30f, k);
    p.torsoZ = Lerp(0.0f, -0.04f, k);
  } else if (t < SPRAY_DRAW_END_SEC) {
    // Draw can up in front of torso
    const float k = SmoothStep((t - 0.22f) / (SPRAY_DRAW_END_SEC - 0.22f));
    p.rUpperY = Lerp(-0.12f, -0.16f, k);
    p.rUpperZ = Lerp(0.22f, -0.85f, k);
    p.rLowerZ = Lerp(-0.30f, -0.55f, k);
    p.torsoZ = Lerp(-0.04f, -0.10f, k);
    p.lUpperZ = Lerp(0.0f, 0.16f, k);
    p.lLowerZ = Lerp(0.0f, -0.22f, k);
  } else if (t < SPRAY_AIM_END_SEC) {
    // Raise arm forward/up and aim spray can at the wall
    const float k = SmoothStep((t - SPRAY_DRAW_END_SEC) / (SPRAY_AIM_END_SEC - SPRAY_DRAW_END_SEC));
    p.rUpperY = Lerp(-0.16f, -0.18f, k);
    p.rUpperZ = Lerp(-0.85f, -1.55f, k);
    p.rLowerZ = Lerp(-0.55f, -0.45f, k);
    p.rHandZ = Lerp(0.0f, -0.15f, k);
    p.torsoZ = Lerp(-0.10f, -0.16f, k);
    p.headZ = Lerp(0.0f, -0.08f, k);
    p.lUpperZ = Lerp(0.16f, 0.22f, k);
    p.lLowerZ = Lerp(-0.22f, -0.30f, k);
  } else if (t < SPRAY_SPRAY_END_SEC) {
    // Sweep raised arm side-to-side & up-and-down in front of torso while spraying
    const float st = (t - SPRAY_AIM_END_SEC) / (SPRAY_SPRAY_END_SEC - SPRAY_AIM_END_SEC);
    const float sweepH = std::sin(st * PI_F * 4.0f);
    const float sweepV = std::sin(st * PI_F * 2.0f);
    p.rUpperY = -0.18f + sweepH * 0.22f;
    p.rUpperZ = -1.55f + sweepV * 0.16f;
    p.rLowerY = sweepH * 0.18f;
    p.rLowerZ = -0.45f + sweepV * 0.14f;
    p.rHandY = sweepH * 0.10f;
    p.rHandZ = -0.15f + sweepV * 0.08f;
    p.torsoZ = -0.16f;
    p.headZ = -0.08f + sweepV * 0.04f;
    p.lUpperZ = 0.22f;
    p.lLowerZ = -0.30f;
  } else if (t < SPRAY_CAN_HIDE_SEC) {
    // Lower can back to hip/side pocket
    const float k = SmoothStep((t - SPRAY_SPRAY_END_SEC) / (SPRAY_CAN_HIDE_SEC - SPRAY_SPRAY_END_SEC));
    p.rUpperY = Lerp(-0.18f, -0.10f, k);
    p.rUpperZ = Lerp(-1.55f, 0.20f, k);
    p.rLowerZ = Lerp(-0.45f, -0.25f, k);
    p.rHandZ = Lerp(-0.15f, 0.0f, k);
    p.torsoZ = Lerp(-0.16f, -0.04f, k);
    p.headZ = Lerp(-0.08f, 0.0f, k);
    p.lUpperZ = Lerp(0.22f, 0.10f, k);
    p.lLowerZ = Lerp(-0.30f, -0.15f, k);
  } else {
    // Return arm smoothly to idle
    const float k = SmoothStep((t - SPRAY_CAN_HIDE_SEC) / (SPRAY_TOTAL_SEC - SPRAY_CAN_HIDE_SEC));
    p.rUpperY = Lerp(-0.10f, 0.0f, k);
    p.rUpperZ = Lerp(0.20f, 0.0f, k);
    p.rLowerZ = Lerp(-0.25f, 0.0f, k);
    p.torsoZ = Lerp(-0.04f, 0.0f, k);
    p.lUpperZ = Lerp(0.10f, 0.0f, k);
    p.lLowerZ = Lerp(-0.15f, 0.0f, k);
  }
  return p;
}

void ApplySprayPoseAndProp(void *ped) {
  if (!ped || !g_sprayActive) return;
  auto *pedBytes = reinterpret_cast<uint8_t *>(ped);
  void *clump = *reinterpret_cast<void **>(pedBytes + OFF_ENTITY_RW_OBJECT);
  if (!clump) return;
  void *root = *reinterpret_cast<void **>(reinterpret_cast<uint8_t *>(clump) + 0x04);
  if (!root) return;

  const SprayPose pose = ComputeSprayPose(g_sprayTime);
  void *rHandFrame = nullptr;

  void *stack[64];
  int sp = 0;
  if (reinterpret_cast<uintptr_t>(root) >= 0x10000) stack[sp++] = root;
  while (sp > 0) {
    void *f = stack[--sp];
    if (reinterpret_cast<uintptr_t>(f) < 0x10000) continue;
    const char *name = reinterpret_cast<const char *>(f) + 0xAC;
    auto *mod = reinterpret_cast<RwMatrix *>(reinterpret_cast<uint8_t *>(f) + 0x10);

    if (_stricmp(name, "Storso") == 0) {
      RotateMatrixLocal(mod, 0.0f, 0.0f, pose.torsoZ);
    } else if (_stricmp(name, "Shead") == 0) {
      RotateMatrixLocal(mod, 0.0f, 0.0f, pose.headZ);
    } else if (_stricmp(name, "Supperarmr") == 0) {
      RotateMatrixLocal(mod, 0.0f, pose.rUpperY, pose.rUpperZ);
    } else if (_stricmp(name, "Slowerarmr") == 0) {
      RotateMatrixLocal(mod, 0.0f, pose.rLowerY, pose.rLowerZ);
    } else if (_stricmp(name, "SRhand") == 0) {
      RotateMatrixLocal(mod, 0.0f, pose.rHandY, pose.rHandZ);
      rHandFrame = f;
    } else if (_stricmp(name, "Supperarml") == 0) {
      RotateMatrixLocal(mod, 0.0f, 0.0f, pose.lUpperZ);
    } else if (_stricmp(name, "Slowerarml") == 0) {
      RotateMatrixLocal(mod, 0.0f, 0.0f, pose.lLowerZ);
    }

    void *child = *reinterpret_cast<void **>(reinterpret_cast<uint8_t *>(f) + 0x98);
    if (reinterpret_cast<uintptr_t>(child) >= 0x10000 && sp < 64) stack[sp++] = child;
    void *next = *reinterpret_cast<void **>(reinterpret_cast<uint8_t *>(f) + 0x9C);
    if (reinterpret_cast<uintptr_t>(next) >= 0x10000 && sp < 64) stack[sp++] = next;
  }

  reinterpret_cast<UpdateRwFrameFn>(ADDR_CENTITY_UPDATE_RWFRAME)(ped);

  void *canObj = FindSprayCanObject();
  if (canObj && rHandFrame) {
    auto *canBytes = reinterpret_cast<uint8_t *>(canObj);
    const auto *handLtm =
        reinterpret_cast<const RwMatrix *>(reinterpret_cast<uint8_t *>(rHandFrame) + 0x50);
    auto *canRight = reinterpret_cast<CVector *>(canBytes + OFF_ENTITY_RIGHT);
    auto *canUp = reinterpret_cast<CVector *>(canBytes + OFF_ENTITY_UP);
    auto *canAt = reinterpret_cast<CVector *>(canBytes + OFF_ENTITY_AT);
    auto *canPos = reinterpret_cast<CVector *>(canBytes + OFF_ENTITY_POS);

    if (g_sprayTime >= SPRAY_CAN_SHOW_SEC && g_sprayTime <= SPRAY_CAN_HIDE_SEC) {
      constexpr float kHandPropScale = 0.25f;
      *canRight = {handLtm->right.x * kHandPropScale,
                   handLtm->right.y * kHandPropScale,
                   handLtm->right.z * kHandPropScale};
      *canUp = {handLtm->at.x * kHandPropScale,
                handLtm->at.y * kHandPropScale,
                handLtm->at.z * kHandPropScale};
      *canAt = {-handLtm->up.x * kHandPropScale,
                -handLtm->up.y * kHandPropScale,
                -handLtm->up.z * kHandPropScale};
      canPos->x = handLtm->pos.x + handLtm->right.x * 0.06f;
      canPos->y = handLtm->pos.y + handLtm->right.y * 0.06f;
      canPos->z = handLtm->pos.z + handLtm->right.z * 0.06f;
    } else {
      const float *pedPos = reinterpret_cast<const float *>(pedBytes + OFF_ENTITY_POS);
      canPos->x = pedPos[0];
      canPos->y = pedPos[1];
      canPos->z = pedPos[2] - 50.0f;
    }
    reinterpret_cast<UpdateRwFrameFn>(ADDR_CENTITY_UPDATE_RWFRAME)(canObj);
  }
}

void __fastcall Hook_PlayerRender(void *self, uintptr_t) {
  auto findPlayerPed = reinterpret_cast<FindPlayerPedFn>(ADDR_FIND_PLAYER_PED);
  if (g_sprayActive && self == reinterpret_cast<void *>(findPlayerPed())) {
    ApplySprayPoseAndProp(self);
  }
  if (g_origPlayerRender) {
    g_origPlayerRender(self);
  }
}

void SpawnSprayAndNeckFumes(uintptr_t ped, float dtSec) {
  if (g_sprayTime < SPRAY_AIM_END_SEC || g_sprayTime > SPRAY_SPRAY_END_SEC + 0.15f) {
    return;
  }
  g_fumeAccum += 36.0f * dtSec;
  int32_t count = static_cast<int32_t>(g_fumeAccum);
  if (count > 5) count = 5;
  g_fumeAccum -= static_cast<float>(count);
  if (count <= 0) return;

  auto addParticle = g_origAddParticle;
  const float *pos = reinterpret_cast<const float *>(ped + OFF_ENTITY_POS);
  const float *up = reinterpret_cast<const float *>(ped + OFF_ENTITY_UP);

  for (int32_t i = 0; i < count; ++i) {
    // Paint mist spraying from the can toward the wall
    if (g_sprayTime <= SPRAY_SPRAY_END_SEC) {
      CVector sprayPos{
          pos[0] + up[0] * 0.45f + RandRange(-0.08f, 0.08f),
          pos[1] + up[1] * 0.45f + RandRange(-0.08f, 0.08f),
          pos[2] + 0.25f + RandRange(-0.10f, 0.12f),
      };
      CVector sprayDir{
          (g_sprayHitPos.x - sprayPos.x) * 0.08f + RandRange(-0.02f, 0.02f),
          (g_sprayHitPos.y - sprayPos.y) * 0.08f + RandRange(-0.02f, 0.02f),
          RandRange(-0.01f, 0.02f),
      };
      addParticle(PARTICLE_GARAGEPAINT_SPRAY, sprayPos, sprayDir, nullptr,
                  RandRange(0.14f, 0.26f), 0, 0, 0, 450);
    }

    // Cloud of gaseous fumes floating up from around the player's neck
    CVector neckPos{
        pos[0] + up[0] * 0.14f + RandRange(-0.16f, 0.16f),
        pos[1] + up[1] * 0.14f + RandRange(-0.16f, 0.16f),
        pos[2] + 0.46f + RandRange(-0.04f, 0.08f),
    };
    CVector fumeDir{
        RandRange(-0.015f, 0.015f),
        RandRange(-0.015f, 0.015f),
        RandRange(0.025f, 0.055f),
    };
    const int32_t fumeType = (i % 3 == 0) ? PARTICLE_STEAM : PARTICLE_PAINT_SMOKE;
    addParticle(fumeType, neckPos, fumeDir, nullptr,
                RandRange(0.22f, 0.38f), 0, 0, 0, 950);
  }
}

bool CanPlayerStartSpray(uintptr_t ped) {
  if (ped == 0) return false;
  if (*reinterpret_cast<const uint8_t *>(ADDR_PLAYER_WB_STATE) != 0) return false;
  if (*reinterpret_cast<const uint8_t *>(ped + OFF_PED_IN_VEHICLE) != 0) return false;
  if (*reinterpret_cast<const float *>(ped + OFF_PED_HEALTH) <= 0.0f) return false;

  const uint32_t pedState = *reinterpret_cast<const uint32_t *>(ped + OFF_PED_STATE);
  if (pedState != 0 && pedState != 1) return false;

  const uint8_t flags154 = *reinterpret_cast<const uint8_t *>(ped + OFF_PED_FLAGS_154);
  const uint8_t flags155 = *reinterpret_cast<const uint8_t *>(ped + OFF_PED_FLAGS_155);
  if ((flags154 & 0x01) == 0 || (flags155 & (0x08 | 0x10 | 0x40)) != 0) return false;

  auto padGet = reinterpret_cast<PadGetFn>(ADDR_PAD_GET_PAD);
  void *pad = padGet(0);
  if (!pad) return false;
  if (*reinterpret_cast<const uint8_t *>(reinterpret_cast<uintptr_t>(pad) + OFF_PAD_DISABLE_CONTROLS) != 0) {
    return false;
  }
  return true;
}

void ClearPlayerSprintMomentum(uintptr_t ped) {
  if (ped == 0) return;
  *reinterpret_cast<float *>(ped + OFF_PLAYER_MOVE_SPEED) = 0.0f;
  *reinterpret_cast<uint32_t *>(ped + OFF_PED_MOVE_STATE) = 1; // PEDMOVE_STILL
}

void SyncGraffitiConfigToScriptSpace() {
  auto *scriptI = reinterpret_cast<int32_t *>(ADDR_SCRIPT_SPACE);
  auto *scriptF = reinterpret_cast<float *>(ADDR_SCRIPT_SPACE);

  int32_t activeTagModel = TAG_MODEL_TONI;
  if (scriptI[VAR_BARRIER_IND] == 0) {
    activeTagModel = TAG_MODEL_ZOEY;
  }
  if (scriptI[VAR_BARRIER_COM] == 0) {
    activeTagModel = TAG_MODEL_MARIE;
  }

  scriptI[VAR_SPRAYCAN_MODEL] = SPRAYCAN_MODEL_ID;
  scriptI[VAR_ACTIVE_TAG_MODEL] = activeTagModel;
  scriptI[VAR_TAG_COOLDOWN_MS] = TAG_COOLDOWN_MS;
  scriptI[VAR_COMBO_WINDOW_MS] = COMBO_WINDOW_MS;

  scriptF[VAR_START_X] = GRAFFITI_START_X;
  scriptF[VAR_START_Y] = GRAFFITI_START_Y;
  scriptF[VAR_START_Z] = GRAFFITI_START_Z;
  scriptF[VAR_PICKUP_X] = SPRAY_PICKUP_X;
  scriptF[VAR_PICKUP_Y] = SPRAY_PICKUP_Y;
  scriptF[VAR_PICKUP_Z] = SPRAY_PICKUP_Z;
  scriptF[VAR_SPOT1_X] = SPOT1_X;
  scriptF[VAR_SPOT1_Y] = SPOT1_Y;
  scriptF[VAR_SPOT1_Z] = SPOT1_Z;
  scriptF[VAR_SPOT2_X] = SPOT2_X;
  scriptF[VAR_SPOT2_Y] = SPOT2_Y;
  scriptF[VAR_SPOT2_Z] = SPOT2_Z;
  scriptF[VAR_SPOT3_X] = SPOT3_X;
  scriptF[VAR_SPOT3_Y] = SPOT3_Y;
  scriptF[VAR_SPOT3_Z] = SPOT3_Z;
}

bool IsCopWitnessNearby(const CVector &pos, uintptr_t playerPed) {
  const uintptr_t pool = *reinterpret_cast<const uintptr_t *>(ADDR_PED_POOL_PTR);
  if (!pool) return false;
  const uintptr_t base = *reinterpret_cast<const uintptr_t *>(pool + OFF_POOL_OBJECTS);
  const uint8_t *bmap = *reinterpret_cast<const uint8_t *const *>(pool + OFF_POOL_BYTEMAP);
  const int32_t sz = *reinterpret_cast<const int32_t *>(pool + OFF_POOL_SIZE);
  if (!base || !bmap || sz <= 0) return false;

  const float rSq = COP_WITNESS_RADIUS * COP_WITNESS_RADIUS;
  for (int32_t i = 0; i < sz; ++i) {
    if ((bmap[i] & 0x80) != 0) continue;
    const uintptr_t ped = base + static_cast<size_t>(i) * PED_POOL_STRIDE;
    if (ped == playerPed) continue;
    if (*reinterpret_cast<const uint32_t *>(ped + OFF_PED_TYPE) != PEDTYPE_COP) continue;
    if (*reinterpret_cast<const float *>(ped + OFF_PED_HEALTH) <= 0.0f) continue;

    const bool inVeh = *reinterpret_cast<const uint8_t *>(ped + OFF_PED_IN_VEHICLE) != 0;
    const uintptr_t veh = *reinterpret_cast<const uintptr_t *>(ped + OFF_PED_VEHICLE);
    const uintptr_t entity = (inVeh && veh) ? veh : ped;
    const float *epos = reinterpret_cast<const float *>(entity + OFF_ENTITY_POS);

    if (std::fabs(epos[2] - pos.z) > COP_WITNESS_Z_TOL) continue;
    const float dx = epos[0] - pos.x;
    const float dy = epos[1] - pos.y;
    if (dx * dx + dy * dy <= rSq) return true;
  }
  return false;
}

void CheckCopWitnessOnTagPopped(uintptr_t playerPed) {
  auto *scriptI = reinterpret_cast<int32_t *>(ADDR_SCRIPT_SPACE);
  if (scriptI[VAR_TRAFFIC_LAW_ACTIVE] == 0 || playerPed == 0) return;
  if (!IsCopWitnessNearby(g_sprayHitPos, playerPed)) return;

  void *wanted = *reinterpret_cast<void **>(playerPed + OFF_PLAYER_WANTED);
  if (wanted && *reinterpret_cast<const int32_t *>(reinterpret_cast<uintptr_t>(wanted) + OFF_WANTED_LEVEL) < 1) {
    reinterpret_cast<WantedSetLevelNoDropFn>(ADDR_WANTED_SET_NO_DROP)(wanted, 1);
  }
  if (scriptI[VAR_TRAFFIC_LAW_EVENT] == 0) {
    scriptI[VAR_TRAFFIC_LAW_EVENT] = TLAW_EVT_GRAFFITI_COP;
    scriptI[VAR_TRAFFIC_LAW_FINE] = GRAFFITI_FINE;
    scriptI[VAR_TRAFFIC_LAW_VALUE] = 0;
  }
  LogMsg("Wanted star + $%d fine: cop witnessed wall graffiti tag", GRAFFITI_FINE);
}

void EnsureGraffitiSpriteLoaded() {
  if (g_graffitiLoadAttempted || g_graffitiTxdPath[0] == '\0' ||
      GetFileAttributesA(g_graffitiTxdPath) == INVALID_FILE_ATTRIBUTES) {
    return;
  }
  g_graffitiLoadAttempted = true;

  const auto findSlot = reinterpret_cast<TxdFindSlotFn>(ADDR_TXD_FIND_SLOT);
  const auto addSlot = reinterpret_cast<TxdAddSlotFn>(ADDR_TXD_ADD_SLOT);
  const auto loadTxd = reinterpret_cast<TxdLoadFn>(ADDR_TXD_LOAD);
  const auto pushCurrent = reinterpret_cast<TxdPushCurrentFn>(ADDR_TXD_PUSH_CURRENT);
  const auto setCurrent = reinterpret_cast<TxdSetCurrentFn>(ADDR_TXD_SET_CURRENT);
  const auto popCurrent = reinterpret_cast<TxdPopCurrentFn>(ADDR_TXD_POP_CURRENT);
  const auto addRef = reinterpret_cast<TxdAddRefFn>(ADDR_TXD_ADD_REF);
  const auto setTexture = reinterpret_cast<SpriteSetTextureFn>(ADDR_SPRITE_SET_TEXTURE);
  const auto setAddressing = reinterpret_cast<SpriteSetAddressingFn>(ADDR_SPRITE_SET_ADDRESSING);

  int32_t slot = findSlot("evgraf");
  if (slot == -1) {
    slot = addSlot("evgraf");
    if (slot == -1 || !loadTxd(slot, g_graffitiTxdPath)) return;
  }
  addRef(slot);
  pushCurrent();
  setCurrent(slot);
  setTexture(&g_graffitiSprite, "graffitiblip");
  setAddressing(&g_graffitiSprite, 1);
  popCurrent();
}

void DrawGraffitiBlip() {
  const auto *scriptI = reinterpret_cast<const int32_t *>(ADDR_SCRIPT_SPACE);
  if (scriptI[VAR_INTRO_PASSED] == 0 || scriptI[VAR_ONMISSION] != 0 ||
      scriptI[VAR_GRAFFITI_STATE] != 0) {
    return;
  }
  EnsureGraffitiSpriteLoaded();
  if (g_graffitiSprite.m_pTexture == nullptr) return;

  const CVector2D worldPos{GRAFFITI_START_X, GRAFFITI_START_Y};
  CVector2D radarPos{};
  reinterpret_cast<TransformVecFn>(ADDR_TRANSFORM_REAL_TO_RADAR)(&radarPos, &worldPos);
  const float dist = reinterpret_cast<LimitRadarPointFn>(ADDR_LIMIT_RADAR_POINT)(&radarPos);
  const float radarRange = *reinterpret_cast<const float *>(ADDR_RADAR_RANGE);
  if (dist > MAX_RADAR_DIST || (radarRange > 0.0f && dist * radarRange > MAX_WORLD_DIST)) {
    return;
  }
  const uint8_t alpha = reinterpret_cast<CalculateBlipAlphaFn>(ADDR_CALCULATE_BLIP_ALPHA)(dist);
  if (alpha == 0) return;

  const int32_t maxW = *reinterpret_cast<const int32_t *>(ADDR_RS_MAX_WIDTH);
  const int32_t maxH = *reinterpret_cast<const int32_t *>(ADDR_RS_MAX_HEIGHT);
  if (maxW <= 0 || maxH <= 0) return;

  CVector2D screenPos{};
  reinterpret_cast<TransformVecFn>(ADDR_TRANSFORM_RADAR_TO_SCREEN)(&screenPos, &radarPos);
  const float halfW = 8.0f * (static_cast<float>(maxW) / 640.0f);
  const float halfH = 8.0f * (static_cast<float>(maxH) / 448.0f);
  const CRect rect{screenPos.x - halfW, screenPos.y + halfH, screenPos.x + halfW, screenPos.y - halfH};
  const CRGBA color{255, 255, 255, alpha};
  reinterpret_cast<SpriteDrawFn>(ADDR_SPRITE_DRAW)(&g_graffitiSprite, &rect, &color);
}

void __cdecl Hook_DrawNorthAndGraffitiBlip(uint32_t spriteId, float x, float y, uint32_t alpha) {
  DrawGraffitiBlip();
  if (g_origDrawNorthCall) {
    g_origDrawNorthCall(spriteId, x, y, alpha);
  }
}

void TickGraffiti() {
  SyncGraffitiConfigToScriptSpace();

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
  if (menuActive != 0 || userPause != 0 || codePause != 0) {
    g_wasJDown = false;
    return;
  }

  auto findPlayerPed = reinterpret_cast<FindPlayerPedFn>(ADDR_FIND_PLAYER_PED);
  const uintptr_t ped = findPlayerPed();
  if (scriptI[VAR_GRAFFITI_UNLOCKED] == 0) {
    g_sprayActive = false;
    g_sprayTagPopped = false;
    g_sprayTime = 0.0f;
    const bool jDown = (GetAsyncKeyState('G') & 0x8000) != 0;
    if (!jDown) {
      g_wasJDown = false;
    } else if (!g_wasJDown) {
      g_wasJDown = true;
      LogMsg("G pressed -> blocked: GraffitiUnlocked=0 (intro=%d state=%d)",
             scriptI[VAR_INTRO_PASSED], scriptI[VAR_GRAFFITI_STATE]);
    }
    return;
  }

  if (g_sprayActive) {
    const int32_t animState = scriptI[VAR_SPRAY_ANIM_STATE];
    if (animState == 0) {
      // CLEO rejected or reset the spray request; clear ASI state so G never deadlocks
      g_sprayActive = false;
      g_sprayTagPopped = false;
      g_sprayTime = 0.0f;
      return;
    }
    if (ped == 0 ||
        *reinterpret_cast<const uint8_t *>(ped + OFF_PED_IN_VEHICLE) != 0 ||
        *reinterpret_cast<const float *>(ped + OFF_PED_HEALTH) <= 0.0f) {
      g_sprayActive = false;
      g_sprayTagPopped = false;
      g_sprayTime = 0.0f;
      scriptI[VAR_SPRAY_ANIM_STATE] = 3;
      return;
    }
    if (animState == 2) {
      const float step = *reinterpret_cast<const float *>(ADDR_TIME_STEP);
      const float dtSec = std::max(0.0f, std::min(0.1f, step / 50.0f));
      g_sprayTime += dtSec;
      SpawnSprayAndNeckFumes(ped, dtSec);
      if (!g_sprayTagPopped && g_sprayTime >= SPRAY_TAG_POP_SEC) {
        g_sprayTagPopped = true;
        scriptI[VAR_TAG_REQ_PENDING] = 1;
        CheckCopWitnessOnTagPopped(ped);
      }
      if (g_sprayTime >= SPRAY_TOTAL_SEC) {
        ClearPlayerSprintMomentum(ped);
        g_sprayActive = false;
        g_sprayTagPopped = false;
        g_sprayTime = 0.0f;
        scriptI[VAR_SPRAY_ANIM_STATE] = 3;
      }
    }
    return;
  }

  const bool jDown = (GetAsyncKeyState('G') & 0x8000) != 0;
  if (!jDown) {
    g_wasJDown = false;
    return;
  }
  if (g_wasJDown) return;
  g_wasJDown = true;

  if (!CanPlayerStartSpray(ped)) {
    const uint8_t wb = *reinterpret_cast<const uint8_t *>(ADDR_PLAYER_WB_STATE);
    const uint8_t inVeh = ped ? *reinterpret_cast<const uint8_t *>(ped + OFF_PED_IN_VEHICLE) : 0;
    const float hp = ped ? *reinterpret_cast<const float *>(ped + OFF_PED_HEALTH) : 0.0f;
    const uint32_t pedState = ped ? *reinterpret_cast<const uint32_t *>(ped + OFF_PED_STATE) : 0;
    const uint8_t f154 = ped ? *reinterpret_cast<const uint8_t *>(ped + OFF_PED_FLAGS_154) : 0;
    const uint8_t f155 = ped ? *reinterpret_cast<const uint8_t *>(ped + OFF_PED_FLAGS_155) : 0;
    auto padGet = reinterpret_cast<PadGetFn>(ADDR_PAD_GET_PAD);
    void *pad = padGet(0);
    const uint8_t padDis = pad ? *reinterpret_cast<const uint8_t *>(reinterpret_cast<uintptr_t>(pad) + OFF_PAD_DISABLE_CONTROLS) : 255;
    LogMsg("G pressed -> blocked by CanPlayerStartSpray(ped=0x%08X wb=%u inVeh=%u hp=%.1f state=%u f154=0x%02X f155=0x%02X padDis=%u)",
           static_cast<unsigned>(ped), wb, inVeh, hp, pedState, f154, f155, padDis);
    return;
  }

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

  ClearPlayerSprintMomentum(ped);
  g_sprayHitPos = {hitX, hitY, hitZ};
  g_sprayActive = true;
  g_sprayTagPopped = false;
  g_sprayTime = 0.0f;
  g_fumeAccum = 0.0f;
  scriptI[VAR_SPRAY_ANIM_STATE] = 1;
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

bool IsSkeletonPedNear(const CVector *pos, float maxDist) {
  if (!pos) return false;
  const uintptr_t pool = *reinterpret_cast<const uintptr_t *>(ADDR_PED_POOL_PTR);
  if (!pool) return false;
  const uintptr_t base = *reinterpret_cast<const uintptr_t *>(pool + OFF_POOL_OBJECTS);
  const uint8_t *bmap = *reinterpret_cast<const uint8_t *const *>(pool + OFF_POOL_BYTEMAP);
  const int32_t sz = *reinterpret_cast<const int32_t *>(pool + OFF_POOL_SIZE);
  const float maxSq = maxDist * maxDist;
  for (int32_t i = 0; i < sz; ++i) {
    if ((bmap[i] & 0x80) != 0) continue;
    const uintptr_t ped = base + static_cast<size_t>(i) * PED_POOL_STRIDE;
    const int16_t mi = *reinterpret_cast<const int16_t *>(ped + OFF_ENTITY_MODEL_INDEX);
    if (mi != SKELETON_PED_MODEL_ID) continue;
    const float *ppos = reinterpret_cast<const float *>(ped + OFF_ENTITY_POS);
    const float dx = ppos[0] - pos->x;
    const float dy = ppos[1] - pos->y;
    const float dz = ppos[2] - pos->z;
    if (dx * dx + dy * dy + dz * dz <= maxSq) return true;
  }
  return false;
}

void __cdecl Hook_AddParticle(int32_t type, const CVector &pos,
                              const CVector &dir, void *entity, float size,
                              int32_t rotSpeed, int32_t p7, int32_t p8,
                              int32_t lifeMs) {
  if ((type == PARTICLE_BLOOD || type == PARTICLE_BLOOD_SMALL ||
       type == PARTICLE_BLOOD_SPURT) &&
      IsSkeletonPedNear(&pos, 1.5f)) {
    return;
  }
  g_origAddParticle(type, pos, dir, entity, size, rotSpeed, p7, p8, lifeMs);
}

using AddPermShadowFn = void(__cdecl *)(uint8_t type, void *tex,
                                        const CVector *pos, float fx, float fy,
                                        float sx, float sy, int16_t intensity,
                                        uint8_t r, uint8_t g, uint8_t b,
                                        float zDist, uint32_t time,
                                        float upDist);
AddPermShadowFn g_origAddPermShadow = nullptr;
int g_bloodPoolLogCount = 0;

bool __stdcall IsSkeletonPed(const void *ped) {
  if (!ped) return false;
  const int16_t mi = *reinterpret_cast<const int16_t *>(
      reinterpret_cast<uintptr_t>(ped) + OFF_ENTITY_MODEL_INDEX);
  if (g_bloodPoolLogCount < 10) {
    ++g_bloodPoolLogCount;
    LogMsg("BloodPoolCall: ped=0x%08X mi=%d",
           static_cast<unsigned>(reinterpret_cast<uintptr_t>(ped)),
           static_cast<int>(mi));
  }
  return mi == SKELETON_PED_MODEL_ID;
}

void __cdecl Hook_AddPermanentShadow(uint8_t type, void *tex,
                                     const CVector *pos, float fx, float fy,
                                     float sx, float sy, int16_t intensity,
                                     uint8_t r, uint8_t g, uint8_t b,
                                     float zDist, uint32_t time,
                                     float upDist) {
  void *const bloodPoolTex = *reinterpret_cast<void *const *>(0x008F1B08);
  if (tex != nullptr && tex == bloodPoolTex && pos != nullptr) {
    const bool nearSkel = IsSkeletonPedNear(pos, 3.0f);
    if (g_bloodPoolLogCount < 20) {
      ++g_bloodPoolLogCount;
      LogMsg("AddPermShadow(bloodpool): pos=(%.2f,%.2f,%.2f) nearSkel=%d",
             pos->x, pos->y, pos->z, nearSkel ? 1 : 0);
    }
    if (nearSkel) return;
  }
  g_origAddPermShadow(type, tex, pos, fx, fy, sx, sy, intensity, r, g, b,
                      zDist, time, upDist);
}

__declspec(naked) void Hook_PedBloodPoolCall() {
  __asm {
    push eax
    push ecx
    push edx
    push ebx
    call IsSkeletonPed
    test al, al
    pop edx
    pop ecx
    pop eax
    jnz skip_blood_pool
    jmp ADDR_SHADOWS_ADD_PERM
  skip_blood_pool:
    ret
  }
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

    auto **vtableRender = reinterpret_cast<void **>(ADDR_VTABLE_PLAYER_RENDER);
    DWORD oldProt = 0;
    if (VirtualProtect(vtableRender, sizeof(void *), PAGE_EXECUTE_READWRITE, &oldProt)) {
      g_origPlayerRender = reinterpret_cast<PedRenderFn>(*vtableRender);
      *vtableRender = reinterpret_cast<void *>(&Hook_PlayerRender);
      VirtualProtect(vtableRender, sizeof(void *), oldProt, &oldProt);
      LogMsg("CPlayerPed::Render vtable hook (0x%08X) -> OK",
             static_cast<unsigned>(ADDR_VTABLE_PLAYER_RENDER));
    }

    const bool okPart = InstallJmpOrTrampoline(
        ADDR_PARTICLE_ADD, reinterpret_cast<void *>(&Hook_AddParticle),
        &g_origAddParticle, 8);
    const bool okShadow = InstallJmpOrTrampoline(
        ADDR_SHADOWS_ADD_PERM,
        reinterpret_cast<void *>(&Hook_AddPermanentShadow),
        &g_origAddPermShadow, 5);
    bool okPool = false;
    auto *const bloodCall = reinterpret_cast<uint8_t *>(ADDR_CALL_PED_BLOOD_POOL);
    if (bloodCall[0] == 0xE8) {
      DWORD oldProtPool = 0;
      if (VirtualProtect(bloodCall + 1, 4, PAGE_EXECUTE_READWRITE, &oldProtPool)) {
        const int32_t rel = static_cast<int32_t>(
            reinterpret_cast<uintptr_t>(&Hook_PedBloodPoolCall) -
            (ADDR_CALL_PED_BLOOD_POOL + 5));
        std::memcpy(bloodCall + 1, &rel, sizeof(rel));
        VirtualProtect(bloodCall + 1, 4, oldProtPool, &oldProtPool);
        FlushInstructionCache(GetCurrentProcess(), bloodCall, 5);
        okPool = true;
      }
    }
    LogMsg("SkeletonNoBlood hooks: AddParticle=%s AddPermShadow=%s BloodPoolCall=%s",
           okPart ? "OK" : "FAILED", okShadow ? "OK" : "FAILED",
           okPool ? "OK" : "FAILED");

    auto *const northCall = reinterpret_cast<uint8_t *>(ADDR_HOOK_DRAW_NORTH_CALL);
    if (northCall[0] == 0xE8) {
      const int32_t existingRel = *reinterpret_cast<const int32_t *>(northCall + 1);
      g_origDrawNorthCall = reinterpret_cast<DrawRadarSpriteFn>(ADDR_HOOK_DRAW_NORTH_CALL + 5 + existingRel);
      DWORD oldProtNorth = 0;
      if (VirtualProtect(northCall + 1, 4, PAGE_EXECUTE_READWRITE, &oldProtNorth)) {
        const int32_t rel = static_cast<int32_t>(
            reinterpret_cast<uintptr_t>(&Hook_DrawNorthAndGraffitiBlip) -
            (ADDR_HOOK_DRAW_NORTH_CALL + 5));
        std::memcpy(northCall + 1, &rel, sizeof(rel));
        VirtualProtect(northCall + 1, 4, oldProtNorth, &oldProtNorth);
        FlushInstructionCache(GetCurrentProcess(), northCall, 5);
        LogMsg("GraffitiBlip radar hook (0x%08X) -> OK", static_cast<unsigned>(ADDR_HOOK_DRAW_NORTH_CALL));
      }
    }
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
    char modDir[MAX_PATH] = {};
    const DWORD modLen = GetModuleFileNameA(hModule, modDir, MAX_PATH);
    if (modLen > 0 && modLen < MAX_PATH) {
      char *lastSlash = std::strrchr(modDir, '\\');
      char *lastFwd = std::strrchr(modDir, '/');
      char *sep = (lastFwd && (!lastSlash || lastFwd > lastSlash)) ? lastFwd : lastSlash;
      if (sep) {
        *(sep + 1) = '\0';
        std::snprintf(g_graffitiTxdPath, sizeof(g_graffitiTxdPath), "%seventide_graffitiblip.txd", modDir);
      }
    }
    DeleteFileW(g_logPath);
    InstallHook();
  }
  return TRUE;
}
