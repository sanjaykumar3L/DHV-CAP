import { useEffect, useState } from "react";
import {
  DEFAULT_FILTERS,
  fetchHealth,
  fetchMeta,
  filtersToApiQuery,
  searchParamsToFilters,
  type HealthResponse,
  type MetaResponse,
  type PrimaryFilters,
} from "./api/client";
import { FilterBar } from "./components/FilterBar";
import { ThemeSelect } from "./components/ThemeSelect";
import { OverviewPage } from "./pages/OverviewPage";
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
    phase: "Phase 6 Active",
    description: "Headline figures and distributions from reported fatal crashes.",
  },
  {
    id: "time",
    label: "Time",
    phase: "Planned in Phase 7",
    description:
      "Long-term national totals (1970, 1980, 1990, 1994–2017 with honest gaps), monthly seasonality and STL decomposition (2001–2014), and 3-hour time-of-day bands kept strictly separate by dataset.",
  },
  {
    id: "map",
    label: "Map",
    phase: "Planned in Phase 7",
    description:
      "Interactive MapLibre GL and deck.gl view with points, city-level clusters of reported fatal crashes (with/without proxy locations), official 2016–2019 state-rate choropleth, and crash detail panel.",
  },
  {
    id: "conditions",
    label: "Conditions",
    phase: "Planned in Phase 7",
    description:
      "Road type (NH / SH / OR), vehicle category, crash type, and CO3 statistical association tests (p < 0.001 formatting, reporting-bias notes). Missing parameters remain reported as not available.",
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
    phase: "Planned in Phase 7",
    description:
      "Before/after cleaning quality report, dataset provenance, boundary source details, excluded files, proxy-location review list, and known limitations.",
  },
];

function readInitialPage(): string {
  const page = new URLSearchParams(window.location.search).get("page");
  return NAV_ITEMS.some((n) => n.id === page) ? (page as string) : "overview";
}

function writeUrlState(page: string, filters: PrimaryFilters) {
  const params = new URLSearchParams(filtersToApiQuery(filters));
  if (page !== "overview") {
    params.set("page", page);
  }
  const qs = params.toString();
  const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
  window.history.replaceState(null, "", nextUrl);
}

export function App() {
  const [activeId, setActiveId] = useState<string>(readInitialPage);
  const [filters, setFilters] = useState<PrimaryFilters>(() =>
    searchParamsToFilters(new URLSearchParams(window.location.search))
  );
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchMeta()
      .then((data) => {
        if (!cancelled) setMeta(data);
      })
      .catch(() => {
        // Overview displays explicit API error state.
      });
    fetchHealth()
      .then((data) => {
        if (!cancelled) setHealth(data);
      })
      .catch(() => {
        if (!cancelled) setHealth(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setActiveId(readInitialPage());
      setFilters(searchParamsToFilters(new URLSearchParams(window.location.search)));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const handlePageChange = (nextPage: string) => {
    setActiveId(nextPage);
    writeUrlState(nextPage, filters);
  };

  const handleFiltersChange = (nextFilters: PrimaryFilters) => {
    setFilters(nextFilters);
    writeUrlState(activeId, nextFilters);
  };

  const handleResetFilters = () => {
    setFilters(DEFAULT_FILTERS);
    writeUrlState(activeId, DEFAULT_FILTERS);
  };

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
                    onClick={() => handlePageChange(item.id)}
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

        <div className="mt-4 space-y-3 border-t pt-4" style={{ borderColor: "var(--border-color)" }}>
          <ThemeSelect />
          <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            API:{" "}
            <strong style={{ color: health ? "var(--status-ok)" : "var(--status-warn)" }}>
              {health ? "Connected" : "Offline"}
            </strong>
          </p>
        </div>
      </aside>

      <main className="min-w-0 flex-1 p-4 sm:p-6 md:p-8">
        <header className="mb-5">
          <p className="text-xs font-medium uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
            DHV Capstone &middot; Phase 6 Overview
          </p>
          <h2 className="mt-1 text-xl font-bold tracking-tight sm:text-2xl">
            {activeItem.label}
          </h2>
        </header>

        <FilterBar
          filters={filters}
          meta={meta}
          onChange={handleFiltersChange}
          onReset={handleResetFilters}
        />

        {activeId === "overview" ? (
          <OverviewPage
            filters={filters}
            onUpdateFilters={handleFiltersChange}
            onResetFilters={handleResetFilters}
          />
        ) : (
          <PlaceholderPage
            title={activeItem.label}
            phase={activeItem.phase}
            description={activeItem.description}
          />
        )}
      </main>
    </div>
  );
}
