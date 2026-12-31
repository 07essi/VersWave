/* Zero-dependency client-side ID3v2 & FLAC metadata + cover-art reader. */
window.VersTags = (() => {
  "use strict";

  function syncsafe(b, o) {
    return ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f);
  }
  function u32be(b, o) {
    return ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
  }
  function u32le(b, o) {
    return (b[o] + (b[o + 1] << 8) + (b[o + 2] << 16) + ((b[o + 3] << 24) >>> 0)) >>> 0;
  }
  function u24be(b, o) {
    return (b[o] << 16) | (b[o + 1] << 8) | b[o + 2];
  }
  function decodeText(bytes, enc) {
    try {
      if (enc === 1 || enc === 2) return new TextDecoder(enc === 2 ? "utf-16be" : "utf-16").decode(bytes);
      if (enc === 3) return new TextDecoder("utf-8").decode(bytes);
      return new TextDecoder("latin1").decode(bytes);
    } catch {
      return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    }
  }
  function cleanText(s) {
    return (s || "").replace(/\0+/g, "").trim();
  }
  function parseTextFrame(data) {
    if (!data.length) return "";
    return cleanText(decodeText(data.subarray(1), data[0]));
  }
  function parseApic(data) {
    if (data.length < 16) return null;
    const enc = data[0];
    let p = 1;
    let mimeEnd = p;
    while (mimeEnd < data.length && data[mimeEnd] !== 0) mimeEnd++;
    const mime = new TextDecoder("latin1").decode(data.subarray(p, mimeEnd)) || "image/jpeg";
    p = mimeEnd + 2; // skip null + picture type
    if (enc === 1 || enc === 2) {
      while (p + 1 < data.length && !(data[p] === 0 && data[p + 1] === 0)) p += 2;
      p += 2;
    } else {
      while (p < data.length && data[p] !== 0) p++;
      p += 1;
    }
    if (p >= data.length) return null;
    return URL.createObjectURL(new Blob([data.subarray(p)], { type: mime }));
  }

  function parseID3v2(buf) {
    const b = new Uint8Array(buf);
    if (b.length < 10 || b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return {};
    const ver = b[3];
    const flags = b[5];
    const tagSize = Math.min(b.length, 10 + syncsafe(b, 6));
    let off = 10;
    if (flags & 0x40 && ver >= 3) {
      off += ver === 4 ? syncsafe(b, off) : 4 + u32be(b, off);
    }
    const out = {};
    while (off + (ver === 2 ? 6 : 10) <= tagSize) {
      const idBytes = ver === 2 ? 3 : 4;
      const id = String.fromCharCode(...b.subarray(off, off + idBytes));
      if (!/^[A-Z0-9]{3,4}$/.test(id)) break;
      const size = ver === 2 ? u24be(b, off + 3) : (ver === 4 ? syncsafe(b, off + 4) : u32be(b, off + 4));
      const hdr = ver === 2 ? 6 : 10;
      if (size <= 0 || off + hdr + size > b.length) break;
      const frame = b.subarray(off + hdr, off + hdr + size);
      if (id === "TIT2" || id === "TT2") out.title = parseTextFrame(frame);
      else if (id === "TPE1" || id === "TP1") out.artist = parseTextFrame(frame);
      else if (id === "TALB" || id === "TAL") out.album = parseTextFrame(frame);
      else if ((id === "TYER" || id === "TDRC" || id === "TYE") && !out.year) out.year = parseTextFrame(frame).slice(0, 4);
      else if (id === "APIC" && !out.artwork) out.artwork = parseApic(frame);
      off += hdr + size;
    }
    return out;
  }

  function parseFlac(buf) {
    const b = new Uint8Array(buf);
    if (b.length < 8 || String.fromCharCode(b[0], b[1], b[2], b[3]) !== "fLaC") return {};
    const out = {};
    let off = 4;
    while (off + 4 <= b.length) {
      const isLast = (b[off] & 0x80) !== 0;
      const type = b[off] & 0x7f;
      const len = u24be(b, off + 1);
      const start = off + 4;
      if (start + len > b.length) break;
      const block = b.subarray(start, start + len);
      if (type === 4) {
        let p = 0;
        const vendorLen = u32le(block, p); p += 4 + vendorLen;
        if (p + 4 <= block.length) {
          const count = u32le(block, p); p += 4;
          const dec = new TextDecoder("utf-8");
          for (let i = 0; i < count && p + 4 <= block.length; i++) {
            const clen = u32le(block, p); p += 4;
            if (p + clen > block.length) break;
            const entry = dec.decode(block.subarray(p, p + clen)); p += clen;
            const eq = entry.indexOf("=");
            if (eq === -1) continue;
            const k = entry.slice(0, eq).toUpperCase();
            const v = entry.slice(eq + 1).trim();
            if (k === "TITLE" && !out.title) out.title = v;
            else if (k === "ARTIST" && !out.artist) out.artist = v;
            else if (k === "ALBUM" && !out.album) out.album = v;
            else if (k === "DATE" && !out.year) out.year = v.slice(0, 4);
          }
        }
      } else if (type === 6 && !out.artwork) {
        let p = 4;
        const mimeLen = u32be(block, p); p += 4;
        const mime = new TextDecoder("latin1").decode(block.subarray(p, p + mimeLen)) || "image/jpeg"; p += mimeLen;
        const descLen = u32be(block, p); p += 4 + descLen + 16;
        if (p + 4 <= block.length) {
          const picLen = u32be(block, p); p += 4;
          if (p + picLen <= block.length && picLen > 0) {
            out.artwork = URL.createObjectURL(new Blob([block.subarray(p, p + picLen)], { type: mime }));
          }
        }
      }
      off = start + len;
      if (isLast) break;
    }
    return out;
  }

  function fromFilename(name) {
    const clean = (name || "Untitled").replace(/\.[^.]+$/, "").replace(/_/g, " ").replace(/^\d+[\s._-]+/, "").trim();
    const parts = clean.split(/\s+-\s+/);
    if (parts.length >= 2) return { artist: parts[0].trim(), title: parts.slice(1).join(" - ").trim() };
    return { artist: "Local File", title: clean || "Untitled" };
  }

  async function read(file) {
    const fb = fromFilename(file.name);
    let parsed = {};
    try {
      const slice = await file.slice(0, Math.min(file.size, 2 * 1024 * 1024)).arrayBuffer();
      const head = new Uint8Array(slice);
      if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) parsed = parseID3v2(slice);
      else if (head[0] === 0x66 && head[1] === 0x4c && head[2] === 0x61 && head[3] === 0x43) parsed = parseFlac(slice);
    } catch { /* fallback cleanly to filename */ }
    const ext = (file.name.split(".").pop() || "audio").toUpperCase();
    return {
      title: parsed.title || fb.title,
      artist: parsed.artist || fb.artist,
      album: parsed.album || "Local Library",
      year: parsed.year || "",
      artwork: parsed.artwork || "",
      format: ext
    };
  }

  function sampleAccent(imgUrl) {
    return new Promise((resolve) => {
      if (!imgUrl) return resolve(null);
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const c = document.createElement("canvas");
          c.width = 24; c.height = 24;
          const ctx = c.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, 24, 24);
          const data = ctx.getImageData(0, 0, 24, 24).data;
          let r = 0, g = 0, b = 0, wSum = 0;
          for (let i = 0; i < data.length; i += 4) {
            const rr = data[i], gg = data[i + 1], bb = data[i + 2];
            const mx = Math.max(rr, gg, bb), mn = Math.min(rr, gg, bb);
            const sat = mx === 0 ? 0 : (mx - mn) / mx;
            const lum = (rr + gg + bb) / 765;
            if (lum < 0.14 || lum > 0.88) continue;
            const w = 0.25 + sat * 2.5;
            r += rr * w; g += gg * w; b += bb * w; wSum += w;
          }
          if (wSum < 1) return resolve(null);
          const rr = Math.min(245, Math.max(40, Math.round(r / wSum)));
          const gg = Math.min(245, Math.max(40, Math.round(g / wSum)));
          const bb = Math.min(245, Math.max(40, Math.round(b / wSum)));
          resolve(`rgb(${rr}, ${gg}, ${bb})`);
        } catch { resolve(null); }
      };
      img.onerror = () => resolve(null);
      img.src = imgUrl;
    });
  }

  return { read, fromFilename, sampleAccent };
})();
