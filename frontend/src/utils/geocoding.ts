/** Lightweight client-side geocoding using OpenStreetMap Nominatim (India-scoped).
 *
 * Follows Nominatim's public usage policy strictly:
 * - Minimum 3 characters before firing a request.
 * - In-memory cache per normalized query (avoids repeat requests).
 * - Client-side throttling (>= 1050 ms between live network calls).
 * - AbortController support to cancel obsolete queries.
 * - Never fabricates results on error or offline state.
 */

import {
  normalizeIndiaHighwayQuery,
  parseNominatimResults,
  type SearchPlace,
} from "./mapBasemap";

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const MIN_INTERVAL_MS = 1050;

const queryCache = new Map<string, SearchPlace[]>();
let lastRequestAt = 0;

export interface GeocodeResponse {
  results: SearchPlace[];
  error: string | null;
  fromCache: boolean;
}

export async function geocodeIndiaPlace(
  query: string,
  signal?: AbortSignal
): Promise<GeocodeResponse> {
  const trimmed = normalizeIndiaHighwayQuery(query.trim());
  if (trimmed.length < 3) {
    return { results: [], error: null, fromCache: true };
  }
  const key = trimmed.toLowerCase();
  const cached = queryCache.get(key);
  if (cached) {
    return { results: cached, error: null, fromCache: true };
  }

  // Respect polite 1 req/s spacing for the public Nominatim endpoint.
  const now = Date.now();
  const waitMs = Math.max(0, MIN_INTERVAL_MS - (now - lastRequestAt));
  if (waitMs > 0) {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, waitMs);
      if (signal) {
        if (signal.aborted) {
          clearTimeout(timer);
          reject(new DOMException("Aborted", "AbortError"));
          return;
        }
        signal.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            reject(new DOMException("Aborted", "AbortError"));
          },
          { once: true }
        );
      }
    });
  }
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  lastRequestAt = Date.now();
  const params = new URLSearchParams({
    format: "jsonv2",
    countrycodes: "in",
    addressdetails: "1",
    limit: "6",
    q: trimmed,
  });

  try {
    const res = await fetch(`${NOMINATIM_URL}?${params.toString()}`, {
      signal,
      headers: {
        Accept: "application/json",
      },
    });
    if (!res.ok) {
      return {
        results: [],
        error: `Search service unavailable (HTTP ${res.status}). Showing local matches.`,
        fromCache: false,
      };
    }
    const json = (await res.json()) as unknown;
    const parsed = parseNominatimResults(json);
    queryCache.set(key, parsed);
    return { results: parsed, error: null, fromCache: false };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    return {
      results: [],
      error: "Offline or search unavailable. Showing local matches.",
      fromCache: false,
    };
  }
}
