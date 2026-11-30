// A source that stops reporting is a blind spot, not a quiet week: Bedrock 360
// went 9 days without a single event after a deploy dropped its SIEM key.
import { PrismaClient } from '@prisma/client';
import { prisma, resetDb, disconnect, makeApp, makeEvent } from '../../../test/db';
import { flagSilentSources, SILENT_AFTER_MS } from './silent-source.rule';

beforeEach(resetDb);
afterAll(disconnect);

const db = prisma as unknown as PrismaClient;
const NOW = new Date('2026-11-25T18:00:00Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const HOUR = 3_600_000;

test('raises one alert for a source silent past the threshold, tied to its last event', async () => {
  const app = await makeApp('bedrock-360');
  await makeEvent({ applicationId: app.id, eventType: 'LOGIN_SUCCESS', createdAt: ago(SILENT_AFTER_MS + 2 * HOUR) });
  const last = await makeEvent({ applicationId: app.id, eventType: 'LOGOUT', createdAt: ago(SILENT_AFTER_MS + HOUR) });

  expect(await flagSilentSources(db, NOW)).toBe(1);
  const alerts = await db.alert.findMany();
  expect(alerts).toHaveLength(1);
  expect(alerts[0]).toMatchObject({ ruleId: 'health.source_silent', eventId: last.id, severity: 'MEDIUM' });
  expect(alerts[0].title).toContain('bedrock-360');

  // Hourly runs during the same silence must not pile up alerts.
  expect(await flagSilentSources(db, new Date(NOW.getTime() + HOUR))).toBe(0);
  expect(await db.alert.count()).toBe(1);
});

test('a source that comes back and goes silent again gets a fresh alert', async () => {
  const app = await makeApp();
  await makeEvent({ applicationId: app.id, eventType: 'LOGIN_SUCCESS', createdAt: ago(2 * SILENT_AFTER_MS) });
  await flagSilentSources(db, NOW);
  await makeEvent({ applicationId: app.id, eventType: 'LOGIN_SUCCESS', createdAt: ago(SILENT_AFTER_MS + HOUR) });

  expect(await flagSilentSources(db, NOW)).toBe(1);
  expect(await db.alert.count()).toBe(2);
});

test('ignores a long weekend, a source that never reported, and a disabled source', async () => {
  const weekend = await makeApp();
  await makeEvent({ applicationId: weekend.id, eventType: 'LOGIN_SUCCESS', createdAt: ago(85 * HOUR) }); // Bedrock's longest normal gap
  await makeApp(); // registered, never sent anything
  const disabled = await makeApp();
  await db.application.update({ where: { id: disabled.id }, data: { status: 'DISABLED' } });
  await makeEvent({ applicationId: disabled.id, eventType: 'LOGIN_SUCCESS', createdAt: ago(2 * SILENT_AFTER_MS) });

  expect(await flagSilentSources(db, NOW)).toBe(0);
  expect(await db.alert.count()).toBe(0);
});
