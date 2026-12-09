import {
  BackofficeNewsItem,
  BackofficeOverview,
  BackofficeAccessDetail,
  BackofficeCancellationRequest,
  BackofficeCancellationProcessResult,
  BillingOpsCase,
  BackofficeWaitlistLead,
  BackofficeUser,
  BackofficeUsersResponse,
  CatalogStats,
  CheckoutResult,
  CheckoutStatus,
  CommercePromoRule,
  CommerceSettings,
  MessageTemplate,
  MessageTemplatePreview,
  ProNotifyPreview,
  Course,
  CourseAccessRule,
  CourseAccessRuleType,
  CourseAsset,
  CourseAssetKind,
  CourseContentBlock,
  CourseContentBlockType,
  CourseLesson,
  CourseModule,
  CourseResource,
  FileAsset,
  NewsItem,
  Promotion,
  PromotionDetail,
  PromotionUnit,
  SavedPromotion,
  StripeAccountStatus,
  UserAccessSummary,
  UserProfile,
} from '@/types';
import {
  DeliveryFailure,
  SmsOpsSnapshot,
  SmsSyncResult,
  JobRun,
} from '@/types';
import {
  getBrowserApiBaseUrl,
  serverRenderHeaders,
  serverRenderHeadersWithClientIp,
} from '@/lib/backend-url';

type CourseMutationPayload = Partial<
  Pick<
    Course,
    | 'title'
    | 'slug'
    | 'shortDescription'
    | 'longDescription'
    | 'coverImage'
    | 'pricingType'
    | 'price'
    | 'currency'
    | 'stripePaymentLink'
    | 'status'
    | 'accessType'
    | 'format'
    | 'order'
    | 'seoTitle'
    | 'seoDescription'
    | 'seoMetadata'
    | 'publishedAt'
  >
>;

type FileAssetQuery = {
  q?: string;
  entityType?: string;
  entityId?: string;
  mimeType?: string;
  status?: string;
  isPublic?: string;
};

function queryString(params: Record<string, string | number | undefined>) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== '') {
      query.set(key, String(value));
    }
  });
  const rendered = query.toString();
  return rendered ? `?${rendered}` : '';
}

function nullableText(value: unknown) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  return value;
}

function normalizeCoursePayload(payload: CourseMutationPayload) {
  const rest = { ...payload } as CourseMutationPayload & { salePrice?: unknown };
  delete rest.salePrice;
  return {
    ...rest,
    shortDescription: nullableText(rest.shortDescription),
    longDescription: nullableText(rest.longDescription),
    coverImage: nullableText(rest.coverImage),
    pricingType: rest.pricingType,
    price: nullableText(rest.price),
    currency: nullableText(rest.currency),
    stripePaymentLink: nullableText(rest.stripePaymentLink),
    seoTitle: nullableText(rest.seoTitle),
    seoDescription: nullableText(rest.seoDescription),
  };
}

async function parseErrorResponse(res: Response, fallback: string) {
  try {
    const payload = (await res.json()) as { error?: { message?: string } };
    return payload.error?.message || fallback;
  } catch {
    return fallback;
  }
}

let refreshInFlight: Promise<boolean> | null = null;

type RequestOptions = {
  /** Si false, un 401 no dispara /auth/refresh (probe de sesión anónima). */
  allowRefresh?: boolean;
};

async function refreshAuthSession(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const res = await fetch('/api/auth/refresh', {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
        });
        return res.ok;
      } catch {
        return false;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

async function request<T>(
  path: string,
  init?: RequestInit,
  retried = false,
  options: RequestOptions = {},
): Promise<T> {
  const allowRefresh = options.allowRefresh !== false;
  const res = await fetch(`${getBrowserApiBaseUrl()}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...serverRenderHeaders(),
      ...(init?.headers || {}),
    },
    cache: 'no-store',
  });

  if (res.status === 401 && !retried && allowRefresh && typeof window !== 'undefined') {
    const refreshed = await refreshAuthSession();
    if (refreshed) {
      return request<T>(path, init, true, options);
    }
  }

  if (!res.ok) {
    throw new Error(await parseErrorResponse(res, `Request failed with status ${res.status}`));
  }

  return res.json() as Promise<T>;
}

async function serverCookieHeader(): Promise<string> {
  if (typeof window !== 'undefined') return '';
  try {
    const { cookies } = await import('next/headers');
    return (await cookies()).toString();
  } catch {
    return '';
  }
}

/**
 * Lecturas públicas. En SSR reenvía cookies para que el backend aplique el nivel
 * de acceso (visitante vs cuenta verificada). Con sesión: sin caché.
 */
async function requestPublic<T>(path: string, revalidateSeconds = 45): Promise<T> {
  const cookieHeader = await serverCookieHeader();
  const authed = Boolean(cookieHeader);
  const proxyHeaders = authed ? await serverRenderHeadersWithClientIp() : serverRenderHeaders();
  const res = await fetch(`${getBrowserApiBaseUrl()}${path}`, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...proxyHeaders,
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    },
    ...(authed || revalidateSeconds <= 0
      ? { cache: 'no-store' as const }
      : { next: { revalidate: revalidateSeconds } }),
  });

  if (!res.ok) {
    throw new Error(await parseErrorResponse(res, `Request failed with status ${res.status}`));
  }

  return res.json() as Promise<T>;
}

async function authRequest<T>(
  path:
    | '/login'
    | '/register'
    | '/logout'
    | '/forgot-password'
    | '/reset-password'
    | '/refresh'
    | '/verify-email'
    | '/resend-verification'
    | '/update-unverified-email',
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`/api/auth${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(await parseErrorResponse(res, `Request failed with status ${res.status}`));
  }

  return res.json() as Promise<T>;
}

async function requestForm<T>(path: string, body: FormData): Promise<T> {
  const res = await fetch(`${getBrowserApiBaseUrl()}${path}`, {
    method: 'POST',
    body,
    credentials: 'include',
    cache: 'no-store',
  });

  if (!res.ok) {
    const fallback =
      res.status === 413
        ? 'El archivo supera el límite permitido. Prueba con un vídeo más corto o comprimido (máx. 500 MB).'
        : `Request failed with status ${res.status}`;
    throw new Error(await parseErrorResponse(res, fallback));
  }

  return res.json() as Promise<T>;
}

export const api = {
  getPromotions: (query = '') => requestPublic<Promotion[]>(`/promotions${query}`, 0),
  getCatalogStats: () => requestPublic<CatalogStats>('/promotions/stats', 120),
  getPromotionById: (id: string) => requestPublic<PromotionDetail>(`/promotions/${id}`, 0),
  getAlerts: () => requestPublic<Promotion[]>('/alerts/upcoming', 0),
  getNews: () => requestPublic<NewsItem[]>('/news'),
  getNewsById: (id: string) => requestPublic<NewsItem & { rawText?: string }>(`/news/${id}`, 60),
  getMe: (options?: { allowRefresh?: boolean }) =>
    request<UserProfile>('/users/me', undefined, false, options),
  getMyCourses: () => request<import('@/types').UserCourseProgress[]>('/users/me/courses'),
  getMyAccess: () => request<UserAccessSummary>('/users/access'),
  getFavorites: () => request<SavedPromotion[]>('/promotions/user/favorites'),
  toggleFavorite: (promotionId: string) =>
    request<{ favorite: boolean }>(`/promotions/${promotionId}/favorite`, { method: 'POST' }),
  updateFavorite: (
    promotionId: string,
    payload: Partial<Pick<SavedPromotion, 'stage' | 'notes' | 'checklistDone'>>,
  ) =>
    request<Pick<SavedPromotion, 'id' | 'stage' | 'notes' | 'checklistDone' | 'updatedAt'>>(
      `/promotions/${promotionId}/favorite`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    ),
  getCheckoutStatus: () => request<CheckoutStatus>('/billing/checkout-status'),
  joinWaitlist: (payload: {
    email: string;
    product: 'pro' | 'guide' | 'both';
    municipality?: string;
    waitlistConsent: boolean;
    marketingConsent?: boolean;
    sourcePath?: string;
  }) =>
    request<{
      ok: true;
      message: string;
      lead: { id: string; email: string; product: string; municipality: string | null };
    }>('/waitlist', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createCheckout: (payload: {
    product: 'pro' | 'pro_pack_3m' | 'course';
    courseSlug?: string;
    acceptedTerms: boolean;
    acceptedImmediateAccess?: boolean;
  }) =>
    request<{ url: string }>('/billing/checkout', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getCheckoutResult: (sessionId: string) =>
    request<CheckoutResult>(
      `/billing/checkout-result${queryString({ session_id: sessionId })}`,
    ),
  recordContentSupplyStart: (payload: { courseSlug: string; path?: string }) =>
    request<{
      ok: true;
      firstOpen: boolean;
      openedAt: string;
      criterion: string;
    }>('/billing/content-supply-start', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getBackofficeOverview: () => request<BackofficeOverview>('/backoffice/overview'),
  getBackofficeJobs: () => request<JobRun[]>('/backoffice/jobs'),
  getBackofficeFailures: () => request<DeliveryFailure[]>('/backoffice/failures'),
  getBackofficeSmsOps: (params?: {
    q?: string;
    channel?: 'all' | 'sms' | 'email';
    status?: 'all' | 'sent' | 'failed';
    limit?: number;
    offset?: number;
  }) => {
    const search = new URLSearchParams();
    if (params?.q?.trim()) search.set('q', params.q.trim());
    if (params?.channel && params.channel !== 'all') search.set('channel', params.channel);
    if (params?.status && params.status !== 'all') search.set('status', params.status);
    if (params?.limit) search.set('limit', String(params.limit));
    if (typeof params?.offset === 'number') search.set('offset', String(params.offset));
    const qs = search.toString();
    return request<SmsOpsSnapshot>(`/backoffice/sms-ops${qs ? `?${qs}` : ''}`);
  },
  previewProNotification: (promotionId: string, kind: ProNotifyPreview['kind']) =>
    request<ProNotifyPreview>(
      `/backoffice/notifications/pro-alerts/preview?promotionId=${encodeURIComponent(
        promotionId,
      )}&kind=${encodeURIComponent(kind)}`,
    ),
  sendProNotification: (promotionId: string, kind: ProNotifyPreview['kind']) =>
    request<{
      skipped: boolean;
      reason?: string;
      sent: number;
      emailsSent?: number;
      smsSent?: number;
      proUsers?: number;
    }>('/backoffice/notifications/pro-alerts/send', {
      method: 'POST',
      body: JSON.stringify({ promotionId, kind }),
    }),
  getBackofficeMessageTemplatePreviews: () =>
    request<MessageTemplatePreview[]>('/backoffice/message-templates/preview'),
  syncBackofficeProSms: () =>
    request<SmsSyncResult>('/backoffice/sms-ops/sync', { method: 'POST' }),
  confirmMyBackofficeProSms: () =>
    request<SmsSyncResult>('/backoffice/sms-ops/confirm-me', { method: 'POST' }),
  testBackofficeSmsSender: () =>
    request<{
      smsSent: boolean;
      sender: string;
      recipientMasked: string | null;
      reason?: string;
    }>('/backoffice/sms-ops/test-sender', { method: 'POST' }),
  dispatchProAlertNotifications: (force = false) =>
    request<{
      skipped: boolean;
      reason?: string;
      sent: number;
      configured: boolean;
      hasApiKey: boolean;
      proAlertsEnabled: boolean;
      pendingAlerts: number;
      proUsers: number;
      proUsersWithPhone: number;
      promotions: Array<{
        promotionId?: string;
        title?: string;
        kind?: 'new_alert' | 'new_publication' | 'reminder_7d' | 'reminder_1d';
        skipped: boolean;
        reason?: string;
        sent: number;
        proUsers?: number;
        emailsSent?: number;
        smsSent?: number;
      }>;
      recentFailures: Array<{
        channel: string;
        target: string;
        errorCode: string;
        createdAt: string;
      }>;
    }>(`/backoffice/notifications/pro-alerts/dispatch${force ? '?force=true' : ''}`, {
      method: 'POST',
    }),
  simulateProAlertNotifications: (payload: {
    promotionId: string;
    kinds?: Array<'new_alert' | 'new_publication' | 'reminder_7d' | 'reminder_1d'>;
    onlyMe?: boolean;
  }) =>
    request<{
      skipped: boolean;
      reason?: string;
      sent: number;
      configured: boolean;
      hasApiKey: boolean;
      proAlertsEnabled: boolean;
      pendingAlerts: number;
      proUsers: number;
      proUsersWithPhone: number;
      promotions: Array<{
        promotionId?: string;
        title?: string;
        kind?: 'new_alert' | 'new_publication' | 'reminder_7d' | 'reminder_1d';
        skipped: boolean;
        reason?: string;
        sent: number;
        proUsers?: number;
        emailsSent?: number;
        smsSent?: number;
      }>;
      recentFailures: Array<{
        channel: string;
        target: string;
        errorCode: string;
        createdAt: string;
      }>;
    }>('/backoffice/notifications/pro-alerts/simulate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getBackofficeFiles: (query?: string | FileAssetQuery) => {
    const params =
      typeof query === 'string'
        ? { q: query }
        : {
            q: query?.q,
            entityType: query?.entityType,
            entityId: query?.entityId,
            mimeType: query?.mimeType,
            status: query?.status,
            isPublic: query?.isPublic,
          };
    return request<FileAsset[]>(`/backoffice/files${queryString(params)}`);
  },
  getBackofficeFilesForEntity: (entityType: FileAsset['entityType'], entityId: string) =>
    request<FileAsset[]>(`/backoffice/files/entity/${entityType}/${entityId}`),
  retryBackofficeFileDeletion: (id: string) =>
    request<FileAsset>(`/backoffice/files/${id}/retry-delete`, {
      method: 'POST',
    }),
  getBackofficeUsers: (params?: {
    q?: string;
    emailVerified?: 'verified' | 'pending';
    marketing?: 'opted_in' | 'opted_out' | 'never';
  }) =>
    request<BackofficeUsersResponse>(
      `/backoffice/users${queryString({
        q: params?.q,
        emailVerified: params?.emailVerified,
        marketing: params?.marketing,
      })}`,
    ),
  getBackofficeWaitlist: (q?: string) =>
    request<BackofficeWaitlistLead[]>(`/backoffice/waitlist${queryString({ q })}`),
  updateBackofficeUser: (
    id: string,
    payload: Partial<Pick<BackofficeUser, 'fullName' | 'role' | 'plan' | 'stripeCustomerId'>>,
  ) =>
    request<BackofficeUser>(`/backoffice/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteBackofficeUser: (id: string) =>
    request<{ success: true; mode?: 'deleted' | 'anonymized' }>(`/backoffice/users/${id}`, {
      method: 'DELETE',
    }),
  getBackofficeCancellations: () =>
    request<BackofficeCancellationRequest[]>('/backoffice/cancellations'),
  processBackofficeCancellation: (id: string) =>
    request<BackofficeCancellationProcessResult>(`/backoffice/cancellations/${id}/process`, {
      method: 'POST',
    }),
  getBackofficeBillingOps: (status?: string) =>
    request<BillingOpsCase[]>(
      `/backoffice/billing-ops${status ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),
  approveBackofficeBillingOps: (id: string) =>
    request<BillingOpsCase>(`/backoffice/billing-ops/${id}/approve`, {
      method: 'POST',
    }),
  rejectBackofficeBillingOps: (id: string) =>
    request<BillingOpsCase>(`/backoffice/billing-ops/${id}/reject`, {
      method: 'POST',
    }),
  getBackofficeCommerce: () => request<CommerceSettings>('/backoffice/commerce'),
  getBackofficeStripeStatus: () => request<StripeAccountStatus>('/backoffice/stripe-status'),
  updateBackofficeCommerce: (payload: Partial<CommerceSettings>) =>
    request<CommerceSettings>('/backoffice/commerce', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getBackofficeMessageTemplates: () =>
    request<MessageTemplate[]>('/backoffice/message-templates'),
  updateBackofficeMessageTemplate: (key: string, payload: Partial<MessageTemplate>) =>
    request<MessageTemplate>(`/backoffice/message-templates/${encodeURIComponent(key)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  resetBackofficeMessageTemplate: (key: string) =>
    request<MessageTemplate>(
      `/backoffice/message-templates/${encodeURIComponent(key)}/reset`,
      { method: 'POST' },
    ),
  getBackofficePromoRules: () => request<CommercePromoRule[]>('/backoffice/promo-rules'),
  updateBackofficePromoRule: (
    key: string,
    payload: Partial<Pick<CommercePromoRule, 'name' | 'enabled' | 'config'>>,
  ) =>
    request<CommercePromoRule>(`/backoffice/promo-rules/${encodeURIComponent(key)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getBackofficeNews: () => request<BackofficeNewsItem[]>('/backoffice/news'),
  createBackofficeNews: (
    payload: {
      title: string;
      sourceName: string;
      sourceUrl: string;
      relevance: string;
      publishedAt: string;
      summary?: string;
      body?: string;
      practicalImpact?: string;
      topic?: string;
      rawText?: string;
      itemUrl?: string;
    },
  ) =>
    request<BackofficeNewsItem>('/backoffice/news', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateBackofficeNews: (id: string, payload: Record<string, unknown>) =>
    request<BackofficeNewsItem>(`/backoffice/news/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteBackofficeNews: (id: string) =>
    request<{ deleted: boolean }>(`/backoffice/news/${id}`, {
      method: 'DELETE',
    }),
  getBackofficePromotions: (status?: string, q?: string, limit?: number, offset?: number) =>
    request<PromotionDetail[]>(
      `/backoffice/promotions${queryString({ status, q, limit, offset })}`,
    ),
  getBackofficePromotionById: (id: string) =>
    request<PromotionDetail>(`/backoffice/promotions/${id}`),
  getBackofficePromotionPreview: (id: string) =>
    request<Record<string, unknown>>(`/backoffice/promotions/${id}/preview`),
  createBackofficePromotion: (payload: Record<string, unknown>) =>
    request<PromotionDetail>('/backoffice/promotions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateBackofficePromotion: (id: string, payload: Record<string, unknown>) =>
    request<PromotionDetail>(`/backoffice/promotions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  updateBackofficePromotionStatus: (id: string, status: Promotion['status']) =>
    request<Promotion>(`/backoffice/promotions/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  deleteBackofficePromotion: (id: string) =>
    request<{ deleted: boolean }>(`/backoffice/promotions/${id}`, {
      method: 'DELETE',
    }),
  createBackofficeUnit: (id: string, payload: Partial<PromotionUnit>) =>
    request<PromotionUnit>(`/backoffice/promotions/${id}/units`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateBackofficeUnit: (
    id: string,
    unitId: string,
    payload: Partial<PromotionUnit>,
  ) =>
    request<PromotionUnit>(`/backoffice/promotions/${id}/units/${unitId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteBackofficeUnit: (id: string, unitId: string) =>
    request<{ deleted: boolean }>(`/backoffice/promotions/${id}/units/${unitId}`, {
      method: 'DELETE',
    }),
  deleteAllBackofficeUnits: (id: string) =>
    request<{ deleted: boolean; count: number }>(`/backoffice/promotions/${id}/units`, {
      method: 'DELETE',
    }),
  duplicateBackofficeUnit: (id: string, unitId: string) =>
    request<PromotionUnit>(`/backoffice/promotions/${id}/units/${unitId}/duplicate`, {
      method: 'POST',
    }),
  reorderBackofficeUnits: (id: string, unitIds: string[]) =>
    request<PromotionUnit[]>(`/backoffice/promotions/${id}/units/reorder`, {
      method: 'POST',
      body: JSON.stringify({ unitIds }),
    }),
  importBackofficeUnits: (id: string, text: string) =>
    request<{ imported: number }>(`/backoffice/promotions/${id}/units/import-paste`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),
  uploadBackofficeDocument: (
    id: string,
    documentKind: 'pdf_original' | 'screenshot' | 'image' | 'support_document',
    file: File,
  ) => {
    const form = new FormData();
    form.append('documentKind', documentKind);
    form.append('file', file);
    return requestForm(`/backoffice/promotions/${id}/documents/upload`, form);
  },
  deleteBackofficeDocument: (id: string, documentId: string) =>
    request<{ deleted: boolean }>(`/backoffice/promotions/${id}/documents/${documentId}`, {
      method: 'DELETE',
    }),
  updateBackofficeDocument: (
    id: string,
    documentId: string,
    payload: Partial<Pick<
      PromotionDetail['documents'][number],
      'title' | 'description' | 'altText' | 'sortOrder' | 'isFeatured' | 'isPublic' | 'section' | 'reviewStatus'
    >>,
  ) =>
    request<PromotionDetail['documents'][number]>(`/backoffice/promotions/${id}/documents/${documentId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  listCourses: () => requestPublic<Course[]>('/courses', 0),
  listCoursesForUser: () => request<Array<Course & { access: { canAccess: boolean; reason: string } }>>('/courses/access'),
  getCourse: (slug: string) => requestPublic<Course>(`/courses/${slug}`, 0),
  getCourseForUser: (slug: string) => request<Course & { access: { canAccess: boolean; reason: string } }>(`/courses/${slug}/access`),
  getCourseLesson: (slug: string, lessonSlug: string) =>
    request<{ course: Course; lesson: CourseLesson; access: { canAccess: boolean; reason: string } }>(
      `/courses/${slug}/lessons/${lessonSlug}`,
    ),
  getCourseAssetUrl: (assetId: string) =>
    request<{ url: string | null; expiresAt: string | null }>(`/courses/assets/${assetId}/url`),
  getCourseFileAssetUrl: (fileAssetId: string) =>
    request<{ url: string | null; expiresAt: string | null }>(
      `/courses/file-assets/${fileAssetId}/url`,
    ),
  getCourseProgress: (slug: string) =>
    request<{
      courseId: string;
      progressPercent: number;
      completedLessons: number;
      totalLessons: number;
      lastLessonId?: string | null;
      lessons: Array<{ lessonId: string; status: 'not_started' | 'in_progress' | 'completed' }>;
    }>(`/courses/${slug}/progress`),
  markLessonCompleted: (slug: string, lessonSlug: string) =>
    request<{ progressPercent: number }>(`/courses/${slug}/lessons/${lessonSlug}/progress`, {
      method: 'POST',
    }),
  getBackofficeCourses: () => request<Course[]>('/backoffice/courses'),
  createBackofficeCourse: (
    payload: CourseMutationPayload,
  ) =>
    request<Course>('/backoffice/courses', {
      method: 'POST',
      body: JSON.stringify(normalizeCoursePayload(payload)),
    }),
  updateBackofficeCourse: (
    id: string,
    payload: CourseMutationPayload,
  ) =>
    request<Course>(`/backoffice/courses/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(normalizeCoursePayload(payload)),
    }),
  deleteBackofficeCourse: (id: string) =>
    request<{ deleted: boolean }>(`/backoffice/courses/${id}`, {
      method: 'DELETE',
    }),
  uploadBackofficeCourseCover: (courseId: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return requestForm<Course>(`/backoffice/courses/${courseId}/cover/upload`, form);
  },
  uploadBackofficeCourseGuidePdf: (courseId: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return requestForm<Course>(`/backoffice/courses/${courseId}/guide-pdf/upload`, form);
  },
  getBackofficeAccessUsers: (q?: string) =>
    request<BackofficeUser[]>(`/backoffice/access/users${queryString({ q })}`),
  getBackofficeAccessUser: (id: string) =>
    request<BackofficeAccessDetail>(`/backoffice/access/users/${id}`),
  updateBackofficeCourseAccess: (userId: string, courseId: string, payload: { isActive?: boolean; notes?: string }) =>
    request<{ id: string; isActive: boolean }>(`/backoffice/access/users/${userId}/courses/${courseId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  updateBackofficeServiceAccess: (userId: string, serviceId: string, payload: { isActive?: boolean; notes?: string }) =>
    request<{ id: string; isActive: boolean }>(`/backoffice/access/users/${userId}/services/${serviceId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  createBackofficeCourseModule: (
    courseId: string,
    payload: Pick<CourseModule, 'title' | 'description' | 'order' | 'visibility'>,
  ) =>
    request<CourseModule>(`/backoffice/courses/${courseId}/modules`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  reorderBackofficeCourseModules: (courseId: string, ids: string[]) =>
    request<CourseModule[]>(`/backoffice/courses/${courseId}/modules/reorder`, {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
  updateBackofficeCourseModule: (
    moduleId: string,
    payload: Partial<Pick<CourseModule, 'title' | 'description' | 'order' | 'visibility'>>,
  ) =>
    request<CourseModule>(`/backoffice/courses/modules/${moduleId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteBackofficeCourseModule: (moduleId: string) =>
    request<{ deleted: boolean }>(`/backoffice/courses/modules/${moduleId}`, {
      method: 'DELETE',
    }),
  createBackofficeCourseLesson: (
    moduleId: string,
    payload: Pick<CourseLesson, 'title' | 'slug' | 'summary' | 'contentJson' | 'order' | 'durationMinutes' | 'status' | 'type'>,
  ) =>
    request<CourseLesson>(`/backoffice/courses/modules/${moduleId}/lessons`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  reorderBackofficeCourseLessons: (moduleId: string, ids: string[]) =>
    request<CourseLesson[]>(`/backoffice/courses/modules/${moduleId}/lessons/reorder`, {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
  updateBackofficeCourseLesson: (
    lessonId: string,
    payload: Partial<Pick<CourseLesson, 'title' | 'slug' | 'summary' | 'contentJson' | 'order' | 'durationMinutes' | 'status' | 'type'>>,
  ) =>
    request<CourseLesson>(`/backoffice/courses/lessons/${lessonId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteBackofficeCourseLesson: (lessonId: string) =>
    request<{ deleted: boolean }>(`/backoffice/courses/lessons/${lessonId}`, {
      method: 'DELETE',
    }),
  createBackofficeCourseContentBlock: (
    lessonId: string,
    payload: { type: CourseContentBlockType; content: Record<string, unknown>; order?: number },
  ) =>
    request<CourseContentBlock>(`/backoffice/courses/lessons/${lessonId}/blocks`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  reorderBackofficeCourseContentBlocks: (lessonId: string, ids: string[]) =>
    request<CourseContentBlock[]>(`/backoffice/courses/lessons/${lessonId}/blocks/reorder`, {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
  updateBackofficeCourseContentBlock: (
    blockId: string,
    payload: Partial<{ type: CourseContentBlockType; content: Record<string, unknown>; order: number }>,
  ) =>
    request<CourseContentBlock>(`/backoffice/courses/blocks/${blockId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteBackofficeCourseContentBlock: (blockId: string) =>
    request<{ deleted: boolean }>(`/backoffice/courses/blocks/${blockId}`, {
      method: 'DELETE',
    }),
  uploadBackofficeCourseBlockAsset: (
    blockId: string,
    kind: CourseAssetKind,
    file: File,
    options: { isPublic?: boolean; altText?: string; caption?: string } = {},
  ) => {
    const form = new FormData();
    form.append('kind', kind);
    if (options.isPublic !== undefined) form.append('isPublic', String(options.isPublic));
    if (options.altText) form.append('altText', options.altText);
    if (options.caption) form.append('caption', options.caption);
    form.append('file', file);
    return requestForm<CourseAsset>(`/backoffice/courses/blocks/${blockId}/assets/upload`, form);
  },
  deleteBackofficeCourseAsset: (assetId: string) =>
    request<{ deleted: boolean }>(`/backoffice/courses/assets/${assetId}`, {
      method: 'DELETE',
    }),
  uploadBackofficeCourseResource: (
    lessonId: string,
    kind: CourseResource['kind'],
    file: File,
  ) => {
    const form = new FormData();
    form.append('kind', kind);
    form.append('file', file);
    return requestForm<CourseResource>(`/backoffice/courses/lessons/${lessonId}/resources/upload`, form);
  },
  deleteBackofficeCourseResource: (resourceId: string) =>
    request<{ deleted: boolean }>(`/backoffice/courses/resources/${resourceId}`, {
      method: 'DELETE',
    }),
  createBackofficeCourseAccessRule: (
    courseId: string,
    payload: { ruleType: CourseAccessRuleType; configJson: Record<string, unknown> },
  ) =>
    request<CourseAccessRule>(`/backoffice/courses/${courseId}/access-rules`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateBackofficeCourseAccessRule: (
    ruleId: string,
    payload: Partial<{ ruleType: CourseAccessRuleType; configJson: Record<string, unknown> }>,
  ) =>
    request<CourseAccessRule>(`/backoffice/courses/access-rules/${ruleId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteBackofficeCourseAccessRule: (ruleId: string) =>
    request<{ deleted: boolean }>(`/backoffice/courses/access-rules/${ruleId}`, {
      method: 'DELETE',
    }),
  login: async (email: string, password: string) => {
    return authRequest<{ user: { id: string; email: string } }>('/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },
  logout: async () => {
    return authRequest<{ success: boolean }>('/logout', {
      method: 'POST',
    });
  },
  register: async (
    email: string,
    password: string,
    fullName: string,
    phone?: string,
    acceptedPrivacy = false,
    acceptedMarketing = false,
  ) => {
    return authRequest<{ user: { id: string; email: string } }>('/register', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password,
        fullName,
        phone: phone?.trim() || undefined,
        acceptedPrivacy,
        acceptedMarketing: acceptedMarketing || undefined,
      }),
    });
  },
  requestPasswordReset: (email: string) =>
    authRequest<{ success: true; message: string }>('/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  resetPassword: (token: string, password: string) =>
    authRequest<{ success: true; message: string }>('/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, password }),
    }),
  verifyEmail: (token: string) =>
    authRequest<{ success: true; message: string }>('/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }),
  resendVerificationEmail: () =>
    authRequest<{ success: true; message: string }>('/resend-verification', {
      method: 'POST',
    }),
  updateUnverifiedEmail: (email: string) =>
    authRequest<{ success: true; message: string; email: string }>(
      '/update-unverified-email',
      {
        method: 'POST',
        body: JSON.stringify({ email }),
      },
    ),
  updateMe: (payload: {
    fullName?: string;
    phone?: string;
    smsAlertsEnabled?: boolean;
    marketingOptIn?: boolean;
    alertMunicipalityIds?: string[];
    alertPromotionTypes?: Array<'venta' | 'alquiler' | 'mixto'>;
  }) =>
    request<UserProfile>('/users/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  exportMyData: () => request<Record<string, unknown>>('/users/me/export'),
  deleteMyAccount: () =>
    request<{ success: true; message: string }>('/users/me', {
      method: 'DELETE',
    }),
  createBillingPortalSession: () =>
    request<{ url: string }>('/billing/create-portal-session', {
      method: 'POST',
    }),
  requestProCancellation: () =>
    request<{ success: true; mode: 'stripe' | 'manual'; accessUntil: string | null }>('/billing/request-cancellation', {
      method: 'POST',
    }),
  withdrawProCancellation: () =>
    request<{ success: true }>('/billing/withdraw-cancellation', {
      method: 'POST',
    }),
};
