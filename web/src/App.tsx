import { useEffect, useState, type ReactNode } from "react";
import { BarChart3, Boxes, Globe, KeyRound, LayoutDashboard, Languages, LogOut, Menu, MessageSquare, Moon, Network, ScrollText, Server, Settings2, Sun, Users, X } from "lucide-react";
import { setKey, setUnauthorizedHandler, getKey } from "./lib/api";
import { useI18n, type TKey } from "./lib/i18n";
import { cn } from "./lib/util";
import { IconButton } from "./components/ui";
import { Login } from "./pages/Login";
import { Overview } from "./pages/Overview";
import { Chat } from "./pages/Chat";
import { Accounts } from "./pages/Accounts";
import { Providers } from "./pages/Providers";
import { AccessKeys } from "./pages/AccessKeys";
import { Routing } from "./pages/Routing";
import { Domain } from "./pages/Domain";
import { Logs } from "./pages/Logs";
import { Settings } from "./pages/Settings";
import { Stats } from "./pages/Stats";
import { Models } from "./pages/Models";

const BASE = "/panel";

const ROUTES: { path: string; label: TKey; icon: ReactNode; page: () => ReactNode }[] = [
  { path: "", label: "nav.overview", icon: <LayoutDashboard />, page: () => <Overview /> },
  { path: "chat", label: "nav.chat", icon: <MessageSquare />, page: () => <Chat /> },
  { path: "stats", label: "nav.stats", icon: <BarChart3 />, page: () => <Stats /> },
  { path: "accounts", label: "nav.accounts", icon: <Users />, page: () => <Accounts /> },
  { path: "providers", label: "nav.providers", icon: <Server />, page: () => <Providers /> },
  { path: "models", label: "nav.models", icon: <Boxes />, page: () => <Models /> },
  { path: "access", label: "nav.access", icon: <KeyRound />, page: () => <AccessKeys /> },
  { path: "routing", label: "nav.routing", icon: <Network />, page: () => <Routing /> },
  { path: "domain", label: "nav.domain", icon: <Globe />, page: () => <Domain /> },
  { path: "logs", label: "nav.logs", icon: <ScrollText />, page: () => <Logs /> },
  { path: "settings", label: "nav.settings", icon: <Settings2 />, page: () => <Settings /> },
];

function currentRoute() {
  return location.pathname.replace(new RegExp(`^${BASE}/?`), "").replace(/\/$/, "");
}

export function navigate(path: string) {
  history.pushState(null, "", `${BASE}/${path}`);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

function useTheme() {
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    try {
      const saved = localStorage.getItem("lowcp.theme");
      if (saved === "light" || saved === "dark") return saved;
    } catch {
      /* ignore */
    }
    return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("lowcp.theme", theme);
    } catch {
      /* ignore */
    }
  }, [theme]);
  return [theme, () => setTheme(theme === "dark" ? "light" : "dark")] as const;
}

export function App() {
  const [authed, setAuthed] = useState(() => !!getKey());
  const [route, setRoute] = useState(currentRoute);
  const [menuOpen, setMenuOpen] = useState(false);
  const [theme, toggleTheme] = useTheme();
  const { t, lang, setLang } = useI18n();

  useEffect(() => {
    const onPop = () => setRoute(currentRoute());
    window.addEventListener("popstate", onPop);
    setUnauthorizedHandler(() => {
      setKey("");
      setAuthed(false);
    });
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => setMenuOpen(false), [route]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [menuOpen]);

  // Logging out or a 401 unmounts the panel content; never leave the drawer
  // (and its body scroll lock) behind for the login screen.
  useEffect(() => {
    if (!authed) setMenuOpen(false);
  }, [authed]);

  // A drawer opened on a phone must not survive a resize past the desktop breakpoint.
  useEffect(() => {
    const wide = matchMedia("(min-width: 768px)");
    const onChange = () => {
      if (wide.matches) setMenuOpen(false);
    };
    wide.addEventListener("change", onChange);
    return () => wide.removeEventListener("change", onChange);
  }, []);

  if (!authed) return <Login onDone={() => setAuthed(true)} />;

  const active = ROUTES.find((r) => r.path === route) ?? ROUTES[0];
  const logout = () => {
    setKey("");
    setAuthed(false);
  };

  return (
    <div className="flex min-h-full">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-line bg-surface px-3 py-4 md:flex">
        <div className="px-2.5 pt-1 pb-7">
          <div className="flex items-center gap-2">
            <span className="text-base font-semibold tracking-tight">low-cp</span>
            <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-2xs font-medium text-accent">{t("nav.console")}</span>
          </div>
        </div>
        <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto">
          {ROUTES.map((r) => (
            <NavLink key={r.path} active={r === active} onClick={() => navigate(r.path)} icon={r.icon}>
              {t(r.label)}
            </NavLink>
          ))}
        </nav>
        <div className="mt-3 flex items-center gap-1 border-t border-line px-1 pt-3">
          <button
            onClick={() => setLang(lang === "ru" ? "en" : "ru")}
            className="press inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted hover:bg-surface-2 hover:text-fg"
            title={t("nav.language")}
            aria-label={t("nav.language")}
          >
            <Languages className="size-4" />
            {lang.toUpperCase()}
          </button>
          <button
            onClick={toggleTheme}
            className="press inline-flex size-8 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-fg"
            title={t("theme.toggle")}
            aria-label={t("theme.toggle")}
          >
            {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>
          <button onClick={logout} className="press ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted hover:bg-surface-2 hover:text-fg">
            <LogOut className="size-4" />
            {t("nav.logout")}
          </button>
        </div>
      </aside>

      {/* Mobile navigation drawer */}
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("common.close")}
        onClick={() => setMenuOpen(false)}
        className={cn("fixed inset-0 z-40 bg-overlay transition-opacity duration-150 md:hidden", menuOpen ? "opacity-100" : "pointer-events-none opacity-0")}
      />
      <aside
        id="mobile-menu"
        inert={!menuOpen}
        aria-hidden={!menuOpen}
        className={cn("fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-line bg-surface px-3 py-4 transition-transform duration-150 ease-out md:hidden", menuOpen ? "translate-x-0" : "-translate-x-full")}
      >
        <div className="flex items-start justify-between px-1 pb-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-base font-semibold tracking-tight">low-cp</span>
              <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-2xs font-medium text-accent">{t("nav.console")}</span>
            </div>
          </div>
          <IconButton label={t("common.close")} onClick={() => setMenuOpen(false)} className="-mt-1 -mr-1 size-11">
            <X className="size-4" />
          </IconButton>
        </div>
        <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto">
          {ROUTES.map((r) => (
            <NavLink
              key={r.path}
              active={r === active}
              onClick={() => {
                navigate(r.path);
                setMenuOpen(false);
              }}
              icon={r.icon}
            >
              {t(r.label)}
            </NavLink>
          ))}
        </nav>
        <div className="mt-3 flex items-center gap-1 border-t border-line px-1 pt-3">
          <button onClick={() => setLang(lang === "ru" ? "en" : "ru")} className="press inline-flex h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted" aria-label={t("nav.language")}>
            <Languages className="size-4" />
            {lang.toUpperCase()}
          </button>
          <button onClick={toggleTheme} className="press inline-flex size-11 items-center justify-center rounded-lg text-muted" aria-label={t("theme.toggle")}>
            {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>
          <button onClick={logout} className="press ml-auto inline-flex h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted">
            <LogOut className="size-4" />
            {t("nav.logout")}
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile top bar */}
        <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-line bg-surface/95 px-3 py-2 backdrop-blur md:hidden">
          <IconButton label={t("nav.menu")} aria-expanded={menuOpen} aria-controls="mobile-menu" onClick={() => setMenuOpen(true)} className="size-11">
            <Menu className="size-4" />
          </IconButton>
          <span className="text-sm font-semibold tracking-tight">low-cp</span>
          <button
            onClick={toggleTheme}
            className="press ml-auto inline-flex size-11 items-center justify-center rounded-lg text-muted"
            aria-label={t("theme.toggle")}
          >
            {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-8 sm:py-8">{active.page()}</main>
      </div>
    </div>
  );
}

function NavLink({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: ReactNode; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "press flex h-11 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium [&_svg]:size-4 md:h-9",
        active ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-fg",
      )}
    >
      {icon}
      {children}
    </button>
  );
}
