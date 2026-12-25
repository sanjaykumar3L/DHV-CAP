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
import { AboutDataPanel } from "./components/AboutDataPanel";
import { FilterBar } from "./components/FilterBar";
import { ThemeSelect } from "./components/ThemeSelect";
import { ConditionsPage } from "./pages/ConditionsPage";
import { DataMethodsPage } from "./pages/DataMethodsPage";
import { EvaluationLabPage } from "./pages/EvaluationLabPage";
import { ExplorePage } from "./pages/ExplorePage";
import { MapPage } from "./pages/MapPage";
import { OverviewPage } from "./pages/OverviewPage";
import { TimePage } from "./pages/TimePage";

interface NavItem {
  id: string;
  label: string;
  usesPrimaryFilters: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: "overview", label: "Overview", usesPrimaryFilters: true },
  { id: "time", label: "Time", usesPrimaryFilters: false },
  { id: "map", label: "Map", usesPrimaryFilters: true },
  { id: "conditions", label: "Conditions", usesPrimaryFilters: true },
  { id: "explore", label: "Explore", usesPrimaryFilters: true },
  { id: "evaluation-lab", label: "Evaluation Lab", usesPrimaryFilters: false },
  { id: "data-methods", label: "Data and Methods", usesPrimaryFilters: false },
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
  const [summaryBadge, setSummaryBadge] = useState<{
    source?: string;
    years?: string;
    recordCount?: number;
    flagged2021?: number;
    possibleDuplicates?: number;
    hospitalPoliceLocations?: number;
    stateMismatches?: number;
  }>({});

  useEffect(() => {
    let cancelled = false;
    fetchMeta()
      .then((data) => {
        if (!cancelled) setMeta(data);
      })
      .catch(() => {});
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
        className="flex w-full shrink-0 flex-col border-b p-3 md:w-52 md:border-e md:border-b-0"
        style={{
          backgroundColor: "var(--surface-card)",
          borderColor: "var(--border-color)",
        }}
      >
        <div className="mb-3">
          <h1 className="text-sm font-bold leading-snug">Road Safety Analytics</h1>
          <p className="mt-0.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
            India &middot; Historical data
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
                    className="w-full rounded px-2.5 py-1.5 text-start text-xs transition-colors hover:opacity-85 sm:text-sm"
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

        <div className="mt-3 space-y-2 border-t pt-3" style={{ borderColor: "var(--border-color)" }}>
          <ThemeSelect />
          <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            Service:{" "}
            <strong style={{ color: health ? "var(--status-ok)" : "var(--status-warn)" }}>
              {health ? "Ready" : "Offline"}
            </strong>
          </p>
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-3 py-3 sm:px-4 md:px-5 md:py-3">
        <header className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold tracking-tight sm:text-xl">
            {activeItem.label}
          </h2>
          <AboutDataPanel
            source={summaryBadge.source}
            years={summaryBadge.years}
            recordCount={summaryBadge.recordCount}
            flagged2021={summaryBadge.flagged2021}
            possibleDuplicates={summaryBadge.possibleDuplicates}
            hospitalPoliceLocations={summaryBadge.hospitalPoliceLocations}
            stateMismatches={summaryBadge.stateMismatches}
          />
        </header>

        {activeItem.usesPrimaryFilters && (
          <FilterBar
            filters={filters}
            meta={meta}
            onChange={handleFiltersChange}
            onReset={handleResetFilters}
          />
        )}

        {activeId === "overview" && (
          <OverviewPage
            filters={filters}
            onUpdateFilters={handleFiltersChange}
            onResetFilters={handleResetFilters}
            onSummaryMeta={setSummaryBadge}
          />
        )}
        {activeId === "time" && <TimePage />}
        {activeId === "map" && <MapPage filters={filters} />}
        {activeId === "conditions" && <ConditionsPage filters={filters} />}
        {activeId === "explore" && <ExplorePage filters={filters} />}
        {activeId === "data-methods" && <DataMethodsPage />}
        {activeId === "evaluation-lab" && <EvaluationLabPage />}
      </main>
    </div>
  );
}
