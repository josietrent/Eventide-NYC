#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <algorithm>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
#include <windows.h>

namespace {

// GTA III v1.0 globals and pools (verified against gta3.exe)
constexpr uintptr_t ADDR_THE_CAMERA = 0x6FACF8;   // CCamera TheCamera
constexpr uintptr_t ADDR_SCRIPT_SPACE = 0x74B248; // CTheScripts::ScriptSpace
constexpr uintptr_t ADDR_MODEL_INFO_PTRS =
    0x83D408; // CModelInfo::ms_modelInfoPtrs
constexpr uintptr_t ADDR_CULL_INDICES = 0x847330; // CCullZones::aIndices
constexpr uintptr_t ADDR_BIG_BLD_FOR_BLD =
    0x86C9D0; // aPointersToBigBuildingsForBuildings
constexpr uintptr_t ADDR_OBJECT_POOL_PTR = 0x880E28; // CPools::ms_pObjectPool
constexpr uintptr_t ADDR_TIME_MS = 0x885B48; // CTimer::m_snTimeInMilliseconds
constexpr uintptr_t ADDR_BIG_BLD_FOR_TREAD =
    0x8F1B8C; // aPointersToBigBuildingsForTreadables
constexpr uintptr_t ADDR_BUILDING_POOL_PTR =
    0x8F2C04;                                      // CPools::ms_pBuildingPool
constexpr uintptr_t ADDR_TREADABLE_POOL_PTR =
    0x8F2568;                                      // CPools::ms_pTreadablePool
constexpr uintptr_t ADDR_DUMMY_POOL_PTR = 0x8F2C18; // CPools::ms_pDummyPool
constexpr uintptr_t ADDR_STREAMING_REQUEST_MODEL = 0x407EA0;
constexpr uintptr_t ADDR_STREAMING_SET_DELETABLE = 0x40A820;
constexpr uintptr_t ADDR_STREAMING_INFO = 0x6C7090;
constexpr size_t STREAMING_INFO_STRIDE = 20;
constexpr size_t DUMMY_POOL_STRIDE = 0x70;
constexpr size_t OFF_ENTITY_RW_OBJECT = 0x4C;
constexpr uintptr_t ADDR_PED_POOL_PTR = 0x8F2C60;  // CPools::ms_pPedPool
constexpr uintptr_t ADDR_RS_MAX_WIDTH = 0x8F436C;  // RsGlobal.maximumWidth
constexpr uintptr_t ADDR_RS_MAX_HEIGHT = 0x8F4370; // RsGlobal.maximumHeight
constexpr uintptr_t ADDR_THE_PATHS = 0x8F6754;     // CPathFind ThePaths
constexpr uintptr_t ADDR_PLAYER_WB_STATE =
    0x9413C8; // CWorld::Players[0].m_nPlayerState (0 = WBSTATE_PLAYING)
constexpr uintptr_t ADDR_VEH_POOL_PTR = 0x9430DC; // CPools::ms_pVehiclePool
constexpr uintptr_t ADDR_REPLAY_MODE = 0x95CD5B;  // CReplay::Mode
constexpr uintptr_t ADDR_USER_PAUSE = 0x95CD7C;   // CTimer::m_UserPause
constexpr uintptr_t ADDR_PREFS_SHOW_HUD =
    0x95CD89; // FrontEndMenuManager.m_PrefsShowHud
constexpr uintptr_t ADDR_CODE_PAUSE = 0x95CDB1; // CTimer::m_CodePause

// CPathFind offsets (verified in CPathFind::PreparePathData /
// FindNodeClosestToCoors)
constexpr size_t OFF_PATHS_NODES = 0x00000;
constexpr size_t PATH_NODE_STRIDE = 0x20;
constexpr size_t OFF_PATHNODE_FIRST_LINK = 0x18; // int16_t
constexpr size_t OFF_PATHNODE_NUM_LINKS = 0x1A;  // uint8_t
constexpr size_t OFF_PATHS_CAR_LINKS = 0x26840;
constexpr size_t CAR_PATH_LINK_STRIDE = 0x18;
constexpr size_t OFF_CARLINK_LEFT_LANES = 0x12;     // uint8_t
constexpr size_t OFF_CARLINK_RIGHT_LANES = 0x13;    // uint8_t
constexpr size_t OFF_PATHS_CONN_NODES = 0x3434A;    // int16_t[]
constexpr size_t OFF_PATHS_CAR_LINK_IDX = 0x40BAE;  // int16_t[]
constexpr size_t OFF_PATHS_NUM_CAR_NODES = 0x45BDC; // int32_t
constexpr size_t OFF_PATHS_NUM_CAR_LINKS = 0x45BE8; // int32_t
constexpr int32_t MAX_PATH_NODES = 4930;
constexpr int32_t MAX_CAR_PATH_LINKS = 2336;
constexpr int32_t MAX_PATH_CONNECTIONS = 20520;

// Pool capacity push-imm32 immediates inside CPools::Initialise (0x4A1770)
constexpr uintptr_t ADDR_TREADABLE_POOL_LIMIT_IMM = 0x4A180D; // stock: 1214 (0x4BE)
constexpr uintptr_t ADDR_OBJECT_POOL_LIMIT_IMM = 0x4A182A; // stock: 450 (0x1C2)
constexpr uintptr_t ADDR_DUMMY_POOL_LIMIT_IMM = 0x4A1847; // stock: 2802 (0xAF2)
constexpr uint32_t STOCK_TREADABLE_POOL_LIMIT = 1214;
constexpr uint32_t STOCK_OBJECT_POOL_LIMIT = 450;
constexpr uint32_t STOCK_DUMMY_POOL_LIMIT = 2802;
constexpr uint32_t TARGET_TREADABLE_POOL_LIMIT = 1250;
constexpr uint32_t TARGET_OBJECT_POOL_LIMIT = 1000;
constexpr uint32_t TARGET_DUMMY_POOL_LIMIT = 8192;

// GTA III v1.0 functions (verified against gta3.exe)
constexpr uintptr_t ADDR_BUILDING_NEW = 0x405820;
constexpr uintptr_t ADDR_SCRIPTS_INIT = 0x438790;
constexpr uintptr_t ADDR_SCRIPTS_PROCESS = 0x439040;
constexpr uintptr_t ADDR_LIGHT_FOR_CARS1 = 0x455760;
constexpr uintptr_t ADDR_LIGHT_FOR_CARS2 = 0x455790;
constexpr uintptr_t ADDR_FIND_TRAFFIC_LIGHT_TYPE = 0x4564A0;
constexpr uintptr_t ADDR_SHOULD_CAR_STOP_FOR_LIGHT = 0x456460;
constexpr uintptr_t ADDR_LOAD_OBJECT_INSTANCE = 0x4786B0;
constexpr uintptr_t ADDR_PHYSICAL_APPLY_COLLISION = 0x4973A0;
constexpr uintptr_t ADDR_FIND_PLAYER_VEHICLE = 0x4A10C0;
constexpr uintptr_t ADDR_FIND_PLAYER_PED = 0x4A1150;
constexpr uintptr_t ADDR_WANTED_UPDATE_LEVEL = 0x4AD900;
constexpr uintptr_t ADDR_WANTED_SET_NO_DROP = 0x4ADAC0;
constexpr uintptr_t ADDR_WANTED_MAX_LEVEL = 0x5F7718;
constexpr uintptr_t ADDR_FONT_PRINT_STRING = 0x500F50;
constexpr uintptr_t ADDR_FONT_DRAW_FONTS = 0x501B50;
constexpr uintptr_t ADDR_FONT_SET_SCALE = 0x501B80;
constexpr uintptr_t ADDR_FONT_SET_COLOR = 0x501BD0;
constexpr uintptr_t ADDR_FONT_SET_JUSTIFY_OFF = 0x501C80;
constexpr uintptr_t ADDR_FONT_SET_CENTRE_OFF = 0x501CB0;
constexpr uintptr_t ADDR_FONT_SET_BACKGROUND_OFF = 0x501CF0;
constexpr uintptr_t ADDR_FONT_SET_RIGHT_JUSTIFY_ON = 0x501D50;
constexpr uintptr_t ADDR_FONT_SET_RIGHT_JUSTIFY_OFF = 0x501D70;
constexpr uintptr_t ADDR_FONT_SET_PROP_ON = 0x501DA0;
constexpr uintptr_t ADDR_FONT_SET_FONT_STYLE = 0x501DB0;
constexpr uintptr_t ADDR_FONT_SET_RIGHT_JUSTIFY_WRAP = 0x501DC0;
constexpr uintptr_t ADDR_FONT_SET_DROP_SHADOW_POS = 0x501E70;
constexpr uintptr_t ADDR_HUD_DRAW = 0x5052A0;
constexpr uintptr_t ADDR_LOAD_CULL_ZONE_DATA = 0x524EC0;
constexpr uintptr_t ADDR_CLEAR_BLD_CULL_FLAG = 0x525680;
constexpr uintptr_t ADDR_SET_BLD_CULL_FLAG = 0x5258A0;
constexpr uintptr_t ADDR_AUTOMOBILE_PROCESS_CONTROL = 0x531470;
constexpr uintptr_t ADDR_TRANSMISSION_CALC_DRIVE_ACCEL = 0x5506B0;
constexpr uintptr_t ADDR_MUSIC_INITIALISE = 0x57CF70;

// CPool layout & pool strides (verified at 0x43EAB0..0x43EB60,
// 0x4A17E0..0x4A1840)
constexpr size_t OFF_POOL_OBJECTS = 0x00;
constexpr size_t OFF_POOL_BYTEMAP = 0x04;
constexpr size_t OFF_POOL_SIZE = 0x08;
constexpr size_t BUILDING_POOL_STRIDE = 0x64;
constexpr size_t TREADABLE_POOL_STRIDE = 0x94;
constexpr size_t OBJECT_POOL_STRIDE = 0x19C;
constexpr size_t VEHICLE_POOL_STRIDE = 0x5A8;
constexpr size_t PED_POOL_STRIDE = 0x5F0;
constexpr int32_t BUILDING_POOL_SIZE = 5500;
constexpr int32_t TREADABLE_POOL_SIZE = 1214;
constexpr uint16_t CULL_TREE_BASE = 6000;

// CCamera / HUD constants
constexpr size_t OFF_CAM_WIDESCREEN = 0x70;
constexpr uint8_t REPLAY_MODE_PLAYBACK = 1;
constexpr uint8_t WBSTATE_PLAYING = 0;
constexpr int16_t FONT_HEADING = 2;

// CEntity / CPhysical / CObject offsets
constexpr size_t OFF_ENTITY_RIGHT = 0x04;        // float[3] m_matrix.right
constexpr size_t OFF_ENTITY_FWD = 0x14;          // float[3] m_matrix.up
constexpr size_t OFF_ENTITY_POS = 0x34;          // float[3] m_matrix.pos
constexpr size_t OFF_ENTITY_FLAGS_50 = 0x50;     // m_nType:3 | m_nStatus:5
constexpr size_t OFF_ENTITY_FLAGS_51 = 0x51;     // bit 2 (0x04) = bIsStatic
constexpr size_t OFF_ENTITY_FLAGS_53 = 0x53;     // bit 6 (0x40) = bCullHidden
constexpr size_t OFF_ENTITY_MODEL_INDEX = 0x5C;  // int16_t
constexpr size_t OFF_PHYSICAL_MOVE_SPEED = 0x78; // float[3]
constexpr size_t OFF_OBJECT_FLAGS_175 = 0x175; // bit 3 (0x08) = bHasBeenDamaged

constexpr uint8_t ENTITY_TYPE_MASK = 0x07;
constexpr uint8_t ENTITY_TYPE_VEHICLE = 2;
constexpr uint8_t ENTITY_TYPE_OBJECT = 4;
constexpr uint8_t ENTITY_FLAG_IS_STATIC = 0x04;
constexpr uint8_t OBJECT_FLAG_DAMAGED = 0x08;

constexpr uint8_t STATUS_SIMPLE = 2;
constexpr uint8_t STATUS_PHYSICS = 3;
constexpr uint8_t STATUS_WRECKED = 5;

// CVehicle / CAutopilot offsets
constexpr size_t OFF_VEH_AUTOPILOT_CURRENT_LANE = 0x154;      // int8_t
constexpr size_t OFF_VEH_AUTOPILOT_NEXT_LANE = 0x155;         // int8_t
constexpr size_t OFF_VEH_AUTOPILOT_DRIVING_STYLE = 0x159;     // uint8_t
constexpr size_t OFF_VEH_AUTOPILOT_CAR_MISSION = 0x15A;       // uint8_t
constexpr size_t OFF_VEH_AUTOPILOT_TEMP_ACTION = 0x15B;       // uint8_t
constexpr size_t OFF_VEH_AUTOPILOT_TIME_TEMP_ACTION = 0x15C;  // uint32_t
constexpr size_t OFF_VEH_AUTOPILOT_MAX_TRAFFIC_SPEED = 0x160; // float
constexpr size_t OFF_VEH_AUTOPILOT_CRUISE_SPEED = 0x164;      // uint8_t
constexpr size_t OFF_VEH_DRIVER = 0x1A4;                      // CPed*
constexpr size_t OFF_VEH_CREATED_BY = 0x1F4;                  // uint8_t
constexpr size_t OFF_VEH_HEALTH = 0x200;                      // float
constexpr size_t OFF_VEH_SIREN_OR_ALARM = 0x22E;              // uint8_t
constexpr size_t OFF_VEH_CLASS = 0x284;                       // uint32_t

constexpr uint8_t DRIVINGSTYLE_STOP_FOR_CARS = 0;
constexpr uint8_t DRIVINGSTYLE_AVOID_CARS = 2;
constexpr uint8_t DRIVINGSTYLE_PLOUGH_THROUGH = 3;
constexpr uint8_t CAR_MISSION_CRUISE = 1;
constexpr uint8_t TEMPACT_WAIT = 1;
constexpr uint8_t TEMPACT_REVERSE = 2;
constexpr uint8_t TEMPACT_TURNLEFT = 6;
constexpr uint8_t TEMPACT_TURNRIGHT = 7;
constexpr uint8_t TEMPACT_SWERVELEFT = 9;
constexpr uint8_t TEMPACT_SWERVERIGHT = 10;
constexpr uint8_t MISSION_VEHICLE = 2;
constexpr uint32_t VEHICLE_AUTOMOBILE = 0;

// CPed / CPlayerPed / CWanted offsets
constexpr size_t OFF_PED_CREATED_BY = 0x160; // uint8_t
constexpr size_t OFF_PED_STATE = 0x224;      // uint32_t
constexpr size_t OFF_PED_HEALTH = 0x2C0;     // float
constexpr size_t OFF_PED_VEHICLE = 0x310;    // CVehicle*
constexpr size_t OFF_PED_IN_VEHICLE = 0x314; // uint8_t
constexpr size_t OFF_PED_TYPE = 0x32C;       // uint32_t
constexpr size_t OFF_PLAYER_WANTED = 0x53C;  // CWanted*
constexpr size_t OFF_WANTED_LEVEL = 0x18;    // int32_t

constexpr uint8_t MISSION_CHAR = 2;
constexpr uint32_t PEDSTATE_DIE = 48;
constexpr uint32_t PEDSTATE_DEAD = 49;
constexpr uint32_t PEDTYPE_COP = 6;

// CTrafficLights constants
constexpr uint8_t LIGHT_RED = 2;

// object.dat shift model IDs relative to stock GTA III
constexpr int16_t MI_FENCESMALLB = 1279;
constexpr int16_t MI_VHEISTLOCDOOR = 1333;

// Physical speed limit sign model IDs (generic.IDE / object.dat)
constexpr int16_t MI_SPEEDSIGN35 = 1271;
constexpr int16_t MI_SPEEDSIGN55 = 1272;
constexpr int16_t MI_SPEEDSIGN25 = 3194;
constexpr int16_t MI_SPEEDSIGN40 = 3195;
constexpr int16_t MI_SPEEDSIGN50 = 3196;
constexpr int16_t MI_SPEEDSIGN70 = 3197;
constexpr int16_t MI_NSHORE_PLUG = 3178;

// Streetlight & traffic signal model IDs (generic.IDE / object.dat)
constexpr int16_t MI_LAMPOST_COAST = 1342;
constexpr int16_t MI_LAMPPOST3 = 1345;
constexpr int16_t MI_STREETLAMP2 = 1352;
constexpr int16_t MI_STREETLAMP1 = 1353;
constexpr int16_t MI_LAMPPOST1 = 1393;
constexpr int16_t MI_DOUBLESTREETLGHT1 = 1394;
constexpr int16_t MI_LAMPPOST2 = 1404;
constexpr int16_t MI_TRAFFICLIGHT1 = 1405;

// Other breakable / uprootable city street furniture (generic.IDE / object.dat)
constexpr int16_t MI_FIRE_HYDRANT = 1322;
constexpr int16_t MI_BOLLARDLIGHT = 1328;
constexpr int16_t MI_PARKINGMETER = 1346;
constexpr int16_t MI_BIN1 = 1347;
constexpr int16_t MI_ROADWORKBARRIER1 = 1349;
constexpr int16_t MI_BUSSIGN1 = 1350;
constexpr int16_t MI_NOPARKINGSIGN1 = 1354;
constexpr int16_t MI_PHONESIGN = 1355;
constexpr int16_t MI_WASTEBIN = 1356;
constexpr int16_t MI_STRTBARRIER01 = 1359;
constexpr int16_t MI_TRAFFICCONE = 1360;
constexpr int16_t MI_POSTBOX1 = 1396;
constexpr int16_t MI_PARKBENCH1 = 1398;

// Metal guardrails & chain-link fences (generic.IDE / object.dat;
// 1282/1287/1288/1291/1293 newly added to object.dat so they become
// CDummyObjects instead of CBuildings)
constexpr int16_t MI_SUB_ROADBARRIER = 1282; // metal guardrail
constexpr int16_t MI_SUB_ROADRIGHT = 1287;   // metal guardrail
constexpr int16_t MI_SUB_ROADLEFT = 1288;    // metal guardrail
constexpr int16_t MI_BAR_BARRIER12 = 1290;   // chain-link fence
constexpr int16_t MI_BAR_BARRIER16 = 1291;   // metal guardrail
constexpr int16_t MI_BAR_BARRIER10B = 1293;  // chain-link fence
constexpr int16_t MI_LHOUSE_BARRIER1 = 1294; // metal guardrail
constexpr int16_t MI_LHOUSE_BARRIER2 = 1295; // metal guardrail
constexpr int16_t MI_LHOUSE_BARRIER3 = 1296; // metal guardrail
constexpr int16_t MI_GDYN_BARRIER17 = 1297;  // metal guardrail
constexpr int16_t MI_BAR_BARRIER10 = 1298;   // chain-link fence

// Cedar Grove residential mailbox model IDs (LANDne.IDE / object.dat)
constexpr int16_t MI_MAILBOX2 = 2356;
constexpr int16_t MI_MAILBOX6 = 2357;
constexpr int16_t MI_MAILBOX5 = 2358;
constexpr int16_t MI_MAILBOX1 = 2359;

// Pinned global variable slots in utils/globals.txt & CLEO-band slots in
// threads/poles.txt
constexpr size_t SLOT_ENDGAME = 4990;
constexpr size_t SLOT_ON_MISSION = 5002;
constexpr size_t SLOT_INTRO_PASSED = 5005;
constexpr size_t SLOT_ON_CAR_MISSION = 5009;
constexpr uintptr_t ADDR_BRIDGE_UPDATE = 0x00413AC0;
constexpr uintptr_t ADDR_BRIDGE_UPDATE_CALL = 0x0048C9CD;
constexpr uintptr_t ADDR_BRIDGE_UP_TIME = 0x008F2BC0;
constexpr uintptr_t ADDR_COMMERCIAL_PASSED = 0x008F4334;
constexpr size_t SLOT_ASHES_DONE = 5114;
constexpr size_t SLOT_POLE_TOTAL = 5146;
constexpr size_t SLOT_POLE_LAST_MODEL = 5147;
constexpr size_t SLOT_POLE_ENABLED = 5148;
constexpr size_t SLOT_TRAFFIC_LAW_ACTIVE = 5153;
constexpr size_t SLOT_TRAFFIC_LAW_EVENT = 5154;
constexpr size_t SLOT_TRAFFIC_LAW_FINE = 5155;
constexpr size_t SLOT_TRAFFIC_LAW_VALUE = 5156;
constexpr size_t SLOT_TAG_TOTAL = 5210;
constexpr size_t SLOT_TAG_HIT_X = 5214;
constexpr size_t SLOT_TAG_HIT_Y = 5215;
constexpr size_t SLOT_TAG_HIT_Z = 5216;
constexpr int32_t POLE_MODE_DISABLED = 2;

// Event IDs passed to threads/poles.txt
constexpr int32_t TLAW_EVT_HYDRANT = 1;
constexpr int32_t TLAW_EVT_POLE = 2;
constexpr int32_t TLAW_EVT_CITY_PROP = 3;
constexpr int32_t TLAW_EVT_SPEED_COP = 4;
constexpr int32_t TLAW_EVT_SPEED_CAM = 5;
constexpr int32_t TLAW_EVT_REDLIGHT_COP = 6;
constexpr int32_t TLAW_EVT_REDLIGHT_CAM = 7;
constexpr int32_t TLAW_EVT_HIT_AND_RUN = 8;
constexpr int32_t TLAW_EVT_MAILBOX = 9;
constexpr int32_t TLAW_EVT_NOPARKING = 10;
constexpr int32_t TLAW_EVT_GRAFFITI_COP = 11;

// Tuning parameters
// Speed-tier AI caps (GTA III autopilot speed units ~= m/s; 1 unit ~= 2.237 mph)
constexpr uint8_t AI_CRUISE_SUBURB = 11;   // ~25 mph (25 mph zone)
constexpr uint8_t AI_CRUISE_STREET = 17;   // ~38 mph (40 mph 2-lane road)
constexpr uint8_t AI_CRUISE_ARTERIAL = 21; // ~47 mph (50 mph 3+ lane arterial / Porter Tunnel)
constexpr uint8_t AI_CRUISE_BRIDGE = 29;   // ~65 mph (65 mph bridges & I-287)
constexpr uint32_t BILLIARD_ATTRIBUTION_MS = 2500;
constexpr float COP_WITNESS_RADIUS = 58.0f;
constexpr float COP_WITNESS_Z_TOL = 12.0f;
constexpr float SPEED_TO_MPH = 50.0f * 2.23693629f; // 111.8468f
constexpr float SPEED_LIMIT_SUBURB_MPH = 33.0f;     // 25 mph + 8 mph grace
constexpr float SPEED_LIMIT_STREET_MPH = 48.0f;     // 40 mph + 8 mph grace
constexpr float SPEED_LIMIT_ARTERIAL_MPH = 58.0f;   // 50 mph + 8 mph grace
constexpr float SPEED_LIMIT_DIRT_MPH = 63.0f;       // 55 mph + 8 mph grace
constexpr float SPEED_LIMIT_BRIDGE_MPH = 73.0f;     // 65 mph + 8 mph grace
constexpr uint32_t SPEEDING_SUSTAIN_MS = 1200;
constexpr uint32_t SPEED_PENALTY_COOLDOWN_MS = 7000;
constexpr uint32_t REDLIGHT_PENALTY_COOLDOWN_MS = 6000;
constexpr uint32_t PROPERTY_PENALTY_COOLDOWN_MS = 2000;
constexpr uint32_t CRASH_PENALTY_COOLDOWN_MS = 4000;
constexpr uint32_t CAMERA_STRIKE_WINDOW_MS = 90000;
constexpr size_t CAMERA_STRIKE_ESCALATION_COUNT = 3;
constexpr int DEFAULT_TOGGLE_KEY = 0x54; // 'T'

struct CRGBA {
  uint8_t r;
  uint8_t g;
  uint8_t b;
  uint8_t a;
};

using MusicBoolFn = bool(__thiscall *)(void *self);
using BuildingNewFn = void *(__cdecl *)(uint32_t size);
using LoadObjectInstanceFn = void(__cdecl *)(const char *line);
using LoadCullZoneDataFn = void(__cdecl *)();
using BuildingCullFlagFn = void(__cdecl *)(uint32_t stockIdx);
using HudDrawFn = void(__cdecl *)();
using ScriptsProcessFn = void(__cdecl *)();
using ApplyCollisionFn = bool(__thiscall *)(void *self, void *entityB,
                                            void *colPoint, float *impulseA,
                                            float *impulseB);
using AutomobileProcessControlFn = void(__thiscall *)(void *self);
using TransmissionCalcDriveAccelFn = float(__thiscall *)(void *self,
                                                         const float &gasPedal,
                                                         uint8_t &gear,
                                                         float &changeTime,
                                                         const float &velocity,
                                                         bool cheat);
using FindPlayerVehicleFn = void *(__cdecl *)();
using FindPlayerPedFn = void *(__cdecl *)();
using LightStateFn = uint8_t(__cdecl *)();
using FindTrafficLightTypeFn = int32_t(__cdecl *)(void *entity);
using ShouldCarStopForLightFn = bool(__cdecl *)(void *veh);
using WantedSetLevelNoDropFn = void(__thiscall *)(void *wanted, int32_t level);
using WantedUpdateLevelFn = void(__thiscall *)(void *wanted);
using FontVoidFn = void(__cdecl *)();
using FontScaleFn = void(__cdecl *)(float w, float h);
using FontColorFn = void(__cdecl *)(const CRGBA *color);
using FontFloatFn = void(__cdecl *)(float val);
using FontStyleFn = void(__cdecl *)(int16_t style);
using FontDropShadowFn = void(__cdecl *)(int16_t pos);
using FontPrintStringFn = void(__cdecl *)(float x, float y, const wchar_t *s);

struct HookEntry {
  uintptr_t addr = 0;
  uint8_t origBytes[16] = {};
  size_t patchLen = 0;
  uint8_t *trampoline = nullptr;
  bool active = false;
};

struct Vec3 {
  float x = 0.0f;
  float y = 0.0f;
  float z = 0.0f;
};

struct CountedObject {
  void *obj = nullptr;
  int16_t modelIndex = 0;
};

struct BumpedVehicle {
  void *veh = nullptr;
  uint32_t untilMs = 0;
};

struct TrackedSignal {
  void *obj = nullptr;
  bool enteredOnRed = false;
  uint32_t lastSeenMs = 0;
};

struct RoadSegment {
  int32_t nodeA = -1;
  int32_t nodeB = -1;
  float ax = 0.0f;
  float ay = 0.0f;
  float az = 0.0f;
  float bx = 0.0f;
  float by = 0.0f;
  float bz = 0.0f;
  float dx = 0.0f;
  float dy = 0.0f;
  float dz = 0.0f;
  float lenSq2D = 0.0f;
  float halfWidthSq = 0.0f;
  float minX = 0.0f;
  float maxX = 0.0f;
  float minY = 0.0f;
  float maxY = 0.0f;
  float minZ = 0.0f;
  float maxZ = 0.0f;
  bool multiLane = false;
  bool oneWay = false;
};

struct RoadQuery {
  bool onRoad = false;
  bool isMultiLane = false;
};

std::string g_logPath;
std::string g_iniPath;
std::vector<HookEntry> g_hooks;
bool g_deferredInstalled = false;

bool g_enabled = true;
bool g_bypassStoryGate = false;
bool g_debug = false;
uint32_t g_lastAiDebugLogMs = 0;
uint32_t g_lastCrashDebugLogMs = 0;
bool g_userToggleEnabled = true;
uint32_t g_limitBannerMs = 3000;
int g_toggleKey = DEFAULT_TOGGLE_KEY;
bool g_wasToggleDown = false;
uint32_t g_toggleNoticeUntilMs = 0;

bool g_hasLastZoneLimit = false;
int32_t g_lastZoneLimitMph = 40;
uint32_t g_limitBannerUntilMs = 0;
int32_t g_limitBannerMph = 40;

bool g_roadCacheBuilt = false;
int32_t g_cachedNumCarNodes = 0;
int32_t g_cachedNumCarLinks = 0;
float g_cachedFirstNodeX = 0.0f;
std::vector<RoadSegment> g_roadSegments;

MusicBoolFn g_origInitialise = nullptr;
BuildingNewFn g_origBuildingNew = nullptr;
LoadObjectInstanceFn g_origLoadObjectInstance = nullptr;
LoadCullZoneDataFn g_origLoadCullZoneData = nullptr;
BuildingCullFlagFn g_origClearBldCullFlag = nullptr;
BuildingCullFlagFn g_origSetBldCullFlag = nullptr;
HudDrawFn g_origHudDraw = nullptr;
ScriptsProcessFn g_origScriptsInit = nullptr;
ScriptsProcessFn g_origScriptsProcess = nullptr;
ApplyCollisionFn g_origApplyCollision = nullptr;
AutomobileProcessControlFn g_origAutomobileProcessControl = nullptr;
TransmissionCalcDriveAccelFn g_origTransmissionCalcDriveAccel = nullptr;
bool g_playerVehicleInProcessControl = false;
bool g_playerReverseCapPatchActive = false;

// Stock ms_pBuildingPool index -> actual runtime ms_pBuildingPool index
// (compensates for Streetlamp1/Streetlamp2/lampost_coast/fencesmallb/
// mailboxes/new guardrails & fences becoming CDummyObjects)
int16_t g_oldToNewBuilding[BUILDING_POOL_SIZE] = {};
int32_t g_stockBuildingIdx = 0;
int32_t g_actualBuildingCount = 0;
uintptr_t g_trackedBuildingPoolPtr = 0;
bool g_inLoadObjectInstance = false;
int32_t g_lastNewBuildingIdx = -1;

std::vector<CountedObject> g_countedObjects;
std::vector<BumpedVehicle> g_bumpedVehicles;
std::vector<uint32_t> g_cameraStrikeTimes;
TrackedSignal g_trackedSignal{};

uint32_t g_speedingStartMs = 0;
uint32_t g_lastSpeedPenaltyMs = 0;
uint32_t g_lastRedLightPenaltyMs = 0;
uint32_t g_lastPropertyPenaltyMs = 0;
uint32_t g_lastCrashPenaltyMs = 0;
int32_t g_lastObservedTagTotal = -1;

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

void InitPaths(HMODULE hModule) {
  char buf[MAX_PATH] = {};
  if (GetModuleFileNameA(nullptr, buf, MAX_PATH) > 0) {
    std::string full(buf);
    const size_t pos = full.find_last_of("\\/");
    if (pos != std::string::npos) {
      g_logPath = full.substr(0, pos) + "\\TrafficLaw.log";
    } else {
      g_logPath = "TrafficLaw.log";
    }
  } else {
    g_logPath = "TrafficLaw.log";
  }
  HANDLE f = CreateFileA(g_logPath.c_str(), GENERIC_WRITE,
                         FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr,
                         CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (f != INVALID_HANDLE_VALUE) {
    CloseHandle(f);
  }

  char modBuf[MAX_PATH] = {};
  if (GetModuleFileNameA(hModule, modBuf, MAX_PATH) > 0) {
    std::string full(modBuf);
    const size_t pos = full.find_last_of("\\/");
    if (pos != std::string::npos) {
      g_iniPath = full.substr(0, pos) + "\\TrafficLaw.ini";
    }
  }
}

void LoadConfig() {
  if (!g_iniPath.empty() &&
      GetFileAttributesA(g_iniPath.c_str()) != INVALID_FILE_ATTRIBUTES) {
    g_enabled =
        GetPrivateProfileIntA("General", "Enabled", 1, g_iniPath.c_str()) != 0;
    g_bypassStoryGate =
        GetPrivateProfileIntA("General", "BypassStoryGate", 0,
                              g_iniPath.c_str()) != 0;
    g_debug =
        GetPrivateProfileIntA("General", "Debug", 0, g_iniPath.c_str()) != 0;
    const int bannerMs = static_cast<int>(GetPrivateProfileIntA(
        "General", "LimitBannerMs", 3000, g_iniPath.c_str()));
    g_limitBannerMs =
        static_cast<uint32_t>(std::max(0, std::min(bannerMs, 15000)));

    char keyBuf[32] = {};
    GetPrivateProfileStringA("Controls", "ToggleKey", "", keyBuf,
                             sizeof(keyBuf), g_iniPath.c_str());
    if (keyBuf[0] != '\0') {
      char *endPtr = nullptr;
      const long v = std::strtol(keyBuf, &endPtr, 0);
      if (endPtr != keyBuf && v >= 0 && v < 255) {
        g_toggleKey = static_cast<int>(v);
      }
    }
  }

  char msg[192] = {};
  std::snprintf(msg, sizeof(msg),
                "Config: Enabled=%d Bypass=%d Debug=%d LimitBannerMs=%u ToggleKey=0x%02X",
                g_enabled ? 1 : 0, g_bypassStoryGate ? 1 : 0, g_debug ? 1 : 0,
                g_limitBannerMs, g_toggleKey);
  WriteLog(msg);
}

void RaisePoolLimitImm(uintptr_t addr, uint32_t expectedMin, uint32_t target,
                       const char *label) {
  const uint32_t cur = *reinterpret_cast<const uint32_t *>(addr);
  if (cur >= target) {
    char msg[128] = {};
    std::snprintf(msg, sizeof(msg), "%s already >= %u (%u)", label, target,
                  cur);
    WriteLog(msg);
    return;
  }
  if (cur < expectedMin) {
    char msg[128] = {};
    std::snprintf(msg, sizeof(msg), "%s unexpected immediate %u at 0x%08X",
                  label, cur, static_cast<unsigned>(addr));
    WriteLog(msg);
    return;
  }

  DWORD oldProt = 0;
  if (VirtualProtect(reinterpret_cast<void *>(addr), sizeof(uint32_t),
                     PAGE_EXECUTE_READWRITE, &oldProt)) {
    *reinterpret_cast<uint32_t *>(addr) = target;
    VirtualProtect(reinterpret_cast<void *>(addr), sizeof(uint32_t), oldProt,
                   &oldProt);
    FlushInstructionCache(GetCurrentProcess(), reinterpret_cast<void *>(addr),
                          sizeof(uint32_t));
    char msg[128] = {};
    std::snprintf(msg, sizeof(msg), "%s raised %u -> %u", label, cur, target);
    WriteLog(msg);
  } else {
    WriteLog("VirtualProtect failed while raising pool limit");
  }
}

void ApplyPoolLimits() {
  // Adding Streetlamp1/Streetlamp2/lampost_coast/fencesmallb/mailboxes/
  // guardrails/fences/speedsigns to object.dat converts hundreds of map props
  // into CDummyObject entries and overflows stock DummyPool (2802).
  RaisePoolLimitImm(ADDR_TREADABLE_POOL_LIMIT_IMM, STOCK_TREADABLE_POOL_LIMIT,
                    TARGET_TREADABLE_POOL_LIMIT, "TreadablePool");
  RaisePoolLimitImm(ADDR_OBJECT_POOL_LIMIT_IMM, STOCK_OBJECT_POOL_LIMIT,
                    TARGET_OBJECT_POOL_LIMIT, "ObjectPool");
  RaisePoolLimitImm(ADDR_DUMMY_POOL_LIMIT_IMM, STOCK_DUMMY_POOL_LIMIT,
                    TARGET_DUMMY_POOL_LIMIT, "DummyPool");
}

size_t DecodeX86InsnLen(const uint8_t *p) {
  size_t i = 0;
  bool opSize16 = false;
  bool addrSize16 = false;

  for (int k = 0; k < 4; ++k) {
    const uint8_t b = p[i];
    if (b == 0x66) {
      opSize16 = true;
      ++i;
    } else if (b == 0x67) {
      addrSize16 = true;
      ++i;
    } else if (b == 0xF0 || b == 0xF2 || b == 0xF3 || b == 0x26 || b == 0x2E ||
               b == 0x36 || b == 0x3E || b == 0x64 || b == 0x65) {
      ++i;
    } else {
      break;
    }
  }

  auto modrmLen = [&](const uint8_t *m) -> size_t {
    const uint8_t modrm = m[0];
    const uint8_t mod = (modrm >> 6) & 3;
    const uint8_t rm = modrm & 7;
    if (addrSize16) {
      if (mod == 0 && rm == 6) {
        return 3;
      }
      if (mod == 1) {
        return 2;
      }
      if (mod == 2) {
        return 3;
      }
      return 1;
    }
    size_t len = 1;
    if (mod != 3 && rm == 4) {
      const uint8_t sib = m[1];
      ++len;
      if (mod == 0 && (sib & 7) == 5) {
        len += 4;
      }
    } else if (mod == 0 && rm == 5) {
      len += 4;
    }
    if (mod == 1) {
      len += 1;
    } else if (mod == 2) {
      len += 4;
    }
    return len;
  };

  const uint8_t op = p[i++];
  const size_t imm32Size = opSize16 ? 2 : 4;

  if (op == 0x0F) {
    const uint8_t op2 = p[i++];
    if (op2 >= 0x80 && op2 <= 0x8F) {
      return i + 4;
    }
    if (op2 == 0xB6 || op2 == 0xB7 || op2 == 0xBE || op2 == 0xBF ||
        op2 == 0xAF || op2 == 0x40 || (op2 >= 0x41 && op2 <= 0x4F)) {
      return i + modrmLen(&p[i]);
    }
    return 0;
  }

  if ((op >= 0x50 && op <= 0x5F) || op == 0x90 || op == 0xC3) {
    return i;
  }

  if (op == 0x6A || op == 0xEB || (op >= 0x70 && op <= 0x7F)) {
    return i + 1;
  }

  if (op == 0x68 || op == 0xE8 || op == 0xE9) {
    return i + imm32Size;
  }

  if (op >= 0xB8 && op <= 0xBF) {
    return i + imm32Size;
  }
  if (op >= 0xB0 && op <= 0xB7) {
    return i + 1;
  }

  if (op >= 0xA0 && op <= 0xA3) {
    return i + (addrSize16 ? 2 : 4);
  }

  if (op == 0x04 || op == 0x0C || op == 0x14 || op == 0x1C || op == 0x24 ||
      op == 0x2C || op == 0x34 || op == 0x3C || op == 0xA8) {
    return i + 1;
  }
  if (op == 0x05 || op == 0x0D || op == 0x15 || op == 0x1D || op == 0x25 ||
      op == 0x2D || op == 0x35 || op == 0x3D || op == 0xA9) {
    return i + imm32Size;
  }

  if ((op <= 0x3B && (op & 7) <= 3) || op == 0x63 || op == 0x84 || op == 0x85 ||
      (op >= 0x88 && op <= 0x8D) || op == 0x8F || (op >= 0xD8 && op <= 0xDF)) {
    return i + modrmLen(&p[i]);
  }

  if (op == 0x80 || op == 0x82 || op == 0x83 || op == 0xC0 || op == 0xC1 ||
      op == 0xC6) {
    return i + modrmLen(&p[i]) + 1;
  }
  if (op == 0x81 || op == 0xC7) {
    return i + modrmLen(&p[i]) + imm32Size;
  }
  if (op == 0xD0 || op == 0xD1 || op == 0xD2 || op == 0xD3) {
    return i + modrmLen(&p[i]);
  }
  if (op == 0xF6) {
    const uint8_t reg = (p[i] >> 3) & 7;
    return i + modrmLen(&p[i]) + (reg <= 1 ? 1 : 0);
  }
  if (op == 0xF7) {
    const uint8_t reg = (p[i] >> 3) & 7;
    return i + modrmLen(&p[i]) + (reg <= 1 ? imm32Size : 0);
  }
  if (op == 0xFE || op == 0xFF) {
    return i + modrmLen(&p[i]);
  }

  return 0;
}

template <typename FnPtr>
bool InstallDetour(uintptr_t addr, void *hookFn, FnPtr *outOrig) {
  const uint8_t *src = reinterpret_cast<const uint8_t *>(addr);

  if (src[0] == 0xE9) {
    const int32_t existingRel = *reinterpret_cast<const int32_t *>(src + 1);
    const uintptr_t existingTarget = addr + 5 + existingRel;
    *outOrig = reinterpret_cast<FnPtr>(existingTarget);

    HookEntry entry;
    entry.addr = addr;
    entry.patchLen = 5;
    std::memcpy(entry.origBytes, src, 5);

    DWORD oldProt = 0;
    if (!VirtualProtect(reinterpret_cast<void *>(addr), 5,
                        PAGE_EXECUTE_READWRITE, &oldProt)) {
      return false;
    }
    *reinterpret_cast<int32_t *>(const_cast<uint8_t *>(src) + 1) =
        static_cast<int32_t>(reinterpret_cast<uintptr_t>(hookFn) - (addr + 5));
    VirtualProtect(reinterpret_cast<void *>(addr), 5, oldProt, &oldProt);
    FlushInstructionCache(GetCurrentProcess(), reinterpret_cast<void *>(addr),
                          5);
    entry.active = true;
    g_hooks.push_back(entry);
    return true;
  }

  size_t copyLen = 0;
  while (copyLen < 5) {
    const size_t insnLen = DecodeX86InsnLen(src + copyLen);
    if (insnLen == 0 || copyLen + insnLen > 16) {
      char msg[128] = {};
      std::snprintf(
          msg, sizeof(msg), "Unsupported prologue at 0x%08X (byte 0x%02X)",
          static_cast<unsigned>(addr), static_cast<unsigned>(src[copyLen]));
      WriteLog(msg);
      return false;
    }
    const uint8_t first = src[copyLen];
    if (first == 0xEB || (first >= 0x70 && first <= 0x7F)) {
      char msg[128] = {};
      std::snprintf(msg, sizeof(msg),
                    "Unexpected short jump in prologue at 0x%08X",
                    static_cast<unsigned>(addr));
      WriteLog(msg);
      return false;
    }
    copyLen += insnLen;
  }

  uint8_t *tramp = static_cast<uint8_t *>(VirtualAlloc(
      nullptr, 32, MEM_COMMIT | MEM_RESERVE, PAGE_EXECUTE_READWRITE));
  if (!tramp) {
    return false;
  }

  std::memcpy(tramp, src, copyLen);

  size_t off = 0;
  while (off < copyLen) {
    const size_t insnLen = DecodeX86InsnLen(src + off);
    if ((src[off] == 0xE8 || src[off] == 0xE9) && insnLen == 5) {
      const int32_t origRel = *reinterpret_cast<const int32_t *>(src + off + 1);
      const uintptr_t absTarget = addr + off + 5 + origRel;
      *reinterpret_cast<int32_t *>(tramp + off + 1) = static_cast<int32_t>(
          absTarget - (reinterpret_cast<uintptr_t>(tramp) + off + 5));
    }
    off += insnLen;
  }

  tramp[copyLen] = 0xE9;
  *reinterpret_cast<int32_t *>(tramp + copyLen + 1) = static_cast<int32_t>(
      (addr + copyLen) - (reinterpret_cast<uintptr_t>(tramp) + copyLen + 5));
  FlushInstructionCache(GetCurrentProcess(), tramp, copyLen + 5);

  HookEntry entry;
  entry.addr = addr;
  entry.patchLen = copyLen;
  entry.trampoline = tramp;
  std::memcpy(entry.origBytes, src, copyLen);

  DWORD oldProt = 0;
  if (!VirtualProtect(reinterpret_cast<void *>(addr), copyLen,
                      PAGE_EXECUTE_READWRITE, &oldProt)) {
    VirtualFree(tramp, 0, MEM_RELEASE);
    return false;
  }

  uint8_t *dst = const_cast<uint8_t *>(src);
  dst[0] = 0xE9;
  *reinterpret_cast<int32_t *>(dst + 1) =
      static_cast<int32_t>(reinterpret_cast<uintptr_t>(hookFn) - (addr + 5));
  for (size_t k = 5; k < copyLen; ++k) {
    dst[k] = 0x90;
  }
  VirtualProtect(reinterpret_cast<void *>(addr), copyLen, oldProt, &oldProt);
  FlushInstructionCache(GetCurrentProcess(), dst, copyLen);

  entry.active = true;
  g_hooks.push_back(entry);
  *outOrig = reinterpret_cast<FnPtr>(tramp);
  return true;
}

void RemoveAllHooks() {
  for (auto it = g_hooks.rbegin(); it != g_hooks.rend(); ++it) {
    if (!it->active) {
      continue;
    }
    DWORD oldProt = 0;
    if (VirtualProtect(reinterpret_cast<void *>(it->addr), it->patchLen,
                       PAGE_EXECUTE_READWRITE, &oldProt)) {
      std::memcpy(reinterpret_cast<void *>(it->addr), it->origBytes,
                  it->patchLen);
      VirtualProtect(reinterpret_cast<void *>(it->addr), it->patchLen, oldProt,
                     &oldProt);
      FlushInstructionCache(GetCurrentProcess(),
                            reinterpret_cast<void *>(it->addr), it->patchLen);
    }
    if (it->trampoline) {
      VirtualFree(it->trampoline, 0, MEM_RELEASE);
      it->trampoline = nullptr;
    }
    it->active = false;
  }
  g_hooks.clear();
}

template <typename T> inline T &FieldAt(void *base, size_t off) {
  return *reinterpret_cast<T *>(reinterpret_cast<uintptr_t>(base) + off);
}

template <typename T> inline const T &FieldAt(const void *base, size_t off) {
  return *reinterpret_cast<const T *>(reinterpret_cast<uintptr_t>(base) + off);
}

inline int32_t *ScriptGlobalPtr(size_t slot) {
  return reinterpret_cast<int32_t *>(ADDR_SCRIPT_SPACE + slot * 4);
}

inline uint32_t TimeMs() {
  return *reinterpret_cast<const uint32_t *>(ADDR_TIME_MS);
}

inline bool IsMailboxModel(int16_t modelIndex) {
  return modelIndex == MI_MAILBOX1 || modelIndex == MI_MAILBOX2 ||
         modelIndex == MI_MAILBOX5 || modelIndex == MI_MAILBOX6;
}

inline bool IsNewBarrierObjectModel(int16_t modelIndex) {
  return modelIndex == MI_SUB_ROADBARRIER || modelIndex == MI_SUB_ROADRIGHT ||
         modelIndex == MI_SUB_ROADLEFT || modelIndex == MI_BAR_BARRIER16 ||
         modelIndex == MI_BAR_BARRIER10B;
}

inline bool IsFenceModel(int16_t modelIndex) {
  return modelIndex == MI_FENCESMALLB || modelIndex == MI_BAR_BARRIER12 ||
         modelIndex == MI_BAR_BARRIER10B || modelIndex == MI_BAR_BARRIER10;
}

inline bool IsGuardrailModel(int16_t modelIndex) {
  return modelIndex == MI_SUB_ROADBARRIER || modelIndex == MI_SUB_ROADRIGHT ||
         modelIndex == MI_SUB_ROADLEFT || modelIndex == MI_BAR_BARRIER16 ||
         modelIndex == MI_LHOUSE_BARRIER1 || modelIndex == MI_LHOUSE_BARRIER2 ||
         modelIndex == MI_LHOUSE_BARRIER3 || modelIndex == MI_GDYN_BARRIER17;
}

// ============================================================================
// CCullZones / ms_pBuildingPool Index Remapping
// Moving Streetlamp1/Streetlamp2/lampost_coast/fencesmallb/mailboxes/
// guardrails & fences into object.dat turns them into CDummyObjects instead of
// CBuildings, shifting subsequent ms_pBuildingPool slots relative to
// Rockstar's pre-baked data/cullzone.dat.
// ============================================================================
void ResetBuildingRemap(uintptr_t pool) {
  std::fill(std::begin(g_oldToNewBuilding), std::end(g_oldToNewBuilding),
            int16_t{-1});
  g_stockBuildingIdx = 0;
  g_actualBuildingCount = 0;
  g_trackedBuildingPoolPtr = pool;
}

void *__cdecl Hook_BuildingNew(uint32_t size) {
  void *ptr = g_origBuildingNew(size);
  if (g_inLoadObjectInstance && ptr) {
    const uintptr_t pool =
        *reinterpret_cast<const uintptr_t *>(ADDR_BUILDING_POOL_PTR);
    if (pool) {
      const uintptr_t objectsBase = FieldAt<uintptr_t>(
          reinterpret_cast<const void *>(pool), OFF_POOL_OBJECTS);
      const uintptr_t p = reinterpret_cast<uintptr_t>(ptr);
      if (objectsBase && p >= objectsBase) {
        const uintptr_t diff = p - objectsBase;
        if (diff % BUILDING_POOL_STRIDE == 0) {
          const int32_t idx = static_cast<int32_t>(diff / BUILDING_POOL_STRIDE);
          if (idx >= 0 && idx < BUILDING_POOL_SIZE) {
            g_lastNewBuildingIdx = idx;
          }
        }
      }
    }
  }
  return ptr;
}

void __cdecl Hook_LoadObjectInstance(const char *line) {
  const uintptr_t pool =
      *reinterpret_cast<const uintptr_t *>(ADDR_BUILDING_POOL_PTR);
  if (pool) {
    const uint8_t *byteMap = FieldAt<const uint8_t *>(
        reinterpret_cast<const void *>(pool), OFF_POOL_BYTEMAP);
    if (pool != g_trackedBuildingPoolPtr ||
        (g_actualBuildingCount > 0 && byteMap && (byteMap[0] & 0x80) != 0)) {
      ResetBuildingRemap(pool);
    }
  }

  int32_t modelId = -1;
  if (line) {
    char *endPtr = nullptr;
    const long parsed = std::strtol(line, &endPtr, 10);
    if (endPtr != line) {
      modelId = static_cast<int32_t>(parsed);
    }
  }

  g_inLoadObjectInstance = true;
  g_lastNewBuildingIdx = -1;
  g_origLoadObjectInstance(line);
  g_inLoadObjectInstance = false;

  if (g_lastNewBuildingIdx >= 0) {
    ++g_actualBuildingCount;
    if (modelId != MI_VHEISTLOCDOOR &&
        g_stockBuildingIdx < BUILDING_POOL_SIZE) {
      g_oldToNewBuilding[g_stockBuildingIdx++] =
          static_cast<int16_t>(g_lastNewBuildingIdx);
    }
  } else if (modelId == MI_LAMPOST_COAST || modelId == MI_STREETLAMP2 ||
             modelId == MI_STREETLAMP1 || modelId == MI_FENCESMALLB ||
             IsMailboxModel(static_cast<int16_t>(modelId)) ||
             IsNewBarrierObjectModel(static_cast<int16_t>(modelId))) {
    void *const *modelInfoPtrs =
        reinterpret_cast<void *const *>(ADDR_MODEL_INFO_PTRS);
    if (modelInfoPtrs[modelId] != nullptr &&
        g_stockBuildingIdx < BUILDING_POOL_SIZE) {
      g_oldToNewBuilding[g_stockBuildingIdx++] = -1;
    }
  }
}

void SetOrClearSingleBuildingCullFlag(int32_t poolIdx, bool setFlag) {
  if (poolIdx < 0 || poolIdx >= BUILDING_POOL_SIZE) {
    return;
  }
  const uintptr_t pool =
      *reinterpret_cast<const uintptr_t *>(ADDR_BUILDING_POOL_PTR);
  if (!pool) {
    return;
  }
  const uintptr_t objectsBase = FieldAt<uintptr_t>(
      reinterpret_cast<const void *>(pool), OFF_POOL_OBJECTS);
  const uint8_t *byteMap = FieldAt<const uint8_t *>(
      reinterpret_cast<const void *>(pool), OFF_POOL_BYTEMAP);
  const int32_t poolSize =
      FieldAt<int32_t>(reinterpret_cast<const void *>(pool), OFF_POOL_SIZE);
  if (!objectsBase || !byteMap || poolIdx >= poolSize) {
    return;
  }
  if ((byteMap[poolIdx] & 0x80) != 0) {
    return;
  }
  uint8_t &flags53 = FieldAt<uint8_t>(
      reinterpret_cast<void *>(objectsBase + static_cast<uintptr_t>(poolIdx) *
                                                 BUILDING_POOL_STRIDE),
      OFF_ENTITY_FLAGS_53);
  if (setFlag) {
    flags53 = (flags53 & 0xBF) | 0x40;
  } else {
    flags53 &= 0xBF;
  }
}

void ApplyBuildingCullFlag(uint16_t stockIdx, bool setFlag) {
  if (stockIdx >= CULL_TREE_BASE) {
    const uint16_t *indices =
        reinterpret_cast<const uint16_t *>(ADDR_CULL_INDICES);
    const uint32_t base = static_cast<uint32_t>(stockIdx - CULL_TREE_BASE);
    ApplyBuildingCullFlag(indices[base], setFlag);
    ApplyBuildingCullFlag(indices[base + 1], setFlag);
    ApplyBuildingCullFlag(indices[base + 2], setFlag);
    return;
  }

  if (stockIdx < BUILDING_POOL_SIZE) {
    const int16_t newIdx = g_oldToNewBuilding[stockIdx];
    if (newIdx >= 0) {
      SetOrClearSingleBuildingCullFlag(newIdx, setFlag);
    }
    const int16_t *bigBld =
        reinterpret_cast<const int16_t *>(ADDR_BIG_BLD_FOR_BLD);
    const int16_t stockBig = bigBld[stockIdx];
    if (stockBig >= 0 && stockBig < BUILDING_POOL_SIZE) {
      const int16_t newBig = g_oldToNewBuilding[stockBig];
      if (newBig >= 0) {
        SetOrClearSingleBuildingCullFlag(newBig, setFlag);
      }
    }
  }
}

void __cdecl Hook_ClearBuildingCullFlag(uint32_t stockIdx) {
  ApplyBuildingCullFlag(static_cast<uint16_t>(stockIdx), false);
}

void __cdecl Hook_SetBuildingCullFlag(uint32_t stockIdx) {
  ApplyBuildingCullFlag(static_cast<uint16_t>(stockIdx), true);
}

void __cdecl Hook_LoadCullZoneData() {
  g_origLoadCullZoneData();
  int16_t *bigTread = reinterpret_cast<int16_t *>(ADDR_BIG_BLD_FOR_TREAD);
  int32_t remappedTread = 0;
  for (int32_t i = 0; i < TREADABLE_POOL_SIZE; ++i) {
    const int16_t oldIdx = bigTread[i];
    if (oldIdx >= 0 && oldIdx < BUILDING_POOL_SIZE) {
      bigTread[i] = g_oldToNewBuilding[oldIdx];
      ++remappedTread;
    } else {
      bigTread[i] = -1;
    }
  }

  char msg[160] = {};
  std::snprintf(
      msg, sizeof(msg),
      "LoadCullZoneData: stockBlds=%d actualBlds=%d remappedBigTread=%d",
      g_stockBuildingIdx, g_actualBuildingCount, remappedTread);
  WriteLog(msg);
}

inline Vec3 GetEntityPos(const void *entity) {
  const float *pos = &FieldAt<float>(entity, OFF_ENTITY_POS);
  return {pos[0], pos[1], pos[2]};
}

inline Vec3 GetEntityFwd(const void *entity) {
  const float *fwd = &FieldAt<float>(entity, OFF_ENTITY_FWD);
  return {fwd[0], fwd[1], fwd[2]};
}

inline Vec3 GetEntityRight(const void *entity) {
  const float *right = &FieldAt<float>(entity, OFF_ENTITY_RIGHT);
  return {right[0], right[1], right[2]};
}

inline bool IsEntityType(const void *entity, uint8_t type) {
  return (FieldAt<uint8_t>(entity, OFF_ENTITY_FLAGS_50) & ENTITY_TYPE_MASK) ==
         type;
}

inline uint8_t GetEntityStatus(const void *entity) {
  return (FieldAt<uint8_t>(entity, OFF_ENTITY_FLAGS_50) >> 3) & 0x1F;
}

inline bool IsEntityStatic(const void *entity) {
  return (FieldAt<uint8_t>(entity, OFF_ENTITY_FLAGS_51) &
          ENTITY_FLAG_IS_STATIC) != 0;
}

inline bool IsObjectDamaged(const void *obj) {
  return (FieldAt<uint8_t>(obj, OFF_OBJECT_FLAGS_175) & OBJECT_FLAG_DAMAGED) !=
         0;
}

inline bool IsPedAlive(const void *ped) {
  if (!ped) {
    return false;
  }
  if (FieldAt<float>(ped, OFF_PED_HEALTH) <= 0.0f) {
    return false;
  }
  const uint32_t state = FieldAt<uint32_t>(ped, OFF_PED_STATE);
  return state != PEDSTATE_DIE && state != PEDSTATE_DEAD;
}

inline bool IsTargetPoleModel(int16_t modelIndex) {
  return modelIndex == MI_LAMPOST_COAST || modelIndex == MI_LAMPPOST1 ||
         modelIndex == MI_LAMPPOST2 || modelIndex == MI_LAMPPOST3 ||
         modelIndex == MI_STREETLAMP1 || modelIndex == MI_STREETLAMP2 ||
         modelIndex == MI_DOUBLESTREETLGHT1 || modelIndex == MI_TRAFFICLIGHT1;
}

inline bool IsOtherCityPropertyModel(int16_t modelIndex) {
  return modelIndex == MI_FIRE_HYDRANT || modelIndex == MI_BOLLARDLIGHT ||
         modelIndex == MI_PARKINGMETER || modelIndex == MI_BIN1 ||
         modelIndex == MI_ROADWORKBARRIER1 || modelIndex == MI_BUSSIGN1 ||
         modelIndex == MI_NOPARKINGSIGN1 || modelIndex == MI_PHONESIGN ||
         modelIndex == MI_WASTEBIN || modelIndex == MI_STRTBARRIER01 ||
         modelIndex == MI_TRAFFICCONE || modelIndex == MI_POSTBOX1 ||
         modelIndex == MI_PARKBENCH1 || modelIndex == MI_SPEEDSIGN35 ||
         modelIndex == MI_SPEEDSIGN55 || modelIndex == MI_SPEEDSIGN25 ||
         modelIndex == MI_SPEEDSIGN40 || modelIndex == MI_SPEEDSIGN50 ||
         modelIndex == MI_SPEEDSIGN70 || IsMailboxModel(modelIndex) ||
         IsFenceModel(modelIndex) || IsGuardrailModel(modelIndex);
}

inline bool IsHighPenaltyPropModel(int16_t modelIndex) {
  return IsMailboxModel(modelIndex) || modelIndex == MI_NOPARKINGSIGN1;
}

inline bool IsTrackedCityPropertyModel(int16_t modelIndex) {
  return IsTargetPoleModel(modelIndex) || IsOtherCityPropertyModel(modelIndex);
}

bool IsIntactCityProperty(const void *entity, int16_t *outModel,
                          bool *outStatic, bool *outDamaged) {
  if (!entity || !IsEntityType(entity, ENTITY_TYPE_OBJECT)) {
    return false;
  }
  const int16_t mi = FieldAt<int16_t>(entity, OFF_ENTITY_MODEL_INDEX);
  if (!IsTrackedCityPropertyModel(mi)) {
    return false;
  }
  const bool isStatic = IsEntityStatic(entity);
  const bool isDamaged = IsObjectDamaged(entity);
  if (!isStatic && isDamaged) {
    return false;
  }
  if (outModel) {
    *outModel = mi;
  }
  if (outStatic) {
    *outStatic = isStatic;
  }
  if (outDamaged) {
    *outDamaged = isDamaged;
  }
  return true;
}

inline bool IsPostStoryTrafficLawActive() {
  // Active once intro is passed, freeroam, and enabled (unless BypassStoryGate=1).
  return g_enabled && g_userToggleEnabled &&
         *ScriptGlobalPtr(SLOT_INTRO_PASSED) != 0 &&
         *ScriptGlobalPtr(SLOT_ON_MISSION) == 0 &&
         (g_bypassStoryGate || *ScriptGlobalPtr(SLOT_TRAFFIC_LAW_ACTIVE) != 0);
}

inline int32_t GetPlayerWantedLevel(const void *playerPed) {
  if (!playerPed) {
    return 0;
  }
  const void *wanted = FieldAt<void *>(playerPed, OFF_PLAYER_WANTED);
  if (!wanted) {
    return 0;
  }
  return FieldAt<int32_t>(wanted, OFF_WANTED_LEVEL);
}

WantedSetLevelNoDropFn g_unusedWantedSetNoDrop = nullptr;
WantedUpdateLevelFn g_origWantedUpdateLevel = nullptr;
int32_t g_trafficOffenseCount = 0;
uint32_t g_lastOffenseMs = 0;
int32_t g_prevWantedLevelInUpdate = 0;

inline int32_t GetEscalatedStarsForOffenses(int32_t count) {
  int32_t stars = 0;
  if (count >= 12) {
    stars = 5;
  } else if (count >= 9) {
    stars = 4;
  } else if (count >= 6) {
    stars = 3;
  } else if (count >= 3) {
    stars = 2;
  } else if (count >= 1) {
    stars = 1;
  }
  const int32_t maxLevel =
      *reinterpret_cast<const int32_t *>(ADDR_WANTED_MAX_LEVEL);
  if (maxLevel > 0 && stars > maxLevel) {
    stars = maxLevel;
  }
  return stars;
}

void GiveWantedStarsAtLeast(void *playerPed, int32_t minStars) {
  if (!playerPed || minStars <= 0) {
    return;
  }
  void *wanted = FieldAt<void *>(playerPed, OFF_PLAYER_WANTED);
  if (!wanted) {
    return;
  }
  if (FieldAt<int32_t>(wanted, OFF_WANTED_LEVEL) < minStars) {
    auto setNoDrop =
        reinterpret_cast<WantedSetLevelNoDropFn>(ADDR_WANTED_SET_NO_DROP);
    setNoDrop(wanted, minStars);
  }
}

void GiveWantedStarAtLeast1(void *playerPed) {
  const int32_t target = std::max(1, GetEscalatedStarsForOffenses(g_trafficOffenseCount));
  GiveWantedStarsAtLeast(playerPed, target);
}

void __fastcall Hook_WantedUpdateLevel(void *self, uintptr_t) {
  if (g_origWantedUpdateLevel) {
    g_origWantedUpdateLevel(self);
  }
  auto findPlayerPed = reinterpret_cast<FindPlayerPedFn>(ADDR_FIND_PLAYER_PED);
  void *playerPed = findPlayerPed();
  if (!playerPed) {
    return;
  }
  void *playerWanted = FieldAt<void *>(playerPed, OFF_PLAYER_WANTED);
  if (self != playerWanted) {
    return;
  }

  const int32_t curLevel = FieldAt<int32_t>(self, OFF_WANTED_LEVEL);
  if (curLevel == 0 && g_prevWantedLevelInUpdate > 0) {
    g_trafficOffenseCount = 0;
  } else if (!IsPostStoryTrafficLawActive()) {
    g_trafficOffenseCount = 0;
  } else if (g_trafficOffenseCount > 0) {
    const uint32_t nowMs = *reinterpret_cast<const uint32_t *>(ADDR_TIME_MS);
    if (nowMs - g_lastOffenseMs >= 60000u) {
      g_lastOffenseMs = nowMs;
      g_trafficOffenseCount -= 1;
    }
  }
  g_prevWantedLevelInUpdate = curLevel;
}

void QueueTrafficLawBanner(int32_t eventId, int32_t fine, int32_t value) {
  g_trafficOffenseCount += 1;
  g_lastOffenseMs = *reinterpret_cast<const uint32_t *>(ADDR_TIME_MS);

  const int32_t escalated = GetEscalatedStarsForOffenses(g_trafficOffenseCount);
  if (escalated >= 2) {
    auto findPlayerPed = reinterpret_cast<FindPlayerPedFn>(ADDR_FIND_PLAYER_PED);
    GiveWantedStarsAtLeast(findPlayerPed(), escalated);
  }

  if (*ScriptGlobalPtr(SLOT_TRAFFIC_LAW_EVENT) == 0) {
    *ScriptGlobalPtr(SLOT_TRAFFIC_LAW_EVENT) = eventId;
    *ScriptGlobalPtr(SLOT_TRAFFIC_LAW_FINE) = fine;
    *ScriptGlobalPtr(SLOT_TRAFFIC_LAW_VALUE) = value;
  }
}

bool IsCopNearby(const Vec3 &pos, float radiusXY, float zTol) {
  const uintptr_t pool =
      *reinterpret_cast<const uintptr_t *>(ADDR_PED_POOL_PTR);
  if (!pool) {
    return false;
  }

  const uintptr_t objectsBase = FieldAt<uintptr_t>(
      reinterpret_cast<const void *>(pool), OFF_POOL_OBJECTS);
  const uint8_t *byteMap = FieldAt<const uint8_t *>(
      reinterpret_cast<const void *>(pool), OFF_POOL_BYTEMAP);
  const int32_t poolSize =
      FieldAt<int32_t>(reinterpret_cast<const void *>(pool), OFF_POOL_SIZE);
  if (!objectsBase || !byteMap || poolSize <= 0) {
    return false;
  }

  auto findPlayerPed = reinterpret_cast<FindPlayerPedFn>(ADDR_FIND_PLAYER_PED);
  void *playerPed = findPlayerPed();
  const float rSq = radiusXY * radiusXY;

  for (int32_t i = 0; i < poolSize; ++i) {
    if ((byteMap[i] & 0x80) != 0) {
      continue;
    }
    const void *ped =
        reinterpret_cast<const void *>(objectsBase + i * PED_POOL_STRIDE);
    if (ped == playerPed) {
      continue;
    }
    if (FieldAt<uint32_t>(ped, OFF_PED_TYPE) != PEDTYPE_COP ||
        !IsPedAlive(ped)) {
      continue;
    }
    const bool inVeh = FieldAt<uint8_t>(ped, OFF_PED_IN_VEHICLE) != 0;
    const void *veh = FieldAt<void *>(ped, OFF_PED_VEHICLE);
    const Vec3 copPos = (inVeh && veh) ? GetEntityPos(veh) : GetEntityPos(ped);
    const float dz = std::fabs(copPos.z - pos.z);
    if (dz > zTol) {
      continue;
    }
    const float dx = copPos.x - pos.x;
    const float dy = copPos.y - pos.y;
    if (dx * dx + dy * dy <= rSq) {
      return true;
    }
  }
  return false;
}

bool IsActiveTrafficLightNearby(const Vec3 &pos, float radiusXY, float zTol) {
  const uintptr_t pool =
      *reinterpret_cast<const uintptr_t *>(ADDR_OBJECT_POOL_PTR);
  if (!pool) {
    return false;
  }

  const uintptr_t objectsBase = FieldAt<uintptr_t>(
      reinterpret_cast<const void *>(pool), OFF_POOL_OBJECTS);
  const uint8_t *byteMap = FieldAt<const uint8_t *>(
      reinterpret_cast<const void *>(pool), OFF_POOL_BYTEMAP);
  const int32_t poolSize =
      FieldAt<int32_t>(reinterpret_cast<const void *>(pool), OFF_POOL_SIZE);
  if (!objectsBase || !byteMap || poolSize <= 0) {
    return false;
  }

  const float rSq = radiusXY * radiusXY;
  for (int32_t i = 0; i < poolSize; ++i) {
    if ((byteMap[i] & 0x80) != 0) {
      continue;
    }
    const void *obj =
        reinterpret_cast<const void *>(objectsBase + i * OBJECT_POOL_STRIDE);
    if (!IsEntityType(obj, ENTITY_TYPE_OBJECT) || !IsEntityStatic(obj) ||
        IsObjectDamaged(obj)) {
      continue;
    }
    if (FieldAt<int16_t>(obj, OFF_ENTITY_MODEL_INDEX) != MI_TRAFFICLIGHT1) {
      continue;
    }
    const Vec3 lPos = GetEntityPos(obj);
    if (std::fabs(pos.z - lPos.z) > zTol) {
      continue;
    }
    const float dx = pos.x - lPos.x;
    const float dy = pos.y - lPos.y;
    if (dx * dx + dy * dy <= rSq) {
      return true;
    }
  }
  return false;
}

bool RegisterCameraStrike(uint32_t nowMs) {
  g_cameraStrikeTimes.erase(
      std::remove_if(g_cameraStrikeTimes.begin(), g_cameraStrikeTimes.end(),
                     [nowMs](uint32_t t) {
                       return nowMs < t ||
                              (nowMs - t) > CAMERA_STRIKE_WINDOW_MS;
                     }),
      g_cameraStrikeTimes.end());
  g_cameraStrikeTimes.push_back(nowMs);
  if (g_cameraStrikeTimes.size() >= CAMERA_STRIKE_ESCALATION_COUNT) {
    g_cameraStrikeTimes.clear();
    return true;
  }
  return false;
}

void RecordBumpedVehicle(void *veh, uint32_t nowMs) {
  if (!veh) {
    return;
  }
  const uint32_t untilMs = nowMs + BILLIARD_ATTRIBUTION_MS;
  for (auto &entry : g_bumpedVehicles) {
    if (entry.veh == veh) {
      entry.untilMs = untilMs;
      return;
    }
  }
  g_bumpedVehicles.push_back({veh, untilMs});
}

bool WasRecentlyBumpedByPlayer(const void *veh, uint32_t nowMs) {
  if (!veh) {
    return false;
  }
  for (const auto &entry : g_bumpedVehicles) {
    if (entry.veh == veh && static_cast<int32_t>(entry.untilMs - nowMs) > 0) {
      return true;
    }
  }
  return false;
}

bool IsObjectAlreadyCounted(const void *obj) {
  for (const auto &entry : g_countedObjects) {
    if (entry.obj == obj) {
      return true;
    }
  }
  return false;
}

void PruneTrackedState(uint32_t nowMs) {
  g_bumpedVehicles.erase(
      std::remove_if(g_bumpedVehicles.begin(), g_bumpedVehicles.end(),
                     [nowMs](const BumpedVehicle &e) {
                       return static_cast<int32_t>(e.untilMs - nowMs) <= 0;
                     }),
      g_bumpedVehicles.end());

  if (g_countedObjects.empty()) {
    return;
  }

  const uintptr_t pool =
      *reinterpret_cast<const uintptr_t *>(ADDR_OBJECT_POOL_PTR);
  if (pool == 0) {
    g_countedObjects.clear();
    return;
  }

  const uintptr_t objectsBase = FieldAt<uintptr_t>(
      reinterpret_cast<const void *>(pool), OFF_POOL_OBJECTS);
  const uint8_t *byteMap = FieldAt<const uint8_t *>(
      reinterpret_cast<const void *>(pool), OFF_POOL_BYTEMAP);
  const int32_t poolSize =
      FieldAt<int32_t>(reinterpret_cast<const void *>(pool), OFF_POOL_SIZE);

  if (!objectsBase || !byteMap || poolSize <= 0) {
    g_countedObjects.clear();
    return;
  }

  const uintptr_t poolEnd =
      objectsBase + static_cast<uintptr_t>(poolSize) * OBJECT_POOL_STRIDE;

  g_countedObjects.erase(
      std::remove_if(
          g_countedObjects.begin(), g_countedObjects.end(),
          [&](const CountedObject &entry) {
            const uintptr_t p = reinterpret_cast<uintptr_t>(entry.obj);
            if (p < objectsBase || p >= poolEnd) {
              return true;
            }
            const uintptr_t offset = p - objectsBase;
            if (offset % OBJECT_POOL_STRIDE != 0) {
              return true;
            }
            const int32_t idx =
                static_cast<int32_t>(offset / OBJECT_POOL_STRIDE);
            if (idx < 0 || idx >= poolSize || (byteMap[idx] & 0x80) != 0) {
              return true;
            }
            if (!IsEntityType(entry.obj, ENTITY_TYPE_OBJECT)) {
              return true;
            }
            if (FieldAt<int16_t>(entry.obj, OFF_ENTITY_MODEL_INDEX) !=
                entry.modelIndex) {
              return true;
            }
            // If the object re-streamed upright and intact, allow future hit
            if (IsEntityStatic(entry.obj) && !IsObjectDamaged(entry.obj)) {
              return true;
            }
            return false;
          }),
      g_countedObjects.end());
}

// ============================================================================
// Always-on AI Driver Taming (active regardless of story completion)
// ============================================================================
bool ShouldTameVehicle(void *veh, void *playerPed) {
  if (!veh) {
    return false;
  }
  if (FieldAt<uint8_t>(veh, OFF_VEH_CREATED_BY) == MISSION_VEHICLE) {
    return false;
  }
  const uint8_t status = GetEntityStatus(veh);
  if (status != STATUS_SIMPLE && status != STATUS_PHYSICS) {
    return false;
  }
  if (FieldAt<float>(veh, OFF_VEH_HEALTH) <= 0.0f) {
    return false;
  }
  if (FieldAt<uint8_t>(veh, OFF_VEH_SIREN_OR_ALARM) != 0) {
    return false;
  }
  if (FieldAt<uint8_t>(veh, OFF_VEH_AUTOPILOT_CAR_MISSION) !=
      CAR_MISSION_CRUISE) {
    return false;
  }
  void *driver = FieldAt<void *>(veh, OFF_VEH_DRIVER);
  if (!driver || driver == playerPed || !IsPedAlive(driver)) {
    return false;
  }
  if (FieldAt<uint8_t>(driver, OFF_PED_CREATED_BY) == MISSION_CHAR) {
    return false;
  }
  return true;
}

RoadQuery QueryRoadAt(const Vec3 &pos);
inline void ResolveSpeedLimit(const Vec3 &pos, const RoadQuery &rq,
                              float *outLimitMph, int32_t *outPostedMph);

void ApplyAIDriverTaming(void *veh, uint32_t nowMs) {
  uint8_t &style = FieldAt<uint8_t>(veh, OFF_VEH_AUTOPILOT_DRIVING_STYLE);
  if (style == DRIVINGSTYLE_AVOID_CARS ||
      style == DRIVINGSTYLE_PLOUGH_THROUGH) {
    style = DRIVINGSTYLE_STOP_FOR_CARS;
  }

  const Vec3 vehPos = GetEntityPos(veh);
  const RoadQuery rq = QueryRoadAt(vehPos);
  int32_t postedMph = 40;
  if (rq.onRoad) {
    ResolveSpeedLimit(vehPos, rq, nullptr, &postedMph);
  }
  uint8_t targetCruise = AI_CRUISE_STREET;
  if (postedMph >= 65) {
    targetCruise = AI_CRUISE_BRIDGE;
  } else if (postedMph >= 50) {
    targetCruise = AI_CRUISE_ARTERIAL;
  } else if (postedMph <= 25) {
    targetCruise = AI_CRUISE_SUBURB;
  }

  uint8_t &cruise = FieldAt<uint8_t>(veh, OFF_VEH_AUTOPILOT_CRUISE_SPEED);
  if (cruise > 0) {
    cruise = targetCruise;
  }

  float &maxSpeed = FieldAt<float>(veh, OFF_VEH_AUTOPILOT_MAX_TRAFFIC_SPEED);
  const float targetMax = static_cast<float>(targetCruise);
  if (maxSpeed > targetMax) {
    maxSpeed = targetMax;
  }

  auto shouldStop = reinterpret_cast<ShouldCarStopForLightFn>(
      ADDR_SHOULD_CAR_STOP_FOR_LIGHT);
  if (shouldStop(veh)) {
    maxSpeed = 0.0f;
  }

  // Prevent blind lane changes into the player and rear-end collisions on
  // multi-lane arterials/highways by checking the player's relative position.
  auto findPlayerPed = reinterpret_cast<FindPlayerPedFn>(ADDR_FIND_PLAYER_PED);
  auto findPlayerVeh =
      reinterpret_cast<FindPlayerVehicleFn>(ADDR_FIND_PLAYER_VEHICLE);
  void *playerPed = findPlayerPed();
  void *playerVeh = findPlayerVeh();
  void *playerEntity = playerVeh ? playerVeh : playerPed;
  if (playerEntity && playerEntity != veh) {
    const Vec3 pPos = GetEntityPos(playerEntity);
    const float dx = pPos.x - vehPos.x;
    const float dy = pPos.y - vehPos.y;
    const float dz = pPos.z - vehPos.z;
    if (std::fabs(dz) < 3.5f && (dx * dx + dy * dy) < (24.0f * 24.0f)) {
      const Vec3 fwd = GetEntityFwd(veh);
      const Vec3 right = GetEntityRight(veh);
      const float along = dx * fwd.x + dy * fwd.y;
      const float lat = dx * right.x + dy * right.y;

      bool oppositeLane = false;
      if (playerVeh) {
        const Vec3 pFwd = GetEntityFwd(playerVeh);
        oppositeLane = (pFwd.x * fwd.x + pFwd.y * fwd.y) < -0.3f;
      }

      bool avoidTriggered = false;
      float logPFwdSpd = 0.0f;

      if (oppositeLane) {
        // Oncoming traffic in the player's own lane: ease maxSpeed only,
        // without touching lane indices, cruiseSpeed, or temp actions.
        if (along > 3.0f && along < 18.0f && std::fabs(lat) < 2.6f) {
          if (maxSpeed > 6.0f) {
            maxSpeed = 6.0f;
          }
          avoidTriggered = true;
        }
      } else {
        // Same-direction traffic: cap m_fMaxTrafficSpeed only when the player
        // is ahead in the same lane. Never touch NEXT_LANE or cruiseSpeed, as
        // modifying those mid-path causes CAutoPilot 180-degree flips/snaps.
        if (along > 1.5f && along < 24.0f && std::fabs(lat) < 2.8f) {
          const float *pVel =
              &FieldAt<float>(playerEntity, OFF_PHYSICAL_MOVE_SPEED);
          const float pFwdSpd = pVel[0] * fwd.x + pVel[1] * fwd.y;
          logPFwdSpd = pFwdSpd;
          float pAutoSpd = std::max(0.0f, pFwdSpd * 50.0f);
          if (along < 7.0f || (along < 10.0f && pFwdSpd < 0.06f)) {
            pAutoSpd = 0.0f;
          } else if (along < 12.0f) {
            pAutoSpd *= 0.7f;
          }
          if (maxSpeed > pAutoSpd) {
            maxSpeed = pAutoSpd;
          }
          avoidTriggered = true;
        }
      }

      if (g_debug && avoidTriggered && (nowMs - g_lastAiDebugLogMs >= 500)) {
        g_lastAiDebugLogMs = nowMs;
        char dbg[224] = {};
        std::snprintf(
            dbg, sizeof(dbg),
            "AI_AVOID pos=(%.1f,%.1f,%.1f) along=%.2f lat=%.2f opp=%d "
            "pSpd=%.3f cruise=%u maxSpd=%.1f",
            vehPos.x, vehPos.y, vehPos.z, along, lat, oppositeLane ? 1 : 0,
            logPFwdSpd, static_cast<unsigned>(cruise), maxSpeed);
        WriteLog(dbg);
      }
    }
  }

  // Stop drivers from snapping into reverse while waiting at red traffic lights
  uint8_t &tempAct = FieldAt<uint8_t>(veh, OFF_VEH_AUTOPILOT_TEMP_ACTION);
  if (tempAct == TEMPACT_REVERSE) {
    if (shouldStop(veh)) {
      tempAct = TEMPACT_WAIT;
      FieldAt<uint32_t>(veh, OFF_VEH_AUTOPILOT_TIME_TEMP_ACTION) = nowMs + 250;
    }
  }
}

// GTA III 1.0 cTransmission layout (from re3/Transmission.h): Gears[6] of 3 floats
// at 0x00 (maxVel, shiftUpVel, shiftDownVel), then nDriveType/nEngineType/
// nNumberOfGears/Flags at 0x48..0x4B, fEngineAcceleration 0x4C, fMaxVelocity 0x50,
// fMaxCruiseVelocity 0x54, fMaxReverseVelocity 0x58, fCurVelocity 0x5C.
constexpr size_t OFF_TRANSMISSION_GEARS = 0x00;
constexpr size_t OFF_GEAR_MAX_VELOCITY = 0x00;
constexpr size_t OFF_GEAR_SHIFT_DOWN = 0x08;
constexpr size_t GEAR_STRIDE = 0x0C;
constexpr size_t OFF_TRANSMISSION_MAX_FORWARD_VEL = 0x50;
constexpr size_t OFF_TRANSMISSION_MAX_REVERSE_VEL = 0x58;

float __fastcall Hook_TransmissionCalcDriveAccel(void *self, uintptr_t,
                                                 const float &gasPedal,
                                                 uint8_t &gear,
                                                 float &changeTime,
                                                 const float &velocity,
                                                 bool cheat) {
  // Player-only: let the player's car reverse as fast as it can drive forward.
  // Gate is set around the player's CAutomobile::ProcessControl call below, so
  // AI vehicles (and all other transmission users) keep stock reverse limits.
  // Note: handling/transmission data is shared per vehicle model, so we only
  // patch for the duration of this call (single-threaded game) and restore.
  const bool patched =
      g_playerVehicleInProcessControl && !g_playerReverseCapPatchActive &&
      self != nullptr;
  float savedMaxReverse = 0.0f;
  float savedGear0Max = 0.0f;
  float savedGear0ShiftDown = 0.0f;
  if (patched) {
    float &maxReverse =
        FieldAt<float>(self, OFF_TRANSMISSION_MAX_REVERSE_VEL);
    float &maxForward =
        FieldAt<float>(self, OFF_TRANSMISSION_MAX_FORWARD_VEL);
    float &gear0Max =
        FieldAt<float>(self, OFF_TRANSMISSION_GEARS + 0 * GEAR_STRIDE +
                               OFF_GEAR_MAX_VELOCITY);
    float &gear0ShiftDown =
        FieldAt<float>(self, OFF_TRANSMISSION_GEARS + 0 * GEAR_STRIDE +
                               OFF_GEAR_SHIFT_DOWN);
    savedMaxReverse = maxReverse;
    savedGear0Max = gear0Max;
    savedGear0ShiftDown = gear0ShiftDown;
    const float boostedReverse =
        (maxForward >= 0.0f) ? -maxForward : maxForward;
    maxReverse = boostedReverse;
    gear0Max = boostedReverse;
    gear0ShiftDown = boostedReverse;
    g_playerReverseCapPatchActive = true;
  }

  const float accel = g_origTransmissionCalcDriveAccel(
      self, gasPedal, gear, changeTime, velocity, cheat);

  if (patched) {
    FieldAt<float>(self, OFF_TRANSMISSION_MAX_REVERSE_VEL) = savedMaxReverse;
    FieldAt<float>(self, OFF_TRANSMISSION_GEARS + 0 * GEAR_STRIDE +
                            OFF_GEAR_MAX_VELOCITY) = savedGear0Max;
    FieldAt<float>(self, OFF_TRANSMISSION_GEARS + 0 * GEAR_STRIDE +
                            OFF_GEAR_SHIFT_DOWN) = savedGear0ShiftDown;
    g_playerReverseCapPatchActive = false;
  }

  return accel;
}

void __fastcall Hook_AutomobileProcessControl(void *self, uintptr_t) {
  auto findPlayerPed = reinterpret_cast<FindPlayerPedFn>(ADDR_FIND_PLAYER_PED);
  void *playerPed = findPlayerPed();
  const bool tame = ShouldTameVehicle(self, playerPed);
  const uint32_t nowMs = tame ? TimeMs() : 0;

  if (tame) {
    ApplyAIDriverTaming(self, nowMs);
  }

  auto findPlayerVeh =
      reinterpret_cast<FindPlayerVehicleFn>(ADDR_FIND_PLAYER_VEHICLE);
  void *playerVeh = findPlayerVeh();
  const bool isPlayerVehicle = (playerVeh != nullptr && playerVeh == self);
  g_playerVehicleInProcessControl = isPlayerVehicle;
  g_origAutomobileProcessControl(self);
  g_playerVehicleInProcessControl = false;

  if (tame && ShouldTameVehicle(self, playerPed)) {
    ApplyAIDriverTaming(self, nowMs);
  }
}

// ============================================================================
// Runtime CPathFind Road Graph Cache (actual road membership + 2-lane arterial
// classification for 55 MPH vs 35 MPH limits)
// ============================================================================
inline const void *PathNodeAt(int32_t idx) {
  return reinterpret_cast<const void *>(ADDR_THE_PATHS + OFF_PATHS_NODES +
                                        static_cast<size_t>(idx) *
                                            PATH_NODE_STRIDE);
}

inline const void *CarPathLinkAt(int32_t idx) {
  return reinterpret_cast<const void *>(ADDR_THE_PATHS + OFF_PATHS_CAR_LINKS +
                                        static_cast<size_t>(idx) *
                                            CAR_PATH_LINK_STRIDE);
}

bool EnsureRoadGraphBuilt() {
  const void *paths = reinterpret_cast<const void *>(ADDR_THE_PATHS);
  const int32_t numCarNodes = FieldAt<int32_t>(paths, OFF_PATHS_NUM_CAR_NODES);
  const int32_t numCarLinks = FieldAt<int32_t>(paths, OFF_PATHS_NUM_CAR_LINKS);
  if (numCarNodes <= 0 || numCarNodes > MAX_PATH_NODES || numCarLinks <= 0 ||
      numCarLinks > MAX_CAR_PATH_LINKS) {
    g_roadCacheBuilt = false;
    g_roadSegments.clear();
    return false;
  }

  const float firstX = FieldAt<Vec3>(PathNodeAt(0), 0).x;
  if (g_roadCacheBuilt && g_cachedNumCarNodes == numCarNodes &&
      g_cachedNumCarLinks == numCarLinks && g_cachedFirstNodeX == firstX) {
    return true;
  }

  const int16_t *connNodes =
      reinterpret_cast<const int16_t *>(ADDR_THE_PATHS + OFF_PATHS_CONN_NODES);
  const int16_t *carLinkIdxArr = reinterpret_cast<const int16_t *>(
      ADDR_THE_PATHS + OFF_PATHS_CAR_LINK_IDX);

  g_roadSegments.clear();
  g_roadSegments.reserve(static_cast<size_t>(numCarLinks) + 512);
  std::vector<std::vector<int32_t>> adjSegs(static_cast<size_t>(numCarNodes));

  auto inspectLink = [&](int32_t linkIdx, uint8_t &maxLanes, bool &hasValid,
                         bool &anyOneWay) {
    if (linkIdx < 0 || linkIdx >= numCarLinks) {
      return;
    }
    const void *link = CarPathLinkAt(linkIdx);
    const uint8_t left = FieldAt<uint8_t>(link, OFF_CARLINK_LEFT_LANES);
    const uint8_t right = FieldAt<uint8_t>(link, OFF_CARLINK_RIGHT_LANES);
    if (left == 0xFF && right == 0xFF) {
      return;
    }
    hasValid = true;
    const uint8_t l = (left == 0xFF) ? 0 : left;
    const uint8_t r = (right == 0xFF) ? 0 : right;
    maxLanes = std::max(maxLanes, std::max(l, r));
    if (l == 0 || r == 0) {
      anyOneWay = true;
    }
  };

  auto findReverseCarLink = [&](int32_t fromNode, int32_t toNode) -> int32_t {
    const void *bNode = PathNodeAt(fromNode);
    const int32_t bFirst =
        static_cast<int32_t>(FieldAt<int16_t>(bNode, OFF_PATHNODE_FIRST_LINK));
    const int32_t bCount =
        static_cast<int32_t>(FieldAt<uint8_t>(bNode, OFF_PATHNODE_NUM_LINKS));
    if (bFirst < 0 || bFirst + bCount > MAX_PATH_CONNECTIONS) {
      return -1;
    }
    for (int32_t j = 0; j < bCount; ++j) {
      if (connNodes[bFirst + j] == toNode) {
        return carLinkIdxArr[bFirst + j];
      }
    }
    return -1;
  };

  for (int32_t a = 0; a < numCarNodes; ++a) {
    const void *nodeA = PathNodeAt(a);
    const int32_t firstLink =
        static_cast<int32_t>(FieldAt<int16_t>(nodeA, OFF_PATHNODE_FIRST_LINK));
    const int32_t numLinks =
        static_cast<int32_t>(FieldAt<uint8_t>(nodeA, OFF_PATHNODE_NUM_LINKS));
    if (firstLink < 0 || firstLink + numLinks > MAX_PATH_CONNECTIONS) {
      continue;
    }

    const Vec3 posA = FieldAt<Vec3>(nodeA, 0);
    for (int32_t k = 0; k < numLinks; ++k) {
      const int32_t b = static_cast<int32_t>(connNodes[firstLink + k]);
      if (b <= a || b >= numCarNodes) {
        continue;
      }

      // Skip duplicate parallel edges on the exact same node pair
      bool alreadyAdded = false;
      for (int32_t prevIdx : adjSegs[static_cast<size_t>(a)]) {
        const RoadSegment &prev = g_roadSegments[static_cast<size_t>(prevIdx)];
        if (prev.nodeB == b || prev.nodeA == b) {
          alreadyAdded = true;
          break;
        }
      }
      if (alreadyAdded) {
        continue;
      }

      uint8_t maxLanes = 1;
      bool hasValid = false;
      bool anyOneWay = false;
      inspectLink(carLinkIdxArr[firstLink + k], maxLanes, hasValid, anyOneWay);
      inspectLink(findReverseCarLink(b, a), maxLanes, hasValid, anyOneWay);

      const Vec3 posB = FieldAt<Vec3>(PathNodeAt(b), 0);
      RoadSegment seg{};
      seg.nodeA = a;
      seg.nodeB = b;
      seg.ax = posA.x;
      seg.ay = posA.y;
      seg.az = posA.z;
      seg.bx = posB.x;
      seg.by = posB.y;
      seg.bz = posB.z;
      seg.dx = posB.x - posA.x;
      seg.dy = posB.y - posA.y;
      seg.dz = posB.z - posA.z;
      seg.lenSq2D = seg.dx * seg.dx + seg.dy * seg.dy;
      seg.multiLane = (maxLanes >= 2);
      seg.oneWay = hasValid && anyOneWay;

      const int32_t segIdx = static_cast<int32_t>(g_roadSegments.size());
      g_roadSegments.push_back(seg);
      adjSegs[static_cast<size_t>(a)].push_back(segIdx);
      adjSegs[static_cast<size_t>(b)].push_back(segIdx);
    }
  }

  // Fill multi-lane segments across degree-2 through-chains where BOTH ends
  // continue collinearly into multi-lane segments (e.g. rd_Road2B50 slopes,
  // bridge ramps, and curved tunnel approaches without bleeding across
  // 1-lane cross streets at intersections).
  auto segDirFromNode = [&](int32_t segIdx, int32_t nodeIdx, float &ox,
                            float &oy) {
    const RoadSegment &s = g_roadSegments[static_cast<size_t>(segIdx)];
    if (s.nodeA == nodeIdx) {
      ox = s.dx;
      oy = s.dy;
    } else {
      ox = -s.dx;
      oy = -s.dy;
    }
    const float len = std::sqrt(ox * ox + oy * oy);
    if (len > 1e-4f) {
      ox /= len;
      oy /= len;
    } else {
      ox = 0.0f;
      oy = 0.0f;
    }
  };

  std::vector<uint8_t> visited(g_roadSegments.size(), 0);
  std::vector<int32_t> comp;
  std::vector<int32_t> queue;
  for (size_t i = 0; i < g_roadSegments.size(); ++i) {
    if (visited[i] || g_roadSegments[i].multiLane) {
      continue;
    }
    comp.clear();
    queue.clear();
    visited[i] = 1;
    queue.push_back(static_cast<int32_t>(i));
    int32_t endMulti = 0;
    int32_t endSingle = 0;

    while (!queue.empty()) {
      const int32_t si = queue.back();
      queue.pop_back();
      comp.push_back(si);

      const int32_t ends[2] = {g_roadSegments[static_cast<size_t>(si)].nodeA,
                               g_roadSegments[static_cast<size_t>(si)].nodeB};
      for (int32_t v : ends) {
        const auto &inc = adjSegs[static_cast<size_t>(v)];
        if (inc.size() == 2) {
          const int32_t other = (inc[0] == si) ? inc[1] : inc[0];
          if (g_roadSegments[static_cast<size_t>(other)].multiLane) {
            ++endMulti;
          } else if (!visited[static_cast<size_t>(other)]) {
            visited[static_cast<size_t>(other)] = 1;
            queue.push_back(other);
          }
        } else {
          float d0x = 0.0f;
          float d0y = 0.0f;
          segDirFromNode(si, v, d0x, d0y);
          int32_t bestSeg = -1;
          float bestDot = 1.0f;
          for (int32_t o : inc) {
            if (o == si) {
              continue;
            }
            float d1x = 0.0f;
            float d1y = 0.0f;
            segDirFromNode(o, v, d1x, d1y);
            const float dot = d0x * d1x + d0y * d1y;
            if (dot < bestDot) {
              bestDot = dot;
              bestSeg = o;
            }
          }
          if (bestSeg >= 0 && bestDot < -0.70f &&
              g_roadSegments[static_cast<size_t>(bestSeg)].multiLane) {
            ++endMulti;
          } else {
            ++endSingle;
          }
        }
      }
    }

    if (endMulti >= 2 && endSingle == 0) {
      for (int32_t si : comp) {
        g_roadSegments[static_cast<size_t>(si)].multiLane = true;
      }
    }
  }

  for (RoadSegment &s : g_roadSegments) {
    const float hw = s.multiLane ? (s.oneWay ? 9.5f : 12.2f) : 7.2f;
    s.halfWidthSq = hw * hw;
    s.minX = std::min(s.ax, s.bx) - hw;
    s.maxX = std::max(s.ax, s.bx) + hw;
    s.minY = std::min(s.ay, s.by) - hw;
    s.maxY = std::max(s.ay, s.by) + hw;
    s.minZ = std::min(s.az, s.bz) - 3.8f;
    s.maxZ = std::max(s.az, s.bz) + 3.8f;
  }

  g_roadCacheBuilt = true;
  g_cachedNumCarNodes = numCarNodes;
  g_cachedNumCarLinks = numCarLinks;
  g_cachedFirstNodeX = firstX;

  char msg[160] = {};
  std::snprintf(msg, sizeof(msg),
                "RoadGraph built: %d car nodes, %zu undirected segments",
                numCarNodes, g_roadSegments.size());
  WriteLog(msg);
  return true;
}

// ============================================================================
// Post-Endgame "Be Good" Traffic Law Checks + Bottom-Right Speedometer
// ============================================================================
inline bool IsWichitaTunnelRamp(float x, float y, float z) {
  // Tightened tunl_4_Cus1 ramp box: stops at x <= -645 and z <= 3.5f so it
  // never catches Wichita surface streets at Z = 2.82 (rd_Road1A50 / lot).
  return x >= -728.0f && x <= -645.0f && y >= 35.0f && y <= 62.0f && z <= 3.5f;
}

inline bool IsPointNearPolyline3D(float x, float y, float z, const Vec3 *pts,
                                  size_t count, float maxRadius,
                                  float maxDz) {
  const float maxRSq = maxRadius * maxRadius;
  for (size_t i = 0; i + 1 < count; ++i) {
    const Vec3 &a = pts[i];
    const Vec3 &b = pts[i + 1];
    const float dx = b.x - a.x;
    const float dy = b.y - a.y;
    const float lenSq = dx * dx + dy * dy;
    float t = 0.0f;
    if (lenSq > 1e-4f) {
      t = ((x - a.x) * dx + (y - a.y) * dy) / lenSq;
      t = std::max(0.0f, std::min(1.0f, t));
    }
    const float px = a.x + t * dx;
    const float py = a.y + t * dy;
    const float pz = a.z + t * (b.z - a.z);
    if (std::fabs(z - pz) <= maxDz) {
      const float rx = x - px;
      const float ry = y - py;
      if (rx * rx + ry * ry <= maxRSq) {
        return true;
      }
    }
  }
  return false;
}

inline bool IsBridgeOrInterstate(float x, float y, float z) {
  // Callahan Bridge + approaches (Portland <-> Staunton)
  if (y >= -956.0f && y <= -908.0f &&
      ((x >= 305.0f && x < 440.0f && z >= 33.5f) ||
       (x >= 440.0f && x <= 820.0f && z >= 28.0f) ||
       (x > 820.0f && x <= 985.0f && z >= 16.5f) ||
       (x > 985.0f && x <= 1020.0f && z >= 14.2f))) {
    return true;
  }
  // Shoreside Lift Bridge (Staunton <-> Shoreside Vale)
  if (x >= -560.0f && x <= -35.0f && y >= -653.0f && y <= -610.0f &&
      z >= 34.0f) {
    return true;
  }
  // North Shoreside / Westchester County 4-lane Interstate (I-287)
  static constexpr Vec3 kI287[] = {
      {-256.0f, 680.0f, 171.5f},  {-244.0f, 740.0f, 171.2f},
      {-222.0f, 800.0f, 167.5f},  {-192.0f, 850.0f, 164.2f},
      {-150.0f, 900.0f, 161.8f},  {-100.0f, 952.0f, 160.5f},
      {-42.16f, 1000.0f, 160.0f}, {31.51f, 1020.0f, 160.0f},
      {150.0f, 1032.0f, 160.0f},  {240.0f, 1033.0f, 160.0f},
      {276.0f, 1037.0f, 160.0f},  {316.0f, 1042.0f, 160.0f},
      {390.0f, 1060.0f, 160.0f},  {475.0f, 1098.0f, 161.5f},
      {541.66f, 1148.0f, 164.0f}, {600.0f, 1224.0f, 167.0f},
      {630.0f, 1229.0f, 174.5f},  {660.0f, 1233.0f, 182.5f},
      {690.0f, 1236.0f, 189.5f},
  };
  if (IsPointNearPolyline3D(x, y, z, kI287, sizeof(kI287) / sizeof(kI287[0]),
                            13.5f, 5.5f)) {
    return true;
  }
  // North Shoreside West Tunnel (hill_tunnel1 + nshore_tunw1/nshore_tunw2)
  static constexpr Vec3 kWestTunnel[] = {
      {-890.0f, 578.0f, 75.5f},  {-861.76f, 632.81f, 77.07f},
      {-837.9f, 647.4f, 79.6f},  {-815.0f, 710.0f, 96.3f},
      {-765.0f, 815.0f, 125.0f}, {-695.0f, 875.0f, 142.0f},
      {-560.0f, 880.0f, 159.0f}, {-410.0f, 820.0f, 166.5f},
      {-345.0f, 775.0f, 169.0f}, {-288.0f, 744.0f, 170.5f},
      {-254.0f, 738.0f, 171.2f},
  };
  if (IsPointNearPolyline3D(x, y, z, kWestTunnel,
                            sizeof(kWestTunnel) / sizeof(kWestTunnel[0]), 11.5f,
                            5.5f)) {
    return true;
  }
  // North Shoreside East Tunnel (hill_tunnel2 + nshore_tune)
  static constexpr Vec3 kEastTunnel[] = {
      {-280.0f, 412.0f, 84.5f},  {-280.28f, 456.11f, 94.0f},
      {-310.67f, 487.43f, 87.52f}, {-334.7f, 497.4f, 90.0f},
      {-365.0f, 520.0f, 108.0f}, {-395.0f, 585.0f, 132.0f},
      {-355.0f, 645.0f, 154.0f}, {-274.0f, 652.0f, 164.5f},
      {-265.0f, 657.0f, 166.7f}, {-256.0f, 700.0f, 169.3f},
      {-254.0f, 738.0f, 171.2f},
  };
  if (IsPointNearPolyline3D(x, y, z, kEastTunnel,
                            sizeof(kEastTunnel) / sizeof(kEastTunnel[0]), 11.5f,
                            5.5f)) {
    return true;
  }
  return false;
}

inline bool IsPorterTunnelOrRamp(float x, float y, float z) {
  // Porter Tunnel main underground network
  if (x >= -680.0f && x <= 1015.0f && y >= -440.0f && y <= 200.0f &&
      z <= -5.0f) {
    return true;
  }
  // Harwood Porter Tunnel portal ramp (Portland)
  if (x >= 910.0f && x <= 1020.0f && y >= 95.0f && y <= 185.0f && z <= 6.8f) {
    return true;
  }
  // Rockford / Campus Porter Tunnel portal ramp (Staunton)
  if (x >= 268.0f && x <= 385.0f && y >= -170.0f && y <= 35.0f && z <= 11.5f) {
    return true;
  }
  // Wichita Gardens Porter Tunnel portal ramp (Shoreside)
  if (IsWichitaTunnelRamp(x, y, z)) {
    return true;
  }
  // Pike Creek / Airport Porter Tunnel portal ramp (Shoreside)
  if (x >= -642.0f && x <= -555.0f && y >= -545.0f && y <= -345.0f &&
      z <= 13.8f) {
    return true;
  }
  return false;
}

inline bool IsHighwayOrTunnel(float x, float y, float z) {
  return IsBridgeOrInterstate(x, y, z) || IsPorterTunnelOrRamp(x, y, z);
}

inline bool IsWichitaGardensSurface(float x, float y, float z) {
  // GTA3.ZON / MAP.ZON PROJECT zone bounds: Wichita Gardens surface streets
  // stay 25 MPH (excluding Porter Tunnel / tunl_4_Cus1 ramp beneath/at portal).
  if (z <= -4.0f || IsWichitaTunnelRamp(x, y, z)) {
    return false;
  }
  return x >= -815.0f && x <= -368.0f && y >= -270.0f && y <= 92.75f;
}

inline bool IsSuburbZone(float x, float y, float z) {
  if (IsBridgeOrInterstate(x, y, z) || IsPorterTunnelOrRamp(x, y, z)) {
    return false;
  }
  // Wichita Gardens residential suburb
  if (IsWichitaGardensSurface(x, y, z)) {
    return true;
  }
  // Cedar Grove hillside suburb (Shoreside north shore)
  if (x >= -830.0f && x <= 200.0f && y > 92.75f && y <= 560.0f && z >= 25.0f) {
    return true;
  }
  // St. Mark's hillside residential (Portland east ridge)
  if (x >= 1275.0f && y >= -530.0f && y <= -100.0f && z >= 26.0f) {
    return true;
  }
  return false;
}

inline bool IsDirtPath(float x, float y, float z) {
  // Trim entry/exit ends so Cochrane Dam road (y < 542) and Cedar Grove main
  // road (x > -295) keep their own posted limits.
  if (x > -295.0f || (x > -981.0f && y < 542.0f)) {
    return false;
  }
  static constexpr Vec3 kDirtMain[] = {
      {-978.02f, 536.45f, 67.21f}, {-982.59f, 542.50f, 68.65f},
      {-988.88f, 551.17f, 70.71f}, {-993.50f, 560.00f, 72.80f},
      {-994.85f, 568.41f, 74.75f}, {-994.54f, 576.98f, 76.73f},
      {-994.00f, 585.00f, 78.60f}, {-993.55f, 595.51f, 81.11f},
      {-992.50f, 605.00f, 83.40f}, {-992.29f, 614.51f, 85.16f},
      {-988.13f, 621.85f, 87.50f}, {-979.21f, 623.79f, 90.27f},
      {-967.10f, 624.15f, 93.63f}, {-955.00f, 624.50f, 97.00f},
      {-943.98f, 625.34f, 100.18f}, {-932.98f, 626.16f, 103.35f},
      {-922.00f, 627.00f, 106.50f}, {-911.11f, 628.65f, 109.97f},
      {-900.25f, 630.32f, 113.41f}, {-889.23f, 629.72f, 115.76f},
      {-880.79f, 626.71f, 115.76f}, {-872.25f, 622.09f, 115.73f},
      {-863.65f, 616.86f, 115.20f}, {-855.00f, 612.00f, 115.20f},
      {-846.28f, 607.72f, 116.04f}, {-837.49f, 603.50f, 117.30f},
      {-828.70f, 599.29f, 118.83f}, {-820.00f, 595.00f, 120.50f},
      {-811.08f, 590.35f, 122.41f}, {-801.99f, 585.45f, 124.58f},
      {-793.41f, 580.90f, 126.79f}, {-785.99f, 577.25f, 128.80f},
      {-775.56f, 573.39f, 132.12f}, {-767.00f, 571.00f, 135.20f},
      {-757.48f, 567.96f, 138.44f}, {-748.00f, 565.00f, 141.60f},
      {-737.83f, 562.33f, 144.83f}, {-729.35f, 559.38f, 147.40f},
      {-727.27f, 556.54f, 148.50f}, {-723.91f, 551.14f, 148.50f},
      {-718.48f, 545.84f, 147.14f}, {-711.30f, 539.12f, 145.04f},
      {-703.21f, 531.87f, 142.80f}, {-695.00f, 525.00f, 141.00f},
      {-686.80f, 518.55f, 139.84f}, {-678.19f, 512.12f, 138.98f},
      {-669.24f, 505.87f, 138.26f}, {-660.00f, 500.00f, 137.50f},
      {-650.47f, 494.77f, 136.61f}, {-640.63f, 490.00f, 135.71f},
      {-630.47f, 485.23f, 134.90f}, {-620.00f, 480.00f, 134.30f},
      {-611.32f, 475.24f, 134.03f}, {-602.36f, 470.12f, 133.91f},
      {-593.24f, 464.88f, 133.90f}, {-584.08f, 459.76f, 133.90f},
      {-575.00f, 455.00f, 133.90f}, {-566.00f, 450.52f, 134.10f},
      {-557.00f, 446.16f, 134.10f}, {-548.00f, 442.04f, 134.10f},
      {-539.00f, 438.28f, 134.10f}, {-530.00f, 435.00f, 134.10f},
      {-518.75f, 431.68f, 131.55f}, {-507.50f, 429.06f, 127.84f},
      {-496.25f, 426.91f, 123.86f}, {-485.00f, 425.00f, 120.50f},
      {-473.75f, 423.87f, 117.90f}, {-462.50f, 423.44f, 115.62f},
      {-451.25f, 422.54f, 113.65f}, {-440.00f, 420.00f, 112.00f},
      {-431.00f, 415.88f, 110.99f}, {-422.00f, 410.24f, 110.28f},
      {-413.00f, 404.16f, 109.72f}, {-404.00f, 398.72f, 109.18f},
      {-395.00f, 395.00f, 108.50f}, {-383.16f, 393.34f, 107.63f},
      {-370.94f, 393.69f, 106.79f}, {-359.49f, 394.70f, 105.71f},
      {-350.00f, 395.00f, 104.10f}, {-338.13f, 393.19f, 98.68f},
      {-330.00f, 391.00f, 92.77f}, {-321.94f, 389.41f, 88.09f},
      {-315.00f, 388.00f, 84.43f}, {-309.28f, 386.59f, 82.52f},
      {-304.00f, 385.50f, 81.29f}, {-297.56f, 385.09f, 79.61f},
      {-292.50f, 385.00f, 78.32f},
  };
  static constexpr Vec3 kDirtBranch[] = {
      {-802.80f, 588.80f, 124.00f}, {-799.50f, 595.00f, 123.00f},
      {-803.00f, 608.00f, 120.50f}, {-808.50f, 625.00f, 119.20f},
      {-807.50f, 645.00f, 119.80f}, {-805.00f, 662.77f, 122.80f},
      {-796.00f, 686.00f, 128.20f}, {-787.54f, 706.00f, 133.51f},
      {-754.80f, 728.00f, 133.47f}, {-738.00f, 754.00f, 133.50f},
      {-722.00f, 788.00f, 140.00f}, {-709.00f, 820.00f, 147.20f},
      {-697.00f, 845.00f, 154.00f}, {-688.00f, 860.50f, 158.60f},
      {-682.00f, 869.00f, 160.20f}, {-677.15f, 874.39f, 161.00f},
      {-672.50f, 879.50f, 161.20f},
  };
  return IsPointNearPolyline3D(x, y, z, kDirtMain,
                               sizeof(kDirtMain) / sizeof(kDirtMain[0]), 5.8f,
                               4.5f) ||
         IsPointNearPolyline3D(x, y, z, kDirtBranch,
                               sizeof(kDirtBranch) / sizeof(kDirtBranch[0]),
                               5.8f, 4.5f);
}

RoadQuery QueryRoadAt(const Vec3 &pos) {
  RoadQuery rq{};
  // No speed limit / traffic enforcement east of Saint Mark's (Portland Beach
  // / Salvatore's Mansion dirt road, X > 1384.0).
  if (pos.x > 1384.0f) {
    return rq;
  }
  if (IsHighwayOrTunnel(pos.x, pos.y, pos.z)) {
    rq.onRoad = true;
    rq.isMultiLane = true;
    return rq;
  }
  if (IsDirtPath(pos.x, pos.y, pos.z)) {
    rq.onRoad = true;
    return rq;
  }
  if (!EnsureRoadGraphBuilt()) {
    return rq;
  }

  for (const RoadSegment &s : g_roadSegments) {
    if (pos.x < s.minX || pos.x > s.maxX || pos.y < s.minY || pos.y > s.maxY ||
        pos.z < s.minZ || pos.z > s.maxZ) {
      continue;
    }
    float t = 0.0f;
    if (s.lenSq2D > 1e-4f) {
      t = ((pos.x - s.ax) * s.dx + (pos.y - s.ay) * s.dy) / s.lenSq2D;
      t = std::max(0.0f, std::min(1.0f, t));
    }
    const float cz = s.az + t * s.dz;
    if (std::fabs(pos.z - cz) > 3.8f) {
      continue;
    }
    const float rx = pos.x - (s.ax + t * s.dx);
    const float ry = pos.y - (s.ay + t * s.dy);
    if (rx * rx + ry * ry <= s.halfWidthSq) {
      rq.onRoad = true;
      if (s.multiLane) {
        rq.isMultiLane = true;
        break;
      }
    }
  }
  return rq;
}

inline void ResolveSpeedLimit(const Vec3 &pos, const RoadQuery &rq,
                              float *outLimitMph, int32_t *outPostedMph) {
  int32_t posted = 40;
  float limit = SPEED_LIMIT_STREET_MPH;
  if (rq.onRoad) {
    if (IsBridgeOrInterstate(pos.x, pos.y, pos.z)) {
      posted = 65;
      limit = SPEED_LIMIT_BRIDGE_MPH;
    } else if (IsDirtPath(pos.x, pos.y, pos.z)) {
      posted = 55;
      limit = SPEED_LIMIT_DIRT_MPH;
    } else if (IsPorterTunnelOrRamp(pos.x, pos.y, pos.z) || rq.isMultiLane) {
      posted = 50;
      limit = SPEED_LIMIT_ARTERIAL_MPH;
    } else if (IsSuburbZone(pos.x, pos.y, pos.z)) {
      posted = 25;
      limit = SPEED_LIMIT_SUBURB_MPH;
    }
  }
  if (outPostedMph) {
    *outPostedMph = posted;
  }
  if (outLimitMph) {
    *outLimitMph = limit;
  }
}

void DrawSpeedometer() {
  if (*reinterpret_cast<const uint8_t *>(ADDR_REPLAY_MODE) ==
          REPLAY_MODE_PLAYBACK ||
      *reinterpret_cast<const uint8_t *>(ADDR_PREFS_SHOW_HUD) == 0 ||
      *reinterpret_cast<const uint8_t *>(ADDR_USER_PAUSE) != 0 ||
      *reinterpret_cast<const uint8_t *>(ADDR_CODE_PAUSE) != 0 ||
      *reinterpret_cast<const uint8_t *>(ADDR_THE_CAMERA +
                                         OFF_CAM_WIDESCREEN) != 0) {
    return;
  }

  auto findPlayerPed = reinterpret_cast<FindPlayerPedFn>(ADDR_FIND_PLAYER_PED);
  auto findPlayerVeh =
      reinterpret_cast<FindPlayerVehicleFn>(ADDR_FIND_PLAYER_VEHICLE);
  void *playerPed = findPlayerPed();
  void *playerVeh = findPlayerVeh();
  const bool isDriving =
      playerPed != nullptr && playerVeh != nullptr &&
      FieldAt<void *>(playerVeh, OFF_VEH_DRIVER) == playerPed;

  const uint32_t nowMs = TimeMs();
  const bool showToggleNotice =
      g_toggleNoticeUntilMs != 0 &&
      static_cast<int32_t>(g_toggleNoticeUntilMs - nowMs) > 0;

  if (!isDriving && !showToggleNotice) {
    return;
  }

  const int32_t screenW = *reinterpret_cast<const int32_t *>(ADDR_RS_MAX_WIDTH);
  const int32_t screenH =
      *reinterpret_cast<const int32_t *>(ADDR_RS_MAX_HEIGHT);
  if (screenW <= 0 || screenH <= 0) {
    return;
  }

  const float scaleX = static_cast<float>(screenW) / 640.0f;
  const float scaleY = static_cast<float>(screenH) / 448.0f;
  const float posX = static_cast<float>(screenW) - 24.0f * scaleX;
  const float posY = static_cast<float>(screenH) - 64.0f * scaleY;

  auto setJustifyOff = reinterpret_cast<FontVoidFn>(ADDR_FONT_SET_JUSTIFY_OFF);
  auto setCentreOff = reinterpret_cast<FontVoidFn>(ADDR_FONT_SET_CENTRE_OFF);
  auto setBgOff = reinterpret_cast<FontVoidFn>(ADDR_FONT_SET_BACKGROUND_OFF);
  auto setRightOn =
      reinterpret_cast<FontVoidFn>(ADDR_FONT_SET_RIGHT_JUSTIFY_ON);
  auto setRightOff =
      reinterpret_cast<FontVoidFn>(ADDR_FONT_SET_RIGHT_JUSTIFY_OFF);
  auto setRightWrap =
      reinterpret_cast<FontFloatFn>(ADDR_FONT_SET_RIGHT_JUSTIFY_WRAP);
  auto setScale = reinterpret_cast<FontScaleFn>(ADDR_FONT_SET_SCALE);
  auto setPropOn = reinterpret_cast<FontVoidFn>(ADDR_FONT_SET_PROP_ON);
  auto setFontStyle = reinterpret_cast<FontStyleFn>(ADDR_FONT_SET_FONT_STYLE);
  auto setDropShadow =
      reinterpret_cast<FontDropShadowFn>(ADDR_FONT_SET_DROP_SHADOW_POS);
  auto setColor = reinterpret_cast<FontColorFn>(ADDR_FONT_SET_COLOR);
  auto printString =
      reinterpret_cast<FontPrintStringFn>(ADDR_FONT_PRINT_STRING);
  auto drawFonts = reinterpret_cast<FontVoidFn>(ADDR_FONT_DRAW_FONTS);

  setJustifyOff();
  setCentreOff();
  setBgOff();
  setRightOn();
  setRightWrap(0.0f);
  setPropOn();
  setFontStyle(FONT_HEADING);
  setDropShadow(0);

  const CRGBA shadow{0, 0, 0, 255};
  bool trafficLawForVeh = false;

  if (isDriving) {
    const float *vel = &FieldAt<float>(playerVeh, OFF_PHYSICAL_MOVE_SPEED);
    const float speed2D = std::sqrt(vel[0] * vel[0] + vel[1] * vel[1]);
    const float mph = speed2D * SPEED_TO_MPH;
    const int32_t mphRounded = static_cast<int32_t>(mph + 0.5f);

    wchar_t label[32] = {};
    std::swprintf(label, sizeof(label) / sizeof(label[0]), L"%d MPH",
                  mphRounded);

    trafficLawForVeh =
        IsPostStoryTrafficLawActive() &&
        FieldAt<uint32_t>(playerVeh, OFF_VEH_CLASS) == VEHICLE_AUTOMOBILE &&
        FieldAt<uint8_t>(playerVeh, OFF_VEH_SIREN_OR_ALARM) == 0;

    CRGBA fg{147, 196, 211, 255};
    if (trafficLawForVeh) {
      const Vec3 vehPos = GetEntityPos(playerVeh);
      const RoadQuery rq = QueryRoadAt(vehPos);
      if (rq.onRoad) {
        float limitMph = SPEED_LIMIT_STREET_MPH;
        ResolveSpeedLimit(vehPos, rq, &limitMph, nullptr);
        if (mph > limitMph) {
          fg = CRGBA{228, 74, 74, 255};
        } else if (mph >= limitMph - 5.0f) {
          fg = CRGBA{235, 198, 72, 255};
        }
      }
    }

    setScale(0.72f * scaleX, 1.25f * scaleY);
    setColor(&shadow);
    printString(posX + 2.0f, posY + 2.0f, label);

    setColor(&fg);
    printString(posX, posY, label);

    if (trafficLawForVeh && g_limitBannerUntilMs != 0 &&
        static_cast<int32_t>(g_limitBannerUntilMs - nowMs) > 0) {
      wchar_t limitLabel[32] = {};
      std::swprintf(limitLabel, sizeof(limitLabel) / sizeof(limitLabel[0]),
                    L"LIMIT %d", g_limitBannerMph);
      const CRGBA limitFg = (g_limitBannerMph >= 65)
                              ? CRGBA{195, 232, 244, 255}
                              : ((g_limitBannerMph >= 50)
                                     ? CRGBA{160, 224, 185, 255}
                                     : ((g_limitBannerMph >= 40)
                                            ? CRGBA{235, 198, 72, 255}
                                            : CRGBA{240, 155, 72, 255}));
      const float limitY = posY - 19.0f * scaleY;
      setScale(0.48f * scaleX, 0.85f * scaleY);
      setColor(&shadow);
      printString(posX + 2.0f, limitY + 2.0f, limitLabel);
      setColor(&limitFg);
      printString(posX, limitY, limitLabel);
    }
  }

  if (showToggleNotice) {
    const wchar_t *noticeText =
        g_userToggleEnabled ? L"TRAFFIC LAW: ON" : L"TRAFFIC LAW: OFF";
    const CRGBA noticeFg = g_userToggleEnabled ? CRGBA{120, 224, 142, 255}
                                               : CRGBA{228, 74, 74, 255};
    const float noticeY = isDriving ? (posY - 38.0f * scaleY) : posY;
    setScale(0.45f * scaleX, 0.80f * scaleY);
    setColor(&shadow);
    printString(posX + 2.0f, noticeY + 2.0f, noticeText);
    setColor(&noticeFg);
    printString(posX, noticeY, noticeText);
  }

  setRightOff();
  drawFonts();
}

void __cdecl Hook_HudDraw() {
  g_origHudDraw();
  DrawSpeedometer();
}

void ResetContinuousTrafficState() {
  g_speedingStartMs = 0;
  g_trackedSignal = {};
}

bool IsGameWindowForeground() {
  HWND fg = GetForegroundWindow();
  if (!fg) {
    return false;
  }
  DWORD fgPid = 0;
  GetWindowThreadProcessId(fg, &fgPid);
  return fgPid == GetCurrentProcessId();
}

void UpdateToggleHotkey(uint32_t nowMs) {
  if (!g_enabled || g_toggleKey <= 0 || !IsGameWindowForeground() ||
      *reinterpret_cast<const uint8_t *>(ADDR_REPLAY_MODE) ==
          REPLAY_MODE_PLAYBACK ||
      *reinterpret_cast<const uint8_t *>(ADDR_USER_PAUSE) != 0 ||
      *reinterpret_cast<const uint8_t *>(ADDR_CODE_PAUSE) != 0 ||
      *reinterpret_cast<const uint8_t *>(ADDR_THE_CAMERA +
                                         OFF_CAM_WIDESCREEN) != 0 ||
      *reinterpret_cast<const uint8_t *>(ADDR_PLAYER_WB_STATE) !=
          WBSTATE_PLAYING) {
    g_wasToggleDown = false;
    return;
  }

  const bool down = (GetAsyncKeyState(g_toggleKey) & 0x8000) != 0;
  if (down && !g_wasToggleDown) {
    g_userToggleEnabled = !g_userToggleEnabled;
    if (!g_userToggleEnabled) {
      ResetContinuousTrafficState();
      g_cameraStrikeTimes.clear();
      g_hasLastZoneLimit = false;
      g_limitBannerUntilMs = 0;
    } else {
      g_hasLastZoneLimit = false;
    }
    g_toggleNoticeUntilMs = nowMs + 2200;
    WriteLog(g_userToggleEnabled ? "TrafficLaw enforcement toggled ON"
                                 : "TrafficLaw enforcement toggled OFF");
  }
  g_wasToggleDown = down;
}

void UpdateZoneLimitTracking(int32_t postedMph, uint32_t nowMs) {
  if (!g_hasLastZoneLimit) {
    g_hasLastZoneLimit = true;
    g_lastZoneLimitMph = postedMph;
  } else if (postedMph != g_lastZoneLimitMph) {
    g_lastZoneLimitMph = postedMph;
    if (g_limitBannerMs > 0) {
      g_limitBannerMph = postedMph;
      g_limitBannerUntilMs = nowMs + g_limitBannerMs;
    }
  }
}

void UpdateTrafficLaw(uint32_t nowMs) {
  if (!IsPostStoryTrafficLawActive()) {
    ResetContinuousTrafficState();
    g_cameraStrikeTimes.clear();
    g_hasLastZoneLimit = false;
    g_limitBannerUntilMs = 0;
    g_lastObservedTagTotal = *ScriptGlobalPtr(SLOT_TAG_TOTAL);
    return;
  }

  auto findPlayerPed = reinterpret_cast<FindPlayerPedFn>(ADDR_FIND_PLAYER_PED);
  auto findPlayerVeh =
      reinterpret_cast<FindPlayerVehicleFn>(ADDR_FIND_PLAYER_VEHICLE);
  void *playerPed = findPlayerPed();
  void *playerVeh = findPlayerVeh();

  const int32_t curTagTotal = *ScriptGlobalPtr(SLOT_TAG_TOTAL);
  if (g_lastObservedTagTotal < 0 || curTagTotal < g_lastObservedTagTotal) {
    g_lastObservedTagTotal = curTagTotal;
  } else if (curTagTotal > g_lastObservedTagTotal) {
    g_lastObservedTagTotal = curTagTotal;
    if (playerPed) {
      const Vec3 tagPos{
          *reinterpret_cast<const float *>(ScriptGlobalPtr(SLOT_TAG_HIT_X)),
          *reinterpret_cast<const float *>(ScriptGlobalPtr(SLOT_TAG_HIT_Y)),
          *reinterpret_cast<const float *>(ScriptGlobalPtr(SLOT_TAG_HIT_Z))};
      if (IsCopNearby(tagPos, COP_WITNESS_RADIUS, COP_WITNESS_Z_TOL)) {
        QueueTrafficLawBanner(TLAW_EVT_GRAFFITI_COP, 1000, 0);
        GiveWantedStarAtLeast1(playerPed);
        WriteLog("Wanted star + $1000 fine: cop witnessed wall graffiti tag");
      }
    }
  }

  if (!playerPed || !playerVeh ||
      FieldAt<void *>(playerVeh, OFF_VEH_DRIVER) != playerPed ||
      FieldAt<uint32_t>(playerVeh, OFF_VEH_CLASS) != VEHICLE_AUTOMOBILE ||
      FieldAt<uint8_t>(playerVeh, OFF_VEH_SIREN_OR_ALARM) != 0) {
    ResetContinuousTrafficState();
    g_hasLastZoneLimit = false;
    return;
  }

  const Vec3 vehPos = GetEntityPos(playerVeh);
  const RoadQuery rq = QueryRoadAt(vehPos);
  if (!rq.onRoad) {
    // Off-road (grass, trails, runways, sidewalks/alleys): no speeding or
    // red-light traffic citations outside actual roadways.
    ResetContinuousTrafficState();
    return;
  }

  float limitMph = SPEED_LIMIT_STREET_MPH;
  int32_t postedMph = 40;
  ResolveSpeedLimit(vehPos, rq, &limitMph, &postedMph);
  UpdateZoneLimitTracking(postedMph, nowMs);

  // Don't stack speeding/red-light tickets mid-police-chase
  if (GetPlayerWantedLevel(playerPed) > 0) {
    ResetContinuousTrafficState();
    return;
  }

  const float *vel = &FieldAt<float>(playerVeh, OFF_PHYSICAL_MOVE_SPEED);
  const float speed2D = std::sqrt(vel[0] * vel[0] + vel[1] * vel[1]);
  const float mph = speed2D * SPEED_TO_MPH;

  // 1. Speeding check (cops witness anywhere; speed cameras only near active
  // stoplights)
  if (mph > limitMph) {
    if (g_speedingStartMs == 0) {
      g_speedingStartMs = nowMs;
    } else if (nowMs - g_speedingStartMs >= SPEEDING_SUSTAIN_MS &&
               nowMs - g_lastSpeedPenaltyMs >= SPEED_PENALTY_COOLDOWN_MS) {
      const bool copNear = IsCopNearby(vehPos, 65.0f, COP_WITNESS_Z_TOL);
      const bool cameraNear =
          !copNear && IsActiveTrafficLightNearby(vehPos, 50.0f, 8.0f);
      if (copNear || cameraNear) {
        g_lastSpeedPenaltyMs = nowMs;
        g_speedingStartMs = 0;
        const int32_t mphRounded =
            std::max<int32_t>(1, static_cast<int32_t>(mph + 0.5f));
        if (copNear || RegisterCameraStrike(nowMs)) {
          QueueTrafficLawBanner(TLAW_EVT_SPEED_COP, 150, mphRounded);
          GiveWantedStarAtLeast1(playerPed);
        } else {
          QueueTrafficLawBanner(TLAW_EVT_SPEED_CAM, 100, mphRounded);
        }
      }
    }
  } else if (mph < limitMph - 4.0f) {
    g_speedingStartMs = 0;
  }

  // 2. Red-light intersection check
  if (g_trackedSignal.obj && (nowMs - g_trackedSignal.lastSeenMs) > 2500) {
    g_trackedSignal = {};
  }

  if (speed2D < 0.045f) {
    // Allow staying stopped at a light to preserve its enteredOnRed state
    if (g_trackedSignal.obj) {
      g_trackedSignal.lastSeenMs = nowMs;
    }
    return;
  }

  const Vec3 rawFwd = GetEntityFwd(playerVeh);
  const float fwdLen = std::sqrt(rawFwd.x * rawFwd.x + rawFwd.y * rawFwd.y);
  if (fwdLen < 0.001f) {
    return;
  }
  const float vfx = rawFwd.x / fwdLen;
  const float vfy = rawFwd.y / fwdLen;

  // Must be driving forwards (not reversing)
  if ((vel[0] * vfx + vel[1] * vfy) <= 0.03f) {
    return;
  }

  const uintptr_t pool =
      *reinterpret_cast<const uintptr_t *>(ADDR_OBJECT_POOL_PTR);
  if (!pool) {
    return;
  }
  const uintptr_t objectsBase = FieldAt<uintptr_t>(
      reinterpret_cast<const void *>(pool), OFF_POOL_OBJECTS);
  const uint8_t *byteMap = FieldAt<const uint8_t *>(
      reinterpret_cast<const void *>(pool), OFF_POOL_BYTEMAP);
  const int32_t poolSize =
      FieldAt<int32_t>(reinterpret_cast<const void *>(pool), OFF_POOL_SIZE);
  if (!objectsBase || !byteMap || poolSize <= 0) {
    return;
  }

  auto findLightType =
      reinterpret_cast<FindTrafficLightTypeFn>(ADDR_FIND_TRAFFIC_LIGHT_TYPE);
  auto lightCars1 = reinterpret_cast<LightStateFn>(ADDR_LIGHT_FOR_CARS1);
  auto lightCars2 = reinterpret_cast<LightStateFn>(ADDR_LIGHT_FOR_CARS2);

  void *bestLight = nullptr;
  float bestAbsS = 1e9f;
  float bestS = 0.0f;

  for (int32_t i = 0; i < poolSize; ++i) {
    if ((byteMap[i] & 0x80) != 0) {
      continue;
    }
    void *obj = reinterpret_cast<void *>(objectsBase + i * OBJECT_POOL_STRIDE);
    if (!IsEntityType(obj, ENTITY_TYPE_OBJECT) || !IsEntityStatic(obj)) {
      continue;
    }
    if (FieldAt<int16_t>(obj, OFF_ENTITY_MODEL_INDEX) != MI_TRAFFICLIGHT1) {
      continue;
    }

    const Vec3 lPos = GetEntityPos(obj);
    if (std::fabs(vehPos.z - lPos.z) > 6.0f) {
      continue;
    }
    const float dx = vehPos.x - lPos.x;
    const float dy = vehPos.y - lPos.y;
    if (dx * dx + dy * dy > 32.0f * 32.0f) {
      continue;
    }

    const Vec3 lFwd = GetEntityFwd(obj);
    const Vec3 lRight = GetEntityRight(obj);
    const float parallelDot = std::fabs(vfx * lFwd.x + vfy * lFwd.y);
    if (parallelDot < 0.75f) {
      continue;
    }
    const float lateralDist = std::fabs(dx * lRight.x + dy * lRight.y);
    if (lateralDist > 18.0f) {
      continue;
    }

    const float s = dx * vfx + dy * vfy;
    if (s < -18.0f || s > 16.0f) {
      continue;
    }

    const float absS = std::fabs(s);
    if (obj == g_trackedSignal.obj) {
      bestLight = obj;
      bestS = s;
      break;
    }
    if (absS < bestAbsS) {
      bestAbsS = absS;
      bestLight = obj;
      bestS = s;
    }
  }

  if (!bestLight) {
    return;
  }

  const int32_t lightType = findLightType(bestLight);
  const uint8_t lightState = (lightType == 1) ? lightCars1() : lightCars2();

  if (bestS >= -18.0f && bestS <= -1.5f) {
    if (g_trackedSignal.obj != bestLight) {
      g_trackedSignal.obj = bestLight;
      g_trackedSignal.enteredOnRed = (lightState == LIGHT_RED);
    } else if (lightState != LIGHT_RED) {
      // Green or yellow during approach means legal entry
      g_trackedSignal.enteredOnRed = false;
    }
    g_trackedSignal.lastSeenMs = nowMs;
  } else if (bestS >= 3.0f) {
    if (g_trackedSignal.obj == bestLight && g_trackedSignal.enteredOnRed &&
        lightState == LIGHT_RED && speed2D >= 0.055f &&
        nowMs - g_lastRedLightPenaltyMs >= REDLIGHT_PENALTY_COOLDOWN_MS) {
      g_lastRedLightPenaltyMs = nowMs;
      const bool copNear = IsCopNearby(vehPos, 65.0f, COP_WITNESS_Z_TOL);
      if (copNear || RegisterCameraStrike(nowMs)) {
        QueueTrafficLawBanner(TLAW_EVT_REDLIGHT_COP, 150, 0);
        GiveWantedStarAtLeast1(playerPed);
      } else {
        QueueTrafficLawBanner(TLAW_EVT_REDLIGHT_CAM, 100, 0);
      }
    }
    if (g_trackedSignal.obj == bestLight) {
      g_trackedSignal = {};
    }
  }
}

static void LockStaticPlug(void *ent) {
  if (!ent || !IsEntityType(ent, ENTITY_TYPE_OBJECT)) {
    return;
  }
  if (FieldAt<int16_t>(ent, OFF_ENTITY_MODEL_INDEX) != MI_NSHORE_PLUG) {
    return;
  }
  FieldAt<uint8_t>(ent, OFF_ENTITY_FLAGS_51) |= (ENTITY_FLAG_IS_STATIC | 0x10);
  FieldAt<uint8_t>(ent, 0x52) |= 0x02;
  FieldAt<uint8_t>(ent, 0x122) |= 0x04;
  FieldAt<float>(ent, 0xC0) = 99999.0f;
  FieldAt<float>(ent, 0xC4) = 99999.0f;
  for (size_t off : {size_t{0x78}, size_t{0x7C}, size_t{0x80}, size_t{0x84},
                     size_t{0x88}, size_t{0x8C}}) {
    FieldAt<float>(ent, off) = 0.0f;
  }
}

bool __fastcall Hook_ApplyCollision(void *self, uintptr_t, void *entityB,
                                    void *colPoint, float *impulseA,
                                    float *impulseB) {
  if (!self || !entityB) {
    return g_origApplyCollision(self, entityB, colPoint, impulseA, impulseB);
  }
  LockStaticPlug(self);
  LockStaticPlug(entityB);

  void *prop = nullptr;
  void *hitter = nullptr;
  int16_t propModel = 0;
  bool wasStatic = false;
  bool wasDamaged = false;

  void *otherVehInCrash = nullptr;
  Vec3 preRelVel{};
  float prePlayerSpeed = 0.0f;

  auto findPlayerVeh =
      reinterpret_cast<FindPlayerVehicleFn>(ADDR_FIND_PLAYER_VEHICLE);
  auto findPlayerPed = reinterpret_cast<FindPlayerPedFn>(ADDR_FIND_PLAYER_PED);
  void *playerVeh = findPlayerVeh();
  void *playerPed = findPlayerPed();
  const uint32_t nowMs = TimeMs();

  if (IsIntactCityProperty(entityB, &propModel, &wasStatic, &wasDamaged)) {
    prop = entityB;
    hitter = self;
  } else if (IsIntactCityProperty(self, &propModel, &wasStatic, &wasDamaged)) {
    prop = self;
    hitter = entityB;
  } else if (IsEntityType(self, ENTITY_TYPE_VEHICLE) &&
             IsEntityType(entityB, ENTITY_TYPE_VEHICLE) && playerVeh) {
    if (self == playerVeh) {
      RecordBumpedVehicle(entityB, nowMs);
      otherVehInCrash = entityB;
    } else if (entityB == playerVeh) {
      RecordBumpedVehicle(self, nowMs);
      otherVehInCrash = self;
    }

    if (otherVehInCrash && playerPed &&
        FieldAt<void *>(playerVeh, OFF_VEH_DRIVER) == playerPed &&
        FieldAt<uint8_t>(playerVeh, OFF_VEH_SIREN_OR_ALARM) == 0 &&
        FieldAt<uint32_t>(playerVeh, OFF_VEH_CLASS) == VEHICLE_AUTOMOBILE &&
        GetEntityStatus(otherVehInCrash) != STATUS_WRECKED &&
        FieldAt<void *>(otherVehInCrash, OFF_VEH_DRIVER) != nullptr &&
        FieldAt<void *>(otherVehInCrash, OFF_VEH_DRIVER) != playerPed) {
      const float *pVel = &FieldAt<float>(playerVeh, OFF_PHYSICAL_MOVE_SPEED);
      const float *oVel =
          &FieldAt<float>(otherVehInCrash, OFF_PHYSICAL_MOVE_SPEED);
      prePlayerSpeed = std::sqrt(pVel[0] * pVel[0] + pVel[1] * pVel[1]);
      preRelVel = {pVel[0] - oVel[0], pVel[1] - oVel[1], 0.0f};
      if (g_debug && (nowMs - g_lastCrashDebugLogMs >= 250)) {
        g_lastCrashDebugLogMs = nowMs;
        const Vec3 oPos = GetEntityPos(otherVehInCrash);
        const float oSpeed =
            std::sqrt(oVel[0] * oVel[0] + oVel[1] * oVel[1]);
        const uint8_t oCruise = FieldAt<uint8_t>(
            otherVehInCrash, OFF_VEH_AUTOPILOT_CRUISE_SPEED);
        const float oMax = FieldAt<float>(
            otherVehInCrash, OFF_VEH_AUTOPILOT_MAX_TRAFFIC_SPEED);
        const uint8_t oStyle = FieldAt<uint8_t>(
            otherVehInCrash, OFF_VEH_AUTOPILOT_DRIVING_STYLE);
        char dbg[224] = {};
        std::snprintf(
            dbg, sizeof(dbg),
            "AI_CRASH oPos=(%.1f,%.1f,%.1f) pSpd=%.3f oSpd=%.3f "
            "cruise=%u maxSpd=%.1f style=%u",
            oPos.x, oPos.y, oPos.z, prePlayerSpeed, oSpeed,
            static_cast<unsigned>(oCruise), oMax,
            static_cast<unsigned>(oStyle));
        WriteLog(dbg);
      }
    } else {
      otherVehInCrash = nullptr;
    }
  }

  const bool result =
      g_origApplyCollision(self, entityB, colPoint, impulseA, impulseB);
  LockStaticPlug(self);
  LockStaticPlug(entityB);

  // Check city property uproot / damage (streetlights, hydrants, meters, signs,
  // mailboxes, fences, guardrails — active everywhere including curbs/lawns)
  if (prop) {
    const bool newlyBroken = (wasStatic && !IsEntityStatic(prop)) ||
                             (!wasDamaged && IsObjectDamaged(prop));

    if (newlyBroken && playerPed) {
      const bool byPlayer = (playerVeh && hitter == playerVeh) ||
                            (hitter == playerPed) ||
                            (IsEntityType(hitter, ENTITY_TYPE_VEHICLE) &&
                             WasRecentlyBumpedByPlayer(hitter, nowMs));

      if (byPlayer && !IsObjectAlreadyCounted(prop)) {
        g_countedObjects.push_back({prop, propModel});

        const Vec3 propPos = GetEntityPos(prop);
        const bool copWitnessed =
            IsPostStoryTrafficLawActive() &&
            IsCopNearby(propPos, COP_WITNESS_RADIUS, COP_WITNESS_Z_TOL);

        if (copWitnessed) {
          if (nowMs - g_lastPropertyPenaltyMs >= PROPERTY_PENALTY_COOLDOWN_MS) {
            g_lastPropertyPenaltyMs = nowMs;
            int32_t evt = TLAW_EVT_CITY_PROP;
            int32_t fine = 125;
            if (IsMailboxModel(propModel)) {
              evt = TLAW_EVT_MAILBOX;
              fine = 500;
            } else if (propModel == MI_NOPARKINGSIGN1) {
              evt = TLAW_EVT_NOPARKING;
              fine = 500;
            } else if (propModel == MI_FIRE_HYDRANT) {
              evt = TLAW_EVT_HYDRANT;
              fine = 250;
            } else if (IsTargetPoleModel(propModel)) {
              evt = TLAW_EVT_POLE;
              fine = 150;
            }
            QueueTrafficLawBanner(evt, fine, 0);
            GiveWantedStarAtLeast1(playerPed);
          }
        } else if ((IsTargetPoleModel(propModel) ||
                    propModel == MI_FIRE_HYDRANT ||
                    propModel == MI_PARKBENCH1 || propModel == MI_BIN1 ||
                    propModel == MI_WASTEBIN ||
                    IsHighPenaltyPropModel(propModel) ||
                    IsFenceModel(propModel) || IsGuardrailModel(propModel)) &&
                   *ScriptGlobalPtr(SLOT_POLE_ENABLED) != POLE_MODE_DISABLED) {
          *ScriptGlobalPtr(SLOT_POLE_TOTAL) += 1;
          *ScriptGlobalPtr(SLOT_POLE_LAST_MODEL) =
              static_cast<int32_t>(propModel);
        }
      }
    }
  }

  // Check post-endgame at-fault high-speed vehicle collision (on-road only)
  if (otherVehInCrash && IsPostStoryTrafficLawActive() &&
      GetPlayerWantedLevel(playerPed) == 0 &&
      nowMs - g_lastCrashPenaltyMs >= CRASH_PENALTY_COOLDOWN_MS) {
    const float relSpeed =
        std::sqrt(preRelVel.x * preRelVel.x + preRelVel.y * preRelVel.y);
    if (prePlayerSpeed >= 0.14f && relSpeed >= 0.24f) {
      const Vec3 pPos = GetEntityPos(playerVeh);
      if (QueryRoadAt(pPos).onRoad) {
        const Vec3 oPos = GetEntityPos(otherVehInCrash);
        const Vec3 pFwd = GetEntityFwd(playerVeh);
        const float forwardHit =
            (oPos.x - pPos.x) * pFwd.x + (oPos.y - pPos.y) * pFwd.y;
        if (forwardHit > 0.0f) {
          const bool copNear = IsCopNearby(pPos, 60.0f, COP_WITNESS_Z_TOL);
          if (copNear || relSpeed >= 0.34f) {
            g_lastCrashPenaltyMs = nowMs;
            if (copNear || RegisterCameraStrike(nowMs)) {
              QueueTrafficLawBanner(TLAW_EVT_HIT_AND_RUN, 200, 0);
              GiveWantedStarAtLeast1(playerPed);
            } else {
              QueueTrafficLawBanner(TLAW_EVT_HIT_AND_RUN, 150, 0);
            }
          }
        }
      }
    }
  }

  return result;
}

using PedCalcNewVelFn = void(__thiscall *)(void *self);
PedCalcNewVelFn g_origPedCalcNewVel = nullptr;

// Clamp CTimer::ms_fTimeStep minimum from 0.01f (5000 FPS) to 0.50f (100 FPS)
// so sub-millisecond frame dips cannot blow up CPed animMoveDelta / ms_fTimeStep.
void PatchMinTimeStep() {
  constexpr float MIN_TIME_STEP = 0.50f;
  constexpr uintptr_t ADDR_MIN_STEP_CONST = 0x5F76B8;
  constexpr uintptr_t ADDR_MIN_STEP_IMM = 0x4AD26C;
  DWORD oldProt = 0;
  if (VirtualProtect(reinterpret_cast<void *>(ADDR_MIN_STEP_CONST),
                     sizeof(float), PAGE_EXECUTE_READWRITE, &oldProt)) {
    *reinterpret_cast<float *>(ADDR_MIN_STEP_CONST) = MIN_TIME_STEP;
    VirtualProtect(reinterpret_cast<void *>(ADDR_MIN_STEP_CONST),
                   sizeof(float), oldProt, &oldProt);
  }
  if (VirtualProtect(reinterpret_cast<void *>(ADDR_MIN_STEP_IMM),
                     sizeof(float), PAGE_EXECUTE_READWRITE, &oldProt)) {
    *reinterpret_cast<float *>(ADDR_MIN_STEP_IMM) = MIN_TIME_STEP;
    VirtualProtect(reinterpret_cast<void *>(ADDR_MIN_STEP_IMM),
                   sizeof(float), oldProt, &oldProt);
  }
}

void __fastcall Hook_PedCalculateNewVelocity(void *self, uintptr_t) {
  if (self && FieldAt<void *>(self, 0x2EC) == nullptr) {
    float &desX = FieldAt<float>(self, 0x2D4);
    float &desY = FieldAt<float>(self, 0x2D8);
    const float desSq = desX * desX + desY * desY;
    constexpr float MAX_PED_DESIRED_SPEED = 1.0f;
    if (desSq > MAX_PED_DESIRED_SPEED * MAX_PED_DESIRED_SPEED) {
      const float scale = MAX_PED_DESIRED_SPEED / std::sqrt(desSq);
      desX *= scale;
      desY *= scale;
    }
  }
  g_origPedCalcNewVel(self);
}

constexpr int16_t MI_CHINATOWN_AWNING_ORIG = 735;
constexpr int16_t MI_CHINATOWN_STALL4_ORIG = 1401;
constexpr int16_t MI_CHINATOWN_STALL3_ORIG = 1407;
constexpr int16_t MI_CHINATOWN_STALL3_CHAR = 3250;
constexpr int16_t MI_CHINATOWN_STALL4_CHAR = 3251;
constexpr int16_t MI_CHINATOWN_STALL4_DEST = 3252;
constexpr int16_t MI_CHINATOWN_AWNING_CHAR = 3253;

int32_t g_chinatownArsonAppliedState = -1;

void SetChinatownArsonModelsDeletable() {
  using SetDeletableFn = void(__cdecl *)(int32_t);
  auto setDeletable =
      reinterpret_cast<SetDeletableFn>(ADDR_STREAMING_SET_DELETABLE);
  const uintptr_t streamingInfoBase =
      *reinterpret_cast<const uintptr_t *>(0x407EB9);
  for (int32_t id :
       {static_cast<int32_t>(MI_CHINATOWN_AWNING_CHAR),
        static_cast<int32_t>(MI_CHINATOWN_STALL3_CHAR),
        static_cast<int32_t>(MI_CHINATOWN_STALL4_CHAR),
        static_cast<int32_t>(MI_CHINATOWN_STALL4_DEST)}) {
    const uint8_t state = *reinterpret_cast<const uint8_t *>(
        streamingInfoBase + static_cast<size_t>(id) * STREAMING_INFO_STRIDE);
    if (state == 1) {
      setDeletable(id);
    }
  }
}

bool HasActiveChinatownStallObjects() {
  const uintptr_t pool =
      *reinterpret_cast<const uintptr_t *>(ADDR_OBJECT_POOL_PTR);
  if (!pool) {
    return false;
  }
  const uintptr_t objectsBase = FieldAt<uintptr_t>(
      reinterpret_cast<const void *>(pool), OFF_POOL_OBJECTS);
  const uint8_t *byteMap = FieldAt<const uint8_t *>(
      reinterpret_cast<const void *>(pool), OFF_POOL_BYTEMAP);
  const int32_t poolSize =
      FieldAt<int32_t>(reinterpret_cast<const void *>(pool), OFF_POOL_SIZE);
  if (!objectsBase || !byteMap || poolSize <= 0) {
    return false;
  }
  for (int32_t i = 0; i < poolSize; ++i) {
    if ((byteMap[i] & 0x80) != 0) {
      continue;
    }
    void *ent = reinterpret_cast<void *>(objectsBase +
                                         static_cast<size_t>(i) *
                                             OBJECT_POOL_STRIDE);
    const Vec3 pos = GetEntityPos(ent);
    if (pos.x < 968.0f || pos.x > 988.0f || pos.y < -690.0f ||
        pos.y > -672.0f) {
      continue;
    }
    const int16_t mi = FieldAt<int16_t>(ent, OFF_ENTITY_MODEL_INDEX);
    if (mi == MI_CHINATOWN_STALL3_ORIG || mi == MI_CHINATOWN_STALL4_ORIG ||
        mi == MI_CHINATOWN_STALL3_CHAR || mi == MI_CHINATOWN_STALL4_CHAR ||
        mi == MI_CHINATOWN_STALL4_DEST) {
      return true;
    }
  }
  return false;
}

bool ApplyChinatownArsonSwap(int32_t targetState, bool checkActiveObjects) {
  bool anySkipped = false;
  const bool stallObjectsActive =
      checkActiveObjects && HasActiveChinatownStallObjects();

  auto swapPool = [&](uintptr_t poolPtrAddr, size_t stride, bool isBuilding) {
    const uintptr_t pool = *reinterpret_cast<const uintptr_t *>(poolPtrAddr);
    if (!pool) {
      return;
    }
    const uintptr_t objectsBase = FieldAt<uintptr_t>(
        reinterpret_cast<const void *>(pool), OFF_POOL_OBJECTS);
    const uint8_t *byteMap = FieldAt<const uint8_t *>(
        reinterpret_cast<const void *>(pool), OFF_POOL_BYTEMAP);
    const int32_t poolSize = FieldAt<int32_t>(
        reinterpret_cast<const void *>(pool), OFF_POOL_SIZE);
    if (!objectsBase || !byteMap || poolSize <= 0) {
      return;
    }
    for (int32_t i = 0; i < poolSize; ++i) {
      if ((byteMap[i] & 0x80) != 0) {
        continue;
      }
      void *ent = reinterpret_cast<void *>(objectsBase +
                                           static_cast<size_t>(i) * stride);
      const Vec3 pos = GetEntityPos(ent);
      if (pos.x < 968.0f || pos.x > 988.0f || pos.y < -690.0f ||
          pos.y > -672.0f) {
        continue;
      }
      int16_t &mi = FieldAt<int16_t>(ent, OFF_ENTITY_MODEL_INDEX);
      const bool needsSwap =
          (targetState == 1)
              ? ((isBuilding && mi == MI_CHINATOWN_AWNING_ORIG) ||
                 (!isBuilding && (mi == MI_CHINATOWN_STALL3_ORIG ||
                                  mi == MI_CHINATOWN_STALL4_ORIG)))
              : ((isBuilding && mi == MI_CHINATOWN_AWNING_CHAR) ||
                 (!isBuilding && (mi == MI_CHINATOWN_STALL3_CHAR ||
                                  mi == MI_CHINATOWN_STALL4_CHAR ||
                                  mi == MI_CHINATOWN_STALL4_DEST)));
      if (!needsSwap) {
        continue;
      }
      if (FieldAt<uintptr_t>(ent, OFF_ENTITY_RW_OBJECT) != 0 ||
          (!isBuilding && stallObjectsActive)) {
        // Defer swap while entity or its spawned CObject is streamed in view.
        anySkipped = true;
        continue;
      }
      if (targetState == 1) {
        if (isBuilding && mi == MI_CHINATOWN_AWNING_ORIG) {
          mi = MI_CHINATOWN_AWNING_CHAR;
        } else if (!isBuilding && mi == MI_CHINATOWN_STALL3_ORIG) {
          mi = MI_CHINATOWN_STALL3_CHAR;
        } else if (!isBuilding && mi == MI_CHINATOWN_STALL4_ORIG) {
          mi = MI_CHINATOWN_STALL3_CHAR;
        }
      } else {
        if (isBuilding && mi == MI_CHINATOWN_AWNING_CHAR) {
          mi = MI_CHINATOWN_AWNING_ORIG;
        } else if (!isBuilding && mi == MI_CHINATOWN_STALL3_CHAR) {
          mi = MI_CHINATOWN_STALL3_ORIG;
        } else if (!isBuilding && (mi == MI_CHINATOWN_STALL4_CHAR ||
                                   mi == MI_CHINATOWN_STALL4_DEST)) {
          mi = MI_CHINATOWN_STALL4_ORIG;
        }
      }
    }
  };

  swapPool(ADDR_BUILDING_POOL_PTR, BUILDING_POOL_STRIDE, true);
  swapPool(ADDR_TREADABLE_POOL_PTR, TREADABLE_POOL_STRIDE, true);
  swapPool(ADDR_DUMMY_POOL_PTR, DUMMY_POOL_STRIDE, false);
  return !anySkipped;
}

void UpdateChinatownArsonSwap(uint32_t nowMs) {
  static uint32_t s_lastTimeMs = 0;
  if (nowMs < s_lastTimeMs) {
    g_chinatownArsonAppliedState = -1;
  }
  s_lastTimeMs = nowMs;

  if (*reinterpret_cast<const uint8_t *>(ADDR_REPLAY_MODE) ==
          REPLAY_MODE_PLAYBACK ||
      *reinterpret_cast<const uint8_t *>(ADDR_USER_PAUSE) != 0 ||
      *reinterpret_cast<const uint8_t *>(ADDR_CODE_PAUSE) != 0 ||
      *reinterpret_cast<const uint8_t *>(ADDR_PLAYER_WB_STATE) !=
          WBSTATE_PLAYING) {
    return;
  }
  auto findPlayerPed = reinterpret_cast<FindPlayerPedFn>(ADDR_FIND_PLAYER_PED);
  if (!findPlayerPed()) {
    return;
  }

  const int32_t ashesDone = (*ScriptGlobalPtr(SLOT_ASHES_DONE) != 0) ? 1 : 0;
  if (g_chinatownArsonAppliedState == ashesDone) {
    return;
  }

  static int32_t s_loggedTarget = -1;
  if (s_loggedTarget != ashesDone) {
    char msg[96];
    std::snprintf(msg, sizeof(msg), "ChinatownArsonSwap: target=%d", ashesDone);
    WriteLog(msg);
    s_loggedTarget = ashesDone;
  }

  const bool applied = ApplyChinatownArsonSwap(ashesDone, true);
  {
    static int32_t s_lastAppliedRes = -1;
    const int32_t res = applied ? 1 : 0;
    if (s_lastAppliedRes != res) {
      char msg[96];
      std::snprintf(msg, sizeof(msg), "ChinatownArsonSwap: Apply returned=%d",
                    res);
      WriteLog(msg);
      s_lastAppliedRes = res;
    }
  }
  if (applied) {
    g_chinatownArsonAppliedState = ashesDone;
    if (ashesDone == 0) {
      SetChinatownArsonModelsDeletable();
    }
    char msg[96];
    std::snprintf(msg, sizeof(msg), "ChinatownArsonSwap: applied=%d",
                  ashesDone);
    WriteLog(msg);
  }
}

void __cdecl Hook_ScriptsInit() {
  WriteLog("Hook_ScriptsInit: enter");
  // Restore Chinatown entities and release streaming flags on New Game / Load
  // Game before CGenericGameStorage::RestoreGame loads saved objects.
  ApplyChinatownArsonSwap(0, false);
  SetChinatownArsonModelsDeletable();
  g_chinatownArsonAppliedState = -1;
  g_origScriptsInit();
  WriteLog("Hook_ScriptsInit: exit");
}

void __cdecl Hook_BridgeUpdate() {
  const auto *scriptSpace =
      reinterpret_cast<const int32_t *>(ADDR_SCRIPT_SPACE);
  if (scriptSpace[SLOT_INTRO_PASSED] == 0 &&
      scriptSpace[SLOT_ON_CAR_MISSION] != 0 &&
      scriptSpace[SLOT_ON_MISSION] != 0) {
    auto &commPassed = *reinterpret_cast<uint32_t *>(ADDR_COMMERCIAL_PASSED);
    const uint32_t savedComm = commPassed;
    commPassed = 1;
    // Pin CBridge::TimeOfBridgeBecomingUp into the DOWN window (10s..40s -> 15s)
    // so the Shoreside Lift Bridge stays down during INIT.txt.
    *reinterpret_cast<uint32_t *>(ADDR_BRIDGE_UP_TIME) = TimeMs() - 15000u;
    reinterpret_cast<void(__cdecl *)()>(ADDR_BRIDGE_UPDATE)();
    commPassed = savedComm;
    return;
  }
  reinterpret_cast<void(__cdecl *)()>(ADDR_BRIDGE_UPDATE)();
}

bool PatchBridgeUpdateCall() {
  auto *const site = reinterpret_cast<uint8_t *>(ADDR_BRIDGE_UPDATE_CALL);
  if (site[0] != 0xE8) {
    return false;
  }
  const int32_t curRel = *reinterpret_cast<const int32_t *>(site + 1);
  if (ADDR_BRIDGE_UPDATE_CALL + 5 + static_cast<uintptr_t>(curRel) !=
      ADDR_BRIDGE_UPDATE) {
    return false;
  }
  DWORD oldProtect = 0;
  if (!VirtualProtect(site, 5, PAGE_EXECUTE_READWRITE, &oldProtect)) {
    return false;
  }
  const int32_t newRel = static_cast<int32_t>(
      reinterpret_cast<uintptr_t>(&Hook_BridgeUpdate) -
      (ADDR_BRIDGE_UPDATE_CALL + 5));
  *reinterpret_cast<int32_t *>(site + 1) = newRel;
  VirtualProtect(site, 5, oldProtect, &oldProtect);
  FlushInstructionCache(GetCurrentProcess(), site, 5);
  return true;
}

void __cdecl Hook_ScriptsProcess() {
  g_origScriptsProcess();
  const uint32_t nowMs = TimeMs();
  PruneTrackedState(nowMs);
  UpdateToggleHotkey(nowMs);
  UpdateTrafficLaw(nowMs);
  UpdateChinatownArsonSwap(nowMs);
}

void InstallDeferredHooks() {
  if (g_deferredInstalled) {
    return;
  }
  g_deferredInstalled = true;
  PatchMinTimeStep();
  ResetBuildingRemap(0);

  const bool okBldNew =
      InstallDetour(ADDR_BUILDING_NEW, &Hook_BuildingNew, &g_origBuildingNew);
  const bool okLoadInst =
      InstallDetour(ADDR_LOAD_OBJECT_INSTANCE, &Hook_LoadObjectInstance,
                    &g_origLoadObjectInstance);
  const bool okLoadCull =
      InstallDetour(ADDR_LOAD_CULL_ZONE_DATA, &Hook_LoadCullZoneData,
                    &g_origLoadCullZoneData);
  const bool okClearCull =
      InstallDetour(ADDR_CLEAR_BLD_CULL_FLAG, &Hook_ClearBuildingCullFlag,
                    &g_origClearBldCullFlag);
  const bool okSetCull = InstallDetour(
      ADDR_SET_BLD_CULL_FLAG, &Hook_SetBuildingCullFlag, &g_origSetBldCullFlag);
  const bool okHudDraw =
      InstallDetour(ADDR_HUD_DRAW, &Hook_HudDraw, &g_origHudDraw);
  const bool okCol = InstallDetour(ADDR_PHYSICAL_APPLY_COLLISION,
                                   &Hook_ApplyCollision, &g_origApplyCollision);
  const bool okScrInit = InstallDetour(ADDR_SCRIPTS_INIT, &Hook_ScriptsInit,
                                       &g_origScriptsInit);
  const bool okScr = InstallDetour(ADDR_SCRIPTS_PROCESS, &Hook_ScriptsProcess,
                                   &g_origScriptsProcess);
  const bool okCar = InstallDetour(ADDR_AUTOMOBILE_PROCESS_CONTROL,
                                   &Hook_AutomobileProcessControl,
                                   &g_origAutomobileProcessControl);
  const bool okTrans = InstallDetour(ADDR_TRANSMISSION_CALC_DRIVE_ACCEL,
                                     &Hook_TransmissionCalcDriveAccel,
                                     &g_origTransmissionCalcDriveAccel);
  const bool okPedVel =
      InstallDetour(0x4C7A00, &Hook_PedCalculateNewVelocity,
                    &g_origPedCalcNewVel);
  const bool okWanted =
      InstallDetour(ADDR_WANTED_UPDATE_LEVEL, &Hook_WantedUpdateLevel,
                    &g_origWantedUpdateLevel);
  const bool okBridge = PatchBridgeUpdateCall();

  WriteLog(okBridge ? "CBridge::Update call hook (0x48C9CD) OK"
                    : "CBridge::Update call hook (0x48C9CD) FAILED");

  WriteLog(okWanted ? "WantedUpdateLevel hook (0x4AD900) OK"
                    : "WantedUpdateLevel hook (0x4AD900) FAILED");

  WriteLog(okPedVel ? "PedCalculateNewVelocity hook (0x4C7A00) OK"
                    : "PedCalculateNewVelocity hook (0x4C7A00) FAILED");

  WriteLog(okBldNew ? "BuildingNew hook (0x405820) OK"
                    : "BuildingNew hook (0x405820) FAILED");
  WriteLog(okLoadInst ? "LoadObjectInstance hook (0x4786B0) OK"
                      : "LoadObjectInstance hook (0x4786B0) FAILED");
  WriteLog(okLoadCull ? "LoadCullZoneData hook (0x524EC0) OK"
                      : "LoadCullZoneData hook (0x524EC0) FAILED");
  WriteLog(okClearCull ? "ClearBuildingCullFlag hook (0x525680) OK"
                       : "ClearBuildingCullFlag hook (0x525680) FAILED");
  WriteLog(okSetCull ? "SetBuildingCullFlag hook (0x5258A0) OK"
                     : "SetBuildingCullFlag hook (0x5258A0) FAILED");
  WriteLog(okHudDraw ? "HudDraw hook (0x5052A0) OK"
                     : "HudDraw hook (0x5052A0) FAILED");
  WriteLog(okScrInit ? "ScriptsInit hook (0x438790) OK"
                     : "ScriptsInit hook (0x438790) FAILED");
  WriteLog(okCol ? "ApplyCollision hook (0x4973A0) OK"
                 : "ApplyCollision hook (0x4973A0) FAILED");
  WriteLog(okScr ? "ScriptsProcess hook (0x439040) OK"
                 : "ScriptsProcess hook (0x439040) FAILED");
  WriteLog(okCar ? "AutomobileProcessControl hook (0x531470) OK"
                 : "AutomobileProcessControl hook (0x531470) FAILED");
  WriteLog(
      okTrans
          ? "Transmission::CalculateDriveAcceleration hook (0x5506B0) OK"
          : "Transmission::CalculateDriveAcceleration hook (0x5506B0) FAILED");
}

bool __fastcall Hook_Initialise(void *self, uintptr_t) {
  const bool ok = g_origInitialise(self);
  InstallDeferredHooks();
  return ok;
}

bool InstallBootHook() {
  ApplyPoolLimits();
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
    InitPaths(hModule);
    LoadConfig();
    InstallBootHook();
  } else if (reason == DLL_PROCESS_DETACH) {
    if (lpReserved == nullptr) {
      RemoveAllHooks();
    }
  }
  return TRUE;
}
