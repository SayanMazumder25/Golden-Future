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

export const TRACK_RUBRICS = {
  "Master's": {
    label: "Master's Admissions Rubric",
    focus: 'Degree relevance, CGPA/percentage cutoffs, theoretical/math ECTS, GATE/GRE/English scores & research/LORs',
  },
  Internship: {
    label: 'Internship Execution Rubric',
    focus: 'Active enrollment & graduation window, hands-on project execution, coding/DSA & core stack velocity',
  },
  Job: {
    label: 'Full-Time Hiring Rubric',
    focus: 'Degree completion & regional work authorization, production system/architecture impact & core stack depth',
  },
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

export function inferDeadlineConfidence(opp) {
  if (opp?.deadlineConfidence) return opp.deadlineConfidence;
  if (!opp) return 'Confirmed Date';
  if (opp.windowStatus === 'Upcoming') return 'Upcoming Cycle';
  const rawDate = String(opp.deadlineDate || '').trim();
  if (opp.windowStatus === 'Rolling' || /rolling|open now/i.test(rawDate)) {
    return 'Rolling Window';
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    return 'Confirmed Date';
  }
  return 'Rolling Window';
}

export function inferEligibilityRequirements(opp) {
  if (opp?.eligibilityRequirements) return opp.eligibilityRequirements;
  const text = `${opp?.title || ''} ${opp?.organization || ''} ${opp?.description || opp?.matchExplanation || ''} ${opp?.location || ''}`.toLowerCase();

  if (opp?.category === "Master's") {
    if (text.includes('gate') || text.includes('iisc') || text.includes('iit ') || text.includes('ccmt') || text.includes('nit ')) {
      if (text.includes('non-gate') || text.includes('pgee')) {
        return 'B.Tech/B.E. CS or allied degree · IIIT PGEE exam & interview · Institute CGPA cutoff';
      }
      return '4-yr B.Tech/B.E. (or M.Sc) · Valid GATE CS/DA score (where required) · Institute CGPA cutoff';
    }
    if (text.includes('germany') || text.includes('dresden') || text.includes('tum') || text.includes('rwth') || text.includes('saarland')) {
      return 'Recognized B.Sc/B.Tech · CS/Math ECTS module check · German grade equivalent & IELTS/TOEFL';
    }
    return 'Relevant Bachelor’s degree · GPA & prerequisite coursework check · Official test/language proof';
  }

  if (opp?.category === 'Internship') {
    if (text.includes('research') || text.includes('fellowship') || text.includes('surge') || text.includes('iit') || text.includes('iisc') || text.includes('iiit')) {
      return 'Enrolled pre-final/final-year undergrad or Master’s student · Strong CGPA · Faculty/lab fit';
    }
    return 'Enrolled degree student (2027/2028 grad) · Cohort window availability · Regional work auth';
  }

  return 'Graduating degree / 0–2 yrs exp · Valid regional work authorization · Production CS & coding bar';
}

export function inferEstimatedSalary(opp) {
  if (!opp || opp.category === "Master's") return '';
  if (typeof opp.estimatedSalary === 'string' && opp.estimatedSalary.trim()) {
    return opp.estimatedSalary.trim();
  }
  const text = `${opp.organization || ''} ${opp.title || ''} ${opp.location || ''}`.toLowerCase();
  const isIntern = opp.category === 'Internship' || text.includes('intern') || text.includes('fellow');
  const isIndia =
    text.includes('india') ||
    text.includes('bengaluru') ||
    text.includes('bangalore') ||
    text.includes('hyderabad') ||
    text.includes('chennai') ||
    text.includes('mumbai') ||
    text.includes('delhi') ||
    text.includes('pune') ||
    text.includes('noida') ||
    text.includes('kanpur');
  const isEuOrUk =
    text.includes('germany') ||
    text.includes('berlin') ||
    text.includes('munich') ||
    text.includes('dresden') ||
    text.includes('cologne') ||
    text.includes('paris') ||
    text.includes('france') ||
    text.includes('amsterdam') ||
    text.includes('netherlands') ||
    text.includes('dublin') ||
    text.includes('ireland') ||
    text.includes('lisbon') ||
    text.includes('london') ||
    text.includes('uk') ||
    text.includes('zurich');

  const isFrontier =
    text.includes('openai') ||
    text.includes('anthropic') ||
    text.includes('deepmind') ||
    text.includes('stripe') ||
    text.includes('databricks') ||
    text.includes('scale ai') ||
    text.includes('figma');
  const isTier1Tech =
    text.includes('google') ||
    text.includes('microsoft') ||
    text.includes('nvidia') ||
    text.includes('amazon') ||
    text.includes('atlassian') ||
    text.includes('cohere') ||
    text.includes('linear') ||
    text.includes('cloudflare') ||
    text.includes('mistral') ||
    text.includes('hugging face') ||
    text.includes('razorpay') ||
    text.includes('flipkart') ||
    text.includes('sarvam');
  const isAcademic =
    text.includes('iit') ||
    text.includes('nit') ||
    text.includes('iiit') ||
    text.includes('iisc') ||
    text.includes('university') ||
    text.includes('research fellowship');

  if (isIntern) {
    if (isIndia) {
      if (isAcademic) return 'Est. ₹8,000 – ₹20,000 / mo stipend';
      if (
        isFrontier ||
        text.includes('google') ||
        text.includes('microsoft') ||
        text.includes('amazon') ||
        text.includes('atlassian')
      ) {
        return 'Est. ₹1.0L – ₹1.4L / mo stipend';
      }
      if (isTier1Tech) return 'Est. ₹55,000 – ₹1.0L / mo stipend';
      return 'Est. ₹30,000 – ₹65,000 / mo stipend';
    }
    if (isEuOrUk) {
      if (text.includes('london') || text.includes('uk')) return 'Est. £4,500 – £6,500 / mo';
      return 'Est. €2,600 – €4,800 / mo';
    }
    if (isFrontier) return 'Est. $8,800 – $11,500 / mo (+ housing)';
    if (isTier1Tech) return 'Est. $7,200 – $9,500 / mo';
    return 'Est. $5,500 – $8,000 / mo';
  }

  if (isIndia) {
    if (
      isFrontier ||
      text.includes('google') ||
      text.includes('atlassian') ||
      text.includes('databricks') ||
      text.includes('stripe')
    ) {
      return 'Est. ₹32L – ₹52L / yr (total comp)';
    }
    if (isTier1Tech) return 'Est. ₹24L – ₹40L / yr (total comp)';
    return 'Est. ₹14L – ₹26L / yr (total comp)';
  }
  if (isEuOrUk) {
    if (text.includes('london') || text.includes('uk')) return 'Est. £80k – £130k / yr';
    return 'Est. €65k – €105k / yr';
  }
  if (isFrontier) return 'Est. $195k – $295k / yr (+ equity)';
  if (isTier1Tech) return 'Est. $155k – $220k / yr (+ equity)';
  return 'Est. $120k – $175k / yr';
}

export function estimateSalaryAnnualUsdRank(opp) {
  if (!opp || opp.category === "Master's") return -1;
  const label = inferEstimatedSalary(opp);
  if (!label) return -1;
  const primarySegment = label.split('·')[0] || label;
  const isMonthly = /\/\s*mo/i.test(primarySegment);
  const matches = [...primarySegment.matchAll(/([$€£₹])\s*([\d,.]+)\s*([kKlL]?)/g)];
  if (matches.length === 0) return 0;

  const usdValues = matches.map((m) => {
    const sym = m[1];
    const num = Number(String(m[2]).replace(/,/g, '')) || 0;
    const unit = (m[3] || '').toLowerCase();
    let val = num;
    if (unit === 'k') val *= 1000;
    else if (unit === 'l') val *= 100000;
    if (isMonthly) val *= 12;
    if (sym === '₹') return val / 84;
    if (sym === '€') return val * 1.08;
    if (sym === '£') return val * 1.27;
    return val;
  });

  const avg = usdValues.reduce((a, b) => a + b, 0) / usdValues.length;
  return Math.round(avg);
}

export function deriveHardEligibilityFromProfile(profile, opp) {
  const hasGpa = Boolean((profile?.gpa || '').trim());
  const hasDegree = Boolean((profile?.degreeYear || '').trim());
  const text = `${opp?.title || ''} ${opp?.organization || ''} ${opp?.location || ''}`.toLowerCase();
  let hard = 64;
  if (hasDegree) hard += 14;
  if (hasGpa) hard += 12;

  const missingGates = [];
  if (!hasDegree) missingGates.push('graduation year / degree');
  if (!hasGpa) missingGates.push('GPA / percentage standing');

  if (opp?.category === "Master's") {
    const highlightsText = (profile?.academicHighlights || []).join(' ').toLowerCase();
    const mentionsTests =
      highlightsText.includes('gate') ||
      highlightsText.includes('gre') ||
      highlightsText.includes('ielts') ||
      highlightsText.includes('toefl');
    if (text.includes('gate') || text.includes('iisc') || text.includes('iit')) {
      if (!mentionsTests) missingGates.push('GATE CS/DA score');
      else hard += 6;
    }
    if (text.includes('germany') || text.includes('usa') || text.includes('zurich') || text.includes('uk')) {
      if (!mentionsTests) missingGates.push('English/GRE & ECTS check');
      else hard += 6;
    }
  }

  const clamped = Math.max(35, Math.min(95, hard));
  const status =
    clamped >= 78 && missingGates.length === 0
      ? 'Likely Eligible'
      : clamped >= 54
      ? 'Conditional / Verify Cutoff'
      : 'Eligibility Gap';

  const note =
    missingGates.length > 0
      ? `${inferEligibilityRequirements(opp)} — Verify ${missingGates.join(' & ')} on official portal.`
      : `${inferEligibilityRequirements(opp)} — Degree & GPA details present; verify final intake cutoff on portal.`;

  return {
    hardEligibilityScore: clamped,
    eligibilityStatus: status,
    eligibilityNotes: note,
  };
}

export function inferRecommendationBand(matchScore, eligibilityStatus, explicitBand) {
  if (
    explicitBand === 'Strong Fit / Target' ||
    explicitBand === 'Stretch / Reach' ||
    explicitBand === 'Bridge Gaps First'
  ) {
    return explicitBand;
  }
  if (eligibilityStatus === 'Eligibility Gap') return 'Bridge Gaps First';
  if (matchScore >= 73) return 'Strong Fit / Target';
  if (matchScore >= 55) return 'Stretch / Reach';
  return 'Bridge Gaps First';
}

export function catalogItemToUnscoredOpportunity(opp, studentId) {
  const rubric = TRACK_RUBRICS[opp.category] || TRACK_RUBRICS.Job;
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
    deadlineConfidence: inferDeadlineConfidence(opp),
    lastVerifiedAt: opp.lastVerifiedAt || opp.discoveredAt || null,
    trackRubricLabel: opp.trackRubricLabel || rubric.label,
    eligibilityRequirements: inferEligibilityRequirements(opp),
    estimatedSalary:
      opp.category === 'Internship' || opp.category === 'Job'
        ? inferEstimatedSalary(opp)
        : '',
    eligibilityStatus: 'Conditional / Verify Cutoff',
    eligibilityNotes: inferEligibilityRequirements(opp),
    recommendationBand: 'Stretch / Reach',
    hardEligibilityScore: 0,
    softAlignmentScore: 0,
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

  const rubric = TRACK_RUBRICS[opp.category] || TRACK_RUBRICS.Job;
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

  const softAlignmentScore = Math.max(
    22,
    Math.min(
      95,
      Math.round(28 + skillRatio * 48 + Math.min(domainMatches * 6, 12) + evidencePoints - Math.round(selectivityPenalty / 2))
    )
  );
  const hardMeta = deriveHardEligibilityFromProfile(profile, opp);
  const rawScore = Math.round(softAlignmentScore * 0.6 + hardMeta.hardEligibilityScore * 0.4 - Math.round(selectivityPenalty / 3));
  const matchScore = Math.max(18, Math.min(92, rawScore));

  const matchedLabel =
    matchedSkills.length > 0
      ? `Matches ${matchedSkills.slice(0, 3).join(', ')}`
      : `Overlaps with ${opp.domainTags?.[0] ?? opp.category}`;
  const gapLabel =
    missingSkills.length > 0
      ? `Gaps to close: ${missingSkills.slice(0, 2).join(', ')}.`
      : 'Core listed skills covered; hard gates & selectivity determine final cut.';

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
    deadlineConfidence: inferDeadlineConfidence(opp),
    lastVerifiedAt: opp.lastVerifiedAt || opp.discoveredAt || null,
    trackRubricLabel: opp.trackRubricLabel || rubric.label,
    eligibilityRequirements: inferEligibilityRequirements(opp),
    estimatedSalary:
      opp.category === 'Internship' || opp.category === 'Job'
        ? inferEstimatedSalary(opp)
        : '',
    hardEligibilityScore: hardMeta.hardEligibilityScore,
    softAlignmentScore,
    eligibilityStatus: hardMeta.eligibilityStatus,
    eligibilityNotes: hardMeta.eligibilityNotes,
    recommendationBand: inferRecommendationBand(matchScore, hardMeta.eligibilityStatus),
    sourceUrl: opp.sourceUrl,
    sourceType: opp.sourceType,
    matchScore,
    matchExplanation: `${rubric.label}: ${matchedLabel}. ${gapLabel}`,
    matchedSkills,
    missingSkills,
    userStatus: 'new',
  };
}

export function enrichOpportunityViewModel(opp, profile, catalogMeta) {
  const rubric = TRACK_RUBRICS[opp.category] || TRACK_RUBRICS.Job;
  const hasProfile = hasStudentProfileData(profile);
  const resolvedSalary =
    opp.category === 'Internship' || opp.category === 'Job'
      ? opp.estimatedSalary || catalogMeta?.estimatedSalary || inferEstimatedSalary(opp)
      : '';
  const mergedBase = {
    ...opp,
    deadlineConfidence:
      opp.deadlineConfidence || catalogMeta?.deadlineConfidence || inferDeadlineConfidence(opp),
    lastVerifiedAt:
      opp.lastVerifiedAt || catalogMeta?.lastVerifiedAt || catalogMeta?.discoveredAt || opp.discoveredAt || null,
    trackRubricLabel: opp.trackRubricLabel || catalogMeta?.trackRubricLabel || rubric.label,
    eligibilityRequirements:
      opp.eligibilityRequirements || catalogMeta?.eligibilityRequirements || inferEligibilityRequirements(opp),
    estimatedSalary: resolvedSalary,
  };

  if (!hasProfile || !(Number(opp.matchScore) > 0)) {
    return {
      ...mergedBase,
      hardEligibilityScore: opp.hardEligibilityScore || 0,
      softAlignmentScore: opp.softAlignmentScore || 0,
      eligibilityStatus: opp.eligibilityStatus || 'Conditional / Verify Cutoff',
      eligibilityNotes: opp.eligibilityNotes || mergedBase.eligibilityRequirements,
      recommendationBand: opp.recommendationBand || 'Stretch / Reach',
    };
  }

  const hardMeta =
    Number(opp.hardEligibilityScore) > 0 && opp.eligibilityNotes
      ? {
          hardEligibilityScore: opp.hardEligibilityScore,
          eligibilityStatus: opp.eligibilityStatus || 'Conditional / Verify Cutoff',
          eligibilityNotes: opp.eligibilityNotes,
        }
      : deriveHardEligibilityFromProfile(profile, mergedBase);

  const softAlignmentScore =
    Number(opp.softAlignmentScore) > 0 ? opp.softAlignmentScore : Number(opp.matchScore) || 0;

  return {
    ...mergedBase,
    hardEligibilityScore: hardMeta.hardEligibilityScore,
    softAlignmentScore,
    eligibilityStatus: opp.eligibilityStatus || hardMeta.eligibilityStatus,
    eligibilityNotes: opp.eligibilityNotes || hardMeta.eligibilityNotes,
    recommendationBand: inferRecommendationBand(
      Number(opp.matchScore) || 0,
      opp.eligibilityStatus || hardMeta.eligibilityStatus,
      opp.recommendationBand
    ),
  };
}
