import { useEffect, useState } from "react";
import { fetchHealth, type HealthResponse } from "./api/client";
import { ThemeSelect } from "./components/ThemeSelect";
import { PlaceholderPage } from "./pages/PlaceholderPage";

interface NavItem {
  id: string;
  label: string;
  phase: string;
  description: string;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: "overview",
    label: "Overview",
    phase: "Planned in Phase 6",
    description:
      "Headline figures, fatality-band summaries, and dataset limitations sourced from cleaned historical records.",
  },
  {
    id: "time",
    label: "Time",
    phase: "Planned in Phase 7",
    description:
      "Long-term national trend (1970–2017), monthly seasonality and STL decomposition (2001–2014), and 3-hour time-of-day bands kept strictly separate by dataset.",
  },
  {
    id: "map",
    label: "Map",
    phase: "Planned in Phase 7",
    description:
      "Interactive MapLibre GL and deck.gl view with points, density, DBSCAN hotspots, official state-rate choropleth, and crash detail panel.",
  },
  {
    id: "conditions",
    label: "Conditions",
    phase: "Planned in Phase 7",
    description:
      "Road type (NH / SH / OR), vehicle category, crash type, and optional historical weather associations. Missing parameters (junction, lighting) will be reported as not available.",
  },
  {
    id: "explore",
    label: "Explore",
    phase: "Planned in Phase 7",
    description:
      "Pick variables and view only statistically and perceptually suitable chart types.",
  },
  {
    id: "evaluation-lab",
    label: "Evaluation Lab",
    phase: "Planned in Phase 8",
    description:
      "Timed participant tasks comparing paired visual designs in randomized order with local CSV export.",
  },
  {
    id: "data-methods",
    label: "Data and Methods",
    phase: "Phase 1 Audit Active",
    description:
      "Before/after cleaning quality report, dataset provenance, excluded files, and known limitations.",
  },
];

export function App() {
  const [activeId, setActiveId] = useState<string>("overview");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setHealthError(null);

    fetchHealth()
      .then((data) => {
        if (!cancelled) {
          setHealth(data);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setHealthError(err instanceof Error ? err.message : "Unable to reach backend API.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const activeItem = NAV_ITEMS.find((item) => item.id === activeId) ?? NAV_ITEMS[0];

  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <aside
        className="flex w-full shrink-0 flex-col border-b p-4 md:w-64 md:border-e md:border-b-0"
        style={{
          backgroundColor: "var(--surface-card)",
          borderColor: "var(--border-color)",
        }}
      >
        <div className="mb-4">
          <h1 className="text-base font-bold leading-snug">Road Safety Analytics</h1>
          <p className="mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
            India &middot; Historical data only
          </p>
        </div>

        <nav aria-label="Primary" className="flex-1">
          <ul className="flex flex-wrap gap-1 md:flex-col">
            {NAV_ITEMS.map((item) => {
              const isCurrent = item.id === activeId;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => setActiveId(item.id)}
                    aria-current={isCurrent ? "page" : undefined}
                    className="w-full rounded px-3 py-2 text-start text-sm transition-colors hover:opacity-85"
                    style={{
                      backgroundColor: isCurrent ? "var(--surface)" : "transparent",
                      color: "var(--text-primary)",
                    }}
                  >
                    {item.label}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="mt-6 border-t pt-4" style={{ borderColor: "var(--border-color)" }}>
          <ThemeSelect />
        </div>
      </aside>

      <main className="flex-1 p-6 md:p-8">
        <header className="mb-6">
          <p className="text-xs font-medium uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
            Phase 0 Setup Shell &amp; Phase 1 Audit
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight">
            India Road Safety Analytics System
          </h2>
          <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
            DHV Capstone &middot; Source datasets are kept strictly separate; missing parameters are reported as not available.
          </p>
        </header>

        <section
          aria-live="polite"
          className="mb-6 rounded-lg border p-5"
          style={{
            backgroundColor: "var(--surface-card)",
            borderColor: "var(--border-color)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Backend Health Check (GET /api/health)</h3>
            {loading && (
              <span className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
                Checking...
              </span>
            )}
            {!loading && health && (
              <span
                className="rounded px-2 py-0.5 text-xs font-semibold"
                style={{
                  border: "1px solid var(--status-ok)",
                  color: "var(--status-ok)",
                }}
              >
                Status: {health.status.toUpperCase()}
              </span>
            )}
            {!loading && healthError && (
              <span
                className="rounded px-2 py-0.5 text-xs font-semibold"
                style={{
                  border: "1px solid var(--status-warn)",
                  color: "var(--status-warn)",
                }}
              >
                Status: Unreachable
              </span>
            )}
          </div>

          {!loading && health && (
            <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs" style={{ color: "var(--text-muted)" }}>Current Phase</dt>
                <dd className="font-medium">{health.phase}</dd>
              </div>
              <div>
                <dt className="text-xs" style={{ color: "var(--text-muted)" }}>Files in {health.raw_data_dir}/</dt>
                <dd className="font-medium">
                  {health.raw_files_count === 0
                    ? "0 (not available yet)"
                    : `${health.raw_files_count} file(s)`}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs" style={{ color: "var(--text-muted)" }}>Message</dt>
                <dd>{health.message}</dd>
              </div>
            </dl>
          )}

          {!loading && healthError && (
            <p className="mt-2 text-sm" style={{ color: "var(--status-warn)" }}>
              {healthError}. Start the FastAPI server with{" "}
              <code>uvicorn backend.main:app --reload</code>.
            </p>
          )}
        </section>

        <PlaceholderPage
          title={activeItem.label}
          phase={activeItem.phase}
          description={activeItem.description}
        />
      </main>
    </div>
  );
}
