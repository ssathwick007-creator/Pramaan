import { Badge } from "@/components/ui";
import { formatCurrency } from "@/lib/formatters";
import type { AgentMessagePublic, AgentTransactionSnapshot } from "@/types/api";

export interface TransactionOverviewCardProps {
  snapshot: AgentTransactionSnapshot;
  conclusion?: AgentMessagePublic["verification_conclusion"];
}

export function TransactionOverviewCard({
  snapshot,
  conclusion,
}: TransactionOverviewCardProps) {
  return (
    <section
      aria-label="Transaction Information"
      className="rounded-xl border border-[#E3EAF2] bg-[#F5F8FC] p-3.5 text-xs space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#667085]">
          Transaction Information
        </span>
        {conclusion ? (
          <Badge
            tone={
              conclusion === "Verified"
                ? "success"
                : conclusion === "Mismatch Detected"
                  ? "error"
                  : conclusion === "Attention Required"
                    ? "warning"
                    : "neutral"
            }
          >
            <span>Conclusion: {conclusion}</span>
          </Badge>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 text-[11px]">
        <div>
          <span className="block text-[#64748B]">Transaction ID</span>
          <strong className="font-mono text-[#2563EB]">{snapshot.transaction_code}</strong>
        </div>
        <div>
          <span className="block text-[#64748B]">Supplier</span>
          <strong className="text-[#172B4D] break-words">{snapshot.supplier_name}</strong>
        </div>
        <div>
          <span className="block text-[#64748B]">Buyer</span>
          <strong className="text-[#172B4D] break-words">{snapshot.buyer_name}</strong>
        </div>
        <div>
          <span className="block text-[#64748B]">Claimed Amount</span>
          <strong className="text-[#172B4D] tabular-nums">
            {formatCurrency(snapshot.claimed_amount, snapshot.currency)}
          </strong>
        </div>
        <div>
          <span className="block text-[#64748B]">Available Docs</span>
          <strong className="text-[#172B4D] tabular-nums">
            {snapshot.documents_count} uploaded
          </strong>
        </div>
      </div>
    </section>
  );
}
