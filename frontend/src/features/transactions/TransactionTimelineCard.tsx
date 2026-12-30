import {
  CalendarClock,
  Clock,
  FileText,
  FolderKanban,
  ShieldCheck,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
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
  Skeleton,
  type BadgeTone,
} from "@/components/ui";
import { ApiRequestError, getTransactionTimeline } from "@/lib/api";
import { formatDateTime } from "@/lib/formatters";
import type {
  TimelineEventCategory,
  TransactionActivityPublic,
  TransactionTimelineEventPublic,
} from "@/types/api";

export interface TransactionTimelineCardProps {
  transactionId: string;
  refreshTrigger?: number;
  fallbackActivities?: TransactionActivityPublic[];
}

const CATEGORY_OPTIONS: Array<{ key: TimelineEventCategory | "all"; label: string }> = [
  { key: "all", label: "All Events" },
  { key: "document", label: "Documents & Extraction" },
  { key: "verification", label: "Verification" },
  { key: "followup", label: "Follow-ups" },
  { key: "transaction", label: "Case" },
];

function categoryTone(category: TimelineEventCategory): BadgeTone {
  switch (category) {
    case "document":
      return "blue";
    case "verification":
      return "teal";
    case "followup":
      return "amber";
    default:
      return "navy";
  }
}

function categoryLabel(category: TimelineEventCategory): string {
  switch (category) {
    case "document":
      return "Document";
    case "verification":
      return "Verification";
    case "followup":
      return "Follow-up";
    default:
      return "Case";
  }
}

function CategoryIcon({ category }: { category: TimelineEventCategory }) {
  switch (category) {
    case "document":
      return <FileText className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />;
    case "verification":
      return <ShieldCheck className="h-3.5 w-3.5 text-[#0F9F9A]" aria-hidden="true" />;
    case "followup":
      return <CalendarClock className="h-3.5 w-3.5 text-[#D97706]" aria-hidden="true" />;
    default:
      return <FolderKanban className="h-3.5 w-3.5 text-[#172B4D]" aria-hidden="true" />;
  }
}

export function TransactionTimelineCard({
  transactionId,
  refreshTrigger = 0,
  fallbackActivities = [],
}: TransactionTimelineCardProps) {
  const [events, setEvents] = useState<TransactionTimelineEventPublic[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<TimelineEventCategory | "all">("all");

  const loadTimeline = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getTransactionTimeline(transactionId);
      setEvents(res.events);
    } catch (err) {
      if (fallbackActivities.length > 0) {
        setEvents(
          fallbackActivities.map((act) => ({
            id: `fallback-${act.id}`,
            timestamp: act.created_at,
            category: "transaction",
            event_type: act.action,
            actor: act.actor_name_snapshot,
            summary: act.summary,
            detail: null,
            status_label: act.action.replace(/_/g, " "),
          })),
        );
      } else {
        setError(
          err instanceof ApiRequestError
            ? err.message
            : "Unable to load unified transaction timeline.",
        );
      }
    } finally {
      setLoading(false);
    }
  }, [transactionId, fallbackActivities]);

  useEffect(() => {
    void loadTimeline();
  }, [loadTimeline, refreshTrigger]);

  const filteredEvents =
    filter === "all" ? events : events.filter((event) => event.category === filter);

  return (
    <Card className="h-fit">
      <CardHeader className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Clock className="h-4.5 w-4.5 text-[#172B4D]" aria-hidden="true" />
              <span>Unified Evidence Timeline</span>
            </CardTitle>
            <CardDescription>
              Chronological audit trail across PO, documents, extraction, verification, and follow-ups
            </CardDescription>
          </div>
          {!loading ? <Badge tone="navy">{events.length} events</Badge> : null}
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter timeline events">
          {CATEGORY_OPTIONS.map((option) => {
            const active = filter === option.key;
            return (
              <button
                key={option.key}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(option.key)}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? "border-[#2563EB] bg-[#EDF5FC] text-[#2563EB]"
                    : "border-[#E2EAF3] bg-white text-[#64748B] hover:border-[#CBD5E1] hover:text-[#172B4D]"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </CardHeader>

      <CardContent>
        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-12 w-full rounded-xl" />
            <Skeleton className="h-12 w-full rounded-xl" />
            <Skeleton className="h-12 w-full rounded-xl" />
          </div>
        ) : error ? (
          <AlertBanner
            tone="error"
            title="Could not load timeline"
            description={error}
            action={
              <Button type="button" variant="secondary" size="sm" onClick={() => void loadTimeline()}>
                Retry
              </Button>
            }
          />
        ) : filteredEvents.length === 0 ? (
          <EmptyState
            icon={Clock}
            title="No timeline events for this filter"
            description="Upload documents, run verification, or record a payment follow-up to populate the chronological case audit log."
          />
        ) : (
          <ol className="relative space-y-3 border-l border-[#E2EAF3] pl-4 ml-2 max-h-[420px] overflow-y-auto pr-1">
            {filteredEvents.map((event) => (
              <li key={event.id} className="relative space-y-1 pb-1">
                <span
                  aria-hidden="true"
                  className="absolute -left-[25px] top-1 flex h-4.5 w-4.5 items-center justify-center rounded-full border border-[#E2EAF3] bg-white shadow-xs"
                >
                  <CategoryIcon category={event.category} />
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={categoryTone(event.category)}>
                    {categoryLabel(event.category)}
                  </Badge>
                  {event.status_label ? (
                    <Badge tone="neutral">{event.status_label}</Badge>
                  ) : null}
                  <span className="text-[11px] font-medium text-[#64748B] tabular-nums">
                    {formatDateTime(event.timestamp)}
                  </span>
                </div>
                <p className="text-xs font-bold text-[#172B4D] leading-5">{event.summary}</p>
                {event.detail ? (
                  <p className="text-xs text-[#64748B] leading-4">{event.detail}</p>
                ) : null}
                {event.actor ? (
                  <p className="text-[11px] text-[#64748B]">By {event.actor}</p>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
