import { useEffect, useState } from "react";
import { fetchQuality, type QualityResponse } from "../api/client";

export function DataMethodsPage() {
  const [data, setData] = useState<QualityResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
      <section className="rounded-lg border p-8 text-center text-sm" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)", color: "var(--text-muted)" }}>
        Loading cleaning quality report and provenance...
      </section>
    );
  }
  if (error || !data) {
    return (
      <section role="alert" className="rounded-lg border p-6 text-sm" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--status-warn)" }}>
        {error ?? "Unable to load quality report."}
      </section>
    );
  }

  const nc = data.quality_report.datasets.news_crashes;
  const dup = nc.totals_with_vs_without_duplicates;
  const sp = data.spatial_summary;
  const proxy = data.proxy_locations_flagged;

  return (
    <div className="space-y-5">
      <section className="rounded-lg border p-4 text-xs leading-relaxed" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)" }}>
        <h3 className="text-sm font-semibold">Integrity &amp; Dataset Rules</h3>
        <ul className="mt-2 list-disc space-y-1 ps-5">
          <li><code>data/raw/</code> untouched (SHA-256 verified): <strong>{String(data.quality_report.raw_files_untouched)}</strong></li>
          <li>Optional demo skipped: <strong>{data.quality_report.skipped_optional_demo}</strong></li>
          <li>Excluded file: <strong>{data.quality_report.excluded_file}</strong></li>
          <li>Boundary source: {sp.boundary_source.name} — commit <code>{sp.boundary_source.commit_sha.slice(0, 8)}</code> ({sp.boundary_source.commit_date_utc.slice(0, 10)})</li>
          <li>CRS: Storage <code>{sp.crs.storage_crs}</code> · Metric distances/areas <code>{sp.crs.metric_crs}</code> ({sp.crs.metric_crs_name})</li>
          <li>State standardization in <code>only_road_accidents_data_month2.csv</code>: <code>D&amp;N Haveli → D &amp; N Haveli</code> (1 row, 2014), <code>Delhi Ut → Delhi (Ut)</code> (1 row, 2014).</li>
        </ul>
      </section>

      <section className="rounded-lg border p-4" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)" }}>
        <h3 className="text-sm font-semibold">Impact of Possible Duplicates (News Crashes, Before / After)</h3>
        <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
          All 22 rows (11 groups sharing date, state, location, killed) are flagged and retained; users can toggle them in the shared filter bar.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b" style={{ borderColor: "var(--border-color)" }}>
                <th className="py-1.5 text-start font-semibold">Metric</th>
                <th className="py-1.5 text-end font-semibold">With duplicates</th>
                <th className="py-1.5 text-end font-semibold">Without extra duplicates</th>
                <th className="py-1.5 text-end font-semibold">Difference</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b" style={{ borderColor: "var(--border-color)" }}>
                <td className="py-1.5">Crashes</td>
                <td className="py-1.5 text-end tabular-nums">{dup.with_duplicates.crashes.toLocaleString()}</td>
                <td className="py-1.5 text-end tabular-nums">{dup.without_duplicates.crashes.toLocaleString()}</td>
                <td className="py-1.5 text-end tabular-nums">-{dup.difference_removed.crashes}</td>
              </tr>
              <tr className="border-b" style={{ borderColor: "var(--border-color)" }}>
                <td className="py-1.5">Total killed</td>
                <td className="py-1.5 text-end tabular-nums">{dup.with_duplicates.total_killed.toLocaleString()}</td>
                <td className="py-1.5 text-end tabular-nums">{dup.without_duplicates.total_killed.toLocaleString()}</td>
                <td className="py-1.5 text-end tabular-nums">-{dup.difference_removed.total_killed}</td>
              </tr>
              <tr>
                <td className="py-1.5">Total injured</td>
                <td className="py-1.5 text-end tabular-nums">{dup.with_duplicates.total_injured.toLocaleString()}</td>
                <td className="py-1.5 text-end tabular-nums">{dup.without_duplicates.total_injured.toLocaleString()}</td>
                <td className="py-1.5 text-end tabular-nums">-{dup.difference_removed.total_injured}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-lg border p-4" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)" }}>
          <h3 className="text-sm font-semibold">Spatial State Mismatches ({sp.mismatches.length} rows — Original State Unchanged)</h3>
          <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
            2 Jammu and Kashmir → Ladakh rows are kept as an explained post-2019 boundary change; the 6 other mismatches &gt; 25 km are excluded from DBSCAN city-level clusters.
          </p>
          <div className="mt-2 max-h-64 overflow-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: "var(--border-color)" }}>
                  <th className="py-1 text-start">S. No.</th>
                  <th className="py-1 text-start">Stated → Spatial</th>
                  <th className="py-1 text-start">Location</th>
                  <th className="py-1 text-end">km</th>
                </tr>
              </thead>
              <tbody>
                {sp.mismatches.map((m) => (
                  <tr key={m.s_no} className="border-b" style={{ borderColor: "var(--border-color)" }}>
                    <td className="py-1 tabular-nums">{m.s_no}</td>
                    <td className="py-1">{m.stated_state} → {m.spatial_state}</td>
                    <td className="py-1">{m.location}</td>
                    <td className="py-1 text-end tabular-nums">{m.distance_to_stated_state_km?.toFixed(2) ?? "n/a"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-lg border p-4" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)" }}>
          <h3 className="text-sm font-semibold">Hospital &amp; Police Station Locations ({proxy.count} rows — Kept, Not Deleted)</h3>
          <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
            Rows mentioning hospital ({proxy.keyword_counts.hospital ?? 0}), medical college ({proxy.keyword_counts["medical college"] ?? 0}), AIIMS ({proxy.keyword_counts.aiims ?? 0}), or police station ({proxy.keyword_counts["police station"] ?? 0}). These coordinates may point to where a report was filed rather than the exact crash site.
          </p>
          <div className="mt-2 max-h-64 overflow-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: "var(--border-color)" }}>
                  <th className="py-1 text-start">S. No.</th>
                  <th className="py-1 text-start">State</th>
                  <th className="py-1 text-start">Location</th>
                  <th className="py-1 text-start">Keyword</th>
                </tr>
              </thead>
              <tbody>
                {proxy.rows.map((r) => (
                  <tr key={r.s_no} className="border-b" style={{ borderColor: "var(--border-color)" }}>
                    <td className="py-1 tabular-nums">{r.s_no}</td>
                    <td className="py-1">{r.state}</td>
                    <td className="py-1">{r.location}</td>
                    <td className="py-1">{r.keyword}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
