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
import { BrandMark, NavIcon } from "./components/Icons";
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
  { id: "map", label: "Map", usesPrimaryFilters: true },
  { id: "time", label: "Time", usesPrimaryFilters: false },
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

  const handlePageChange = (nextPage: string, nextFilters?: PrimaryFilters) => {
    const resolvedFilters = nextFilters ?? filters;
    setActiveId(nextPage);
    if (nextFilters) setFilters(nextFilters);
    writeUrlState(nextPage, resolvedFilters);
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
        className="flex w-full shrink-0 flex-col border-b px-3 py-2.5 md:sticky md:top-0 md:h-dvh md:w-56 md:border-e md:border-b-0 md:px-3.5 md:py-4"
        style={{
          backgroundColor: "var(--surface-card)",
          borderColor: "var(--border-color)",
        }}
      >
        <div className="mb-2 flex items-center justify-between gap-2 md:mb-5">
          <div className="flex items-center gap-2.5">
            <span style={{ color: "var(--accent)" }}>
              <BrandMark className="h-7 w-7" />
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold leading-tight tracking-tight">
                Road Safety
              </h1>
              <p className="text-[10.5px] font-medium" style={{ color: "var(--text-muted)" }}>
                India Analytics
              </p>
            </div>
          </div>

          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10.5px] font-medium md:hidden"
            style={{
              backgroundColor: health ? "var(--status-ok-soft)" : "var(--status-warn-soft)",
              color: health ? "var(--status-ok)" : "var(--status-warn)",
            }}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: "currentColor" }}
              aria-hidden="true"
            />
            {health ? "Live" : "Offline"}
          </span>
        </div>

        <nav aria-label="Primary" className="no-scrollbar -mx-1 overflow-x-auto md:mx-0 md:flex-1 md:overflow-visible">
          <ul className="flex gap-1 px-1 md:flex-col md:gap-0.5 md:px-0">
            {NAV_ITEMS.map((item) => {
              const isCurrent = item.id === activeId;
              return (
                <li key={item.id} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => handlePageChange(item.id)}
                    aria-current={isCurrent ? "page" : undefined}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-xs font-medium whitespace-nowrap transition-colors hover:bg-[var(--surface-subtle)] md:py-2 md:text-[13px]"
                    style={{
                      color: isCurrent ? "var(--accent)" : "var(--text-primary)",
                    }}
                  >
                    <NavIcon id={item.id} className="h-4 w-4 shrink-0 opacity-85" />
                    <span>{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div
          className="mt-2 hidden space-y-2.5 border-t pt-3 md:block"
          style={{ borderColor: "var(--border-color)" }}
        >
          <ThemeSelect />
          <div className="flex items-center justify-between text-[11px]">
            <span style={{ color: "var(--text-muted)" }}>API status</span>
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-semibold"
              style={{
                backgroundColor: health ? "var(--status-ok-soft)" : "var(--status-warn-soft)",
                color: health ? "var(--status-ok)" : "var(--status-warn)",
              }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: "currentColor" }}
                aria-hidden="true"
              />
              {health ? "Ready" : "Offline"}
            </span>
          </div>
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-3 py-3 sm:px-5 md:px-6 md:py-4">
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h2 className="text-lg font-bold tracking-tight sm:text-xl">
              {activeItem.label}
            </h2>
          </div>
          <AboutDataPanel
            source={summaryBadge.source ?? meta?.source}
            years={summaryBadge.years ?? meta?.years}
            recordCount={summaryBadge.recordCount ?? meta?.record_count}
            flagged2021={summaryBadge.flagged2021 ?? meta?.flags.crashes_2021_flagged}
            possibleDuplicates={summaryBadge.possibleDuplicates ?? meta?.flags.possible_duplicate_rows}
            hospitalPoliceLocations={
              summaryBadge.hospitalPoliceLocations ?? meta?.flags.proxy_location_rows_flagged
            }
            stateMismatches={
              summaryBadge.stateMismatches ?? meta?.flags.spatial_state_mismatches_flagged
            }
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
            onNavigate={handlePageChange}
          />
        )}
        {activeId === "time" && <TimePage />}
        {activeId === "map" && (
          <MapPage
            filters={filters}
            onFilterState={(stateName) =>
              handleFiltersChange({ ...filters, state: stateName })
            }
            onNavigate={handlePageChange}
          />
        )}
        {activeId === "conditions" && <ConditionsPage filters={filters} />}
        {activeId === "explore" && <ExplorePage filters={filters} />}
        {activeId === "data-methods" && <DataMethodsPage />}
        {activeId === "evaluation-lab" && <EvaluationLabPage />}
      </main>
    </div>
  );
}
