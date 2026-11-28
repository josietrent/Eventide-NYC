#define WIN32_LEAN_AND_MEAN
#include <cstdint>
#include <cstring>
#include <windows.h>

namespace {

// GTA III v1.0: CVisibilityPlugins / player render callback at 0x00528B30.
// By default, if CWorld::Players[0].m_pSkinTexture (0x00941428, loaded from
// models\generic\player.bmp or skins\*.bmp) is non-null, it iterates all
// atomics/materials on the player clump and overwrites their textures with that
// single BMP. Patching the conditional jump at 0x00528B3C (JZ -> JMP) skips the
// BMP override so custom player.dff / player.txd multi-material skins render as
// authored.
constexpr uintptr_t ADDR_RENDER_PLAYER_CB = 0x00528B30;
constexpr size_t OFF_JZ_SKIP_OVERRIDE = 0x0C;

constexpr uint8_t EXPECTED_BYTES[14] = {
    0xA1, 0x28, 0x14, 0x94, 0x00, // mov eax, ds:00941428h
    0x53,                         // push ebx
    0x85, 0xC0,                   // test eax, eax
    0x8B, 0x5C, 0x24, 0x08,       // mov ebx, [esp+8]
    0x74, 0x12                    // jz short 0x00528B50
};

bool InstallPatch() {
  auto *const fn = reinterpret_cast<uint8_t *>(ADDR_RENDER_PLAYER_CB);
  if (std::memcmp(fn, EXPECTED_BYTES, sizeof(EXPECTED_BYTES)) != 0) {
    return false;
  }

  uint8_t *const jzByte = fn + OFF_JZ_SKIP_OVERRIDE;
  DWORD oldProtect = 0;
  if (!VirtualProtect(jzByte, 1, PAGE_EXECUTE_READWRITE, &oldProtect)) {
    return false;
  }

  *jzByte = 0xEB; // jmp short 0x00528B50

  VirtualProtect(jzByte, 1, oldProtect, &oldProtect);
  FlushInstructionCache(GetCurrentProcess(), jzByte, 1);
  return true;
}

} // namespace

BOOL APIENTRY DllMain(HMODULE hModule, DWORD reason, LPVOID /*lpReserved*/) {
  if (reason == DLL_PROCESS_ATTACH) {
    DisableThreadLibraryCalls(hModule);
    InstallPatch();
  }
  return TRUE;
}
