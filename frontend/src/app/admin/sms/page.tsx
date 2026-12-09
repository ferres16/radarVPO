"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useState } from "react";
import { AdminShell } from "@/components/admin-shell";
import { PageHero, SurfaceCard } from "@/components/design-system";
import { SkeletonCard } from "@/components/skeleton-card";
import {
  EmailPreview,
  SmsBubble,
  smsBlockReasonLabel,
} from "@/components/admin/message-preview";
import { api } from "@/lib/api";
import type {
  DeliveryLog,
  ProNotifyPreview,
  SmsOpsSnapshot,
  UpcomingDelivery,
  UserProfile,
} from "@/types";

type ChannelFilter = "all" | "sms" | "email";
type StatusFilter = "all" | "sent" | "failed";

const HISTORY_PAGE_SIZE = 20;
const CONFIRMATION_PAGE_SIZE = 10;

function pageWindow(page: number, totalPages: number): Array<number | "gap"> {
  const pages = new Set([1, totalPages, page - 1, page, page + 1]);
  const sorted = [...pages]
    .filter((p) => p >= 1 && p <= totalPages)
    .sort((a, b) => a - b);
  const result: Array<number | "gap"> = [];
  sorted.forEach((p, index) => {
    if (index > 0 && p - sorted[index - 1] > 1) result.push("gap");
    result.push(p);
  });
  return result;
}

function Pager({
  page,
  totalPages,
  onChange,
  disabled,
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
  disabled?: boolean;
}) {
  if (totalPages <= 1) return null;
  const base =
    "min-w-9 rounded-full px-3 py-1.5 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <nav
      aria-label="Paginación"
      className="flex flex-wrap items-center gap-1.5"
    >
      <button
        type="button"
        disabled={disabled || page <= 1}
        onClick={() => onChange(page - 1)}
        className={`${base} border border-[var(--stroke)] bg-white text-[var(--ink)]`}
      >
        ← Anterior
      </button>
      {pageWindow(page, totalPages).map((item, index) =>
        item === "gap" ? (
          <span
            key={`gap-${index}`}
            className="px-1 text-xs text-[var(--ink-soft)]"
          >
            …
          </span>
        ) : (
          <button
            key={item}
            type="button"
            disabled={disabled}
            aria-current={item === page ? "page" : undefined}
            onClick={() => onChange(item)}
            className={`${base} ${
              item === page
                ? "bg-[var(--green-700)] text-white"
                : "border border-[var(--stroke)] bg-white text-[var(--ink)]"
            }`}
          >
            {item}
          </button>
        ),
      )}
      <button
        type="button"
        disabled={disabled || page >= totalPages}
        onClick={() => onChange(page + 1)}
        className={`${base} border border-[var(--stroke)] bg-white text-[var(--ink)]`}
      >
        Siguiente →
      </button>
    </nav>
  );
}

function formatWhen(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("es-ES", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

function kindLabel(kind: UpcomingDelivery["kind"]) {
  const labels: Record<UpcomingDelivery["kind"], string> = {
    new_alert: "Nueva alerta",
    new_publication: "Publicación oficial",
    reminder_7d: "Recordatorio 7 días",
    reminder_1d: "Recordatorio 1 día",
  };
  return labels[kind];
}

function stateLabel(state: UpcomingDelivery["state"]) {
  if (state === "ready") return "Listo ahora";
  if (state === "scheduled") return "Programado";
  return "Ventana pasada";
}

function sourceLabel(sourceRef?: string | null) {
  if (!sourceRef) return "—";
  if (sourceRef.startsWith("pro_sms_configured:"))
    return "Confirmación PRO (SMS)";
  if (sourceRef.startsWith("pro_alert:")) {
    const kind = sourceRef.split(":")[1] || "";
    const labels: Record<string, string> = {
      new_alert: "Aviso nueva alerta",
      new_publication: "Aviso publicación",
      reminder_7d: "Recordatorio 7 días",
      reminder_1d: "Recordatorio 1 día",
    };
    return labels[kind] || "Aviso PRO";
  }
  if (sourceRef.startsWith("email:")) {
    const key = sourceRef.slice("email:".length);
    const labels: Record<string, string> = {
      "purchase.pro": "Compra PRO",
      "purchase.pro_pack": "Compra pack PRO",
      "purchase.guide": "Compra guía",
      "auth.password_reset": "Reset contraseña",
      "cancel.pro_user": "Baja PRO confirmada",
      "cancel.pro_user_requested": "Solicitud baja PRO",
      "cancel.pro_admin": "Aviso baja (admin)",
    };
    return labels[key] || `Email · ${key}`;
  }
  if (sourceRef === "radar_vpo_pro") return "Transactional";
  return sourceRef;
}

function recipientLabel(log: DeliveryLog) {
  const name = log.recipientName?.trim();
  if (name && log.recipientEmail && log.channel === "sms") {
    return `${name} · ${log.target}`;
  }
  if (name) return `${name} · ${log.target}`;
  return log.target;
}

const SKIP_REASON_LABELS: Record<string, string> = {
  brevo_not_configured: "Brevo no configurado o avisos PRO desactivados.",
  BREVO_NOT_CONFIGURED: "Brevo no configurado o avisos PRO desactivados.",
  amendment_excluded: "Es una corrección (esmena): no se avisa.",
  AMENDMENT_EXCLUDED: "Es una corrección (esmena): no se avisa.",
  not_official_publication_announcement:
    'El título no es un "Anunci d\'inici de procediment": no se avisa como publicación oficial.',
  not_pending_alert: "La promoción ya no está como alerta pendiente.",
  not_published: "La promoción no está publicada.",
  already_sent:
    "Este aviso ya se envió antes (no se repetirá salvo reenvío forzado).",
  not_found: "Promoción no encontrada.",
  missing_location: "Falta municipio/provincia.",
  MISSING_LOCATION: "Falta municipio/provincia.",
  missing_location_or_template:
    "Falta ubicación/fecha o la plantilla está desactivada: no se enviaría.",
  MISSING_LOCATION_OR_TEMPLATE:
    "Falta ubicación/fecha o la plantilla está desactivada.",
  no_pro_users: "No hay usuarios PRO activos con el email verificado.",
  NO_PRO_USERS: "No hay usuarios PRO activos con el email verificado.",
  brevo_delivery_failed:
    "Brevo rechazó todos los envíos (mira el historial para ver el error).",
  BREVO_DELIVERY_FAILED: "Brevo rechazó todos los envíos.",
};

function skipReasonLabel(reason?: string | null) {
  if (!reason) return "";
  return SKIP_REASON_LABELS[reason] ?? smsBlockReasonLabel(reason) ?? reason;
}

function ProPreviewPanel({
  promotionId,
  kind,
}: {
  promotionId: string;
  kind: UpcomingDelivery["kind"];
}) {
  const [preview, setPreview] = useState<ProNotifyPreview | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api
      .previewProNotification(promotionId, kind)
      .then((result) => {
        if (active) setPreview(result);
      })
      .catch((err) => {
        if (active)
          setError(
            err instanceof Error
              ? err.message
              : "No se pudo generar la vista previa.",
          );
      });
    return () => {
      active = false;
    };
  }, [promotionId, kind]);

  if (error) return <p className="text-sm text-red-700">{error}</p>;
  if (!preview)
    return (
      <p className="text-sm text-[var(--ink-soft)]">Generando vista previa…</p>
    );

  return (
    <div className="space-y-4">
      <div className="space-y-1 text-sm">
        <p className="text-[var(--ink)]">{preview.explanation}</p>
        <p className="text-xs text-[var(--ink-soft)]">
          Plantilla <code>{preview.templateKey || "—"}</code>
          {preview.templateActive ? "" : " (desactivada)"} · Destinatarios:{" "}
          {preview.recipients.email} email · {preview.recipients.sms} SMS
        </p>
        <p
          className={`text-xs font-semibold ${
            preview.wouldSend && !preview.skipReason
              ? "text-[var(--green-700)]"
              : "text-amber-800"
          }`}
        >
          {preview.wouldSend && !preview.skipReason
            ? "Se enviaría tal cual se muestra."
            : `No se enviaría ahora: ${skipReasonLabel(preview.skipReason) || "no hay usuarios PRO activos con el email verificado."}`}
        </p>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        {preview.sms ? (
          preview.sms.enabledForKind ? (
            <SmsBubble content={preview.sms.content} meta={preview.sms} />
          ) : (
            <p className="text-sm text-[var(--ink-soft)]">
              Este tipo de aviso no envía SMS.
            </p>
          )
        ) : (
          <p className="text-sm text-[var(--ink-soft)]">Sin SMS.</p>
        )}
        {preview.email ? (
          <EmailPreview
            subject={preview.email.subject}
            html={preview.email.html}
          />
        ) : null}
      </div>
    </div>
  );
}

function DeliveryDetail({ log }: { log: DeliveryLog }) {
  const kind = log.kind as UpcomingDelivery["kind"] | null | undefined;
  const canRebuild =
    !log.content &&
    log.promotionId &&
    (kind === "new_alert" ||
      kind === "new_publication" ||
      kind === "reminder_7d" ||
      kind === "reminder_1d");
  const [rebuild, setRebuild] = useState(false);

  return (
    <div className="space-y-4 rounded-xl bg-[var(--bg-app)] p-4">
      <div className="space-y-1 text-sm">
        <p className="font-semibold text-[var(--ink)]">Por qué se envió</p>
        <p className="text-[var(--ink)]">
          {log.why || sourceLabel(log.sourceRef)}
        </p>
        {log.promotionId ? (
          <p className="text-xs text-[var(--ink-soft)]">
            Promoción:{" "}
            <Link
              href={`/promotions/${log.promotionId}`}
              target="_blank"
              className="font-semibold text-[var(--green-700)] underline"
            >
              {log.promotionTitle || log.promotionId}
            </Link>
          </p>
        ) : null}
        {log.errorCode ? (
          <p className="text-xs text-red-800">
            Error: {log.errorCode}
            {log.errorDetail
              ? ` · ${JSON.stringify(log.errorDetail).slice(0, 300)}`
              : ""}
          </p>
        ) : null}
      </div>

      {log.content ? (
        log.channel === "sms" ? (
          <SmsBubble content={log.content} />
        ) : (
          <EmailPreview subject={log.subject || ""} html={log.content} />
        )
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-amber-900">
            Envío anterior al registro de contenido: no se guardó el texto
            exacto que se mandó.
          </p>
          {canRebuild ? (
            rebuild ? (
              <ProPreviewPanel
                promotionId={log.promotionId as string}
                kind={kind as UpcomingDelivery["kind"]}
              />
            ) : (
              <button
                type="button"
                className="rounded-full border border-[var(--stroke)] bg-white px-3 py-1.5 text-xs font-bold text-[var(--ink)]"
                onClick={() => setRebuild(true)}
              >
                Ver cómo se enviaría hoy
              </button>
            )
          ) : null}
        </div>
      )}
    </div>
  );
}

function DeliveryTable({
  logs,
  empty,
  pageSize,
}: {
  logs: DeliveryLog[];
  empty: string;
  /** Paginates client-side; omit when the caller already pages server-side. */
  pageSize?: number;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [localPage, setLocalPage] = useState(1);

  if (logs.length === 0) {
    return <p className="text-sm text-[var(--ink-soft)]">{empty}</p>;
  }

  const localTotalPages = pageSize
    ? Math.max(1, Math.ceil(logs.length / pageSize))
    : 1;
  const currentPage = Math.min(localPage, localTotalPages);
  const visible = pageSize
    ? logs.slice((currentPage - 1) * pageSize, currentPage * pageSize)
    : logs;

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--stroke)] text-xs uppercase tracking-[0.12em] text-[var(--ink-soft)]">
              <th className="px-2 py-2 font-semibold">Cuándo</th>
              <th className="px-2 py-2 font-semibold">Canal</th>
              <th className="px-2 py-2 font-semibold">Estado</th>
              <th className="px-2 py-2 font-semibold">Destinatario</th>
              <th className="px-2 py-2 font-semibold">Tipo</th>
              <th className="px-2 py-2 font-semibold">Error</th>
              <th className="px-2 py-2 font-semibold">Mensaje</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((log) => {
              const open = openId === log.id;
              return (
                <Fragment key={log.id}>
                  <tr className="border-b border-[var(--stroke)] align-top">
                    <td className="whitespace-nowrap px-2 py-2">
                      {formatWhen(log.createdAt)}
                    </td>
                    <td className="px-2 py-2">
                      <span className="rounded-full bg-[var(--bg-app)] px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-[var(--ink)]">
                        {log.channel}
                      </span>
                    </td>
                    <td className="px-2 py-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                          log.status === "sent"
                            ? "bg-[rgba(22,112,85,0.12)] text-[var(--green-700)]"
                            : log.status === "skipped"
                              ? "bg-amber-100 text-amber-900"
                              : "bg-red-100 text-red-800"
                        }`}
                        title={
                          log.status === "skipped"
                            ? "Entorno de pruebas: destinatario fuera de MESSAGING_ALLOWLIST"
                            : undefined
                        }
                      >
                        {log.status === "sent"
                          ? "enviado"
                          : log.status === "skipped"
                            ? "bloqueado (pruebas)"
                            : "fallido"}
                      </span>
                    </td>
                    <td className="px-2 py-2">
                      <span className="font-semibold text-[var(--ink)]">
                        {recipientLabel(log)}
                      </span>
                      {log.recipientUserId ? (
                        <Link
                          href={`/admin/users?q=${encodeURIComponent(log.recipientEmail || log.target)}`}
                          className="mt-1 block text-xs font-semibold text-[var(--green-700)]"
                        >
                          Ver usuario
                        </Link>
                      ) : null}
                    </td>
                    <td className="px-2 py-2 text-xs text-[var(--ink-soft)]">
                      {sourceLabel(log.sourceRef)}
                      {log.promotionTitle ? (
                        <span className="mt-1 block text-[var(--ink)]">
                          {log.promotionTitle}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-2 py-2 text-xs text-red-800">
                      {log.errorCode || "—"}
                    </td>
                    <td className="px-2 py-2">
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => setOpenId(open ? null : log.id)}
                        className="rounded-full border border-[var(--stroke)] bg-white px-3 py-1 text-xs font-bold text-[var(--ink)]"
                      >
                        {open ? "Ocultar" : "Ver"}
                      </button>
                    </td>
                  </tr>
                  {open ? (
                    <tr className="border-b border-[var(--stroke)]">
                      <td colSpan={7} className="px-2 py-3">
                        <DeliveryDetail log={log} />
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {pageSize ? (
        <Pager
          page={currentPage}
          totalPages={localTotalPages}
          onChange={setLocalPage}
        />
      ) : null}
    </div>
  );
}

export default function AdminSmsPage() {
  const [me, setMe] = useState<UserProfile | null>(null);
  const [data, setData] = useState<SmsOpsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [channel, setChannel] = useState<ChannelFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [query, setQuery] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [page, setPage] = useState(1);
  const [previewId, setPreviewId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const snapshot = await api.getBackofficeSmsOps({
      channel,
      status,
      q: query,
      limit: HISTORY_PAGE_SIZE,
      offset: (page - 1) * HISTORY_PAGE_SIZE,
    });
    setData(snapshot);
  }, [channel, status, query, page]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const profile = await api.getMe();
        if (!active) return;
        setMe(profile);
        if (profile.role !== "admin") {
          setError("No tienes permisos de administrador.");
          return;
        }
        await load();
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "No se pudo cargar el control de envíos.",
        );
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [load]);

  async function runAction(
    key: string,
    action: () => Promise<unknown>,
    format: (result: unknown) => string,
  ) {
    setBusy(key);
    setMessage("");
    setError("");
    try {
      const result = await action();
      setMessage(format(result));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "La acción falló.");
    } finally {
      setBusy("");
    }
  }

  if (loading) {
    return (
      <main className="shell grid gap-4 md:grid-cols-3">
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </main>
    );
  }

  if (error && (!me || me.role !== "admin")) {
    return (
      <main className="shell">
        <article className="rounded-3xl border border-[var(--stroke)] bg-white p-6">
          <h1 className="text-2xl font-bold text-[var(--ink)]">
            Control de envíos
          </h1>
          <p className="mt-2 text-sm text-[var(--ink-soft)]">{error}</p>
          <Link
            href="/admin"
            className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-[var(--green-500)] px-4 py-2 text-sm font-semibold text-white"
          >
            Volver al panel
          </Link>
        </article>
      </main>
    );
  }

  const totalLogs = data?.totalLogs ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalLogs / HISTORY_PAGE_SIZE));
  const rangeFrom = totalLogs === 0 ? 0 : (page - 1) * HISTORY_PAGE_SIZE + 1;
  const rangeTo = Math.min(page * HISTORY_PAGE_SIZE, totalLogs);

  const goToHistoryPage = (next: number) => {
    setPage(Math.min(Math.max(1, next), totalPages));
    document
      .getElementById("historial-envios")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <AdminShell contentClassName="space-y-4">
      <PageHero
        eyebrow="Backoffice"
        title="Control de envíos"
        description="Historial de SMS y correos enviados por Brevo: destinatario, tipo, estado y errores."
        actions={
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() =>
              void runAction("reload", load, () => "Datos actualizados.")
            }
            className="rounded-full border border-[var(--stroke)] bg-white px-4 py-2 text-sm font-bold text-[var(--ink)] disabled:opacity-60"
          >
            Actualizar
          </button>
        }
      />

      {error ? (
        <article className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {error}
        </article>
      ) : null}
      {message ? (
        <SurfaceCard className="border-[var(--stroke)] bg-[var(--bg-app)] p-4 text-sm whitespace-pre-line text-[var(--ink)]">
          {message}
        </SurfaceCard>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SurfaceCard className="p-4">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--ink-soft)]">
            Brevo
          </p>
          <p className="mt-2 text-lg font-black text-[var(--ink)]">
            {data?.configured ? "Listo" : "No configurado"}
          </p>
          <p className="mt-1 text-xs text-[var(--ink-soft)]">
            API key: {data?.hasApiKey ? "sí" : "no"} · PRO alerts:{" "}
            {data?.proAlertsEnabled ? "sí" : "no"}
          </p>
        </SurfaceCard>
        <SurfaceCard className="p-4">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--ink-soft)]">
            Email 7 días
          </p>
          <p className="mt-2 text-lg font-black text-[var(--ink)]">
            {data?.emailSent7d ?? "—"}
            <span className="ml-2 text-sm font-semibold text-red-700">
              / {data?.emailFailed7d ?? 0} fallos
            </span>
          </p>
          <p className="mt-1 text-xs text-[var(--ink-soft)]">
            Correos enviados con éxito
          </p>
        </SurfaceCard>
        <SurfaceCard className="p-4">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--ink-soft)]">
            SMS 7 días
          </p>
          <p className="mt-2 text-lg font-black text-[var(--ink)]">
            {data?.smsSent7d ?? data?.sent7d ?? "—"}
            <span className="ml-2 text-sm font-semibold text-red-700">
              / {data?.smsFailed7d ?? data?.failed7d ?? 0} fallos
            </span>
          </p>
          <p className="mt-1 text-xs text-[var(--ink-soft)]">
            SMS enviados con éxito
          </p>
        </SurfaceCard>
        <SurfaceCard className="p-4">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--ink-soft)]">
            PRO con SMS
          </p>
          <p className="mt-2 text-lg font-black text-[var(--ink)]">
            {data?.proWithSms ?? "—"}
          </p>
          <p className="mt-1 text-xs text-[var(--ink-soft)]">
            Con móvil: {data?.proWithPhone ?? "—"} · Sin SMS:{" "}
            {data?.proMissingSms ?? "—"}
          </p>
        </SurfaceCard>
      </div>

      <SurfaceCard className="space-y-3 p-4 md:p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[var(--ink)]">
              Próximos envíos previstos
            </h2>
            <p className="mt-1 text-sm text-[var(--ink-soft)]">
              Previsión según alertas pendientes y fechas estimadas.
              Destinatarios estimados:{" "}
              <strong>
                {data?.upcoming?.emailRecipients ?? data?.proUsers ?? 0} emails
              </strong>
              {" · "}
              <strong>
                {data?.upcoming?.smsRecipients ?? data?.proWithSms ?? 0} SMS
              </strong>{" "}
              (mismo aviso por email y SMS a PRO con SMS activo).
            </p>
          </div>
          <Link
            href="/admin/message-templates#vista-previa"
            className="rounded-full border border-[var(--stroke)] bg-white px-3 py-1.5 text-xs font-bold text-[var(--ink)]"
          >
            Ver todas las plantillas renderizadas
          </Link>
        </div>
        {(data?.upcoming?.items.length ?? 0) === 0 ? (
          <p className="text-sm text-[var(--ink-soft)]">
            No hay avisos PRO pendientes ni recordatorios programados ahora
            mismo.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--stroke)] text-xs uppercase tracking-[0.12em] text-[var(--ink-soft)]">
                  <th className="px-2 py-2 font-semibold">Estado</th>
                  <th className="px-2 py-2 font-semibold">Cuándo</th>
                  <th className="px-2 py-2 font-semibold">Tipo</th>
                  <th className="px-2 py-2 font-semibold">Canales</th>
                  <th className="px-2 py-2 font-semibold">Promoción</th>
                  <th className="px-2 py-2 font-semibold">Destinatarios</th>
                  <th className="px-2 py-2 font-semibold">Mensaje</th>
                </tr>
              </thead>
              <tbody>
                {data?.upcoming?.items.map((item) => (
                  <Fragment key={item.id}>
                    <tr className="border-b border-[var(--stroke)] align-top">
                      <td className="px-2 py-2">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                              item.blockedReason
                                ? "bg-red-100 text-red-800"
                                : item.lastErrorCode
                                  ? "bg-amber-100 text-amber-900"
                                  : item.state === "ready"
                                    ? "bg-[rgba(22,112,85,0.12)] text-[var(--green-700)]"
                                    : item.state === "scheduled"
                                      ? "bg-sky-100 text-sky-900"
                                      : "bg-amber-100 text-amber-900"
                            }`}
                          >
                            {item.blockedReason
                              ? "Bloqueado"
                              : item.lastErrorCode
                                ? "Falló antes"
                                : stateLabel(item.state)}
                          </span>
                          {item.lastErrorCode ? (
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-red-800">
                              {item.lastErrorCode}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-xs">
                        {item.state === "ready"
                          ? "Hoy / al despachar"
                          : item.scheduledFor || "—"}
                        {item.estimatedPublicationDate ? (
                          <span className="mt-1 block text-[var(--ink-soft)]">
                            Est. pub.: {item.estimatedPublicationDate}
                          </span>
                        ) : null}
                        {item.lastErrorAt ? (
                          <span className="mt-1 block text-[var(--ink-soft)]">
                            Último fallo: {formatWhen(item.lastErrorAt)}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-2 py-2 text-xs font-semibold">
                        {kindLabel(item.kind)}
                      </td>
                      <td className="px-2 py-2 text-xs uppercase tracking-wide">
                        {item.channels.join(" + ")}
                      </td>
                      <td className="px-2 py-2">
                        <Link
                          href={`/admin/alerts`}
                          className="font-semibold text-[var(--ink)] hover:text-[var(--green-700)]"
                        >
                          {item.title}
                        </Link>
                        {item.location ? (
                          <span className="mt-1 block text-xs text-[var(--ink-soft)]">
                            {item.location}
                          </span>
                        ) : (
                          <span className="mt-1 block text-xs font-semibold text-red-800">
                            Sin municipio/provincia
                          </span>
                        )}
                        <span
                          className={`mt-1 block text-xs ${
                            item.blockedReason || item.lastErrorCode
                              ? "font-semibold text-amber-950"
                              : "text-[var(--ink-soft)]"
                          }`}
                        >
                          {item.note}
                        </span>
                        {item.lastErrorNote ? (
                          <span className="mt-1 block text-xs text-red-800">
                            Motivo:{" "}
                            {skipReasonLabel(item.lastErrorCode) ||
                              item.lastErrorNote}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-2 py-2 text-xs">
                        Email ~{item.emailRecipients}
                        {item.channels.includes("sms") ? (
                          <span className="mt-1 block font-semibold text-[var(--green-700)]">
                            SMS ~{item.smsRecipients}
                          </span>
                        ) : (
                          <span className="mt-1 block text-[var(--ink-soft)]">
                            Sin SMS
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex flex-col items-start gap-2">
                          <button
                            type="button"
                            aria-expanded={previewId === item.id}
                            onClick={() =>
                              setPreviewId(
                                previewId === item.id ? null : item.id,
                              )
                            }
                            className="whitespace-nowrap rounded-full border border-[var(--stroke)] bg-white px-3 py-1 text-xs font-bold text-[var(--ink)]"
                          >
                            {previewId === item.id
                              ? "Ocultar"
                              : "Previsualizar"}
                          </button>
                          {item.state === "ready" ? (
                            <button
                              type="button"
                              disabled={
                                Boolean(busy) || Boolean(item.blockedReason)
                              }
                              title={
                                item.blockedReason
                                  ? skipReasonLabel(item.blockedReason) ||
                                    "No se puede enviar hasta completar municipio/provincia."
                                  : undefined
                              }
                              onClick={() => {
                                const recipients = item.channels.includes("sms")
                                  ? `${item.emailRecipients} emails y ${item.smsRecipients} SMS`
                                  : `${item.emailRecipients} emails`;
                                if (
                                  !window.confirm(
                                    `Se enviará «${kindLabel(item.kind)}» de «${item.title}» a usuarios PRO reales (~${recipients}). ¿Continuar?`,
                                  )
                                ) {
                                  return;
                                }
                                void runAction(
                                  `send:${item.id}`,
                                  () =>
                                    api.sendProNotification(
                                      item.promotionId,
                                      item.kind,
                                    ),
                                  (result) => {
                                    const r = result as Awaited<
                                      ReturnType<typeof api.sendProNotification>
                                    >;
                                    if (r.skipped) {
                                      return `«${item.title}»: no se ha enviado. ${skipReasonLabel(r.reason)}`;
                                    }
                                    return `«${item.title}»: enviado (${r.emailsSent ?? 0} emails · ${r.smsSent ?? 0} SMS).`;
                                  },
                                );
                              }}
                              className="whitespace-nowrap rounded-full bg-[var(--green-700)] px-3 py-1 text-xs font-bold text-white disabled:opacity-60"
                            >
                              {busy === `send:${item.id}`
                                ? "Enviando…"
                                : item.blockedReason
                                  ? "No se puede enviar"
                                  : "Enviar ahora"}
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                    {previewId === item.id ? (
                      <tr className="border-b border-[var(--stroke)]">
                        <td colSpan={7} className="px-2 py-3">
                          <div className="rounded-xl bg-[var(--bg-app)] p-4">
                            <ProPreviewPanel
                              promotionId={item.promotionId}
                              kind={item.kind}
                            />
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SurfaceCard>

      <SurfaceCard className="space-y-3 p-4 md:p-5">
        <h2 className="text-lg font-bold text-[var(--ink)]">Filtros</h2>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["all", "Todos"],
              ["email", "Email"],
              ["sms", "SMS"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                setChannel(value);
                setPage(1);
              }}
              className={`rounded-full px-4 py-2 text-xs font-black uppercase tracking-[0.14em] ${
                channel === value
                  ? "bg-[var(--green-700)] text-white"
                  : "border border-[var(--stroke)] bg-white text-[var(--ink)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["all", "Cualquier estado"],
              ["sent", "Enviados"],
              ["failed", "Fallidos"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                setStatus(value);
                setPage(1);
              }}
              className={`rounded-full px-4 py-2 text-xs font-black uppercase tracking-[0.14em] ${
                status === value
                  ? "bg-[var(--green-700)] text-white"
                  : "border border-[var(--stroke)] bg-white text-[var(--ink)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(event) => {
            event.preventDefault();
            setQuery(searchInput.trim());
            setPage(1);
          }}
        >
          <input
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Buscar email, teléfono u origen (purchase.pro, pro_alert…)"
            className="ds-control w-full"
          />
          <button
            type="submit"
            className="btn btn--secondary min-h-11 shrink-0"
          >
            Buscar
          </button>
        </form>
        <p className="text-xs text-[var(--ink-soft)]">
          {totalLogs === 0
            ? "Sin registros con estos filtros."
            : `Mostrando ${rangeFrom}–${rangeTo} de ${totalLogs} registros · página ${page} de ${totalPages}.`}
        </p>
      </SurfaceCard>

      <SurfaceCard
        id="historial-envios"
        className="scroll-mt-4 space-y-3 p-4 md:p-5"
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[var(--ink)]">
              Historial de envíos
            </h2>
            <p className="text-sm text-[var(--ink-soft)]">
              Cada fila es un intento real a Brevo (éxito o error), con
              destinatario y tipo de mensaje.
            </p>
            <p className="mt-1 text-xs text-[var(--ink-soft)]">
              {totalLogs === 0
                ? "Sin registros."
                : `${rangeFrom}–${rangeTo} de ${totalLogs} · ${HISTORY_PAGE_SIZE} por página`}
            </p>
          </div>
          <Pager
            page={page}
            totalPages={totalPages}
            onChange={goToHistoryPage}
            disabled={Boolean(busy)}
          />
        </div>
        <DeliveryTable
          logs={data?.logs ?? []}
          empty="No hay envíos con estos filtros. Cuando se mande un email o SMS aparecerá aquí."
        />
        {totalPages > 1 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--stroke)] pt-3">
            <p className="text-xs text-[var(--ink-soft)]">
              Página {page} de {totalPages}
            </p>
            <Pager
              page={page}
              totalPages={totalPages}
              onChange={goToHistoryPage}
              disabled={Boolean(busy)}
            />
          </div>
        ) : null}
      </SurfaceCard>

      <SurfaceCard className="space-y-3 p-4 md:p-5">
        <h2 className="text-lg font-bold text-[var(--ink)]">
          Acciones SMS PRO
        </h2>
        <p className="text-sm leading-6 text-[var(--ink-soft)]">
          Activa SMS a PRO existentes, envía el SMS de configuración o dispara
          avisos de promociones.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() =>
              void runAction(
                "test-sender",
                () => api.testBackofficeSmsSender(),
                (result) => {
                  const r = result as Awaited<
                    ReturnType<typeof api.testBackofficeSmsSender>
                  >;
                  if (r.smsSent) {
                    return `SMS de prueba enviado con sender «${r.sender}» a ${r.recipientMasked ?? "tu móvil"}. Revisa el hilo: debe verse el nombre, no un +34.`;
                  }
                  return `No se pudo enviar la prueba (sender «${r.sender}»)${r.reason ? `: ${r.reason}` : "."}`;
                },
              )
            }
            className="rounded-full bg-[var(--green-700)] px-4 py-2 text-sm font-bold text-white disabled:opacity-60"
          >
            {busy === "test-sender"
              ? "Enviando prueba…"
              : "Probar remitente SMS (1 SMS a mí)"}
          </button>
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() =>
              void runAction(
                "confirm-me",
                () => api.confirmMyBackofficeProSms(),
                (result) => {
                  const r = result as Awaited<
                    ReturnType<typeof api.confirmMyBackofficeProSms>
                  >;
                  return `Tu cuenta: activados ${r.enabled}, SMS enviados ${r.smsSent}, omitidos ${r.skipped}.`;
                },
              )
            }
            className="rounded-full border border-[var(--stroke)] bg-white px-4 py-2 text-sm font-bold text-[var(--ink)] disabled:opacity-60"
          >
            {busy === "confirm-me"
              ? "Enviando…"
              : "Enviar SMS de configuración a mí"}
          </button>
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() =>
              void runAction(
                "sync",
                () => api.syncBackofficeProSms(),
                (result) => {
                  const r = result as Awaited<
                    ReturnType<typeof api.syncBackofficeProSms>
                  >;
                  return `Sync PRO: revisados ${r.scanned}, con SMS ${r.enabled}, confirmaciones enviadas ${r.smsSent}, omitidos ${r.skipped}.`;
                },
              )
            }
            className="rounded-full border border-[var(--stroke)] bg-white px-4 py-2 text-sm font-bold text-[var(--ink)] disabled:opacity-60"
          >
            {busy === "sync" ? "Sincronizando…" : "Activar SMS PRO existentes"}
          </button>
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() =>
              void runAction(
                "dispatch",
                () => api.dispatchProAlertNotifications(false),
                (result) => {
                  const r = result as Awaited<
                    ReturnType<typeof api.dispatchProAlertNotifications>
                  >;
                  return `Avisos pendientes: ${r.sent} entregas · pendientes ${r.pendingAlerts} · PRO ${r.proUsers}${
                    r.reason ? ` · ${r.reason}` : ""
                  }.`;
                },
              )
            }
            className="rounded-full border border-[var(--stroke)] bg-white px-4 py-2 text-sm font-bold text-[var(--ink)] disabled:opacity-60"
          >
            {busy === "dispatch" ? "Enviando…" : "Enviar avisos pendientes"}
          </button>
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() =>
              void runAction(
                "force",
                () => api.dispatchProAlertNotifications(true),
                (result) => {
                  const r = result as Awaited<
                    ReturnType<typeof api.dispatchProAlertNotifications>
                  >;
                  return `Reenvío forzado: ${r.sent} entregas · PRO ${r.proUsers}${
                    r.reason ? ` · ${r.reason}` : ""
                  }.`;
                },
              )
            }
            className="rounded-full border border-[var(--stroke)] bg-white px-4 py-2 text-sm font-bold text-[var(--ink)] disabled:opacity-60"
          >
            {busy === "force" ? "Reenviando…" : "Forzar reenvío avisos"}
          </button>
        </div>
      </SurfaceCard>

      <SurfaceCard className="space-y-3 p-4 md:p-5">
        <h2 className="text-lg font-bold text-[var(--ink)]">
          SMS de confirmación PRO
        </h2>
        <DeliveryTable
          logs={data?.confirmationLogs ?? []}
          pageSize={CONFIRMATION_PAGE_SIZE}
          empty="Todavía no hay SMS de confirmación. Usa «Enviar SMS de configuración a mí» para probar."
        />
      </SurfaceCard>

      <SurfaceCard className="space-y-3 p-4 md:p-5">
        <h2 className="text-lg font-bold text-[var(--ink)]">
          Errores recientes
        </h2>
        {(data?.recentFailures.length ?? 0) === 0 ? (
          <p className="text-sm text-[var(--ink-soft)]">
            Sin errores recientes de SMS/email.
          </p>
        ) : (
          <ul className="space-y-2">
            {data?.recentFailures.map((failure, index) => (
              <li
                key={`${failure.createdAt}-${failure.target}-${index}`}
                className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950"
              >
                <span className="font-semibold">[{failure.channel}]</span>{" "}
                {failure.target}: {failure.errorCode}
                <span className="mt-1 block text-xs opacity-80">
                  {formatWhen(failure.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </SurfaceCard>
    </AdminShell>
  );
}
