# Project SCA: Sound Core Adventure — Open-World Musical RPG Remake (Gemini 4 Carbon)

A complete, single-world 3D musical exploration RPG remake of **Project SCA: Sound Core Adventure**, built with **Vite + TypeScript + Three.js + Web Audio API**. Every 3D mesh, landmark, terrain heightfield, UI glyph, and musical instrument or weather soundscape is generated 100% procedurally at runtime with zero external assets, zero audio files, zero backend dependencies, and zero combat.

---

## 1. How to Run, Test, and Build

Requires **Node.js 18+** and **npm**.

```bash
# 1. Install dependencies
npm install

# 2. Start local development server
npm run dev

# 3. Run headless unit test suite (Vitest)
npm test

# 4. Type-check and build production bundle into dist/
npm run build
```

---

## 2. Controls (Keyboard, Mouse, Accessibility Focus, and Touch)

### Movement & Open-World Exploration
| Input | Action |
| :--- | :--- |
| **`W A S D`** or **Up / Down Arrows** | Move Traveler across the continuous 3D world |
| **Mouse Drag** or **Left / Right Arrows** | Orbit third-person camera |
| **Mouse Wheel** | Zoom camera distance (`4.8m – 16.5m`) |
| **`Shift`** (hold) | Sprint (walk gently without sprinting near shy Heart-Wisp Silences and the Shy Moss-Strider) |
| **`Space`** (in free roam) | Jump; **Hold `Space` mid-air** for **Resonance Glide** (Lv.3+); **Tap `Space` mid-air** for **Harmonic Leap** double-chime (Lv.4+) |
| **`E`** (or click prompt) | Interact with nearby Shrine, Conduit, NPC, Silence, Lore Memory, Waystone, or Optional Ear-Training Trial |
| **`Q`** | **Harmonic Pulse** (Lv.2+) — emits a 3D acoustic ring and guide arc toward the nearest unresolved Silence or unfound Memory |
| **Touch Controls** | Virtual left thumbstick, screen-drag camera orbit, and on-screen `Interact`, `Jump / Glide`, `Sprint`, and `Pulse` buttons (auto-enabled on touch devices; toggleable anytime in `Settings`) |

### The Seven Resonance Stones & Menus
| Input | Action |
| :--- | :--- |
| **`1 – 7`** | Play Resonance Stones 1–7 anytime in free roam, encounters, dialogue, or Compose Studio |
| **`A S D F G H J`** | Play Resonance Stones 1–7 inside all Encounters, NPC Dialogues, and Compose Studio (and in free roam when **Perform Mode `R`** is toggled on; `G H J` also work anytime in free roam) |
| **`Tab` + `Enter`** / **Click / Tap** | Every Resonance Stone is a keyboard-focusable `<button>` operable via `Tab` + `Enter` and pointer/touch |
| **`Space`** (in Encounter / Dialogue) | Replay target melody during listening encounters, or replay/continue NPC dialogue |
| **`R`** | Toggle Free-Roam Perform Mode (`A–J` stone keys vs `WASD` walking) |
| **`M`** | Open / close Topographic World Map & Waystone Travel |
| **`J`** | Open / close Traveler’s Journal (Quests, Instrument Voices & Abilities, Lore Memories) |
| **`C`** | Open / close Melody Codex & Compose Studio |
| **`V`** | Instant True Mute / Unmute toggle |
| **`Esc`** | Close active panel or open Pause / Audio & Accessibility Settings |

---

## 3. The Eight Regions & Musical Modes

All eight regions exist in one continuous `920m × 920m` 3D landscape connected by footpaths, causeways, bridges, and distant skyline landmarks:

1. **Whispering Grove** — **Joy** — **Major (Ionian) Mode**
   - *Landmark*: The Canopy Harp-Tree (`56m` twin-trunked tree strung with golden light-vines)
   - *Signature Melody*: **Sunlit Greeting** (`1-3-5-6-5`) — *"Hello, friend! Let us rejoice together!"*
2. **Stillwater Lake** — **Calm** — **Dorian Mode**
   - *Landmark*: The Bell-Glass Pavilion (multi-tiered jade island pagoda with suspended concentric water-bells)
   - *Signature Melody*: **Mirror-Water Breath** (`1-2-3-5-6-5`) — *"Be still; you are safe here."*
3. **Rain Hollow** — **Sorrow** — **Natural Minor (Aeolian) Mode**
   - *Landmark*: The Weeping Aqueduct (twin-arch canyon viaduct veiled in silver rain-curtains)
   - *Signature Melody*: **Gentle Rain Remembrance** (`6-5-3-2-3-1`) — *"I hear your grief; you do not carry it alone."*
4. **Ember Peaks** — **Courage** — **Mixolydian Mode**
   - *Landmark*: The Great Beacon Forge-Spire (`68m` volcanic watchtower & brass brazier)
   - *Signature Melody*: **Hearthfire Stride** (`1-4-5-7-5-4-5`) — *"Stand tall—let us press onward together!"*
5. **Crystal Spires** — **Wonder** — **Lydian Mode**
   - *Landmark*: The Grand Prism Monolith (cluster of tilted translucent quartz needles with orbiting shards)
   - *Signature Melody*: **Prism Awakening** (`1-3-4-5-7-5`) — *"Look closely—what magic is hidden here?"*
6. **The Sound Core** — **Harmony** — **Unified Harmonic Mode** *(Inner Sanctuary opens once all 5 outer regions are attuned and restored)*
   - *Landmark*: The Gyro-Astrolabe Sanctuary (three colossal concentric rotating sky-rings visible across the world)
   - *Signature Melody*: **Chorus of the Whole Heart** (`1-3-5-4-6-7-5`) — *"Every feeling belongs in our song."*
7. **The Amber Dunes** — **Longing** — **Phrygian Mode** *(Opens after completing the Sound Core climax)*
   - *Landmark*: The Sunken Hourglass Obelisk & spinning desert wind-sails beyond the eastern Mirage Sand-Veil
   - *Signature Melody*: **Dune-Wind Echo** (`1-2-4-5-2-1`) — *"I remember you."*
8. **The Astral Observatory** — **Serenity** — **Harmonic Minor Mode** *(Opens after completing the Sound Core climax)*
   - *Landmark*: The Celestial Orrery Dome crowning the northern starlit summit
   - *Signature Melody*: **Starlight Canopy** (`1-3-5-6-7-5`) — *"We are part of the same sky."*

---

## 4. Main Quest Walkthrough (*The Symphony of Unspoken Hearts* & *Echoes Beyond the Horizon*)

1. **First Five Minutes — Whispering Grove Onboarding**:
   - Awaken in Whispering Grove with **Echo**. Walk forward (`WASD`) and jump (`Space`) or test your **Warm Strings** on Stones `1–7` as Echo guides you without walls of text.
   - Interact (`E`) with the **Shrine of Sunlit Buds** `(-124, -154)` and echo `[1, 3, 5, 6, 5]` to learn **Joy**.
   - Speak with **Lina the Loom-Weaver** `(-112, -136)` and sing **Joy** (either by clicking *Sing Joy* or playing `1-3-5-6-5` live on the stones).
   - Awaken the **Canopy Harp-Tree Conduit** `(-145, -154.5)` to restore Whispering Grove and unlock the **Ocarina** voice.
2. **Voices of the Five Outer Lands (Flexible Exploration Order)**:
   - Travel in any order to **Stillwater Lake**, **Rain Hollow**, **Ember Peaks**, and **Crystal Spires** by following the stone roads and towering horizon landmarks (or pointing Echo via the World Map `M`).
   - In **Stillwater Lake**: Attune the **Lotus Mirror Shrine** `(-175, 62)` to learn Dorian **Calm**, comfort anxious **Ferryman Oren** `(-162, 50)` with **Calm** (playing Joy, Courage, or Sorrow yields gentle characterful guidance explaining why stillness is needed), cross the causeway, and awaken the **Bell-Glass Pavilion Conduit** `(-235, 47.5)`.
   - In **Rain Hollow**: Attune the **Rain-Lily Shrine** `(136, -168)` to learn Natural Minor **Sorrow**, witness mourning **Stonecarver Maren** `(148, -178)` with **Sorrow**, and awaken the **Weeping Aqueduct Conduit** `(162, -195.5)`.
   - In **Ember Peaks**: Climb the northern switchbacks, attune the **Hearth-Ember Shrine** `(-102, 226)` to learn Mixolydian **Courage**, rally hesitant **Bridge-Keeper Taro** `(-108, 238)` with **Courage** to ignite the thermal updrafts, ride/climb to the summit, and awaken the **Great Beacon Conduit** `(-115, 260.5)`.
   - In **Crystal Spires**: Ascend the eastern plateau, attune the **Refraction Shrine** `(204, 116)` to learn Lydian **Wonder**, spark curiosity with **Vesper the Star-Child** `(216, 126)` using **Wonder**, and awaken the **Grand Prism Conduit** `(238, 126.5)`.
3. **Climax — Convergence at the Sound Core**:
   - With all five outer lands shining into the central Gyro-Astrolabe, cross the southern bridge into **The Sound Core** `(0, 20)`.
   - Commune with each of the **Five Hush Aspects** encircling the sanctuary, answering each silent guardian with **Joy**, **Calm**, **Sorrow**, **Courage**, and **Wonder**.
   - Attune the **Altar of Whole Harmony** `(0, 8)` (`1-3-5-4-6-7-5`) and activate **The Central Sound Core Heart** `(0, 20)` to experience the **Sound Core Awakening Ending**, parting the eastern Mirage Sand-Veil and forming the northern Starlight Stairway.
4. **Post-Core Epilogue (*Echoes Beyond the Horizon*) & 10 Side Quests**:
   - Enter **The Amber Dunes** `(350, -45)`, attune Phrygian **Longing** (`1-2-4-5-2-1`, *"I remember you."*), share it with **Kael the Sand-Archivist**, and restore the **Sunken Hourglass Conduit**.
   - Ascend to **The Astral Observatory** `(130, 350)`, attune Harmonic Minor **Serenity** (`1-3-5-6-7-5`, *"We are part of the same sky."*), sing with **Astronomer Lyra**, and restore the **Celestial Orrery Conduit** for the **True Harmonic Completion** finale.
   - Complete all **10 regional Side Quests** (including composing your own 4–8 note song for **Solen** in the Compose Studio and demonstrating 3 regional songs to **Luthier Fenn**), lift all **15 Silences**, and collect all **16 Lore Memories** for `100%` World Restoration.

---

## 5. Where Every Required Feature Lives

| Requirement | Module / File Location |
| :--- | :--- |
| **Pure Domain Types & Save Schema** | `src/core/types.ts` |
| **Seven Resonance Stones (unique color, shape, stepped elevation, `1–7` & `A–J` keys)** | `src/core/stones.ts`, `src/ui/UIManager.ts` (`renderHudAndStones`, `renderStoneShapeSvg`) |
| **8 Musical Modes & Hz Tuning** | `src/core/modes.ts` |
| **8 Regions, Core Gating, Post-Core Gating & Restoration %** | `src/core/regions.ts`, `src/world/PlayerController.ts` (`resolveCollisionsAndGates`) |
| **Signature Melodies, Compose Studio (4–8 notes) & Sliding-Window Recognizer** | `src/core/melodies.ts`, `src/ui/UIManager.ts` (`renderCodexModal`) |
| **Order-Not-Timing Judge, Zero Lost Progress, 2-Miss Contour, 3-Miss Guiding Light, Optional Ear Trials** | `src/core/melodyJudge.ts` |
| **Main Quest Chain, 10 Side Quests & Non-Punishing Emotional Dialogue** | `src/core/quests.ts`, `src/core/GameStateManager.ts` |
| **Resonance XP/Levels, 5 Instrument Voices & 4 Traversal Abilities** | `src/core/progression.ts` |
| **Shared Deterministic Terrain Heightfield, 15 NPCs, 15 Silences, 16 Memories, 5 Ear Trials** | `src/core/worldData.ts` |
| **Versioned `localStorage` Save / Continue / New Game / Reset & `prefers-reduced-motion`** | `src/core/saveSystem.ts` |
| **Live Web Audio Synthesizer (5 Voices, 8 Modal Beds, NPC Timbres, Weather, Silences, True Mute)** | `src/audio/SoundEngine.ts` |
| **Continuous 3D Open World, 8 Landmarks, Day/Night Cycle & Weather Particles** | `src/world/WorldScene.ts` |
| **Third-Person Traveler, Echo Companion, Sprint/Jump/Glide/Leap & Updrafts** | `src/world/PlayerController.ts`, `src/world/WorldEntities.ts` |
| **Shaped Visual Sound Ripples, Topographic Map, Journal, Codex, Settings & Touch UI** | `src/ui/UIManager.ts`, `src/ui/TouchControls.ts`, `src/styles/main.css` |

---

## 6. Key Design & Performance Decisions

- **Music as a True Nonverbal Language**: Rather than treating melodies as static puzzle passwords, learned regional phrases and player-composed phrases work both through dialogue cards and via a real-time **sliding-window stone recognizer** (`recognizePlayedMelody`). Players can walk gently up to an NPC or shy Heart-Wisp in the 3D world and play `[1, 2, 3, 5, 6, 5]` out loud on their equipped instrument to communicate `"Be still; you are safe here."` Wrong emotional choices never deduct progress or scold—NPCs respond with gentle nonverbal posture/glyphs and poetic hints explaining what their heart needs.
- **Multi-Sensory Accessibility by Construction**: The 7 Resonance Stones sit on an ascending vertical pitch staircase (`0px` to `36px` elevation) paired with 7 distinct geometric silhouettes (`circle`, `triangle`, `square`, `diamond`, `pentagon`, `hexagon`, `7-point star`), 7 high-contrast colors, dual key rows (`1–7` and `A–J`), `Tab`+`Enter` button semantics, and touch targets. Every note emitted by the player, Echo, a Shrine, or an NPC spawns a matching shaped visual ripple on screen even when audio is muted.
- **Four Distinct Non-Combat Silence Archetypes**: Silences vary mechanically across *Echo-Listen Spheres* (memory & listening), *Spatial Triad Rings* (walking physically into 3D ground rings to sound chord degrees in space), *Heart-Wisps* (approaching gently without sprinting and singing an empathetic emotion), and *Harmony-Mending* (gathering scattered chime-shards across terrain ledges before waking a broken wind-harp).
- **Laptop Frame-Rate Optimization**:
  - Pixel ratio is capped at `Math.min(window.devicePixelRatio, 1.75)`.
  - One shared mathematical terrain heightfield (`getTerrainHeight`) eliminates expensive raycasting per frame.
  - Hundreds of trees, boulders, crystals, and pillars use `THREE.InstancedMesh` batches (4 instanced draw calls total).
  - Terrain restoration updates modify the existing vertex color attribute buffer in-place only when a region’s restoration percentage changes.
  - Hot-loop vectors and colors (`_forward`, `_right`, `_moveDir`, `_scratchColorA`, etc.) are pre-allocated at module scope to avoid per-frame garbage collection churn, and weather uses a single camera-wrapped 600-point buffer.

---

## 7. Known Limitations

- **Procedural Low-Poly Silhouettes**: Because all visuals are generated mathematically with zero external 3D models or textures, characters and creatures (such as NPCs and the Shy Moss-Strider) use stylized geometric cloak-and-lantern silhouettes paired with expressive overhead glyph badges rather than skeletal-rigged facial animations.
- **Browser Autoplay Policy**: Web browsers suspend `AudioContext` until the first user gesture; audio synthesis initializes cleanly on clicking `New Journey`, `Continue Journey`, or any settings/stone button on the Title Screen.
- **Single Save Slot**: Progress auto-saves to a single versioned `localStorage` slot (`sca_remake_gemini4_carbon_save_v1`), with `Continue`, `New Journey`, manual `Save Journey Now`, and two-step `Reset Save Data` controls.

---

## 8. Unit Test Suite & Exact Counts

`npm test` runs **6 test files** containing **21 passing unit tests** via Vitest:

- `tests/melodyJudge.test.ts` — **7 tests** (7-stone uniqueness of color/shape/position/keys, `1–7` & `A–J` mapping, order-not-timing independence across irregular delays, zero lost progress on wrong note, 2-miss `rises`/`falls`/`stays` contour hints, 3-miss automatic Guiding Light activation, manual Guiding Light toggle, and Optional Ear-Training Trial flash hiding with preserved assists).
- `tests/regions.test.ts` — **4 tests** (all 8 regional identities/modes and exact post-Core meanings, flexible non-linear outer-5 restoration order, Sound Core gating + post-Core gating for Amber Dunes & Astral Observatory, and `0% -> 100%` regional restoration math).
- `tests/quests.test.ts` — **3 tests** (main quest + 10 side quests verification, gentle non-punishing responses on wrong emotional melody choices across 4 main-quest NPCs, and full progression through Sound Core, Post-Core Epilogue, and `100%` World Completion).
- `tests/worldAndModes.test.ts` — **3 tests** (strictly ascending Stone 1–7 frequencies across all 8 musical modes, regional center coordinate lookup, and dry above-water terrain elevation invariants for every Shrine, Conduit, Waystone, NPC, Silence, Lore Memory, and Optional Ear Trial).
- `tests/progression.test.ts` — **2 tests** (XP/level thresholds, traversal unlocks, all 5 instrument voice unlocks & equipping, Compose Studio 4–8 note validation, and free-play sliding-window melody recognition).
- `tests/saveSystem.test.ts` — **2 tests** (`localStorage` save/detect/load/reset round-trip including custom composed melodies, `prefers-reduced-motion`, mute/volume settings, and corrupt-JSON resilience).
