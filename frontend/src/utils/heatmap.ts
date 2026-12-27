/** Pure Viridis colour-scale, WCAG contrast, and road-entity icon helpers. */

export type RoadEntityIconKey =
  | "two-wheeler"
  | "car"
  | "pedestrian"
  | "bus"
  | "suv"
  | "auto-rickshaw"
  | "truck"
  | "van"
  | "tractor"
  | "bicycle"
  | "pickup"
  | "ambulance"
  | "none"
  | "unidentified"
  | "gorge"
  | "divider"
  | "tree"
  | "pole"
  | "wall"
  | "water"
  | "other";

// Official Matplotlib / Plotly Viridis 11-stop sRGB table.
const VIRIDIS_STOPS: ReadonlyArray<readonly [number, number, number]> = [
  [68, 1, 84],     // 0.0
  [72, 24, 106],   // 0.1
  [71, 45, 123],   // 0.2
  [66, 64, 134],   // 0.3
  [59, 82, 139],   // 0.4
  [44, 114, 142],  // 0.5
  [33, 145, 140],  // 0.6
  [40, 174, 128],  // 0.7
  [94, 201, 98],   // 0.8
  [173, 220, 48],  // 0.9
  [253, 231, 37],  // 1.0
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function relativeLuminance(r: number, g: number, b: number): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/** Return RGB background fill and high-contrast foreground text colour on Viridis. */
export function viridisCellStyle(
  value: number,
  maxValue: number
): { backgroundColor: string; color: string } {
  const t = maxValue > 0 ? Math.max(0, Math.min(1, value / maxValue)) : 0;
  const scaled = t * (VIRIDIS_STOPS.length - 1);
  const lo = Math.floor(scaled);
  const hi = Math.min(VIRIDIS_STOPS.length - 1, lo + 1);
  const f = scaled - lo;

  const r = Math.round(lerp(VIRIDIS_STOPS[lo][0], VIRIDIS_STOPS[hi][0], f));
  const g = Math.round(lerp(VIRIDIS_STOPS[lo][1], VIRIDIS_STOPS[hi][1], f));
  const b = Math.round(lerp(VIRIDIS_STOPS[lo][2], VIRIDIS_STOPS[hi][2], f));

  const lum = relativeLuminance(r, g, b);
  // Compare contrast against dark slate (#0f172a) vs pure white (#ffffff).
  const lumDark = relativeLuminance(15, 23, 42);
  const contrastWhite = (1.0 + 0.05) / (lum + 0.05);
  const contrastDark = (lum + 0.05) / (lumDark + 0.05);

  return {
    backgroundColor: `rgb(${r}, ${g}, ${b})`,
    color: contrastDark >= contrastWhite ? "#0f172a" : "#ffffff",
  };
}

/** CSS linear-gradient string matching the Viridis scale stops for legends. */
export const VIRIDIS_GRADIENT_CSS = `linear-gradient(to right, ${VIRIDIS_STOPS.map(
  ([r, g, b]) => `rgb(${r}, ${g}, ${b})`
).join(", ")})`;

/** Map readable or raw Vehicle 1 / Vehicle/Object 2 labels to a clean icon key. */
export function getRoadEntityIconKey(label: string): RoadEntityIconKey {
  const key = label.trim().toLowerCase();
  if (!key || key === "nil" || key.includes("no other vehicle") || key === "not specified") {
    return "none";
  }
  if (key.includes("unidentified") || key.includes("unknown")) return "unidentified";
  if (key.includes("two wheeler") || key.includes("moped") || key.includes("scooter") || key.includes("motorcycle")) {
    return "two-wheeler";
  }
  if (key.includes("bicycle") || key.includes("cycle")) return "bicycle";
  if (key.includes("pedestrian")) return "pedestrian";
  if (key.includes("auto rickshaw") || key.includes("rickshaw") || key.includes("e-rickshaw")) {
    return "auto-rickshaw";
  }
  if (key.includes("ambulance")) return "ambulance";
  if (key.includes("bus")) return "bus";
  if (key.includes("suv") || key.includes("jeep")) return "suv";
  if (key.includes("pick up") || key.includes("pickup")) return "pickup";
  if (key.includes("van") || key.includes("tempo")) return "van";
  if (key.includes("tractor") || key.includes("jugaad") || key.includes("crane")) return "tractor";
  if (key.includes("truck") || key.includes("lorry") || key.includes("tanker")) return "truck";
  if (key.includes("car")) return "car";
  if (key.includes("gorge") || key.includes("ditch") || key.includes("culvert") || key.includes("boulder")) {
    return "gorge";
  }
  if (key.includes("divider") || key.includes("railing") || key.includes("median") || key.includes("barrier")) {
    return "divider";
  }
  if (key.includes("tree")) return "tree";
  if (key.includes("pole")) return "pole";
  if (key.includes("wall")) return "wall";
  if (key.includes("canal") || key.includes("river") || key.includes("pond")) return "water";
  return "other";
}
