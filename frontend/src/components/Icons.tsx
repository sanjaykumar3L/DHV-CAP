/** Minimal inline SVG icons (zero extra icon dependencies). */

interface IconProps {
  className?: string;
}

export function BrandMark({ className = "h-6 w-6" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="2" y="2" width="20" height="20" rx="6" fill="currentColor" fillOpacity="0.14" />
      <path d="M8.5 19 10.7 5h2.6l2.2 14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12 8v2M12 12.5v2M12 17v1" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function NavIcon({ id, className = "h-4 w-4 shrink-0" }: { id: string; className?: string }) {
  switch (id) {
    case "overview":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
      );
    case "time":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <path d="M3 17l5-5 4 4 9-9" />
          <path d="M16 7h5v5" />
        </svg>
      );
    case "map":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <path d="M9 4 3 6.5v13L9 17l6 3 6-2.5v-13L15 7z" />
          <path d="M9 4v13M15 7v13" />
        </svg>
      );
    case "conditions":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <path d="M4 6h16M4 12h10M4 18h14" />
          <circle cx="17" cy="12" r="2" />
          <circle cx="8" cy="6" r="2" />
        </svg>
      );
    case "explore":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
          <path d="M11 8v6M8 11h6" />
        </svg>
      );
    case "evaluation-lab":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3" />
          <path d="M7.5 15h9" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6M8 13h8M8 17h5" />
        </svg>
      );
  }
}

export function KpiIcon({ kind, className = "h-4 w-4" }: { kind: "crashes" | "killed" | "injured" | "median"; className?: string }) {
  switch (kind) {
    case "crashes":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <path d="m12 3 9 16H3z" />
          <path d="M12 9v4M12 16h.01" />
        </svg>
      );
    case "killed":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M8 12h8M12 8v8" />
        </svg>
      );
    case "injured":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <path d="M12 21s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.5-7 10-7 10z" />
        </svg>
      );
    case "median":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <path d="M4 19V5M10 19v-8M16 19v-5M22 19V9" />
        </svg>
      );
  }
}

export function SearchIcon({ className = "h-3.5 w-3.5" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

export function ExternalLinkIcon({ className = "h-3 w-3" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    </svg>
  );
}

/** Crisp 24x24 silhouette/line icons for victim modes, vehicles, and striking objects. */
export function RoadEntityIcon({
  kind,
  className = "h-4 w-4 shrink-0",
}: {
  kind:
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
  className?: string;
}) {
  const base = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: "1.9",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className,
    "aria-hidden": true as const,
  };

  switch (kind) {
    case "two-wheeler":
      // Motorcycle / scooter
      return (
        <svg {...base}>
          <circle cx="5.5" cy="17" r="3" />
          <circle cx="18.5" cy="17" r="3" />
          <path d="M8.5 17H13l2-5.5L13 8h2.5l3 9" />
          <path d="M5.5 14 8 11h5.5" />
          <path d="M12.5 8H11" />
        </svg>
      );
    case "bicycle":
      return (
        <svg {...base}>
          <circle cx="5.5" cy="17" r="3.2" />
          <circle cx="18.5" cy="17" r="3.2" />
          <path d="M5.5 17 9.5 10h5l4 7" />
          <path d="M9.5 10 12 17h-6.5" />
          <path d="M14.5 10 13.5 7.5h2M8.2 7.5h2.8" />
        </svg>
      );
    case "car":
      return (
        <svg {...base}>
          <path d="M3 13l2-4.5A2 2 0 0 1 6.8 7h10.4a2 2 0 0 1 1.8 1.5L21 13v4H3z" />
          <path d="M4 13h16" />
          <circle cx="7.5" cy="17" r="1.8" fill="currentColor" stroke="none" />
          <circle cx="16.5" cy="17" r="1.8" fill="currentColor" stroke="none" />
        </svg>
      );
    case "suv":
      return (
        <svg {...base}>
          <path d="M3 11.5 4.8 6.5A1.5 1.5 0 0 1 6.2 5.5h10.2a1.5 1.5 0 0 1 1.3.8L20 10.5l1.5 1v5.5H3z" />
          <path d="M4 11.5h16M10.5 5.8v5.7" />
          <circle cx="7.5" cy="17" r="2" fill="currentColor" stroke="none" />
          <circle cx="17" cy="17" r="2" fill="currentColor" stroke="none" />
        </svg>
      );
    case "pedestrian":
      return (
        <svg {...base}>
          <circle cx="12" cy="4.5" r="2" />
          <path d="M12 7.5v5.5l-3.5 7" />
          <path d="M12 13l3.5 7" />
          <path d="M8.5 10.5 12 9l3.5 2.5" />
        </svg>
      );
    case "bus":
      return (
        <svg {...base}>
          <rect x="4" y="4" width="16" height="13" rx="2" />
          <path d="M4 11.5h16M9 4v7.5M15 4v7.5" />
          <path d="M7.5 14.2h.01M16.5 14.2h.01" strokeWidth="2.4" />
          <path d="M6.5 17v2.5M17.5 17v2.5" />
        </svg>
      );
    case "auto-rickshaw":
      // Recognizable Indian 3-wheeler auto-rickshaw silhouette
      return (
        <svg {...base}>
          <path d="M4 16v-5a4 4 0 0 1 4-4h6.5a2 2 0 0 1 1.9 1.4L18 13l2 1v2H4z" />
          <path d="M4 12.5h13M10.5 7v5.5" />
          <circle cx="7" cy="17.2" r="1.8" fill="currentColor" stroke="none" />
          <circle cx="17.5" cy="17.2" r="1.8" fill="currentColor" stroke="none" />
        </svg>
      );
    case "truck":
      return (
        <svg {...base}>
          <path d="M2.5 6.5H14v10H2.5z" />
          <path d="M14 9.5h4l3 3.5v3.5h-7z" />
          <circle cx="6.8" cy="17" r="2" fill="currentColor" stroke="none" />
          <circle cx="17.5" cy="17" r="2" fill="currentColor" stroke="none" />
        </svg>
      );
    case "van":
      return (
        <svg {...base}>
          <path d="M3 7a1.5 1.5 0 0 1 1.5-1.5h11a1.5 1.5 0 0 1 1.3.8L20 11v6H3z" />
          <path d="M13 5.5V11h6.5" />
          <circle cx="7.5" cy="17" r="1.9" fill="currentColor" stroke="none" />
          <circle cx="16.5" cy="17" r="1.9" fill="currentColor" stroke="none" />
        </svg>
      );
    case "pickup":
      return (
        <svg {...base}>
          <path d="M2.5 12H10V7h4.2l2.3 4.2L21.5 12v4.5h-19z" />
          <circle cx="7" cy="17" r="1.9" fill="currentColor" stroke="none" />
          <circle cx="17.5" cy="17" r="1.9" fill="currentColor" stroke="none" />
        </svg>
      );
    case "ambulance":
      return (
        <svg {...base}>
          <path d="M2.5 7h11v9.5h-11zM13.5 10h4l3 3v3.5h-7z" />
          <path d="M8 9.7v4.1M5.95 11.75h4.1" />
          <circle cx="6.8" cy="17" r="1.9" fill="currentColor" stroke="none" />
          <circle cx="17.5" cy="17" r="1.9" fill="currentColor" stroke="none" />
        </svg>
      );
    case "tractor":
      return (
        <svg {...base}>
          <circle cx="7.5" cy="15.5" r="3.8" />
          <circle cx="18" cy="17" r="2.2" />
          <path d="M6 11.5V6.5h6v5h5.5l1 3.3" />
          <path d="M11.3 16h4.5" />
        </svg>
      );
    case "none":
      // Single-vehicle / no other object
      return (
        <svg {...base}>
          <circle cx="12" cy="12" r="8" />
          <path d="M6.5 17.5 17.5 6.5" />
        </svg>
      );
    case "unidentified":
      return (
        <svg {...base}>
          <circle cx="12" cy="12" r="8" strokeDasharray="3 2.5" />
          <path d="M9.8 9.5a2.3 2.3 0 1 1 3.4 2c-.7.4-1.2.9-1.2 1.8" />
          <path d="M12 16.5h.01" strokeWidth="2.4" />
        </svg>
      );
    case "gorge":
      // Road edge dropping into a steep cliff/gorge
      return (
        <svg {...base}>
          <path d="M2.5 8.5h6.5l3.5 9.5h9" />
          <path d="M5.5 12v4M3.5 14h4" opacity="0.55" />
          <path d="m14.5 11.5 2 3.5" opacity="0.7" />
        </svg>
      );
    case "divider":
      // Road median / guard barrier
      return (
        <svg {...base}>
          <rect x="3" y="8" width="18" height="5" rx="1" />
          <path d="M7.5 8l-2 5M12.5 8l-2 5M17.5 8l-2 5" />
          <path d="M6 13v5M18 13v5" />
        </svg>
      );
    case "tree":
      return (
        <svg {...base}>
          <path d="M12 20v-6" />
          <path d="M12 3.5a5 5 0 0 0-3.5 8.6 3.5 3.5 0 0 0 1 2.4h5a3.5 3.5 0 0 0 1-2.4A5 5 0 0 0 12 3.5z" />
        </svg>
      );
    case "pole":
      return (
        <svg {...base}>
          <path d="M12 20V4M8 20h8M12 6h5v2" />
        </svg>
      );
    case "wall":
      return (
        <svg {...base}>
          <rect x="3" y="6" width="18" height="12" rx="1" />
          <path d="M3 10h18M3 14h18M9 6v4M15 10v4M9 14v4" />
        </svg>
      );
    case "water":
      return (
        <svg {...base}>
          <path d="M3 9c2.5-2 4.5 2 7 0s4.5 2 7 0 2.5 1 4 0" />
          <path d="M3 15c2.5-2 4.5 2 7 0s4.5 2 7 0 2.5 1 4 0" />
        </svg>
      );
    default:
      return (
        <svg {...base}>
          <circle cx="12" cy="12" r="7" />
          <path d="M12 9v3M12 15h.01" strokeWidth="2.2" />
        </svg>
      );
  }
}

