/* Generic BitChord-compatible Addon Client (browser CORS-enabled addons only).
   Stores user-pasted URLs strictly in localStorage; never sends tokens elsewhere. */
window.VersAddon = (() => {
  "use strict";
  const STORE_KEY = "vw-addons-v1";

  function normalizeBase(raw) {
    let url = (raw || "").trim();
    if (!url) return "";
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    url = url.replace(/[?#].*$/, "").replace(/\/manifest\.json$/i, "").replace(/\/+$/, "");
    return url;
  }

  function list() {
    try {
      const arr = JSON.parse(localStorage.getItem(STORE_KEY) || "[]");
      return Array.isArray(arr) ? arr : [];
    } catch { return []; }
  }
  function save(arr) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(arr)); } catch { /* ignore */ }
  }
  function remove(baseUrl) {
    save(list().filter((a) => a.baseUrl !== baseUrl));
  }

  function redactHost(baseUrl) {
    try { return new URL(baseUrl).host; } catch { return "addon server"; }
  }

  async function probeAndAdd(rawUrl) {
    const baseUrl = normalizeBase(rawUrl);
    if (!baseUrl) throw new Error("Enter a valid https:// addon manifest URL.");
    let parsed;
    try { parsed = new URL(baseUrl); } catch { throw new Error("Invalid URL format."); }
    if (!/^https?:$/.test(parsed.protocol)) throw new Error("Only http:// or https:// URLs are supported.");

    let res;
    try {
      res = await fetch(`${baseUrl}/manifest.json`, { method: "GET", headers: { Accept: "application/json" } });
    } catch {
      throw new Error(
        `Browser blocked the request to ${redactHost(baseUrl)} (CORS or network error). Static GitHub Pages apps can only call addons that return Access-Control-Allow-Origin. Use a native client like Vers-Spotify / BitChord for non-CORS addons.`
      );
    }
    if (!res.ok) throw new Error(`Addon returned HTTP ${res.status} on /manifest.json.`);
    let manifest;
    try { manifest = await res.json(); } catch { throw new Error("Endpoint did not return valid JSON."); }
    if (!manifest || !String(manifest.id || "").trim()) {
      throw new Error("Response is missing a valid addon id in manifest.json.");
    }
    const resources = Array.isArray(manifest.resources) ? manifest.resources : [];
    const hasSearch = resources.length === 0 || resources.some((r) => String(r).toLowerCase() === "search");
    if (!hasSearch) {
      throw new Error(`This addon declares [${resources.join(", ")}] — search is required.`);
    }
    if (manifest.bitchordAuth === true || manifest.bitchordAuth === "true" || manifest.bitchordAuth === 1) {
      throw new Error("This addon requires native BitChord app attestation (bitchordAuth) and cannot run in a browser.");
    }
    const qualitySetting = Array.isArray(manifest.settings)
      ? manifest.settings.find((s) => s && s.key === "quality")
      : null;
    const qualityOptions = qualitySetting && Array.isArray(qualitySetting.options)
      ? qualitySetting.options.map((o) => ({ value: String(o.value ?? ""), label: String(o.label ?? o.value ?? "") })).filter((o) => o.value)
      : [];
    const defaultQuality = qualitySetting?.default ? String(qualitySetting.default) : (qualityOptions[0]?.value || "");

    const entry = {
      id: String(manifest.id),
      name: String(manifest.name || manifest.id),
      version: String(manifest.version || ""),
      baseUrl,
      host: parsed.host,
      resources,
      qualityOptions,
      quality: defaultQuality,
      addedAt: Date.now()
    };
    const next = list().filter((a) => a.baseUrl !== baseUrl);
    next.unshift(entry);
    save(next);
    return entry;
  }

  function updateQuality(baseUrl, quality) {
    save(list().map((a) => (a.baseUrl === baseUrl ? { ...a, quality } : a)));
  }

  async function search(addon, query) {
    const q = (query || "").trim();
    if (!q) return [];
    const params = new URLSearchParams({ q });
    if (addon.quality) params.set("quality", addon.quality);
    const res = await fetch(`${addon.baseUrl}/search?${params}`, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`Search failed (HTTP ${res.status}).`);
    const data = await res.json();
    const rows = Array.isArray(data?.tracks) ? data.tracks : [];
    return rows.map((r) => ({
      id: `addon:${addon.baseUrl}:${r.id}`,
      addonTrackId: String(r.id),
      addonBaseUrl: addon.baseUrl,
      addonQuality: addon.quality || "",
      source: "addon",
      sourceName: addon.name,
      title: String(r.title || "Untitled"),
      artist: String(r.artist || "Unknown artist"),
      album: String(r.album || addon.name),
      duration: Number(r.duration) > 0 ? Number(r.duration) : 0,
      artwork: String(r.artworkURL || r.albumArtworkURL || ""),
      format: String(r.audioQuality || r.format || "STREAM").toUpperCase(),
      url: typeof r.streamURL === "string" && r.streamURL ? r.streamURL : ""
    }));
  }

  async function resolveStream(track) {
    if (track.url) return track.url;
    const params = new URLSearchParams();
    if (track.addonQuality) params.set("quality", track.addonQuality);
    const qs = params.toString();
    const path = `${track.addonBaseUrl}/stream/${encodeURIComponent(track.addonTrackId)}${qs ? `?${qs}` : ""}`;
    const res = await fetch(path, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`Stream lookup failed (HTTP ${res.status}).`);
    const data = await res.json();
    if (data?.encrypted && data.encrypted !== false && String(data.encrypted).toLowerCase() !== "false") {
      throw new Error("Encrypted/DRM stream refused by browser player.");
    }
    if (!data?.url) throw new Error(data?.error || "Addon returned no playable stream URL.");
    return String(data.url);
  }

  return { list, probeAndAdd, remove, updateQuality, search, resolveStream, redactHost };
})();
