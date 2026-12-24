import { useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_FILTERS,
  fetchBoundaries,
  fetchCrashes,
  fetchEvaluationPairs,
  postEvaluation,
  type CrashFeature,
  type EvaluationPairsResponse,
} from "../api/client";
import { PlotlyChart } from "../charts/PlotlyChart";
import { EvalStimulusMap } from "../components/EvalStimulusMap";
import { useResolvedTheme } from "../components/ThemeSelect";
import {
  buildCounterbalancedSession,
  generateAnonymousId,
  sessionResultsToCsv,
  type EvaluationTrial,
  type RecordedTrialResult,
} from "../utils/evaluation";

const SESSION_COUNTER_KEY = "dhv_eval_session_counter";
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function readNextSessionCounter(): number {
  try {
    const raw = localStorage.getItem(SESSION_COUNTER_KEY);
    const n = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

function advanceSessionCounter(nextVal: number) {
  try {
    localStorage.setItem(SESSION_COUNTER_KEY, String(nextVal));
  } catch {
    // Counter stays in-memory if storage is blocked.
  }
}

export function EvaluationLabPage() {
  const theme = useResolvedTheme();
  const [stage, setStage] = useState<"intro" | "running" | "complete">("intro");

  const [sessionIndex, setSessionIndex] = useState<number>(readNextSessionCounter);
  const [participantId, setParticipantId] = useState<string>(() => generateAnonymousId("P"));
  const [sessionId, setSessionId] = useState<string>(() => generateAnonymousId("S"));
  const [trials, setTrials] = useState<EvaluationTrial[]>([]);
  const [currentIdx, setCurrentIdx] = useState<number>(0);

  const [selectedOption, setSelectedOption] = useState<string>("");
  const [confidence, setConfidence] = useState<number>(3);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitNotice, setSubmitNotice] = useState<string | null>(null);
  const [results, setResults] = useState<RecordedTrialResult[]>([]);

  // Load real primary data and evaluation pairs from the API (no hardcoded answers).
  const [pairsPayload, setPairsPayload] = useState<EvaluationPairsResponse | null>(null);
  const [boundaries, setBoundaries] = useState<GeoJSON.FeatureCollection | null>(null);
  const [allFeatures, setAllFeatures] = useState<CrashFeature[]>([]);
  const [loadingData, setLoadingData] = useState<boolean>(true);
  const [dataError, setDataError] = useState<string | null>(null);

  const trialStartRef = useRef<number>(0);

  useEffect(() => {
    let cancelled = false;
    setLoadingData(true);
    Promise.all([fetchEvaluationPairs(), fetchBoundaries(), fetchCrashes(DEFAULT_FILTERS, 3000)])
      .then(([pairsRes, bnd, allRes]) => {
        if (!cancelled) {
          setPairsPayload(pairsRes);
          setBoundaries(bnd.geojson);
          setAllFeatures(allRes.features);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setDataError(err instanceof Error ? err.message : "Failed to load evaluation data.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingData(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (stage === "running") {
      trialStartRef.current = performance.now();
    }
  }, [stage, currentIdx]);

  const currentTrial = stage === "running" ? trials[currentIdx] : null;

  // Subset used for the currently active stimulus.
  const activeSubset = useMemo(() => {
    if (!currentTrial) return [];
    if (currentTrial.pairId === "pie_vs_bar") {
      const wantMetro = Boolean(currentTrial.isMillionPlusCity);
      return allFeatures.filter((f) => f.properties.is_million_plus_city === wantMetro);
    }
    if (currentTrial.pairId === "point_vs_density" && currentTrial.year) {
      const prefix = `${currentTrial.year}-`;
      return allFeatures.filter((f) => f.properties.crash_date.startsWith(prefix));
    }
    return allFeatures;
  }, [currentTrial, allFeatures]);

  const pieBarData = useMemo(() => {
    if (
      !currentTrial ||
      !pairsPayload ||
      (currentTrial.designKind !== "pie" && currentTrial.designKind !== "bar")
    ) {
      return null;
    }
    const counts = new Map<string, number>();
    for (const f of activeSubset) {
      const ct = f.properties.crash_type;
      counts.set(ct, (counts.get(ct) ?? 0) + 1);
    }
    const labels = pairsPayload.pairs.pie_vs_bar.crash_types ?? [];
    const values = labels.map((l) => counts.get(l) ?? 0);
    return { labels, values };
  }, [currentTrial, pairsPayload, activeSubset]);

  const heatmapData = useMemo(() => {
    if (
      !currentTrial ||
      !pairsPayload ||
      (currentTrial.designKind !== "rainbow" && currentTrial.designKind !== "viridis")
    ) {
      return null;
    }
    const rows = pairsPayload.pairs.rainbow_vs_viridis.heatmap_rows ?? [];
    const z = rows.map((ct) =>
      WEEKDAYS.map(
        (day) =>
          allFeatures.filter(
            (f) => f.properties.crash_type === ct && f.properties.crash_weekday === day
          ).length
      )
    );
    return { x: WEEKDAYS.map((d) => d.slice(0, 3)), y: rows, z };
  }, [currentTrial, pairsPayload, allFeatures]);

  const mapCollection = useMemo<GeoJSON.FeatureCollection | null>(() => {
    if (!currentTrial || (currentTrial.designKind !== "point" && currentTrial.designKind !== "density")) {
      return null;
    }
    return {
      type: "FeatureCollection",
      features: activeSubset as unknown as GeoJSON.Feature[],
    };
  }, [currentTrial, activeSubset]);

  const startSession = () => {
    if (!pairsPayload) return;
    setTrials(buildCounterbalancedSession(pairsPayload, sessionIndex));
    setCurrentIdx(0);
    setResults([]);
    setSelectedOption("");
    setConfidence(3);
    setSubmitNotice(null);
    setStage("running");
  };

  const resetForNextParticipant = () => {
    const nextIndex = sessionIndex + 1;
    advanceSessionCounter(nextIndex);
    setSessionIndex(nextIndex);
    setParticipantId(generateAnonymousId("P"));
    setSessionId(generateAnonymousId("S"));
    setTrials([]);
    setCurrentIdx(0);
    setResults([]);
    setSelectedOption("");
    setConfidence(3);
    setSubmitNotice(null);
    setStage("intro");
  };

  const handleSubmitTrial = async () => {
    if (!currentTrial || !selectedOption || submitting) return;
    const elapsedMs = Math.max(0, Math.round(performance.now() - trialStartRef.current));
    const isCorrect = selectedOption === currentTrial.correctAnswer;

    setSubmitting(true);
    setSubmitNotice(null);
    let savedToServer = false;

    try {
      await postEvaluation({
        participant_id: participantId,
        session_id: sessionId,
        task_id: currentTrial.taskId,
        design_variant: currentTrial.designVariant,
        presentation_order: currentTrial.presentationOrder,
        response_value: selectedOption,
        is_correct: isCorrect,
        elapsed_ms: elapsedMs,
        confidence_rating: confidence,
        notes: `pair=${currentTrial.pairId};design=${currentTrial.designKind};version=${currentTrial.versionKey};gap_pct=${currentTrial.gapPct};session_index=${sessionIndex}`,
      });
      savedToServer = true;
    } catch {
      savedToServer = false;
    }

    const nextResults: RecordedTrialResult[] = [
      ...results,
      {
        trial: currentTrial,
        responseValue: selectedOption,
        isCorrect,
        elapsedMs,
        confidenceRating: confidence,
        savedToServer,
      },
    ];
    setResults(nextResults);
    setSelectedOption("");
    setConfidence(3);
    setSubmitting(false);

    if (currentIdx + 1 < trials.length) {
      setCurrentIdx(currentIdx + 1);
      setSubmitNotice(
        savedToServer
          ? "Response recorded. Ready for next task."
          : "Response kept locally in this session (API save unavailable)."
      );
    } else {
      advanceSessionCounter(sessionIndex + 1);
      setStage("complete");
    }
  };

  const handleDownloadSessionCsv = () => {
    const csvText = sessionResultsToCsv(participantId, sessionId, sessionIndex, results);
    const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `evaluation_${participantId}_${sessionId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const palette =
    theme === "dark"
      ? ["#56b4e9", "#e69f00", "#22c5a6", "#cc79a7", "#f0e442", "#0072b2"]
      : ["#0072b2", "#d55e00", "#009e73", "#cc79a7", "#e69f00", "#56b4e9"];

  if (loadingData) {
    return (
      <section className="rounded-lg border p-8 text-center text-sm" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)", color: "var(--text-muted)" }}>
        Loading real historical datasets for Evaluation Lab tasks...
      </section>
    );
  }

  if (dataError) {
    return (
      <section role="alert" className="rounded-lg border p-6 text-sm" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--status-warn)" }}>
        {dataError}
      </section>
    );
  }

  if (stage === "intro") {
    const firstOrderLabel =
      sessionIndex % 2 === 0
        ? "Baseline first (Pie / Rainbow / Point)"
        : "Alternative first (Bar / Viridis / Density)";
    return (
      <section className="rounded-lg border p-6" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)" }}>
        <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--accent)" }}>
          CO4 &middot; Perception-Aware Visual Evaluation
        </p>
        <h3 className="mt-1 text-lg font-bold">Timed Paired-Design Study (6 Short Tasks)</h3>
        <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--text-muted)" }}>
          You will complete <strong>6 short tasks</strong> comparing three pairs of visual designs using real{" "}
          <strong>News Crashes.xlsx</strong> historical records. Each pair uses two different questions of matched difficulty;
          specific categories, states, and gap percentages are shown only in the final debrief after all tasks are complete.
        </p>

        <ul className="mt-4 list-disc space-y-1 ps-5 text-sm">
          <li><strong>Pie vs Bar:</strong> Compare two chart encodings for reported fatal crash frequencies.</li>
          <li><strong>Rainbow vs Viridis:</strong> Identify peak values using two colour scales on a weekday heatmap.</li>
          <li><strong>Point vs Density Map:</strong> Compare regional crash concentration using two map styles.</li>
        </ul>

        <div className="mt-5 grid grid-cols-1 gap-3 rounded border p-4 text-xs sm:grid-cols-3" style={{ borderColor: "var(--border-color)", backgroundColor: "var(--surface)" }}>
          <div>
            <span style={{ color: "var(--text-muted)" }}>Anonymous Participant ID</span>
            <div className="mt-0.5 font-mono text-sm font-semibold">{participantId}</div>
          </div>
          <div>
            <span style={{ color: "var(--text-muted)" }}>Anonymous Session ID</span>
            <div className="mt-0.5 font-mono text-sm font-semibold">{sessionId}</div>
          </div>
          <div>
            <span style={{ color: "var(--text-muted)" }}>Counterbalanced Order (#{sessionIndex + 1})</span>
            <div className="mt-0.5 font-medium">{firstOrderLabel}</div>
          </div>
        </div>

        <p className="mt-3 text-xs" style={{ color: "var(--text-muted)" }}>
          Privacy &amp; integrity: No names or personal details are collected. Correctness is <strong>hidden until the session ends</strong>. Hover tooltips are disabled during tasks so you evaluate the visual encoding directly.
        </p>

        <div className="mt-5 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={startSession}
            className="rounded px-4 py-2 text-sm font-semibold text-white"
            style={{ backgroundColor: "var(--accent)" }}
          >
            Start evaluation session
          </button>
          <a
            href="/api/evaluation/export"
            className="rounded border px-4 py-2 text-sm font-medium"
            style={{ borderColor: "var(--border-color)", color: "var(--text-primary)" }}
          >
            Download saved evaluations.csv
          </a>
        </div>
      </section>
    );
  }

  if (stage === "running" && currentTrial) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-2.5 text-xs" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)" }}>
          <span>
            Task <strong>{currentIdx + 1} of {trials.length}</strong> &middot; Participant <code>{participantId}</code>
          </span>
          <span style={{ color: "var(--text-muted)" }}>
            Timer running &middot; Feedback shown after task {trials.length}
          </span>
        </div>

        {submitNotice && (
          <div className="rounded border px-4 py-2 text-xs" style={{ borderColor: "var(--border-color)", backgroundColor: "var(--surface-card)", color: "var(--text-muted)" }}>
            {submitNotice}
          </div>
        )}

        <section className="rounded-lg border p-5" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)" }}>
          <h3 className="text-base font-semibold">{currentTrial.prompt}</h3>
          <p className="mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
            Source: News Crashes.xlsx (Times of India, fatal only, 2021-12-30 to 2023-12-30, n = {activeSubset.length.toLocaleString()}). Exact hover values are hidden for this test.
          </p>

          <div className="mt-4">
            {currentTrial.designKind === "pie" && pieBarData && (
              <PlotlyChart
                ariaLabel="Pie chart of top 6 crash types"
                height={330}
                data={[
                  {
                    type: "pie",
                    labels: pieBarData.labels,
                    values: pieBarData.values,
                    textinfo: "label",
                    hoverinfo: "none",
                    sort: false,
                    marker: { colors: palette },
                  } as Plotly.Data,
                ]}
                layout={{ showlegend: true, legend: { orientation: "h", y: -0.05 }, margin: { l: 16, r: 16, t: 16, b: 36 } }}
              />
            )}

            {currentTrial.designKind === "bar" && pieBarData && (
              <PlotlyChart
                ariaLabel="Bar chart of top 6 crash types"
                height={330}
                data={[
                  {
                    type: "bar",
                    x: pieBarData.labels,
                    y: pieBarData.values,
                    hoverinfo: "none",
                    marker: { color: palette[0] },
                  } as Plotly.Data,
                ]}
                layout={{ xaxis: { type: "category", tickangle: -15 }, yaxis: { title: { text: "Reported fatal crashes" } } }}
              />
            )}

            {(currentTrial.designKind === "rainbow" || currentTrial.designKind === "viridis") && heatmapData && (
              <PlotlyChart
                ariaLabel={`${currentTrial.designKind} heatmap of crash types by weekday`}
                height={320}
                data={[
                  {
                    type: "heatmap",
                    x: heatmapData.x,
                    y: heatmapData.y,
                    z: heatmapData.z,
                    colorscale: currentTrial.designKind === "rainbow" ? "Rainbow" : "Viridis",
                    hoverinfo: "none",
                    colorbar: { title: { text: "Crashes" } },
                  } as Plotly.Data,
                ]}
                layout={{ margin: { l: 155, r: 40, t: 16, b: 44 } }}
              />
            )}

            {(currentTrial.designKind === "point" || currentTrial.designKind === "density") && boundaries && mapCollection && (
              <EvalStimulusMap
                mode={currentTrial.designKind}
                boundaries={boundaries}
                crashes={mapCollection}
              />
            )}
          </div>

          <div className="mt-5 border-t pt-4" style={{ borderColor: "var(--border-color)" }}>
            <fieldset>
              <legend className="text-sm font-semibold">Select your answer</legend>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {currentTrial.options.map((opt) => (
                  <label
                    key={opt}
                    className="flex cursor-pointer items-center gap-2 rounded border px-3 py-2 text-sm"
                    style={{
                      borderColor: selectedOption === opt ? "var(--accent)" : "var(--border-color)",
                      backgroundColor: selectedOption === opt ? "var(--surface)" : "transparent",
                    }}
                  >
                    <input
                      type="radio"
                      name={`trial-${currentTrial.taskId}`}
                      value={opt}
                      checked={selectedOption === opt}
                      onChange={() => setSelectedOption(opt)}
                    />
                    <span>{opt}</span>
                  </label>
                ))}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
                <label className="flex items-center gap-2 text-xs">
                  <span style={{ color: "var(--text-muted)" }}>Confidence (1 = low, 5 = high):</span>
                  <select
                    value={confidence}
                    onChange={(e) => setConfidence(Number(e.target.value))}
                    className="rounded border px-2 py-1 text-sm"
                    style={{ backgroundColor: "var(--surface)", borderColor: "var(--border-color)", color: "var(--text-primary)" }}
                  >
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                </label>

                <button
                  type="button"
                  disabled={!selectedOption || submitting}
                  onClick={handleSubmitTrial}
                  className="rounded px-4 py-2 text-sm font-semibold text-white disabled:opacity-45"
                  style={{ backgroundColor: "var(--accent)" }}
                >
                  {submitting
                    ? "Saving..."
                    : currentIdx + 1 < trials.length
                    ? "Submit & next task"
                    : "Submit & finish session"}
                </button>
              </div>
            </fieldset>
          </div>
        </section>
      </div>
    );
  }

  const totalCorrect = results.filter((r) => r.isCorrect).length;
  const savedCount = results.filter((r) => r.savedToServer).length;

  return (
    <section className="rounded-lg border p-6" style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-color)" }}>
      <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--status-ok)" }}>
        Session Complete &middot; Debrief
      </p>
      <h3 className="mt-1 text-xl font-bold">
        Score: {totalCorrect} / {results.length}
      </h3>
      <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
        Participant <code>{participantId}</code> &middot; Session <code>{sessionId}</code> &middot; Saved to backend CSV: {savedCount}/{results.length} responses.
      </p>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b" style={{ borderColor: "var(--border-color)" }}>
              <th className="py-2 pe-2 text-start">#</th>
              <th className="py-2 pe-2 text-start">Pair</th>
              <th className="py-2 pe-2 text-start">Design</th>
              <th className="py-2 pe-2 text-start">Version</th>
              <th className="py-2 pe-2 text-start">Gap</th>
              <th className="py-2 pe-2 text-start">Your answer</th>
              <th className="py-2 pe-2 text-start">Correct</th>
              <th className="py-2 pe-2 text-start">Result</th>
              <th className="py-2 pe-2 text-end">Time (s)</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r) => (
              <tr key={r.trial.taskId} className="border-b" style={{ borderColor: "var(--border-color)" }}>
                <td className="py-2 pe-2 tabular-nums">{r.trial.presentationOrder}</td>
                <td className="py-2 pe-2">{r.trial.pairTitle}</td>
                <td className="py-2 pe-2 font-medium uppercase">{r.trial.designKind} ({r.trial.designVariant})</td>
                <td className="py-2 pe-2">{r.trial.versionLabel}</td>
                <td className="py-2 pe-2 tabular-nums">{r.trial.gapPct.toFixed(1)}%</td>
                <td className="py-2 pe-2">{r.responseValue}</td>
                <td className="py-2 pe-2">{r.trial.correctAnswer}</td>
                <td className="py-2 pe-2 font-semibold" style={{ color: r.isCorrect ? "var(--status-ok)" : "var(--status-warn)" }}>
                  {r.isCorrect ? "Correct" : "Incorrect"}
                </td>
                <td className="py-2 pe-2 text-end tabular-nums">{(r.elapsedMs / 1000).toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-3">
        {["pie_vs_bar", "rainbow_vs_viridis", "point_vs_density"].map((pid) => {
          const sample = results.find((r) => r.trial.pairId === pid)?.trial;
          if (!sample) return null;
          return (
            <div key={pid} className="rounded border p-3 text-xs" style={{ borderColor: "var(--border-color)", backgroundColor: "var(--surface)" }}>
              <div className="font-semibold">{sample.pairTitle}</div>
              <p className="mt-1 leading-relaxed" style={{ color: "var(--text-muted)" }}>{sample.takeaway}</p>
            </div>
          );
        })}
      </div>

      <div className="mt-5 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={handleDownloadSessionCsv}
          className="rounded px-4 py-2 text-sm font-semibold text-white"
          style={{ backgroundColor: "var(--accent)" }}
        >
          Export this session CSV
        </button>
        <a
          href="/api/evaluation/export"
          className="rounded border px-4 py-2 text-sm font-medium"
          style={{ borderColor: "var(--border-color)", color: "var(--text-primary)" }}
        >
          Download all saved evaluations.csv
        </a>
        <button
          type="button"
          onClick={resetForNextParticipant}
          className="rounded border px-4 py-2 text-sm font-medium"
          style={{ borderColor: "var(--border-color)", color: "var(--text-primary)" }}
        >
          Start new participant (alternate order)
        </button>
      </div>
    </section>
  );
}
