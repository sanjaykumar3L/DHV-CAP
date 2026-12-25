/** Shared display helpers and semantic colour palette (CO1/CO4).
 *
 * Keeps blue, orange, and vermillion EXCLUSIVELY for fatality bands
 * (1 killed, 2–3 killed, 4+ killed) so those three colours never double
 * as road types, city groups, or general counts.
 */

export type ResolvedTheme = "light" | "dark";

export interface SemanticColors {
  // Reserved EXCLUSIVELY for fatality bands (Okabe-Ito colorblind-safe):
  fatalityBand: Record<"1" | "2-3" | "4+", string>;

  // Distinct non-fatality colours for road types:
  road: Record<"NH" | "SH" | "OR", string>;

  // Distinct non-fatality series colours for counts, trends, and comparisons:
  crashes: string;   // Indigo/purple = general crash counts / primary series / clusters
  secondary: string; // Teal          = crash types / seasonal / secondary series
  tertiary: string;  // Plum/magenta  = killed trend / day band (avoids fatality-band orange/vermillion)
  muted: string;     // Cool slate    = de-emphasized / missing / observed baseline
  grid: string;
  text: string;
  palette: string[];
}

export function getSemanticColors(theme: ResolvedTheme): SemanticColors {
  const isDark = theme === "dark";

  // Fatality bands ONLY: Blue (1), Orange/Amber (2-3), Vermillion (4+).
  const band1 = isDark ? "#56b4e9" : "#0072b2";
  const band23 = isDark ? "#f0e442" : "#e69f00";
  const band4p = isDark ? "#e69f00" : "#d55e00";

  // Non-fatality hues: Indigo, Teal, Plum, Slate (no blue, orange, or vermillion).
  const indigo = isDark ? "#a78bfa" : "#5b5091";
  const teal = isDark ? "#22c5a6" : "#009e73";
  const plum = isDark ? "#e879a8" : "#aa3377";
  const slate = isDark ? "#94a3b8" : "#5b6770";

  return {
    fatalityBand: {
      "1": band1,
      "2-3": band23,
      "4+": band4p,
    },
    road: {
      NH: indigo,
      SH: teal,
      OR: slate,
    },
    crashes: indigo,
    secondary: teal,
    tertiary: plum,
    muted: slate,
    grid: isDark ? "#334155" : "#e2e8f0",
    text: isDark ? "#e2e8f0" : "#0f172a",
    palette: isDark
      ? [indigo, teal, plum, slate, "#6ee7b7", "#c4b5fd"]
      : [indigo, teal, plum, slate, "#3f7d6c", "#7c6fb0"],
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

/**
 * Plain label for "Nil" in Vehicle/Object 2.
 * Note: Data Dictionary.xlsx does not explicitly define "Nil"; in News Crashes.xlsx,
 * 248 of 251 "Nil" rows are single-vehicle Run Off Road (224) or Vehicle Overturn (24) crashes.
 */
export function formatStrikingObject(raw: string): string {
  if (raw.trim().toLowerCase() === "nil") return "No other vehicle/object";
  return raw;
}

/**
 * Plain label for "Nil" in Vehicle 1 (Victim's mode / road user).
 * Data Dictionary.xlsx does not define "Nil" for Vehicle 1 (1 row: S. No. 84, Others),
 * so we display it honestly as "Not specified" without altering raw data.
 */
export function formatVictimMode(raw: string): string {
  if (!raw || raw.trim().toLowerCase() === "nil") return "Not specified";
  return raw;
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
