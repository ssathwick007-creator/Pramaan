import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

export type SupportedLocale = "en" | "hi" | "ta";

export const LOCALE_OPTIONS: Array<{ code: SupportedLocale; label: string; nativeLabel: string }> = [
  { code: "en", label: "English", nativeLabel: "English" },
  { code: "hi", label: "Hindi", nativeLabel: "हिन्दी" },
  { code: "ta", label: "Tamil", nativeLabel: "தமிழ்" },
];

const MESSAGES: Record<SupportedLocale, Record<string, string>> = {
  en: {
    "nav.workspace": "Workspace",
    "nav.documentManagement": "Document Management",
    "nav.intelligence": "Intelligence",
    "nav.account": "Account",
    "nav.dashboard": "Dashboard",
    "nav.transactions": "Transactions",
    "nav.documents": "Evidence Documents",
    "nav.verification": "Document Verification",
    "nav.readiness": "Missing Documents",
    "nav.reports": "Reports",
    "nav.evidenceIntelligence": "Evidence Analysis",
    "nav.settings": "Settings",
    "nav.businessProfile": "Business Profile",
    "header.notifications": "Notifications",
    "header.markAllRead": "Mark all as read",
    "header.markAsRead": "Mark as read",
    "header.noNotifications": "All workspace notifications are up to date.",
    "header.signOut": "Sign Out",
    "header.language": "Language",
    "header.accountSettings": "Account Settings",
    "dashboard.welcome": "Welcome back",
    "dashboard.refresh": "Refresh",
    "dashboard.createTransaction": "Create Transaction",
    "dashboard.openTransactions": "Open Transactions",
    "dashboard.workspaceSettings": "Business Profile",
    "dashboard.activeClaims": "Active Claim Cases",
    "dashboard.evidenceDocs": "Evidence Documents",
    "dashboard.readyForReview": "Ready for Review",
    "dashboard.attentionItems": "Attention Items",
    "dashboard.transactionOverview": "Transaction Overview",
    "dashboard.portfolioReadiness": "Portfolio Evidence Readiness",
    "dashboard.evidenceClassification": "Evidence Classification",
    "dashboard.recentActivity": "Recent Transaction Activity",
    "dashboard.attentionQueue": "Attention Queue",
    "dashboard.quickActions": "Quick Actions",
    "admin.console": "Platform Admin Console",
    "admin.overview": "Overview",
    "admin.businesses": "Businesses",
    "admin.accounts": "Accounts",
    "admin.systemHealth": "System Health & Audit",
    "admin.registeredUsers": "Registered Users",
    "admin.msmeWorkspaces": "MSME Workspaces",
    "admin.claimTransactions": "Claim Transactions",
    "admin.evidenceDocuments": "Evidence Documents",
    "admin.verificationActivity": "Verification Activity",
    "admin.platformHealth": "Platform Health",
  },
  hi: {
    "nav.workspace": "कार्यक्षेत्र",
    "nav.documentManagement": "दस्तावेज़ प्रबंधन",
    "nav.intelligence": "साक्ष्य विश्लेषण",
    "nav.account": "खाता",
    "nav.dashboard": "डैशबोर्ड",
    "nav.transactions": "लेन-देन",
    "nav.documents": "साक्ष्य दस्तावेज़",
    "nav.verification": "दस्तावेज़ सत्यापन",
    "nav.readiness": "अनुपलब्ध दस्तावेज़",
    "nav.reports": "रिपोर्ट",
    "nav.evidenceIntelligence": "साक्ष्य जांच",
    "nav.settings": "सेटिंग्स",
    "nav.businessProfile": "व्यवसाय प्रोफ़ाइल",
    "header.notifications": "सूचनाएं",
    "header.markAllRead": "सभी को पठित चिह्नित करें",
    "header.markAsRead": "पठित चिह्नित करें",
    "header.noNotifications": "सभी कार्यक्षेत्र सूचनाएं अद्यतन हैं।",
    "header.signOut": "साइन आउट",
    "header.language": "भाषा",
    "header.accountSettings": "खाता सेटिंग्स",
    "dashboard.welcome": "वापसी पर स्वागत है",
    "dashboard.refresh": "रीफ़्रेश",
    "dashboard.createTransaction": "नया लेन-देन बनाएं",
    "dashboard.openTransactions": "लेन-देन खोलें",
    "dashboard.workspaceSettings": "व्यवसाय प्रोफ़ाइल",
    "dashboard.activeClaims": "सक्रिय भुगतान दावे",
    "dashboard.evidenceDocs": "साक्ष्य दस्तावेज़",
    "dashboard.readyForReview": "समीक्षा के लिए तैयार",
    "dashboard.attentionItems": "ध्यान देने योग्य मामले",
    "dashboard.transactionOverview": "लेन-देन गतिविधि अवलोकन",
    "dashboard.portfolioReadiness": "पोर्टफोलियो साक्ष्य तैयारी",
    "dashboard.evidenceClassification": "साक्ष्य वर्गीकरण",
    "dashboard.recentActivity": "हाल की लेन-देन गतिविधि",
    "dashboard.attentionQueue": "ध्यान देने योग्य कतार",
    "dashboard.quickActions": "त्वरित कार्य",
    "admin.console": "प्लेटफ़ॉर्म एडमिन कंसोल",
    "admin.overview": "अवलोकन",
    "admin.businesses": "व्यवसाय",
    "admin.accounts": "खाते",
    "admin.systemHealth": "सिस्टम स्वास्थ्य और ऑडिट",
    "admin.registeredUsers": "पंजीकृत उपयोगकर्ता",
    "admin.msmeWorkspaces": "MSME कार्यक्षेत्र",
    "admin.claimTransactions": "दावा लेन-देन",
    "admin.evidenceDocuments": "साक्ष्य दस्तावेज़",
    "admin.verificationActivity": "सत्यापन गतिविधि",
    "admin.platformHealth": "प्लेटफ़ॉर्म स्वास्थ्य",
  },
  ta: {
    "nav.workspace": "பணியிடம்",
    "nav.documentManagement": "ஆவண மேலாண்மை",
    "nav.intelligence": "ஆதார பகுப்பாய்வு",
    "nav.account": "கணக்கு",
    "nav.dashboard": "முகப்பு",
    "nav.transactions": "பரிவர்த்தனைகள்",
    "nav.documents": "ஆதார ஆவணங்கள்",
    "nav.verification": "ஆவண சரிபார்ப்பு",
    "nav.readiness": "விடுபட்ட ஆவணங்கள்",
    "nav.reports": "அறிக்கைகள்",
    "nav.evidenceIntelligence": "ஆதார ஆய்வு",
    "nav.settings": "அமைப்புகள்",
    "nav.businessProfile": "வணிக சுயவிவரம்",
    "header.notifications": "அறிவிப்புகள்",
    "header.markAllRead": "அனைத்தையும் படித்ததாக குறி",
    "header.markAsRead": "படித்ததாக குறி",
    "header.noNotifications": "புதிய பணியிட அறிவிப்புகள் எதுவும் இல்லை.",
    "header.signOut": "வெளியேறு",
    "header.language": "மொழி",
    "header.accountSettings": "கணக்கு அமைப்புகள்",
    "dashboard.welcome": "நல்வரவு",
    "dashboard.refresh": "புதுப்பி",
    "dashboard.createTransaction": "புதிய பரிவர்த்தனை",
    "dashboard.openTransactions": "பரிவர்த்தனைகள்",
    "dashboard.workspaceSettings": "வணிக சுயவிவரம்",
    "dashboard.activeClaims": "செயலில் உள்ள கோரிக்கைகள்",
    "dashboard.evidenceDocs": "ஆதார ஆவணங்கள்",
    "dashboard.readyForReview": "மதிப்பாய்விற்கு தயார்",
    "dashboard.attentionItems": "கவனம் தேவைப்படுபவை",
    "dashboard.transactionOverview": "பரிவர்த்தனை செயல்பாடு",
    "dashboard.portfolioReadiness": "ஆதார தயார்நிலை",
    "dashboard.evidenceClassification": "ஆதார வகைப்பாடு",
    "dashboard.recentActivity": "சமீபத்திய பரிவர்த்தனைகள்",
    "dashboard.attentionQueue": "கவனப் பட்டியல்",
    "dashboard.quickActions": "விரைவு செயல்கள்",
    "admin.console": "தள நிர்வாக மையம்",
    "admin.overview": "மேலோட்டம்",
    "admin.businesses": "நிறுவனங்கள்",
    "admin.accounts": "கணக்குகள்",
    "admin.systemHealth": "கணினி நிலை & தணிக்கை",
    "admin.registeredUsers": "பதிவுசெய்த பயனர்கள்",
    "admin.msmeWorkspaces": "MSME பணியிடங்கள்",
    "admin.claimTransactions": "கோரிக்கை பரிவர்த்தனைகள்",
    "admin.evidenceDocuments": "ஆதார ஆவணங்கள்",
    "admin.verificationActivity": "சரிபார்ப்பு செயல்பாடு",
    "admin.platformHealth": "தள ஆரோக்கியம்",
  },
};

const STORAGE_KEY = "pramaan.locale";

interface I18nContextValue {
  locale: SupportedLocale;
  setLocale: (next: SupportedLocale) => void;
  t: (key: string, fallback?: string) => string;
}

const DEFAULT_VALUE: I18nContextValue = {
  locale: "en",
  setLocale: () => {},
  t: (key: string, fallback?: string) => MESSAGES.en[key] ?? fallback ?? key,
};

const I18nContext = createContext<I18nContextValue>(DEFAULT_VALUE);

function readStoredLocale(): SupportedLocale {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === "en" || raw === "hi" || raw === "ta") return raw;
  } catch {
    // Ignore storage read errors in restricted test environments
  }
  return "en";
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<SupportedLocale>(() => readStoredLocale());

  const setLocale = useCallback((next: SupportedLocale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage write errors
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const t = useCallback(
    (key: string, fallback?: string) => {
      return MESSAGES[locale]?.[key] ?? MESSAGES.en[key] ?? fallback ?? key;
    },
    [locale],
  );

  return (
    <I18nContext.Provider value={{ locale, setLocale, t }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
