import type { ReactNode } from "react";
import {
  PublicPage,
  PublicPageHero,
  PublicSection,
} from "@/components/conversion/public-shell";
import {
  isLegalBetaMode,
  isTaxIdPublished,
  legalOwner,
  publicLegalDisplayName,
  supportEmail,
} from "@/lib/legal";

export function LegalSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="mt-8 first:mt-0">
      <h2 className="display-type text-xl font-black text-[var(--ink)]">
        {title}
      </h2>
      <div className="mt-3 space-y-3 text-sm leading-7 text-[var(--ink-soft)]">
        {children}
      </div>
    </section>
  );
}

/**
 * Identidad del prestador.
 * En beta no mostramos NIF/domicilio ni placeholders tipo “Pendiente…”.
 */
export function OwnerIdentity() {
  const beta = isLegalBetaMode();
  const showTaxId = !beta && isTaxIdPublished();
  const showAddress = !beta && Boolean(legalOwner.address);
  const showPersonalName = !beta && Boolean(legalOwner.name);

  return (
    <div className="mt-3 space-y-2">
      <dl className="rounded-lg border border-[var(--stroke)] bg-[var(--bg-app)] px-3 py-2.5 text-[11px] leading-5 text-[var(--ink-soft)] sm:text-xs">
        <div className="flex flex-wrap gap-x-1.5">
          <dt className="font-semibold text-[var(--ink)]">
            {showPersonalName ? "Titular" : "Servicio"}
          </dt>
          <dd>
            {showPersonalName ? legalOwner.name : publicLegalDisplayName()}
          </dd>
        </div>
        {showTaxId ? (
          <div className="mt-1 flex flex-wrap gap-x-1.5">
            <dt className="font-semibold text-[var(--ink)]">NIF/CIF</dt>
            <dd>{legalOwner.taxId}</dd>
          </div>
        ) : null}
        {showAddress ? (
          <div className="mt-1 flex flex-wrap gap-x-1.5">
            <dt className="font-semibold text-[var(--ink)]">Domicilio</dt>
            <dd>{legalOwner.address}</dd>
          </div>
        ) : null}
        <div className="mt-1 flex flex-wrap gap-x-1.5">
          <dt className="font-semibold text-[var(--ink)]">Contacto</dt>
          <dd>
            <a
              href={`mailto:${supportEmail}`}
              className="font-medium text-[var(--green-700)] underline decoration-[var(--stroke)] underline-offset-2"
            >
              {supportEmail}
            </a>
          </dd>
        </div>
      </dl>
      {beta ? (
        <p className="text-[11px] leading-5 text-[var(--ink-soft)]">
          Fase beta: la identificación completa del prestador (NIF y domicilio)
          se publicará al cerrar las pruebas del producto. Mientras tanto, el
          canal de contacto anterior está disponible sin iniciar sesión.
        </p>
      ) : !showTaxId || !showAddress ? (
        <p className="text-[11px] leading-5 text-[var(--ink-soft)]">
          Los datos de identificación fiscal y domicilio se añadirán cuando
          estén disponibles. El canal de contacto ya está publicado.
        </p>
      ) : null}
    </div>
  );
}

export function LegalDocument({
  badge,
  title,
  description,
  updatedAt,
  children,
}: {
  badge: string;
  title: string;
  description: string;
  updatedAt: string;
  children: ReactNode;
}) {
  return (
    <PublicPage>
      <PublicPageHero
        badge={badge}
        title={title}
        description={description}
        animated={false}
      />
      <PublicSection animated={false}>
        <article className="public-card mx-auto max-w-3xl p-5 md:p-8">
          <p className="mb-6 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--ink-soft)]">
            Última actualización: {updatedAt}
          </p>
          {children}
        </article>
      </PublicSection>
    </PublicPage>
  );
}
