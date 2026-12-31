/**
 * Shop links for a missing piece: store searches built from what the AI saw (colour, pattern,
 * type). Set NEXT_PUBLIC_AMAZON_AFFILIATE_TAG to earn on Amazon.in referrals; other stores can
 * add their affiliate parameters here once there are programmes for them.
 */
export interface ShopPiece {
  category: string;
  primary_color: { name: string };
  pattern?: string | null;
  family?: string | null;
}

export interface ShopLink {
  store: string;
  href: string;
}

export function shopQuery(p: ShopPiece): string {
  const pattern = p.pattern && p.pattern !== "solid" ? p.pattern.replace(/_/g, " ") : "";
  return [p.primary_color.name, pattern, p.category.replace(/_/g, " ")]
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function shopLinks(p: ShopPiece): ShopLink[] {
  const q = shopQuery(p);
  const enc = encodeURIComponent(q);
  const amazonTag = process.env.NEXT_PUBLIC_AMAZON_AFFILIATE_TAG;
  return [
    { store: "Myntra", href: `https://www.myntra.com/${q.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}` },
    { store: "Ajio", href: `https://www.ajio.com/search/?text=${enc}` },
    { store: "Amazon", href: `https://www.amazon.in/s?k=${enc}${amazonTag ? `&tag=${encodeURIComponent(amazonTag)}` : ""}` },
    { store: "Google", href: `https://www.google.com/search?tbm=shop&q=${enc}` },
  ];
}
