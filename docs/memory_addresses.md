# GTA III 1.0 Memory Addresses (Eventide III)

Confirmed GTA III 1.0 addresses/globals/offset anchors used by this project's plugins. **Do not guess addresses** — add entries only when confirmed (local `gta3.exe` + re3 mapping, or a working in-game hook).

## Notes
- Target exe: GTA III 1.0 (`gta3.exe`, 2,383,872 bytes in this workspace setup).
- `ADDR_*` names are the names used in plugin code; some are function entry points, some are globals/pointers/patch sites.
- Calling convention/signature is noted where known from usage/re3; verify before adding new hooks.
- When adding an address, include: symbol/name, address, kind (function/global/patch), and source note.

## Confirmed Addresses (from plugins)

| Name | Address | Used in |
|---|---:|---|
| `ADDR_ACTIVATE_SAVE_MENU` | `0x8F5E2B` | Radio.cpp |
| `ADDR_ANIM_BLEND` | `0x403710` | BusTransit.cpp |
| `ADDR_ANIM_PLAYER2ARMED_SPRINT` | `0x5EB264` | WeaponSprint.cpp |
| `ADDR_ANIM_PLAYERBBBAT_SPRINT` | `0x5EB278` | WeaponSprint.cpp |
| `ADDR_AUDIO_MANAGER` | `0x880FC0` | Radio.cpp |
| `ADDR_AUDIO_PLAY_ONE_SHOT` | `0x57A500` | Radio.cpp |
| `ADDR_AUDIO_SERVICE` | `0x57AA60` | FlyableHeli.cpp, Radio.cpp |
| `ADDR_AUTOMOBILE_CTOR` | `0x52C6B0` | BusTransit.cpp, Radio.cpp |
| `ADDR_AUTOMOBILE_DELETE` | `0x551150` | BusTransit.cpp |
| `ADDR_AUTOMOBILE_NEW` | `0x551120` | BusTransit.cpp |
| `ADDR_AUTOMOBILE_PROCESS_CONTROL` | `0x531470` | FleeOnShot.cpp, FlyableHeli.cpp, TrafficLaw.cpp |
| `ADDR_BUILDING_NEW` | `0x405820` | TrafficLaw.cpp |
| `ADDR_CALCULATE_BLIP_ALPHA` | `0x4A4F90` | ShortRangeBlips.cpp |
| `ADDR_CALL_SCRIPTS_PROCESS` | `0x48C5DE` | SeasonalWeather.cpp |
| `ADDR_CAMERA_FADE` | `0x46B3A0` | BusTransit.cpp |
| `ADDR_CENTITY_UPDATE_RWFRAME` | `0x474330` | FlyableHeli.cpp, GarageDoorFix.cpp |
| `ADDR_CIV_PED_CTOR` | `0x4BFF30` | BusTransit.cpp |
| `ADDR_CIV_PED_NEW` | `0x4C5220` | BusTransit.cpp |
| `ADDR_CLEAR_BLD_CULL_FLAG` | `0x525680` | TrafficLaw.cpp |
| `ADDR_CLEAR_SPACE_FOR_ENTITY` | `0x454060` | BusTransit.cpp |
| `ADDR_CMATRIX_UPDATE_RW` | `0x4B8EC0` | GarageDoorFix.cpp |
| `ADDR_CODE_PAUSE` | `0x95CDB1` | BusTransit.cpp, FlyableHeli.cpp, Radio.cpp, SeasonalWeather.cpp, ShortRangeBlips.cpp, TrafficLaw.cpp, WeaponSprint.cpp |
| `ADDR_COLLISION_IN_MEMORY` | `0x941514` | Radio.cpp |
| `ADDR_COLLISION_LAND_OK` | `0x4CC27B` | WeaponSprint.cpp |
| `ADDR_COLLISION_PROCESS_COL_MODELS` | `0x410BE0` | BusTransit.cpp |
| `ADDR_CULL_INDICES` | `0x847330` | TrafficLaw.cpp |
| `ADDR_CURRENT_STATION_PTR` | `0x650B9C` | Radio.cpp |
| `ADDR_DIG_DRIVER` | `0x8F1A24` | PauseMusic.cpp, Radio.cpp |
| `ADDR_DISPLAY_TIMER` | `0x650BA1` | Radio.cpp |
| `ADDR_DRAW_RADAR_SPRITE` | `0x4A5EF0` | ShortRangeBlips.cpp |
| `ADDR_DRAW3D_CAR_MOV_CX` | `0x4A4D26` | ShortRangeBlips.cpp |
| `ADDR_DRAW3D_CAR_RESUME` | `0x4A4D2D` | ShortRangeBlips.cpp |
| `ADDR_DRAW3D_CHAR_MOV_CX` | `0x4A4DF2` | ShortRangeBlips.cpp |
| `ADDR_DRAW3D_CHAR_RESUME` | `0x4A4DF9` | ShortRangeBlips.cpp |
| `ADDR_DRAW3D_NEXT_BLIP` | `0x4A4F07` | ShortRangeBlips.cpp |
| `ADDR_DRAW3D_OBJ_MOV_CX` | `0x4A4E77` | ShortRangeBlips.cpp |
| `ADDR_DRAW3D_OBJ_RESUME` | `0x4A4E7E` | ShortRangeBlips.cpp |
| `ADDR_DUMMY_POOL_LIMIT_IMM` | `0x4A1847` | TrafficLaw.cpp |
| `ADDR_DUMMY_POOL_PTR` | `0x8F2C18` | TrafficLaw.cpp |
| `ADDR_ENTITY_REGISTER_REF` | `0x4A7480` | BusTransit.cpp |
| `ADDR_ENTITY_UPDATE_RW_FRAME` | `0x474330` | BusTransit.cpp |
| `ADDR_FIND_GROUND_Z` | `0x4B3A80` | BusTransit.cpp |
| `ADDR_FIND_PLAYER_PED` | `0x4A1150` | BatMove.cpp, BusTransit.cpp, FleeOnShot.cpp, FlyableHeli.cpp, Radio.cpp, SeasonalWeather.cpp, ShortRangeBlips.cpp, TrafficLaw.cpp, WeaponSprint.cpp |
| `ADDR_FIND_PLAYER_VEHICLE` | `0x4A10C0` | BusTransit.cpp, FleeOnShot.cpp, Radio.cpp, ShortRangeBlips.cpp, TrafficLaw.cpp |
| `ADDR_FIND_TRAFFIC_LIGHT_TYPE` | `0x4564A0` | TrafficLaw.cpp |
| `ADDR_FN_AUDIO_SERVICE` | `0x57AA60` | PauseMusic.cpp |
| `ADDR_FN_DRAW_STD_MENUS` | `0x47AE00` | MenuLogo.cpp |
| `ADDR_FN_FADE_IN_ALPHA` | `0x48AC60` | MenuLogo.cpp |
| `ADDR_FN_REMOVE_TXD` | `0x527870` | MenuLogo.cpp |
| `ADDR_SKIP_RADIO_ICONS_START` | `0x47DA23` | MenuLogo.cpp |
| `ADDR_SKIP_RADIO_ICONS_END` | `0x47E60F` | MenuLogo.cpp |
| `ADDR_FN_SAMPLE_TERMINATE` | `0x566DC0` | PauseMusic.cpp |
| `ADDR_FN_SCRIPTS_PROCESS` | `0x439040` | SeasonalWeather.cpp |
| `ADDR_FONT_DETAILS` | `0x8F317C` | CyrillicText.cpp |
| `ADDR_FONT_DRAW_FONTS` | `0x501B50` | BusTransit.cpp, CyrillicText.cpp, Radio.cpp, TrafficLaw.cpp |
| `ADDR_FONT_GET_CHAR_SIZE` | `0x501840` | CyrillicText.cpp |
| `ADDR_FONT_GET_NUMBER_LINES` | `0x501260` | CyrillicText.cpp |
| `ADDR_FONT_GET_STRING_WIDTH` | `0x5018A0` | CyrillicText.cpp |
| `ADDR_FONT_GET_TEXT_RECT` | `0x5013B0` | CyrillicText.cpp |
| `ADDR_FONT_INIT_PER_FRAME` | `0x500BE0` | CyrillicText.cpp |
| `ADDR_FONT_INITIALISE` | `0x500A40` | CyrillicText.cpp |
| `ADDR_FONT_PARSE_TOKEN_W_COLOR` | `0x501A5A` | CyrillicText.cpp |
| `ADDR_FONT_PRINT_CHAR` | `0x500C30` | CyrillicText.cpp |
| `ADDR_FONT_PRINT_STRING` | `0x500F50` | BusTransit.cpp, CyrillicText.cpp, Radio.cpp, TrafficLaw.cpp |
| `ADDR_FONT_PRINT_STRING_RANGE` | `0x501730` | CyrillicText.cpp |
| `ADDR_FONT_SET_ALPHA_FADE` | `0x501DD0` | BusTransit.cpp |
| `ADDR_FONT_SET_BACKGROUND_OFF` | `0x501CF0` | BusTransit.cpp, Radio.cpp, TrafficLaw.cpp |
| `ADDR_FONT_SET_CENTRE_OFF` | `0x501CB0` | BusTransit.cpp, TrafficLaw.cpp |
| `ADDR_FONT_SET_CENTRE_ON` | `0x501C90` | BusTransit.cpp, Radio.cpp |
| `ADDR_FONT_SET_CENTRE_SIZE` | `0x501CD0` | BusTransit.cpp, Radio.cpp |
| `ADDR_FONT_SET_COLOR` | `0x501BD0` | BusTransit.cpp, Radio.cpp, TrafficLaw.cpp |
| `ADDR_FONT_SET_DROP_COLOR` | `0x501DE0` | BusTransit.cpp |
| `ADDR_FONT_SET_DROP_SHADOW_POS` | `0x501E70` | BusTransit.cpp, TrafficLaw.cpp |
| `ADDR_FONT_SET_FONT_STYLE` | `0x501DB0` | BusTransit.cpp, Radio.cpp, TrafficLaw.cpp |
| `ADDR_FONT_SET_JUSTIFY_OFF` | `0x501C80` | BusTransit.cpp, Radio.cpp, TrafficLaw.cpp |
| `ADDR_FONT_SET_PROP_ON` | `0x501DA0` | BusTransit.cpp, Radio.cpp, TrafficLaw.cpp |
| `ADDR_FONT_SET_RIGHT_JUSTIFY_OFF` | `0x501D70` | BusTransit.cpp, TrafficLaw.cpp |
| `ADDR_FONT_SET_RIGHT_JUSTIFY_ON` | `0x501D50` | TrafficLaw.cpp |
| `ADDR_FONT_SET_RIGHT_JUSTIFY_WRAP` | `0x501DC0` | TrafficLaw.cpp |
| `ADDR_FONT_SET_SCALE` | `0x501B80` | BusTransit.cpp, Radio.cpp, TrafficLaw.cpp |
| `ADDR_FONT_SET_WRAPX` | `0x501CC0` | BusTransit.cpp |
| `ADDR_FONT_SHUTDOWN` | `0x500BA0` | CyrillicText.cpp |
| `ADDR_GAME_CLOCK_HOURS` | `0x95CDA6` | Radio.cpp |
| `ADDR_GAME_CLOCK_MINUTES` | `0x95CDA7` | Radio.cpp |
| `ADDR_GAME_CLOCK_SECONDS` | `0x95CDA8` | Radio.cpp |
| `ADDR_GAME_RAND` | `0x5A41D0` | ParamedicCash.cpp |
| `ADDR_GAME_STATE` | `0x8F5838` | PauseMusic.cpp, PauseRadio.cpp, Radio.cpp |
| `ADDR_GARAGES_ARRAY` | `0x72BCD0` | GarageDoorFix.cpp |
| `ADDR_GARAGES_UPDATE` | `0x427F60` | GarageDoorFix.cpp |
| `ADDR_GET_ANIM_ASSOC` | `0x4055C0` | WeaponSprint.cpp |
| `ADDR_GET_DIST_COM_TO_BASE` | `0x4755C0` | BusTransit.cpp |
| `ADDR_HOOK_COORD_SPRITE_JMP` | `0x4A4614` | ShortRangeBlips.cpp |
| `ADDR_HUD_DRAW` | `0x5052A0` | BusTransit.cpp, TrafficLaw.cpp |
| `ADDR_IS_MP3_AVAILABLE_AUDIO` | `0x57C9F0` | MenuLogo.cpp |
| `ADDR_AUDIO_MANAGER` | `0x95CDBE` | MenuLogo.cpp |
| `ADDR_HUD_HELP_COLOR_1` | `0x509427` | CyrillicText.cpp |
| `ADDR_HUD_HELP_COLOR_2` | `0x5094DB` | CyrillicText.cpp |
| `ADDR_HUD_SUBTITLE_COLOR` | `0x508891` | CyrillicText.cpp |
| `ADDR_JOIN_CAR_GOTO_COORS` | `0x41FA00` | BusTransit.cpp |
| `ADDR_LIGHT_FOR_CARS1` | `0x455760` | TrafficLaw.cpp |
| `ADDR_LIGHT_FOR_CARS2` | `0x455790` | TrafficLaw.cpp |
| `ADDR_LIMIT_RADAR_POINT` | `0x4A4F30` | ShortRangeBlips.cpp |
| `ADDR_LOAD_CULL_ZONE_DATA` | `0x524EC0` | TrafficLaw.cpp |
| `ADDR_LOAD_OBJECT_INSTANCE` | `0x4786B0` | TrafficLaw.cpp |
| `ADDR_LOOP_NEXT_BLIP` | `0x4A47EC` | ShortRangeBlips.cpp |
| `ADDR_MATRIX_UPDATE_RW` | `0x4B8EC0` | BusTransit.cpp |
| `ADDR_MENU_ACTIVE` | `0x8F5AE9` | FlyableHeli.cpp, Radio.cpp, SeasonalWeather.cpp |
| `ADDR_MENU_SCREEN` | `0x8F5F20` | Radio.cpp |
| `ADDR_MI_MONEY` | `0x5F5A08` | ParamedicCash.cpp |
| `ADDR_MIN_STEP_CONST` | `0x5F76B8` | TrafficLaw.cpp |
| `ADDR_MIN_STEP_IMM` | `0x4AD26C` | TrafficLaw.cpp |
| `ADDR_MS_PER_GAME_MINUTE` | `0x8F2C60` | Radio.cpp |
| `ADDR_MUSIC_DISPLAY_RADIO_NAME` | `0x57E6D0` | Radio.cpp |
| `ADDR_MUSIC_GET_CAR_TUNING` | `0x57E530` | Radio.cpp |
| `ADDR_MUSIC_GET_NEXT_CAR_TUNING` | `0x57E5A0` | Radio.cpp |
| `ADDR_MUSIC_HSTREAM` | `0x709C50` | PauseRadio.cpp |
| `ADDR_MUSIC_INITIALISE` | `0x57CF70` | BusTransit.cpp, FleeOnShot.cpp, FlyableHeli.cpp, ParamedicCash.cpp, Radio.cpp, TrafficLaw.cpp |
| `ADDR_MUSIC_MANAGER` | `0x8F3964` | Radio.cpp |
| `ADDR_MUSIC_PLAY_FRONTEND_TRACK` | `0x57E2E0` | Radio.cpp |
| `ADDR_MUSIC_PLAYER_IN_CAR` | `0x57E4B0` | Radio.cpp |
| `ADDR_MUSIC_RESET_AFTER_RELOAD` | `0x57CF30` | Radio.cpp |
| `ADDR_MUSIC_SERVICE_AMBIENCE` | `0x57DCB0` | Radio.cpp |
| `ADDR_MUSIC_SERVICE_FRONTEND_MODE` | `0x57D530` | Radio.cpp |
| `ADDR_MUSIC_SERVICE_GAME_MODE` | `0x57D690` | Radio.cpp |
| `ADDR_MUSIC_SERVICE_TRACK` | `0x57E130` | Radio.cpp |
| `ADDR_MUSIC_SERVICE_VOLUME` | `0x57E100` | Radio.cpp |
| `ADDR_MUSIC_SET_RADIO_BY_SCRIPT` | `0x57D180` | Radio.cpp |
| `ADDR_MUSIC_STOP_FRONTEND_TRACK` | `0x57E3D0` | Radio.cpp |
| `ADDR_MUSIC_USES_POLICE_RADIO` | `0x57E6A0` | Radio.cpp |
| `ADDR_NASTY_GAME` | `0x5F4DD4` | ParamedicCash.cpp |
| `ADDR_NEW_WEATHER_TYPE` | `0x95CDAE` | Radio.cpp |
| `ADDR_NUM_RETUNE_PRESSES` | `0x650B80` | Radio.cpp |
| `ADDR_OBJECT_POOL_LIMIT_IMM` | `0x4A182A` | TrafficLaw.cpp |
| `ADDR_OBJECT_POOL_PTR` | `0x880E28` | TrafficLaw.cpp |
| `ADDR_PAD_CHANGE_STATION` | `0x493870` | Radio.cpp |
| `ADDR_PAD_GET_PAD` | `0x492F60` | Radio.cpp |
| `ADDR_PARTICLE_ADD` | `0x50D140` | SeasonalWeather.cpp |
| `ADDR_PED_CHECK_FOR_GUNSHOTS` | `0x4D47D0` | FleeOnShot.cpp |
| `ADDR_PED_CREATE_DEAD_PED_MONEY` | `0x433490` | ParamedicCash.cpp |
| `ADDR_PED_POOL_PTR` | `0x8F2C60` | BusTransit.cpp, FleeOnShot.cpp, TrafficLaw.cpp |
| `ADDR_PED_SAY` | `0x4E5A10` | FleeOnShot.cpp |
| `ADDR_PED_SET_OBJECTIVE_ENT` | `0x4D83E0` | BusTransit.cpp, FleeOnShot.cpp |
| `ADDR_PED_STOP_CLUMP_ATOMIC` | `0x4C5D50` | BusTransit.cpp |
| `ADDR_PED_WARP_INTO_CAR` | `0x4D7D20` | BusTransit.cpp |
| `ADDR_PHYSICAL_APPLY_COLLISION` | `0x4973A0` | TrafficLaw.cpp |
| `ADDR_PICKUPS_GENERATE_NEW_ONE` | `0x4304B0` | ParamedicCash.cpp |
| `ADDR_PLACEABLE_SET_HEADING` | `0x49FA00` | BusTransit.cpp |
| `ADDR_PLAYER_IN_FOCUS` | `0x95CD61` | Radio.cpp |
| `ADDR_PLAYER_MONEY` | `0x94139C` | BusTransit.cpp |
| `ADDR_PLAYER_PROCESS_CONTROL` | `0x4EFD90` | WeaponSprint.cpp |
| `ADDR_PLAYER_WB_STATE` | `0x9413C8` | WeaponSprint.cpp |
| `ADDR_PREFS_RADIO_STATION` | `0x95CDA4` | Radio.cpp |
| `ADDR_PS_GLOBAL` | `0x8F437C` | PauseMusic.cpp, PauseRadio.cpp |
| `ADDR_RADAR_RANGE` | `0x8E281C` | ShortRangeBlips.cpp |
| `ADDR_RENDER_PLAYER_CB` | `0x528B30` | PlayerSkinFix.cpp |
| `ADDR_REPLAY_MODE` | `0x95CD5B` | BusTransit.cpp, Radio.cpp, TrafficLaw.cpp |
| `ADDR_RESTORE_PREVIOUS_STATE` | `0x4C5E30` | WeaponSprint.cpp |
| `ADDR_RETUNE_COUNTER` | `0x650B84` | Radio.cpp |
| `ADDR_RS_MAX_HEIGHT` | `0x8F4370` | BusTransit.cpp, CyrillicText.cpp, MenuLogo.cpp, Radio.cpp, ShortRangeBlips.cpp, TrafficLaw.cpp |
| `ADDR_RS_MAX_WIDTH` | `0x8F436C` | BusTransit.cpp, CyrillicText.cpp, MenuLogo.cpp, Radio.cpp, ShortRangeBlips.cpp, TrafficLaw.cpp |
| `ADDR_RUBBISH_TEXTURES` | `0x6F0738` | SeasonalWeather.cpp |
| `ADDR_RW_RENDER_STATE_GET` | `0x5A4410` | CyrillicText.cpp |
| `ADDR_RW_RENDER_STATE_SET` | `0x5A43C0` | CyrillicText.cpp |
| `ADDR_SAMPLE_IS_MP3_AVAILABLE` | `0x566490` | Radio.cpp |
| `ADDR_SAMPLE_IS_STREAM_PLAYING` | `0x568290` | Radio.cpp |
| `ADDR_SAMPLE_MANAGER` | `0x7341E0` | PauseMusic.cpp, Radio.cpp |
| `ADDR_SAMPLE_SET_STREAMED_VOL` | `0x5681D0` | Radio.cpp |
| `ADDR_SAMPLE_STOP_STREAMED_FILE` | `0x5680E0` | Radio.cpp |
| `ADDR_SAMPLE_TERMINATE` | `0x566DC0` | Radio.cpp |
| `ADDR_SCRIPT_SPACE` | `0x74B248` | BusTransit.cpp, GarageDoorFix.cpp, Radio.cpp, SeasonalWeather.cpp, ShortRangeBlips.cpp, TrafficLaw.cpp |
| `ADDR_SCRIPTS_INIT` | `0x438790` | TrafficLaw.cpp |
| `ADDR_SCRIPTS_PROCESS` | `0x439040` | BusTransit.cpp, TrafficLaw.cpp |
| `ADDR_SET_BLD_CULL_FLAG` | `0x5258A0` | TrafficLaw.cpp |
| `ADDR_SHOULD_CAR_STOP_FOR_LIGHT` | `0x456460` | TrafficLaw.cpp |
| `ADDR_SPRITE_DELETE` | `0x51EA00` | CyrillicText.cpp, MenuLogo.cpp |
| `ADDR_SPRITE_DRAW` | `0x51ED50` | MenuLogo.cpp, ShortRangeBlips.cpp |
| `ADDR_SPRITE_DRAW_UV` | `0x51ED90` | CyrillicText.cpp |
| `ADDR_SPRITE_SET_ADDRESSING` | `0x51EAA0` | CyrillicText.cpp, MenuLogo.cpp, ShortRangeBlips.cpp |
| `ADDR_SPRITE_SET_TEXTURE` | `0x51EA40` | CyrillicText.cpp, MenuLogo.cpp, SeasonalWeather.cpp, ShortRangeBlips.cpp |
| `ADDR_SPRITE_SET_TEXTURE_MASK` | `0x51EA70` | MenuLogo.cpp |
| `ADDR_STR_SPRINT_CIVI` | `0x5EB1B8` | WeaponSprint.cpp |
| `ADDR_STREAMING_INFO` | `0x6C7090` | TrafficLaw.cpp |
| `ADDR_STREAMING_LOAD_ALL` | `0x40A440` | BusTransit.cpp |
| `ADDR_STREAMING_LOAD_SCENE` | `0x40A6D0` | BusTransit.cpp |
| `ADDR_STREAMING_REQUEST_MODEL` | `0x407EA0` | BusTransit.cpp, TrafficLaw.cpp |
| `ADDR_STREAMING_SET_DELETABLE` | `0x40A820` | BusTransit.cpp, TrafficLaw.cpp |
| `ADDR_TEXT_GET` | `0x52C5A0` | Radio.cpp |
| `ADDR_TREADABLE_POOL_PTR` | `0x8F2568` | TrafficLaw.cpp |
| `ADDR_THE_CAMERA` | `0x6FACF8` | BusTransit.cpp, Radio.cpp, TrafficLaw.cpp |
| `ADDR_THE_PATHS` | `0x8F6754` | TrafficLaw.cpp |
| `ADDR_THE_TEXT` | `0x941520` | Radio.cpp |
| `ADDR_TIME_MS` | `0x885B48` | BusTransit.cpp, FleeOnShot.cpp, TrafficLaw.cpp |
| `ADDR_TIME_STEP` | `0x8E2CB4` | FlyableHeli.cpp, WeaponSprint.cpp |
| `ADDR_TIMER_STOP` | `0x4AD480` | BusTransit.cpp |
| `ADDR_TIMER_UPDATE` | `0x4ACF70` | BusTransit.cpp |
| `ADDR_TRANSFORM_RADAR_TO_SCREEN` | `0x4A5040` | ShortRangeBlips.cpp |
| `ADDR_TRANSFORM_REAL_TO_RADAR` | `0x4A50D0` | ShortRangeBlips.cpp |
| `ADDR_TRANSMISSION_CALC_DRIVE_ACCEL` | `0x5506B0` | TrafficLaw.cpp |
| `ADDR_TREADABLE_POOL_LIMIT_IMM` | `0x4A180D` | TrafficLaw.cpp |
| `ADDR_TURN_PENALTY_APPLY` | `0x4C74B1` | BatMove.cpp |
| `ADDR_TURN_PENALTY_SKIP` | `0x4C74BF` | BatMove.cpp |
| `ADDR_TXD_ADD_REF` | `0x527930` | CyrillicText.cpp, MenuLogo.cpp, SeasonalWeather.cpp, ShortRangeBlips.cpp |
| `ADDR_TXD_ADD_SLOT` | `0x5274E0` | CyrillicText.cpp, MenuLogo.cpp, SeasonalWeather.cpp, ShortRangeBlips.cpp |
| `ADDR_TXD_FIND_SLOT` | `0x5275D0` | CyrillicText.cpp, MenuLogo.cpp, SeasonalWeather.cpp, ShortRangeBlips.cpp |
| `ADDR_TXD_LOAD` | `0x5276B0` | CyrillicText.cpp, MenuLogo.cpp, SeasonalWeather.cpp, ShortRangeBlips.cpp |
| `ADDR_TXD_POP_CURRENT` | `0x527910` | CyrillicText.cpp, MenuLogo.cpp, SeasonalWeather.cpp, ShortRangeBlips.cpp |
| `ADDR_TXD_PUSH_CURRENT` | `0x527900` | CyrillicText.cpp, MenuLogo.cpp, SeasonalWeather.cpp, ShortRangeBlips.cpp |
| `ADDR_TXD_REMOVE` | `0x527870` | CyrillicText.cpp |
| `ADDR_TXD_SET_CURRENT` | `0x5278C0` | CyrillicText.cpp, MenuLogo.cpp, SeasonalWeather.cpp, ShortRangeBlips.cpp |
| `ADDR_USER_PAUSE` | `0x95CD7C` | BusTransit.cpp, FlyableHeli.cpp, PauseMusic.cpp, PauseRadio.cpp, Radio.cpp, SeasonalWeather.cpp, ShortRangeBlips.cpp, TrafficLaw.cpp, WeaponSprint.cpp |
| `ADDR_VEH_POOL_PTR` | `0x9430DC` | BusTransit.cpp, FlyableHeli.cpp, TrafficLaw.cpp |
| `ADDR_VEHICLE_INFLICT_DAMAGE` | `0x551950` | FleeOnShot.cpp |
| `ADDR_VTABLE_PLAYER_PROCESS_CONTROL` | `0x5FA520` | WeaponSprint.cpp |
| `ADDR_WANTED_MAX_LEVEL` | `0x5F7718` | TrafficLaw.cpp |
| `ADDR_WANTED_SET_NO_DROP` | `0x4ADAC0` | TrafficLaw.cpp |
| `ADDR_WANTED_UPDATE_LEVEL` | `0x4AD900` | TrafficLaw.cpp |
| `ADDR_WORLD_ADD` | `0x4AE930` | BusTransit.cpp |
| `ADDR_WORLD_FIND_GROUND_Z` | `0x4B3AE0` | ParamedicCash.cpp |
| `ADDR_WORLD_PLAYERS` | `0x9412F0` | Radio.cpp |
| `ADDR_WORLD_PROCESS_LINE_OF_SIGHT` | `0x4AF970` | Graffiti.cpp |
| `ADDR_ZONES_GET_LEVEL` | `0x4B6910` | BusTransit.cpp |

## Confirmed This Session
- `ADDR_WORLD_PROCESS_LINE_OF_SIGHT` (`0x4AF970`) — `CWorld::ProcessLineOfSight(...)`. Used in `plugins/Graffiti/Graffiti.cpp`.
- `ADDR_BRIDGE_UPDATE` (`0x413AC0`), `ADDR_BRIDGE_UPDATE_CALL` (`0x48C9CD`), `ADDR_BRIDGE_UP_TIME` (`0x8F2BC0`), `ADDR_COMMERCIAL_PASSED` (`0x8F4334`) — `CBridge::Update()` and `CStats::CommercialPassed` in `gta3.exe` 1.0 (verified via `bridge_lift`/`subbridge` xrefs and `0x5EC68C`/`0x5EC694` height constants). Hooked in `plugins/TrafficLaw/TrafficLaw.cpp`.
- `ADDR_CLOCK_UPDATE` (`0x473460`), `ADDR_CLOCK_UPDATE_CALL` (`0x48C8EB`) — `CClock::Update()` and its `CGame::Process()` call site in `gta3.exe` 1.0 (verified via `0x8F2C64` `CClock::ms_nMillisecondsPerGameMinute` xrefs). Hooked in `plugins/ClockSpeed/ClockSpeed.cpp`.
- `ADDR_PED_GANG_CAR_CHASE_JZ` (`0x4E3934`) — `jz 0x4E3A7C` (`0F 84 42 01 00 00`) in `CPed::ReactToAttack` (`0x4E3870`) before the `CWorld::FindObjectsInRange` loop that sets nearby same-gang drivers' `m_nCarMission = 2`. Patched to `jmp 0x4E3A7C` in `plugins/FleeOnShot/FleeOnShot.cpp`.
- `ADDR_MUSIC_SET_RADIO_BY_SCRIPT` (`0x57D180`) — `cMusicManager::SetRadioChannelByScript(uint8_t station, int32_t posMs)` (`__thiscall` on `ADDR_MUSIC_MANAGER` `0x8F3964`, invoked by Sanny opcode `041E` / `Audio.SetRadioChannel`). Hooked in `plugins/Radio/Radio.cpp` (`Hook_SetRadioByScript`) to set `VehRadioStation(veh)` and seek custom streams (`HEAD_RADIO`, `LIPS_106`, `WLSU_RADIO`, `WTOK_RADIO`) via `IAT_AIL_SET_STREAM_MS_POSITION` (`0x61D668`).
- `IAT_AIL_SET_STREAM_MS_POSITION` (`0x61D668`) — Miles Sound System `AIL_set_stream_ms_position(HSTREAM stream, int32_t posMs)` (`__stdcall`) IAT pointer in `gta3.exe` 1.0. Used in `plugins/Radio/Radio.cpp` (`AilSetStreamMsPosition`) to seek custom radio MP3 streams.
- `ADDR_VTABLE_PLAYER_RENDER` (`0x5FA530`) — `CPlayerPed` vtable `Render()` slot pointing to `CPed::Render` (`0x4CFDD0`, `__thiscall`, verified in `gta3.exe` 1.0). Hooked in `plugins/Graffiti/Graffiti.cpp` (`Hook_PlayerRender`) to apply the spray-can bone pose and snap the `spraycan` (`3274`) prop to `SRhand` before rendering.
- `ADDR_SHADOWS_ADD_PERM` (`0x512FD0`) & `ADDR_GP_BLOOD_POOL_TEX` (`0x8F1B08`) — `CShadows::AddPermanentShadow(...)` (`__cdecl`) and `gpBloodPoolTex` (`RwTexture*` for `"bloodpool_64"`, verified in `gta3.exe` 1.0). Hooked in `plugins/Graffiti/Graffiti.cpp` (`Hook_AddPermanentShadow`, alongside `Hook_AddParticle` at `0x50D140`) to suppress blood particles and death blood pools on skeleton peds (`taxi_d`, model `8`).
- `CAutomobile::DoDriveBy` / `CWeapon::DoDriveBy` (`0x564000`, called from `CAutomobile::ProcessControl` `0x531A5A`), `CWeapon::FireFromCar` (`0x55C940`), `CWeapon::FireInstantHitFromCar` (`0x5624D0`), `CWeapon::Update` (`0x563A10`), `CWeapon::Reload` (`0x5639D0`), `CPed::SetCurrentWeapon` (`0x4CFA60`), & Drive-By `WEAPONTYPE_UZI` (`3`) check/auto-equip/fire-timer sites (`0x4CEEEE`, `0x4CF1A3`, `0x4E0415`, `0x4E0425`, `0x4E0A70`, `0x4E0A80`, `0x4E0EDF`, `0x4E143A`, `0x564029`, `0x5641C4`, verified in `gta3.exe` 1.0). Patched in `plugins/PistolDriveBy/PistolDriveBy.cpp` to allow `WEAPONTYPE_COLT45` (`2`) alongside `WEAPONTYPE_UZI` (`3`) with Colt45's 250ms cadence and auto-equip fallback.

## Wanted / Not Yet Confirmed (TODO)
Addresses below are **not confirmed** for this GTA3 1.0 exe in this repo yet; confirm before use.
- `CTimer` (game time/timestep functions/globals beyond existing uses)
- `CCopPed::ProcessControl` / cop weapon-selection path (for 3-star Uzi request)
- `CWeapon::Fire` / weapon timer/fire-rate path (for cop-only Uzi fire-rate request)
- `CPlayerPed` / `CPed` general function catalog (beyond addresses already listed)
- `CVehicle` / `CAutomobile` general function catalog (beyond addresses already listed)
- `CWanted` helpers for wanted-level/cop-spawn behavior
- Ticker Tapes (scrolling news signs, `CScrollBar`?) — figure out how to hook

## By Class / System (confirmed names)

- **CTimer / game clock**: `ADDR_GAME_CLOCK_HOURS`, `ADDR_GAME_CLOCK_MINUTES`, `ADDR_GAME_CLOCK_SECONDS`, `ADDR_MS_PER_GAME_MINUTE`, `ADDR_TIME_MS` (also `CTimer` globals used directly in some plugins)
- **CPlayerPed / player helpers**: `ADDR_FIND_PLAYER_PED`, `ADDR_FIND_PLAYER_VEHICLE`, `ADDR_PLAYER_WB_STATE`, `ADDR_PLAYER_COORDS_*` (Radio), `ADDR_WANTED_SET_NO_DROP` (TrafficLaw context)
- **CPed**: `ADDR_PED_POOL_PTR`, `ADDR_PED_CHECK_FOR_GUNSHOTS`, `ADDR_PED_SAY`, `ADDR_PED_SET_OBJECTIVE_ENT`, `ADDR_PED_STOP_CLUMP_ATOMIC`, `ADDR_PED_WARP_INTO_CAR`, `ADDR_PED_CREATE_DEAD_PED_MONEY`
- **CCopPed / wanted**: (no confirmed direct function hook addresses yet; see TODO)
- **CVehicle / CAutomobile**: `ADDR_AUTOMOBILE_PROCESS_CONTROL`, `ADDR_AUTOMOBILE_CTOR`, `ADDR_AUTOMOBILE_NEW`, `ADDR_AUTOMOBILE_DELETE`, `ADDR_VEHICLE_REMOVE_FROM_WORLD`, `ADDR_VEHICLE_SET_POSITION`, `ADDR_VEH_POOL_PTR`, vehicle offset anchors in TrafficLaw (`OFF_VEH_*`)
- **CTransmission / handling**: `ADDR_TRANSMISSION_CALC_DRIVE_ACCEL` (0x5506B0)
- **CWeapon**: (no confirmed direct function hook addresses yet; see TODO)
- **CWorld / pools / entities**: `ADDR_PED_POOL_PTR`, `ADDR_VEH_POOL_PTR`, `ADDR_OBJECT_POOL_PTR`, `ADDR_DUMMY_POOL_PTR`, `ADDR_BUILDING_POOL_PTR`, `ADDR_ENTITY_*`, `ADDR_PHYSICAL_APPLY_COLLISION`, `ADDR_FIND_GROUND_Z`
- **CStreaming**: `ADDR_STREAMING_REQUEST_MODEL`, `ADDR_STREAMING_INFO`
- **CFont / CHud / CMenuManager**: `ADDR_FONT_*`, `ADDR_HUD_DRAW`, menu addresses
- **CAudio / cMusicManager / AIL**: `ADDR_MUSIC_*`, `ADDR_AUDIO_*`, `ADDR_DIG_DRIVER`, `ADDR_WAVESTREAM_*`, `ADDR_MS_RM_*`, AIL addresses in Radio/PauseRadio
- **CPathFind / CCamera / misc**: `ADDR_THE_PATHS`, `ADDR_THE_CAMERA`, `ADDR_CAMERA_FADE`, `ADDR_SCRIPT_SPACE`, `ADDR_GAME_STATE`, `ADDR_SCRIPTS_PROCESS`

Use the table above for exact addresses; this index is only a lookup aid.
