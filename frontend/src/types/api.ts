export interface DatabaseStatus {
  dialect: string;
  connected: boolean;
  error: string | null;
}

export interface HealthResponse {
  status: "ok" | "degraded";
  service: string;
  version: string;
  environment: string;
  database: DatabaseStatus;
  timestamp: string;
}

export interface ApiErrorPayload {
  detail?: string;
}
