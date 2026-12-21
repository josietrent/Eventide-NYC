#define WIN32_LEAN_AND_MEAN
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <windows.h>

namespace {

// GTA III v1.0 addresses (verified against gta3.exe)
constexpr uintptr_t ADDR_HOOK_COORD_SPRITE_JMP = 0x004A4614; // jmp 0x004A47DB
constexpr uintptr_t ADDR_DRAW_RADAR_SPRITE_IN =
    0x004A47DB; // push Y; push X; push eax; call CRadar::DrawRadarSprite
constexpr uintptr_t ADDR_HOOK_COORD_DRAW_CALL =
    0x004A47E4; // call CRadar::DrawRadarSprite for coord sprite
constexpr uintptr_t ADDR_LOOP_NEXT_BLIP = 0x004A47EC; // inc dword ptr [esp+1Ch]

constexpr uintptr_t ADDR_HOOK_DRAW_NORTH_CALL =
    0x004A4460; // call CRadar::DrawRadarSprite for NORTH (0x0E)
constexpr uintptr_t ADDR_DRAW_RADAR_SPRITE = 0x004A5EF0;

// CRadar::Draw3dMarkers (0x004A4C70) missing null-entity checks
// (BLIP_CAR/CHAR/OBJECT)
constexpr uintptr_t ADDR_DRAW3D_CAR_MOV_CX = 0x004A4D26;
constexpr uintptr_t ADDR_DRAW3D_CAR_RESUME = 0x004A4D2D;
constexpr uintptr_t ADDR_DRAW3D_CHAR_MOV_CX = 0x004A4DF2;
constexpr uintptr_t ADDR_DRAW3D_CHAR_RESUME = 0x004A4DF9;
constexpr uintptr_t ADDR_DRAW3D_OBJ_MOV_CX = 0x004A4E77;
constexpr uintptr_t ADDR_DRAW3D_OBJ_RESUME = 0x004A4E7E;
constexpr uintptr_t ADDR_DRAW3D_NEXT_BLIP = 0x004A4F07;

constexpr uintptr_t ADDR_TRANSFORM_REAL_TO_RADAR = 0x004A50D0;
constexpr uintptr_t ADDR_LIMIT_RADAR_POINT = 0x004A4F30;
constexpr uintptr_t ADDR_CALCULATE_BLIP_ALPHA = 0x004A4F90;
constexpr uintptr_t ADDR_TRANSFORM_RADAR_TO_SCREEN = 0x004A5040;
constexpr uintptr_t ADDR_RADAR_RANGE = 0x008E281C; // CRadar::m_radarRange
constexpr uintptr_t ADDR_COLLISION_IN_MEMORY =
    0x008F6250; // CCollision::ms_collisionInMemory (1=IND, 2=COM, 3=SUB)
constexpr uintptr_t ADDR_CURR_LEVEL =
    0x00941514; // CGame::currLevel (fallback when collision == 0)
constexpr uintptr_t ADDR_SCRIPT_SPACE = 0x0074B248; // CTheScripts::ScriptSpace
constexpr int32_t VAR_IDX_ONMISSION = 5002;         // $onmission
constexpr int32_t VAR_IDX_INTRO_PASSED = 5005;      // $Intro_Passed
constexpr int32_t VAR_IDX_SPRAY_SHOP_ACTIVE = 5028; // $SprayShop_Active
constexpr int32_t VAR_IDX_GRAFFITI_STATE = 5218;    // $GraffitiState

constexpr int32_t LEVEL_GENERIC = 0;
constexpr int32_t LEVEL_INDUSTRIAL = 1;
constexpr int32_t LEVEL_COMMERCIAL = 2;
constexpr int32_t LEVEL_SUBURBAN = 3;

constexpr uintptr_t ADDR_FIND_PLAYER_VEHICLE = 0x004A10C0;
constexpr uintptr_t ADDR_FIND_PLAYER_PED = 0x004A1150;
constexpr uintptr_t ADDR_MENU_ACTIVE =
    0x008F5AE9; // uint8_t FrontEndMenuManager.m_bMenuActive
constexpr uintptr_t ADDR_USER_PAUSE = 0x0095CD7C; // uint8_t CTimer::m_UserPause
constexpr uintptr_t ADDR_CODE_PAUSE = 0x0095CDB1; // uint8_t CTimer::m_CodePause

constexpr size_t OFF_VEH_HEALTH = 0x200;    // float CVehicle::m_fHealth
constexpr size_t OFF_PLAYER_WANTED = 0x53C; // CWanted* CPlayerPed::m_pWanted
constexpr size_t OFF_WANTED_LEVEL = 0x18;   // int32_t CWanted::m_nWantedLevel
constexpr float SPRAY_CAR_HEALTH_THRESHOLD = 800.0f;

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

constexpr uint8_t EXPECTED_PATCH_BYTES[5] = {0xE9, 0xC2, 0x01, 0x00, 0x00};
constexpr uint8_t EXPECTED_COORD_DRAW_CALL_BYTES[5] = {0xE8, 0x07, 0x17, 0x00,
                                                       0x00};
constexpr uint8_t EXPECTED_NORTH_CALL_BYTES[5] = {0xE8, 0x8B, 0x1A, 0x00, 0x00};
constexpr uint8_t EXPECTED_MOV_CX_DISPLAY[7] = {0x66, 0x8B, 0x8D, 0x0A,
                                                0xD6, 0x6E, 0x00};

// RadarSprite enum IDs (GTA III / Sanny Builder)
constexpr uint16_t MAX_RADAR_SPRITE_ID = 32;
constexpr uint16_t SPRITE_BOMB = 2;
constexpr uint16_t SPRITE_LOVE = 6;
constexpr uint16_t SPRITE_SPRAY = 18;
constexpr uint16_t SPRITE_WEAPON = 20;

struct CVector2D {
  float x;
  float y;
};

struct CRect {
  float left;
  float bottom;
  float right;
  float top;
};

struct CRGBA {
  uint8_t r;
  uint8_t g;
  uint8_t b;
  uint8_t a;
};

struct CSprite2d {
  void *m_pTexture = nullptr;
};

using DrawRadarSpriteFn = void(__cdecl *)(uint32_t spriteId, float x, float y,
                                          uint32_t alpha);
using TransformVecFn = void(__cdecl *)(CVector2D *out, const CVector2D *in);
using LimitRadarPointFn = float(__cdecl *)(CVector2D *point);
using CalculateBlipAlphaFn = uint8_t(__cdecl *)(float dist);
using FindPlayerPedFn = void *(__cdecl *)();
using FindPlayerVehicleFn = void *(__cdecl *)();

using SpriteSetTexFn = void(__thiscall *)(CSprite2d *self, const char *name);
using SpriteSetAddrFn = void(__thiscall *)(CSprite2d *self, int32_t addr);
using SpriteDrawFn = void(__thiscall *)(CSprite2d *self, const CRect *rect,
                                        const CRGBA *col);

using TxdAddSlotFn = int32_t(__cdecl *)(const char *name);
using TxdFindSlotFn = int32_t(__cdecl *)(const char *name);
using TxdLoadFn = uint8_t(__cdecl *)(int32_t slot, const char *path);
using TxdSetCurrentFn = void(__cdecl *)(int32_t slot);
using TxdPushPopFn = void(__cdecl *)();
using TxdAddRefFn = int32_t(__cdecl *)(int32_t slot);

// 8 Portland bus stop sign locations (world XY matching IPL placements)
constexpr CVector2D kPortlandBusStops[] = {
    {1038.25f, -118.00f},  // Harwood - Fire Station / Head Radio
    {1202.75f, -68.00f},   // Harwood - Car Showroom & Junkyard
    {946.00f, -481.25f},   // Red Light District - Subway Station
    {1024.46f, -484.75f},  // Chinatown / Subway Border
    {881.80f, -1011.60f},  // Callahan Point - Greasy Joe's Diner curb
    {1106.50f, -1107.25f}, // Atlantic Quays - Callahan Bridge Side (Vincenzo's)
    {1274.50f, -954.00f},  // Trenton - Portland Bus Depot
    {1133.25f, -606.00f},  // Portland View - Hospital & Police Station
};

// King of the Frosties location (Chinatown)
constexpr CVector2D kNoodleShopPos = {1041.73f, -653.05f};

// Graffiti side-mission start location (St. Mark's range)
constexpr CVector2D kGraffitiPos = {1080.62f, -395.80f};

// Short-range thresholds: normalized radar distance (1.0 = minimap rim) and
// world-space distance (units)
float g_maxRadarDist = 1.0f;
float g_maxWorldDist = 30.0f;
bool g_showSprites[MAX_RADAR_SPRITE_ID] = {};
bool g_shortRangeSprites[MAX_RADAR_SPRITE_ID] = {};
bool g_drawBusStops = true;
bool g_busShortRange = true;
bool g_drawNoodleShop = true;
bool g_noodleShortRange = true;
bool g_drawGraffiti = true;
bool g_graffitiShortRange = true;

bool g_patched = false;
uint8_t g_origBytes[5] = {};
bool g_coordDrawPatched = false;
uint8_t g_origCoordDrawBytes[5] = {};
bool g_northPatched = false;
uint8_t g_origNorthBytes[5] = {};
bool g_draw3dCarPatched = false;
uint8_t g_origDraw3dCarBytes[7] = {};
bool g_draw3dCharPatched = false;
uint8_t g_origDraw3dCharBytes[7] = {};
bool g_draw3dObjPatched = false;
uint8_t g_origDraw3dObjBytes[7] = {};

char g_iniPath[MAX_PATH] = {};
char g_txdPath[MAX_PATH] = {};
char g_noodleTxdPath[MAX_PATH] = {};
char g_graffitiTxdPath[MAX_PATH] = {};

CSprite2d g_busSprite{};
bool g_busLoadAttempted = false;
CSprite2d g_noodleSprite{};
bool g_noodleLoadAttempted = false;
CSprite2d g_graffitiSprite{};
bool g_graffitiLoadAttempted = false;

bool IsIntroPassed() {
  const auto *scriptSpace =
      reinterpret_cast<const int32_t *>(ADDR_SCRIPT_SPACE);
  return scriptSpace[VAR_IDX_INTRO_PASSED] != 0;
}

bool IsGraffitiStartAvailable() {
  const auto *scriptSpace =
      reinterpret_cast<const int32_t *>(ADDR_SCRIPT_SPACE);
  return scriptSpace[VAR_IDX_INTRO_PASSED] != 0 &&
         scriptSpace[VAR_IDX_ONMISSION] == 0 &&
         scriptSpace[VAR_IDX_GRAFFITI_STATE] == 0;
}

bool IsOnMission() {
  const auto *scriptSpace =
      reinterpret_cast<const int32_t *>(ADDR_SCRIPT_SPACE);
  return scriptSpace[VAR_IDX_ONMISSION] != 0 ||
         scriptSpace[VAR_IDX_SPRAY_SHOP_ACTIVE] != 0;
}

int32_t GetLoadedCollisionLevel() {
  const int32_t coll =
      *reinterpret_cast<const int32_t *>(ADDR_COLLISION_IN_MEMORY);
  if (coll >= LEVEL_INDUSTRIAL && coll <= LEVEL_SUBURBAN) {
    return coll;
  }
  const int32_t curr = *reinterpret_cast<const int32_t *>(ADDR_CURR_LEVEL);
  if (curr >= LEVEL_INDUSTRIAL && curr <= LEVEL_SUBURBAN) {
    return curr;
  }
  return LEVEL_GENERIC;
}

int32_t GetLevelFromWorldX(float worldX) {
  if (worldX >= 600.0f) {
    return LEVEL_INDUSTRIAL;
  }
  if (worldX <= -350.0f) {
    return LEVEL_SUBURBAN;
  }
  return LEVEL_COMMERCIAL;
}

bool ShouldShowSprayLongRange() {
  // Always show at full range when a mission is active (e.g. directing the
  // player to a Pay 'n' Spray regardless of vehicle health or wanted level)
  if (IsOnMission()) {
    return true;
  }

  // Show at full range while pause menu or in-game map (e.g. MenuMap.asi) is
  // open
  if (*reinterpret_cast<const uint8_t *>(ADDR_MENU_ACTIVE) != 0 ||
      *reinterpret_cast<const uint8_t *>(ADDR_USER_PAUSE) != 0 ||
      *reinterpret_cast<const uint8_t *>(ADDR_CODE_PAUSE) != 0 ||
      *reinterpret_cast<const float *>(ADDR_RADAR_RANGE) > 500.0f) {
    return true;
  }

  // Show at full range whenever the player has a wanted level
  const auto findPlayerPed =
      reinterpret_cast<FindPlayerPedFn>(ADDR_FIND_PLAYER_PED);
  const auto *playerPed = reinterpret_cast<const uint8_t *>(findPlayerPed());
  if (playerPed != nullptr) {
    const auto *wanted = *reinterpret_cast<const uint8_t *const *>(
        playerPed + OFF_PLAYER_WANTED);
    if (wanted != nullptr) {
      const int32_t wantedLevel =
          *reinterpret_cast<const int32_t *>(wanted + OFF_WANTED_LEVEL);
      if (wantedLevel > 0) {
        return true;
      }
    }
  }

  // Show at full range whenever the player is driving a vehicle below 800 HP
  // (matching carHealth.txt's health scale)
  const auto findPlayerVehicle =
      reinterpret_cast<FindPlayerVehicleFn>(ADDR_FIND_PLAYER_VEHICLE);
  const auto *playerVeh =
      reinterpret_cast<const uint8_t *>(findPlayerVehicle());
  if (playerVeh != nullptr) {
    const float vehHealth =
        *reinterpret_cast<const float *>(playerVeh + OFF_VEH_HEALTH);
    if (vehHealth > 0.0f && vehHealth < SPRAY_CAR_HEALTH_THRESHOLD) {
      return true;
    }
  }

  return false;
}

bool IsBeyondShortRange(float normalizedRadarDist) {
  if (normalizedRadarDist > g_maxRadarDist) {
    return true;
  }
  if (g_maxWorldDist > 0.0f) {
    const float radarRange = *reinterpret_cast<const float *>(ADDR_RADAR_RANGE);
    if (radarRange > 1.0f &&
        (normalizedRadarDist * radarRange) > g_maxWorldDist) {
      return true;
    }
  }
  return false;
}

void InitDefaultsAndConfig(HMODULE hModule) {
  for (bool &show : g_showSprites) {
    show = true;
  }
  g_shortRangeSprites[SPRITE_BOMB] = true;
  g_shortRangeSprites[SPRITE_SPRAY] = true;
  g_shortRangeSprites[SPRITE_WEAPON] = true;
  g_drawBusStops = true;
  g_busShortRange = true;
  g_drawNoodleShop = true;
  g_noodleShortRange = true;
  g_drawGraffiti = true;
  g_graffitiShortRange = true;

  char moduleDir[MAX_PATH] = {};
  if (GetModuleFileNameA(hModule, moduleDir, sizeof(moduleDir)) == 0) {
    return;
  }
  char *slash = nullptr;
  for (char *p = moduleDir; *p != '\0'; ++p) {
    if (*p == '\\' || *p == '/') {
      slash = p;
    }
  }
  if (slash != nullptr) {
    *(slash + 1) = '\0';
    std::snprintf(g_iniPath, sizeof(g_iniPath), "%sShortRangeBlips.ini",
                  moduleDir);
    std::snprintf(g_txdPath, sizeof(g_txdPath), "%seventide_busblip.txd",
                  moduleDir);
    std::snprintf(g_noodleTxdPath, sizeof(g_noodleTxdPath),
                  "%seventide_noodleblip.txd", moduleDir);
    std::snprintf(g_graffitiTxdPath, sizeof(g_graffitiTxdPath),
                  "%seventide_graffitiblip.txd", moduleDir);
  }

  // Optional ShortRangeBlips.ini overrides (plugin works with defaults if
  // absent)
  if (g_iniPath[0] == '\0' ||
      GetFileAttributesA(g_iniPath) == INVALID_FILE_ATTRIBUTES) {
    return;
  }

  // [Display] section (1 = visible, 0 = completely hidden)
  g_drawBusStops =
      GetPrivateProfileIntA("Display", "ShowBusStops", 1, g_iniPath) != 0;
  g_drawNoodleShop =
      GetPrivateProfileIntA("Display", "ShowNoodleShop", 1, g_iniPath) != 0;
  g_drawGraffiti =
      GetPrivateProfileIntA("Display", "ShowGraffiti", 1, g_iniPath) != 0;
  g_showSprites[SPRITE_WEAPON] =
      GetPrivateProfileIntA("Display", "ShowWeapons", 1, g_iniPath) != 0;
  g_showSprites[SPRITE_BOMB] =
      GetPrivateProfileIntA("Display", "ShowBombs", 1, g_iniPath) != 0;
  g_showSprites[SPRITE_SPRAY] =
      GetPrivateProfileIntA("Display", "ShowSprayShops", 1, g_iniPath) != 0;

  // [ShortRange] section (1 = short-range within range limit, 0 = long-range)
  g_busShortRange =
      GetPrivateProfileIntA("ShortRange", "BusStops", 1, g_iniPath) != 0;
  g_noodleShortRange =
      GetPrivateProfileIntA("ShortRange", "NoodleShop", 1, g_iniPath) != 0;
  g_graffitiShortRange =
      GetPrivateProfileIntA("ShortRange", "Graffiti", 1, g_iniPath) != 0;
  g_shortRangeSprites[SPRITE_WEAPON] =
      GetPrivateProfileIntA("ShortRange", "Weapons", 1, g_iniPath) != 0;
  g_shortRangeSprites[SPRITE_BOMB] =
      GetPrivateProfileIntA("ShortRange", "Bombs", 1, g_iniPath) != 0;
  g_shortRangeSprites[SPRITE_SPRAY] =
      GetPrivateProfileIntA("ShortRange", "SprayShops", 1, g_iniPath) != 0;

  // Legacy [Sprites] overrides if explicitly specified in custom user INIs
  if (GetPrivateProfileIntA("Sprites", "Bus", -1, g_iniPath) != -1) {
    g_drawBusStops = GetPrivateProfileIntA("Sprites", "Bus", 1, g_iniPath) != 0;
  }
  if (GetPrivateProfileIntA("Sprites", "BusShortRange", -1, g_iniPath) != -1) {
    g_busShortRange =
        GetPrivateProfileIntA("Sprites", "BusShortRange", 1, g_iniPath) != 0;
  }
  if (GetPrivateProfileIntA("Sprites", "Bomb", -1, g_iniPath) != -1) {
    g_shortRangeSprites[SPRITE_BOMB] =
        GetPrivateProfileIntA("Sprites", "Bomb", 1, g_iniPath) != 0;
  }
  if (GetPrivateProfileIntA("Sprites", "Spray", -1, g_iniPath) != -1) {
    g_shortRangeSprites[SPRITE_SPRAY] =
        GetPrivateProfileIntA("Sprites", "Spray", 1, g_iniPath) != 0;
  }
  if (GetPrivateProfileIntA("Sprites", "Weapon", -1, g_iniPath) != -1) {
    g_shortRangeSprites[SPRITE_WEAPON] =
        GetPrivateProfileIntA("Sprites", "Weapon", 1, g_iniPath) != 0;
  }

  char distBuf[32] = {};
  GetPrivateProfileStringA("General", "MaxRadarDist", "1.0", distBuf,
                           sizeof(distBuf), g_iniPath);
  const float parsed = static_cast<float>(std::atof(distBuf));
  if (parsed > 0.05f && parsed <= 10.0f) {
    g_maxRadarDist = parsed;
  }

  char worldDistBuf[32] = {};
  GetPrivateProfileStringA("General", "MaxWorldDist", "30.0", worldDistBuf,
                           sizeof(worldDistBuf), g_iniPath);
  char *worldEnd = nullptr;
  const float parsedWorldDist = std::strtof(worldDistBuf, &worldEnd);
  if (worldEnd != worldDistBuf && parsedWorldDist >= 0.0f &&
      parsedWorldDist <= 5000.0f) {
    g_maxWorldDist = parsedWorldDist;
  }
}

void EnsureCustomSpriteLoaded(const char *txdPath, const char *slotName,
                              const char *texName, CSprite2d *outSprite,
                              bool *attemptedFlag) {
  if (outSprite->m_pTexture != nullptr || *attemptedFlag) {
    return;
  }
  *attemptedFlag = true;

  if (txdPath[0] == '\0' ||
      GetFileAttributesA(txdPath) == INVALID_FILE_ATTRIBUTES) {
    return;
  }

  const auto findSlot = reinterpret_cast<TxdFindSlotFn>(ADDR_TXD_FIND_SLOT);
  const auto addSlot = reinterpret_cast<TxdAddSlotFn>(ADDR_TXD_ADD_SLOT);
  const auto loadTxd = reinterpret_cast<TxdLoadFn>(ADDR_TXD_LOAD);
  const auto addRef = reinterpret_cast<TxdAddRefFn>(ADDR_TXD_ADD_REF);
  const auto pushCurrent =
      reinterpret_cast<TxdPushPopFn>(ADDR_TXD_PUSH_CURRENT);
  const auto popCurrent = reinterpret_cast<TxdPushPopFn>(ADDR_TXD_POP_CURRENT);
  const auto setCurrent =
      reinterpret_cast<TxdSetCurrentFn>(ADDR_TXD_SET_CURRENT);
  const auto setTex = reinterpret_cast<SpriteSetTexFn>(ADDR_SPRITE_SET_TEXTURE);
  const auto setAddr =
      reinterpret_cast<SpriteSetAddrFn>(ADDR_SPRITE_SET_ADDRESSING);

  int32_t slot = findSlot(slotName);
  if (slot == -1) {
    slot = addSlot(slotName);
  }
  if (slot != -1 && loadTxd(slot, txdPath) != 0) {
    addRef(slot);
    pushCurrent();
    setCurrent(slot);
    setTex(outSprite, texName);
    popCurrent();
  }

  if (outSprite->m_pTexture != nullptr) {
    setAddr(outSprite, 3); // rwTEXTUREADDRESSCLAMP
  }
}

void EnsureBusSpriteLoaded() {
  EnsureCustomSpriteLoaded(g_txdPath, "evbus", "busblip", &g_busSprite,
                           &g_busLoadAttempted);
}

void EnsureNoodleSpriteLoaded() {
  EnsureCustomSpriteLoaded(g_noodleTxdPath, "evnood", "noodleblip",
                           &g_noodleSprite, &g_noodleLoadAttempted);
}

void EnsureGraffitiSpriteLoaded() {
  EnsureCustomSpriteLoaded(g_graffitiTxdPath, "evgraf", "graffitiblip",
                           &g_graffitiSprite, &g_graffitiLoadAttempted);
}

void DrawSpriteAtScreenPos(CSprite2d *sprite, float screenX, float screenY,
                           uint8_t alpha) {
  if (sprite == nullptr || sprite->m_pTexture == nullptr || alpha == 0) {
    return;
  }
  const int32_t maxW = *reinterpret_cast<const int32_t *>(ADDR_RS_MAX_WIDTH);
  const int32_t maxH = *reinterpret_cast<const int32_t *>(ADDR_RS_MAX_HEIGHT);
  if (maxW <= 0 || maxH <= 0) {
    return;
  }

  const float halfW = 8.0f * (static_cast<float>(maxW) / 640.0f);
  const float halfH = 8.0f * (static_cast<float>(maxH) / 448.0f);

  const CRect rect{
      screenX - halfW,
      screenY + halfH,
      screenX + halfW,
      screenY - halfH,
  };
  const CRGBA color{255, 255, 255, alpha};
  const auto spriteDraw = reinterpret_cast<SpriteDrawFn>(ADDR_SPRITE_DRAW);
  spriteDraw(sprite, &rect, &color);
}

void DrawBusStopBlips() {
  if (!g_drawBusStops) {
    return;
  }
  EnsureBusSpriteLoaded();
  if (g_busSprite.m_pTexture == nullptr) {
    return;
  }

  const auto realToRadar =
      reinterpret_cast<TransformVecFn>(ADDR_TRANSFORM_REAL_TO_RADAR);
  const auto limitPoint =
      reinterpret_cast<LimitRadarPointFn>(ADDR_LIMIT_RADAR_POINT);
  const auto calcAlpha =
      reinterpret_cast<CalculateBlipAlphaFn>(ADDR_CALCULATE_BLIP_ALPHA);
  const auto radarToScreen =
      reinterpret_cast<TransformVecFn>(ADDR_TRANSFORM_RADAR_TO_SCREEN);

  for (const CVector2D &worldPos : kPortlandBusStops) {
    CVector2D radarPos{};
    realToRadar(&radarPos, &worldPos);
    const float dist = limitPoint(&radarPos);
    if (g_busShortRange && IsBeyondShortRange(dist)) {
      continue;
    }
    const uint8_t alpha = calcAlpha(dist);
    if (alpha == 0) {
      continue;
    }

    CVector2D screenPos{};
    radarToScreen(&screenPos, &radarPos);
    DrawSpriteAtScreenPos(&g_busSprite, screenPos.x, screenPos.y, alpha);
  }
}

void DrawSingleWorldBlip(const CVector2D &worldPos, CSprite2d *sprite,
                         bool shortRange) {
  if (sprite == nullptr || sprite->m_pTexture == nullptr) {
    return;
  }

  const auto realToRadar =
      reinterpret_cast<TransformVecFn>(ADDR_TRANSFORM_REAL_TO_RADAR);
  const auto limitPoint =
      reinterpret_cast<LimitRadarPointFn>(ADDR_LIMIT_RADAR_POINT);
  const auto calcAlpha =
      reinterpret_cast<CalculateBlipAlphaFn>(ADDR_CALCULATE_BLIP_ALPHA);
  const auto radarToScreen =
      reinterpret_cast<TransformVecFn>(ADDR_TRANSFORM_RADAR_TO_SCREEN);

  CVector2D radarPos{};
  realToRadar(&radarPos, &worldPos);
  const float dist = limitPoint(&radarPos);
  if (shortRange && IsBeyondShortRange(dist)) {
    return;
  }
  const uint8_t alpha = calcAlpha(dist);
  if (alpha == 0) {
    return;
  }

  CVector2D screenPos{};
  radarToScreen(&screenPos, &radarPos);
  DrawSpriteAtScreenPos(sprite, screenPos.x, screenPos.y, alpha);
}

void DrawNoodleShopBlip() {
  // During Mission 0 ($Intro_Passed == 0), INIT.txt drives PunkNoodles
  // long-range via RadarSprite.Love (substituted in Hook_CoordDrawRadarSprite).
  // Once finished, King of the Frosties appears here as a short-range freeroam
  // landmark blip.
  if (!g_drawNoodleShop || !IsIntroPassed()) {
    return;
  }
  EnsureNoodleSpriteLoaded();
  DrawSingleWorldBlip(kNoodleShopPos, &g_noodleSprite, g_noodleShortRange);
}

void DrawGraffitiBlip() {
  if (!g_drawGraffiti || !IsGraffitiStartAvailable()) {
    return;
  }
  EnsureGraffitiSpriteLoaded();
  DrawSingleWorldBlip(kGraffitiPos, &g_graffitiSprite, g_graffitiShortRange);
}

void __cdecl Hook_CoordDrawRadarSprite(uint32_t spriteId, float x, float y,
                                       uint32_t alpha) {
  // Keep RadarSprite.Love intact for Father Ignatius in Act 2 (cult.cs) while
  // rendering Mission 0's PunkNoodles blip with the custom noodle bowl sprite.
  if (spriteId == SPRITE_LOVE && g_drawNoodleShop && !IsIntroPassed()) {
    EnsureNoodleSpriteLoaded();
    if (g_noodleSprite.m_pTexture != nullptr) {
      DrawSpriteAtScreenPos(&g_noodleSprite, x, y, static_cast<uint8_t>(alpha));
      return;
    }
  }
  const auto origDrawRadarSprite =
      reinterpret_cast<DrawRadarSpriteFn>(ADDR_DRAW_RADAR_SPRITE);
  origDrawRadarSprite(spriteId, x, y, alpha);
}

void __cdecl Hook_DrawNorthAndBusStops(uint32_t spriteId, float x, float y,
                                       uint32_t alpha) {
  DrawBusStopBlips();
  DrawNoodleShopBlip();
  DrawGraffitiBlip();
  const auto origDrawRadarSprite =
      reinterpret_cast<DrawRadarSpriteFn>(ADDR_DRAW_RADAR_SPRITE);
  origDrawRadarSprite(spriteId, x, y, alpha);
}

bool __stdcall ShouldSkipBlip(uint32_t sprite, float dist, float worldX,
                              float worldY) {
  (void)worldY;
  if (sprite >= MAX_RADAR_SPRITE_ID) {
    return false;
  }
  if (!g_showSprites[sprite]) {
    return true;
  }
  if (sprite == SPRITE_SPRAY && IsOnMission()) {
    return false;
  }
  // Keep Pay 'n' Spray and Bomb Shop blips restricted to the currently loaded
  // island's collision so cross-island blips never clutter the minimap.
  if (sprite == SPRITE_SPRAY || sprite == SPRITE_BOMB) {
    const int32_t loadedLevel = GetLoadedCollisionLevel();
    if (loadedLevel != LEVEL_GENERIC &&
        GetLevelFromWorldX(worldX) != loadedLevel) {
      return true;
    }
  }
  if (sprite == SPRITE_SPRAY && ShouldShowSprayLongRange()) {
    return false;
  }
  if (!g_shortRangeSprites[sprite]) {
    return false;
  }
  return IsBeyondShortRange(dist);
}

__declspec(naked) void Hook_CoordSpriteDraw() {
  __asm {
    pushfd
    push eax
    push ecx
    push edx
    movzx eax, ax
    push dword ptr [ebp + 0x006ED5F0] // m_vec2DPos.y
    push dword ptr [ebp + 0x006ED5EC] // m_vec2DPos.x
    push dword ptr [esp + 0x44] // dist stored at [esp+28h] before 0x4A4610 alpha
                           // push (+4), 4 saved regs (+16), and worldY/X (+8)
    push eax
    call ShouldSkipBlip
    test al, al
    pop edx
    pop ecx
    pop eax
    jnz skip_blip
    popfd
    push ADDR_DRAW_RADAR_SPRITE_IN
    ret
  skip_blip:
    popfd
    add esp, 4                     // discard alpha pushed at 0x4A4610
    push ADDR_LOOP_NEXT_BLIP
    ret
  }
}

__declspec(naked) void Hook_Draw3dCarNullCheck() {
  __asm {
    test eax, eax
    jz skip_car_marker
    mov cx, word ptr [ebp + 0x006ED60A]
    push ADDR_DRAW3D_CAR_RESUME
    ret
  skip_car_marker:
    push ADDR_DRAW3D_NEXT_BLIP
    ret
  }
}

__declspec(naked) void Hook_Draw3dCharNullCheck() {
  __asm {
    test eax, eax
    jz skip_char_marker
    mov cx, word ptr [ebp + 0x006ED60A]
    push ADDR_DRAW3D_CHAR_RESUME
    ret
  skip_char_marker:
    push ADDR_DRAW3D_NEXT_BLIP
    ret
  }
}

__declspec(naked) void Hook_Draw3dObjNullCheck() {
  __asm {
    test eax, eax
    jz skip_obj_marker
    mov cx, word ptr [ebp + 0x006ED60A]
    push ADDR_DRAW3D_OBJ_RESUME
    ret
  skip_obj_marker:
    push ADDR_DRAW3D_NEXT_BLIP
    ret
  }
}

bool PatchCallOrJump5(uintptr_t addr, const uint8_t expected[5], uint8_t opcode,
                      uintptr_t destAddr, uint8_t origOut[5]) {
  auto *target = reinterpret_cast<uint8_t *>(addr);
  for (size_t i = 0; i < 5; ++i) {
    if (target[i] != expected[i]) {
      return false;
    }
  }

  DWORD oldProtect = 0;
  if (!VirtualProtect(target, 5, PAGE_EXECUTE_READWRITE, &oldProtect)) {
    return false;
  }

  for (size_t i = 0; i < 5; ++i) {
    origOut[i] = target[i];
  }

  const int32_t rel = static_cast<int32_t>(destAddr - (addr + 5));
  target[0] = opcode;
  *reinterpret_cast<int32_t *>(target + 1) = rel;

  VirtualProtect(target, 5, oldProtect, &oldProtect);
  FlushInstructionCache(GetCurrentProcess(), target, 5);
  return true;
}

bool PatchJmp7(uintptr_t addr, const uint8_t expected[7], uintptr_t destAddr,
               uint8_t origOut[7]) {
  auto *target = reinterpret_cast<uint8_t *>(addr);
  for (size_t i = 0; i < 7; ++i) {
    if (target[i] != expected[i]) {
      return false;
    }
  }

  DWORD oldProtect = 0;
  if (!VirtualProtect(target, 7, PAGE_EXECUTE_READWRITE, &oldProtect)) {
    return false;
  }

  for (size_t i = 0; i < 7; ++i) {
    origOut[i] = target[i];
  }

  const int32_t rel = static_cast<int32_t>(destAddr - (addr + 5));
  target[0] = 0xE9;
  *reinterpret_cast<int32_t *>(target + 1) = rel;
  target[5] = 0x90;
  target[6] = 0x90;

  VirtualProtect(target, 7, oldProtect, &oldProtect);
  FlushInstructionCache(GetCurrentProcess(), target, 7);
  return true;
}

void RestoreBytes5(uintptr_t addr, const uint8_t origBytes[5]) {
  auto *target = reinterpret_cast<uint8_t *>(addr);
  DWORD oldProtect = 0;
  if (VirtualProtect(target, 5, PAGE_EXECUTE_READWRITE, &oldProtect)) {
    for (size_t i = 0; i < 5; ++i) {
      target[i] = origBytes[i];
    }
    VirtualProtect(target, 5, oldProtect, &oldProtect);
    FlushInstructionCache(GetCurrentProcess(), target, 5);
  }
}

void RestoreBytes7(uintptr_t addr, const uint8_t origBytes[7]) {
  auto *target = reinterpret_cast<uint8_t *>(addr);
  DWORD oldProtect = 0;
  if (VirtualProtect(target, 7, PAGE_EXECUTE_READWRITE, &oldProtect)) {
    for (size_t i = 0; i < 7; ++i) {
      target[i] = origBytes[i];
    }
    VirtualProtect(target, 7, oldProtect, &oldProtect);
    FlushInstructionCache(GetCurrentProcess(), target, 7);
  }
}

void InstallHooks() {
  g_patched = PatchCallOrJump5(
      ADDR_HOOK_COORD_SPRITE_JMP, EXPECTED_PATCH_BYTES, 0xE9,
      reinterpret_cast<uintptr_t>(&Hook_CoordSpriteDraw), g_origBytes);
  g_coordDrawPatched = PatchCallOrJump5(
      ADDR_HOOK_COORD_DRAW_CALL, EXPECTED_COORD_DRAW_CALL_BYTES, 0xE8,
      reinterpret_cast<uintptr_t>(&Hook_CoordDrawRadarSprite),
      g_origCoordDrawBytes);
  g_northPatched = PatchCallOrJump5(
      ADDR_HOOK_DRAW_NORTH_CALL, EXPECTED_NORTH_CALL_BYTES, 0xE8,
      reinterpret_cast<uintptr_t>(&Hook_DrawNorthAndBusStops),
      g_origNorthBytes);
  g_draw3dCarPatched =
      PatchJmp7(ADDR_DRAW3D_CAR_MOV_CX, EXPECTED_MOV_CX_DISPLAY,
                reinterpret_cast<uintptr_t>(&Hook_Draw3dCarNullCheck),
                g_origDraw3dCarBytes);
  g_draw3dCharPatched =
      PatchJmp7(ADDR_DRAW3D_CHAR_MOV_CX, EXPECTED_MOV_CX_DISPLAY,
                reinterpret_cast<uintptr_t>(&Hook_Draw3dCharNullCheck),
                g_origDraw3dCharBytes);
  g_draw3dObjPatched =
      PatchJmp7(ADDR_DRAW3D_OBJ_MOV_CX, EXPECTED_MOV_CX_DISPLAY,
                reinterpret_cast<uintptr_t>(&Hook_Draw3dObjNullCheck),
                g_origDraw3dObjBytes);
}

void RemoveHooks() {
  if (g_patched) {
    RestoreBytes5(ADDR_HOOK_COORD_SPRITE_JMP, g_origBytes);
    g_patched = false;
  }
  if (g_coordDrawPatched) {
    RestoreBytes5(ADDR_HOOK_COORD_DRAW_CALL, g_origCoordDrawBytes);
    g_coordDrawPatched = false;
  }
  if (g_northPatched) {
    RestoreBytes5(ADDR_HOOK_DRAW_NORTH_CALL, g_origNorthBytes);
    g_northPatched = false;
  }
  if (g_draw3dCarPatched) {
    RestoreBytes7(ADDR_DRAW3D_CAR_MOV_CX, g_origDraw3dCarBytes);
    g_draw3dCarPatched = false;
  }
  if (g_draw3dCharPatched) {
    RestoreBytes7(ADDR_DRAW3D_CHAR_MOV_CX, g_origDraw3dCharBytes);
    g_draw3dCharPatched = false;
  }
  if (g_draw3dObjPatched) {
    RestoreBytes7(ADDR_DRAW3D_OBJ_MOV_CX, g_origDraw3dObjBytes);
    g_draw3dObjPatched = false;
  }
}

} // namespace

BOOL APIENTRY DllMain(HMODULE hModule, DWORD reason, LPVOID lpReserved) {
  if (reason == DLL_PROCESS_ATTACH) {
    DisableThreadLibraryCalls(hModule);
    InitDefaultsAndConfig(hModule);
    InstallHooks();
  } else if (reason == DLL_PROCESS_DETACH) {
    if (lpReserved == nullptr) {
      RemoveHooks();
    }
  }
  return TRUE;
}
