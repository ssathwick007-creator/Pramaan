import { Badge, Button, Modal } from "@/components/ui";
import type {
  AdminBusinessDetailResponse,
  AdminUserDetailResponse,
} from "@/types/api";

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function BusinessDetailModal({
  open,
  loading,
  detail,
  onClose,
  onToggleStatus,
}: {
  open: boolean;
  loading: boolean;
  detail: AdminBusinessDetailResponse | null;
  onClose: () => void;
  onToggleStatus: (bizId: string, name: string, nextStatus: "active" | "suspended") => void;
}) {
  const biz = detail?.business;
  return (
    <Modal
      open={open}
      title={biz ? biz.business_name : "Workspace Details"}
      description={
        biz
          ? `${biz.business_type ?? "MSME Workspace"} · ${biz.industry ?? "Unclassified"}`
          : "Loading workspace details..."
      }
      onClose={onClose}
      footer={
        <>
          {biz ? (
            <Button
              variant={biz.status === "active" ? "danger" : "primary"}
              onClick={() =>
                onToggleStatus(
                  biz.id,
                  biz.business_name,
                  biz.status === "active" ? "suspended" : "active",
                )
              }
            >
              {biz.status === "active" ? "Suspend Workspace" : "Activate Workspace"}
            </Button>
          ) : null}
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      {loading || !detail || !biz ? (
        <p className="py-4 text-xs text-[#667085]">Loading workspace profile and activity...</p>
      ) : (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-3">
            <div>
              <span className="text-[#667085]">Status</span>
              <div className="mt-1">
                <Badge tone={biz.status === "active" ? "success" : "error"}>
                  {biz.status === "active" ? "Active" : "Suspended"}
                </Badge>
              </div>
            </div>
            <div>
              <span className="text-[#667085]">Onboarding</span>
              <div className="mt-1">
                <Badge tone={biz.onboarding_completed ? "teal" : "warning"}>
                  {biz.onboarding_completed ? "Completed" : "Pending"}
                </Badge>
              </div>
            </div>
            <div>
              <span className="text-[#667085]">GSTIN</span>
              <p className="mt-0.5 font-mono font-semibold text-[#17243A]">
                {biz.gstin ?? "Not provided"}
              </p>
            </div>
            <div>
              <span className="text-[#667085]">Created</span>
              <p className="mt-0.5 font-semibold text-[#17243A]">
                {formatDateTime(biz.created_at)}
              </p>
            </div>
            {detail.address ? (
              <div className="col-span-2">
                <span className="text-[#667085]">Registered Address</span>
                <p className="mt-0.5 text-[#17243A]">{detail.address}</p>
              </div>
            ) : null}
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl border border-[#E3E8EF] bg-white p-2.5">
              <span className="block text-[10px] uppercase text-[#667085]">Members</span>
              <strong className="text-base text-[#142B55] tabular-nums">{biz.member_count}</strong>
            </div>
            <div className="rounded-xl border border-[#E3E8EF] bg-white p-2.5">
              <span className="block text-[10px] uppercase text-[#667085]">Claims</span>
              <strong className="text-base text-[#142B55] tabular-nums">
                {biz.transaction_count}
              </strong>
            </div>
            <div className="rounded-xl border border-[#E3E8EF] bg-white p-2.5">
              <span className="block text-[10px] uppercase text-[#667085]">Documents</span>
              <strong className="text-base text-[#142B55] tabular-nums">
                {biz.document_count}
              </strong>
            </div>
          </div>

          <div>
            <p className="mb-1.5 font-bold uppercase tracking-wider text-[10px] text-[#667085]">
              Workspace Members ({detail.members.length})
            </p>
            {detail.members.length === 0 ? (
              <p className="text-[#667085]">No members attached.</p>
            ) : (
              <ul className="divide-y divide-[#E3E8EF] rounded-xl border border-[#E3E8EF] bg-white">
                {detail.members.map((m) => (
                  <li key={m.id} className="flex items-center justify-between px-3 py-2">
                    <div>
                      <p className="font-semibold text-[#17243A]">{m.full_name}</p>
                      <p className="text-[11px] text-[#667085]">{m.email}</p>
                    </div>
                    <Badge tone="navy">{m.membership_role ?? "member"}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="mb-1.5 font-bold uppercase tracking-wider text-[10px] text-[#667085]">
              Recent Workspace Activity
            </p>
            {detail.recent_activity.length === 0 ? (
              <p className="text-[#667085]">No recent claims, uploads, or audit events.</p>
            ) : (
              <ul className="max-h-36 space-y-1.5 overflow-y-auto">
                {detail.recent_activity.map((ev) => (
                  <li
                    key={ev.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#E3E8EF] bg-[#F8FAFC] px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#17243A]">{ev.title}</p>
                      <p className="truncate text-[11px] text-[#667085]">{ev.subtitle}</p>
                    </div>
                    <span className="shrink-0 text-[10px] text-[#667085] tabular-nums">
                      {formatDateTime(ev.created_at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

export function UserDetailModal({
  open,
  loading,
  detail,
  currentAdminId,
  onClose,
  onToggleStatus,
}: {
  open: boolean;
  loading: boolean;
  detail: AdminUserDetailResponse | null;
  currentAdminId: string | undefined;
  onClose: () => void;
  onToggleStatus: (userId: string, email: string, nextStatus: "active" | "suspended") => void;
}) {
  const usr = detail?.user;
  const isSelf = usr?.id === currentAdminId;
  return (
    <Modal
      open={open}
      title={usr ? usr.full_name : "Account Details"}
      description={usr ? usr.email : "Loading account details..."}
      onClose={onClose}
      footer={
        <>
          {usr && !isSelf ? (
            <Button
              variant={usr.status === "active" ? "danger" : "primary"}
              onClick={() =>
                onToggleStatus(
                  usr.id,
                  usr.email,
                  usr.status === "active" ? "suspended" : "active",
                )
              }
            >
              {usr.status === "active" ? "Suspend Account" : "Activate Account"}
            </Button>
          ) : null}
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      {loading || !detail || !usr ? (
        <p className="py-4 text-xs text-[#667085]">Loading account metadata...</p>
      ) : (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] p-3">
            <div>
              <span className="text-[#667085]">Account Role</span>
              <div className="mt-1">
                {usr.platform_role === "super_admin" ? (
                  <Badge tone="violet">Platform Super Admin</Badge>
                ) : (
                  <Badge tone="navy">
                    Business {usr.membership_role ?? "User"}
                  </Badge>
                )}
              </div>
            </div>
            <div>
              <span className="text-[#667085]">Status</span>
              <div className="mt-1">
                <Badge tone={usr.status === "active" ? "success" : "error"}>
                  {usr.status === "active" ? "Active" : "Suspended"}
                </Badge>
              </div>
            </div>
            <div>
              <span className="text-[#667085]">Associated Workspace</span>
              <p className="mt-0.5 font-semibold text-[#17243A]">
                {usr.business_name ?? "Platform Operations"}
              </p>
            </div>
            <div>
              <span className="text-[#667085]">Active Sessions</span>
              <p className="mt-0.5 font-semibold text-[#17243A] tabular-nums">
                {detail.active_sessions_count}
              </p>
            </div>
            <div>
              <span className="text-[#667085]">Password Rotation Required</span>
              <p className="mt-0.5 font-semibold text-[#17243A]">
                {usr.must_change_password ? "Yes (Temporary Password)" : "No"}
              </p>
            </div>
            <div>
              <span className="text-[#667085]">Registered</span>
              <p className="mt-0.5 font-semibold text-[#17243A]">
                {formatDateTime(usr.created_at)}
              </p>
            </div>
          </div>

          <div>
            <p className="mb-1.5 font-bold uppercase tracking-wider text-[10px] text-[#667085]">
              Governance &amp; Audit History
            </p>
            {detail.recent_activity.length === 0 ? (
              <p className="text-[#667085]">No administrative events recorded for this account.</p>
            ) : (
              <ul className="max-h-36 space-y-1.5 overflow-y-auto">
                {detail.recent_activity.map((ev) => (
                  <li
                    key={ev.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#E3E8EF] bg-[#F8FAFC] px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#17243A]">{ev.title}</p>
                      <p className="truncate text-[11px] text-[#667085]">{ev.subtitle}</p>
                    </div>
                    <span className="shrink-0 text-[10px] text-[#667085] tabular-nums">
                      {formatDateTime(ev.created_at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
