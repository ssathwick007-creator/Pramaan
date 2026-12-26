import type { LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Card, CardContent } from "@/components/ui/Card";

export interface ModulePlaceholderProps {
  title: string;
  description: string;
  icon: LucideIcon;
  phaseLabel?: string;
  plannedCapabilities: string[];
}

export function ModulePlaceholder({
  title,
  description,
  icon: Icon,
  phaseLabel = "Phase 1 Route Ready",
  plannedCapabilities,
}: ModulePlaceholderProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-[-0.02em] text-[#0F172A]">{title}</h1>
          <p className="mt-1 text-sm text-[#475569] max-w-2xl">{description}</p>
        </div>
        <Badge tone="blue">{phaseLabel}</Badge>
      </div>

      <Card>
        <CardContent className="flex flex-col items-start gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#142B55]/8 text-[#142B55]">
              <Icon className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#0F172A]">
                Module scaffold initialized — awaiting Phase 2+ implementation
              </h2>
              <p className="mt-1 text-sm text-[#475569]">
                No placeholder or synthetic data is displayed here. Once backend pipelines and
                domain schemas are approved for the next phase, this workspace will connect to live
                API data.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <h3 className="text-sm font-bold uppercase tracking-wider text-[#475569]">
            Planned Scope for This Module
          </h3>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {plannedCapabilities.map((item) => (
              <li
                key={item}
                className="flex items-start gap-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-3 text-sm text-[#0F172A]"
              >
                <span
                  aria-hidden="true"
                  className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#168C83]"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
