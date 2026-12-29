import { ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import pramaanLogo from "@/assets/pramaan-logo.png";

export interface AuthSplitLayoutProps {
  children: ReactNode;
}

export function AuthSplitLayout({ children }: AuthSplitLayoutProps) {
  return (
    <div className="min-h-dvh bg-[#F5F9FE] px-4 py-8 sm:px-6 lg:flex lg:items-center lg:justify-center lg:px-8">
      <main className="mx-auto grid w-full max-w-5xl overflow-hidden rounded-3xl border border-[#E2EAF3] bg-white shadow-[0_16px_40px_rgba(37,99,235,0.08)] lg:grid-cols-[1.02fr_1fr]">
        {/* Left Brand Panel */}
        <section
          aria-label="PRAMAAN brand overview"
          className="relative flex flex-col justify-between border-b border-[#E2EAF3] bg-gradient-to-br from-[#EDF5FC] via-[#FFFFFF] to-[#DBEAFE]/70 p-8 text-[#172B4D] sm:p-10 lg:border-b-0 lg:border-r"
        >
          <div className="inline-flex items-center gap-3">
            <img
              src={pramaanLogo}
              alt="PRAMAAN emblem"
              width={48}
              height={48}
              className="h-12 w-12 rounded-full object-cover ring-2 ring-[#2563EB]/20"
            />
            <div>
              <div className="text-lg font-extrabold tracking-tight text-[#172B4D]">PRAMAAN</div>
              <div className="text-xs font-medium text-[#64748B]">
                Payment Evidence Intelligence
              </div>
            </div>
          </div>

          <div className="my-10 space-y-5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DBEAFE] bg-[#EDF5FC] px-3 py-1 text-xs font-semibold text-[#2563EB]">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Built for MSME Suppliers
            </span>
            <p className="text-3xl font-extrabold leading-tight tracking-[-0.02em] text-[#172B4D] sm:text-[34px]">
              “Know your evidence before you claim your payment”
            </p>
            <p className="text-sm leading-relaxed text-[#64748B]">
              Organize purchase orders, tax invoices, delivery challans, and correspondence into
              traceable, audit-ready evidence dossiers before initiating follow-ups or filings.
            </p>
          </div>

          <ul className="space-y-2.5 border-t border-[#E2EAF3] pt-6 text-xs text-[#475569]">
            <li className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-[#0F9F9A]" aria-hidden="true" />
              Cross-document consistency checks powered by automated verification rules
            </li>
            <li className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-[#2563EB]" aria-hidden="true" />
              Human-in-the-loop review for low-confidence document extractions
            </li>
          </ul>
        </section>

        {/* Right Form Panel */}
        <section className="flex flex-col justify-center bg-white p-8 sm:p-10">{children}</section>
      </main>
    </div>
  );
}
