import { PrismaClient } from '@prisma/client';
import { handleSchedule } from '@vercel/schedules';

// Hourly, private (schedule/v1beta trigger in vercel.json: no public URL, only
// Vercel's scheduler can invoke it). Silence can't be caught at ingest: a source
// that stopped sending never reaches the API.
// Compiled dist/, like index.ts, so this runs exactly what `nest build` produced.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { flagSilentSources } = require('../dist/detection/rules/silent-source.rule');

const prisma = new PrismaClient();

export const POST = handleSchedule(async ({ executionId }) => {
  const raised: number = await flagSilentSources(prisma);
  console.log(`[silent-sources] run ${executionId}: ${raised} alert(s) raised`);
});
