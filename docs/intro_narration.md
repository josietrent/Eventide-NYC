# Intro Cutscene & Voiced Narration Notes (_Eventide III_)

## 1. Current 4-Shot Cold Open ([`main.txt`](../main.txt))

Runs `88.0 s` once on **New Game** before background mission threads start (`@Driving`, `@CarHealth`, `@Packing`, `@Barrier`), skippable at any point via `Space`, `Enter`, `Left Shift`, or `F`, synced against wall-clock `RsTimer()` (`0x584890`) so `Streaming.LoadScene()` stalls and low frame rates cannot desynchronize subtitles from `audio/EC/Intro.mp3`:

1. **Shot 1 (`0.0s – 23.4s`) — Callahan Bridge & Barrier:** `JumpCut` east of the Portland approach (`1072.0, -952.0, 24.5`) framing `#INDHELIX_BARRIER` (`1027.25, -933.75, 15.0`), gliding west across the sealed span (`835.0, -952.0, 48.0`).
2. **Shot 2 (`23.4s – 48.0s`) — Chinatown / Trenton / Red Light Aerial Pan:** High-altitude drift northward over central Portland toward Harwood, staying well clear of ground-level Hidden Packages.
3. **Shot 3 (`48.0s – 66.8s`) — St. Mark's & Harwood / WKWS Roof Drift:** Aerial sweep above northern Portland and the WKWS rooftop dish.
4. **Shot 4 (`66.8s – 88.0s`) — Portland Beach Arrival:** `JumpCut` above the surf/headland (`972.0, -206.0, 22.0`) framing the Canyonero and shoreline, gliding down in front of the player (`937.48, -251.44, 5.55` -> `933.66, -252.64, 5.15`), followed by an Eventide purple fade (`40, 0, 70`), `Camera.RestoreJumpcut()`, and fade back in with player health set low (`30`) and `BEACH` displayed.

---

## 2. `audio/EC/Intro.mp3` Subtitle Timing Map (`88.01 s` / `88,010 ms`)

Double-pass verified against `$GTA3/audio/EC/Intro.mp3` (`44.1 kHz` stereo, `320 kbps`, duration `01:28.01`):

- **00.0s – 66.8s:** Dialogue over atmospheric lo-fi beat + vinyl crackle.
- **66.8s – 82.0s:** Instrumental piano/beat tail (`~15.2 s`).
- **82.0s – 88.0s:** Ambient footsteps / vinyl crackle fade-out (`~6.0 s`).

> **Note on Exact Spoken Phrasing vs. Text Draft:**
>
> - At `15.3s`, the recording says _**"Best place in the world for someone like you is less than a half an hour"**_ (no _"from here"_).
> - At `36.3s`, it says _**"Your father is a friend."**_ (no _"of mine"_), followed by _**"He asked me to see you, even though I don't do this anymore."**_ (`38.5s–43.1s`).
> - Between `43.2s` and `49.5s`, there is an `~6.3s` instrumental bar before _**"You're hurting everyone around you."**_ (`49.6s–52.2s`), followed by Toni's quiet _**"Yeah..."**_ murmur around `52.8s`.

### Timestamped Subtitle Table (`0:00 – 1:06.8`)

| Key      | Start             | End               | Duration (`ms`) | Subtitle Text (`strings.fxt`)                                               |
| -------- | ----------------- | ----------------- | --------------- | --------------------------------------------------------------------------- |
| `INTD01` | `0.8s` (`800`)    | `2.7s` (`2700`)   | `1900`          | `You need to rest.`                                                         |
| `INTD02` | `3.8s` (`3800`)   | `6.2s` (`6200`)   | `2400`          | `Oh... I'll go home and take a nap.`                                        |
| `INTD03` | `6.6s` (`6600`)   | `10.6s` (`10600`) | `4000`          | `No, no. You need to go somewhere where you can get a genuine rest.`        |
| `INTD04` | `10.9s` (`10900`) | `13.5s` (`13500`) | `2600`          | `Sleep... ha ha.`                                                           |
| `INTD05` | `13.7s` (`13700`) | `15.2s` (`15200`) | `1500`          | `You're very lucky.`                                                        |
| `INTD06` | `15.3s` (`15300`) | `20.1s` (`20100`) | `4800`          | `Best place in the world for someone like you is less than a half an hour.` |
| `INTD07` | `20.2s` (`20200`) | `22.8s` (`22800`) | `2600`          | `You don't mean Claymoore?`                                                 |
| `INTD08` | `23.8s` (`23800`) | `29.8s` (`29800`) | `6000`          | `Four days ago, you chased a bottle of aspirin with a bottle of vodka.`     |
| `INTD09` | `34.0s` (`34000`) | `36.0s` (`36000`) | `2000`          | `I had a headache.`                                                         |
| `INTD10` | `36.3s` (`36300`) | `38.3s` (`38300`) | `2000`          | `Your father is a friend.`                                                  |
| `INTD11` | `38.5s` (`38500`) | `43.3s` (`43300`) | `4800`          | `He asked me to see you, even though I don't do this anymore.`              |
| `INTD12` | `49.6s` (`49600`) | `52.4s` (`52400`) | `2800`          | `You're hurting everyone around you.`                                       |
| `INTD13` | `54.1s` (`54100`) | `58.5s` (`58500`) | `4400`          | `Claymoore is a... a top-notch place.`                                      |
| `INTD14` | `58.8s` (`58800`) | `61.5s` (`61500`) | `2700`          | `A lot of people go there.`                                                 |
| `INTD15` | `62.7s` (`62700`) | `66.8s` (`66800`) | `4100`          | `Even writers... like you.`                                                 |

---

## 3. Narrator Dialogue — `Intro.mp3` Instrumental Tail (`66.8s – 88.0s`) & Lore Bridge

Designed around [`Book One.rtf`](Book%20One.rtf) (Toni trapped in a coma hallucination while Zoey waits in the hospital), [`shoreside_plan.md`](shoreside_plan.md) (the Upstate concrete asylum motif), and [`wkws_head_radio_design.md`](wkws_head_radio_design.md) (`2012` summer heat, sabotaged broadcast signal, _"Wide Awake in the Concrete Asylum"_).

Fits directly into the **`21.2s` instrumental tail (`66.8s – 88.0s`)** of `Intro.mp3` right after _"...like you."_ echoes out over the Portland Beach descent:

### Beat-Synced Narrator Lines (Toni — `67.0s – 87.8s`)

| Key      | Start             | End               | Duration (`ms`) | Narrator Line (`strings.fxt`) & Camera Action                                                                                                                                                 |
| -------- | ----------------- | ----------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `INTN01` | `67.0s` (`67000`) | `72.4s` (`72400`) | `5400`          | _"Claymoore. Four walls of Upstate concrete — and strangers deciding what a genuine rest looks like."_ _(Cut above Portland Beach surf, gliding toward the Canyonero & shoreline)_            |
| `INTN02` | `72.6s` (`72600`) | `78.2s` (`78200`) | `5600`          | _"Only I never made it upstate. Four days later, I'm bruised on cold Portland sand, tasting ash and copper."_ _(Camera sweeps past shoreline toward Toni)_                                    |
| `INTN03` | `78.4s` (`78400`) | `83.4s` (`83400`) | `5000`          | _"The bridge west is sealed behind glowing concrete. Every block smells like burnt sap."_ _(Glide drops eye-level in front of Toni standing injured at `Health = 30`)_                        |
| `INTN04` | `83.6s` (`83600`) | `87.8s` (`87800`) | `4200`          | _"If this is a coma, nobody's waking me up. Better move before this city finishes what the vodka didn't."_ _(Plays over the `82s–88s` vinyl/footstep fade-out into purple fade -> `'BEACH'`)_ |

### Shorter Pier Trigger Variant (if kept separate in `:Driving_Loop`)

If you record a standalone clip (~`18s`) for the Callahan Point pier marker (`774.45, -880.88, 14.74`):

> **0.5s–5.5s:** _"Nothing across that water looks right. Callahan's barricaded like a quarantine zone, and my ribs still ache like I crawled out of a wreck."_  
> **5.8s–12.0s:** _"Maybe Claymoore had the right idea—locking writers away before the ink started bleeding back."_  
> **12.3s–17.8s:** _"Either way, standing on a rotten pier won't buy me food or shelter. Start with the Canyonero, find something hot to eat, and stay alive till morning."_

---

## 4. Script Implementation ([`main.txt`](../main.txt) + [`data/CLEO/strings.fxt`](../data/CLEO/strings.fxt))

`:ColdOpen_WaitUntil` polls real wall-clock `RsTimer()` (`0x584890`, via CLEO `Memory.CallFunctionReturn`) against the start timestamp captured immediately when `play_audio_stream_1channel "audio/EC/Intro.mp3", False, 1.0` begins:

```vb
:ColdOpen_WaitUntil
while true
    if 1@ == 1
    then
        return
    end
    Memory.CallFunctionReturn(0x584890, 0, 0, 3@)
    3@ -= 2@
    if 3@ >= 0@
    then
        return
    end
    wait 0
    if or
        Pad.IsKeyPressed(KeyCode.Space)
        Pad.IsKeyPressed(KeyCode.Return)
        Pad.IsKeyPressed(KeyCode.LeftShift)
        Pad.IsKeyPressed(KeyCode.F)
    then
        1@ = 1
        return
    end
end
return
```
