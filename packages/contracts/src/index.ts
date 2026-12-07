export type ApiError = {
  code: string;
  message: string;
  requestId?: string;
  details?: unknown;
};

export type ApiResponse<T> =
  | { data: T; error: null }
  | { data: null; error: ApiError };

export type HealthStatus = {
  status: "ok";
  service: string;
  timestamp: string;
};