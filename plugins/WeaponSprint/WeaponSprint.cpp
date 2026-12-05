#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <windows.h>

namespace {

// GTA III v1.0 memory addresses (verified against gta3.exe)
// Animation association table in .data:
//   player2armed (index 2 / ANIM_STD_RUNFAST): 0x005EB264
//   playerBBBat  (index 2 / ANIM_STD_RUNFAST): 0x005EB278
//   "SPRINT_civi" string in .data:             0x005EB1B8
constexpr uintptr_t ADDR_ANIM_PLAYER2ARMED_SPRINT = 0x005EB264;
constexpr uintptr_t ADDR_ANIM_PLAYERBBBAT_SPRINT = 0x005EB278;
constexpr uintptr_t ADDR_STR_SPRINT_CIVI = 0x005EB1B8;

// Vtable / function / global addresses (verified against gta3.exe v1.0)
constexpr uintptr_t ADDR_VTABLE_PLAYER_PROCESS_CONTROL = 0x005FA520;
constexpr uintptr_t ADDR_PLAYER_PROCESS_CONTROL = 0x004EFD90;
constexpr uintptr_t ADDR_RESTORE_PREVIOUS_STATE = 0x004C5E30;
constexpr uintptr_t ADDR_HOOK_ACCEL_LIMIT =
    0x004C7E30; // 6 bytes: fmul ds:[008E2CB4h]
constexpr uintptr_t ADDR_HOOK_FALL_CHECK =
    0x004CC131; // 6 bytes: fld dword ptr [ebx+80h]
constexpr uintptr_t ADDR_HOOK_ZELDA_LAND_ZERO =
    0x004F16E5; // 10 bytes: mov dword ptr [esi+544h], 0
constexpr uintptr_t ADDR_HOOK_1ST_LAND_ZERO =
    0x004F1BB3; // 10 bytes: mov dword ptr [ebp+544h], 0
constexpr uintptr_t ADDR_COLLISION_LAND_OK = 0x004CC27B;
constexpr uintptr_t ADDR_FIND_PLAYER_PED = 0x004A1150;
constexpr uintptr_t ADDR_GET_ANIM_ASSOC = 0x004055C0;
constexpr uintptr_t ADDR_TIME_STEP = 0x008E2CB4; // float CTimer::ms_fTimeStep
constexpr uintptr_t ADDR_PLAYER_WB_STATE = 0x009413C8; // 0 = WBSTATE_PLAYING
constexpr uintptr_t ADDR_USER_PAUSE = 0x0095CD7C; // uint8_t CTimer::m_UserPause
constexpr uintptr_t ADDR_CODE_PAUSE = 0x0095CDB1; // uint8_t CTimer::m_CodePause

// CPed / CPlayerPed offsets (verified against gta3.exe v1.0)
constexpr size_t OFF_PED_CLUMP = 0x4C;           // RpClump*
constexpr size_t OFF_PHYSICAL_MOVE_SPEED = 0x78; // float[3]
constexpr size_t OFF_PED_FLAGS_154 = 0x154;      // bit 0 = bIsStanding
constexpr size_t OFF_PED_FLAGS_155 =
    0x155; // 0x08 Air, 0x10 Landing, 0x40 Water
constexpr size_t OFF_PED_ANIM_MOVE_DELTA = 0x1DC; // float[2]
constexpr size_t OFF_PED_STATE = 0x224;           // uint32_t
constexpr size_t OFF_PED_MOVE_STATE = 0x22C;      // 4 = PEDMOVE_SPRINT
constexpr size_t OFF_PED_HEALTH = 0x2C0;          // float
constexpr size_t OFF_PED_IN_VEHICLE = 0x314;      // uint8_t
constexpr size_t OFF_PLAYER_MOVE_SPEED = 0x544;   // float (0..2.5)
constexpr size_t OFF_PLAYER_ADRENALINE = 0x57C;   // uint8_t

// CAnimBlendAssociation offsets (verified against gta3.exe v1.0)
constexpr size_t OFF_ASSOC_BLEND_AMOUNT = 0x18; // float
constexpr size_t OFF_ASSOC_BLEND_DELTA = 0x1C;  // float
constexpr size_t OFF_ASSOC_SPEED = 0x24;        // float
constexpr size_t OFF_ASSOC_FLAGS = 0x30;        // uint32_t

constexpr uint8_t PED_FLAG_155_IN_AIR = 0x08;
constexpr uint8_t PED_FLAG_155_LANDING = 0x10;
constexpr uint8_t PED_FLAG_155_IN_WATER = 0x40;
constexpr uint32_t ASSOC_FLAG_DELETE_ON_ZERO = 0x04;

// Std animation group indices: 0 = walk, 1 = run, 2 = sprint (RUNFAST), 3 =
// runstop, 4 = idle
constexpr int32_t ANIM_STD_RUNFAST = 2;
constexpr int32_t LAND_ANIM_IDS[] = {0x99, 0x9A, 0xA8};
constexpr uint32_t PEDMOVE_SPRINT = 4;
constexpr uint32_t PEDSTATE_IDLE = 1;
constexpr uint32_t PEDSTATE_JUMP = 0x23;
constexpr uint32_t PEDSTATE_DIE = 48;
constexpr uint32_t PEDSTATE_DEAD = 49;
constexpr uint8_t WBSTATE_PLAYING = 0;

constexpr uint8_t EXPECTED_ACCEL_LIMIT_BYTES[6] = {0xD8, 0x0D, 0xB4,
                                                   0x2C, 0x8E, 0x00};
constexpr uint8_t EXPECTED_FALL_CHECK_BYTES[6] = {0xD9, 0x83, 0x80,
                                                  0x00, 0x00, 0x00};
constexpr uint8_t EXPECTED_ZELDA_LAND_ZERO_BYTES[10] = {
    0xC7, 0x86, 0x44, 0x05, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00};
constexpr uint8_t EXPECTED_1ST_LAND_ZERO_BYTES[10] = {
    0xC7, 0x85, 0x44, 0x05, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00};

// Exponential sprint tuning:
// Holds vanilla 1.0x sprint for RAMP_DELAY_S (2.5s), then ramps
// mult(t) = min(4.0, exp(RAMP_K * (t - RAMP_DELAY_S))) over RAMP_DURATION_S
// (3.0s), reaching 4.0x after 5.5s of sustained sprinting. Animation playback
// rate is capped at 2.5x (~4.48s into the run).
constexpr float MAX_SPEED_MULT = 4.0f;
constexpr float MAX_ANIM_MULT = 2.5f;
constexpr float RAMP_DELAY_S = 2.5f;
constexpr float RAMP_DURATION_S = 3.0f;
constexpr float MAX_SPRINT_TIME_S = RAMP_DELAY_S + RAMP_DURATION_S;
constexpr float RAMP_DECAY_RATE = 5.0f;
constexpr float AIR_DECAY_RATE = 0.5f;
constexpr float MIN_SPRINT_INPUT = 0.25f;
// Vanilla SPRINT_civi speed is ~9.456 m/s (0.1891 units per 50 Hz physics tick)
constexpr float VANILLA_SPRINT_SPEED_PER_TICK = 9.4562f / 50.0f;
// Suppress fall-slam damage & tripping on curbs/small hills while
// boosted-sprinting unless downward velocity exceeds a ~10m vertical drop
// (-0.40 units/tick).
constexpr float SAFE_SPRINT_LANDING_VZ = -0.40f;

using FindPlayerPedFn = void *(__cdecl *)();
using GetAnimAssocFn = void *(__cdecl *)(void *clump, int32_t animId);
using PlayerProcessControlFn = void(__thiscall *)(void *self);
using RestorePreviousStateFn = void(__thiscall *)(void *self);

bool g_enableSuperSprint = true;
bool g_enableBunnyHop = true;
PlayerProcessControlFn g_origPlayerProcessControl = nullptr;
float g_sprintTime = 0.0f;
float g_speedMult = 1.0f;
float g_animMult = 1.0f;
float g_lastAppliedAnimMult = 1.0f;
void *g_activeSprintPed = nullptr;
float g_activeAccelScale = 1.0f;
bool g_bunnyMomentumActive = false;
float g_bunnyMinHorizSpeed = 0.0f;

void LoadIniConfig(HMODULE hModule) {
  char iniPath[MAX_PATH] = {};
  const DWORD len = GetModuleFileNameA(hModule, iniPath, MAX_PATH);
  bool resolved = false;
  if (len > 0 && len < MAX_PATH) {
    char *lastSlash = std::strrchr(iniPath, '\\');
    char *lastFwd = std::strrchr(iniPath, '/');
    char *sep =
        (lastFwd && (!lastSlash || lastFwd > lastSlash)) ? lastFwd : lastSlash;
    if (sep) {
      constexpr char kIniName[] = "WeaponSprint.ini";
      const size_t dirLen = static_cast<size_t>((sep - iniPath) + 1);
      if (dirLen + sizeof(kIniName) <= MAX_PATH) {
        std::memcpy(sep + 1, kIniName, sizeof(kIniName));
        resolved = true;
      }
    }
  }
  const char *path = resolved ? iniPath : "WeaponSprint.ini";
  g_enableSuperSprint =
      GetPrivateProfileIntA("General", "SuperSprint", 1, path) != 0;
  g_enableBunnyHop = GetPrivateProfileIntA("General", "BunnyHop", 1, path) != 0;
}

void *GetPlayerPed() {
  return reinterpret_cast<FindPlayerPedFn>(ADDR_FIND_PLAYER_PED)();
}

void *GetAnimAssociation(void *clump, int32_t animId) {
  if (!clump)
    return nullptr;
  return reinterpret_cast<GetAnimAssocFn>(ADDR_GET_ANIM_ASSOC)(clump, animId);
}

bool IsGamePlaying() {
  const auto userPause = *reinterpret_cast<const uint8_t *>(ADDR_USER_PAUSE);
  const auto codePause = *reinterpret_cast<const uint8_t *>(ADDR_CODE_PAUSE);
  const auto wbState = *reinterpret_cast<const uint8_t *>(ADDR_PLAYER_WB_STATE);
  return userPause == 0 && codePause == 0 && wbState == WBSTATE_PLAYING;
}

bool IsPedAliveOnFoot(const uint8_t *pedBytes) {
  if (!pedBytes)
    return false;
  if (*reinterpret_cast<const uint8_t *>(pedBytes + OFF_PED_IN_VEHICLE) != 0)
    return false;
  if (*reinterpret_cast<const float *>(pedBytes + OFF_PED_HEALTH) <= 0.0f)
    return false;
  const uint32_t pedState =
      *reinterpret_cast<const uint32_t *>(pedBytes + OFF_PED_STATE);
  return pedState != PEDSTATE_DIE && pedState != PEDSTATE_DEAD;
}

float ComputeSprintMult(float sprintTime) {
  const float rampElapsed = sprintTime - RAMP_DELAY_S;
  if (rampElapsed <= 0.0f)
    return 1.0f;
  const float k = std::log(MAX_SPEED_MULT) / RAMP_DURATION_S;
  return std::min(MAX_SPEED_MULT, std::exp(k * rampElapsed));
}

void ResetSprintState(uint8_t *pedBytes) {
  g_sprintTime = 0.0f;
  g_speedMult = 1.0f;
  g_animMult = 1.0f;
  g_lastAppliedAnimMult = 1.0f;
  g_activeSprintPed = nullptr;
  g_activeAccelScale = 1.0f;
  g_bunnyMomentumActive = false;
  g_bunnyMinHorizSpeed = 0.0f;

  if (pedBytes) {
    void *clump = *reinterpret_cast<void **>(pedBytes + OFF_PED_CLUMP);
    void *assoc = GetAnimAssociation(clump, ANIM_STD_RUNFAST);
    if (assoc) {
      const bool adrenaline = *reinterpret_cast<const uint8_t *>(
                                  pedBytes + OFF_PLAYER_ADRENALINE) != 0;
      *reinterpret_cast<float *>(reinterpret_cast<uint8_t *>(assoc) +
                                 OFF_ASSOC_SPEED) = adrenaline ? 2.0f : 1.0f;
    }
  }
}

void ClearLandingStateForBunnyHop(uint8_t *pedBytes) {
  auto *flags155 = pedBytes + OFF_PED_FLAGS_155;
  *flags155 = static_cast<uint8_t>(*flags155 & ~PED_FLAG_155_LANDING);

  auto *pedState = reinterpret_cast<uint32_t *>(pedBytes + OFF_PED_STATE);
  if (*pedState == PEDSTATE_JUMP) {
    reinterpret_cast<RestorePreviousStateFn>(ADDR_RESTORE_PREVIOUS_STATE)(
        pedBytes);
    if (*pedState == PEDSTATE_JUMP) {
      *pedState = PEDSTATE_IDLE;
    }
  }

  void *clump = *reinterpret_cast<void **>(pedBytes + OFF_PED_CLUMP);
  for (int32_t animId : LAND_ANIM_IDS) {
    void *assoc = GetAnimAssociation(clump, animId);
    if (assoc) {
      auto *assocBytes = reinterpret_cast<uint8_t *>(assoc);
      *reinterpret_cast<float *>(assocBytes + OFF_ASSOC_BLEND_DELTA) = -8.0f;
      *reinterpret_cast<uint32_t *>(assocBytes + OFF_ASSOC_FLAGS) |=
          ASSOC_FLAG_DELETE_ON_ZERO;
    }
  }
}

void __stdcall HandleLandingMoveSpeed(void *ped) {
  auto *pedBytes = reinterpret_cast<uint8_t *>(ped);
  if (!g_enableBunnyHop || !ped || ped != GetPlayerPed() || !IsGamePlaying() ||
      !IsPedAliveOnFoot(pedBytes)) {
    if (pedBytes) {
      *reinterpret_cast<float *>(pedBytes + OFF_PLAYER_MOVE_SPEED) = 0.0f;
    }
    return;
  }

  auto *moveSpeed = reinterpret_cast<float *>(pedBytes + OFF_PLAYER_MOVE_SPEED);
  if (*moveSpeed <= MIN_SPRINT_INPUT) {
    *moveSpeed = 0.0f;
    return;
  }

  ClearLandingStateForBunnyHop(pedBytes);
}

// Hook at 0x004F16E5 (10 bytes: mov dword ptr [esi+544h], 0) in
// PlayerControlZelda. esi = CPlayerPed*. Replaces vanilla landing speed wipe
// with BunnyHop check.
__declspec(naked) void Hook_ZeldaLandZero() {
  __asm {
    pushfd
    push eax
    push ecx
    push edx
    push esi
    call HandleLandingMoveSpeed
    pop edx
    pop ecx
    pop eax
    popfd
    ret
  }
}

// Hook at 0x004F1BB3 (10 bytes: mov dword ptr [ebp+544h], 0) in
// PlayerControl1stPersonRunAround. ebp = CPlayerPed*.
__declspec(naked) void Hook_1stPersonLandZero() {
  __asm {
    pushfd
    push eax
    push ecx
    push edx
    push ebp
    call HandleLandingMoveSpeed
    pop edx
    pop ecx
    pop eax
    popfd
    ret
  }
}

bool __stdcall ShouldSuppressSprintFall(void *ped) {
  if (!g_enableSuperSprint || !ped || ped != GetPlayerPed())
    return false;
  const auto *pedBytes = reinterpret_cast<const uint8_t *>(ped);
  if (!IsGamePlaying() || !IsPedAliveOnFoot(pedBytes))
    return false;

  const auto *vel =
      reinterpret_cast<const float *>(pedBytes + OFF_PHYSICAL_MOVE_SPEED);
  const float horizSq = vel[0] * vel[0] + vel[1] * vel[1];
  constexpr float boostedCapSq = (VANILLA_SPRINT_SPEED_PER_TICK * 1.15f) *
                                 (VANILLA_SPRINT_SPEED_PER_TICK * 1.15f);
  if (g_speedMult <= 1.01f && horizSq <= boostedCapSq)
    return false;

  // GTA III's landing impact check sums (vx^2 + vy^2 + vz^2) and cubes/squares
  // damage when vz >= -0.2f. Fast sprint speed makes stepping off small curbs
  // or hills lethal; suppress fall-slam damage & tripping unless genuinely
  // falling fast.
  return vel[2] > SAFE_SPRINT_LANDING_VZ;
}

// Hook at 0x004CC131 (6 bytes: fld dword ptr [ebx+80h]) inside
// CPed::ProcessEntityCollision. On entry FPU stack holds two 0.0f values
// (from 0x004CC127/0x004CC129). Must preserve all non-scratch state cleanly.
__declspec(naked) void Hook_SprintFallCheck() {
  __asm {
    fcompp
    push eax
    push ecx
    push edx
    push ebx
    call ShouldSuppressSprintFall
    test al, al
    pop edx
    pop ecx
    pop eax
    jz normal_fall_check
    add esp, 4
    push ADDR_COLLISION_LAND_OK
    ret
  normal_fall_check:
    fldz
    fldz
    fld dword ptr [ebx + 0x80]
    ret
  }
}

// Hook at 0x004C7E30 (6 bytes: fmul dword ptr ds:[008E2CB4h])
// ebx = CPed*, st(0) = ground acceleration step limit.
// Must preserve all GPRs and leave net FPU stack depth unchanged.
// Load ADDR_TIME_STEP as an immediate address rather than [ADDR_TIME_STEP],
// because MSVC inline asm treats a constexpr symbol inside brackets as a
// memory read from .rdata instead of dereferencing 0x008E2CB4.
__declspec(naked) void Hook_ScaleAccelLimit() {
  __asm {
    push eax
    mov eax, ADDR_TIME_STEP
    fmul dword ptr [eax]
    pop eax
    cmp dword ptr [g_activeSprintPed], 0
    je accel_done
    cmp ebx, dword ptr [g_activeSprintPed]
    jne accel_done
    fmul dword ptr [g_activeAccelScale]
  accel_done:
    ret
  }
}

void __fastcall Hook_PlayerProcessControl(void *ped, void * /*edx*/) {
  auto *pedBytes = reinterpret_cast<uint8_t *>(ped);
  const bool isLocalPlayer = ped && ped == GetPlayerPed();

  if (!isLocalPlayer || !g_origPlayerProcessControl) {
    if (g_origPlayerProcessControl)
      g_origPlayerProcessControl(ped);
    return;
  }

  if (!IsGamePlaying() || !IsPedAliveOnFoot(pedBytes)) {
    ResetSprintState(pedBytes);
    g_origPlayerProcessControl(ped);
    return;
  }

  void *clump = *reinterpret_cast<void **>(pedBytes + OFF_PED_CLUMP);
  void *preAssoc = GetAnimAssociation(clump, ANIM_STD_RUNFAST);
  const uint32_t prePedState =
      *reinterpret_cast<const uint32_t *>(pedBytes + OFF_PED_STATE);
  const uint32_t preMoveState =
      *reinterpret_cast<const uint32_t *>(pedBytes + OFF_PED_MOVE_STATE);
  const uint8_t preFlags155 =
      *reinterpret_cast<const uint8_t *>(pedBytes + OFF_PED_FLAGS_155);
  const float preInputSpeed =
      *reinterpret_cast<const float *>(pedBytes + OFF_PLAYER_MOVE_SPEED);
  const bool preAdrenaline =
      *reinterpret_cast<const uint8_t *>(pedBytes + OFF_PLAYER_ADRENALINE) != 0;
  const bool preStanding =
      (*reinterpret_cast<const uint8_t *>(pedBytes + OFF_PED_FLAGS_154) &
       0x01) != 0;

  if (g_enableBunnyHop && prePedState == PEDSTATE_JUMP &&
      (preFlags155 & PED_FLAG_155_IN_AIR) == 0 &&
      (preFlags155 & PED_FLAG_155_LANDING) != 0 &&
      preInputSpeed > MIN_SPRINT_INPUT) {
    ClearLandingStateForBunnyHop(pedBytes);
  }

  const float targetSpeedMult =
      g_enableSuperSprint
          ? (preAdrenaline ? std::min(MAX_SPEED_MULT, 2.0f * g_speedMult)
                           : g_speedMult)
          : (preAdrenaline ? 2.0f : 1.0f);

  const auto *vel =
      reinterpret_cast<const float *>(pedBytes + OFF_PHYSICAL_MOVE_SPEED);
  const float horizSpeed = std::sqrt(vel[0] * vel[0] + vel[1] * vel[1]);

  if (g_enableBunnyHop && preStanding && preMoveState == PEDMOVE_SPRINT &&
      preInputSpeed > MIN_SPRINT_INPUT) {
    g_bunnyMomentumActive = true;
    const float maxCap =
        VANILLA_SPRINT_SPEED_PER_TICK *
        (g_enableSuperSprint ? MAX_SPEED_MULT : (preAdrenaline ? 2.0f : 1.0f));
    const float desiredFloor = VANILLA_SPRINT_SPEED_PER_TICK * targetSpeedMult;
    g_bunnyMinHorizSpeed =
        std::min(maxCap, std::max(g_bunnyMinHorizSpeed,
                                  std::max(horizSpeed, desiredFloor)));
  }

  if (g_enableSuperSprint) {
    // RpAnimBlendClumpUpdateAnimations already scaled m_vecAnimMoveDelta by
    // g_lastAppliedAnimMult (capped at 2.5x). Apply the residual factor so
    // horizontal velocity reaches targetSpeedMult (up to 4.0x) without speeding
    // up legs beyond 2.5x.
    if (preAssoc && preMoveState == PEDMOVE_SPRINT &&
        preInputSpeed > MIN_SPRINT_INPUT && targetSpeedMult > 1.0f) {
      auto *assocBytes = reinterpret_cast<uint8_t *>(preAssoc);
      const float blendAmount =
          *reinterpret_cast<const float *>(assocBytes + OFF_ASSOC_BLEND_AMOUNT);
      const float blendDelta =
          *reinterpret_cast<const float *>(assocBytes + OFF_ASSOC_BLEND_DELTA);
      if (blendAmount > 0.05f &&
          (blendDelta >= 0.0f ||
           (g_enableBunnyHop && prePedState == PEDSTATE_JUMP))) {
        const float baseAnim = std::max(1.0f, g_lastAppliedAnimMult);
        const float ratio = std::max(1.0f, targetSpeedMult / baseAnim);
        const float weight = std::min(1.0f, std::max(0.0f, blendAmount));
        const float extraScale = 1.0f + weight * (ratio - 1.0f);
        if (extraScale > 1.0001f) {
          auto *delta =
              reinterpret_cast<float *>(pedBytes + OFF_PED_ANIM_MOVE_DELTA);
          delta[0] *= extraScale;
          delta[1] *= extraScale;
        }
      }
    }

    // Allow ground acceleration & braking to scale with speed so steering and
    // stopping at up to 4.0x do not slide like ice.
    const float speedRatio = horizSpeed / VANILLA_SPRINT_SPEED_PER_TICK;
    const float accelScale =
        std::min(MAX_SPEED_MULT, std::max(targetSpeedMult, speedRatio));
    if (accelScale > 1.01f) {
      g_activeSprintPed = ped;
      g_activeAccelScale = accelScale;
    } else {
      g_activeSprintPed = nullptr;
      g_activeAccelScale = 1.0f;
    }
  } else {
    g_activeSprintPed = nullptr;
    g_activeAccelScale = 1.0f;
  }

  g_origPlayerProcessControl(ped);

  g_activeSprintPed = nullptr;

  if (!IsPedAliveOnFoot(pedBytes)) {
    ResetSprintState(pedBytes);
    return;
  }

  const float timeStep = *reinterpret_cast<const float *>(ADDR_TIME_STEP);
  const float dt = std::min(0.1f, std::max(0.0f, timeStep / 50.0f));

  const uint32_t postPedState =
      *reinterpret_cast<const uint32_t *>(pedBytes + OFF_PED_STATE);
  const uint32_t postMoveState =
      *reinterpret_cast<const uint32_t *>(pedBytes + OFF_PED_MOVE_STATE);
  const float postInputSpeed =
      *reinterpret_cast<const float *>(pedBytes + OFF_PLAYER_MOVE_SPEED);
  const bool isStanding =
      (*reinterpret_cast<const uint8_t *>(pedBytes + OFF_PED_FLAGS_154) &
       0x01) != 0;
  const uint8_t postFlags155 =
      *reinterpret_cast<const uint8_t *>(pedBytes + OFF_PED_FLAGS_155);
  const bool isInAir = (postFlags155 & PED_FLAG_155_IN_AIR) != 0;
  const bool isLanding = (postFlags155 & PED_FLAG_155_LANDING) != 0;
  const bool isInWater = (postFlags155 & PED_FLAG_155_IN_WATER) != 0;
  const bool postAdrenaline =
      *reinterpret_cast<const uint8_t *>(pedBytes + OFF_PLAYER_ADRENALINE) != 0;

  if (g_enableSuperSprint) {
    if (postMoveState == PEDMOVE_SPRINT && postInputSpeed > MIN_SPRINT_INPUT &&
        isStanding) {
      g_sprintTime = std::min(MAX_SPRINT_TIME_S, g_sprintTime + dt);
    } else if (!isStanding && g_sprintTime > 0.0f) {
      if (g_enableBunnyHop && g_bunnyMomentumActive &&
          postInputSpeed > MIN_SPRINT_INPUT) {
        // Hold exponential ramp progress across bunnyhops while sprinting
      } else {
        // Preserve most of the ramp over brief curb hops or jumps
        g_sprintTime = std::max(0.0f, g_sprintTime - dt * AIR_DECAY_RATE);
      }
    } else {
      g_sprintTime = std::max(0.0f, g_sprintTime - dt * RAMP_DECAY_RATE);
    }

    g_speedMult = ComputeSprintMult(g_sprintTime);
    g_animMult = std::min(MAX_ANIM_MULT, g_speedMult);

    void *postAssoc = GetAnimAssociation(clump, ANIM_STD_RUNFAST);
    if (postAssoc) {
      const float baseSpeed = postAdrenaline ? 2.0f : 1.0f;
      const float targetAnimSpeed =
          std::min(MAX_ANIM_MULT, baseSpeed * g_animMult);
      *reinterpret_cast<float *>(reinterpret_cast<uint8_t *>(postAssoc) +
                                 OFF_ASSOC_SPEED) = targetAnimSpeed;
      g_lastAppliedAnimMult = targetAnimSpeed;
    } else {
      g_lastAppliedAnimMult = 1.0f;
    }
  } else {
    g_sprintTime = 0.0f;
    g_speedMult = 1.0f;
    g_animMult = 1.0f;
    g_lastAppliedAnimMult = postAdrenaline ? 2.0f : 1.0f;
  }

  if (g_enableBunnyHop) {
    auto *postVel =
        reinterpret_cast<float *>(pedBytes + OFF_PHYSICAL_MOVE_SPEED);
    const float postHorizSpeed =
        std::sqrt(postVel[0] * postVel[0] + postVel[1] * postVel[1]);

    if (isStanding && !isInAir && !isLanding &&
        postMoveState == PEDMOVE_SPRINT && postInputSpeed > MIN_SPRINT_INPUT) {
      g_bunnyMomentumActive = true;
      const float maxCap =
          VANILLA_SPRINT_SPEED_PER_TICK *
          (g_enableSuperSprint ? MAX_SPEED_MULT
                               : (postAdrenaline ? 2.0f : 1.0f));
      const float curMult =
          g_enableSuperSprint
              ? (postAdrenaline ? std::min(MAX_SPEED_MULT, 2.0f * g_speedMult)
                                : g_speedMult)
              : (postAdrenaline ? 2.0f : 1.0f);
      const float desiredFloor = VANILLA_SPRINT_SPEED_PER_TICK * curMult;
      g_bunnyMinHorizSpeed =
          std::min(maxCap, std::max(g_bunnyMinHorizSpeed,
                                    std::max(postHorizSpeed, desiredFloor)));
    } else if (g_bunnyMomentumActive && postInputSpeed > MIN_SPRINT_INPUT &&
               (!isStanding || isInAir || isLanding ||
                prePedState == PEDSTATE_JUMP || postPedState == PEDSTATE_JUMP ||
                isInWater)) {
      if (postHorizSpeed > 0.04f && postHorizSpeed < g_bunnyMinHorizSpeed) {
        const float scale = g_bunnyMinHorizSpeed / postHorizSpeed;
        postVel[0] *= scale;
        postVel[1] *= scale;
      }
    } else if (isStanding && !isInAir && !isLanding &&
               postPedState != PEDSTATE_JUMP &&
               (postMoveState != PEDMOVE_SPRINT ||
                postInputSpeed <= MIN_SPRINT_INPUT)) {
      g_bunnyMomentumActive = false;
      g_bunnyMinHorizSpeed = 0.0f;
    }
  }
}

bool WriteCallNop(uintptr_t addr, void *target, size_t totalBytes,
                  const uint8_t *expectedBytes) {
  auto *dst = reinterpret_cast<uint8_t *>(addr);
  if (expectedBytes && std::memcmp(dst, expectedBytes, totalBytes) != 0)
    return false;

  DWORD oldProtect = 0;
  if (!VirtualProtect(dst, totalBytes, PAGE_EXECUTE_READWRITE, &oldProtect))
    return false;

  const int32_t rel =
      static_cast<int32_t>(reinterpret_cast<uintptr_t>(target) - (addr + 5));
  dst[0] = 0xE8;
  *reinterpret_cast<int32_t *>(dst + 1) = rel;
  for (size_t i = 5; i < totalBytes; ++i)
    dst[i] = 0x90;

  VirtualProtect(dst, totalBytes, oldProtect, &oldProtect);
  FlushInstructionCache(GetCurrentProcess(), dst, totalBytes);
  return true;
}

void PatchWeaponSprint(HMODULE hModule) {
  LoadIniConfig(hModule);

  DWORD oldProtect = 0;
  if (VirtualProtect(reinterpret_cast<void *>(ADDR_ANIM_PLAYER2ARMED_SPRINT),
                     0x20, PAGE_EXECUTE_READWRITE, &oldProtect)) {
    // Point player2armed (Shotgun, AK-47, M16) sprint animation to SPRINT_civi
    *reinterpret_cast<uintptr_t *>(ADDR_ANIM_PLAYER2ARMED_SPRINT) =
        ADDR_STR_SPRINT_CIVI;

    // Point playerBBBat (Baseball Bat) sprint animation to SPRINT_civi
    *reinterpret_cast<uintptr_t *>(ADDR_ANIM_PLAYERBBBAT_SPRINT) =
        ADDR_STR_SPRINT_CIVI;

    VirtualProtect(reinterpret_cast<void *>(ADDR_ANIM_PLAYER2ARMED_SPRINT),
                   0x20, oldProtect, &oldProtect);
  }

  if (!g_enableSuperSprint && !g_enableBunnyHop)
    return;

  auto *vtableSlot =
      reinterpret_cast<uintptr_t *>(ADDR_VTABLE_PLAYER_PROCESS_CONTROL);
  if (*vtableSlot == ADDR_PLAYER_PROCESS_CONTROL &&
      VirtualProtect(vtableSlot, sizeof(uintptr_t), PAGE_EXECUTE_READWRITE,
                     &oldProtect)) {
    g_origPlayerProcessControl =
        reinterpret_cast<PlayerProcessControlFn>(*vtableSlot);
    *vtableSlot = reinterpret_cast<uintptr_t>(&Hook_PlayerProcessControl);
    VirtualProtect(vtableSlot, sizeof(uintptr_t), oldProtect, &oldProtect);

    if (g_enableSuperSprint) {
      WriteCallNop(ADDR_HOOK_ACCEL_LIMIT,
                   reinterpret_cast<void *>(&Hook_ScaleAccelLimit), 6,
                   EXPECTED_ACCEL_LIMIT_BYTES);
      WriteCallNop(ADDR_HOOK_FALL_CHECK,
                   reinterpret_cast<void *>(&Hook_SprintFallCheck), 6,
                   EXPECTED_FALL_CHECK_BYTES);
    }

    if (g_enableBunnyHop) {
      WriteCallNop(ADDR_HOOK_ZELDA_LAND_ZERO,
                   reinterpret_cast<void *>(&Hook_ZeldaLandZero), 10,
                   EXPECTED_ZELDA_LAND_ZERO_BYTES);
      WriteCallNop(ADDR_HOOK_1ST_LAND_ZERO,
                   reinterpret_cast<void *>(&Hook_1stPersonLandZero), 10,
                   EXPECTED_1ST_LAND_ZERO_BYTES);
    }
  }
}

} // namespace

BOOL APIENTRY DllMain(HMODULE hModule, DWORD reason, LPVOID /*lpReserved*/) {
  if (reason == DLL_PROCESS_ATTACH) {
    DisableThreadLibraryCalls(hModule);
    PatchWeaponSprint(hModule);
  }
  return TRUE;
}
