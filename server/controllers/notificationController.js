import { dispatchEmailWebhook } from '../jobs/crawlWorker.js';
import { dailyDigestWorker } from '../jobs/digestCronWorker.js';

export async function dispatchEmail(req, res) {
  try {
    const authUser = req.authUser;
    const gmailAccessToken = req.header('x-gmail-access-token') || '';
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
          sourceUrl: String(h?.sourceUrl ?? '').slice(0, 500),
          matchScore: Math.max(0, Math.min(100, Number(h?.matchScore) || 0)),
        }))
      : [];

    const result = await dispatchEmailWebhook(
      {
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
      },
      { gmailAccessToken }
    );

    if (result.status !== 'sent') {
      res.status(result.status === 'auth_required' ? 401 : 400).json({
        error: result.error || result.providerMessage,
        code: result.status,
      });
      return;
    }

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
    const gmailAccessToken = req.header('x-gmail-access-token') || '';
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
    const outcome = await dailyDigestWorker.runNowForStudent(authUser.uid, authUser.email, {
      gmailAccessToken,
    });

    if (outcome.highlights.length > 0 && outcome.dispatchResult.status !== 'sent') {
      res.status(outcome.dispatchResult.status === 'auth_required' ? 401 : 400).json({
        error: outcome.dispatchResult.error || outcome.dispatchResult.providerMessage,
        code: outcome.dispatchResult.status,
        summary: outcome.summary,
        highlights: outcome.highlights,
        schedule: outcome.schedule,
      });
      return;
    }

    res.json({
      status: outcome.dispatchResult.status,
      provider: outcome.dispatchResult.provider,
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

export async function flushPendingDigest(req, res) {
  try {
    const authUser = req.authUser;
    const gmailAccessToken = req.header('x-gmail-access-token') || '';
    if (!gmailAccessToken) {
      res.status(400).json({
        error: 'Gmail token missing.',
        code: 'auth_required',
      });
      return;
    }
    const result = await dailyDigestWorker.flushPendingAutoEmail(
      authUser.uid,
      authUser.email,
      gmailAccessToken
    );
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to flush pending digest.';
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
