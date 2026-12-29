import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AgentLauncher } from "@/features/agent/AgentLauncher";

vi.mock("@/pages/EvidenceIntelligencePage", () => ({
  EvidenceIntelligencePage: ({ initialTransactionId, selectFirstTransaction }: {
    initialTransactionId?: string;
    selectFirstTransaction?: boolean;
  }) => (
    <div>
      Agent context: {initialTransactionId ?? "none"}; first selection: {String(selectFirstTransaction)}
    </div>
  ),
}));

describe("AgentLauncher", () => {
  it("opens the existing agent in a dialog with transaction context and closes by keyboard", async () => {
    const user = userEvent.setup();
    render(<AgentLauncher transactionId="txn-42" />);

    await user.click(screen.getByRole("button", { name: /open evidence intelligence assistant/i }));
    expect(await screen.findByRole("dialog", { name: /evidence intelligence assistant/i })).toBeInTheDocument();
    expect(await screen.findByText(/Agent context: txn-42/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /close evidence intelligence assistant/i })).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: /evidence intelligence assistant/i })).not.toBeInTheDocument();
  });

  it("does not select an arbitrary transaction from a general workspace page", async () => {
    const user = userEvent.setup();
    render(<AgentLauncher />);

    await user.click(screen.getByRole("button", { name: /open evidence intelligence assistant/i }));
    expect(await screen.findByText(/Agent context: none; first selection: false/i)).toBeInTheDocument();
  });
});
