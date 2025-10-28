# American Football Scores

A personal **American Football Scores** desktop app built with Electron.  
It lists games by week, supports **playoffs** rounds, and shows a **full-screen live overlay** for a selected game with:
- team logos, score, clock, quarter, red-zone flag, down & distance, last play,
- an optional **animated field** showing ball position,
- **prime-time branding** (SNF/MNF/TNF) with a large hero badge in the overlay,
- a **big kickoff countdown** before the game starts,
- **division standings** view,
- **touchdown video triggers**: play your own videos when a touchdown is detected (6 points).

> **APIs:** Uses public ESPN endpoints. This is a **personal project**; no affiliation with NFL, ESPN, or NBC/Fox/ESPN/Prime Video. Logos/marks belong to their respective owners.

---

## Features

- Week/phase switch (Regular Season / Playoffs); automatic playoff badges:
  - Wild Card, Divisional, Conference Championship (AFC/NFC), Super Bowl.
- Prime-time detection (US/Eastern): **Sunday / Monday / Thursday Night**.
- Favorite team selection and quick filtering.
- Fullscreen overlay with **large** stats bar; **toggle** field view.
- **Touchdown videos** from local `media/touchdowns`:
  - `TD_<TEAM>.mp4` (e.g. `TD_KC.mp4`) and/or `TD_DEFAULT.mp4`.
  - On touchdown detection (only **6-point** scoring plays), the app plays the corresponding clip.
- Dev-only **fake TD injection** to test the trigger without live games.

---

## Folder Structure

```
.
├─ media/
│  └─ touchdowns/
│     ├─ TD_DEFAULT.mp4
│     ├─ TD_KC.mp4
│     └─ … (your team clips)
├─ renderer/
│  ├─ index.html
│  ├─ styles.css
│  ├─ app.js
│  └─ assets/
│     └─ badges/ (snf.png, mnf.png, tnf.png, playoff badges…)
├─ preload.js
├─ main.js
├─ package.json
└─ README.md
```

> The `media/` folder is **tracked** in Git on purpose so your touchdown clips can ship with the app (see `extraResources` in build config).

---

## Touchdown Videos

- Place videos in **`media/touchdowns`** (project root).
- Filenames:
  - **Team-specific:** `TD_<TEAM>.mp4` (e.g., `TD_KC.mp4`, `TD_SF.mp4`).
  - **Fallback:** `TD_DEFAULT.mp4` (used if no team match exists).
- On build, Electron will also look under `resources/media/touchdowns` (production) and fall back to the user data folder:
  - Windows: `%APPDATA%/football-scores/media/touchdowns`.

---

## Development

### Prerequisites
- Node.js 18+ and npm
- Windows (for EXE/MSIX targets)

### Install & Run
```bash
npm install
npm start
```

### Dev Tips
- Open DevTools (Ctrl+Shift+I).
- Manually test a video:
  ```js
  await window.triggerTDVideo('KC');  // or your team code
  ```
- Show summary pings coming from Main (if you enabled the summary debug event):
  ```js
  const off = bridge.onSummary(d => console.log('[SUMMARY]', new Date(d.t).toLocaleTimeString(), d.ok, d.url));
  // later: off();
  ```

### Fake Touchdown (Dev)
After you added the IPC in `main.js` and `preload.js`:
```js
// with an overlay (selected game) open:
await bridge.injectFakeTD({ team: 'KC', after: 1 }); // inject next poll -> should play video
```

---

## Building (Windows)

This project uses `electron-builder`. Below is an example `package.json` build section for **no-installer EXE (portable)** and **MSIX**.

```jsonc
{
  "name": "football-scores",
  "version": "1.0.0",
  "main": "main.js",
  "scripts": {
    "start": "electron .",
    "dist:portable": "electron-builder -w portable",
    "dist:msix": "electron-builder -w msix"
  },
  "build": {
    "appId": "org.schmittdev.footballscores",
    "directories": {
      "output": "dist"
    },
    "files": [
      "main.js",
      "preload.js",
      "renderer/**",
      "package.json"
    ],
    "extraResources": [
      {
        "from": "media",
        "to": "media"
      }
    ],
    "win": {
      "icon": "renderer/assets/icons/app-icon-512.png",
      "target": [
        "portable",
        "msix"
      ]
    },
    "portable": {
      "artifactName": "${productName}-${version}-portable.exe"
    },
    "msix": {
      "artifactName": "${productName}-${version}.msix",
      "displayName": "NFL Live Room",
      "identityName": "com.yourname.footballscores",
      "publisherDisplayName": "Your Name",
      "backgroundColor": "#0b0f14",
      "languages": [ "en-US", "de-DE" ],
      "capabilities": [ "internetClient", "backgroundMediaPlayback" ]
    }
  },
  "devDependencies": {
    "electron": "^30.0.0",
    "electron-builder": "^24.13.3"
  },
  "dependencies": {
    "node-fetch": "^2.6.12"
  }
}
```

- **Build EXE:**
  ```bash
  npm run dist:portable
  ```
- **MSIX (Windows Store/side-loadable package):**
  ```bash
  npm run dist:msix
  ```

> `extraResources` ensures **`media/` ships inside** the built app (`resources/media/…`), so your touchdown clips are available in production.

---

## Prime-time Badges & Assets

Put your badge images here: `renderer/assets/badges/`
- `snf.png`, `mnf.png`, `tnf.png`
- Playoff assets: `wildcard.png`, `divisional.png`, `afc.png`, `nfc.png`, `superbowl.png`

> **Note:** These marks belong to their respective owners. Use only for personal, non-commercial purposes.

---

## Known Limitations

- ESPN endpoints are unofficial and may change without notice.
- Very aggressive 1s polling may be rate-limited; if you see delays, increase to 1.5–2.0s.
- For very large video files in Git, consider **Git LFS** (optional). This repo keeps `media/` in Git by design, per your request.

---

## Troubleshooting

- **No summary traffic visible in DevTools Network:** requests run in Main (node-fetch). Use the included `onSummary` debug event or console timers in the Renderer.
- **Video not playing:** check the console for `[TD]` logs; ensure `TD_<TEAM>.mp4` or `TD_DEFAULT.mp4` exists either in `resources/media/touchdowns` (build) or `%APPDATA%/football-scores/media/touchdowns` (fallback).
- **Prime-time label wrong:** app uses **US/Eastern** to classify SNF/MNF/TNF; kickoff must be around 20–21 ET.

---

## License

Personal use only. No commercial distribution of third-party marks or media included with this app.
