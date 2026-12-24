/** Shared API client for the FastAPI backend. */

export interface HealthResponse {
  status: string;
  phase: string;
  raw_data_dir: string;
  raw_files_found: string[];
  raw_files_count: number;
  message: string;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const response = await fetch("/api/health");
  if (!response.ok) {
    throw new Error(`Health check failed with HTTP ${response.status}`);
  }
  return (await response.json()) as HealthResponse;
}
