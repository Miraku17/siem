import { PrismaClient } from '@prisma/client';

export const SILENT_RULE_ID = 'health.source_silent';
// Bedrock 360's longest normal quiet spell was 85 h (a Thu-night-to-Mon long
// weekend); the outage this rule exists for ran 204 h. Four days sits between.
export const SILENT_AFTER_MS = 96 * 3_600_000;

// Scheduled, not per-event (so not in DETECTION_RULES): runs hourly from api/silent-sources.ts.
// An ACTIVE source whose newest event is older than the threshold gets one alert
// per silence: the alert is tied to that last event, so later runs skip it and a
// source that reports again and then goes quiet gets a new one.
// Sources that never sent anything are left alone (nothing to compare against).
// shortcut: two overlapping runs could both insert; harmless duplicate, add a unique
// (ruleId, eventId) index if it ever happens.
export async function flagSilentSources(
  prisma: PrismaClient,
  now = new Date(),
): Promise<number> {
  const apps = await prisma.application.findMany({
    where: { status: 'ACTIVE' },
    select: {
      name: true,
      events: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { id: true, createdAt: true },
      },
    },
  });

  let raised = 0;
  for (const { name, events } of apps) {
    const last = events[0];
    if (!last || now.getTime() - last.createdAt.getTime() < SILENT_AFTER_MS)
      continue;
    const seen = await prisma.alert.findFirst({
      where: { ruleId: SILENT_RULE_ID, eventId: last.id },
      select: { id: true },
    });
    if (seen) continue;

    const hours = Math.floor((now.getTime() - last.createdAt.getTime()) / 3_600_000);
    await prisma.alert.create({
      data: {
        title: `${name} has stopped sending events`,
        severity: 'MEDIUM',
        description:
          `No events from ${name} since ${last.createdAt.toISOString()} (${hours} h). ` +
          'Security activity there is going unrecorded. Check that the app still has ' +
          'its SIEM_API_URL and SIEM_API_KEY set, and that the key has not been rotated.',
        ruleId: SILENT_RULE_ID,
        eventId: last.id,
      },
    });
    raised++;
  }
  return raised;
}
