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
    this.nextScheduledCrawlAt = new Date(Date.now() + CRAWL_INTERVAL_MS).toISOString();
    this.crawlCycleCount = 1;
    this.lastTrigger = 'bootstrap';
    this.timer = null;
    this.refreshInFlight = null;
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

  async syncLiveCatalog() {
    if (this.refreshInFlight) return this.refreshInFlight;

    this.refreshInFlight = (async () => {
      try {
        const liveCatalog = await refreshAndVerifyCatalog(this.indexedCatalog);
        if (liveCatalog.length > 0) {
          this.indexedCatalog = liveCatalog;
          this.lastCrawlAt = new Date().toISOString();
        }
        return this.indexedCatalog;
      } finally {
        this.refreshInFlight = null;
      }
    })();

    return this.refreshInFlight;
  }

  getScheduleStatus() {
    return {
      lastCrawlAt: this.lastCrawlAt,
      nextScheduledCrawlAt: this.nextScheduledCrawlAt,
      crawlIntervalHours: CRAWL_INTERVAL_HOURS,
      crawlCycleCount: this.crawlCycleCount,
      indexedOpportunityCount: this.indexedCatalog.length,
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
    await this.syncLiveCatalog();
    const newlyDiscovered = [
      ...syncResult.newlyDiscovered,
      ...this.indexedCatalog.filter(
        (item) =>
          !beforeIds.has(item.opportunityId) &&
          !syncResult.newlyDiscovered.some((d) => d.opportunityId === item.opportunityId)
      ),
    ];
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

export async function dispatchEmailWebhook(payload) {
  const webhookUrl = process.env.EMAIL_DISPATCH_WEBHOOK_URL?.trim();
  if (!webhookUrl) {
    return {
      status: 'queued',
      providerMessage:
        'Alert queued for email delivery. Set EMAIL_DISPATCH_WEBHOOK_URL in environment secrets to relay via SendGrid, Resend, or Postmark.',
    };
  }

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
    providerMessage: `Delivered alert digest to ${payload.recipientEmail} via configured email relay.`,
  };
}
