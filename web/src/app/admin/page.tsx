"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw, Table2, BarChart3 } from "lucide-react";
import { API_CONFIGURED, ApiError, apiClient, type AdminOverview } from "@/lib/api/client";

/**
 * Operator dashboard: how many people use the app, whether they get set up, whether the job
 * queue is healthy and how close AI spend is to its caps. Aggregates only. The API refuses
 * anyone not listed in ADMIN_USER_IDS; this page is unlinked and not indexed.
 */

const BAR = "#008a9b"; // peacock; validated single-series hue on the light surface
const TRACK = "#d6eef1"; // lighter step of the same ramp, for meter tracks
const WARN = "#fbb315";
const CRIT = "#dc3c3d";
const RANGES = [7, 14, 30] as const;
const FEATURE_NAMES: Record<string, string> = {
  garment_analyze: "Closet photo analysis",
  inspiration_recreate: "Recreate from screenshot",
  stylist_suggest: "Stylist",
  outfit_explain: "Outfit explanations",
  tryon: "Try-on",
  spike: "Spike runs (tests)",
};

const nf = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });
const usd = (n: number) => (n === 0 ? "$0" : n < 1 ? `$${n.toFixed(3)}` : `$${n.toFixed(2)}`);
const plural = (n: number, one: string, many: string) => `${nf.format(n)} ${n === 1 ? one : many}`;
const shortDay = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

function ago(seconds: number): string {
  if (seconds < 90) return `${seconds}s`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`;
  return `${Math.round(seconds / 3600)} h`;
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-4">
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-zinc-950">{value}</p>
      {note && <p className="mt-0.5 text-[11px] text-zinc-500">{note}</p>}
    </div>
  );
}

/** Spend against a cap: the fill carries severity, always with a written share. */
function Meter({ label, spent, cap }: { label: string; spent: number; cap: number }) {
  const share = cap > 0 ? spent / cap : 0;
  const level = share >= 0.9 ? "critical" : share >= 0.7 ? "warning" : "ok";
  const fill = level === "critical" ? CRIT : level === "warning" ? WARN : BAR;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-zinc-800">{label}</span>
        <span className="tabular-nums text-zinc-600">
          {usd(spent)} of {usd(cap)} · {Math.round(share * 100)}%
        </span>
      </div>
      <div
        className="mt-1.5 h-2 overflow-hidden rounded-full"
        style={{ background: TRACK }}
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={cap}
        aria-valuenow={spent}
      >
        <div className="h-full rounded-full" style={{ width: `${Math.min(100, share * 100)}%`, background: fill }} />
      </div>
      {level !== "ok" && (
        <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-zinc-800">
          <AlertTriangle className="h-3 w-3" style={{ color: fill }} />
          {level === "critical" ? "At the cap: AI features pause when it is reached." : "Getting close to the cap."}
        </p>
      )}
    </div>
  );
}

type Metric = "active_users" | "signups" | "garments" | "ai_spend_usd";
const METRICS: { key: Metric; label: string; fmt: (n: number) => string }[] = [
  { key: "active_users", label: "Active people", fmt: (n) => String(n) },
  { key: "signups", label: "Sign-ups", fmt: (n) => String(n) },
  { key: "garments", label: "Garments added", fmt: (n) => String(n) },
  { key: "ai_spend_usd", label: "AI spend", fmt: usd },
];

/** One series per small chart: bars from a shared baseline, hover for the exact day. */
function DailyBars({ data, metric }: { data: AdminOverview["daily"]; metric: (typeof METRICS)[number] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [W, setW] = useState(320);
  const boxRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    // draw at the real pixel width so bars and labels keep their size at any screen width
    const ro = new ResizeObserver(([e]) => setW(Math.max(160, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const values = data.map((d) => d[metric.key]);
  const max = Math.max(...values, 0);
  const H = 96;
  const band = W / Math.max(1, data.length);
  const bw = Math.min(24, band * 0.62);
  const total = values.reduce((a, b) => a + b, 0);
  const shown = hover ?? values.length - 1;
  return (
    <figure className="rounded-2xl border border-zinc-200 bg-white p-4">
      <figcaption className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-zinc-800">{metric.label}</span>
        <span className="text-[11px] tabular-nums text-zinc-500">
          {metric.key === "active_users"
            ? `peak ${nf.format(max)} a day` // the same person is active on many days, so no total
            : `${metric.key === "ai_spend_usd" ? usd(total) : nf.format(total)} in ${data.length} days`}
        </span>
      </figcaption>
      <p className="mt-1 text-[11px] tabular-nums text-zinc-600" aria-live="polite">
        {data[shown] ? `${shortDay(data[shown].day)}: ${metric.fmt(values[shown])}` : " "}
      </p>
      <div ref={boxRef} className="mt-1 w-full">
      <svg
        width={W}
        height={H + 16}
        viewBox={`0 0 ${W} ${H + 16}`}
        className="block"
        role="img"
        aria-label={`${metric.label} per day, ${data.length} days`}
        onMouseLeave={() => setHover(null)}
      >
        <line x1={0} x2={W} y1={H} y2={H} stroke="#e4e4e7" />
        {data.map((d, i) => {
          const v = values[i];
          const h = max > 0 ? Math.max(v > 0 ? 3 : 0, (v / max) * (H - 6)) : 0;
          const x = i * band + (band - bw) / 2;
          const r = Math.min(4, h, bw / 2);
          // 4px rounded data end, square at the baseline
          const path =
            h > 0
              ? `M${x},${H} V${H - h + r} Q${x},${H - h} ${x + r},${H - h} H${x + bw - r} Q${x + bw},${H - h} ${x + bw},${H - h + r} V${H} Z`
              : "";
          return (
            <g key={d.day} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={0} aria-label={`${shortDay(d.day)}: ${metric.fmt(v)}`}>
              {/* hit target is the whole band, bigger than the bar */}
              <rect x={i * band} y={0} width={band} height={H} fill="transparent" />
              {path && <path d={path} fill={BAR} opacity={hover === null || hover === i ? 1 : 0.45} />}
            </g>
          );
        })}
        <text x={0} y={H + 13} fontSize={10} fill="#71717a">
          {data[0] ? shortDay(data[0].day) : ""}
        </text>
        <text x={W} y={H + 13} fontSize={10} fill="#71717a" textAnchor="end">
          {data.length ? shortDay(data[data.length - 1].day) : ""}
        </text>
      </svg>
      </div>
    </figure>
  );
}

export default function AdminPage() {
  const [days, setDays] = useState<(typeof RANGES)[number]>(14);
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<{ msg: string; denied: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [asTable, setAsTable] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await apiClient.adminOverview(days));
    } catch (err) {
      const denied = err instanceof ApiError && (err.status === 401 || err.status === 403);
      setError({ msg: err instanceof Error ? err.message : "Couldn't load the numbers.", denied });
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    void load();
  }, [load]);

  const t = data?.totals;
  const activation = t && t.consented_users > 0 ? Math.round((t.users_with_5_garments / t.consented_users) * 100) : 0;
  const features = data ? Object.entries(data.ai.month_by_feature).sort((a, b) => b[1] - a[1]) : [];

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Fashion Twin</p>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-950">Operator dashboard</h1>
          {data && (
            <p className="text-xs text-zinc-500">
              Updated {new Date(data.generated_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
            </p>
          )}
        </div>
        {/* filters in one row above the charts */}
        <div className="flex items-center gap-2">
          <div role="radiogroup" aria-label="Range" className="flex rounded-xl bg-zinc-200/60 p-0.5 text-xs font-semibold">
            {RANGES.map((r) => (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={days === r}
                onClick={() => setDays(r)}
                className={`min-h-[36px] rounded-lg px-3 ${days === r ? "bg-white text-zinc-950 shadow-sm" : "text-zinc-600"}`}
              >
                {r} days
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setAsTable((v) => !v)}
            aria-pressed={asTable}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3 text-xs font-semibold"
          >
            {asTable ? <BarChart3 className="h-3.5 w-3.5" /> : <Table2 className="h-3.5 w-3.5" />}
            {asTable ? "Charts" : "Table"}
          </button>
          <button
            type="button"
            onClick={() => void load()}
            aria-label="Refresh"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-300 bg-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </header>

      {!API_CONFIGURED && (
        <p className="rounded-2xl border border-zinc-200 bg-white p-4 text-sm text-zinc-700">
          The API isn&rsquo;t connected on this build, so there are no numbers to show.
        </p>
      )}

      {error && (
        <div className="rounded-2xl border border-zinc-200 bg-white p-5">
          <p className="text-sm font-semibold text-zinc-950">
            {error.denied ? "This page is for the Fashion Twin team" : "Couldn’t load the numbers"}
          </p>
          <p className="mt-1 text-xs text-zinc-600">
            {error.denied ? (
              <>
                Sign in with an admin account on{" "}
                <Link href="/profile" className="underline">
                  Profile
                </Link>
                . Admin accounts are set with ADMIN_USER_IDS on the API.
              </>
            ) : (
              error.msg
            )}
          </p>
        </div>
      )}

      {loading && !data && !error && (
        <div className="grid gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-zinc-200/60" />
          ))}
        </div>
      )}

      {data && t && (
        <>
          <section aria-label="People" className="space-y-2">
            <h2 className="text-sm font-semibold text-zinc-950">People</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Tile label="Accounts" value={nf.format(t.users)} note={`${nf.format(t.consented_users)} finished onboarding`} />
              <Tile label="Active in the last 7 days" value={nf.format(t.active_7d)} />
              <Tile label="Set up (5+ pieces)" value={`${activation}%`} note={plural(t.users_with_5_garments, "closet", "closets")} />
              <Tile
                label="In closets"
                value={nf.format(t.garments)}
                note={`${plural(t.outfits, "outfit", "outfits")} · ${plural(t.inspirations, "screenshot", "screenshots")}`}
              />
            </div>
          </section>

          <section aria-label="Daily" className="space-y-2">
            <h2 className="text-sm font-semibold text-zinc-950">Last {days} days</h2>
            {asTable ? (
              <div className="overflow-x-auto rounded-2xl border border-zinc-200 bg-white">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead className="bg-zinc-50 text-zinc-600">
                    <tr>
                      <th className="px-3 py-2 font-medium">Day</th>
                      <th className="px-3 py-2 font-medium">Active</th>
                      <th className="px-3 py-2 font-medium">Sign-ups</th>
                      <th className="px-3 py-2 font-medium">Garments</th>
                      <th className="px-3 py-2 font-medium">Outfits</th>
                      <th className="px-3 py-2 font-medium">Screenshots</th>
                      <th className="px-3 py-2 font-medium">AI spend</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...data.daily].reverse().map((d) => (
                      <tr key={d.day} className="border-t border-zinc-100">
                        <td className="px-3 py-1.5">{shortDay(d.day)}</td>
                        <td className="px-3 py-1.5">{d.active_users}</td>
                        <td className="px-3 py-1.5">{d.signups}</td>
                        <td className="px-3 py-1.5">{d.garments}</td>
                        <td className="px-3 py-1.5">{d.outfits}</td>
                        <td className="px-3 py-1.5">{d.inspirations}</td>
                        <td className="px-3 py-1.5">{usd(d.ai_spend_usd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {METRICS.map((m) => (
                  <DailyBars key={m.key} data={data.daily} metric={m} />
                ))}
              </div>
            )}
          </section>

          <div className="grid gap-3 lg:grid-cols-2">
            <section aria-label="AI spend" className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4">
              <h2 className="text-sm font-semibold text-zinc-950">AI spend</h2>
              <Meter label="Today" spent={data.ai.today_usd} cap={data.caps.daily_usd} />
              <Meter label="This month" spent={data.ai.month_usd} cap={data.caps.monthly_usd} />
              {features.length > 0 && (
                <table className="w-full text-xs tabular-nums">
                  <caption className="sr-only">AI spend by feature this month</caption>
                  <tbody>
                    {features.map(([f, v]) => (
                      <tr key={f} className="border-t border-zinc-100">
                        <td className="py-1.5 text-zinc-700">{FEATURE_NAMES[f] ?? f.replace(/_/g, " ")}</td>
                        <td className="py-1.5 text-right text-zinc-900">{usd(v)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="text-[11px] text-zinc-500">
                {plural(data.ai.month_failed_calls, "failed AI call", "failed AI calls")} this month. Spike runs count toward the month only.
              </p>
            </section>

            <section aria-label="Job queue" className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4">
              <h2 className="text-sm font-semibold text-zinc-950">Job queue</h2>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-zinc-50 p-2">
                  <p className="text-lg font-semibold tabular-nums">{data.jobs.waiting}</p>
                  <p className="text-[11px] text-zinc-500">waiting</p>
                </div>
                <div className="rounded-xl bg-zinc-50 p-2">
                  <p className="text-lg font-semibold tabular-nums">{data.jobs.last_24h.succeeded ?? 0}</p>
                  <p className="text-[11px] text-zinc-500">done (24 h)</p>
                </div>
                <div className="rounded-xl bg-zinc-50 p-2">
                  <p className="text-lg font-semibold tabular-nums">{data.jobs.last_24h.failed ?? 0}</p>
                  <p className="text-[11px] text-zinc-500">failed (24 h)</p>
                </div>
              </div>
              {data.jobs.waiting > 0 && data.jobs.oldest_waiting_seconds > 300 && (
                <p className="flex items-center gap-1.5 text-xs font-medium text-zinc-900">
                  <AlertTriangle className="h-3.5 w-3.5" style={{ color: WARN }} />
                  Oldest job has waited {ago(data.jobs.oldest_waiting_seconds)}. Check the worker is running.
                </p>
              )}
              <div>
                <h3 className="text-xs font-medium text-zinc-700">Recent failures</h3>
                {data.jobs.recent_failures.length === 0 ? (
                  <p className="mt-1 text-xs text-zinc-500">None.</p>
                ) : (
                  <table className="mt-1 w-full text-xs">
                    <tbody>
                      {data.jobs.recent_failures.map((f, i) => (
                        <tr key={i} className="border-t border-zinc-100">
                          <td className="py-1.5 text-zinc-700">{f.type.replace(/_/g, " ")}</td>
                          <td className="py-1.5 font-mono text-[11px] text-zinc-900">{f.error_code}</td>
                          <td className="py-1.5 text-right tabular-nums text-zinc-500">
                            {new Date(f.at).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </main>
  );
}
