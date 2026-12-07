# Car Sales Side-Mission Plan — Tommy's Capital Autos (_Eventide III_)

Design specification for a repeatable, multi-tier **Car Sales & Brokerage** side-mission at **Tommy's Capital Autos** (Harwood, Portland), turning the existing [`$CarDealerBlip`](../threads/INIT.txt) contact point into a full dealership progression loop without modifying `main.scm`.

> [!NOTE]
> **Status:** Planned (Design Blueprint)  
> **Trigger Location:** Tommy's Capital Autos Showroom (`usdcrdlrbuild01`, Harwood, Portland) — `1233.78, -129.02, 15.05` (`floorZ = 13.933 m` in `industNE.col`)  
> **Architecture:** Pure CLEO (`threads/carsales.txt` -> `carsales.cs` + `threads/carsales_m.txt` -> `carsales_m.cm`) using CLEO-band globals (`4978..4984`) so `main.scm` `varSpace` remains frozen and existing savegames stay 100% compatible.

---

## 1. Existing World Hooks & Prerequisite Cleanup

- **Existing Setup in [`threads/INIT.txt`](../threads/INIT.txt):**
  - Upon completing the intro (*"Nowhere Like Home..."*), `$CarDealerBlip` (`RadarSprite.Tony`) spawns at `(1233.78, -129.02, 15.05)` alongside `'TOMMY'` (*"If you need another car, Tommy's in Harwood has some inventory in stock."*).
  - [`utils/vehicles.txt`](../utils/vehicles.txt) parks `#BANSHEE` inside the west display bay (`1225.53, -130.73, 14.52`, yaw `0°`) and `#CHEETAH` in the east bay (`1243.45, -129.20, 14.63`, unlocked via `'TOMMY2'` pager after [`threads/alley.txt`](../threads/alley.txt)).
- **Placeholder Cleanup:**
  - The temporary `'FUCKOFF'` proximity warning at `(1233.78, -129.02, 15.05)` in [`threads/coords.txt`](../threads/coords.txt) has been removed so the showroom threshold stays clean for the side-mission trigger sphere.

---

## 2. Showroom Geometry (`industNE.ipl` & `industNE.col`)

Verified against [`data/maps/industne/INDUSTNE.IPL`](../data/maps/industne/INDUSTNE.IPL) and `data/maps/industne/industNE.col`:

| Spot | Model / Surface | World Coords (`X, Y, Z`) | COL Floor `Z` | Role |
| ---- | --------------- | ------------------------ | ------------- | ---- |
| **Dealership Desk / Trigger** | `usdcrdlrbuild01` / `ind_land037` | `1233.78, -129.02, 13.94` | `13.933` | On-foot persistent sphere (`radius 1.5`, flag `False`) matching `$CarDealerBlip` |
| **West Showroom Bay** | `usdcrdlrbuild01` interior | `1225.53, -130.73, 14.52` | `13.933` | Existing `$BansheeGen` showcase slot |
| **East Showroom Bay** | `usdcrdlrbuild01` interior | `1243.45, -129.20, 14.63` | `13.933` | Existing `$CheetahGen` showcase slot (`alley.txt` unlock) |
| **West Forecourt Stall** | Flat apron outside glass (`Y = -112`) | `1222.00, -112.00, 13.94` | `13.933` | Outbound delivery / test-drive spawn bay (yaw `0°` facing street) |
| **Center Intake Stall** | Flat apron outside glass (`Y = -112`) | `1233.00, -112.00, 13.94` | `13.933` | Repo drop-off & import trade-in return bay (persistent sphere `radius 3.0`) |
| **Lot Exit Ramp** | `ind_land037` north apron | `1215.00, -75.00, 10.56` | `10.557` | Curb transition onto Harwood Ave (`Z = 10.56 m`) |

---

## 3. Core Gameplay Structure (3 Contract Types, 10 Deals + Endless Broker Mode)

With bridge lockdowns (`$BarrierIND`, `$BarrierCOM`) throttling normal traffic and legitimate buyers nervous to cross checkpoints, Tommy runs an off-the-books brokerage out of Capital Autos. Stepping into the showroom sphere (`$Intro_Passed == 1`, `$onmission == 0`) launches the next available contract (or cycles between three contract categories):

### Type A — Concierge Delivery & Buyer Test Drives (Outbound)
1. **Clean Concierge Delivery:**
   - A showroom customer bought a prepped vehicle off the floor (`1222.00, -112.00, 13.94`) and wants it delivered across town before a tight deadline with **minimal bodywork damage**.
   - **Condition-Linked Payout:** Starts at `100%` commission (`CarHealth` tracked live via a HUD counter). Every dent/collision reduces the bonus payout proportionally; below `50%` HP the buyer refuses delivery until the player repairs the car at a **Pay 'n' Spray** (`924.0, -361.0` Portland / `381.0, -493.5` Staunton / `-1138.7, 34.7` Shoreside).
2. **Escorted Test Drive (Shotgun Buyer):**
   - An eccentric buyer climbs into the passenger seat (`Char.CreateAsPassenger`) and asks Toni/Zoey to run a **thrill/handling loop** through marked street checkpoints within a target timer while keeping the chassis intact.
   - Reaching high speed without crashing fills a **Buyer Satisfaction** bonus; flipping, dunking, or smashing below `40%` HP makes the buyer bail out (`MISFAIL`).

### Type B — Financed Repossession ("No-Pay Repo") (Inbound)
- Delinquent buyers stopped making payments to Tommy. Drive to their last known hangout/curb, steal back the financed vehicle, and park it inside Capital Autos' **Center Intake Stall** (`1233.00, -112.00, 13.94`).
- **Escalation Variants:**
  - *Parked & Guarded:* Vehicle sits outside a diner, tenement, or construction yard with 1–3 armed bodyguards (`#BAT` / `#COLT45` / `#UZI`) who aggro once the doors are popped.
  - *Rolling Repo:* Buyer is cruising on-road (`Car.SetCruiseSpeed`, `CarMission.Cruise`) and panics/flees when bumped or hijacked, forcing a chase before returning the car intact.

### Type C — Curated Showroom Acquisition (Import / Trade-In Board)
- Unlocked after completing the first 3 deals (`$CarSalesDone >= 3`). Tommy posts a **Wanted Stock List** of clean street/gang vehicles needed for showroom floor rotation.
- **Island-Aware Generation:** Requests only pick models guaranteed to spawn on currently unlocked islands (`$BarrierIND`, `$BarrierCOM`):
  - **Act 1 (Portland Unlocked):** `#KURUMA`, `#STALLION`, `#IDAHO`, `#BOBCAT`, `#SENTINEL`, `#BFINJECT` (Portland Beach / Harwood).
  - **Act 2 (`$BarrierIND == 0`):** `#YAKUZA`, `#STINGER`, `#CHEETAH`, `#INFERNUS`, `#STRETCH`, `#ESPERANT`.
  - **Act 3 (`$BarrierCOM == 0`):** `#LANDSTAL` (Cedar Grove / Dam), `#DIABLOS`, `#YARDIE`, `#BANSHEE`, `#CARTEL`.
- Driving any matching model into the **Center Intake Stall** (`1233.00, -112.00, 13.94`) while in freeroam (or during an active Acquisition request) sells it on the spot for `Base Value × Condition %`, removing the vehicle cleanly (`Fade.Out` brief swap / `Car.Delete`) without blocking Pay 'n' Spray or mission triggers.

---

## 4. Escalating 10-Contract Progression Ladder

Each completed contract advances `$CarSalesDone` (`0 -> 10`), scales commission rewards, and unlocks deals in newly opened boroughs:

| Deal | Tier | Contract Type | Vehicle | Pickup / Route Area (COL-Verified Z Reference) | Island Gate | Base Pay (+ Clean Bonus) |
| ---- | ---- | ------------- | ------- | ---------------------------------------------- | ----------- | ------------------------ |
| **1** | Runner | Clean Delivery | `#STALLION` | Capital Autos -> **Greasy Joe's Diner** (`881.80, -1011.60, 4.11`) | Portland | `\$1,500` (`+\$500`) |
| **2** | Runner | Parked Repo | `#KURUMA` | **Saint Mark's Bistro curb** (`1335.20, -254.84, 49.63`) -> Showroom | Portland | `\$2,000` (`+\$500`) |
| **3** | Runner | Test Drive | `#BANSHEE` | Harwood -> **Chinatown (`1024.46, -484.75, 13.93`) -> Red Light (`946.00, -481.25, 13.93`)** -> Showroom | Portland | `\$2,500` (`+\$750`) |
| **4** | Closer | Rolling Repo | `#MAFIA` | **Trenton / Portland Harbor loop** (`1274.50, -954.00, 13.93`) -> Showroom (2 Mafia guards) | Portland | `\$3,500` (`+\$1,000`) |
| **5** | Closer | Clean Delivery | `#STINGER` | Capital Autos -> **Newport Condo** (`513.55, -627.24, 15.60`) | `$BarrierIND == 0` | `\$4,500` (`+\$1,250`) |
| **6** | Closer | Armed Repo | `#YAKUZA` | **Liberty Memorial Coliseum Lot** (`~-100.0, -90.0, 15.13`) -> Showroom | `$BarrierIND == 0` | `\$5,500` (`+\$1,500`) |
| **7** | Closer | Test Drive | `#CHEETAH` | Showroom -> **Callahan Bridge -> Belleville Park (`-103.19, -441.43, 14.98`) -> Torrington (`245.59, -1207.57, 25.63`)** | `$BarrierIND == 0` | `\$6,500` (`+\$2,000`) |
| **8** | Broker | Repo Intercept | `#INFERNUS` | **Fort Staunton Construction Yard** (`399.76, -279.55, 20.21`) -> Showroom (3 guards + 2★ LCPD) | `$BarrierIND == 0` | `\$8,000` (`+\$2,500`) |
| **9** | Broker | VIP Delivery | `#STRETCH` | Capital Autos -> **Cedar Grove Mansion Driveway** (`-380.67, 295.00, 61.92`) (tight time + 0-crash bonus) | `$BarrierCOM == 0` | `\$10,000` (`+\$3,500`) |
| **10** | Broker | Exotic Repo Finale | `#INFERNUS` | **Francis Intl Terminal / Pike Creek** (`-1069.20, -106.13, 42.64`) -> Lift Bridge ambush -> Showroom | `$BarrierCOM == 0` | `\$15,000` (`+\$5,000`) |

- **Gate Handling Before Staunton / Shoreside Unlock:** If the player clears Deal 4 while `$BarrierIND == 1` (or Deal 8 while `$BarrierCOM == 1`), Tommy prints a help prompt (*"Cross-island contracts will open once the bridges are clear — check the Acquisition Board or replay Portland runs in the meantime."*) and offers randomized **Portland / unlocked-island Acquisition & Delivery side-runs** until the next island unlocks.

---

## 5. Dealership Mastery Rewards

- **After Deal 3 (Showroom Acquisition Unlocked):**
  - **Intake Appraisal Bay** (`1233.00, -112.00, 13.94`) goes live for Tommy's Wanted Stock List and awards free showroom touch-up repairs whenever delivering a requested vehicle.
- **After Deal 6 (Closer Tier):**
  - Unlocks a bonus **`#STINGER` CarGenerator** on the flat west apron (`1222.00, -112.00, 13.94`, heading `0°`) protected by a one-time CLEO global so existing saves get it immediately.
- **After Deal 10 (Capital Autos Partner — 100% Dealership Cleared):**
  - **Passive Commission Pickup (`$4,000` cap):** Periodically accrues dealership profit inside [`threads/carsales.txt`](../threads/carsales.txt) via a `#PICKUP` money icon at the Capital Autos showroom desk (`1233.78, -129.02, 15.05`), plus repeatable randomized cross-city VIP deliveries & repo contracts whenever the player re-enters the showroom sphere.

---

## 6. Technical Architecture & Project Rules Compliance

1. **Savegame Compatibility (CLEO-Only):**
   - **Never modify `main.txt` or `utils/vehicles.txt`** (per repo `AGENTS.md`). All scripts live in `threads/carsales.txt` (`carsales.cs`, compiled & packaged in [`scripts/build.ts`](../scripts/build.ts)) and `threads/carsales_m.txt` (`carsales_m.cm`, streamed on demand via `stream_custom_script`).
   - Pin CLEO-only globals in the free `4978..4984` band (leaving `4900..4905`, `4906..4970`, `4977`, `4985`, `4986`, `4990..4996` untouched):
     - `Alloc($CarSalesDone, 4978)` — completed contract ladder (`0..10`)
     - `Alloc($OnCarSales, 4979)` — active flag (`0/1`)
     - `Alloc($CarSalesListMask, 4980)` — bitmask of Wanted Stock vehicles delivered (`0..1023`)
     - `Alloc($CarSalesCashReady, 4981)` — partner pickup balance (`0..4000`)
     - `Alloc($CarSalesStingerGen, 4982)` & `Alloc($CarSalesStingerSpawned, 4983)` — Deal 6 reward vehicle
2. **Persistent Spheres Only (Zero Flicker):**
   - Always pass `False` to `Player.LocateOnFoot3D` / `Player.LocateAnyMeans3D`, manage visible markers exclusively via `Sphere.Create(...)` and `Sphere.Remove(...)`, and clean up all blips, spheres, passengers, and HUD counters on both pass and fail.
3. **Contact Blip & Mission Coordination:**
   - [`threads/INIT.txt`](../threads/INIT.txt) creates `$CarDealerBlip` (`5034`) after `'TOMMY'`. `carsales.cs` preserves `$CarDealerBlip`, hides the showroom sphere while `$onmission == 1`, and checks `Player.CanStartMission($player)` before starting.
   - Ensure `threads/carsales.txt` waits for `Player.IsPlaying($player)`, `not Camera.GetFadingStatus()`, and `Game.HasSaveGameFinished()` on load before placing the showroom sphere or profit pickup.
4. **Cutscene Heading & Facing Lock:**
   - When Tommy (`#SPECIAL04` / `#MALE02` or custom showroom clerk model) greets Toni/Zoey in Deal 1 / Deal 10 cutscenes, clear ped objectives (`Char.SetObjNoObj`), apply `Char.SetHeading` across `wait 0`, call `Char.SetObjWaitOnFoot`, and call `Char.TurnToFacePlayer(npc, $player)` so actors never drift away mid-fade.
5. **Strings & HUD Formatting (`data/CLEO/strings.fxt`):**
   - Always use **`~w~`** (never `~s~`) to reset text color to white.
   - Add dedicated keys (`CSAL_GO`, `CSAL_DLV`, `CSAL_REP`, `CSAL_TST`, `CSAL_DMG`, `CSAL_FIX`, `CSAL_PAS`, `CSAL_GAT`, `CSAL_ACQ`, `CSAL_REV`) to [`data/CLEO/strings.fxt`](../data/CLEO/strings.fxt).
6. **`TrafficLaw.asi` Compatibility:**
   - While `$onmission == 1`, [`plugins/TrafficLaw/TrafficLaw.cpp`](../plugins/TrafficLaw/TrafficLaw.cpp) automatically suspends post-endgame speeding/red-light citations so high-speed test drives and repo chases remain unpenalized by endgame traffic cameras.
