# Fabric HQ — "Sunday Studio" Moodboard & Design Direction

> **Product:** Fabric HQ (`https://fabric-hq.vercel.app`)
> **Theme:** *Sunday Studio — Cozy Playful Lounge* (distinct from the amber-wood portfolio aesthetic)
> **Dual Modes:** **Lo-Fi Vinyl Twilight** (dark default) & **Sunlit Sunday Paper** (light toggle)

## Saved Reels & Knowledge Vault Inspiration

Fabric HQ's visual language and tactile motion are synthesized directly from saved Knowledge Vault items:

1. **Tactile Hitstop Feedback Ratio (`heuristic_game_feel_juice` / `concept_game_feel_mechanics`)**
   - *"Game feel is 80% audio-visual freeze and punch, and 20% raw hit collision logic."*
   - **Translation:** Springy press/hover curves (`cubic-bezier(0.34, 1.56, 0.64, 1)`), subtle tactile pops on quick-logs, toggles, and `Cmd+K` opens, and instant optimistic toast feedback.

2. **Color Gamut Subtraction (`heuristic_color_restraint` / `concept_cinematic_color_grading`)**
   - *"Dramatic impact comes from gamut restraint and tonal contrast, not saturation."*
   - **Translation:** Soft twilight slate canvas (`#14151F`) and pillow surfaces (`#1C1E2C`, `#25283A`) paired with four restrained pastel-matte accents: Warm Peach Fizz (`#FF9F7A`), Matcha Sage (`#8CD790`), City-Pop Periwinkle (`#9BB1FF`), and Buttercream (`#F6DC8C`). Light mode swaps to warm cream paper (`#FAF7F0`) with tactile soft-paper offset shadows.

3. **Curated Japanese City Pop & Jazz Fusion Index (`reel`)**
   - *"Create a dedicated deep work playlist featuring instrumental Japanese jazz fusion to maintain an optimal flow state."*
   - **Translation:** Vinyl-shelf, cassette-tape, and warm desk-lamp art direction for the Lounge banner and Knowledge Vault emblem, paired with inline spoken briefing audio playback.

4. **Dopamine Baseline Conservation (`heuristic_dopamine_trough`)**
   - *"Dopamine peaks induce proportional neurochemical troughs; protect baseline over chasing artificial peaks."*
   - **Translation:** Calm, readable hierarchy (`Bricolage Grotesque` headings, `Plus Jakarta Sans` body, `Fira Code` timings), generous breathing room, and zero flashing red alert walls.

5. **Four Pillars of the Flow State Blueprint (`reel`)**
   - *"Strict pre-work ritual combining clear checklists, zero distractions, and an immediate feedback loop."*
   - **Translation:** A 1-line Quick Logger right at the top of the Lounge, persistent left sidebar (collapsing to a mobile bottom tab bar inside Telegram Mini App), and a global `Cmd+K` Command Palette.

## Nano Banana UI Illustrations (`data/cockpit-assets/`)

| Asset | Role | Visual Concept |
| :--- | :--- | :--- |
| `companion.png` | Digital Twin mascot orb | Soft matte clay floating studio companion with tiny headphones & warm lamp glow |
| `lounge-banner.png` | Lounge header accent | Wide sunlit-to-twilight shelf with vinyl record, matcha cup, notebook, warm lamp |
| `vault-emblem.png` | Knowledge Vault header | Stacked cassette tapes, glowing index cards, tiny constellation stars |
| `nightshift-moon.png` | Night-Shift deck | Cozy crescent moon wearing a tiny sleep mask beside a glowing desk lamp |

## Palette Tokens

- **Dark — Lo-Fi Vinyl Twilight (default):**
  - Canvas `#14151F` · Surface `#1C1E2C` · Elevated `#25283A` · Border `#32364E`
  - Accents: Peach `#FF9F7A` · Matcha `#8CD790` · Periwinkle `#9BB1FF` · Buttercream `#F6DC8C`
  - Text: `#F3F0EA` primary · `#A3A7BF` muted
- **Light — Sunlit Sunday Paper:**
  - Canvas `#FAF7F0` · Surface `#FFFFFF` · Elevated `#F2EDE3` · Border `#E3DDD1`
  - Accents: Coral `#E07A5F` · Matcha `#4C9A6E` · Periwinkle `#5B6EE1` · Honey `#D99B26`
  - Text: `#222436` primary · `#676B84` muted
  - Offset shadow: `2px 3px 0 rgba(34,36,54,0.07)`
