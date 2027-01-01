"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { track } from "@/lib/analytics";
import { UsageToggle } from "@/components/UsageToggle";
import { PlanCard } from "@/components/billing/ProPlan";
import { EmailPrefs } from "@/components/EmailPrefs";
import { Check, LogIn, LogOut, Play, ShieldAlert, ShieldCheck, Trash2 } from "lucide-react";

const OnboardingIntroExperience = dynamic(
  () =>
    import("@/experience/OnboardingIntroExperience").then(
      (mod) => mod.OnboardingIntroExperience
    ),
  { ssr: false }
);
import { API_CONFIGURED, apiClient, ApiError } from "@/lib/api/client";
import { ErrorBanner, LoadingSkeleton } from "@/components/StateCard";
import {
  CONSENT_COPY,
  CURRENT_CONSENT_VERSION,
  DEFAULT_CONSENTS,
  type ConsentState,
} from "@/lib/demo-store";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  clearDemoData,
  getAuthAndProfile,
  saveProfileAndConsents,
  setDemoPreviewEnabled,
  type AuthProfileContext,
} from "@/lib/supabase/data";
import { TAXONOMY } from "@/lib/taxonomy";
import { celebrate } from "@/lib/fx";
import { clearLocalLooks } from "@/lib/looks";

export default function ProfilePage() {
  const [authCtx, setAuthCtx] = useState<AuthProfileContext | null>(null);
  const [consents, setConsents] = useState<ConsentState>(DEFAULT_CONSENTS);
  const [needsReprompt, setNeedsReprompt] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<{ msg: string; quota: boolean; paused: boolean } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [showIntro, setShowIntro] = useState(false);
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [emailInput, setEmailInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [signingIn, setSigningIn] = useState(false);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const ctx = await getAuthAndProfile();
      setAuthCtx(ctx);
      setConsents(ctx.consents);
      setNeedsReprompt(ctx.needsReprompt);
    } catch (err) {
      setError({
        msg: err instanceof Error ? err.message : "Could not load profile.",
        quota: false,
        paused: false,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProfile();
    try {
      const seenIntro = sessionStorage.getItem("ft_seen_intro");
      const raw = localStorage.getItem("ft_consents");
      if (!raw && !seenIntro) {
        setShowIntro(true);
      }
    } catch {
      // ignore
    }
  }, [loadProfile]);

  async function saveConsents() {
    setSaving(true);
    setError(null);
    setSavedNotice(null);
    try {
      await saveProfileAndConsents(consents);
      setNeedsReprompt(false);
      await loadProfile();
      setSavedNotice(
        `Consents (${CURRENT_CONSENT_VERSION}) and style preferences saved.`
      );
      celebrate(document.querySelector("[data-fx-consents]"), 12);
    } catch (err) {
      setError({
        msg: err instanceof Error ? err.message : "Failed to save consents.",
        quota: false,
        paused: false,
      });
    } finally {
      setSaving(false);
    }
  }

  function toggleStyle(tag: string) {
    setConsents((prev) => ({
      ...prev,
      style_tags: prev.style_tags.includes(tag)
        ? prev.style_tags.filter((t) => t !== tag)
        : [...prev.style_tags, tag],
    }));
  }

  async function handleGoogleSignIn() {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError({
        msg: "Supabase URL/key not configured. Add them to web/.env.local for Google OAuth.",
        quota: false,
        paused: false,
      });
      return;
    }
    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/profile` },
    });
  }

  async function handleEmailSignIn(e: React.FormEvent) {
    e.preventDefault();
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError({
        msg: "Supabase URL/key not configured.",
        quota: false,
        paused: false,
      });
      return;
    }
    setSigningIn(true);
    setError(null);
    setSavedNotice(null);
    try {
      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email: emailInput.trim(),
        password: passwordInput,
      });
      if (signInErr) {
        throw new Error(signInErr.message);
      }
      setDemoPreviewEnabled(false);
      setPasswordInput("");
      setShowEmailForm(false);
      await loadProfile();
      setSavedNotice("Signed in with Supabase session.");
    } catch (err) {
      setError({
        msg: err instanceof Error ? err.message : "Sign-in failed.",
        quota: false,
        paused: false,
      });
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSignOut() {
    const supabase = createSupabaseBrowserClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
    setDemoPreviewEnabled(false);
    setSavedNotice("Signed out.");
    await loadProfile();
  }

  async function handleDelete(scope: "photos" | "account") {
    track("data_deletion_requested", { scope });
    setDeleting(true);
    setError(null);
    setSavedNotice(null);
    try {
      if (API_CONFIGURED) {
        await apiClient.deleteData({ scope });
      } else {
        // No backend on this build: demo data lives in this browser, so delete it here.
        // A signed-in account's server data can only be deleted by the backend.
        const ctx = await getAuthAndProfile();
        if (ctx.mode !== "demo") {
          throw new ApiError(
            503,
            "Deleting account data needs the AI service, which isn't connected on this preview yet."
          );
        }
        clearDemoData(scope);
      }
      // Saved looks on this device hold screenshot thumbnails, so they go with any deletion
      clearLocalLooks();
      if (scope === "account") {
        localStorage.removeItem("ft_consents");
        setConsents(DEFAULT_CONSENTS);
        await handleSignOut();
      }
      setSavedNotice(
        !API_CONFIGURED
          ? scope === "account"
            ? "Demo wardrobe and outfits deleted from this device."
            : "Demo wardrobe photos deleted from this device."
          : scope === "account"
            ? "Account data purge requested and completed."
            : "All uploaded photos purged."
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setError({
          msg: err.message,
          quota: err.status === 429,
          paused: err.status === 503,
        });
      } else {
        setError({ msg: "Deletion failed.", quota: false, paused: false });
      }
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-zinc-950">
            Profile & Privacy
          </h1>
          <p className="text-xs text-zinc-500">
            {authCtx?.mode === "supabase"
              ? `Signed in · ${authCtx.email ?? "Beta user"}`
              : authCtx?.mode === "demo"
                ? "Demo Preview Mode"
                : "Sign in to sync your private closet"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowIntro(true)}
            className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700"
          >
            <Play className="h-3.5 w-3.5" />
            Intro
          </button>
          {authCtx?.mode === "supabase" ? (
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-900"
            >
              <LogOut className="h-4 w-4" />
              Sign Out
            </button>
          ) : (
            <button
              type="button"
              onClick={handleGoogleSignIn}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-900"
            >
              <LogIn className="h-4 w-4" />
              Google Sign-In
            </button>
          )}
        </div>
      </header>

      {showIntro && (
        <OnboardingIntroExperience
          onComplete={() => {
            sessionStorage.setItem("ft_seen_intro", "1");
            setShowIntro(false);
          }}
        />
      )}

      {authCtx?.mode !== "supabase" && (
        <section className="rounded-2xl border border-zinc-200 bg-white p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-zinc-950">
                Closed-Beta Sign-In
              </h2>
              <p className="text-xs text-zinc-500">
                Use Google OAuth or your beta test credentials.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowEmailForm((v) => !v)}
              className="min-h-[44px] shrink-0 rounded-xl border border-zinc-300 px-3 text-xs font-semibold text-zinc-800"
            >
              {showEmailForm ? "Hide Form" : "Email Sign-In"}
            </button>
          </div>

          {showEmailForm && (
            <form onSubmit={handleEmailSignIn} className="space-y-2.5">
              <label className="block text-xs">
                <span className="font-semibold text-zinc-700">Email</span>
                <input
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="tester@example.com"
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-zinc-300 px-3 text-sm"
                />
              </label>
              <label className="block text-xs">
                <span className="font-semibold text-zinc-700">Password</span>
                <input
                  type="password"
                  required
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-zinc-300 px-3 text-sm"
                />
              </label>
              <button
                type="submit"
                disabled={signingIn}
                className="min-h-[44px] w-full rounded-xl bg-zinc-950 text-xs font-semibold text-white disabled:opacity-50"
              >
                {signingIn ? "Signing in..." : "Sign In with Email"}
              </button>
            </form>
          )}
        </section>
      )}

      {needsReprompt && (
        <div className="flex items-start gap-2 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Consent text updated to <strong>{CURRENT_CONSENT_VERSION}</strong>. Please review and save your choices.
          </span>
        </div>
      )}

      {savedNotice && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-900">
          <Check className="h-4 w-4 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      {error && (
        <ErrorBanner
          message={error.msg}
          isQuota={error.quota}
          isPaused={error.paused}
          onRetry={() => loadProfile()}
        />
      )}

      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : (
        <>
          <section className="rounded-2xl border border-zinc-200 bg-white p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-zinc-800" />
                <h2 className="text-sm font-bold text-zinc-950">
                  Closed Beta Consents
                </h2>
              </div>
              <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-800">
                {CURRENT_CONSENT_VERSION}
              </span>
            </div>
            <p className="text-[11px] text-zinc-500">
              Read the <Link href="/privacy" className="underline">Privacy Policy</Link> and{" "}
              <Link href="/terms" className="underline">Terms</Link>.
            </p>

            <label className="flex min-h-[44px] items-start gap-3 text-xs text-zinc-800">
              <input
                type="checkbox"
                checked={consents.age_18_plus}
                onChange={(e) =>
                  setConsents({ ...consents, age_18_plus: e.target.checked })
                }
                className="mt-0.5 h-5 w-5 shrink-0 accent-zinc-950"
              />
              <span>
                <strong>[18+, required]</strong> {CONSENT_COPY.age_18_plus}
              </span>
            </label>

            <label className="flex min-h-[44px] items-start gap-3 text-xs text-zinc-800 leading-relaxed">
              <input
                type="checkbox"
                checked={consents.ai_processing}
                onChange={(e) =>
                  setConsents({ ...consents, ai_processing: e.target.checked })
                }
                className="mt-0.5 h-5 w-5 shrink-0 accent-zinc-950"
              />
              <span>
                <strong>[Photo processing, required]</strong>{" "}
                {CONSENT_COPY.ai_processing}
              </span>
            </label>

            <label className="flex min-h-[44px] items-start gap-3 text-xs text-zinc-800">
              <input
                type="checkbox"
                checked={consents.optional_training}
                onChange={(e) =>
                  setConsents({ ...consents, optional_training: e.target.checked })
                }
                className="mt-0.5 h-5 w-5 shrink-0 accent-zinc-950"
              />
              <span>
                <strong>[Improve our AI, optional]</strong>{" "}
                {CONSENT_COPY.optional_training}
              </span>
            </label>
          </section>

          <section className="rounded-2xl border border-zinc-200 bg-white p-4 space-y-3">
            <h2 className="text-sm font-bold text-zinc-950">Style Preferences</h2>
            <div className="flex flex-wrap gap-2">
              {TAXONOMY.style_tags.map((tag) => {
                const active = consents.style_tags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleStyle(tag)}
                    className={`min-h-[44px] rounded-full border px-3.5 text-xs font-medium capitalize ${
                      active
                        ? "fx-picked border-zinc-950 bg-zinc-950 text-white"
                        : "border-zinc-200 bg-zinc-50 text-zinc-700"
                    }`}
                  >
                    {tag.replace("_", " ")}
                  </button>
                );
              })}
            </div>
            <button
              data-fx-consents
              type="button"
              disabled={saving}
              onClick={saveConsents}
              className="min-h-[44px] w-full rounded-xl bg-zinc-950 text-xs font-semibold text-white disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save Profile & Consents"}
            </button>
          </section>

          <PlanCard />
          <EmailPrefs />
          <UsageToggle />

          <section className="rounded-2xl border border-rose-200 bg-rose-50/50 p-4 space-y-2.5">
            <h2 className="text-sm font-bold text-rose-950">
              Data Rights & Deletion
            </h2>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => handleDelete("photos")}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3 text-xs font-semibold text-rose-900"
              >
                <Trash2 className="h-4 w-4" />
                Delete Photos
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => handleDelete("account")}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-rose-700 px-3 text-xs font-semibold text-white"
              >
                <Trash2 className="h-4 w-4" />
                Delete Account
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
