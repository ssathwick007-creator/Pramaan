import type {
  AdminAuditLogListResponse,
  AdminBusinessDetailResponse,
  AdminBusinessItem,
  AdminBusinessListResponse,
  AdminLoginPayload,
  AdminOverviewRange,
  AdminOverviewResponse,
  AdminPasswordChangePayload,
  AdminSessionResponse,
  AdminSystemHealthResponse,
  AdminUserDetailResponse,
  AdminUserItem,
  AdminUserListResponse,
  ApiErrorPayload,
  AuthSessionResponse,
  BulkRunReviewPayload,
  BusinessPublic,
  BusinessUpdatePayload,
  DocumentCategory,
  DocumentComparisonResponse,
  DocumentDeleteResponse,
  DocumentDetailResponse,
  DocumentListParams,
  DocumentListResponse,
  EvidenceRelationshipMapResponse,
  ExtractionRunDetailResponse,
  ExtractionRunListResponse,
  FieldReviewUpdatePayload,
  FollowUpStatus,
  HealthResponse,
  LineItemReviewUpdatePayload,
  LoginPayload,
  LogoutResponse,
  PaymentFollowUpCreatePayload,
  PaymentFollowUpListResponse,
  PaymentFollowUpPublic,
  PaymentFollowUpUpdatePayload,
  ReadinessOverviewResponse,
  RegisterPayload,
  RiskRadarResponse,
  TransactionCreatePayload,
  TransactionDashboardAnalyticsResponse,
  TransactionDetailResponse,
  TransactionListParams,
  TransactionListResponse,
  TransactionReadinessResponse,
  TransactionReportResponse,
  TransactionTimelineResponse,
  TransactionUpdatePayload,
  VerificationOverviewResponse,
  VerificationRunDetailResponse,
  VerificationRunListResponse,
  AgentChatResponse,
  AgentConversationsResponse,
  AgentSuggestionsResponse,
  AgentSummaryResponse,
} from "@/types/api";

const RAW_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").trim().replace(/\/+$/, "");
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

let cachedCsrfToken: string | null = null;
let cachedAdminCsrfToken: string | null = null;
let unauthorizedHandler: ((scope: "business" | "admin") => void) | null = null;

export function setCsrfToken(token: string | null): void {
  cachedCsrfToken = token;
}

export function setAdminCsrfToken(token: string | null): void {
  cachedAdminCsrfToken = token;
}

export function registerUnauthorizedHandler(
  handler: ((scope: "business" | "admin") => void) | null,
): void {
  unauthorizedHandler = handler;
}

function readCookie(name: string): string | null {
  const cookies = document.cookie ? document.cookie.split("; ") : [];
  for (const cookie of cookies) {
    const eqIndex = cookie.indexOf("=");
    if (eqIndex === -1) continue;
    const key = cookie.slice(0, eqIndex);
    if (key === name) {
      return decodeURIComponent(cookie.slice(eqIndex + 1));
    }
  }
  return null;
}

function getCsrfToken(isAdminPath = false): string | null {
  if (isAdminPath) {
    return cachedAdminCsrfToken ?? readCookie("pramaan_admin_csrf");
  }
  return cachedCsrfToken ?? readCookie("pramaan_csrf");
}

function notifyUnauthorized(normalizedPath: string, httpStatus: number): void {
  if (httpStatus !== 401 || !unauthorizedHandler) return;
  if (
    normalizedPath.startsWith("/api/v1/auth/") ||
    normalizedPath.startsWith("/api/v1/admin/auth/")
  ) {
    return;
  }
  unauthorizedHandler(normalizedPath.startsWith("/api/v1/admin/") ? "admin" : "business");
}

function formatErrorDetail(detail: ApiErrorPayload["detail"], fallback: string): string {
  if (typeof detail === "string" && detail.trim()) {
    return detail;
  }
  if (Array.isArray(detail) && detail.length > 0) {
    return detail.map((item) => item.msg).join(" ");
  }
  return fallback;
}

export class ApiRequestError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
  }
}

export function getApiBaseUrl(): string {
  return RAW_BASE_URL || "(Vite proxy /api)";
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const { timeoutMs = 10000, headers, method = "GET", ...fetchOptions } = options;
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = RAW_BASE_URL ? `${RAW_BASE_URL}${normalizedPath}` : normalizedPath;
  const upperMethod = method.toUpperCase();

  const requestHeaders = new Headers(headers);
  requestHeaders.set("Accept", "application/json");

  if (fetchOptions.body && !requestHeaders.has("Content-Type")) {
    requestHeaders.set("Content-Type", "application/json");
  }

  if (MUTATING_METHODS.has(upperMethod)) {
    const csrf = getCsrfToken(normalizedPath.startsWith("/api/v1/admin/"));
    if (csrf) {
      requestHeaders.set("X-CSRF-Token", csrf);
    }
  }

  try {
    const response = await fetch(url, {
      ...fetchOptions,
      method: upperMethod,
      credentials: "include",
      signal: controller.signal,
      headers: requestHeaders,
    });

    if (!response.ok) {
      let message = `Request failed with status ${response.status}`;
      try {
        const body = (await response.json()) as ApiErrorPayload;
        message = formatErrorDetail(body.detail, message);
      } catch {
        // Ignore non-JSON error bodies
      }
      notifyUnauthorized(normalizedPath, response.status);
      throw new ApiRequestError(message, response.status);
    }

    return (await response.json()) as T;
  } catch (err: unknown) {
    if (err instanceof ApiRequestError) {
      throw err;
    }
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new ApiRequestError("Request timed out while contacting the backend API.", 408);
    }
    throw new ApiRequestError(
      err instanceof Error ? err.message : "Unable to reach the backend API.",
      0,
    );
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export function fetchHealthStatus(): Promise<HealthResponse> {
  return apiRequest<HealthResponse>("/api/v1/health");
}

export async function registerAccount(payload: RegisterPayload): Promise<AuthSessionResponse> {
  const data = await apiRequest<AuthSessionResponse>("/api/v1/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  setCsrfToken(data.csrf_token);
  return data;
}

export async function loginAccount(payload: LoginPayload): Promise<AuthSessionResponse> {
  const data = await apiRequest<AuthSessionResponse>("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  setCsrfToken(data.csrf_token);
  return data;
}

export async function fetchCurrentSession(): Promise<AuthSessionResponse> {
  const data = await apiRequest<AuthSessionResponse>("/api/v1/auth/me");
  setCsrfToken(data.csrf_token);
  return data;
}

export async function logoutAccount(): Promise<LogoutResponse> {
  const data = await apiRequest<LogoutResponse>("/api/v1/auth/logout", {
    method: "POST",
  });
  setCsrfToken(null);
  return data;
}

export function updateBusinessProfile(payload: BusinessUpdatePayload): Promise<BusinessPublic> {
  return apiRequest<BusinessPublic>("/api/v1/business/me", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function listTransactions(
  params: TransactionListParams = {},
): Promise<TransactionListResponse> {
  const searchParams = new URLSearchParams();
  if (params.page) searchParams.set("page", String(params.page));
  if (params.page_size) searchParams.set("page_size", String(params.page_size));
  if (params.search?.trim()) searchParams.set("search", params.search.trim());
  if (params.status) searchParams.set("status", params.status);
  if (params.date_from) searchParams.set("date_from", params.date_from);
  if (params.date_to) searchParams.set("date_to", params.date_to);
  if (params.sort_by) searchParams.set("sort_by", params.sort_by);
  if (params.sort_order) searchParams.set("sort_order", params.sort_order);

  const query = searchParams.toString();
  return apiRequest<TransactionListResponse>(`/api/v1/transactions${query ? `?${query}` : ""}`);
}

export function getTransactionDashboardAnalytics(
  range: AdminOverviewRange = "30d",
): Promise<TransactionDashboardAnalyticsResponse> {
  return apiRequest<TransactionDashboardAnalyticsResponse>(
    `/api/v1/transactions/analytics?range=${encodeURIComponent(range)}`,
  );
}

export function createTransaction(
  payload: TransactionCreatePayload,
): Promise<TransactionDetailResponse> {
  return apiRequest<TransactionDetailResponse>("/api/v1/transactions", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getTransaction(transactionId: string): Promise<TransactionDetailResponse> {
  return apiRequest<TransactionDetailResponse>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}`,
  );
}

export function updateTransaction(
  transactionId: string,
  payload: TransactionUpdatePayload,
): Promise<TransactionDetailResponse> {
  return apiRequest<TransactionDetailResponse>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export function archiveTransaction(transactionId: string): Promise<TransactionDetailResponse> {
  return apiRequest<TransactionDetailResponse>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}`,
    {
      method: "DELETE",
    },
  );
}

function buildDocumentQuery(params: DocumentListParams): string {
  const searchParams = new URLSearchParams();
  if (params.transaction_id) searchParams.set("transaction_id", params.transaction_id);
  if (params.category) searchParams.set("category", params.category);
  if (params.search?.trim()) searchParams.set("search", params.search.trim());
  if (params.verification_status) searchParams.set("verification_status", params.verification_status);
  if (params.quality_grade) searchParams.set("quality_grade", params.quality_grade);
  if (params.page) searchParams.set("page", String(params.page));
  if (params.page_size) searchParams.set("page_size", String(params.page_size));
  const query = searchParams.toString();
  return query ? `?${query}` : "";
}

function xhrMultipartUpload<T>(
  path: string,
  formData: FormData,
  onProgress?: (percent: number) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${RAW_BASE_URL}${path}`, true);
    xhr.withCredentials = true;
    xhr.timeout = 90000;

    const csrfToken = getCsrfToken(path.startsWith("/api/v1/admin/"));
    if (csrfToken) {
      xhr.setRequestHeader("X-CSRF-Token", csrfToken);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0 && onProgress) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      let parsed: unknown = null;
      if (xhr.responseText) {
        try {
          parsed = JSON.parse(xhr.responseText) as unknown;
        } catch {
          parsed = null;
        }
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve(parsed as T);
        return;
      }

      const payload = (parsed ?? {}) as ApiErrorPayload;
      const message = formatErrorDetail(
        payload.detail,
        `Request failed with status ${xhr.status}.`,
      );
      notifyUnauthorized(path, xhr.status);
      reject(new ApiRequestError(message, xhr.status));
    };

    xhr.onerror = () => {
      reject(new ApiRequestError("Network error occurred while uploading the document.", 0));
    };

    xhr.ontimeout = () => {
      reject(new ApiRequestError("Document upload timed out. Please retry.", 408));
    };

    xhr.onabort = () => {
      reject(new ApiRequestError("Document upload was cancelled.", 0));
    };

    xhr.send(formData);
  });
}

export function listBusinessDocuments(
  params: DocumentListParams = {},
): Promise<DocumentListResponse> {
  return apiRequest<DocumentListResponse>(`/api/v1/documents${buildDocumentQuery(params)}`);
}

export function listTransactionDocuments(
  transactionId: string,
  params: Omit<DocumentListParams, "transaction_id"> = {},
): Promise<DocumentListResponse> {
  return apiRequest<DocumentListResponse>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}/documents${buildDocumentQuery(params)}`,
  );
}

export function getDocumentDetail(documentId: string): Promise<DocumentDetailResponse> {
  return apiRequest<DocumentDetailResponse>(
    `/api/v1/documents/${encodeURIComponent(documentId)}`,
  );
}

export function getDocumentContentUrl(
  documentId: string,
  options: { download?: boolean; version?: number } = {},
): string {
  const searchParams = new URLSearchParams();
  if (options.download) searchParams.set("download", "true");
  if (options.version !== undefined) searchParams.set("version", String(options.version));
  const query = searchParams.toString();
  return `${RAW_BASE_URL}/api/v1/documents/${encodeURIComponent(documentId)}/content${
    query ? `?${query}` : ""
  }`;
}

export function uploadTransactionDocument(
  transactionId: string,
  input: {
    file: File;
    category: DocumentCategory;
    title?: string;
    notes?: string;
  },
  onProgress?: (percent: number) => void,
): Promise<DocumentDetailResponse> {
  const formData = new FormData();
  formData.append("file", input.file);
  formData.append("category", input.category);
  if (input.title?.trim()) formData.append("title", input.title.trim());
  if (input.notes?.trim()) formData.append("notes", input.notes.trim());

  return xhrMultipartUpload<DocumentDetailResponse>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}/documents`,
    formData,
    onProgress,
  );
}

export function replaceDocumentFile(
  documentId: string,
  input: {
    file: File;
    title?: string;
    notes?: string;
    replace_reason?: string;
  },
  onProgress?: (percent: number) => void,
): Promise<DocumentDetailResponse> {
  const formData = new FormData();
  formData.append("file", input.file);
  if (input.title?.trim()) formData.append("title", input.title.trim());
  if (input.notes !== undefined) formData.append("notes", input.notes.trim());
  if (input.replace_reason?.trim()) {
    formData.append("replace_reason", input.replace_reason.trim());
  }

  return xhrMultipartUpload<DocumentDetailResponse>(
    `/api/v1/documents/${encodeURIComponent(documentId)}/replace`,
    formData,
    onProgress,
  );
}

export function deleteDocument(documentId: string): Promise<DocumentDeleteResponse> {
  return apiRequest<DocumentDeleteResponse>(
    `/api/v1/documents/${encodeURIComponent(documentId)}`,
    {
      method: "DELETE",
    },
  );
}

export function extractDocument(
  documentId: string,
  forceReprocess = false,
): Promise<ExtractionRunDetailResponse> {
  return apiRequest<ExtractionRunDetailResponse>(
    `/api/v1/documents/${encodeURIComponent(documentId)}/extract`,
    {
      method: "POST",
      body: JSON.stringify({ force_reprocess: forceReprocess }),
      timeoutMs: 90000,
    },
  );
}

export function getDocumentExtraction(documentId: string): Promise<ExtractionRunDetailResponse> {
  return apiRequest<ExtractionRunDetailResponse>(
    `/api/v1/documents/${encodeURIComponent(documentId)}/extraction`,
  );
}

export function listDocumentExtractions(documentId: string): Promise<ExtractionRunListResponse> {
  return apiRequest<ExtractionRunListResponse>(
    `/api/v1/documents/${encodeURIComponent(documentId)}/extractions`,
  );
}

export function getExtractionRun(runId: string): Promise<ExtractionRunDetailResponse> {
  return apiRequest<ExtractionRunDetailResponse>(
    `/api/v1/extractions/${encodeURIComponent(runId)}`,
  );
}

export function updateExtractedField(
  runId: string,
  fieldId: string,
  payload: FieldReviewUpdatePayload,
): Promise<ExtractionRunDetailResponse> {
  return apiRequest<ExtractionRunDetailResponse>(
    `/api/v1/extractions/${encodeURIComponent(runId)}/fields/${encodeURIComponent(fieldId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export function updateExtractedLineItem(
  runId: string,
  itemId: string,
  payload: LineItemReviewUpdatePayload,
): Promise<ExtractionRunDetailResponse> {
  return apiRequest<ExtractionRunDetailResponse>(
    `/api/v1/extractions/${encodeURIComponent(runId)}/line-items/${encodeURIComponent(itemId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export function applyBulkExtractionReview(
  runId: string,
  payload: BulkRunReviewPayload,
): Promise<ExtractionRunDetailResponse> {
  return apiRequest<ExtractionRunDetailResponse>(
    `/api/v1/extractions/${encodeURIComponent(runId)}/review`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function runTransactionVerification(
  transactionId: string,
): Promise<VerificationRunDetailResponse> {
  return apiRequest<VerificationRunDetailResponse>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}/verify`,
    {
      method: "POST",
      timeoutMs: 30000,
    },
  );
}

export function getTransactionVerification(
  transactionId: string,
): Promise<VerificationRunDetailResponse> {
  return apiRequest<VerificationRunDetailResponse>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}/verification`,
  );
}

export function listTransactionVerifications(
  transactionId: string,
): Promise<VerificationRunListResponse> {
  return apiRequest<VerificationRunListResponse>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}/verifications`,
  );
}

export function getVerificationOverview(): Promise<VerificationOverviewResponse> {
  return apiRequest<VerificationOverviewResponse>("/api/v1/verification/overview");
}

export function getAgentSummary(transactionId: string): Promise<AgentSummaryResponse> {
  return apiRequest<AgentSummaryResponse>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}/agent/summary`,
  );
}

export function getAgentSuggestions(transactionId: string): Promise<AgentSuggestionsResponse> {
  return apiRequest<AgentSuggestionsResponse>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}/agent/suggestions`,
  );
}

export function listAgentConversations(
  transactionId: string,
): Promise<AgentConversationsResponse> {
  return apiRequest<AgentConversationsResponse>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}/agent/conversations`,
  );
}

export function postAgentChat(
  transactionId: string,
  payload: {
    question: string;
    conversation_id?: string | null;
    new_conversation?: boolean;
    force_refresh?: boolean;
  },
): Promise<AgentChatResponse> {
  return apiRequest<AgentChatResponse>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}/agent/chat`,
    {
      method: "POST",
      body: JSON.stringify(payload),
      timeoutMs: 60000,
    },
  );
}

export function clearAgentConversation(
  transactionId: string,
  conversationId: string,
): Promise<LogoutResponse> {
  return apiRequest<LogoutResponse>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}/agent/conversations/${encodeURIComponent(conversationId)}`,
    {
      method: "DELETE",
    },
  );
}

export function getReadinessOverview(): Promise<ReadinessOverviewResponse> {
  return apiRequest<ReadinessOverviewResponse>("/api/v1/readiness/overview");
}

export function getTransactionReadiness(
  transactionId: string,
): Promise<TransactionReadinessResponse> {
  return apiRequest<TransactionReadinessResponse>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}/readiness`,
  );
}

export function recordReadinessAssessment(
  transactionId: string,
): Promise<TransactionReadinessResponse> {
  return apiRequest<TransactionReadinessResponse>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}/readiness/assess`,
    {
      method: "POST",
      timeoutMs: 30000,
    },
  );
}

export function getTransactionReport(
  transactionId: string,
): Promise<TransactionReportResponse> {
  return apiRequest<TransactionReportResponse>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}/report`,
  );
}

export async function downloadTransactionReportFile(
  transactionId: string,
  format: "pdf" | "json",
  fallbackFilename: string,
): Promise<void> {
  const response = await fetch(
    `${RAW_BASE_URL}/api/v1/transactions/${encodeURIComponent(transactionId)}/report/export?format=${format}`,
    {
      method: "GET",
      credentials: "include",
    },
  );

  if (!response.ok) {
    let message = `Failed to export ${format.toUpperCase()} report (${response.status}).`;
    try {
      const errBody = (await response.json()) as ApiErrorPayload;
      if (typeof errBody.detail === "string") message = errBody.detail;
    } catch {
      // ignore non-JSON error body
    }
    notifyUnauthorized(`/api/v1/transactions/${encodeURIComponent(transactionId)}/report/export`, response.status);
    throw new ApiRequestError(message, response.status);
  }

  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition") ?? "";
  const nameMatch = disposition.match(/filename="?([^"]+)"?/i);
  const filename = nameMatch?.[1] ?? fallbackFilename;

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function adminLoginAccount(
  payload: AdminLoginPayload,
): Promise<AdminSessionResponse> {
  const data = await apiRequest<AdminSessionResponse>("/api/v1/admin/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  setAdminCsrfToken(data.csrf_token);
  return data;
}

export async function fetchAdminSession(): Promise<AdminSessionResponse> {
  const data = await apiRequest<AdminSessionResponse>("/api/v1/admin/auth/me");
  setAdminCsrfToken(data.csrf_token);
  return data;
}

export async function adminLogoutAccount(): Promise<LogoutResponse> {
  const data = await apiRequest<LogoutResponse>("/api/v1/admin/auth/logout", {
    method: "POST",
  });
  setAdminCsrfToken(null);
  return data;
}

export async function adminChangePassword(
  payload: AdminPasswordChangePayload,
): Promise<AdminSessionResponse> {
  const data = await apiRequest<AdminSessionResponse>("/api/v1/admin/auth/change-password", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  setAdminCsrfToken(data.csrf_token);
  return data;
}

export function getAdminOverview(params?: {
  range?: AdminOverviewRange;
  activity_category?: string;
  activity_limit?: number;
  activity_offset?: number;
}): Promise<AdminOverviewResponse> {
  const query = new URLSearchParams();
  if (params?.range) query.set("range", params.range);
  if (params?.activity_category) query.set("activity_category", params.activity_category);
  if (typeof params?.activity_limit === "number") {
    query.set("activity_limit", String(params.activity_limit));
  }
  if (typeof params?.activity_offset === "number") {
    query.set("activity_offset", String(params.activity_offset));
  }
  const qs = query.toString();
  return apiRequest<AdminOverviewResponse>(`/api/v1/admin/overview${qs ? `?${qs}` : ""}`);
}

export function listAdminUsers(params?: {
  search?: string;
  status?: string;
  role?: string;
  limit?: number;
  offset?: number;
}): Promise<AdminUserListResponse> {
  const query = new URLSearchParams();
  if (params?.search?.trim()) query.set("search", params.search.trim());
  if (params?.status) query.set("status", params.status);
  if (params?.role) query.set("role", params.role);
  if (typeof params?.limit === "number") query.set("limit", String(params.limit));
  if (typeof params?.offset === "number") query.set("offset", String(params.offset));
  const qs = query.toString();
  return apiRequest<AdminUserListResponse>(`/api/v1/admin/users${qs ? `?${qs}` : ""}`);
}

export function getAdminUserDetail(userId: string): Promise<AdminUserDetailResponse> {
  return apiRequest<AdminUserDetailResponse>(`/api/v1/admin/users/${encodeURIComponent(userId)}`);
}

export function updateAdminUserStatus(
  userId: string,
  payload: { status: "active" | "suspended"; reason?: string },
): Promise<AdminUserItem> {
  return apiRequest<AdminUserItem>(`/api/v1/admin/users/${encodeURIComponent(userId)}/status`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function listAdminBusinesses(params?: {
  search?: string;
  status?: string;
  onboarding?: string;
  limit?: number;
  offset?: number;
}): Promise<AdminBusinessListResponse> {
  const query = new URLSearchParams();
  if (params?.search?.trim()) query.set("search", params.search.trim());
  if (params?.status) query.set("status", params.status);
  if (params?.onboarding) query.set("onboarding", params.onboarding);
  if (typeof params?.limit === "number") query.set("limit", String(params.limit));
  if (typeof params?.offset === "number") query.set("offset", String(params.offset));
  const qs = query.toString();
  return apiRequest<AdminBusinessListResponse>(
    `/api/v1/admin/businesses${qs ? `?${qs}` : ""}`,
  );
}

export function getAdminBusinessDetail(businessId: string): Promise<AdminBusinessDetailResponse> {
  return apiRequest<AdminBusinessDetailResponse>(
    `/api/v1/admin/businesses/${encodeURIComponent(businessId)}`,
  );
}

export function updateAdminBusinessStatus(
  businessId: string,
  payload: { status: "active" | "suspended"; reason?: string },
): Promise<AdminBusinessItem> {
  return apiRequest<AdminBusinessItem>(
    `/api/v1/admin/businesses/${encodeURIComponent(businessId)}/status`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export function listAdminAuditLogs(params?: {
  search?: string;
  action?: string;
  admin_email?: string;
  date_from?: string;
  date_to?: string;
  limit?: number;
  offset?: number;
}): Promise<AdminAuditLogListResponse> {
  const query = new URLSearchParams();
  if (params?.search?.trim()) query.set("search", params.search.trim());
  if (params?.action) query.set("action", params.action);
  if (params?.admin_email) query.set("admin_email", params.admin_email);
  if (params?.date_from) query.set("date_from", params.date_from);
  if (params?.date_to) query.set("date_to", params.date_to);
  if (typeof params?.limit === "number") query.set("limit", String(params.limit));
  if (typeof params?.offset === "number") query.set("offset", String(params.offset));
  const qs = query.toString();
  return apiRequest<AdminAuditLogListResponse>(`/api/v1/admin/audit-logs${qs ? `?${qs}` : ""}`);
}

export function getAdminSystemHealth(): Promise<AdminSystemHealthResponse> {
  return apiRequest<AdminSystemHealthResponse>("/api/v1/admin/system-health");
}

export function listBusinessFollowUps(params?: {
  status?: FollowUpStatus;
  limit?: number;
}): Promise<PaymentFollowUpListResponse> {
  const query = new URLSearchParams();
  if (params?.status) query.set("status", params.status);
  if (typeof params?.limit === "number") query.set("limit", String(params.limit));
  const qs = query.toString();
  return apiRequest<PaymentFollowUpListResponse>(`/api/v1/followups${qs ? `?${qs}` : ""}`);
}

export function listTransactionFollowUps(
  transactionId: string,
): Promise<PaymentFollowUpListResponse> {
  return apiRequest<PaymentFollowUpListResponse>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}/followups`,
  );
}

export function createTransactionFollowUp(
  transactionId: string,
  payload: PaymentFollowUpCreatePayload,
): Promise<PaymentFollowUpPublic> {
  return apiRequest<PaymentFollowUpPublic>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}/followups`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function updateTransactionFollowUp(
  transactionId: string,
  followupId: string,
  payload: PaymentFollowUpUpdatePayload,
): Promise<PaymentFollowUpPublic> {
  return apiRequest<PaymentFollowUpPublic>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}/followups/${encodeURIComponent(followupId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export function deleteTransactionFollowUp(
  transactionId: string,
  followupId: string,
): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}/followups/${encodeURIComponent(followupId)}`,
    {
      method: "DELETE",
    },
  );
}

export function getTransactionTimeline(
  transactionId: string,
): Promise<TransactionTimelineResponse> {
  return apiRequest<TransactionTimelineResponse>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}/timeline`,
  );
}

export function getTransactionEvidenceMap(
  transactionId: string,
): Promise<EvidenceRelationshipMapResponse> {
  return apiRequest<EvidenceRelationshipMapResponse>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}/evidence-map`,
  );
}

export function compareTransactionDocuments(
  transactionId: string,
  params?: { left_doc_id?: string; right_doc_id?: string },
): Promise<DocumentComparisonResponse> {
  const query = new URLSearchParams();
  if (params?.left_doc_id) query.set("left_doc_id", params.left_doc_id);
  if (params?.right_doc_id) query.set("right_doc_id", params.right_doc_id);
  const qs = query.toString();
  return apiRequest<DocumentComparisonResponse>(
    `/api/v1/transactions/${encodeURIComponent(transactionId)}/compare${qs ? `?${qs}` : ""}`,
  );
}

export function getRiskRadar(): Promise<RiskRadarResponse> {
  return apiRequest<RiskRadarResponse>("/api/v1/transactions/risk-radar");
}
