import crypto from 'node:crypto';
import { dispatchEmailWebhook } from '../jobs/crawlWorker.js';
import { dailyDigestWorker } from '../jobs/digestCronWorker.js';

export async function dispatchEmail(req, res) {
  try {
    const body = req.body ?? {};
    const recipientEmail =
      typeof body.recipientEmail === 'string' ? body.recipientEmail.trim().slice(0, 200) : '';
    if (!recipientEmail || !recipientEmail.includes('@')) {
      res.status(400).json({
        error: 'Add a valid student email on your Profile page before dispatching an email digest.',
      });
      return;
    }

    const highlights = Array.isArray(body.highlights)
      ? body.highlights.slice(0, 10).map((h) => ({
          title: String(h?.title ?? '').slice(0, 200),
          organization: String(h?.organization ?? '').slice(0, 160),
          deadlineDate: String(h?.deadlineDate ?? '').slice(0, 40),
          matchScore: Math.max(0, Math.min(100, Number(h?.matchScore) || 0)),
        }))
      : [];

    const result = await dispatchEmailWebhook({
      recipientEmail,
      studentName: typeof body.studentName === 'string' ? body.studentName.slice(0, 120) : 'Student',
      digestFrequency:
        typeof body.digestFrequency === 'string' ? body.digestFrequency.slice(0, 24) : 'daily',
      subject:
        typeof body.subject === 'string'
          ? body.subject.slice(0, 200)
          : 'Golden Future — New Matched Opportunities',
      summary:
        typeof body.summary === 'string'
          ? body.summary.slice(0, 800)
          : 'Your latest matched opportunities and approaching deadlines.',
      highlights,
    });

    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to send email digest.';
    res.status(500).json({ error: message });
  }
}

export function getDigestSchedule(req, res) {
  try {
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : '';
    const email = typeof req.query.email === 'string' ? req.query.email : '';
    const schedule = dailyDigestWorker.getStatus(studentId, email);
    res.json({ schedule });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to read digest schedule.';
    res.status(500).json({ error: message });
  }
}

export function saveDigestSchedule(req, res) {
  try {
    const body = req.body ?? {};
    const schedule = dailyDigestWorker.upsertSubscription(body);
    res.json({ schedule });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to save digest schedule.';
    res.status(400).json({ error: message });
  }
}

export function deleteDigestSchedule(req, res) {
  try {
    const studentId =
      typeof req.query.studentId === 'string'
        ? req.query.studentId
        : typeof req.body?.studentId === 'string'
        ? req.body.studentId
        : '';
    const email =
      typeof req.query.email === 'string'
        ? req.query.email
        : typeof req.body?.email === 'string'
        ? req.body.email
        : '';
    const outcome = dailyDigestWorker.deleteSubscription(studentId, email);
    res.json({ ok: true, ...outcome });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to delete digest schedule.';
    res.status(500).json({ error: message });
  }
}

export async function runMorningDigestNow(req, res) {
  try {
    const body = req.body ?? {};
    if (body.recipientEmail || body.profile) {
      dailyDigestWorker.upsertSubscription(body);
    }
    const outcome = await dailyDigestWorker.runNowForStudent(body.studentId, body.recipientEmail);
    res.json({
      status: outcome.dispatchResult.status,
      providerMessage: outcome.dispatchResult.providerMessage,
      summary: outcome.summary,
      highlights: outcome.highlights,
      schedule: outcome.schedule,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to run morning digest.';
    res.status(500).json({ error: message });
  }
}

export async function triggerDailyDigestCron(req, res) {
  const expectedSecret = process.env.RADAR_CRON_SECRET?.trim();
  if (expectedSecret) {
    const provided = req.header('x-radar-cron-secret') ?? '';
    const a = Buffer.from(expectedSecret);
    const b = Buffer.from(provided);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: 'Unauthorized daily digest cron trigger.' });
      return;
    }
  }
  const forceAll = req.body?.forceAll !== false;
  const results = await dailyDigestWorker.runDueSubscriptions(forceAll);
  res.json({
    ok: true,
    dispatchedCount: results.length,
    results,
  });
}
