import { useEffect, useState } from "react";
import { fetchQuality, type QualityResponse } from "../api/client";
import { MorthDataMethodsTab } from "../components/Morth2025Sections";

type AuditTab = "duplicates" | "mismatches" | "proxy" | "morth2025";

export function DataMethodsPage() {
  const [data, setData] = useState<QualityResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<AuditTab>("duplicates");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchQuality()
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load quality report.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <section className="analytics-card p-8 text-center text-sm" style={{ color: "var(--text-muted)" }}>
        Loading cleaning quality report and provenance…
      </section>
    );
  }
  if (error || !data) {
    return (
      <section role="alert" className="analytics-card p-6 text-sm" style={{ borderColor: "var(--status-warn)" }}>
        {error ?? "Unable to load quality report."}
      </section>
    );
  }

  const nc = data.quality_report.datasets.news_crashes;
  const dup = nc.totals_with_vs_without_duplicates;
  const sp = data.spatial_summary;
  const proxy = data.proxy_locations_flagged;

  return (
    <div className="space-y-4">
      {/* Compact integrity KPI strip */}
      <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <div className="analytics-card px-3.5 py-2.5">
          <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>Raw files untouched</p>
          <p className="mt-0.5 text-lg font-bold" style={{ color: "var(--status-ok)" }}>
            {data.quality_report.raw_files_untouched ? "Verified" : "Check"}
          </p>
          <p className="text-[10.5px]" style={{ color: "var(--text-muted)" }}>SHA-256 checked</p>
        </div>
        <div className="analytics-card px-3.5 py-2.5">
          <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>Possible duplicates</p>
          <p className="mt-0.5 text-lg font-bold tabular-nums">
            {dup.difference_removed.crashes * 2} rows
          </p>
          <p className="text-[10.5px]" style={{ color: "var(--text-muted)" }}>Retained &amp; toggleable</p>
        </div>
        <div className="analytics-card px-3.5 py-2.5">
          <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>Border mismatches</p>
          <p className="mt-0.5 text-lg font-bold tabular-nums">{sp.mismatches.length}</p>
          <p className="text-[10.5px]" style={{ color: "var(--text-muted)" }}>2 J&amp;K→Ladakh; 6 &gt;25 km</p>
        </div>
        <div className="analytics-card px-3.5 py-2.5">
          <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>Hospital / police sites</p>
          <p className="mt-0.5 text-lg font-bold tabular-nums">{proxy.count}</p>
          <p className="text-[10.5px]" style={{ color: "var(--text-muted)" }}>Flagged, not deleted</p>
        </div>
      </section>

      {/* Provenance summary card */}
      <section className="analytics-card px-4 py-3 text-xs leading-relaxed">
        <h3 className="text-[13px] font-semibold">Provenance &amp; Processing Rules</h3>
        <div className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1.5 sm:grid-cols-2">
          <div>
            <strong style={{ color: "var(--text-primary)" }}>Boundaries:</strong>{" "}
            <span style={{ color: "var(--text-muted)" }}>
              {sp.boundary_source.name} ({sp.boundary_source.commit_sha.slice(0, 8)}, {sp.boundary_source.commit_date_utc.slice(0, 10)})
            </span>
          </div>
          <div>
            <strong style={{ color: "var(--text-primary)" }}>CRS:</strong>{" "}
            <span style={{ color: "var(--text-muted)" }}>
              {sp.crs.storage_crs} storage · {sp.crs.metric_crs} metric ({sp.crs.metric_crs_name})
            </span>
          </div>
          <div>
            <strong style={{ color: "var(--text-primary)" }}>Excluded / skipped:</strong>{" "}
            <span style={{ color: "var(--text-muted)" }}>
              {data.quality_report.excluded_file}; {data.quality_report.skipped_optional_demo}
            </span>
          </div>
          <div>
            <strong style={{ color: "var(--text-primary)" }}>State fixes (2001–14):</strong>{" "}
            <span style={{ color: "var(--text-muted)" }}>
              D&amp;N Haveli &amp; Delhi Ut standardized (2 rows, 2014)
            </span>
          </div>
        </div>
      </section>

      {/* Tabbed Audit Tables */}
      <section className="analytics-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3" style={{ borderColor: "var(--border-color)" }}>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Audit report tables">
            {(
              [
                ["duplicates", "Duplicates Before / After"],
                ["mismatches", `Border Mismatches (${sp.mismatches.length})`],
                ["proxy", `Hospital / Police (${proxy.count})`],
                ["morth2025", "MoRTH 2025 (Official)"],
              ] as Array<[AuditTab, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className="rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors"
                style={{
                  borderColor: tab === id ? "var(--accent)" : "var(--border-color)",
                  backgroundColor: tab === id ? "var(--accent-soft)" : "transparent",
                  color: tab === id ? "var(--accent)" : "var(--text-primary)",
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {tab === "duplicates" && (
          <div className="mt-3 overflow-x-auto">
            <p className="mb-2 text-xs" style={{ color: "var(--text-muted)" }}>
              11 groups sharing date, state, location, and killed count — flagged and retained. Toggle in <em>Data options</em>.
            </p>
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: "var(--border-color)" }}>
                  <th className="py-2 text-start font-semibold">Metric</th>
                  <th className="py-2 text-end font-semibold">With duplicates</th>
                  <th className="py-2 text-end font-semibold">Without extra duplicates</th>
                  <th className="py-2 text-end font-semibold">Difference</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b" style={{ borderColor: "var(--border-color)" }}>
                  <td className="py-2">Crashes</td>
                  <td className="py-2 text-end tabular-nums">{dup.with_duplicates.crashes.toLocaleString()}</td>
                  <td className="py-2 text-end tabular-nums">{dup.without_duplicates.crashes.toLocaleString()}</td>
                  <td className="py-2 text-end font-medium tabular-nums">-{dup.difference_removed.crashes}</td>
                </tr>
                <tr className="border-b" style={{ borderColor: "var(--border-color)" }}>
                  <td className="py-2">Total killed</td>
                  <td className="py-2 text-end tabular-nums">{dup.with_duplicates.total_killed.toLocaleString()}</td>
                  <td className="py-2 text-end tabular-nums">{dup.without_duplicates.total_killed.toLocaleString()}</td>
                  <td className="py-2 text-end font-medium tabular-nums">-{dup.difference_removed.total_killed}</td>
                </tr>
                <tr>
                  <td className="py-2">Total injured</td>
                  <td className="py-2 text-end tabular-nums">{dup.with_duplicates.total_injured.toLocaleString()}</td>
                  <td className="py-2 text-end tabular-nums">{dup.without_duplicates.total_injured.toLocaleString()}</td>
                  <td className="py-2 text-end font-medium tabular-nums">-{dup.difference_removed.total_injured}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {tab === "mismatches" && (
          <div className="mt-3">
            <p className="mb-2 text-xs" style={{ color: "var(--text-muted)" }}>
              Original reported state unchanged. 2 Jammu &amp; Kashmir → Ladakh rows are kept as an explained post-2019 boundary change; 6 other mismatches &gt; 25 km are left out of city-level clusters.
            </p>
            <div className="max-h-80 overflow-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: "var(--border-color)" }}>
                    <th className="py-1.5 text-start">S. No.</th>
                    <th className="py-1.5 text-start">Stated → Boundary</th>
                    <th className="py-1.5 text-start">Location</th>
                    <th className="py-1.5 text-end">km</th>
                  </tr>
                </thead>
                <tbody>
                  {sp.mismatches.map((m) => (
                    <tr key={m.s_no} className="border-b" style={{ borderColor: "var(--border-color)" }}>
                      <td className="py-1.5 tabular-nums">{m.s_no}</td>
                      <td className="py-1.5">{m.stated_state} → {m.spatial_state}</td>
                      <td className="py-1.5">{m.location}</td>
                      <td className="py-1.5 text-end tabular-nums">{m.distance_to_stated_state_km?.toFixed(2) ?? "n/a"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "proxy" && (
          <div className="mt-3">
            <p className="mb-2 text-xs" style={{ color: "var(--text-muted)" }}>
              Mentions: hospital ({proxy.keyword_counts.hospital ?? 0}), medical college ({proxy.keyword_counts["medical college"] ?? 0}), AIIMS ({proxy.keyword_counts.aiims ?? 0}), police station ({proxy.keyword_counts["police station"] ?? 0}). Coordinates may reflect reporting sites rather than exact crash sites.
            </p>
            <div className="max-h-80 overflow-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: "var(--border-color)" }}>
                    <th className="py-1.5 text-start">S. No.</th>
                    <th className="py-1.5 text-start">State</th>
                    <th className="py-1.5 text-start">Location</th>
                    <th className="py-1.5 text-start">Keyword</th>
                  </tr>
                </thead>
                <tbody>
                  {proxy.rows.map((r) => (
                    <tr key={r.s_no} className="border-b" style={{ borderColor: "var(--border-color)" }}>
                      <td className="py-1.5 tabular-nums">{r.s_no}</td>
                      <td className="py-1.5">{r.state}</td>
                      <td className="py-1.5">{r.location}</td>
                      <td className="py-1.5">{r.keyword}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "morth2025" && <MorthDataMethodsTab />}
      </section>
    </div>
  );
}
