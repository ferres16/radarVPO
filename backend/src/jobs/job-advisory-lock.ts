import { createHash } from 'node:crypto';

/**
 * Clave estable de 2×int32 para pg_try_advisory_xact_lock(key1, key2).
 * Evita colisiones triviales entre nombres de job cortos.
 */
export function advisoryLockKeysForJob(jobName: string): [number, number] {
  const digest = createHash('sha256')
    .update(`radarvpo:job:${jobName}`)
    .digest();
  const key1 = digest.readInt32BE(0);
  const key2 = digest.readInt32BE(4);
  return [key1, key2];
}

export type AdvisoryLockClient = {
  $queryRawUnsafe: <T = unknown>(
    query: string,
    ...values: unknown[]
  ) => Promise<T>;
};

/**
 * Lock a nivel de transacción (pool-safe con Prisma): se libera al
 * commit/rollback. Usar solo dentro de `prisma.$transaction(async (tx) => ...)`.
 */
export async function tryAcquireJobAdvisoryXactLock(
  client: AdvisoryLockClient,
  jobName: string,
): Promise<boolean> {
  const [key1, key2] = advisoryLockKeysForJob(jobName);
  const rows = await client.$queryRawUnsafe<Array<{ ok: boolean | null }>>(
    'SELECT pg_try_advisory_xact_lock($1::int, $2::int) AS ok',
    key1,
    key2,
  );
  return Boolean(rows[0]?.ok);
}
