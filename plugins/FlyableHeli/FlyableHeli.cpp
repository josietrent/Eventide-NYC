// FlyableHeli.cpp - Backports Vice City CHeli/Maverick flight physics
// into GTA III v1.0 for player-flyable helicopters (Model ID 152: maverick).

#include <windows.h>

#include <cmath>
#include <cstdint>
#include <cstring>
#include <unordered_map>

namespace {

constexpr int16_t MI_MAVERICK = 152;

// GTA III v1.0 addresses
constexpr uintptr_t ADDR_FIND_PLAYER_PED = 0x4A1150;
constexpr uintptr_t ADDR_CENTITY_UPDATE_RWFRAME = 0x00474330;
constexpr uintptr_t ADDR_AUTOMOBILE_PROCESS_CONTROL = 0x531470;
constexpr uintptr_t ADDR_AUDIO_SERVICE = 0x57AA60;
constexpr uintptr_t ADDR_MUSIC_INITIALISE = 0x57CF70;
constexpr uintptr_t ADDR_VEH_POOL_PTR = 0x9430DC; // CPools::ms_pVehiclePool
constexpr uintptr_t ADDR_TIME_STEP = 0x008E2CB4; // float CTimer::ms_fTimeStep
constexpr uintptr_t ADDR_MENU_ACTIVE = 0x008F5AE9;
constexpr uintptr_t ADDR_USER_PAUSE = 0x0095CD7C;
constexpr uintptr_t ADDR_CODE_PAUSE = 0x0095CDB1;

// CEntity / CPhysical / CVehicle offsets (GTA III v1.0)
constexpr size_t OFF_ENTITY_MATRIX = 0x04;       // CMatrix (right, up, at, pos)
constexpr size_t OFF_ENTITY_RW_OBJECT = 0x4C;    // RpClump*
constexpr size_t OFF_ENTITY_STATUS_BYTE = 0x50;  // m_nType:3 | m_nStatus:5
constexpr size_t OFF_ENTITY_MODEL_INDEX = 0x5C;  // int16_t
constexpr size_t OFF_PHYSICAL_MOVE_SPEED = 0x78; // float[3]
constexpr size_t OFF_PHYSICAL_TURN_SPEED = 0x84; // float[3]
constexpr size_t OFF_VEH_DRIVER = 0x1A4;         // CPed*
constexpr size_t OFF_VEH_GAS_PEDAL = 0x1EC;      // float
constexpr size_t OFF_VEH_BRAKE_PEDAL = 0x1F0;    // float
constexpr size_t OFF_VEH_HEALTH = 0x200;         // float
constexpr size_t OFF_VEH_CLASS = 0x284;          // uint32_t

constexpr size_t OFF_POOL_OBJECTS = 0x00;
constexpr size_t OFF_POOL_BYTEMAP = 0x04;
constexpr size_t OFF_POOL_SIZE = 0x08;
constexpr size_t VEHICLE_POOL_STRIDE = 0x5A8;

constexpr uint32_t VEHICLE_AUTOMOBILE = 0;
constexpr uint32_t VEHICLE_HELI = 3;
constexpr uint8_t STATUS_WRECKED = 5;
constexpr float GRAVITY_PER_STEP = 0.008f;

struct Vec3 {
  float x;
  float y;
  float z;
};

struct RwMatrix {
  Vec3 right;
  uint32_t flags;
  Vec3 up;
  uint32_t pad1;
  Vec3 at;
  uint32_t pad2;
  Vec3 pos;
  uint32_t pad3;
};

struct HeliState {
  float rotorSpeed = 0.0f;
  float mainAngle = 0.0f;
  float tailAngle = 0.0f;
};

using FindPlayerPedFn = void *(__cdecl *)();
using UpdateRwFrameFn = void(__thiscall *)(void *self);
using AutomobileProcessControlFn = void(__thiscall *)(void *self);
using AudioServiceFn = void(__thiscall *)(void *audioMgr);
using MusicInitialiseFn = bool(__thiscall *)(void *self);

AutomobileProcessControlFn g_origAutomobileProcessControl = nullptr;
AudioServiceFn g_origAudioService = nullptr;
MusicInitialiseFn g_origMusicInitialise = nullptr;
bool g_deferredInstalled = false;
std::unordered_map<void *, HeliState> g_heliStates;

template <typename T> inline T FieldAt(const void *base, size_t offset) {
  T value{};
  std::memcpy(&value, reinterpret_cast<const uint8_t *>(base) + offset,
              sizeof(T));
  return value;
}

template <typename T> inline void SetFieldAt(void *base, size_t offset, T val) {
  std::memcpy(reinterpret_cast<uint8_t *>(base) + offset, &val, sizeof(T));
}

inline float Clamp(float v, float lo, float hi) {
  return (v < lo) ? lo : ((v > hi) ? hi : v);
}

inline bool IsKeyDown(int vk) {
  return (GetAsyncKeyState(vk) & 0x8000) != 0;
}

inline bool IsGamePaused() {
  return *reinterpret_cast<const uint8_t *>(ADDR_MENU_ACTIVE) != 0 ||
         *reinterpret_cast<const uint8_t *>(ADDR_USER_PAUSE) != 0 ||
         *reinterpret_cast<const uint8_t *>(ADDR_CODE_PAUSE) != 0;
}

bool InstallDetour(uintptr_t targetAddr, const void *hookFn, void *outOrig,
                   size_t copyLen = 5) {
  auto *target = reinterpret_cast<uint8_t *>(targetAddr);
  auto *trampoline = reinterpret_cast<uint8_t *>(VirtualAlloc(
      nullptr, 32, MEM_COMMIT | MEM_RESERVE, PAGE_EXECUTE_READWRITE));
  if (trampoline == nullptr) {
    return false;
  }

  // If another ASI already installed a 5-byte E9 JMP at targetAddr, relocate
  // its relative displacement in the trampoline so hooks chain cleanly.
  if (target[0] == 0xE9) {
    std::memcpy(trampoline, target, 5);
    int32_t rel = 0;
    std::memcpy(&rel, target + 1, 4);
    const uintptr_t dest = targetAddr + 5 + static_cast<intptr_t>(rel);
    const int32_t newRel = static_cast<int32_t>(
        dest - (reinterpret_cast<uintptr_t>(trampoline) + 5));
    std::memcpy(trampoline + 1, &newRel, 4);
    copyLen = 5;
  } else {
    std::memcpy(trampoline, target, copyLen);
    trampoline[copyLen] = 0xE9;
    const int32_t backRel = static_cast<int32_t>(
        (targetAddr + copyLen) -
        (reinterpret_cast<uintptr_t>(trampoline) + copyLen + 5));
    std::memcpy(trampoline + copyLen + 1, &backRel, 4);
  }

  DWORD oldProtect = 0;
  if (!VirtualProtect(target, copyLen, PAGE_EXECUTE_READWRITE, &oldProtect)) {
    VirtualFree(trampoline, 0, MEM_RELEASE);
    return false;
  }

  target[0] = 0xE9;
  const int32_t hookRel = static_cast<int32_t>(
      reinterpret_cast<uintptr_t>(hookFn) - (targetAddr + 5));
  std::memcpy(target + 1, &hookRel, 4);
  for (size_t i = 5; i < copyLen; ++i) {
    target[i] = 0x90;
  }

  DWORD unused = 0;
  VirtualProtect(target, copyLen, oldProtect, &unused);
  FlushInstructionCache(GetCurrentProcess(), target, copyLen);

  *reinterpret_cast<void **>(outOrig) = trampoline;
  return true;
}

void SetFrameRotationZ(void *frame, float angle) {
  // RwFrame.modelling at +0x10; rotate around local Z while preserving pos
  auto *mat = reinterpret_cast<RwMatrix *>(reinterpret_cast<uint8_t *>(frame) +
                                           0x10);
  const float c = std::cos(angle);
  const float s = std::sin(angle);
  mat->right = {c, s, 0.0f};
  mat->up = {-s, c, 0.0f};
  mat->at = {0.0f, 0.0f, 1.0f};
}

void SetFrameRotationX(void *frame, float angle) {
  auto *mat = reinterpret_cast<RwMatrix *>(reinterpret_cast<uint8_t *>(frame) +
                                           0x10);
  const float c = std::cos(angle);
  const float s = std::sin(angle);
  mat->right = {1.0f, 0.0f, 0.0f};
  mat->up = {0.0f, c, s};
  mat->at = {0.0f, -s, c};
}

void UpdateHeliRotors(void *veh, float mainAngle, float tailAngle) {
  void *clump = FieldAt<void *>(veh, OFF_ENTITY_RW_OBJECT);
  if (clump == nullptr) {
    return;
  }
  // RpClump->object.parent at +0x04 is root RwFrame*
  void *root = FieldAt<void *>(clump, 0x04);
  if (root == nullptr) {
    return;
  }

  // BFS/DFS through RwFrame child (+0x98) and next (+0x9C);
  // RwFrame+0x90 is objectList (8 bytes). GTA III NodeName plugin is at +0xAC.
  void *stack[64];
  int sp = 0;
  if (reinterpret_cast<uintptr_t>(root) >= 0x10000) {
    stack[sp++] = root;
  }
  while (sp > 0) {
    void *f = stack[--sp];
    if (reinterpret_cast<uintptr_t>(f) < 0x10000) {
      continue;
    }
    const char *name = reinterpret_cast<const char *>(f) + 0xAC;
    if (std::strncmp(name, "toprotor", 8) == 0) {
      SetFrameRotationZ(f, mainAngle);
    } else if (std::strncmp(name, "rearrotor", 9) == 0) {
      SetFrameRotationX(f, tailAngle);
    }
    void *child = FieldAt<void *>(f, 0x98);
    if (reinterpret_cast<uintptr_t>(child) >= 0x10000 && sp < 64) {
      stack[sp++] = child;
    }
    void *next = FieldAt<void *>(f, 0x9C);
    if (reinterpret_cast<uintptr_t>(next) >= 0x10000 && sp < 64) {
      stack[sp++] = next;
    }
  }

  reinterpret_cast<UpdateRwFrameFn>(ADDR_CENTITY_UPDATE_RWFRAME)(veh);
}

void ProcessHeliFlight(void *veh) {
  const uint8_t status = FieldAt<uint8_t>(veh, OFF_ENTITY_STATUS_BYTE) >> 3;
  const float health = FieldAt<float>(veh, OFF_VEH_HEALTH);
  void *driver = FieldAt<void *>(veh, OFF_VEH_DRIVER);
  void *playerPed = reinterpret_cast<FindPlayerPedFn>(ADDR_FIND_PLAYER_PED)();
  const float dt = Clamp(*reinterpret_cast<const float *>(ADDR_TIME_STEP),
                         0.05f, 3.0f);

  HeliState &st = g_heliStates[veh];
  if (status == STATUS_WRECKED || health <= 250.0f) {
    st.rotorSpeed = Clamp(st.rotorSpeed - 0.004f * dt, 0.0f, 1.0f);
    st.mainAngle += st.rotorSpeed * 0.42f * dt;
    st.tailAngle += st.rotorSpeed * 0.65f * dt;
    UpdateHeliRotors(veh, st.mainAngle, st.tailAngle);
    return;
  }

  const bool playerDriving =
      (driver != nullptr && driver == playerPed && !IsGamePaused());

  float collective = 0.0f;
  float pitchInput = 0.0f;
  float rollInput = 0.0f;
  float yawInput = 0.0f;

  if (playerDriving) {
    if (IsKeyDown('W')) collective += 1.0f;
    if (IsKeyDown('S')) collective -= 1.0f;

    if (IsKeyDown('A') || IsKeyDown('Q')) yawInput += 1.0f;
    if (IsKeyDown('D') || IsKeyDown('E')) yawInput -= 1.0f;

    if (IsKeyDown(VK_UP) || IsKeyDown(VK_NUMPAD8)) pitchInput += 1.0f;
    if (IsKeyDown(VK_DOWN) || IsKeyDown(VK_NUMPAD5)) pitchInput -= 1.0f;

    if (IsKeyDown(VK_LEFT) || IsKeyDown(VK_NUMPAD4)) rollInput -= 1.0f;
    if (IsKeyDown(VK_RIGHT) || IsKeyDown(VK_NUMPAD6)) rollInput += 1.0f;
  }

  // Spool rotors up when occupied, faster when applying collective
  if (driver != nullptr) {
    const float spoolRate = (collective > 0.0f) ? 0.012f : 0.006f;
    st.rotorSpeed = Clamp(st.rotorSpeed + spoolRate * dt, 0.0f, 1.0f);
  } else {
    st.rotorSpeed = Clamp(st.rotorSpeed - 0.003f * dt, 0.0f, 1.0f);
  }

  st.mainAngle += st.rotorSpeed * 0.48f * dt;
  st.tailAngle += st.rotorSpeed * 0.72f * dt;
  if (st.mainAngle > 62.83185f) st.mainAngle -= 62.83185f;
  if (st.tailAngle > 62.83185f) st.tailAngle -= 62.83185f;
  UpdateHeliRotors(veh, st.mainAngle, st.tailAngle);

  if (!playerDriving || st.rotorSpeed < 0.35f) {
    return;
  }

  const RwMatrix mat = FieldAt<RwMatrix>(veh, OFF_ENTITY_MATRIX);
  Vec3 move = FieldAt<Vec3>(veh, OFF_PHYSICAL_MOVE_SPEED);
  Vec3 turn = FieldAt<Vec3>(veh, OFF_PHYSICAL_TURN_SPEED);

  // Vice City MAVERICK flying handling:
  // Counteract gravity (~0.008 * dt) when hovering, plus collective thrust along
  // vehicle up vector (mat.at), so pitching/rolling converts lift into travel.
  const float liftFactor = st.rotorSpeed;
  const float baseHover = GRAVITY_PER_STEP * 0.98f * liftFactor;
  const float thrust = (baseHover + collective * 0.0065f * liftFactor) * dt;

  move.x += mat.at.x * thrust;
  move.y += mat.at.y * thrust;
  move.z += mat.at.z * thrust;

  // Air drag (fMoveRes ~ 0.992 per step)
  const float drag = std::pow(0.991f, dt);
  move.x *= drag;
  move.y *= drag;
  move.z *= drag;

  // Local angular controls (pitch around right, roll around up/fwd, yaw around at)
  const float pitchTorque = -pitchInput * 0.0038f * dt;
  const float rollTorque = rollInput * 0.0040f * dt;
  const float yawTorque = yawInput * 0.0032f * dt;

  turn.x += mat.right.x * pitchTorque + mat.up.x * rollTorque +
            mat.at.x * yawTorque;
  turn.y += mat.right.y * pitchTorque + mat.up.y * rollTorque +
            mat.at.y * yawTorque;
  turn.z += mat.right.z * pitchTorque + mat.up.z * rollTorque +
            mat.at.z * yawTorque;

  // Gentle auto-leveling stabilization (VC fPitchStab / fRollStab)
  if (pitchInput == 0.0f && rollInput == 0.0f) {
    // Cross(mat.at, {0, 0, 1}) = {mat.at.y, -mat.at.x, 0}
    turn.x += mat.at.y * 0.0028f * dt;
    turn.y += -mat.at.x * 0.0028f * dt;
  }

  // Angular damping (VC vecTurnRes)
  const float angDamp = std::pow(0.86f, dt);
  turn.x *= angDamp;
  turn.y *= angDamp;
  turn.z *= std::pow(0.91f, dt);

  SetFieldAt(veh, OFF_PHYSICAL_MOVE_SPEED, move);
  SetFieldAt(veh, OFF_PHYSICAL_TURN_SPEED, turn);
}

void __fastcall Hook_AutomobileProcessControl(void *self, uintptr_t) {
  if (FieldAt<int16_t>(self, OFF_ENTITY_MODEL_INDEX) != MI_MAVERICK) {
    g_origAutomobileProcessControl(self);
    return;
  }

  // Suppress 4-wheel car drive/brake while letting CAutomobile handle collision,
  // damage, doors, and enter/exit state.
  SetFieldAt<float>(self, OFF_VEH_GAS_PEDAL, 0.0f);
  SetFieldAt<float>(self, OFF_VEH_BRAKE_PEDAL, 0.0f);

  g_origAutomobileProcessControl(self);

  ProcessHeliFlight(self);
}

void __fastcall Hook_AudioService(void *audioMgr, uintptr_t) {
  // Temporarily present spinning Mavericks as VEHICLE_HELI (3) to cAudioManager
  // so GTA III runs ProcessHeli rotor audio instead of car engine/skid audio.
  void *swapped[16];
  size_t swappedCount = 0;

  const uintptr_t pool = *reinterpret_cast<const uintptr_t *>(ADDR_VEH_POOL_PTR);
  if (pool != 0) {
    const uintptr_t objs =
        FieldAt<uintptr_t>(reinterpret_cast<const void *>(pool), OFF_POOL_OBJECTS);
    const auto *byteMap = FieldAt<const uint8_t *>(
        reinterpret_cast<const void *>(pool), OFF_POOL_BYTEMAP);
    const int32_t poolSize =
        FieldAt<int32_t>(reinterpret_cast<const void *>(pool), OFF_POOL_SIZE);
    if (objs != 0 && byteMap != nullptr && poolSize > 0) {
      for (int32_t i = 0; i < poolSize && swappedCount < 16; ++i) {
        if ((byteMap[i] & 0x80) != 0) {
          continue;
        }
        void *veh = reinterpret_cast<void *>(
            objs + static_cast<uintptr_t>(i) * VEHICLE_POOL_STRIDE);
        if (FieldAt<int16_t>(veh, OFF_ENTITY_MODEL_INDEX) != MI_MAVERICK) {
          continue;
        }
        const auto it = g_heliStates.find(veh);
        const bool spinning =
            (it != g_heliStates.end() && it->second.rotorSpeed > 0.05f) ||
            FieldAt<void *>(veh, OFF_VEH_DRIVER) != nullptr;
        if (spinning &&
            FieldAt<uint32_t>(veh, OFF_VEH_CLASS) == VEHICLE_AUTOMOBILE) {
          SetFieldAt<uint32_t>(veh, OFF_VEH_CLASS, VEHICLE_HELI);
          swapped[swappedCount++] = veh;
        }
      }
    }
  }

  g_origAudioService(audioMgr);

  for (size_t i = 0; i < swappedCount; ++i) {
    SetFieldAt<uint32_t>(swapped[i], OFF_VEH_CLASS, VEHICLE_AUTOMOBILE);
  }
}

bool __fastcall Hook_MusicInitialise(void *self, uintptr_t) {
  const bool ok = g_origMusicInitialise(self);
  if (!g_deferredInstalled) {
    g_deferredInstalled = true;
    InstallDetour(ADDR_AUTOMOBILE_PROCESS_CONTROL,
                  &Hook_AutomobileProcessControl,
                  &g_origAutomobileProcessControl, 6);
    InstallDetour(ADDR_AUDIO_SERVICE, &Hook_AudioService, &g_origAudioService,
                  5);
  }
  return ok;
}

} // namespace

BOOL APIENTRY DllMain(HMODULE hModule, DWORD reason, LPVOID) {
  if (reason == DLL_PROCESS_ATTACH) {
    DisableThreadLibraryCalls(hModule);
    InstallDetour(ADDR_MUSIC_INITIALISE, &Hook_MusicInitialise,
                  &g_origMusicInitialise);
  }
  return TRUE;
}
