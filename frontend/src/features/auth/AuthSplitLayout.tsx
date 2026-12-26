import { ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import pramaanLogo from "@/assets/pramaan-logo.png";

export interface AuthSplitLayoutProps {
  children: ReactNode;
}

export function AuthSplitLayout({ children }: AuthSplitLayoutProps) {
  return (
    <div className="min-h-dvh bg-[#F5F7FA] px-4 py-8 sm:px-6 lg:flex lg:items-center lg:justify-center lg:px-8">
      <main className="mx-auto grid w-full max-w-5xl overflow-hidden rounded-3xl border border-[#E2E8F0] bg-white shadow-[0_16px_40px_rgba(20,43,85,0.08)] lg:grid-cols-[1.02fr_1fr]">
        {/* Left Brand Panel — modernized from Figma split-card concept */}
        <section
          aria-label="PRAMAAN brand overview"
          className="relative flex flex-col justify-between bg-[#142B55] p-8 text-white sm:p-10"
        >
          <div className="flex items-center justify-between gap-4">
            <div className="inline-flex items-center gap-3">
              <img
                src={pramaanLogo}
                alt="PRAMAAN emblem"
                width={48}
                height={48}
                className="h-12 w-12 rounded-full object-cover ring-2 ring-white/20"
              />
              <div>
                <div className="text-lg font-extrabold tracking-tight">PRAMAAN</div>
                <div className="text-xs font-medium text-white/75">
                  Payment Evidence Intelligence
                </div>
              </div>
            </div>
            <Link
              to="/dashboard"
              className="rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
            >
              Workspace →
            </Link>
          </div>

          <div className="my-10 space-y-5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#168C83]/40 bg-[#168C83]/20 px-3 py-1 text-xs font-semibold text-[#A7F3D0]">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Built for MSME Suppliers
            </span>
            <p className="text-3xl font-extrabold leading-tight tracking-[-0.02em] text-white sm:text-[34px]">
              “Know your evidence before you claim your payment”
            </p>
            <p className="text-sm leading-relaxed text-white/80">
              Organize purchase orders, tax invoices, delivery challans, and correspondence into
              traceable, deterministic evidence dossiers before initiating follow-ups or filings.
            </p>
          </div>

          <ul className="space-y-2.5 border-t border-white/12 pt-6 text-xs text-white/80">
            <li className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-[#168C83]" aria-hidden="true" />
              Cross-document consistency checks powered by deterministic rules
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
