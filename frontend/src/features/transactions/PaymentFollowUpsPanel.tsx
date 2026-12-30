import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Mail,
  MessageSquare,
  Phone,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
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
} from "@/components/ui";
import {
  ApiRequestError,
  createTransactionFollowUp,
  deleteTransactionFollowUp,
  listTransactionFollowUps,
  updateTransactionFollowUp,
} from "@/lib/api";
import { formatDate } from "@/lib/formatters";
import type {
  FollowUpChannel,
  PaymentFollowUpListResponse,
  PaymentFollowUpPublic,
} from "@/types/api";

export interface PaymentFollowUpsPanelProps {
  transactionId: string;
  transactionCode: string;
  buyerName: string;
  canWrite: boolean;
  archived: boolean;
  onFollowUpsChanged?: () => void;
}

const CHANNEL_OPTIONS: Array<{ value: FollowUpChannel; label: string }> = [
  { value: "email", label: "Email" },
  { value: "phone", label: "Phone Call" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "portal", label: "Buyer Portal" },
  { value: "meeting", label: "Meeting" },
  { value: "other", label: "Other" },
];

function channelLabel(channel: FollowUpChannel): string {
  return CHANNEL_OPTIONS.find((item) => item.value === channel)?.label ?? channel;
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function PaymentFollowUpsPanel({
  transactionId,
  transactionCode,
  buyerName,
  canWrite,
  archived,
  onFollowUpsChanged,
}: PaymentFollowUpsPanelProps) {
  const formId = useId();
  const headingId = `${formId}-heading`;
  const subjectId = `${formId}-subject`;
  const channelId = `${formId}-channel`;
  const contactId = `${formId}-contact`;
  const dateId = `${formId}-date`;
  const reminderId = `${formId}-reminder`;
  const notesId = `${formId}-notes`;

  const [data, setData] = useState<PaymentFollowUpListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [subject, setSubject] = useState("");
  const [channel, setChannel] = useState<FollowUpChannel>("email");
  const [contactPerson, setContactPerson] = useState("");
  const [followupDate, setFollowupDate] = useState(todayIsoDate);
  const [nextReminderDate, setNextReminderDate] = useState("");
  const [notes, setNotes] = useState("");

  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const canMutate = canWrite && !archived;

  const loadFollowUps = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listTransactionFollowUps(transactionId);
      setData(res);
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : "Unable to load payment follow-up records.",
      );
    } finally {
      setLoading(false);
    }
  }, [transactionId]);

  useEffect(() => {
    void loadFollowUps();
  }, [loadFollowUps]);

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canMutate || submitting) return;

    const trimmedSubject = subject.trim();
    if (trimmedSubject.length < 3) {
      setActionError("Please enter a brief follow-up subject (at least 3 characters).");
      return;
    }

    setSubmitting(true);
    setActionError(null);
    setStatusNotice(null);
    try {
      await createTransactionFollowUp(transactionId, {
        subject: trimmedSubject,
        channel,
        contact_person: contactPerson.trim() || null,
        notes: notes.trim() || null,
        followup_date: followupDate,
        next_reminder_date: nextReminderDate || null,
        status: "pending",
      });
      setSubject("");
      setContactPerson("");
      setNextReminderDate("");
      setNotes("");
      setFormOpen(false);
      setStatusNotice("Payment follow-up recorded.");
      await loadFollowUps();
      onFollowUpsChanged?.();
    } catch (err) {
      setActionError(
        err instanceof ApiRequestError
          ? err.message
          : "Could not save payment follow-up.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (item: PaymentFollowUpPublic) => {
    if (!canMutate || busyId) return;
    const nextStatus = item.status === "completed" ? "pending" : "completed";
    setBusyId(item.id);
    setActionError(null);
    setStatusNotice(null);
    try {
      await updateTransactionFollowUp(transactionId, item.id, { status: nextStatus });
      setStatusNotice(
        nextStatus === "completed"
          ? "Follow-up marked as completed."
          : "Follow-up reopened as pending.",
      );
      await loadFollowUps();
      onFollowUpsChanged?.();
    } catch (err) {
      setActionError(
        err instanceof ApiRequestError
          ? err.message
          : "Could not update follow-up status.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (followupId: string) => {
    if (!canMutate || busyId) return;
    setBusyId(followupId);
    setActionError(null);
    setStatusNotice(null);
    try {
      await deleteTransactionFollowUp(transactionId, followupId);
      setConfirmDeleteId(null);
      setStatusNotice("Follow-up entry removed.");
      await loadFollowUps();
      onFollowUpsChanged?.();
    } catch (err) {
      setActionError(
        err instanceof ApiRequestError
          ? err.message
          : "Could not delete follow-up entry.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const items = data?.items ?? [];

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="flex items-center gap-2">
              <CalendarClock className="h-4.5 w-4.5 text-[#2563EB]" aria-hidden="true" />
              <span id={headingId}>Payment Follow-up Tracker</span>
            </CardTitle>
            {data ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {data.overdue_count > 0 ? (
                  <Badge tone="red">
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    <span>{data.overdue_count} Overdue</span>
                  </Badge>
                ) : null}
                <Badge tone="blue">{data.pending_count} Pending</Badge>
                {data.completed_count > 0 ? (
                  <Badge tone="teal">{data.completed_count} Completed</Badge>
                ) : null}
              </div>
            ) : null}
          </div>
          <CardDescription>
            Log buyer communication, reminder dates, and settlement follow-ups for{" "}
            {transactionCode} ({buyerName}).
          </CardDescription>
        </div>

        {canMutate ? (
          <Button
            type="button"
            variant={formOpen ? "secondary" : "primary"}
            size="sm"
            aria-expanded={formOpen}
            aria-controls={`${formId}-form`}
            onClick={() => {
              setFormOpen((prev) => !prev);
              setActionError(null);
              setStatusNotice(null);
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{formOpen ? "Cancel" : "Log Follow-up"}</span>
          </Button>
        ) : null}
      </CardHeader>

      <CardContent className="space-y-4">
        <div aria-live="polite" className="space-y-2">
          {statusNotice ? <AlertBanner tone="success" title={statusNotice} /> : null}
          {actionError ? <AlertBanner tone="error" title={actionError} /> : null}
        </div>

        {formOpen && canMutate ? (
          <form
            id={`${formId}-form`}
            aria-labelledby={headingId}
            onSubmit={handleCreate}
            className="rounded-xl border border-[#DBEAFE] bg-[#F5F9FE] p-4 space-y-4"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2 flex flex-col gap-1">
                <label
                  htmlFor={subjectId}
                  className="text-xs font-semibold text-[#172B4D]"
                >
                  Follow-up Subject <span aria-hidden="true">*</span>
                </label>
                <input
                  id={subjectId}
                  name="subject"
                  type="text"
                  required
                  minLength={3}
                  maxLength={255}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g., Shared signed GRN and Tax Invoice copy with Accounts Payable"
                  className="h-10 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#172B4D] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor={channelId}
                  className="text-xs font-semibold text-[#172B4D]"
                >
                  Channel <span aria-hidden="true">*</span>
                </label>
                <select
                  id={channelId}
                  name="channel"
                  required
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as FollowUpChannel)}
                  className="h-10 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                >
                  {CHANNEL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor={contactId}
                  className="text-xs font-semibold text-[#172B4D]"
                >
                  Buyer Contact Person
                </label>
                <input
                  id={contactId}
                  name="contact_person"
                  type="text"
                  maxLength={255}
                  value={contactPerson}
                  onChange={(e) => setContactPerson(e.target.value)}
                  placeholder="e.g., Priya Nair (Accounts Payable)"
                  className="h-10 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#172B4D] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor={dateId}
                  className="text-xs font-semibold text-[#172B4D]"
                >
                  Follow-up Date <span aria-hidden="true">*</span>
                </label>
                <input
                  id={dateId}
                  name="followup_date"
                  type="date"
                  required
                  value={followupDate}
                  onChange={(e) => setFollowupDate(e.target.value)}
                  className="h-10 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#172B4D] tabular-nums focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor={reminderId}
                  className="text-xs font-semibold text-[#172B4D]"
                >
                  Next Reminder Date
                </label>
                <input
                  id={reminderId}
                  name="next_reminder_date"
                  type="date"
                  value={nextReminderDate}
                  onChange={(e) => setNextReminderDate(e.target.value)}
                  className="h-10 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#172B4D] tabular-nums focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                />
              </div>

              <div className="sm:col-span-2 flex flex-col gap-1">
                <label
                  htmlFor={notesId}
                  className="text-xs font-semibold text-[#172B4D]"
                >
                  Summary / Buyer Response Notes
                </label>
                <textarea
                  id={notesId}
                  name="notes"
                  rows={2}
                  maxLength={2000}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional payment commitment, batch cycle reference, or clarification requested by buyer."
                  className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#172B4D] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setFormOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={submitting}>
                {submitting ? "Saving..." : "Save Follow-up"}
              </Button>
            </div>
          </form>
        ) : null}

        {loading ? (
          <div className="space-y-2.5">
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
          </div>
        ) : error ? (
          <AlertBanner
            tone="error"
            title="Could not load follow-ups"
            description={error}
            action={
              <Button type="button" variant="secondary" size="sm" onClick={() => void loadFollowUps()}>
                Retry
              </Button>
            }
          />
        ) : items.length === 0 ? (
          <EmptyState
            icon={MessageSquare}
            title="No payment follow-ups recorded yet"
            description="Track outreach emails, phone calls, and next reminder dates so overdue payment claims never slip through."
            action={
              canMutate && !formOpen ? (
                <Button type="button" variant="secondary" size="sm" onClick={() => setFormOpen(true)}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Record First Follow-up</span>
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul className="space-y-2.5">
            {items.map((item) => {
              const isBusy = busyId === item.id;
              return (
                <li
                  key={item.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-[#E2EAF3] bg-white p-3.5 sm:flex-row sm:items-start"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[#172B4D]">{item.subject}</span>
                      <Badge tone="navy">
                        {item.channel === "email" ? (
                          <Mail className="h-3 w-3" aria-hidden="true" />
                        ) : item.channel === "phone" ? (
                          <Phone className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <MessageSquare className="h-3 w-3" aria-hidden="true" />
                        )}
                        <span>{channelLabel(item.channel)}</span>
                      </Badge>
                      {item.status === "completed" ? (
                        <Badge tone="teal">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          <span>Completed</span>
                        </Badge>
                      ) : item.is_overdue ? (
                        <Badge tone="red">
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          <span>Overdue · {item.days_overdue}d</span>
                        </Badge>
                      ) : item.status === "cancelled" ? (
                        <Badge tone="neutral">Cancelled</Badge>
                      ) : (
                        <Badge tone="blue">Pending</Badge>
                      )}
                    </div>

                    {item.notes ? (
                      <p className="text-xs leading-5 text-[#475569]">{item.notes}</p>
                    ) : null}

                    <p className="text-[11px] text-[#64748B]">
                      Logged {formatDate(item.followup_date)}
                      {item.contact_person ? ` · Contact: ${item.contact_person}` : ""}
                      {item.next_reminder_date
                        ? ` · Reminder: ${formatDate(item.next_reminder_date)}`
                        : ""}
                      {` · By ${item.created_by_name_snapshot}`}
                    </p>
                  </div>

                  {canMutate ? (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => void handleToggleStatus(item)}
                      >
                        {item.status === "completed" ? (
                          <>
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Reopen</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Complete</span>
                          </>
                        )}
                      </Button>

                      {confirmDeleteId === item.id ? (
                        <div className="inline-flex items-center gap-1">
                          <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => void handleDelete(item.id)}
                          >
                            Confirm
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Keep
                          </Button>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isBusy}
                          aria-label={`Delete follow-up ${item.subject}`}
                          className="text-[#DC2626] hover:bg-[#FEF2F2]"
                          onClick={() => setConfirmDeleteId(item.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
