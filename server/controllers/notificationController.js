import { dispatchEmailWebhook } from '../jobs/crawlWorker.js';
import { dailyDigestWorker } from '../jobs/digestCronWorker.js';

export async function dispatchEmail(req, res) {
  try {
    const authUser = req.authUser;
    const body = req.body ?? {};
    const requestedEmail =
      typeof body.recipientEmail === 'string' ? body.recipientEmail.trim().toLowerCase().slice(0, 200) : '';
    const recipientEmail = authUser?.email || requestedEmail;

    if (!recipientEmail || !recipientEmail.includes('@')) {
      res.status(400).json({
        error: 'A verified Google account email is required before dispatching an email digest.',
      });
      return;
    }

    if (authUser?.email && requestedEmail && requestedEmail !== authUser.email) {
      res.status(403).json({
        error: `For your security, email digests can only be delivered to your verified account email (${authUser.email}).`,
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
      studentName: authUser?.name || 'Student',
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
    const authUser = req.authUser;
    const schedule = dailyDigestWorker.getStatus(authUser.uid, authUser.email);
    res.json({ schedule });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to read digest schedule.';
    res.status(500).json({ error: message });
  }
}

export function saveDigestSchedule(req, res) {
  try {
    const authUser = req.authUser;
    const body = req.body ?? {};
    const requestedEmail =
      typeof body.recipientEmail === 'string' ? body.recipientEmail.trim().toLowerCase().slice(0, 200) : '';

    if (authUser.email && requestedEmail && requestedEmail !== authUser.email) {
      res.status(403).json({
        error: `For your security, digest schedules must use your verified account email (${authUser.email}).`,
      });
      return;
    }

    const schedule = dailyDigestWorker.upsertSubscription({
      ...body,
      studentId: authUser.uid,
      recipientEmail: authUser.email || requestedEmail,
      studentName: authUser.name || 'Student',
    });
    res.json({ schedule });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to save digest schedule.';
    res.status(400).json({ error: message });
  }
}

export function deleteDigestSchedule(req, res) {
  try {
    const authUser = req.authUser;
    const outcome = dailyDigestWorker.deleteSubscription(authUser.uid, authUser.email);
    res.json({ ok: true, ...outcome });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to delete digest schedule.';
    res.status(500).json({ error: message });
  }
}

export async function runMorningDigestNow(req, res) {
  try {
    const authUser = req.authUser;
    const body = req.body ?? {};
    const requestedEmail =
      typeof body.recipientEmail === 'string' ? body.recipientEmail.trim().toLowerCase().slice(0, 200) : '';

    if (authUser.email && requestedEmail && requestedEmail !== authUser.email) {
      res.status(403).json({
        error: `For your security, digest delivery is restricted to your verified account email (${authUser.email}).`,
      });
      return;
    }

    if (authUser.email || body.profile) {
      dailyDigestWorker.upsertSubscription({
        ...body,
        studentId: authUser.uid,
        recipientEmail: authUser.email || requestedEmail,
        studentName: authUser.name || 'Student',
      });
    }
    const outcome = await dailyDigestWorker.runNowForStudent(authUser.uid, authUser.email);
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
  const forceAll = req.body?.forceAll !== false;
  const results = await dailyDigestWorker.runDueSubscriptions(forceAll);
  res.json({
    ok: true,
    dispatchedCount: results.length,
    results,
  });
}
