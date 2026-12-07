# WTOK — Radio Tokyo — Station Design Document

> Source playlist: [`PLLYZhT6hgrFE`](https://music.youtube.com/playlist?list=PLLYZhT6hgrFE) (`19` tracks, `59:54` stitched runtime, cached in `D:\EventideRadioCache\PLLYZhT6hgrFE\tracks.json` and compiled to [`dist/radio/WTOK-Radio-Tokyo.mp3`](../dist/radio/WTOK-Radio-Tokyo.mp3)).

---

## 1. Station Identity & Broadcast Configuration

**WTOK — Radio Tokyo** is an independent, Japanese-language Visual Kei, Tokyo alt-rock, post-hardcore, and nocturnal anisong/rock station injected as virtual station **`ID 14`** (`WTOK_RADIO`) via [`plugins/Radio/Radio.cpp`](../plugins/Radio/Radio.cpp#L145). Transmitting from a `40 m` lattice mast bolted atop Chinatown's tallest concrete high-rise in southern Portland, it sits cleanly between **Double Cleff FM (`1`)** and **Jah Radio (`2`)** on the dial across all three boroughs wherever its signal reaches.

### Station Overview

| Parameter                | Configuration Detail                                                                                                                                                                                                                                            |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Virtual Station ID**   | `14` (`WTOK_RADIO`, inserted after `DOUBLE_CLEF (1)` and before `JAH_RADIO (2)` in `BuildStationList`)                                                                                                                                                          |
| **Call Sign & HUD Name** | **`WTOK - Radio Tokyo`** (`kWtokLabel` in [`plugins/Radio/Radio.cpp`](../plugins/Radio/Radio.cpp#L548))                                                                                                                                                         |
| **Transmitter Location** | Rooftop of **`827, newbuildind`**, Chinatown (`CHINA`), Portland — mast base `(1031.92, -552.36, 185.80)`, beacon tip **`Z = 225.80 m`**                                                                                                                        |
| **ERP Class**            | **`<= 5,000 W` ERP** (`5 kW` Class A / urban rooftop stick — stronger than [`WLSU 88.5`](Liberty%20Campus%20Radio%20Station%20-%20GTA%20III%20ASI%20Design.rtf) `<= 1,000 W`, lower-power than [`WKWS 94.8`](wkws_head_radio_design.md))                        |
| **Primary Genres**       | Visual Kei (Nagoya/Tokyo-kei), Math/Post-Hardcore, Rain-Soaked Alternative Rock, Anisong & Post-Rock Ballads                                                                                                                                                    |
| **Audio Pipeline**       | [`scripts/build-radio.ts`](../scripts/build-radio.ts) -> `WTOK-Radio-Tokyo.mp3` (`192 kbps CBR`, `44.1 kHz` stereo, `00:59:54`); loaded as `audio/EC/WTOK.mp3` or `WTOK-Radio-Tokyo.mp3` + `static.wav` ([`scripts/build.ts`](../scripts/build.ts#L1255-L1286)) |

---

## 2. In-Game Location & Station Ethos

### The Chinatown Monolith (`827, newbuildind` + `wtok_antenna`)

- **Zone & Skyline Context:** Inside Chinatown (`CHINA`, `X [745.4..1065.4]`, `Y [-908.3..-463.7]` per [`peds_flee_road_vehicles.md`](peds_flee_road_vehicles.md#L46)), street level at `Z ≈ 13.8 m` is dominated by cramped brick tenements, Punk Noodles (`1038.00, -653.00`), and Market Square. Towering directly above the northeast corner of the strip stands **`827, newbuildind`** at `(1019.5, -560.218, 13.9327)` ([`industSW.ipl`](../data/maps/industsw/industSW.ipl#L566)), whose flat concrete crown reaches **`Z = 186.557 m`** (`HD`) / **`185.816 m`** (`LOD`) — making it the tallest skyscraper in Chinatown by well over a hundred meters.
- **Rooftop Broadcast Hardware:** [`scripts/build-chinatown-antenna.ts`](../scripts/build-chinatown-antenna.ts) mounts **`856, wtok_antenna`** / **`857, LOD_wtokant`** (`299 m` / `1500 m` draw distance in [`industsw.ide`](../data/maps/industsw/industsw.ide)) atop that crown at `(1031.92, -552.36, 185.80)` with a pulsing red aviation warning strobe (`coronastar`, `RGB 255, 24, 24`) at **`+40.0 m`** (`Z ≈ 225.8 m`). From across the East River, Callahan Bridge, and the Wichita Gardens cliffs, that solitary red aircraft beacon over Chinatown marks WTOK's tower.

### Station Ethos

Operating out of a cramped mechanical penthouse atop `newbuildind` high above Triad-patrolled alleyways and burning storefronts ([`kenji_mission_chain.md`](kenji_mission_chain.md#L56-L65)), **WTOK — Radio Tokyo** is Liberty City's late-night refuge for Japanese-American exiles, insomniacs, and east-side commuters who refuse to tune in to sanitized English corporate radio:

1. **Isolation Above the Smoke:** Perched `172 m` above street level (`212 m` at the mast tip), the booth stays physically removed from the gang skirmishes, Triad/Mafia firefights, and the Chinatown Market Square arson in [`ashes.txt`](../threads/ashes.txt) — watching helicopters and sirens from the glass while keeping the transmitter carrier hot through rolling blackouts.
2. **Rain, Ash & Unfiltered Melancholy:** Rather than irony or corporate polish (cf. [`WKWS 94.8`](wkws_head_radio_design.md)) or detached campus boredom (cf. [`WLSU 88.5`](Liberty%20Campus%20Radio%20Station%20-%20GTA%20III%20ASI%20Design.rtf)), WTOK wears its grief openly. Its rotation pairs razor-sharp Tokyo Visual Kei and post-hardcore (`DIR EN GREY`, `deadman`, `the GazettE`, `Ling tosite sigure`) with rain-drenched shoegaze/alt-rock (`Plastic Tree`) and emotional anisong/rock anthems (`YUI`, `ASCA`, `EGOIST`, `ReoNa`, `LiSA`, `eill`, `Stereopony`).
3. **Regional Contrast in Eventide III:** Across Portland, Staunton's wet concrete corridors, and the high rooftops overlooking Shoreside Vale, WTOK bridges the Japanese cultural undercurrent shared by Staunton's Torrington/Yakuza skyline and Portland's Chinatown enclave — giving the player a haunting, high-altitude night soundtrack that breaks into heavy urban multipath static behind downtown high-rises rather than silently disappearing.

---

## 3. Effective Radiated Power (ERP) & Propagation Model

Unlike [`WLSU 88.5`](Liberty%20Campus%20Radio%20Station%20-%20GTA%20III%20ASI%20Design.rtf) (`<= 1,000 W` low-power educational campus stick confined to Staunton) or [`WKWS 94.8`](wkws_head_radio_design.md) (which occupies Head Radio's higher-power Harwood metro facility), **WTOK** is explicitly capped in [`plugins/Radio/Radio.cpp`](../plugins/Radio/Radio.cpp#L185-L188) at **`<= 5,000 W` ERP** transmitting from **`(1031.92, -552.36)`** at `~226 m` elevation:

- **High HAAT, Moderate Power (`<= 5,000 W`):** Mounting a `5 kW` whip `~212 m` above sea level gives a modern car tuner (or sensitive rooftop DX receiver) solid reception across all of Portland Island, open East River/northeast Staunton sightlines, and open east-west surface avenues — only degrading into single-layer urban multipath static inside street-level downtown skyscraper canyons or behind the `81 m`-tall Liberty Memorial Coliseum, and **doubly obscured** (`~78%–85%` static, deep LPF + mono) inside sunken terrain trenches, concrete underpasses, and waterfront cliff bases boxed in by both terrain walls and high-rises, while recovering cleanly atop high bridges, hills, and tenement roofs in Staunton and Shoreside Vale.

### Distance Attenuation Matrix (`ComputeWtokRadialMix` — [`RadioSignal.hpp`](../plugins/Radio/RadioSignal.hpp#L202-L228))

2D radial propagation from `(1031.92, -552.36)` before island shadow, elevation recovery, & underground attenuation:

| Distance from Antenna | Footprint / Landmarks                                                     | Program Gain  | Static Bed Gain | Signal Behavior                                                                                                                            |
| --------------------- | ------------------------------------------------------------------------- | ------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `0 m – 720 m`         | All of Chinatown/Trenton/Red Light, Callahan Bridge, NE Staunton shore    | `100%`        | `0%`            | Clean stereo lock across Portland Harbor, Callahan Bridge, and the NE Staunton waterfront (`574–655 m`).                                   |
| `720 m – 1250 m`      | Saint Mark's, Harwood, Torrington / Bedford Point `Y ≈ -932` E-W corridor | `100% -> 86%` | `0% -> 18%`     | Fairly clear across open sightlines and the cross-island `Y ≈ -932` surface avenue (`920–1189 m`), with light fringe warmth at west shore. |
| `1250 m – 1850 m`     | West Staunton channel, Shoreside Lift Bridge, Wichita Gardens             | `86% -> 54%`  | `18% -> 54%`    | Noticeable distance hiss and progressive stereo narrowing as the signal crosses to eastern Shoreside Vale.                                 |
| `1850 m – 2550 m`     | Central/West Shoreside Vale, Francis Intl Airport, Pike Creek ground      | `54% -> 30%`  | `54% -> 80%`    | Fringe FM reception; heavy static floor and mono collapse at low ground unless climbing onto high terrain/bridges/rooftops.                |
| `2550 m+`             | Outer ocean / far perimeter bounds                                        | `30% -> 20%`  | `80% -> 88%`    | Deep fringe noise floor; stays audible behind heavy static rather than snapping to dead air.                                               |

### Island Coverage, Urban Multipath & Rooftop DX (`IsWtokAvailable` & `ComputeWtokSignalMix`)

Implemented in [`plugins/Radio/Radio.cpp`](../plugins/Radio/Radio.cpp#L1129-L1149) and [`plugins/Radio/RadioSignal.hpp`](../plugins/Radio/RadioSignal.hpp#L255-L455):

1. **Always Tunable on All Three Islands (`IsWtokAvailable`):** Returns `true` across Portland (`LEVEL_INDUSTRIAL`), Staunton (`LEVEL_COMMERCIAL`), and Shoreside Vale (`LEVEL_SUBURBAN`) so WTOK never kicks the player off-station or drops silently off the dial when driving past `X = 345` or `Y = -240`.
2. **Portland (`LEVEL_INDUSTRIAL`):** Strictly follows `ComputeWtokRadialMix` (`100%` clear across Chinatown/Callahan east/Trenton/Docks) plus `ApplyUndergroundFade`.
3. **Staunton Island (`LEVEL_COMMERCIAL`) — Distance, Terrain, Height (`Z`), and Building Corridors:**
   - **Clear Sightlines:** The eastern waterfront (`px >= 380`, including Callahan west ramp `(397.98, -715.04)`), North/NE Staunton low/mid-rise zones east of the stadium (`py >= -372`, including Liberty Campus courtyard, the arch bridge `(561.20, -224.09)`, and `(273.26, 78.24)`), the grassy ridge north of the stadium overlooking Rockford (`119.04, 178.49`), and the wide **surface** E-W cross-island corridor along `Y ≈ -932` (`pz >= 24 m`, `(193.98, -931.73)` to `(-94.75, -932.38)`) bypass heavy building shadow so WTOK stays crisp or fairly clear.
   - **NE Staunton Coastal Dip (`(507.72, -29.76, Z = 3.74)` between `(565.41, -407.10, Z = 20.68)` and `(273.26, 78.24, Z = 15.56)`):** Dropping below `Z = 11.5 m` into the low coastal hollow blends in mild terrain static (up to `~34%` static / `~83%` prog at `Z ≈ 4 m`) while leaving the arch bridge (`Z = 12.4–12.9 m`) and ridge ends clear.
   - **Downtown / Bedford Point Skyscraper & Liberty Memorial Coliseum (`Clnm_stadium`) Shadow:** Inside the dense high-rise blocks (`px < 380` and `py < -372`, outside the `Y ≈ -932` surface avenue) and behind the `81 m`-tall stadium (`Clnm_stadium`) along the western/NW/SW loop road bounded by `(87.27, 80.25)`, `(-92.46, -277.56)`, and `(-187.10, -96.99)`, street-level building shadow attenuates program gain by up to `45%` and lifts static toward `~62%–76%` — fading into heavy static + muffled LPF/mono rather than cutting off — while climbing onto rooftops (`pz >= 30 m`) clears reception. Static on the **Shoreside Lift Bridge spiral entry ramp** starts clearing right around **`(18.84, -582.52, Z = 35.79)`** before joining the full elevated bridge span (`IsOnLiftBridgeAfterLoop`, `~20%–26%` static).
   - **Doubly Obscured Terrain + Building Corridors (`doubleShadow`):**
     - **Newport -> Belleville Park E-W Trench (`(241.13, -412.47, Z = 26.03)` down `com_cust_roads28` `Z = 25.1 -> 15.0 m` to `(-112.68, -418.19, Z = 16.03)`):** Boxed in on both north and south by tall high-rises (`flatiron1c` `122.2 m`, `skyscrpunbuilt2` `188.1 m`, `blok3_flats02/03/04` `65–78 m`, `tenkb_builds04/11` `64–67 m`, `tenmnt6ad/5ad/4ad/1ad` `54–68 m`, `newblokb` `62.9 m`, `firestation` `41.6 m`) AND dropping `10 m` into the sunken Belleville street trench (`Z = 15–16 m`), combined building + terrain obscuration drops program gain to **`~21%–31%`** behind **`~78%–85%`** static (deep LPF + full mono).
     - **West Coastal / Bedford Point Sunken Underpass Highway (`custom_rd1..5_ug`, `underground_over1..15`, e.g. `(-169.47, -1215.05, Z = 15.81)`):** Running at `Z = 14.8–21 m` under the `Z = 25–26 m` concrete deck/overhang and concrete retaining wall (including under `Y = -932`, where `corridorSurface` stays `0` below street level) directly west of Bedford Point's tallest towers (`csky_skyscrp26b` `462 m`, `empirestate` `416 m`, `skyscrapenew` `299 m`), double terrain + building attenuation drops program gain to **`~18%–22%`** behind **`~85%`** static before recovering when climbing the ramps (`pz >= 22.5 m`) or riding onto the Lift Bridge.
     - **Aspatria West / NW Coastal Cliff & Hill + Stadium Interference (`(-225.49, -29.92, Z = 2.72)` and `(-126.70, 95.12, Z = 2.39)`):** Along the low waterfront path (`pz < 11.5 m`) hugging the grassy hill slope and vertical rock cliff wall directly behind `Clnm_stadium`, combined cliff + stadium multipath attenuation drops program gain down to **`~18%–21%`** behind **`~84%–85%`** static with narrow LPF/mono, then clears right back up when climbing onto the upper grassy ridge crest (`Z >= 12 m`) or rounding northeast past `(87.27, 80.25)` and `(119.04, 178.49, 11.04)`.
4. **Shoreside Vale (`LEVEL_SUBURBAN`) — Continuous Altitude Gradient (`Z = 90.2 m` -> `3.4 m`), Bridges & Dam Basin:**
   - Starts from `ComputeWtokRadialMix` (`~1.5–2.4 km` fringe distance) and scales monotonically by receiver altitude **`pz`** from **`(-407.36, 364.82, Z = 90.24 m)`** downward (`elevClear = Clamp01((pz - 10.0f) / 82.0f)`), so every meter lower on the island gradually deepens static:
     - **Cedar Grove Upper Ridge (`(-407.36, 364.82, Z = 90.24 m)` -> `62 m`):** Starts ultra-clear at **`~7%` static / `91%` program** atop the ridge (`Z = 90.24 m`), climbing gradually to **`~15%` static** mid-hill (`Z = 75 m`) and **`~21%` static** around lower Cedar Grove (`Z = 62 m`).
     - **Lift Bridge & Airport/Tunnel Offramp (`(-645, -525)`, `Z < 21 m`):** Static clears across the Lift Bridge (`~22%–26%` static), then rises down the offramp toward the Airport Porter Tunnel entrance (`splay_tunent01/02`, **`~48%–55%` static**) before fading underground.
     - **Wichita Gardens – Pike Creek Bridge (`sub_SlRoad2A50`, `Z = 47.7 m`) vs. Low Waterfront & Cochrane Dam (`(-1142.08, 336.33, Z = 3.41 m)`):** Crossing the bridge holds **`~30%` static / `~73%` program** (`25%–35%` range), worsening past mid-elevation streets (`~49%` at `Z = 25 m`) and the Cedar Grove picnic waterfront (`(-197.10, 320.00, Z = 3.85 m)` -> `~46%` static) down to **`~75%–76%` static (`60%–80%` range)** at the bottom of Cochrane Dam near the Pistol pickup (`Z = 3.41 m`).
5. **Pocket Radio & Real-Time Signal DSP ([`RadioDsp.hpp`](../plugins/Radio/RadioDsp.hpp#L71-L111)):**
   - As clarity drops, Mss32 `MIXER_merge` sweeps a Butterworth low-pass filter from `16 kHz` down to `1,150 Hz` and progressively collapses L/R stereo into mono.
   - On foot outside vehicles, the Pocket Radio applies an `850 Hz` high-pass, `+7.5 dB` presence peak at `1,850 Hz`, `<= 5.6 kHz` LPF, and `100%` mono mixdown.

---

## 4. Full Playlist Tracklist (`PLLYZhT6hgrFE` — `19` Tracks, `59:54` Stitched)

Compiled via [`scripts/build-radio.ts`](../scripts/build-radio.ts) with two-pass `-16 LUFS` loudnorm normalization, `-45 dB` edge-silence trimming, `1 s` track crossfades, and strict `192 kbps CBR` MP3 encoding:

| #   | Artist                     | Track                                     | Album                                       | Length |
| --- | -------------------------- | ----------------------------------------- | ------------------------------------------- | ------ |
| 01  | DIR EN GREY                | 24個シリンダー (`24 Cylinders`)           | 鬼葬 (`KISOU`)                              | `6:09` |
| 02  | deadman                    | 桜と雨 - sakura to ame                    | site of scaffold                            | `3:24` |
| 03  | ASCA                       | Resister                                  | Hyakka Ryoran                               | `3:48` |
| 04  | YUI                        | Again                                     | HOLIDAYS IN THE SUN                         | `4:15` |
| 05  | waka                       | ルナ - Runa                               | Runa                                        | `4:11` |
| 06  | Plastic Tree               | 雨ニ唄エバ - Ame ni Utaeba                | Traumerei                                   | `6:45` |
| 07  | EGOIST                     | エウテルペ - Euterpe                      | Departures - Anata Ni Okuru Ai No Uta       | `3:49` |
| 08  | Plastic Tree               | スピカ - Supika                           | Supika                                      | `5:10` |
| 09  | ReoNa                      | トウシンダイ - Toushindai                 | Forget-me-not                               | `5:15` |
| 10  | TK from Ling tosite sigure | Unravel                                   | Fantastic Magic                             | `3:59` |
| 11  | LiSA                       | 罪人 - Tsumibito                          | LiSA BEST -LOUD-                            | `4:08` |
| 12  | eill                       | フィナーレ。 - Finale.                    | Pre-Romance / Finale.                       | `4:03` |
| 13  | DIR EN GREY                | CONCEIVED SORROW                          | THE MARROW OF A BONE                        | `4:50` |
| 14  | deadman                    | additional cause for sorrow               | in the direction of sunrise and night light | `3:22` |
| 15  | the GazettE                | Without a Trace                           | Traces Vol. 2                               | `4:21` |
| 16  | Ling tosite sigure         | Seacret Cm                                | Just a Moment                               | `4:06` |
| 17  | ReoNa                      | 虹の彼方に - Niji No Kanatani             | Forget-me-not                               | `4:54` |
| 18  | the GazettE                | 千鶴 - CHIZURU                            | STACKED RUBBISH                             | `5:48` |
| 19  | Stereopony                 | ヒトヒラのハナビラ - Hitohira No Hanabira | Hydrangea Ga Saiteiru                       | `3:34` |
