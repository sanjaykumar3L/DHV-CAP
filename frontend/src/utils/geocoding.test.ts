import { describe, expect, it, vi } from "vitest";
import { createGeocoder } from "./geocoding";

const SAMPLE_PAYLOAD = {
  query: "NH44 Nagpur",
  provider: "nominatim",
  cached: false,
  attribution: "Data © OpenStreetMap contributors (Nominatim)",
  results: [
    {
      place_id: 42,
      name: "NH44",
      display_name: "NH44, Gumgaon, Nagpur Rural Taluka, Nagpur, Maharashtra, India",
      lat: "21.0451",
      lon: "79.0512",
      type: "trunk",
      category: "highway",
    },
  ],
};

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("geocoding client (backend proxy)", () => {
  it("requests /api/geocode and never calls public nominatim directly", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      makeJsonResponse(SAMPLE_PAYLOAD)
    );
    const geocoder = createGeocoder({ fetchImpl: fetchMock as unknown as typeof fetch });

    const res = await geocoder.geocodeIndiaPlace("NH 44 Nagpur");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = String(fetchMock.mock.calls[0]?.[0] ?? "");
    expect(calledUrl.startsWith("/api/geocode?")).toBe(true);
    expect(calledUrl).not.toContain("nominatim.openstreetmap.org");
    expect(calledUrl).toContain("q=NH44+Nagpur");
    expect(res.error).toBeNull();
    expect(res.fromCache).toBe(false);
    expect(res.attribution).toContain("OpenStreetMap");
    expect(res.results).toHaveLength(1);
    expect(res.results[0].label).toBe("NH44");
  });

  it("ignores queries shorter than 3 characters without making requests", async () => {
    const fetchMock = vi.fn(async () => makeJsonResponse(SAMPLE_PAYLOAD));
    const geocoder = createGeocoder({ fetchImpl: fetchMock as unknown as typeof fetch });

    const res = await geocoder.geocodeIndiaPlace("NH");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.results).toEqual([]);
    expect(res.error).toBeNull();
  });

  it("caches duplicate queries across spaced/unspaced highway names", async () => {
    const fetchMock = vi.fn(async () => makeJsonResponse(SAMPLE_PAYLOAD));
    const geocoder = createGeocoder({ fetchImpl: fetchMock as unknown as typeof fetch });

    const first = await geocoder.geocodeIndiaPlace("NH 44 Nagpur");
    const second = await geocoder.geocodeIndiaPlace("nh44 nagpur");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first.fromCache).toBe(false);
    expect(second.fromCache).toBe(true);
    expect(second.results).toEqual(first.results);
  });

  it("deduplicates concurrent identical requests and isolates caller aborts", async () => {
    let resolveFetch!: (res: Response) => void;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        })
    );
    const geocoder = createGeocoder({ fetchImpl: fetchMock as unknown as typeof fetch });

    const ctrlA = new AbortController();
    const callA = geocoder.geocodeIndiaPlace("India Gate", ctrlA.signal);
    const callB = geocoder.geocodeIndiaPlace("india gate");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    ctrlA.abort();
    await expect(callA).rejects.toThrow("Aborted");

    resolveFetch(
      makeJsonResponse({
        ...SAMPLE_PAYLOAD,
        query: "India Gate",
        results: [
          {
            place_id: 99,
            name: "India Gate",
            display_name: "India Gate, New Delhi, India",
            lat: "28.6129",
            lon: "77.2295",
            type: "monument",
          },
        ],
      })
    );
    const resB = await callB;
    expect(resB.error).toBeNull();
    expect(resB.results[0].label).toBe("India Gate");
  });

  it("handles HTTP errors and offline failures gracefully without caching errors", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        makeJsonResponse({ detail: "Geocoding service rate limit reached." }, 429)
      )
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(makeJsonResponse(SAMPLE_PAYLOAD, 200));

    const geocoder = createGeocoder({ fetchImpl: fetchMock as unknown as typeof fetch });

    const r1 = await geocoder.geocodeIndiaPlace("Port Blair");
    expect(r1.results).toEqual([]);
    expect(r1.error).toContain("rate limit");

    const r2 = await geocoder.geocodeIndiaPlace("Port Blair");
    expect(r2.results).toEqual([]);
    expect(r2.error).toContain("Offline or search unavailable");

    const r3 = await geocoder.geocodeIndiaPlace("Port Blair");
    expect(r3.error).toBeNull();
    expect(r3.results).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
