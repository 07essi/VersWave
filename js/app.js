/* VersWave App Controller — local library, playlists/likes, EQ, LRCLIB lyrics,
   optional CORS-enabled BitChord addons, Media Session API, and PWA registration. */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const audio = $("audio");
  const LIKES_KEY = "vw-likes-v1";
  const EQ_KEY = "vw-eq-v1";
  const THEME_KEY = "vw-theme";

  const state = {
    tracks: [],
    queue: [],
    currentId: null,
    filter: "all",
    query: "",
    shuffle: false,
    repeat: "off", // off | all | one
    likes: new Set(loadJson(LIKES_KEY, [])),
    eq: loadJson(EQ_KEY, { preset: "Flat", gains: Array(10).fill(0), preamp: 0 }),
    lyrics: { status: "empty", synced: [], plain: "", activeIdx: -1 },
    sleepTimer: 0,
    sleepMin: 0,
    sampleLoaded: false
  };

  function loadJson(k, fb) {
    try { return JSON.parse(localStorage.getItem(k) || "null") ?? fb; } catch { return fb; }
  }
  function saveJson(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ }
  }
  function fmtTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "0:00";
    const s = Math.floor(sec);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }
  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  let toastTid = 0;
  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTid);
    toastTid = setTimeout(() => el.classList.remove("show"), 2200);
  }

  // Theme
  function applyTheme(mode) {
    document.documentElement.dataset.theme = mode;
    const dark = mode === "dark";
    $("theme-btn").setAttribute("aria-pressed", String(dark));
    $("meta-theme").content = dark ? "#080b13" : "#f3f6fa";
    saveJson(THEME_KEY, mode);
    if (!currentTrack()?.artwork) {
      document.documentElement.style.removeProperty("--accent");
    }
    window.VersAudio.kickViz();
  }
  $("theme-btn").addEventListener("click", () => {
    applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  });

  // Tabs (desktop + mobile) with MaterialGlass sliding pill positioning
  function movePill(tabBtn) {
    const track = $("top-tabs");
    const pill = $("top-pill");
    if (!track || !pill || !tabBtn || tabBtn.offsetWidth === 0) return;
    pill.style.opacity = "1";
    pill.style.width = `${tabBtn.offsetWidth}px`;
    pill.style.transform = `translate3d(${tabBtn.offsetLeft}px, 0, 0)`;
    pill.style.transition = "transform 280ms cubic-bezier(0.22,1,0.36,1), width 280ms cubic-bezier(0.22,1,0.36,1), opacity 180ms";
  }
  function switchTab(name) {
    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.setAttribute("aria-selected", String(btn.dataset.tab === name));
    });
    document.querySelectorAll(".pane").forEach((p) => p.classList.toggle("active", p.id === `pane-${name}`));
    const topBtn = document.querySelector(`#top-tabs [data-tab="${name}"]`);
    if (topBtn) movePill(topBtn);
  }
  document.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });
  window.addEventListener("resize", () => {
    const act = document.querySelector('#top-tabs [aria-selected="true"]');
    if (act) movePill(act);
  });

  // Helpers
  function currentTrack() {
    return state.tracks.find((t) => t.id === state.currentId) ||
           state.queue.find((t) => t.id === state.currentId) || null;
  }
  function likeKey(t) {
    return `${(t.artist || "").toLowerCase()}::${(t.title || "").toLowerCase()}`;
  }
  function isLiked(t) { return t ? state.likes.has(likeKey(t)) : false; }

  // Rendering
  function artHtml(url) {
    if (url) return `<img src="${esc(url)}" alt="" loading="lazy" />`;
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`;
  }

  function filteredTracks() {
    const q = state.query.toLowerCase();
    return state.tracks.filter((t) => {
      if (state.filter === "liked" && !isLiked(t)) return false;
      if (state.filter === "local" && t.source !== "local" && t.source !== "sample") return false;
      if (state.filter === "addon" && t.source !== "addon") return false;
      if (q && !(`${t.title} ${t.artist} ${t.album} ${t.sourceName}`.toLowerCase().includes(q))) return false;
      return true;
    });
  }

  function renderLibrary() {
    const list = $("track-list");
    const rows = filteredTracks();
    const localCount = state.tracks.filter((t) => t.source === "local").length;
    const addonCount = state.tracks.filter((t) => t.source === "addon").length;
    $("lib-summary").textContent = state.tracks.length
      ? `${localCount} local · ${addonCount} addon · nothing uploaded`
      : "Drop audio files locally — nothing is ever uploaded.";

    if (!rows.length) {
      list.innerHTML = state.tracks.length
        ? `<div class="empty-state">No matches. Press <strong>Enter</strong> in search to query connected CORS-enabled addons.</div>`
        : `<div class="empty-state">No tracks yet. Hit <strong>Demo Loop</strong> to test the equalizer &amp; visualizer instantly, or add your own files.</div>`;
      return;
    }
    list.innerHTML = rows.map((t) => {
      const playing = t.id === state.currentId;
      return `
        <div class="track-row ${playing ? "playing" : ""}" role="button" tabindex="0" data-play-id="${esc(t.id)}">
          <div class="track-art">${artHtml(t.artwork)}</div>
          <div class="track-meta">
            <div class="track-title">${esc(t.title)}</div>
            <div class="track-sub">${esc(t.artist)}${t.album ? ` · ${esc(t.album)}` : ""}</div>
          </div>
          <span class="badge">${esc(t.format || "AUDIO")}</span>
          <span class="badge">${t.duration > 0 ? fmtTime(t.duration) : "—"}</span>
        </div>`;
    }).join("");
    list.querySelectorAll("[data-play-id]").forEach((el) => {
      const playIt = () => playById(el.dataset.playId, true);
      el.addEventListener("click", playIt);
      el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); playIt(); } });
    });
  }

  function renderQueue() {
    $("queue-count").textContent = `${state.queue.length} track${state.queue.length === 1 ? "" : "s"} in queue`;
    const box = $("queue-list");
    if (!state.queue.length) {
      box.innerHTML = `<div class="empty-state">Queue fills automatically when you play a song from your library.</div>`;
      return;
    }
    box.innerHTML = state.queue.map((t) => `
      <div class="track-row ${t.id === state.currentId ? "playing" : ""}" role="button" tabindex="0" data-q-id="${esc(t.id)}">
        <div class="track-art">${artHtml(t.artwork)}</div>
        <div class="track-meta">
          <div class="track-title">${esc(t.title)}</div>
          <div class="track-sub">${esc(t.artist)}</div>
        </div>
        <span class="badge">${esc(t.format || "AUDIO")}</span>
        <span class="badge">${t.duration > 0 ? fmtTime(t.duration) : "—"}</span>
      </div>`).join("");
    box.querySelectorAll("[data-q-id]").forEach((el) => {
      el.addEventListener("click", () => playById(el.dataset.qId, false));
    });
  }

  function renderNowPlaying(t) {
    const title = t ? t.title : "Nothing playing";
    const artist = t ? `${t.artist}${t.album ? ` · ${t.album}` : ""}` : "Add files or start Demo Loop";
    $("np-title").textContent = title;
    $("np-artist").textContent = artist;
    $("np-codec").textContent = t ? `${t.format || "AUDIO"}${t.sourceName ? ` · ${t.sourceName}` : ""}` : "READY";
    $("dock-title").textContent = t ? t.title : "VersWave";
    $("dock-artist").textContent = t ? t.artist : "Ready to play";
    $("cover-wrap").innerHTML = t && t.artwork
      ? `<img src="${esc(t.artwork)}" alt="${esc(t.title)} cover" />`
      : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`;
    $("dock-art").innerHTML = artHtml(t?.artwork || "");
    const liked = isLiked(t);
    $("like-btn").classList.toggle("active", liked);
    $("like-btn").setAttribute("aria-pressed", String(liked));
    const heartSvg = $("like-btn").querySelector("svg");
    if (heartSvg) heartSvg.setAttribute("fill", liked ? "currentColor" : "none");

    if (t?.artwork) {
      window.VersTags.sampleAccent(t.artwork).then((col) => {
        if (currentTrack()?.id === t.id && col) {
          document.documentElement.style.setProperty("--accent", col);
          window.VersAudio.kickViz();
        }
      });
    } else {
      document.documentElement.style.removeProperty("--accent");
    }

    if ("mediaSession" in navigator && t) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: t.title,
          artist: t.artist,
          album: t.album || "VersWave",
          artwork: t.artwork ? [{ src: t.artwork, sizes: "512x512" }] : [{ src: "assets/icon-512.png", sizes: "512x512", type: "image/png" }]
        });
      } catch { /* ignore */ }
    }
  }

  function updatePlayIcons() {
    const playing = !audio.paused && !audio.ended;
    $("play-btn").setAttribute("aria-label", playing ? "Pause" : "Play");
    $("play-ico").innerHTML = playing
      ? `<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>`
      : `<polygon points="6 4 20 12 6 20 6 4"/>`;
    $("cover-wrap").classList.toggle("is-playing", playing);
    if (playing) window.VersAudio.kickViz();
  }

  // Lyrics
  async function loadLyrics(track) {
    const box = $("lyrics-box");
    state.lyrics = { status: "loading", synced: [], plain: "", activeIdx: -1 };
    if (!track || track.source === "sample") {
      box.innerHTML = `<div class="empty-state" style="padding:16px 8px">Built-in synth loop — load a real song to fetch synced lyrics via <strong>LRCLIB</strong>.</div>`;
      return;
    }
    box.innerHTML = `<div class="empty-state" style="padding:16px 8px">Looking up lyrics on LRCLIB…</div>`;
    const res = await window.VersLyrics.fetchForTrack(track);
    if (currentTrack()?.id !== track.id) return;
    state.lyrics = { ...res, activeIdx: -1 };
    if (res.status === "synced" && res.synced.length) {
      box.innerHTML = res.synced.map((ln, idx) =>
        `<button class="lyric-line" type="button" data-ltime="${ln.time}" data-lidx="${idx}">${esc(ln.text)}</button>`
      ).join("");
      box.querySelectorAll("[data-ltime]").forEach((btn) => {
        btn.addEventListener("click", () => {
          audio.currentTime = Number(btn.dataset.ltime);
          if (audio.paused) audio.play().catch(() => {});
        });
      });
    } else if (res.status === "plain" && res.plain) {
      box.innerHTML = `<div class="lyrics-plain">${esc(res.plain)}</div>`;
    } else {
      box.innerHTML = `<div class="empty-state" style="padding:16px 8px">${res.status === "error" ? "Could not reach LRCLIB right now." : "No lyrics found for this track."}</div>`;
    }
  }

  function syncLyricsHighlight(time) {
    if (state.lyrics.status !== "synced" || !state.lyrics.synced.length) return;
    let idx = -1;
    for (let i = 0; i < state.lyrics.synced.length; i++) {
      if (state.lyrics.synced[i].time <= time + 0.15) idx = i;
      else break;
    }
    if (idx === state.lyrics.activeIdx) return;
    const prev = $("lyrics-box").querySelector(".lyric-line.active");
    if (prev) prev.classList.remove("active");
    state.lyrics.activeIdx = idx;
    if (idx >= 0) {
      const el = $("lyrics-box").querySelector(`[data-lidx="${idx}"]`);
      if (el) {
        el.classList.add("active");
        const box = $("lyrics-box");
        box.scrollTop = Math.max(0, el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2);
      }
    }
  }

  // Playback
  async function playById(id, rebuildQueue = false) {
    const t = state.tracks.find((x) => x.id === id) || state.queue.find((x) => x.id === id);
    if (!t) return;
    if (rebuildQueue) {
      const list = filteredTracks();
      state.queue = list.length ? [...list] : [...state.tracks];
    }
    state.currentId = t.id;
    renderLibrary();
    renderQueue();
    renderNowPlaying(t);

    let playUrl = t.url;
    if (t.source === "addon" && !playUrl) {
      toast("Resolving stream…");
      try {
        playUrl = await window.VersAddon.resolveStream(t);
        t.url = playUrl;
      } catch (err) {
        toast(err.message || "Could not load stream.");
        return;
      }
    }

    if (t.source === "local" || t.source === "sample") {
      audio.removeAttribute("crossorigin");
    } else {
      audio.crossOrigin = "anonymous";
    }
    audio.src = playUrl;
    audio.playbackRate = Number($("speed-sel").value) || 1;
    window.VersAudio.ensureGraph(audio);
    window.VersAudio.resume();
    try {
      await audio.play();
    } catch {
      toast("Press Play to start audio.");
    }
    updatePlayIcons();
    loadLyrics(t);
  }

  function stepTrack(delta) {
    if (!state.queue.length) return;
    const idx = state.queue.findIndex((t) => t.id === state.currentId);
    if (state.shuffle && state.queue.length > 1 && delta > 0) {
      let nextIdx = idx;
      while (nextIdx === idx) nextIdx = Math.floor(Math.random() * state.queue.length);
      playById(state.queue[nextIdx].id, false);
      return;
    }
    const next = (idx + delta + state.queue.length) % state.queue.length;
    playById(state.queue[next].id, false);
  }

  audio.addEventListener("play", updatePlayIcons);
  audio.addEventListener("pause", updatePlayIcons);
  audio.addEventListener("ended", () => {
    if (state.repeat === "one") { audio.currentTime = 0; audio.play().catch(() => {}); return; }
    const idx = state.queue.findIndex((t) => t.id === state.currentId);
    if (state.repeat === "all" || state.shuffle || (idx >= 0 && idx < state.queue.length - 1)) {
      stepTrack(1);
    } else {
      updatePlayIcons();
    }
  });
  audio.addEventListener("timeupdate", () => {
    const dur = audio.duration || currentTrack()?.duration || 0;
    $("time-cur").textContent = fmtTime(audio.currentTime);
    $("time-dur").textContent = fmtTime(dur);
    if (dur > 0) $("seek-bar").value = String((audio.currentTime / dur) * 100);
    syncLyricsHighlight(audio.currentTime);
  });
  audio.addEventListener("loadedmetadata", () => {
    const t = currentTrack();
    if (t && Number.isFinite(audio.duration) && !t.duration) {
      t.duration = audio.duration;
      renderLibrary();
      renderQueue();
    }
  });

  $("seek-bar").addEventListener("input", () => {
    const dur = audio.duration || 0;
    if (dur > 0) audio.currentTime = (Number($("seek-bar").value) / 100) * dur;
  });
  $("play-btn").addEventListener("click", () => {
    if (!currentTrack()) {
      if (state.tracks.length) playById(state.tracks[0].id, true);
      else loadSampleAndPlay();
      return;
    }
    window.VersAudio.ensureGraph(audio);
    window.VersAudio.resume();
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  });
  $("prev-btn").addEventListener("click", () => {
    if (audio.currentTime > 3) audio.currentTime = 0;
    else stepTrack(-1);
  });
  $("next-btn").addEventListener("click", () => stepTrack(1));
  $("shuffle-btn").addEventListener("click", () => {
    state.shuffle = !state.shuffle;
    $("shuffle-btn").classList.toggle("active", state.shuffle);
    $("shuffle-btn").setAttribute("aria-pressed", String(state.shuffle));
    toast(state.shuffle ? "Shuffle on" : "Shuffle off");
  });
  $("repeat-btn").addEventListener("click", () => {
    const order = ["off", "all", "one"];
    state.repeat = order[(order.indexOf(state.repeat) + 1) % order.length];
    const btn = $("repeat-btn");
    btn.classList.toggle("active", state.repeat !== "off");
    btn.dataset.mode = state.repeat;
    btn.setAttribute("aria-label", `Repeat mode: ${state.repeat}`);
    toast(`Repeat: ${state.repeat}`);
  });
  $("vol-bar").addEventListener("input", () => { audio.volume = Number($("vol-bar").value); audio.muted = false; });
  $("mute-btn").addEventListener("click", () => { audio.muted = !audio.muted; $("mute-btn").classList.toggle("active", audio.muted); });
  $("speed-sel").addEventListener("change", () => { audio.playbackRate = Number($("speed-sel").value) || 1; });
  $("like-btn").addEventListener("click", () => {
    const t = currentTrack();
    if (!t) return;
    const k = likeKey(t);
    if (state.likes.has(k)) state.likes.delete(k);
    else state.likes.add(k);
    saveJson(LIKES_KEY, [...state.likes]);
    renderNowPlaying(t);
    renderLibrary();
  });
  $("clear-queue-btn").addEventListener("click", () => {
    state.queue = currentTrack() ? [currentTrack()] : [];
    renderQueue();
    toast("Queue cleared");
  });

  // Sleep timer cycle (Off -> 15 -> 30 -> 60 -> Off)
  $("sleep-btn").addEventListener("click", () => {
    const steps = [0, 15, 30, 60];
    state.sleepMin = steps[(steps.indexOf(state.sleepMin) + 1) % steps.length];
    clearTimeout(state.sleepTimer);
    $("sleep-btn").classList.toggle("active", state.sleepMin > 0);
    $("sleep-btn").title = state.sleepMin ? `Sleep timer (${state.sleepMin} min)` : "Sleep timer (Off)";
    if (state.sleepMin > 0) {
      state.sleepTimer = setTimeout(() => { audio.pause(); toast("Sleep timer ended"); }, state.sleepMin * 60000);
      toast(`Sleep timer: ${state.sleepMin} min`);
    } else toast("Sleep timer off");
  });

  // File loading
  async function ingestFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) =>
      f.type.startsWith("audio/") || /\.(mp3|flac|m4a|wav|ogg|opus|aac)$/i.test(f.name)
    );
    if (!files.length) return toast("No supported audio files found.");
    toast(`Loading ${files.length} file${files.length === 1 ? "" : "s"}…`);
    const added = [];
    for (const f of files) {
      const meta = await window.VersTags.read(f);
      const id = `local:${f.name}:${f.size}:${f.lastModified}`;
      if (state.tracks.some((t) => t.id === id)) continue;
      added.push({
        id,
        source: "local",
        sourceName: "Local File",
        title: meta.title,
        artist: meta.artist,
        album: meta.album,
        year: meta.year,
        duration: 0,
        artwork: meta.artwork,
        format: meta.format,
        url: URL.createObjectURL(f)
      });
    }
    state.tracks.push(...added);
    renderLibrary();
    if (!currentTrack() && added.length) playById(added[0].id, true);
    else toast(`Added ${added.length} track${added.length === 1 ? "" : "s"}`);
  }

  $("pick-files-btn").addEventListener("click", () => $("file-input").click());
  $("pick-folder-btn").addEventListener("click", () => $("folder-input").click());
  $("file-input").addEventListener("change", (e) => { ingestFiles(e.target.files); e.target.value = ""; });
  $("folder-input").addEventListener("change", (e) => { ingestFiles(e.target.files); e.target.value = ""; });

  const dz = $("dropzone");
  ["dragenter", "dragover"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add("dragover"); }));
  ["dragleave", "drop"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove("dragover"); }));
  dz.addEventListener("drop", (e) => ingestFiles(e.dataTransfer?.files));

  function loadSampleAndPlay() {
    if (!state.sampleLoaded) {
      const sample = window.VersAudio.createSampleTrack();
      state.tracks.unshift(sample);
      state.sampleLoaded = true;
    }
    playById("sample:midnight-drift", true);
  }
  $("sample-btn").addEventListener("click", loadSampleAndPlay);

  // Filters & Search (+ Enter triggers connected CORS-enabled addons)
  document.querySelectorAll("[data-filter]").forEach((chip) => {
    chip.addEventListener("click", () => {
      state.filter = chip.dataset.filter;
      document.querySelectorAll("[data-filter]").forEach((c) => c.classList.toggle("active", c === chip));
      renderLibrary();
    });
  });
  $("search-input").addEventListener("input", () => {
    state.query = $("search-input").value;
    renderLibrary();
  });
  $("search-input").addEventListener("keydown", async (e) => {
    if (e.key !== "Enter") return;
    const q = $("search-input").value.trim();
    const addons = window.VersAddon.list();
    if (!q || !addons.length) return;
    toast(`Searching ${addons.length} addon${addons.length === 1 ? "" : "s"}…`);
    let found = 0;
    for (const addon of addons) {
      try {
        const rows = await window.VersAddon.search(addon, q);
        for (const r of rows) {
          if (!state.tracks.some((t) => t.id === r.id)) {
            state.tracks.push(r);
            found++;
          }
        }
      } catch (err) {
        toast(`${addon.name}: ${err.message}`);
      }
    }
    renderLibrary();
    if (found) toast(`Found ${found} addon track${found === 1 ? "" : "s"}`);
  });

  // Equalizer UI
  function buildEq() {
    const presetsEl = $("eq-presets");
    presetsEl.innerHTML = Object.keys(window.VersAudio.PRESETS).map((name) =>
      `<button class="chip ${state.eq.preset === name ? "active" : ""}" type="button" data-eq-preset="${esc(name)}">${esc(name)}</button>`
    ).join("");
    presetsEl.querySelectorAll("[data-eq-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const name = btn.dataset.eqPreset;
        state.eq.preset = name;
        state.eq.gains = [...window.VersAudio.PRESETS[name]];
        saveJson(EQ_KEY, state.eq);
        window.VersAudio.setGains(state.eq.gains);
        buildEq();
      });
    });

    const grid = $("eq-grid");
    grid.innerHTML = window.VersAudio.LABELS.map((lbl, i) => `
      <div class="eq-col">
        <span class="eq-db" id="eq-db-${i}">${state.eq.gains[i] > 0 ? "+" : ""}${state.eq.gains[i]}</span>
        <div class="eq-slider-wrap">
          <input class="eq-slider" type="range" min="-12" max="12" step="0.5" value="${state.eq.gains[i]}" data-eq-band="${i}" aria-label="${lbl} Hz gain" />
        </div>
        <span class="eq-hz">${lbl}</span>
      </div>`).join("");
    grid.querySelectorAll("[data-eq-band]").forEach((sl) => {
      sl.addEventListener("input", () => {
        const i = Number(sl.dataset.eqBand);
        const val = Number(sl.value);
        state.eq.preset = "Custom";
        state.eq.gains[i] = val;
        $(`eq-db-${i}`).textContent = `${val > 0 ? "+" : ""}${val}`;
        presetsEl.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
        window.VersAudio.setBand(i, val);
        saveJson(EQ_KEY, state.eq);
      });
    });

    $("preamp-range").value = String(state.eq.preamp || 0);
    $("preamp-val").textContent = `${state.eq.preamp > 0 ? "+" : ""}${state.eq.preamp || 0} dB`;
  }
  $("preamp-range").addEventListener("input", () => {
    const val = Number($("preamp-range").value);
    state.eq.preamp = val;
    $("preamp-val").textContent = `${val > 0 ? "+" : ""}${val} dB`;
    window.VersAudio.setPreamp(val);
    saveJson(EQ_KEY, state.eq);
  });
  $("eq-reset-btn").addEventListener("click", () => {
    state.eq = { preset: "Flat", gains: Array(10).fill(0), preamp: 0 };
    window.VersAudio.setGains(state.eq.gains);
    window.VersAudio.setPreamp(0);
    saveJson(EQ_KEY, state.eq);
    buildEq();
    toast("EQ reset to Flat");
  });

  // Visualizer mode
  document.querySelectorAll("[data-viz]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-viz]").forEach((b) => b.classList.toggle("active", b === btn));
      window.VersAudio.setVizMode(btn.dataset.viz);
    });
  });

  // Addon Sources UI
  function renderAddons() {
    const list = $("addon-list");
    const addons = window.VersAddon.list();
    if (!addons.length) {
      list.innerHTML = `<div class="empty-state" style="padding:14px 8px">No addon sources added yet. Only CORS-enabled BitChord addons work directly in the browser.</div>`;
      return;
    }
    list.innerHTML = addons.map((a) => `
      <div class="addon-card">
        <div>
          <strong>${esc(a.name)}</strong> ${a.version ? `<span class="badge">${esc(a.version)}</span>` : ""}
          <div class="track-sub">${esc(a.host)} · saved locally</div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          ${a.qualityOptions.length ? `
            <select data-addon-q="${esc(a.baseUrl)}" aria-label="Audio quality for ${esc(a.name)}">
              ${a.qualityOptions.map((o) => `<option value="${esc(o.value)}" ${o.value === a.quality ? "selected" : ""}>${esc(o.label)}</option>`).join("")}
            </select>` : ""}
          <button class="btn btn-soft" style="min-height:36px;padding:0 12px;font-size:12.5px" type="button" data-addon-rm="${esc(a.baseUrl)}">Remove</button>
        </div>
      </div>`).join("");
    list.querySelectorAll("[data-addon-q]").forEach((sel) => {
      sel.addEventListener("change", () => {
        window.VersAddon.updateQuality(sel.dataset.addonQ, sel.value);
        toast("Addon quality updated");
      });
    });
    list.querySelectorAll("[data-addon-rm]").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.VersAddon.remove(btn.dataset.addonRm);
        renderAddons();
        toast("Addon removed");
      });
    });
  }
  $("addon-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = $("addon-msg");
    msg.className = "addon-msg";
    msg.textContent = "Checking manifest.json & CORS…";
    try {
      const entry = await window.VersAddon.probeAndAdd($("addon-url-input").value);
      msg.className = "addon-msg ok";
      msg.textContent = `Connected ${entry.name}${entry.version ? ` v${entry.version}` : ""}. Press Enter in Library search to query it.`;
      $("addon-url-input").value = "";
      renderAddons();
    } catch (err) {
      msg.className = "addon-msg";
      msg.textContent = err.message || "Could not connect to addon.";
    }
  });

  // Keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
    if (e.code === "Space") { e.preventDefault(); $("play-btn").click(); }
    else if (e.key === "ArrowRight") { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 5); }
    else if (e.key === "ArrowLeft") { audio.currentTime = Math.max(0, audio.currentTime - 5); }
    else if (e.key.toLowerCase() === "m") { $("mute-btn").click(); }
    else if (e.key.toLowerCase() === "n") { stepTrack(1); }
    else if (e.key.toLowerCase() === "p") { stepTrack(-1); }
    else if (e.key.toLowerCase() === "l") { $("like-btn").click(); }
  });

  // Media Session controls
  if ("mediaSession" in navigator) {
    try {
      navigator.mediaSession.setActionHandler("play", () => audio.play().catch(() => {}));
      navigator.mediaSession.setActionHandler("pause", () => audio.pause());
      navigator.mediaSession.setActionHandler("previoustrack", () => stepTrack(-1));
      navigator.mediaSession.setActionHandler("nexttrack", () => stepTrack(1));
      navigator.mediaSession.setActionHandler("seekto", (d) => { if (d.seekTime != null) audio.currentTime = d.seekTime; });
    } catch { /* ignore unsupported handlers */ }
  }

  // Init
  audio.volume = Number($("vol-bar").value);
  buildEq();
  renderLibrary();
  renderQueue();
  renderAddons();
  window.VersAudio.setVisualizerCanvas($("viz-canvas"));
  const initialTab = document.querySelector('#top-tabs [aria-selected="true"]');
  if (initialTab) requestAnimationFrame(() => movePill(initialTab));

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "127.0.0.1" || location.hostname === "localhost")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
})();
