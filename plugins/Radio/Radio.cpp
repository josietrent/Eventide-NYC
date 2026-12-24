#define WIN32_LEAN_AND_MEAN
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <intrin.h>
#include <string>
#include <vector>
#include <windows.h>

namespace {

// GTA III v1.0 addresses
constexpr uintptr_t ADDR_GAME_CLOCK_HOURS = 0x95CDA6;   // uint8_t (0..23)
constexpr uintptr_t ADDR_GAME_CLOCK_MINUTES = 0x95CDA7; // uint8_t (0..59)
constexpr uintptr_t ADDR_GAME_CLOCK_SECONDS = 0x95CDA8; // uint8_t (0..59)
constexpr uintptr_t ADDR_OLD_WEATHER_TYPE =
    0x95CDAC; // int16_t (0=Sun, 1=Cloud, 2=Rain, 3=Fog)
constexpr uintptr_t ADDR_NEW_WEATHER_TYPE = 0x95CDAE; // int16_t

// Music Manager
constexpr uintptr_t ADDR_MUSIC_MANAGER = 0x8F3964;
constexpr uintptr_t ADDR_AUDIO_MANAGER = 0x880FC0;
constexpr uintptr_t ADDR_SAMPLE_MANAGER = 0x7341E0;
constexpr uintptr_t ADDR_SAMPLE_MUSIC_VOL =
    ADDR_SAMPLE_MANAGER + 0x01;                                    // 0..127
constexpr uintptr_t ADDR_SAMPLE_INIT = ADDR_SAMPLE_MANAGER + 0x56; // uint8_t
constexpr uintptr_t ADDR_SAMPLE_STREAM_HANDLES =
    0x709C50;                                   // uint32_t g_streamHandles[]
constexpr uintptr_t ADDR_DIG_DRIVER = 0x8F1A24; // HDIGDRIVER
constexpr uintptr_t ADDR_THE_TEXT = 0x941520;
constexpr uintptr_t ADDR_THE_CAMERA = 0x6FACF8;
constexpr uintptr_t ADDR_GAME_STATE = 0x8F5838;          // int32_t (9 = game)
constexpr uintptr_t ADDR_MENU_ACTIVE = 0x8F5AE9;         // uint8_t
constexpr uintptr_t ADDR_ACTIVATE_SAVE_MENU = 0x8F5E2B;  // uint8_t
constexpr uintptr_t ADDR_MENU_SCREEN = 0x8F5F20;         // int32_t
constexpr uintptr_t ADDR_PREFS_RADIO_STATION = 0x95CDA4; // int8_t
constexpr uintptr_t ADDR_USER_PAUSE = 0x95CD7C;          // uint8_t
constexpr uintptr_t ADDR_CODE_PAUSE = 0x95CDB1;          // uint8_t
constexpr uintptr_t ADDR_REPLAY_MODE = 0x95CD5B;
constexpr uintptr_t ADDR_RS_MAX_WIDTH = 0x8F436C;
constexpr uintptr_t ADDR_RS_MAX_HEIGHT = 0x8F4370;
constexpr uintptr_t ADDR_COLLISION_IN_MEMORY = 0x941514; // 1=IND, 2=COM, 3=SUB
constexpr uintptr_t ADDR_WORLD_PLAYERS = 0x9412F0;   // CPlayerInfo Players[]
constexpr uintptr_t ADDR_PLAYER_IN_FOCUS = 0x95CD61; // uint8_t

constexpr uintptr_t ADDR_NUM_RETUNE_PRESSES = 0x650B80;
constexpr uintptr_t ADDR_RETUNE_COUNTER = 0x650B84;
constexpr uintptr_t ADDR_CURRENT_STATION_PTR = 0x650B9C;
constexpr uintptr_t ADDR_DISPLAY_TIMER = 0x650BA1;

// Miles Sound System (Mss32.dll v6.1a) RVAs & GTA III IAT pointers
constexpr uintptr_t RVA_MSS_MIXER_3D_CALL = 0x12378;
constexpr uintptr_t RVA_MSS_SS_MERGE = 0x127C0;
constexpr uintptr_t RVA_MSS_STREAM_VOLUME = 0x1E200;
constexpr uintptr_t RVA_MSS_MIXER_MERGE = 0x3D27D;
constexpr size_t OFF_HSTREAM_SAMPLE = 0x0C; // HSTREAM->samp (HSAMPLE) in v6.1a

constexpr uintptr_t IAT_AIL_OPEN_STREAM = 0x61D5C8;
constexpr uintptr_t IAT_AIL_STREAM_MS_POSITION = 0x61D5CC;
constexpr uintptr_t IAT_AIL_CLOSE_STREAM = 0x61D5D0;
constexpr uintptr_t IAT_AIL_PAUSE_STREAM = 0x61D5FC;
constexpr uintptr_t IAT_AIL_SET_STREAM_LOOP_COUNT = 0x61D65C;
constexpr uintptr_t IAT_AIL_SERVICE_STREAM = 0x61D660;
constexpr uintptr_t IAT_AIL_START_STREAM = 0x61D664;
constexpr uintptr_t IAT_AIL_SET_STREAM_MS_POSITION = 0x61D668;
constexpr uintptr_t IAT_AIL_SET_STREAM_VOLUME = 0x61D66C;
constexpr uintptr_t IAT_AIL_STREAM_STATUS = 0x61D674;

// Functions
constexpr uintptr_t ADDR_FIND_PLAYER_VEHICLE = 0x4A10C0;
constexpr uintptr_t ADDR_FIND_PLAYER_PED = 0x4A1150;
constexpr uintptr_t ADDR_TEXT_GET = 0x52C5A0;
constexpr uintptr_t ADDR_AUTOMOBILE_CTOR = 0x52C6B0;
constexpr uintptr_t ADDR_SAMPLE_IS_MP3_AVAILABLE = 0x566490;
constexpr uintptr_t ADDR_SAMPLE_TERMINATE = 0x566DC0;
constexpr uintptr_t ADDR_SAMPLE_STOP_STREAMED_FILE = 0x5680E0;
constexpr uintptr_t ADDR_SAMPLE_SET_STREAMED_VOL = 0x5681D0;
constexpr uintptr_t ADDR_SAMPLE_IS_STREAM_PLAYING = 0x568290;
constexpr uintptr_t ADDR_AUDIO_SERVICE = 0x57AA60;

constexpr uintptr_t ADDR_FONT_PRINT_STRING = 0x500F50;
constexpr uintptr_t ADDR_FONT_DRAW_FONTS = 0x501B50;
constexpr uintptr_t ADDR_FONT_SET_SCALE = 0x501B80;
constexpr uintptr_t ADDR_FONT_SET_COLOR = 0x501BD0;
constexpr uintptr_t ADDR_FONT_SET_JUSTIFY_OFF = 0x501C80;
constexpr uintptr_t ADDR_FONT_SET_CENTRE_ON = 0x501C90;
constexpr uintptr_t ADDR_FONT_SET_CENTRE_SIZE = 0x501CD0;
constexpr uintptr_t ADDR_FONT_SET_BACKGROUND_OFF = 0x501CF0;
constexpr uintptr_t ADDR_FONT_SET_PROP_ON = 0x501DA0;
constexpr uintptr_t ADDR_FONT_SET_FONT_STYLE = 0x501DB0;

constexpr uintptr_t ADDR_MUSIC_RESET_AFTER_RELOAD = 0x57CF30;
constexpr uintptr_t ADDR_MUSIC_INITIALISE = 0x57CF70;
constexpr uintptr_t ADDR_MUSIC_SET_RADIO_BY_SCRIPT = 0x57D180;
constexpr uintptr_t ADDR_MUSIC_SERVICE_FRONTEND_MODE = 0x57D530;
constexpr uintptr_t ADDR_MUSIC_SERVICE_GAME_MODE = 0x57D690;
constexpr uintptr_t ADDR_MUSIC_SERVICE_AMBIENCE = 0x57DCB0;
constexpr uintptr_t ADDR_MUSIC_SERVICE_VOLUME = 0x57E100;
constexpr uintptr_t ADDR_MUSIC_SERVICE_TRACK = 0x57E130;
constexpr uintptr_t ADDR_MUSIC_PLAY_FRONTEND_TRACK = 0x57E2E0;
constexpr uintptr_t ADDR_MUSIC_STOP_FRONTEND_TRACK = 0x57E3D0;
constexpr uintptr_t ADDR_MUSIC_PLAYER_IN_CAR = 0x57E4B0;
constexpr uintptr_t ADDR_MUSIC_GET_CAR_TUNING = 0x57E530;
constexpr uintptr_t ADDR_MUSIC_GET_NEXT_CAR_TUNING = 0x57E5A0;
constexpr uintptr_t ADDR_MUSIC_USES_POLICE_RADIO = 0x57E6A0;
constexpr uintptr_t ADDR_MUSIC_DISPLAY_RADIO_NAME = 0x57E6D0;

constexpr uintptr_t ADDR_PAD_GET_PAD = 0x492F60;
constexpr uintptr_t ADDR_PAD_CHANGE_STATION = 0x493870;
constexpr uintptr_t ADDR_AUDIO_PLAY_ONE_SHOT = 0x57A500;
constexpr uint16_t SOUND_FRONTEND_RADIO_CHANGE = 0x9F;

// Struct field offsets (validated against GTA III v1.0)
constexpr size_t SIZEOF_PLAYER_INFO = 0x13C;
constexpr size_t OFF_PLAYERINFO_WB_STATE =
    0xD8; // uint8_t (0=playing, 1=wasted, 2=busted)

constexpr size_t OFF_MUSIC_MODE = 0x02;
constexpr size_t OFF_MUSIC_NEXT_TRACK = 0x03;
constexpr size_t OFF_MUSIC_PLAYING_TRACK = 0x04;
constexpr size_t OFF_MUSIC_PREV_PLAYER_IN_CAR = 0x09;
constexpr size_t OFF_MUSIC_PLAYER_IN_CAR = 0x0A;
constexpr size_t OFF_MUSIC_RADIO_SET_BY_SCRIPT = 0x94F;

constexpr size_t OFF_CAM_WIDESCREEN = 0x70;
constexpr size_t OFF_CAM_FADE_ALPHA = 0xE998; // float m_fFadeAlpha (0..255)
constexpr size_t OFF_PAD_DISABLE_CONTROLS = 0xDF;

constexpr size_t OFF_ENTITY_POS = 0x34; // float[3] m_matrix.pos
constexpr size_t OFF_ENTITY_STATUS_BYTE = 0x50;
constexpr size_t OFF_ENTITY_MODEL_INDEX = 0x5C;
constexpr size_t OFF_PED_STATE = 0x224;
constexpr size_t OFF_PED_HEALTH = 0x2C0; // float
constexpr size_t OFF_VEH_RADIO_STATION = 0x229;

// Game constants
constexpr uint8_t HEAD_RADIO = 0;
constexpr uint8_t DOUBLE_CLEF = 1;
constexpr uint8_t JAH_RADIO = 2;
constexpr uint8_t RISE_FM = 3;
constexpr uint8_t LIPS_106 = 4;
constexpr uint8_t GAME_FM = 5;
constexpr uint8_t MSX_FM = 6;
constexpr uint8_t FLASHBACK = 7;
constexpr uint8_t CHATTERBOX = 8;
constexpr uint8_t USERTRACK = 9;
constexpr uint8_t POLICE_RADIO = 10;
constexpr uint8_t RADIO_OFF = 11;
constexpr uint8_t STREAMED_SOUND_CITY_AMBIENT = 11;
constexpr uint8_t STREAMED_SOUND_WATER_AMBIENT = 12;
constexpr uint8_t WLSU_RADIO = 13;
constexpr uint8_t WTOK_RADIO = 14;
constexpr uint8_t MUSIC_NO_TRACK = 0xC5;

constexpr int32_t GS_PLAYING_GAME = 9;
constexpr int32_t MENUPAGE_SOUND_SETTINGS = 5;
constexpr int32_t LEVEL_INDUSTRIAL = 1;
constexpr int32_t LEVEL_COMMERCIAL = 2;
constexpr int32_t LEVEL_SUBURBAN = 3;
constexpr int32_t SMP_DONE = 2;

constexpr uint8_t WBSTATE_WASTED = 1;
constexpr uint8_t WBSTATE_BUSTED = 2;

constexpr int16_t MI_PREDATOR = 120;
constexpr int16_t MI_SPEEDER = 142;
constexpr int16_t MI_REEFER = 143;
constexpr int16_t MI_GHOST = 150;
constexpr uintptr_t ADDR_SCRIPT_SPACE = 0x74B248; // CTheScripts::ScriptSpace
constexpr size_t SLOT_EMERGENCY_RADIO_SHOWN = 5263;
constexpr size_t SLOT_SPRAY_ANIM_STATE = 5267;

inline int32_t *ScriptGlobalPtr(size_t slot) {
  return reinterpret_cast<int32_t *>(ADDR_SCRIPT_SPACE + slot * 4);
}

constexpr int16_t MI_FIRETRUK = 97;
constexpr int16_t MI_AMBULAN = 106;
constexpr int16_t MI_FBICAR = 107;
constexpr int16_t MI_POLICE = 116;
constexpr int16_t MI_ENFORCER = 117;
constexpr int16_t MI_RHINO = 122;
constexpr int16_t MI_BARRACKS = 123;
constexpr int16_t MI_BUS = 121;
constexpr int16_t MI_COACH = 127;

constexpr uint8_t STATUS_WRECKED = 5;
constexpr int32_t PEDSTATE_DIE = 48;
constexpr int32_t PEDSTATE_DEAD = 49;
constexpr int32_t PEDSTATE_DRAG_FROM_CAR = 51;
constexpr int32_t PEDSTATE_EXIT_CAR = 54;
constexpr int32_t PEDSTATE_ARRESTED = 56;
constexpr uint8_t REPLAY_MODE_PLAYBACK = 1;
constexpr int16_t FONT_HEADING = 2;

// 18:39 into GAME.wav (in milliseconds)
constexpr int32_t EMERGENCY_GAME_FM_POS_MS = (18 * 60 + 39) * 1000;

// WKWS / Head Radio studio / broadcast tower in northern Portland (ind_newradio
// on REDLIGH / HARWOOD border in industNW.ipl)
constexpr float HEAD_TX_X = 1015.29f;
constexpr float HEAD_TX_Y = -48.0967f;

// WLSU 88.5 transmitter coordinates (rooftop antenna on Liberty Campus /
// newuni_gz)
constexpr float WLSU_TX_X = 179.6f;
constexpr float WLSU_TX_Y = -300.0f;

// WTOK - Radio Tokyo transmitter coordinates (Chinatown rooftop antenna atop
// 827, newbuildind in industSW.ipl), <= 5,000 W ERP
constexpr float WTOK_TX_X = 1031.92f;
constexpr float WTOK_TX_Y = -552.36f;

// WPSA (Upstate Psychiatric Institution / Westchester ridge) transmitter
// coordinate
constexpr float WPSA_TX_X = 814.43f;
constexpr float WPSA_TX_Y = 1141.53f;

// vanilla Stations Transmitter coordinates
constexpr float OBS_TX_X = -578.87f;
constexpr float OBS_TX_Y = 546.74f;

constexpr double kPi = 3.14159265358979323846;

struct CRGBA {
  uint8_t r;
  uint8_t g;
  uint8_t b;
  uint8_t a;
};

using MusicBoolFn = bool(__thiscall *)(void *self);
using MusicVoidFn = void(__thiscall *)(void *self);
using MusicUint8Fn = uint8_t(__thiscall *)(void *self);
using MusicPlayFrontEndTrackFn = void(__thiscall *)(void *self, uint8_t track,
                                                    uint8_t normalFlag);
using MusicUsesPoliceRadioFn = bool(__thiscall *)(void *self, void *veh);
using MusicSetRadioByScriptFn = void(__thiscall *)(void *self, uint8_t station,
                                                   int32_t pos);
using AutomobileCtorFn = void *(__thiscall *)(void *self, int32_t modelIndex,
                                              uint8_t createdBy);
using AudioServiceFn = void(__thiscall *)(void *self);
using SampleTerminateFn = void(__thiscall *)(void *self);
using SampleIsMP3AvailFn = bool(__thiscall *)(void *self);
using SampleStopStreamedFileFn = void(__thiscall *)(void *self,
                                                    uint8_t channel);
using SampleIsStreamPlayingFn = bool(__thiscall *)(void *self, uint8_t channel);
using SampleSetStreamedVolFn = void(__thiscall *)(void *self, uint8_t vol,
                                                  uint8_t pan,
                                                  uint8_t isAmbience,
                                                  int32_t channel);

using AilOpenStreamFn = uint32_t(__stdcall *)(uint32_t digDriver,
                                              const char *filename,
                                              int32_t streamMem);
using AilCloseStreamFn = void(__stdcall *)(uint32_t stream);
using AilPauseStreamFn = void(__stdcall *)(uint32_t stream, int32_t onoff);
using AilServiceStreamFn = void(__stdcall *)(uint32_t stream, int32_t fillup);
using AilStartStreamFn = void(__stdcall *)(uint32_t stream);
using AilStreamStatusFn = int32_t(__stdcall *)(uint32_t stream);
using AilSetStreamLoopCountFn = void(__stdcall *)(uint32_t stream,
                                                  int32_t count);
using AilStreamMsPositionFn = void(__stdcall *)(uint32_t stream,
                                                int32_t *totalMs,
                                                int32_t *currentMs);
using AilSetStreamMsPositionFn = void(__stdcall *)(uint32_t stream,
                                                   int32_t posMs);
using AilSetStreamPositionFn = void(__stdcall *)(uint32_t stream,
                                                 int32_t byteOffset);
using AilSetStreamVolumeFn = void(__stdcall *)(uint32_t stream, int32_t volume);
using AilLastErrorFn = const char *(__stdcall *)();
using AilStreamSampleHandleFn = uint32_t(__stdcall *)(uint32_t stream);
using AilDigitalConfigFn = void(__stdcall *)(uint32_t digDriver, int32_t *rate,
                                             int32_t *format, char *info);
using MixerMergeFn = void(__stdcall *)(const void **srcPtr, uint32_t *srcFract,
                                       const void *srcEnd, int32_t **destPtr,
                                       const void *destEnd, int32_t *leftVal,
                                       int32_t *rightVal, int32_t playbackRatio,
                                       int32_t scaleLeft, int32_t scaleRight,
                                       uint32_t operation, int32_t reverb);

using FindPlayerVehicleFn = void *(__cdecl *)();
using FindPlayerPedFn = void *(__cdecl *)();
using TextGetFn = const wchar_t *(__thiscall *)(void *self, const char *key);

using FontVoidFn = void(__cdecl *)();
using FontScaleFn = void(__cdecl *)(float w, float h);
using FontColorFn = void(__cdecl *)(const CRGBA *color);
using FontFloatFn = void(__cdecl *)(float val);
using FontStyleFn = void(__cdecl *)(int16_t style);
using FontPrintStringFn = void(__cdecl *)(float x, float y, const wchar_t *s);

using PadGetFn = void *(__cdecl *)(int32_t pad);
using PadChangeStationFn = bool(__thiscall *)(void *pad);
using AudioPlayOneShotFn = void(__thiscall *)(void *audioMgr,
                                              int32_t entityIndex,
                                              uint16_t sound, float vol);

struct HookEntry {
  uintptr_t addr = 0;
  uint8_t origBytes[16] = {};
  size_t patchLen = 0;
  uint8_t *trampoline = nullptr;
  bool active = false;
};

struct CustomStationState {
  const char *tag = nullptr;
  uint32_t stream = 0;
  uint32_t staticStream = 0;
  bool paused = false;
  int32_t lastProgVol = -1;
  int32_t lastStaticVol = -1;
  int32_t savedPosMs = 0;
  int32_t totalMs = 0;
  bool hasSavedPos = false;
  uint64_t anchorPlayMs = 0;
  DWORD progRetryTick = 0;
  DWORD staticRetryTick = 0;
  std::string progPath;
  std::string staticPath;
};

// Direct Form II Transposed stereo biquad filter (64-bit precision)
struct BiquadState {
  double b0 = 1.0;
  double b1 = 0.0;
  double b2 = 0.0;
  double a1 = 0.0;
  double a2 = 0.0;
  double z1L = 0.0;
  double z2L = 0.0;
  double z1R = 0.0;
  double z2R = 0.0;

  void ResetMemory() {
    z1L = 0.0;
    z2L = 0.0;
    z1R = 0.0;
    z2R = 0.0;
  }

  void SetIdentity() {
    b0 = 1.0;
    b1 = 0.0;
    b2 = 0.0;
    a1 = 0.0;
    a2 = 0.0;
  }

  void SetLowPass(double sampleRate, double cutoffHz) {
    if (cutoffHz <= 20.0 || cutoffHz >= sampleRate * 0.45) {
      SetIdentity();
      return;
    }
    const double w0 = 2.0 * kPi * (cutoffHz / sampleRate);
    const double cosW0 = std::cos(w0);
    const double sinW0 = std::sin(w0);
    const double alpha = sinW0 / (2.0 * 0.7071067811865475); // Butterworth
    const double invA0 = 1.0 / (1.0 + alpha);
    b0 = ((1.0 - cosW0) * 0.5) * invA0;
    b1 = (1.0 - cosW0) * invA0;
    b2 = b0;
    a1 = (-2.0 * cosW0) * invA0;
    a2 = (1.0 - alpha) * invA0;
  }

  void SetHighPass(double sampleRate, double cutoffHz) {
    if (cutoffHz <= 5.0 || cutoffHz >= sampleRate * 0.45) {
      SetIdentity();
      return;
    }
    const double w0 = 2.0 * kPi * (cutoffHz / sampleRate);
    const double cosW0 = std::cos(w0);
    const double sinW0 = std::sin(w0);
    const double alpha = sinW0 / (2.0 * 0.7071067811865475); // Butterworth
    const double invA0 = 1.0 / (1.0 + alpha);
    b0 = ((1.0 + cosW0) * 0.5) * invA0;
    b1 = -(1.0 + cosW0) * invA0;
    b2 = b0;
    a1 = (-2.0 * cosW0) * invA0;
    a2 = (1.0 - alpha) * invA0;
  }

  void SetPeaking(double sampleRate, double centerHz, double q, double gainDb) {
    if (std::fabs(gainDb) < 0.05 || centerHz <= 20.0 ||
        centerHz >= sampleRate * 0.45) {
      SetIdentity();
      return;
    }
    const double a = std::pow(10.0, gainDb / 40.0);
    const double w0 = 2.0 * kPi * (centerHz / sampleRate);
    const double cosW0 = std::cos(w0);
    const double sinW0 = std::sin(w0);
    const double alpha = sinW0 / (2.0 * q);
    const double invA0 = 1.0 / (1.0 + alpha / a);
    b0 = (1.0 + alpha * a) * invA0;
    b1 = (-2.0 * cosW0) * invA0;
    b2 = (1.0 - alpha * a) * invA0;
    a1 = b1;
    a2 = (1.0 - alpha / a) * invA0;
  }

  inline double ProcessL(double x) {
    const double y = b0 * x + z1L;
    z1L = b1 * x - a1 * y + z2L;
    z2L = b2 * x - a2 * y;
    return y;
  }

  inline double ProcessR(double x) {
    const double y = b0 * x + z1R;
    z1R = b1 * x - a1 * y + z2R;
    z2R = b2 * x - a2 * y;
    return y;
  }
};

enum DspSlotIndex {
  DSP_WLSU_PROG = 0,
  DSP_WLSU_STATIC = 1,
  DSP_WTOK_PROG = 2,
  DSP_WTOK_STATIC = 3,
  DSP_HEAD_PROG = 4,
  DSP_HEAD_STATIC = 5,
  DSP_LIPS_PROG = 6,
  DSP_LIPS_STATIC = 7,
  DSP_NATIVE_CH0 = 8,
  DSP_SLOT_COUNT = 9,
};

struct DspTargetParams {
  uint32_t hSample = 0;
  uint32_t enabled = 0;
  float lpfCutoffHz = 0.0f; // <= 0 disables LPF
  float hpfCutoffHz = 0.0f; // <= 0 disables HPF
  float peakDb = 0.0f;      // Portable speaker mid presence around 1850 Hz
  float monoMix = 0.0f;     // 0.0 = stereo, 1.0 = mono (0.5 * (L + R))
  uint32_t sampleRate = 44100;
};

struct DspRuntimeState {
  uint32_t lastHandle = 0;
  uint32_t lastSampleRate = 0;
  bool wasEnabled = false;
  double curLpfHz = 0.0;
  double curHpfHz = 0.0;
  double curPeakDb = 0.0;
  double curMonoMix = 0.0;
  BiquadState hpf;
  BiquadState hpf2;
  BiquadState peak;
  BiquadState lpf;

  void Reset() {
    lastHandle = 0;
    lastSampleRate = 0;
    wasEnabled = false;
    curLpfHz = 0.0;
    curHpfHz = 0.0;
    curPeakDb = 0.0;
    curMonoMix = 0.0;
    hpf.ResetMemory();
    hpf2.ResetMemory();
    peak.ResetMemory();
    lpf.ResetMemory();
    hpf.SetIdentity();
    hpf2.SetIdentity();
    peak.SetIdentity();
    lpf.SetIdentity();
  }
};

struct DspChannelSlot {
  volatile LONG seq = 0; // Even = stable, odd = writer updating
  DspTargetParams target;
  DspRuntimeState runtime; // Owned exclusively by Miles mixer thread
};

std::string g_asiDir;
std::string g_exeDir;
std::string g_logPath;
std::vector<HookEntry> g_hooks;
bool g_deferredInstalled = false;

CRITICAL_SECTION g_radioLock;
bool g_radioLockInit = false;
volatile bool g_shuttingDown = false;
volatile LONG g_mixerHookActive = 0;
volatile LONG g_dspAppliedMask = 0;
LONG g_loggedDspMask = 0;
volatile LONG g_ssMergeCallCount = 0;
volatile LONG g_mix3dCallCount = 0;
volatile LONG g_mixerMergeCallCount = 0;
volatile LONG g_ssMergeMatchSource = 0;
LONG g_loggedSsMatchSource = 0;
bool g_loggedActiveSlotOnce = false;
bool g_loggedSampleHandleMissing = false;
int g_dspMissDiagCount = 0;
DWORD g_lastDspDiagTick = 0;
volatile uint32_t g_lastMissedDirectSample = 0;
volatile uint32_t g_lastMissedLeftVal = 0;
volatile uint32_t g_lastMissedRightVal = 0;
volatile uint32_t g_lastMissedTlsSample = 0;
volatile uint32_t g_lastMissedOp = 0;
volatile uint32_t g_lastSsEax = 0;
volatile uint32_t g_lastSsEcx = 0;
volatile uint32_t g_lastSsEdx = 0;
volatile uint32_t g_lastSsEsi = 0;
volatile uint32_t g_lastSsArg1 = 0;
DWORD g_mixerTlsIdx = TLS_OUT_OF_INDEXES;
bool g_windowInactive = false;
bool g_focusLost = false;

MusicBoolFn g_origInitialise = nullptr;
MusicVoidFn g_origResetMusicAfterReload = nullptr;
MusicSetRadioByScriptFn g_origSetRadioByScript = nullptr;
MusicVoidFn g_origServiceFrontEndMode = nullptr;
MusicVoidFn g_origServiceGameMode = nullptr;
MusicVoidFn g_origServiceAmbience = nullptr;
MusicBoolFn g_origServiceTrack = nullptr;
MusicPlayFrontEndTrackFn g_origPlayFrontEndTrack = nullptr;
MusicVoidFn g_origStopFrontEndTrack = nullptr;
MusicBoolFn g_origPlayerInCar = nullptr;
MusicUint8Fn g_origGetCarTuning = nullptr;
MusicUint8Fn g_origGetNextCarTuning = nullptr;
MusicUsesPoliceRadioFn g_origUsesPoliceRadio = nullptr;
MusicVoidFn g_origDisplayRadioStationName = nullptr;
TextGetFn g_origTextGet = nullptr;
AutomobileCtorFn g_origAutomobileCtor = nullptr;
AudioServiceFn g_origAudioService = nullptr;
SampleTerminateFn g_origSampleTerminate = nullptr;
SampleSetStreamedVolFn g_origSetStreamedVolume = nullptr;
PadChangeStationFn g_origPadChangeStation = nullptr;
AudioPlayOneShotFn g_origAudioPlayOneShot = nullptr;
MixerMergeFn g_origMixerMerge = nullptr;
void *g_origSsMergeTramp = nullptr;

AilStreamSampleHandleFn g_fnStreamSampleHandle = nullptr;
AilDigitalConfigFn g_fnDigitalConfig = nullptr;
AilSetStreamPositionFn g_fnSetStreamPosition = nullptr;
bool g_useStreamStructSampleOffset = false;

void *g_lastPlayerVeh = nullptr;
uint8_t g_currentStation = RADIO_OFF;
uint8_t g_scriptForcedStation = 0xFF;
bool g_wasWastedOrBusted = false;
bool g_clearScriptRadioPending = false;
bool g_emergencyRadioShown = false;
bool g_wtokLiftBridge = false;
int32_t g_onFootRadioFade = 100;
DWORD g_lastFadeTick = 0;
int32_t g_pendingScrollSteps = 0;
int32_t g_wheelDeltaAccum = 0;
DWORD g_lastWheelTick = 0;
bool g_inRadioCarActive = false;
bool g_didNextCarTuning = false;
bool g_inOrigServiceGameMode = false;
bool g_suppressWheelEcho = false;
bool g_suppressCarEntryClick = false;
DWORD g_carEntrySuppressUntilTick = 0;
int32_t g_pressesAtOrigEntry = 0;
int32_t g_wrappedRetuneBonus = 0;
bool g_frontendCustomHeadActive = false;
WNDPROC g_origWndProc = nullptr;
HWND g_gameHwnd = nullptr;

uint64_t g_radioActivePlayMs = 0;
DWORD g_radioLastServiceTick = 0;
DWORD g_radioResolveRetryTick = 0;

float g_nativeProgGain = 1.0f;
float g_nativeStaticGain = 0.0f;
float g_headProgGain = 1.0f;
float g_headStaticGain = 0.0f;
uint8_t g_lastNativeCh0Vol = 100;
uint8_t g_lastNativeCh0Pan = 63;
int32_t g_lastAppliedHeadVol = -1;

CustomStationState g_wlsuState = {"WLSU"};
CustomStationState g_wtokState = {"WTOK"};
CustomStationState g_headState = {"HEAD"};
CustomStationState g_lipsState = {"LIPS"};
CustomStationState g_nativeStaticState = {"NATIVE"};
DspChannelSlot g_dspSlots[DSP_SLOT_COUNT] = {};

const wchar_t kWkwsLabel[] = L"WKWS 94.8";
const wchar_t kKpsaLabel[] = L"WPSA 109.1";
const wchar_t kLipsLabel[] = L"Liberty Soul FM";
const wchar_t kPoliceScannerLabel[] = L"Police Scanner";
const wchar_t kRadioOffLabel[] = L"Radio Off";
const wchar_t kWlsuLabel[] = L"WLSU 88.5";
const wchar_t kWtokLabel[] = L"WTOK - Radio Tokyo";

inline bool IsCustomRadioStation(uint8_t station) {
  return station == WLSU_RADIO || station == WTOK_RADIO;
}

inline bool IsCustomHeadActive() { return !g_headState.progPath.empty(); }

inline bool IsCustomLipsActive() { return !g_lipsState.progPath.empty(); }

inline bool UsesCustomStream(uint8_t station) {
  return IsCustomRadioStation(station) ||
         (station == HEAD_RADIO && IsCustomHeadActive()) ||
         (station == LIPS_106 && IsCustomLipsActive());
}

inline float Clamp01(float v) {
  if (v < 0.0f) {
    return 0.0f;
  }
  if (v > 1.0f) {
    return 1.0f;
  }
  return v;
}

inline uint8_t &MusicU8(void *self, size_t off) {
  return *reinterpret_cast<uint8_t *>(reinterpret_cast<uintptr_t>(self) + off);
}

void WriteLog(const char *line) {
  if (g_logPath.empty() || !line) {
    return;
  }
  HANDLE f = CreateFileA(g_logPath.c_str(), FILE_APPEND_DATA,
                         FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr,
                         OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (f == INVALID_HANDLE_VALUE) {
    return;
  }
  DWORD written = 0;
  WriteFile(f, line, static_cast<DWORD>(std::strlen(line)), &written, nullptr);
  WriteFile(f, "\r\n", 2, &written, nullptr);
  CloseHandle(f);
}

std::string DirOfPath(const std::string &fullPath) {
  const size_t pos = fullPath.find_last_of("\\/");
  if (pos == std::string::npos) {
    return std::string();
  }
  return fullPath.substr(0, pos);
}

void InitLogPath(HMODULE hModule) {
  char buf[MAX_PATH] = {};
  if (GetModuleFileNameA(hModule, buf, MAX_PATH) > 0) {
    g_asiDir = DirOfPath(buf);
  }
  if (GetModuleFileNameA(nullptr, buf, MAX_PATH) > 0) {
    g_exeDir = DirOfPath(buf);
  }
  if (!g_exeDir.empty()) {
    g_logPath = g_exeDir + "\\Radio.log";
  } else if (!g_asiDir.empty()) {
    g_logPath = g_asiDir + "\\Radio.log";
  } else {
    g_logPath = "Radio.log";
  }
  HANDLE f = CreateFileA(g_logPath.c_str(), GENERIC_WRITE,
                         FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr,
                         CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (f != INVALID_HANDLE_VALUE) {
    CloseHandle(f);
  }
}

std::string ResolveAudioAsset(const char *fileName) {
  if (!fileName || !fileName[0]) {
    return std::string();
  }
  if (!g_asiDir.empty()) {
    const std::string cands[] = {
        g_asiDir + "\\audio\\EC\\" + fileName,
        g_asiDir + "\\audio\\" + fileName,
        g_asiDir + "\\" + fileName,
    };
    for (const auto &cand : cands) {
      if (GetFileAttributesA(cand.c_str()) != INVALID_FILE_ATTRIBUTES) {
        return cand;
      }
    }
  }
  if (!g_exeDir.empty()) {
    const std::string cands[] = {
        g_exeDir + "\\audio\\EC\\" + fileName,
        g_exeDir + "\\audio\\" + fileName,
    };
    for (const auto &cand : cands) {
      if (GetFileAttributesA(cand.c_str()) != INVALID_FILE_ATTRIBUTES) {
        return cand;
      }
    }
  }
  const std::string relCands[] = {
      std::string("audio\\EC\\") + fileName,
      std::string("audio\\") + fileName,
  };
  for (const auto &rel : relCands) {
    if (GetFileAttributesA(rel.c_str()) != INVALID_FILE_ATTRIBUTES) {
      return rel;
    }
  }
  return std::string();
}

void EnsureAudioPathsResolved(DWORD now) {
  const bool wlsuReady =
      !g_wlsuState.progPath.empty() && !g_wlsuState.staticPath.empty();
  const bool wtokReady =
      !g_wtokState.progPath.empty() && !g_wtokState.staticPath.empty();
  const bool headReady =
      !g_headState.progPath.empty() && !g_headState.staticPath.empty();
  const bool lipsReady =
      !g_lipsState.progPath.empty() && !g_lipsState.staticPath.empty();
  if (wlsuReady && wtokReady && headReady && lipsReady) {
    return;
  }
  if (now < g_radioResolveRetryTick) {
    return;
  }
  g_radioResolveRetryTick = now + 1000;

  if (g_wlsuState.progPath.empty()) {
    g_wlsuState.progPath = ResolveAudioAsset("WLSU.mp3");
    if (!g_wlsuState.progPath.empty()) {
      std::string msg = "Resolved WLSU program: " + g_wlsuState.progPath;
      WriteLog(msg.c_str());
    }
  }
  if (g_wlsuState.staticPath.empty()) {
    g_wlsuState.staticPath = ResolveAudioAsset("WLSU_static.wav");
    if (!g_wlsuState.staticPath.empty()) {
      std::string msg = "Resolved WLSU static: " + g_wlsuState.staticPath;
      WriteLog(msg.c_str());
    }
  }

  if (g_wtokState.progPath.empty()) {
    g_wtokState.progPath = ResolveAudioAsset("WTOK.mp3");
    if (g_wtokState.progPath.empty()) {
      g_wtokState.progPath = ResolveAudioAsset("WTOK-Radio-Tokyo.mp3");
    }
    if (!g_wtokState.progPath.empty()) {
      std::string msg = "Resolved WTOK program: " + g_wtokState.progPath;
      WriteLog(msg.c_str());
    }
  }
  if (g_wtokState.staticPath.empty()) {
    g_wtokState.staticPath = ResolveAudioAsset("static.wav");
    if (!g_wtokState.staticPath.empty()) {
      std::string msg = "Resolved WTOK static: " + g_wtokState.staticPath;
      WriteLog(msg.c_str());
    }
  }

  if (g_headState.progPath.empty()) {
    g_headState.progPath = ResolveAudioAsset("WKWS.mp3");
    if (g_headState.progPath.empty()) {
      g_headState.progPath = ResolveAudioAsset("HEAD.mp3");
    }
    if (!g_headState.progPath.empty()) {
      std::string msg = "Resolved HEAD program: " + g_headState.progPath;
      WriteLog(msg.c_str());
    }
  }
  if (g_headState.staticPath.empty()) {
    g_headState.staticPath = ResolveAudioAsset("static.wav");
    if (!g_headState.staticPath.empty()) {
      std::string msg = "Resolved HEAD static: " + g_headState.staticPath;
      WriteLog(msg.c_str());
    }
  }
  if (g_nativeStaticState.staticPath.empty()) {
    g_nativeStaticState.staticPath = ResolveAudioAsset("static.wav");
    if (!g_nativeStaticState.staticPath.empty()) {
      std::string msg =
          "Resolved NATIVE static: " + g_nativeStaticState.staticPath;
      WriteLog(msg.c_str());
    }
  }
  if (g_lipsState.progPath.empty()) {
    g_lipsState.progPath = ResolveAudioAsset("LibertySoul.mp3");
    if (g_lipsState.progPath.empty()) {
      g_lipsState.progPath = ResolveAudioAsset("LIPS.mp3");
    }
    if (!g_lipsState.progPath.empty()) {
      std::string msg = "Resolved LIPS program: " + g_lipsState.progPath;
      WriteLog(msg.c_str());
    }
  }
  if (g_lipsState.staticPath.empty()) {
    g_lipsState.staticPath = ResolveAudioAsset("static.wav");
    if (!g_lipsState.staticPath.empty()) {
      std::string msg = "Resolved LIPS static: " + g_lipsState.staticPath;
      WriteLog(msg.c_str());
    }
  }
}

void EnsureMssHelpersResolved() {
  if ((g_fnStreamSampleHandle || g_useStreamStructSampleOffset) &&
      g_fnDigitalConfig) {
    return;
  }
  HMODULE mss = GetModuleHandleA("Mss32.dll");
  if (!mss) {
    return;
  }
  if (!g_fnStreamSampleHandle && !g_useStreamStructSampleOffset) {
    g_fnStreamSampleHandle = reinterpret_cast<AilStreamSampleHandleFn>(
        GetProcAddress(mss, "_AIL_stream_sample_handle@4"));
    if (!g_fnStreamSampleHandle) {
      const uint8_t *p = reinterpret_cast<const uint8_t *>(
          reinterpret_cast<uintptr_t>(mss) + RVA_MSS_STREAM_VOLUME);
      if (p[0] == 0x8B && p[1] == 0x44 && p[2] == 0x24 && p[3] == 0x04 &&
          p[4] == 0x85 && p[5] == 0xC0 && p[6] == 0x74 && p[7] == 0x0C &&
          p[8] == 0x8B && p[9] == 0x40 && p[10] == OFF_HSTREAM_SAMPLE &&
          p[11] == 0x50) {
        g_useStreamStructSampleOffset = true;
        WriteLog("Resolved HSTREAM->HSAMPLE at +0x0C (Mss32.dll v6.1a)");
      } else if (!g_loggedSampleHandleMissing) {
        g_loggedSampleHandleMissing = true;
        WriteLog("GetProcAddress(_AIL_stream_sample_handle@4) FAILED");
      }
    }
  }
  if (!g_fnDigitalConfig) {
    g_fnDigitalConfig = reinterpret_cast<AilDigitalConfigFn>(
        GetProcAddress(mss, "_AIL_digital_configuration@16"));
  }
  if (!g_fnSetStreamPosition) {
    g_fnSetStreamPosition = reinterpret_cast<AilSetStreamPositionFn>(
        GetProcAddress(mss, "_AIL_set_stream_position@8"));
  }
}

inline uint32_t AilOpenStream(uint32_t digDriver, const char *filename) {
  auto fn = *reinterpret_cast<const AilOpenStreamFn *>(IAT_AIL_OPEN_STREAM);
  return (fn && digDriver && filename) ? fn(digDriver, filename, 0) : 0;
}

inline void AilCloseStream(uint32_t stream) {
  auto fn = *reinterpret_cast<const AilCloseStreamFn *>(IAT_AIL_CLOSE_STREAM);
  if (fn && stream) {
    fn(stream);
  }
}

inline void AilPauseStream(uint32_t stream, int32_t pause) {
  auto fn = *reinterpret_cast<const AilPauseStreamFn *>(IAT_AIL_PAUSE_STREAM);
  if (fn && stream) {
    fn(stream, pause);
  }
}

inline void AilStartStream(uint32_t stream) {
  auto fn = *reinterpret_cast<const AilStartStreamFn *>(IAT_AIL_START_STREAM);
  if (fn && stream) {
    fn(stream);
  }
}

inline void AilServiceStream(uint32_t stream, int32_t fillup) {
  auto fn =
      *reinterpret_cast<const AilServiceStreamFn *>(IAT_AIL_SERVICE_STREAM);
  if (fn && stream) {
    fn(stream, fillup);
  }
}

inline int32_t AilStreamStatus(uint32_t stream) {
  auto fn = *reinterpret_cast<const AilStreamStatusFn *>(IAT_AIL_STREAM_STATUS);
  return (fn && stream) ? fn(stream) : 0;
}

inline void AilSetStreamLoopCount(uint32_t stream, int32_t count) {
  auto fn = *reinterpret_cast<const AilSetStreamLoopCountFn *>(
      IAT_AIL_SET_STREAM_LOOP_COUNT);
  if (fn && stream) {
    fn(stream, count);
  }
}

inline bool AilStreamMsPosition(uint32_t stream, int32_t *totalMs,
                                int32_t *currentMs) {
  auto fn = *reinterpret_cast<const AilStreamMsPositionFn *>(
      IAT_AIL_STREAM_MS_POSITION);
  if (!fn || !stream) {
    return false;
  }
  fn(stream, totalMs, currentMs);
  return true;
}

inline void AilSetStreamMsPosition(uint32_t stream, int32_t posMs) {
  auto fn = *reinterpret_cast<const AilSetStreamMsPositionFn *>(
      IAT_AIL_SET_STREAM_MS_POSITION);
  if (fn && stream) {
    fn(stream, posMs);
  }
}

extern "C" __declspec(dllexport) void __cdecl Eventide_SeekWkwsMs(int32_t ms) {
  if (ms < 0) {
    return;
  }
  g_headState.savedPosMs = ms;
  g_headState.hasSavedPos = true;
  g_headState.anchorPlayMs = g_radioActivePlayMs;
  g_currentStation = HEAD_RADIO;
  if (g_headState.stream) {
    AilSetStreamMsPosition(g_headState.stream, ms);
  }
}

inline void AilSetStreamVolume(uint32_t stream, int32_t volume) {
  auto fn = *reinterpret_cast<const AilSetStreamVolumeFn *>(
      IAT_AIL_SET_STREAM_VOLUME);
  if (fn && stream) {
    fn(stream, volume);
  }
}

inline uint32_t AilStreamSampleHandle(uint32_t stream) {
  if (!stream) {
    return 0;
  }
  EnsureMssHelpersResolved();
  if (g_fnStreamSampleHandle) {
    return g_fnStreamSampleHandle(stream);
  }
  if (g_useStreamStructSampleOffset) {
    return *reinterpret_cast<const uint32_t *>(static_cast<uintptr_t>(stream) +
                                               OFF_HSTREAM_SAMPLE);
  }
  return 0;
}

uint32_t QueryDigitalSampleRate() {
  EnsureMssHelpersResolved();
  const uint32_t digDriver =
      *reinterpret_cast<const uint32_t *>(ADDR_DIG_DRIVER);
  if (!g_fnDigitalConfig || !digDriver) {
    return 44100u;
  }
  int32_t rate = 44100;
  g_fnDigitalConfig(digDriver, &rate, nullptr, nullptr);
  if (rate < 8000 || rate > 192000) {
    return 44100u;
  }
  return static_cast<uint32_t>(rate);
}

const char *GetAilLastError() {
  HMODULE mss = GetModuleHandleA("Mss32.dll");
  if (!mss) {
    return "Mss32.dll not loaded";
  }
  auto fn = reinterpret_cast<AilLastErrorFn>(
      GetProcAddress(mss, "_AIL_last_error@0"));
  if (!fn) {
    return "AIL_last_error unavailable";
  }
  const char *err = fn();
  return (err && err[0]) ? err : "(empty)";
}

bool IsMilesReady() {
  return (*reinterpret_cast<const uint8_t *>(ADDR_SAMPLE_INIT) != 0) &&
         (*reinterpret_cast<const uint32_t *>(ADDR_DIG_DRIVER) != 0);
}

void StopNativeStreamChannel0() {
  void *sampleMgr = reinterpret_cast<void *>(ADDR_SAMPLE_MANAGER);
  auto isStreamPlaying =
      reinterpret_cast<SampleIsStreamPlayingFn>(ADDR_SAMPLE_IS_STREAM_PLAYING);
  if (isStreamPlaying(sampleMgr, 0)) {
    auto setStreamedVol = g_origSetStreamedVolume
                              ? g_origSetStreamedVolume
                              : reinterpret_cast<SampleSetStreamedVolFn>(
                                    ADDR_SAMPLE_SET_STREAMED_VOL);
    setStreamedVol(sampleMgr, 0, 63, 0, 0);
    auto stopStreamed = reinterpret_cast<SampleStopStreamedFileFn>(
        ADDR_SAMPLE_STOP_STREAMED_FILE);
    stopStreamed(sampleMgr, 0);
  }
}

void PublishDspSlot(DspSlotIndex idx, const DspTargetParams &params) {
  DspChannelSlot &slot = g_dspSlots[idx];
  InterlockedIncrement(&slot.seq);
  _ReadWriteBarrier();
  slot.target = params;
  _ReadWriteBarrier();
  InterlockedIncrement(&slot.seq);
}

void ResetAllDspSlots() {
  const DspTargetParams empty{};
  for (int i = 0; i < DSP_SLOT_COUNT; ++i) {
    PublishDspSlot(static_cast<DspSlotIndex>(i), empty);
  }
}

void ResetStationStreamHandles(CustomStationState &st, bool clearSavedPos) {
  st.stream = 0;
  st.staticStream = 0;
  st.paused = false;
  st.lastProgVol = -1;
  st.lastStaticVol = -1;
  if (clearSavedPos) {
    st.savedPosMs = 0;
    st.totalMs = 0;
    st.hasSavedPos = false;
    st.anchorPlayMs = 0;
  }
}

void CloseStationStreams(CustomStationState &st, bool savePosition) {
  if (st.stream == 0 && st.staticStream == 0) {
    if (!savePosition) {
      ResetStationStreamHandles(st, true);
    }
    return;
  }
  if (!IsMilesReady()) {
    ResetStationStreamHandles(st, !savePosition);
    return;
  }

  if (st.stream != 0) {
    if (savePosition) {
      int32_t totalMs = 0;
      int32_t curMs = -1;
      if (AilStreamMsPosition(st.stream, &totalMs, &curMs) && curMs >= 0) {
        st.savedPosMs = curMs;
        st.totalMs = totalMs;
        st.anchorPlayMs = g_radioActivePlayMs;
        st.hasSavedPos = true;
      }
    }
    AilSetStreamVolume(st.stream, 0);
    AilPauseStream(st.stream, 1);
    AilCloseStream(st.stream);
  }
  if (st.staticStream != 0) {
    AilSetStreamVolume(st.staticStream, 0);
    AilPauseStream(st.staticStream, 1);
    AilCloseStream(st.staticStream);
  }

  ResetStationStreamHandles(st, !savePosition);
}

void CloseAllCustomStreams(bool savePosition) {
  CloseStationStreams(g_wlsuState, savePosition);
  CloseStationStreams(g_wtokState, savePosition);
  CloseStationStreams(g_headState, savePosition ? IsCustomHeadActive() : false);
  CloseStationStreams(g_lipsState, savePosition ? IsCustomLipsActive() : false);
  CloseStationStreams(g_nativeStaticState, false);
}

__declspec(noinline) void __stdcall SetCurrentMixSample(uint32_t hSample) {
  if (g_mixerTlsIdx != TLS_OUT_OF_INDEXES) {
    TlsSetValue(g_mixerTlsIdx,
                reinterpret_cast<LPVOID>(static_cast<uintptr_t>(hSample)));
  }
}

inline uint32_t GetCurrentMixSample() {
  if (g_mixerTlsIdx == TLS_OUT_OF_INDEXES) {
    return 0;
  }
  return static_cast<uint32_t>(
      reinterpret_cast<uintptr_t>(TlsGetValue(g_mixerTlsIdx)));
}

void UpdateCustomRadioStreams();

#include "RadioDsp.hpp"
#include "RadioHooks.hpp"

__declspec(noinline) void __stdcall
CaptureSsMergeSample(uint32_t regEax, uint32_t regEcx, uint32_t regEdx,
                     uint32_t regEsi, uint32_t stackArg1) {
  InterlockedIncrement(&g_ssMergeCallCount);
  int matchSource = 0;
  const uint32_t matched = MatchActiveDspCandidate(
      regEcx, regEax, regEdx, regEsi, stackArg1, &matchSource);
  if (matched != 0) {
    SetCurrentMixSample(matched);
    if (matchSource != 0) {
      g_ssMergeMatchSource = matchSource;
    }
    return;
  }
  if (g_dspAppliedMask == 0 && !g_shuttingDown) {
    g_lastSsEax = regEax;
    g_lastSsEcx = regEcx;
    g_lastSsEdx = regEdx;
    g_lastSsEsi = regEsi;
    g_lastSsArg1 = stackArg1;
  }
  SetCurrentMixSample(regEcx);
}

__declspec(noinline) void __stdcall SetCurrentMixSample3d(uint32_t hSample) {
  InterlockedIncrement(&g_mix3dCallCount);
  SetCurrentMixSample(hSample);
}

__declspec(naked) void Hook_SsMergeNaked() {
  __asm {
    pushfd
    pushad
    mov edi, [esp + 40]
    push edi
    push esi
    push edx
    push ecx
    push eax
    call CaptureSsMergeSample
    popad
    popfd
    jmp dword ptr [g_origSsMergeTramp]
  }
}

__declspec(naked) void Hook_Mix3dCallSiteNaked() {
  __asm {
    pushfd
    pushad
    push esi
    call SetCurrentMixSample3d
    popad
    popfd
    jmp dword ptr [esi + 0x220]
  }
}

bool IsMP3ChannelAvailable() {
  auto isMP3Avail =
      reinterpret_cast<SampleIsMP3AvailFn>(ADDR_SAMPLE_IS_MP3_AVAILABLE);
  return isMP3Avail(reinterpret_cast<void *>(ADDR_SAMPLE_MANAGER));
}

inline float GetEntityPosX(const void *entity) {
  return *reinterpret_cast<const float *>(reinterpret_cast<uintptr_t>(entity) +
                                          OFF_ENTITY_POS);
}

inline float GetEntityPosY(const void *entity) {
  return *reinterpret_cast<const float *>(reinterpret_cast<uintptr_t>(entity) +
                                          OFF_ENTITY_POS + sizeof(float));
}

inline float GetEntityPosZ(const void *entity) {
  return *reinterpret_cast<const float *>(reinterpret_cast<uintptr_t>(entity) +
                                          OFF_ENTITY_POS + 2 * sizeof(float));
}

const void *GetPlayerEntity() {
  auto findPlayerVeh =
      reinterpret_cast<FindPlayerVehicleFn>(ADDR_FIND_PLAYER_VEHICLE);
  auto findPlayerPed = reinterpret_cast<FindPlayerPedFn>(ADDR_FIND_PLAYER_PED);
  void *entity = findPlayerVeh();
  if (!entity) {
    entity = findPlayerPed();
  }
  return entity;
}

bool IsOnLiftBridgeAfterLoop(float px, float py, float pz) {
  if (!g_wtokLiftBridge) {
    g_wtokLiftBridge = (px <= -35.0f && px >= -575.0f && py >= -658.0f &&
                        py <= -604.0f && pz >= 34.0f);
  } else {
    g_wtokLiftBridge = (px <= -26.0f && px >= -585.0f && py >= -662.0f &&
                        py <= -600.0f && pz >= 32.5f);
  }
  return g_wtokLiftBridge;
}

bool IsWlsuAvailable() {
  const int32_t coll =
      *reinterpret_cast<const int32_t *>(ADDR_COLLISION_IN_MEMORY);
  if (coll == LEVEL_INDUSTRIAL) {
    return true;
  }
  if (coll == LEVEL_COMMERCIAL || coll == LEVEL_SUBURBAN) {
    const void *entity = GetPlayerEntity();
    if (entity) {
      IsOnLiftBridgeAfterLoop(GetEntityPosX(entity), GetEntityPosY(entity),
                              GetEntityPosZ(entity));
    }
    return true;
  }
  return false;
}

bool IsWtokAvailable() {
  const int32_t coll =
      *reinterpret_cast<const int32_t *>(ADDR_COLLISION_IN_MEMORY);
  if (coll == LEVEL_INDUSTRIAL) {
    g_wtokLiftBridge = false;
    return true;
  }
  if (coll == LEVEL_COMMERCIAL || coll == LEVEL_SUBURBAN) {
    const void *entity = GetPlayerEntity();
    if (entity) {
      IsOnLiftBridgeAfterLoop(GetEntityPosX(entity), GetEntityPosY(entity),
                              GetEntityPosZ(entity));
    } else {
      g_wtokLiftBridge = false;
    }
    return true;
  }
  g_wtokLiftBridge = false;
  return false;
}

inline bool IsStationAvailable(uint8_t station, bool mp3Avail, bool wtokAvail,
                               bool wlsuAvail) {
  if (station == WTOK_RADIO) {
    return wtokAvail;
  }
  if (station == WLSU_RADIO) {
    return wlsuAvail;
  }
  if (station == USERTRACK) {
    return mp3Avail;
  }
  return true;
}

inline uint8_t GetEntityStatus(const void *entity) {
  return static_cast<uint8_t>(
      *reinterpret_cast<const uint8_t *>(reinterpret_cast<uintptr_t>(entity) +
                                         OFF_ENTITY_STATUS_BYTE) >>
      3);
}

inline int16_t GetEntityModelIndex(const void *entity) {
  return *reinterpret_cast<const int16_t *>(
      reinterpret_cast<uintptr_t>(entity) + OFF_ENTITY_MODEL_INDEX);
}

inline int32_t GetPedState(const void *ped) {
  return *reinterpret_cast<const int32_t *>(reinterpret_cast<uintptr_t>(ped) +
                                            OFF_PED_STATE);
}

inline float GetPedHealth(const void *ped) {
  return *reinterpret_cast<const float *>(reinterpret_cast<uintptr_t>(ped) +
                                          OFF_PED_HEALTH);
}

bool IsPlayerInRadioBoat() {
  auto findPlayerVeh =
      reinterpret_cast<FindPlayerVehicleFn>(ADDR_FIND_PLAYER_VEHICLE);
  void *veh = findPlayerVeh();
  if (!veh) {
    return false;
  }
  const int16_t model = GetEntityModelIndex(veh);
  // Omit MI_GHOST if you want bare-bones dinghies to keep the pocket radio
  return model == MI_PREDATOR || model == MI_SPEEDER || model == MI_REEFER;
}

bool IsPlayerInCityBus() {
  auto findPlayerVeh =
      reinterpret_cast<FindPlayerVehicleFn>(ADDR_FIND_PLAYER_VEHICLE);
  void *veh = findPlayerVeh();
  return veh != nullptr && GetEntityModelIndex(veh) == MI_BUS;
}

bool IsPlayerWastedOrBusted() {
  const uint8_t focus =
      *reinterpret_cast<const uint8_t *>(ADDR_PLAYER_IN_FOCUS);
  if (focus < 2) {
    const uintptr_t playerInfo =
        ADDR_WORLD_PLAYERS + static_cast<size_t>(focus) * SIZEOF_PLAYER_INFO;
    const uint8_t wbState = *reinterpret_cast<const uint8_t *>(
        playerInfo + OFF_PLAYERINFO_WB_STATE);
    if (wbState == WBSTATE_WASTED || wbState == WBSTATE_BUSTED) {
      return true;
    }
  }

  auto findPlayerPed = reinterpret_cast<FindPlayerPedFn>(ADDR_FIND_PLAYER_PED);
  void *ped = findPlayerPed();
  if (ped) {
    const int32_t pedState = GetPedState(ped);
    if (pedState == PEDSTATE_DIE || pedState == PEDSTATE_DEAD ||
        pedState == PEDSTATE_ARRESTED) {
      return true;
    }
    if (GetPedHealth(ped) <= 0.0f) {
      return true;
    }
  }
  return false;
}

inline uint8_t &VehRadioStation(void *veh) {
  return *reinterpret_cast<uint8_t *>(reinterpret_cast<uintptr_t>(veh) +
                                      OFF_VEH_RADIO_STATION);
}

const wchar_t *__fastcall Hook_TextGet(void *self, uintptr_t, const char *key) {
  if (key != nullptr) {
    if (IsCustomHeadActive() &&
        (std::strcmp(key, "FEA_FM0") == 0 || std::strcmp(key, "HEAD") == 0)) {
      return kWkwsLabel;
    }
    if (std::strcmp(key, "FEA_FM5") == 0 || std::strcmp(key, "GAM_FM") == 0) {
      return kKpsaLabel;
    }
    if (IsCustomLipsActive() &&
        (std::strcmp(key, "FEA_FM4") == 0 || std::strcmp(key, "LIPS") == 0)) {
      return kLipsLabel;
    }
  }
  return g_origTextGet ? g_origTextGet(self, key) : nullptr;
}

void *__fastcall Hook_AutomobileCtor(void *self, uintptr_t, int32_t modelIndex,
                                     uint8_t createdBy) {
  void *ret = g_origAutomobileCtor(self, modelIndex, createdBy);
  if (ret && (modelIndex == MI_BUS || modelIndex == MI_COACH)) {
    VehRadioStation(ret) = RADIO_OFF;
  }
  return ret;
}

int32_t BuildStationList(uint8_t (&list)[16], bool mp3Avail, bool wtokAvail,
                         bool wlsuAvail) {
  int32_t count = 0;
  list[count++] = HEAD_RADIO;
  list[count++] = DOUBLE_CLEF;
  if (wtokAvail) {
    list[count++] = WTOK_RADIO;
  }
  list[count++] = JAH_RADIO;
  list[count++] = RISE_FM;
  list[count++] = LIPS_106;
  list[count++] = GAME_FM;
  list[count++] = MSX_FM;
  list[count++] = FLASHBACK;
  list[count++] = CHATTERBOX;
  if (wlsuAvail) {
    list[count++] = WLSU_RADIO;
  }
  if (mp3Avail) {
    list[count++] = USERTRACK;
  }
  list[count++] = POLICE_RADIO;
  list[count++] = RADIO_OFF;
  return count;
}

uint8_t AdvanceRadioStation(uint8_t current, int32_t presses, bool mp3Avail,
                            bool wtokAvail, bool wlsuAvail) {
  uint8_t list[16] = {};
  const int32_t count = BuildStationList(list, mp3Avail, wtokAvail, wlsuAvail);

  if (current == WTOK_RADIO && !wtokAvail) {
    current = (presses > 0) ? DOUBLE_CLEF : JAH_RADIO;
  } else if (current == WLSU_RADIO && !wlsuAvail) {
    current =
        (presses > 0) ? CHATTERBOX : (mp3Avail ? USERTRACK : POLICE_RADIO);
  }

  int32_t idx = count - 1;
  for (int32_t i = 0; i < count; ++i) {
    if (list[i] == current) {
      idx = i;
      break;
    }
  }

  int32_t nextIdx = (idx + presses) % count;
  if (nextIdx < 0) {
    nextIdx += count;
  }
  return list[nextIdx];
}

inline void PlayFrontendRadioChangeSound() {
  auto playOneShot =
      g_origAudioPlayOneShot
          ? g_origAudioPlayOneShot
          : reinterpret_cast<AudioPlayOneShotFn>(ADDR_AUDIO_PLAY_ONE_SHOT);
  playOneShot(reinterpret_cast<void *>(ADDR_AUDIO_MANAGER), 0,
              SOUND_FRONTEND_RADIO_CHANGE, 1.0f);
}

void TriggerRetuneBannerAndSound() {
  g_carEntrySuppressUntilTick = 0;
  *reinterpret_cast<int32_t *>(ADDR_RETUNE_COUNTER) = 30;
  *reinterpret_cast<int32_t *>(ADDR_NUM_RETUNE_PRESSES) = 0;
  *reinterpret_cast<uint8_t *>(ADDR_DISPLAY_TIMER) = 60;
  *reinterpret_cast<const wchar_t **>(ADDR_CURRENT_STATION_PTR) = nullptr;
  PlayFrontendRadioChangeSound();
}

bool __fastcall Hook_PadChangeStation(void *pad, uintptr_t) {
  const bool orig =
      g_origPadChangeStation ? g_origPadChangeStation(pad) : false;
  if (!orig) {
    return false;
  }
  if (IsWheelEchoWindowActive(GetTickCount())) {
    return false;
  }
  return true;
}

void __fastcall Hook_AudioPlayOneShot(void *audioMgr, uintptr_t,
                                      int32_t entityIndex, uint16_t sound,
                                      float vol) {
  if (sound == SOUND_FRONTEND_RADIO_CHANGE) {
    const int32_t curPresses =
        *reinterpret_cast<const int32_t *>(ADDR_NUM_RETUNE_PRESSES);
    const bool inCarEntryWindow =
        (g_carEntrySuppressUntilTick != 0) &&
        (static_cast<int32_t>(GetTickCount() - g_carEntrySuppressUntilTick) <
         0) &&
        (curPresses == g_pressesAtOrigEntry);
    if ((g_inOrigServiceGameMode &&
         (g_suppressWheelEcho || g_suppressCarEntryClick)) ||
        inCarEntryWindow) {
      return;
    }
  }
  if (g_origAudioPlayOneShot) {
    g_origAudioPlayOneShot(audioMgr, entityIndex, sound, vol);
  }
}

bool __fastcall Hook_PlayerInCar(void *self, uintptr_t) {
  if (IsPlayerWastedOrBusted()) {
    return false;
  }

  if (IsPlayerInCityBus()) {
    return false;
  }

  auto findPlayerVeh =
      reinterpret_cast<FindPlayerVehicleFn>(ADDR_FIND_PLAYER_VEHICLE);
  void *veh = findPlayerVeh();
  if (!veh) {
    return false;
  }

  const int16_t model = GetEntityModelIndex(veh);
  if (model == MI_RHINO) {
    return false;
  }

  if (g_origPlayerInCar(self)) {
    return true;
  }

  if (model != MI_AMBULAN && model != MI_FIRETRUK && model != MI_FBICAR &&
      model != MI_ENFORCER && model != MI_BARRACKS &&
      !IsPlayerInRadioBoat()) {
    return false;
  }

  auto findPlayerPed = reinterpret_cast<FindPlayerPedFn>(ADDR_FIND_PLAYER_PED);
  void *ped = findPlayerPed();
  if (!ped) {
    return false;
  }

  const int32_t pedState = GetPedState(ped);
  if (pedState == PEDSTATE_DRAG_FROM_CAR || pedState == PEDSTATE_EXIT_CAR ||
      pedState == PEDSTATE_ARRESTED) {
    return false;
  }

  if (GetEntityStatus(veh) == STATUS_WRECKED) {
    return false;
  }

  return true;
}

bool __fastcall Hook_UsesPoliceRadio(void *, uintptr_t, void *) {
  return false;
}

uint8_t __fastcall Hook_GetCarTuning(void *self, uintptr_t) {
  const uint8_t orig = g_origGetCarTuning(self);
  auto findPlayerVeh =
      reinterpret_cast<FindPlayerVehicleFn>(ADDR_FIND_PLAYER_VEHICLE);
  void *veh = findPlayerVeh();
  if (!veh) {
    return orig;
  }
  uint8_t &station = VehRadioStation(veh);
  if (UsesCustomStream(station)) {
    if (IsCustomRadioStation(station)) {
      const bool wtokAvail = IsWtokAvailable();
      const bool wlsuAvail = IsWlsuAvailable();
      const bool mp3Avail = IsMP3ChannelAvailable();
      if (!IsStationAvailable(station, mp3Avail, wtokAvail, wlsuAvail)) {
        station =
            AdvanceRadioStation(station, 1, mp3Avail, wtokAvail, wlsuAvail);
        g_currentStation = station;
      }
    }
    return station;
  }
  return orig;
}

uint8_t __fastcall Hook_GetNextCarTuning(void *, uintptr_t) {
  g_didNextCarTuning = true;

  auto findPlayerVeh =
      reinterpret_cast<FindPlayerVehicleFn>(ADDR_FIND_PLAYER_VEHICLE);
  void *veh = findPlayerVeh();
  if (!veh) {
    return RADIO_OFF;
  }

  int32_t &numRetunePresses =
      *reinterpret_cast<int32_t *>(ADDR_NUM_RETUNE_PRESSES);
  uint8_t &station = VehRadioStation(veh);
  const int32_t totalPresses = numRetunePresses + g_wrappedRetuneBonus;
  g_wrappedRetuneBonus = 0;

  const bool wtokAvail = IsWtokAvailable();
  const bool wlsuAvail = IsWlsuAvailable();
  const bool mp3Avail = IsMP3ChannelAvailable();
  if (totalPresses != 0) {
    const uint8_t prev = station;
    station = AdvanceRadioStation(station, totalPresses, mp3Avail, wtokAvail,
                                  wlsuAvail);
    numRetunePresses = 0;
    char msg[96] = {};
    std::snprintf(msg, sizeof(msg), "GetNextCarTuning: %u -> %u (presses=%d)",
                  static_cast<unsigned>(prev), static_cast<unsigned>(station),
                  static_cast<int>(totalPresses));
    WriteLog(msg);
  } else if (!IsStationAvailable(station, mp3Avail, wtokAvail, wlsuAvail)) {
    station = AdvanceRadioStation(station, 1, mp3Avail, wtokAvail, wlsuAvail);
  }
  g_currentStation = station;
  return station;
}

void __fastcall Hook_DisplayRadioStationName(void *self, uintptr_t) {
  if (IsPlayerWastedOrBusted() || IsPlayerInCityBus()) {
    *reinterpret_cast<uint8_t *>(ADDR_DISPLAY_TIMER) = 0;
    *reinterpret_cast<const wchar_t **>(ADDR_CURRENT_STATION_PTR) = nullptr;
    return;
  }

  const bool paused =
      (*reinterpret_cast<const uint8_t *>(ADDR_USER_PAUSE) != 0) ||
      (*reinterpret_cast<const uint8_t *>(ADDR_CODE_PAUSE) != 0);
  const bool wideScreen = *reinterpret_cast<const uint8_t *>(
                              ADDR_THE_CAMERA + OFF_CAM_WIDESCREEN) != 0;
  const bool replayPlaying = *reinterpret_cast<const uint8_t *>(
                                 ADDR_REPLAY_MODE) == REPLAY_MODE_PLAYBACK;

  const bool inCar = Hook_PlayerInCar(self, 0);
  uint8_t &displayTimer = *reinterpret_cast<uint8_t *>(ADDR_DISPLAY_TIMER);

  if (paused || wideScreen || replayPlaying || (!inCar && displayTimer == 0)) {
    return;
  }

  const wchar_t *&currentStation =
      *reinterpret_cast<const wchar_t **>(ADDR_CURRENT_STATION_PTR);

  if (inCar && MusicU8(self, OFF_MUSIC_PLAYER_IN_CAR) != 0 &&
      MusicU8(self, OFF_MUSIC_PREV_PLAYER_IN_CAR) == 0) {
    currentStation = nullptr;
  }

  uint8_t curRadio = g_currentStation;
  if (inCar) {
    auto findPlayerVeh =
        reinterpret_cast<FindPlayerVehicleFn>(ADDR_FIND_PLAYER_VEHICLE);
    void *veh = findPlayerVeh();
    if (veh) {
      curRadio = VehRadioStation(veh);
    } else {
      curRadio = MusicU8(self, OFF_MUSIC_NEXT_TRACK);
    }
  }
  if (curRadio == STREAMED_SOUND_CITY_AMBIENT ||
      curRadio == STREAMED_SOUND_WATER_AMBIENT) {
    curRadio = RADIO_OFF;
  } else if (curRadio > STREAMED_SOUND_WATER_AMBIENT &&
             !IsCustomRadioStation(curRadio)) {
    return;
  }

  const int32_t numRetunePresses =
      *reinterpret_cast<const int32_t *>(ADDR_NUM_RETUNE_PRESSES);
  const bool mp3Avail = IsMP3ChannelAvailable();
  const bool wtokAvail = IsWtokAvailable();
  const bool wlsuAvail = IsWlsuAvailable();
  const uint8_t targetStation =
      inCar ? AdvanceRadioStation(curRadio, numRetunePresses, mp3Avail,
                                  wtokAvail, wlsuAvail)
            : curRadio;

  static const char *const kStationTextKeys[9] = {
      "FEA_FM0", "FEA_FM1", "FEA_FM2", "FEA_FM3", "FEA_FM4",
      "FEA_FM5", "FEA_FM6", "FEA_FM7", "FEA_FM8"};

  const wchar_t *label = nullptr;
  auto textGet = reinterpret_cast<TextGetFn>(ADDR_TEXT_GET);
  void *theText = reinterpret_cast<void *>(ADDR_THE_TEXT);

  if (targetStation < 9) {
    label = textGet(theText, kStationTextKeys[targetStation]);
  } else if (targetStation == USERTRACK) {
    if (!mp3Avail) {
      return;
    }
    label = textGet(theText, "FEA_FM9");
  } else if (targetStation == POLICE_RADIO) {
    label = kPoliceScannerLabel;
  } else if (targetStation == RADIO_OFF) {
    label = kRadioOffLabel;
  } else if (targetStation == WLSU_RADIO) {
    label = kWlsuLabel;
  } else if (targetStation == WTOK_RADIO) {
    label = kWtokLabel;
  } else {
    return;
  }

  const uint8_t nextNative = MusicU8(self, OFF_MUSIC_NEXT_TRACK);
  const uint8_t playingNative = MusicU8(self, OFF_MUSIC_PLAYING_TRACK);
  if (currentStation != label ||
      (nextNative == USERTRACK && playingNative != USERTRACK)) {
    currentStation = label;
    displayTimer = 60;
  } else {
    if (displayTimer == 0) {
      return;
    }
    --displayTimer;
  }

  const int32_t screenW = *reinterpret_cast<const int32_t *>(ADDR_RS_MAX_WIDTH);
  const int32_t screenH =
      *reinterpret_cast<const int32_t *>(ADDR_RS_MAX_HEIGHT);
  if (screenW <= 0 || screenH <= 0) {
    return;
  }

  const float scaleX = static_cast<float>(screenW) / 640.0f;
  const float scaleY = static_cast<float>(screenH) / 448.0f;
  const float posX = static_cast<float>(screenW) * 0.5f;
  const float posY = 22.0f * scaleY;

  auto setJustifyOff = reinterpret_cast<FontVoidFn>(ADDR_FONT_SET_JUSTIFY_OFF);
  auto setBgOff = reinterpret_cast<FontVoidFn>(ADDR_FONT_SET_BACKGROUND_OFF);
  auto setScale = reinterpret_cast<FontScaleFn>(ADDR_FONT_SET_SCALE);
  auto setPropOn = reinterpret_cast<FontVoidFn>(ADDR_FONT_SET_PROP_ON);
  auto setFontStyle = reinterpret_cast<FontStyleFn>(ADDR_FONT_SET_FONT_STYLE);
  auto setCentreOn = reinterpret_cast<FontVoidFn>(ADDR_FONT_SET_CENTRE_ON);
  auto setCentreSize = reinterpret_cast<FontFloatFn>(ADDR_FONT_SET_CENTRE_SIZE);
  auto setColor = reinterpret_cast<FontColorFn>(ADDR_FONT_SET_COLOR);
  auto printString =
      reinterpret_cast<FontPrintStringFn>(ADDR_FONT_PRINT_STRING);
  auto drawFonts = reinterpret_cast<FontVoidFn>(ADDR_FONT_DRAW_FONTS);

  setJustifyOff();
  setBgOff();
  setScale(0.8f * scaleX, 1.35f * scaleY);
  setPropOn();
  setFontStyle(FONT_HEADING);
  setCentreOn();
  setCentreSize(static_cast<float>(screenW));

  const CRGBA shadow{0, 0, 0, 255};
  setColor(&shadow);
  printString(posX + 2.0f, posY + 2.0f, currentStation);

  const CRGBA fg = numRetunePresses != 0 ? CRGBA{102, 133, 143, 255}
                                         : CRGBA{147, 196, 211, 255};
  setColor(&fg);
  printString(posX, posY, currentStation);
  drawFonts();
}

bool IsCutsceneActive() {
  const bool wideScreen = *reinterpret_cast<const uint8_t *>(
                              ADDR_THE_CAMERA + OFF_CAM_WIDESCREEN) != 0;
  if (wideScreen) {
    return true;
  }
  if (*ScriptGlobalPtr(SLOT_SPRAY_ANIM_STATE) != 0) {
    return false;
  }
  auto padGet = reinterpret_cast<PadGetFn>(ADDR_PAD_GET_PAD);
  void *pad = padGet(0);
  return pad &&
         (*reinterpret_cast<const uint8_t *>(reinterpret_cast<uintptr_t>(pad) +
                                             OFF_PAD_DISABLE_CONTROLS) != 0);
}

bool IsRadioPausedByGameState() {
  const bool fgLost =
      (g_gameHwnd != nullptr) && (GetForegroundWindow() != g_gameHwnd);
  if (g_windowInactive || g_focusLost || fgLost) {
    return true;
  }
  const uint8_t userPause = *reinterpret_cast<const uint8_t *>(ADDR_USER_PAUSE);
  const uint8_t codePause = *reinterpret_cast<const uint8_t *>(ADDR_CODE_PAUSE);
  const uint8_t menuActive =
      *reinterpret_cast<const uint8_t *>(ADDR_MENU_ACTIVE);
  const uint8_t activateSaveMenu =
      *reinterpret_cast<const uint8_t *>(ADDR_ACTIVATE_SAVE_MENU);
  const int32_t menuScreen =
      *reinterpret_cast<const int32_t *>(ADDR_MENU_SCREEN);

  if (codePause != 0 || activateSaveMenu != 0) {
    return true;
  }
  if (menuActive != 0 && menuScreen == MENUPAGE_SOUND_SETTINGS) {
    return false;
  }
  if (*reinterpret_cast<const int32_t *>(ADDR_GAME_STATE) != GS_PLAYING_GAME) {
    return true;
  }
  return (userPause != 0) || (menuActive != 0);
}

#include "RadioSignal.hpp"

inline uint8_t &VehRadioStation(void *veh);

void __fastcall Hook_SetRadioByScript(void *self, uintptr_t, uint8_t station,
                                       int32_t posMs) {
  if (g_origSetRadioByScript) {
    g_origSetRadioByScript(self, station, posMs);
  }
  char dbg[96] = {};
  std::snprintf(dbg, sizeof(dbg), "Hook_SetRadioByScript: station=%u posMs=%d",
                static_cast<unsigned>(station), static_cast<int>(posMs));
  WriteLog(dbg);
  g_scriptForcedStation = station;
  auto findPlayerVeh =
      reinterpret_cast<FindPlayerVehicleFn>(ADDR_FIND_PLAYER_VEHICLE);
  void *veh = findPlayerVeh();
  if (veh) {
    VehRadioStation(veh) = station;
  }
  CustomStationState *st = nullptr;
  if (station == HEAD_RADIO) {
    st = &g_headState;
  } else if (station == LIPS_106) {
    st = &g_lipsState;
  } else if (station == WLSU_RADIO) {
    st = &g_wlsuState;
  } else if (station == WTOK_RADIO) {
    st = &g_wtokState;
  }
  if (st) {
    g_currentStation = station;
    if (posMs >= 0) {
      st->savedPosMs = posMs;
      st->hasSavedPos = true;
      st->anchorPlayMs = g_radioActivePlayMs;
      if (st->stream) {
        AilSetStreamMsPosition(st->stream, posMs);
      }
    }
  }
}

void __fastcall Hook_PlayFrontEndTrack(void *self, uintptr_t, uint8_t track,
                                       uint8_t normalFlag) {
  if ((track == HEAD_RADIO && IsCustomHeadActive()) ||
      (track == LIPS_106 && IsCustomLipsActive()) ||
      track == WLSU_RADIO || track == WTOK_RADIO) {
    if (g_origStopFrontEndTrack) {
      g_origStopFrontEndTrack(self);
    }
    MusicU8(self, OFF_MUSIC_PLAYING_TRACK) = RADIO_OFF;
    MusicU8(self, OFF_MUSIC_NEXT_TRACK) = MUSIC_NO_TRACK;
    *reinterpret_cast<int32_t *>(ADDR_RETUNE_COUNTER) = 0;
    *reinterpret_cast<int32_t *>(ADDR_NUM_RETUNE_PRESSES) = 0;
    g_frontendCustomHeadActive = true;
    return;
  }

  g_frontendCustomHeadActive = false;
  if (g_origPlayFrontEndTrack) {
    g_origPlayFrontEndTrack(self, track, normalFlag);
  }
}

void __fastcall Hook_StopFrontEndTrack(void *self, uintptr_t) {
  g_frontendCustomHeadActive = false;
  if (g_origStopFrontEndTrack) {
    g_origStopFrontEndTrack(self);
  }
}

void __fastcall Hook_ServiceFrontEndMode(void *self, uintptr_t) {
  InstallWindowHook();

  const uint8_t menuActive =
      *reinterpret_cast<const uint8_t *>(ADDR_MENU_ACTIVE);
  const int32_t menuScreen =
      *reinterpret_cast<const int32_t *>(ADDR_MENU_SCREEN);
  const int8_t prefsStation =
      *reinterpret_cast<const int8_t *>(ADDR_PREFS_RADIO_STATION);
  const bool inSoundSettings =
      (menuActive != 0) && (menuScreen == MENUPAGE_SOUND_SETTINGS);
  if (!inSoundSettings ||
      (prefsStation != HEAD_RADIO && prefsStation != LIPS_106 &&
       prefsStation != WLSU_RADIO && prefsStation != WTOK_RADIO)) {
    g_frontendCustomHeadActive = false;
  }

  if (IsCustomHeadActive() &&
      MusicU8(self, OFF_MUSIC_NEXT_TRACK) == HEAD_RADIO) {
    if (inSoundSettings && prefsStation == HEAD_RADIO) {
      g_frontendCustomHeadActive = true;
    }
    if (g_origStopFrontEndTrack) {
      g_origStopFrontEndTrack(self);
    }
    MusicU8(self, OFF_MUSIC_PLAYING_TRACK) = RADIO_OFF;
    MusicU8(self, OFF_MUSIC_NEXT_TRACK) = MUSIC_NO_TRACK;
  }

    if (IsCustomLipsActive() &&
        MusicU8(self, OFF_MUSIC_NEXT_TRACK) == LIPS_106) {
      if (inSoundSettings && prefsStation == LIPS_106) {
        g_frontendCustomHeadActive = true;
      }
      if (g_origStopFrontEndTrack) {
        g_origStopFrontEndTrack(self);
      }
      MusicU8(self, OFF_MUSIC_PLAYING_TRACK) = RADIO_OFF;
      MusicU8(self, OFF_MUSIC_NEXT_TRACK) = MUSIC_NO_TRACK;
    }

  if (g_origServiceFrontEndMode) {
    g_origServiceFrontEndMode(self);
  }
}

bool __fastcall Hook_ServiceTrack(void *self, uintptr_t) {
  const uint8_t nextTrack = MusicU8(self, OFF_MUSIC_NEXT_TRACK);
  if ((IsCustomHeadActive() && nextTrack == HEAD_RADIO) ||
      (IsCustomLipsActive() && nextTrack == LIPS_106)) {
    StopNativeStreamChannel0();
    const uint8_t musicMode = MusicU8(self, OFF_MUSIC_MODE);
    if (musicMode == 0) {
      MusicU8(self, OFF_MUSIC_PLAYING_TRACK) = RADIO_OFF;
      MusicU8(self, OFF_MUSIC_NEXT_TRACK) = MUSIC_NO_TRACK;
    } else {
      MusicU8(self, OFF_MUSIC_PLAYING_TRACK) = nextTrack;
    }
    return true;
  }
  return g_origServiceTrack ? g_origServiceTrack(self) : false;
}

void __fastcall Hook_ServiceAmbience(void *self, uintptr_t) {
  if (IsPlayerInCityBus()) {
    g_onFootRadioFade = 100;
    g_lastFadeTick = 0;
    MusicU8(self, OFF_MUSIC_NEXT_TRACK) = RADIO_OFF;
    auto serviceTrack = reinterpret_cast<MusicBoolFn>(ADDR_MUSIC_SERVICE_TRACK);
    serviceTrack(self);
    auto setStreamedVol =
        reinterpret_cast<SampleSetStreamedVolFn>(ADDR_SAMPLE_SET_STREAMED_VOL);
    setStreamedVol(reinterpret_cast<void *>(ADDR_SAMPLE_MANAGER), 0, 63, 0, 0);
    g_origServiceAmbience(self);
    return;
  }

  if (g_currentStation == RADIO_OFF) {
    g_onFootRadioFade = 100;
    g_lastFadeTick = 0;
    g_origServiceAmbience(self);
    return;
  }

  const DWORD now = GetTickCount();
  uint32_t dt = g_lastFadeTick != 0 ? (now - g_lastFadeTick) : 16;
  if (dt > 100) {
    dt = 100;
  }
  g_lastFadeTick = now;

  const bool wastedOrBusted = IsPlayerWastedOrBusted();
  const int32_t targetVol = (wastedOrBusted || IsCutsceneActive()) ? 0 : 100;
  int32_t step = static_cast<int32_t>((dt * 100) / 600);
  if (step < 1) {
    step = 1;
  }
  if (g_onFootRadioFade > targetVol) {
    g_onFootRadioFade -= step;
    if (g_onFootRadioFade < targetVol) {
      g_onFootRadioFade = targetVol;
    }
  } else if (g_onFootRadioFade < targetVol) {
    g_onFootRadioFade += step;
    if (g_onFootRadioFade > targetVol) {
      g_onFootRadioFade = targetVol;
    }
  }

  if (wastedOrBusted && g_onFootRadioFade == 0) {
    g_currentStation = RADIO_OFF;
    g_onFootRadioFade = 100;
    g_lastFadeTick = 0;
    *reinterpret_cast<uint8_t *>(ADDR_DISPLAY_TIMER) = 0;
    *reinterpret_cast<const wchar_t **>(ADDR_CURRENT_STATION_PTR) = nullptr;
    MusicU8(self, OFF_MUSIC_NEXT_TRACK) = RADIO_OFF;
    auto serviceTrack = reinterpret_cast<MusicBoolFn>(ADDR_MUSIC_SERVICE_TRACK);
    serviceTrack(self);
    auto setStreamedVol =
        reinterpret_cast<SampleSetStreamedVolFn>(ADDR_SAMPLE_SET_STREAMED_VOL);
    setStreamedVol(reinterpret_cast<void *>(ADDR_SAMPLE_MANAGER), 0, 63, 0, 0);
    g_origServiceAmbience(self);
    return;
  }

  if (UsesCustomStream(g_currentStation)) {
    MusicU8(self, OFF_MUSIC_NEXT_TRACK) = RADIO_OFF;
    MusicU8(self, OFF_MUSIC_PLAYING_TRACK) = RADIO_OFF;
    StopNativeStreamChannel0();
    return;
  }

  MusicU8(self, OFF_MUSIC_NEXT_TRACK) = g_currentStation;
  auto serviceTrack = reinterpret_cast<MusicBoolFn>(ADDR_MUSIC_SERVICE_TRACK);
  auto serviceVolume = reinterpret_cast<MusicVoidFn>(ADDR_MUSIC_SERVICE_VOLUME);
  if (serviceTrack(self)) {
    serviceVolume(self);
  }

  const int32_t retuneCounter =
      *reinterpret_cast<const int32_t *>(ADDR_RETUNE_COUNTER);
  const uint8_t appliedVol = static_cast<uint8_t>(
      retuneCounter > 0 ? (g_onFootRadioFade >> 2) : g_onFootRadioFade);
  auto setStreamedVol =
      reinterpret_cast<SampleSetStreamedVolFn>(ADDR_SAMPLE_SET_STREAMED_VOL);
  setStreamedVol(reinterpret_cast<void *>(ADDR_SAMPLE_MANAGER), appliedVol, 63,
                 0, 0);
}

void __fastcall Hook_ServiceGameMode(void *self, uintptr_t) {
  InstallWindowHook();

  const bool wastedOrBusted = IsPlayerWastedOrBusted();
  if (wastedOrBusted) {
    g_wasWastedOrBusted = true;
    g_pendingScrollSteps = 0;
    g_wheelDeltaAccum = 0;
    *reinterpret_cast<uint8_t *>(ADDR_DISPLAY_TIMER) = 0;
    *reinterpret_cast<const wchar_t **>(ADDR_CURRENT_STATION_PTR) = nullptr;
  } else if (g_wasWastedOrBusted) {
    g_wasWastedOrBusted = false;
    g_lastPlayerVeh = nullptr;
    g_currentStation = RADIO_OFF;
    g_onFootRadioFade = 100;
    g_lastFadeTick = 0;
    g_pendingScrollSteps = 0;
    g_wheelDeltaAccum = 0;
    g_lastWheelTick = 0;
    g_carEntrySuppressUntilTick = 0;
    g_pressesAtOrigEntry = 0;
    g_wrappedRetuneBonus = 0;
    *reinterpret_cast<uint8_t *>(ADDR_DISPLAY_TIMER) = 0;
    *reinterpret_cast<const wchar_t **>(ADDR_CURRENT_STATION_PTR) = nullptr;
    MusicU8(self, OFF_MUSIC_NEXT_TRACK) = RADIO_OFF;
  }

  auto findPlayerVeh =
      reinterpret_cast<FindPlayerVehicleFn>(ADDR_FIND_PLAYER_VEHICLE);
  void *veh = findPlayerVeh();
  const bool inCar = Hook_PlayerInCar(self, 0);
  const bool inCityBus = IsPlayerInCityBus();
  const bool wtokAvail = IsWtokAvailable();
  const bool wlsuAvail = IsWlsuAvailable();
  const bool mp3Avail = IsMP3ChannelAvailable();

  const bool paused =
      (*reinterpret_cast<const uint8_t *>(ADDR_USER_PAUSE) != 0) ||
      (*reinterpret_cast<const uint8_t *>(ADDR_CODE_PAUSE) != 0) ||
      (*reinterpret_cast<const uint8_t *>(ADDR_MENU_ACTIVE) != 0);
  const bool wideScreen = *reinterpret_cast<const uint8_t *>(
                              ADDR_THE_CAMERA + OFF_CAM_WIDESCREEN) != 0;
  auto padGet = reinterpret_cast<PadGetFn>(ADDR_PAD_GET_PAD);
  void *pad = padGet(0);
  const bool controlsDisabled =
      !pad ||
      (*reinterpret_cast<const uint8_t *>(reinterpret_cast<uintptr_t>(pad) +
                                          OFF_PAD_DISABLE_CONTROLS) != 0);
  const bool inGame =
      *reinterpret_cast<const int32_t *>(ADDR_GAME_STATE) == GS_PLAYING_GAME;

  g_inRadioCarActive = inGame && !wastedOrBusted && !paused && !wideScreen &&
                       !controlsDisabled && inCar && veh && !inCityBus;
  if (!g_inRadioCarActive) {
    g_pendingScrollSteps = 0;
    g_wheelDeltaAccum = 0;
  }

  bool seamlessCarEntry = false;
  if (inCar && veh) {
    int32_t *wkwsSeekPtr = ScriptGlobalPtr(4988);
    if (wkwsSeekPtr && *wkwsSeekPtr > 0) {
      const int32_t seekMs = *wkwsSeekPtr;
      *wkwsSeekPtr = 0;
      VehRadioStation(veh) = HEAD_RADIO;
      g_currentStation = HEAD_RADIO;
      g_headState.savedPosMs = seekMs;
      g_headState.hasSavedPos = true;
      g_headState.anchorPlayMs = g_radioActivePlayMs;
      if (g_headState.stream) {
        AilSetStreamMsPosition(g_headState.stream, seekMs);
      }
      WriteLog("Script slot 4988 -> tuned HEAD/WKWS and sought stream");
    }
    if (g_scriptForcedStation != 0xFF) {
      VehRadioStation(veh) = g_scriptForcedStation;
      g_currentStation = g_scriptForcedStation;
      g_scriptForcedStation = 0xFF;
    }
    g_onFootRadioFade = 100;
    g_lastFadeTick = 0;
    if (veh != g_lastPlayerVeh) {
      g_lastPlayerVeh = veh;

      const int16_t model = GetEntityModelIndex(veh);
      const bool radioSetByScript =
          MusicU8(self, OFF_MUSIC_RADIO_SET_BY_SCRIPT) != 0;
      const int32_t emergFlag = *ScriptGlobalPtr(SLOT_EMERGENCY_RADIO_SHOWN);

      if (!g_emergencyRadioShown && emergFlag == 0 &&
          (model == MI_POLICE || model == MI_AMBULAN || model == MI_FIRETRUK ||
           model == MI_FBICAR || model == MI_ENFORCER || model == MI_BARRACKS ||
           model == MI_PREDATOR) &&
          !radioSetByScript) {
        g_emergencyRadioShown = true;
        *ScriptGlobalPtr(SLOT_EMERGENCY_RADIO_SHOWN) = 1;
        WriteLog("Emergency radio triggered (slot 5263 was 0)");
        auto setRadioByScript = reinterpret_cast<MusicSetRadioByScriptFn>(
            ADDR_MUSIC_SET_RADIO_BY_SCRIPT);
        setRadioByScript(self, GAME_FM, EMERGENCY_GAME_FM_POS_MS);
        g_clearScriptRadioPending = true;

        *reinterpret_cast<int32_t *>(ADDR_RETUNE_COUNTER) = 0;
        *reinterpret_cast<int32_t *>(ADDR_NUM_RETUNE_PRESSES) = 0;

        MusicU8(self, OFF_MUSIC_PLAYER_IN_CAR) = 0;
        VehRadioStation(veh) = GAME_FM;
        g_currentStation = GAME_FM;
      } else if (g_currentStation != RADIO_OFF && !radioSetByScript &&
                 model != MI_COACH) {
        if (!IsStationAvailable(g_currentStation, mp3Avail, wtokAvail,
                                wlsuAvail)) {
          g_currentStation = AdvanceRadioStation(g_currentStation, 1, mp3Avail,
                                                 wtokAvail, wlsuAvail);
        }
        const uint8_t nativeTrack =
            UsesCustomStream(g_currentStation) ? RADIO_OFF : g_currentStation;
        VehRadioStation(veh) = g_currentStation;
        MusicU8(self, OFF_MUSIC_NEXT_TRACK) = nativeTrack;
        MusicU8(self, OFF_MUSIC_PLAYING_TRACK) = nativeTrack;
        MusicU8(self, OFF_MUSIC_PREV_PLAYER_IN_CAR) = 1;
        MusicU8(self, OFF_MUSIC_PLAYER_IN_CAR) = 1;
        seamlessCarEntry = true;
      } else {
        g_currentStation = VehRadioStation(veh);
      }
    } else {
      g_currentStation = VehRadioStation(veh);
    }

    if (IsCustomRadioStation(g_currentStation) &&
        !IsStationAvailable(g_currentStation, mp3Avail, wtokAvail, wlsuAvail)) {
      g_currentStation = AdvanceRadioStation(g_currentStation, 1, mp3Avail,
                                             wtokAvail, wlsuAvail);
      VehRadioStation(veh) = g_currentStation;
      MusicU8(self, OFF_MUSIC_NEXT_TRACK) = g_currentStation;
      TriggerRetuneBannerAndSound();
    }

    if (g_inRadioCarActive && g_pendingScrollSteps != 0) {
      const int32_t stationCount =
          11 + (mp3Avail ? 1 : 0) + (wtokAvail ? 1 : 0) + (wlsuAvail ? 1 : 0);

      int32_t forwardSteps = g_pendingScrollSteps;
      while (forwardSteps < 0) {
        forwardSteps += stationCount;
      }
      forwardSteps %= stationCount;

      if (forwardSteps != 0) {
        g_carEntrySuppressUntilTick = 0;
        int32_t &presses =
            *reinterpret_cast<int32_t *>(ADDR_NUM_RETUNE_PRESSES);
        presses = (presses + forwardSteps) % stationCount;
        *reinterpret_cast<int32_t *>(ADDR_RETUNE_COUNTER) = 30;
        PlayFrontendRadioChangeSound();
        char msg[96] = {};
        std::snprintf(msg, sizeof(msg),
                      "Scroll step %+d -> forward=%d presses=%d (count=%d)",
                      static_cast<int>(g_pendingScrollSteps),
                      static_cast<int>(forwardSteps), static_cast<int>(presses),
                      static_cast<int>(stationCount));
        WriteLog(msg);
      }
      g_pendingScrollSteps = 0;
    }
  } else {
    g_lastPlayerVeh = nullptr;
    g_carEntrySuppressUntilTick = 0;
    g_pendingScrollSteps = 0;
    g_wheelDeltaAccum = 0;

    if (inCityBus) {
      *reinterpret_cast<int32_t *>(ADDR_RETUNE_COUNTER) = 0;
      *reinterpret_cast<int32_t *>(ADDR_NUM_RETUNE_PRESSES) = 0;
      *reinterpret_cast<uint8_t *>(ADDR_DISPLAY_TIMER) = 0;
      *reinterpret_cast<const wchar_t **>(ADDR_CURRENT_STATION_PTR) = nullptr;
    }

    if (!inCityBus && !wastedOrBusted &&
        IsCustomRadioStation(g_currentStation) &&
        !IsStationAvailable(g_currentStation, mp3Avail, wtokAvail, wlsuAvail)) {
      g_currentStation = AdvanceRadioStation(g_currentStation, 1, mp3Avail,
                                             wtokAvail, wlsuAvail);
      TriggerRetuneBannerAndSound();
    }

    static bool s_wasRKeyDown = false;
    const bool rKeyDown = IsKeyboardRetuneDown();
    const bool rJustDown = rKeyDown && !s_wasRKeyDown;
    s_wasRKeyDown = rKeyDown;

    auto padChangeStation =
        g_origPadChangeStation
            ? g_origPadChangeStation
            : reinterpret_cast<PadChangeStationFn>(ADDR_PAD_CHANGE_STATION);
    const bool padRetune = !inCityBus && pad && padChangeStation(pad);

    const bool retuneTriggered = !inCityBus && !paused && !wideScreen &&
                                 !controlsDisabled && !wastedOrBusted &&
                                 (rJustDown || padRetune);

    if (retuneTriggered) {
      g_currentStation = AdvanceRadioStation(g_currentStation, 1, mp3Avail,
                                             wtokAvail, wlsuAvail);
      TriggerRetuneBannerAndSound();
    }
  }

  int32_t &presses = *reinterpret_cast<int32_t *>(ADDR_NUM_RETUNE_PRESSES);
  if (presses > 1) {
    g_wrappedRetuneBonus = presses - 1;
    presses = 1;
  } else {
    g_wrappedRetuneBonus = 0;
  }

  const int32_t pressesBeforeOrig = presses;
  if (seamlessCarEntry) {
    g_carEntrySuppressUntilTick = GetTickCount() + 450;
  }
  g_pressesAtOrigEntry = pressesBeforeOrig;
  g_didNextCarTuning = false;
  g_suppressWheelEcho = IsWheelEchoWindowActive(GetTickCount());
  g_suppressCarEntryClick = seamlessCarEntry;
  g_inOrigServiceGameMode = true;
  g_origServiceGameMode(self);
  g_inOrigServiceGameMode = false;
  g_suppressCarEntryClick = false;

  if (g_clearScriptRadioPending &&
      MusicU8(self, OFF_MUSIC_PLAYING_TRACK) == GAME_FM) {
    MusicU8(self, OFF_MUSIC_RADIO_SET_BY_SCRIPT) = 0;
    *reinterpret_cast<int32_t *>(reinterpret_cast<uintptr_t>(self) + 0x954) =
        -1;
    g_clearScriptRadioPending = false;
  }

  if ((IsCustomHeadActive() && g_currentStation == HEAD_RADIO) ||
      (IsCustomLipsActive() && g_currentStation == LIPS_106)) {
    MusicU8(self, OFF_MUSIC_NEXT_TRACK) = RADIO_OFF;
    MusicU8(self, OFF_MUSIC_PLAYING_TRACK) = RADIO_OFF;
    StopNativeStreamChannel0();
  }

  if (seamlessCarEntry && presses == pressesBeforeOrig) {
    *reinterpret_cast<int32_t *>(ADDR_RETUNE_COUNTER) = 0;
  }

  if (g_carEntrySuppressUntilTick != 0 && presses != g_pressesAtOrigEntry) {
    g_carEntrySuppressUntilTick = 0;
  }

  if (!g_didNextCarTuning) {
    if (g_suppressWheelEcho && presses != pressesBeforeOrig) {
      presses = pressesBeforeOrig;
    }
    if (g_wrappedRetuneBonus != 0) {
      const int32_t stationCount =
          11 + (mp3Avail ? 1 : 0) + (wtokAvail ? 1 : 0) + (wlsuAvail ? 1 : 0);
      presses = (presses + g_wrappedRetuneBonus) % stationCount;
    }
  }
  g_suppressWheelEcho = false;
  g_wrappedRetuneBonus = 0;

  static uint8_t s_lastCustomStation = RADIO_OFF;
  const uint8_t curCustom =
      UsesCustomStream(g_currentStation) ? g_currentStation : RADIO_OFF;
  if (curCustom != s_lastCustomStation) {
    char msg[96] = {};
    if (curCustom == HEAD_RADIO) {
      std::snprintf(msg, sizeof(msg), "Station state -> HEAD_RADIO / WKWS (0)");
    } else if (curCustom == WLSU_RADIO) {
      std::snprintf(msg, sizeof(msg), "Station state -> WLSU_RADIO (13)");
    } else if (curCustom == WTOK_RADIO) {
      std::snprintf(msg, sizeof(msg), "Station state -> WTOK_RADIO (14)");
    } else {
      const char *prevName =
          s_lastCustomStation == WTOK_RADIO
              ? "WTOK"
              : (s_lastCustomStation == WLSU_RADIO ? "WLSU" : "HEAD");
      std::snprintf(msg, sizeof(msg), "Station state -> %u (left %s)",
                    static_cast<unsigned>(g_currentStation), prevName);
    }
    s_lastCustomStation = curCustom;
    WriteLog(msg);
  }
}

void __fastcall Hook_AudioService(void *self, uintptr_t) {
  InstallWindowHook();
  g_origAudioService(self);
  if (!g_shuttingDown) {
    UpdateCustomRadioStreams();
  }
}

void __fastcall Hook_SampleTerminate(void *self, uintptr_t) {
  ResetAllDspSlots();
  if (g_radioLockInit) {
    EnterCriticalSection(&g_radioLock);
    CloseAllCustomStreams(false);
    LeaveCriticalSection(&g_radioLock);
  }
  g_origSampleTerminate(self);
}

void __fastcall Hook_ResetMusicAfterReload(void *self, uintptr_t) {
  ResetAllDspSlots();
  if (g_radioLockInit) {
    EnterCriticalSection(&g_radioLock);
    CloseAllCustomStreams(false);
    LeaveCriticalSection(&g_radioLock);
  }
  g_lastPlayerVeh = nullptr;
  g_currentStation = RADIO_OFF;
  g_wasWastedOrBusted = false;
  g_wtokLiftBridge = false;
  g_onFootRadioFade = 100;
  g_lastFadeTick = 0;
  g_pendingScrollSteps = 0;
  g_wheelDeltaAccum = 0;
  g_lastWheelTick = 0;
  g_inRadioCarActive = false;
  g_didNextCarTuning = false;
  g_inOrigServiceGameMode = false;
  g_suppressWheelEcho = false;
  g_suppressCarEntryClick = false;
  g_carEntrySuppressUntilTick = 0;
  g_pressesAtOrigEntry = 0;
  g_wrappedRetuneBonus = 0;
  g_frontendCustomHeadActive = false;
  g_nativeProgGain = 1.0f;
  g_nativeStaticGain = 0.0f;
  g_headProgGain = 1.0f;
  g_headStaticGain = 0.0f;
  g_lastNativeCh0Vol = 100;
  g_lastNativeCh0Pan = 63;
  g_lastAppliedHeadVol = -1;
  g_dspAppliedMask = 0;
  g_loggedDspMask = 0;
  g_ssMergeMatchSource = 0;
  g_loggedSsMatchSource = 0;
  g_loggedActiveSlotOnce = false;
  g_emergencyRadioShown = false;
  g_dspMissDiagCount = 0;
  g_lastDspDiagTick = 0;
  *reinterpret_cast<const wchar_t **>(ADDR_CURRENT_STATION_PTR) = nullptr;
  g_origResetMusicAfterReload(self);
}

void InstallDeferredHooks() {
  if (g_deferredInstalled) {
    return;
  }
  g_deferredInstalled = true;

  InstallWindowHook();
  EnsureMssHelpersResolved();
  EnsureAudioPathsResolved(GetTickCount());

  bool ok = true;
  ok &= InstallDetour(ADDR_TEXT_GET, &Hook_TextGet, &g_origTextGet);
  ok &= InstallDetour(ADDR_AUTOMOBILE_CTOR, &Hook_AutomobileCtor,
                      &g_origAutomobileCtor);
  ok &=
      InstallDetour(ADDR_MUSIC_RESET_AFTER_RELOAD, &Hook_ResetMusicAfterReload,
                    &g_origResetMusicAfterReload);
  ok &= InstallDetour(ADDR_MUSIC_SET_RADIO_BY_SCRIPT, &Hook_SetRadioByScript,
                      &g_origSetRadioByScript);
  ok &= InstallDetour(ADDR_MUSIC_SERVICE_FRONTEND_MODE,
                      &Hook_ServiceFrontEndMode, &g_origServiceFrontEndMode);
  ok &= InstallDetour(ADDR_MUSIC_SERVICE_GAME_MODE, &Hook_ServiceGameMode,
                      &g_origServiceGameMode);
  ok &= InstallDetour(ADDR_MUSIC_SERVICE_AMBIENCE, &Hook_ServiceAmbience,
                      &g_origServiceAmbience);
  ok &= InstallDetour(ADDR_MUSIC_SERVICE_TRACK, &Hook_ServiceTrack,
                      &g_origServiceTrack);
  ok &= InstallDetour(ADDR_MUSIC_PLAY_FRONTEND_TRACK, &Hook_PlayFrontEndTrack,
                      &g_origPlayFrontEndTrack);
  ok &= InstallDetour(ADDR_MUSIC_STOP_FRONTEND_TRACK, &Hook_StopFrontEndTrack,
                      &g_origStopFrontEndTrack);
  ok &= InstallDetour(ADDR_MUSIC_PLAYER_IN_CAR, &Hook_PlayerInCar,
                      &g_origPlayerInCar);
  ok &= InstallDetour(ADDR_MUSIC_GET_CAR_TUNING, &Hook_GetCarTuning,
                      &g_origGetCarTuning);
  ok &= InstallDetour(ADDR_MUSIC_GET_NEXT_CAR_TUNING, &Hook_GetNextCarTuning,
                      &g_origGetNextCarTuning);
  ok &= InstallDetour(ADDR_MUSIC_USES_POLICE_RADIO, &Hook_UsesPoliceRadio,
                      &g_origUsesPoliceRadio);
  ok &= InstallDetour(ADDR_MUSIC_DISPLAY_RADIO_NAME,
                      &Hook_DisplayRadioStationName,
                      &g_origDisplayRadioStationName);
  ok &= InstallDetour(ADDR_AUDIO_SERVICE, &Hook_AudioService,
                      &g_origAudioService);
  ok &= InstallDetour(ADDR_SAMPLE_TERMINATE, &Hook_SampleTerminate,
                      &g_origSampleTerminate);
  ok &= InstallDetour(ADDR_SAMPLE_SET_STREAMED_VOL, &Hook_SetStreamedVolume,
                      &g_origSetStreamedVolume);
  ok &= InstallDetour(ADDR_PAD_CHANGE_STATION, &Hook_PadChangeStation,
                      &g_origPadChangeStation);
  const bool playOneShotOk =
      InstallDetour(ADDR_AUDIO_PLAY_ONE_SHOT, &Hook_AudioPlayOneShot,
                    &g_origAudioPlayOneShot);
  WriteLog(playOneShotOk ? "cAudioManager::PlayOneShot hook installed OK"
                         : "cAudioManager::PlayOneShot hook FAILED");
  ok &= playOneShotOk;

  const HMODULE mss = GetModuleHandleA("Mss32.dll");
  if (mss) {
    const uintptr_t mixerMergeAddr =
        reinterpret_cast<uintptr_t>(mss) + RVA_MSS_MIXER_MERGE;
    const uint8_t *p = reinterpret_cast<const uint8_t *>(mixerMergeAddr);
    if (p[0] == 0x55 && p[1] == 0x8B && p[2] == 0xEC && p[3] == 0x53 &&
        p[4] == 0x56) {
      if (InstallDetour(mixerMergeAddr,
                        reinterpret_cast<void *>(&Hook_MixerMerge),
                        &g_origMixerMerge)) {
        WriteLog("Mss32 MIXER_merge DSP hook installed OK");
      } else {
        WriteLog("Mss32 MIXER_merge DSP hook FAILED");
        ok = false;
      }
    } else {
      WriteLog("Mss32 MIXER_merge signature mismatch; DSP disabled");
    }

    const uintptr_t ssMergeAddr =
        reinterpret_cast<uintptr_t>(mss) + RVA_MSS_SS_MERGE;
    const uint8_t *ss = reinterpret_cast<const uint8_t *>(ssMergeAddr);
    if (ss[0] == 0x83 && ss[1] == 0xEC && ss[2] == 0x38 && ss[3] == 0x53 &&
        ss[4] == 0x55 && ss[5] == 0x56) {
      if (InstallDetour(ssMergeAddr,
                        reinterpret_cast<void *>(&Hook_SsMergeNaked),
                        &g_origSsMergeTramp)) {
        WriteLog("Mss32 SS_merge TLS hook installed OK");
      } else {
        WriteLog("Mss32 SS_merge TLS hook FAILED");
        ok = false;
      }
    } else {
      WriteLog("Mss32 SS_merge signature mismatch; pipeline DSP limited");
    }

    const uintptr_t mix3dCallAddr =
        reinterpret_cast<uintptr_t>(mss) + RVA_MSS_MIXER_3D_CALL;
    const uint8_t *p3d = reinterpret_cast<const uint8_t *>(mix3dCallAddr);
    if (p3d[0] == 0xFF && p3d[1] == 0x96 && p3d[2] == 0x20 && p3d[3] == 0x02 &&
        p3d[4] == 0x00 && p3d[5] == 0x00) {
      if (InstallCallPatch(mix3dCallAddr, reinterpret_cast<void *>(
                                              &Hook_Mix3dCallSiteNaked))) {
        WriteLog("Mss32 3D mix call patch installed OK");
      } else {
        WriteLog("Mss32 3D mix call patch FAILED");
        ok = false;
      }
    } else {
      WriteLog("Mss32 3D mix call signature mismatch");
    }
  } else {
    WriteLog("Mss32.dll not loaded at deferred hook time; DSP disabled");
  }

  WriteLog(ok ? "Radio hooks installed OK" : "Radio hooks partial/failed");
}

bool __fastcall Hook_Initialise(void *self, uintptr_t) {
  const bool ok = g_origInitialise(self);
  InstallDeferredHooks();
  return ok;
}

bool InstallBootHook() {
  const bool ok =
      InstallDetour(ADDR_MUSIC_INITIALISE, &Hook_Initialise, &g_origInitialise);
  WriteLog(ok ? "Boot hook (cMusicManager::Initialise) OK"
              : "Boot hook (cMusicManager::Initialise) FAILED");
  return ok;
}

} // namespace

BOOL APIENTRY DllMain(HMODULE hModule, DWORD reason, LPVOID lpReserved) {
  if (reason == DLL_PROCESS_ATTACH) {
    DisableThreadLibraryCalls(hModule);
    g_mixerTlsIdx = TlsAlloc();
    InitializeCriticalSection(&g_radioLock);
    g_radioLockInit = true;
    InitLogPath(hModule);
    InstallBootHook();
  } else if (reason == DLL_PROCESS_DETACH) {
    g_shuttingDown = true;
    if (lpReserved == nullptr) {
      RemoveAllHooks();
      if (g_mixerTlsIdx != TLS_OUT_OF_INDEXES) {
        TlsFree(g_mixerTlsIdx);
        g_mixerTlsIdx = TLS_OUT_OF_INDEXES;
      }
    }
    if (g_radioLockInit) {
      DeleteCriticalSection(&g_radioLock);
      g_radioLockInit = false;
    }
  }
  return TRUE;
}
