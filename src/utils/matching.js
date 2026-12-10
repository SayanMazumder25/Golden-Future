export const EMPTY_STUDENT_PROFILE = {
  uid: 'guest',
  name: '',
  email: '',
  degreeYear: '',
  university: '',
  gpa: '',
  academicHighlights: [],
  domains: [],
  skills: [],
  resumeSummary: '',
  resumeFileName: '',
  targetTracks: ['Internship', "Master's", 'Job'],
  notifyInApp: true,
  notifyBrowser: false,
  notifyEmail: true,
  emailDigestFrequency: 'daily',
  autoFillFromResume: true,
};

export function hasStudentProfileData(profile) {
  if (!profile) return false;
  return (
    (profile.skills?.length ?? 0) > 0 ||
    (profile.domains?.length ?? 0) > 0 ||
    (profile.academicHighlights?.length ?? 0) > 0 ||
    (profile.resumeSummary ?? '').trim().length > 0
  );
}

export function catalogItemToUnscoredOpportunity(opp, studentId) {
  return {
    studentId,
    opportunityId: opp.opportunityId,
    title: opp.title,
    organization: opp.organization,
    category: opp.category,
    location: opp.location,
    domainTags: opp.domainTags,
    requiredSkills: opp.requiredSkills,
    deadlineDate: opp.deadlineDate,
    windowStatus: opp.windowStatus,
    sourceUrl: opp.sourceUrl,
    sourceType: opp.sourceType,
    matchScore: 0,
    matchExplanation: opp.description,
    matchedSkills: [],
    missingSkills: [],
    userStatus: 'new',
  };
}

function getSelectivityPenalty(opp) {
  const text = `${opp.organization} ${opp.title}`.toLowerCase();
  if (
    text.includes('stanford') ||
    text.includes('carnegie mellon') ||
    text.includes('eth zurich') ||
    text.includes('deepmind') ||
    text.includes('anthropic') ||
    text.includes('openai') ||
    text.includes('jane street') ||
    text.includes('iisc') ||
    text.includes('imperial') ||
    text.includes('mit ')
  ) {
    return 18;
  }
  if (
    text.includes('google') ||
    text.includes('nvidia') ||
    text.includes('stripe') ||
    text.includes('databricks') ||
    text.includes('microsoft') ||
    text.includes('iit bombay') ||
    text.includes('iit madras') ||
    text.includes('iit delhi') ||
    text.includes('tum') ||
    text.includes('goldman')
  ) {
    return 10;
  }
  return 2;
}

export function computeBaselineMatch(profile, opp, studentId) {
  if (!hasStudentProfileData(profile)) {
    return catalogItemToUnscoredOpportunity(opp, studentId);
  }

  const studentSkillsLower = new Set((profile.skills || []).map((s) => s.toLowerCase()));
  const studentDomainsLower = new Set((profile.domains || []).map((d) => d.toLowerCase()));

  const matchedSkills = (opp.requiredSkills || []).filter((req) =>
    studentSkillsLower.has(req.toLowerCase())
  );
  const missingSkills = (opp.requiredSkills || []).filter(
    (req) => !studentSkillsLower.has(req.toLowerCase())
  );

  const skillRatio =
    (opp.requiredSkills?.length ?? 0) > 0
      ? matchedSkills.length / opp.requiredSkills.length
      : 0.4;
  const domainMatches = (opp.domainTags || []).filter((tag) =>
    studentDomainsLower.has(tag.toLowerCase())
  ).length;

  const evidencePoints =
    Math.min((profile.academicHighlights?.length ?? 0) * 3, 10) +
    ((profile.resumeSummary ?? '').trim().length >= 120 ? 4 : 0);
  const selectivityPenalty = getSelectivityPenalty(opp);

  const rawScore = Math.round(
    24 + skillRatio * 46 + Math.min(domainMatches * 6, 12) + evidencePoints - selectivityPenalty
  );
  const matchScore = Math.max(18, Math.min(92, rawScore));

  const matchedLabel =
    matchedSkills.length > 0
      ? `Matches ${matchedSkills.slice(0, 3).join(', ')}`
      : `Overlaps with ${opp.domainTags?.[0] ?? opp.category}`;
  const gapLabel =
    missingSkills.length > 0
      ? `Key gaps: ${missingSkills.slice(0, 2).join(', ')}.`
      : 'Core listed prerequisites covered; selectivity & proof determine cut.';

  return {
    studentId,
    opportunityId: opp.opportunityId,
    title: opp.title,
    organization: opp.organization,
    category: opp.category,
    location: opp.location,
    domainTags: opp.domainTags,
    requiredSkills: opp.requiredSkills,
    deadlineDate: opp.deadlineDate,
    windowStatus: opp.windowStatus,
    sourceUrl: opp.sourceUrl,
    sourceType: opp.sourceType,
    matchScore,
    matchExplanation: `${matchedLabel}. ${gapLabel}`,
    matchedSkills,
    missingSkills,
    userStatus: 'new',
  };
}
