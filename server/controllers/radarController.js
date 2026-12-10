import crypto from 'node:crypto';
import { radarCrawlWorker } from '../jobs/crawlWorker.js';
import { globalInstitutionDb } from '../models/globalInstitutionDb.js';
import { sanitizeStringArray, sanitizeTrackList } from '../models/opportunityCatalog.js';
import {
  discoverCustomOpportunityWithGemini,
  scoreOpportunitiesWithGemini,
  toHumanAiError,
} from '../services/geminiService.js';
import { verifyLivePortalUrl } from '../services/liveOpportunityCrawler.js';

export function getHealth(_req, res) {
  res.json({ ok: true, schedule: radarCrawlWorker.getScheduleStatus() });
}

export async function getRadarCatalog(_req, res) {
  const opportunities = await radarCrawlWorker.syncLiveCatalog();
  res.json({
    opportunities,
    schedule: radarCrawlWorker.getScheduleStatus(),
  });
}

export async function searchInstitutions(req, res) {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 120) : '';
    const country = typeof req.query.country === 'string' ? req.query.country.slice(0, 60) : '';
    const rawType = typeof req.query.type === 'string' ? req.query.type : 'all';
    const entityType =
      rawType === 'university' || rawType === 'company' ? rawType : 'all';
    const result = await globalInstitutionDb.search(q, country, entityType);
    res.json({
      ...result,
      stats: globalInstitutionDb.getStats(),
    });
  } catch (error) {
    res.status(500).json({ error: toHumanAiError(error) });
  }
}

export async function checkNowAndScore(req, res) {
  try {
    const body = req.body ?? {};
    const runCrawl = body.runCrawl !== false;
    const rawProfile = body.profile ?? {};

    const profile = {
      degreeYear: typeof rawProfile.degreeYear === 'string' ? rawProfile.degreeYear.slice(0, 120) : '',
      university: typeof rawProfile.university === 'string' ? rawProfile.university.slice(0, 160) : '',
      gpa: typeof rawProfile.gpa === 'string' ? rawProfile.gpa.slice(0, 40) : '',
      academicHighlights: sanitizeStringArray(rawProfile.academicHighlights, 15, 220),
      domains: sanitizeStringArray(rawProfile.domains, 15, 100),
      skills: sanitizeStringArray(rawProfile.skills, 40, 80),
      resumeSummary: typeof rawProfile.resumeSummary === 'string' ? rawProfile.resumeSummary.slice(0, 2000) : '',
      targetTracks: sanitizeTrackList(rawProfile.targetTracks),
    };

    const cycleResult = runCrawl
      ? await radarCrawlWorker.runCycleAsync('manual')
      : {
          newlyDiscovered: [],
          catalog: await radarCrawlWorker.syncLiveCatalog(),
          schedule: radarCrawlWorker.getScheduleStatus(),
        };

    const targetOpportunities = cycleResult.catalog.filter((opp) =>
      profile.targetTracks.includes(opp.category)
    );

    const hasProfileContext =
      profile.skills.length > 0 ||
      profile.domains.length > 0 ||
      profile.academicHighlights.length > 0 ||
      profile.resumeSummary.trim().length > 0;

    if (!hasProfileContext) {
      res.status(400).json({
        error:
          'Add your resume or skills on the Profile & Resume page first so we can score opportunities against your background.',
      });
      return;
    }

    const scores = await scoreOpportunitiesWithGemini(profile, targetOpportunities);
    const scoreMap = new Map(scores.map((s) => [s.opportunityId, s]));

    const matchedOpportunities = targetOpportunities.map((opp) => {
      const score = scoreMap.get(opp.opportunityId);
      const matchScore = score?.matchScore ?? 60;
      const hardEligibilityScore = score?.hardEligibilityScore ?? matchScore;
      const softAlignmentScore = score?.softAlignmentScore ?? matchScore;
      return {
        ...opp,
        matchScore,
        hardEligibilityScore,
        softAlignmentScore,
        eligibilityStatus: score?.eligibilityStatus ?? 'Conditional / Verify Cutoff',
        eligibilityNotes: score?.eligibilityNotes ?? opp.eligibilityRequirements ?? '',
        recommendationBand: score?.recommendationBand ?? 'Stretch / Reach',
        trackRubricLabel: score?.trackRubricLabel ?? opp.trackRubricLabel,
        matchExplanation:
          score?.matchExplanation ??
          `Matched against your ${opp.category} track and technical stack.`,
        matchedSkills: score?.matchedSkills ?? [],
        missingSkills: score?.missingSkills ?? [],
      };
    });

    res.json({
      matchedOpportunities,
      newlyDiscoveredIds: cycleResult.newlyDiscovered.map((d) => d.opportunityId),
      schedule: cycleResult.schedule,
    });
  } catch (error) {
    res.status(500).json({ error: toHumanAiError(error) });
  }
}

export async function discoverCustomOpportunity(req, res) {
  try {
    const body = req.body ?? {};
    const query = typeof body.query === 'string' ? body.query.trim().slice(0, 180) : '';
    if (!query) {
      res.status(400).json({ error: 'Enter a university, Master’s program, or company role to evaluate.' });
      return;
    }

    const preferredCategory = ['Internship', "Master's", 'Job'].includes(body.preferredCategory)
      ? body.preferredCategory
      : undefined;

    const rawProfile = body.profile ?? {};
    const skills = sanitizeStringArray(rawProfile.skills, 40, 80);
    const domains = sanitizeStringArray(rawProfile.domains, 15, 100);
    const academicHighlights = sanitizeStringArray(rawProfile.academicHighlights, 15, 220);
    const resumeSummary =
      typeof rawProfile.resumeSummary === 'string' ? rawProfile.resumeSummary.slice(0, 2000) : '';

    if (
      skills.length === 0 &&
      domains.length === 0 &&
      academicHighlights.length === 0 &&
      !resumeSummary.trim()
    ) {
      res.status(400).json({
        error:
          'Please upload a resume or add your skills on the Profile & Resume page before discovering and scoring custom programs.',
      });
      return;
    }

    const preferredLocation =
      typeof body.preferredLocation === 'string'
        ? body.preferredLocation.trim().slice(0, 100)
        : '';

    const [dbLookup, discovered] = await Promise.all([
      globalInstitutionDb.search(query, preferredLocation, 'all').catch(() => null),
      discoverCustomOpportunityWithGemini({
        query,
        preferredCategory,
        preferredLocation,
        profile: {
          degreeYear: typeof rawProfile.degreeYear === 'string' ? rawProfile.degreeYear.slice(0, 120) : '',
          university: typeof rawProfile.university === 'string' ? rawProfile.university.slice(0, 160) : '',
          gpa: typeof rawProfile.gpa === 'string' ? rawProfile.gpa.slice(0, 40) : '',
          academicHighlights,
          domains,
          skills,
          resumeSummary,
        },
      }),
    ]);

    const verifiedHit = dbLookup?.institutions?.[0];
    const rawCandidateUrl = discovered.sourceUrl || verifiedHit?.homepageUrl || '';
    let verifiedSourceUrl = rawCandidateUrl ? await verifyLivePortalUrl(rawCandidateUrl) : '';
    if (!verifiedSourceUrl && verifiedHit?.homepageUrl && verifiedHit.homepageUrl !== rawCandidateUrl) {
      verifiedSourceUrl = await verifyLivePortalUrl(verifiedHit.homepageUrl);
    }

    res.json({
      opportunity: {
        ...discovered,
        sourceUrl: verifiedSourceUrl,
        sourceType: 'On-Demand Check',
        discoveredAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    res.status(500).json({ error: toHumanAiError(error) });
  }
}

export async function triggerScheduledCrawl(req, res) {
  const expectedSecret = process.env.RADAR_CRON_SECRET?.trim();
  if (expectedSecret) {
    const provided = req.header('x-radar-cron-secret') ?? '';
    const a = Buffer.from(expectedSecret);
    const b = Buffer.from(provided);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: 'Unauthorized scheduled crawl trigger.' });
      return;
    }
  }
  const result = await radarCrawlWorker.runCycleAsync('webhook');
  res.json({
    ok: true,
    newlyDiscoveredCount: result.newlyDiscovered.length,
    schedule: result.schedule,
  });
}
