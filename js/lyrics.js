/* Synced lyrics client using LRCLIB (open, free, CORS-enabled) with localStorage cache. */
window.VersLyrics = (() => {
  "use strict";
  const CACHE_KEY = "vw-lyrics-cache-v1";

  function loadCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY) || "{}"); } catch { return {}; }
  }
  function saveCache(map) {
    try {
      const keys = Object.keys(map);
      if (keys.length > 40) keys.slice(0, keys.length - 40).forEach((k) => delete map[k]);
      localStorage.setItem(CACHE_KEY, JSON.stringify(map));
    } catch { /* ignore quota */ }
  }

  function parseLrc(raw) {
    if (!raw) return [];
    const lines = [];
    for (const row of raw.split(/\r?\n/)) {
      const matches = [...row.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
      if (!matches.length) continue;
      const text = row.replace(/\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/g, "").trim();
      for (const m of matches) {
        const min = parseInt(m[1], 10);
        const sec = parseInt(m[2], 10);
        const msStr = (m[3] || "0").padEnd(3, "0").slice(0, 3);
        const time = min * 60 + sec + parseInt(msStr, 10) / 1000;
        if (text) lines.push({ time, text });
      }
    }
    return lines.sort((a, b) => a.time - b.time);
  }

  async function fetchForTrack({ title, artist, album, duration }) {
    const t = (title || "").trim();
    const a = (artist || "").trim();
    if (!t || a === "VersWave Synth") return { status: "empty", synced: [], plain: "" };
    const cleanArtist = a === "Local File" ? "" : a;
    const key = `${cleanArtist.toLowerCase()}::${t.toLowerCase()}`;
    const cache = loadCache();
    if (cache[key]) return cache[key];

    try {
      const params = new URLSearchParams({ track_name: t });
      if (cleanArtist) params.set("artist_name", cleanArtist);
      if (album && album !== "Local Library") params.set("album_name", album);
      if (duration > 5) params.set("duration", String(Math.round(duration)));

      let res = await fetch(`https://lrclib.net/api/get?${params}`);
      let data = res.ok ? await res.json() : null;
      if (!data) {
        const sp = new URLSearchParams({ q: `${cleanArtist} ${t}`.trim() });
        res = await fetch(`https://lrclib.net/api/search?${sp}`);
        if (res.ok) {
          const list = await res.json();
          data = Array.isArray(list) ? list.find((x) => x.syncedLyrics) || list[0] : null;
        }
      }
      if (!data || (!data.syncedLyrics && !data.plainLyrics)) {
        return { status: "none", synced: [], plain: "" };
      }
      const out = {
        status: data.syncedLyrics ? "synced" : "plain",
        synced: data.syncedLyrics ? parseLrc(data.syncedLyrics) : [],
        plain: data.plainLyrics || ""
      };
      cache[key] = out;
      saveCache(cache);
      return out;
    } catch {
      return { status: "error", synced: [], plain: "" };
    }
  }

  return { fetchForTrack, parseLrc };
})();
