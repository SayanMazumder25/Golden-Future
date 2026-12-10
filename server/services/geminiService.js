import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const GEMINI_MODEL = 'gemini-3.5-flash-lite';

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'AI service key is not configured. Add GEMINI_API_KEY in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function toHumanAiError(error) {
  const raw = error instanceof Error ? error.message : String(error);

  let parsedMessage = raw;
  let statusCode;
  try {
    const outer = JSON.parse(raw);
    if (outer?.error?.message) {
      parsedMessage = outer.error.message;
      statusCode = outer.error.code;
    } else if (outer?.message) {
      parsedMessage = outer.message;
      statusCode = outer.code;
    }
  } catch {
    // Keep raw message if not JSON
  }

  const lower = parsedMessage.toLowerCase();
  if (
    statusCode === 503 ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded')
  ) {
    return 'The AI service is temporarily busy due to high demand. Please wait a few seconds and try again.';
  }
  if (statusCode === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return 'The AI request limit was reached for now. Please wait a moment before trying again.';
  }
  if (
    statusCode === 403 ||
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid')
  ) {
    return 'The AI service key is missing or invalid. Please check GEMINI_API_KEY in Settings > Secrets.';
  }
  if (lower.includes('unexpected token') || lower.includes('json')) {
    return 'We could not read the extracted structure cleanly. Please try again.';
  }
  return parsedMessage;
}

async function withRetry(operation, maxAttempts = 3) {
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
      const isTransient =
        msg.includes('503') ||
        msg.includes('unavailable') ||
        msg.includes('high demand') ||
        msg.includes('timeout') ||
        msg.includes('econnreset');
      if (!isTransient || attempt === maxAttempts) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 700));
    }
  }
  throw new Error(toHumanAiError(lastError));
}

function extractReadableTextFromLegacyDoc(buffer) {
  const utf8Runs = buffer
    .toString('latin1')
    .replace(/[^\x20-\x7E\r\n\t]/g, ' ')
    .replace(/\s{3,}/g, '\n')
    .trim();
  const utf16Runs = buffer
    .toString('utf16le')
    .replace(/[^\x20-\x7E\r\n\t]/g, ' ')
    .replace(/\s{3,}/g, '\n')
    .trim();
  const best = utf16Runs.length > utf8Runs.length ? utf16Runs : utf8Runs;
  return best.slice(0, 32000);
}

export async function parseResumeWithGemini(params) {
  const mammoth = (await import('mammoth')).default;
  const ai = getGeminiClient();
  const { text, fileBuffer, mimeType, fileName } = params;
  const lowerName = (fileName ?? '').toLowerCase();

  const extractionInstruction =
    'Extract structured academic and engineering profile fields from this student resume. ' +
    'Return clean, factual values grounded strictly in the resume content. ' +
    'If a field is missing, return an empty string or empty array rather than inventing details. ' +
    'Keep academicHighlights concise (max 8 bullets), domains concise (max 8 topics), and skills normalized (max 25 technical skills).';

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      name: { type: Type.STRING, description: 'Full name of the student.' },
      email: { type: Type.STRING, description: 'Email address on the resume.' },
      degreeYear: {
        type: Type.STRING,
        description: 'Degree program and graduation year, e.g. B.S. Computer Science (Class of 2027).',
      },
      university: { type: Type.STRING, description: 'University or college name.' },
      gpa: { type: Type.STRING, description: 'GPA or academic standing if mentioned.' },
      academicHighlights: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Key coursework, publications, dean honors, or research highlights.',
      },
      domains: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Core engineering or research domains such as Machine Learning, Distributed Systems, Robotics.',
      },
      skills: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Technical stack, programming languages, frameworks, and tools.',
      },
      resumeSummary: {
        type: Type.STRING,
        description: 'A tight 2-3 sentence objective summary of the candidate profile.',
      },
    },
    required: [
      'name',
      'email',
      'degreeYear',
      'university',
      'gpa',
      'academicHighlights',
      'domains',
      'skills',
      'resumeSummary',
    ],
  };

  let contents;

  if (fileBuffer && (mimeType === 'application/pdf' || lowerName.endsWith('.pdf'))) {
    contents = {
      parts: [
        {
          inlineData: {
            mimeType: 'application/pdf',
            data: fileBuffer.toString('base64'),
          },
        },
        {
          text: `${extractionInstruction}\nSource file: ${fileName ?? 'resume.pdf'}`,
        },
      ],
    };
  } else if (
    fileBuffer &&
    (mimeType ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      lowerName.endsWith('.docx'))
  ) {
    let extractedText = '';
    try {
      const docxResult = await mammoth.extractRawText({ buffer: fileBuffer });
      extractedText = docxResult.value?.trim() ?? '';
    } catch {
      throw new Error(
        'Could not read this Word (.docx) file. Make sure it is a valid, unencrypted .docx file or save it as PDF.'
      );
    }
    if (!extractedText) {
      throw new Error(
        'The uploaded Word (.docx) document appears to contain no selectable text (for example, scanned images only). Try exporting as PDF or pasting your resume text.'
      );
    }
    contents = `${extractionInstruction}\n\nResume Content:\n${extractedText.slice(0, 32000)}`;
  } else if (
    fileBuffer &&
    (mimeType === 'application/msword' || lowerName.endsWith('.doc'))
  ) {
    const legacyText = extractReadableTextFromLegacyDoc(fileBuffer);
    if (legacyText.length < 40) {
      throw new Error(
        'Legacy .doc binary format could not be read cleanly. Please save your Word document as .docx or .pdf, or paste the text directly.'
      );
    }
    contents = `${extractionInstruction}\n\nResume Content:\n${legacyText}`;
  } else {
    const rawText = (fileBuffer ? fileBuffer.toString('utf-8') : text ?? '').trim();
    if (!rawText) {
      throw new Error('Please upload a PDF, Word (.docx), or TXT resume, or paste your resume text.');
    }
    contents = `${extractionInstruction}\n\nResume Content:\n${rawText.slice(0, 32000)}`;
  }

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents,
      config: {
        systemInstruction:
          "You are a precise academic & technical resume parser for students applying to internships, Master's programs, and early-career engineering roles.",
        responseMimeType: 'application/json',
        responseSchema,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
      },
    })
  );

  const rawJson = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawJson);

  return {
    name: String(parsed.name ?? '').slice(0, 120),
    email: String(parsed.email ?? '').slice(0, 200),
    degreeYear: String(parsed.degreeYear ?? '').slice(0, 120),
    university: String(parsed.university ?? '').slice(0, 160),
    gpa: String(parsed.gpa ?? '').slice(0, 40),
    academicHighlights: Array.isArray(parsed.academicHighlights)
      ? parsed.academicHighlights.map((item) => String(item).slice(0, 220)).slice(0, 15)
      : [],
    domains: Array.isArray(parsed.domains)
      ? parsed.domains.map((item) => String(item).slice(0, 100)).slice(0, 15)
      : [],
    skills: Array.isArray(parsed.skills)
      ? parsed.skills.map((item) => String(item).slice(0, 80)).slice(0, 40)
      : [],
    resumeSummary: String(parsed.resumeSummary ?? '').slice(0, 2000),
  };
}

async function scoreBatchWithGemini(ai, profile, opportunities) {
  const responseSchema = {
    type: Type.ARRAY,
    items: {
      type: Type.OBJECT,
      properties: {
        opportunityId: { type: Type.STRING },
        matchScore: {
          type: Type.INTEGER,
          description:
            'Calibrated integer compatibility score from 0 to 100 enforcing transitive QS/selectivity tier consistency.',
        },
        matchExplanation: {
          type: Type.STRING,
          description:
            'Concise 1-2 sentence rationale citing concrete profile strengths, selectivity tier fit, or prerequisite gaps.',
        },
        matchedSkills: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        missingSkills: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: ['opportunityId', 'matchScore', 'matchExplanation', 'matchedSkills', 'missingSkills'],
    },
  };

  const prompt = JSON.stringify({
    studentProfile: {
      degreeYear: profile.degreeYear,
      university: profile.university,
      gpa: profile.gpa,
      academicHighlights: profile.academicHighlights.slice(0, 10),
      domains: profile.domains.slice(0, 10),
      skills: profile.skills.slice(0, 30),
      resumeSummary: profile.resumeSummary.slice(0, 1200),
      targetTracks: profile.targetTracks,
    },
    opportunities: opportunities.map((o) => ({
      opportunityId: o.opportunityId,
      title: o.title,
      organization: o.organization,
      location: o.location,
      category: o.category,
      domainTags: o.domainTags,
      requiredSkills: o.requiredSkills,
      description: o.description,
    })),
  });

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: `Evaluate and score each opportunity against this student profile:\n${prompt}`,
      config: {
        systemInstruction:
          'You are a strict, realistic international graduate admissions committee reviewer and staff engineering bar-raiser. ' +
          'Apply a HARD, EVIDENCE-FIRST SCORING RUBRIC with ZERO score inflation: ' +
          '- 83-94 (High-Probability Strong Fit): Candidate meets EVERY core skill/prerequisite AND shows verified proof (strong GPA, relevant research/publications, or direct production internships). Reserved for genuine strong matches, not generic keyword overlap. ' +
          '- 70-82 (Competitive Target): Solid skill & project alignment, realistic interview/admit probability with 1-2 minor gaps. ' +
          '- 55-69 (Reach / Stretch): Partial stack match OR ultra-selective Frontier/QS Top-20 target (<5% admit rate such as Stanford, CMU MSML, ETH Zurich, MIT, DeepMind, OpenAI, Anthropic, Jane Street, IISc Research) unless candidate proves elite differentiators (top-venue papers, 9.2+/10 or 3.85+/4.0 GPA, or top-tier internships). Good average resumes MUST score 48-68 on ultra-selective targets, NOT 80+. ' +
          '- Below 55: Missing essential prerequisites, insufficient depth, or wrong specialization. ' +
          '- Deduct points for listing a skill without project/internship/research evidence, and for missing hard prerequisites (e.g. CUDA/C++ for systems, GATE/research for IISc/IIT MTech, ECTS theory for German TU9). ' +
          'Enforce STRICT TRANSITIVE TIER CALIBRATION: ' +
          '1) If a candidate genuinely reaches >= 65 on a QS Top 20 / Frontier program (e.g. CMU MSML), then specialized QS Top 50-250 / German TU9 threshold-based programs in the same domain (e.g. TU Dresden MSc AI/ML, RWTH Aachen, Saarland, TU Delft) score higher (~12-18 points above their CMU reach score, e.g. 78-88), PROVIDED the candidate meets GPA/ECTS prerequisites. If they only score 45 at CMU, TU Dresden scores ~58-66, NOT 85+. ' +
          '2) Similarly for companies: if candidate scores 62-70 for Stripe/Google/DeepMind, aligned Tier-1 Indian/global product companies & startups in the same stack score ~74-86 when experience proves readiness. ' +
          'Never fabricate candidate credentials; reference only facts present in studentProfile.',
        responseMimeType: 'application/json',
        responseSchema,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
      },
    })
  );

  const rawJson = (response.text ?? '[]').trim();
  const parsed = JSON.parse(rawJson);
  const byId = new Map(parsed.map((item) => [item.opportunityId, item]));

  return opportunities.map((opp) => {
    const hit = byId.get(opp.opportunityId);
    if (!hit) {
      return {
        opportunityId: opp.opportunityId,
        matchScore: 55,
        matchExplanation: `Aligned with ${opp.domainTags.slice(0, 2).join(' & ')} prerequisites.`,
        matchedSkills: [],
        missingSkills: opp.requiredSkills.slice(0, 4),
      };
    }
    return {
      opportunityId: opp.opportunityId,
      matchScore: Math.max(0, Math.min(100, Math.round(Number(hit.matchScore) || 0))),
      matchExplanation: String(hit.matchExplanation ?? '').slice(0, 1000),
      matchedSkills: Array.isArray(hit.matchedSkills)
        ? hit.matchedSkills.map((s) => String(s).slice(0, 80)).slice(0, 20)
        : [],
      missingSkills: Array.isArray(hit.missingSkills)
        ? hit.missingSkills.map((s) => String(s).slice(0, 80)).slice(0, 20)
        : [],
    };
  });
}

export async function scoreOpportunitiesWithGemini(profile, opportunities) {
  if (opportunities.length === 0) return [];
  const ai = getGeminiClient();

  const CHUNK_SIZE = 15;
  const chunks = [];
  for (let i = 0; i < opportunities.length; i += CHUNK_SIZE) {
    chunks.push(opportunities.slice(i, i + CHUNK_SIZE));
  }

  const chunkResults = await Promise.all(
    chunks.map((chunk) => scoreBatchWithGemini(ai, profile, chunk))
  );
  return chunkResults.flat();
}

export async function runFitCheckWithGemini(params) {
  const ai = getGeminiClient();
  const {
    profile,
    targetName,
    targetType,
    requirementsContext,
    preferredLocation,
    institutionContext,
  } = params;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      fitScore: {
        type: Type.INTEGER,
        description: 'Structured fit score from 0 to 100 calibrated against global admissions/hiring selectivity.',
      },
      verdict: {
        type: Type.STRING,
        description: 'Short label: Strong Match, Competitive Target, Reach Program, or Bridge Gaps First.',
      },
      summary: {
        type: Type.STRING,
        description:
          '2-3 sentence candid fit assessment referencing the candidate background, target selectivity tier, and transitive standing.',
      },
      strengths: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: '3 to 5 specific resume strengths aligned with the target.',
      },
      gaps: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: '2 to 4 concrete technical, coursework, ECTS, or profile gaps to address.',
      },
      actionPlan: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: '3 to 4 actionable next steps before applying.',
      },
      peerEquivalents: {
        type: Type.ARRAY,
        description:
          '4 to 6 transitive peer, safety, and global alternatives across North America, Germany/EU (e.g. TU Dresden, TUM, RWTH Aachen), UK/Switzerland, and APAC calibrated relative to this target.',
        items: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            category: { type: Type.STRING },
            tierLabel: {
              type: Type.STRING,
              description: 'Reach (QS Top 20), Target (QS Top 25-100), or High-Probability (TU9 / Strong Fit)',
            },
            estimatedScore: { type: Type.INTEGER },
            location: { type: Type.STRING },
            rationale: { type: Type.STRING },
          },
          required: ['name', 'category', 'tierLabel', 'estimatedScore', 'location', 'rationale'],
        },
      },
    },
    required: ['fitScore', 'verdict', 'summary', 'strengths', 'gaps', 'actionPlan', 'peerEquivalents'],
  };

  const payload = JSON.stringify({
    targetName,
    targetType,
    preferredLocation: preferredLocation || 'Global',
    verifiedOrganizationFromGlobalDb: institutionContext
      ? {
          name: institutionContext.name,
          entityType: institutionContext.entityType ?? 'university',
          country: institutionContext.country,
          city: institutionContext.city,
          description: institutionContext.description,
          researchTier: institutionContext.researchTier,
          worksCount: institutionContext.worksCount,
          citedByCount: institutionContext.citedByCount,
        }
      : null,
    additionalNotes: requirementsContext ?? '',
    studentProfile: {
      degreeYear: profile.degreeYear,
      university: profile.university,
      gpa: profile.gpa,
      academicHighlights: profile.academicHighlights,
      domains: profile.domains,
      skills: profile.skills,
      resumeSummary: profile.resumeSummary,
    },
  });

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: `Perform a structured University / Company Fit & Eligibility Check for:\n${payload}`,
      config: {
        systemInstruction:
          'You are a rigorous, candid international & Indian graduate admissions reviewer and staff engineering bar-raiser. ' +
          'Use a HARD, UNINFLATED SCORING MODEL: ' +
          '- 83-94 (Strong Match / High-Probability): Candidate satisfies ALL hard prerequisites AND demonstrates verified depth (GPA cutoff, GATE/research output or production scale internships). ' +
          '- 70-82 (Competitive Target): Realistic shot; solid skills and projects with 1-3 concrete gaps to close before applying. ' +
          '- 55-69 (Reach Program / Stretch Role): Significant bar gap OR ultra-selective <5% tier (CMU, Stanford, ETH, DeepMind, Jane Street, OpenAI, Stripe, IISc/IIT Bombay CS) without extraordinary differentiators (top-tier publications, top-percentile GPA, flagship internships). Do NOT inflate frontier targets above 69 unless the profile truly warrants it. ' +
          '- Below 55 (Bridge Gaps First): Missing core prerequisites, insufficient depth, or mismatched track. ' +
          'For COMPANIES (when entityType is company or targetType is Job/Internship at a company): scrutinize algorithmic/DSA depth, distributed systems/ML production proof, scale impact, and stack match; recommend realistic transitive peer companies in peerEquivalents strictly calibrated to the candidate’s true level. ' +
          'For UNIVERSITIES (Master’s / Academic Fellowships): scrutinize GPA, theoretical CS/math ECTS credits, GATE/GRE standing, and research quality; recommend realistic transitive peer universities (e.g. CMU reach at 66 -> TU Dresden/RWTH Aachen high-probability at 80-86; India IIT reach -> NITs/IIITs) within preferredLocation.',
        responseMimeType: 'application/json',
        responseSchema,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    })
  );

  const rawJson = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawJson);

  return {
    fitScore: Math.max(0, Math.min(100, Math.round(Number(parsed.fitScore) || 50))),
    verdict: String(parsed.verdict ?? 'Competitive Target').slice(0, 80),
    summary: String(parsed.summary ?? '').slice(0, 1200),
    strengths: Array.isArray(parsed.strengths)
      ? parsed.strengths.map((s) => String(s).slice(0, 300)).slice(0, 10)
      : [],
    gaps: Array.isArray(parsed.gaps)
      ? parsed.gaps.map((s) => String(s).slice(0, 300)).slice(0, 10)
      : [],
    actionPlan: Array.isArray(parsed.actionPlan)
      ? parsed.actionPlan.map((s) => String(s).slice(0, 300)).slice(0, 10)
      : [],
    peerEquivalents: Array.isArray(parsed.peerEquivalents)
      ? parsed.peerEquivalents.slice(0, 6).map((item) => ({
          name: String(item.name ?? '').slice(0, 160),
          category:
            item.category === 'Internship' || item.category === 'Job' || item.category === "Master's"
              ? item.category
              : targetType,
          tierLabel: String(item.tierLabel ?? 'Target').slice(0, 60),
          estimatedScore: Math.max(0, Math.min(100, Math.round(Number(item.estimatedScore) || 70))),
          location: String(item.location ?? '').slice(0, 80),
          rationale: String(item.rationale ?? '').slice(0, 260),
        }))
      : [],
  };
}

export async function generateComprehensiveOverviewWithGemini(params) {
  const ai = getGeminiClient();
  const {
    profile,
    preferredRegions,
    mastersLocations,
    internshipLocations,
    jobLocations,
    internshipHostTypes,
    customFocusNote,
  } = params;

  const caseItemSchema = {
    type: Type.OBJECT,
    properties: {
      name: { type: Type.STRING, description: 'Specific degree program or role title.' },
      organization: { type: Type.STRING, description: 'University or employer name.' },
      category: { type: Type.STRING, description: "Must be one of: Master's, Internship, Job" },
      tier: {
        type: Type.STRING,
        description:
          "Must be one of: 'Reach (Top 20 / Frontier)', 'Target (Top 25-100 / Tier-1)', 'High-Probability (Strong Value & Fit)'",
      },
      region: { type: Type.STRING, description: 'e.g., Germany & EU, North America, UK & Switzerland, Asia-Pacific' },
      qsOrMarketBand: {
        type: Type.STRING,
        description: 'e.g., QS Top 20, German TU9 Excellence, QS Top 50, Frontier AI Lab, Tier-1 Cloud',
      },
      estimatedFitScore: { type: Type.INTEGER },
      intakeOrTimeline: { type: Type.STRING, description: 'e.g., Fall 2027 (Dec-Jan) or Winter 2027 (May-Jul)' },
      tuitionOrCompNote: {
        type: Type.STRING,
        description: 'Tuition-free / public fee / scholarship note or compensation tier.',
      },
      whyItFits: { type: Type.STRING },
      watchOut: { type: Type.STRING, description: 'Edge case such as ECTS math check, German B2/C1, or visa note.' },
      portalUrl: { type: Type.STRING, description: 'Official university admissions or company careers HTTPS URL.' },
      requiredSkills: { type: Type.ARRAY, items: { type: Type.STRING } },
    },
    required: [
      'name',
      'organization',
      'category',
      'tier',
      'region',
      'qsOrMarketBand',
      'estimatedFitScore',
      'intakeOrTimeline',
      'tuitionOrCompNote',
      'whyItFits',
      'watchOut',
      'portalUrl',
      'requiredSkills',
    ],
  };

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      benchmarkTier: {
        type: Type.STRING,
        description: 'Short label summarizing the candidate overall competitiveness across Master’s & Industry.',
      },
      transitiveCalibrationNote: {
        type: Type.STRING,
        description:
          '2-3 sentences explicitly explaining transitive standing (e.g. how fitting QS Top 20 programs translates to high-probability admits at German TU9 / European Excellence centers like TU Dresden, RWTH Aachen, or TUM).',
      },
      mastersCases: {
        type: Type.ARRAY,
        items: caseItemSchema,
        description:
          '9 to 12 Master’s cases spanning Reach (QS Top 20 like CMU, ETH, Stanford, Imperial, NUS), Target (QS Top 25-100 like TUM, Edinburgh, Georgia Tech, Toronto, TU Delft), and High-Probability Value (German TU9/Excellence like TU Dresden MSc AI/ML, RWTH Aachen, Saarland, KTH).',
      },
      jobAndInternshipCases: {
        type: Type.ARRAY,
        items: caseItemSchema,
        description:
          '8 to 10 Jobs and Internships spanning Frontier/Quant (Reach), Tier-1 Big Tech/Cloud (Target), and Applied AI / European Labs / High-Probability Growth Engineering (Strong Fit).',
      },
      edgeCaseAdvisories: {
        type: Type.ARRAY,
        description:
          '5 to 6 concrete edge cases tailored to this resume: ECTS/credit equivalency, GPA Bavarian formula conversion, English vs local language tracks, Winter vs Fall intake windows, visa/work authorization, and adjacent role titles.',
        items: {
          type: Type.OBJECT,
          properties: {
            topic: { type: Type.STRING },
            severity: { type: Type.STRING, description: 'High Impact, Important, or Advantage' },
            guidance: { type: Type.STRING },
          },
          required: ['topic', 'severity', 'guidance'],
        },
      },
      adjacentRolesAndSpecializations: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: '6 to 10 adjacent job titles and Master’s specializations the student also qualifies for.',
      },
    },
    required: [
      'benchmarkTier',
      'transitiveCalibrationNote',
      'mastersCases',
      'jobAndInternshipCases',
      'edgeCaseAdvisories',
      'adjacentRolesAndSpecializations',
    ],
  };

  const prompt = JSON.stringify({
    currentDate: new Date().toISOString().slice(0, 10),
    studentProfile: {
      name: profile.name,
      degreeYear: profile.degreeYear,
      university: profile.university,
      gpa: profile.gpa,
      academicHighlights: profile.academicHighlights,
      domains: profile.domains,
      skills: profile.skills,
      resumeSummary: profile.resumeSummary,
      targetTracks: profile.targetTracks,
    },
    locationPreferences: {
      overallRegions: preferredRegions,
      mastersLocations: mastersLocations && mastersLocations.length > 0 ? mastersLocations : preferredRegions,
      internshipLocations: internshipLocations && internshipLocations.length > 0 ? internshipLocations : preferredRegions,
      jobLocations: jobLocations && jobLocations.length > 0 ? jobLocations : preferredRegions,
      internshipHostTypes:
        internshipHostTypes && internshipHostTypes.length > 0
          ? internshipHostTypes
          : ['Companies (Product, Startups & MNCs)', 'IITs, NITs, IIITs & IISc', 'Other Colleges & Research Labs'],
    },
    customFocusNote: customFocusNote ?? '',
  });

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: `Generate a comprehensive multi-tier Master's, Jobs, Internships, and Edge-Case strategic overview strictly matching the student's selected countries/locations and host types:\n${prompt}`,
      config: {
        systemInstruction:
          'You are an expert, unsparing global & Indian university admissions strategist and bar-raising career architect. ' +
          'Apply a HARD, EVIDENCE-BASED SCORING SCALE across tiers (NO inflation: Reach Top-20/Frontier typically 50-68 unless exceptional proof; Target Tier-1 typically 66-79; High-Probability Value/TU9/NITs/Product growth teams typically 75-89 when prerequisites hold). ' +
          'STRICTLY RESPECT locationPreferences for each track: ' +
          '- Return mastersCases ONLY from locationPreferences.mastersLocations. If India is selected, cover Indian tiers (Reach: IISc Bengaluru, IIT Bombay, IIT Madras, IIT Delhi; Target: IIT Kanpur, IIT Kharagpur, IIIT Hyderabad, IIT Hyderabad; High-Probability: NIT Trichy, NIT Surathkal, NIT Warangal, BITS Pilani, DTU) with GATE CS/DA, PGEE, and CCMT notes. If Germany/US/UK/etc. are selected, cover TU Dresden, TUM, RWTH Aachen, CMU, Stanford, ETH, etc. ' +
          '- Return jobAndInternshipCases ONLY from locationPreferences.internshipLocations (for Internships) and locationPreferences.jobLocations (for Jobs). ' +
          '- For Internships, strictly honor locationPreferences.internshipHostTypes! When India + IITs/NITs/Colleges AND Companies are requested, include BOTH corporate internships (e.g. Google India, Microsoft IDC/MSR India, NVIDIA India, Flipkart, Razorpay, Amazon India, Sarvam AI) AND academic research internships (e.g. IIT Madras SFP, IIT Kanpur SURGE, IIT Bombay, IIT Delhi, IISc Bengaluru, IIIT Hyderabad CVIT/LTRC, NIT Trichy, NIT Surathkal, top regional colleges). ' +
          '- Enforce strict TRANSITIVE CALIBRATION across Reach -> Target -> High-Probability tiers and include concrete edgeCaseAdvisories. ' +
          '- For portalUrl, only provide stable official root/admissions/careers HTTPS URLs (never guess deep sub-paths that 404 or redirect to login). Note clearly in intakeOrTimeline against currentDate whether applications are open now or Upcoming.',
        responseMimeType: 'application/json',
        responseSchema,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    })
  );

  const rawJson = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawJson);

  const sanitizeTier = (val) => {
    const s = String(val ?? '');
    if (s.includes('Reach')) return 'Reach (Top 20 / Frontier)';
    if (s.includes('High-Probability') || s.includes('Safety') || s.includes('Strong')) {
      return 'High-Probability (Strong Value & Fit)';
    }
    return 'Target (Top 25-100 / Tier-1)';
  };

  const sanitizeCase = (raw, defaultCat) => ({
    name: String(raw.name ?? 'Graduate Program / Role').slice(0, 180),
    organization: String(raw.organization ?? 'Institution').slice(0, 140),
    category:
      raw.category === 'Internship' || raw.category === 'Job' || raw.category === "Master's"
        ? raw.category
        : defaultCat,
    tier: sanitizeTier(raw.tier),
    region: String(raw.region ?? 'Global').slice(0, 80),
    qsOrMarketBand: String(raw.qsOrMarketBand ?? 'Target Tier').slice(0, 60),
    estimatedFitScore: Math.max(0, Math.min(100, Math.round(Number(raw.estimatedFitScore) || 70))),
    intakeOrTimeline: String(raw.intakeOrTimeline ?? 'Rolling / Fall 2027').slice(0, 80),
    tuitionOrCompNote: String(raw.tuitionOrCompNote ?? '').slice(0, 120),
    whyItFits: String(raw.whyItFits ?? '').slice(0, 320),
    watchOut: String(raw.watchOut ?? '').slice(0, 240),
    portalUrl:
      typeof raw.portalUrl === 'string' && /^https?:\/\//i.test(raw.portalUrl)
        ? raw.portalUrl.slice(0, 400)
        : '',
    requiredSkills: Array.isArray(raw.requiredSkills)
      ? raw.requiredSkills.map((s) => String(s).slice(0, 60)).slice(0, 10)
      : [],
  });

  return {
    benchmarkTier: String(parsed.benchmarkTier ?? 'Competitive Target Profile').slice(0, 120),
    transitiveCalibrationNote: String(parsed.transitiveCalibrationNote ?? '').slice(0, 900),
    mastersCases: Array.isArray(parsed.mastersCases)
      ? parsed.mastersCases.slice(0, 15).map((c) => sanitizeCase(c, "Master's"))
      : [],
    jobAndInternshipCases: Array.isArray(parsed.jobAndInternshipCases)
      ? parsed.jobAndInternshipCases.slice(0, 12).map((c) => sanitizeCase(c, 'Job'))
      : [],
    edgeCaseAdvisories: Array.isArray(parsed.edgeCaseAdvisories)
      ? parsed.edgeCaseAdvisories.slice(0, 8).map((a) => ({
          topic: String(a.topic ?? 'Admissions / Hiring Check').slice(0, 100),
          severity:
            a.severity === 'High Impact' || a.severity === 'Advantage' ? a.severity : 'Important',
          guidance: String(a.guidance ?? '').slice(0, 380),
        }))
      : [],
    adjacentRolesAndSpecializations: Array.isArray(parsed.adjacentRolesAndSpecializations)
      ? parsed.adjacentRolesAndSpecializations.map((s) => String(s).slice(0, 80)).slice(0, 12)
      : [],
    generatedAt: new Date().toISOString(),
  };
}

export async function discoverCustomOpportunityWithGemini(params) {
  const ai = getGeminiClient();
  const { query, preferredCategory, preferredLocation, profile } = params;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      title: { type: Type.STRING },
      organization: { type: Type.STRING },
      category: { type: Type.STRING, description: "One of: Master's, Internship, Job" },
      location: { type: Type.STRING },
      domainTags: { type: Type.ARRAY, items: { type: Type.STRING } },
      requiredSkills: { type: Type.ARRAY, items: { type: Type.STRING } },
      deadlineDate: { type: Type.STRING, description: 'e.g., 2027-05-31 or Rolling' },
      windowStatus: { type: Type.STRING, description: 'One of: Open, Closing Soon, Rolling, Upcoming' },
      sourceUrl: { type: Type.STRING, description: 'Official HTTPS portal URL for the program or company careers.' },
      matchScore: { type: Type.INTEGER },
      matchExplanation: { type: Type.STRING },
      matchedSkills: { type: Type.ARRAY, items: { type: Type.STRING } },
      missingSkills: { type: Type.ARRAY, items: { type: Type.STRING } },
    },
    required: [
      'title',
      'organization',
      'category',
      'location',
      'domainTags',
      'requiredSkills',
      'deadlineDate',
      'windowStatus',
      'sourceUrl',
      'matchScore',
      'matchExplanation',
      'matchedSkills',
      'missingSkills',
    ],
  };

  const payload = JSON.stringify({
    currentDate: new Date().toISOString().slice(0, 10),
    requestedTarget: query,
    preferredCategory: preferredCategory ?? 'Auto-detect',
    preferredLocation: preferredLocation || 'Global',
    studentProfile: profile,
  });

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: `Resolve this requested university, IIT/NIT/college program, internship, or company role into a structured opportunity and score it against the student's profile:\n${payload}`,
      config: {
        systemInstruction:
          'You resolve any real university program (Indian IITs/NITs/IIITs/IISc, German TU9 like TU Dresden/TUM, US/UK/global) or company role into structured opportunity metadata and evaluate fit using a HARD, EVIDENCE-FIRST SCORING RUBRIC (83+ only with complete prerequisite & proof match; 70-82 solid target; 55-69 competitive reach or missing depth; <55 major gaps). Never inflate scores for ultra-selective programs/companies without concrete proof in the profile. Respect preferredLocation when the query is general. Compare intake/deadline strictly against currentDate: set windowStatus to Upcoming if applications are not open yet on currentDate, or Rolling/Open/Closing Soon if open now. Only provide a stable official root/admissions/careers HTTPS URL if known, otherwise leave sourceUrl empty (never invent deep program URLs).',
        responseMimeType: 'application/json',
        responseSchema,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
      },
    })
  );

  const rawJson = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawJson);

  const slug = query
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);

  const rawCat = String(parsed.category ?? preferredCategory ?? "Master's");
  const category =
    rawCat === 'Internship' || rawCat === 'Job' || rawCat === "Master's"
      ? rawCat
      : preferredCategory ?? "Master's";

  const rawWin = String(parsed.windowStatus ?? 'Open');
  const windowStatus =
    rawWin === 'Closing Soon' || rawWin === 'Rolling' || rawWin === 'Upcoming' ? rawWin : 'Open';

  const rawUrl = String(parsed.sourceUrl ?? '');
  const sourceUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl.slice(0, 500) : '';

  return {
    opportunityId: `custom-${slug || 'opp'}-${Date.now().toString(36)}`,
    title: String(parsed.title ?? query).slice(0, 200),
    organization: String(parsed.organization ?? query).slice(0, 160),
    category,
    location: String(parsed.location ?? 'Global').slice(0, 120),
    domainTags: Array.isArray(parsed.domainTags)
      ? parsed.domainTags.map((s) => String(s).slice(0, 80)).slice(0, 10)
      : [],
    requiredSkills: Array.isArray(parsed.requiredSkills)
      ? parsed.requiredSkills.map((s) => String(s).slice(0, 80)).slice(0, 20)
      : [],
    deadlineDate: String(parsed.deadlineDate ?? 'Rolling').slice(0, 40),
    windowStatus,
    sourceUrl,
    matchScore: Math.max(0, Math.min(100, Math.round(Number(parsed.matchScore) || 70))),
    matchExplanation: String(parsed.matchExplanation ?? '').slice(0, 1000),
    matchedSkills: Array.isArray(parsed.matchedSkills)
      ? parsed.matchedSkills.map((s) => String(s).slice(0, 80)).slice(0, 20)
      : [],
    missingSkills: Array.isArray(parsed.missingSkills)
      ? parsed.missingSkills.map((s) => String(s).slice(0, 80)).slice(0, 20)
      : [],
  };
}
