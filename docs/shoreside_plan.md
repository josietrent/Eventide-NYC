# Shoreside Vale (Act 3) — Design Blueprint (_Eventide III_)

Design plan for Act 3 following the Act 2 Staunton finale ([`threads/ray3.txt`](../threads/ray3.txt), _Bridge Breaker_, `$BarrierCOM = 0`), aligned with [`shoreside_map_reference.md`](shoreside_map_reference.md) and [`staunton_plan.md`](staunton_plan.md).

---

## 1. Hidden Package Ceiling (`PACKAGE_COUNT = 100`)

- **Target Ceiling:** **`100` Hidden Packages** (currently `84` placed; **`16` remaining** before hitting the `100` ceiling).
- **Savegame-Compatibility Note:** `main.txt` remains frozen at `const PACKAGE_COUNT = 75` while Act 2/3 savegames are active so `main.scm` never shifts byte offsets. Late-added packages spawn once via [`threads/world.txt`](../threads/world.txt) (`world.cs`) and call `Game.SetCollectableTotal(...)`. When ready to update `main.scm`, bump `PACKAGE_COUNT` in `main.txt` and `GetPackageCoords` in [`threads/packages.txt`](../threads/packages.txt) to `100` together.
- **Engine Ceiling Reference:** GTA III's `CPickups::aPickUps` array caps total simultaneous pickups (packages + street weapons/health/armour/bribes + reward spawns + ped drops) at **`336`**. With `84` packages and `85` street/reward/help pickups currently defined (`169` total), bumping packages to `100` stays well within the `336` engine pool.

### Current Placed Package Audit (`84 / 100`)

| Region                                | Source                                                                                                   | Count          | Tracker Indices           | Notes                                                      |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------- | ------------------------- | ---------------------------------------------------------- |
| **Portland**                          | [`utils/packages.txt`](../utils/packages.txt)                                                            | `28`           | `0..27`                   | Frozen in `main.scm`                                       |
| **Staunton Island**                   | [`utils/packages.txt`](../utils/packages.txt) (`32`) + [`threads/world.txt`](../threads/world.txt) (`1`) | `33`           | `28..60`                  | Includes `$HiddenPkgCOMCreated` (`324.70, -807.15, 28.92`) |
| **Shoreside Vale (Baseline)**         | [`utils/packages.txt`](../utils/packages.txt)                                                            | `14`           | `61..74`                  | Frozen in `main.scm`                                       |
| **Shoreside Vale (CLEO Expansion 1)** | [`threads/world.txt`](../threads/world.txt) (`$HiddenPkgRESCreated`)                                     | `5`            | _Pending `main.scm` bump_ | Set `Game.SetCollectableTotal(80)`                         |
| **Shoreside Vale (CLEO Expansion 2)** | [`threads/world.txt`](../threads/world.txt) (`$HiddenPkgRES2Created`)                                    | `4`            | _Pending `main.scm` bump_ | Sets `Game.SetCollectableTotal(84)`                        |
| **Total Placed / Target Ceiling**     |                                                                                                          | **`84 / 100`** |                           | **`16` slots remaining**                                   |

---

## 2. Act 3 Contact Points

| Blip                                   | Landmark / Model                                                             | World Coords (`X, Y, Z`)   | COL Floor `Z`          | Radius | Status & Globals                                                                                                                    |
| -------------------------------------- | ---------------------------------------------------------------------------- | -------------------------- | ---------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| _TBD (`RadarSprite` unassigned)_       | **COMPANY / Liberty City Office** double doors (Pike Creek, `sub_indland03`) | `-1069.20, -106.13, 43.68` | `42.64` (`dz = +1.04`) | `1.5`  | **Unspawned placeholder**; gate on `$BarrierCOM == 0` / `$RayMissionDone >= 3`                                                      |
| `RadarSprite.Catalina` _(placeholder)_ | **Cochrane Dam Powerhouse** doors (`clif23`)                                 | `-1191.22, 326.59, 3.43`   | `2.39` (`dz = +1.04`)  | `1.5`  | **Live** in [`threads/world.txt`](../threads/world.txt) (`$DamBlipRES`, local `DamSphereRES` at `Z = 2.40`) when `$BarrierCOM == 0` |

---

## 3. Act 3 World Infrastructure (Live in `world.cs`, `savesh.cs`, `landsw.ipl`, `TrafficLaw.asi`)

- **Cedar Grove Safehouse ([`threads/savesh.txt`](../threads/savesh.txt), `SaveSH`):**
  - Save trigger & persistent sphere at mansion front entrance (`New_Colmansn`): `-380.67, 299.28, 63.92` (`sphereZ = 62.88`, radius `1.2`, `$SafeBlipSH` = `RadarSprite.Savehouse`).
  - Post-save spawn placed safely south on the driveway (`landpart15`, `floorZ = 61.915`): `-380.67, 295.00, 61.92`, heading `180.0`.
  - Gated on `$BarrierCOM == 0`, `LevelName.Suburban`, and `not LevelName.Commercial`.
- **Shoreside Hidden Package Rewards Wall ([`threads/world.txt`](../threads/world.txt), `$ShRewardsLevel`):**
  - Mirrors `$Reward1Given..$Reward9Given` from [`threads/packages.txt`](../threads/packages.txt) along the Cedar Grove mansion west brick wall (`Y = 322.35`, `X = -405.80` to `-391.00` in `+1.85m` steps, staying west of the staircase at `X = -389`):
    - `#BAT` (`-405.80, 322.35, 62.83`), `#COLT45` (`-403.95, 322.35, 62.85`), `#SHOTGUN` (`-402.10, 322.35, 62.87`), `#UZI` (`-400.25, 322.35, 62.89`), `#M16` (`-398.40, 322.35, 62.90`), `#SNIPER` (`-396.55, 322.35, 62.91`), `#FLAME` (`-394.70, 322.35, 62.92`), `#GRENADE` (`-392.85, 322.35, 62.93`), `#ROCKET` (`-391.00, 322.35, 62.93`).
- **Pike Creek Pay 'n' Spray (`$SprayGarageRES`):** `Garage.Create(-1147.5, 32.5, 57.4, -1138.4, 37.0, 62.0, GarageType.Respray)` matching `Sub_sprayshopdoor` (`-1138.69, 34.70, 59.77`), activated when `$BarrierCOM == 0` in [`threads/world.txt`](../threads/world.txt). Directed at full range (Spray Shops removed from `ShortRangeBlips.asi`).
- **Cochrane Dam Roadway Stoplights ([`data/maps/landsw/landsw.ipl`](../data/maps/landsw/landsw.ipl)):**
  - Two new `trafficlight1` (`1405`) instances at the Cochrane Dam T-junction (`t_junction_pump`, sidewalk `floorZ = 2.8213`):
    - North-east corner (overhangs southbound Dam lane): `-1059.72, 230.38, 6.035` (`yaw = 0°`)
    - South sidewalk (overhangs eastbound lane, perpendicular light phase): `-1055.39, 217.67, 6.035` (`yaw = +90°`)
- **Shoreside Street Props & Speedtrap Cross-Reference ([`plugins/TrafficLaw/TrafficLaw.cpp`](../plugins/TrafficLaw/TrafficLaw.cpp), [`data/object.dat`](../data/object.dat), [`threads/poles.txt`](../threads/poles.txt)):**
  - Added Cedar Grove residential mailboxes (`mailbox1`, `mailbox2`, `mailbox5`, `mailbox6` — IDs `2356..2359`) to `data/object.dat` (with cullzone `CDummyObject` remap parity) and lowered `noparkingsign1` (`1354`) `uprootLimit` from `200.0` to `100.0`.
  - Unwitnessed knockdowns award street-prop combos (`$25` base); cop-witnessed knockdowns issue `$500` fines (`TLAW9` / `TLAW10`).
  - Speed Camera speeding tickets (`TLAW5`) now require an intact/static `trafficlight1` within `50m` (`zTol = 8m`); cops still witness speeding anywhere (`TLAW4`).
- **Shoreside Lockout (`$BarrierCOM`):** Managed by [`threads/barrier_com.txt`](../threads/barrier_com.txt), lifted permanently at the end of _Bridge Breaker_ (`Ray3`).
- **Baseline Health Pickups ([`utils/assets.txt`](../utils/assets.txt)):**
  - `$HEAL_RES1`: `-1242.60, -81.18, 59.24` (Pike Creek hospital)
  - `$HEAL_RES2`: `-1095.05, -1028.18, 3.48` (Francis International Airport)
- **CLEO Pickups & Collectables ([`threads/world.txt`](../threads/world.txt)):**
  - **Hidden Packages (`$HiddenPkgRESCreated`):**
    1. `-783.82, -121.37, 8.28` — dark cliff/rock corner overhang (`clif28` `7.24`)
    2. `-1155.59, -47.24, 54.42` — corner awning overlooking Pike Creek intersection (`sub_indland07` `53.38`)
    3. `-407.75, 174.60, 31.13` — cliff/wall corner (`landpart18a` `30.09`)
    4. `-232.91, 184.11, 14.32` — cliff edge overlooking water & Lift Bridge (`clif12` `13.28`)
    5. `-483.53, 285.66, 74.15` — Cedar Grove mansion upper porch/balcony corner (`mansion6` `73.11`)
  - **Hidden Packages (`$HiddenPkgRES2Created`):** 6. `-296.34, 361.18, 78.79` — Cedar Grove northeastern bluff (`landpart15` `77.75`) 7. `-462.11, 355.57, 84.57` — Cedar Grove high ridge (`landpart13` `83.53`) 8. `-1225.81, 88.25, 70.23` — Cochrane Dam / Pike Creek fuel tank ledge (`fuel4` `69.19`) 9. `-1251.15, 25.60, 68.79` — Pike Creek upper industrial roof/lot (`sub_indland08` `67.75`)
  - **Police Bribes (`#BRIBE`, `$ShoresidePickupsCreated` & `$ShoresidePickups2Created`):**
    1. `-691.20, -218.48, 18.35` — Wichita Gardens wooden bridge / dirt path approach (`landpart96` `17.31 + 1.04`)
    2. `-1107.93, -76.45, 46.59` — Pike Creek concrete staircase (`sub_indland03` `45.55`)
    3. `-427.94, 119.05, 16.96` — Cedar Grove wooded hillside (`landpart18a` `15.92`)
    4. `-518.71, 69.79, 3.86` — parking lot outside garage doors (`sublandpart22` `2.82`)
    5. `-683.49, 105.58, 20.28` — grass median by guardrail near Bitch'n' Dog Food / ZIP billboards (`projectland1` `19.24`)
    6. `-502.80, -569.18, 2.11` — Francis International / waterfront embankment (`landpart92` `1.07`)
  - **Health & Body Armour (`$ShoresidePickupsCreated` & `$ShoresidePickups2Created`):**
    - `#HEALTH`: `-207.31, 289.96, 3.52` — Cedar Grove grassy slope (`clif12` `2.48`)
    - `#HEALTH`: `-378.34, 322.79, 63.92` — Cedar Grove safehouse upper patio east (`New_Colmansn` `62.88`)
    - `#BODYARMOUR`: `-706.31, 206.41, 28.71` — cliff corner above `view_carpark` (`27.67`)
    - `#BODYARMOUR`: `-356.60, 243.88, 60.91` — `Security_Hut` bunker interior
    - `#BODYARMOUR`: `-383.79, 323.00, 63.92` — Cedar Grove safehouse upper patio west (`New_Colmansn` `62.88`)
  - **Weapons (`$ShoresidePickupsCreated` & `$ShoresidePickups2Created` + weapon blips while `LevelName.Suburban` collision is active):**
    - `#M16` (`150` ammo): `-489.67, 325.97, 71.51` — Cedar Grove mansion swimming pool (`landpart13` `70.47`)
    - `#COLT45` (`250` ammo): `-1142.08, 336.33, 3.41` — Cochrane Dam lower pumphouse (`Pumphouse` `2.37`)
    - `#UZI` (`250` ammo): `-677.91, 338.26, 66.77` — Cedar Grove (`landpart11` `65.73`)
    - `#AK47` (`150` ammo): `-539.37, -630.23, 13.53` — Francis International (`landpart92` `12.49`)
    - `#SHOTGUN` (`48` ammo): `-1186.35, 41.53, 68.78` — Pike Creek upper industrial (`sub_indland08` `67.74`)

---

## 4. Open Act 3 Design Items (TBD)

- Receive the missing **Body Armour** coordinates/screenshot from User Request 10 (listed between `#SHOTGUN` and Dam Mission Marker) and place it in [`threads/world.txt`](../threads/world.txt).
- Confirm or customize the `RadarSprite` icon used on the Cochrane Dam Powerhouse Mission Marker (`-1191.22, 326.59, 3.43`, currently placeholder `RadarSprite.Catalina`).
- Assign Act 3 Contact Giver, `RadarSprite`, and mission chain for the **COMPANY / Office** marker (`-1069.20, -106.13, 43.68`) and the **Cochrane Dam Powerhouse** marker.
- Place the remaining `16` Hidden Packages across Shoreside Vale (and/or rewards for packages `60..100`) to reach the `100` package ceiling.
