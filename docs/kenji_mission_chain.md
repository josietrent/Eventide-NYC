# Hortic Mission Chain — Act 1 Implementation Reference (_Eventide III_)

Implemented 4-mission Portland arc for **Hortic** (`#SPECIAL01 'RAY'`, using the redesigned `H` icon on `RadarSprite.Kenji` in `models/hud.txd`), unlocked after Louie's Mission 4 ([`threads/smuggle.txt`](../threads/smuggle.txt)).

---

## 1. Story, Actor & Radar Hook Architecture

- **Trigger Point:** [`$KenjiBlip`](../main.txt#L595) at `(1004.42, -49.06, 7.44)` (northern Portland / Harwood, beside Head Radio), unlocked when `$SmuggleMissionDone == 1` via [`:Kenji`](../main.txt#L583) in [`main.txt`](../main.txt).
- **Contact Actor & Radar Sprite:**
  - All Act 1 contact missions (`statue`, `sap`, `ashes`, `bleed`) and Act 2 City Hall contact missions (`hortic1`, `hortic2`, `hortic3`) load `#SPECIAL01 'RAY'` (**Hortic**'s custom 4 ft imp model built by [`scripts/build-hortic-skin.ts`](../scripts/build-hortic-skin.ts)).
  - Both Act 1 ([`main.txt`](../main.txt)) and Act 2 ([`threads/world.txt`](../threads/world.txt), [`threads/hortic.txt`](../threads/hortic.txt)) use `RadarSprite.Kenji`, whose `radar_kenji` 16×16 PAL8 sprite in [`models/hud.txd`](../scripts/build-hud-txd.ts) is redesigned from `K` into a matching **`H`** emblem.
- **World State:** Staunton Island remains sealed by `#INDHELIX_BARRIER` in [`threads/barriers.txt`](../threads/barriers.txt) until Mission 8 clears `$BarrierIND = 0`.
- **Audio Assets:** Streams `audio/EC/miasma.wav` (`play_audio_stream_1channel`) for eerie awakening and bleed-through beats.

---

## 2. Shared Wiring & Progression (`main.txt` + `utils/globals.txt`)

- **Trigger / Unlock Sequence:** Missions 5 -> 6 -> 7 -> 8 (`statue.cm` -> `sap.cm` -> `ashes.cm` -> `bleed.cm`) launch sequentially from [`:Kenji`](../main.txt#L583) after `$SmuggleMissionDone == 1`. Mission 6 (`sap.cm`) enforces the `22:00–04:00` night window (`SAPTIME`).
- **Build Pipeline ([`scripts/build.ts`](../scripts/build.ts)):** Compiles `statue`, `sap`, `ashes`, and `bleed` (`threads/*.txt` -> `CLEO/*.cm`) and builds `data/models/hud.txd` (`buildHudTxd`) -> `modloader/Eventide/models/hud.txd`.
- **Save Slot Mission Titles (`Stat.RegisterMissionPassed` + [`data/CLEO/strings.fxt`](../data/CLEO/strings.fxt)):**
  - `MIS5NAM` -> `"The Living Statue..."` ([`threads/statue.txt`](../threads/statue.txt))
  - `MIS6NAM` -> `"Digging for Sap..."` ([`threads/sap.txt`](../threads/sap.txt))
  - `MIS7NAM` -> `"Ashes to Ashes, Dust to Dust..."` ([`threads/ashes.txt`](../threads/ashes.txt))
  - `MIS8NAM` -> `"The Bleeding Edge..."` ([`threads/bleed.txt`](../threads/bleed.txt))

---

## 3. Implemented 4-Mission Arc (`statue` -> `sap` -> `ashes` -> `bleed`)

### Mission 5 (`statue.cm`): _"The Living Statue..."_ _(Ch. 1 & Ch. 4 — Marie's Catatonia / Supply Convoy)_

- **Actors & Models:** `#SPECIAL01 'RAY'` (Hortic), `#SPECIAL02 'MISTY'` (Marie temporary base placeholder), `#GANG03` ambush thugs, `#PONY` abduction van.
- **Gameplay Loop:**
  1. **Head Radio Roof Briefing:** Hortic warns Toni that Marie is frozen catatonic in the Trenton supply yard (`1142.50, -848.20, 14.85`) while thugs close in (`3:00` urgency timer).
  2. **Hold & Defend:** Protect catatonic Marie (`$MarieHealthBar`, knockback/fire proofs while frozen) against 3 ambushers.
  3. **Dead-Weight Extraction & Mansion Twist:** Pull any car close to haul Marie into the passenger seat and deliver her to Salvatore's Portland Mansion (`1420.69, -183.11, 50.33`). In the patio outro she snaps awake with lost memory (`WeatherType.Foggy` + `miasma.wav`).

---

### Mission 6 (`sap.cm`): _"Digging for Sap..."_ _(Ch. 10 — Hortic & The Midnight Deadline)_

- **Actors & Models:** `#SPECIAL01 'RAY'` (Hortic), `#GANG03` guards (`#COLT45` / `#SHOTGUN` / `#BAT`), 3 `#BRIEFCASE` pickups.
- **Gameplay Loop:**
  1. **Night-Window Briefing (`22:00–04:00`):** On the Head Radio roof, Hortic recounts the Burial Grounds inscription (`SAP1`–`SAP8`); during Toni's `SAP5` line the camera cuts to frame Toni (`$scplayer`), then glides back to Hortic for `SAP6`.
  2. **3 Coastal Sap Caches (`4:00` countdown):** Recover guarded Sap briefcases at Harwood North Coast (`755.53, 140.56, 3.55`), Portland Beach (`1503.22, 20.09, 9.32`), and Callahan Point (`815.44, -1051.81, 14.60`).
  3. **Return to Harwood:** Collecting all 3 shifts the weather (`WeatherType.Rainy` + `miasma.wav`) and directs Toni back to Hortic (`SAP12`) for the roof wrap-up pointing toward the Callahan barrier.

---

### Mission 7 (`ashes.cm`): _"Ashes to Ashes, Dust to Dust..."_ _(Ch. 1 & Ch. 7 — Arson & Cornering Reinhardt)_

- **Actors & Models:** `#SPECIAL01 'RAY'` (Hortic), `#FIRETRUK` at Harwood Fire Station (`1107.50, -69.50, 7.00`), `#GANG05` (Reinhardt), `#GANG06` arsonists.
- **Gameplay Loop:**
  1. **Chinatown Market Square Arson:** Grab the Firetruck from Harwood Fire Station and douse 3 `ScriptFire` blazes in Chinatown Market Square under a `2:00` timer.
  2. **Cornering Reinhardt:** Ambush Reinhardt and his crew at the Portland Harbor Warehouse Yard (`1198.00, -966.00, 14.85`) and beat him down below `60` HP (`$ReinhardtHealthBar`) without killing him to force an interrogation confession linking Meran to the city lockdown.

---

### Mission 8 (`bleed.cm`): _"The Bleeding Edge..."_ _(Portland Finale -> Staunton Unlock)_

- **Actors & Models:** `#SPECIAL01 'RAY'` (Hortic), pre-damaged `#SENTINEL` (`550` HP), `#MAFIA` roadblock cars, `MODEL_ROADBARRIER` (`1349`), `#GANG01` / `#GANG03` defenders.
- **Gameplay Loop:**
  1. **Red Light & Punk Noodles Gauntlet:** Take the beat-up Sentinel below Head Radio (`1011.67, -18.88, 4.00`), punch through the Red Light roadblock (`911.00, -410.52, 13.85`), and wipe out Reinhardt's squad at Punk Noodles (`1038.00, -653.00, 13.90`).
  2. **Callahan Bridge Breach:** Clear the bridge mouth blockade, plant the Sap charge in front of `#INDHELIX_BARRIER`, set `$BarrierIND = 0` to unlock Staunton Island, and race across Callahan Bridge (`130.00, -932.00, 25.00`) to wrap Act 1 (`MIS8NAM`, `+$50,000`).

---

## 4. Side-Notes & Asset Conventions

- **Car Dealer Side-Mission:** `$CarDealerBlip` in [`threads/INIT.txt`](../threads/INIT.txt#L139) intentionally uses `Blip.AddSpriteForContactPoint` (`RadarSprite.Tony`) for the Car Dealer side-mission.
- **Character Rename (_Misty -> Marie_) & Remodels:**
  - Misty is renamed to **Marie** across her introduction mission ([`threads/pistol.txt`](../threads/pistol.txt)) and `statue.txt`.
  - `'RAY'` uses the custom sculpted Hortic `.dff`/`.txd` generated by [`scripts/build-hortic-skin.ts`](../scripts/build-hortic-skin.ts).
