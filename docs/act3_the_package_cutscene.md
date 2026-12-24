# Act 3 Finale Cutscene Design: "The Package" (_Eventide III_)

## 1. Narrative Purpose & Tone

This cutscene is the **cornerstone of Act 3** in _Eventide III_. It dramatizes why **King Meran** turns his back on the core group and abandons **The Eventide** altogether:

- **The Setup ([_Book One_](Book%20One.rtf)):** Following Toni's coma, Meran grows withdrawn while the castle's protective warmth begins to curdle.
- **The Breaking Point ([_Book Two_, Chapter 8](Enbenite%20-%20Book%20Two_Turning_Darkness_Into_Light.rtf)):** During the Throne Room meeting, black Ichor drips from the Great Hall ceiling onto deadened Korvus tapestries. Reinhardt mocks the decay, and Zoey channels Persephone's cold violet shadow—extinguishing the sconces and declaring that _"the foundation is rotting beneath your feet."_
- **Meran's Perspective:** Spiteful and disillusioned by what Persephone has done to his home, Meran decides to leave—setting the stage for the Act 3 Mind Palace Climax in **The Asylum** on North Shoreside's plateau ([`shoreside_plan.md`](shoreside_plan.md)).

### Storytelling Rule: Show, Don't Tell
- **Zero `strings.fxt` dialogue subtitles.** Nothing competes with the track.
- Narrative meaning is carried strictly through **character blocking**, **environmental rot**, **lighting/color shifts**, and the **lyrics and dynamics** of A Perfect Circle's _"The Package"_.

---

## 2. Audio Edit (`audio/EC/the_package_act3.mp3`)

- **Target Runtime:** **~4:00 (`240 s`)** targeted edit of the main body (trimmed from `9:23` so the slow-burn tension lands without losing player engagement), followed by the **driving outro from `6:28` looped for ~1 minute** (`~60 s`) over the closing sequence, after which **the rest of the track plays out as the credits roll**.
- **Structure:** Preserves four distinct musical phases plus the credits tail:
  1. **The Poisoned Nest & Deteriorating Bond (`0:00 – ~1:10`)** — Sparse, paranoid bass/percussion, drums entering (`~0:32` in original), and first hushed vocal entry (`~0:45` — *"don't need another friend"*).
  2. **The Quiet Rot & Feeding the Monster (`~1:10 – ~2:15`)** — Tightening rhythm and layered tension, peaking on *"Time to feed the monster"* (`~1:57` in original).
  3. **The Eruption (`~2:15 – ~3:15`)** — Full heavy guitars and vocal fury.
  4. **The Departure & Ichor Subsumption (`~3:15 – ~4:15+` -> Credits)** — Driving outro from `6:28` looped for ~1 minute across the closing montage and cross-realm cuts, then letting the remainder of the track play out over the credits.

---

## 3. Technical Architecture (`main.scm` + `cuts.img` + Off-Map Sets)

Because this is the Act 3 finale, **`main.scm` edits are permitted**, unlocking GTA III's native `CCutsceneMgr` pipeline alongside Ghost-Town-style off-map geometry:

1. **Custom-Boned Cutscene Rigs (`cuts.img`):**
   - Build dedicated `HAnim` bone-weighted cutscene `.dff` models (`CS_MERAN`, `CS_ZOEY`, `CS_MARIE`, `CS_REINHARDT`, `CS_YURI`) with articulated hands/fingers, expressive head/spine posture, and coat/hair/gown bones driven by custom `.ifp` animation tracks and `.dat` camera scripts.
   - Reference appearance specs in [`character_skins.md`](character_skins.md) (especially **King Meran**'s `frankie` blueprint: gem-encrusted black leather coat with rolled sleeves, scarred forearms, open-collar white linen shirt, moon-silver hair past his shoulders, cerulean left eye, scarred split green/amethyst right eye, and pointed elf ears).
2. **4 Unreachable Off-Map Castle Sets (Ghost-Town Style):**
   - Generated as enclosed static `Building` + `COL` + `TXD` meshes (via a TypeScript pipeline script such as `scripts/build-eventide-castle.ts`) and registered in [`data/maps/generic.IDE`](../data/maps/generic.IDE) / `generic.ipl` with `LOD` omitted so they only stream when the camera jumps to them.
   - Placed in an unreachable off-map sector within GTA III's `±2000` grid (e.g., beneath/beyond North Shoreside near the Ghost Town).
   - **Baked Vertex Prelighting:** Each room carries its own static lighting mood (cold grey/violet shadows, harsh white flare states, guttering warm-to-sickly candlelight) independent of Liberty City's outdoor sun.
3. **Cross-Realm Jump Cuts:**
   - Camera `.dat` tracks and `Streaming.LoadScene` pre-warms cut cleanly between the 4 Eventide castle interiors, **lightning-storm Shoreside Vale** landmarks (the fog motif is abandoned as of Act 2), a **busted-up King of the Frosties**, **North Shoreside's Asylum plateau**, and **Toni's perspective render of The Eventide and Earth merging**.

---

## 4. The Four Castle Locations

| Location | Visual Rot & Key Props | Narrative Role in Cutscene |
| --- | --- | --- |
| **1. The Dining Hall** | Long banquet table, tarnished place settings, guttering candles, creeping black Ichor stains along the stone wainscoting. | Establishes the hollow emptiness of what used to be Meran's warm court. |
| **2. Meran's Bedroom** | Cracked stonework weeping Ichor near the hearth/mirror, Meran's coat/pack, dim silver-blue light. | Intimate space where Meran's quiet spite hardens into the decision to leave. |
| **3. Zoey's Bedchamber** | High-canopy bed, scorched/shattered glass or ash remnants, faint violet shadow residue clinging to the walls. | Shows Persephone's parasitism inside Meran's own walls—the rot at the source. |
| **4. The Throne Room** | Vaulted Great Hall, raised stone dais & throne, Council pews, iron sconces, weeping Korvus tapestries, pooling Ichor. | The public breaking point: Reinhardt's mockery, Zoey's violet-to-white-fire display, and Meran's final estrangement. |

---

## 5. Beat-by-Beat Visual & Musical Arc (`~4:00` + `~1:00` Looped `6:28` Outro -> Credits)

### Phase 1 (`0:00 – ~1:10`) — The Poisoned Nest & Deteriorating Bond
- **Opening Shots (Castle Interiors):**
  - **Zoey's Bedchamber:** Tight framing on scorched ash and faint violet light pulsing across the stone; Zoey and Marie stand apart in stiff, high-collared formal wear, the air between them taut and bruised.
  - **The Throne Room:** Meran sits on the throne, brow furrowed. To his left, Yuri watches with a faint smirk; near the front pews, Reinhardt lounges forward, grinning up at the ceiling where black Ichor drips onto the floor.
- **Drums (`~0:32` orig.) -> First Lyric (`~0:45` orig.):**
  - As Maynard's lyrics about *not needing another friend* land (mirroring Meran and Toni's deteriorating relationship), **jump cut to a violent lightning storm** (no miasma fog—the fog motif is abandoned as of Act 2) and cut directly to a **render of Toni's perspective of The Eventide and Earth merging**.

### Phase 2 (`~1:10 – ~2:15`) — The Quiet Rot & Feeding the Monster
- **Jump Cut (The Dining Hall):** Slow glide down the empty banquet table—tarnished silver, candles guttering, black Ichor beading along the stone wainscoting.
- **Jump Cut (Meran's Bedroom):** Meran stands motionless by a mirror/hearth, fingers brushing dark Ichor seeping through the masonry. His posture is rigid, jaw set—quietly taking inventory of the decay.
- **`~1:57` (Original Track Cue — *"Time to feed the monster"*):**
  - Sharp jump cut to a **busted-up version of King of the Frosties**—broken windows, dark/ruined interior, and **the Zoey thing tossing pennies into the fryers**.
- **Intercuts:** Rapid 1–2 second flashes back to **The Throne Room** pews as the rhythm tightens.

### Phase 3 (`~2:15 – ~3:15`) — The Throne Room Rupture _(The Eruption)_
- **Synced to the Song's Heavy Surge:**
  - Reinhardt rises, gesturing upward at the dripping Ichor with a mocking laugh.
  - Zoey surges forward onto the dais edge, projecting Persephone's dark current—the iron sconces flicker out into suffocating blackness, lit only by a harsh **violet glow** from her palm.
  - On the vocal peak, Zoey drops her hand: the sconces flare back in blinding, cold **white light** as the Council flinches.
  - **Reaction Shot:** Close-up on Meran's face—shock hardening into cold, unmistakable **spite**. He isn't looking at Reinhardt; he's looking at what his home has become.

### Phase 4 (`~3:15 – ~4:15+` -> Credits) — The Departure & Ichor Subsumption _(6:28 Outro Looped ~1 Min)_
- **Meran's Departure:** Meran pulls his black leather coat on, walks out the doors to the **Main Hall**, and **slips through one of the cracks between the realms** without looking back.
- **Cross-Realm Decay Montage:**
  - **The Dining Hall** — last candle snuffs out in black smoke.
  - **Zoey's Bedchamber** — empty, cold, violet-stained.
  - **The Throne Room** — completely silent, the throne abandoned, Ichor dripping down the dais.
- **Closing Shots (1–2s Back-and-Forth Cuts):**
  - Rapid 1–2 second cuts back and forth between the **black Ichor subsuming the Castle**—showing the **goblins Zoey talked to dying/drowning in its viscous depths**—and **North Shoreside's Asylum plateau**.
  - **Final Shot:** Cut to the **Castle's spires rising down toward the space where The Asylum is**, just as they do in Toni's Mind Palace—then **let the rest of the track play out as the credits roll**.
