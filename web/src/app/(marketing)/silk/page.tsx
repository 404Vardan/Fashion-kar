"use client";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { FxSpot } from "@/silk/FxSpot";
import { Embroidery } from "@/silk/Embroidery";
import { ScrubText } from "@/silk/ScrubText";
import { COLOURWAYS } from "@/silk/colourways";
import { FxCursor } from "@/silk/FxCursor";
import type { SilkStage } from "@/silk/silkStage";

const SilkCanvas = dynamic(() => import("@/silk/SilkCanvas"), { ssr: false });

const STAGES = ["hero", "closet", "match", "ways", "finale"] as const;
const FABRICS = ["Silk", "Denim", "Zari", "Linen", "Chanderi", "Ikat", "Organza", "Bandhani", "Tweed", "Khadi"];
const PIECES = ["Kurta", "Blazer", "Saree", "Cargos", "Lehenga", "Trench", "Juttis", "Sneakers", "Sherwani", "Slip dress"];
const CYCLE = ["saw.", "pinned.", "saved.", "loved.", "reeled."];
const MATCHES = [
  { piece: "Ivory chikankari kurta", label: "Exact match", pct: 94 },
  { piece: "Beige churidar", label: "Close match", pct: 86 },
  { piece: "Gold juttis", label: "To find", pct: 0 },
];
const WAYS = [
  { tag: "A", title: "The exact look", body: "Every piece, straight from your closet." },
  { tag: "B", title: "Your own twist", body: "Swap in what you own that works as well." },
  { tag: "C", title: "One piece away", body: "Exactly what to shop for to complete it." },
];
const TAGS = [
  { k: "Fabric", v: "Silk satin · 96%" },
  { k: "Border", v: "Zari · detected" },
  { k: "Colour", v: "Champagne #E2BE7E" },
  { k: "Exact match", v: "94%" },
  { k: "Close match", v: "91%" },
  { k: "Close match", v: "86%" },
];
const SCRAMBLE = "✦◆▲●ABCDEFGHIJKLMNOPQRSTUVWXYZ";

function Words({ text, letters = false }: { text: string; letters?: boolean }) {
  return (
    <>
      {text.split(" ").map((w, i) => (
        <span key={`${w}-${i}`}>
          <span className="ft-w">
            <span>
              {letters
                ? w.split("").map((ch, j) => (
                    <span key={j} className="ft-l">{ch}</span>
                  ))
                : w}
            </span>
          </span>{" "}
        </span>
      ))}
    </>
  );
}

/** Sample the brand name into points so the gold dust can gather into it. */
function sampleText(text: string, font: string): { pts: Float32Array; aspect: number } | null {
  const c = document.createElement("canvas");
  c.width = 1600;
  c.height = 360;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) return null;
  g.fillStyle = "#fff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `260px ${font}`;
  g.fillText(text, 800, 190);
  const data = g.getImageData(0, 0, 1600, 360).data;
  const raw: number[] = [];
  const step = window.innerWidth < 768 ? 7 : 5;
  for (let y = 0; y < 360; y += step) {
    for (let x = 0; x < 1600; x += step) {
      if (data[(y * 1600 + x) * 4 + 3] > 128) raw.push(x + (Math.random() - 0.5) * 2, y + (Math.random() - 0.5) * 2);
    }
  }
  if (raw.length < 20) return null;
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (let i = 0; i < raw.length; i += 2) {
    minX = Math.min(minX, raw[i]); maxX = Math.max(maxX, raw[i]);
    minY = Math.min(minY, raw[i + 1]); maxY = Math.max(maxY, raw[i + 1]);
  }
  const pts = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i += 2) {
    pts[i] = ((raw[i] - minX) / (maxX - minX)) * 2 - 1;
    pts[i + 1] = -(((raw[i + 1] - minY) / (maxY - minY)) * 2 - 1);
  }
  return { pts, aspect: (maxX - minX) / (maxY - minY) };
}

export default function SilkLandingPage() {
  const root = useRef<HTMLDivElement>(null);
  const stageRef = useRef<SilkStage | null>(null);
  const tagEls = useRef<(HTMLDivElement | null)[]>([]);
  const cycleEl = useRef<HTMLSpanElement>(null);
  const loaderEl = useRef<HTMLDivElement>(null);
  const countEl = useRef<HTMLSpanElement>(null);
  const threadEl = useRef<HTMLDivElement>(null);
  const introDone = useRef<() => void>(() => undefined);
  const [no3d, setNo3d] = useState(false);
  const [way, setWay] = useState(0);
  const [stageName, setStageName] = useState<(typeof STAGES)[number]>("hero");
  const [loading, setLoading] = useState(true);

  const onReady = useCallback((stage: SilkStage) => {
    stageRef.current = stage;
    stage.onTags((buf) => {
      for (let k = 0; k < 6; k++) {
        const el = tagEls.current[k];
        if (!el) continue;
        const a = buf[k * 3 + 2];
        el.style.opacity = a.toFixed(3);
        el.style.transform = `translate3d(${buf[k * 3].toFixed(1)}px, ${buf[k * 3 + 1].toFixed(1)}px, 0)`;
      }
    });
    const font = getComputedStyle(document.querySelector(".ft-display") ?? document.body).fontFamily;
    document.fonts.ready.then(() => {
      const t = sampleText("Fashion Twin", font);
      if (t) stage.setTextPoints(t.pts, t.aspect);
    });
  }, []);
  const onUnavailable = useCallback(() => setNo3d(true), []);

  // Intro: count up while the scene loads, then open the curtain and unroll the silk
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const counter = { v: 0 };
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      const tl = gsap.timeline({ onComplete: () => setLoading(false) });
      tl.to(".ft-loader-inner", { yPercent: -40, opacity: 0, duration: 0.6, ease: "power3.in" })
        .to(".ft-loader-top", { yPercent: -100, duration: 1.05, ease: "expo.inOut" }, "-=0.15")
        .to(".ft-loader-bottom", { yPercent: 100, duration: 1.05, ease: "expo.inOut" }, "<")
        .add(() => {
          stageRef.current?.playIntro();
          introDone.current();
        }, "-=0.75");
    };
    if (reduced) {
      setLoading(false);
      introDone.current();
      return;
    }
    const tween = gsap.to(counter, {
      v: 100,
      duration: 1.9,
      ease: "power2.inOut",
      onUpdate: () => {
        if (countEl.current) countEl.current.textContent = String(Math.round(counter.v)).padStart(3, "0");
        if (threadEl.current) threadEl.current.style.transform = `scaleX(${counter.v / 100})`;
      },
      onComplete: () => {
        // Wait (briefly) for WebGL so the unroll is seen, never more than 1.5s extra
        const start = performance.now();
        const wait = () => (stageRef.current || performance.now() - start > 1500 ? finish() : requestAnimationFrame(wait));
        wait();
      },
    });
    return () => {
      tween.kill();
    };
  }, []);

  // Smooth scroll, scroll-to-stage mapping, velocity effects and text reveals
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    window.scrollTo(0, 0);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const lenis = reduced ? null : new Lenis({ lerp: 0.085, wheelMultiplier: 0.9 });
    const tick = (time: number) => lenis?.raf(time * 1000);
    const docEl = document.documentElement;
    if (lenis) {
      lenis.stop();
      lenis.on("scroll", (l: Lenis) => {
        ScrollTrigger.update();
        const v = l.velocity;
        stageRef.current?.setVelocity(v);
        docEl.style.setProperty("--ft-skew", `${Math.max(-6, Math.min(6, v * 0.14)).toFixed(2)}deg`);
      });
      gsap.ticker.add(tick);
      gsap.ticker.lagSmoothing(0);
    }

    let tops: number[] = [];
    const measure = () => {
      tops = STAGES.map((id) => {
        const el = document.getElementById(`stage-${id}`);
        return el ? el.getBoundingClientRect().top + window.scrollY : 0;
      });
      // The finale lands when its section reaches the top of the screen
      tops[4] += window.innerHeight * 0.45;
    };
    let lastWay = -1;
    let lastName = "";
    let settle = 0;
    const onScroll = () => {
      const y = window.scrollY + window.innerHeight * 0.45;
      let s = 0;
      for (let k = 0; k < tops.length - 1; k++) {
        if (y >= tops[k]) s = k + Math.min(1, (y - tops[k]) / Math.max(1, tops[k + 1] - tops[k]));
      }
      if (y >= tops[tops.length - 1]) s = tops.length - 1;
      stageRef.current?.setStage(s);
      // +0.2 keeps the lit card in step with the colour change, which finishes early in each third
      const w = s < 3 ? 0 : Math.min(2, Math.floor((s - 3) * 3 + 0.2));
      if (w !== lastWay) {
        lastWay = w;
        setWay(w);
      }
      const name = STAGES[Math.min(4, Math.round(s))];
      if (name !== lastName) {
        lastName = name;
        setStageName(name);
      }
      clearTimeout(settle);
      settle = window.setTimeout(() => docEl.style.setProperty("--ft-skew", "0deg"), 120);
    };
    measure();
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", measure);
    let refreshT = 0;
    const ro = new ResizeObserver(() => {
      measure();
      clearTimeout(refreshT);
      refreshT = window.setTimeout(() => ScrollTrigger.refresh(), 200);
    });
    ro.observe(document.body);

    // Hero letters lean away from the cursor
    const letters = Array.from(document.querySelectorAll<HTMLElement>(".ft-hero .ft-l"));
    let lraf = 0;
    let px = -999, py = -999;
    const onPointer = (e: PointerEvent) => {
      px = e.clientX; py = e.clientY;
      if (!lraf) lraf = requestAnimationFrame(pushLetters);
    };
    const pushLetters = () => {
      lraf = 0;
      if (window.scrollY > window.innerHeight) return;
      for (const el of letters) {
        const r = el.getBoundingClientRect();
        const dx = r.left + r.width / 2 - px, dy = r.top + r.height / 2 - py;
        const d = Math.hypot(dx, dy);
        const f = Math.max(0, 1 - d / 190);
        const k = f * f * 34;
        el.style.transform = f > 0
          ? `translate(${(dx / (d || 1)) * k}px, ${(dy / (d || 1)) * k}px) rotate(${(dx / (d || 1)) * f * 9}deg)`
          : "";
        el.style.color = f > 0.35 ? "#E2BE7E" : "";
      }
    };
    if (!reduced) window.addEventListener("pointermove", onPointer, { passive: true });

    // "Wear what you ___": the last word scrambles into the next one
    let cycleIdx = 0;
    let cycleTimer = 0;
    let scrambleRaf = 0;
    const scrambleTo = (target: string) => {
      const el = cycleEl.current;
      if (!el) return;
      const from = el.textContent ?? "";
      const len = Math.max(from.length, target.length);
      const t0 = performance.now();
      const run = () => {
        const p = Math.min(1, (performance.now() - t0) / 700);
        let out = "";
        for (let i = 0; i < len; i++) {
          const done = p * len * 1.4 - i > 1;
          out += done ? (target[i] ?? "") : SCRAMBLE[(Math.random() * SCRAMBLE.length) | 0];
        }
        el.textContent = p >= 1 ? target : out.slice(0, Math.round(from.length + (target.length - from.length) * p));
        if (p < 1) scrambleRaf = requestAnimationFrame(run);
      };
      run();
    };
    const startCycle = () => {
      if (reduced) return;
      cycleTimer = window.setInterval(() => {
        cycleIdx = (cycleIdx + 1) % CYCLE.length;
        scrambleTo(CYCLE[cycleIdx]);
      }, 2600);
    };

    const ctx = gsap.context(() => {
      if (!reduced) {
        gsap.set(".ft-hero .ft-w > span", { yPercent: 118, rotate: 5 });
        gsap.set(".ft-hero .ft-fade", { opacity: 0, y: 24 });
      }
      introDone.current = () => {
        lenis?.start();
        ScrollTrigger.refresh();
        gsap.to(".ft-hero .ft-w > span", { yPercent: 0, rotate: 0, duration: 1.4, ease: "expo.out", stagger: 0.07, delay: 0.15 });
        gsap.to(".ft-hero .ft-fade", { opacity: 1, y: 0, duration: 1.1, ease: "power3.out", stagger: 0.08, delay: 0.7 });
        startCycle();
      };
      gsap.utils.toArray<HTMLElement>(".ft-rise").forEach((el) => {
        gsap.from(el.querySelectorAll(".ft-w > span"), {
          yPercent: 118, rotate: 4, duration: 1.2, ease: "expo.out", stagger: 0.06,
          scrollTrigger: { trigger: el, start: "top 82%" },
        });
      });
      gsap.utils.toArray<HTMLElement>(".ft-reveal").forEach((el) => {
        gsap.from(el, {
          opacity: 0, y: 40, filter: "blur(8px)", duration: 1.1, ease: "power3.out",
          scrollTrigger: { trigger: el, start: "top 86%" },
        });
      });
      gsap.utils.toArray<HTMLElement>(".ft-bar > i").forEach((el, i) => {
        gsap.fromTo(el, { scaleX: 0 }, {
          scaleX: 1, duration: 1.6, ease: "expo.out", delay: i * 0.3,
          scrollTrigger: { trigger: el, start: "top 80%" },
        });
      });
      gsap.utils.toArray<HTMLElement>(".ft-count").forEach((el) => {
        const to = Number(el.dataset.to);
        const o = { v: 0 };
        gsap.to(o, {
          v: to, duration: 1.6, ease: "expo.out",
          onUpdate: () => { el.textContent = `${Math.round(o.v)}%`; },
          scrollTrigger: { trigger: el, start: "top 80%" },
        });
      });
      gsap.utils.toArray<HTMLElement>(".ft-marquee-row").forEach((row, i) => {
        gsap.to(row, {
          xPercent: i % 2 ? 22 : -22, ease: "none",
          scrollTrigger: { trigger: row, start: "top bottom", end: "bottom top", scrub: 0.5 },
        });
      });
    }, root);

    // Way cards deal in like a hand of cards
    const grid = document.querySelector(".ft-way-grid");
    const dealIo = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) {
        grid?.classList.add("is-dealt");
        dealIo.disconnect();
      }
    }, { threshold: 0.2 });
    if (grid) dealIo.observe(grid);

    return () => {
      dealIo.disconnect();
      ctx.revert();
      clearInterval(cycleTimer);
      cancelAnimationFrame(scrambleRaf);
      cancelAnimationFrame(lraf);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", measure);
      ro.disconnect();
      docEl.style.removeProperty("--ft-skew");
      if (lenis) {
        gsap.ticker.remove(tick);
        lenis.destroy();
      }
    };
  }, []);

  return (
    <div ref={root} className={`ft-silk relative min-h-screen overflow-x-clip text-[#F6ECDD] ${no3d ? "ft-silk-no3d" : ""}`}>
      {!no3d && <SilkCanvas onReady={onReady} onUnavailable={onUnavailable} />}
      <FxSpot />
      <div aria-hidden="true" className="ft-seam" />
      <div aria-hidden="true" className="ft-silk-scrim pointer-events-none fixed inset-0 z-[1]" />
      <FxCursor />

      {/* Intro curtain */}
      {loading && (
        <div ref={loaderEl} className="ft-loader" aria-hidden="true">
          <div className="ft-loader-top" />
          <div className="ft-loader-bottom" />
          <div className="ft-loader-inner">
            <p className="ft-meta">Weaving your twin</p>
            <span ref={countEl} className="ft-display ft-loader-count">000</span>
            <div className="ft-loader-thread"><div ref={threadEl} /></div>
            <p className="ft-display ft-loader-hindi">धागा · कपड़ा · पोशाक</p>
          </div>
        </div>
      )}

      {/* AI tags pinned to the 3D scene */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[5] hidden sm:block">
        {TAGS.map((t, i) => (
          <div key={i} ref={(el) => { tagEls.current[i] = el; }} className={`ft-tag ${i >= 3 ? "is-match" : ""}`} style={{ opacity: 0 }}>
            <div className="ft-tag-pill">
              <i />
              <span>{t.k}</span>
              <b>{t.v}</b>
            </div>
            <span className="ft-tag-stem" />
          </div>
        ))}
      </div>

      <header className="fixed inset-x-0 top-0 z-30 flex items-center justify-between px-5 py-4 md:px-10 md:py-6">
        <Link href="/" className="ft-magnetic flex items-baseline gap-2.5" aria-label="Fashion Twin home">
          <span className="ft-display text-[22px] leading-none md:text-[26px]">Fashion Twin</span>
          <span className="ft-display hidden text-[15px] leading-none text-[#E2BE7E] sm:inline">फ़ैशन ट्विन</span>
        </Link>
        <nav className="flex items-center gap-1 md:gap-2">
          <a href="#stage-match" className="ft-navlink ft-magnetic hidden md:inline-flex">How it works</a>
          <a href="#stage-ways" className="ft-navlink ft-magnetic hidden md:inline-flex">Colourways</a>
          <Link href="/pricing" className="ft-navlink ft-magnetic hidden md:inline-flex">Pricing</Link>
          <Link href="/profile" className="ft-navlink ft-magnetic hidden sm:inline-flex">Sign in</Link>
          <Link href="/home" data-cursor="Open" className="ft-pill ft-pill-light ft-magnetic">Open the app</Link>
        </nav>
      </header>

      <div aria-hidden="true" className="ft-chapter fixed bottom-6 left-5 z-20 hidden md:left-10 md:flex">
        <span>{String(STAGES.indexOf(stageName) + 1).padStart(2, "0")}</span>
        <i style={{ ["--p" as string]: (STAGES.indexOf(stageName) + 1) / 5 }} />
        <span>05</span>
      </div>

      <main className="relative z-10">
        {/* 0 · Hero */}
        <section id="stage-hero" className="ft-hero relative flex min-h-[100svh] flex-col justify-end px-5 pb-10 pt-28 md:px-10 md:pb-14">
          <p className="ft-fade ft-meta mb-6">Vol. 01 · The screenshot edit · Indian + Western</p>
          <h1 className="ft-display ft-hero-h1" aria-label="Wear what you saw.">
            <span className="block"><Words text="Wear what" letters /></span>
            <span className="block">
              <Words text="you" letters />{" "}
              <span className="ft-w ft-saw"><span ref={cycleEl}>saw.</span></span>
            </span>
          </h1>
          <div className="mt-8 grid items-end gap-8 md:grid-cols-[1fr_auto]">
            <div>
              <p className="ft-fade ft-display text-[22px] text-[#E2BE7E] md:text-[26px]">जो देखा, वो पहना</p>
              <p className="ft-fade mt-3 max-w-[46ch] text-[17px] leading-relaxed text-[#F6ECDD]/85">
                Screenshot any look from Pinterest or Instagram. Fashion Twin finds every piece in your own
                wardrobe, and tells you exactly what&apos;s missing.
              </p>
              <div className="ft-fade mt-7 flex flex-wrap gap-3">
                <Link href="/create/recreate" data-cursor="Try" className="ft-pill ft-pill-rani ft-magnetic">Recreate a look</Link>
                <a href="#stage-closet" data-cursor="Scroll" className="ft-pill ft-pill-ghost ft-magnetic">See how it works</a>
              </div>
            </div>
            <svg viewBox="0 0 200 200" className="ft-fade ft-badge hidden md:block" aria-hidden="true">
              <defs>
                <path id="ft-badge-path" d="M100,100 m-78,0 a78,78 0 1,1 156,0 a78,78 0 1,1 -156,0" />
              </defs>
              <text>
                <textPath href="#ft-badge-path">TOUCH THE SILK ✦ CLICK TO RIPPLE ✦ SCROLL TO DRAPE ✦</textPath>
              </text>
              <circle cx="100" cy="100" r="6" />
            </svg>
          </div>
        </section>

        {/* Fabric marquee */}
        <div aria-hidden="true" className="ft-marquee ft-skew py-10 md:py-16">
          <div className="ft-marquee-row ft-outline">{[...FABRICS, ...FABRICS].map((f, i) => <span key={i}>{f}<em>✦</em></span>)}</div>
          <div className="ft-marquee-row">{[...PIECES, ...PIECES].map((f, i) => <span key={i}>{f}<em>✦</em></span>)}</div>
        </div>

        {/* 1 · Closet */}
        <section id="stage-closet" className="relative min-h-[150svh] px-5 md:px-10">
          <div className="ft-skew sticky top-0 flex min-h-[100svh] max-w-xl flex-col justify-center py-24">
            <p className="ft-meta ft-reveal">01 · Your closet</p>
            <h2 className="ft-display ft-h2 ft-rise"><Words text="Every piece you own, floating in one place." /></h2>
            <span aria-hidden="true" className="ft-stitch" />
            <ScrubText
              className="ft-reveal mt-6 max-w-[42ch] text-[17px] leading-relaxed text-[#F6ECDD]"
              text="Snap your clothes once. Fashion Twin tags each one by slot, colour, fabric and occasion, from kurtas and lehengas to cargos and blazers. Hover a swatch to spin it."
            />
            <ul className="ft-reveal mt-7 flex flex-wrap gap-2">
              {["54 garment types", "Indian & Western", "Colour in ΔE, not guesses", "Private by default"].map((t, i) => (
                <li key={t} className={`ft-chip ${i === 0 ? "ft-chip-gold" : ""}`}>{t}</li>
              ))}
            </ul>
            <Embroidery />
          </div>
        </section>

        {/* 2 · Match */}
        <section id="stage-match" className="relative min-h-[170svh] px-5 md:px-10">
          <div className="ft-skew sticky top-0 flex min-h-[100svh] max-w-xl flex-col justify-center py-24">
            <p className="ft-meta ft-reveal">02 · The match</p>
            <h2 className="ft-display ft-h2 ft-rise"><Words text="Screenshot it. We find it." /></h2>
            <span aria-hidden="true" className="ft-stitch" />
            <div className="ft-reveal ft-glass ft-spot ft-scanbox mt-8 space-y-5 p-6">
              {MATCHES.map((m) => (
                <div key={m.piece}>
                  <div className="flex items-baseline justify-between gap-4 text-[15px]">
                    <span className="font-semibold">{m.piece}</span>
                    <span className={m.pct ? "text-[#E2BE7E]" : "text-[#F0B3BF]"}>
                      {m.label}
                      {m.pct ? <> · <span className="ft-count" data-to={m.pct}>0%</span></> : null}
                    </span>
                  </div>
                  <div className="ft-bar mt-2"><i style={{ width: `${m.pct || 100}%` }} className={m.pct ? "" : "is-missing"} /></div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 3 · Three ways */}
        <section id="stage-ways" className="relative min-h-[260svh] px-5 md:px-10">
          {/* Text and cards on the left; the 3D kurta stands on the right (above the cards on phones) */}
          <div className="sticky top-0 flex min-h-[100svh] max-w-xl flex-col justify-end pb-14 pt-24 md:justify-center md:pb-16">
            <p className="ft-meta ft-reveal">03 · Wear it three ways</p>
            <h2 className="ft-display ft-h2 ft-rise ft-skew max-w-xl !text-[clamp(2.4rem,5.2vw,4.6rem)]"><Words text="One look. Three colourways." /></h2>
            <span aria-hidden="true" className="ft-stitch" />
            <p className="ft-reveal mt-4 hidden max-w-[40ch] text-[15px] text-[#F6ECDD]/70 md:block">
              Scroll to change it. Click to give it a twirl.
            </p>
            <div className="ft-way-grid mt-5 grid w-full gap-2 md:mt-7 md:gap-2.5">
              {WAYS.map((w, i) => (
                <article key={w.tag} data-cursor={w.tag} className={`ft-way ft-glass ft-spot px-4 py-2.5 text-left md:px-5 md:py-3.5 ${way === i ? "is-on" : ""}`}>
                  <div className="flex items-center justify-between">
                    <span className="ft-display text-[26px] leading-none">{w.tag}</span>
                    <span className="flex gap-1.5">
                      {[COLOURWAYS[i].a, COLOURWAYS[i].b, COLOURWAYS[i].gold].map((c) => (
                        <i key={c} className="ft-dot" style={{ background: c }} />
                      ))}
                    </span>
                  </div>
                  <h3 className="mt-1 text-[15px] font-semibold md:mt-2 md:text-[16px]">{w.title}</h3>
                  <p className="mt-1 hidden text-[14px] text-[#F6ECDD]/75 md:block">{w.body}</p>
                  <p className="mt-2 text-[11px] uppercase tracking-[0.14em] text-[#F6ECDD]/55">{COLOURWAYS[i].name}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 4 · Finale: the gold dust spells the brand above this */}
        <section id="stage-finale" className="relative flex min-h-[100svh] flex-col items-center justify-start px-5 pt-[52svh] text-center">
          <p className="ft-meta ft-reveal">Closed beta · 18+</p>
          <h2 className="ft-display ft-h2 ft-rise ft-skew"><Words text="Dress the screenshot." /></h2>
          <div className="ft-reveal mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/create/recreate" data-cursor="Try" className="ft-pill ft-pill-rani ft-magnetic">Recreate a screenshot</Link>
            <Link href="/home" data-cursor="Open" className="ft-pill ft-pill-ghost ft-magnetic">Open your wardrobe</Link>
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}
