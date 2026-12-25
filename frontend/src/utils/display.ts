/** Shared display helpers and semantic colour palette (CO1/CO4).
 *
 * Ensures consistent colour meaning, readable road-type names, readable month
 * labels (with partial months flagged), and plain student-friendly wording
 * across every page without altering underlying API values or analysis data.
 */

export type ResolvedTheme = "light" | "dark";

export interface SemanticColors {
  // Consistent meaning across all pages (Okabe-Ito colorblind-safe):
  crashes: string;        // Blue  = reported crash counts / single-fatality / primary baseline
  secondary: string;      // Teal  = secondary comparisons / crash types / seasonal / injured
  highFatality: string;   // Vermilion/Orange = 4+ killed / total killed / warnings / highlighted peaks
  mediumFatality: string; // Amber = 2-3 killed
  lowFatality: string;    // Blue  = 1 killed
  muted: string;          // Slate = de-emphasized / missing / observed baseline
  grid: string;
  text: string;
  road: Record<"NH" | "SH" | "OR", string>;
  fatalityBand: Record<"1" | "2-3" | "4+", string>;
  palette: string[];
}

export function getSemanticColors(theme: ResolvedTheme): SemanticColors {
  const isDark = theme === "dark";
  const crashes = isDark ? "#56b4e9" : "#0072b2";
  const secondary = isDark ? "#22c5a6" : "#009e73";
  const highFatality = isDark ? "#e69f00" : "#d55e00";
  const mediumFatality = isDark ? "#f0e442" : "#e69f00";
  const muted = isDark ? "#94a3b8" : "#64748b";
  return {
    crashes,
    secondary,
    highFatality,
    mediumFatality,
    lowFatality: crashes,
    muted,
    grid: isDark ? "#334155" : "#e2e8f0",
    text: isDark ? "#e2e8f0" : "#0f172a",
    road: {
      NH: crashes,
      SH: secondary,
      OR: mediumFatality,
    },
    fatalityBand: {
      "1": crashes,
      "2-3": mediumFatality,
      "4+": highFatality,
    },
    palette: isDark
      ? [crashes, highFatality, secondary, "#cc79a7", mediumFatality, "#0072b2"]
      : [crashes, highFatality, secondary, "#cc79a7", mediumFatality, "#56b4e9"],
  };
}

const ROAD_LABELS: Record<string, string> = {
  NH: "National highway",
  SH: "State highway",
  OR: "Other roads",
};

export function formatRoadType(code: string): string {
  return ROAD_LABELS[code] ?? code;
}

export function roadTypeCodeFromLabel(label: string): string {
  const hit = Object.entries(ROAD_LABELS).find(([, readable]) => readable === label);
  return hit ? hit[0] : label;
}

export function formatFatalityBand(band: string): string {
  if (band === "1") return "1 killed";
  if (band === "2-3") return "2–3 killed";
  if (band === "4+") return "4+ killed";
  return band;
}

const MONTH_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/** Convert "2021-12" -> "Dec 2021*" when partial, "2022-01" -> "Jan 2022" otherwise. */
export function formatYearMonth(ym: string, isPartial = false): string {
  const parts = ym.split("-");
  if (parts.length !== 2) return ym;
  const monthIdx = Number.parseInt(parts[1], 10) - 1;
  const m = MONTH_SHORT[monthIdx] ?? parts[1];
  return `${m} ${parts[0]}${isPartial ? "*" : ""}`;
}

/** Convert "JANUARY" / "January" -> "Jan". */
export function formatMonthName(name: string): string {
  if (!name) return "";
  return name.charAt(0).toUpperCase() + name.slice(1, 3).toLowerCase();
}
