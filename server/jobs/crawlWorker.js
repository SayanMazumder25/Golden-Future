import { globalInstitutionDb } from '../models/globalInstitutionDb.js';
import {
  BASE_OPPORTUNITY_CATALOG,
  CRAWL_DISCOVERY_WAVE,
  enrichCatalogItemWithMetadata,
} from '../models/opportunityCatalog.js';
import {
  isNotExpiredForCurrentDate,
  refreshAndVerifyCatalog,
} from '../services/liveOpportunityCrawler.js';

const CRAWL_INTERVAL_HOURS = 6;
const CRAWL_INTERVAL_MS = CRAWL_INTERVAL_HOURS * 60 * 60 * 1000;

const MONITORED_SOURCES = [
  'Live Open Requisitions: Greenhouse & Ashby Boards (Razorpay, Stripe, Databricks, Anthropic, Cloudflare, OpenAI, Cohere, Linear)',
  'India IITs, NITs, IIITs, IISc & Tech Hubs (Upcoming Cycles & Direct Portals)',
  'German TU9 & Excellence Master’s Portals (TU Dresden, TUM, RWTH Aachen, Saarland)',
  'UK, Swiss, US, Canada & APAC Graduate Admissions (CMU, Stanford, ETH, EPFL, NUS, Georgia Tech)',
];

class RadarCrawlWorker {
  constructor() {
    const bootIso = new Date().toISOString();
    this.indexedCatalog = BASE_OPPORTUNITY_CATALOG.filter((item) =>
      isNotExpiredForCurrentDate(item.deadlineDate)
    ).map((item) => enrichCatalogItemWithMetadata(item, bootIso));
    this.discoveryCursor = 0;
    this.lastCrawlAt = bootIso;
    this.lastDiscoveryAt = null;
    this.nextScheduledCrawlAt = new Date(Date.now() + CRAWL_INTERVAL_MS).toISOString();
    this.crawlCycleCount = 1;
    this.lastTrigger = 'bootstrap';
    this.recentDiscoveries = [];
    this.discoveryListeners = [];
    this.timer = null;
    this.refreshInFlight = null;
  }

  onNewDiscoveries(listener) {
    if (typeof listener === 'function') {
      this.discoveryListeners.push(listener);
    }
  }

  start() {
    if (this.timer) return;
    void globalInstitutionDb.runCrawlRefresh();
    void this.syncLiveCatalog();
    this.timer = setInterval(() => {
      void this.runCycleAsync('scheduled');
    }, CRAWL_INTERVAL_MS);
    this.timer.unref();
  }

  async syncLiveCatalog(forceRefresh = false) {
    if (this.refreshInFlight && !forceRefresh) return this.refreshInFlight;

    const run = (async () => {
      try {
        const beforeIds = new Set(this.indexedCatalog.map((i) => i.opportunityId));
        const liveCatalog = await refreshAndVerifyCatalog(this.indexedCatalog, {
          forceRefresh,
        });
        if (liveCatalog.length > 0) {
          this.indexedCatalog = liveCatalog;
          const nowIso = new Date().toISOString();
          this.lastCrawlAt = nowIso;
          if (this.crawlCycleCount > 1 || forceRefresh) {
            const addedFromLive = liveCatalog.filter((item) => !beforeIds.has(item.opportunityId));
            this.recordDiscoveries(addedFromLive, nowIso);
          }
        }
        return this.indexedCatalog;
      } finally {
        this.refreshInFlight = null;
      }
    })();

    this.refreshInFlight = run;
    return run;
  }

  recordDiscoveries(items, timestampIso) {
    if (!Array.isArray(items) || items.length === 0) return;
    const stamped = items.map((item) => ({
      ...item,
      discoveredAt: item.discoveredAt || timestampIso,
      discoveryCycle: this.crawlCycleCount,
    }));
    const existingIds = new Set(this.recentDiscoveries.map((d) => d.opportunityId));
    const uniqueNew = stamped.filter((d) => !existingIds.has(d.opportunityId));
    if (uniqueNew.length > 0) {
      this.recentDiscoveries = [...uniqueNew, ...this.recentDiscoveries].slice(0, 50);
      this.lastDiscoveryAt = timestampIso;
      for (const listener of this.discoveryListeners) {
        try {
          void listener(uniqueNew);
        } catch {
          // Listener errors are non-fatal
        }
      }
    }
  }

  getRecentDiscoveries(sinceIso) {
    if (!sinceIso) return this.recentDiscoveries;
    const sinceMs = Date.parse(sinceIso);
    if (!Number.isFinite(sinceMs)) return this.recentDiscoveries;
    return this.recentDiscoveries.filter((d) => {
      const ms = Date.parse(d.discoveredAt || '');
      return Number.isFinite(ms) && ms > sinceMs;
    });
  }

  getScheduleStatus() {
    return {
      lastCrawlAt: this.lastCrawlAt,
      lastDiscoveryAt: this.lastDiscoveryAt,
      nextScheduledCrawlAt: this.nextScheduledCrawlAt,
      crawlIntervalHours: CRAWL_INTERVAL_HOURS,
      crawlCycleCount: this.crawlCycleCount,
      indexedOpportunityCount: this.indexedCatalog.length,
      recentDiscoveryCount: this.recentDiscoveries.length,
      monitoredSources: MONITORED_SOURCES,
      lastTrigger: this.lastTrigger,
    };
  }

  getIndexedCatalog() {
    return this.indexedCatalog;
  }

  async runCycleAsync(trigger) {
    const beforeIds = new Set(this.indexedCatalog.map((i) => i.opportunityId));
    const syncResult = this.runCycle(trigger);
    await this.syncLiveCatalog(true);
    const nowIso = new Date().toISOString();
    const newlyDiscovered = [
      ...syncResult.newlyDiscovered,
      ...this.indexedCatalog.filter(
        (item) =>
          !beforeIds.has(item.opportunityId) &&
          !syncResult.newlyDiscovered.some((d) => d.opportunityId === item.opportunityId)
      ),
    ];
    this.recordDiscoveries(newlyDiscovered, nowIso);
    return {
      newlyDiscovered,
      catalog: this.indexedCatalog,
      schedule: this.getScheduleStatus(),
    };
  }

  runCycle(trigger) {
    const now = new Date();
    const nowIso = now.toISOString();
    const newlyDiscovered = [];

    if (this.discoveryCursor < CRAWL_DISCOVERY_WAVE.length) {
      const batchSize = trigger === 'manual' ? 2 : 1;
      const slice = CRAWL_DISCOVERY_WAVE.slice(
        this.discoveryCursor,
        this.discoveryCursor + batchSize
      )
        .filter((item) => isNotExpiredForCurrentDate(item.deadlineDate))
        .map((item) =>
          enrichCatalogItemWithMetadata(
            {
              ...item,
              sourceType: trigger === 'manual' ? 'On-Demand Check' : 'Scheduled Crawl',
              discoveredAt: nowIso,
              lastVerifiedAt: nowIso,
            },
            nowIso
          )
        );

      for (const item of slice) {
        if (!this.indexedCatalog.some((existing) => existing.opportunityId === item.opportunityId)) {
          this.indexedCatalog = [item, ...this.indexedCatalog];
          newlyDiscovered.push(item);
        }
      }
      this.discoveryCursor += batchSize;
    }

    if (trigger === 'scheduled' || trigger === 'webhook') {
      void globalInstitutionDb.runCrawlRefresh();
    }

    this.lastCrawlAt = now.toISOString();
    this.nextScheduledCrawlAt = new Date(now.getTime() + CRAWL_INTERVAL_MS).toISOString();
    this.crawlCycleCount += 1;
    this.lastTrigger = trigger;

    return {
      newlyDiscovered,
      catalog: this.indexedCatalog,
      schedule: this.getScheduleStatus(),
    };
  }
}

export const radarCrawlWorker = new RadarCrawlWorker();

function isBlockedHostname(hostname) {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  if (/^10\./.test(lower) || /^192\.168\./.test(lower) || /^169\.254\./.test(lower)) {
    return true;
  }
  const match172 = lower.match(/^172\.(\d+)\./);
  if (match172) {
    const octet = Number(match172[1]);
    if (octet >= 16 && octet <= 31) return true;
  }
  return false;
}

function sanitizeHeaderValue(raw) {
  return String(raw ?? '').replace(/[\r\n]+/g, ' ').trim();
}

function escapeHtml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildDigestMimeEmail(payload) {
  const to = sanitizeHeaderValue(payload.recipientEmail);
  const subject = sanitizeHeaderValue(payload.subject || 'Golden Future — Matched Opportunities');
  const highlights = Array.isArray(payload.highlights) ? payload.highlights : [];

  const textLines = [
    `Hi ${sanitizeHeaderValue(payload.studentName || 'Student')},`,
    '',
    payload.summary || 'Here are your latest matched opportunities.',
    '',
    ...highlights.map((h, i) => {
      const score = Number(h.matchScore) > 0 ? ` (${h.matchScore}% fit)` : '';
      const portal = /^https?:\/\//i.test(String(h.sourceUrl || '')) ? ` — ${h.sourceUrl}` : '';
      return `${i + 1}. ${h.organization} — ${h.title}${score} | Due: ${h.deadlineDate}${portal}`;
    }),
    '',
    'Always confirm final eligibility, intake dates, and deadlines on the official portal before submitting.',
    '— Golden Future',
  ];

  const rowsHtml = highlights
    .map((h) => {
      const safeOrg = escapeHtml(h.organization || 'Organization');
      const safeTitle = escapeHtml(h.title || 'Opportunity');
      const safeDue = escapeHtml(h.deadlineDate || 'Rolling');
      const scoreText = Number(h.matchScore) > 0 ? `${Math.round(Number(h.matchScore))}% fit` : 'Matched';
      const safeUrl = /^https?:\/\//i.test(String(h.sourceUrl || '')) ? escapeHtml(h.sourceUrl) : '';
      const linkHtml = safeUrl
        ? `<a href="${safeUrl}" style="color:#4338ca;text-decoration:none;font-weight:600;">Official Portal &rarr;</a>`
        : '';
      return `<tr>
        <td style="padding:12px 14px;border-bottom:1px solid #e2e8f0;">
          <div style="font-size:12px;color:#475569;font-weight:600;">${safeOrg} &middot; Due ${safeDue}</div>
          <div style="font-size:14px;color:#0f172a;font-weight:600;margin-top:2px;">${safeTitle}</div>
        </td>
        <td style="padding:12px 14px;border-bottom:1px solid #e2e8f0;text-align:right;white-space:nowrap;">
          <div style="font-size:13px;font-weight:700;color:#047857;">${escapeHtml(scoreText)}</div>
          <div style="margin-top:4px;font-size:12px;">${linkHtml}</div>
        </td>
      </tr>`;
    })
    .join('');

  const htmlBody = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <div style="max-width:620px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="padding:20px 24px;border-bottom:1px solid #e2e8f0;background:#ffffff;">
        <div style="font-size:12px;font-weight:700;color:#4338ca;letter-spacing:0.04em;text-transform:uppercase;">Golden Future</div>
        <h2 style="margin:6px 0 0;font-size:18px;color:#0f172a;">${escapeHtml(subject)}</h2>
        <p style="margin:8px 0 0;font-size:14px;line-height:1.5;color:#475569;">${escapeHtml(payload.summary || '')}</p>
      </div>
      <table style="width:100%;border-collapse:collapse;">
        ${rowsHtml || '<tr><td style="padding:16px 24px;font-size:13px;color:#64748b;">Check your Opportunity Feed for full details.</td></tr>'}
      </table>
      <div style="padding:14px 24px;background:#f8fafc;font-size:12px;color:#64748b;line-height:1.5;">
        Verify exact eligibility cutoffs and submission rules on each official portal before applying.
      </div>
    </div>
  </body>
</html>`;

  const wrapBase64 = (str) =>
    (Buffer.from(str, 'utf8').toString('base64').match(/.{1,76}/g) || []).join('\r\n');

  const boundary = `gf_boundary_${Date.now().toString(36)}`;
  const rawMime = [
    `To: ${to}`,
    `Subject: =?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(textLines.join('\r\n')),
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(htmlBody),
    '',
    `--${boundary}--`,
  ].join('\r\n');

  return {
    rawBase64Url: Buffer.from(rawMime, 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, ''),
    text: textLines.join('\n'),
    html: htmlBody,
  };
}

async function sendViaGmailApi(payload, gmailAccessToken) {
  const { rawBase64Url } = buildDigestMimeEmail(payload);
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${gmailAccessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw: rawBase64Url }),
  });

  if (res.ok) {
    const data = await res.json().catch(() => ({}));
    return {
      ok: true,
      status: 'sent',
      provider: 'gmail',
      messageId: data.id || null,
      providerMessage: `Email delivered to ${payload.recipientEmail} via Gmail.`,
    };
  }

  const errText = await res.text().catch(() => '');
  return {
    ok: false,
    httpStatus: res.status,
    error:
      res.status === 401 || res.status === 403
        ? 'Gmail sending permission expired or was not granted. Click "Connect Gmail" in Alert Center to renew access.'
        : `Gmail delivery failed (HTTP ${res.status}): ${errText.slice(0, 180)}`,
  };
}

export async function dispatchEmailWebhook(payload, options = {}) {
  const gmailAccessToken =
    typeof options.gmailAccessToken === 'string' ? options.gmailAccessToken.trim() : '';

  if (gmailAccessToken) {
    const gmailResult = await sendViaGmailApi(payload, gmailAccessToken);
    if (gmailResult.ok) {
      return gmailResult;
    }
    // If Gmail failed and no server relay fallback exists, report auth/error honestly
    const hasServerFallback =
      Boolean(process.env.EMAIL_DISPATCH_WEBHOOK_URL?.trim()) ||
      Boolean(process.env.RESEND_API_KEY?.trim());
    if (!hasServerFallback) {
      return {
        status: gmailResult.httpStatus === 401 || gmailResult.httpStatus === 403 ? 'auth_required' : 'failed',
        provider: 'gmail',
        error: gmailResult.error,
        providerMessage: gmailResult.error,
      };
    }
  }

  const webhookUrl = process.env.EMAIL_DISPATCH_WEBHOOK_URL?.trim();
  if (webhookUrl) {
    let parsedUrl;
    try {
      parsedUrl = new URL(webhookUrl);
    } catch {
      throw new Error('Configured EMAIL_DISPATCH_WEBHOOK_URL is not a valid URL.');
    }

    if (parsedUrl.protocol !== 'https:' || isBlockedHostname(parsedUrl.hostname)) {
      throw new Error('EMAIL_DISPATCH_WEBHOOK_URL must use a public HTTPS endpoint.');
    }

    const response = await fetch(parsedUrl.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'radar.alert_digest',
        timestamp: new Date().toISOString(),
        ...payload,
      }),
    });

    if (!response.ok) {
      throw new Error(`Email webhook returned HTTP ${response.status}`);
    }

    return {
      status: 'sent',
      provider: 'webhook',
      providerMessage: `Delivered alert digest to ${payload.recipientEmail} via configured email relay.`,
    };
  }

  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    const { text, html } = buildDigestMimeEmail(payload);
    const fromEmail =
      process.env.RESEND_FROM_EMAIL?.trim() || 'Golden Future <onboarding@resend.dev>';
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [payload.recipientEmail],
        subject: sanitizeHeaderValue(payload.subject || 'Golden Future — Matched Opportunities'),
        html,
        text,
      }),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Resend email delivery returned HTTP ${res.status}: ${errBody.slice(0, 160)}`);
    }
    return {
      status: 'sent',
      provider: 'resend',
      providerMessage: `Delivered alert digest to ${payload.recipientEmail} via Resend.`,
    };
  }

  return {
    status: 'not_configured',
    provider: 'none',
    error:
      'Connect Gmail in Alert Center (one click) to send emails directly to your inbox, or set RESEND_API_KEY / EMAIL_DISPATCH_WEBHOOK_URL for unattended server relay.',
    providerMessage:
      'Waiting for Gmail connection (or server RESEND_API_KEY / EMAIL_DISPATCH_WEBHOOK_URL) to deliver to your inbox.',
  };
}
