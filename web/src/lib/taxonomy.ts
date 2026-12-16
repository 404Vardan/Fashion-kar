import taxonomyData from "../../../taxonomy/taxonomy.json";

export type Taxonomy = typeof taxonomyData;
export const TAXONOMY: Taxonomy = taxonomyData;

export const SHOW_NUMERIC_SCORES =
  process.env.NEXT_PUBLIC_SHOW_NUMERIC_SCORES === "true";
