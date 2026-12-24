#define WIN32_LEAN_AND_MEAN
#include <cstdint>
#include <cstring>
#include <windows.h>

namespace {

// GTA III v1.0 addresses (confirmed against gta3.exe):
// Each site checks `cmp <reg>, 3` (WEAPONTYPE_UZI) followed by `jz <keep/exit_ok>`.
// Patching these 6 sites to also accept `2` (WEAPONTYPE_COLT45) keeps the Pistol
// equipped when entering/exiting a vehicle so CPlayerPed::DoDriveByShootings
// (0x004F1CF0 / 0x004F1DF0) can fire it with LookLeft/LookRight + Fire.

constexpr uintptr_t SITE_SETCAR_ENTER = 0x004CEEEE;     // cmp esi, 3; jz 0x4CEF18
constexpr uintptr_t SITE_SETCAR_EXIT = 0x004CF1A3;      // cmp ecx, 3; jz 0x4CF1D0
constexpr uintptr_t SITE_OBJ_ENTER_DRV = 0x004E0415;    // cmp edx, 3; jz 0x4E0485
constexpr uintptr_t SITE_OBJ_ENTER_PASS = 0x004E0A70;   // cmp edx, 3; jz 0x4E0AE3
constexpr uintptr_t SITE_OBJ_LEAVE_1 = 0x004E0EDF;      // cmp ecx, 3; jz 0x4E0F10
constexpr uintptr_t SITE_OBJ_LEAVE_2 = 0x004E143A;      // cmp edx, 3; jz 0x4E1464

constexpr uint32_t WEAPON_COLT45 = 2;
constexpr uint32_t WEAPON_UZI = 3;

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

bool PatchJump5(uintptr_t site, const uint8_t expected[5], const void *target) {
  auto *const code = reinterpret_cast<uint8_t *>(site);
  if (std::memcmp(code, expected, 5) != 0) {
    return false;
  }
  DWORD oldProt = 0;
  if (!VirtualProtect(code, 5, PAGE_EXECUTE_READWRITE, &oldProt)) {
    return false;
  }
  code[0] = 0xE9;
  const int32_t rel = static_cast<int32_t>(
      reinterpret_cast<uintptr_t>(target) - (site + 5));
  std::memcpy(code + 1, &rel, sizeof(rel));
  VirtualProtect(code, 5, oldProt, &oldProt);
  FlushInstructionCache(GetCurrentProcess(), code, 5);
  return true;
}

void InstallHooks() {
  const uint8_t exp1[5] = {0x83, 0xFE, 0x03, 0x74, 0x25};
  const uint8_t exp2[5] = {0x83, 0xF9, 0x03, 0x74, 0x28};
  const uint8_t exp3[5] = {0x83, 0xFA, 0x03, 0x74, 0x6B};
  const uint8_t exp4[5] = {0x83, 0xFA, 0x03, 0x74, 0x6E};
  const uint8_t exp5[5] = {0x83, 0xF9, 0x03, 0x74, 0x2C};
  const uint8_t exp6[5] = {0x83, 0xFA, 0x03, 0x74, 0x25};

  PatchJump5(SITE_SETCAR_ENTER, exp1, reinterpret_cast<const void *>(&Hook_SetCarEnter_ESI));
  PatchJump5(SITE_SETCAR_EXIT, exp2, reinterpret_cast<const void *>(&Hook_SetCarExit_ECX));
  PatchJump5(SITE_OBJ_ENTER_DRV, exp3, reinterpret_cast<const void *>(&Hook_ObjEnterDriver_EDX));
  PatchJump5(SITE_OBJ_ENTER_PASS, exp4, reinterpret_cast<const void *>(&Hook_ObjEnterPassenger_EDX));
  PatchJump5(SITE_OBJ_LEAVE_1, exp5, reinterpret_cast<const void *>(&Hook_ObjLeave1_ECX));
  PatchJump5(SITE_OBJ_LEAVE_2, exp6, reinterpret_cast<const void *>(&Hook_ObjLeave2_EDX));
}

} // namespace

BOOL APIENTRY DllMain(HMODULE hModule, DWORD ul_reason_for_call, LPVOID) {
  if (ul_reason_for_call == DLL_PROCESS_ATTACH) {
    DisableThreadLibraryCalls(hModule);
    InstallHooks();
  }
  return TRUE;
}
