import { useEffect, useRef, useState, type ComponentType, type ReactNode, type SVGProps } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";

import { useAuth } from "../auth";
import { LegalLinks } from "./LegalLinks";
import {
  ChartIcon,
  CloseIcon,
  ConversationIcon,
  GlobeIcon,
  HomeIcon,
  KeyIcon,
  KeypadIcon,
  LayersIcon,
  LogoutIcon,
  MeetingIcon,
  MenuIcon,
  MoonIcon,
  SettingsIcon,
  SunIcon,
  UsersIcon,
} from "./Icons";
import { warmRoute } from "../lib/workspaceRoutes";
import "./assistant.css";
import { WarmShell } from "./warm/WarmShell";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;
const MAIN_NAV: { to: string; label: string; icon: Icon }[] = [
  { to: "/start", label: "Home", icon: HomeIcon },
  { to: "/dial", label: "Dial & contacts", icon: KeypadIcon },
  { to: "/translate", label: "Translate", icon: GlobeIcon },
  { to: "/face", label: "Face to face", icon: ConversationIcon },
  { to: "/meetings", label: "Meetings", icon: MeetingIcon },
  { to: "/business", label: "Business", icon: UsersIcon },
  { to: "/settings", label: "Settings", icon: SettingsIcon },
  { to: "/plans", label: "Plans & upgrade", icon: LayersIcon },
];
// The four everyday places, in the phone's bottom bar. Everything else lives behind "More".
const TABS: { to: string; label: string; icon: Icon }[] = [
  { to: "/start", label: "Home", icon: HomeIcon },
  { to: "/translate", label: "Translate", icon: GlobeIcon },
  { to: "/face", label: "Face", icon: ConversationIcon },
  { to: "/meetings", label: "Meetings", icon: MeetingIcon },
];
const ADMIN_NAV: { to: string; label: string; icon: Icon }[] = [
  { to: "/admin", label: "Dashboard", icon: ChartIcon },
  { to: "/admin/users", label: "Users", icon: UsersIcon },
  { to: "/admin/plans", label: "Plans", icon: LayersIcon },
  { to: "/admin/keys", label: "API keys", icon: KeyIcon },
];

export function Brand() {
  return (
    <Link to="/start" className="group flex items-center gap-2.5 text-ink" aria-label="Asta Talk home">
      <img
        src="/favicon.svg"
        alt=""
        width={36}
        height={36}
        className="h-9 w-9 rounded-xl"
      />
      <span className="page-title text-[1.35rem]">Asta Talk</span>
    </Link>
  );
}

type Theme = "light" | "dark";

function currentTheme(): Theme {
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}

export function applyTheme(theme: Theme) {
  document.documentElement.setAttribute("data-theme", theme);
  window.dispatchEvent(new Event("asta-theme"));
  try {
    localStorage.setItem("theme", theme);
  } catch {
    /* storage unavailable: theme lasts for this page only */
  }
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(currentTheme);
  useEffect(() => {
    const sync = () => setTheme(currentTheme());
    window.addEventListener("asta-theme", sync);
    return () => window.removeEventListener("asta-theme", sync);
  }, []);
  return theme;
}

function ThemeToggle() {
  const theme = useTheme();
  const dark = theme === "dark";
  return (
    <button
      type="button"
      onClick={() => {
        const next: Theme = dark ? "light" : "dark";
        applyTheme(next);
      }}
      className="btn-ghost !min-h-11 h-11 w-11 !p-0"
      aria-label={dark ? "Switch to light theme" : "Switch to night theme"}
      title={dark ? "Light theme" : "Night theme"}
    >
      {dark ? <SunIcon width={18} height={18} /> : <MoonIcon width={18} height={18} />}
    </button>
  );
}

function NavItem({ to, label, icon: I, onNavigate }: { to: string; label: string; icon: Icon; onNavigate?: () => void }) {
  return (
    <NavLink
      to={to}
      end={to === "/admin"}
      onClick={onNavigate}
      className={({ isActive }) =>
        `group flex min-h-11 items-center gap-3 rounded-xl border border-transparent px-3 py-2 text-[0.95rem] font-semibold transition duration-150 ${
          isActive
            ? "bg-brand-soft text-brand"
            : "text-muted hover:bg-subtle hover:text-ink"
        }`
      }
    >
      <I width={19} height={19} />
      {label}
    </NavLink>
  );
}

function DesktopHeader() {
  const { user, logout } = useAuth();
  const menu = useRef<HTMLDetailsElement>(null);
  const location = useLocation();
  useEffect(() => {
    if (menu.current) menu.current.open = false;
  }, [location]);
  useEffect(() => {
    function close(e: PointerEvent) {
      if (menu.current && !menu.current.contains(e.target as Node)) menu.current.open = false;
    }
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);
  return (
    <header className="sticky top-0 z-30 hidden border-b border-line bg-surface lg:block">
      <div className="mx-auto flex h-[74px] max-w-[1440px] items-center justify-between gap-3 px-6 xl:px-12">
        <Brand />
        <nav aria-label="Main" className="flex gap-1">
          {MAIN_NAV.slice(0, 5).map((n) => <NavItem key={n.to} {...n} />)}
        </nav>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <details ref={menu} className="relative" onKeyDown={(e) => {
            if (e.key === "Escape" && menu.current) {
              menu.current.open = false;
              menu.current.querySelector("summary")?.focus();
            }
          }}>
            <summary className="grid h-11 w-11 cursor-pointer list-none place-items-center rounded-full bg-brand-soft font-bold text-brand" aria-label="Account and settings">
              {(user?.preferences.display_name || user?.username || "A").slice(0,1).toUpperCase()}
            </summary>
            <div className="absolute top-14 right-0 max-h-[75dvh] w-64 overflow-auto rounded-2xl border border-edge bg-surface p-3 shadow-xl">
              <p className="truncate border-b border-line px-3 py-3 font-bold">{user?.username}</p>
              {[...MAIN_NAV.slice(5), ...(user?.is_staff ? ADMIN_NAV : [])].map((n) => <NavItem key={n.to} {...n} />)}
              <button className="btn-ghost w-full !justify-start" onClick={() => void logout()}><LogoutIcon />Sign out</button>
            </div>
          </details>
        </div>
      </div>
    </header>
  );
}

function MoreLinks({ onNavigate }: { onNavigate: () => void }) {
  const { user, logout } = useAuth();
  const name = user?.preferences.display_name || user?.phone_number || user?.username || "";
  return (
    <div className="flex max-h-[85dvh] flex-col gap-4 overflow-y-auto overscroll-contain px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-xl font-bold">More</h2>
        <button className="btn-ghost !p-0 size-11" onClick={onNavigate} aria-label="Close menu"><CloseIcon width={20} height={20}/></button>
      </div>
      <nav className="flex flex-col gap-1.5" aria-label="Main">
        {MAIN_NAV.filter(item => !TABS.some(tab => tab.to === item.to)).map((n) => (
          <NavItem key={n.to} {...n} onNavigate={onNavigate} />
        ))}
      </nav>
      {user?.is_staff && (
        <nav className="flex flex-col gap-1.5" aria-label="Admin">
          <p className="eyebrow px-3 pb-1">Admin</p>
          {ADMIN_NAV.map((n) => (
            <NavItem key={n.to} {...n} onNavigate={onNavigate} />
          ))}
        </nav>
      )}
      <div className="mt-auto flex items-center gap-1 border-t border-line pt-4">
        <span
          className="grid mr-1 h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-soft font-bold text-brand"
          style={{ fontFamily: "var(--font-display)" }}
          aria-hidden="true"
        >
          {name.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-sm font-bold text-ink">{name}</p>
          <p className="text-xs text-muted">{user?.is_staff ? "Administrator" : "Member"}</p>
        </div>
        <button onClick={() => void logout()} className="btn-ghost !min-h-11 h-11 w-11 !p-0" aria-label="Sign out" title="Sign out">
          <LogoutIcon width={18} height={18} />
        </button>
      </div>
    </div>
  );
}

function MoreMenu({close}: {close: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const sheet = dialog.current!;
    sheet.showModal();
    const desktop = window.matchMedia("(min-width: 64rem)");
    const dismiss = () => sheet.close();
    desktop.addEventListener("change", dismiss);
    return () => {
      desktop.removeEventListener("change", dismiss);
      sheet.close();
    };
  }, []);
  return (
    <dialog ref={dialog} aria-label="More options" className="workspace-menu"
      onClose={e => { if (!e.currentTarget.open) close(); }}
      onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
      <MoreLinks onNavigate={() => dialog.current?.close()} />
    </dialog>
  );
}

/** Phone bottom bar: a highlight slides to the tab you are on. */
function TabBar({ onMore, open }: { onMore: () => void; open: boolean }) {
  const location = useLocation();
  const index = TABS.findIndex((t) => location.pathname === t.to || location.pathname.startsWith(t.to + "/"));
  const slots = TABS.length + 1;
  const more = index < 0 && [...MAIN_NAV, ...ADMIN_NAV].some(item => (location.pathname === item.to || location.pathname.startsWith(item.to + "/")));
  const selected = more || open ? slots - 1 : index;
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-edge bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Main">
      <div className="relative mx-auto grid max-w-lg px-1.5 py-1.5" style={{ gridTemplateColumns: `repeat(${slots}, 1fr)` }}>
        {selected >= 0 && (
          <span
            className="pointer-events-none absolute top-1.5 bottom-1.5 rounded-xl bg-brand-soft transition-[left] duration-300 ease-[cubic-bezier(0.3,1.4,0.5,1)]"
            style={{ left: `calc(6px + (100% - 12px) / ${slots} * ${selected} + 3px)`, width: `calc((100% - 12px) / ${slots} - 6px)` }}
            aria-hidden="true"
          />
        )}
        {TABS.map(({ to, label, icon: I }, i) => (
          <NavLink key={to} to={to} aria-label={to === "/face" ? "Face to face" : label} className={`relative z-10 flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-2xl text-[0.7rem] font-bold ${i === index ? "text-brand" : "text-muted"}`}>
            <I width={21} height={21} />
            {label}
          </NavLink>
        ))}
        <button type="button" onClick={onMore} aria-haspopup="dialog" aria-expanded={open} className={`relative z-10 flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-2xl text-[0.7rem] font-bold ${more || open ? "text-brand" : "text-muted"}`} aria-label="More">
          <MenuIcon width={21} height={21} />
          More
        </button>
      </div>
    </nav>
  );
}

const FOOTNOTE =
  "AI translations and notes can contain mistakes. Call recording requires everyone’s consent. Recordings, meetings and transcripts stay private until you delete them.";

function warmLink(event: React.FocusEvent | React.PointerEvent) {
  const link = event.target instanceof Element && event.target.closest("a");
  if (link && link.origin === location.origin && link.pathname !== location.pathname &&
      !(event.relatedTarget instanceof Node && link.contains(event.relatedTarget))) {
    warmRoute(link.pathname);
  }
}

export function Layout({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  // What the robot said when it opened this page.
  const said = (location.state as { say?: string } | null)?.say;
  useEffect(() => setOpen(false), [location.pathname]);
  // Each screen starts at the top, and keyboard users land on its content.
  useEffect(() => {
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [location.pathname, location.hash]);

  if (!user) return <WarmShell>{<div className={`mx-auto w-full px-4 py-10 sm:px-6 ${wide ? "max-w-6xl" : "max-w-3xl"}`}>{children}</div>}</WarmShell>;

  return (
    <div className="workspace flex min-h-dvh flex-col" onPointerOver={warmLink} onFocus={warmLink}>
      <button className="workspace-skip" onClick={() => document.getElementById("workspace-content")?.focus()}>Skip to content</button>
      <DesktopHeader />
      {open && <MoreMenu close={() => setOpen(false)} />}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-edge bg-surface px-4 lg:hidden">
          <Brand />
          <ThemeToggle />
        </header>
        {user.phone_verification_enabled && !user.phone_number && location.pathname !== "/settings" && (
          <Link to="/settings" className="block border-b-2 border-edge bg-brand-soft px-4 py-2 text-center text-sm font-medium text-ink">
            Verify your mobile number so friends can call you by number.
          </Link>
        )}
        <main id="workspace-content" tabIndex={-1} className={`mx-auto w-full flex-1 px-4 pt-5 pb-8 sm:px-8 sm:pt-9 lg:pb-10 ${wide ? "max-w-6xl" : "max-w-3xl"}`}>
          {said && <p role="status" className="robot-says"><ConversationIcon width={20} height={20} className="shrink-0 text-brand" />{said}</p>}
          {children}
        </main>
        <footer className="border-t border-line px-4 py-5 pb-[calc(6rem+env(safe-area-inset-bottom))] text-center text-xs leading-relaxed text-muted sm:px-8 lg:pb-5">{FOOTNOTE}<LegalLinks className="justify-center" /></footer>
      </div>
      <TabBar open={open} onMore={() => setOpen(true)} />
    </div>
  );
}

export function PageHeader({ title, description, actions, eyebrow }: { title: string; description?: string; actions?: ReactNode; eyebrow?: string }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow && <p className="eyebrow mb-1.5">{eyebrow}</p>}
        <h1 className="page-title text-[clamp(2rem,5vw,2.9rem)]">{title}</h1>
        {description && <p className="mt-2 max-w-2xl text-[0.98rem] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export { ErrorBanner } from "./ErrorBanner";
