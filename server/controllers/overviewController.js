import { globalInstitutionDb } from '../models/globalInstitutionDb.js';
import { sanitizeStringArray, sanitizeTrackList } from '../models/opportunityCatalog.js';
import { generateComprehensiveOverviewWithGemini, toHumanAiError } from '../services/geminiService.js';
import { verifyLivePortalUrl } from '../services/liveOpportunityCrawler.js';

export async function generateOverview(req, res) {
  try {
    const body = req.body ?? {};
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
          'Please upload a resume or add your skills on the Profile & Resume page first to generate your comprehensive overview.',
      });
      return;
    }

    const preferredRegions = sanitizeStringArray(body.preferredRegions, 10, 80);
    const mastersLocations = sanitizeStringArray(body.mastersLocations, 10, 80);
    const internshipLocations = sanitizeStringArray(body.internshipLocations, 10, 80);
    const jobLocations = sanitizeStringArray(body.jobLocations, 10, 80);
    const internshipHostTypes = sanitizeStringArray(body.internshipHostTypes, 6, 80);
    const customFocusNote =
      typeof body.customFocusNote === 'string' ? body.customFocusNote.trim().slice(0, 400) : '';

    const overview = await generateComprehensiveOverviewWithGemini({
      profile: {
        name: typeof rawProfile.name === 'string' ? rawProfile.name.slice(0, 120) : 'Student',
        degreeYear: typeof rawProfile.degreeYear === 'string' ? rawProfile.degreeYear.slice(0, 120) : '',
        university: typeof rawProfile.university === 'string' ? rawProfile.university.slice(0, 160) : '',
        gpa: typeof rawProfile.gpa === 'string' ? rawProfile.gpa.slice(0, 40) : '',
        academicHighlights,
        domains,
        skills,
        resumeSummary,
        targetTracks: sanitizeTrackList(rawProfile.targetTracks),
      },
      preferredRegions:
        preferredRegions.length > 0
          ? preferredRegions
          : ['India', 'North America', 'Germany & EU', 'UK & Switzerland', 'Asia-Pacific'],
      mastersLocations,
      internshipLocations,
      jobLocations,
      internshipHostTypes,
      customFocusNote,
    });

    const resolveVerifiedCaseUrl = async (org, rawUrl) => {
      const direct = rawUrl ? await verifyLivePortalUrl(rawUrl) : '';
      if (direct) return direct;
      const dbMatch = await globalInstitutionDb.search(org, undefined, 'all').catch(() => null);
      const candidate = dbMatch?.institutions?.[0]?.homepageUrl ?? '';
      return candidate ? await verifyLivePortalUrl(candidate) : '';
    };

    const [verifiedMasters, verifiedJobs] = await Promise.all([
      Promise.all(
        overview.mastersCases.map(async (c) => ({
          ...c,
          portalUrl: await resolveVerifiedCaseUrl(c.organization, c.portalUrl),
        }))
      ),
      Promise.all(
        overview.jobAndInternshipCases.map(async (c) => ({
          ...c,
          portalUrl: await resolveVerifiedCaseUrl(c.organization, c.portalUrl),
        }))
      ),
    ]);

    res.json({
      overview: {
        ...overview,
        mastersCases: verifiedMasters,
        jobAndInternshipCases: verifiedJobs,
      },
    });
  } catch (error) {
    res.status(500).json({ error: toHumanAiError(error) });
  }
}
