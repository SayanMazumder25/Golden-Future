import { enrichCatalogItemWithMetadata } from '../models/opportunityCatalog.js';

const urlVerificationCache = new Map();
const URL_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

function looksLikeLoginOrErrorUrl(rawUrl) {
  const lower = rawUrl.toLowerCase();
  return (
    lower.includes('/login') ||
    lower.includes('/signin') ||
    lower.includes('/auth/') ||
    lower.includes('error404') ||
    lower.includes('/404') ||
    lower.includes('not-found')
  );
}

export async function verifyLivePortalUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!/^https:\/\//i.test(trimmed)) return '';

  const cached = urlVerificationCache.get(trimmed);
  if (cached && Date.now() - cached.ts < URL_CACHE_TTL_MS) {
    return cached.ok ? cached.finalUrl : '';
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(trimmed, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; GoldenFutureBot/1.0)',
        Accept: 'text/html,application/xhtml+xml,application/json',
      },
    });
    const ok = res.ok && !looksLikeLoginOrErrorUrl(res.url || trimmed);
    const finalUrl = ok ? (res.url || trimmed).slice(0, 500) : '';
    urlVerificationCache.set(trimmed, { ok, finalUrl, ts: Date.now() });
    return finalUrl;
  } catch {
    urlVerificationCache.set(trimmed, { ok: false, finalUrl: '', ts: Date.now() });
    return '';
  } finally {
    clearTimeout(timeout);
  }
}

function isEngineeringOrStudentRole(title) {
  const t = title.toLowerCase();
  const positive =
    t.includes('intern') ||
    t.includes('university grad') ||
    t.includes('new grad') ||
    t.includes('early career') ||
    t.includes('software') ||
    t.includes('engineer') ||
    t.includes('machine learning') ||
    t.includes('deep learning') ||
    t.includes('research') ||
    t.includes('scientist') ||
    t.includes('developer') ||
    t.includes('backend') ||
    t.includes('frontend') ||
    t.includes('full stack') ||
    t.includes('full-stack') ||
    t.includes('data') ||
    t.includes('ai ') ||
    t.includes('ml ');
  const excludeSalesOps =
    t.includes('account executive') ||
    t.includes('recruiter') ||
    t.includes('counsel') ||
    t.includes('payroll') ||
    t.includes('hr ') ||
    t.includes('sales ') ||
    t.includes('marketing');
  return positive && !excludeSalesOps;
}

function inferSkillsAndDomains(title) {
  const t = title.toLowerCase();
  const isIntern =
    t.includes('intern') || t.includes('co-op') || t.includes('fellow') || t.includes('apprentice');

  const domains = [];
  const skills = [];

  if (t.includes('ai') || t.includes('ml') || t.includes('machine learning') || t.includes('research') || t.includes('llm')) {
    domains.push('Artificial Intelligence', 'Machine Learning');
    skills.push('Python', 'PyTorch', 'Algorithms', 'Machine Learning');
  }
  if (t.includes('backend') || t.includes('distributed') || t.includes('infrastructure') || t.includes('systems') || t.includes('platform')) {
    domains.push('Distributed Systems', 'Backend Infrastructure');
    skills.push('Go', 'Java', 'Python', 'Distributed Systems', 'SQL');
  }
  if (t.includes('frontend') || t.includes('full stack') || t.includes('full-stack') || t.includes('product')) {
    domains.push('Full-Stack Engineering');
    skills.push('JavaScript', 'Vue 3', 'Node.js', 'SQL');
  }
  if (t.includes('data')) {
    domains.push('Data Engineering');
    skills.push('Python', 'SQL', 'Spark');
  }
  if (domains.length === 0) {
    domains.push('Software Engineering', 'Cloud Systems');
    skills.push('Python', 'Java', 'C++', 'Algorithms', 'SQL');
  }

  return {
    domainTags: Array.from(new Set(domains)).slice(0, 4),
    requiredSkills: Array.from(new Set(skills)).slice(0, 6),
    category: isIntern ? 'Internship' : 'Job',
  };
}

function scoreLiveRolePriority(title, location) {
  const t = title.toLowerCase();
  const l = location.toLowerCase();
  let score = 0;
  if (t.includes('intern')) score += 40;
  if (t.includes('new grad') || t.includes('university grad') || t.includes('early career')) score += 35;
  if (l.includes('india') || l.includes('bengaluru') || l.includes('hyderabad') || l.includes('bangalore')) score += 25;
  if (t.includes('software engineer') || t.includes('machine learning') || t.includes('ai')) score += 15;
  return score;
}

const GREENHOUSE_BOARDS = [
  { board: 'razorpaysoftwareprivatelimited', organization: 'Razorpay', defaultRegion: 'Bengaluru, India' },
  { board: 'stripe', organization: 'Stripe', defaultRegion: 'San Francisco / Bengaluru / Dublin' },
  { board: 'databricks', organization: 'Databricks', defaultRegion: 'San Francisco / Bengaluru / Amsterdam' },
  { board: 'anthropic', organization: 'Anthropic', defaultRegion: 'San Francisco / New York, USA' },
  { board: 'cloudflare', organization: 'Cloudflare', defaultRegion: 'Austin / Lisbon / Remote' },
  { board: 'figma', organization: 'Figma', defaultRegion: 'San Francisco / New York, USA' },
  { board: 'scaleai', organization: 'Scale AI', defaultRegion: 'San Francisco / New York / London' },
];

const ASHBY_BOARDS = [
  { board: 'openai', organization: 'OpenAI', defaultRegion: 'San Francisco, USA' },
  { board: 'cohere', organization: 'Cohere', defaultRegion: 'Toronto / London / San Francisco' },
  { board: 'linear', organization: 'Linear', defaultRegion: 'Remote (Global / US / EU)' },
];

async function fetchGreenhouseBoard(cfg) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(`https://boards-api.greenhouse.io/v1/boards/${cfg.board}/jobs`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = await res.json();
    const jobs = Array.isArray(data.jobs) ? data.jobs : [];
    const verifiedNow = new Date().toISOString();

    const filtered = jobs
      .filter((j) => j.title && j.absolute_url && isEngineeringOrStudentRole(j.title))
      .sort((a, b) => {
        const scoreB = scoreLiveRolePriority(b.title ?? '', b.location?.name ?? '');
        const scoreA = scoreLiveRolePriority(a.title ?? '', a.location?.name ?? '');
        return scoreB - scoreA;
      })
      .slice(0, 3);

    return filtered.map((j) => {
      const title = String(j.title).trim().slice(0, 180);
      const location = String(j.location?.name || cfg.defaultRegion).slice(0, 120);
      const inferred = inferSkillsAndDomains(title);
      return enrichCatalogItemWithMetadata(
        {
          opportunityId: `live-gh-${cfg.board}-${j.id ?? Math.random().toString(36).slice(2, 8)}`,
          title,
          organization: cfg.organization,
          category: inferred.category,
          location,
          domainTags: inferred.domainTags,
          requiredSkills: inferred.requiredSkills,
          deadlineDate: 'Open Now (Live)',
          windowStatus: 'Open',
          deadlineConfidence: 'Rolling Window',
          sourceUrl: String(j.absolute_url).slice(0, 500),
          sourceType: 'Scheduled Crawl',
          description: `Live open requisition verified directly from ${cfg.organization}'s official careers board (${location}).`,
          discoveredAt: j.updated_at ? new Date(j.updated_at).toISOString() : verifiedNow,
          lastVerifiedAt: verifiedNow,
        },
        verifiedNow
      );
    });
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchAshbyBoard(cfg) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(`https://api.ashbyhq.com/posting-api/job-board/${cfg.board}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = await res.json();
    const jobs = Array.isArray(data.jobs) ? data.jobs : [];
    const verifiedNow = new Date().toISOString();

    const filtered = jobs
      .filter(
        (j) =>
          j.isListed !== false &&
          j.title &&
          j.jobUrl &&
          isEngineeringOrStudentRole(j.title)
      )
      .sort((a, b) => {
        const scoreB = scoreLiveRolePriority(b.title ?? '', b.location ?? '');
        const scoreA = scoreLiveRolePriority(a.title ?? '', a.location ?? '');
        return scoreB - scoreA;
      })
      .slice(0, 2);

    return filtered.map((j) => {
      const title = String(j.title).trim().slice(0, 180);
      const location = String(j.location || cfg.defaultRegion).slice(0, 120);
      const inferred = inferSkillsAndDomains(title);
      return enrichCatalogItemWithMetadata(
        {
          opportunityId: `live-ashby-${cfg.board}-${j.id ?? Math.random().toString(36).slice(2, 8)}`,
          title,
          organization: cfg.organization,
          category: inferred.category,
          location,
          domainTags: inferred.domainTags,
          requiredSkills: inferred.requiredSkills,
          deadlineDate: 'Open Now (Live)',
          windowStatus: 'Open',
          deadlineConfidence: 'Rolling Window',
          sourceUrl: String(j.jobUrl).slice(0, 500),
          sourceType: 'Scheduled Crawl',
          description: `Live open requisition verified directly from ${cfg.organization}'s official careers board (${location}).`,
          discoveredAt: j.publishedAt ? new Date(j.publishedAt).toISOString() : verifiedNow,
          lastVerifiedAt: verifiedNow,
        },
        verifiedNow
      );
    });
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

let liveBoardsCache = null;
const LIVE_BOARDS_TTL_MS = 30 * 60 * 1000;

export async function fetchLiveOpenOpportunities(forceRefresh = false) {
  if (
    !forceRefresh &&
    liveBoardsCache &&
    Date.now() - liveBoardsCache.ts < LIVE_BOARDS_TTL_MS
  ) {
    return liveBoardsCache.items;
  }

  const settled = await Promise.all([
    ...GREENHOUSE_BOARDS.map((b) => fetchGreenhouseBoard(b)),
    ...ASHBY_BOARDS.map((b) => fetchAshbyBoard(b)),
  ]);

  const items = settled.flat();
  if (items.length > 0) {
    liveBoardsCache = { ts: Date.now(), items };
  }
  return items;
}

export function isNotExpiredForCurrentDate(deadlineDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deadlineDate)) {
    return true;
  }
  const todayIso = new Date().toISOString().slice(0, 10);
  return deadlineDate >= todayIso;
}

export async function refreshAndVerifyCatalog(curatedItems, { forceRefresh = false } = {}) {
  const activeCurated = curatedItems.filter((item) =>
    isNotExpiredForCurrentDate(item.deadlineDate)
  );

  const liveRoles = await fetchLiveOpenOpportunities(forceRefresh);
  const verifiedCurated = [];
  const verifiedNow = new Date().toISOString();

  for (let i = 0; i < activeCurated.length; i += 6) {
    const batch = activeCurated.slice(i, i + 6);
    const verifiedBatch = await Promise.all(
      batch.map(async (item) => {
        if (!item.sourceUrl) {
          return enrichCatalogItemWithMetadata(item, verifiedNow);
        }
        const verifiedUrl = await verifyLivePortalUrl(item.sourceUrl);
        return enrichCatalogItemWithMetadata(
          {
            ...item,
            sourceUrl: verifiedUrl,
            lastVerifiedAt: verifiedNow,
          },
          verifiedNow
        );
      })
    );
    verifiedCurated.push(...verifiedBatch);
  }

  const seenIds = new Set();
  const combined = [];

  for (const role of liveRoles) {
    if (!seenIds.has(role.opportunityId)) {
      seenIds.add(role.opportunityId);
      combined.push(enrichCatalogItemWithMetadata(role, verifiedNow));
    }
  }
  for (const item of verifiedCurated) {
    if (!seenIds.has(item.opportunityId)) {
      seenIds.add(item.opportunityId);
      combined.push(item);
    }
  }

  return combined;
}
