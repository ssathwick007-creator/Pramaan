import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import agentLauncherImage from "@/assets/evidence-agent-launcher.png";
import { Skeleton } from "@/components/ui";

const EvidenceIntelligencePage = lazy(() =>
  import("@/pages/EvidenceIntelligencePage").then((module) => ({
    default: module.EvidenceIntelligencePage,
  })),
);

export function AgentLauncher({ transactionId }: { transactionId?: string }) {
  const [open, setOpen] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open Evidence Intelligence assistant"
        aria-haspopup="dialog"
        aria-expanded={open}
        className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 inline-flex h-14 w-14 items-center justify-center rounded-full border border-[#E2EAF3] bg-white p-1.5 shadow-[0_10px_28px_rgba(37,99,235,0.18)] transition-all duration-200 hover:-translate-y-1 hover:border-[#2563EB]/45 hover:shadow-[0_16px_34px_rgba(37,99,235,0.24)] focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-[#2563EB] sm:right-6 sm:bottom-6 sm:h-16 sm:w-16 cursor-pointer"
      >
        <img
          src={agentLauncherImage}
          alt=""
          className="h-full w-full rounded-full object-contain"
        />
      </button>

      {open ? (
        <div
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
          className="fixed inset-0 z-40 bg-[#172B4D]/30 backdrop-blur-[1px]"
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Evidence Intelligence assistant"
            className="absolute inset-0 flex flex-col bg-[#F5F9FE] shadow-[-16px_0_45px_rgba(23,43,77,0.18)] motion-safe:animate-[slide-in-right_180ms_ease-out] sm:inset-y-0 sm:right-0 sm:left-auto sm:w-[min(42rem,calc(100vw-2rem))] sm:border-l sm:border-[#E2EAF3]"
          >
            <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E2EAF3] bg-white px-4 py-3 sm:px-5">
              <div className="flex min-w-0 items-center gap-3">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#E2EAF3] bg-[#EDF5FC] p-1">
                  <img
                    src={agentLauncherImage}
                    alt=""
                    className="h-full w-full rounded-full object-contain"
                  />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-bold text-[#172B4D]">
                      Evidence Intelligence Copilot
                    </p>
                    <span className="hidden rounded-full border border-[#168C83]/25 bg-[#E8F5F3] px-2 py-0.5 text-[10px] font-semibold text-[#0F6E67] sm:inline-block">
                      Grounded AI
                    </span>
                  </div>
                  <p className="truncate text-xs text-[#64748B]">
                    {transactionId
                      ? "Context-aware payment evidence & verification analyst"
                      : "Select a transaction to inspect evidence & investigate gaps"}
                  </p>
                </div>
              </div>

              <button
                ref={closeButtonRef}
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close Evidence Intelligence assistant"
                className="inline-flex h-9.5 w-9.5 shrink-0 items-center justify-center rounded-xl border border-[#E2EAF3] bg-white text-[#64748B] transition-colors hover:bg-[#F5F9FE] hover:text-[#172B4D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] cursor-pointer"
              >
                <X className="h-4.5 w-4.5" aria-hidden="true" />
              </button>
            </header>

            <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-4 sm:p-5">
              <Suspense fallback={<Skeleton className="h-72 w-full rounded-2xl" />}>
                <EvidenceIntelligencePage
                  initialTransactionId={transactionId}
                  selectFirstTransaction={Boolean(transactionId)}
                  variant="drawer"
                  onNavigate={() => setOpen(false)}
                />
              </Suspense>
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
}
