# Pass the curse

A pass-the-phone party game for loud, dark, slightly drunk places. Neon gothic synthwave look.

Hand the phone to a stranger. The screen shouts a one-word command (SMASH! DODGE! POUR! DON'T TOUCH!),
they have about three seconds to do it, and every miss blows out one of three candles. Each run ends with a cursed alias,
a cause of death and a place in the crypt, which is the night's leaderboard saved on that phone. Then they pass it on.

- One self-contained `index.html`. No build step, no dependencies beyond Google Fonts.
- 13 microgames; the pace speeds up every 4 wins. The two-thumb game only appears on touch screens.
- Touch first, with keyboard fallbacks (Space/Enter, arrow keys) for desktop.
- Scores stay in `localStorage` on the device.

Open `index.html` in a phone browser, or serve the folder with any static host.
