import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { dispatchEmailWebhook, radarCrawlWorker } from './crawlWorker.js';
import { sanitizeStringArray, sanitizeTrackList } from '../models/opportunityCatalog.js';
import {
  redactSensitiveResumePii,
  scoreOpportunitiesWithGemini,
} from '../services/geminiService.js';
import { isNotExpiredForCurrentDate } from '../services/liveOpportunityCrawler.js';

const STATE_DIR = path.resolve(process.cwd(), 'server', 'data');
const STATE_FILE = path.join(STATE_DIR, 'digest-cron-state.json');
const BEAT_INTERVAL_MS = 30 * 1000;

function getStateEncryptionKey() {
  const seed =
    process.env.DIGEST_STATE_KEY?.trim() ||
    process.env.RADAR_CRON_SECRET?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    '';
  if (!seed || seed === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return crypto
    .createHash('sha256')
    .update(`golden-future-digest-state::${seed}`, 'utf8')
    .digest();
}

function encryptJsonPayload(plainObj, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(plainObj), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return JSON.stringify(
    {
      enc: 'aes-256-gcm-v1',
      iv: iv.toString('base64'),
      tag: authTag.toString('base64'),
      data: encrypted.toString('base64'),
    },
    null,
    2
  );
}

function decryptJsonPayload(raw, key) {
  const outer = JSON.parse(raw);
  if (outer?.enc === 'aes-256-gcm-v1') {
    if (!key) {
      throw new Error('Missing server encryption key for stored digest state.');
    }
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(outer.iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(outer.tag, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(outer.data, 'base64')),
      decipher.final(),
    ]);
    return JSON.parse(decrypted.toString('utf8'));
  }
  return outer;
}

function safeTimeZone(tz) {
  const candidate = typeof tz === 'string' ? tz.trim() : '';
  if (candidate) {
    try {
      Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date());
      return candidate;
    } catch {
      // Fallback below
    }
  }
  return 'Asia/Kolkata';
}

function getLocalClockParts(date, timeZone) {
  const tz = safeTimeZone(timeZone);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const map = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }
  const hour = Number(map.hour === '24' ? '0' : map.hour) || 0;
  const minute = Number(map.minute) || 0;
  const dateKey = `${map.year}-${map.month}-${map.day}`;
  return {
    dateKey,
    hour,
    minute,
    totalMinutes: hour * 60 + minute,
    timeZone: tz,
  };
}

function formatTimeHHMM(hour, minute) {
  const hh = String(Math.max(0, Math.min(23, Number(hour) || 0))).padStart(2, '0');
  const mm = String(Math.max(0, Math.min(59, Number(minute) || 0))).padStart(2, '0');
  return `${hh}:${mm}`;
}

function buildCronExpression(hour, minute) {
  const h = Math.max(0, Math.min(23, Number(hour) || 0));
  const m = Math.max(0, Math.min(59, Number(minute) || 0));
  return `${m} ${h} * * *`;
}

function computeNextRunDescription(sub) {
  if (!sub || !sub.enabled) {
    return 'Paused';
  }
  const nowParts = getLocalClockParts(new Date(), sub.timezone);
  const targetMinutes = sub.hour * 60 + sub.minute;
  const hhmm = formatTimeHHMM(sub.hour, sub.minute);
  const alreadyHandledToday =
    sub.lastRunDate === nowParts.dateKey ||
    (sub.registeredDate === nowParts.dateKey &&
      sub.registeredMinutes >= targetMinutes &&
      !sub.allowSameDayCatchUp);

  if (!alreadyHandledToday && nowParts.totalMinutes < targetMinutes) {
    return `Today at ${hhmm} (${nowParts.timeZone})`;
  }
  if (!alreadyHandledToday && nowParts.totalMinutes >= targetMinutes) {
    return `Pending today (${hhmm} ${nowParts.timeZone})`;
  }
  return `Tomorrow at ${hhmm} (${nowParts.timeZone})`;
}

class DailyDigestCronWorker {
  constructor() {
    this.subscriptions = new Map();
    this.timer = null;
    this.runningTick = false;
    this.loadState();
  }

  loadState() {
    try {
      if (!fs.existsSync(STATE_FILE)) return;
      const raw = fs.readFileSync(STATE_FILE, 'utf8');
      const parsed = decryptJsonPayload(raw, getStateEncryptionKey());
      if (Array.isArray(parsed?.subscriptions)) {
        for (const sub of parsed.subscriptions) {
          if (sub && sub.studentKey) {
            this.subscriptions.set(sub.studentKey, sub);
          }
        }
      }
    } catch (err) {
      console.error('Digest cron state load skipped:', err?.message || err);
    }
  }

  saveState() {
    try {
      if (this.subscriptions.size === 0) {
        if (fs.existsSync(STATE_FILE)) {
          fs.unlinkSync(STATE_FILE);
        }
        return;
      }
      const key = getStateEncryptionKey();
      if (!key) {
        // Do not write unencrypted student schedules to disk if no server secret key is available
        return;
      }
      fs.mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
      const payload = {
        updatedAt: new Date().toISOString(),
        subscriptions: Array.from(this.subscriptions.values()),
      };
      fs.writeFileSync(STATE_FILE, encryptJsonPayload(payload, key), {
        encoding: 'utf8',
        mode: 0o600,
      });
    } catch (err) {
      console.error('Digest cron state save skipped:', err?.message || err);
    }
  }

  start() {
    if (this.timer) return;
    radarCrawlWorker.onNewDiscoveries((items) => {
      void this.handleCrawlDiscoveries(items);
    });
    this.timer = setInterval(() => {
      void this.beatTick();
    }, BEAT_INTERVAL_MS);
    this.timer.unref();
    setTimeout(() => {
      void this.beatTick();
    }, 5000).unref();
  }

  resolveStudentKey(studentId, recipientEmail) {
    const id = typeof studentId === 'string' ? studentId.trim().slice(0, 128) : '';
    const email = typeof recipientEmail === 'string' ? recipientEmail.trim().toLowerCase().slice(0, 200) : '';
    if (id && id !== 'guest') return `uid:${id}`;
    if (email && email.includes('@')) return `email:${email}`;
    return null;
  }

  upsertSubscription(input) {
    const recipientEmail =
      typeof input.recipientEmail === 'string' ? input.recipientEmail.trim().slice(0, 200) : '';
    const studentKey = this.resolveStudentKey(input.studentId, recipientEmail);
    if (!studentKey) {
      throw new Error('Add a valid student email before configuring the 06:00 AM digest schedule.');
    }

    const prev = this.subscriptions.get(studentKey);
    const timezone = safeTimeZone(input.timezone || prev?.timezone);
    const nowParts = getLocalClockParts(new Date(), timezone);

    const hour = Number.isFinite(Number(input.hour))
      ? Math.max(0, Math.min(23, Math.round(Number(input.hour))))
      : prev?.hour ?? 6;
    const minute = Number.isFinite(Number(input.minute))
      ? Math.max(0, Math.min(59, Math.round(Number(input.minute))))
      : prev?.minute ?? 0;
    const minFitScore = Number.isFinite(Number(input.minFitScore))
      ? Math.max(40, Math.min(95, Math.round(Number(input.minFitScore))))
      : prev?.minFitScore ?? 70;
    const openOnly = input.openOnly !== undefined ? Boolean(input.openOnly) : prev?.openOnly ?? true;
    const enabled = input.enabled !== undefined ? Boolean(input.enabled) : prev?.enabled ?? true;

    const rawProfile = input.profile ?? prev?.profile ?? {};
    const profile = {
      degreeYear: typeof rawProfile.degreeYear === 'string' ? rawProfile.degreeYear.slice(0, 120) : '',
      university: typeof rawProfile.university === 'string' ? rawProfile.university.slice(0, 160) : '',
      gpa: typeof rawProfile.gpa === 'string' ? rawProfile.gpa.slice(0, 40) : '',
      academicHighlights: sanitizeStringArray(rawProfile.academicHighlights, 15, 220).map((h) =>
        redactSensitiveResumePii(h)
      ),
      domains: sanitizeStringArray(rawProfile.domains, 15, 100),
      skills: sanitizeStringArray(rawProfile.skills, 40, 80),
      resumeSummary:
        typeof rawProfile.resumeSummary === 'string'
          ? redactSensitiveResumePii(rawProfile.resumeSummary.slice(0, 2000))
          : '',
      targetTracks: sanitizeTrackList(rawProfile.targetTracks),
    };

    const scoredById = { ...(prev?.scoredById || {}) };
    if (Array.isArray(input.scoredOpportunities)) {
      for (const opp of input.scoredOpportunities) {
        if (opp && opp.opportunityId && Number(opp.matchScore) > 0) {
          scoredById[opp.opportunityId] = {
            matchScore: Math.max(0, Math.min(100, Math.round(Number(opp.matchScore) || 0))),
            matchExplanation: String(opp.matchExplanation ?? '').slice(0, 400),
          };
        }
      }
    }

    const scheduleChanged =
      !prev || prev.hour !== hour || prev.minute !== minute || prev.timezone !== timezone;

    const next = {
      studentKey,
      studentId: typeof input.studentId === 'string' ? input.studentId.slice(0, 128) : prev?.studentId || 'guest',
      recipientEmail: recipientEmail || prev?.recipientEmail || '',
      enabled,
      hour,
      minute,
      timezone,
      minFitScore,
      openOnly,
      profile,
      scoredById,
      registeredDate: scheduleChanged ? nowParts.dateKey : prev?.registeredDate || nowParts.dateKey,
      registeredMinutes: scheduleChanged
        ? nowParts.totalMinutes
        : prev?.registeredMinutes ?? nowParts.totalMinutes,
      allowSameDayCatchUp: prev?.allowSameDayCatchUp ?? false,
      lastRunDate: prev?.lastRunDate ?? null,
      lastRunAt: prev?.lastRunAt ?? null,
      lastStatus: prev?.lastStatus ?? null,
      lastMessage: prev?.lastMessage ?? '',
      lastHighlights: prev?.lastHighlights ?? [],
      history: Array.isArray(prev?.history) ? prev.history.slice(0, 14) : [],
      updatedAt: new Date().toISOString(),
    };

    this.subscriptions.set(studentKey, next);
    this.saveState();
    return this.toPublicStatus(next);
  }

  deleteSubscription(studentId, recipientEmail) {
    let removed = 0;
    const key = this.resolveStudentKey(studentId, recipientEmail);
    if (key && this.subscriptions.delete(key)) {
      removed += 1;
    }
    const cleanEmail = typeof recipientEmail === 'string' ? recipientEmail.trim().toLowerCase() : '';
    const cleanId = typeof studentId === 'string' ? studentId.trim() : '';
    for (const [k, sub] of this.subscriptions.entries()) {
      if (
        (cleanId && cleanId !== 'guest' && sub.studentId === cleanId) ||
        (cleanEmail && sub.recipientEmail?.toLowerCase() === cleanEmail)
      ) {
        this.subscriptions.delete(k);
        removed += 1;
      }
    }
    if (removed > 0) {
      this.saveState();
    }
    return { deletedCount: removed };
  }

  getStatus(studentId, recipientEmail) {
    const key = this.resolveStudentKey(studentId, recipientEmail);
    const sub = key ? this.subscriptions.get(key) : null;
    const relayConfigured = Boolean(
      process.env.EMAIL_DISPATCH_WEBHOOK_URL?.trim() || process.env.RESEND_API_KEY?.trim()
    );
    if (!sub) {
      return {
        configured: false,
        enabled: true,
        cronExpression: '0 6 * * *',
        hour: 6,
        minute: 0,
        timezone: 'Asia/Kolkata',
        minFitScore: 70,
        openOnly: true,
        nextRunDescription: 'Today / Tomorrow at 06:00 (once profile email is synced)',
        emailRelayConfigured: relayConfigured,
        pendingAutoEmail: false,
        lastRunAt: null,
        lastStatus: null,
        lastMessage: '',
        lastHighlights: [],
        history: [],
      };
    }
    return this.toPublicStatus(sub);
  }

  toPublicStatus(sub) {
    const relayConfigured = Boolean(
      process.env.EMAIL_DISPATCH_WEBHOOK_URL?.trim() || process.env.RESEND_API_KEY?.trim()
    );
    return {
      configured: true,
      enabled: Boolean(sub.enabled),
      recipientEmail: sub.recipientEmail,
      cronExpression: buildCronExpression(sub.hour, sub.minute),
      hour: sub.hour,
      minute: sub.minute,
      timezone: sub.timezone,
      minFitScore: sub.minFitScore,
      openOnly: Boolean(sub.openOnly),
      nextRunDescription: computeNextRunDescription(sub),
      emailRelayConfigured: relayConfigured,
      pendingAutoEmail: Boolean(sub.pendingAutoEmail),
      lastRunAt: sub.lastRunAt,
      lastRunDate: sub.lastRunDate,
      lastStatus: sub.lastStatus,
      lastMessage: sub.lastMessage,
      lastHighlights: sub.lastHighlights || [],
      history: sub.history || [],
    };
  }

  async curateAndDispatchForSubscription(sub, trigger = 'cron_beat', options = {}) {
    const catalog = await radarCrawlWorker.syncLiveCatalog();
    const tracks = sanitizeTrackList(sub.profile?.targetTracks);

    let candidates = catalog
      .filter((opp) => tracks.includes(opp.category))
      .filter((opp) => isNotExpiredForCurrentDate(opp.deadlineDate));

    if (sub.openOnly) {
      candidates = candidates.filter((opp) => opp.windowStatus !== 'Upcoming');
    }

    const hasProfile =
      (sub.profile?.skills?.length ?? 0) > 0 ||
      (sub.profile?.domains?.length ?? 0) > 0 ||
      (sub.profile?.academicHighlights?.length ?? 0) > 0 ||
      (sub.profile?.resumeSummary?.trim().length ?? 0) > 0;

    const unscored = candidates.filter((opp) => !sub.scoredById?.[opp.opportunityId]);
    if (hasProfile && unscored.length > 0 && process.env.GEMINI_API_KEY) {
      try {
        const freshScores = await scoreOpportunitiesWithGemini(sub.profile, unscored);
        sub.scoredById = { ...(sub.scoredById || {}) };
        for (const s of freshScores) {
          sub.scoredById[s.opportunityId] = {
            matchScore: s.matchScore,
            matchExplanation: s.matchExplanation,
          };
        }
      } catch (err) {
        console.error('Morning digest Gemini scoring note:', err?.message || err);
      }
    }

    const enriched = candidates
      .map((opp) => {
        const cached = sub.scoredById?.[opp.opportunityId];
        return {
          opportunityId: opp.opportunityId,
          title: opp.title,
          organization: opp.organization,
          category: opp.category,
          location: opp.location,
          deadlineDate: opp.deadlineDate,
          windowStatus: opp.windowStatus,
          sourceUrl: opp.sourceUrl,
          matchScore: cached ? Number(cached.matchScore) || 0 : 0,
          matchExplanation: cached ? cached.matchExplanation : opp.description,
        };
      })
      .filter((item) => item.matchScore >= sub.minFitScore)
      .sort((a, b) => {
        const aClosing = a.windowStatus === 'Closing Soon' ? 1 : 0;
        const bClosing = b.windowStatus === 'Closing Soon' ? 1 : 0;
        if (aClosing !== bClosing) return bClosing - aClosing;
        return b.matchScore - a.matchScore;
      });

    const highlights = enriched.slice(0, 10);
    const closingCount = highlights.filter((h) => h.windowStatus === 'Closing Soon').length;

    const summary =
      highlights.length > 0
        ? `${formatTimeHHMM(sub.hour, sub.minute)} Morning Digest: ${highlights.length} available opportunities with >= ${sub.minFitScore}% resume fit (${closingCount} closing soon).`
        : `${formatTimeHHMM(sub.hour, sub.minute)} Morning Digest checked ${candidates.length} open opportunities; none met the >= ${sub.minFitScore}% resume threshold yet.`;

    let dispatchResult = {
      status: 'skipped',
      providerMessage: summary,
    };

    if (highlights.length > 0 && sub.recipientEmail && sub.recipientEmail.includes('@')) {
      dispatchResult = await dispatchEmailWebhook(
        {
          recipientEmail: sub.recipientEmail,
          studentName: 'Student',
          digestFrequency: 'daily_0600_cron',
          subject: `Golden Future — ${formatTimeHHMM(sub.hour, sub.minute)} AM Available Matches (${highlights.length})`,
          summary,
          highlights: highlights.map((h) => ({
            opportunityId: h.opportunityId,
            title: h.title,
            organization: h.organization,
            category: h.category,
            location: h.location,
            windowStatus: h.windowStatus,
            deadlineDate: h.deadlineDate,
            matchScore: h.matchScore,
            sourceUrl: h.sourceUrl,
          })),
        },
        { gmailAccessToken: options.gmailAccessToken }
      );
    }

    const now = new Date();
    const nowParts = getLocalClockParts(now, sub.timezone);
    const effectiveStatus =
      highlights.length > 0 && dispatchResult.status !== 'sent'
        ? 'pending_gmail_send'
        : dispatchResult.status;

    sub.lastRunDate = nowParts.dateKey;
    sub.lastRunAt = now.toISOString();
    sub.lastStatus = effectiveStatus;
    sub.pendingAutoEmail = highlights.length > 0 && dispatchResult.status !== 'sent';
    sub.lastMessage = dispatchResult.providerMessage || dispatchResult.error || summary;
    sub.lastHighlights = highlights;
    sub.allowSameDayCatchUp = true;
    sub.history = [
      {
        runAt: sub.lastRunAt,
        dateKey: nowParts.dateKey,
        trigger,
        status: effectiveStatus,
        matchCount: highlights.length,
        summary,
      },
      ...(sub.history || []),
    ].slice(0, 14);
    sub.updatedAt = sub.lastRunAt;

    this.subscriptions.set(sub.studentKey, sub);
    this.saveState();
    return {
      dispatchResult: {
        ...dispatchResult,
        status: dispatchResult.status,
      },
      summary,
      highlights,
      schedule: this.toPublicStatus(sub),
    };
  }

  async flushPendingAutoEmail(studentId, recipientEmail, gmailAccessToken) {
    const key = this.resolveStudentKey(studentId, recipientEmail);
    const sub = key ? this.subscriptions.get(key) : null;
    if (!sub || !sub.enabled || !sub.pendingAutoEmail) {
      return { flushed: false, schedule: sub ? this.toPublicStatus(sub) : null };
    }
    const highlights = Array.isArray(sub.lastHighlights) ? sub.lastHighlights : [];
    if (highlights.length === 0) {
      sub.pendingAutoEmail = false;
      this.subscriptions.set(sub.studentKey, sub);
      this.saveState();
      return { flushed: false, schedule: this.toPublicStatus(sub) };
    }

    const summary = `Automated Digest Delivery: ${highlights.length} available opportunities matching >= ${sub.minFitScore}% fit.`;
    const dispatchResult = await dispatchEmailWebhook(
      {
        recipientEmail: sub.recipientEmail,
        studentName: 'Student',
        digestFrequency: 'daily_0600_cron',
        subject: `Golden Future — ${formatTimeHHMM(sub.hour, sub.minute)} AM Available Matches (${highlights.length})`,
        summary,
        highlights,
      },
      { gmailAccessToken }
    );

    if (dispatchResult.status === 'sent') {
      sub.pendingAutoEmail = false;
      sub.lastStatus = 'sent';
      sub.lastMessage = dispatchResult.providerMessage;
      sub.updatedAt = new Date().toISOString();
      this.subscriptions.set(sub.studentKey, sub);
      this.saveState();
      return {
        flushed: true,
        dispatchResult,
        summary,
        highlights,
        schedule: this.toPublicStatus(sub),
      };
    }

    return {
      flushed: false,
      dispatchResult,
      schedule: this.toPublicStatus(sub),
    };
  }

  async handleCrawlDiscoveries(newItems) {
    if (!Array.isArray(newItems) || newItems.length === 0) return;
    for (const sub of this.subscriptions.values()) {
      if (!sub.enabled || !sub.recipientEmail) continue;
      const tracks = sanitizeTrackList(sub.profile?.targetTracks);
      const relevant = newItems.filter(
        (item) => tracks.includes(item.category) && item.windowStatus !== 'Upcoming'
      );
      if (relevant.length === 0) continue;

      let scored = relevant.map((opp) => ({
        opportunityId: opp.opportunityId,
        title: opp.title,
        organization: opp.organization,
        category: opp.category,
        location: opp.location,
        deadlineDate: opp.deadlineDate,
        windowStatus: opp.windowStatus,
        sourceUrl: opp.sourceUrl,
        matchScore: 72,
        matchExplanation: opp.description,
      }));

      if (process.env.GEMINI_API_KEY && (sub.profile?.skills?.length ?? 0) > 0) {
        try {
          const fresh = await scoreOpportunitiesWithGemini(sub.profile, relevant);
          const map = new Map(fresh.map((s) => [s.opportunityId, s]));
          scored = relevant.map((opp) => {
            const hit = map.get(opp.opportunityId);
            return {
              opportunityId: opp.opportunityId,
              title: opp.title,
              organization: opp.organization,
              category: opp.category,
              location: opp.location,
              deadlineDate: opp.deadlineDate,
              windowStatus: opp.windowStatus,
              sourceUrl: opp.sourceUrl,
              matchScore: hit ? Number(hit.matchScore) || 0 : 72,
              matchExplanation: hit?.matchExplanation || opp.description,
            };
          });
        } catch {
          // Keep fallback match score so 6h crawl notification never drops
        }
      }

      const qualified = scored.filter((item) => item.matchScore >= sub.minFitScore);
      if (qualified.length === 0) continue;

      const summary = `6-Hour Crawl Alert: ${qualified.length} newly discovered opportunity match${qualified.length === 1 ? '' : 'es'} surfaced for your profile.`;
      const dispatchResult = await dispatchEmailWebhook({
        recipientEmail: sub.recipientEmail,
        studentName: 'Student',
        digestFrequency: 'crawl_6h_discovery',
        subject: `Golden Future — ${qualified.length} New Opportunities Found`,
        summary,
        highlights: qualified.slice(0, 8),
      });

      const merged = [
        ...qualified,
        ...(sub.lastHighlights || []).filter(
          (prev) => !qualified.some((q) => q.opportunityId === prev.opportunityId)
        ),
      ].slice(0, 10);

      sub.lastHighlights = merged;
      sub.pendingAutoEmail = dispatchResult.status !== 'sent';
      sub.lastStatus = dispatchResult.status === 'sent' ? 'sent' : 'pending_gmail_send';
      sub.lastMessage = dispatchResult.providerMessage || summary;
      sub.updatedAt = new Date().toISOString();
      this.subscriptions.set(sub.studentKey, sub);
      this.saveState();
    }
  }

  async runNowForStudent(studentId, recipientEmail, options = {}) {
    const key = this.resolveStudentKey(studentId, recipientEmail);
    const sub = key ? this.subscriptions.get(key) : null;
    if (!sub) {
      throw new Error('Save your profile & email notification preferences first so the 06:00 AM digest knows your resume.');
    }
    return this.curateAndDispatchForSubscription(sub, 'manual_run', options);
  }

  async runDueSubscriptions(forceAll = false) {
    const results = [];
    for (const sub of this.subscriptions.values()) {
      if (!sub.enabled || !sub.recipientEmail) continue;
      const nowParts = getLocalClockParts(new Date(), sub.timezone);
      const targetMinutes = sub.hour * 60 + sub.minute;
      const registeredAfterWindowToday =
        sub.registeredDate === nowParts.dateKey &&
        sub.registeredMinutes >= targetMinutes &&
        !sub.allowSameDayCatchUp;

      const isDue =
        forceAll ||
        (sub.lastRunDate !== nowParts.dateKey &&
          !registeredAfterWindowToday &&
          nowParts.totalMinutes >= targetMinutes);

      if (isDue) {
        try {
          const outcome = await this.curateAndDispatchForSubscription(
            sub,
            forceAll ? 'cron_webhook' : 'cron_beat'
          );
          results.push({
            studentKey: sub.studentKey,
            status: outcome.dispatchResult.status,
            matchCount: outcome.highlights.length,
          });
        } catch (err) {
          results.push({
            studentKey: sub.studentKey,
            status: 'error',
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }
    return results;
  }

  async beatTick() {
    if (this.runningTick) return;
    this.runningTick = true;
    try {
      await this.runDueSubscriptions(false);
    } catch (err) {
      console.error('Daily digest beat tick error:', err?.message || err);
    } finally {
      this.runningTick = false;
    }
  }
}

export const dailyDigestWorker = new DailyDigestCronWorker();
