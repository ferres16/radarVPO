"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";

type AdminNavLink = {
  href: string;
  label: string;
};

type AdminNavGroup = {
  title: string;
  links: AdminNavLink[];
};

const adminGroups: AdminNavGroup[] = [
  {
    title: "Resumen",
    links: [{ href: "/admin", label: "Dashboard" }],
  },
  {
    title: "Clientes",
    links: [
      { href: "/admin/users", label: "Usuarios" },
      { href: "/admin/access", label: "Compras y accesos" },
      { href: "/admin/waitlist", label: "Lista de espera" },
      { href: "/admin/cancellations", label: "Bajas PRO" },
      { href: "/admin/billing-ops", label: "Reembolsos / disputas" },
    ],
  },
  {
    title: "Contenido",
    links: [
      { href: "/admin/promotions", label: "Promociones" },
      { href: "/admin/alerts", label: "Avisos" },
      { href: "/admin/news", label: "Noticias" },
      { href: "/admin/courses", label: "Cursos" },
      { href: "/admin/files", label: "Archivos" },
    ],
  },
  {
    title: "Operación",
    links: [
      { href: "/admin/commerce", label: "Comercio" },
      { href: "/admin/message-templates", label: "Emails / SMS" },
      { href: "/admin/sms", label: "Envíos" },
    ],
  },
];

function isActivePath(pathname: string, href: string) {
  if (href === "/admin") return pathname === "/admin";
  if (href === "/admin/promotions") {
    return pathname === href || pathname.startsWith("/admin/promotions/");
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

function currentPageLabel(pathname: string) {
  for (const group of adminGroups) {
    for (const link of group.links) {
      if (isActivePath(pathname, link.href)) return link.label;
    }
  }
  return "Admin";
}

function NavLinks({
  pathname,
  onNavigate,
}: {
  pathname: string;
  onNavigate?: () => void;
}) {
  return (
    <nav className="mt-1 space-y-4" aria-label="Navegación de administración">
      {adminGroups.map((group) => (
        <div key={group.title}>
          <p className="px-3 pb-1 text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--ink-soft)]">
            {group.title}
          </p>
          <div className="space-y-1">
            {group.links.map((link) => {
              const active = isActivePath(pathname, link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  onClick={onNavigate}
                  className={`admin-nav-link ${active ? "is-active" : ""}`}
                >
                  {link.label}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

/** Layout móvil-first del panel admin: barra compacta + drawer en móvil, sidebar en desktop. */
export function AdminShell({
  children,
  contentClassName = "space-y-6",
  wide = false,
}: {
  children: ReactNode;
  contentClassName?: string;
  /** Curso/guía editor: shell más ancho en desktop. */
  wide?: boolean;
}) {
  const pathname = usePathname();
  // Abierto solo si menuPath === pathname (se cierra solo al cambiar de ruta).
  const [menuPath, setMenuPath] = useState<string | null>(null);
  const open = menuPath === pathname;
  const titleId = useId();
  const pageLabel = currentPageLabel(pathname);
  const close = useCallback(() => setMenuPath(null), []);
  const openMenu = useCallback(() => setMenuPath(pathname), [pathname]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuPath(null);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <main
      className={`shell admin-page pb-[max(5rem,env(safe-area-inset-bottom))] lg:pb-16${
        wide ? " admin-page--wide" : ""
      }`}
    >
      <div className="admin-mobile-bar lg:hidden">
        <button
          type="button"
          className="admin-mobile-bar__menu"
          aria-expanded={open}
          aria-controls="admin-nav-drawer"
          onClick={openMenu}
        >
          Menú
        </button>
        <div className="admin-mobile-bar__title min-w-0">
          <p className="truncate text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--ink-soft)]">
            Admin
          </p>
          <p className="truncate text-sm font-semibold text-[var(--ink)]">
            {pageLabel}
          </p>
        </div>
        <Link href="/" className="admin-mobile-bar__home">
          Sitio
        </Link>
      </div>

      <div className="admin-shell">
        <aside className="admin-sidebar admin-sidebar--desktop hidden lg:block">
          <p className="px-3 py-2 text-xs font-bold uppercase tracking-[0.22em] text-[var(--ink-soft)]">
            Admin
          </p>
          <NavLinks pathname={pathname} />
        </aside>

        <div className={`admin-main min-w-0 ${contentClassName}`}>
          {children}
        </div>
      </div>

      <div
        id="admin-nav-drawer"
        className={`admin-nav-drawer lg:hidden ${open ? "is-open" : ""}`}
        aria-hidden={!open}
      >
        <button
          type="button"
          className="admin-nav-backdrop"
          aria-label="Cerrar menú"
          tabIndex={open ? 0 : -1}
          onClick={close}
        />
        <aside
          className="admin-nav-panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
        >
          <div className="admin-nav-panel__head">
            <p
              id={titleId}
              className="text-xs font-bold uppercase tracking-[0.22em] text-[var(--ink-soft)]"
            >
              Navegación
            </p>
            <button
              type="button"
              className="admin-nav-panel__close"
              onClick={close}
            >
              Cerrar
            </button>
          </div>
          <div className="admin-nav-panel__body">
            <NavLinks pathname={pathname} onNavigate={close} />
          </div>
        </aside>
      </div>
    </main>
  );
}
