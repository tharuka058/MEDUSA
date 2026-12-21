import { useLocalizedDocument, type Language } from "./i18n";
import { DetectionWorkspace } from "../features/analysis/DetectionWorkspace";
import { EvidenceVault } from "../features/vault/Vault";
import { PrivacyControls, PrivacyProvider, QuickExit } from "../features/vault/PrivacyControls";
import { lockEvidenceViews, QUICK_EXIT_EVENT } from "../features/vault/privacy";
import { useOnline } from "../features/offline/network";
import { EmergencyAlertButton } from "../features/emergency/EmergencyAlert";
import { AuthPage } from "../features/auth/AuthPage";
import { Protected, useAuth } from "../features/auth/session";
import { CaseDashboard } from "../features/cases/CaseDashboard";
import { Companion } from "../features/companion/Companion";
import { createContext, lazy, Suspense, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import heroGuardian from "../assets/medusa-hero-guardian.webp";
import { ExposureResponse, Firewall, PrivacyAudit } from "../features/prevention/Prevention";
import {
  createBrowserRouter,
  Link,
  Navigate,
  Outlet,
  useLocation,
  useParams,
} from "react-router";

const AdvancedWorkspace = lazy(() => import("../features/advanced/AdvancedWorkspace").then((module) => ({ default: module.AdvancedWorkspace })));
const ReportingWorkspace = lazy(() => import("../features/reporting/ReportingWorkspace").then((module) => ({ default: module.ReportingWorkspace })));
const OfflineWorkspace = lazy(() => import("../features/offline/OfflineWorkspace").then((module) => ({ default: module.OfflineWorkspace })));
const Integrations = lazy(() => import("../features/integrations/Integrations").then((module) => ({ default: module.Integrations })));
const IncidentLog = lazy(() => import("../features/incidents/IncidentLog").then((module) => ({ default: module.IncidentLog })));
const ForgotPasswordPage = lazy(() => import("../features/auth/PasswordReset").then((module) => ({ default: module.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import("../features/auth/PasswordReset").then((module) => ({ default: module.ResetPasswordPage })));
const Academy = lazy(() => import("../features/prevention/Academy").then((module) => ({ default: module.Academy })));

const RecoveryWorkspace = lazy(() => import("../features/reporting/SupportWorkspaces").then((module) => ({ default: module.RecoveryWorkspace })));
const ResourcesWorkspace = lazy(() => import("../features/reporting/SupportWorkspaces").then((module) => ({ default: module.ResourcesWorkspace })));
const TrustedCircle = lazy(() => import("../features/reporting/SupportWorkspaces").then((module) => ({ default: module.TrustedCircle })));

type Theme = "light" | "dark";

interface PreferencesContextValue {
  theme: Theme;
  setTheme: (next: Theme) => void;
  language: Language;
  setLanguage: (next: Language) => void;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

function readStoredTheme(): Theme {
  return localStorage.getItem("medusa-theme") === "dark" ? "dark" : "light";
}

function readStoredLanguage(): Language {
  const saved = localStorage.getItem("medusa-language");
  return saved === "si" || saved === "ta" ? saved : "en";
}

function usePreferences() {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error("usePreferences must be used within RootLayout");
  return ctx;
}

function RootLayout() {
  const [theme, setTheme] = useState<Theme>(readStoredTheme);
  const [language, setLanguage] = useState<Language>(readStoredLanguage);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const location = useLocation();
  const [exited, setExited] = useState(false);
  useEffect(() => {
    const clear = () => setExited(true);
    window.addEventListener(QUICK_EXIT_EVENT, clear);
    return () => window.removeEventListener(QUICK_EXIT_EVENT, clear);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("medusa-theme", theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = language;
    localStorage.setItem("medusa-language", language);
  }, [language]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === "medusa-theme") setTheme(readStoredTheme());
      if (event.key === "medusa-language") setLanguage(readStoredLanguage());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useLocalizedDocument(language, rootRef, location.pathname);

  const value = useMemo(() => ({ theme, setTheme, language, setLanguage }), [theme, language]);

  return (
    <PreferencesContext.Provider value={value}>
      <div ref={rootRef}>
        {!exited && <Suspense fallback={<p className="page" role="status">Loading workspace…</p>}><Outlet /></Suspense>}
      </div>
    </PreferencesContext.Provider>
  );
}

type IconName =
  | "grid" | "scan" | "network" | "vault" | "heart" | "shield" | "eye"
  | "spark" | "user" | "pin" | "activity" | "map" | "plan" | "users"
  | "file" | "scale" | "learn" | "link" | "settings" | "moon" | "sun"
  | "bell" | "lock" | "arrow" | "check" | "upload" | "menu" | "close" | "home" | "chevron";

const paths: Record<IconName, ReactNode> = {
  grid: <><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></>,
  scan: <><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><circle cx="12" cy="12" r="3"/></>,
  network: <><circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="m10.7 7.2-4.3 8.6M13.3 7.2l4.3 8.6M7.5 18h9"/></>,
  vault: <><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="12" cy="12" r="3"/><path d="M12 9v3l2 1M7 4v16"/></>,
  heart: <path d="M20.8 4.7a5.5 5.5 0 0 0-7.8 0L12 5.8l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.4 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/>,
  shield: <path d="M12 22s8-3.8 8-10V5l-8-3-8 3v7c0 6.2 8 10 8 10Z"/>,
  eye: <><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/></>,
  spark: <path d="m12 2 1.4 5.1L18 9l-4.6 1.9L12 16l-1.4-5.1L6 9l4.6-1.9L12 2ZM5 16l.8 2.2L8 19l-2.2.8L5 22l-.8-2.2L2 19l2.2-.8L5 16Z"/>,
  user: <><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></>,
  pin: <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2"/></>,
  activity: <path d="M3 12h4l2-6 4 12 2-6h6"/>,
  map: <><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Z"/><path d="M9 3v15M15 6v15"/></>,
  plan: <><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/></>,
  users: <><circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M17 14a5 5 0 0 1 4 5"/></>,
  file: <><path d="M6 2h8l4 4v16H6V2Z"/><path d="M14 2v5h5M9 13h6M9 17h4"/></>,
  scale: <><path d="M12 3v18M5 6h14M5 6l-3 6h6L5 6ZM19 6l-3 6h6l-3-6ZM8 21h8"/></>,
  learn: <><path d="m2 7 10-4 10 4-10 4L2 7Z"/><path d="M6 9v6c3 3 9 3 12 0V9"/></>,
  link: <><path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.2 1.2"/><path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1.2-1.2"/></>,
  settings: <><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.6v-.2h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z"/></>,
  moon: <path d="M20 15.5A9 9 0 0 1 8.5 4 8 8 0 1 0 20 15.5Z"/>,
  sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></>,
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z"/><path d="M10 21h4"/></>,
  lock: <><rect x="4" y="10" width="16" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></>,
  arrow: <><path d="M5 12h14M13 6l6 6-6 6"/></>,
  check: <path d="m5 12 4 4L19 6"/>,
  upload: <><path d="M12 16V3M7 8l5-5 5 5"/><path d="M4 15v5h16v-5"/></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16"/>,
  chevron: <path d="m6 9 6 6 6-6"/>,
  close: <path d="m6 6 12 12M18 6 6 18"/>,
  home: <><path d="m3 11 9-8 9 8"/><path d="M5 10v11h14V10M9 21v-7h6v7"/></>,
};

function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return <svg aria-hidden="true" className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function Logo({ compact = false }: { compact?: boolean }) {
  return <Link to="/" className="logo" aria-label="MEDUSA home">
    <svg className="logo-mark" viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <linearGradient id="medusa-g" x1="5" y1="42" x2="42" y2="4"><stop stopColor="#86133F"/><stop offset=".42" stopColor="#C2185B"/><stop offset=".78" stopColor="#D65387"/><stop offset="1" stopColor="#E9B8C8"/></linearGradient>
        <filter id="logo-glow"><feDropShadow dx="0" dy="3" stdDeviation="2.5" floodColor="#C2185B" floodOpacity=".35"/></filter>
      </defs>
      <path filter="url(#logo-glow)" fill="url(#medusa-g)" stroke="#86133F" strokeWidth="1.2" d="M24 2.5 42 9v13.4C42 34.8 31.8 42.2 24 46 16.2 42.2 6 34.8 6 22.4V9l18-6.5Z"/>
      <path fill="#FFFFFF" d="M16.2 14.2c3-3.1 6.3-2.2 7.8.3 1.5-2.5 4.8-3.4 7.8-.3-1.8.2-3.4 1.5-3.7 3.5-.5 3.1 2.1 4.4 3.7 6.7-1.9-1-3.8-1.2-5.5-.2 3 2.2 4.1 5.8 2.7 9.1-.7-2.2-2.5-3.7-5-4.2-2.5.5-4.3 2-5 4.2-1.4-3.3-.3-6.9 2.7-9.1-1.7-1-3.6-.8-5.5.2 1.6-2.3 4.2-3.6 3.7-6.7-.3-2-1.9-3.3-3.7-3.5Z"/>
      <path fill="none" stroke="#D4AF68" strokeWidth="1.7" strokeLinecap="round" d="M13 28c-3 2.5-2.7 5.7.5 7.6M35 28c3 2.5 2.7 5.7-.5 7.6"/>
    </svg>
    {!compact && <span>MEDUSA<small>Intelligent protection</small></span>}
  </Link>;
}

type NavItem = { label: string; path: string; icon: IconName };

// The sidebar groups pages by what the person is trying to do. Older paths that open the same screens
// (harassment-radar, threat-map, doxxing-defense, settings, safety-plan) still work but are not listed twice.
const navGroups: { title: string; icon?: IconName; items: NavItem[] }[] = [
  { title: "Start here", items: [{ label: "Dashboard", path: "/app", icon: "grid" }] },
  { title: "Something happened", icon: "activity", items: [
    { label: "Check messages", path: "/app/detection", icon: "scan" },
    { label: "Evidence Vault", path: "/app/vault", icon: "vault" },
    { label: "Incident Log", path: "/app/module/incident-log", icon: "file" },
    { label: "Connect incidents", path: "/app/attack-chain", icon: "network" },
    { label: "Prepare a report", path: "/app/reports", icon: "plan" },
  ] },
  { title: "Check something", icon: "scan", items: [
    { label: "Check a photo", path: "/app/module/deepfake-scan", icon: "eye" },
    { label: "Check a fake profile", path: "/app/module/impersonation-watch", icon: "user" },
    { label: "Check before sharing", path: "/app/module/identity-shield", icon: "shield" },
  ] },
  { title: "Stay safer", icon: "shield", items: [
    { label: "Privacy checklist", path: "/app/module/account-monitor", icon: "activity" },
    { label: "If your details leak", path: "/app/module/exposure-response", icon: "pin" },
    { label: "Learning Hub", path: "/app/module/learning-hub", icon: "learn" },
  ] },
  { title: "Get support", icon: "heart", items: [
    { label: "Recovery Centre", path: "/app/recovery", icon: "heart" },
    { label: "Trusted Circle", path: "/app/module/trusted-circle", icon: "users" },
    { label: "Legal help", path: "/app/module/legal-resources", icon: "scale" },
  ] },
  { title: "Settings", items: [
    { label: "Privacy settings", path: "/app/privacy", icon: "lock" },
    { label: "Optional features", path: "/app/module/integrations", icon: "link" },
    { label: "Offline tools", path: "/offline", icon: "settings" },
  ] },
];

const sidebarAliases: Record<string, string> = {
  "/app/module/harassment-radar": "/app/detection",
  "/app/module/threat-map": "/app/attack-chain",
  "/app/module/intelligence-graph": "/app/attack-chain",
  "/app/module/doxxing-defense": "/app/module/identity-shield",
  "/app/module/privacy-audit": "/app/module/account-monitor",
  "/app/module/safety-plan": "/app/recovery",
  "/app/module/settings": "/app/privacy",
};

function SidebarNavigation() {
  const { pathname, key } = useLocation();
  const path = pathname.toLowerCase().replace(/\/+$/, "");
  const current = sidebarAliases[path] ?? path;
  const active = navGroups.find(group => group.icon && group.items.some(item => item.path === current));
  const [expanded, setExpanded] = useState(active);
  const nav = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    setExpanded(active);
  }, [key, active]);

  useLayoutEffect(() => {
    const element = nav.current;
    if (!element) return;
    // Scroll only this menu, never the page underneath the mobile drawer.
    const reveal = (event?: TransitionEvent) => {
      if (event && event.propertyName !== "grid-template-rows") return;
      const target = element.querySelector<HTMLElement>('button[aria-expanded="true"]') ??
        element.querySelector<HTMLElement>('a[aria-current="page"]');
      if (!target || target.closest("[inert]")) return;
      const bounds = element.getBoundingClientRect();
      const header = target.getBoundingClientRect();
      const bottom = target.parentElement!.getBoundingClientRect().bottom;
      if (header.top < bounds.top) element.scrollTop += header.top - bounds.top;
      else if (bottom > bounds.bottom) element.scrollTop += Math.min(header.top - bounds.top, bottom - bounds.bottom);
    };
    reveal();
    element.addEventListener("transitionend", reveal);
    return () => element.removeEventListener("transitionend", reveal);
  }, [expanded, key]);

  function renderGroup(group: typeof navGroups[number]) {
      const links = <ul>{group.items.map(item => {
        const selected = item.path === current;
        return <li key={item.path}><Link to={item.path} className={selected ? "active" : undefined}
          aria-current={selected ? "page" : undefined}>
          <Icon name={item.icon}/><span>{item.label}</span>
        </Link></li>;
      })}</ul>;
      if (!group.icon) return <div className="nav-group" key={group.title}>
        <p className="nav-label">{group.title}</p>{links}
      </div>;
      const show = group === expanded;
      const id = "nav-panel-" + group.icon;
      return <div key={group.title} className="nav-group">
        <button type="button" className="nav-toggle" aria-expanded={show} aria-controls={id}
          onClick={() => setExpanded(show ? undefined : group)}>
          <Icon name={group.icon}/><span>{group.title}</span><Icon name="chevron"/>
        </button>
        <div className="nav-panel" id={id} inert={!show} aria-hidden={!show}>{links}</div>
      </div>;
  }

  return <nav className="module-nav" aria-label="MEDUSA modules">
    <div className="nav-primary" ref={nav}>{navGroups.slice(0, -1).map(renderGroup)}</div>
    <div className="nav-settings">{renderGroup(navGroups[navGroups.length - 1])}</div>
  </nav>;
}

function ThemeButton({ theme, setTheme }: { theme: Theme; setTheme: (v: Theme) => void }) {
  return <button className="icon-button" onClick={() => setTheme(theme === "light" ? "dark" : "light")} aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}>
    <Icon name={theme === "light" ? "moon" : "sun"} />
  </button>;
}

function AppShell() {
  const auth = useAuth();
  const [signOutError, setSignOutError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  async function signOut() {
    lockEvidenceViews();
    setSigningOut(true);
    setSignOutError("");
    try {
      await auth.logout();
    } catch {
      setSignOutError("Unable to sign out. Please try again.");
    } finally {
      setSigningOut(false);
    }
  }
  const { theme, setTheme, language, setLanguage } = usePreferences();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const online = useOnline();
  // Pages that still work offline: the local vault and inspection, and the two pages backed by the saved public library.
  const localPaths = ["/app/vault", "/app/module/identity-shield", "/app/module/doxxing-defense",
    "/app/module/legal-resources", "/app/module/learning-hub"];
  const closeMenu = useRef<HTMLButtonElement>(null);
  const openMenu = useRef<HTMLButtonElement>(null);
  const restoreMenuFocus = useRef(false);
  function dismissMenu() {
    restoreMenuFocus.current = true;
    setOpen(false);
  }
  useEffect(() => setOpen(false), [location.key]);
  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 820px)");
    const closeOnDesktop = () => {
      if (!mobile.matches) setOpen(false);
    };
    mobile.addEventListener("change", closeOnDesktop);
    return () => mobile.removeEventListener("change", closeOnDesktop);
  }, []);
  useLayoutEffect(() => {
    if (!open && restoreMenuFocus.current) {
      restoreMenuFocus.current = false;
      openMenu.current?.focus();
    }
  }, [open]);
  useEffect(() => {
    if (!open) return;
    closeMenu.current?.focus();
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismissMenu();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [open]);
  return <div className="app-shell">
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <aside id="workspace-navigation" className={`sidebar ${open ? "is-open" : ""}`}>
      <div className="sidebar-top"><Logo/><button ref={closeMenu} className="mobile-close" onClick={dismissMenu} aria-label="Close navigation"><Icon name="close"/></button></div>
      <SidebarNavigation/>
      {open && <QuickExit/>}
      <label className="sidebar-language">Language<select value={language} onChange={(event) => setLanguage(event.target.value as Language)}>
        <option value="en">English</option><option value="si">සිංහල</option><option value="ta">தமிழ்</option>
      </select></label>
    </aside>
    {open && <button className="sidebar-scrim" tabIndex={-1} onClick={dismissMenu} aria-label="Close menu"/>}
    <main className="app-main" id="main-content" tabIndex={-1} inert={open}>
      <header className="topbar">
        <button ref={openMenu} className="mobile-menu icon-button" onClick={() => setOpen(true)} aria-label="Open navigation"
          aria-expanded={open} aria-controls="workspace-navigation"><Icon name="menu"/></button>
        <div className="mobile-brand"><Logo compact/></div>
        {!open && <QuickExit />}
        <div className="topbar-tools">
          <label className="language"><span className="sr-only">Language</span><select aria-label="Language" value={language} onChange={(event) => setLanguage(event.target.value as Language)}><option value="en">English</option><option value="si">සිංහල</option><option value="ta">தமிழ்</option></select></label>
          <ThemeButton theme={theme} setTheme={setTheme}/>
          <Link className="icon-button notification" aria-label="Safety alerts" to="/app/attack-chain#safety-alerts"><Icon name="bell"/></Link>
          <span className="avatar" aria-label="Profile initials">{auth.user?.avatar_initials}</span>
          <button className="soft-button phase-signout" disabled={signingOut} onClick={() => void signOut()}>{signingOut ? "Signing out..." : "Sign out"}</button>
          <Companion language={language} />
        </div>
      </header>
      {signOutError && <p className="phase-error page" role="alert">{signOutError}</p>}
      {language !== "en" && <p className="page offline-notice">Privacy and safety translations need native-speaker review.</p>}
      {!online && <p className="page offline-notice" role="status">You are offline. Server features are unavailable. <Link to="/offline">Open offline tools</Link></p>}
      {online || localPaths.includes(location.pathname) ? <Outlet/> :
        <section className="page"><h1>You're offline</h1>
          <p>This page needs an internet connection. Your Evidence Vault still works on this device.</p><Link className="button" to="/app/vault">Open Evidence Vault</Link></section>}
    </main>
    <EmergencyAlertButton language={language} />
  </div>;
}

function AuthRoute({ mode }: { mode: "login" | "register" }) {
  const { language, setLanguage } = usePreferences();
  return <AuthPage key={mode} mode={mode} language={language} setLanguage={setLanguage} />;
}

function OfflineRoute() {
  const { language, setLanguage, theme, setTheme } = usePreferences();
  return <><div className="page vault-row offline-toolbar">
    <label>Language<select value={language} onChange={(event) => setLanguage(event.target.value as Language)}>
      <option value="en">English</option><option value="si">සිංහල</option><option value="ta">தமிழ்</option>
    </select></label><ThemeButton theme={theme} setTheme={setTheme} />
  </div><OfflineWorkspace language={language} /><EmergencyAlertButton language={language} /></>;
}

function ShieldVisual() {
  return <div className="shield-scene" aria-label="Translucent protective digital shield illustration" role="img">
    <div className="orbit orbit-one"/><div className="orbit orbit-two"/>
    {[0,1,2,3,4,5,6].map((i) => <i key={i} className={`particle p${i}`}/>)}
    <img className="hero-shield hero-shield-image" src={heroGuardian} alt=""/>
    <div className="floating-card fc-one"><span><Icon name="shield" size={18}/></span><div><small>Identity protection</small><strong>Feature preview</strong></div><i>Explore</i></div>
    <div className="floating-card fc-two"><span><Icon name="spark" size={18}/></span><div><small>AI analysis</small><strong>Demo interface</strong></div></div>
  </div>;
}

function Landing() {
  const online = useOnline();
  const { theme, setTheme, language, setLanguage } = usePreferences();
  if (!online) return <Navigate to="/offline" replace />;
  return <div className="landing">
    <nav className="landing-nav"><Logo/><div className="landing-links"><a href="#">Home</a><Link to="/app">Dashboard</Link><a href="#platform">Platform</a><a href="#safety">Safety</a><a href="#mission">Our mission</a></div><div className="landing-actions"><label className="language landing-language"><span className="sr-only">Language</span><select aria-label="Language" value={language} onChange={(event) => setLanguage(event.target.value as Language)}><option value="en">English</option><option value="si">සිංහල</option><option value="ta">தமிழ்</option></select></label><ThemeButton theme={theme} setTheme={setTheme}/><Link className="soft-button" to="/app">Dashboard <Icon name="arrow" size={16}/></Link></div></nav>
    <section className="hero">
      <div className="mesh mesh-one"/><div className="mesh mesh-two"/>
      <div className="hero-copy">
        <div className="eyebrow"><i/><span>Smart online safety for women</span></div>
        <h1>Your Identity.<br/>Your Safety.<br/><em>Your Power.</em></h1>
        <p>Spot online abuse. Save proof. Get clear help. Your privacy comes first.</p>
        <div className="hero-actions"><Link to="/app" className="button">Get started <Icon name="arrow"/></Link><Link to="/app/attack-chain" className="glass-button"><span><Icon name="spark" size={17}/></span>See how it works</Link></div>
        <div className="trust-row"><div className="faces"><i>01</i><i>02</i><i>03</i><i>04</i></div><div><strong>Designed for safer digital lives</strong><span><b>◆</b> Privacy-first product vision</span></div></div>
      </div>
      <ShieldVisual/>
    </section>
    <section id="platform" className="feature-strip">
      <div><span><Icon name="eye"/></span><strong>Spot</strong><p>Find signs of online harm</p></div>
      <div><span><Icon name="network"/></span><strong>Understand</strong><p>See how events may connect</p></div>
      <div><span><Icon name="vault"/></span><strong>Save</strong><p>Keep your proof in one place</p></div>
      <div><span><Icon name="heart"/></span><strong>Recover</strong><p>Find help and next steps</p></div>
    </section>
    <section id="safety" className="landing-section">
      <div className="section-heading"><span>One safe space</span><h2>See the <em>whole picture.</em></h2><p>MEDUSA brings your safety tools together. Each step is clear and easy to follow.</p></div>
      <div className="preview-grid">
        <article className="preview-card detection-preview"><div className="card-kicker"><span><Icon name="scan"/></span>AI Detection Centre</div><h3>Review the signs.<br/>Choose your next step.</h3><div className="scan-line"/><div className="mini-result"><span className="status safe"><Icon name="spark" size={14}/></span><div><strong>Example result</strong><small>Analysis interface preview</small></div><b>Demo</b></div></article>
        <article className="preview-card chain-preview"><div className="card-kicker"><span><Icon name="network"/></span>Attack-Chain Intelligence</div><h3>See the pattern,<br/>not just the incident.</h3><div className="mini-nodes"><i/><i/><i/><i/><svg viewBox="0 0 300 90"><path d="M20 45C75 5 95 75 150 45s70-35 130 0"/></svg></div></article>
        <article className="preview-card support-preview"><div className="card-kicker"><span><Icon name="heart"/></span>Recovery Centre</div><h3>You don’t have to<br/>navigate it alone.</h3><div className="support-pills"><span>Personal safety plan</span><span>Trauma-informed support</span><span>Legal guidance</span></div></article>
      </div>
    </section>
    <footer id="mission"><Logo/><p>Safety is a right. Technology should protect it.</p><span>© 2026 MEDUSA · Privacy by design</span></footer>
  </div>;
}

function PageHeader({ eyebrow, title, text, actions }: { eyebrow?: string; title: string; text: string; actions?: ReactNode }) {
  return <div className="page-header"><div>{eyebrow && <span className="page-eyebrow">{eyebrow}</span>}<h1>{title}</h1><p>{text}</p></div>{actions && <div className="page-actions">{actions}</div>}</div>;
}

function Detection() {
  const location = useLocation();
  const caseId = typeof location.state?.caseId === "string" ? location.state.caseId : "";
  const incidentId = typeof location.state?.incidentId === "string" ? location.state.incidentId : "";
  return <div className="page">
    <DetectionWorkspace key={location.key} initialCaseId={caseId} initialIncidentId={incidentId} />
    <p className="page-next">Have a longer chat to look at? <Link to="/app/module/conversation-patterns">Check a whole conversation</Link></p>
  </div>;
}

const LazyAttackChain = lazy(() => import("../features/attack-chain/AttackChain")
  .then(({ AttackChainWorkspace }) => ({ default: AttackChainWorkspace })));

function AttackChain() {
  return <Suspense fallback={<p className="page" role="status">Loading case graph…</p>}><LazyAttackChain /></Suspense>;
}

function ModulePage() {
  const { slug = "" } = useParams();
  const { language } = usePreferences();
  if (slug === "threat-map" || slug === "intelligence-graph") return <AttackChain />;
  if (slug === "legal-resources") return <ResourcesWorkspace language={language} />;
  if (slug === "trusted-circle") return <TrustedCircle />;
  if (slug === "safety-plan") return <RecoveryWorkspace />;
  if (slug === "settings") return <PrivacyControls />;
  if (slug === "harassment-radar") return <Detection />;
  if (slug === "deepfake-scan") return <div className="page"><AdvancedWorkspace key="image" mode="image" /></div>;
  if (slug === "impersonation-watch") return <div className="page"><AdvancedWorkspace key="profile" mode="profile" /></div>;
  if (slug === "conversation-patterns") return <div className="page"><AdvancedWorkspace key="conversation" mode="conversation" /></div>;
  if (slug === "identity-shield" || slug === "doxxing-defense") return <Firewall />;
  if (slug === "account-monitor" || slug === "privacy-audit") return <PrivacyAudit />;
  if (slug === "learning-hub") return <Academy key={language} initialLanguage={language} />;
  if (slug === "exposure-response") return <ExposureResponse />;
  if (slug === "incident-log") return <IncidentLog />;
  if (slug === "integrations") return <Integrations />;
  return <div className="page">
    <PageHeader title="This page isn't available" text="The link may be old or mistyped. Your saved information is safe." />
    <Link className="button" to="/app">Go to your dashboard <Icon name="arrow" size={15}/></Link>
  </div>;
}

function NotFound() {
  return <div className="not-found"><Logo/><span>404</span><h1>We couldn't find that page</h1><p>The link may be old or mistyped. Your saved information is safe.</p><Link className="button" to="/app">Go to your dashboard</Link></div>;
}

export const router = createBrowserRouter([
  {
    Component: RootLayout,
    children: [
      { path: "/", Component: Landing },
      { path: "/offline", Component: OfflineRoute },
      { path: "/login", element: <AuthRoute mode="login" /> },
      { path: "/register", element: <AuthRoute mode="register" /> },
      { path: "/forgot-password", Component: ForgotPasswordPage },
      { path: "/reset-password", Component: ResetPasswordPage },
      { path: "/app", element: <Protected><PrivacyProvider><AppShell /></PrivacyProvider></Protected>, children: [
        { index: true, Component: CaseDashboard },
        { path: "detection", Component: Detection },
        { path: "attack-chain", Component: AttackChain },
        { path: "vault", Component: EvidenceVault },
        { path: "privacy", Component: PrivacyControls },
        { path: "reports", element: <ReportingWorkspace /> },
        { path: "recovery", Component: RecoveryWorkspace },
        { path: "module/:slug", Component: ModulePage },
      ]},
      { path: "*", Component: NotFound },
    ],
  },
]);
