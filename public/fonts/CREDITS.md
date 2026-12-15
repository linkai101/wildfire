# Font credits

## KC Leisure Park (Thin, Bold)

- Foundry: Kern Club
- Licence: commercial desktop licence, up to 2 users (the licence PDF came with the files in `asset-inbox/`). It does not say it covers web embedding: check the full EULA, or buy a webfont licence, before the game is published anywhere.
- Used at the owner's request for the game's own text (`--font` in `index.html`). This copy draws only letters and some punctuation (digits, `? ( ) - /` and others are placeholders), so the `@font-face` rules take only those characters (`unicode-range`) and the rest fall through to Kulim Park.
- Copied by hand from `asset-inbox/KC_LeisurePark_1-2_Users/01. Assets/`. Do not publish these files on their own.

## Kulim Park

- Google Fonts, SIL Open Font License 1.1. Loaded from Google Fonts in `index.html`. The fallback for what KC Leisure Park lacks, and the developer tools' font (`--font-tools`).
