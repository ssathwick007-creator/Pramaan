import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileSearch,
  GitCompareArrows,
  HelpCircle,
  Link2,
  Network,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Skeleton,
  type BadgeTone,
} from "@/components/ui";
import { ApiRequestError, getTransactionEvidenceMap } from "@/lib/api";
import { formatCurrency, formatDate } from "@/lib/formatters";
import type {
  EvidenceMapEdge,
  EvidenceMapNode,
  EvidenceRelationshipMapResponse,
} from "@/types/api";

export interface EvidenceRelationshipMapProps {
  transactionId: string;
  refreshTrigger?: number;
  onComparePair?: (leftDocId: string, rightDocId: string) => void;
}

function statusBadgeMeta(
  status: string,
): { tone: BadgeTone; label: string; borderClass: string; bgClass: string } {
  switch (status) {
    case "verified":
      return {
        tone: "teal",
        label: "Verified",
        borderClass: "border-[#0F9F9A]/45",
        bgClass: "bg-[#E6F7F6]/60",
      };
    case "mismatch":
      return {
        tone: "red",
        label: "Mismatch",
        borderClass: "border-[#FECACA]",
        bgClass: "bg-[#FEF2F2]/75",
      };
    case "warning":
      return {
        tone: "amber",
        label: "Attention",
        borderClass: "border-[#FDE68A]",
        bgClass: "bg-[#FFFBEB]/75",
      };
    case "missing":
      return {
        tone: "neutral",
        label: "Missing",
        borderClass: "border-dashed border-[#CBD5E1]",
        bgClass: "bg-[#F8FAFC]",
      };
    case "unextracted":
      return {
        tone: "violet",
        label: "Not Extracted",
        borderClass: "border-[#C7D2FE]",
        bgClass: "bg-[#EEF2FF]/60",
      };
    default:
      return {
        tone: "blue",
        label: "Unverified",
        borderClass: "border-[#BFDBFE]",
        bgClass: "bg-[#EFF6FF]/65",
      };
  }
}

function StatusGlyph({ status }: { status: string }) {
  switch (status) {
    case "verified":
      return <CheckCircle2 className="h-4 w-4 text-[#0D8A85]" aria-hidden="true" />;
    case "mismatch":
      return <XCircle className="h-4 w-4 text-[#DC2626]" aria-hidden="true" />;
    case "warning":
      return <AlertTriangle className="h-4 w-4 text-[#D97706]" aria-hidden="true" />;
    case "missing":
      return <HelpCircle className="h-4 w-4 text-[#64748B]" aria-hidden="true" />;
    default:
      return <Clock className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />;
  }
}

export function EvidenceRelationshipMap({
  transactionId,
  refreshTrigger = 0,
  onComparePair,
}: EvidenceRelationshipMapProps) {
  const [data, setData] = useState<EvidenceRelationshipMapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selection, setSelection] = useState<
    { kind: "node"; key: string } | { kind: "edge"; key: string } | null
  >(null);

  const loadMap = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getTransactionEvidenceMap(transactionId);
      setData(res);
      setSelection((prev) => {
        if (prev) return prev;
        const issueEdge = res.edges.find(
          (e) => e.status === "mismatch" || e.status === "warning",
        );
        if (issueEdge) return { kind: "edge", key: issueEdge.edge_id };
        return res.nodes[0] ? { kind: "node", key: res.nodes[0].stage_key } : null;
      });
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : "Unable to build evidence relationship map.",
      );
    } finally {
      setLoading(false);
    }
  }, [transactionId]);

  useEffect(() => {
    void loadMap();
  }, [loadMap, refreshTrigger]);

  const selectedNode: EvidenceMapNode | null =
    selection?.kind === "node" && data
      ? data.nodes.find((n) => n.stage_key === selection.key) ?? null
      : null;

  const selectedEdge: EvidenceMapEdge | null =
    selection?.kind === "edge" && data
      ? data.edges.find((e) => e.edge_id === selection.key) ?? null
      : null;

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="flex items-center gap-2">
              <Network className="h-4.5 w-4.5 text-[#2563EB]" aria-hidden="true" />
              <span>Interactive Evidence Relationship Map</span>
            </CardTitle>
            {data?.verification_is_stale ? (
              <Badge tone="amber">Stale Verification</Badge>
            ) : null}
          </div>
          <CardDescription>
            {data?.summary_headline ??
              "Visual chain linking Purchase Order, Tax Invoice, Delivery Challans, and Goods Receipt Note."}
          </CardDescription>
        </div>

        {data ? (
          <Badge tone="navy" className="tabular-nums shrink-0">
            Claim: {formatCurrency(data.claimed_amount, data.currency)}
          </Badge>
        ) : null}
      </CardHeader>

      <CardContent className="space-y-5">
        {loading ? (
          <div className="grid gap-3 md:grid-cols-4">
            <Skeleton className="h-32 rounded-xl" />
            <Skeleton className="h-32 rounded-xl" />
            <Skeleton className="h-32 rounded-xl" />
            <Skeleton className="h-32 rounded-xl" />
          </div>
        ) : error ? (
          <AlertBanner
            tone="error"
            title="Could not load relationship map"
            description={error}
            action={
              <Button type="button" variant="secondary" size="sm" onClick={() => void loadMap()}>
                Retry
              </Button>
            }
          />
        ) : data ? (
          <>
            {/* Interactive 4-Stage Chain */}
            <div
              className="flex flex-col gap-3 lg:flex-row lg:items-stretch lg:gap-2"
              role="region"
              aria-label="Document relationship chain"
            >
              {data.nodes.map((node, idx) => {
                const nodeMeta = statusBadgeMeta(node.status);
                const isSelected =
                  selection?.kind === "node" && selection.key === node.stage_key;
                const nextEdge = data.edges[idx];
                const edgeMeta = nextEdge ? statusBadgeMeta(nextEdge.status) : null;
                const edgeSelected =
                  nextEdge &&
                  selection?.kind === "edge" &&
                  selection.key === nextEdge.edge_id;

                return (
                  <div
                    key={node.stage_key}
                    className="flex flex-col gap-2 lg:flex-1 lg:flex-row lg:items-center"
                  >
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setSelection({ kind: "node", key: node.stage_key })}
                      className={`w-full flex-1 rounded-xl border p-3.5 text-left transition-all cursor-pointer ${nodeMeta.borderClass} ${nodeMeta.bgClass} ${
                        isSelected
                          ? "ring-2 ring-[#2563EB] shadow-sm"
                          : "hover:border-[#2563EB]/60"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-[#172B4D]">
                          {node.label}
                        </span>
                        <StatusGlyph status={node.status} />
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <Badge tone={nodeMeta.tone}>{nodeMeta.label}</Badge>
                        <span className="text-[11px] font-medium text-[#64748B] tabular-nums">
                          {node.document_count} file{node.document_count === 1 ? "" : "s"}
                        </span>
                      </div>
                      <p className="mt-2 truncate font-mono text-[11px] font-semibold text-[#172B4D]">
                        {node.document_number ??
                          (node.document_count === 0 ? "Not attached" : "Number pending")}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-[#64748B] tabular-nums">
                        {node.grand_total
                          ? `Total: ${node.grand_total}`
                          : `${node.line_item_count} line item(s)`}
                      </p>
                    </button>

                    {nextEdge && edgeMeta ? (
                      <button
                        type="button"
                        aria-pressed={Boolean(edgeSelected)}
                        title={nextEdge.comparison_summary}
                        onClick={() =>
                          setSelection({ kind: "edge", key: nextEdge.edge_id })
                        }
                        className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-all cursor-pointer lg:flex-col lg:px-2 lg:py-2 ${edgeMeta.borderClass} bg-white ${
                          edgeSelected
                            ? "ring-2 ring-[#2563EB] text-[#2563EB]"
                            : "text-[#475569] hover:border-[#2563EB]"
                        }`}
                      >
                        <div className="flex items-center gap-1">
                          <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <ArrowRight className="h-3 w-3 hidden lg:inline" aria-hidden="true" />
                        </div>
                        <span className="whitespace-nowrap">{edgeMeta.label}</span>
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>

            {/* Invoice -> Claim Ledger Footer Link Pill */}
            {(() => {
              const ledgerEdge = data.edges[3];
              if (!ledgerEdge) return null;
              return (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2EAF3] bg-[#F5F9FE]/80 px-3.5 py-2.5">
                  <div className="flex items-center gap-2 text-xs text-[#172B4D]">
                    <StatusGlyph status={ledgerEdge.status} />
                    <span className="font-bold">{ledgerEdge.label}:</span>
                    <span className="text-[#475569]">{ledgerEdge.comparison_summary}</span>
                  </div>
                  <button
                    type="button"
                    aria-pressed={
                      selection?.kind === "edge" && selection.key === ledgerEdge.edge_id
                    }
                    onClick={() =>
                      setSelection({ kind: "edge", key: ledgerEdge.edge_id })
                    }
                    className="text-xs font-bold text-[#2563EB] hover:underline cursor-pointer"
                  >
                    Inspect Ledger Link
                  </button>
                </div>
              );
            })()}

            {/* Selected Node or Edge Detail Inspector */}
            {selectedNode ? (
              <div className="rounded-xl border border-[#E2EAF3] bg-[#F8FAFC] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-extrabold text-[#172B4D]">
                      {selectedNode.label} Stage Details
                    </span>
                    <Badge tone={statusBadgeMeta(selectedNode.status).tone}>
                      {statusBadgeMeta(selectedNode.status).label}
                    </Badge>
                    {selectedNode.open_issues_count > 0 ? (
                      <Badge tone="red">
                        {selectedNode.open_issues_count} open finding(s)
                      </Badge>
                    ) : null}
                  </div>
                  {selectedNode.documents[0] ? (
                    <Link
                      to={`/documents/${selectedNode.documents[0].document_id}/review`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                    >
                      <FileSearch className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Open Extraction Review</span>
                    </Link>
                  ) : null}
                </div>

                {selectedNode.document_count === 0 ? (
                  <p className="text-xs text-[#64748B]">
                    No {selectedNode.label} document has been uploaded yet. Attach it in the
                    Transaction Evidence Vault below to complete this link.
                  </p>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                    <div className="rounded-lg border border-[#E2EAF3] bg-white p-2.5">
                      <p className="text-[11px] text-[#64748B]">Document Number</p>
                      <p className="mt-0.5 font-mono font-bold text-[#172B4D]">
                        {selectedNode.document_number ?? "Not extracted"}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[#E2EAF3] bg-white p-2.5">
                      <p className="text-[11px] text-[#64748B]">Document Date</p>
                      <p className="mt-0.5 font-semibold text-[#172B4D]">
                        {formatDate(selectedNode.document_date)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[#E2EAF3] bg-white p-2.5">
                      <p className="text-[11px] text-[#64748B]">Extracted Grand Total</p>
                      <p className="mt-0.5 font-bold text-[#172B4D] tabular-nums">
                        {selectedNode.grand_total ?? "Not extracted"}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[#E2EAF3] bg-white p-2.5">
                      <p className="text-[11px] text-[#64748B]">Attached Files</p>
                      <p className="mt-0.5 font-semibold text-[#172B4D]">
                        {selectedNode.documents.map((d) => d.title).join(", ")}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            ) : null}

            {selectedEdge ? (
              <div className="rounded-xl border border-[#E2EAF3] bg-[#F8FAFC] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-extrabold text-[#172B4D]">
                      {selectedEdge.label}
                    </span>
                    <Badge tone={statusBadgeMeta(selectedEdge.status).tone}>
                      {statusBadgeMeta(selectedEdge.status).label}
                    </Badge>
                    {selectedEdge.shared_identifiers.map((ident) => (
                      <Badge key={ident} tone="navy">
                        {ident}
                      </Badge>
                    ))}
                  </div>

                  {selectedEdge.left_doc_id && selectedEdge.right_doc_id && onComparePair ? (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={() =>
                        onComparePair(selectedEdge.left_doc_id!, selectedEdge.right_doc_id!)
                      }
                    >
                      <GitCompareArrows className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Compare Side-by-Side</span>
                    </Button>
                  ) : null}
                </div>

                <p className="text-xs text-[#475569]">{selectedEdge.comparison_summary}</p>

                {selectedEdge.findings.length > 0 ? (
                  <ul className="space-y-2">
                    {selectedEdge.findings.map((f, idx) => (
                      <li
                        key={`${f.rule_code}-${idx}`}
                        className="rounded-lg border border-[#E2EAF3] bg-white p-3 text-xs space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-[#172B4D]">{f.title}</span>
                          <Badge
                            tone={
                              f.status === "pass"
                                ? "teal"
                                : f.status === "fail"
                                  ? "red"
                                  : "amber"
                            }
                          >
                            {f.status.toUpperCase()}
                          </Badge>
                        </div>
                        <p className="text-[#475569]">{f.explanation}</p>
                        {(f.expected_value || f.actual_value) && f.status !== "pass" ? (
                          <p className="font-mono text-[11px] text-[#64748B]">
                            Expected: {f.expected_value ?? "—"} · Actual:{" "}
                            {f.actual_value ?? "—"}
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
