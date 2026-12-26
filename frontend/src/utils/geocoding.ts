/** India-scoped geocoding client using the shared backend proxy (/api/geocode).
 *
 * Designed for compliance with the OSMF Nominatim Usage Policy:
 * - Never calls public Nominatim directly from the browser.
 * - Intended ONLY for explicit user-submitted searches (Enter or Search button),
 *   never keystroke autocomplete.
 * - Rate limiting (<= 1 req/s) and identifying User-Agent are enforced by the
 *   shared FastAPI proxy (/api/geocode).
 * - Maintains an in-memory cache and in-flight request deduplication per
 *   normalized query to avoid redundant calls.
 * - Never fabricates results on error or offline state.
 */

import {
  normalizeIndiaHighwayQuery,
  parseNominatimResults,
  type SearchPlace,
} from "./mapBasemap";

const DEFAULT_GEOCODE_ENDPOINT = "/api/geocode";

export interface GeocodeResponse {
  results: SearchPlace[];
  error: string | null;
  fromCache: boolean;
  attribution?: string;
}

interface ProxyPayload {
  results?: unknown;
  cached?: boolean;
  attribution?: string;
  detail?: string;
}

function withAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new DOMException("Aborted", "AbortError"));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DOMException("Aborted", "AbortError"));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      }
    );
  });
}

export function createGeocoder(options?: {
  fetchImpl?: typeof fetch;
  endpoint?: string;
}) {
  const fetchImpl = options?.fetchImpl ?? ((input, init) => fetch(input, init));
  const endpoint = options?.endpoint ?? DEFAULT_GEOCODE_ENDPOINT;
  const queryCache = new Map<string, { results: SearchPlace[]; attribution?: string }>();
  const inFlight = new Map<string, Promise<GeocodeResponse>>();

  async function geocodeIndiaPlace(
    query: string,
    signal?: AbortSignal
  ): Promise<GeocodeResponse> {
    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    const trimmed = normalizeIndiaHighwayQuery(query.trim());
    if (trimmed.length < 3) {
      return { results: [], error: null, fromCache: true };
    }
    const key = trimmed.toLowerCase();
    const cached = queryCache.get(key);
    if (cached) {
      return {
        results: cached.results,
        error: null,
        fromCache: true,
        attribution: cached.attribution,
      };
    }

    let pending = inFlight.get(key);
    if (!pending) {
      const params = new URLSearchParams({ q: trimmed });
      pending = (async (): Promise<GeocodeResponse> => {
        try {
          const res = await fetchImpl(`${endpoint}?${params.toString()}`, {
            headers: { Accept: "application/json" },
          });
          const body = (await res.json().catch(() => null)) as ProxyPayload | null;
          if (!res.ok) {
            const detail =
              body && typeof body.detail === "string" && body.detail.trim()
                ? body.detail.trim()
                : `Search service unavailable (HTTP ${res.status}). Showing local matches.`;
            return {
              results: [],
              error: detail,
              fromCache: false,
            };
          }
          const rawResults =
            body && typeof body === "object" && "results" in body ? body.results : body;
          const parsed = parseNominatimResults(rawResults);
          const attribution =
            body && typeof body.attribution === "string" ? body.attribution : undefined;
          queryCache.set(key, { results: parsed, attribution });
          return {
            results: parsed,
            error: null,
            fromCache: Boolean(body?.cached),
            attribution,
          };
        } catch {
          return {
            results: [],
            error: "Offline or search unavailable. Showing local matches.",
            fromCache: false,
          };
        } finally {
          inFlight.delete(key);
        }
      })();
      inFlight.set(key, pending);
    }

    return withAbort(pending, signal);
  }

  function clearCache(): void {
    queryCache.clear();
    inFlight.clear();
  }

  return { geocodeIndiaPlace, clearCache };
}

const defaultGeocoder = createGeocoder();

export const geocodeIndiaPlace = defaultGeocoder.geocodeIndiaPlace;
export const clearGeocodeCache = defaultGeocoder.clearCache;
