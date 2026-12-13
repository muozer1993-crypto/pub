# Two games for loud, dark places

Neon gothic synthwave look. Each game is one self-contained HTML file with no build step and no dependencies beyond Google Fonts. Everything stays in `localStorage` on the device.

## Pass the curse (`index.html`)

A pass-the-phone party game for a table of friends. The screen shouts a one-word command (SMASH! DODGE! POUR! DON'T TOUCH!),
the player has about three seconds to do it, and every miss blows out one of three candles. Each run ends with a cursed alias,
a cause of death and a place in the crypt, which is the night's leaderboard. Then the phone goes to the next player.

- 13 microgames; the pace speeds up every 4 wins. The two-thumb game only appears on touch screens.
- Touch first, with keyboard fallbacks (Space/Enter, arrow keys) for desktop.

## Split Seven (`split-seven.html`)

A one-minute icebreaker for meeting one person at a gig. The phone never travels: you hand it to the person next to you
and keep one finger on it yourself.

1. They tap I'M IN. You both tap along to the band's kick drum for 12 seconds: you on the cyan top half, them on the pink bottom half.
   Taps less than 70 ms apart count as SYNC.
2. The phone roasts your timing in real milliseconds ("PINK RUSHES. CYAN DRAGS. 40 MS. EVERY. SINGLE. TIME.").
3. They pick a gothic word, you finish it with a boring one: you are now a band (Vampire Aerobics).
4. Each of you picks a music story you owe the other (B-sides), they hand the phone back, and you hold to press a split 7".
5. The record shows your taps etched into the grooves, the tempo, your interval (Unison down to Tritone) and the story prompts
   to photograph. Then you tell yours first.

- Owner setup on first launch: venue name, sound, and tips (Do Not Disturb, screen pinning).
- Hold the × for a second to scrap a take. Long-press the logo for the crate of tonight's records. BURN deletes one.
- Desktop test keys: F = cyan, J = pink, 1-3 = pick, Enter = next or hold to press, hold Esc = scrap.
- The phone never listens to the room: it compares the two players with each other, so it works between sets too.

Open either file in a phone browser, or serve the folder with any static host.
