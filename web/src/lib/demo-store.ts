"use client";

import type { GarmentAttributes, OutfitScoreResponse } from "./api/client";

export interface DemoWardrobeItem {
  id: string;
  slot: GarmentAttributes["slot"];
  family: GarmentAttributes["family"];
  category: string;
  primary_color: { name: string; hex: string };
  pattern: GarmentAttributes["pattern"];
  fit: GarmentAttributes["fit"];
  formality: number;
  style_tags: string[];
  occasion_tags: string[];
  source: "ai" | "user";
}

export interface SavedOutfit {
  id: string;
  name: string;
  item_ids: string[];
  score: OutfitScoreResponse;
  created_at: string;
}

export const CURRENT_CONSENT_VERSION = "v1-beta-2026-12";

export const CONSENT_COPY = {
  age_18_plus: "I confirm I am 18 years or older.",
  ai_processing:
    "Fashion Twin processes the photos you upload to detect clothing, suggest outfits and match looks to your wardrobe. Your photos are private to you. To do this we send images to AI service providers, who may use them only to provide that service. You can delete any photo, or your whole account and data, any time in Privacy settings.",
  optional_training: "Allow my photos to help improve Fashion Twin's AI.",
} as const;

export interface ConsentState {
  age_18_plus: boolean;
  ai_processing: boolean;
  optional_training: boolean;
  consent_version: string;
  granted_at?: string | null;
  style_tags: string[];
}

export function hasValidBetaConsents(c: ConsentState | null | undefined): boolean {
  if (!c) return false;
  return (
    c.consent_version === CURRENT_CONSENT_VERSION &&
    Boolean(c.age_18_plus) &&
    Boolean(c.ai_processing)
  );
}

export const INITIAL_DEMO_WARDROBE: DemoWardrobeItem[] = [
  {
    id: "demo-top-1",
    slot: "top",
    family: "western",
    category: "shirt",
    primary_color: { name: "white", hex: "#F8F9FA" },
    pattern: "solid",
    fit: "oversized",
    formality: 2,
    style_tags: ["minimalist", "casual"],
    occasion_tags: ["casual", "college", "office"],
    source: "ai",
  },
  {
    id: "demo-bottom-1",
    slot: "bottom",
    family: "western",
    category: "trousers",
    primary_color: { name: "beige", hex: "#D8C3A5" },
    pattern: "solid",
    fit: "relaxed",
    formality: 2,
    style_tags: ["minimalist", "old_money"],
    occasion_tags: ["casual", "office", "date"],
    source: "ai",
  },
  {
    id: "demo-shoes-1",
    slot: "footwear",
    family: "universal",
    category: "sneakers",
    primary_color: { name: "white", hex: "#FFFFFF" },
    pattern: "solid",
    fit: "regular",
    formality: 1,
    style_tags: ["minimalist", "casual"],
    occasion_tags: ["casual", "college"],
    source: "ai",
  },
  {
    id: "demo-kurta-1",
    slot: "top",
    family: "indian",
    category: "kurta",
    primary_color: { name: "ivory", hex: "#FAF6EB" },
    pattern: "embroidered",
    fit: "regular",
    formality: 3,
    style_tags: ["traditional"],
    occasion_tags: ["festive", "wedding"],
    source: "ai",
  },
];

export const DEFAULT_CONSENTS: ConsentState = {
  age_18_plus: false,
  ai_processing: false,
  optional_training: false,
  consent_version: CURRENT_CONSENT_VERSION,
  granted_at: null,
  style_tags: ["minimalist", "indo_western"],
};
