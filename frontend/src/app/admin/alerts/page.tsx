"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AdminShell } from "@/components/admin-shell";
import { ButtonLink, PageHero, SurfaceCard } from "@/components/design-system";
import { api } from "@/lib/api";
import type { PromotionDetail } from "@/types";

type AlertStatusFilter =
  | "pending_review"
  | "published_unreviewed"
  | "published_reviewed"
  | "archived"
  | "all";

const statusLabels: Record<AlertStatusFilter, string> = {
  pending_review: "Pendientes",
  published_unreviewed: "Publicadas sin revisar",
  published_reviewed: "Publicadas revisadas",
  archived: "Archivadas",
  all: "Todas",
};

function formatDispatchResult(
  result: Awaited<ReturnType<typeof api.dispatchProAlertNotifications>>,
) {
  const kindLabels: Record<string, string> = {
    new_alert: "alerta nueva",
    reminder_7d: "queda 1 semana",
    reminder_1d: "queda 1 día",
    new_publication: "promoción publicada",
  };
  const lines: string[] = [];

  if (!result.configured) {
    lines.push("Brevo no está activo en Railway.");
    lines.push(
      `API key: ${result.hasApiKey ? "sí" : "no"} · PRO alerts: ${result.proAlertsEnabled ? "sí" : "no"}`,
    );
    lines.push("Revisa BREVO_API_KEY y BREVO_PRO_ALERTS_ENABLED=true.");
    return lines.join(" ");
  }

  lines.push(
    `Pendientes: ${result.pendingAlerts} · Usuarios PRO: ${result.proUsers} · Con teléfono: ${result.proUsersWithPhone}`,
  );

  if (result.sent > 0) {
    lines.push(`Enviadas ${result.sent} entregas (email/SMS).`);
  } else if (result.reason === "already_sent") {
    lines.push(
      'Sin envíos: esa alerta ya se notificó antes. Marca "Forzar reenvío" o crea una alerta nueva.',
    );
  } else if (result.reason === "no_pending_alerts") {
    lines.push("No hay alertas pendientes para enviar.");
  } else if (result.reason === "brevo_delivery_failed") {
    lines.push(
      "Brevo rechazó el envío. Revisa errores abajo (remitente, API key, SMS).",
    );
  } else if (result.reason === "no_pro_users") {
    lines.push("No hay usuarios PRO a los que notificar.");
  } else {
    lines.push(`Sin entregas (${result.reason || "desconocido"}).`);
  }

  for (const promotion of result.promotions) {
    if (!promotion.title && !promotion.kind) continue;
    const label = promotion.kind
      ? kindLabels[promotion.kind] || promotion.kind
      : "";
    const prefix = [promotion.title, label].filter(Boolean).join(" · ");
    if (promotion.skipped && promotion.reason) {
      lines.push(`· ${prefix}: omitida (${promotion.reason}).`);
    } else if (promotion.sent === 0) {
      lines.push(
        `· ${prefix}: 0 envíos (email ${promotion.emailsSent ?? 0}, SMS ${promotion.smsSent ?? 0}).`,
      );
    } else {
      lines.push(
        `· ${prefix}: ${promotion.sent} envíos (email ${promotion.emailsSent ?? 0}, SMS ${promotion.smsSent ?? 0}).`,
      );
    }
  }

  if (result.recentFailures.length > 0) {
    lines.push("Errores Brevo recientes:");
    for (const failure of result.recentFailures.slice(0, 3)) {
      lines.push(
        `· [${failure.channel}] ${failure.target}: ${failure.errorCode}`,
      );
    }
  }

  return lines.join("\n");
}

export default function AdminAlertsPage() {
  const [alerts, setAlerts] = useState<PromotionDetail[]>([]);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] =
    useState<AlertStatusFilter>("pending_review");
  const [savingId, setSavingId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [dispatchMessage, setDispatchMessage] = useState("");
  const [dispatching, setDispatching] = useState(false);
  const [forceResend, setForceResend] = useState(false);
  const [simulatingId, setSimulatingId] = useState("");

  async function dispatchProNotifications() {
    setDispatching(true);
    setDispatchMessage("");
    try {
      const result = await api.dispatchProAlertNotifications(forceResend);
      setDispatchMessage(formatDispatchResult(result));
    } catch (err) {
      setDispatchMessage(
        err instanceof Error
          ? err.message
          : "No se pudieron enviar las notificaciones",
      );
    } finally {
      setDispatching(false);
    }
  }

  async function simulateProNotifications(promotionId: string) {
    if (
      !window.confirm(
        "Se enviarán 4 mensajes a tu email y SMS: alerta nueva, 1 semana, 1 día y promoción publicada. No se envían al resto de usuarios PRO.",
      )
    ) {
      return;
    }

    setSimulatingId(promotionId);
    setDispatchMessage("");
    try {
      const result = await api.simulateProAlertNotifications({
        promotionId,
        onlyMe: true,
      });
      setDispatchMessage(formatDispatchResult(result));
    } catch (err) {
      setDispatchMessage(
        err instanceof Error
          ? err.message
          : "No se pudieron simular las notificaciones",
      );
    } finally {
      setSimulatingId("");
    }
  }

  async function load(nextQuery = query, nextStatus = statusFilter) {
    const status = nextStatus === "all" ? undefined : nextStatus;
    const rows = await api.getBackofficePromotions(
      status,
      nextQuery || undefined,
      100,
    );
    setAlerts(rows);
  }

  useEffect(() => {
    let active = true;

    (async () => {
      try {
        const rows = await api.getBackofficePromotions(
          statusFilter === "all" ? undefined : statusFilter,
          query || undefined,
          100,
        );
        if (!active) return;
        setAlerts(rows);
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "No se pudieron cargar avisos",
        );
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [query, statusFilter]);

  async function updateStatus(
    id: string,
    status: "published_unreviewed" | "archived",
  ) {
    setSavingId(id);
    setError("");
    try {
      const updated = await api.updateBackofficePromotionStatus(id, status);
      setAlerts((prev) =>
        statusFilter === "all" || updated.status === statusFilter
          ? prev.map((item) =>
              item.id === id ? { ...item, status: updated.status } : item,
            )
          : prev.filter((item) => item.id !== id),
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No se pudo actualizar el aviso",
      );
    } finally {
      setSavingId("");
    }
  }

  async function deleteAlert(id: string) {
    if (
      !window.confirm(
        "Vas a retirar este aviso. Quedará archivado y el scraper no lo volverá a publicar en el siguiente chequeo. ¿Continuar?",
      )
    ) {
      return;
    }
    setSavingId(id);
    setError("");
    try {
      await api.deleteBackofficePromotion(id);
      setAlerts((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No se pudo eliminar el aviso",
      );
    } finally {
      setSavingId("");
    }
  }

  return (
    <AdminShell contentClassName="space-y-6">
      <PageHero
        eyebrow="Avisos pendientes"
        title="Gestiona avisos detectados y su publicación"
        description="Filtra por estado, revisa cada aviso y decide si publicarlo, marcarlo como revisado, archivarlo o eliminarlo definitivamente."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 rounded-full border border-[var(--stroke)] bg-white px-4 py-2 text-sm font-semibold text-[var(--ink)]">
              <input
                type="checkbox"
                checked={forceResend}
                onChange={(event) => setForceResend(event.target.checked)}
              />
              Forzar reenvío
            </label>
            <button
              type="button"
              disabled={dispatching}
              onClick={() => void dispatchProNotifications()}
              className="rounded-full border border-[var(--stroke)] bg-white px-4 py-2 text-sm font-bold text-[var(--ink)] disabled:opacity-60"
            >
              {dispatching ? "Enviando PRO..." : "Enviar alertas PRO (Brevo)"}
            </button>
            <ButtonLink href="/admin/promotions">
              Ver promociones publicadas
            </ButtonLink>
          </div>
        }
      />

      {dispatchMessage ? (
        <SurfaceCard className="border-[var(--stroke)] bg-[var(--bg-app)] p-4 text-sm whitespace-pre-line text-[var(--ink)]">
          {dispatchMessage}
        </SurfaceCard>
      ) : null}

      <SurfaceCard className="space-y-4 p-4">
        <div className="flex flex-wrap gap-2">
          {(Object.keys(statusLabels) as AlertStatusFilter[]).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`rounded-full px-4 py-2 text-xs font-black uppercase tracking-[0.14em] ${
                statusFilter === status
                  ? "bg-[var(--green-700)] text-white"
                  : "border border-[var(--stroke)] bg-white text-[var(--ink)]"
              }`}
            >
              {statusLabels[status]}
            </button>
          ))}
        </div>
        <label className="text-sm font-semibold text-[var(--ink)]">
          Buscar avisos
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Municipio, título, promotor..."
            className="ds-control mt-2 w-full"
          />
        </label>
      </SurfaceCard>

      {error ? (
        <SurfaceCard className="border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          {error}
        </SurfaceCard>
      ) : null}
      {loading ? (
        <SurfaceCard className="p-5 text-sm text-[var(--ink-soft)]">
          Cargando avisos...
        </SurfaceCard>
      ) : null}

      <section className="grid gap-4 lg:grid-cols-2">
        {alerts.map((alert) => (
          <article
            key={alert.id}
            className="rounded-3xl border border-[var(--stroke)] bg-white p-5 shadow-card"
          >
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--green-700)]">
              {statusLabels[alert.status as AlertStatusFilter] || alert.status}
            </p>
            <h2 className="display-type mt-2 text-xl font-black text-[var(--ink)]">
              {alert.title}
            </h2>
            <p className="mt-2 text-sm text-[var(--ink-soft)]">
              {alert.municipality || "Catalunya"} · {alert.promotionType}
            </p>
            <p className="mt-1 text-xs text-[var(--ink-soft)]">
              Estado actual: {alert.status}
            </p>
            <div className="mt-4 grid gap-2 sm:grid-cols-3">
              <Link
                href={`/admin/promotions/${alert.id}`}
                className="rounded-2xl border border-[var(--stroke)] px-3 py-2 text-center text-xs font-bold text-[var(--ink)]"
              >
                Revisar ficha
              </Link>
              <button
                type="button"
                disabled={savingId === alert.id}
                onClick={() =>
                  void updateStatus(alert.id, "published_unreviewed")
                }
                className="rounded-2xl bg-[var(--green-700)] px-3 py-2 text-xs font-bold text-white disabled:opacity-60"
              >
                Ya publicada
              </button>
              <button
                type="button"
                disabled={savingId === alert.id}
                onClick={() => void updateStatus(alert.id, "archived")}
                className="rounded-2xl border border-[var(--stroke)] px-3 py-2 text-xs font-bold text-[var(--ink)] disabled:opacity-60"
              >
                Archivar
              </button>
              <button
                type="button"
                disabled={simulatingId === alert.id}
                onClick={() => void simulateProNotifications(alert.id)}
                className="rounded-2xl border border-[var(--stroke)] px-3 py-2 text-xs font-bold text-[var(--ink)] disabled:opacity-60 sm:col-span-3"
              >
                {simulatingId === alert.id
                  ? "Enviando prueba..."
                  : "Probar 4 avisos PRO (a mí)"}
              </button>
              <button
                type="button"
                disabled={savingId === alert.id}
                onClick={() => void deleteAlert(alert.id)}
                className="rounded-2xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 disabled:opacity-60 sm:col-span-3"
              >
                Retirar (no reaparecerá)
              </button>
            </div>
          </article>
        ))}
      </section>

      {!loading && alerts.length === 0 ? (
        <SurfaceCard className="p-6 text-center text-sm text-[var(--ink-soft)]">
          No hay avisos en este filtro. Cambia de estado o espera a que el
          scraper detecte nuevas oportunidades.
        </SurfaceCard>
      ) : null}
    </AdminShell>
  );
}
