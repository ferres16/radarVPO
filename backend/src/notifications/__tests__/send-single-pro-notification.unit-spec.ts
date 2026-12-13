import { NotificationsService } from '../notifications.service';

function buildService(promotion: Record<string, unknown> | null) {
  const prisma = {
    promotion: {
      findUnique: jest.fn().mockResolvedValue(promotion),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockResolvedValue({}),
    },
    publishedPost: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockResolvedValue({}),
      update: jest.fn(),
    },
    user: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: 'u1',
          email: 'pro@example.test',
          fullName: 'Pro',
          phone: '',
          smsAlertsEnabled: false,
        },
      ]),
    },
    deliveryLog: {
      create: jest.fn().mockResolvedValue({}),
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
    },
    deliveryFailure: {
      create: jest.fn().mockResolvedValue({}),
    },
  };
  const service = new NotificationsService(prisma as never, {} as never);
  return { service, prisma };
}

const pendingAlert = {
  id: 'promo-1',
  title: "Propera adjudicació d'habitatges d'HPO a Pallejà",
  municipality: 'Pallejà',
  municipalityId: null,
  province: 'Barcelona',
  promotionType: null,
  estimatedPublicationDate: new Date('2027-01-11T00:00:00Z'),
  status: 'pending_review',
};

describe('NotificationsService.sendSingleProNotification', () => {
  const env = process.env;

  beforeEach(() => {
    process.env = {
      ...env,
      BREVO_API_KEY: 'test-key',
      BREVO_PRO_ALERTS_ENABLED: 'true',
      APP_ENV: 'production',
    };
  });

  afterEach(() => {
    process.env = env;
  });

  it('sends one notice, tagged as a single admin send, and records it', async () => {
    const { service, prisma } = buildService(pendingAlert);
    const broadcast = jest
      .spyOn(service as any, 'sendProBroadcast')
      .mockResolvedValue({
        sent: 2,
        channels: ['email'],
        proUsers: 1,
        emailsSent: 2,
        smsSent: 0,
        noCopy: false,
      });

    const result = await service.sendSingleProNotification(
      'promo-1',
      'new_alert',
    );

    expect(result).toMatchObject({ skipped: false, sent: 2 });
    expect(broadcast).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'promo-1' }),
      'new_alert',
      undefined,
      'admin_send_single',
    );
    expect(prisma.publishedPost.create).toHaveBeenCalledTimes(1);
  });

  it('never resends a notice that was already delivered', async () => {
    const { service, prisma } = buildService(pendingAlert);
    prisma.publishedPost.findFirst.mockResolvedValue({ id: 'post-1' });
    const broadcast = jest.spyOn(service as any, 'sendProBroadcast');

    const result = await service.sendSingleProNotification(
      'promo-1',
      'new_alert',
    );

    expect(result).toMatchObject({ skipped: true, reason: 'already_sent' });
    expect(broadcast).not.toHaveBeenCalled();
  });

  it('reports a missing location and records it in delivery logs', async () => {
    const { service, prisma } = buildService({
      ...pendingAlert,
      // Sin municipio en título ni en BBDD (evitar colas tipo "en …" / "a …").
      title: "Propera adjudicació d'habitatges d'HPO (sense ubicació)",
      municipality: null,
      province: null,
    });

    const result = await service.sendSingleProNotification(
      'promo-1',
      'new_alert',
    );

    expect(result).toMatchObject({
      skipped: true,
      reason: 'missing_location_or_template',
      sent: 0,
    });
    expect(prisma.publishedPost.create).not.toHaveBeenCalled();
    expect(prisma.deliveryLog.create).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(prisma.deliveryLog.create.mock.calls)).toContain(
      'MISSING_LOCATION_OR_TEMPLATE',
    );
    expect(JSON.stringify(prisma.deliveryLog.create.mock.calls)).toContain(
      'pro_alert:new_alert:promo-1',
    );
  });

  it('recovers location from title when DB municipality/province are empty', async () => {
    const title =
      "Anunci Inici Procediment d'Adjudicació de 56 habitatges d'HPO en règim de lloguer situats al carrer Cal Cisó, 44-48 de Barcelona";
    const { service, prisma } = buildService({
      ...pendingAlert,
      title,
      municipality: null,
      municipalityId: null,
      province: null,
    });
    const broadcast = jest
      .spyOn(
        service as unknown as {
          sendProBroadcast: (...args: unknown[]) => Promise<unknown>;
        },
        'sendProBroadcast',
      )
      .mockResolvedValue({
        sent: 1,
        channels: ['email'],
        proUsers: 1,
        emailsSent: 1,
        smsSent: 0,
        noCopy: false,
      });

    const result = await service.sendSingleProNotification(
      'promo-1',
      'new_alert',
    );

    expect(result).toMatchObject({ skipped: false, sent: 1 });
    expect(broadcast).toHaveBeenCalled();
    expect(prisma.promotion.update).toHaveBeenCalled();
    const updatePayload = JSON.stringify(prisma.promotion.update.mock.calls);
    expect(updatePayload).toContain('"municipality":"Barcelona"');
    expect(updatePayload).toContain('"municipalityId":"barcelona"');
    expect(updatePayload).toContain('"province":"Barcelona"');
  });

  it('logs and records when Brevo PRO alerts are disabled', async () => {
    process.env.BREVO_PRO_ALERTS_ENABLED = 'false';
    const { service, prisma } = buildService(pendingAlert);

    const result = await service.sendSingleProNotification(
      'promo-1',
      'new_alert',
    );

    expect(result).toMatchObject({
      skipped: true,
      reason: 'brevo_not_configured',
    });
    expect(prisma.deliveryLog.create).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(prisma.deliveryLog.create.mock.calls)).toContain(
      'BREVO_NOT_CONFIGURED',
    );
  });

  it('retries unsent alerts that already have a location', async () => {
    const { service, prisma } = buildService(pendingAlert);
    prisma.promotion.findMany
      .mockResolvedValueOnce([
        {
          id: 'promo-1',
          title: pendingAlert.title,
          municipality: 'Pallejà',
          province: 'Barcelona',
        },
      ])
      .mockResolvedValueOnce([]);
    prisma.publishedPost.findMany.mockResolvedValue([]);
    const broadcast = jest
      .spyOn(service as any, 'sendProBroadcast')
      .mockResolvedValue({
        sent: 1,
        channels: ['email'],
        proUsers: 1,
        emailsSent: 1,
        smsSent: 0,
        noCopy: false,
      });

    const result = await service.retryUnsentProNewItemNotifications(10);

    expect(result.attempted).toBe(1);
    expect(result.sent).toBe(1);
    expect(broadcast).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'promo-1' }),
      'new_alert',
      undefined,
      'cron_retry_pending',
    );
  });
});
