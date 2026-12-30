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

export interface ValidationIssue {
  msg: string;
  loc?: Array<string | number>;
}

export interface ApiErrorPayload {
  detail?: string | ValidationIssue[];
}

export interface UserPublic {
  id: string;
  full_name: string;
  email: string;
  status: string;
  platform_role?: string;
  must_change_password?: boolean;
  created_at: string;
}

export interface BusinessPublic {
  id: string;
  business_name: string;
  business_type: string | null;
  industry: string | null;
  address: string | null;
  gstin: string | null;
  onboarding_completed: boolean;
  status?: string;
  created_at: string;
}

export interface AuthSessionResponse {
  user: UserPublic;
  business: BusinessPublic;
  membership_role: "owner" | "admin" | "member" | string;
  csrf_token: string;
}

export interface RegisterPayload {
  full_name: string;
  business_name: string;
  email: string;
  password: string;
  confirm_password: string;
  accept_terms: boolean;
}

export interface LoginPayload {
  email: string;
  password: string;
  remember_me: boolean;
}

export interface BusinessUpdatePayload {
  business_name?: string;
  business_type?: string | null;
  industry?: string | null;
  address?: string | null;
  gstin?: string | null;
  onboarding_completed?: boolean;
}

export interface LogoutResponse {
  message: string;
}

export type TransactionStatus = "draft" | "active" | "archived";
export type EditableTransactionStatus = "draft" | "active";
export type TransactionCurrency = "INR" | "USD" | "EUR" | "GBP";
export type TransactionSortBy =
  | "created_at"
  | "updated_at"
  | "claimed_amount"
  | "payment_due_date"
  | "invoice_date";
export type SortOrder = "asc" | "desc";

export interface TransactionActivityPublic {
  id: string;
  action: string;
  summary: string;
  actor_name_snapshot: string;
  changes_json: Record<string, { from: unknown; to: unknown }> | null;
  created_at: string;
}

export interface TransactionSummary {
  id: string;
  transaction_code: string;
  title: string;
  buyer_name: string;
  po_number: string;
  invoice_number: string;
  invoice_date: string;
  claimed_amount: string;
  currency: string;
  payment_due_date: string | null;
  status: TransactionStatus;
  evidence_docs_present?: number;
  verification_status?: string | null;
  created_at: string;
  updated_at: string;
}

export interface TransactionDetailResponse extends TransactionSummary {
  buyer_gstin: string | null;
  buyer_contact: string | null;
  po_date: string | null;
  payment_terms: string | null;
  notes: string | null;
  supplier_name: string;
  supplier_gstin: string | null;
  created_by_name: string | null;
  archived_at: string | null;
  activities: TransactionActivityPublic[];
}

export interface TransactionStatusCounts {
  all: number;
  draft: number;
  active: number;
  archived: number;
}

export interface TransactionListResponse {
  items: TransactionSummary[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  status_counts: TransactionStatusCounts;
}

export interface TransactionCreatePayload {
  title: string;
  transaction_code?: string | null;
  po_number: string;
  po_date?: string | null;
  invoice_number: string;
  invoice_date: string;
  buyer_name: string;
  buyer_gstin?: string | null;
  buyer_contact?: string | null;
  claimed_amount: string;
  currency: string;
  payment_due_date?: string | null;
  payment_terms?: string | null;
  notes?: string | null;
  status: EditableTransactionStatus;
}

export interface TransactionUpdatePayload {
  title?: string;
  po_number?: string;
  po_date?: string | null;
  invoice_number?: string;
  invoice_date?: string;
  buyer_name?: string;
  buyer_gstin?: string | null;
  buyer_contact?: string | null;
  claimed_amount?: string;
  currency?: string;
  payment_due_date?: string | null;
  payment_terms?: string | null;
  notes?: string | null;
  status?: EditableTransactionStatus;
}

export interface TransactionListParams {
  page?: number;
  page_size?: number;
  search?: string;
  status?: TransactionStatus;
  date_from?: string;
  date_to?: string;
  sort_by?: TransactionSortBy;
  sort_order?: SortOrder;
}

export interface TransactionAnalyticsPoint {
  bucket_key: string;
  label: string;
  count: number;
  claimed_amount_total: string;
}

export interface DocumentProcessingBreakdown {
  total: number;
  extracted: number;
  needs_review: number;
  processing: number;
  failed: number;
  not_extracted: number;
}

export interface CurrencyValueTotal {
  currency: string;
  total_amount: string;
  transaction_count: number;
}

export interface TransactionDashboardAnalyticsResponse {
  range_key: AdminOverviewRange;
  total_claims: number;
  active_claims: number;
  draft_claims: number;
  archived_claims: number;
  verified_claims: number;
  pending_claims: number;
  attention_claims: number;
  incomplete_claims?: number;
  claimed_value_by_currency?: CurrencyValueTotal[];
  overdue_claimed_amount_by_currency?: CurrencyValueTotal[];
  evidence_completeness_pct?: number;
  pending_followups_count?: number;
  overdue_followups_count?: number;
  document_processing: DocumentProcessingBreakdown;
  activity_series: TransactionAnalyticsPoint[];
  recent_transactions: TransactionSummary[];
}

export type DocumentCategory =
  | "purchase_order"
  | "tax_invoice"
  | "delivery_challan"
  | "goods_receipt_note"
  | "other";

export type DocumentStatus =
  | "uploaded"
  | "processing"
  | "extracted"
  | "needs_review"
  | "reviewed"
  | "extraction_failed"
  | "replaced"
  | "archived";

export interface DocumentVersionPublic {
  id: string;
  version_number: number;
  original_filename: string;
  detected_mime_type: string;
  file_size_bytes: number;
  sha256_hash: string;
  replace_reason: string | null;
  uploaded_by_name: string;
  created_at: string;
}

export interface DocumentActivityPublic {
  id: string;
  action: string;
  summary: string;
  actor_name_snapshot: string;
  metadata_json: Record<string, unknown> | null;
  created_at: string;
}

export type DocumentQualityGrade =
  | "good"
  | "needs_review"
  | "low_quality"
  | "failed"
  | "pending";

export interface DocumentQualityAssessment {
  grade: DocumentQualityGrade;
  reasons: string[];
  missing_mandatory_count: number;
  low_confidence_count: number;
  duplicate_in_other_transaction: boolean;
  duplicate_transaction_code: string | null;
  reupload_recommended: boolean;
}

export interface DocumentSummary {
  id: string;
  transaction_id: string;
  transaction_code: string;
  transaction_title: string;
  buyer_name: string;
  category: DocumentCategory;
  document_status: DocumentStatus;
  title: string;
  notes: string | null;
  current_version_number: number;
  original_filename: string;
  detected_mime_type: string;
  file_size_bytes: number;
  sha256_hash: string;
  uploaded_by_name: string | null;
  latest_extraction_run_id: string | null;
  latest_extraction_status: string | null;
  latest_extraction_review_status: string | null;
  latest_extraction_confidence: number | null;
  verification_status?: string | null;
  quality_assessment?: DocumentQualityAssessment | null;
  created_at: string;
  updated_at: string;
}

export interface DocumentDetailResponse extends DocumentSummary {
  versions: DocumentVersionPublic[];
  activities: DocumentActivityPublic[];
}

export interface DocumentCategoryCounts {
  all: number;
  purchase_order: number;
  tax_invoice: number;
  delivery_challan: number;
  goods_receipt_note: number;
  other: number;
}

export interface DocumentListResponse {
  items: DocumentSummary[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  category_counts: DocumentCategoryCounts;
  max_file_size_bytes: number;
}

export interface DocumentListParams {
  transaction_id?: string;
  category?: DocumentCategory;
  search?: string;
  verification_status?: string;
  quality_grade?: string;
  page?: number;
  page_size?: number;
}

export interface DocumentDeleteResponse {
  id: string;
  transaction_id: string;
  deleted: boolean;
  message: string;
}

export type ProcessingStatus = "pending" | "processing" | "completed" | "failed";
export type RunReviewStatus = "pending_review" | "needs_review" | "accepted" | "rejected";
export type ItemReviewStatus = "pending" | "accepted" | "corrected" | "rejected";

export interface ExtractionPageSummary {
  page: number;
  method: string;
  char_count: number;
  preview: string;
}

export interface ExtractedFieldPublic {
  id: string;
  field_group: string;
  field_key: string;
  field_label: string;
  value_type: string;
  extracted_value: string | null;
  corrected_value: string | null;
  effective_value: string | null;
  confidence: number | null;
  source_page: number | null;
  source_snippet: string | null;
  review_status: ItemReviewStatus;
  review_note: string | null;
  reviewed_at: string | null;
  display_order: number;
}

export interface ExtractedLineItemPublic {
  id: string;
  line_number: number;
  product_code: string | null;
  description: string | null;
  quantity: string | null;
  unit: string | null;
  unit_price: string | null;
  taxable_amount: string | null;
  gst_rate: string | null;
  gst_amount: string | null;
  total_amount: string | null;
  delivered_quantity: string | null;
  received_quantity: string | null;
  confidence: number | null;
  source_page: number | null;
  source_snippet: string | null;
  original_payload_json: Record<string, unknown> | null;
  review_status: ItemReviewStatus;
  reviewed_at: string | null;
}

export interface ExtractionReviewEventPublic {
  id: string;
  action: string;
  summary: string;
  actor_name_snapshot: string;
  metadata_json: Record<string, unknown> | null;
  created_at: string;
}

export interface ExtractionRunSummary {
  id: string;
  document_id: string;
  transaction_id: string;
  version_number: number;
  document_category: string;
  processing_status: ProcessingStatus;
  review_status: RunReviewStatus;
  extraction_method: string | null;
  ai_provider: string;
  ai_model: string;
  page_count: number | null;
  overall_confidence: number | null;
  missing_fields: string[];
  error_message: string | null;
  attempt_count: number;
  started_at: string | null;
  completed_at: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExtractionRunDetailResponse extends ExtractionRunSummary {
  raw_extracted_text: string | null;
  page_summaries: ExtractionPageSummary[];
  fields: ExtractedFieldPublic[];
  line_items: ExtractedLineItemPublic[];
  review_events: ExtractionReviewEventPublic[];
}

export interface ExtractionRunListResponse {
  document_id: string;
  runs: ExtractionRunSummary[];
}

export interface FieldReviewUpdatePayload {
  corrected_value?: string | null;
  review_status: "accepted" | "corrected" | "rejected";
  review_note?: string | null;
}

export interface LineItemReviewUpdatePayload {
  product_code?: string | null;
  description?: string | null;
  quantity?: string | null;
  unit?: string | null;
  unit_price?: string | null;
  taxable_amount?: string | null;
  gst_rate?: string | null;
  gst_amount?: string | null;
  total_amount?: string | null;
  delivered_quantity?: string | null;
  received_quantity?: string | null;
  review_status: "accepted" | "corrected" | "rejected";
}

export interface BulkRunReviewPayload {
  decision: "accept_all" | "reject_run";
  note?: string | null;
}

export type VerificationOverallStatus =
  | "verified"
  | "attention_required"
  | "mismatch_detected"
  | "incomplete";

export type FindingStatus = "pass" | "warning" | "fail" | "missing" | "uncertain";
export type FindingSeverity = "info" | "low" | "medium" | "high" | "critical";
export type LineMatchStatus = "matched" | "mismatch" | "partial" | "missing" | "uncertain";

export interface AffectedDocumentRef {
  document_id: string | null;
  title: string;
  category: string;
  version_number: number | null;
  extraction_run_id: string | null;
  source_page: number | null;
  field_key: string | null;
  field_label: string | null;
}

export interface VerificationFindingPublic {
  id: string;
  rule_code: string;
  finding_type: string;
  severity: FindingSeverity;
  status: FindingStatus;
  title: string;
  expected_value: string | null;
  actual_value: string | null;
  variance_amount: string | null;
  affected_documents: AffectedDocumentRef[];
  explanation: string;
  recommended_action: string;
  display_order: number;
}

export interface VerificationLineComparisonPublic {
  id: string;
  line_key: string;
  product_code: string | null;
  description: string | null;
  po_qty: string | null;
  po_unit_price: string | null;
  po_amount: string | null;
  invoiced_qty: string | null;
  invoiced_unit_price: string | null;
  invoiced_amount: string | null;
  cumulative_delivered_qty: string | null;
  grn_received_qty: string | null;
  match_status: LineMatchStatus;
  notes: string | null;
  source_refs: AffectedDocumentRef[];
  display_order: number;
}

export interface VerificationRunSummary {
  id: string;
  transaction_id: string;
  overall_status: VerificationOverallStatus;
  total_rules_checked: number;
  passed_count: number;
  warning_count: number;
  failed_count: number;
  missing_count: number;
  uncertain_count: number;
  is_stale: boolean;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface VerificationRunDetailResponse extends VerificationRunSummary {
  findings: VerificationFindingPublic[];
  line_comparisons: VerificationLineComparisonPublic[];
}

export interface VerificationRunListResponse {
  transaction_id: string;
  runs: VerificationRunSummary[];
}

export interface VerificationOverviewItem {
  transaction_id: string;
  transaction_code: string;
  transaction_title: string;
  buyer_name: string;
  claimed_amount: string;
  currency: string;
  transaction_status: string;
  document_count: number;
  extracted_document_count: number;
  latest_run: VerificationRunSummary | null;
}

export interface VerificationOverviewResponse {
  items: VerificationOverviewItem[];
  total_transactions: number;
  verified_count: number;
  attention_count: number;
  mismatch_count: number;
  unverified_count: number;
}

export type AgentEvidenceStatus = "grounded" | "insufficient_evidence" | "error";
export type ValueOriginType =
  | "confirmed_finding"
  | "human_corrected"
  | "uncertain_extraction"
  | "extracted"
  | "suggested_action";

export interface AgentSourceCitation {
  document_id: string | null;
  document_name: string;
  category: string;
  page_number: number | null;
  field_key: string | null;
  field_label: string | null;
  extracted_value: string | null;
  value_origin: ValueOriginType;
  finding_rule_code: string | null;
  target_url: string | null;
}

export interface AgentFindingInterpretation {
  rule_code: string;
  finding_type: string;
  severity: string;
  status: string;
  title: string;
  what_was_detected: string;
  expected_value: string | null;
  actual_value: string | null;
  why_it_matters: string;
  where_to_verify: string;
  recommended_next_step: string;
  citations: AgentSourceCitation[];
}

export interface AgentMissingEvidenceItem {
  issue_key: string;
  title: string;
  missing_or_incomplete: string;
  why_required: string;
  likely_document: string;
  suggested_action: string;
  requires_human_review: boolean;
  citations: AgentSourceCitation[];
}

export interface AgentUncertainFieldItem {
  document_id: string;
  document_name: string;
  category: string;
  field_key: string;
  field_label: string;
  extracted_value: string | null;
  confidence: number | null;
  source_page: number | null;
  review_status: string;
  target_url: string;
}

export interface AgentHumanCorrectedFieldItem {
  document_id: string;
  document_name: string;
  field_label: string;
  original_ai_value: string | null;
  corrected_value: string | null;
  source_page: number | null;
  target_url: string;
}

export interface AgentActionRecommendation {
  priority: "high" | "medium" | "low";
  title: string;
  reason: string;
  target_label: string;
  target_url: string;
}

export interface AgentDocumentSnapshot {
  document_id: string;
  title: string;
  category: string;
  version_number: number;
  extraction_status: string | null;
  extraction_review_status: string | null;
  overall_confidence: number | null;
  review_url: string;
}

export interface AgentQuantityReconciliation {
  ordered_total: string | null;
  invoiced_total: string | null;
  delivered_total: string | null;
  received_total: string | null;
  delivery_gap: string | null;
  receipt_gap: string | null;
}

export interface AgentExecutiveBrief {
  headline: string;
  verified_facts: string[];
  system_findings: string[];
  assumptions_and_caveats: string[];
  quantity_reconciliation: AgentQuantityReconciliation;
}

export interface AgentCategoryEvidenceStatus {
  category: "purchase_order" | "tax_invoice" | "delivery_challan" | "goods_receipt_note";
  label: string;
  upload_status: "uploaded" | "missing";
  document_count: number;
  extraction_status: string | null;
  verification_status: "verified" | "attention" | "mismatch" | "missing" | "not_verified";
  document_number: string | null;
  document_date: string | null;
  total_amount: string | null;
  total_quantity: string | null;
  outstanding_issues: string[];
  primary_document_id: string | null;
  review_url: string | null;
  upload_url: string;
}

export interface AgentSummaryResponse {
  transaction_id: string;
  transaction_code: string;
  transaction_title: string;
  transaction_status: string;
  buyer_name: string;
  supplier_name: string;
  claimed_amount: string;
  currency: string;
  documents_total: number;
  documents_processing_count: number;
  documents_failed_count: number;
  documents: AgentDocumentSnapshot[];
  category_statuses?: AgentCategoryEvidenceStatus[];
  has_verification_run: boolean;
  verification_run_id: string | null;
  verification_status: string | null;
  verification_is_stale: boolean;
  open_findings_count: number;
  readiness_status?: string | null;
  readiness_headline?: string | null;
  missing_evidence_items: AgentMissingEvidenceItem[];
  finding_interpretations: AgentFindingInterpretation[];
  verified_findings?: AgentFindingInterpretation[];
  uncertain_fields: AgentUncertainFieldItem[];
  human_corrected_fields: AgentHumanCorrectedFieldItem[];
  recommended_actions: AgentActionRecommendation[];
  evidence_brief: AgentExecutiveBrief;
  suggestions?: AgentSuggestionItem[];
}

export interface AgentSuggestionItem {
  id: string;
  label: string;
  question: string;
  category: "overview" | "missing" | "verification" | "delivery" | "correction";
}

export interface AgentSuggestionsResponse {
  transaction_id: string;
  suggestions: AgentSuggestionItem[];
}

export interface AgentInlineFindingCard {
  rule_code: string;
  finding_category?: string;
  title: string;
  severity: string;
  status: string;
  source_document: string | null;
  page_number: number | null;
  field_label: string | null;
  expected_value: string | null;
  actual_value: string | null;
  difference_identified?: string | null;
  explanation: string;
  recommended_action: string;
  target_url: string | null;
}

export type AgentReviewStatus = "verified" | "uncertain" | "missing" | "attention_required";

export type AgentSectionKey =
  | "executive_summary"
  | "transaction_overview"
  | "key_findings"
  | "evidence_assessment"
  | "discrepancies"
  | "financial_impact"
  | "risk_assessment"
  | "recommended_actions"
  | "supporting_evidence"
  | "final_assessment"
  | "limitations";

export interface AgentFinancialImpactItem {
  label: string;
  expected_amount: string | null;
  actual_amount: string | null;
  difference_amount: string;
  explanation: string;
}

export interface AgentFinancialImpact {
  currency: string;
  sufficient_evidence: boolean;
  total_monetary_variance: string | null;
  summary: string;
  items: AgentFinancialImpactItem[];
}

export interface AgentFinalAssessment {
  classification?: "Verified" | "Attention Required" | "Incomplete Evidence";
  readiness_status: string;
  reason: string;
  can_establish_readiness: boolean;
}

export interface AgentComparisonRow {
  dimension: string;
  po_value: string | null;
  invoice_value: string | null;
  challan_value: string | null;
  grn_value: string | null;
  status: "match" | "mismatch" | "warning" | "missing" | "uncertain";
}

export interface AgentTransactionSnapshot {
  transaction_code: string;
  supplier_name: string;
  buyer_name: string;
  claimed_amount: string;
  currency: string;
  documents_count: number;
  verification_status: string;
}

export interface AgentDocumentAnalysisItem {
  category: "purchase_order" | "tax_invoice" | "delivery_challan" | "goods_receipt_note";
  label: string;
  availability: "Uploaded" | "Missing";
  extraction_status: string;
  extracted_summary: string;
  validation_result: string;
  review_url?: string | null;
}

export interface AgentRiskAssessment {
  level: "Critical" | "High" | "Medium" | "Low";
  rationale: string;
}

export interface AgentMessagePublic {
  id: string;
  conversation_id: string;
  role: "user" | "assistant";
  content: string;
  evidence_status: AgentEvidenceStatus | null;
  response_mode?: "conversational" | "analytical" | null;
  review_status?: AgentReviewStatus | null;
  stale_verification_flag: boolean;
  why_it_matters?: string | null;
  verified_facts?: string[];
  confirmed_findings_summary: string[];
  missing_or_uncertain_notes: string[];
  recommended_next_steps: string[];
  checklist_items?: string[];
  transaction_snapshot?: AgentTransactionSnapshot | null;
  document_analyses?: AgentDocumentAnalysisItem[];
  financial_impact?: AgentFinancialImpact | null;
  risk_assessment?: AgentRiskAssessment | null;
  verification_conclusion?:
    | "Verified"
    | "Attention Required"
    | "Mismatch Detected"
    | "Incomplete Evidence"
    | "Pending Verification"
    | null;
  comparison_rows?: AgentComparisonRow[];
  finding_cards?: AgentInlineFindingCard[];
  missing_evidence_details?: AgentMissingEvidenceItem[];
  action_links?: AgentActionRecommendation[];
  final_assessment?: AgentFinalAssessment | null;
  relevant_sections?: AgentSectionKey[];
  caveat: string | null;
  citations: AgentSourceCitation[];
  ai_provider: string | null;
  ai_model: string | null;
  created_at: string;
}

export interface AgentConversationPublic {
  id: string;
  transaction_id: string;
  title: string;
  created_at: string;
  updated_at: string;
  messages: AgentMessagePublic[];
}

export interface AgentConversationsResponse {
  transaction_id: string;
  conversations: AgentConversationPublic[];
}

export interface AgentChatResponse {
  conversation_id: string;
  transaction_id: string;
  user_message: AgentMessagePublic;
  assistant_message: AgentMessagePublic;
}

export type ReadinessStatus =
  | "READY_FOR_REVIEW"
  | "ACTION_REQUIRED"
  | "INSUFFICIENT_INFORMATION";

export interface ReadinessRuleCheck {
  rule_id: string;
  label: string;
  passed: boolean;
  severity: "pass" | "action" | "insufficient";
  detail: string;
}

export interface DocumentCompletenessItem {
  category: DocumentCategory;
  label: string;
  required_for_readiness: boolean;
  uploaded_count: number;
  completed_extraction_count: number;
  failed_extraction_count: number;
  pending_extraction_count: number;
  status: "complete" | "incomplete" | "failed" | "missing" | "optional_empty";
  document_ids: string[];
  document_titles: string[];
  primary_review_url: string | null;
}

export interface ReadinessFinancialSummary {
  currency: string;
  claimed_amount: string;
  po_documented_total: string | null;
  invoice_documented_total: string | null;
  po_vs_invoice_consistent: boolean | null;
  ordered_vs_billed_consistent: boolean | null;
}

export interface ReadinessVerificationFreshness {
  has_verification_run: boolean;
  verification_run_id: string | null;
  verification_overall_status: string | null;
  verification_completed_at: string | null;
  is_stale: boolean;
  freshness_label: string;
  freshness_reason: string;
}

export interface ReadinessAssessmentSummary {
  id: string;
  transaction_id: string;
  readiness_status: ReadinessStatus;
  headline: string;
  explanation: string;
  verification_run_id: string | null;
  verification_overall_status: string | null;
  verification_is_stale: boolean;
  documents_present_count: number;
  missing_evidence_count: number;
  discrepancy_count: number;
  uncertain_count: number;
  action_count: number;
  assessed_by_name: string;
  created_at: string;
}

export interface TransactionReadinessResponse {
  transaction_id: string;
  transaction_code: string;
  transaction_title: string;
  transaction_status: string;
  buyer_name: string;
  supplier_name: string;
  readiness_status: ReadinessStatus;
  headline: string;
  explanation: string;
  non_approval_disclaimer: string;
  assessed_at: string;
  verification_freshness: ReadinessVerificationFreshness;
  supporting_evidence: string[];
  outstanding_issues: string[];
  rule_checks: ReadinessRuleCheck[];
  document_completeness: DocumentCompletenessItem[];
  quantity_reconciliation: AgentQuantityReconciliation;
  financial_summary: ReadinessFinancialSummary;
  confirmed_discrepancies: AgentFindingInterpretation[];
  missing_evidence: AgentMissingEvidenceItem[];
  uncertain_information: AgentUncertainFieldItem[];
  human_corrected_fields: AgentHumanCorrectedFieldItem[];
  required_corrective_actions: AgentActionRecommendation[];
  source_references: AgentSourceCitation[];
  missing_evidence_count: number;
  discrepancy_count: number;
  uncertain_count: number;
  human_corrected_count: number;
  latest_recorded_assessment: ReadinessAssessmentSummary | null;
  assessment_history: ReadinessAssessmentSummary[];
}

export interface ReadinessOverviewItem {
  transaction_id: string;
  transaction_code: string;
  transaction_title: string;
  buyer_name: string;
  claimed_amount: string;
  currency: string;
  transaction_status: string;
  readiness_status: ReadinessStatus;
  headline: string;
  verification_is_stale: boolean;
  has_verification_run: boolean;
  documents_count: number;
  missing_evidence_count: number;
  discrepancy_count: number;
  uncertain_count: number;
  assessed_at: string;
  latest_recorded_at: string | null;
}

export interface ReadinessOverviewResponse {
  items: ReadinessOverviewItem[];
  total_transactions: number;
  ready_for_review_count: number;
  action_required_count: number;
  insufficient_information_count: number;
  stale_count: number;
  generated_at: string;
}

export interface ReportDocumentEntry {
  document_id: string;
  title: string;
  category: string;
  version_number: number;
  original_filename: string;
  detected_mime_type: string;
  file_size_bytes: number;
  sha256_prefix: string;
  extraction_status: string | null;
  extraction_review_status: string | null;
  overall_confidence: number | null;
  uploaded_at: string;
}

export interface ReportTimelineEvent {
  timestamp: string;
  source: "transaction" | "document" | "verification" | "readiness";
  event_type: string;
  actor: string;
  summary: string;
}

export interface TransactionReportResponse {
  report_reference: string;
  generated_at: string;
  transaction_id: string;
  transaction_code: string;
  transaction_title: string;
  transaction_status: string;
  po_number: string;
  po_date: string | null;
  invoice_number: string;
  invoice_date: string;
  payment_due_date: string | null;
  payment_terms: string | null;
  supplier_name: string;
  supplier_gstin: string | null;
  supplier_address: string | null;
  buyer_name: string;
  buyer_gstin: string | null;
  readiness_status: ReadinessStatus;
  headline: string;
  explanation: string;
  non_approval_disclaimer: string;
  verification_freshness: ReadinessVerificationFreshness;
  rule_checks: ReadinessRuleCheck[];
  document_completeness: DocumentCompletenessItem[];
  quantity_reconciliation: AgentQuantityReconciliation;
  financial_summary: ReadinessFinancialSummary;
  documents: ReportDocumentEntry[];
  confirmed_discrepancies: AgentFindingInterpretation[];
  missing_evidence: AgentMissingEvidenceItem[];
  uncertain_information: AgentUncertainFieldItem[];
  human_corrected_fields: AgentHumanCorrectedFieldItem[];
  required_corrective_actions: AgentActionRecommendation[];
  assessment_history: ReadinessAssessmentSummary[];
  timeline: ReportTimelineEvent[];
}

export interface AdminLoginPayload {
  email: string;
  password: string;
  remember_me: boolean;
}

export interface AdminPasswordChangePayload {
  current_password: string;
  new_password: string;
  confirm_password: string;
}

export interface AdminSessionResponse {
  user: UserPublic;
  platform_role: string;
  must_change_password: boolean;
  csrf_token: string;
}

export interface AdminAiHealth {
  configured: boolean;
  provider: string;
  model: string;
  total_extraction_runs: number;
  completed_extractions: number;
  failed_extractions: number;
  agent_conversations: number;
  status_label: "healthy" | "degraded" | "unconfigured";
}

export interface AdminActivityItem {
  id: string;
  category:
    | "user"
    | "business"
    | "transaction"
    | "document"
    | "extraction"
    | "verification"
    | "admin";
  title: string;
  subtitle: string;
  workspace_name?: string | null;
  actor: string;
  status: string;
  created_at: string;
}

export type AdminOverviewRange = "7d" | "30d" | "90d" | "12m";

export interface AdminGrowthSeriesPoint {
  bucket_key: string;
  label: string;
  workspaces: number;
  users: number;
  transactions: number;
  documents: number;
}

export interface AdminPeriodDeltas {
  users_pct: number | null;
  businesses_pct: number | null;
  transactions_pct: number | null;
  documents_pct: number | null;
}

export interface AdminDistributionSegment {
  key: string;
  label: string;
  value: number;
}

export interface AdminPlatformDistributions {
  workspaces_by_status: AdminDistributionSegment[];
  transactions_by_verification: AdminDistributionSegment[];
  documents_by_category: AdminDistributionSegment[];
  users_by_role: AdminDistributionSegment[];
}

export interface AdminOverviewResponse {
  range_key?: AdminOverviewRange;
  total_users: number;
  active_users: number;
  suspended_users: number;
  super_admin_count: number;
  total_businesses: number;
  active_businesses: number;
  suspended_businesses: number;
  total_transactions: number;
  active_transactions: number;
  total_documents: number;
  total_verification_runs: number;
  completed_verifications?: number;
  pending_verifications?: number;
  total_readiness_assessments: number;
  ai_health: AdminAiHealth;
  period_deltas?: AdminPeriodDeltas | null;
  growth_series?: AdminGrowthSeriesPoint[];
  distributions?: AdminPlatformDistributions | null;
  recent_activity: AdminActivityItem[];
  recent_activity_total?: number;
}

export interface AdminUserItem {
  id: string;
  full_name: string;
  email: string;
  status: string;
  platform_role: string;
  must_change_password: boolean;
  business_id: string | null;
  business_name: string | null;
  membership_role: string | null;
  last_login_at?: string | null;
  created_at: string;
}

export interface AdminUserListResponse {
  items: AdminUserItem[];
  total: number;
}

export interface AdminUserDetailResponse {
  user: AdminUserItem;
  active_sessions_count: number;
  recent_activity: AdminActivityItem[];
}

export interface AdminBusinessItem {
  id: string;
  business_name: string;
  business_type: string | null;
  industry: string | null;
  gstin: string | null;
  status: string;
  onboarding_completed: boolean;
  member_count: number;
  transaction_count: number;
  document_count: number;
  created_at: string;
}

export interface AdminBusinessDetailResponse {
  business: AdminBusinessItem;
  address: string | null;
  members: AdminUserItem[];
  recent_activity: AdminActivityItem[];
}

export interface AdminBusinessListResponse {
  items: AdminBusinessItem[];
  total: number;
}

export interface AdminAuditLogItem {
  id: string;
  admin_email_snapshot: string;
  action: string;
  target_type: string;
  target_id: string | null;
  summary: string;
  details_json: Record<string, unknown> | null;
  ip_address: string | null;
  created_at: string;
}

export interface AdminAuditLogListResponse {
  items: AdminAuditLogItem[];
  total: number;
  distinct_actions?: string[];
  distinct_admins?: string[];
}

export interface AdminSystemPerformancePoint {
  label: string;
  requests: number;
  client_errors: number;
  server_errors: number;
  avg_latency_ms: number | null;
}

export interface AdminDocProcessingPoint {
  label: string;
  completed: number;
  failed: number;
  processing: number;
}

export interface AdminSystemHealthResponse {
  environment: string;
  database_dialect: string;
  database_connected: boolean;
  database_error: string | null;
  database_status?: "healthy" | "critical";
  storage_directory_ready: boolean;
  storage_status?: "healthy" | "critical";
  overall_status?: "healthy" | "warning" | "critical" | "unavailable";
  stored_document_files: number;
  stored_document_bytes: number;
  ai_health: AdminAiHealth;
  uptime_started_at: string;
  total_requests: number;
  client_error_responses: number;
  server_error_responses: number;
  avg_latency_ms?: number | null;
  p95_latency_ms?: number | null;
  last_server_error_at: string | null;
  last_server_error_type: string | null;
  performance_series?: AdminSystemPerformancePoint[];
  document_processing_series?: AdminDocProcessingPoint[];
  recent_failed_extractions: AdminActivityItem[];
}

export type FollowUpChannel = "email" | "phone" | "whatsapp" | "meeting" | "portal" | "other";
export type FollowUpStatus = "pending" | "completed" | "cancelled";

export interface PaymentFollowUpCreatePayload {
  subject: string;
  channel: FollowUpChannel;
  contact_person?: string | null;
  notes?: string | null;
  followup_date: string;
  next_reminder_date?: string | null;
  status?: FollowUpStatus;
}

export interface PaymentFollowUpUpdatePayload {
  subject?: string;
  channel?: FollowUpChannel;
  contact_person?: string | null;
  notes?: string | null;
  followup_date?: string;
  next_reminder_date?: string | null;
  status?: FollowUpStatus;
}

export interface PaymentFollowUpPublic {
  id: string;
  transaction_id: string;
  transaction_code: string;
  buyer_name: string;
  subject: string;
  channel: FollowUpChannel;
  contact_person: string | null;
  notes: string | null;
  followup_date: string;
  next_reminder_date: string | null;
  status: FollowUpStatus;
  is_overdue: boolean;
  days_overdue: number;
  completed_at: string | null;
  created_by_name_snapshot: string;
  created_at: string;
  updated_at: string;
}

export interface PaymentFollowUpListResponse {
  items: PaymentFollowUpPublic[];
  total: number;
  pending_count: number;
  overdue_count: number;
  completed_count: number;
}

export type TimelineEventCategory =
  | "transaction"
  | "document"
  | "verification"
  | "followup";

export interface TransactionTimelineEventPublic {
  id: string;
  timestamp: string;
  category: TimelineEventCategory;
  event_type: string;
  actor: string;
  summary: string;
  detail: string | null;
  status_label: string | null;
}

export interface TransactionTimelineResponse {
  transaction_id: string;
  transaction_code: string;
  events: TransactionTimelineEventPublic[];
  total_events: number;
}

export type RiskRadarCategoryKey =
  | "missing_documents"
  | "quantity_mismatch"
  | "price_amount_mismatch"
  | "tax_inconsistency"
  | "identity_mismatch"
  | "date_chronology"
  | "uncertain_extraction"
  | "unresolved_verification";

export type RiskSeverity = "critical" | "high" | "medium" | "low";

export interface EvidenceMapDocItem {
  document_id: string;
  title: string;
  filename: string;
  extraction_status: string | null;
  review_status: string | null;
  confidence: number | null;
  version_number: number;
}

export interface EvidenceMapNode {
  stage_key: "purchase_order" | "tax_invoice" | "delivery_challan" | "goods_receipt_note";
  label: string;
  status: "verified" | "mismatch" | "warning" | "missing" | "unextracted" | "unverified";
  document_count: number;
  extracted_count: number;
  open_issues_count: number;
  document_number: string | null;
  document_date: string | null;
  reference_number: string | null;
  party_name: string | null;
  grand_total: string | null;
  line_item_count: number;
  documents: EvidenceMapDocItem[];
}

export interface EvidenceMapFindingRef {
  rule_code: string;
  status: string;
  severity: string;
  title: string;
  expected_value: string | null;
  actual_value: string | null;
  explanation: string;
  recommended_action: string;
}

export interface EvidenceMapEdge {
  edge_id: string;
  source_stage: string;
  target_stage: string;
  label: string;
  status: "verified" | "mismatch" | "warning" | "missing" | "unverified";
  shared_identifiers: string[];
  comparison_summary: string;
  left_doc_id: string | null;
  right_doc_id: string | null;
  findings: EvidenceMapFindingRef[];
}

export interface EvidenceRelationshipMapResponse {
  transaction_id: string;
  transaction_code: string;
  transaction_title: string;
  buyer_name: string;
  claimed_amount: string;
  currency: string;
  po_number: string;
  invoice_number: string;
  latest_verification_status: string | null;
  verification_is_stale: boolean;
  summary_headline: string;
  nodes: EvidenceMapNode[];
  edges: EvidenceMapEdge[];
}

export interface DocumentComparisonOption {
  document_id: string;
  category: string;
  category_label: string;
  title: string;
  original_filename: string;
  extraction_status: string | null;
  review_status: string | null;
  overall_confidence: number | null;
}

export interface DocumentComparisonSide {
  value: string | null;
  confidence: number | null;
  review_status: string | null;
  source_page: number | null;
  is_uncertain: boolean;
}

export interface DocumentComparisonFieldRow {
  field_key: string;
  field_label: string;
  status: "match" | "mismatch" | "missing_left" | "missing_right" | "both_missing" | "uncertain";
  left: DocumentComparisonSide;
  right: DocumentComparisonSide;
  note: string | null;
}

export interface DocumentComparisonLineRow {
  line_key: string;
  product_code: string | null;
  description: string | null;
  left_qty: string | null;
  left_unit_price: string | null;
  left_amount: string | null;
  right_qty: string | null;
  right_unit_price: string | null;
  right_amount: string | null;
  status: "match" | "mismatch" | "missing_left" | "missing_right" | "uncertain";
  note: string | null;
}

export interface DocumentComparisonResponse {
  transaction_id: string;
  transaction_code: string;
  available_documents: DocumentComparisonOption[];
  left_document: DocumentComparisonOption | null;
  right_document: DocumentComparisonOption | null;
  summary: string;
  matched_fields_count: number;
  mismatched_fields_count: number;
  missing_fields_count: number;
  uncertain_fields_count: number;
  field_rows: DocumentComparisonFieldRow[];
  line_rows: DocumentComparisonLineRow[];
}

export interface RiskRadarCategorySummary {
  category: RiskRadarCategoryKey;
  label: string;
  issue_count: number;
  affected_transactions_count: number;
  highest_severity: RiskSeverity;
}

export interface RiskRadarFindingItem {
  risk_id: string;
  category: RiskRadarCategoryKey;
  category_label: string;
  severity: RiskSeverity;
  transaction_id: string;
  transaction_code: string;
  transaction_title: string;
  buyer_name: string;
  claimed_amount: string;
  currency: string;
  title: string;
  evidence_detail: string;
  suggested_resolution: string;
  target_url: string;
}

export interface PaymentDelayBlockerItem {
  transaction_id: string;
  transaction_code: string;
  transaction_title: string;
  buyer_name: string;
  claimed_amount: string;
  currency: string;
  payment_due_date: string | null;
  days_past_due: number;
  pending_followups_count: number;
  overdue_followups_count: number;
  discrepancy_count: number;
  missing_docs_count: number;
  uncertain_count: number;
  severity: RiskSeverity;
  blocker_reasons: string[];
  explanation: string;
  recommended_action: string;
  target_url: string;
}

export interface RiskRadarResponse {
  total_open_transactions: number;
  transactions_at_risk: number;
  total_risk_signals: number;
  critical_or_high_count: number;
  overdue_claims_count: number;
  category_breakdown: RiskRadarCategorySummary[];
  risk_items: RiskRadarFindingItem[];
  payment_delay_blockers: PaymentDelayBlockerItem[];
  generated_at: string;
  disclaimer: string;
}
