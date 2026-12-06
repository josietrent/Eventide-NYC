# WKWS (We Know We Suck) — Station Design Document

> Markdown working copy maintained alongside [`WKWS (We Know We Suck) - Head Radio Replacement Design.rtf`](WKWS%20%28We%20Know%20We%20Suck%29%20-%20Head%20Radio%20Replacement%20Design.rtf).  
> Source playlist: [`PLOSwg-jlxJVY`](https://music.youtube.com/playlist?list=PLOSwg-jlxJVY) (`40` tracks, synced to [`.cache/radio/PLOSwg-jlxJVY/tracks.json`](../.cache/radio/PLOSwg-jlxJVY/tracks.json)).

---

## 1. Station Identity & Broadcast Configuration

WKWS is a rogue, low-budget replacement for the vanilla **Head Radio (Station ID 0)** slot in _Grand Theft Auto III_ (`v1.0`). Transmitting from a dilapidated studio in Harwood, Liberty City (set in 2012), the station rejects polished pop radio in favor of late-90s deep cuts, 2000s post-grunge/alt-metal, heavy atmospheric rock, and dark post-metal.

### Station Overview

| Parameter                   | Configuration Detail                                                                                                                                                                                                                |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Replaced Slot**           | Head Radio (Station ID `0`)                                                                                                                                                                                                         |
| **Call Sign & Slogan**      | **WKWS 94.8** — _"We Know We Suck"_                                                                                                                                                                                                 |
| **In-Game HUD & Menu Name** | `FEA_FM0` & `HEAD` set to `WKWS 94.8` in [`data/CLEO/strings.fxt`](../data/CLEO/strings.fxt)                                                                                                                                        |
| **Primary Genre**           | 2000s Post-Grunge, Alternative Rock / Metal, Atmospheric & Space Rock, Post-Metal                                                                                                                                                   |
| **Broadcast Reach**         | Liberty City Metro & Upstate Coastal Valleys (Degraded)                                                                                                                                                                             |
| **Audio Source Pipeline**   | [`scripts/build-radio.ts`](../scripts/build-radio.ts) -> `40` tracks (`PLOSwg-jlxJVY`) streamed via `audio/EC/WKWS.mp3` in [`plugins/Radio/Radio.cpp`](../plugins/Radio/Radio.cpp) (Head Radio tower propagation & Pocket Radio EQ) |

### Studio Building, Audio Menu & World Billboards

- **Main Studio Mesh (`270, ind_newradio`):** Placed at `(1010.29, -48.0967, 19.5414)` in [`industNW.ipl`](../data/maps/industnw/industNW.ipl#L576). The rooftop/facade station sign maps cleanly to **`headsign_128`** inside `indradio.txd` (`data/models/gta3.img/indradio.txd`), replaced with a battered, dented, warped tarnished steel & amber brass plaque bearing the winged Ouroboros emblem and `"WKWS 94.8 — WE KNOW WE SUCK"`.
- **Note on `244, LOD_newradio` (`indust1.txd -> radiostat`):** `radiostat` is an unrelated multi-story windowed building facade texture, not a station sign, and is left untouched.
- **Pause Menu Audio Settings Icon (`frontend.txd -> fe_radio1`):** Replaced via `data/models/frontend.txd` (`128x128` 32bpp alpha) with the weathered amber metallic `"WKWS 94.8"` emblem.
- **Commercial / Subway Billboards (`headlit`):** All six vanilla Head Radio billboard dictionaries (`block4grn.txd`, `combroadwy2.txd`, `combroadwyrd.txd`, `comsub_c.txd`, `comtunel.txd`, `othersubside.txd` under `data/models/gta3.img/`) replace `headlit` (`256x256`) with the industrial interior WKWS branding weathered by arson soot, charred edges, heat blisters, and pale extinguished ash streaks. Generated reproducibly by [`scripts/build-wkws-assets.ts`](../scripts/build-wkws-assets.ts).

### Lore & Host Profile

Originally part of the Love Media broadcast conglomerate, Head Radio was written off following years of declining youth ratings. Legendary media personality Michael Hunt grew too old for the target demographic, and his replacement actively refused to play sanitized Pop or Active Rock singles. Tired of fighting station management, corporate head Donald Love sold off the property and broadcasting rights on the cheap.

Now operating independently on a shoestring budget a decade later, WKWS is helmed by an exhausted, highly irritable DJ. The broadcast is plagued by severe technical infrastructure failures:

- **Studio Environment:** A permanently broken air conditioning unit causing extreme summer heat exhaustion in Studio A.
- **Maintenance:** An uncooperative janitor named Sergei who ignores all repair requests.
- **Transmission Hardware:** A sabotaged Upstate broadcast antenna, resulting in dead zones throughout the mountain valleys.
- **Station Logistics:** An unpaid studio landline that shocks the DJ when it rings, and a permanently dead web server following a staff incident.

#### DJ Visual Design & Reference Aesthetic

Visual concept notes for the WKWS late-night host blend sleep-deprived anime horror framing with survival-horror grittiness:

- **Silhouette & Wardrobe:** Tattered, asymmetrical crimson slip dress worn over dark shorts—bare-shouldered and stained from sweltering late-night shifts in Studio A without working A/C.
- **Facial Expression & Vibe:** Pale, heat-flushed and exhausted; heavy dark rings under intense, bloodshot reddish-amber eyes, scowling through cigarette smoke and flickering console fluorescents.
- **Hair:** Unruly, choppy medium-length parted strands falling forward across her temple and cheeks in damp locks (referencing dark/auburn straggling silhouettes).

### Active Heavy Rotation (`40` Tracks)

The station's library balances raw early-2000s post-grunge and heavy alternative cuts with brooding atmospheric rock, doom/post-metal epics, and a brand-new 2012 Antimatter single (_"Wide Awake in the Concrete Asylum"_):

- **Post-Grunge, Hard Rock & Underground Nu/Alt-Metal (`21`):** Psychostick (_"Two Ton Paperweight"_), Revis (_"Living Rooms"_), Submersed (_"Hollow"_), Three Days Grace (_"Never Too Late"_), Staind (_"Warm Safe Place"_), 10 Years (_"Wasteland"_), Breaking Benjamin (_"So Cold"_, _"Medicate"_), Crossfade (_"Cold"_, _"Colors"_), Full Devil Jacket (_"Now You Know"_), Headplate (_"Delicate"_), Incert Coin (_"Silence Wins"_), The Letter Black (_"Hanging On By A Thread"_), Pillar (_"Hypnotized"_), Tantric (_"Breakdown"_), Slaves on Dope (_"Fairy"_), Filter (_"Where Do We Go From Here"_), Left (_"insecurity"_), 22 Even (_"Roses Won't Do"_), Abandoned Pools (_"The Remedy"_)
- **Atmospheric, Space Rock & Dark Alternative (`8`):** Dredg (_"Ode To The Sun"_, _"Bug Eyes"_), A Perfect Circle (_"Weak And Powerless"_), Deftones (_"Minerva"_, _"Passenger"_), HUM (_"I'd Like Your Hair Long"_), HIM (_"Wings of a Butterfly"_), Pianos Become the Teeth (_"Pensive"_)
- **Post-Metal, Progressive & Sludge (`11`):** Katatonia (_"The Future Of Speech"_, _"Dispossession"_, _"Tonight's Music"_, _"Passing Bird"_), Antimatter (_"The Weight of the World"_, _"Wide Awake in the Concrete Asylum"_, _"Epitaph"_), Anathema (_"A Natural Disaster"_), ISIS (_"So Did We"_, _"Backlit"_), Crowbar (_"In Times of Sorrow"_)

### Full Playlist Tracklist (`PLOSwg-jlxJVY`)

| #   | Artist                  | Track                             | Album                                              | Length |
| --- | ----------------------- | --------------------------------- | -------------------------------------------------- | ------ |
| 01  | Psychostick             | Two Ton Paperweight               | We Couldn't Think Of A Title                       | `4:35` |
| 02  | Katatonia               | The Future Of Speech              | Last Fair Deal Gone Down                           | `5:41` |
| 03  | Dredg                   | Ode To The Sun                    | Catch Without Arms                                 | `4:13` |
| 04  | Revis                   | Living Rooms                      | Places For Breathing                               | `2:51` |
| 05  | Antimatter              | The Weight of the World           | Planetary Confinement                              | `4:44` |
| 06  | Submersed               | Hollow                            | In Due Time                                        | `4:05` |
| 07  | Three Days Grace        | Never Too Late                    | One-X (20th Anniversary Edition)                   | `3:30` |
| 08  | Staind                  | Warm Safe Place                   | Break the Cycle                                    | `4:36` |
| 09  | Anathema                | A Natural Disaster                | A Natural Disaster                                 | `6:28` |
| 10  | 10 Years                | Wasteland                         | The Autumn Effect                                  | `3:50` |
| 11  | Dredg                   | Bug Eyes                          | Catch Without Arms                                 | `4:15` |
| 12  | Breaking Benjamin       | So Cold                           | Shallow Bay: The Best Of Breaking Benjamin (Clean) | `4:34` |
| 13  | A Perfect Circle        | Weak And Powerless                | Thirteenth Step                                    | `3:16` |
| 14  | Crossfade               | Cold                              | Crossfade                                          | `3:15` |
| 15  | Deftones                | Minerva                           | Deftones                                           | `4:18` |
| 16  | Antimatter              | Wide Awake in the Concrete Asylum | Fear of a Unique Identity                          | `6:48` |
| 17  | Katatonia               | Dispossession                     | Last Fair Deal Gone Down (Deluxe Edition)          | `5:37` |
| 18  | Katatonia               | Tonight's Music                   | Last Fair Deal Gone Down                           | `4:21` |
| 19  | Katatonia               | Passing Bird                      | Last Fair Deal Gone Down                           | `3:39` |
| 20  | ISIS                    | So Did We                         | Panopticon                                         | `7:31` |
| 21  | Breaking Benjamin       | Medicate                          | Saturate                                           | `3:46` |
| 22  | Full Devil Jacket       | Now You Know                      | Full Devil Jacket                                  | `3:46` |
| 23  | HUM                     | I'd Like Your Hair Long           | You'd Prefer An Astronaut                          | `5:24` |
| 24  | Headplate               | Delicate                          | Delicate                                           | `4:58` |
| 25  | Crossfade               | Colors                            | Crossfade                                          | `3:19` |
| 26  | Incert Coin             | Silence Wins                      | Futility                                           | `3:45` |
| 27  | The Letter Black        | Hanging On By A Thread            | Hanging On By A Thread                             | `3:04` |
| 28  | Pillar                  | Hypnotized                        | Where Do We Go From Here                           | `3:51` |
| 29  | Tantric                 | Breakdown                         | Tantric (U.S. Version-Enh'd)                       | `3:11` |
| 30  | HIM                     | Wings of a Butterfly              | Dark Light                                         | `3:32` |
| 31  | ISIS                    | Backlit                           | Panopticon                                         | `7:43` |
| 32  | Slaves on Dope          | Fairy                             | Klepto                                             | `4:11` |
| 33  | Filter                  | Where Do We Go From Here          | The Amalgamut                                      | `5:35` |
| 34  | Pianos Become the Teeth | Pensive                           | Old Pride                                          | `4:34` |
| 35  | Left                    | insecurity                        | My Disease                                         | `5:42` |
| 36  | 22 Even                 | Roses Won't Do                    | Alexithymia                                        | `7:10` |
| 37  | Abandoned Pools         | The Remedy                        | _(Single / Album N/A)_                             | `3:57` |
| 38  | Crowbar                 | In Times of Sorrow                | Sonic Excess In Its Purest Form                    | `2:39` |
| 39  | Antimatter              | Epitaph                           | Planetary Confinement                              | `4:10` |
| 40  | Deftones                | Passenger                         | White Pony                                         | `6:09` |

---

## 2. DJ Bumper & In-Game Scripts

### Station Origin & Management

#### Station Origin (The Love Media Sale) _(Before Katatonia)_

> "You're tuned into WKWS, the only Alternative Rock station left in this godsforsaken city. OK kids, it's time for our hourly history lesson, so if you failed that class in high school, get lost. Anyways, once upon a time, this was the home of Head Radio, owned and operated by Love Media. After their longtime DJ Michael 'Mike' Hunt started balding and a former fan had him arrested for Indecent Exposure, he was fired. Love Media got sick and tired of trying to pander to their key demographic, and the station flipped formats soon after. That ended up being a total failure. Station management got fed up with the new DJ because he, quote, 'hated those entitled little shits.' Eventually, long after the station was taken off the air, Donald Love himself sold us the broadcasting equipment for cheap to cover his extensive medical bills. Now, a decade later, we're barely making ends meet. If we could keep the lights on long enough to fix our bug problem, I probably wouldn't drink so much. These cockroaches are fucking huge! Alright, lecture over. This is 'The Future of Speech' by Katatonia."

#### The Webmaster & Blog Incident _(Intro to Revis)_

> "Yeah yeah... We know our station is weak Upstate. Stop sending us emails asking us to fix it! We can't read any of them because last week, the station's webmaster, Shelly, went crazy one night and started bitching about her ex all over our blog, so we canned her quicker than it took Chinatown to burn down. Unfortunately, no one else cares enough to try to set up a new Web Server. Anyways, here's some Revis."

---

### Signal Dead-Zone & Studio Dysfunction

#### The Sabotaged Antenna _(Outro to Submersed -> Three Days Grace)_

> "That was 'Hollow' by Submersed. Look. We get it, our signal is shit. You can thank the drunk asshole who knocked our antenna off the roof. He's the reason you can barely hear us Upstate. Gods, I hope he gets hit by a bus. This is Three Days Grace with 'Never Too Late.'"

#### Out-of-City Signal & Unpaid Phone Bill _(Outro to Staind -> Anathema)_

> "That was 'Warm Safe Place' by Staind. Gods, I love that track. It really speaks to my depressed inner 16 year old. Oh shit, Mark is handing me a note. _(papers rustling)_ OK. To any of our loyal listeners that live outside the city and tune in only to find that the reception is spotty, don't even try to call us. You won't get through because Alan forgot to pay the phone bill last month. _(crumples paper up)_ Well, shit. Fuck you very much, Alan. This next one is by Anathema. It's called 'A Natural Disaster.' _(fade out)_ This studio is a fuckin' disaster..."

#### Upstate Valley Signal Disclaimer _(Intro to Deftones)_

> "That was 'The Weight of the World' by Antimatter. Look, I'm only going to say this once, so turn it up and rip the knob off you deaf bastards. If you're driving through the Upstate valleys right now and our broadcast sounds like someone frying bacon in a tunnel, tough shit! Climb a ridge so you can hear us better! Just please promise us you'll stop complaining once you do. Up next is 'Minerva' by Deftones."

#### The Broken Studio A/C _(Outro from Deftones -> Antimatter — "Wide Awake in the Concrete Asylum")_

> "Wow, that was breathtaking. You know, I always wanted to start my own radio station. I thought it would be fun, but the studio's air conditioning unit is broken and our janitor, Sergei, won't get off his lazy ass and fix it. So, if I sound upset, fuck off. It's hot as hell in here. Honestly, I wish I were wide awake in the Concrete Asylum Upstate right now—at least those cinderblock walls keep out the humidity, and nobody in there expects me to babysit a cursed mixing board. Until they lock me up, here's one of my favorite new tracks. It's Antimatter with 'Wide Awake in the Concrete Asylum'."

#### More Heat Complaints _(Outro from Crossfade)_

> "That was 'Cold' by Crossfade. Gods, I wish I was cold right now. This heat is making me sweat so now my pores are all clogged. The oil is totally harshing my complexion. They say Hell is hot, but there's no damn way it's hotter than this room is. We'll be right back."

---

### Music, Lifestyle & Promotional Interstitials

#### Existential City Intro

> "We know everyone might not care for this sad shit, but goddammit, life sucks in this city. Get over yourselves. WKWS."

#### The 90s Deep-Cut Justification _(Outro to HUM -> ISIS)_

> "That was HUM with 'I'd Like Your Hair Long,' a track from '95 that Head's programming director swore would 'test poorly with the 18-to-34 demographic.' Luckily, we own the building now, and I brought my CDs with me. Stick around for 'Backlit' by ISIS—it's nearly eight minutes long, so I'm going outside to smoke."

#### Mandatory Local Sponsor Read _(Before Breaking Benjamin's "Medicate")_

> "This block of existential dread is brought to you by the Maibatsu Monstrosity—because nothing says 'I'm deeply alienated by modern society' like getting eleven miles to the gallon on your way to a strip mall. WKWS 94.8."
>
> **DJ:** "Let's get back into it. This one is called 'Medicate.' It's by a great band you might have heard of named Breaking Benjamin."

#### The Reluctant Concert Giveaway _(Into Katatonia Block)_

> "Welcome back to WKWS. We're giving away a pair of lawn tickets to see Revis and Submersed Friday night at Liberty Stadium. Caller nine would get them, but our phone lines are still dead. I know a lot of our listeners smoke way too much pot, but for the love of all that is holy, try to remember this. Please don't attempt to call in—the studio phone always gives me a wild electric shock every time I pick the damn thing up. You can't get through anyway, not until Alan pays the phone company. Hell, even if you could, nobody goes outside after dark. Here's a few tracks I love by Katatonia. Enjoy them while I try to get this stupid handset fixed."

#### Upstate Weather & Switchback Advisory _(Before "Bug Eyes" by Dredg)_

> "_(heavy sigh)_ They're telling me that it's time for traffic and weather: Look, it's real simple, OK? Use your eyes, people! This fog is thick! The guardrails on the roads Upstate are not decorative, so if you're listening to us while doing ninety through the switchbacks, keep it between you and your insurance adjuster. Let's get back to the music. Here's Dredg and their track 'Bug Eyes.'"
