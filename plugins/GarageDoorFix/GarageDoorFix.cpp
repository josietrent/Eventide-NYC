#define WIN32_LEAN_AND_MEAN
#include <cmath>
#include <cstdint>
#include <cstring>
#include <windows.h>

namespace {

// GTA III v1.0 addresses (verified against gta3.exe)
constexpr uintptr_t ADDR_CALL_GARAGES_UPDATE =
    0x00421BD9; // call CGarages::Update
constexpr uintptr_t ADDR_GARAGES_UPDATE = 0x00427F60;
constexpr uintptr_t ADDR_GARAGES_ARRAY = 0x0072BCD0; // CGarage[32], stride 0x8C
constexpr uintptr_t ADDR_SCRIPT_SPACE = 0x0074B248;  // CTheScripts::ScriptSpace

constexpr uintptr_t ADDR_CMATRIX_UPDATE_RW = 0x004B8EC0;
constexpr uintptr_t ADDR_CENTITY_UPDATE_RWFRAME = 0x00474330;
constexpr uintptr_t ADDR_FIND_PLAYER_VEHICLE = 0x004A10C0;
constexpr uintptr_t ADDR_VEH_POOL_PTR = 0x009430DC;

constexpr size_t OFF_POOL_OBJECTS = 0x00;
constexpr size_t OFF_POOL_BYTEMAP = 0x04;
constexpr size_t OFF_POOL_SIZE = 0x08;
constexpr size_t VEH_POOL_STRIDE = 0x5A8;
constexpr size_t OFF_ENTITY_POS_X = 0x34;
constexpr size_t OFF_ENTITY_POS_Y = 0x38;
constexpr size_t OFF_ENTITY_POS_Z = 0x3C;

constexpr uint8_t EXPECTED_CALL_BYTES[5] = {0xE8, 0x82, 0x63, 0x00, 0x00};

constexpr size_t NUM_GARAGES = 32;
constexpr size_t GARAGE_STRIDE = 0x8C;

constexpr size_t OFF_GARAGE_TYPE = 0x00;
constexpr size_t OFF_GARAGE_STATE = 0x01;
constexpr size_t OFF_GARAGE_DOOR1_PTR = 0x0C;
constexpr size_t OFF_GARAGE_ROTATED_DOOR = 0x19;
constexpr size_t OFF_GARAGE_X1 = 0x1C;
constexpr size_t OFF_GARAGE_X2 = 0x20;
constexpr size_t OFF_GARAGE_Y1 = 0x24;
constexpr size_t OFF_GARAGE_Y2 = 0x28;
constexpr size_t OFF_GARAGE_Z1 = 0x2C;
constexpr size_t OFF_GARAGE_Z2 = 0x30;
constexpr size_t OFF_GARAGE_DOOR_POS = 0x34;
constexpr size_t OFF_GARAGE_DOOR_HEIGHT = 0x38;
constexpr size_t OFF_GARAGE_DOOR1_Z = 0x4C;

constexpr uint8_t GARAGE_TYPE_RESPRAY = 5;
constexpr uint8_t GARAGE_TYPE_HIDEOUT_ONE = 16;
constexpr uint8_t GARAGE_STATE_CLOSED = 0;
constexpr uint8_t GARAGE_STATE_OPEN = 1;
constexpr uint8_t GARAGE_STATE_OPENING = 3;

constexpr float MANSION_GARAGE_X1 = 1428.75f;
constexpr float MANSION_GARAGE_Y1 = -187.0f;

// Script globals pinned in utils/globals.txt
constexpr size_t VAR_IDX_SPRAY_GARAGE_COM = 5134; // $SprayGarageCOM
constexpr size_t VAR_IDX_SPRAY_GARAGE_COM_CREATED =
    5135; // $SprayGarageCOMCreated

// Staunton Newport Pay 'n' Spray (door4_garage @ 376.017, -494.612, 27.0564 in
// comNbtm.ipl)
constexpr float SPRAY_COM_X1 = 376.25f;
constexpr float SPRAY_COM_Y1 = -496.5f;
constexpr float SPRAY_COM_DOOR_Z = 27.0564f;
constexpr float SPRAY_COM_DOOR_HEIGHT = 3.195712f;

// CPlaceable / CEntity matrix offsets
constexpr size_t OFF_ENTITY_MATRIX = 0x04;
constexpr size_t OFF_MAT_RIGHT_X = 0x04;
constexpr size_t OFF_MAT_RIGHT_Y = 0x08;
constexpr size_t OFF_MAT_RIGHT_Z = 0x0C;
constexpr size_t OFF_MAT_UP_X = 0x14;
constexpr size_t OFF_MAT_UP_Y = 0x18;
constexpr size_t OFF_MAT_UP_Z = 0x1C;
constexpr size_t OFF_MAT_AT_X = 0x24;
constexpr size_t OFF_MAT_AT_Y = 0x28;
constexpr size_t OFF_MAT_AT_Z = 0x2C;
constexpr size_t OFF_MAT_POS_Z = 0x3C;

inline float &FieldF32(uint8_t *base, size_t off) {
  return *reinterpret_cast<float *>(base + off);
}

inline uint8_t &FieldU8(uint8_t *base, size_t off) {
  return *reinterpret_cast<uint8_t *>(base + off);
}

inline uintptr_t &FieldPtr(uint8_t *base, size_t off) {
  return *reinterpret_cast<uintptr_t *>(base + off);
}

void FixStauntonPayNSpray() {
  const auto *scriptSpace =
      reinterpret_cast<const int32_t *>(ADDR_SCRIPT_SPACE);
  const int32_t created = scriptSpace[VAR_IDX_SPRAY_GARAGE_COM_CREATED];
  const int32_t targetIdx = scriptSpace[VAR_IDX_SPRAY_GARAGE_COM];
  const bool hasTargetIdx = (created == 1) && (targetIdx >= 0) &&
                            (targetIdx < static_cast<int32_t>(NUM_GARAGES));

  auto *const garages = reinterpret_cast<uint8_t *>(ADDR_GARAGES_ARRAY);
  for (size_t idx = 0; idx < NUM_GARAGES; ++idx) {
    uint8_t *const garage = garages + idx * GARAGE_STRIDE;
    if (FieldU8(garage, OFF_GARAGE_TYPE) != GARAGE_TYPE_RESPRAY)
      continue;
    if (FieldF32(garage, OFF_GARAGE_X1) != SPRAY_COM_X1 ||
        FieldF32(garage, OFF_GARAGE_Y1) != SPRAY_COM_Y1) {
      continue;
    }

    if (hasTargetIdx && static_cast<int32_t>(idx) != targetIdx) {
      // Clear orphaned duplicate slot created before $SprayGarageCOM tracking
      FieldU8(garage, OFF_GARAGE_TYPE) = 0;
      FieldPtr(garage, OFF_GARAGE_DOOR1_PTR) = 0;
      FieldU8(garage, OFF_GARAGE_ROTATED_DOOR) = 0;
      continue;
    }

    // Enforce vertical roll-up door parameters even when Garage.Create ran from
    // Portland
    FieldU8(garage, OFF_GARAGE_ROTATED_DOOR) = 0;
    FieldF32(garage, OFF_GARAGE_DOOR_HEIGHT) = SPRAY_COM_DOOR_HEIGHT;
    FieldF32(garage, OFF_GARAGE_DOOR1_Z) = SPRAY_COM_DOOR_Z;

    const uint8_t state = FieldU8(garage, OFF_GARAGE_STATE);
    float &doorPos = FieldF32(garage, OFF_GARAGE_DOOR_POS);
    if (state == GARAGE_STATE_CLOSED) {
      doorPos = 0.0f;
    } else if (state == GARAGE_STATE_OPEN) {
      doorPos = SPRAY_COM_DOOR_HEIGHT;
    } else {
      if (doorPos < 0.0f)
        doorPos = 0.0f;
      else if (doorPos > SPRAY_COM_DOOR_HEIGHT)
        doorPos = SPRAY_COM_DOOR_HEIGHT;
    }

    auto *const door =
        reinterpret_cast<uint8_t *>(FieldPtr(garage, OFF_GARAGE_DOOR1_PTR));
    if (door != nullptr) {
      const float expectedZ = SPRAY_COM_DOOR_Z + doorPos;
      const bool rotDirty = FieldF32(door, OFF_MAT_RIGHT_X) != 1.0f ||
                            FieldF32(door, OFF_MAT_RIGHT_Y) != 0.0f ||
                            FieldF32(door, OFF_MAT_RIGHT_Z) != 0.0f ||
                            FieldF32(door, OFF_MAT_UP_X) != 0.0f ||
                            FieldF32(door, OFF_MAT_UP_Y) != 1.0f ||
                            FieldF32(door, OFF_MAT_UP_Z) != 0.0f ||
                            FieldF32(door, OFF_MAT_AT_X) != 0.0f ||
                            FieldF32(door, OFF_MAT_AT_Y) != 0.0f ||
                            FieldF32(door, OFF_MAT_AT_Z) != 1.0f;
      const bool zDirty =
          std::fabs(FieldF32(door, OFF_MAT_POS_Z) - expectedZ) > 0.001f;

      if (rotDirty || zDirty) {
        FieldF32(door, OFF_MAT_RIGHT_X) = 1.0f;
        FieldF32(door, OFF_MAT_RIGHT_Y) = 0.0f;
        FieldF32(door, OFF_MAT_RIGHT_Z) = 0.0f;
        FieldF32(door, OFF_MAT_UP_X) = 0.0f;
        FieldF32(door, OFF_MAT_UP_Y) = 1.0f;
        FieldF32(door, OFF_MAT_UP_Z) = 0.0f;
        FieldF32(door, OFF_MAT_AT_X) = 0.0f;
        FieldF32(door, OFF_MAT_AT_Y) = 0.0f;
        FieldF32(door, OFF_MAT_AT_Z) = 1.0f;
        FieldF32(door, OFF_MAT_POS_Z) = expectedZ;

        reinterpret_cast<void(__thiscall *)(void *)>(ADDR_CMATRIX_UPDATE_RW)(
            door + OFF_ENTITY_MATRIX);
        reinterpret_cast<void(__thiscall *)(void *)>(
            ADDR_CENTITY_UPDATE_RWFRAME)(door);
      }
    }
  }
}

bool IsOtherCarInsideBox(float x1, float x2, float y1, float y2, float z1,
                           float z2, const void *excludeVeh) {
  const uintptr_t pool = *reinterpret_cast<const uintptr_t *>(ADDR_VEH_POOL_PTR);
  if (!pool)
    return false;
  const uintptr_t objectsBase =
      *reinterpret_cast<const uintptr_t *>(pool + OFF_POOL_OBJECTS);
  const uint8_t *byteMap =
      *reinterpret_cast<const uint8_t *const *>(pool + OFF_POOL_BYTEMAP);
  const int32_t poolSize =
      *reinterpret_cast<const int32_t *>(pool + OFF_POOL_SIZE);
  if (!objectsBase || !byteMap || poolSize <= 0)
    return false;

  const float minX = (x1 < x2 ? x1 : x2) - 0.5f;
  const float maxX = (x1 > x2 ? x1 : x2) + 0.5f;
  const float minY = (y1 < y2 ? y1 : y2) - 0.5f;
  const float maxY = (y1 > y2 ? y1 : y2) + 0.5f;
  const float minZ = (z1 < z2 ? z1 : z2) - 0.5f;
  const float maxZ = (z1 > z2 ? z1 : z2) + 0.5f;

  for (int32_t i = 0; i < poolSize; ++i) {
    if ((byteMap[i] & 0x80) != 0)
      continue;
    const void *veh =
        reinterpret_cast<const void *>(objectsBase + i * VEH_POOL_STRIDE);
    if (veh == excludeVeh)
      continue;
    const float vx =
        *reinterpret_cast<const float *>(reinterpret_cast<uintptr_t>(veh) +
                                         OFF_ENTITY_POS_X);
    const float vy =
        *reinterpret_cast<const float *>(reinterpret_cast<uintptr_t>(veh) +
                                         OFF_ENTITY_POS_Y);
    const float vz =
        *reinterpret_cast<const float *>(reinterpret_cast<uintptr_t>(veh) +
                                         OFF_ENTITY_POS_Z);
    if (vx >= minX && vx <= maxX && vy >= minY && vy <= maxY && vz >= minZ &&
        vz <= maxZ) {
      return true;
    }
  }
  return false;
}

bool IsPointInsideBox(float px, float py, float pz, float x1, float x2,
                      float y1, float y2, float z1, float z2) {
  const float minX = x1 < x2 ? x1 : x2;
  const float maxX = x1 > x2 ? x1 : x2;
  const float minY = y1 < y2 ? y1 : y2;
  const float maxY = y1 > y2 ? y1 : y2;
  const float minZ = z1 < z2 ? z1 : z2;
  const float maxZ = z1 > z2 ? z1 : z2;
  return px >= minX && px <= maxX && py >= minY && py <= maxY && pz >= minZ &&
         pz <= maxZ;
}

uint8_t *FindMansionGarage() {
  auto *const garages = reinterpret_cast<uint8_t *>(ADDR_GARAGES_ARRAY);
  for (size_t idx = 0; idx < NUM_GARAGES; ++idx) {
    uint8_t *const garage = garages + idx * GARAGE_STRIDE;
    if (FieldU8(garage, OFF_GARAGE_TYPE) == GARAGE_TYPE_HIDEOUT_ONE &&
        FieldF32(garage, OFF_GARAGE_X1) == MANSION_GARAGE_X1 &&
        FieldF32(garage, OFF_GARAGE_Y1) == MANSION_GARAGE_Y1) {
      return garage;
    }
  }
  return nullptr;
}

void __cdecl HookedGaragesUpdate() {
  FixStauntonPayNSpray();
  uint8_t *const mansionGarage = FindMansionGarage();

  reinterpret_cast<void(__cdecl *)()>(ADDR_GARAGES_UPDATE)();

  if (mansionGarage != nullptr) {
    const uint8_t state = FieldU8(mansionGarage, OFF_GARAGE_STATE);
    if (state == GARAGE_STATE_OPENING || state == GARAGE_STATE_OPEN) {
      using FindPlayerVehFn = void *(__cdecl *)();
      const void *playerVeh =
          reinterpret_cast<FindPlayerVehFn>(ADDR_FIND_PLAYER_VEHICLE)();
      if (playerVeh != nullptr) {
        const float x1 = FieldF32(mansionGarage, OFF_GARAGE_X1);
        const float x2 = FieldF32(mansionGarage, OFF_GARAGE_X2);
        const float y1 = FieldF32(mansionGarage, OFF_GARAGE_Y1);
        const float y2 = FieldF32(mansionGarage, OFF_GARAGE_Y2);
        const float z1 = FieldF32(mansionGarage, OFF_GARAGE_Z1);
        const float z2 = FieldF32(mansionGarage, OFF_GARAGE_Z2);
        const float px = *reinterpret_cast<const float *>(
            reinterpret_cast<uintptr_t>(playerVeh) + OFF_ENTITY_POS_X);
        const float py = *reinterpret_cast<const float *>(
            reinterpret_cast<uintptr_t>(playerVeh) + OFF_ENTITY_POS_Y);
        const float pz = *reinterpret_cast<const float *>(
            reinterpret_cast<uintptr_t>(playerVeh) + OFF_ENTITY_POS_Z);

        // If player is driving a car from outside and another car is already inside,
        // keep the door shut so a second car cannot enter.
        if (!IsPointInsideBox(px, py, pz, x1, x2, y1, y2, z1, z2) &&
            IsOtherCarInsideBox(x1, x2, y1, y2, z1, z2, playerVeh)) {
          FieldU8(mansionGarage, OFF_GARAGE_STATE) = GARAGE_STATE_CLOSED;
          FieldF32(mansionGarage, OFF_GARAGE_DOOR_POS) = 0.0f;
          auto *const door = reinterpret_cast<uint8_t *>(
              FieldPtr(mansionGarage, OFF_GARAGE_DOOR1_PTR));
          if (door != nullptr) {
            FieldF32(door, OFF_MAT_POS_Z) =
                FieldF32(mansionGarage, OFF_GARAGE_DOOR1_Z);
            reinterpret_cast<void(__thiscall *)(void *)>(
                ADDR_CMATRIX_UPDATE_RW)(door + OFF_ENTITY_MATRIX);
            reinterpret_cast<void(__thiscall *)(void *)>(
                ADDR_CENTITY_UPDATE_RWFRAME)(door);
          }
        }
      }
    }
  }
}

bool InstallHook() {
  auto *const callSite = reinterpret_cast<uint8_t *>(ADDR_CALL_GARAGES_UPDATE);
  if (std::memcmp(callSite, EXPECTED_CALL_BYTES, sizeof(EXPECTED_CALL_BYTES)) !=
      0) {
    return false;
  }

  DWORD oldProtect = 0;
  if (!VirtualProtect(callSite, 5, PAGE_EXECUTE_READWRITE, &oldProtect)) {
    return false;
  }

  const int32_t relTarget =
      static_cast<int32_t>(reinterpret_cast<uintptr_t>(&HookedGaragesUpdate) -
                           (ADDR_CALL_GARAGES_UPDATE + 5));
  callSite[0] = 0xE8;
  std::memcpy(callSite + 1, &relTarget, sizeof(relTarget));

  VirtualProtect(callSite, 5, oldProtect, &oldProtect);
  FlushInstructionCache(GetCurrentProcess(), callSite, 5);
  return true;
}

} // namespace

BOOL APIENTRY DllMain(HMODULE hModule, DWORD reason, LPVOID /*lpReserved*/) {
  if (reason == DLL_PROCESS_ATTACH) {
    DisableThreadLibraryCalls(hModule);
    InstallHook();
  }
  return TRUE;
}
