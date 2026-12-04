# Streetlight & Traffic Signal Knockdown Side-Mission + Traffic Law System

Design note and implementation reference for the ambient streetlight/traffic-signal knockdown reward system, always-on AI driver taming, and post-story \"Be Good\" traffic-law enforcement in _Eventide III_.

> [!NOTE]
> **Status:** Implemented (Ambient Free-Roam + Combo Multiplier, Always-On AI Taming, Post-Endgame Traffic Law)  
> **Implementation:** [`plugins/TrafficLaw/TrafficLaw.cpp`](../plugins/TrafficLaw/TrafficLaw.cpp) (`TrafficLaw.asi` + [`TrafficLaw.ini`](../plugins/TrafficLaw/TrafficLaw.ini)) + [`threads/poles.txt`](../threads/poles.txt) (`poles.cs`) + [`utils/globals.txt`](../utils/globals.txt) (`$PoleKnockTotal`, `$PoleKnockLastModel`, `$PoleKnockEnabled`, `$TrafficLawActive`, `$TrafficLawEvent`, `$TrafficLawFine`, `$TrafficLawValue`) + CLEO-band globals (`$ENDGAME` `4990`, `$TrafficHelpShown` `4991`).

---

## 1. Concept

1. **Ambient Streetlight & Fire Hydrant Knockdown Minigame:** Reward the player with cash in free roam for knocking down **streetlights**, **park lights**, **traffic signals**, and **fire hydrants** around Liberty City, with a streak/combo multiplier for consecutive hits.
2. **Always-On AI Driver Taming:** Constantly calms civilian AI drivers regardless of story completion so traffic behaves cleanly.
3. **Post-Endgame \"Be Good\" Traffic Law Enforcement:** Once the endgame state is reached (`$ENDGAME == 1`, `$Intro_Passed == 1`, `$onmission == 0`) and enabled in `TrafficLaw.ini` / toggle hotkey (`F9`), knocking down poles or damaging city property near cops suppresses the minigame payout and issues fines/wanted stars, alongside speeding, red-light, and reckless hit-and-run enforcement.

### Implemented Behavior

- **Ambient Free-Roam Bonus + Combo Streak:** Knocking down qualifying poles or fire hydrants during freeroam (`$Intro_Passed == 1`, `$onmission == 0`) awards cash immediately (unless cop-witnessed during active post-endgame enforcement):
  - **Standard lampposts & park/coastal lights** (`lamppost1`, `lamppost2`, `lamppost3`, `Streetlamp1`, `lampost_coast`): **\$25** base
  - **Double-arm median (`doublestreetlght1`), Double park light (`Streetlamp2`), Traffic signals (`trafficlight1`), & Fire hydrants (`fire_hydrant`)**: **\$50** base
  - **7-second Combo Window (`TIMERA <= 7000`):** Consecutive knockdowns build a multiplier up to **5×** (up to **\$125** / **\$250** per hit), accompanied by a `SoundPartMissionComplete` chime and HUD banner (`POLE1`–`POLE9`, `POLEC` in [`data/CLEO/strings.fxt`](../data/CLEO/strings.fxt)).
- **Post-Endgame Property Damage & Traffic Laws (`TLAW1`–`TLAW10` + `TRAFFIC` help prompt):**
  - When `$TrafficLawActive == 1` activates for the first time, `Text.PrintHelp('TRAFFIC')` notifies the player once (`$TrafficHelpShown = 1`).
  - Damaging tracked poles or city property (`fire_hydrant`, `fencesmallb`, `bollardlight`, `parkingmeter`, `bin1`, `mailbox1/2/5/6`, `noparkingsign1`, `speedsign35/55`, guardrails, etc.) within cop sight/radius cancels the minigame payout, deducts a fine, and sets at least `1★` regardless of whether the vehicle is on or off the road.
  - Roadway rules are evaluated via GTA III's runtime `ThePaths` (`0x8F6754`) road graph:
    - **Multi-lane arterials (with collinear degree-2 ramp/slope bridging) and bridges/tunnels:** **`55` mph** limit (`SPEED_LIMIT_HIGHWAY_MPH`).
    - **Single-lane streets & Wichita Gardens surface roads (explicitly isolated from `tunl_4_Cus1`):** **`35` mph** limit (`SPEED_LIMIT_STREET_MPH`).
    - **Off-road surfaces (`!onRoad` — grass, trails, hills, alleys, Airport tarmac/runways):** Speeding citations, red-light citations, at-fault crash citations, `"LIMIT"` banners, and speedometer red warning coloring are suppressed off-road.
  - Speeding (`35` / `55` mph with grace buffers), running red lights, and high-speed forward crashes on-road issue cop-witnessed (`1★` + fine) or traffic-camera citations (3 strikes in 90s escalate to `1★`). Speed cameras require an intact `trafficlight1` within `50m`.
  - Transitioning between `35` mph surface streets and `55` mph multi-lane arterials/bridges/tunnels displays a transient `"LIMIT 35"` / `"LIMIT 55"` HUD indicator above the speedometer (`LimitBannerMs=3000` in `TrafficLaw.ini`), paired with physical `speedsign35` (`1271`) and `speedsign55` (`1272`) road signs (`scripts/build-speed-signs.ts`) placed at genuine `35 <-> 55` transitions and `55` bridge/tunnel entries.
  - Pressing `F9` (`ToggleKey=0x78` in `TrafficLaw.ini`) toggles traffic-law enforcement cleanly without disabling pool limits, cullzone remapping, AI taming, pole knockdowns, or the speedometer.

---

## 2. Target Knockdown Models (`generic.IDE` & `object.dat`)

| Model ID | Model Name          | Base Payout | Notes                          |
| -------- | ------------------- | ----------- | ------------------------------ |
| `1322`   | `fire_hydrant`      | `\$50`      | Fire hydrant                   |
| `1342`   | `lampost_coast`     | `\$25`      | Coastal lamppost               |
| `1345`   | `lamppost3`         | `\$25`      | Secondary streetlamp           |
| `1352`   | `Streetlamp2`       | `\$50`      | Double-arm park light          |
| `1353`   | `Streetlamp1`       | `\$25`      | Single-arm park light          |
| `1393`   | `lamppost1`         | `\$25`      | Single-arm urban lamppost      |
| `1394`   | `doublestreetlght1` | `\$50`      | Double-arm median streetlight  |
| `1404`   | `lamppost2`         | `\$25`      | Tall highway/arterial lamppost |
| `1405`   | `trafficlight1`     | `\$50`      | Intersection traffic signal    |

---

## 3. Why Pure CLEO/SCM Is Not Ideal

GTA III's SCM (`main.scm` / CLEO) has **no built-in opcode** to:

- Enumerate map-placed IPL props (`CDummyObject` -> `CObject` pool entries spawned dynamically near the camera),
- Detect when a static pole or city prop is uprooted/damaged (`CPhysical::ApplyCollision` clearing `bIsStatic` at `CEntity + 0x51 & 0x04` or setting `bHasBeenDamaged` at `CObject + 0x175 & 0x08`) and verify player attribution, or
- Inspect `CTrafficLights`, `ThePaths` road graphs, and AI `CAutopilot` parameters directly.

---

## 4. Architecture (ASI + CLEO Hybrid)

Follows the project's established pattern (`plugins/*.cpp` compiled via [`scripts/build.ts`](../scripts/build.ts) into ModLoader `.asi` plugins, paired with CLEO scripts and pinned globals in [`utils/globals.txt`](../utils/globals.txt)):

### A. C++ ASI Plugin (`plugins/TrafficLaw/TrafficLaw.cpp` + `TrafficLaw.ini`)

1. **Collision Uproot & Damage Hook (`CPhysical::ApplyCollision` @ `0x4973A0`):**
   - Inspects collisions where either entity is an intact target pole or tracked city prop (`speedsign35` `1271`, `speedsign55` `1272`, `fencesmallb` `1279`, `fire_hydrant` `1322`, `bollardlight` `1328`, `parkingmeter` `1346`, `bin1` `1347`, `roadworkbarrier1` `1349`, `bussign1` `1350`, `noparkingsign1` `1354`, `phonesign` `1355`, `wastebin` `1356`, `strtbarrier01` `1359`, `trafficcone` `1360`, `postbox1` `1396`, `parkbench1` `1398`, guardrails, and Cedar Grove mailboxes).
   - After `ApplyCollision` executes, verifies `bIsStatic` transitioned `1 -> 0` or `bHasBeenDamaged` transitioned `0 -> 1` and attributes the hit to `FindPlayerVehicle()`, `FindPlayerPed()`, or an NPC vehicle bumped by the player within `2500` ms.
   - Also detects post-endgame at-fault forward high-speed vehicle collisions against occupied NPC vehicles when `QueryRoadAt(pos).onRoad` is true.
2. **Always-On AI Driver Taming (`CAutomobile::ProcessControl` @ `0x531470`):**
   - Runs regardless of story progress for ambient civilian traffic (`STATUS_SIMPLE`/`STATUS_PHYSICS`, `CAR_MISSION_CRUISE`, non-mission, non-siren): prevents road-rage `AVOID_CARS`/`PLOUGH_THROUGH` flips, caps cruise/traffic speed, and suppresses reversing at red traffic lights.
3. **Frame Tick (`CTheScripts::Process` @ `0x439040`):**
   - Polls foreground `ToggleKey` (`F9`) to toggle post-endgame enforcement cleanly.
   - Prunes counted `CObject*` pointers (`CPools::ms_pObjectPool` @ `0x880E28`, stride `0x19C`) so fallen props never double-count while allowing re-streamed props to reset.
   - Lazily builds an undirected cached car-segment graph from `ThePaths` (`CPathFind` @ `0x8F6754`), propagating `multiLane` across degree-2 through-chains bordered collinearly (`dot < -0.70f`) on both ends by multi-lane segments, combines it with `IsHighwayOrTunnel` (Callahan Bridge, Shoreside Lift Bridge, Porter Tunnel + `tunl_4_Cus1`) and `IsWichitaGardensSurface`, suppresses off-road enforcement (`!onRoad`), and evaluates speeding and `CTrafficLights` red-light violations when `IsPostStoryTrafficLawActive()`.
4. **HUD (`CHud::Draw` @ `0x5052A0`) & Bridge to CLEO:**
   - Draws the bottom-right `XX MPH` speedometer, transient `LIMIT 35` / `LIMIT 55` road-limit transition indicator, and brief `TRAFFIC LAW: ON/OFF` toggle notice.
   - Updates `$PoleKnockTotal` (`5146`) / `$PoleKnockLastModel` (`5147`) and queues `$TrafficLawEvent` (`5154`), `$TrafficLawFine` (`5155`), and `$TrafficLawValue` (`5156`) in `CTheScripts::ScriptSpace` (`0x74B248`).

### B. CLEO Script (`threads/poles.txt`)

1. Waits for `Player.IsPlaying($player)`, fade-in, and `Game.HasSaveGameFinished()`, then syncs `lastTotal = $PoleKnockTotal` so loading a savegame never pays out past totals.
2. Maintains `$TrafficLawActive` (`1` when `$ENDGAME == 1`, `$Intro_Passed == 1`, and `$onmission == 0`; `0` otherwise), shows `'TRAFFIC'` help once via `$TrafficHelpShown` (`4991`), and processes queued `$TrafficLawEvent` fines (clamped to current cash) and `TLAW1`–`TLAW10` banners.
3. Monitors `$PoleKnockTotal` in a `wait 0` loop; keeps `lastTotal` synced silently during `$Intro_Passed == 0` or `$onmission == 1`, and awards freeroam pole/hydrant/guardrail knockdown cash + `7`s combo multipliers (`POLE1`–`POLE9`, `POLEC`).
