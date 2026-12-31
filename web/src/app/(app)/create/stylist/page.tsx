"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { track, promptLengthBucket } from "@/lib/analytics";
import { Bookmark, Check, Layers, Send, Sparkles } from "lucide-react";
import { LookBoard } from "@/components/look/LookBoard";
import { lookHref } from "@/lib/lookLinks";
import { listWardrobeItems, saveOutfit, type WardrobeItemView } from "@/lib/supabase/data";
import {
  apiClient,
  API_CONFIGURED,
  ApiError,
  type StylistSuggestResponse,
} from "@/lib/api/client";
import { ApiNotice } from "@/components/ApiNotice";
import { ScoreCount } from "@/components/fx/ScoreCount";
import { ErrorBanner, LoadingSkeleton } from "@/components/StateCard";
import { SHOW_NUMERIC_SCORES } from "@/lib/taxonomy";

export default function StylistPage() {
  const [prompt, setPrompt] = useState("What should I wear to college tomorrow?");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ msg: string; quota: boolean; paused: boolean } | null>(null);
  const [response, setResponse] = useState<StylistSuggestResponse | null>(null);
  const [closet, setCloset] = useState<WardrobeItemView[]>([]);
  const [saved, setSaved] = useState<Record<number, boolean>>({});

  useEffect(() => {
    listWardrobeItems()
      .then((r) => setCloset(r.items))
      .catch(() => setCloset([]));
  }, []);

  const piecesOf = (ids: string[]) =>
    ids.map((id) => closet.find((c) => c.id === id)).filter((c): c is WardrobeItemView => Boolean(c));

  async function saveCard(i: number, card: StylistSuggestResponse["outfits"][number]) {
    const pieces = piecesOf(card.item_ids);
    try {
      await saveOutfit({
        name: card.title.replace(/^Option \d+:\s*/, "Stylist pick: "),
        occasion: "casual",
        items: pieces.map((p) => ({ id: p.id, slot: p.slot })),
        score: card.score,
        source: "stylist",
      });
      setSaved((s) => ({ ...s, [i]: true }));
    } catch (err) {
      setError({ msg: err instanceof Error ? err.message : "Could not save this look.", quota: false, paused: false });
    }
  }

  async function askStylist(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!prompt.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.suggestStylist({
        // No occasion and no rain flag: the stylist reads both from the prompt ("...for a mehndi?")
        prompt: prompt.trim(),
        raining: false,
      });
      setResponse(res);
      track("stylist_prompt_sent", {
        prompt_length_bucket: promptLengthBucket(prompt),
        returned_outfits: res.outfits.length,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setError({
          msg: err.message,
          quota: err.status === 429,
          paused: err.status === 503,
        });
      } else {
        setError({ msg: "Unable to reach stylist.", quota: false, paused: false });
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl font-bold tracking-tight text-zinc-950">
          AI Fashion Stylist
        </h1>
        <p className="text-xs text-zinc-500">
          Builds outfits from your closet first, then explains why they work. Ask in English, Hindi or Hinglish.
        </p>
      </header>

      <ApiNotice feature="The stylist" />

      <form onSubmit={askStylist} className="flex gap-2">
        <input
          type="text"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Ask for an outfit… or “mehndi ke liye kya pehnu?”"
          aria-label="Stylist prompt"
          className="min-h-[44px] flex-1 rounded-xl border border-zinc-300 bg-white px-3 text-sm"
        />
        <button
          type="submit"
          disabled={loading || !API_CONFIGURED}
          aria-label="Send prompt"
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-zinc-950 px-3 text-white disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>

      {!response && !loading && (
        <div className="flex flex-wrap gap-2" aria-label="Example questions">
          {[
            "What should I wear to a friend's sangeet?",
            "Aaj office ke liye kya pehnu? Baarish ho rahi hai",
            "दिवाली पूजा के लिए क्या पहनूं?",
            "Casual college look for tomorrow",
          ].map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => setPrompt(ex)}
              className="min-h-[36px] rounded-full border border-zinc-200 bg-white px-3 text-[11px] text-zinc-700 hover:border-zinc-400"
            >
              {ex}
            </button>
          ))}
        </div>
      )}

      {loading && <LoadingSkeleton rows={2} />}

      {error && (
        <ErrorBanner
          message={error.msg}
          isQuota={error.quota}
          isPaused={error.paused}
          onRetry={() => askStylist()}
        />
      )}

      {response && (
        <div className="fx-stagger space-y-3">
          <p className="rounded-2xl bg-zinc-100 p-3 text-xs text-zinc-800">
            {response.reply}
          </p>
          {response.outfits.map((card, i) => (
            <div
              key={i}
              className="rounded-2xl border border-zinc-200 bg-white p-4 space-y-2"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-zinc-950">
                  {card.score.qualitative_label}
                </h2>
                {SHOW_NUMERIC_SCORES && (
                  <span className="text-xs font-semibold text-zinc-600">
                    <ScoreCount value={card.score.total_score} />
                  </span>
                )}
              </div>
              <p className="text-xs font-medium capitalize text-zinc-800">
                {card.items_summary.join(" + ")}
              </p>
              <p className="text-xs text-zinc-600">{card.explanation}</p>
              {piecesOf(card.item_ids).length > 0 && (
                <>
                  <LookBoard size="sm" className="!aspect-[16/10]" pieces={piecesOf(card.item_ids)} />
                  <div className="grid grid-cols-3 gap-2">
                    <Link
                      href={lookHref("/create/outfit", card.item_ids)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-zinc-300 bg-white text-[11px] font-semibold text-zinc-900"
                    >
                      <Layers className="h-3.5 w-3.5" /> Open
                    </Link>
                    <Link
                      href={lookHref("/create/tryon", card.item_ids.slice(0, 3))}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl bg-zinc-950 text-[11px] font-semibold text-white"
                    >
                      <Sparkles className="h-3.5 w-3.5" /> Try on
                    </Link>
                    <button
                      type="button"
                      disabled={saved[i]}
                      onClick={() => void saveCard(i, card)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-zinc-300 bg-white text-[11px] font-semibold text-zinc-900 disabled:opacity-60"
                    >
                      {saved[i] ? <Check className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
                      {saved[i] ? "Saved" : "Save"}
                    </button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
