import {
  advisoryLockKeysForJob,
  releaseJobAdvisoryLock,
  tryAcquireJobAdvisoryLock,
  type AdvisoryLockClient,
} from '../job-advisory-lock';

describe('job-advisory-lock', () => {
  it('derives stable int pair keys per job name', () => {
    const a = advisoryLockKeysForJob('check_promotions');
    const b = advisoryLockKeysForJob('check_promotions');
    const c = advisoryLockKeysForJob('send_reminders');
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    expect(Number.isInteger(a[0])).toBe(true);
    expect(Number.isInteger(a[1])).toBe(true);
  });

  it('reports acquired=false when pg_try_advisory_lock returns false', async () => {
    const calls: unknown[][] = [];
    const client: AdvisoryLockClient = {
      $queryRawUnsafe: <T>(_q: string, ...values: unknown[]) => {
        calls.push(values);
        return Promise.resolve([{ ok: false }] as T);
      },
    };
    await expect(
      tryAcquireJobAdvisoryLock(client, 'check_promotions'),
    ).resolves.toBe(false);
    expect(calls[0]).toEqual(advisoryLockKeysForJob('check_promotions'));
  });

  it('acquires and releases with the same keys', async () => {
    const seen: string[] = [];
    const client: AdvisoryLockClient = {
      $queryRawUnsafe: <T>(query: string, ...values: unknown[]) => {
        seen.push(`${query}|${values.join(',')}`);
        return Promise.resolve([{ ok: true }] as T);
      },
    };
    await expect(
      tryAcquireJobAdvisoryLock(client, 'send_reminders'),
    ).resolves.toBe(true);
    await releaseJobAdvisoryLock(client, 'send_reminders');
    const keys = advisoryLockKeysForJob('send_reminders');
    expect(seen[0]).toContain('pg_try_advisory_lock');
    expect(seen[1]).toContain('pg_advisory_unlock');
    expect(seen[0]).toContain(String(keys[0]));
    expect(seen[1]).toContain(String(keys[0]));
  });
});
