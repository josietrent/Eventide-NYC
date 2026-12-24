# Complete Pedestrian Visual & Change Reference (_Eventide III_)

Full audit of all **78** named pedestrian models in GTA III (`default.ide` `peds` section, excluding `null` / `special01..04`):
- **Male Pedestrians (`52`):** [`peds_male.png`](peds_male.png)
- **Female Pedestrians (`26`):** [`peds_female.png`](peds_female.png)
- **Changed vs Vanilla Comparison (`43` modified):** [`peds_changes.png`](peds_changes.png)

*(Green border = modified or repurposed in Eventide III; grey border = vanilla.)*

---

## 1. Summary of Eventide III Pedestrian Changes (`43` total)

| Category | Models | Count | Source / Notes |
| :--- | :--- | :---: | :--- |
| **Taxi Driver Skeleton** | `taxi_d` (`8`) | 1 | [`scripts/build-skeleton-peds.ts`](../scripts/build-skeleton-peds.ts) — White-bone walking skeleton (no flesh/clothes; blood particles & death blood pools suppressed in [`plugins/Graffiti/Graffiti.cpp`](../plugins/Graffiti/Graffiti.cpp)) |
| **Regal Elvish Humanoid** | `male03` (`31`) | 1 | [`scripts/build-elf-peds.ts`](../scripts/build-elf-peds.ts) — Tall slender elf (`~1.84m`), no baseball cap, moon-silver hair, pointed ears, plum-charcoal velvet coat |
| **Reinhardt (Diablos Leader)** | `gang05` (`14`) | 1 | [`scripts/build-reinhardt-skin.ts`](../scripts/build-reinhardt-skin.ts) — Redcap goblin reskin (crimson cap, fiery eyes, charcoal Border coat) |
| **Leone Mafia (Black-Court Unseelie)** | `gang01` (`10`), `gang02` (`11`) | 2 | [`scripts/build-gang-peds.ts`](../scripts/build-gang-peds.ts) — Tall ash-pale fae, obsidian/charcoal tailored coats, crimson tie, cold-iron trim, cold amber eyes |
| **Triads (Jade-Court Imps)** | `gang03` (`12`), `gang04` (`13`) | 2 | [`scripts/build-gang-peds.ts`](../scripts/build-gang-peds.ts) — Lean olive-slate fae, dark indigo/slate workwear, jade seams & sash, wrist wraps, emerald/gold eyes |
| **Diablos (Ember-Fae Redcap)** | `gang06` (`15`) | 1 | [`scripts/build-gang-peds.ts`](../scripts/build-gang-peds.ts) — Athletic soot-ruddy fae, black leather jacket, blood-red bandana/hood, ember-orange eyes |
| **Yakuza (Kitsune / Blade-Court Fae)** | `gang07` (`16`), `gang08` (`17`) | 2 | [`scripts/build-gang-peds.ts`](../scripts/build-gang-peds.ts) — Porcelain/dusk fae, elongated fox-ears + horn ridges, black/navy suit, cyan/silver lapels, ink markings |
| **Yardies (Bog-Sprites / Pooka)** | `gang09` (`18`), `gang10` (`19`) | 2 | [`scripts/build-gang-peds.ts`](../scripts/build-gang-peds.ts) — Bronze/bark fae, thick locs, wide pointed ears, forest-green/gold/charcoal/rust layers, bone accents |
| **Colombian Cartel (Dusk-Court / Spriggan)** | `gang11` (`20`), `gang12` (`21`) | 2 | [`scripts/build-gang-peds.ts`](../scripts/build-gang-peds.ts) — Broad olive/grey-tan fae, notched ears, olive-drab/tan/slate tactical jacket & black harness, pale-amber eyes |
| **Hobo Goblins** | `scum_man` (`55`), `scum_wom` (`56`) | 2 | [`scripts/build-goblin-peds.ts`](../scripts/build-goblin-peds.ts) — Short `RwFrame` rig (`~1.35m`), ashen grey skin, pointed ears, beady black eyes, toothy smile, tattered dark rags (`scum_wom` adds dirty white apron) |
| **Elven-Eared Civilians (Reverted)** | `male02`, `fatmale01`, `p_man1`, `ct_man1`, `li_man1`, `docker1`, `worker1`, `b_man1`, `b_man3`, `st_man`, `fan_man1`, `const1`, `stud_man`, `female02`, `fatfemale01`, `p_wom1`, `ct_wom1`, `li_wom1`, `b_wom1`, `b_wom3`, `st_wom`, `hos_wom`, `shopper1`, `stud_wom` | 24 | [`scripts/build-goblin-peds.ts`](../scripts/build-goblin-peds.ts) — Reverted to vanilla GTA III `.txd` & `.dff` with pointed elven ears added to `Shead` |
| **Woodland Dryad Nymph** | `prostitute` (`39`) | 1 | [`scripts/build-nymph-peds.ts`](../scripts/build-nymph-peds.ts) — Olive-bronze moss-tinted skin, auburn/green-streaked hair, glowing amber-emerald eyes, pointed ears, leaf/vine-draped forest-green/russet/gold-leaf garments |
| **Water Naiad Nymph** | `prostitute2` (`40`) | 1 | [`scripts/build-nymph-peds.ts`](../scripts/build-nymph-peds.ts) — Cool pale pearl-blue skin, damp dark-blue/seafoam/silver-blonde hair, glowing pale cyan-silver eyes, pointed ears, draped deep-teal/slate/sea-glass silk & kelp-ribbon garments |
| **Jogger Outfit Pickup** | `li_wom2` (`52`) -> `jogger` | 1 | Extracted to `jogger.dff` / `jogger.txd` (white woman, burgundy sweater, black jogging pants w/ white stripe); equipped via Chinatown Laundromat pickup (`3275`, [`threads/clothes.txt`](../threads/clothes.txt)) |

---

## 2. Male Pedestrians (`52` — [`peds_male.png`](peds_male.png))

| ID | Name | Status | ID | Name | Status |
| :---: | :--- | :--- | :---: | :--- | :--- |
| `1` | `cop` | Vanilla | `31` | `male03` | **ELF** |
| `2` | `swat` | Vanilla | `32` | `fatmale01` | **ELVEN EARS** |
| `3` | `fbi` | Vanilla | `33` | `fatmale02` | Vanilla |
| `4` | `army` | Vanilla | `41` | `p_man1` | **ELVEN EARS** |
| `5` | `medic` | Vanilla | `42` | `p_man2` | Vanilla |
| `6` | `fireman` | Vanilla | `45` | `ct_man1` | **ELVEN EARS** |
| `7` | `male01` | Vanilla | `46` | `ct_man2` | Vanilla |
| `8` | `taxi_d` | **SKELETON** | `49` | `li_man1` | **ELVEN EARS** |
| `9` | `pimp` | Vanilla | `50` | `li_man2` | Vanilla |
| `10` | `gang01` | **BLACK-COURT** | `53` | `docker1` | **ELVEN EARS** |
| `11` | `gang02` | **BLACK-COURT** | `54` | `docker2` | Vanilla |
| `12` | `gang03` | **JADE-COURT** | `55` | `scum_man` | **GOBLIN** |
| `13` | `gang04` | **JADE-COURT** | `57` | `worker1` | **ELVEN EARS** |
| `14` | `gang05` | **REINHARDT** | `58` | `worker2` | Vanilla |
| `15` | `gang06` | **EMBER-FAE** | `59` | `b_man1` | **ELVEN EARS** |
| `16` | `gang07` | **KITSUNE FAE** | `60` | `b_man2` | Vanilla |
| `17` | `gang08` | **KITSUNE FAE** | `61` | `b_man3` | **ELVEN EARS** |
| `18` | `gang09` | **BOG-SPRITE** | `65` | `mod_man` | Vanilla |
| `19` | `gang10` | **BOG-SPRITE** | `67` | `st_man` | **ELVEN EARS** |
| `20` | `gang11` | **DUSK-COURT** | `69` | `fan_man1` | **ELVEN EARS** |
| `21` | `gang12` | **DUSK-COURT** | `70` | `fan_man2` | Vanilla |
| `22` | `gang13` | Vanilla | `72` | `hos_man` | Vanilla |
| `23` | `gang14` | Vanilla | `74` | `const1` | **ELVEN EARS** |
| `24` | `criminal01` | Vanilla | `75` | `const2` | Vanilla |
| `25` | `criminal02` | Vanilla | `79` | `stud_man` | **ELVEN EARS** |
| `30` | `male02` | **ELVEN EARS** | `81` | `cas_man` | Vanilla |

---

## 3. Female Pedestrians (`26` — [`peds_female.png`](peds_female.png))

| ID | Name | Status | ID | Name | Status |
| :---: | :--- | :--- | :---: | :--- | :--- |
| `34` | `female01` | Vanilla | `56` | `scum_wom` | **GOBLIN** |
| `35` | `female02` | **ELVEN EARS** | `62` | `b_wom1` | **ELVEN EARS** |
| `36` | `female03` | Vanilla | `63` | `b_wom2` | Vanilla |
| `37` | `fatfemale01` | **ELVEN EARS** | `64` | `b_wom3` | **ELVEN EARS** |
| `38` | `fatfemale02` | Vanilla | `66` | `mod_wom` | Vanilla |
| `39` | `prostitute` | **DRYAD NYMPH** | `68` | `st_wom` | **ELVEN EARS** |
| `40` | `prostitute2` | **NAIAD NYMPH** | `71` | `fan_wom` | Vanilla |
| `43` | `p_wom1` | **ELVEN EARS** | `73` | `hos_wom` | **ELVEN EARS** |
| `44` | `p_wom2` | Vanilla | `76` | `shopper1` | **ELVEN EARS** |
| `47` | `ct_wom1` | **ELVEN EARS** | `77` | `shopper2` | Vanilla |
| `48` | `ct_wom2` | Vanilla | `78` | `shopper3` | Vanilla |
| `51` | `li_wom1` | **ELVEN EARS** | `80` | `stud_wom` | **ELVEN EARS** |
| `52` | `li_wom2` | **JOGGER** (also packaged as `jogger`) | `82` | `cas_wom` | Vanilla |
