# VersWave

Installable **Liquid Glass Music Player PWA** hosted purely as static files on GitHub Pages (`https://07essi.github.io/VersWave/`). Zero backend, zero tracking, zero audio uploads.

## Features
- **Local Music Library (`MP3`, `FLAC`, `M4A`, `WAV`, `OGG`, `OPUS`, `AAC`)** — drag & drop or pick files/folders. Built-in zero-dependency **ID3v2 / FLAC tag & embedded cover-art parser** plus dynamic accent tinting from album artwork.
- **Built-in Demo Loop** — synthesized stereo ambient WAV rendered locally in memory so you can test playback, seek, equalizer, and visualizer immediately.
- **10-Band Web Audio Equalizer** — `BiquadFilterNode` chain (`32 Hz` → `16 kHz`) + preamp + 7 presets (`Flat`, `Bass Boost`, `Vocal`, `Acoustic`, `Electronic`, `Rock`, `Late Night`).
- **Live Canvas Visualizer** — `Bars`, `Wave`, or `Off` driven by `AnalyserNode` (`prefers-reduced-motion` aware).
- **Synced Lyrics (`LRCLIB`)** — automatic lookup with click-to-seek LRC lines and offline `localStorage` caching.
- **Optional BitChord-Compatible Addon Sources** — paste any **CORS-enabled** `manifest.json` URL (stored only in your browser's `localStorage`; never uploaded or committed). Non-CORS addons are diagnosed honestly so you know to open them in a native client such as [Vers-Spotify](https://github.com/07essi/Vers-Spotify). Encrypted/DRM streams are declined.
- **PWA & Media Controls** — offline app shell service worker, installable manifest, lock-screen Media Session API controls, shuffle/repeat, playback speed (`0.75×`–`1.5×`), sleep timer, and keyboard shortcuts (`Space`, `←/→`, `M`, `N`, `P`, `L`).

## Privacy & Browser CORS Note
- Local audio files never leave your device.
- Addon URLs are saved strictly inside browser `localStorage`.
- Static GitHub Pages sites can only fetch third-party addons that explicitly send `Access-Control-Allow-Origin` and handle CORS preflight. For non-CORS addons, use a native Android/desktop client instead.

## Credits & License
- UI physics & tactile press springs adapted from [`Rahkeen/MaterialGlass`](https://github.com/Rahkeen/MaterialGlass) (MIT).
- Synced lyrics powered by [`LRCLIB`](https://lrclib.net/).
- Released under the [MIT License](LICENSE) by [Sanchit Sharma (@07essi)](https://github.com/07essi).
