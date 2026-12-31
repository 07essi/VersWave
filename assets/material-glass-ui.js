/* ==========================================================================
   VersCall × MaterialGlass UI Engine
   Brings Rahkeen/MaterialGlass (MIT) spring physics, PressShape 1.12× actor
   growth, neighbor shove (k=60, ζ=0.45), dual-spring sliding selection pill
   (700/0.7 leading, 300/0.8 trailing), corner morphing, mirrored 45° Fresnel
   rim tracking, and progressive rounded-rect optical bevel refraction to
   every real navigation bar, button group, card, and control across the site.
   ========================================================================== */
(() => {
  "use strict";

  const reducedMq = window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;
  let reducedMotion = Boolean(reducedMq && reducedMq.matches);
  if (reducedMq) {
    const onChange = (e) => {
      reducedMotion = e.matches;
      document.documentElement.classList.toggle("mg-reduced", reducedMotion);
      if (reducedMotion) {
        document.querySelectorAll("[data-reveal]").forEach((el) => el.classList.add("is-in"));
      }
      wake();
    };
    if (reducedMq.addEventListener) reducedMq.addEventListener("change", onChange);
    else if (reducedMq.addListener) reducedMq.addListener(onChange);
  }
  document.documentElement.classList.toggle("mg-reduced", reducedMotion);

  // Damped harmonic oscillator (semi-implicit Euler, 4 sub-steps for stability)
  class Spring {
    constructor(value = 0, stiffness = 380, dampingRatio = 0.85) {
      this.value = value;
      this.target = value;
      this.velocity = 0;
      this.stiffness = stiffness;
      this.dampingRatio = dampingRatio;
    }
    setSpec(stiffness, dampingRatio) {
      this.stiffness = stiffness;
      this.dampingRatio = dampingRatio;
    }
    snapTo(v) {
      this.value = v;
      this.target = v;
      this.velocity = 0;
    }
    step(dt) {
      if (reducedMotion) {
        this.snapTo(this.target);
        return;
      }
      const k = this.stiffness;
      const c = 2 * this.dampingRatio * Math.sqrt(k);
      const h = Math.min(dt, 0.05) / 4;
      for (let i = 0; i < 4; i++) {
        const force = -k * (this.value - this.target) - c * this.velocity;
        this.velocity += force * h;
        this.value += this.velocity * h;
      }
      if (Math.abs(this.value - this.target) < 0.0005 && Math.abs(this.velocity) < 0.0005) {
        this.value = this.target;
        this.velocity = 0;
      }
    }
    get settled() {
      return this.value === this.target && this.velocity === 0;
    }
  }

  // Exact constants from Rahkeen/MaterialGlass/components/PressShape.kt
  const PRESS_SCALE_X = 1.10;
  const PRESS_SCALE_Y = 1.05;
  const RELEASE_THRESHOLD = 0.75;
  const SHOVE_PX = 8; // reactor displacement distance for adjacent siblings

  const tickFns = new Set();
  let rafId = 0;
  let lastTs = performance.now();

  function wake() {
    if (rafId) return;
    lastTs = performance.now();
    rafId = requestAnimationFrame(loop);
  }
  function loop(ts) {
    rafId = 0;
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    let alive = false;
    tickFns.forEach((fn) => {
      if (fn(dt)) alive = true;
    });
    if (alive) rafId = requestAnimationFrame(loop);
  }

  // ------------------------------------------------------------------
  // 1. Progressive SVG circular-bevel displacement map (Chromium only)
  //    Generates a real Snell bevel lens PNG (smooth rounded edges, flat center)
  //    instead of wavy feTurbulence noise. Firefox/Safari keep clean blur + Fresnel.
  // ------------------------------------------------------------------
  function injectOpticalBevelFilter() {
    const isChromium = Boolean(
      window.chrome && /Chrome|Chromium|Edg\//.test(navigator.userAgent) && !/Firefox/.test(navigator.userAgent)
    );
    if (!isChromium) return;
    try {
      const w = 240, h = 64, r = 32, bevel = 16;
      const cv = document.createElement("canvas");
      cv.width = w;
      cv.height = h;
      const ctx = cv.getContext("2d");
      const img = ctx.createImageData(w, h);
      const d = img.data;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const px = x + 0.5 - w / 2;
          const py = y + 0.5 - h / 2;
          const qx = Math.abs(px) - (w / 2 - r);
          const qy = Math.abs(py) - (h / 2 - r);
          const ox = Math.max(qx, 0);
          const oy = Math.max(qy, 0);
          const sd = Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r; // negative inside
          const distIn = -sd;
          let gx = 0, gy = 0;
          if (distIn >= 0 && distIn < bevel) {
            const t = 1 - distIn / bevel; // 1 at rim -> 0 at flat center
            const slope = t / Math.max(0.18, Math.sqrt(1 - t * t * 0.92));
            let nx = 0, ny = 0;
            if (ox > 0 || oy > 0) {
              const len = Math.hypot(ox, oy) || 1;
              nx = (ox / len) * (px < 0 ? -1 : 1);
              ny = (oy / len) * (py < 0 ? -1 : 1);
            } else if (qx > qy) {
              nx = px < 0 ? -1 : 1;
            } else {
              ny = py < 0 ? -1 : 1;
            }
            const mag = Math.min(1, slope * 0.55);
            gx = -nx * mag;
            gy = -ny * mag;
          }
          const idx = (y * w + x) * 4;
          d[idx] = Math.round(128 + gx * 127);
          d[idx + 1] = Math.round(128 + gy * 127);
          d[idx + 2] = 128;
          d[idx + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      const url = cv.toDataURL("image/png");

      const svgNS = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(svgNS, "svg");
      svg.setAttribute("aria-hidden", "true");
      svg.setAttribute("width", "0");
      svg.setAttribute("height", "0");
      svg.style.cssText = "position:fixed;width:0;height:0;overflow:hidden;pointer-events:none";
      svg.innerHTML = `<defs>
        <filter id="mg-refract-pill" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">
          <feImage href="${url}" x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="bevelMap"/>
          <feDisplacementMap in="SourceGraphic" in2="bevelMap" scale="14" xChannelSelector="R" yChannelSelector="G"/>
        </filter>
      </defs>`;
      document.body.appendChild(svg);
      document.documentElement.classList.add("mg-svg-refract");
    } catch {
      // Graceful fallback: crisp CSS Fresnel + blur remains active.
    }
  }

  // ------------------------------------------------------------------
  // 2. PressShape + Neighbor Shove Spring Controller for Glass Buttons
  //    Actor: 1.10× X / 1.05× Y, corner morph pill -> 14px squircle
  //    Reactor: siblings shoved outward on k=60 ζ=0.45 spring!
  // ------------------------------------------------------------------
  function bindGlassGroup(group) {
    const items = Array.from(group.querySelectorAll(".mg-btn, .mg-icon-btn, .mg-sha, .mg-swatch")).filter(
      (el) => el.closest("[data-mg-group]") === group
    );
    if (!items.length) return;
    const isLinked = group.dataset.mgGroup !== "solo";
    const states = items.map((el) => ({
      el,
      press: new Spring(0, 380, 0.85),
      shove: new Spring(0, 60, 0.45),
      squish: new Spring(0, 760, 0.86),
      pendingRelease: false,
      restRadius: el.dataset.mgRadius ? parseFloat(el.dataset.mgRadius) : 999,
      pressRadius: el.dataset.mgPressRadius ? parseFloat(el.dataset.mgPressRadius) : 14,
    }));

    function apply() {
      let alive = false;
      const n = states.length;
      for (let i = 0; i < n; i++) {
        const s = states[i];
        const p = Math.max(0, s.press.value);
        const sq = Math.max(0, Math.min(1, s.squish.value));
        let shiftX = 0;
        if (isLinked && n > 1) {
          // Neighbors to the left push right; neighbors to the right push left
          for (let j = 0; j < n; j++) {
            if (j === i) continue;
            const sh = states[j].shove.value;
            if (Math.abs(sh) < 0.001) continue;
            const dist = Math.abs(i - j);
            const falloff = dist === 1 ? 1 : 0.35 / dist;
            shiftX += (i > j ? 1 : -1) * sh * SHOVE_PX * falloff;
          }
        }
        const sx = 1 + p * (PRESS_SCALE_X - 1);
        const sy = 1 + p * (PRESS_SCALE_Y - 1);
        const hasMotion = p > 0.0005 || Math.abs(shiftX) > 0.05 || sq > 0.001;
        if (hasMotion) {
          s.el.style.transform = `translate3d(${shiftX.toFixed(2)}px, 0, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
          if (s.restRadius < 500) {
            const rad = s.restRadius + (s.pressRadius - s.restRadius) * sq;
            s.el.style.borderRadius = `${rad.toFixed(1)}px`;
          } else {
            // Pill -> squircle corner morph on press
            const rad = 28 + (s.pressRadius - 28) * sq;
            s.el.style.borderRadius = sq > 0.02 ? `${rad.toFixed(1)}px` : "";
          }
          s.el.style.setProperty("--mg-p", p.toFixed(3));
        } else {
          s.el.style.transform = "";
          s.el.style.borderRadius = "";
          s.el.style.setProperty("--mg-p", "0");
        }
        if (!s.press.settled || !s.shove.settled || !s.squish.settled || s.pendingRelease) {
          alive = true;
        }
      }
      return alive;
    }

    function tick(dt) {
      states.forEach((s) => {
        s.press.step(dt);
        s.shove.step(dt);
        s.squish.step(dt);
        if (s.pendingRelease && s.press.value > RELEASE_THRESHOLD) {
          s.press.target = 0;
          s.shove.target = 0;
          s.squish.target = 0;
          s.pendingRelease = false;
        }
      });
      return apply();
    }
    tickFns.add(tick);

    states.forEach((s) => {
      const down = (e) => {
        if (e.type === "pointerdown" && e.button !== 0 && e.pointerType === "mouse") return;
        s.pendingRelease = false;
        s.press.target = 1;
        s.shove.target = 1;
        s.squish.target = 1;
        // Origin of liquid specular press bloom
        const rect = s.el.getBoundingClientRect();
        if (e.clientX && rect.width > 0) {
          s.el.style.setProperty("--rx", `${(((e.clientX - rect.left) / rect.width) * 100).toFixed(1)}%`);
          s.el.style.setProperty("--ry", `${(((e.clientY - rect.top) / rect.height) * 100).toFixed(1)}%`);
        }
        s.el.classList.add("is-pressed");
        wake();
      };
      const up = () => {
        s.el.classList.remove("is-pressed");
        if (reducedMotion || s.press.value > RELEASE_THRESHOLD) {
          s.press.target = 0;
          s.shove.target = 0;
          s.squish.target = 0;
          s.pendingRelease = false;
        } else {
          s.pendingRelease = true;
        }
        wake();
      };
      s.el.addEventListener("pointerdown", down);
      s.el.addEventListener("pointerup", up);
      s.el.addEventListener("pointercancel", up);
      s.el.addEventListener("pointerleave", up);
      s.el.addEventListener("keydown", (e) => {
        if (e.key === " " || e.key === "Enter") down(e);
      });
      s.el.addEventListener("keyup", (e) => {
        if (e.key === " " || e.key === "Enter") up();
      });
    });
  }

  // ------------------------------------------------------------------
  // 3. Dual-Spring Sliding Selection Pill (Desktop Nav + Mobile Dock)
  //    Leading edge: k=700 ζ=0.7 (snappy launch)
  //    Trailing edge: k=300 ζ=0.8 (elastic rubbery catch-up!)
  // ------------------------------------------------------------------
  function bindSlidingNav(trackId, pillId) {
    const track = document.getElementById(trackId);
    const pill = document.getElementById(pillId);
    if (!track || !pill) return null;
    const links = Array.from(track.querySelectorAll("a[href^='#']"));
    if (!links.length) return null;

    const leftSp = new Spring(0, 700, 0.7);
    const rightSp = new Spring(0, 300, 0.8);
    let activeIdx = 0;
    let ready = false;

    function measure(idx) {
      const tr = track.getBoundingClientRect();
      const lr = links[idx].getBoundingClientRect();
      if (tr.width < 2 || lr.width < 2) return null;
      return { l: lr.left - tr.left, r: lr.right - tr.left };
    }

    function setActive(idx, instant = false) {
      if (idx < 0 || idx >= links.length) return;
      const prev = activeIdx;
      activeIdx = idx;
      links.forEach((a, i) => {
        if (i === idx) a.setAttribute("aria-current", "location");
        else a.removeAttribute("aria-current");
      });
      const m = measure(idx);
      if (!m) return;
      if (!ready || instant || reducedMotion) {
        leftSp.snapTo(m.l);
        rightSp.snapTo(m.r);
        ready = true;
        renderPill();
        return;
      }
      const goingRight = idx >= prev;
      leftSp.setSpec(goingRight ? 300 : 700, goingRight ? 0.8 : 0.7);
      rightSp.setSpec(goingRight ? 700 : 300, goingRight ? 0.7 : 0.8);
      leftSp.target = m.l;
      rightSp.target = m.r;
      wake();
    }

    function renderPill() {
      const w = Math.max(0, rightSp.value - leftSp.value);
      if (w <= 1) {
        pill.style.opacity = "0";
        return;
      }
      pill.style.opacity = "1";
      pill.style.width = `${w.toFixed(2)}px`;
      pill.style.transform = `translate3d(${leftSp.value.toFixed(2)}px, 0, 0)`;
    }

    tickFns.add((dt) => {
      if (!ready) return false;
      leftSp.step(dt);
      rightSp.step(dt);
      renderPill();
      return !leftSp.settled || !rightSp.settled;
    });

    links.forEach((a, i) => {
      a.addEventListener("click", () => setActive(i, false));
    });
    window.addEventListener("resize", () => setActive(activeIdx, true));
    // Defer initial measure one frame so fonts & layout settle cleanly
    requestAnimationFrame(() => setActive(0, true));

    return {
      setByHash(hash) {
        const idx = links.findIndex((a) => a.getAttribute("href") === hash);
        if (idx >= 0 && idx !== activeIdx) setActive(idx, false);
      },
    };
  }

  // ------------------------------------------------------------------
  // 4. Pointer-Tracking 45° Fresnel Rim + Specular Glint + Phone Tilt
  // ------------------------------------------------------------------
  function bindPointerGlassLighting() {
    const canHover = window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    if (!canHover) return;

    let pendingEl = null;
    let px = 0, py = 0;
    let moveRaf = 0;
    document.addEventListener("pointermove", (e) => {
      if (reducedMotion || e.pointerType !== "mouse") return;
      const target = e.target.closest(".mg-btn, .feat, .shot-card, .mg-nav, .dl-hero, .mg-card");
      if (!target) return;
      pendingEl = target;
      px = e.clientX;
      py = e.clientY;
      if (!moveRaf) {
        moveRaf = requestAnimationFrame(() => {
          moveRaf = 0;
          if (!pendingEl) return;
          const r = pendingEl.getBoundingClientRect();
          const lx = ((px - r.left) / Math.max(1, r.width)) * 100;
          const ly = ((py - r.top) / Math.max(1, r.height)) * 100;
          const angle = Math.atan2(py - (r.top + r.height / 2), px - (r.left + r.width / 2)) * (180 / Math.PI) + 90;
          pendingEl.style.setProperty("--mx", `${lx.toFixed(1)}%`);
          pendingEl.style.setProperty("--my", `${ly.toFixed(1)}%`);
          pendingEl.style.setProperty("--rim-deg", `${angle.toFixed(1)}deg`);
        });
      }
    }, { passive: true });

    // Subtle 3D tilt on angled hero phone mockups
    const heroPhones = document.querySelector(".hero-phones");
    if (heroPhones) {
      const phones = Array.from(heroPhones.querySelectorAll(".phone"));
      const rx = new Spring(0, 180, 0.78);
      const ry = new Spring(0, 180, 0.78);
      tickFns.add((dt) => {
        rx.step(dt);
        ry.step(dt);
        const ax = rx.value, ay = ry.value;
        if (Math.abs(ax) > 0.01 || Math.abs(ay) > 0.01) {
          phones.forEach((ph, idx) => {
            const baseRot = idx === 0 ? -2.5 : 2.5;
            const baseY = idx === 0 ? -10 : 16;
            const depth = idx === 0 ? 1 : -0.75;
            ph.style.transform = `perspective(950px) translateY(${baseY}px) rotate(${baseRot}deg) rotateX(${(ax * depth).toFixed(2)}deg) rotateY(${(ay * depth).toFixed(2)}deg)`;
          });
        } else {
          phones.forEach((ph) => { ph.style.transform = ""; });
        }
        return !rx.settled || !ry.settled;
      });
      heroPhones.addEventListener("pointermove", (e) => {
        if (reducedMotion || e.pointerType !== "mouse") return;
        const r = heroPhones.getBoundingClientRect();
        const nx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
        const ny = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
        ry.target = Math.max(-5.5, Math.min(5.5, nx * 5.5));
        rx.target = Math.max(-4.5, Math.min(4.5, -ny * 4.5));
        wake();
      });
      heroPhones.addEventListener("pointerleave", () => {
        rx.target = 0;
        ry.target = 0;
        wake();
      });
    }
  }

  // ------------------------------------------------------------------
  // 5. Scroll-Triggered Stagger Reveals (compositor transform + opacity)
  // ------------------------------------------------------------------
  function bindScrollReveals() {
    const els = Array.from(document.querySelectorAll("[data-reveal]"));
    if (!els.length) return;
    if (reducedMotion || !("IntersectionObserver" in window)) {
      els.forEach((el) => el.classList.add("is-in"));
      return;
    }
    document.documentElement.classList.add("mg-anim");
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const el = entry.target;
        const delay = Number(el.dataset.delay || 0);
        el.style.transitionDelay = `${delay}ms`;
        el.classList.add("is-in");
        io.unobserve(el);
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    els.forEach((el) => io.observe(el));
  }

  // ------------------------------------------------------------------
  // 6. Scroll-Spy linking sections -> desktop nav & mobile dock sliding pill
  // ------------------------------------------------------------------
  function bindScrollSpy(controllers) {
    const activeControllers = controllers.filter(Boolean);
    if (!activeControllers.length || !("IntersectionObserver" in window)) return;
    const sections = ["#features", "#setup", "#specs", "#screens", "#download"]
      .map((sel) => document.querySelector(sel))
      .filter(Boolean);
    const io = new IntersectionObserver((entries) => {
      const visible = entries
        .filter((e) => e.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
      if (!visible.length) return;
      const hash = "#" + visible[0].target.id;
      activeControllers.forEach((c) => c.setByHash(hash));
    }, { rootMargin: "-22% 0px -48% 0px", threshold: [0.05, 0.25, 0.5] });
    sections.forEach((sec) => io.observe(sec));
  }

  // ------------------------------------------------------------------
  // 7. 6-Palette Glass Swatch Switcher (updates CSS + live WebGL shader!)
  // ------------------------------------------------------------------
  function bindPaletteSwitcher() {
    const swatches = Array.from(document.querySelectorAll("[data-palette-btn]"));
    if (!swatches.length) return;
    const setPalette = (pal, save = true) => {
      document.documentElement.dataset.palette = pal;
      swatches.forEach((b) => {
        b.setAttribute("aria-pressed", String(b.dataset.paletteBtn === pal));
      });
      if (save) {
        try { localStorage.setItem("vc-palette", pal); } catch {}
      }
    };
    const current = document.documentElement.dataset.palette || "teal";
    setPalette(current, false);
    swatches.forEach((b) => {
      b.addEventListener("click", () => setPalette(b.dataset.paletteBtn, true));
    });
  }

  function init() {
    injectOpticalBevelFilter();
    document.querySelectorAll("[data-mg-group]").forEach(bindGlassGroup);
    const topNav = bindSlidingNav("mg-nav-track", "mg-nav-pill");
    const mobileDock = bindSlidingNav("mg-dock-track", "mg-dock-pill");
    bindScrollSpy([topNav, mobileDock]);
    bindPointerGlassLighting();
    bindScrollReveals();
    bindPaletteSwitcher();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
