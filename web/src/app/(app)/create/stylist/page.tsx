"use client";

import { useState } from "react";
import { Send } from "lucide-react";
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
          Builds outfits from your closet first, then explains why they work.
        </p>
      </header>

      <ApiNotice feature="The stylist" />

      <form onSubmit={askStylist} className="flex gap-2">
        <input
          type="text"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Ask for an outfit..."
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
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
