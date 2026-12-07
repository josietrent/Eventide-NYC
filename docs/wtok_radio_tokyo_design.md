# WTOK — Radio Tokyo — Station Design Document

> Source playlist: [`PLLYZhT6hgrFE`](https://music.youtube.com/playlist?list=PLLYZhT6hgrFE) (`19` tracks, `59:54` stitched runtime, cached in `D:\EventideRadioCache\PLLYZhT6hgrFE\tracks.json` and compiled to [`dist/radio/WTOK-Radio-Tokyo.mp3`](../dist/radio/WTOK-Radio-Tokyo.mp3)).

---

## 1. Station Identity & Broadcast Configuration

**WTOK — Radio Tokyo** is an independent, Japanese-language Visual Kei, Tokyo alt-rock, post-hardcore, and nocturnal anisong/rock station injected as virtual station **`ID 14`** (`WTOK_RADIO`) via [`plugins/Radio/Radio.cpp`](../plugins/Radio/Radio.cpp#L138). Transmitting from a `40 m` lattice mast bolted atop Chinatown's tallest concrete high-rise in southern Portland, it sits cleanly between **Double Cleff FM (`1`)** and **Jah Radio (`2`)** on the dial wherever its rooftop signal clears the skyline.

### Station Overview

| Parameter               | Configuration Detail                                                                                                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Virtual Station ID**  | `14` (`WTOK_RADIO`, inserted after `DOUBLE_CLEF (1)` and before `JAH_RADIO (2)` in `BuildStationList`)                                                                                                 |
| **Call Sign & HUD Name**| **`WTOK - Radio Tokyo`** (`kWtokLabel` in [`plugins/Radio/Radio.cpp`](../plugins/Radio/Radio.cpp#L528))                                                                                                 |
| **Transmitter Location**| Rooftop of **`827, newbuildind`**, Chinatown (`CHINA`), Portland — mast base `(1031.92, -552.36, 185.80)`, beacon tip **`Z = 225.80 m`**                                                              |
| **ERP Class**           | **`<= 5,000 W` ERP** (`5 kW` Class A / urban rooftop stick — stronger than [`WLSU 88.5`](Liberty%20Campus%20Radio%20Station%20-%20GTA%20III%20ASI%20Design.rtf) `<= 1,000 W`, lower-power than [`WKWS 94.8`](wkws_head_radio_design.md)) |
| **Primary Genres**      | Visual Kei (Nagoya/Tokyo-kei), Math/Post-Hardcore, Rain-Soaked Alternative Rock, Anisong & Post-Rock Ballads                                                                                           |
| **Audio Pipeline**      | [`scripts/build-radio.ts`](../scripts/build-radio.ts) -> `WTOK-Radio-Tokyo.mp3` (`192 kbps CBR`, `44.1 kHz` stereo, `00:59:54`); loaded as `audio/EC/WTOK.mp3` or `WTOK-Radio-Tokyo.mp3` + `static.wav` ([`scripts/build.ts`](../scripts/build.ts#L1255-L1286)) |

---

## 2. In-Game Location & Station Ethos

### The Chinatown Monolith (`827, newbuildind` + `wtok_antenna`)

- **Zone & Skyline Context:** Inside Chinatown (`CHINA`, `X [745.4..1065.4]`, `Y [-908.3..-463.7]` per [`peds_flee_road_vehicles.md`](peds_flee_road_vehicles.md#L46)), street level at `Z ≈ 13.8 m` is dominated by cramped brick tenements, Punk Noodles (`1038.00, -653.00`), and Market Square. Towering directly above the northeast corner of the strip stands **`827, newbuildind`** at `(1019.5, -560.218, 13.9327)` ([`industSW.ipl`](../data/maps/industsw/industSW.ipl#L566)), whose flat concrete crown reaches **`Z = 186.557 m`** (`HD`) / **`185.816 m`** (`LOD`) — making it the tallest skyscraper in Chinatown by well over a hundred meters.
- **Rooftop Broadcast Hardware:** [`scripts/build-chinatown-antenna.ts`](../scripts/build-chinatown-antenna.ts) mounts **`856, wtok_antenna`** / **`857, LOD_wtokant`** (`299 m` / `1500 m` draw distance in [`industsw.ide`](../data/maps/industsw/industsw.ide)) atop that crown at `(1031.92, -552.36, 185.80)` with a pulsing red aviation warning strobe (`coronastar`, `RGB 255, 24, 24`) at **`+40.0 m`** (`Z ≈ 225.8 m`). From across the East River, Callahan Bridge, and the Wichita Gardens cliffs, that solitary red aircraft beacon over Chinatown marks WTOK's tower.

### Station Ethos

Operating out of a cramped mechanical penthouse atop `newbuildind` high above Triad-patrolled alleyways and burning storefronts ([`kenji_mission_chain.md`](kenji_mission_chain.md#L56-L65)), **WTOK — Radio Tokyo** is Liberty City's late-night refuge for Japanese-American exiles, insomniacs, and east-side commuters who refuse to tune in to sanitized English corporate radio:

1. **Isolation Above the Smoke:** Perched `172 m` above street level (`212 m` at the mast tip), the booth stays physically removed from the gang skirmishes, Triad/Mafia firefights, and the Chinatown Market Square arson in [`ashes.txt`](../threads/ashes.txt) — watching helicopters and sirens from the glass while keeping the transmitter carrier hot through rolling blackouts.
2. **Rain, Ash & Unfiltered Melancholy:** Rather than irony or corporate polish (cf. [`WKWS 94.8`](wkws_head_radio_design.md)) or detached campus boredom (cf. [`WLSU 88.5`](Liberty%20Campus%20Radio%20Station%20-%20GTA%20III%20ASI%20Design.rtf)), WTOK wears its grief openly. Its rotation pairs razor-sharp Tokyo Visual Kei and post-hardcore (`DIR EN GREY`, `deadman`, `the GazettE`, `Ling tosite sigure`) with rain-drenched shoegaze/alt-rock (`Plastic Tree`) and emotional anisong/rock anthems (`YUI`, `ASCA`, `EGOIST`, `ReoNa`, `LiSA`, `eill`, `Stereopony`).
3. **Regional Contrast in Eventide III:** Across Portland and eastern Staunton's wet concrete nights, WTOK bridges the Japanese cultural undercurrent shared by Staunton's Torrington/Yakuza skyline and Portland's Chinatown enclave — giving the player a haunting, high-altitude night soundtrack whenever line-of-sight clears Midtown's towers.

---

## 3. Effective Radiated Power (ERP) & Propagation Model

Unlike [`WLSU 88.5`](Liberty%20Campus%20Radio%20Station%20-%20GTA%20III%20ASI%20Design.rtf) (`<= 1,000 W` low-power educational campus stick confined to Staunton) or [`WKWS 94.8`](wkws_head_radio_design.md) (which occupies Head Radio's higher-power Harwood metro facility), **WTOK** is explicitly capped in [`plugins/Radio/Radio.cpp`](../plugins/Radio/Radio.cpp#L177-L180) at **`<= 5,000 W` ERP** transmitting from **`(1031.92, -552.36)`** at `~226 m` elevation:

- **High HAAT, Moderate Power (`<= 5,000 W`):** Mounting a `5 kW` whip `~212 m` above sea level gives WTOK unobstructed line-of-sight across all of Portland Island and across the open East River basin, plus knife-edge skywave/line-of-sight clearance over downtown Staunton when the listener climbs onto high bridges or Shoreside Vale's mountain ridges — while still allowing Staunton's steel-and-concrete canyon core (`X < 345`) to wall out the signal at street level.

### Distance Attenuation Matrix (`ComputeWtokRadialMix` — [`RadioSignal.hpp`](../plugins/Radio/RadioSignal.hpp#L202-L228))

2D radial propagation from `(1031.92, -552.36)` before island shadow & underground attenuation:

| Distance from Antenna | Footprint / Landmarks                              | Program Gain | Static Bed Gain | Signal Behavior |
| --------------------- | -------------------------------------------------- | ------------ | --------------- | --------------- |
| `0 m – 220 m`         | Chinatown (`CHINA`), Punk Noodles, Callahan East   | `100%`       | `0%`            | Crystal-clear stereo lock directly beneath/around `newbuildind`. |
| `220 m – 520 m`       | Red Light District, Trenton, Portland Docks North  | `100% -> 86%`| `0% -> 28%`     | Strong signal with gentle urban multipath hiss and high-frequency rolloff starting past `220 m`. |
| `520 m – 950 m`       | Harwood, Hepburn Heights, Saint Mark's, Harbor     | `86% -> 60%` | `28% -> 58%`    | Noticeable static floor; stereo stage begins narrowing via [`RadioDsp.hpp`](../plugins/Radio/RadioDsp.hpp#L71-L111). |
| `950 m – 1350 m`      | Portland Beach fringes, East Staunton Waterfront   | `60% -> 24%` | `58% -> 90%`    | Weak fringe reception; heavy static bed and muffled low-pass filter (`~2–4 kHz`), collapsing toward mono. |
| `1350 m – 1550 m+`    | Outer ocean / deep fringe bounds                   | `24% -> 0%`  | `90% -> 100%`   | Signal dissolves into pure FM noise; carrier unselectable off-grid. |

### Island Gating, Skyscraper Shadow & Elevation Rules (`IsWtokAvailable` & `ComputeWtokSignalMix`)

Implemented in [`plugins/Radio/Radio.cpp`](../plugins/Radio/Radio.cpp#L1082-L1138) and [`plugins/Radio/RadioSignal.hpp`](../plugins/Radio/RadioSignal.hpp#L255-L316):

1. **Portland (`LEVEL_INDUSTRIAL`):** Station is always tunable on the dial; signal strictly follows the radial `5,000 W` curve above plus `ApplyUndergroundFade` (Porter Tunnel / subway fade to static then silence past `738 m` tunnel depth).
2. **Staunton Island (`LEVEL_COMMERCIAL`) — Knife-Edge Downtown Shadow:**
   - **East Staunton Corridor (`IsInWtokEastStauntonZone`):** Available along the eastern shoreline/avenue facing Portland across the East River (`px >= 355` entry / `px >= 345` hysteresis, `py` within `-1200..-260` / `-1220..-240`), covering Newport piers, Callahan Bridge west landing, Asuka's pier, and eastern Torrington. Crossing west between `X = 435` and `X = 345` invokes a `85%` building-shadow attenuation (`static -> 95%`) before dropping off the dial entirely behind Midtown's skyscrapers.
   - **Shoreside Lift Bridge Span (`IsOnLiftBridgeAfterLoop`):** Re-locks onto the dial while elevated on the bridge (`px` `-575..-35`, `py` `-658..-604`, `pz >= 34.0`), delivering `58% -> 80%` program gain (`42% -> 22%` static) scaling with deck altitude (`34 m -> 48 m`).
3. **Shoreside Vale (`LEVEL_SUBURBAN`) — Terrain Elevation Recovery:**
   - Tunable across Shoreside because Staunton's skyline sits directly along the sightline from Chinatown (`(1031.92, -552.36)`). Signal clarity scales linearly with **player altitude (`pz` from `8 m` to `80 m`)**:
     - **Valley / Shoreside Airport / Pike Creek Sea Level (`Z <= 8 m`):** Heavy Staunton skyline occlusion — `18%` program / `90%` static (faint, heavily mono-filtered carrier).
     - **Cedar Grove Hills, Wichita Gardens & Cochrane Dam Crest (`Z -> 80 m`):** Rising above Staunton's rooftop plane clears the Fresnel zone, restoring up to **`88%` program / `16%` static** (`zProg = 0.18 + 0.70 * zNorm`, `zStatic = 0.90 - 0.74 * zNorm`), blending smoothly onto the Lift Bridge span above `Z = 24 m`.
4. **Pocket Radio & Real-Time Signal DSP ([`RadioDsp.hpp`](../plugins/Radio/RadioDsp.hpp#L71-L111)):**
   - As clarity drops, Mss32 `MIXER_merge` sweeps a Butterworth low-pass filter from `16 kHz` down to `1,150 Hz` and progressively collapses L/R stereo into mono.
   - On foot outside vehicles, the Pocket Radio applies an `850 Hz` high-pass, `+7.5 dB` presence peak at `1,850 Hz`, `<= 5.6 kHz` LPF, and `100%` mono mixdown.

---

## 4. Full Playlist Tracklist (`PLLYZhT6hgrFE` — `19` Tracks, `59:54` Stitched)

Compiled via [`scripts/build-radio.ts`](../scripts/build-radio.ts) with two-pass `-16 LUFS` loudnorm normalization, `-45 dB` edge-silence trimming, `1 s` track crossfades, and strict `192 kbps CBR` MP3 encoding:

| #   | Artist                         | Track                                       | Album                                            | Length |
| --- | ------------------------------ | ------------------------------------------- | ------------------------------------------------ | ------ |
| 01  | DIR EN GREY                    | 24個シリンダー (`24 Cylinders`)             | 鬼葬 (`KISOU`)                                   | `6:09` |
| 02  | deadman                        | 桜と雨 - sakura to ame                      | site of scaffold                                 | `3:24` |
| 03  | ASCA                           | Resister                                    | Hyakka Ryoran                                    | `3:48` |
| 04  | YUI                            | Again                                       | HOLIDAYS IN THE SUN                              | `4:15` |
| 05  | waka                           | ルナ - Runa                                 | Runa                                             | `4:11` |
| 06  | Plastic Tree                   | 雨ニ唄エバ - Ame ni Utaeba                  | Traumerei                                        | `6:45` |
| 07  | EGOIST                         | エウテルペ - Euterpe                        | Departures - Anata Ni Okuru Ai No Uta            | `3:49` |
| 08  | Plastic Tree                   | スピカ - Supika                             | Supika                                           | `5:10` |
| 09  | ReoNa                          | トウシンダイ - Toushindai                   | Forget-me-not                                    | `5:15` |
| 10  | TK from Ling tosite sigure     | Unravel                                     | Fantastic Magic                                  | `3:59` |
| 11  | LiSA                           | 罪人 - Tsumibito                            | LiSA BEST -LOUD-                                 | `4:08` |
| 12  | eill                           | フィナーレ。 - Finale.                      | Pre-Romance / Finale.                            | `4:03` |
| 13  | DIR EN GREY                    | CONCEIVED SORROW                            | THE MARROW OF A BONE                             | `4:50` |
| 14  | deadman                        | additional cause for sorrow                 | in the direction of sunrise and night light      | `3:22` |
| 15  | the GazettE                    | Without a Trace                             | Traces Vol. 2                                    | `4:21` |
| 16  | Ling tosite sigure             | Seacret Cm                                  | Just a Moment                                    | `4:06` |
| 17  | ReoNa                          | 虹の彼方に - Niji No Kanatani               | Forget-me-not                                    | `4:54` |
| 18  | the GazettE                    | 千鶴 - CHIZURU                              | STACKED RUBBISH                                  | `5:48` |
| 19  | Stereopony                     | ヒトヒラのハナビラ - Hitohira No Hanabira   | Hydrangea Ga Saiteiru                            | `3:34` |
