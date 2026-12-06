'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AdminNav } from '@/components/admin-nav';
import { PageHero, SurfaceCard } from '@/components/design-system';
import { api } from '@/lib/api';
import type { BillingOpsCase, UserProfile } from '@/types';

function formatDate(value: string | null) {
  if (!value) return 'n/d';
  return new Date(value).toLocaleString('es-ES', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export default function AdminBillingOpsPage() {
  const [me, setMe] = useState<UserProfile | null>(null);
  const [cases, setCases] = useState<BillingOpsCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [message, setMessage] = useState('');

  async function loadCases() {
    const rows = await api.getBackofficeBillingOps('pending');
    setCases(rows);
  }

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const profile = await api.getMe();
        if (!active) return;
        setMe(profile);
        if (profile.role !== 'admin') {
          setError('No tienes permisos de administrador.');
          return;
        }
        await loadCases();
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'No se pudieron cargar los casos');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  async function approve(id: string) {
    setBusyId(id);
    setError('');
    setMessage('');
    try {
      await api.approveBackofficeBillingOps(id);
      setCases((prev) => prev.filter((item) => item.id !== id));
      setMessage('Caso aprobado: entitlements sincronizados.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo aprobar');
    } finally {
      setBusyId('');
    }
  }

  async function reject(id: string) {
    setBusyId(id);
    setError('');
    setMessage('');
    try {
      await api.rejectBackofficeBillingOps(id);
      setCases((prev) => prev.filter((item) => item.id !== id));
      setMessage('Caso rechazado: no se cambiaron entitlements.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo rechazar');
    } finally {
      setBusyId('');
    }
  }

  if (loading) {
    return (
      <main className="shell">
        <article className="rounded-3xl border border-[var(--stroke)] bg-white p-6">
          <p className="text-sm text-[var(--ink-soft)]">Cargando reembolsos y disputas...</p>
        </article>
      </main>
    );
  }

  if (error && (!me || me.role !== 'admin')) {
    return (
      <main className="shell">
        <article className="rounded-3xl border border-[var(--stroke)] bg-white p-6">
          <h1 className="text-2xl font-bold text-[var(--ink)]">Reembolsos / disputas</h1>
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

  return (
    <main className="shell pb-16">
      <div className="admin-shell">
        <AdminNav />
        <div className="space-y-4">
          <PageHero
            eyebrow="Operaciones"
            title="Reembolsos y disputas"
            description="Stripe ya registró el cobro/reembolso. Aquí solo apruebas o rechazas la sincronización de acceso (curso/PRO)."
          />
          {message ? (
            <p className="rounded-xl border border-[var(--stroke)] bg-white px-4 py-3 text-sm text-[var(--ink)]">
              {message}
            </p>
          ) : null}
          {error ? (
            <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </p>
          ) : null}
          {cases.length === 0 ? (
            <SurfaceCard>
              <p className="text-sm text-[var(--ink-soft)]">No hay casos pendientes.</p>
            </SurfaceCard>
          ) : (
            <ul className="space-y-3">
              {cases.map((item) => (
                <li key={item.id}>
                  <SurfaceCard>
                    <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-[var(--ink)]">{item.summary}</p>
                        <p className="text-xs text-[var(--ink-soft)]">
                          {item.type} · {formatDate(item.createdAt)} · acción:{' '}
                          <code>{item.recommendedAction}</code>
                        </p>
                        {item.stripeChargeId ? (
                          <p className="text-xs text-[var(--ink-soft)]">
                            charge: {item.stripeChargeId}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => approve(item.id)}
                          className="min-h-11 rounded-xl bg-[var(--green-500)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                        >
                          Aprobar
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => reject(item.id)}
                          className="min-h-11 rounded-xl border border-[var(--stroke)] bg-white px-4 py-2 text-sm font-semibold text-[var(--ink)] disabled:opacity-60"
                        >
                          Rechazar
                        </button>
                      </div>
                    </div>
                  </SurfaceCard>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </main>
  );
}
