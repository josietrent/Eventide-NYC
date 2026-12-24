# Character Skins & Model Blueprint (_Eventide III_)

Canonical appearance descriptions, folklore references, and GTA III `.dff` / `.txd` slot mappings for _Eventide III_.

---

## 1. Playable Protagonists & Act 1 → Act 2 Perspective Shift

In Act 1 (Portland), the player controls **Toni**. Blowing the Callahan Barrier at the end of Mission 9 ([`threads/bleed.txt`](../threads/bleed.txt)) represents freeing Toni from her coma, transitioning the player perspective to **Zoey** for Act 2 (Staunton Island) onward.

- **In-Engine Swap Mechanism (`0352` / `0353`):** GTA III supports swapping the player's `.dff` + `.txd` model at runtime via `Char.Undress($scplayer, '<MODEL>')` -> `Streaming.LoadAllModelsNow()` -> `Char.Dress($scplayer)` (already used in [`main.txt`](../main.txt#L89-L90)), backed by `$ZoeyActive` (`utils/act2_globals.txt`) so save reloads and Act 2 missions use Zoey's model automatically.
- **Generator Scripts:** Custom meshes and textures for **Toni**, **Zoey**, and **Asuka** are built by [`scripts/build-character-skins.ts`](../scripts/build-character-skins.ts), **Marie** is built by [`scripts/build-marie-skin.ts`](../scripts/build-marie-skin.ts), **Hortic** is built by [`scripts/build-hortic-skin.ts`](../scripts/build-hortic-skin.ts), and **Reinhardt** is built by [`scripts/build-reinhardt-skin.ts`](../scripts/build-reinhardt-skin.ts) (invoked automatically by Step 20 of [`scripts/build.ts`](../scripts/build.ts)), compiled into `.txd`s, and packaged into `dist/Drag-N-Drop.zip`.

### Toni _(Active in Portland — Act 1 Player Slot: `player`)_

- **Description (_Book One_):** Raven-black hair, green irises, and human ears (unlike Zoey's elvish ears). Wore a lime green striped white t-shirt and a pair of black cargo capris. On her feet were a pair of 4-inch high forest green heels—complementing the rest of her ensemble. Per her usual, her face was made-up with black eyeliner, smoky eye-shadow, and black lipstick.
- **GTA III Mapping (`player.dff` / `player.txd` — Implemented):**
  - **Mesh:** High-poly female cutscene rig (`maria.dff` base renamed to root frame `player` with dedicated material names `toni128` / `toni256`), slim symmetrical tucked human female ears, bare lower-arm UVs, and non-overlapping torso/leg/sole UV mapping.
  - **TXD Reskin:** Raven hair, green irises, smoky eyeshadow, winged black eyeliner, black lipstick, silver-and-emerald stud earrings, lime-green striped white short-sleeved tee with crew neckline, bare forearms, black cargo capris with thigh pocket & snap detail, and 4-inch forest green heels.

### Zoey _(Act 2+ Player Slot: `MARIA` — `maria.dff` / `maria.txd`)_

- **Book 1 / Wardrobe Description:** Glossy, shiny dark auburn hair, brilliant cerulean blue irises with noticeably large pupils, and **pointy elvish ears** whose tips visibly poke through her hair. Wears sky blue corduroy pants, a black camisole underneath a forest green short-sleeved satin blouse lined with black lace at the hem, and a jade-encrusted bird pendant on a small chain attached to a black lace choker, paired with matching jade drop earrings.
- **Book 2 Shift:** Switches to utilitarian clothing just before descending into the Medical Wing to pull Toni out of her coma.
- **GTA III Mapping (`maria.dff` / `maria.txd` via `Char.Undress($scplayer, 'MARIA')` — Implemented):**
  - **Mesh:** Custom-sculpted `maria.dff` with protruding pointed elvish ears anchored cleanly to the head side (zero asymmetry offset), bare forearm UVs, and cleanly separated torso/pant/shoe-sole UV mapping.
  - **TXD Reskin:** Dark auburn hair, cerulean blue irises with wide pupils, rose-berry lips, jade drop earrings, contoured black lace choker with silver chain & jade bird pendant, black camisole V-edge, forest green short-sleeved satin blouse with black lace hem trim, finely ribbed sky blue corduroy pants, and dark charcoal shoes.

---

## 2. Active Portland Cast (Priority Reskins)

Currently on the playing field in Portland: **Toni** (above), **Marie**, **Pentor**, and **Reinhardt**.

### Marie _(Active in Portland — `#SPECIAL02` / Mission 2 & 6: `misty`)_

- **Description (_Book One_):** Walked out of her wardrobe wearing a light pink floor-length dress with slightly puffy short sleeves, pleated skirt over a crinoline bell silhouette, and black lace trim brushing the floor, paired with low black strapped heels, blue irises, and lip gloss.
- **GTA III Mapping (`misty.dff` / `misty.txd` via [`scripts/build-marie-skin.ts`](../scripts/build-marie-skin.ts) — Implemented):**
  - **`.dff` Mesh (`misty.dff`):** Sculpted **36-sided × 13-ring pleated crinoline bell skirt** attached seamlessly to `Swaist` (`Z = +0.115m` down to floor-brushing `Z = -0.980m` with 10 vertical gown pleats & inner hem liner, soles grounded at `-0.995m`), 20-sided sculpted **princess puffy short sleeves** + bare upper arms on `supperarml`/`supperarmr`, fitted bodice UV remapping over `storso` & `Smid` (removing bare midriff), slightly slimmed legs inside the crinoline, and clean non-overlapping body UVs across `pros_xmisty` (including `sfootl`/`sfootr`).
  - **TXD (`misty.txd` — `misty128.png` + `pros_xmisty.png`):** 256×256 RGBA textures with warm honey-golden blonde hair & golden-brown eyebrows, sky-blue irises, natural clean eyelid makeup (purple eyeshadow removed), soft rose-pink lip gloss, pearl-and-rose-gold stud earrings, fitted light pink satin bodice with black lace neckline trim, pleated pink crinoline gown with black lace floor hem, puffy short sleeves with black lace cuffs, and low black strapped heels.

### Pentor, an Elf _(Active in Portland — Replaces Louie / `#SPECIAL01`: `luigi`)_

- **Role & Description:** Head cook (beginning as the castle's demure and shy head cook in Book 1, coming into his own in Book 2 while helping free Toni from her coma). A tall elf wearing a crisp white chef's coat, apron, and chef's toque, standing regally with arms crossed behind him.
- **GTA III Mapping (`luigi.dff` / `luigi.txd` — Implemented):**
  - **TXD Reskin:** Crisp white double-breasted chef's coat, white apron ties/straps, pale elven complexion & brows.
  - **`.dff` Mesh:** Sculpted **pointy elf ears** on `luigi.dff` (optional toque/apron silhouette pass later).

### Reinhardt, a Redcap _(Active in Portland — `#GANG05`: `gang05`, Mission 8 [`threads/ashes.txt`](../threads/ashes.txt))_

- **Folklore Appearance (Anglo-Scottish Border Tradition):**
  - **Stature & Build:** Short, stocky, and thickset weathered old goblin/elf with a heavily built frame and immense supernatural strength.
  - **Face & Hair:** Large, glowing fiery-red eyes, prominent razor-sharp teeth, and long grisly grey hair streaming over his shoulders; thin, sinewy hands tipped with sharp talon-like nails.
  - **The Cap:** Signature **crimson / blood-soaked cap or cowl** on his head (traditionally stained in victims' blood along the Borders).
  - **Clothing & Footwear:** Faded, tattered dark coat/tunic over rugged Border garments and heavy **iron-shod / iron-tipped boots** (which belie his impossible speed). Classic accounts also place a pikestaff in his left hand (note: in [`threads/ashes.txt`](../threads/ashes.txt) he wields a `WeaponType.BaseballBat`, keeping hands clear).
- **GTA III Mapping (`gang05.dff` / `gang05.txd` via [`scripts/build-reinhardt-skin.ts`](../scripts/build-reinhardt-skin.ts) — Implemented):**
  - **`.dff` Mesh (`gang05.dff`):** Short, stocky Redcap proportions (`BODY_LEN = 0.77`, `BODY_GIRTH = 0.93`, `HEAD_SCALE = 0.88`, height reduced from `1.755m` to `1.370m` / ~4'6" with `Swaist` adjusted so soles stay grounded at `Z = -0.995m`), barrel-chested `storso`/`Smid` bulk, pointed goblin ears jutting under the cap, six sculpted coarse grisly grey hair locks streaming down over collar & shoulders on `Shead`, and chunkier iron-shod toe silhouettes on `sfootl`/`sfootr`.
  - **TXD (`gang05.txd` / `chico.png`):** Blood-soaked crimson cap/bandana (white paisley removed), large glowing fiery-red eyes with dark pupil slit, furrowed grisly brow, cheek scar, razor-sharp toothy grin, gnarled goblin skin & grey whiskers (gold earring removed), tattered charcoal Border coat (`D` gang crown removed), dark Border trousers, sinewy talon-nailed hands, and riveted gunmetal iron-tipped boots.

---

## 3. Act 2+ / Staunton & Upcoming Cast

### Asuka _(Act 2 — Ruthless AmCo. CEO, Slot: `ASUKA` — `asuka.dff` / `asuka.txd`)_

- **Role & Description ([`staunton_plan.md`](staunton_plan.md)):** Ruthless, hyper-polished **CEO of AmCo.** operating out of the Torrington glass tower (`245.59, -1207.57, 26.67`), overseeing corporate logistics, Enbenite-tainted freight, and Sap pipelines. Wears a sharply tailored midnight-charcoal corporate pinstripe blazer & pencil skirt over a deep plum-violet silk V-neck blouse, accessorized with subtle brass buttons, a gold chain necklace, pearl-gold stud earrings, sheer dark charcoal stockings, glossy black executive heels, sharp winged eyeliner, cool steel-grey irises, and deep burgundy lips.
- **GTA III Mapping (`asuka.dff` / `asuka.txd` — Implemented):**
  - **Mesh:** Remapped `Storso` blazer/lapel cloth UVs onto a dedicated lower-left quadrant (`[0..127, 128..255]`), separated bare neck/collar UVs onto `[136..179, 184..248]`, and unlinked leg UVs from wrist skin onto a dedicated stocking patch (`[140..176, 140..176]`).
  - **TXD Reskin:** Sleek raven hair, winged executive eyeliner over plum eyeshadow, cool steel-grey eyes, burgundy lipstick, gold pearl stud earrings, gold chain necklace, plum-violet silk V-neck blouse, midnight-charcoal pinstripe suit jacket & skirt with satin notched lapels and brass center buttons, sheer dark charcoal stockings, and glossy black executive heels.

### King Meran, an Elf _(Replaces Salvatore: `frankie`)_

- **Description:** Wore an opulent black leather coat with lapels encrusted with various gems, sleeves rolled up to expose his forearms. Beneath the coat, a clean white linen shirt clung to his upper body with the top ties loosened at his collarbone, exposing his hairless chest. Tight tan pants stuffed into sleek black knee-high boots. Left eye has a striking cerulean blue iris; right eye is split vertically by a scar—half pine-green, half amethyst—under a hooded brow bone. Pointy angular elf ears; hair as silver as a full moon, lustrous and falling past his shoulders. Forearms bear short faint scars alongside longer, pronounced combat scars.
- **GTA III Mapping (`frankie.dff` / `frankie.txd`):**
  - **TXD Reskin:** Opulent black leather coat with jeweled/gem-encrusted lapels, rolled sleeves showing scarred forearms, crisp white open-collar linen chest/shirt, tight tan trousers, sleek black knee-high boots, moon-silver hair, cerulean left eye, scarred split green/amethyst right eye.
  - **`.dff` Note:** Vanilla `frankie.dff` already has Salvatore's open black coat + exposed shirt chest + suit-pants silhouette; `.dff` pass needed later for **rolled sleeves**, **pointy elf ears**, and **long silver hair past the shoulders**.

### Hortic _(Act 2 — `#SPECIAL01` / Mission `R1`: `ray.dff` / `ray.txd`)_

- **Description:** A 4-foot-tall miniature devil, horns and all—resembling a classic 1940s shoulder-devil cartoon scaled up to four feet—carrying a pitchfork.
- **GTA III Mapping (`ray.dff` / `ray.txd` via [`scripts/build-hortic-skin.ts`](../scripts/build-hortic-skin.ts) — Implemented):**
  - **Mesh (`ray.dff`):** `BODY_SCALE = 0.64`, `HEAD_SCALE = 0.80`, with `Swaist` + child origins shifted so shoe soles stay grounded at `Z = -1.000m` (`1.28m` / ~4'2\" tall at horn tips). Sculpted tucked skull & pointed imp ears plus procedurally swept 3D curved horns on `Shead`, curved whip tail with diamond spade on `Swaist`, 3D brass-tined devil pitchfork mounted inside `SRhand`, and non-overlapping body UVs across `ray256`.
  - **TXD (`ray.txd`):** 256×256 RGBA 1940s shoulder-devil textures (`ray128.png` + `ray256.png`) with vermilion-crimson skin, arched ink-black eyebrows, golden-amber irises, pencil moustache, toothy smirk, pointed goatee, bone-to-obsidian horn gradient, black scalloped gold-trimmed capelet collar over crimson tunic & brass-buckled belt, crimson breeches, obsidian gold-cuffed imp boots, and wood-and-brass pitchfork.

---

## 4. Implementation Status

1. **Completed:** `player.dff`/`player.txd` (**Toni**), `maria.dff`/`maria.txd` (**Zoey**), `asuka.dff`/`asuka.txd` (**Asuka**), `misty.dff`/`misty.txd` (**Marie**), `luigi.dff`/`luigi.txd` (**Pentor**), `gang05.dff`/`gang05.txd` (**Reinhardt**), `ray.dff`/`ray.txd` (**Hortic**), and the **Act 3 `HAnim` Cutscene Rigs** (`CS_MERAN`, `CS_ZOEY`, `CS_MARIE`, `CS_REINHARDT`, `CS_YURI`, `CS_GOBLIN`, `CS_ZOEYTHING` in `data/anim/cuts_act3/`, built by [`scripts/build-cutscene-rigs.ts`](../scripts/build-cutscene-rigs.ts)).
2. **Remaining Priority Reskins:** In-world freeroam **King Meran** (`frankie`).
