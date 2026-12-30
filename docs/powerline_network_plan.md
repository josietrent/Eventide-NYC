# Liberty City Powerline Network — Implementation Plan (_Eventide III_)

Implementation plan for expanding overhead utility poles and powerlines across **Portland** and **Staunton Island**, and tying both boroughs into **Shoreside Vale's** existing Cochrane Dam / Northern Shoreside transmission network.

---

## 1. Identified Source Model & Existing Network Inventory

The wooden dual-transformer utility pole at `(1134.14, -449.43, 19.97)` (Red Light / St. Mark's border) is **not** a standalone prop—it is baked directly into the tenement block mesh:

| Asset | ID | File / TXD | World Coords (`X, Y, Z`) | Notes |
| --- | --- | --- | --- | --- |
| **`ind_mainten3`** | `473` | `INDUSTNE.ide` / `INDUSTNE.ipl` (`iten`) | `1071.59, -439.31, 26.93` | Contains the wooden dual-transformer pole & `telewire_32` overhead spans at `(1134.14, -449.43, 19.97)` |
| **`indalleytransd`** | `606` | `INDUSTNE.ide` / `INDUSTNE.ipl` (`indalley`) | `1090.73, -398.83, 18.32` | Existing Portland alleyway overhead wire/transformer span |
| **`telepole`..`telepole04`** | `2606`–`2610` | `LANDne.ide` / `LANDne.ipl` (`nipple`) | `-1130..-721, 595..` | Vanilla Shoreside wooden poles (`telewire_32`, `riverplanks_64HV`, `cabintop1`); solid trunk `COL` + lifted `telepole04` wire patched in [`scripts/build-north-shoreside.ts`](../scripts/build-north-shoreside.ts) |
| **`nshore_pylon`** | `3180` | `generic.IDE` / `landne.ipl` | `8` ridge towers (`-985..365`) | Custom `24 m` H-frame transmission tower built in [`scripts/build-north-shoreside.ts`](../scripts/build-north-shoreside.ts) |
| **`nshore_lines` / `b` / `c` / `d`** | `3181`, `3190`–`3192` | `generic.IDE` / `landne.ipl` | Dam Pumphouse (`-1150, 345, 30`) -> Hospital (`365, 1020`) | Procedural 3-phase catenary spans (`telewire_32`) + Pumphouse rooftop gantry (`2391`) |

---

## 2. Asset Architecture (`scripts/build-powerlines.ts`)

Because `ind_mainten3` (`473`) is a full city block, we should extract/build reusable standalone models registered in `data/maps/generic.IDE` and `data/models/coll/generic.col`:

1. **`urban_powerpole` (ID `3280`, `drawDist = 200`):**
   - Extract the wooden pole, double crossarms, ceramic insulators, and dual cylindrical transformers from `ind_mainten3.dff` (centered at `(0, 0, 0)` at ground base, with `~8.5–9.5 m` crossarm height), or build a clean matching DFF using `telewire_32` / `riverplanks_64HV` / `cabintop1` / transformer textures.
   - Add a slim cylinder/box trunk collision (`radius ~0.22 m`) in `data/models/coll/generic.col` so poles are solid without blocking sidewalks.
2. **Variant Pole Without Transformers (`urban_powerpole_plain`, ID `3281`, `drawDist = 200`):**
   - Lighter single-crossarm pole for mid-block spans so not every pole carries twin transformers.
3. **Procedural Catenary Wire Spans (`pwr_wire_*` or per-district wire chunks, `drawDist = 180`):**
   - Reuse the `nshore_lines` catenary generator pattern from [`scripts/build-north-shoreside.ts`](../scripts/build-north-shoreside.ts): sample each pole's crossarm insulator world positions, generate drooping 3-wire `telewire_32` spans between consecutive poles, and leave collision empty (no vehicles/aircraft snagging on thin wires).
4. **Transmission River-Crossing Pylons (`pwr_crossing_pylon`, ID `3282`, `drawDist = 299`):**
   - Tall (`24–30 m`) steel/wood H-frame or lattice variant of `nshore_pylon` for the Portland–Staunton and Staunton–Shoreside water crossings so spans clear bridge decks and shipping channels.

---

## 3. Borough Rollout Plan

### Phase 1 — Portland Distribution Network (`INDUSTNE`, `INDUSTNW`, `INDUSTSE`, `INDUSTSW`)
- **Anchor:** Tie directly into the existing `ind_mainten3` pole at `(1134.14, -449.43, 19.97)` and `indalleytransd` (`1090.73, -398.83, 18.32`).
- **Primary Loop:**
  - **North:** St. Mark's (`Y = -449`) -> Harwood Fire Station / Capital Autos (`Y ≈ -115`) -> Harwood Junkyard / Substation spur.
  - **South:** Red Light District -> Chinatown (`X ≈ 940..1040`) -> Trenton (`X ≈ 1150..1275`) -> Atlantic Quays / Callahan Point (`Y ≈ -1010..-1100`).
  - **Feeder to Staunton:** Run a heavy line south/west to the east abutment of **Callahan Bridge** (`X ≈ 750, Y ≈ -930`), stepping up to a river-crossing pylon.
- **Clearance Rules:**
  - Place poles strictly on sidewalk curbs (never in roadway lanes), verified against `INDUST*.col` ground `Z`.
  - Keep all overhead wires clear of the **Portland El-Train** elevated tracks (`Z > ~26 m` where crossing trackways, or route under/around track girders).

### Phase 2 — Staunton Island Distribution Network (`COMNtop`, `COMNbtm`, `COMSE`, `COMSW`)
- **Inter-Island Feed (Portland -> Staunton):**
  - Pair of `pwr_crossing_pylon` towers flanking **Callahan Bridge** (`X ≈ 740` Portland side -> `X ≈ 520` Newport side, offset south or north of the bridge deck at `Y ≈ -965` or `-895` so wires never clip bridge traffic).
- **Staunton Backbone:**
  - **East–West Trunk:** Newport landing (`X ≈ 520`) -> Belleville Park / City Hall (`X ≈ 100..200`) -> West Shore / Shoreside Lift Bridge approach (`X ≈ -210, Y ≈ -590`).
  - **North Branch:** Newport -> Fort Staunton -> Liberty Campus / Rockford Hospital (`Y ≈ -100..100`).
  - **South Branch:** Torrington (`Y ≈ -1100..-1250`) -> Bedford Point (`X ≈ 40..260`).
- **Style Note:** Keep taller skyscraper blocks (Bedford Point / Torrington) using alley/back-street pole runs where appropriate, matching NYC's outer-borough vs. midtown feel.

### Phase 3 — Shoreside Vale Tie-In (`LANDne`, `LANDsw`)
- **Inter-Island Feed (Staunton -> Shoreside):**
  - Pair of `pwr_crossing_pylon` towers flanking the **Shoreside Lift Bridge** (`X ≈ -215, Y ≈ -625` Staunton side -> `X ≈ -385, Y ≈ -625` Shoreside side, clear of the lift span).
- **Pike Creek -> Dam / Mountain Tie-In:**
  - Run `urban_powerpole` / `nshore_pylon` north through **Pike Creek** (`X ≈ -1050..-1150, Y ≈ -150..250`) along the industrial corridor, stepping up to tie directly into:
    1. **Cochrane Dam Powerhouse (`Pumphouse`, `2391`, `-1150.0, 345.0, 30.0`)** rooftop dead-end gantry (`nshore_linesd`), completing a full 3-borough grid from the Dam out to Portland.
    2. **Cedar Grove / Wichita Gardens (`telepole..telepole04`, `2606..2610`)** via a branch off the Pike Creek / Dam ridge.

---

## 4. Build & Verification Checklist

- [ ] **Generator Script:** Create `scripts/build-powerlines.ts` (hash-cached in `scripts/build.ts`, similar to `build-speed-signs.ts` and `build-north-shoreside.ts`).
- [ ] **Ground `Z` Verification:** Sample actual `.col` ground `Z` at every pole coordinate before writing `.ipl` entries so no pole floats or sinks.
- [ ] **Collision & Clearance Audit:** Verify no pole blocks sidewalks/driveways, no wire clips the Portland El-Train or Callahan/Lift bridges, and `drawDist` prevents mid-air wire pop-in.
- [ ] **Pool / IPL Budget Check:** Confirm total `generic.IDE` and per-sector `.ipl` instance counts stay well within GTA III's streaming limits (batching wire spans per neighborhood block into combined DFF chunks like `nshore_lines` rather than 1 DFF per span).
- [ ] **Build & In-Game Visual Pass:** Run `deno task build` + `deno task install` and inspect key intersections (St. Mark's anchor, Callahan Bridge crossing, Newport, Lift Bridge crossing, Pike Creek -> Dam).
