# Shoreside Vale (Act 3) — Design Blueprint (_Eventide III_)

Design plan for Act 3 following the Act 2 Staunton finale ([`threads/hortic3.txt`](../threads/hortic3.txt), _Bridge Breaker_, `$BarrierCOM = 0`), aligned with [`shoreside_map_reference.md`](shoreside_map_reference.md) and [`staunton_plan.md`](staunton_plan.md).

---

## 1. Hidden Package Ceiling (`PACKAGE_COUNT = 100`)

- **Target Ceiling:** **`100` Hidden Packages** (currently **`93`** placed across [`utils/packages.txt`](../utils/packages.txt) [`91`] + [`threads/world.txt`](../threads/world.txt) [`2` CLEO spawns for savegame compatibility]; **`7` remaining** before hitting the `100` ceiling).
- **Current Build Status:** [`main.txt`](../main.txt) keeps `const PACKAGE_COUNT = 91` frozen alongside `utils/packages.txt` (`0..90` in [`threads/packages.txt`](../threads/packages.txt)) so `main.scm` stays byte-identical for existing savegames, while [`threads/world.txt`](../threads/world.txt) spawns packages `#92` (`$HiddenPkgRES3Created`, slot `4987`) and `#93` (`$HiddenPkgRES4Created`, slot `4988`) and updates `Game.SetCollectableTotal(93)`. Safehouse reward tiers in `threads/packages.txt` and [`data/CLEO/strings.fxt`](../data/CLEO/strings.fxt) are already scaled to the `100`-package curve (`6: Bat`, `12: Pistol`, `18: Shotgun`, `24: Uzi`, `30: AK-47`, `42: Sniper Rifle`, `54: Flamethrower`, `66: Grenades`, `80: M16`, `90: Rocket Launcher`, `PACKAGE_COUNT: Completion Bonus`). (When `main.scm` is next refreshed for a clean save, transfer packages `#92..93` into `utils/packages.txt`, add indices `91..92` to `threads/packages.txt`, and bump `PACKAGE_COUNT = 93`.)
- **Engine Ceiling Reference:** GTA III's `CPickups::aPickUps` array caps total simultaneous pickups (packages + street weapons/health/armour/bribes + reward spawns + ped drops) at **`336`**. With `93` packages and `84` street/reward/help pickups currently defined (`177` total), bumping packages to `100` stays well within the `336` engine pool.

### Current Placed Package Audit (`93 / 100`)

| Region                            | Source                                                                                      | Count          | Tracker Indices            | Notes                                                                                                                                                     |
| --------------------------------- | ------------------------------------------------------------------------------------------- | -------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Portland**                      | [`utils/packages.txt`](../utils/packages.txt)                                               | `29`           | `0..28`                    | `28` baseline + Red Light District roof (`921.91, -399.64, 29.13`, `redlightbuild09`)                                                                     |
| **Staunton Island**               | [`utils/packages.txt`](../utils/packages.txt)                                               | `34`           | `29..62`                   | Includes `(324.70, -807.15, 28.92)` (`59`) and `(-45.83, -702.69, 17.60)` (`62`)                                                                          |
| **Shoreside Vale**                | [`utils/packages.txt`](../utils/packages.txt) + [`threads/world.txt`](../threads/world.txt) | `30`           | `63..90` (+ CLEO `#92–93`) | `14` baseline (`63..76`), `14` `main.scm` expansions (`77..90`), + `2` CLEO spawns (`-394.08, 425.97, 138.49` & `-746.00, 509.27, 161.68`) in `world.txt` |
| **Total Placed / Target Ceiling** |                                                                                             | **`93 / 100`** |                            | **`7` slots remaining**                                                                                                                                   |

---

## 2. Act 3 Contact Points

| Blip                                   | Landmark / Model                                                             | World Coords (`X, Y, Z`)   | COL Floor `Z`          | Radius | Status & Globals                                                                                                                    |
| -------------------------------------- | ---------------------------------------------------------------------------- | -------------------------- | ---------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| _TBD (`RadarSprite` unassigned)_       | **COMPANY / Liberty City Office** double doors (Pike Creek, `sub_indland03`) | `-1069.20, -106.13, 43.68` | `42.64` (`dz = +1.04`) | `1.5`  | **Unspawned placeholder**; gate on `$BarrierCOM == 0` / `$HorticMissionDone >= 3`                                                   |
| `RadarSprite.Catalina` _(placeholder)_ | **Cochrane Dam Powerhouse** doors (`clif23`)                                 | `-1191.22, 326.59, 3.43`   | `2.39` (`dz = +1.04`)  | `1.5`  | **Live** in [`threads/world.txt`](../threads/world.txt) (`$DamBlipRES`, local `DamSphereRES` at `Z = 2.40`) when `$BarrierCOM == 0` |

---

## 3. Act 3 World Infrastructure (Live in `main.scm`, `world.cs`, `savesh.cs`, `landsw.ipl`, `TrafficLaw.asi`)

- **Act 2 Finale -> Shoreside Safehouse Transition ([`threads/hortic3.txt`](../threads/hortic3.txt), `FINSHSV`):**
  - After _Bridge Breaker_'s outro fades back in smoothly in place, Stage 5 clears any remaining heat (directing to Pike Creek Pay 'n' Spray if wanted) and guides the player via persistent sphere (`3.0m`) to the Cedar Grove safehouse driveway (`-380.67, 295.00, 61.92`) with `'FINSHSV'` (`Find a place to lay low.`) before completing.
- **Cedar Grove Safehouse ([`threads/savesh.txt`](../threads/savesh.txt), `SaveSH`):**
  - Save trigger & persistent sphere at mansion front entrance (`New_Colmansn`): `-380.67, 299.28, 63.92` (`sphereZ = 62.88`, radius `1.2`, `$SafeBlipSH` = `RadarSprite.Savehouse`).
  - Post-save spawn placed safely south on the driveway (`landpart15`, `floorZ = 61.915`): `-380.67, 295.00, 61.92`, heading `180.0`.
  - Gated on `$BarrierCOM == 0`, `LevelName.Suburban`, and `not LevelName.Commercial`.
- **Shoreside Hidden Package Rewards Wall ([`threads/packages.txt`](../threads/packages.txt), `$Reward1Given..$Reward10Given`):**
  - Spawns unlocked tier rewards directly alongside Portland and Staunton safehouses along the Cedar Grove mansion west brick wall (`Y = 322.35`, `X = -405.80` to `-390.95` in `+1.65m` steps, staying west of the staircase at `X = -389`):
    - `6`: `#BAT` (`-405.80, 322.35, 62.83`), `12`: `#COLT45` (`-404.15, 322.35, 62.85`), `18`: `#SHOTGUN` (`-402.50, 322.35, 62.87`), `24`: `#UZI` (`-400.85, 322.35, 62.88`), `30`: `#AK47` (`-399.20, 322.35, 62.90`), `42`: `#SNIPER` (`-397.55, 322.35, 62.91`), `54`: `#FLAME` (`-395.90, 322.35, 62.91`), `66`: `#GRENADE` (`-394.25, 322.35, 62.92`), `80`: `#M16` (`-392.60, 322.35, 62.93`), `90`: `#ROCKET` (`-390.95, 322.35, 62.93`).
- **Pike Creek Pay 'n' Spray (`$SprayGarageRES` in [`utils/garages.txt`](../utils/garages.txt)):** `Garage.Create(-1147.5, 32.5, 57.4, -1138.4, 37.0, 62.0, GarageType.Respray)` matching `Sub_sprayshopdoor` (`-1138.69, 34.70, 59.77`), activated when `$BarrierCOM == 0` in [`threads/world.txt`](../threads/world.txt) alongside persistent `RadarSprite.Spray` blips (`$SprayBlipIND`, `$SprayBlipCOM`, `$SprayBlipRES`). Filtered as short-range in `ShortRangeBlips.asi`, switching to full range only while wanted, driving a vehicle `< 350` HP, or viewing the pause menu / in-game map (`MenuMap.asi`).
- **Cedar Grove Cliff Access ([`scripts/build-cliff-access.ts`](../scripts/build-cliff-access.ts), [`data/maps/landne/LANDne.col`](../data/maps/landne/LANDne.col), [`data/maps/landne/landne.ipl`](../data/maps/landne/landne.ipl)):**
  - Patched `clif1` (`2469`) collision in `LANDne.col` to strip the `15` invisible upper-border wall faces (`Z > 93.0m`) and restore walkable upper summit/plateau triangles from `clif1.dff`.
  - Built and placed a custom parallel chipped/cracked stone staircase (`cliffstairs`, ID `1273`, registered in [`data/maps/generic.IDE`](../data/maps/generic.IDE) and [`data/models/coll/generic.col`](../data/models/coll/generic.col)) at `-1378.41, 572.09, 85.00` beside `(-1387.98, 572.00, 78.12)` climbing seamlessly onto the upper ridge.
- **Cedar Grove Waterfront Switchback Staircase ([`scripts/build-picnic-stairs.ts`](../scripts/build-picnic-stairs.ts), [`data/maps/landne/landne.ipl`](../data/maps/landne/landne.ipl)):**
  - Built and placed a 6-flight chipped/cracked granite switchback staircase (`picnicstairs`, ID `1274`, sharing `cliffstairs.txd`, `drawDist = 280`, registered in [`data/maps/generic.IDE`](../data/maps/generic.IDE) and [`data/models/coll/generic.col`](../data/models/coll/generic.col)) at `-256.00, 310.00, 40.00` climbing the `clif12` bluff from the waterfront lawn entry apron (`X = -243.30..-238.55, Y = 313.50..316.70, Z = 2.52 -> 2.42`, clearing `veg_bush2` & benches) up via sloped ashlar stringers anchored into `clif12` COL and enclosed turnaround landings (`L1..L5`) to the Cedar Grove road sidewalk (`rd_SrRoad2C50` at `X = -271.80..-264.90, Y = 332.50..335.50, Z = 77.50 -> 76.12`, clearing adjacent `lampost_coast` poles).
- **Northern Shoreside Upland & Coast Expansion — Option A ([`scripts/build-north-shoreside.ts`](../scripts/build-north-shoreside.ts), [`data/maps/landne/LANDne.col`](../data/maps/landne/LANDne.col), [`data/GTA3.ZON`](../data/GTA3.ZON)):**
  - Patched all `13` northern ridge/mountain chunks in `LANDne.col` (`clif12_2`, `clif12_23`, `landpart_mount1`, `landpart_mount2`, `landpart_mount22`, `landpart_mount3`, `landpart_mount33`, `landpart_mount4`, `landpart_mount44`, `mount5`, `mount6`, `mount7`, `mount8`) while preserving `build-cliff-access.ts`'s `clif1` fix: stripped vertical invisible border walls (`|upZ| < 0.25`) while retaining walkable grass faces, reclassified climbable slopes (`upZ >= 0.40`) from `SURFACE_STEEPSLOPE` (`26`) to Grass (`2`) / Gravel (`3`), and appended missing close-range DFF ground triangles with GTA III COL winding `[a, c, b]`.
  - Generated `13` seamless close-range terrain tiles (`nshore_gnd01..07`, `08c/08n`, `09c/09n`, `10c/10n`, IDs `3153..3166`, `drawDist = 299`) plus `LODnshorgnd` (ID `3159`, `drawDist = 2000`), `nshore_rd01..04` + `LODnshorrd` (`3167..3171`), and Westchester County Hospital (`wchospital` / `LODospital`, `3172..3173`, `HOSP_CENTER = [316.0, 958.0, 154.266]`, `HOSP_RESTART = [300.07, 952.33, 161.05, 260.0]`), registered in [`data/maps/generic.IDE`](../data/maps/generic.IDE), [`data/models/coll/generic.col`](../data/models/coll/generic.col), and [`data/maps/landne/landne.ipl`](../data/maps/landne/landne.ipl).
  - Added a smooth grassy hillside drive-up ramp across the steep `clif12_2` rock step at `(-150.36, 783.44)` / `(-132.23, 780.90)` so vehicles drive directly over the pass onto the northern ridge, clipped `nshore_gnd05..10c` cleanly above `LODistancoast01` (`+0.50m..+0.75m` clearance) with a solid `cliffnew_128` coastal cliff skirt plunging to `Z = -50.22m`, and extended Cedar Grove's `SWANKS` zone plus Westchester County (`WCHEST` / `WESTCH`) in [`data/GTA3.ZON`](../data/GTA3.ZON).
- **WLSU 88.5 Coverage Across Shoreside Vale ([`plugins/Radio/Radio.cpp`](../plugins/Radio/Radio.cpp), [`plugins/Radio/RadioSignal.hpp`](../plugins/Radio/RadioSignal.hpp)):**
  - Tunable across all three boroughs (`IsWlsuAvailable` mirrors `IsWtokAvailable`) with elevation-tied contours in both Portland and Shoreside Vale. Across Shoreside Vale, WLSU stays buried under thick static (though noticeably clearer than Salvatore's Mansion rooftop in Portland) and fades completely out when approaching Cedar Grove's blocked tunnel entrances (`hill_tunnel2` / `hill_tunnel1`) and climbing onto the newly collision-patched northern ridge (`nshore_gnd01..06`).
- **Roadway Stoplights ([`data/maps/landsw/landsw.ipl`](../data/maps/landsw/landsw.ipl)):**
  - Two `trafficlight1` (`1405`) instances at the Cochrane Dam T-junction (`t_junction_pump`, sidewalk `floorZ = 2.8213` ):
    - North-east corner (overhangs southbound Dam lane): `-1059.72, 230.38, 6.035` (`yaw = 0°`)
    - South sidewalk (overhangs eastbound lane, perpendicular light phase): `-1055.39, 217.67, 6.035` (`yaw = +90°`)
  - Two `trafficlight1` (`1405`) instances at the Pike Creek T-junction (`subnewrds19` / `subnewrds20` / `subnewrds18`):
    - South-west corner (`floorZ = 37.791`, overhangs eastbound lane from West): pole at `-983.77, -65.42` -> IPL `-983.87, -62.47, 40.941` (`yaw = -90°`)
    - North-west corner (`floorZ = 37.907`, overhangs southbound lane from North): pole at `-991.83, -49.95` -> IPL `-988.88, -49.85, 41.057` (`yaw = 180°`)
- **Street Props, Guardrails, Speed Limit Signs & Endgame Traffic Law ([`plugins/TrafficLaw/TrafficLaw.cpp`](../plugins/TrafficLaw/TrafficLaw.cpp), [`data/object.dat`](../data/object.dat), [`threads/poles.txt`](../threads/poles.txt), [`scripts/build-speed-signs.ts`](../scripts/build-speed-signs.ts)):**
  - Added Cedar Grove residential mailboxes (`mailbox1`, `mailbox2`, `mailbox5`, `mailbox6` — IDs `2356..2359`) and highway/road guardrails (`sub_roadbarrier` `1282`, `sub_roadright` `1287`, `sub_roadleft` `1288`, `bar_barrier16` `1291`, `bar_barrier10b` `1293`) to `data/object.dat` (with cullzone `CDummyObject` remap parity), alongside existing `bar_barrier12` (`1290`), `lhouse_barrier1..3` (`1294..1296`), `Gdyn_barrier17` (`1297`), and `bar_barrier10` (`1298`). Lowered guardrail `uprootLimit` to `250.0` and `noparkingsign1` (`1354`) `uprootLimit` from `200.0` to `100.0`.
  - Unwitnessed knockdowns award street-prop combos (`$25` base, including `POLE9` for guardrails); cop-witnessed knockdowns issue `$500` fines (`TLAW9` mailboxes / `TLAW10` No Parking signs) and `$125` city-property fines (`TLAW3` guardrails/signs).
  - Road classification queries GTA III's runtime `ThePaths` (`0x8F6754`) road graph: multi-lane arterials (with collinear degree-2 ramp/slope bridging) and bridges/tunnels use **`55` MPH**, while Wichita Gardens surface roads (explicitly isolated from `tunl_4_Cus1`) and single-lane streets stay **`35` MPH**. Off-road driving (`!onRoad` — grass, trails, hills, Airport runways/tarmac) suppresses speeding citations, red-light citations, at-fault crash tickets, limit banners, and speedometer red warning coloring, while cop-witnessed property damage remains active everywhere. Speed Camera speeding tickets (`TLAW5`) require an intact/static `trafficlight1` within `50m` (`zTol = 8m`); cops still witness on-road speeding anywhere (`TLAW4`).
  - Post-story traffic-law enforcement is gated on CLEO-band global **`$ENDGAME == 1`** (`Alloc($ENDGAME, 4990)` in `threads/poles.txt`, activating once Act 3 finishes) plus `TrafficLaw.ini` (`Enabled=1`, `LimitBannerMs=3000`, `ToggleKey=0x78` [`F9`]), displaying `'TRAFF1'`/`'TRAFF2'` help once (`$TrafficHelpShown`, slot `4991`), physical `speedsign35` (`1271`) / `speedsign55` (`1272`) portal curb signs at genuine `35 <-> 55` transitions (and `55` bridge/arterial entries via `scripts/build-speed-signs.ts`), and transient `"LIMIT 35"` / `"LIMIT 55"` HUD indicators on road limit changes.
- **Shoreside Lockout (`$BarrierCOM`):** Managed by [`threads/barrier_com.txt`](../threads/barrier_com.txt), lifted permanently at the end of _Bridge Breaker_ (`Hortic3`).
- **Parked Emergency Vehicles ([`utils/vehicles.txt`](../utils/vehicles.txt)):**
  - **Pike Creek Hospital `#AMBULAN`:** `-1254.89, -112.72, 58.50`, heading `0.0` (`sub_indland06` `floorZ = 57.675`, facing north gate).
  - **Pike Creek Police Station `#POLICE`:** `-1252.39, -16.80, 58.85`, heading `0.0` (`sub_indland07` `floorZ = 58.028`, centered inside painted stall facing north exit).
- **Shoreside Hidden Packages & Pickups ([`utils/packages.txt`](../utils/packages.txt), [`utils/assets.txt`](../utils/assets.txt), [`threads/world.txt`](../threads/world.txt)):**
  - **Hidden Packages (`63..90` + CLEO `#92–93`):** Includes the `14` baseline placements plus the `16` Shoreside expansions:
    1. `-783.82, -121.37, 8.28` — dark cliff/rock corner overhang (`clif28` `7.24`)
    2. `-1155.59, -47.24, 54.42` — corner awning overlooking Pike Creek intersection (`sub_indland07` `53.38`)
    3. `-407.75, 174.60, 31.13` — cliff/wall corner (`landpart18a` `30.09`)
    4. `-232.91, 184.11, 14.32` — cliff edge overlooking water & Lift Bridge (`clif12` `13.28`)
    5. `-483.53, 285.66, 74.15` — Cedar Grove mansion upper porch/balcony corner (`mansion6` `73.11`)
    6. `-296.34, 361.18, 78.79` — Cedar Grove northeastern bluff (`landpart15` `77.75`)
    7. `-462.11, 355.57, 84.57` — Cedar Grove high ridge (`landpart13` `83.53`)
    8. `-1225.81, 88.25, 70.23` — Cochrane Dam / Pike Creek fuel tank ledge (`fuel4` `69.19`)
    9. `-1251.15, 25.60, 68.79` — Pike Creek upper industrial roof/lot (`sub_indland08` `67.75`)
    10. `-356.60, 243.88, 60.91` — `Security_Hut` bunker interior (replaced `#BODYARMOUR`)
    11. `-619.24, -84.13, 3.03` — Wichita Gardens lower waterfront / cliff corner (`landpart23` `1.986`)
    12. `-1010.18, -29.05, 50.47` — Pike Creek wooden crate platform (`wood_block` `49.425`)
    13. `-1159.66, 105.66, 68.79` — Pike Creek upper industrial alley behind crate (`sub_indland08` `67.751`)
    14. `-1049.00, -140.06, 35.70` — Pike Creek freight yard loading dock (`subfraightback04` `34.661`)
    15. `-394.08, 425.97, 138.49` — Cedar Grove northern mountain ridge (`landpart_mount1` `groundZ = 137.445`, `dz = +1.04`, CLEO-spawned in [`threads/world.txt`](../threads/world.txt) via `$HiddenPkgRES3Created`)
    16. `-746.00, 509.27, 161.68` — Cedar Grove upper northwest ridge peak (`landpart_mount3` `groundZ = 160.638`, `dz = +1.04`, CLEO-spawned in [`threads/world.txt`](../threads/world.txt) via `$HiddenPkgRES4Created`)
  - **Police Bribes (`#BRIBE`, `utils/assets.txt`):**
    1. `-691.20, -218.48, 18.35` — Wichita Gardens wooden bridge / dirt path approach (`landpart96` `17.31 + 1.04`)
    2. `-1107.93, -76.45, 46.59` — Pike Creek concrete staircase (`sub_indland03` `45.55`)
    3. `-427.94, 119.05, 16.96` — Cedar Grove wooded hillside (`landpart18a` `15.92`)
    4. `-518.71, 69.79, 3.86` — parking lot outside garage doors (`sublandpart22` `2.82`)
    5. `-683.49, 105.58, 20.28` — grass median by guardrail near Bitch'n' Dog Food / ZIP billboards (`projectland1` `19.24`)
    6. `-502.80, -569.18, 2.11` — Francis International / waterfront embankment (`landpart92` `1.07`)
  - **Health & Body Armour (`utils/assets.txt`):**
    - `$HEAL_RES1` (`#HEALTH`): `-1242.60, -81.18, 59.24` (Pike Creek hospital)
    - `$HEAL_RES2` (`#HEALTH`): `-1095.05, -1028.18, 3.48` (Francis International Airport)
    - `#HEALTH`: `-207.31, 289.96, 3.52` — Cedar Grove grassy slope (`clif12` `2.48`)
    - `#HEALTH`: `-378.34, 322.79, 63.92` — Cedar Grove safehouse upper patio east (`New_Colmansn` `62.88`)
    - `#BODYARMOUR`: `-706.31, 206.41, 28.71` — cliff corner above `view_carpark` (`27.67`)
    - `#BODYARMOUR`: `-383.79, 323.00, 63.92` — Cedar Grove safehouse upper patio west (`New_Colmansn` `62.88`)
  - **Weapons (`utils/assets.txt` + weapon blips in `threads/world.txt` while `LevelName.Suburban` collision is active):**
    - `#M16` (`150` ammo): `-489.67, 325.97, 71.51` — Cedar Grove mansion swimming pool (`landpart13` `70.47`)
    - `#COLT45` (`250` ammo): `-1142.08, 336.33, 3.41` — Cochrane Dam lower pumphouse (`Pumphouse` `2.37`)
    - `#UZI` (`250` ammo): `-677.91, 338.26, 66.77` — Cedar Grove (`landpart11` `65.73`)
    - `#AK47` (`150` ammo): `-539.37, -630.23, 13.53` — Francis International (`landpart92` `12.49`)
    - `#SHOTGUN` (`48` ammo): `-1186.35, 41.53, 68.78` — Pike Creek upper industrial (`sub_indland08` `67.74`)
    - `#BAT` (melee, no blip): `-1209.23, -96.58, 59.98` — Pike Creek alley dumpster top (`rcyclbank01` `58.94`)
    - `#AK47` (`150` ammo, `$AK47RoofRESBlip`): `-1194.69, -8.04, 59.80` — Pike Creek industrial roof (`subind_build05` `58.76`)

---

## 4. Planned Side-Mission: Bread Delivery (Pike Creek)

- **Trigger Vehicle & Location:** Entering a parked **Bakery Pony** in the Pike Creek industrial lot (`sub_indland06`, `floorZ = 43.032`) at **`-1174.35, -187.17, 44.07`** (spawns alongside CLEO side-mission script once `$BarrierCOM == 0`).
- **Asset Prerequisite (Important):** Create a **custom Pony vehicle model/TXD variant** (dedicated bakery livery, added via `data/default.ide` & `scripts/build.ts` following the custom `Packer` ID `151` pattern) so entering ordinary street `#PONY` vans never triggers the side-mission unintentionally.
- **Core Loop & Structure:**
  - Multi-stage timed route (mirroring vanilla courier/delivery cadence across 4 escalating rounds of `3` / `4` / `5` / `6` drop-offs per batch before returning or chaining routes).
  - Route stops span Pike Creek storefronts, Wichita Gardens apartments, Cedar Grove driveways, and Francis International terminal/concession curbs, each marked with a persistent `Sphere.Create(...)` drop-off zone (`Locate*` sphere flag `False`) and cleared via `Sphere.Remove(...)` on delivery, exit, or failure.
  - Time pressure & vehicle-health constraints: initial countdown clock with `+15s..+25s` bonuses per crate delivered, re-enter timer if stepping out of the van, and bonus `MISPASS` payout on route completion (or tier streak payout scaled by remaining time & van condition).
- **Cleanup & Savegame Parity:** CLEO thread only (keeps `main.scm` frozen); clears blips, persistent spheres, and mission lock cleanly on cancel, van destruction, or player wasted/busted.

---

## 5. Planned Shootout Mission: Miasma Ritual / Signal Beacon (Cochrane Dam Ridge — Approved Scenario 3)

- **Trigger / Contact Point:** **Cochrane Dam Powerhouse** contact (`-1191.22, 326.59, 3.43`, `$DamBlipRES`).
- **Battlefield & COL-Verified Terrain (`clif2`, ID `2605`, `LANDne.col`):**
  - Rocky plateau west of Cochrane Dam spanning `X = -1395..-1300`, `Y = 330..530` (ridge focus `-1338.10, 441.43, 69.81`, nearby `Dam_pod2` `-1195.54, 518.06, 56.08` & `Pumphouse` `-1189.29, 347.71, 31.73`):
    - **South approach saddle:** `(-1335.00, 345.00, 67.11)`
    - **West lower shelf:** `(-1365.00, 410.00, 63.87)`
    - **Southeast bowl:** `(-1315.00, 380.00, 68.59)`
    - **Center plateau / ritual bowl:** `(-1338.10, 441.43, 68.92)`
    - **Northeast crest:** `(-1315.00, 470.00, 73.26)`
    - **North summit crest (boss overlook):** `(-1355.00, 495.00, 76.59)`
- **Mission Beat & Escalation Structure:**
  1. **Briefing & Ridge Approach:** Contact reveals Meran's cultists are channeling containment/blackout relays from three ritual vans/beacons atop the rocky outcropping overlooking Cochrane Dam. Drive up to the south entry saddle (`-1335, 345`, `Z = 67.11`) as miasma fog rolls across the ridge (`WeatherType.Foggy`, `miasma.wav`).
  2. **Stage 1 — Outer Signal Relays:** Push across the southeast bowl (`-1315, 380`), west shelf (`-1365, 410`), and central plateau (`-1338.1, 441.4`), clearing rifle/shotgun-armed cult defenders using rocky slopes for cover and destroying all `3` ritual signal vans / relay props.
  3. **Stage 2 — Northeast Crest Counter-Attack:** Once the relays fall, an ambush wave charges down from the northeast crest (`-1315, 470`, `Z = 73.26`) to pin the player in the ritual bowl.
  4. **Stage 3 — Summit Ritual Leader:** Climb to the north summit ridge (`-1355, 495`, `Z = 76.59`) overlooking Cochrane Dam and the reservoir (`Dam_pod2`), defeat the cult ridge commander (`Hud.DisplayCounterWithString` boss health bar) and shatter the master signal beacon, then shake any wanted heat / clear back to the Powerhouse contact.
- **Technical Notes:** CLEO mission script only (saving `main.scm` parity); use persistent `Sphere.Create`/`Sphere.Remove` (`Locate*` sphere flag `False`) for approach/beacon zones and verify spawned peds/vans remain strictly inside the `clif2` COL polygon (`Z = 63.87..76.59`).

---

## 6. Open Act 3 Design Items (TBD)

- Assign Act 3 Contact Giver, `RadarSprite`, and mission chain for the **COMPANY / Office** marker (`-1069.20, -106.13, 43.68`) and confirm final contact/character & mission chain for the **Cochrane Dam Powerhouse** marker (`-1191.22, 326.59, 3.43`, currently placeholder `RadarSprite.Catalina`), including implementing the approved **Miasma Ritual / Signal Beacon** ridge shootout (`clif2`).
- Build and register the custom **Bakery Pony** DFF/TXD variant (`data/default.ide` & `scripts/build.ts`) and implement the CLEO Bread Delivery side-mission thread.
- **Post-Act 3 WLSU 88.5 Transmitter Upgrade Side-Mission (`$ENDGAME == 1`):** Add an optional post-story side-mission that unlocks after Act 3 is finished, allowing the WLSU transmitter to be upgraded so its signal reaches Cedar Grove (and Shoreside Vale) more reliably than it does now under heavy static.
- Place the remaining `7` Hidden Packages across Shoreside Vale / Westchester County to reach the `100` package ceiling (`PACKAGE_COUNT = 100`).
- Set `$ENDGAME = 1` (slot `4990`) at the conclusion of the Act 3 finale mission so post-story `TrafficLaw.asi` enforcement activates automatically.
- **Expand Overhead Transmission Lines (`telepole`–`telepole04`, `landne.ide` IDs `2606..2610`):** Vanilla GTA III only places a single isolated `5`-tower transmission run across the Cedar Grove mountain ridge (`(-764.55, 336.33, 64.23)` -> `(-721.42, 595.18, 167.25)`). Extend/build additional high-voltage transmission pylons and spanned conductor runs connecting Cochrane Dam / Pike Creek, Cedar Grove's northern ridge, and Westchester County / the northern expansion corridor (including custom pole/wire DFFs fitted to terrain elevations and matching `generic.col` / `landne.ipl` placements) so power infrastructure feels grounded in the world rather than ending abruptly in the hills.
- **Immediate Northern Highway, Tunnel Unblocking, Grass/Cliff Fixes & HUD Map Overhaul:**
  - **Unblock Eastern Tunnel (`hill_tunnel2` at `-280.28, 456.11, 94.00`) & Connect `(-257.83, 683.21)`:** Remove the `landne.ipl` `roadworkbarrier1`/`strtbarrier01`/`trafficcone` barricades near `(-280, 433)`, strip the baked-in `Alumox64`/`tunnel_128` closed-road signs, `rubble128HV` rubble pit, and rear `BLOCK2` seal (`-310.7, 487.5`) from `hill_tunnel2.dff`, remove the `colF#0`–`#1` mouth blocker wall + restore full tunnel interior COL in `LANDne.col`, and build the connecting tunnel bore/portal seamlessly up to the surface road starting at `(-257.83, 683.21)` (removing the temporary `(-256, 680)` construction barriers).
  - **Unblock Western Tunnel (`hill_tunnel1` at `-890.19, 606.11`, barricades near `-885.42, 576.77`):** Remove the `roadworkbarrier1` (`1349`), `strtbarrier01` (`1359`), `trafficcone` (`1360`), rubble, signs, back seal, and `LANDne.col` blocker wall on `hill_tunnel1`, and extend the West-of-Hudson Upstate NY (`I-87`) road corridor north/northwest from the Western Tunnel toward the Ghost Town / `obbeburgh`–`aaronsville` area.
  - **4-Lane Divided Highway (`I-287`) with Dual Terminus Connectors:** Widen the Westchester corridor past `(600, 1224)` into a **4-lane divided expressway acting like I-287** (median barrier/island, dual 2-lane carriageways) configured with **two dedicated terminus branches** — one highway feeder road connecting south/west toward the **Eastern Tunnel (`hill_tunnel2`)** (via Westchester Hospital & `(-257.83, 683.21)`), and one feeder road connecting west/south toward the **Western Tunnel (`hill_tunnel1`)** — eliminating dead-end barriers on both corridors.
  - **Prevent Coastal Ocean Falls (`-16.69, 689.36`) & Eliminate Grass/LOD Road Clipping (`-126.26, 927.06`, `-223, 777`, `522.27, 1123.88`):** Add coastal edge guardrails / smooth shelf transitions along `clif12_2`/`clif12_23`/`nshore_gnd03`–`06` so vehicles cannot slide off into the bay (`-16.69, 689.36, 0.76`); depress `LODnshorgnd` below the full road/interchange corridor (`applyRoadTrench` previously skipped `isLod = true`), refine `nshore_gnd*` cross-sections so coarse grass triangles never bridge above asphalt/curbs/sidewalks, and expand `verifySeamsAndGeometry` to check the entire road width against both `nonLodGnd` and `LODnshorgnd`.
  - **Update HUD Radar & Pause Menu Big Map (`radar00.txd`–`radar63.txd` + `MenuMapIII.asi`):** Patch the `radar*.txd` tiles packaged in `data/models/gta3.img/` (which drive both the in-game HUD minimap and the full pause-menu map rendered by `MenuMapIII.asi`) so the expanded Westchester / Upstate NY landmass, Hospital spur, Eastern & Western Tunnel connections, and the 4-lane `I-287` dual-terminus highway appear accurately on both maps.
- **Remaining Northwest Adirondacks & Coastal Beaches Expansion:**
  - **Northwest Corner — Southern Adirondacks (`X ≈ -1950..-800, Y ≈ +650..+1950`, Limit-Extender Budgeted):** Populate the unused northwest map quadrant with the Ferris Lake / Silver Lake / Great Sacandaga Lake wilderness region, kept strictly inside GTA III's stock `±2000` sector grid (`100 × 100` `40m` sectors) and packed as merged terrain/road chunks (~`15–40` extra `Building` + `LOD` instances rather than individual props) so it fits alongside current additions (`+47` IPL instances total over vanilla) without requiring a Limit Adjuster.
  - **Coastal Beaches (`X = -42..+239+`):** Add sloped sand/rock shoreline beaches along the base of the `nshore_gnd05`/`06` bay cliffs in a later pass.
- **Upstate Psychiatric Institution (Vannacutt Asylum × Prison Block Hybrid — 2012 Setting):**
  - **Architectural Concept & Tone:** An imposing, deteriorated Upstate facility blending a symmetrical **Vannacutt-style institutional asylum pavilion** (projecting wings, grim stone/brick facade, barred/boarded windows) with a stark **maximum-security prison cellblock annex** and fenced intake yard—reflecting how by 2012 medical/state handling of the mentally and criminally insane has devolved into carceral containment.
  - **Target Map Footprint (`X > 239` / `woodcounty`–`Chris's Town` Corridor):** Left intentionally clear near `nshore_gnd06`/`07` (`X > 239.0`) on a custom leveled terrace (`Z ≈ 135..150m`) with perimeter road loop, parking yard, and `LOD*` skyline shell visible from Cedar Grove.
  - **Asset Kitbash / Pipeline Strategy (`scripts/build-*.ts` -> DFF/COL/TXD + ModLoader):**
    - Avoid naive `2.0×` uniform scaling (which stretches brick UVs and blows doors up to `4m`). Instead keep the donor main asylum pavilion near `1.1×–1.3×` story proportions (or splice/mirror wings into a Kirkbride/Vannacutt layout) and graft a `1.0×`-scale brutalist concrete/barred prison wing behind/beside it, wrapped in perimeter fencing, guard towers, security gates, and `2dfx` floodlights.
    - **Vanilla Donor Candidates:**
      - _Main Asylum Pavilion:_ `comtopuni1` (`~87m × 123m × 33m`, Liberty Campus), `courthse_night` (`~73.5m × 60m × 29m`), `com_hospital` (`~130m × 120m × 42m`), `Hospital_Sub` (`~53m × 122m` tall wing), or `New_Colmansn` (`~58m × 30m × 27m`).
      - _Prison Block / Intake Wing:_ `police_com` (`~121m × 141m × 76m`, plus `police_cell` / `police_cell_wall` props) or large boxy industrial concrete shells (`subind_build03` `131m × 42m`, `subind_build06` `68m × 104m`).
  - **Scope & Savegame Parity:**
    - **Scope Tiers:** (1) Exterior fortress compound (`Moderate`, ~1 day via TypeScript DFF/COL/TXD pipeline), (2) Exterior + CLEO doorway warp (`Sphere.Create` / `Sphere.Remove`) into an isolated cellblock/intake cell (`Medium`), or (3) Walkable ground interior inside the building (`Hard` — requires cut doorways, baked vertex prelighting, indoor `.col`, and `>= 3.5m` camera-safe ceilings).
    - Register new static IDs in [`data/maps/generic.IDE`](../data/maps/generic.IDE) / `.col` / `.ipl`, and implement all peds (guards/orderlies/inmates), gates, pickups, and mission/warp logic strictly in CLEO (`threads/`) so `main.scm` stays frozen.
