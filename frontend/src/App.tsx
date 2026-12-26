import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { LoginPage } from "@/features/auth/LoginPage";
import { RegisterPage } from "@/features/auth/RegisterPage";
import { DashboardPage } from "@/pages/DashboardPage";
import { DocumentsPage } from "@/pages/DocumentsPage";
import { EvidenceIntelligencePage } from "@/pages/EvidenceIntelligencePage";
import { ReadinessPage } from "@/pages/ReadinessPage";
import { ReportsPage } from "@/pages/ReportsPage";
import { TransactionsPage } from "@/pages/TransactionsPage";
import { VerificationPage } from "@/pages/VerificationPage";

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />

        <Route element={<AppShell />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/transactions" element={<TransactionsPage />} />
          <Route path="/documents" element={<DocumentsPage />} />
          <Route path="/verification" element={<VerificationPage />} />
          <Route path="/evidence-intelligence" element={<EvidenceIntelligencePage />} />
          <Route path="/readiness" element={<ReadinessPage />} />
          <Route path="/reports" element={<ReportsPage />} />
        </Route>

        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
