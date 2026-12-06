# Seasonal Changes — Foliage, Particles & Story Time Progression

Design notes and implementation plan for showing the passage of 2012 across _Eventide III_'s three acts—moving from sweltering summer in Portland through late summer in Staunton Island into **early-to-peak autumn by the time the player reaches Shoreside Vale**—without rewriting the RenderWare engine, tinting the whole screen via heavy `timecyc.dat` color grading, or breaking `main.scm` savegame compatibility.

---

## 1. Visual Goal & Technical Constraints

- **Narrative Arc (2012):** Opening in mid-summer heat (matching WKWS's broken studio A/C jokes in Portland) and progressing organically across island unlocks so arriving in Upstate / Shoreside Vale greets the player with turning maples, oaks, crisp contrast against evergreens, and autumn leaves blowing across the asphalt.
- **Why Not Heavy `timecyc.dat` Edits:** Pushing ambient/directional RGB warm in `timecyc.dat` washes buildings, asphalt, cars, and pedestrian skins in an artificial orange filter. Updating actual foliage/particle textures keeps concrete, steel, skyboxes, and vehicles true-to-life while letting leaves pop naturally against grey autumn skies and mountain fog.
- **Why Runtime Swapping Over Static Replacement:** Vanilla GTA III statically loads `trees.txd`, `trees2.txd`, island LOD TXDs, and `particle.txd`. Editing them statically can only represent one season across the entire playthrough. Instead, a small ASI plugin can swap loaded `RwTexture::raster` pointers in memory based on story progression globals.
- **Savegame Compatibility (`main.scm` Frozen):** Season tracking and asset swaps must live strictly in CLEO (`threads/` using the [`utils/act2_globals.txt`](../utils/act2_globals.txt) `4906..4999` band) and an ASI plugin (`plugins/`), never adding variables or spawns to [`main.txt`](../main.txt).

---

## 2. Verified GTA III Asset Audit

Verified against the active `$GTA3` installation's `.ide`, `.ipl`, `.cfg`, and `.txd` files:

### Evergreen Foliage (No Edits Needed)
- **`pinetrees.txd`:** Contains `pinelo128` (`pinelo128a`), `BoardsPaint_white64HV`, `treebush_64HV`, and `treebase_64H`.
- **Usage (`generic.ide` IDs `1431..1437`):** `vegclubtree01..03`, `condotree01`, `pinetree_wide`, `pinetree_narrow`, and `vegpathtree` (`22` instances in `industNE.ipl`, `32` in `landne.ipl`).
- **Takeaway:** **Evergreen pines require zero seasonal edits.** Keeping Upstate and coastal conifers rich dark green makes fiery orange, gold, and crimson deciduous canopies stand out far more convincingly than turning every tree in the game orange.
- **Understory Ferns (`vege.txd`):** `temppart.ide` `380` (`iten_fern01`) uses `treebase_64H` and `treebush_64HV`; can also remain unchanged (or subtly muted in Stage 4).

### Deciduous Close Canopies (`trees2.txd` & `trees.txd`)
- **`trees2.txd` (Only `3` Canopy Pairs):**
  - `newtreea128` / `newtreea128a`
  - `newtreeb256` / `newtreeb256a`
  - `newtreed256` / `newtreed256a`
  - Used by all island `treepatch` models across Portland (`industnw.ide`: `6`, `industse.ide`: `2`, `industsw.ide`: `2`), Staunton Island (`comntop.ide`: `9`, `comnbtm.ide`: `5`, `comse.ide`: `7`, `comsw.ide`: `9`), and Shoreside Vale (`landne.ide`: `23`, `landsw.ide`: `22`).
- **`trees.txd` (`veg_tree*` & `veg_bush*`, `generic.ide` `1415..1430`):**
  - Placed citywide (`indust*`: `311` instances, `com*`: `731`, `landne`: `84`, `landsw`: `30`).
  - Leaf diffuse/alpha pairs: `newtreeleaves128` / `newtreeleaves128a` and `newtreeleavesb128` / `newtreeleavesb128a`.
  - Non-foliage textures (`planks02_64HV`, `fencekb_64h` / `fence_opac_64h`, `bark04S64`) **must remain unchanged** so wooden fences and tree trunks never turn orange.

### Distant LOD Canopy TXDs (Seam Prevention)
Matching close canopies without updating their distant LOD textures causes trees to pop from neon summer green to burnt orange as the player approaches. Verified LOD leaf texture names per island:
- **Portland (`indust2.txd`):** `newtreea_lod`, `Newtreeb_lod`, `Newtreed_lod` (plus ground grass textures).
- **Staunton Island (`comlod1.txd` & `comlod2.txd`):**
  - `comlod1.txd`: `newtreea_lod`, `Newtreeb_lod`, `Newtreec_lod`, `Newtreed_lod`, `Newtreee_lod`.
  - `comlod2.txd`: `newtreea_lod`, `Newtreeb_lod`.
- **Shoreside Vale (`suburb2.txd`):** `newtreea_lod`, `Newtreeb_lod`, `Newtreed_lod`, `Shrub_64HVa`.

### Leaf Particles & Wind-Blown Street Litter (`particle.txd` & `particle.cfg`)
- **`$GTA3/models/particle.txd`:** Stores leaf particle sprites `gameleaf01_64` (`gameleaf01_64m`) and `gameleaf02_64` (`gameleaf02_64m`) alongside street rubbish sheets (`newspaper01_64`, `newspaper02_64`).
- **`$GTA3/data/particle.cfg`:** Defines `TREE_LEAVES` (`RGB 64 64 64`). Both falling tree leaves and GTA III's wind-blown street leaf rubbish (`CRubbish`) sample `gameleaf01_64` and `gameleaf02_64`.
- **Takeaway:** Replacing just `gameleaf01_64` and `gameleaf02_64` once Autumn begins immediately turns drifting curb leaves and falling canopy leaves into fallen orange/gold/red leaves—even on bridges and Pike Creek roads—without needing custom particle emitters.

---

## 3. Season Progression Model (`$SeasonStage`)

Rather than tying foliage to wall-clock in-game days (which can advance unpredictably if the player repeatedly saves or idles), derive a monotonic **story stage** stored in the CLEO-only global band (`4906..4999` in [`utils/act2_globals.txt`](../utils/act2_globals.txt)):

| Stage | Season Feel | Visual Signature | Story / Global Trigger |
| ----- | ----------- | ---------------- | ---------------------- |
| **`0`** | **High Summer** | Vanilla lush green canopies & green/tan `gameleaf*` particles | Game start / Portland Act 1 (`$BarrierIND == 1`) |
| **`1`** | **Late Summer** | Slightly drier olive/heat-stressed mid-tones; first yellow tips on `newtreea128` | Portland unlocked/cleared -> Staunton opening (`$BarrierIND == 0`) |
| **`2`** | **Early Transition (September)** | Birch/ash (`newtreea128`, `newtreeleaves128`) shift warm amber-yellow; maples & oaks still green-bronze | Mid-Staunton (`$AsukaMissionDone >= 2` or `$HorticMissionDone >= 1`) |
| **`3`** | **Early Autumn (October)** | Shoreside arrival palette: brilliant golds (`newtreea128`), fiery scarlet/orange maples (`newtreeb256`, `newtreeleavesb128`), warm russet (`newtreed256`); **`gameleaf01_64` / `gameleaf02_64` swap to fallen autumn leaves** | Post-_Bridge Breaker_ (`$BarrierCOM == 0`) |
| **`4`** | **Peak / Late Autumn** | Deep crimson/burnt sienna across `trees` + `trees2` + LODs, subtle grass muting (`indust2` / `suburb2`), bare-edge contrast against untouched `pinetrees.txd` | Late Act 3 / Endgame (`$ENDGAME == 1`, slot `4990`) |

> **Why stagger by texture (`a` / `b` / `d`):** Even in real New England / Upstate New York autumn, species turn at different speeds. Because `trees2.txd` splits canopies across `newtreea128`, `newtreeb256`, and `newtreed256` (and `trees.txd` splits `newtreeleaves128` vs `newtreeleavesb128`), assigning different hues per texture avoids a flat monochrome orange wash and creates dappled patches of gold, crimson, amber, and late green across Cedar Grove and Cochrane Dam hillsides.

---

## 4. Implementation Plan

### Phase 1 — Seasonal Texture Kit & Build Script (`scripts/build-seasons.ts`)
1. Extract vanilla source textures (`trees2.txd`, `trees.txd`, `indust2.txd`, `comlod1.txd`, `comlod2.txd`, `suburb2.txd`, `particle.txd`) as baseline PNGs.
2. Author deterministic HSV/selective-color LUT transforms per stage (`1..4`) for each deciduous leaf diffuse texture—leaving alpha masks (`*a`, `*m`), bark (`bark04S64`), fences (`fencekb_64h`), planks (`planks02_64HV`), and newspapers untouched.
3. Generate Stage `3` & `4` variants of `gameleaf01_64` and `gameleaf02_64` (crisp amber/rust leaf vs deep crimson maple leaf).
4. Package slim override TXDs into `ModLoader/Eventide III/seasons/` (e.g., `trees2_s1.txd`..`trees2_s4.txd`, `trees_s1.txd`..`trees_s4.txd`, `lod_s1.txd`..`lod_s4.txd`, `particle_s3.txd`..`particle_s4.txd`), containing *only* the overridden textures so total footprint stays tiny.

### Phase 2 — CLEO Season State Thread (`threads/season.txt`)
1. Allocate `Alloc($SeasonStage, 4971)` inside `threads/season.txt` (never in [`main.txt`](../main.txt), keeping `main.scm` frozen).
2. On game tick / save-load settle (`Game.HasSaveGameFinished()`), evaluate existing story milestones (`$BarrierIND`, `$AsukaMissionDone`, `$HorticMissionDone`, `$BarrierCOM`, `$ENDGAME`) and advance `$SeasonStage` monotonically (`max(current, computed)`) so progressing backward is impossible, while an optional `.ini` override can force any stage (`0..4`) for screenshot/testing verification.

### Phase 3 — Runtime Raster Swapper (`plugins/SeasonalFoliage/SeasonalFoliage.cpp`)
Reuses the exact GTA III v1.0 `CTxdStore` (`0x5274E0..0x527930`) and `CTheScripts::ScriptSpace` (`0x0074B248`) patterns already proven in [`plugins/MenuLogo/MenuLogo.cpp`](../plugins/MenuLogo/MenuLogo.cpp#L20-L65) and [`plugins/ShortRangeBlips/ShortRangeBlips.cpp`](../plugins/ShortRangeBlips/ShortRangeBlips.cpp#L36-L61):
1. **Load Override Slots Once:** On game boot (`RsGlobal` / post-init), register and load stage override TXDs into spare `CTxdStore` slots and pin them with `CTxdStore::AddRef(slot)` so RenderWare keeps their `RwRaster*` handles resident.
2. **Track Target TXDs & Back Up Vanilla Rasters:** Hook or monitor `CTxdStore::LoadTxd` (`0x5276B0`) and `CTxdStore::RemoveTxd` (`0x527870`) for the target TXDs (`trees2`, `trees`, `indust2`, `comlod1`, `comlod2`, `suburb2`, `particle`). Whenever a target TXD finishes loading, snapshot its original `RwTexture* -> RwRaster*` pointers into a small restore map before touching anything.
3. **Swap `RwTexture::raster` on Stage Change:**
   - When `ScriptSpace[4971]` (`$SeasonStage`) changes—or immediately after a map LOD TXD streams in during island crossing—find matching textures in the loaded target TXD dictionary and point `targetTex->raster = stageOverrideTex->raster`.
   - When returning to stage `0` (e.g., loading an earlier Act 1 save or pressing New Game), restore the backed-up vanilla `RwRaster*`.
4. **Clean Unload Safety (Critical):** Before allowing `CTxdStore::RemoveTxd(slot)` (or shutdown) to destroy a target TXD (such as `indust2`, `comlod1`, `comlod2`, or `suburb2` unloading during island streaming), **always restore the backed-up vanilla `RwRaster*` pointers first**, preventing RenderWare from destroying shared override rasters or double-freeing `RwRaster` memory.

### Phase 4 — Environmental & Narrative Polish (Optional Follow-Ups)
- **Subtle Grass Muting:** Tone down bright neon grass (`Grass_128HV`, `Grass_64HV`, `Grass_dry_64HV` across island ground TXDs) slightly in Stage `3..4` so dry Upstate meadows frame bright autumn trees naturally.
- **Audio & Radio Cross-References:** Coordinate seasonal world state with late-game ambient audio / WKWS bumper blocks so radio complaints shift smoothly from Portland studio summer heat to Upstate mountain fog (`Bug Eyes` weather read).
- **Seasonal Weather Bias (Without Breaking Missions):** Optionally nudge Upstate ambient clear/overcast/fog probabilities via `CWeather`, strictly respecting scripted mission overrides like Miasma Ritual's forced `WeatherType.Foggy`.

---

## 5. Verification Checklist

- [ ] **Act 1 Load (`$SeasonStage == 0`):** Portland trees, close bushes, LODs, and `particle.txd` leaf litter match vanilla lush green.
- [ ] **Act 2 -> Act 3 Transition (`$SeasonStage == 3`):** Unlocking Shoreside Vale after _Bridge Breaker_ (`$BarrierCOM == 0`) immediately shifts Cedar Grove / Cochrane Dam canopies to autumn gold/orange/crimson and switches `CRubbish` street leaves (`gameleaf01_64` / `gameleaf02_64`) to fallen autumn leaves.
- [ ] **Pine Contrast (`pinetrees.txd`):** `vegclubtree*`, `pinetree_wide`, `pinetree_narrow`, and `condotree01` remain lush green beside orange maples.
- [ ] **Trunk & Fence Integrity:** `bark04S64`, `fencekb_64h`, `planks02_64HV`, and `newspaper*` remain un-tinted.
- [ ] **LOD Pop-In Parity:** Flying or driving fast toward Cedar Grove ridges shows matching autumn hues between `suburb2.txd` (`newtree*_lod`) and `trees2.txd` (`newtree*`).
- [ ] **Save / Load & Streaming Stability:** Repeatedly loading Act 1 and Act 3 saves back-to-back and driving across Portland <-> Staunton <-> Shoreside boundaries triggers zero `CTxdStore` leaks or crashes.
