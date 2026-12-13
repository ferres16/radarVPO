import { Injectable, Logger } from '@nestjs/common';
import { PromotionType } from '@prisma/client';
import * as cheerio from 'cheerio';
import { PrismaService } from '../prisma/prisma.service';
import {
  defaultProvinceForMunicipality,
  inferMunicipalityFromText,
} from '../common/municipalities/catalunya-municipalities';
import {
  isAlertCancellationNotice,
  isAmendmentPublication,
  isOfficialProcedureStartAnnouncement,
  isProperaAdjudicacioAlert,
  shortenAlertTitle,
} from '../common/promotion-content-filters';

type NewsEntry = {
  title: string;
  detailUrl: string;
  publishedAt?: Date;
  isAlertEntry: boolean;
  alertLeadDays?: number;
  isAnnouncement: boolean;
};

@Injectable()
export class RegistreScraperService {
  private readonly logger = new Logger(RegistreScraperService.name);

  constructor(private readonly prisma: PrismaService) {}

  async scrapeLatestAnnouncements(): Promise<{
    scanned: number;
    promotionsCreated: number;
    documentsCreated: number;
    duplicatesMerged: number;
    skippedAmendments: number;
    createdAlertIds: string[];
    createdPublicationIds: string[];
  }> {
    const listUrl =
      process.env.REGISTRE_NEWS_URL ??
      'https://www.registresolicitants.cat/registre/noticias/03_noticias.jsp';
    const configuredMaxPages = Number(process.env.REGISTRE_MAX_PAGES ?? 5);
    const maxPages = Math.min(Math.max(1, configuredMaxPages), 5);

    const source = await this.ensureSource();
    const entriesMap = new Map<string, NewsEntry>();
    let emptyPages = 0;

    for (let page = 1; page <= Math.max(1, maxPages); page += 1) {
      const pageUrl = this.buildNewsPageUrl(listUrl, page);
      const html = await this.fetchHtml(pageUrl);
      const pageEntries = this.parseNewsList(html, pageUrl);

      if (pageEntries.length === 0) {
        emptyPages += 1;
        if (emptyPages >= 2) {
          break;
        }
        continue;
      }

      emptyPages = 0;

      for (const entry of pageEntries) {
        const key = this.canonicalizeDetailUrl(entry.detailUrl);
        if (!entriesMap.has(key)) {
          entriesMap.set(key, {
            ...entry,
            detailUrl: key,
          });
        }
      }
    }

    const entries = [...entriesMap.values()];

    let promotionsCreated = 0;
    let documentsCreated = 0;
    let skippedAmendments = 0;
    const createdAlertIds: string[] = [];
    const createdPublicationIds: string[] = [];

    await this.archiveExistingAmendments();

    for (const entry of entries) {
      if (isAmendmentPublication(entry.title)) {
        skippedAmendments += 1;
        this.logger.log(`Skipped amendment by title: ${entry.title}`);
        continue;
      }

      const canonicalUrl = this.canonicalizeDetailUrl(entry.detailUrl);
      const existing = await this.prisma.promotion.findFirst({
        where: {
          OR: [{ sourceUrl: entry.detailUrl }, { sourceUrl: canonicalUrl }],
        },
        select: {
          id: true,
          rawText: true,
          status: true,
          manuallyRemovedAt: true,
          municipality: true,
          municipalityId: true,
          province: true,
        },
      });

      // Eliminación manual o archivo: no recrear ni reactivar en el siguiente chequeo.
      if (existing?.manuallyRemovedAt || existing?.status === 'archived') {
        this.logger.log(
          `Skipped removed/archived source: ${canonicalUrl} (${existing.id})`,
        );
        continue;
      }

      const detailHtml = await this.fetchHtml(entry.detailUrl);
      const rawText = this.extractText(detailHtml);

      if (isAmendmentPublication(entry.title, rawText)) {
        skippedAmendments += 1;
        this.logger.log(`Skipped amendment by body: ${entry.title}`);
        if (existing) {
          await this.prisma.promotion.update({
            where: { id: existing.id },
            data: {
              status: 'archived',
              statusMessage:
                'Archivada automáticamente: publicación de esmena/corrección.',
            },
          });
        }
        continue;
      }

      if (isAlertCancellationNotice(entry.title, rawText)) {
        skippedAmendments += 1;
        this.logger.log(`Skipped alert cancellation notice: ${entry.title}`);
        if (existing) {
          await this.prisma.promotion.update({
            where: { id: existing.id },
            data: {
              status: 'archived',
              statusMessage:
                'Archivada automáticamente: AVÍS de anulación de alerta (no es un lanzamiento).',
            },
          });
        }
        continue;
      }

      const pdfLinks = this.extractPdfLinks(detailHtml, entry.detailUrl);
      const publicationDate = entry.publishedAt ?? this.extractDate(rawText);
      const alertDate =
        publicationDate && publicationDate.getTime() > Date.now()
          ? new Date()
          : (publicationDate ?? new Date());
      const isAlertEntry = entry.isAlertEntry;
      const nextStatus = isAlertEntry
        ? 'pending_review'
        : 'published_unreviewed';
      const alertLeadDays = entry.alertLeadDays;
      const estimatedFromAlert =
        alertLeadDays != null
          ? this.addDays(alertDate, alertLeadDays)
          : alertDate;
      const municipalityNorm = this.inferMunicipality(
        `${entry.title}\n${rawText}`,
      );
      const inferredMunicipality = municipalityNorm.canonicalName;
      const inferredProvince = defaultProvinceForMunicipality(
        municipalityNorm.canonicalId,
        inferredMunicipality,
      );
      const inferredPromoter = this.inferPromoter(rawText);
      const inferredType = this.guessPromotionType(
        `${entry.title}\n${rawText}`,
      );

      const promotion =
        existing ??
        (await this.prisma.promotion.create({
          data: {
            sourceId: source.id,
            title: this.sanitizeTitle(entry.title),
            location: inferredMunicipality ?? undefined,
            municipality: inferredMunicipality ?? undefined,
            municipalityRaw: municipalityNorm.raw || undefined,
            municipalityId: municipalityNorm.canonicalId ?? undefined,
            municipalityNeedsReview: municipalityNorm.needsReview,
            province: inferredProvince ?? undefined,
            promoter: inferredPromoter ?? undefined,
            sourceUrl: canonicalUrl,
            rawText,
            status: nextStatus,
            promotionType: inferredType,
            targetScope: 'catalunya',
            autonomousCommunity: 'Catalunya',
            alertDetectedAt: alertDate,
            publishedAt: isAlertEntry ? undefined : publicationDate,
            estimatedPublicationDate: isAlertEntry
              ? estimatedFromAlert
              : publicationDate,
            statusMessage: isAlertEntry
              ? alertLeadDays != null
                ? `Alerta detectada. Publicación estimada en ${alertLeadDays} días.`
                : 'Alerta detectada. Estamos revisando la fecha estimada de publicación.'
              : 'Anuncio publicado. Estamos completando la información detallada.',
          },
          select: { id: true },
        }));

      if (!existing) {
        promotionsCreated += 1;
        if (isAlertEntry) {
          createdAlertIds.push(promotion.id);
        } else if (isOfficialProcedureStartAnnouncement(entry.title, rawText)) {
          // Only "Anunci inici procediment"-style posts count as new publications for PRO notify.
          createdPublicationIds.push(promotion.id);
        }
      } else {
        const mergedRawText = this.mergeRawText(existing.rawText, rawText);
        await this.prisma.promotion.update({
          where: { id: promotion.id },
          data: {
            rawText: mergedRawText,
            municipality: inferredMunicipality ?? undefined,
            municipalityRaw: municipalityNorm.raw || undefined,
            municipalityId: municipalityNorm.canonicalId ?? undefined,
            municipalityNeedsReview: municipalityNorm.needsReview,
            // Si el municipio cambia, alinear provincia; si no, solo rellenar vacío.
            province: (() => {
              const municipalityChanged =
                Boolean(inferredMunicipality) &&
                inferredMunicipality !== existing.municipality;
              if (municipalityChanged) {
                return inferredProvince ?? undefined;
              }
              return existing.province
                ? undefined
                : (inferredProvince ?? undefined);
            })(),
            promoter: inferredPromoter ?? undefined,
            promotionType: inferredType,
            alertDetectedAt: alertDate,
            publishedAt: isAlertEntry ? undefined : publicationDate,
            estimatedPublicationDate: isAlertEntry
              ? estimatedFromAlert
              : publicationDate,
            status: isAlertEntry
              ? 'pending_review'
              : existing &&
                  ['published_reviewed', 'archived'].includes(
                    (existing as { status?: string }).status || '',
                  )
                ? undefined
                : nextStatus,
            statusMessage: isAlertEntry
              ? alertLeadDays != null
                ? `Alerta detectada. Publicación estimada en ${alertLeadDays} días.`
                : 'Alerta detectada. Estamos revisando la fecha estimada de publicación.'
              : 'Anuncio publicado. Estamos completando la información detallada.',
          },
        });
      }

      for (const link of pdfLinks) {
        const docExists = await this.prisma.promotionDocument.findFirst({
          where: {
            promotionId: promotion.id,
            publicUrl: link,
          },
          select: { id: true },
        });

        if (docExists) {
          continue;
        }

        await this.prisma.promotionDocument.create({
          data: {
            promotionId: promotion.id,
            documentKind: 'pdf_original',
            fileType: 'pdf',
            originalName: this.fileNameFromUrl(link),
            storagePath: link,
            publicUrl: link,
            uploadedBy: 'system:scraper',
          },
        });
        documentsCreated += 1;
      }
    }

    const duplicatesMerged = await this.mergeDuplicates(source.id);

    return {
      scanned: entries.length,
      promotionsCreated,
      documentsCreated,
      duplicatesMerged,
      skippedAmendments,
      createdAlertIds,
      createdPublicationIds,
    };
  }

  async archiveExistingAmendments() {
    const candidates = await this.prisma.promotion.findMany({
      where: {
        status: { not: 'archived' },
        OR: [
          { title: { contains: 'esmena', mode: 'insensitive' } },
          { title: { contains: 'esmenes', mode: 'insensitive' } },
          { title: { contains: 'corrección', mode: 'insensitive' } },
          { title: { contains: 'correcció', mode: 'insensitive' } },
          { title: { contains: 'correccio', mode: 'insensitive' } },
          { title: { contains: 'rectificación', mode: 'insensitive' } },
          { title: { contains: 'rectificació', mode: 'insensitive' } },
          { title: { contains: 'amendment', mode: 'insensitive' } },
        ],
      },
      select: { id: true, title: true },
      take: 100,
    });

    for (const row of candidates) {
      if (!isAmendmentPublication(row.title)) continue;
      await this.prisma.promotion.update({
        where: { id: row.id },
        data: {
          status: 'archived',
          statusMessage:
            'Archivada automáticamente: publicación de esmena/corrección.',
        },
      });
      this.logger.log(
        `Archived existing amendment promotion ${row.id}: ${row.title}`,
      );
    }
  }

  private async ensureSource() {
    const baseUrl = 'https://www.registresolicitants.cat/registre';
    const existing = await this.prisma.source.findFirst({
      where: { baseUrl },
    });

    if (existing) {
      return existing;
    }

    return this.prisma.source.create({
      data: {
        name: 'Registre Sol·licitants HPO',
        sourceType: 'official',
        baseUrl,
        active: true,
        scrapeConfig: {
          listUrl:
            process.env.REGISTRE_NEWS_URL ??
            'https://www.registresolicitants.cat/registre/noticias/03_noticias.jsp',
          language: 'ca-es',
        },
      },
    });
  }

  private parseNewsList(html: string, baseUrl: string): NewsEntry[] {
    const $ = cheerio.load(html);
    const entries: NewsEntry[] = [];
    const seenUrls = new Set<string>();

    // The Registre list renders date and link in sibling divs: .notizd + .notdcha.
    $('.ContenidoGral')
      .find('div.notizd')
      .each((_, dateNode) => {
        const dateText = $(dateNode).text().trim();
        const publishedAt = this.extractDate(dateText);
        const detailContainer = $(dateNode).nextAll('div.notdcha').first();
        if (!detailContainer.length) {
          return;
        }

        const anchor = detailContainer.find('a').first();
        const href =
          anchor.attr('href') ??
          this.extractDetailFromOnclick(anchor.attr('onclick') ?? '');
        const titleText = anchor.text().trim() || detailContainer.text().trim();
        if (!href || !titleText) {
          return;
        }

        const detailUrl = this.resolveUrl(baseUrl, href);
        const canonicalUrl = this.canonicalizeDetailUrl(detailUrl);
        if (seenUrls.has(canonicalUrl)) {
          return;
        }

        const contextText = `${dateText}\n${detailContainer.text().trim()}`;
        const title =
          titleText
            .replace(/leer\s*m[aà]s|llegir\s*m[eé]s/gi, '')
            .trim()
            .slice(0, 220) || 'Anuncio HPO';

        entries.push({
          title,
          detailUrl,
          publishedAt,
          isAlertEntry: isProperaAdjudicacioAlert(title),
          alertLeadDays: this.extractAlertLeadDays(contextText),
          isAnnouncement: this.looksLikeAnnouncement(contextText),
        });
        seenUrls.add(canonicalUrl);
      });

    $('a').each((_, el) => {
      const href =
        $(el).attr('href') ??
        this.extractDetailFromOnclick($(el).attr('onclick') ?? '');
      const text = $(el).text().trim();

      if (!href) {
        return;
      }

      const looksLikeReadMore = /leer\s*m[aà]s|llegir\s*m[eé]s/i.test(text);
      const looksLikeDetail =
        /03_noticias_detalle\.jsp/i.test(href) || /idNoticia=\d+/i.test(href);

      if (!looksLikeReadMore && !looksLikeDetail) {
        return;
      }

      const detailUrl = this.resolveUrl(baseUrl, href);
      const canonicalUrl = this.canonicalizeDetailUrl(detailUrl);
      if (seenUrls.has(canonicalUrl)) {
        return;
      }
      const containerText =
        $(el).closest('tr, li, div, article, p').text().trim() || text;
      const title =
        containerText
          .replace(/leer\s*m[aà]s|llegir\s*m[eé]s/gi, '')
          .trim()
          .slice(0, 220) || 'Anuncio HPO';
      const publishedAt = this.extractDate(containerText);

      entries.push({
        title,
        detailUrl,
        publishedAt,
        isAlertEntry: isProperaAdjudicacioAlert(title),
        alertLeadDays: this.extractAlertLeadDays(`${title}\n${containerText}`),
        isAnnouncement: this.looksLikeAnnouncement(
          `${title}\n${containerText}`,
        ),
      });
      seenUrls.add(canonicalUrl);
    });

    return entries;
  }

  private buildNewsPageUrl(listUrl: string, page: number): string {
    try {
      const url = new URL(listUrl);
      url.searchParams.set('numpagactual', String(page));
      return url.toString();
    } catch {
      return listUrl;
    }
  }

  private extractPdfLinks(html: string, pageUrl: string): string[] {
    const $ = cheerio.load(html);
    const links = new Set<string>();

    $('a, area, iframe, embed').each((_, el) => {
      const href = $(el).attr('href') ?? $(el).attr('src');
      const onclick = $(el).attr('onclick') ?? '';
      const text = $(el).text().trim().toLowerCase();

      if (href) {
        const normalizedHref = this.resolveUrl(pageUrl, href);
        const hasPdfSignal =
          /\.pdf(\?|$)|[?&](format|tipo|type)=pdf|descarga|download|fitxer|document/i.test(
            normalizedHref,
          ) || /\b(pdf|annex|anexo|bases?)\b/i.test(text);

        if (hasPdfSignal) {
          links.add(normalizedHref);
        }
      }

      const onclickMatches = onclick.matchAll(
        /(['"])(https?:\/\/[^'"\s]+\.pdf|\/[^'"\s]+\.pdf)[^'"\s]*\1/gi,
      );
      for (const match of onclickMatches) {
        const candidate = match[2];
        if (candidate) {
          links.add(this.resolveUrl(pageUrl, candidate));
        }
      }
    });

    return [...links.values()].filter((link) =>
      this.isAllowedOfficialPdfUrl(link),
    );
  }

  /** Solo guarda enlaces PDF de dominios oficiales (mitiga SSRF/importación arbitraria). */
  private isAllowedOfficialPdfUrl(raw: string): boolean {
    try {
      const url = new URL(raw);
      if (url.protocol !== 'https:') return false;
      if (url.username || url.password) return false;
      const host = url.hostname.toLowerCase();
      const suffixes = [
        'registresolicitants.cat',
        'gencat.cat',
        'ajuntament.barcelona.cat',
        'barcelona.cat',
        'diba.cat',
        'amb.cat',
      ];
      return suffixes.some(
        (suffix) => host === suffix || host.endsWith(`.${suffix}`),
      );
    } catch {
      return false;
    }
  }

  private extractText(html: string): string {
    const $ = cheerio.load(html);
    $('script, style, noscript').remove();

    return $('body')
      .text()
      .replace(/\r/g, '\n')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, 60000);
  }

  private mergeRawText(
    existingRawText: string | null,
    scrapedRawText: string,
  ): string {
    const existing = (existingRawText ?? '').trim();
    const incoming = scrapedRawText.trim();

    if (!existing) {
      return incoming;
    }

    if (!incoming) {
      return existing.slice(0, 60000);
    }

    // Keep OCR-enriched content when periodic scraping brings only a short notice page.
    const incomingSignature = incoming.slice(0, 220);
    if (
      existing.length >= incoming.length &&
      existing.includes(incomingSignature)
    ) {
      return existing.slice(0, 60000);
    }

    if (incoming.includes(existing.slice(0, 220))) {
      return incoming.slice(0, 60000);
    }

    return `${existing}\n\n${incoming}`.slice(0, 60000);
  }

  private extractDate(text: string): Date | undefined {
    const match = text.match(/(\d{2})\/(\d{2})\/(\d{4})/);
    if (!match) {
      return undefined;
    }

    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);

    const minYear = Number(process.env.REGISTRE_MIN_YEAR ?? 2020);
    if (year < minYear) {
      return undefined;
    }

    // Use start-of-day UTC to avoid creating future timestamps for same-day notices.
    const parsed = new Date(Date.UTC(year, month - 1, day, 0, 0, 0));
    return Number.isNaN(parsed.getTime()) ? undefined : parsed;
  }

  private guessPromotionType(text: string): PromotionType {
    const normalized = text.toLowerCase();
    if (/alquiler|lloguer/.test(normalized)) {
      return 'alquiler';
    }
    if (/venta|venda/.test(normalized)) {
      return 'venta';
    }
    if (/mixto|mixt/.test(normalized)) {
      return 'mixto';
    }

    return 'desconocido';
  }

  private sanitizeTitle(title: string): string {
    // Primero quitar coletilla (también truncada); luego limitar longitud.
    return shortenAlertTitle(title).slice(0, 220);
  }

  private canonicalizeDetailUrl(url: string): string {
    try {
      const parsed = new URL(url);
      const isDetailPage = /03_noticias_detalle\.jsp/i.test(parsed.pathname);
      const noticiaId = parsed.searchParams.get('idNoticia');

      if (isDetailPage && noticiaId) {
        parsed.search = `?idNoticia=${noticiaId}`;
        parsed.hash = '';
      }

      return parsed.toString();
    } catch {
      return url;
    }
  }

  private extractAlertLeadDays(text: string): number | undefined {
    const normalized = text.toLowerCase();
    const match = normalized.match(
      /en el termini de\s*(\d+)\s*dies|en el plazo de\s*(\d+)\s*d[ií]as/,
    );
    const value = Number(match?.[1] ?? match?.[2]);

    return Number.isFinite(value) && value > 0 ? value : undefined;
  }

  private looksLikeAnnouncement(text: string): boolean {
    const normalized = text.toLowerCase();
    return /anunci|convocat[oò]ria|bases|adjudicaci[oó]|inscripci[oó]|sol[·.]?licitud/.test(
      normalized,
    );
  }

  private extractDetailFromOnclick(onclick: string): string | null {
    const match = onclick.match(/03_noticias_detalle\.jsp\?idNoticia=\d+/i);
    return match ? match[0] : null;
  }

  private addDays(date: Date, days: number): Date {
    return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
  }

  private duplicateKey(promotion: {
    sourceUrl: string;
    title: string;
    publishedAt: Date | null;
  }): string {
    const canonicalUrl = this.canonicalizeDetailUrl(promotion.sourceUrl);
    const title = this.sanitizeTitle(promotion.title).toLowerCase();
    const date = promotion.publishedAt
      ? promotion.publishedAt.toISOString().slice(0, 10)
      : 'no-date';
    return `${canonicalUrl}|${title}|${date}`;
  }

  private async mergeDuplicates(sourceId: string): Promise<number> {
    const promotions = await this.prisma.promotion.findMany({
      where: { sourceId },
      orderBy: [{ createdAt: 'asc' }],
      select: {
        id: true,
        sourceUrl: true,
        title: true,
        publishedAt: true,
        status: true,
      },
    });

    const keepByKey = new Map<string, string>();
    let merged = 0;

    for (const promotion of promotions) {
      const key = this.duplicateKey(promotion);
      const keeperId = keepByKey.get(key);

      if (!keeperId) {
        keepByKey.set(key, promotion.id);
        continue;
      }

      if (keeperId === promotion.id) {
        continue;
      }

      await this.mergePromotionInto(keeperId, promotion.id);
      merged += 1;
    }

    return merged;
  }

  private async mergePromotionInto(
    keeperId: string,
    duplicateId: string,
  ): Promise<void> {
    const docs = await this.prisma.promotionDocument.findMany({
      where: { promotionId: duplicateId },
      select: { id: true, publicUrl: true },
    });

    for (const doc of docs) {
      const exists = await this.prisma.promotionDocument.findFirst({
        where: {
          promotionId: keeperId,
          publicUrl: doc.publicUrl,
        },
        select: { id: true },
      });

      if (exists) {
        await this.prisma.promotionDocument.delete({ where: { id: doc.id } });
      } else {
        await this.prisma.promotionDocument.update({
          where: { id: doc.id },
          data: { promotionId: keeperId },
        });
      }
    }

    const favorites = await this.prisma.promotionFavorite.findMany({
      where: { promotionId: duplicateId },
      select: { id: true, userId: true },
    });

    for (const favorite of favorites) {
      const exists = await this.prisma.promotionFavorite.findUnique({
        where: {
          userId_promotionId: {
            userId: favorite.userId,
            promotionId: keeperId,
          },
        },
        select: { id: true },
      });

      if (exists) {
        await this.prisma.promotionFavorite.delete({
          where: { id: favorite.id },
        });
      } else {
        await this.prisma.promotionFavorite.update({
          where: { id: favorite.id },
          data: { promotionId: keeperId },
        });
      }
    }

    await this.prisma.promotion.delete({ where: { id: duplicateId } });
  }

  private inferMunicipality(text: string) {
    return inferMunicipalityFromText(text);
  }

  private inferPromoter(text: string): string | null {
    const match = text.match(
      /promoguts?\s+per\s+(.+?)(?=\s+al\s+municipi\b|\.|,|\n|$)/i,
    );
    const value = match?.[1]?.replace(/\s+/g, ' ').trim();
    return value || null;
  }

  private fileNameFromUrl(url: string): string {
    try {
      const parsed = new URL(url);
      const segments = parsed.pathname.split('/').filter(Boolean);
      return segments[segments.length - 1] || 'document.pdf';
    } catch {
      return 'document.pdf';
    }
  }

  private resolveUrl(baseUrl: string, path: string): string {
    try {
      return new URL(path, baseUrl).toString();
    } catch {
      return path;
    }
  }

  private async fetchHtml(url: string): Promise<string> {
    const response = await fetch(url, {
      headers: {
        'User-Agent':
          'RadarVPOBot/1.0 (+https://www.registresolicitants.cat/registre/)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });

    if (!response.ok) {
      throw new Error(`Failed fetch ${url} (${response.status})`);
    }

    const bytes = await response.arrayBuffer();
    const contentType = response.headers.get('content-type') ?? '';
    const charsetMatch = contentType.match(/charset=([^;]+)/i);
    const charset = charsetMatch?.[1]?.trim().toLowerCase() ?? 'utf-8';

    try {
      if (charset.includes('iso-8859-1') || charset.includes('latin1')) {
        return new TextDecoder('iso-8859-1').decode(bytes);
      }
      return new TextDecoder('utf-8').decode(bytes);
    } catch (error) {
      this.logger.warn(
        `Charset decode fallback for ${url}: ${
          error instanceof Error ? error.message : 'unknown'
        }`,
      );
      return new TextDecoder('utf-8').decode(bytes);
    }
  }
}
