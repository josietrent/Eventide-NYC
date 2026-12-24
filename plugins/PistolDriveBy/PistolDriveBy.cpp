#define WIN32_LEAN_AND_MEAN
#include <cstdint>
#include <cstring>
#include <windows.h>

namespace {

// GTA III v1.0 addresses (confirmed against gta3.exe):
// 1. Vehicle enter/exit weapon checks (6 sites): keep WEAPONTYPE_COLT45 (2)
//    equipped alongside WEAPONTYPE_UZI (3), and restore m_storedWeapon on exit.
// 2. Vehicle enter auto-equip checks (2 sites): if the player enters holding a
//    non-drive-by weapon without an Uzi (or Uzi ammo), auto-equip Colt45 if
//    owned with ammo (saving m_storedWeapon).
// 3. Drive-by update & fire loop (CAutomobile::DoDriveBy @ 0x00564000, called
//    from CAutomobile::ProcessControl @ 0x00531A5A):
//    - 0x00564029: allow WEAPONTYPE_COLT45 (2) alongside WEAPONTYPE_UZI (3)
//      instead of returning immediately.
//    - 0x005641C4: use Colt45's 250ms fire cadence (and preserve reload timer
//      when WEAPONSTATE_RELOADING) instead of overwriting m_nTimer with Uzi's
//      hardcoded 70ms interval.

constexpr uintptr_t SITE_SETCAR_ENTER = 0x004CEEEE;          // cmp esi, 3; jz 0x4CEF18
constexpr uintptr_t SITE_SETCAR_EXIT = 0x004CF1A3;           // cmp ecx, 3; jz 0x4CF1D0
constexpr uintptr_t SITE_OBJ_ENTER_DRV = 0x004E0415;         // cmp edx, 3; jz 0x4E0485
constexpr uintptr_t SITE_AUTOEQUIP_DRV = 0x004E0425;         // cmp [ebp+3A4h], 3; jnz 0x4E0462
constexpr uintptr_t SITE_OBJ_ENTER_PASS = 0x004E0A70;        // cmp edx, 3; jz 0x4E0AE3
constexpr uintptr_t SITE_AUTOEQUIP_PASS = 0x004E0A80;        // cmp [ebx+3A4h], 3; jnz 0x4E0AC0
constexpr uintptr_t SITE_OBJ_LEAVE_1 = 0x004E0EDF;           // cmp ecx, 3; jz 0x4E0F10
constexpr uintptr_t SITE_OBJ_LEAVE_2 = 0x004E143A;           // cmp edx, 3; jz 0x4E1464
constexpr uintptr_t SITE_DRIVEBY_WEAPON_CHECK = 0x00564029;  // cmp dword ptr [ebx], 3; jnz 0x5642E1
constexpr uintptr_t SITE_DRIVEBY_FIRE_TIMER = 0x005641C4;    // mov eax, [CTimer]; add eax, 46h; mov [ebx+10h], eax

enum : uint32_t {
  ADDR_SET_CURRENT_WEAPON = 0x004CFA60,
  ADDR_TIME_MS = 0x00885B48,
  WEAPON_COLT45 = 2,
  WEAPON_UZI = 3,
  WEAPON_UNIDENTIFIED = 0x16,
  WEAPONSTATE_RELOADING = 2,
  COLT45_DRIVEBY_INTERVAL_MS = 250,
  UZI_DRIVEBY_INTERVAL_MS = 0x46,
};

__declspec(naked) void Hook_SetCarEnter_ESI() {
  __asm {
    cmp esi, WEAPON_COLT45
    je allow_weapon
    cmp esi, WEAPON_UZI
    je allow_weapon
    push 0x004CEEF3
    ret
  allow_weapon:
    push 0x004CEF18
    ret
  }
}

__declspec(naked) void Hook_SetCarExit_ECX() {
  __asm {
    cmp ecx, WEAPON_COLT45
    je allow_weapon
    cmp ecx, WEAPON_UZI
    je allow_weapon
    push 0x004CF1A8
    ret
  allow_weapon:
    push 0x004CF1D0
    ret
  }
}

__declspec(naked) void Hook_ObjEnterDriver_EDX() {
  __asm {
    cmp edx, WEAPON_COLT45
    je allow_weapon
    cmp edx, WEAPON_UZI
    je allow_weapon
    push 0x004E041A
    ret
  allow_weapon:
    push 0x004E0485
    ret
  }
}

__declspec(naked) void Hook_AutoEquipDriver_EBP() {
  __asm {
    // Prefer Uzi if owned with ammo (vanilla behavior)
    cmp dword ptr [ebp + 0x3A4], WEAPON_UZI
    jne try_colt
    cmp dword ptr [ebp + 0x3B0], 0
    jle try_colt
    push 0x004E0437
    ret

  try_colt:
    // Fallback to Colt45 if owned with ammo
    cmp dword ptr [ebp + 0x38C], WEAPON_COLT45
    jne no_driveby
    cmp dword ptr [ebp + 0x398], 0
    jle no_driveby

    cmp dword ptr [ebp + 0x494], WEAPON_UNIDENTIFIED
    jne equip_colt
    movsx ecx, byte ptr [ebp + 0x498]
    lea ecx, [ecx + ecx * 2]
    mov eax, [ebp + ecx * 8 + 0x35C]
    mov [ebp + 0x494], eax

  equip_colt:
    mov ecx, ebp
    push WEAPON_COLT45
    mov eax, ADDR_SET_CURRENT_WEAPON
    call eax
    push 0x004E0485
    ret

  no_driveby:
    push 0x004E0462
    ret
  }
}

__declspec(naked) void Hook_ObjEnterPassenger_EDX() {
  __asm {
    cmp edx, WEAPON_COLT45
    je allow_weapon
    cmp edx, WEAPON_UZI
    je allow_weapon
    push 0x004E0A75
    ret
  allow_weapon:
    push 0x004E0AE3
    ret
  }
}

__declspec(naked) void Hook_AutoEquipPassenger_EBX() {
  __asm {
    // Prefer Uzi if owned with ammo (vanilla behavior)
    cmp dword ptr [ebx + 0x3A4], WEAPON_UZI
    jne try_colt
    cmp dword ptr [ebx + 0x3B0], 0
    jle try_colt
    push 0x004E0A92
    ret

  try_colt:
    // Fallback to Colt45 if owned with ammo
    cmp dword ptr [ebx + 0x38C], WEAPON_COLT45
    jne no_driveby
    cmp dword ptr [ebx + 0x398], 0
    jle no_driveby

    cmp dword ptr [ebx + 0x494], WEAPON_UNIDENTIFIED
    jne equip_colt
    movsx ecx, byte ptr [ebx + 0x498]
    lea ecx, [ecx + ecx * 2]
    mov eax, [ebx + ecx * 8 + 0x35C]
    mov [ebx + 0x494], eax

  equip_colt:
    mov ecx, ebx
    push WEAPON_COLT45
    mov eax, ADDR_SET_CURRENT_WEAPON
    call eax
    push 0x004E0AE3
    ret

  no_driveby:
    push 0x004E0AC0
    ret
  }
}

__declspec(naked) void Hook_ObjLeave1_ECX() {
  __asm {
    cmp ecx, WEAPON_COLT45
    je allow_weapon
    cmp ecx, WEAPON_UZI
    je allow_weapon
    push 0x004E0EE4
    ret
  allow_weapon:
    push 0x004E0F10
    ret
  }
}

__declspec(naked) void Hook_ObjLeave2_EDX() {
  __asm {
    cmp edx, WEAPON_COLT45
    je allow_weapon
    cmp edx, WEAPON_UZI
    je allow_weapon
    push 0x004E143F
    ret
  allow_weapon:
    push 0x004E1464
    ret
  }
}

__declspec(naked) void Hook_DriveByWeaponCheck_EBX() {
  __asm {
    cmp dword ptr [ebx], WEAPON_COLT45
    je allow_weapon
    cmp dword ptr [ebx], WEAPON_UZI
    je allow_weapon
    push 0x005642E1
    ret
  allow_weapon:
    push 0x00564032
    ret
  }
}

__declspec(naked) void Hook_DriveByFireTimer_EBX() {
  __asm {
    cmp dword ptr [ebx], WEAPON_COLT45
    jne uzi_timer

    // Preserve reload timer set by CWeapon::FireFromCar when reloading
    cmp dword ptr [ebx + 0x04], WEAPONSTATE_RELOADING
    je done_timer

    mov eax, ADDR_TIME_MS
    mov eax, [eax]
    add eax, COLT45_DRIVEBY_INTERVAL_MS
    mov [ebx + 0x10], eax
    jmp done_timer

  uzi_timer:
    mov eax, ADDR_TIME_MS
    mov eax, [eax]
    add eax, UZI_DRIVEBY_INTERVAL_MS
    mov [ebx + 0x10], eax

  done_timer:
    push 0x005641CF
    ret
  }
}

bool PatchJump(uintptr_t site, const uint8_t *expected, size_t len, const void *target) {
  if (len < 5) {
    return false;
  }
  auto *const code = reinterpret_cast<uint8_t *>(site);
  if (std::memcmp(code, expected, len) != 0) {
    return false;
  }
  DWORD oldProt = 0;
  if (!VirtualProtect(code, len, PAGE_EXECUTE_READWRITE, &oldProt)) {
    return false;
  }
  code[0] = 0xE9;
  const int32_t rel = static_cast<int32_t>(
      reinterpret_cast<uintptr_t>(target) - (site + 5));
  std::memcpy(code + 1, &rel, sizeof(rel));
  for (size_t i = 5; i < len; ++i) {
    code[i] = 0x90;
  }
  VirtualProtect(code, len, oldProt, &oldProt);
  FlushInstructionCache(GetCurrentProcess(), code, len);
  return true;
}

void InstallHooks() {
  const uint8_t exp1[5] = {0x83, 0xFE, 0x03, 0x74, 0x25};
  const uint8_t exp2[5] = {0x83, 0xF9, 0x03, 0x74, 0x28};
  const uint8_t exp3[5] = {0x83, 0xFA, 0x03, 0x74, 0x6B};
  const uint8_t exp3Auto[9] = {0x83, 0xBD, 0xA4, 0x03, 0x00, 0x00, 0x03, 0x75, 0x34};
  const uint8_t exp4[5] = {0x83, 0xFA, 0x03, 0x74, 0x6E};
  const uint8_t exp4Auto[9] = {0x83, 0xBB, 0xA4, 0x03, 0x00, 0x00, 0x03, 0x75, 0x37};
  const uint8_t exp5[5] = {0x83, 0xF9, 0x03, 0x74, 0x2C};
  const uint8_t exp6[5] = {0x83, 0xFA, 0x03, 0x74, 0x25};
  const uint8_t expDriveByCheck[9] = {0x83, 0x3B, 0x03, 0x0F, 0x85, 0xAF, 0x02, 0x00, 0x00};
  const uint8_t expDriveByTimer[11] = {0xA1, 0x48, 0x5B, 0x88, 0x00, 0x83, 0xC0, 0x46, 0x89, 0x43, 0x10};

  PatchJump(SITE_SETCAR_ENTER, exp1, sizeof(exp1), reinterpret_cast<const void *>(&Hook_SetCarEnter_ESI));
  PatchJump(SITE_SETCAR_EXIT, exp2, sizeof(exp2), reinterpret_cast<const void *>(&Hook_SetCarExit_ECX));
  PatchJump(SITE_OBJ_ENTER_DRV, exp3, sizeof(exp3), reinterpret_cast<const void *>(&Hook_ObjEnterDriver_EDX));
  PatchJump(SITE_AUTOEQUIP_DRV, exp3Auto, sizeof(exp3Auto), reinterpret_cast<const void *>(&Hook_AutoEquipDriver_EBP));
  PatchJump(SITE_OBJ_ENTER_PASS, exp4, sizeof(exp4), reinterpret_cast<const void *>(&Hook_ObjEnterPassenger_EDX));
  PatchJump(SITE_AUTOEQUIP_PASS, exp4Auto, sizeof(exp4Auto), reinterpret_cast<const void *>(&Hook_AutoEquipPassenger_EBX));
  PatchJump(SITE_OBJ_LEAVE_1, exp5, sizeof(exp5), reinterpret_cast<const void *>(&Hook_ObjLeave1_ECX));
  PatchJump(SITE_OBJ_LEAVE_2, exp6, sizeof(exp6), reinterpret_cast<const void *>(&Hook_ObjLeave2_EDX));
  PatchJump(SITE_DRIVEBY_WEAPON_CHECK, expDriveByCheck, sizeof(expDriveByCheck), reinterpret_cast<const void *>(&Hook_DriveByWeaponCheck_EBX));
  PatchJump(SITE_DRIVEBY_FIRE_TIMER, expDriveByTimer, sizeof(expDriveByTimer), reinterpret_cast<const void *>(&Hook_DriveByFireTimer_EBX));
}

} // namespace

BOOL APIENTRY DllMain(HMODULE hModule, DWORD ul_reason_for_call, LPVOID) {
  if (ul_reason_for_call == DLL_PROCESS_ATTACH) {
    DisableThreadLibraryCalls(hModule);
    InstallHooks();
  }
  return TRUE;
}
