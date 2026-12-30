import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  ExternalLink,
  FileCheck2,
  FileSearch,
  FileText,
  FolderKanban,
  GitCompareArrows,
  Info,
  ListChecks,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  Play,
  RefreshCw,
  SearchCheck,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Modal,
  ProductIcon,
  Skeleton,
} from "@/components/ui";
import { AgentSourceCitations } from "@/features/agent/AgentSourceCitations";
import { CopilotMessageCard } from "@/features/agent/CopilotMessageCard";
import { useAuth } from "@/features/auth/AuthContext";
import { TransactionStatusBadge } from "@/features/transactions/TransactionStatusBadge";
import { VerificationOverallBadge } from "@/features/verification/VerificationStatusBadge";
import {
  ApiRequestError,
  clearAgentConversation,
  getAgentSuggestions,
  getAgentSummary,
  listAgentConversations,
  listTransactions,
  postAgentChat,
  runTransactionVerification,
} from "@/lib/api";
import { formatCurrency } from "@/lib/formatters";
import type {
  AgentCategoryEvidenceStatus,
  AgentConversationPublic,
  AgentMessagePublic,
  AgentSuggestionItem,
  AgentSummaryResponse,
  TransactionSummary,
  VerificationOverallStatus,
} from "@/types/api";

type IntelligenceTab =
  | "all"
  | "missing"
  | "verified"
  | "potential"
  | "confirmed"
  | "uncertain";
type DrawerViewTab = "chat" | "brief";

const COPILOT_STARTER_CARDS = [
  {
    id: "copilot_analyze",
    label: "Summarize my evidence",
    description: "Review claimed amounts, uploaded files & readiness state",
    question:
      "Summarize my evidence, including claimed amount, uploaded documents, verification status, and readiness.",
    Icon: SearchCheck,
    accent: "text-[#2563EB] bg-[#2563EB]/10",
  },
  {
    id: "copilot_missing",
    label: "What documents are missing?",
    description: "Identify absent documents, missing fields & uncertain OCR",
    question:
      "What documents, extracted fields, or buyer confirmations are missing or uncertain, and why do they matter?",
    Icon: FileSearch,
    accent: "text-[#D18A27] bg-[#FEF7EC]",
  },
  {
    id: "copilot_compare",
    label: "Compare my purchase order and invoice",
    description: "Reconcile PO, Invoice, Delivery Challans & GRN figures",
    question:
      "Compare my purchase order and invoice (plus delivery challans and GRN) for quantities, unit rates, dates, and totals.",
    Icon: GitCompareArrows,
    accent: "text-[#168C83] bg-[#E8F5F3]",
  },
  {
    id: "copilot_findings",
    label: "Explain all verification findings",
    description: "Inspect expected vs actual discrepancies & audit impact",
    question:
      "Explain all verification findings with expected vs actual values, supporting document evidence, and business impact.",
    Icon: ShieldAlert,
    accent: "text-[#D64545] bg-[#FEF2F2]",
  },
  {
    id: "copilot_fix_first",
    label: "What should I fix first?",
    description: "Prioritized next steps before following up on payment",
    question:
      "What should I fix first to resolve discrepancies and improve readiness on this claim?",
    Icon: ListChecks,
    accent: "text-[#7057D9] bg-[#F3F0FD]",
  },
  {
    id: "copilot_checklist",
    label: "Generate an evidence improvement checklist",
    description: "Build an actionable checklist for missing proof & reviews",
    question:
      "Generate an actionable evidence improvement checklist based on missing files, uncertain OCR fields, and open findings.",
    Icon: ClipboardCheck,
    accent: "text-[#2563EB] bg-[#EFF6FF]",
  },
] as const;

export interface EvidenceIntelligencePageProps {
  /** Used by embedded entry points such as the workspace agent launcher. */
  initialTransactionId?: string;
  /** General workspace help must not invent a transaction context. */
  selectFirstTransaction?: boolean;
  /** Renders streamlined single-column tabbed UX inside the slide-over Copilot drawer. */
  variant?: "page" | "drawer";
  /** Optional callback triggered when user clicks an internal link inside the drawer. */
  onNavigate?: () => void;
}

function EvidenceStatusBadge({ summary }: { summary: AgentSummaryResponse }) {
  if (summary.readiness_status === "READY_FOR_REVIEW") {
    return (
      <Badge tone="success">
        <ClipboardCheck className="h-3 w-3" aria-hidden="true" />
        <span>Ready for Review</span>
      </Badge>
    );
  }
  if (summary.readiness_status === "ACTION_REQUIRED") {
    return (
      <Badge tone="warning">
        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
        <span>Action Required</span>
      </Badge>
    );
  }
  if (summary.readiness_status === "INSUFFICIENT_INFORMATION") {
    return (
      <Badge tone="violet">
        <FileSearch className="h-3 w-3" aria-hidden="true" />
        <span>Insufficient Info</span>
      </Badge>
    );
  }
  if (summary.has_verification_run && summary.verification_status) {
    return (
      <VerificationOverallBadge
        status={summary.verification_status as VerificationOverallStatus}
      />
    );
  }
  return <Badge tone="neutral">Not Yet Verified</Badge>;
}

export function EvidenceIntelligencePage({
  initialTransactionId,
  selectFirstTransaction = true,
  variant = "page",
  onNavigate,
}: EvidenceIntelligencePageProps = {}) {
  const { transactionId: routeTxnId } = useParams<{ transactionId?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { membershipRole } = useAuth();
  const canWrite = membershipRole === "owner" || membershipRole === "admin";
  const isDrawer = variant === "drawer";

  const [transactions, setTransactions] = useState<TransactionSummary[]>([]);
  const [selectedTxnId, setSelectedTxnId] = useState<string>(
    initialTransactionId ?? routeTxnId ?? searchParams.get("transactionId") ?? "",
  );
  const [loadingTxns, setLoadingTxns] = useState(true);

  const [summary, setSummary] = useState<AgentSummaryResponse | null>(null);
  const [suggestions, setSuggestions] = useState<AgentSuggestionItem[]>([]);
  const [conversations, setConversations] = useState<AgentConversationPublic[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [isNewThreadPending, setIsNewThreadPending] = useState(false);
  const [messages, setMessages] = useState<AgentMessagePublic[]>([]);

  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [workspaceErrorStatus, setWorkspaceErrorStatus] = useState<number | null>(null);

  const [drawerTab, setDrawerTab] = useState<DrawerViewTab>("chat");
  const [activeTab, setActiveTab] = useState<IntelligenceTab>("all");
  const [expandedFindingKeys, setExpandedFindingKeys] = useState<Record<string, boolean>>({});
  const [runningVerification, setRunningVerification] = useState(false);
  const [verificationFeedback, setVerificationFeedback] = useState<string | null>(null);
  const [questionInput, setQuestionInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [showScrollToLatest, setShowScrollToLatest] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [lastFailedQuestion, setLastFailedQuestion] = useState<string | null>(null);
  const [isConversationExpanded, setIsConversationExpanded] = useState(false);

  const threadEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const loadRequestSeqRef = useRef(0);
  const isSendingRef = useRef(false);

  useEffect(() => {
    if (!isDrawer) {
      document.title = "Evidence Intelligence | PRAMAAN";
    }
  }, [isDrawer]);

  // Keep drawer context synchronized if parent route transaction changes
  useEffect(() => {
    if (initialTransactionId) {
      setSelectedTxnId(initialTransactionId);
    }
  }, [initialTransactionId]);

  // Load workspace transactions for context switching
  useEffect(() => {
    let active = true;
    setLoadingTxns(true);
    listTransactions({ page: 1, page_size: 100, sort_by: "updated_at", sort_order: "desc" })
      .then((res) => {
        if (!active) return;
        setTransactions(res.items);
        setSelectedTxnId((prevId) => {
          const existsInList = Boolean(prevId && res.items.some((t) => t.id === prevId));
          if (existsInList) return prevId;
          if (selectFirstTransaction && res.items.length > 0) {
            return res.items[0]?.id ?? "";
          }
          return "";
        });
      })
      .catch((err) => {
        if (!active) return;
        setWorkspaceErrorStatus(err instanceof ApiRequestError ? err.status : null);
        setWorkspaceError(
          err instanceof ApiRequestError
            ? err.message
            : "Unable to load transactions for Evidence Intelligence.",
        );
      })
      .finally(() => {
        if (active) setLoadingTxns(false);
      });
    return () => {
      active = false;
    };
  }, [selectFirstTransaction]);

  const loadTransactionIntelligence = useCallback(async (txnId: string) => {
    const reqId = ++loadRequestSeqRef.current;
    if (!txnId) {
      setSummary(null);
      setSuggestions([]);
      setConversations([]);
      setMessages([]);
      setConversationId(null);
      setIsNewThreadPending(false);
      setWorkspaceError(null);
      setWorkspaceErrorStatus(null);
      return;
    }

    // Clear prior transaction data immediately so cross-transaction leakage never happens
    setSummary(null);
    setMessages([]);
    setConversations([]);
    setConversationId(null);
    setIsNewThreadPending(false);
    setLoadingWorkspace(true);
    setWorkspaceError(null);
    setWorkspaceErrorStatus(null);
    setChatError(null);
    setLastFailedQuestion(null);

    try {
      const [sumRes, convRes] = await Promise.all([
        getAgentSummary(txnId),
        listAgentConversations(txnId),
      ]);
      if (loadRequestSeqRef.current !== reqId) return;
      let nextSuggestions = sumRes.suggestions ?? [];
      if (nextSuggestions.length === 0) {
        try {
          const sugRes = await getAgentSuggestions(txnId);
          nextSuggestions = sugRes.suggestions;
        } catch {
          nextSuggestions = [];
        }
      }
      if (loadRequestSeqRef.current !== reqId) return;
      setSummary(sumRes);
      setSuggestions(nextSuggestions);
      setConversations(convRes.conversations);
      const latestConv = convRes.conversations[0] ?? null;
      setConversationId(latestConv?.id ?? null);
      setIsNewThreadPending(false);
      setMessages(latestConv?.messages ?? []);
      setVerificationFeedback(null);
    } catch (err) {
      if (loadRequestSeqRef.current !== reqId) return;
      setWorkspaceErrorStatus(err instanceof ApiRequestError ? err.status : null);
      setWorkspaceError(
        err instanceof ApiRequestError
          ? err.message
          : "Unable to load Evidence Intelligence for the selected transaction.",
      );
      setSummary(null);
    } finally {
      if (loadRequestSeqRef.current === reqId) {
        setLoadingWorkspace(false);
      }
    }
  }, []);

  useEffect(() => {
    if (loadingTxns || !selectedTxnId) return;
    if (transactions.length === 0 || transactions.some((t) => t.id === selectedTxnId)) {
      void loadTransactionIntelligence(selectedTxnId);
    }
  }, [loadingTxns, selectedTxnId, transactions, loadTransactionIntelligence]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" });
    setShowScrollToLatest(false);
  }, [messages.length, isSending, isConversationExpanded]);

  const handleThreadScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollToLatest(distanceFromBottom > 120);
  };

  const scrollToLatestMessage = () => {
    threadEndRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" });
    setShowScrollToLatest(false);
  };

  const handleSelectTransaction = (txnId: string) => {
    setSelectedTxnId(txnId);
    if (!isDrawer) {
      setSearchParams(txnId ? { transactionId: txnId } : {});
    }
  };

  const sendQuestion = async (
    rawQuestion: string,
    options?: { forceRefresh?: boolean },
  ) => {
    const trimmed = rawQuestion.trim();
    if (!trimmed || !selectedTxnId || isSending || isSendingRef.current || !canWrite) return;

    isSendingRef.current = true;
    setIsSending(true);
    setChatError(null);
    setLastFailedQuestion(null);
    if (isDrawer && drawerTab !== "chat") {
      setDrawerTab("chat");
    }

    try {
      const res = await postAgentChat(selectedTxnId, {
        question: trimmed,
        conversation_id: isNewThreadPending ? null : conversationId,
        new_conversation: isNewThreadPending,
        ...(options?.forceRefresh ? { force_refresh: true } : {}),
      });
      setConversationId(res.conversation_id);
      setIsNewThreadPending(false);
      setMessages((prev) =>
        prev.some((m) => m.id === res.assistant_message.id)
          ? prev
          : [...prev, res.user_message, res.assistant_message],
      );
      setQuestionInput("");
      setConversations((prev) => {
        const idx = prev.findIndex((c) => c.id === res.conversation_id);
        if (idx === -1) {
          const created: AgentConversationPublic = {
            id: res.conversation_id,
            transaction_id: res.transaction_id,
            title: `${summary?.transaction_code ?? "Case"} Evidence Analysis`,
            created_at: res.user_message.created_at,
            updated_at: res.assistant_message.created_at,
            messages: [res.user_message, res.assistant_message],
          };
          return [created, ...prev];
        }
        const existing = prev[idx]!;
        const alreadyHas = existing.messages.some((m) => m.id === res.assistant_message.id);
        const updated: AgentConversationPublic = {
          ...existing,
          updated_at: res.assistant_message.created_at,
          messages: alreadyHas
            ? existing.messages
            : [...existing.messages, res.user_message, res.assistant_message],
        };
        return [updated, ...prev.filter((c) => c.id !== res.conversation_id)];
      });
    } catch (err) {
      setLastFailedQuestion(trimmed);
      setChatError(
        err instanceof ApiRequestError
          ? err.message
          : "Network or service error while contacting Evidence Intelligence.",
      );
    } finally {
      isSendingRef.current = false;
      setIsSending(false);
    }
  };

  const handleClearConversation = async () => {
    if (!selectedTxnId || isSending || isClearing || !canWrite) return;
    if (!conversationId || isNewThreadPending) {
      setMessages([]);
      setChatError(null);
      setLastFailedQuestion(null);
      return;
    }
    setIsClearing(true);
    setChatError(null);
    try {
      await clearAgentConversation(selectedTxnId, conversationId);
      const remaining = conversations.filter((c) => c.id !== conversationId);
      setConversations(remaining);
      const nextConv = remaining[0] ?? null;
      setConversationId(nextConv?.id ?? null);
      setMessages(nextConv?.messages ?? []);
      setIsNewThreadPending(false);
      setConfirmClearOpen(false);
    } catch (err) {
      setChatError(
        err instanceof ApiRequestError
          ? err.message
          : "Unable to clear this conversation right now.",
      );
    } finally {
      setIsClearing(false);
    }
  };

  const handleRegenerateForMessage = (assistantIdx: number) => {
    if (!canWrite || isSending || isSendingRef.current) return;
    for (let i = assistantIdx - 1; i >= 0; i--) {
      if (messages[i]?.role === "user" && messages[i]?.content.trim()) {
        void sendQuestion(messages[i]!.content, { forceRefresh: true });
        return;
      }
    }
  };

  const handleRunVerificationNow = async () => {
    if (!selectedTxnId || !canWrite || runningVerification) return;
    setRunningVerification(true);
    setVerificationFeedback(null);
    try {
      await runTransactionVerification(selectedTxnId);
      await loadTransactionIntelligence(selectedTxnId);
      setVerificationFeedback("Cross-document verification refreshed from latest records.");
    } catch (err) {
      setWorkspaceErrorStatus(err instanceof ApiRequestError ? err.status : null);
      setWorkspaceError(
        err instanceof ApiRequestError
          ? err.message
          : "Unable to run cross-document verification right now.",
      );
    } finally {
      setRunningVerification(false);
    }
  };

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void sendQuestion(questionInput);
  };

  const handleTextareaKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!isSending && questionInput.trim()) {
        void sendQuestion(questionInput);
      }
    }
  };

  const currentTxnOption = transactions.find((t) => t.id === selectedTxnId);

  // Merge dynamic backend contextual suggestions with static fallback starter cards
  const starterCardsToRender = useMemo(() => {
    if (suggestions.length === 0) return COPILOT_STARTER_CARDS;
    const iconByCat: Record<
      AgentSuggestionItem["category"],
      { Icon: typeof SearchCheck; accent: string; desc: string }
    > = {
      overview: {
        Icon: SearchCheck,
        accent: "text-[#2563EB] bg-[#2563EB]/10",
        desc: "Transaction status, totals & readiness summary",
      },
      missing: {
        Icon: FileSearch,
        accent: "text-[#D18A27] bg-[#FEF7EC]",
        desc: "Absent files, blank fields & buyer confirmations",
      },
      verification: {
        Icon: ShieldAlert,
        accent: "text-[#D64545] bg-[#FEF2F2]",
        desc: "Discrepancies, expected vs actual & root causes",
      },
      delivery: {
        Icon: GitCompareArrows,
        accent: "text-[#168C83] bg-[#E8F5F3]",
        desc: "Reconcile PO, Invoice, Challans & Buyer GRN",
      },
      correction: {
        Icon: ListChecks,
        accent: "text-[#7057D9] bg-[#F3F0FD]",
        desc: "Prioritized fixes & uncertain field reviews",
      },
    };
    return suggestions.map((s) => {
      const meta = iconByCat[s.category];
      return {
        id: s.id,
        label: s.label,
        description: meta.desc,
        question: s.question,
        Icon: meta.Icon,
        accent: meta.accent,
      };
    });
  }, [suggestions]);

  const extraBackendSuggestions = useMemo(() => {
    const starterLabels = new Set(starterCardsToRender.map((c) => c.label.toLowerCase()));
    return suggestions.filter((s) => !starterLabels.has(s.label.toLowerCase()));
  }, [suggestions, starterCardsToRender]);

  const renderCopilotChatPanel = () => (
    <>
      <Card
        className={`flex flex-col border-[#E2EAF3] bg-white ${isDrawer
          ? isConversationExpanded
            ? "shrink-0"
            : "min-h-0 flex-1 overflow-hidden"
          : ""
          }`}
      >
        <CardHeader className="shrink-0 border-b border-[#E2EAF3] bg-white pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-sm sm:text-base text-[#172B4D]">
                  PRAMAAN Evidence Intelligence
                </CardTitle>
                {summary?.transaction_code ? (
                  <Badge tone="blue">{summary.transaction_code}</Badge>
                ) : null}
                {summary ? <EvidenceStatusBadge summary={summary} /> : null}
              </div>
              <CardDescription className="text-xs text-[#64748B] truncate">
                {summary
                  ? `${summary.buyer_name} · Claimed ${formatCurrency(summary.claimed_amount, summary.currency)}`
                  : "Payment evidence and verification analyst"}
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {conversations.length > 0 ? (
                <select
                  aria-label="Conversation history"
                  value={isNewThreadPending ? "__new__" : (conversationId ?? "")}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "__new__") {
                      setIsNewThreadPending(true);
                      setMessages([]);
                      return;
                    }
                    const found = conversations.find((c) => c.id === val);
                    setIsNewThreadPending(false);
                    setConversationId(found?.id ?? null);
                    setMessages(found?.messages ?? []);
                  }}
                  className="h-8 rounded-lg border border-[#E2EAF3] bg-white px-2 text-xs font-semibold text-[#172B4D]"
                >
                  {isNewThreadPending ? <option value="__new__">New Conversation</option> : null}
                  {conversations.map((conv, idx) => (
                    <option key={conv.id} value={conv.id}>
                      Thread #{conversations.length - idx} ({conv.messages.length} msgs)
                    </option>
                  ))}
                </select>
              ) : null}
              {canWrite ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setIsNewThreadPending(true);
                    setMessages([]);
                    setChatError(null);
                    setLastFailedQuestion(null);
                  }}
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>New Thread</span>
                </Button>
              ) : null}
              {canWrite && (conversationId || messages.length > 0) ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isSending || isClearing}
                  onClick={() => {
                    if (!conversationId || isNewThreadPending) {
                      setMessages([]);
                      setChatError(null);
                      setLastFailedQuestion(null);
                      return;
                    }
                    setConfirmClearOpen(true);
                  }}
                  aria-label="Clear conversation"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isClearing ? "Clearing…" : "Clear"}</span>
                </Button>
              ) : null}
              {summary ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label="Refresh transaction intelligence"
                  onClick={() => void loadTransactionIntelligence(summary.transaction_id)}
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              ) : null}
            </div>
          </div>

          {/* Dynamic contextual suggestion chips when backend provides custom ones */}
          {extraBackendSuggestions.length > 0 ? (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {extraBackendSuggestions.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  disabled={isSending || !canWrite}
                  onClick={() => void sendQuestion(chip.question)}
                  className="rounded-full border border-[#DBEAFE] bg-[#EFF6FF] px-3 py-1 text-xs font-semibold text-[#2563EB] transition-colors hover:border-[#2563EB]/45 hover:bg-white disabled:opacity-50 cursor-pointer"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          ) : null}
        </CardHeader>

        <CardContent
          className={`relative flex flex-col justify-between gap-3 pt-4 ${isDrawer ? "min-h-0 flex-1 overflow-hidden" : ""
            }`}
        >
          {/* Zero-Evidence Honest Guidance Strip */}
          {summary && summary.documents_total === 0 ? (
            <div className="shrink-0">
              <AlertBanner
                tone="info"
                title="No supporting documents uploaded yet"
                description="Upload a Purchase Order, Tax Invoice, Delivery Challan, or Goods Receipt Note to run automated verification and document-level analysis."
                action={
                  <Link
                    to={`/transactions/${summary.transaction_id}`}
                    onClick={onNavigate}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#2563EB] px-2.5 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                  >
                    <Upload className="h-3 w-3" aria-hidden="true" />
                    <span>Upload Docs</span>
                  </Link>
                }
              />
            </div>
          ) : null}

          {/* Conversation History Area with dedicated top-right vertical expand/collapse control */}
          <div
            className={`relative flex flex-col rounded-xl border border-[#E2EAF3] bg-[#F5F9FE]/45 motion-safe:transition-[height,min-height,max-height] motion-safe:duration-200 ${isDrawer
              ? isConversationExpanded
                ? "h-[clamp(440px,66dvh,760px)] min-h-[420px] overflow-hidden"
                : "min-h-0 flex-1 overflow-hidden"
              : isConversationExpanded
                ? "h-[clamp(520px,76dvh,880px)] min-h-[520px] overflow-hidden"
                : "h-[clamp(320px,48dvh,500px)] min-h-[320px] overflow-hidden"
              }`}
          >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#E2EAF3] bg-white px-3 py-2">
              <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#64748B]">
                Conversation History{messages.length > 0 ? ` (${messages.length})` : ""}
              </span>
              <button
                type="button"
                onClick={() => setIsConversationExpanded((prev) => !prev)}
                aria-label={
                  isConversationExpanded ? "Collapse conversation" : "Expand conversation"
                }
                aria-pressed={isConversationExpanded}
                title={isConversationExpanded ? "Collapse conversation" : "Expand conversation"}
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#E2EAF3] bg-white px-2 text-[11px] font-semibold text-[#64748B] transition-colors hover:border-[#2563EB]/40 hover:bg-[#EDF5FC] hover:text-[#2563EB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] cursor-pointer"
              >
                {isConversationExpanded ? (
                  <Minimize2 className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
                )}
                <span>{isConversationExpanded ? "Collapse" : "Expand"}</span>
              </button>
            </div>

            <div
              ref={scrollContainerRef}
              onScroll={handleThreadScroll}
              className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain scroll-smooth p-3 sm:p-4"
            >
              {messages.length === 0 ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-[#E2EAF3] bg-[#F5F9FE] p-4 space-y-2">
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-[#DBEAFE] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#2563EB]">
                      <Info className="h-3 w-3 text-[#2563EB]" aria-hidden="true" />
                      <span>Evidence Analysis Ready</span>
                    </div>
                    <p className="text-sm font-medium leading-relaxed text-[#172B4D]">
                      Ask about {summary?.transaction_code ?? "this transaction"} to review missing documents, cross-document discrepancies, verification status, and recommended next actions.
                    </p>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {starterCardsToRender.map(({ id, label, description, question, Icon, accent }) => (
                      <button
                        key={id}
                        type="button"
                        disabled={isSending || !canWrite}
                        onClick={() => void sendQuestion(question)}
                        className="group flex items-start gap-3 rounded-xl border border-[#E2EAF3] bg-white p-3 text-left transition-all duration-150 hover:border-[#2563EB]/45 hover:bg-[#F5F9FE] disabled:opacity-50 cursor-pointer"
                      >
                        <span
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${accent}`}
                        >
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#172B4D] group-hover:text-[#2563EB]">
                            {label}
                          </p>
                          <p className="mt-0.5 text-[11px] leading-snug text-[#64748B]">
                            {description}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  {messages.map((msg, idx) => {
                    const isLatestAssistant =
                      msg.role === "assistant" &&
                      idx === messages.length - 1 &&
                      canWrite;
                    return (
                      <CopilotMessageCard
                        key={msg.id}
                        msg={msg}
                        onNavigate={onNavigate}
                        onRegenerate={
                          isLatestAssistant
                            ? () => handleRegenerateForMessage(idx)
                            : undefined
                        }
                        isRegenerating={isSending}
                      />
                    );
                  })}
                </>
              )}

              {isSending ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="rounded-2xl border border-[#DBEAFE] bg-[#F5F8FC] p-4 space-y-2.5"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#17243A]">
                    <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#2563EB]" aria-hidden="true" />
                    <span>
                      Analyzing transaction documents, verification findings, and readiness checks…
                    </span>
                  </div>
                  <Skeleton className="h-4 w-3/4 rounded" />
                  <Skeleton className="h-4 w-1/2 rounded" />
                </div>
              ) : null}

              <div ref={threadEndRef} />
            </div>
          </div>

          {showScrollToLatest ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={scrollToLatestMessage}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#DBEAFE] bg-[#EFF6FF] px-3 py-1 text-xs font-semibold text-[#2563EB] shadow-xs hover:bg-white cursor-pointer"
              >
                <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Scroll to latest</span>
              </button>
            </div>
          ) : null}

          <div
            className={`shrink-0 space-y-2.5 ${isDrawer && isConversationExpanded ? "sticky bottom-0 z-10 bg-white pt-1" : ""
              }`}
          >
            {chatError ? (
              <AlertBanner
                tone="error"
                title={(() => {
                  const lower = chatError.toLowerCase();
                  if (lower.includes("quota")) return "AI service quota exceeded";
                  if (lower.includes("rate limit")) return "AI service rate limit reached";
                  if (lower.includes("expired") || lower.includes("revoked") || lower.includes("invalid")) {
                    return "AI provider credentials invalid or expired";
                  }
                  if (lower.includes("timed out") || lower.includes("reach")) {
                    return "AI request timed out or interrupted";
                  }
                  if (lower.includes("unavailable") || lower.includes("not configured") || lower.includes("api key")) {
                    return "AI provider temporarily unavailable";
                  }
                  return "Unable to generate Evidence Intelligence response";
                })()}
                description={chatError}
                action={
                  lastFailedQuestion ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={isSending}
                      onClick={() => void sendQuestion(lastFailedQuestion)}
                    >
                      {isSending ? "Retrying…" : "Retry Question"}
                    </Button>
                  ) : undefined
                }
              />
            ) : null}

            {/* Follow-up prompt pills when conversation is active */}
            {messages.length > 0 && canWrite && suggestions.length > 0 ? (
              <div
                aria-label="Follow-up questions"
                className="flex flex-wrap items-center gap-1.5 border-t border-[#E2EAF3] pt-2.5"
              >
                {suggestions.slice(0, 3).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    disabled={isSending}
                    onClick={() => void sendQuestion(chip.question)}
                    className="rounded-full border border-[#DBEAFE] bg-[#EDF5FC] px-2.5 py-1 text-[11px] font-semibold text-[#2563EB] transition-colors hover:border-[#2563EB]/45 hover:bg-white disabled:opacity-50 cursor-pointer"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            ) : null}

            {/* Fixed Multi-line Input Box */}
            {canWrite ? (
              <form onSubmit={handleSubmit} className="shrink-0 space-y-2 border-t border-[#E2EAF3] pt-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <textarea
                    rows={2}
                    value={questionInput}
                    onChange={(e) => setQuestionInput(e.target.value)}
                    onKeyDown={handleTextareaKeyDown}
                    disabled={isSending}
                    maxLength={1500}
                    placeholder="Ask about missing documents, discrepancies, verification status, or next steps…"
                    aria-label="Ask Evidence Intelligence question"
                    className="max-h-32 min-h-11 flex-1 resize-y rounded-xl border border-[#E2EAF3] bg-white px-3.5 py-2.5 text-sm text-[#172B4D] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none focus:ring-3 focus:ring-[#2563EB]/15"
                  />
                  <Button
                    type="submit"
                    disabled={isSending || !questionInput.trim()}
                    className="sm:h-11"
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    <span>{isSending ? "Analyzing…" : "Analyze"}</span>
                  </Button>
                </div>
                <p className="text-[11px] text-[#64748B]">
                  Press <kbd className="rounded border border-[#E2EAF3] bg-[#F5F9FE] px-1 font-mono text-[10px]">Enter</kbd> to send, <kbd className="rounded border border-[#E2EAF3] bg-[#F5F9FE] px-1 font-mono text-[10px]">Shift+Enter</kbd> for a new line.
                </p>
              </form>
            ) : (
              <AlertBanner
                tone="info"
                title="Read-only workspace role"
                description="You can inspect evidence summaries and existing explanations. Owner or Admin access is required to submit new questions."
              />
            )}
          </div>
        </CardContent>
      </Card>

      <Modal
        open={confirmClearOpen}
        title="Clear this conversation?"
        description="This permanently removes the current conversation history for this transaction."
        onClose={() => {
          if (!isClearing) setConfirmClearOpen(false);
        }}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              autoFocus
              disabled={isClearing}
              onClick={() => setConfirmClearOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              loading={isClearing}
              onClick={() => void handleClearConversation()}
            >
              Confirm Clear
            </Button>
          </>
        }
      >
        <p className="text-xs leading-relaxed text-[#667085]">
          Transaction documents, extracted fields, and verification findings remain intact and can be queried again in a new thread.
        </p>
      </Modal>
    </>
  );

  const renderCategoryStatusBadge = (cat: AgentCategoryEvidenceStatus) => {
    if (cat.upload_status === "missing") return <Badge tone="violet">Missing</Badge>;
    if (cat.verification_status === "verified") return <Badge tone="success">Verified</Badge>;
    if (cat.verification_status === "mismatch") return <Badge tone="error">Discrepancy</Badge>;
    if (cat.verification_status === "attention") return <Badge tone="amber">Attention</Badge>;
    return <Badge tone="neutral">Uploaded</Badge>;
  };

  const renderFindingsAndRecommendations = (s: AgentSummaryResponse) => {
    const confirmedList = s.finding_interpretations.filter((f) => f.status === "fail");
    const potentialList = s.finding_interpretations.filter((f) => f.status !== "fail");
    const verifiedList = s.verified_findings ?? [];
    const allFindingsCount =
      confirmedList.length +
      potentialList.length +
      s.missing_evidence_items.length +
      verifiedList.length +
      s.uncertain_fields.length;

    const showConfirmed = activeTab === "all" || activeTab === "confirmed";
    const showPotential = activeTab === "all" || activeTab === "potential";
    const showMissing = activeTab === "all" || activeTab === "missing";
    const showVerified = activeTab === "all" || activeTab === "verified";
    const showUncertain = activeTab === "all" || activeTab === "uncertain";

    const renderFindingRow = (
      f: AgentSummaryResponse["finding_interpretations"][number],
      tone: "red" | "amber" | "success",
      badgeText: string,
    ) => {
      const key = `${f.rule_code}-${f.status}`;
      const isOpen = Boolean(expandedFindingKeys[key]);
      return (
        <div key={key} className="rounded-xl border border-[#E3E8EF] bg-white p-3.5 space-y-2 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone={tone}>{badgeText}</Badge>
                <span className="rounded bg-[#F8FAFC] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#667085] border border-[#E3E8EF]">
                  {f.severity}
                </span>
              </div>
              <p className="font-bold text-[#17243A] pt-1">{f.title}</p>
            </div>
            <button
              type="button"
              onClick={() =>
                setExpandedFindingKeys((prev) => ({ ...prev, [key]: !prev[key] }))
              }
              aria-expanded={isOpen}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E3E8EF] bg-[#F8FAFC] px-2 py-1 text-[11px] font-semibold text-[#142B55] hover:bg-white cursor-pointer"
            >
              <span>{isOpen ? "Hide details" : "Inspect details"}</span>
              {isOpen ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
          <p className="text-[#475569]">{f.what_was_detected}</p>
          {f.expected_value || f.actual_value ? (
            <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F8FAFC] p-2 text-[11px]">
              <div>
                Expected: <strong className="text-[#17243A] tabular-nums">{f.expected_value ?? "—"}</strong>
              </div>
              <div>
                Actual: <strong className="text-[#17243A] tabular-nums">{f.actual_value ?? "—"}</strong>
              </div>
            </div>
          ) : null}
          {isOpen ? (
            <div className="space-y-1.5 border-t border-[#E3E8EF] pt-2">
              <p className="text-[11px] text-[#667085]">
                <strong className="text-[#142B55]">Why it matters:</strong> {f.why_it_matters}
              </p>
              <p className="text-[11px] text-[#0F6E67]">
                <strong>Recommended action:</strong> {f.recommended_next_step}
              </p>
              <AgentSourceCitations citations={f.citations} />
            </div>
          ) : null}
        </div>
      );
    };

    const tabs: Array<{ key: IntelligenceTab; label: string; count: number }> = [
      { key: "all", label: "All Findings", count: allFindingsCount },
      { key: "missing", label: "Missing Evidence", count: s.missing_evidence_items.length },
      { key: "verified", label: "Verified", count: verifiedList.length },
      { key: "potential", label: "Potential Mismatches", count: potentialList.length },
      { key: "confirmed", label: "Confirmed Discrepancies", count: confirmedList.length },
      {
        key: "uncertain",
        label: "Uncertain Extractions",
        count: s.uncertain_fields.length + s.human_corrected_fields.length,
      },
    ];

    return (
      <Card>
        <CardHeader className="border-b border-[#E2EAF3] pb-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm sm:text-base">Findings &amp; Recommendations</CardTitle>
              <CardDescription className="text-xs">
                Deterministic cross-document checks, missing proof, and uncertain OCR fields
              </CardDescription>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${activeTab === tab.key
                  ? "bg-[#2563EB] text-white"
                  : "bg-[#EDF5FC] text-[#475569] hover:bg-[#DBEAFE]/70 hover:text-[#172B4D]"
                  }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 text-[10px] tabular-nums ${activeTab === tab.key ? "bg-white/20 text-white" : "bg-white text-[#64748B]"
                    }`}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>
        </CardHeader>

        <CardContent className="max-h-[48vh] space-y-3 overflow-y-auto pt-4">
          {showConfirmed &&
            confirmedList.map((f) => renderFindingRow(f, "red", "Confirmed Discrepancy"))}
          {showPotential &&
            potentialList.map((f) => renderFindingRow(f, "amber", "Potential Mismatch"))}
          {showMissing &&
            s.missing_evidence_items.map((item) => (
              <div
                key={item.issue_key}
                className="rounded-xl border border-[#E2EAF3] bg-[#F5F9FE] p-3.5 space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#172B4D]">{item.title}</span>
                  <Badge tone="blue">Missing Evidence</Badge>
                </div>
                <p className="text-[#475569]">{item.missing_or_incomplete}</p>
                <p className="text-[11px] text-[#64748B]">{item.why_required}</p>
                <p className="text-[11px] font-semibold text-[#2563EB]">
                  Action: {item.suggested_action}
                </p>
                <AgentSourceCitations citations={item.citations} />
              </div>
            ))}
          {showVerified &&
            verifiedList.map((f) => renderFindingRow(f, "success", "Verified"))}
          {showUncertain && (
            <>
              {s.uncertain_fields.map((u) => (
                <div
                  key={`${u.document_id}-${u.field_key}`}
                  className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB]/60 p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#B45309]">
                      <AlertTriangle className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
                      {u.field_label}
                    </span>
                    <span className="font-mono text-[11px] text-[#B45309]">
                      {typeof u.confidence === "number"
                        ? `${Math.round(u.confidence * 100)}% conf`
                        : "Uncertain"}
                    </span>
                  </div>
                  <p className="text-[#17243A]">
                    Value: <strong>{u.extracted_value ?? "null"}</strong>
                  </p>
                  <Link
                    to={u.target_url}
                    onClick={onNavigate}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] hover:underline"
                  >
                    <FileText className="h-3 w-3" aria-hidden="true" />
                    <span>
                      {u.document_name}
                      {u.source_page ? ` · Page ${u.source_page}` : ""}
                    </span>
                  </Link>
                </div>
              ))}
              {s.human_corrected_fields.map((c, idx) => (
                <div
                  key={`${c.document_id}-${c.field_label}-${idx}`}
                  className="rounded-xl border border-[#168C83]/30 bg-[#168C83]/5 p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#0F6E67]">{c.field_label}</span>
                    <Badge tone="teal">Human Corrected</Badge>
                  </div>
                  <p className="text-[#17243A]">
                    Verified: <strong>{c.corrected_value ?? "null"}</strong>{" "}
                    <span className="text-[#667085]">
                      (AI original: {c.original_ai_value ?? "null"})
                    </span>
                  </p>
                  <Link
                    to={c.target_url}
                    onClick={onNavigate}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] hover:underline"
                  >
                    <span>
                      {c.document_name}
                      {c.source_page ? ` · Page ${c.source_page}` : ""}
                    </span>
                  </Link>
                </div>
              ))}
            </>
          )}
          {allFindingsCount === 0 ? (
            <EmptyState
              compact
              icon={ShieldCheck}
              title="No findings available yet"
              description="Upload documents and run Cross-Document Verification to inspect category checks."
            />
          ) : null}
        </CardContent>
      </Card>
    );
  };

  const renderInspectorAndBrief = (s: AgentSummaryResponse) => {
    const primaryReviewDoc = s.documents[0];
    const hasMissingCats = (s.category_statuses ?? []).some((c) => c.upload_status === "missing");

    return (
      <div className="space-y-4">
        {/* C. Evidence Intelligence Panel (4 Core Categories + Quantity Snapshot) */}
        <Card>
          <CardHeader className="border-b border-[#E3E8EF] pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge tone="navy">Evidence Intelligence Panel</Badge>
              {s.evidence_brief.quantity_reconciliation.delivery_gap &&
                Number(s.evidence_brief.quantity_reconciliation.delivery_gap) > 0 ? (
                <Badge tone="amber">
                  {s.evidence_brief.quantity_reconciliation.delivery_gap} Unit(s) Unaccounted
                </Badge>
              ) : null}
            </div>
            <CardTitle className="mt-1 text-sm sm:text-base">{s.evidence_brief.headline}</CardTitle>
          </CardHeader>

          <CardContent className="space-y-3.5 pt-4 text-xs">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-lg border border-[#E3E8EF] bg-[#F8FAFC] px-3 py-2">
                <span className="block text-[10px] font-bold uppercase text-[#667085]">
                  PO Ordered
                </span>
                <span className="font-extrabold text-[#142B55] tabular-nums">
                  {s.evidence_brief.quantity_reconciliation.ordered_total ?? "Missing"}
                </span>
              </div>
              <div className="rounded-lg border border-[#E3E8EF] bg-[#F8FAFC] px-3 py-2">
                <span className="block text-[10px] font-bold uppercase text-[#667085]">
                  Invoice Billed
                </span>
                <span className="font-extrabold text-[#17243A] tabular-nums">
                  {s.evidence_brief.quantity_reconciliation.invoiced_total ?? "Missing"}
                </span>
              </div>
              <div className="rounded-lg border border-[#E3E8EF] bg-[#F8FAFC] px-3 py-2">
                <span className="block text-[10px] font-bold uppercase text-[#667085]">
                  Challans Dispatched
                </span>
                <span className="font-extrabold text-[#17243A] tabular-nums">
                  {s.evidence_brief.quantity_reconciliation.delivered_total ?? "Missing"}
                </span>
              </div>
              <div className="rounded-lg border border-[#E3E8EF] bg-[#F8FAFC] px-3 py-2">
                <span className="block text-[10px] font-bold uppercase text-[#667085]">
                  GRN Received
                </span>
                <span className="font-extrabold text-[#17243A] tabular-nums">
                  {s.evidence_brief.quantity_reconciliation.received_total ?? "Missing"}
                </span>
              </div>
            </div>

            {(s.category_statuses ?? []).length > 0 ? (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {(s.category_statuses ?? []).map((cat) => (
                  <div
                    key={cat.category}
                    className="rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#142B55]">{cat.label}</span>
                      {renderCategoryStatusBadge(cat)}
                    </div>
                    <p className="text-[11px] text-[#667085]">
                      {cat.upload_status === "uploaded"
                        ? `${cat.document_count} file(s) · Extraction: ${cat.extraction_status ?? "pending"}`
                        : "Not uploaded yet"}
                    </p>
                    {cat.document_number || cat.total_amount || cat.total_quantity ? (
                      <p className="text-[11px] font-medium text-[#17243A] tabular-nums">
                        {cat.document_number ? `Ref ${cat.document_number}` : ""}
                        {cat.total_amount ? ` · ${s.currency} ${cat.total_amount}` : ""}
                        {cat.total_quantity ? ` · Qty ${cat.total_quantity}` : ""}
                      </p>
                    ) : null}
                    {cat.outstanding_issues.length > 0 ? (
                      <p className="text-[11px] text-[#B45309] line-clamp-2">
                        {cat.outstanding_issues[0]}
                      </p>
                    ) : null}
                    <div className="pt-0.5">
                      <Link
                        to={cat.review_url ?? cat.upload_url}
                        onClick={onNavigate}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] hover:underline"
                      >
                        <span>{cat.review_url ? "Review Extraction" : "Upload Document"}</span>
                        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>

        {/* E. Action Center */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm">
              <CheckCircle2 className="h-4 w-4 text-[#168C83]" aria-hidden="true" />
              <span>Action Center</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {verificationFeedback ? (
              <AlertBanner tone="success" title={verificationFeedback} />
            ) : null}
            <div className="flex flex-wrap gap-2">
              {hasMissingCats ? (
                <Link
                  to={`/transactions/${s.transaction_id}`}
                  onClick={onNavigate}
                  className="inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Upload Missing Document</span>
                </Link>
              ) : null}
              <Link
                to={`/transactions/${s.transaction_id}`}
                onClick={onNavigate}
                className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[#E2EAF3] bg-white px-3 text-xs font-semibold text-[#172B4D] hover:bg-[#EDF5FC]"
              >
                <FolderKanban className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Open Transaction</span>
              </Link>
              {primaryReviewDoc ? (
                <Link
                  to={primaryReviewDoc.review_url}
                  onClick={onNavigate}
                  className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[#E2EAF3] bg-white px-3 text-xs font-semibold text-[#172B4D] hover:bg-[#EDF5FC]"
                >
                  <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Review Extraction</span>
                </Link>
              ) : null}
              {canWrite ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={runningVerification || s.documents_total === 0}
                  onClick={() => void handleRunVerificationNow()}
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{runningVerification ? "Verifying…" : "Run Verification"}</span>
                </Button>
              ) : null}
              <Link
                to={`/reports/${s.transaction_id}`}
                onClick={onNavigate}
                className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[#E3E8EF] bg-white px-3 text-xs font-semibold text-[#2563EB] hover:bg-[#EFF6FF]"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>View Evidence Report</span>
              </Link>
            </div>

            {s.recommended_actions.slice(0, 3).map((act, idx) => (
              <div
                key={idx}
                className="flex items-start justify-between gap-3 rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5">
                    <Badge tone={act.priority === "high" ? "red" : "amber"}>
                      {act.priority.toUpperCase()}
                    </Badge>
                    <span className="text-xs font-bold text-[#17243A]">{act.title}</span>
                  </div>
                  <p className="text-[11px] text-[#667085]">{act.reason}</p>
                </div>
                <Link
                  to={act.target_url}
                  onClick={onNavigate}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E3E8EF] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#2563EB] hover:bg-[#EFF6FF]"
                >
                  <span>{act.target_label}</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </Link>
              </div>
            ))}
          </CardContent>
        </Card>

        {isDrawer ? renderFindingsAndRecommendations(s) : null}
      </div>
    );
  };

  // Streamlined Drawer Layout
  if (isDrawer) {
    return (
      <div
        className={`flex min-h-0 flex-1 flex-col gap-3 ${isConversationExpanded ? "overflow-y-auto pr-0.5" : ""
          }`}
      >
        {/* Compact Transaction Selector + Mode Toggle */}
        <div className="shrink-0 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="copilot-drawer-txn-select" className="visually-hidden">
              Select claim transaction
            </label>
            <select
              id="copilot-drawer-txn-select"
              value={selectedTxnId}
              disabled={loadingTxns || transactions.length === 0}
              onChange={(e) => handleSelectTransaction(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-xl border border-[#E3E8EF] bg-white px-3 text-xs font-semibold text-[#17243A] focus:border-[#2563EB] focus:outline-none"
            >
              {transactions.length === 0 ? (
                <option value="">No transactions in workspace</option>
              ) : !selectedTxnId ? (
                <option value="">Select a transaction…</option>
              ) : null}
              {transactions.map((txn) => (
                <option key={txn.id} value={txn.id}>
                  {txn.transaction_code} — {txn.buyer_name} ({formatCurrency(txn.claimed_amount, txn.currency)})
                </option>
              ))}
            </select>

            {selectedTxnId ? (
              <Link
                to={`/evidence-intelligence/${selectedTxnId}`}
                onClick={onNavigate}
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border border-[#E3E8EF] bg-white px-3 text-xs font-semibold text-[#142B55] hover:bg-[#F5F7FA]"
              >
                <span>Full View</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            ) : null}
          </div>

          {summary ? (
            <div className="rounded-xl border border-[#E3E8EF] bg-white px-3.5 py-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-[#142B55]">
                      {summary.transaction_code}
                    </span>
                    <span className="truncate font-semibold text-[#17243A]">
                      {summary.buyer_name}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#667085] tabular-nums">
                    Claimed{" "}
                    <strong className="text-[#17243A]">
                      {formatCurrency(summary.claimed_amount, summary.currency)}
                    </strong>{" "}
                    · {summary.documents_total} docs · {summary.open_findings_count} open findings
                  </p>
                </div>
                <EvidenceStatusBadge summary={summary} />
              </div>
            </div>
          ) : null}

          {summary ? (
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#E3E8EF] bg-white p-1">
              <button
                type="button"
                onClick={() => setDrawerTab("chat")}
                className={`rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${drawerTab === "chat"
                  ? "bg-[#2563EB] text-white"
                  : "text-[#64748B] hover:text-[#172B4D]"
                  }`}
              >
                Case Analysis
              </button>
              <button
                type="button"
                onClick={() => setDrawerTab("brief")}
                className={`rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${drawerTab === "brief"
                  ? "bg-[#2563EB] text-white"
                  : "text-[#64748B] hover:text-[#172B4D]"
                  }`}
              >
                Summary &amp; Gaps ({summary.open_findings_count + summary.missing_evidence_items.length})
              </button>
            </div>
          ) : null}
        </div>

        {workspaceError ? (
          <AlertBanner
            tone="error"
            title="Unable to load Evidence Intelligence"
            description={
              workspaceErrorStatus === 401
                ? "Your workspace session has expired or needs re-authentication. Sign in again to continue."
                : workspaceError
            }
            action={
              workspaceErrorStatus === 401 ? (
                <Link
                  to="/login"
                  onClick={onNavigate}
                  className="inline-flex h-8.5 items-center rounded-lg bg-[#2563EB] px-3 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                >
                  Sign In
                </Link>
              ) : selectedTxnId ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void loadTransactionIntelligence(selectedTxnId)}
                >
                  Retry
                </Button>
              ) : undefined
            }
          />
        ) : null}

        {!loadingTxns && transactions.length === 0 ? (
          <EmptyState
            icon={FolderKanban}
            title="No transaction selected"
            description="Create a payment claim transaction and upload supporting documents before launching Evidence Intelligence."
            action={
              <Link
                to="/transactions/new"
                onClick={onNavigate}
                className="inline-flex h-9.5 items-center justify-center rounded-lg bg-[#2563EB] px-4 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
              >
                Create First Transaction
              </Link>
            }
          />
        ) : !selectedTxnId ? (
          <EmptyState
            icon={Info}
            title="Choose a claim transaction above"
            description="Pick any transaction from the selector above to inspect its evidence summary, gaps, and ask questions."
          />
        ) : loadingWorkspace || !summary ? (
          <Skeleton className="h-64 w-full rounded-2xl" />
        ) : (
          <>
            {summary.verification_is_stale ? (
              <AlertBanner
                tone="warning"
                title="Verification results are stale"
                description="Re-run verification before relying on prior findings."
                action={
                  <Link
                    to={`/transactions/${summary.transaction_id}`}
                    onClick={onNavigate}
                    className="inline-flex h-8 items-center rounded-lg bg-[#2563EB] px-2.5 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                  >
                    Re-run
                  </Link>
                }
              />
            ) : null}

            {drawerTab === "chat" ? (
              renderCopilotChatPanel()
            ) : (
              <div className="min-h-0 flex-1 overflow-y-auto pr-1">
                {renderInspectorAndBrief(summary)}
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  // Full Desktop / Tablet / Mobile Page Workspace
  return (
    <div className="space-y-6">
      {/* A. Page Header & Transaction Selector */}
      <div className="rounded-2xl border border-[#E2EAF3] bg-white p-5 sm:p-6 shadow-[0_1px_3px_rgba(23,43,77,0.04)]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#DBEAFE] bg-[#EDF5FC] text-[#2563EB]">
              <ProductIcon name="intelligence" className="h-[22px] w-[22px]" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-[-0.02em] text-[#172B4D]">
                  PRAMAAN Evidence Intelligence
                </h1>
                {currentTxnOption ? <TransactionStatusBadge status={currentTxnOption.status} /> : null}
              </div>
              <p className="max-w-2xl text-sm text-[#64748B]">
                Review verification findings, missing documents, and cross-document discrepancies for each claim.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <label
                htmlFor="agent-txn-select"
                className="block text-[11px] font-bold uppercase tracking-wider text-[#64748B]"
              >
                Active Claim Case
              </label>
              <select
                id="agent-txn-select"
                value={selectedTxnId}
                disabled={loadingTxns || transactions.length === 0}
                onChange={(e) => handleSelectTransaction(e.target.value)}
                className="h-10 w-full max-w-full rounded-lg border border-[#E2EAF3] bg-white px-3 text-xs font-semibold text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-3 focus:ring-[#2563EB]/15 sm:w-auto sm:min-w-[260px]"
              >
                {transactions.length === 0 ? (
                  <option value="">No transactions in workspace</option>
                ) : (
                  transactions.map((txn) => (
                    <option key={txn.id} value={txn.id}>
                      {txn.transaction_code} — {txn.title} ({txn.buyer_name})
                    </option>
                  ))
                )}
              </select>
            </div>
            {selectedTxnId ? (
              <Link
                to={`/transactions/${selectedTxnId}`}
                className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-[#E2EAF3] bg-white px-3.5 text-xs font-semibold text-[#172B4D] hover:bg-[#EDF5FC] hover:text-[#2563EB] sm:w-auto sm:self-end"
              >
                <span>Open Case</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        </div>
      </div>

      {workspaceError ? (
        <AlertBanner
          tone="error"
          title="Unable to load Evidence Intelligence"
          description={
            workspaceErrorStatus === 401
              ? "Your workspace session has expired or needs re-authentication. Sign in again to continue."
              : workspaceError
          }
          action={
            workspaceErrorStatus === 401 ? (
              <Link
                to="/login"
                className="inline-flex h-8.5 items-center rounded-lg bg-[#2563EB] px-3 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
              >
                Sign In
              </Link>
            ) : selectedTxnId ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void loadTransactionIntelligence(selectedTxnId)}
              >
                Retry
              </Button>
            ) : undefined
          }
        />
      ) : null}

      {!loadingTxns && transactions.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="No transaction selected"
          description="Create a payment claim transaction and upload supporting documents before launching Evidence Intelligence."
          action={
            <Link
              to="/transactions/new"
              className="inline-flex h-9.5 items-center justify-center rounded-lg bg-[#2563EB] px-4 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
            >
              Create First Transaction
            </Link>
          }
        />
      ) : loadingWorkspace || !summary ? (
        <div className="grid gap-5 lg:grid-cols-12">
          <Skeleton className="h-64 rounded-2xl lg:col-span-5" />
          <Skeleton className="h-64 rounded-2xl lg:col-span-7" />
        </div>
      ) : (
        <>
          {summary.verification_is_stale ? (
            <AlertBanner
              tone="warning"
              title="Verification results are stale"
              description="Transaction documents, extractions, or human corrections changed since the last verification run. Re-run Cross-Document Verification before relying on prior findings."
              action={
                <Link
                  to={`/transactions/${summary.transaction_id}`}
                  className="inline-flex h-8.5 items-center rounded-lg bg-[#2563EB] px-3 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                >
                  Re-run Verification
                </Link>
              }
            />
          ) : null}

          {summary.documents_processing_count > 0 ? (
            <AlertBanner
              tone="info"
              title={`${summary.documents_processing_count} document(s) currently processing`}
              description="Extraction results for in-progress files will be included once processing finishes."
            />
          ) : null}

          {/* B. Context Overview Cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardContent className="space-y-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                  Claim Context
                </span>
                <p className="text-lg font-extrabold text-[#172B4D] tabular-nums">
                  {formatCurrency(summary.claimed_amount, summary.currency)}
                </p>
                <p className="truncate text-xs text-[#64748B]">
                  Buyer: <span className="font-semibold text-[#172B4D]">{summary.buyer_name}</span>
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="space-y-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                  Evidence Documents
                </span>
                <p className="text-lg font-extrabold text-[#172B4D] tabular-nums">
                  {summary.documents_total} attached
                </p>
                <p className="text-xs text-[#667085]">
                  {summary.documents_failed_count > 0
                    ? `${summary.documents_failed_count} failed extraction`
                    : `${summary.missing_evidence_items.length} evidence gap(s)`}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="space-y-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                  Evidence Status
                </span>
                <div className="pt-0.5">
                  <EvidenceStatusBadge summary={summary} />
                </div>
                <p className="text-xs text-[#667085]">
                  {summary.has_verification_run
                    ? `${summary.open_findings_count} open finding(s)`
                    : "Run cross-document verification first"}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="space-y-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                  Human Review &amp; Overrides
                </span>
                <p className="text-lg font-extrabold text-[#17243A] tabular-nums">
                  {summary.uncertain_fields.length} uncertain
                </p>
                <p className="text-xs text-[#667085]">
                  {summary.human_corrected_fields.length} human-corrected field(s)
                </p>
              </CardContent>
            </Card>
          </div>

          {/* C. Main Split Workspace + D. Findings & Recommendations */}
          <div className="grid gap-5 lg:grid-cols-12">
            <div className="lg:col-span-7">{renderCopilotChatPanel()}</div>
            <div className="lg:col-span-5">{renderInspectorAndBrief(summary)}</div>
          </div>

          {renderFindingsAndRecommendations(summary)}
        </>
      )}
    </div>
  );
}
