import { dispatchEmailWebhook } from '../jobs/crawlWorker.js';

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
