import { ALLOWED_TRACKS, sanitizeStringArray } from '../models/opportunityCatalog.js';
import { runFitCheckWithGemini, toHumanAiError } from '../services/geminiService.js';

export async function runFitCheck(req, res) {
  try {
    const body = req.body ?? {};
    const targetName = typeof body.targetName === 'string' ? body.targetName.trim().slice(0, 200) : '';
    const targetType = ALLOWED_TRACKS.includes(body.targetType)
      ? body.targetType
      : "Master's";
    const requirementsContext =
      typeof body.requirementsContext === 'string' ? body.requirementsContext.trim().slice(0, 1200) : '';

    if (!targetName) {
      res.status(400).json({ error: "Please enter a target university, Master's program, or job role." });
      return;
    }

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
          'Please upload a resume or add your skills on the Profile & Resume page before running a Fit Check.',
      });
      return;
    }

    const preferredLocation =
      typeof body.preferredLocation === 'string'
        ? body.preferredLocation.trim().slice(0, 100)
        : '';

    const rawInst = body.institutionContext;
    const institutionContext =
      rawInst && typeof rawInst === 'object'
        ? {
            name: typeof rawInst.name === 'string' ? rawInst.name.slice(0, 180) : undefined,
            entityType:
              rawInst.entityType === 'company' ||
              rawInst.entityType === 'university' ||
              rawInst.entityType === 'research_lab'
                ? rawInst.entityType
                : undefined,
            country: typeof rawInst.country === 'string' ? rawInst.country.slice(0, 80) : undefined,
            city: typeof rawInst.city === 'string' ? rawInst.city.slice(0, 80) : undefined,
            description:
              typeof rawInst.description === 'string' ? rawInst.description.slice(0, 200) : undefined,
            researchTier:
              typeof rawInst.researchTier === 'string' ? rawInst.researchTier : undefined,
            worksCount: Number(rawInst.worksCount) || 0,
            citedByCount: Number(rawInst.citedByCount) || 0,
          }
        : undefined;

    const report = await runFitCheckWithGemini({
      profile: {
        name: typeof rawProfile.name === 'string' ? rawProfile.name.slice(0, 120) : 'Student',
        degreeYear: typeof rawProfile.degreeYear === 'string' ? rawProfile.degreeYear.slice(0, 120) : '',
        university: typeof rawProfile.university === 'string' ? rawProfile.university.slice(0, 160) : '',
        gpa: typeof rawProfile.gpa === 'string' ? rawProfile.gpa.slice(0, 40) : '',
        academicHighlights,
        domains,
        skills,
        resumeSummary,
      },
      targetName,
      targetType,
      requirementsContext,
      preferredLocation,
      institutionContext,
    });

    res.json({
      report: {
        targetName,
        targetType,
        ...report,
      },
    });
  } catch (error) {
    res.status(500).json({ error: toHumanAiError(error) });
  }
}
