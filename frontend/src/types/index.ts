export type Promotion = {
  id: string;
  type?: 'alert' | 'published';
  alertDate?: string;
  title: string;
  location?: string | null;
  municipality?: string | null;
  municipalityRaw?: string | null;
  municipalityId?: string | null;
  municipalityNeedsReview?: boolean;
  province?: string | null;
  promotionType: 'venta' | 'alquiler' | 'mixto' | 'desconocido';
  status: 'pending_review' | 'published_unreviewed' | 'published_reviewed' | 'archived';
  statusMessage?: string;
  promoter?: string | null;
  totalHomes?: number | null;
  deadlineDate?: string | null;
  publishedAt?: string | null;
  alertDetectedAt?: string;
  createdAt?: string;
  estimatedPublicationDate?: string | null;
  publicDescription?: string | null;
  availableUnitsText?: string | null;
  sourceUrl: string;
  /** Número de PDF oficiales públicos asociados (solo en listados). */
  pdfCount?: number;
  /** Visitante: fechas estimadas ocultas por el servidor. */
  datesLocked?: boolean;
  detailLocked?: boolean;
  lockReason?: 'register_verify' | null;
  accessTier?: 'visitor' | 'registered' | 'pro';
};

/** Recuentos públicos del catálogo. Cifras exactas de la base; el front las redondea a umbrales. */
export type CatalogStats = {
  publishedPromotions: number;
  municipalities: number;
  accounts: number;
  proSubscriptions: number;
  /** Visitantes únicos aproximados (1 por navegador/día). */
  visitors?: number;
};

export type FavoriteStage = 'interested' | 'preparing' | 'applied' | 'discarded';

/** Promoción guardada en "Mi espacio" con el seguimiento personal del usuario. */
export type SavedPromotion = {
  id: string;
  stage: FavoriteStage;
  notes: string | null;
  checklistDone: string[];
  createdAt: string;
  updatedAt: string;
  promotion: Promotion;
};

export type UserProfile = {
  id: string;
  email: string;
  fullName?: string | null;
  phone?: string | null;
  role: string;
  plan: string;
  emailVerifiedAt?: string | null;
  marketingOptInAt?: string | null;
  marketingOptInVersion?: string | null;
  marketingOptOutAt?: string | null;
  smsAlertsEnabled?: boolean;
  alertMunicipalityIds?: string[];
  alertPromotionTypes?: Array<'venta' | 'alquiler' | 'mixto'>;
  createdAt?: string;
  lastLoginAt?: string | null;
  proAccess?: {
    hasAccess: boolean;
    status: 'active' | 'inactive' | 'cancel_pending' | 'canceled' | 'expired';
    activatedAt: string | null;
    nextRenewalAt: string | null;
    cancellationRequestedAt: string | null;
    canManageViaStripe: boolean;
    managementMethod: 'stripe_portal' | 'manual_request' | null;
  };
};

export type UserCourseProgress = {
  id: string;
  slug: string;
  title: string;
  format?: 'standard' | 'guide_pdf' | null;
  shortDescription?: string | null;
  coverImage?: string | null;
  progressPercent: number;
  completedLessons: number;
  totalLessons: number;
  isCompleted: boolean;
  lastLesson: {
    id: string;
    title: string;
    slug: string;
  } | null;
};

export type PromotionDocument = {
  id: string;
  documentKind: 'pdf_original' | 'screenshot' | 'image' | 'support_document';
  title?: string | null;
  description?: string | null;
  altText?: string | null;
  sortOrder?: number;
  isFeatured?: boolean;
  isPublic?: boolean;
  section?: string | null;
  reviewStatus?: string;
  fileType: string;
  originalName?: string | null;
  storagePath?: string;
  publicUrl: string;
  uploadedBy?: string | null;
};

export type PromotionUnit = {
  id: string;
  rowOrder: number;
  unitLabel?: string | null;
  building?: string | null;
  stair?: string | null;
  floor?: string | null;
  door?: string | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  usefulAreaM2?: string | number | null;
  builtAreaM2?: string | number | null;
  priceSale?: string | number | null;
  monthlyRent?: string | number | null;
  reservation?: string | number | null;
  notes?: string | null;
  extraData?: Record<string, unknown> | null;
};

export type PromotionDetail = Promotion & {
  rawText?: string | null;
  importantDates?: Record<string, unknown> | null;
  requirements?: Record<string, unknown> | null;
  economicInfo?: Record<string, unknown> | null;
  feesAndReservations?: Record<string, unknown> | null;
  contactInfo?: Record<string, unknown> | null;
  documents: PromotionDocument[];
  units: PromotionUnit[];
  detailLocked?: boolean;
  lockReason?: 'register_verify' | null;
  accessTier?: 'visitor' | 'registered' | 'pro';
  datesLocked?: boolean;
};

export type NewsItem = {
  id: string;
  slug?: string | null;
  title: string;
  sourceName: string;
  sourceUrl: string;
  /** URL del artículo concreto; preferir frente a sourceUrl (a menudo portada). */
  itemUrl?: string | null;
  summary?: string | null;
  body?: string | null;
  practicalImpact?: string | null;
  topic?: string | null;
  category?: 'vpo' | 'alquiler' | 'ayudas' | 'normativa' | 'general';
  municipality?: string | null;
  relevance: string;
  correctionNote?: string | null;
  publishedAt: string;
  coverImageUrl?: string | null;
};

export type BackofficeOverviewProPerson = {
  id: string;
  email: string;
  fullName?: string | null;
  phone?: string | null;
  plan: 'free' | 'pro';
  createdAt: string;
  stripeCustomerId?: string | null;
  proCancellationRequestedAt?: string | null;
  subscriptionStatus?: string | null;
  currentPeriodEnd?: string | null;
  cancelAt?: string | null;
};

export type BackofficeOverviewCourseSale = {
  id: string;
  productKey: string;
  amount: number | null;
  currency: string | null;
  purchasedAt: string;
  user: {
    id: string;
    email: string;
    fullName?: string | null;
    phone?: string | null;
  };
  course: {
    id: string;
    title: string;
    slug: string;
  } | null;
};

export type BackofficeOverview = {
  users: number;
  promotions: number;
  pendingReview: number;
  publishedUnreviewed: number;
  publishedReviewed: number;
  archived: number;
  news: number;
  jobsFailed: number;
  pendingCancellations: number;
  activeProUsers: number;
  courseSalesPaid: number;
  courseBuyersUnique: number;
  activeProPeople: BackofficeOverviewProPerson[];
  recentCourseSales: BackofficeOverviewCourseSale[];
};

export type BackofficeUser = {
  id: string;
  email: string;
  fullName?: string | null;
  phone?: string | null;
  role: 'user' | 'admin';
  plan: 'free' | 'pro';
  emailVerifiedAt?: string | null;
  marketingOptInAt?: string | null;
  marketingOptInVersion?: string | null;
  marketingOptOutAt?: string | null;
  createdAt: string;
  stripeCustomerId?: string | null;
  proCancellationRequestedAt?: string | null;
};

export type BackofficeUsersResponse = {
  items: BackofficeUser[];
  counts: {
    emailVerified: number;
    emailPending: number;
    marketingOptIn: number;
    marketingOptOut: number;
  };
};

export type BackofficeCancellationRequest = BackofficeUser & {
  proCancellationRequestedAt: string;
};

export type StripeCancellationResult = {
  attempted: boolean;
  canceled: number;
  customerId: string | null;
  periodEnd: string | null;
  skippedReason?: string;
};

export type CommerceSettings = {
  proEnabled: boolean;
  coursesEnabled: boolean;
  maintenanceMessage: string;
  proPackGuideSlug: string;
  allowPromotionCodes: boolean;
  stripeAutomaticTax: boolean;
  /** Céntimos mensuales PRO. null = env/default del backend. */
  proPriceCents: number | null;
};

export type CheckoutStatus = {
  enabled: boolean;
  proEnabled: boolean;
  coursesEnabled: boolean;
  proPackEnabled?: boolean;
  maintenanceMessage: string;
  proPackGuideSlug: string;
  allowPromotionCodes?: boolean;
  proPriceCents: number;
  proPackPriceCents?: number;
  currency: string;
};

export type StripeAccountStatus = {
  configured: boolean;
  webhookConfigured: boolean;
  keyMode: 'live' | 'test' | 'restricted' | 'unknown' | 'missing';
  reachable: boolean;
  error: string | null;
  chargesEnabled: boolean | null;
  payoutsEnabled: boolean | null;
  detailsSubmitted: boolean | null;
  currentlyDue: string[];
  pastDue: string[];
  disabledReason: string | null;
};

export type MessageTemplate = {
  id: string;
  key: string;
  label: string;
  description: string | null;
  channel: string;
  emailSubject: string | null;
  emailBody: string | null;
  smsBody: string | null;
  active: boolean;
  isCustomized?: boolean;
  seedRevision?: number;
  updatedAt: string;
};

export type CommercePromoRule = {
  id: string;
  key: string;
  name: string;
  ruleType: string;
  enabled: boolean;
  config: {
    guideSlug?: string;
    months?: number;
    priceCents?: number;
    [key: string]: unknown;
  };
  updatedAt: string;
};

export type BillingOpsCaseStatus = 'pending' | 'approved' | 'rejected' | 'applied';
export type BillingOpsCaseType = 'refund' | 'dispute_opened' | 'dispute_closed';
export type BillingOpsAction =
  | 'revoke_course'
  | 'restore_course'
  | 'revoke_pro'
  | 'restore_pro'
  | 'none';

export type BillingOpsCase = {
  id: string;
  type: BillingOpsCaseType;
  status: BillingOpsCaseStatus;
  stripeEventId: string | null;
  stripeChargeId: string | null;
  stripePaymentIntent: string | null;
  stripeDisputeId: string | null;
  userId: string | null;
  purchaseId: string | null;
  courseId: string | null;
  recommendedAction: BillingOpsAction;
  appliedAction: BillingOpsAction | null;
  summary: string;
  metadata: Record<string, unknown> | null;
  decidedByUserId: string | null;
  decidedAt: string | null;
  appliedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type BackofficeCancellationProcessResult = {
  user: BackofficeUser;
  stripe: StripeCancellationResult;
};

export type CourseStatus = 'draft' | 'published' | 'archived';
export type CourseAccessType = 'free' | 'paid' | 'pro' | 'seguimiento';
export type CoursePricingType = 'free' | 'premium';
export type CourseFormat = 'standard' | 'guide_pdf';
export type CourseModuleVisibility = 'visible' | 'hidden';
export type LessonStatus = 'draft' | 'published';
export type LessonType = 'text' | 'video' | 'downloadable' | 'faq';
export type CourseAccessRuleType = 'plan' | 'entitlement' | 'purchase' | 'subscription' | 'service';
export type CourseContentBlockType =
  | 'heading'
  | 'paragraph'
  | 'image'
  | 'video'
  | 'document'
  | 'list'
  | 'quote'
  | 'divider'
  | 'callout'
  | 'button'
  | 'gallery'
  | 'attachments';
export type CourseAssetKind = 'cover' | 'image' | 'video' | 'document' | 'attachment';

export type CourseAccessDecision = {
  canAccess: boolean;
  reason: 'free' | 'preview' | 'plan' | 'entitlement' | 'purchase' | 'subscription' | 'service' | 'manual' | 'locked';
};

export type CourseResource = {
  id: string;
  fileAssetId?: string | null;
  kind: 'image' | 'video' | 'file';
  fileType: string;
  originalName?: string | null;
  storagePath: string;
  publicUrl: string;
  createdAt: string;
};

export type CourseAsset = {
  id: string;
  courseId: string;
  moduleId?: string | null;
  lessonId?: string | null;
  blockId?: string | null;
  fileAssetId?: string | null;
  kind: CourseAssetKind;
  originalName?: string | null;
  mimeType: string;
  size: number;
  s3Key: string;
  url?: string | null;
  isPublic: boolean;
  altText?: string | null;
  caption?: string | null;
  createdAt: string;
};

export type CourseContentBlock = {
  id: string;
  lessonId: string;
  type: CourseContentBlockType;
  content: Record<string, unknown>;
  order: number;
  createdAt?: string;
  updatedAt?: string;
  assets?: CourseAsset[];
};

export type CourseLesson = {
  id: string;
  courseId: string;
  moduleId: string;
  title: string;
  slug: string;
  summary?: string | null;
  contentJson?: Record<string, unknown> | null;
  order: number;
  durationMinutes?: number | null;
  status: LessonStatus;
  type: LessonType;
  createdAt?: string;
  updatedAt?: string;
  resources?: CourseResource[];
  assets?: CourseAsset[];
  blocks?: CourseContentBlock[];
};

export type CourseModule = {
  id: string;
  courseId?: string;
  title: string;
  description?: string | null;
  order: number;
  visibility: CourseModuleVisibility;
  createdAt?: string;
  updatedAt?: string;
  lessons?: CourseLesson[];
};

export type CourseAccessRule = {
  id: string;
  courseId: string;
  ruleType: CourseAccessRuleType;
  configJson: Record<string, unknown>;
  createdAt: string;
};

export type Course = {
  id: string;
  slug: string;
  title: string;
  shortDescription?: string | null;
  longDescription?: string | null;
  coverImage?: string | null;
  pricingType?: CoursePricingType;
  price?: string | number | null;
  salePrice?: string | number | null;
  currency?: string | null;
  stripePaymentLink?: string | null;
  status: CourseStatus;
  accessType: CourseAccessType;
  format?: CourseFormat;
  guidePdfAssetId?: string | null;
  order: number;
  seoTitle?: string | null;
  seoDescription?: string | null;
  seoMetadata?: Record<string, unknown> | null;
  publishedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
  modules?: CourseModule[];
  assets?: CourseAsset[];
  accessRules?: CourseAccessRule[];
  access?: CourseAccessDecision;
};

export type ServiceStatus = 'active' | 'inactive' | 'archived';
export type ServiceType = 'one_time' | 'subscription' | 'manual';

export type Service = {
  id: string;
  key: string;
  name: string;
  description?: string | null;
  price?: string | number | null;
  salePrice?: string | number | null;
  currency?: string | null;
  status: ServiceStatus;
  serviceType: ServiceType;
  stripePaymentLink?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export type UserServiceAccess = {
  activatedAt: string;
  service: { id: string; key: string; name: string };
};

export type UserCourseAccess = {
  activatedAt: string;
  course: { id: string; slug: string; title: string };
};

export type UserAccessSummary = {
  services: UserServiceAccess[];
  courses: UserCourseAccess[];
};

export type LessonProgress = {
  id: string;
  lessonId: string;
  courseId: string;
  moduleId: string;
  status: 'not_started' | 'in_progress' | 'completed';
  completedAt?: string | null;
  updatedAt?: string;
};

export type CourseProgress = {
  id: string;
  courseId: string;
  progressPercent: number;
  completedLessons: number;
  totalLessons: number;
  lastLessonId?: string | null;
  updatedAt?: string;
};

export type BackofficeAccessRecord = {
  courseId?: string;
  serviceId?: string;
  isActive: boolean;
  activatedAt: string;
  activatedBy?: string | null;
  activatedByAdmin?: boolean;
  notes?: string | null;
};

export type BackofficeWaitlistLead = {
  id: string;
  email: string;
  product: string;
  municipality: string | null;
  sourcePath: string | null;
  waitlistConsentAt: string;
  marketingConsentAt: string | null;
  userId: string | null;
  createdAt: string;
};

export type BackofficePurchaseRow = {
  id: string;
  productKey: string;
  status: string;
  amount: number | null;
  currency: string | null;
  purchasedAt: string | null;
  createdAt: string;
  courseId: string | null;
  providerRef: string | null;
};

export type BackofficePurchaseConsentRow = {
  id: string;
  purchaseId: string | null;
  stripeSessionId: string;
  productKey: string;
  courseId: string | null;
  termsVersion: string;
  termsAcceptedAt: string;
  immediateConsentVersion: string | null;
  immediateAcceptedAt: string | null;
  confirmationEmailStatus: string;
  confirmationEmailSentAt: string | null;
  firstContentOpenedAt: string | null;
  lastContentOpenedAt: string | null;
  accessGrantedAt: string | null;
  createdAt: string;
};

export type BackofficeContentSupplyEvent = {
  id: string;
  courseId: string | null;
  consentId: string | null;
  productKey: string;
  kind: string;
  path: string | null;
  createdAt: string;
};

export type BackofficeSubscriptionRow = {
  id: string;
  status: string;
  planKey: string;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAt: string | null;
  providerRef: string | null;
  createdAt: string;
};

export type BackofficeAccessDetail = {
  user: BackofficeUser;
  courses: Course[];
  services: Service[];
  courseAccesses: Array<BackofficeAccessRecord & { courseId: string }>;
  serviceAccesses: Array<BackofficeAccessRecord & { serviceId: string }>;
  purchases?: BackofficePurchaseRow[];
  purchaseConsents?: BackofficePurchaseConsentRow[];
  contentSupplyEvents?: BackofficeContentSupplyEvent[];
  subscriptions?: BackofficeSubscriptionRow[];
};

export type CheckoutResult = {
  sessionId: string;
  uiStatus: 'confirmed' | 'processing' | 'pending' | 'failed';
  paymentStatus: string;
  sessionStatus: string | null;
  paid: boolean;
  accessReady: boolean;
  entitlementsReady?: boolean;
  awaitingEmailVerification?: boolean;
  product: 'pro' | 'pro_pack_3m' | 'course';
  productTitle: string;
  amountTotal: number | null;
  currency: string;
  ctaHref: string;
  ctaLabel: string;
  emailVerified: boolean;
  email: string | null;
  transactionId: string;
  contentSupplyCriterion: string;
  consent: {
    termsVersion: string;
    immediateConsentVersion: string | null;
    termsAcceptedAt: string;
    immediateAcceptedAt: string | null;
    confirmationEmailStatus: string;
    firstContentOpenedAt: string | null;
    accessGrantedAt: string | null;
  } | null;
};

export type BackofficeNewsItem = {
  id: string;
  title: string;
  sourceName: string;
  sourceUrl: string;
  itemUrl: string;
  rawText?: string | null;
  summary?: string | null;
  body?: string | null;
  practicalImpact?: string | null;
  topic?: string | null;
  relevance: string;
  editorialStatus?: 'draft' | 'published' | 'archived';
  groundingIssues?: string[] | null;
  correctionNote?: string | null;
  publishedAt: string;
  createdAt: string;
};

export type FileAsset = {
  id: string;
  entityType: 'promotion' | 'alert' | 'course' | 'module' | 'lesson' | 'news' | 'service';
  entityId: string;
  fileName: string;
  originalName: string;
  mimeType: string;
  size: number;
  s3Key: string;
  s3Bucket: string;
  url?: string | null;
  isPublic: boolean;
  uploadedByUserId?: string | null;
  status: 'active' | 'deleted' | 'delete_failed';
  deleteError?: string | null;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type JobRun = {
  id: string;
  jobName: string;
  status: string;
  startedAt: string;
  finishedAt?: string | null;
  errorMessage?: string | null;
};

export type DeliveryFailure = {
  id: string;
  channel: string;
  target: string;
  errorCode: string;
  createdAt: string;
};

export type DeliveryLog = {
  id: string;
  channel: string;
  status: string;
  target: string;
  sourceRef?: string | null;
  errorCode?: string | null;
  errorDetail?: unknown;
  createdAt: string;
  recipientName?: string | null;
  recipientEmail?: string | null;
  recipientUserId?: string | null;
  /** Asunto exacto del email (null en SMS o envíos antiguos). */
  subject?: string | null;
  /** Texto exacto del SMS o HTML exacto del email (null en envíos antiguos). */
  content?: string | null;
  context?: Record<string, unknown> | null;
  kind?: UpcomingDelivery['kind'] | string | null;
  trigger?: string | null;
  promotionId?: string | null;
  promotionTitle?: string | null;
  /** Explicación legible de por qué se envió. */
  why?: string | null;
};

export type PreparedSmsPreview = {
  ok: boolean;
  content: string;
  units: number;
  segments: number;
  encoding: 'GSM-7';
  truncated: boolean;
  reason?: string;
};

export type ProNotifyPreview = {
  promotionId: string;
  kind: UpcomingDelivery['kind'];
  title: string;
  location: string;
  wouldSend: boolean;
  skipReason?: string;
  templateKey: string;
  templateActive: boolean;
  email: { subject: string; html: string } | null;
  sms: (PreparedSmsPreview & { enabledForKind: boolean }) | null;
  recipients: { email: number; sms: number };
  explanation: string;
};

export type MessageTemplatePreview = {
  key: string;
  label: string;
  description: string | null;
  channel: string;
  active: boolean;
  isCustomized: boolean;
  isKnown: boolean;
  smsSentForThisTemplate: boolean;
  email: { subject: string; html: string } | null;
  sms: PreparedSmsPreview | null;
  sampleVars: Record<string, string>;
};

export type UpcomingDelivery = {
  id: string;
  promotionId: string;
  title: string;
  location: string;
  kind: 'new_alert' | 'new_publication' | 'reminder_7d' | 'reminder_1d';
  channels: Array<'email' | 'sms'>;
  state: 'ready' | 'scheduled' | 'missed';
  scheduledFor: string | null;
  daysUntil: number | null;
  estimatedPublicationDate: string | null;
  emailRecipients: number;
  smsRecipients: number;
  note: string;
  /** Último error registrado en delivery_logs para este aviso. */
  lastErrorCode?: string | null;
  lastErrorAt?: string | null;
  lastErrorNote?: string | null;
  /** Si ahora mismo no se puede enviar (p. ej. falta municipio). */
  blockedReason?: string | null;
};

export type SmsOpsSnapshot = {
  configured: boolean;
  hasApiKey: boolean;
  proAlertsEnabled: boolean;
  proUsers: number;
  proUsersWithPhone: number;
  sent7d: number;
  failed7d: number;
  smsSent7d: number;
  smsFailed7d: number;
  emailSent7d: number;
  emailFailed7d: number;
  proWithSms: number;
  proWithPhone: number;
  proMissingSms: number;
  totalLogs: number;
  filters: {
    channel: 'all' | 'sms' | 'email';
    status: 'all' | 'sent' | 'failed';
    q: string;
    limit: number;
    offset: number;
  };
  upcoming: {
    emailRecipients: number;
    smsRecipients: number;
    items: UpcomingDelivery[];
  };
  recentFailures: Array<{
    channel: string;
    target: string;
    errorCode: string;
    createdAt: string;
  }>;
  confirmationLogs: DeliveryLog[];
  logs: DeliveryLog[];
};

export type SmsSyncResult = {
  scanned: number;
  enabled: number;
  smsSent: number;
  skipped: number;
  results: Array<{
    userId: string;
    enabled: boolean;
    smsSent: boolean;
    reason?: string;
  }>;
};
