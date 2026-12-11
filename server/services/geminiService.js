import crypto from 'node:crypto';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import {
  TRACK_RUBRICS,
  inferDeadlineConfidence,
  inferEligibilityRequirements,
  inferEstimatedSalary,
} from '../models/opportunityCatalog.js';

const PRIMARY_GEMINI_MODEL = 'gemini-3.1-flash-lite';
const SECONDARY_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const TERTIARY_GEMINI_MODEL = 'gemini-4-hydrogen';

const scoreCache = new Map();
const SCORE_CACHE_TTL_MS = 10 * 60 * 1000;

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
    lower.includes('overloaded') ||
    lower.includes('temporarily busy') ||
    lower.includes('timed out')
  ) {
    return 'All AI engines (Gemini 3.1 Flash Lite and backup models) are experiencing heavy traffic right now. Please wait a few seconds and try again.';
  }
  if (statusCode === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return 'The AI request quota was reached for the moment. Please wait a brief moment and try again.';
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

function isTransientAiError(err) {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('502') ||
    msg.includes('504') ||
    msg.includes('500') ||
    msg.includes('429') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('resource_exhausted') ||
    msg.includes('rate limit') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('deadline exceeded') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('fetch failed')
  );
}

function getThinkingConfigForModel(model, depth = 'minimal') {
  if (model === TERTIARY_GEMINI_MODEL) {
    return { thinkingLevel: ThinkingLevel.LOW };
  }
  return {
    thinkingLevel: depth === 'low' ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL,
  };
}

function withAttemptTimeout(promise, timeoutMs, model) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`Model ${model} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

async function generateContentWithFailover(
  ai,
  {
    contents,
    systemInstruction,
    responseSchema,
    depth = 'minimal',
    modelPreference,
    timeoutMs = 16000,
  }
) {
  const defaultOrder = [PRIMARY_GEMINI_MODEL, SECONDARY_GEMINI_MODEL, TERTIARY_GEMINI_MODEL];
  const candidateModels = modelPreference
    ? [modelPreference, ...defaultOrder.filter((m) => m !== modelPreference)]
    : defaultOrder;

  let lastError;

  for (let mIdx = 0; mIdx < candidateModels.length; mIdx += 1) {
    const model = candidateModels[mIdx];
    // Retry primary once only on quick transient error; move immediately across backup models on timeout
    const maxAttemptsForModel = mIdx === 0 ? 2 : 1;

    for (let attempt = 1; attempt <= maxAttemptsForModel; attempt += 1) {
      try {
        const config = {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema,
          seed: 42,
          thinkingConfig: getThinkingConfigForModel(model, depth),
        };
        const response = await withAttemptTimeout(
          ai.models.generateContent({
            model,
            contents,
            config,
          }),
          timeoutMs,
          model
        );
        return response;
      } catch (err) {
        lastError = err;
        const transient = isTransientAiError(err);
        if (!transient) {
          throw new Error(toHumanAiError(err));
        }
        const timedOut = String(err?.message || '').toLowerCase().includes('timed out');
        if (timedOut) {
          // Do not retry a stalled model — fail over immediately to the lighter/less busy backup
          break;
        }
        const hasMoreAttemptsHere = attempt < maxAttemptsForModel;
        const hasBackupModel = mIdx < candidateModels.length - 1;
        if (!hasMoreAttemptsHere && !hasBackupModel) {
          break;
        }
        const jitterMs = Math.floor(Math.random() * 250);
        const delayMs = hasMoreAttemptsHere ? 700 * attempt + jitterMs : 250 + jitterMs;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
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

export function redactSensitiveResumePii(rawText, { keepEmail = false } = {}) {
  if (typeof rawText !== 'string' || !rawText) return '';
  let scrubbed = rawText;
  // Scrub LinkedIn, GitHub, GitLab, Twitter/X, and arbitrary personal URLs
  scrubbed = scrubbed.replace(
    /(?:https?:\/\/)?(?:www\.)?(?:linkedin\.com|lnkd\.in)\/[^\s|,;)\]>]+/gi,
    '[REDACTED_LINKEDIN]'
  );
  scrubbed = scrubbed.replace(
    /(?:https?:\/\/)?(?:www\.)?(?:github\.com|gitlab\.com|bitbucket\.org)\/[^\s|,;)\]>]+/gi,
    '[REDACTED_GITHUB]'
  );
  scrubbed = scrubbed.replace(/https?:\/\/[^\s|,;)\]>]+/gi, '[REDACTED_URL]');
  // Scrub phone numbers (international, US, India +91, spaced/dashed)
  scrubbed = scrubbed.replace(
    /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?)?\d{3,5}[\s.-]?\d{3,5}[\s.-]?\d{2,5}/g,
    (match) => {
      const digits = match.replace(/\D/g, '');
      // Avoid redacting 4-digit graduation years (2024-2030) or short GPA numbers
      if (digits.length >= 8 && digits.length <= 15) {
        return '[REDACTED_PHONE]';
      }
      return match;
    }
  );
  // Scrub common sensitive IDs (SSN / Aadhaar-style 12-digit grouped IDs)
  scrubbed = scrubbed.replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[REDACTED_ID]');
  scrubbed = scrubbed.replace(/\b\d{4}[\s-]\d{4}[\s-]\d{4}\b/g, '[REDACTED_ID]');
  if (!keepEmail) {
    scrubbed = scrubbed.replace(
      /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
      '[REDACTED_EMAIL]'
    );
  }
  return scrubbed;
}

export async function parseResumeWithGemini(params) {
  const mammoth = (await import('mammoth')).default;
  const ai = getGeminiClient();
  const { text, fileBuffer, mimeType, fileName } = params;
  const lowerName = (fileName ?? '').toLowerCase();

  const extractionInstruction =
    'Extract structured academic and engineering profile fields from this student resume. ' +
    'Return clean, factual values grounded strictly in the resume content. ' +
    'NEVER extract or echo phone numbers, street addresses, LinkedIn URLs, GitHub links, social handles, or government IDs in resumeSummary or highlights. ' +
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
    const scrubbedDocx = redactSensitiveResumePii(extractedText, { keepEmail: true });
    contents = `${extractionInstruction}\n\nResume Content:\n${scrubbedDocx.slice(0, 32000)}`;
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
    const scrubbedLegacy = redactSensitiveResumePii(legacyText, { keepEmail: true });
    contents = `${extractionInstruction}\n\nResume Content:\n${scrubbedLegacy}`;
  } else {
    const rawText = (fileBuffer ? fileBuffer.toString('utf-8') : text ?? '').trim();
    if (!rawText) {
      throw new Error('Please upload a PDF, Word (.docx), or TXT resume, or paste your resume text.');
    }
    const scrubbedText = redactSensitiveResumePii(rawText, { keepEmail: true });
    contents = `${extractionInstruction}\n\nResume Content:\n${scrubbedText.slice(0, 32000)}`;
  }

  const response = await generateContentWithFailover(ai, {
    contents,
    systemInstruction:
      "You are a precise academic & technical resume parser for students applying to internships, Master's programs, and early-career engineering roles. Strictly omit phone numbers, addresses, LinkedIn/GitHub URLs, and personal IDs from extracted outputs.",
    responseSchema,
    depth: 'minimal',
  });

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

function sanitizeRecommendationBand(rawBand, matchScore, eligibilityStatus) {
  const s = String(rawBand || '').toLowerCase();
  if (eligibilityStatus === 'Eligibility Gap' || s.includes('bridge') || s.includes('gap')) {
    return 'Bridge Gaps First';
  }
  if (s.includes('strong') || s.includes('target')) {
    return 'Strong Fit / Target';
  }
  if (s.includes('stretch') || s.includes('reach')) {
    return 'Stretch / Reach';
  }
  if (matchScore >= 73 && eligibilityStatus !== 'Eligibility Gap') {
    return 'Strong Fit / Target';
  }
  if (matchScore >= 55) {
    return 'Stretch / Reach';
  }
  return 'Bridge Gaps First';
}

function sanitizeEligibilityStatus(rawStatus, hardScore) {
  const s = String(rawStatus || '').toLowerCase();
  if (s.includes('gap') || s.includes('missing') || s.includes('ineligible')) {
    return 'Eligibility Gap';
  }
  if (s.includes('conditional') || s.includes('verify') || s.includes('partial')) {
    return 'Conditional / Verify Cutoff';
  }
  if (s.includes('likely') || s.includes('eligible') || s.includes('met')) {
    return 'Likely Eligible';
  }
  if (hardScore >= 75) return 'Likely Eligible';
  if (hardScore >= 52) return 'Conditional / Verify Cutoff';
  return 'Eligibility Gap';
}

function calibrateTrackScore(category, rawScore, hardScore, softScore, eligibilityStatus) {
  const hardWeight = category === "Master's" ? 0.5 : category === 'Internship' ? 0.4 : 0.45;
  const weighted = hardWeight * hardScore + (1 - hardWeight) * softScore;
  const boundedRaw = Math.max(0, Math.min(100, Number(rawScore) || weighted));
  let calibrated = Math.round(0.6 * boundedRaw + 0.4 * weighted);
  if (eligibilityStatus === 'Eligibility Gap') {
    calibrated = Math.min(calibrated, 54);
  }
  return Math.max(0, Math.min(100, calibrated));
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
            'Calibrated overall integer fit score from 0 to 100 balancing hard eligibility gates and soft stack/project alignment under the track rubric.',
        },
        hardEligibilityScore: {
          type: Type.INTEGER,
          description:
            'Integer 0-100 measuring ONLY hard prerequisites: degree & graduation year, GPA/percentage cutoff, GATE/GRE/language tests, required coursework/ECTS, or work authorization.',
        },
        softAlignmentScore: {
          type: Type.INTEGER,
          description:
            'Integer 0-100 measuring ONLY technical stack, projects, research depth, and domain execution alignment.',
        },
        eligibilityStatus: {
          type: Type.STRING,
          description: "Must be one of: 'Likely Eligible', 'Conditional / Verify Cutoff', or 'Eligibility Gap'.",
        },
        eligibilityNotes: {
          type: Type.STRING,
          description:
            'Concise 1 sentence stating which hard prerequisites (degree/grad year, GPA cutoff, GATE/GRE/language, or work auth) look met vs need verification on the official portal.',
        },
        recommendationBand: {
          type: Type.STRING,
          description: "Must be one of: 'Strong Fit / Target', 'Stretch / Reach', or 'Bridge Gaps First'.",
        },
        matchExplanation: {
          type: Type.STRING,
          description:
            'Concise 1-2 sentence rationale citing why the score is what it is, the track rubric lens applied, and concrete gaps.',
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
      required: [
        'opportunityId',
        'matchScore',
        'hardEligibilityScore',
        'softAlignmentScore',
        'eligibilityStatus',
        'eligibilityNotes',
        'recommendationBand',
        'matchExplanation',
        'matchedSkills',
        'missingSkills',
      ],
    },
  };

  const prompt = JSON.stringify({
    studentProfile: {
      degreeYear: profile.degreeYear,
      university: profile.university,
      gpa: profile.gpa,
      academicHighlights: (profile.academicHighlights || [])
        .slice(0, 10)
        .map((h) => redactSensitiveResumePii(h)),
      domains: profile.domains.slice(0, 10),
      skills: profile.skills.slice(0, 30),
      resumeSummary: redactSensitiveResumePii((profile.resumeSummary || '').slice(0, 1200)),
      targetTracks: profile.targetTracks,
    },
    opportunities: opportunities.map((o) => ({
      opportunityId: o.opportunityId,
      title: o.title,
      organization: o.organization,
      location: o.location,
      category: o.category,
      eligibilityRequirements: o.eligibilityRequirements || inferEligibilityRequirements(o),
      domainTags: o.domainTags,
      requiredSkills: o.requiredSkills,
      description: o.description,
    })),
  });

  const response = await generateContentWithFailover(ai, {
    contents: `Evaluate and score each opportunity using its track-specific rubric (Master's vs Internship vs Job) and separate hard eligibility from soft skill alignment:\n${prompt}`,
    systemInstruction:
      'You are a strict, transparent international graduate admissions committee reviewer and staff engineering bar-raiser. ' +
      'NEVER flatten Master’s admissions, Internships, and Full-Time Jobs into one generic score. Apply the EXACT TRACK RUBRIC per opportunity.category:\n' +
      '1) MASTER’S ADMISSIONS RUBRIC (category = Master\'s): Weight HARD academic prerequisites heavily (relevant bachelor\'s degree, GPA/CGPA cutoff, theoretical CS/math ECTS credits, GATE CS/DA or GRE/IELTS/TOEFL readiness, research/LOR/SOP quality, and intake cycle). If GPA or exam status is missing/unconfirmed, set eligibilityStatus to Conditional / Verify Cutoff and cap hardEligibilityScore accordingly.\n' +
      '2) INTERNSHIP EXECUTION RUBRIC (category = Internship): Weight active enrollment & graduation-year window (pre-final/final year), hands-on project proof, coding/DSA, and immediate stack execution. Academic research internships (IIT/IISc/IIIT) also weigh CGPA and research coursework.\n' +
      '3) FULL-TIME HIRING RUBRIC (category = Job): Weight degree completion/graduation date & work authorization in target country, production engineering/system design impact, DSA/architecture depth, and core production stack.\n\n' +
      'SEPARATE hardEligibilityScore (0-100: degree, grad year, GPA cutoff, tests, work auth) from softAlignmentScore (0-100: stack, projects, domain). ' +
      'Apply ZERO score inflation and frame recommendations intentionally across recommendationBand:\n' +
      '- Strong Fit / Target (typically 73-94 matchScore, Likely Eligible): Meets hard prerequisites + strong verified execution.\n' +
      '- Stretch / Reach (typically 55-72 matchScore OR ultra-selective <5% Frontier/QS Top-20 like CMU, Stanford, ETH, DeepMind, OpenAI, Anthropic, Stripe, IISc unless elite differentiators exist): Worth an intentional reach application without pretending odds are guaranteed.\n' +
      '- Bridge Gaps First (below 55 OR Eligibility Gap): Missing hard gate or multiple core skills — highlight concrete gaps to close first rather than encouraging spray-and-pray.\n' +
      'Always explain WHY the score is what it is in matchExplanation and note what must be verified in eligibilityNotes.',
    responseSchema,
    depth: 'minimal',
    timeoutMs: 24000,
  });

  const rawJson = (response.text ?? '[]').trim();
  const parsed = JSON.parse(rawJson);
  const byId = new Map(parsed.map((item) => [item.opportunityId, item]));

  return opportunities.map((opp) => {
    const rubric = TRACK_RUBRICS[opp.category] || TRACK_RUBRICS.Job;
    const hit = byId.get(opp.opportunityId);
    if (!hit) {
      return {
        opportunityId: opp.opportunityId,
        matchScore: 55,
        hardEligibilityScore: 60,
        softAlignmentScore: 55,
        eligibilityStatus: 'Conditional / Verify Cutoff',
        eligibilityNotes: inferEligibilityRequirements(opp),
        recommendationBand: 'Stretch / Reach',
        trackRubricLabel: rubric.label,
        matchExplanation: `Evaluated via ${rubric.label}. Aligned with ${opp.domainTags.slice(0, 2).join(' & ')}; verify prerequisites on official portal.`,
        matchedSkills: [],
        missingSkills: opp.requiredSkills.slice(0, 4),
      };
    }
    const rawMatchScore = Math.max(0, Math.min(100, Math.round(Number(hit.matchScore) || 0)));
    const hardEligibilityScore = Math.max(
      0,
      Math.min(100, Math.round(Number(hit.hardEligibilityScore) || rawMatchScore))
    );
    const softAlignmentScore = Math.max(
      0,
      Math.min(100, Math.round(Number(hit.softAlignmentScore) || rawMatchScore))
    );
    const eligibilityStatus = sanitizeEligibilityStatus(hit.eligibilityStatus, hardEligibilityScore);
    const matchScore = calibrateTrackScore(
      opp.category,
      rawMatchScore,
      hardEligibilityScore,
      softAlignmentScore,
      eligibilityStatus
    );
    return {
      opportunityId: opp.opportunityId,
      matchScore,
      hardEligibilityScore,
      softAlignmentScore,
      eligibilityStatus,
      eligibilityNotes: String(hit.eligibilityNotes ?? inferEligibilityRequirements(opp)).slice(0, 320),
      recommendationBand: sanitizeRecommendationBand(
        hit.recommendationBand,
        matchScore,
        eligibilityStatus
      ),
      trackRubricLabel: rubric.label,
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

function getProfileFingerprint(profile) {
  return crypto
    .createHash('sha1')
    .update(
      JSON.stringify({
        degreeYear: profile.degreeYear || '',
        university: profile.university || '',
        gpa: profile.gpa || '',
        academicHighlights: profile.academicHighlights || [],
        domains: profile.domains || [],
        skills: profile.skills || [],
        resumeSummary: profile.resumeSummary || '',
      })
    )
    .digest('hex');
}

export async function scoreOpportunitiesWithGemini(profile, opportunities) {
  if (opportunities.length === 0) return [];
  const ai = getGeminiClient();

  const fingerprint = getProfileFingerprint(profile);
  const now = Date.now();
  const cachedById = new Map();
  const uncachedOpps = [];

  for (const opp of opportunities) {
    const cacheKey = `${fingerprint}::v2::${opp.opportunityId}`;
    const entry = scoreCache.get(cacheKey);
    if (entry && now - entry.cachedAt < SCORE_CACHE_TTL_MS) {
      cachedById.set(opp.opportunityId, entry.value);
    } else {
      uncachedOpps.push(opp);
    }
  }

  if (uncachedOpps.length > 0) {
    const CHUNK_SIZE = 20;
    const chunks = [];
    for (let i = 0; i < uncachedOpps.length; i += CHUNK_SIZE) {
      chunks.push(uncachedOpps.slice(i, i + CHUNK_SIZE));
    }

    for (let i = 0; i < chunks.length; i += 1) {
      if (i > 0) {
        await new Promise((r) => setTimeout(r, 200));
      }
      const chunkResults = await scoreBatchWithGemini(ai, profile, chunks[i]);
      for (const scored of chunkResults) {
        cachedById.set(scored.opportunityId, scored);
        scoreCache.set(`${fingerprint}::v2::${scored.opportunityId}`, {
          cachedAt: Date.now(),
          value: scored,
        });
      }
    }

    if (scoreCache.size > 1500) {
      scoreCache.clear();
    }
  }

  return opportunities.map((opp) => {
    const rubric = TRACK_RUBRICS[opp.category] || TRACK_RUBRICS.Job;
    return (
      cachedById.get(opp.opportunityId) || {
        opportunityId: opp.opportunityId,
        matchScore: 55,
        hardEligibilityScore: 60,
        softAlignmentScore: 55,
        eligibilityStatus: 'Conditional / Verify Cutoff',
        eligibilityNotes: inferEligibilityRequirements(opp),
        recommendationBand: 'Stretch / Reach',
        trackRubricLabel: rubric.label,
        matchExplanation: `Evaluated via ${rubric.label}. Aligned with ${opp.domainTags.slice(0, 2).join(' & ')} prerequisites.`,
        matchedSkills: [],
        missingSkills: opp.requiredSkills.slice(0, 4),
      }
    );
  });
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

  const rubric = TRACK_RUBRICS[targetType] || TRACK_RUBRICS["Master's"];

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      fitScore: {
        type: Type.INTEGER,
        description: 'Structured fit score from 0 to 100 calibrated against global admissions/hiring selectivity.',
      },
      hardEligibilityScore: {
        type: Type.INTEGER,
        description: '0-100 score solely for hard eligibility gates (degree, grad year, GPA cutoff, GATE/GRE/language tests, prerequisite ECTS, or work auth).',
      },
      softAlignmentScore: {
        type: Type.INTEGER,
        description: '0-100 score solely for soft skill, stack, project, research, and domain alignment.',
      },
      recommendationBand: {
        type: Type.STRING,
        description: "Must be one of: 'Strong Fit / Target', 'Stretch / Reach', or 'Bridge Gaps First'.",
      },
      trackRubricUsed: {
        type: Type.STRING,
        description: 'Short label + criterion weights applied for this track (Master’s vs Internship vs Job).',
      },
      verdict: {
        type: Type.STRING,
        description: 'Short label: Strong Match, Competitive Target, Reach Program, or Bridge Gaps First.',
      },
      summary: {
        type: Type.STRING,
        description:
          '2-3 sentence candid fit assessment referencing the candidate background, hard eligibility status, target selectivity tier, and why the score is what it is.',
      },
      eligibilityChecks: {
        type: Type.ARRAY,
        description: '5 to 7 explicit gate & alignment criteria evaluated under the track rubric.',
        items: {
          type: Type.OBJECT,
          properties: {
            criterion: { type: Type.STRING },
            category: {
              type: Type.STRING,
              description: "Must be 'Hard Eligibility' or 'Soft Alignment'.",
            },
            status: {
              type: Type.STRING,
              description: "Must be one of: 'Met', 'Partial', 'Missing', or 'Verify on Portal'.",
            },
            detail: { type: Type.STRING },
          },
          required: ['criterion', 'category', 'status', 'detail'],
        },
      },
      freshnessAdvisory: {
        type: Type.STRING,
        description:
          '1-2 sentences clarifying admissions/hiring cycle volatility (confirmed vs rolling cutoffs) and what the student must confirm on the official portal.',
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
    required: [
      'fitScore',
      'hardEligibilityScore',
      'softAlignmentScore',
      'recommendationBand',
      'trackRubricUsed',
      'verdict',
      'summary',
      'eligibilityChecks',
      'freshnessAdvisory',
      'strengths',
      'gaps',
      'actionPlan',
      'peerEquivalents',
    ],
  };

  const payload = JSON.stringify({
    currentDate: new Date().toISOString().slice(0, 10),
    targetName,
    targetType,
    appliedTrackRubric: rubric,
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
      academicHighlights: (profile.academicHighlights || []).map((h) =>
        redactSensitiveResumePii(h)
      ),
      domains: profile.domains,
      skills: profile.skills,
      resumeSummary: redactSensitiveResumePii(profile.resumeSummary || ''),
    },
  });

  const response = await generateContentWithFailover(ai, {
    contents: `Perform a structured, rubric-transparent University / Company Fit & Eligibility Check for:\n${payload}`,
    systemInstruction:
      'You are a rigorous, candid international & Indian graduate admissions reviewer and staff engineering bar-raiser. ' +
      'STRICTLY APPLY ONE OF THREE DISTINCT TRACK EVALUATION MODELS based on targetType:\n' +
      '- MASTER\'S (Master\'s Admission): Prioritize academic background, bachelor\'s degree relevance, CGPA/percentage cutoffs, theoretical CS/math ECTS credits, GATE CS/DA or GRE/IELTS/TOEFL requirements, LORs/SOPs, and intake windows. Hard eligibility weighs ~50%.\n' +
      '- INTERNSHIP: Prioritize active student enrollment, graduation-year cohort timing (summer/6-month availability), hands-on stack & project execution proof, coding/DSA, and (for academic fellowships) CGPA/faculty fit. Hard eligibility weighs ~40%.\n' +
      '- JOB (Full-Time): Prioritize degree completion timing, work authorization/visa feasibility in target country, years of experience, production system/architecture impact, DSA depth, and production tech stack. Hard eligibility weighs ~45%.\n\n' +
      'SEPARATE hardEligibilityScore (degree, grad year, GPA cutoff, GATE/GRE/language, work auth) from softAlignmentScore (stack, projects, domain). ' +
      'Return 5-7 explicit rows in eligibilityChecks covering BOTH Hard Eligibility items and Soft Alignment items, using status = Verify on Portal whenever cutoffs/visas/intake rules are unconfirmed in the resume. ' +
      'Use an UNINFLATED SCORING MODEL and classify recommendationBand intentionally: Strong Fit / Target (73-94 + hard gates met), Stretch / Reach (55-72 or ultra-selective <5% tier), or Bridge Gaps First (<55 or missing hard gate). ' +
      'In freshnessAdvisory, remind the student clearly that admissions windows, rolling cutoffs, and job requisitions shift and must be verified on the official portal before submitting.',
    responseSchema,
    depth: 'minimal',
    timeoutMs: 18000,
  });

  const rawJson = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawJson);

  const rawFitScore = Math.max(0, Math.min(100, Math.round(Number(parsed.fitScore) || 50)));
  const hardEligibilityScore = Math.max(
    0,
    Math.min(100, Math.round(Number(parsed.hardEligibilityScore) || rawFitScore))
  );
  const softAlignmentScore = Math.max(
    0,
    Math.min(100, Math.round(Number(parsed.softAlignmentScore) || rawFitScore))
  );

  const rawChecks = Array.isArray(parsed.eligibilityChecks) ? parsed.eligibilityChecks.slice(0, 8) : [];
  const eligibilityChecks = rawChecks.map((item) => {
    const rawStatus = String(item.status || '');
    const status =
      rawStatus === 'Met' || rawStatus === 'Partial' || rawStatus === 'Missing' || rawStatus === 'Verify on Portal'
        ? rawStatus
        : 'Verify on Portal';
    const category =
      item.category === 'Soft Alignment' ? 'Soft Alignment' : 'Hard Eligibility';
    return {
      criterion: String(item.criterion ?? 'Requirement').slice(0, 120),
      category,
      status,
      detail: String(item.detail ?? '').slice(0, 260),
    };
  });

  const hasEligibilityGap = eligibilityChecks.some(
    (c) => c.category === 'Hard Eligibility' && c.status === 'Missing'
  );
  const fitScore = calibrateTrackScore(
    targetType,
    rawFitScore,
    hardEligibilityScore,
    softAlignmentScore,
    hasEligibilityGap ? 'Eligibility Gap' : 'Likely Eligible'
  );

  return {
    fitScore,
    hardEligibilityScore,
    softAlignmentScore,
    recommendationBand: sanitizeRecommendationBand(
      parsed.recommendationBand,
      fitScore,
      hasEligibilityGap ? 'Eligibility Gap' : 'Likely Eligible'
    ),
    trackRubricUsed: String(parsed.trackRubricUsed || `${rubric.label} — ${rubric.focus}`).slice(0, 240),
    verdict: String(parsed.verdict ?? 'Competitive Target').slice(0, 80),
    summary: String(parsed.summary ?? '').slice(0, 1200),
    eligibilityChecks,
    freshnessAdvisory: String(
      parsed.freshnessAdvisory ||
        'Admissions dates, GPA cutoffs, and hiring requisitions shift frequently. Use this assessment as a decision aid and confirm exact prerequisites on the official portal before applying.'
    ).slice(0, 420),
    checkedAt: new Date().toISOString(),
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
        description:
          'For Master’s: tuition-free / public fee / scholarship note. For Internship or Job: explicit estimated salary/stipend range in local currency (e.g. "Est. ₹1.0L–₹1.3L / mo stipend" or "Est. ₹28L–₹44L / yr" or "Est. $180k–$240k / yr").',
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
      degreeYear: profile.degreeYear,
      university: profile.university,
      gpa: profile.gpa,
      academicHighlights: (profile.academicHighlights || []).map((h) =>
        redactSensitiveResumePii(h)
      ),
      domains: profile.domains,
      skills: profile.skills,
      resumeSummary: redactSensitiveResumePii(profile.resumeSummary || ''),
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

  const response = await generateContentWithFailover(ai, {
    contents: `Generate a comprehensive multi-tier Master's, Jobs, Internships, and Edge-Case strategic overview strictly matching the student's selected countries/locations and host types:\n${prompt}`,
    systemInstruction:
      'You are an expert, unsparing global & Indian university admissions strategist and bar-raising career architect. ' +
      'Apply a HARD, EVIDENCE-BASED SCORING SCALE across tiers (NO inflation: Reach Top-20/Frontier typically 50-68 unless exceptional proof; Target Tier-1 typically 66-79; High-Probability Value/TU9/NITs/Product growth teams typically 75-89 when prerequisites hold). ' +
      'STRICTLY RESPECT locationPreferences for each track: ' +
      '- Return mastersCases ONLY from locationPreferences.mastersLocations. If India is selected, cover Indian tiers (Reach: IISc Bengaluru, IIT Bombay, IIT Madras, IIT Delhi; Target: IIT Kanpur, IIT Kharagpur, IIIT Hyderabad, IIT Hyderabad; High-Probability: NIT Trichy, NIT Surathkal, NIT Warangal, BITS Pilani, DTU) with GATE CS/DA, PGEE, and CCMT notes. If Germany/US/UK/etc. are selected, cover TU Dresden, TUM, RWTH Aachen, CMU, Stanford, ETH, etc. ' +
      '- Return jobAndInternshipCases ONLY from locationPreferences.internshipLocations (for Internships) and locationPreferences.jobLocations (for Jobs). ' +
      '- For Internships, strictly honor locationPreferences.internshipHostTypes! When India + IITs/NITs/Colleges AND Companies are requested, include BOTH corporate internships (e.g. Google India, Microsoft IDC/MSR India, NVIDIA India, Flipkart, Razorpay, Amazon India, Sarvam AI) AND academic research internships (e.g. IIT Madras SFP, IIT Kanpur SURGE, IIT Bombay, IIT Delhi, IISc Bengaluru, IIIT Hyderabad CVIT/LTRC, NIT Trichy, NIT Surathkal, top regional colleges). ' +
      '- Enforce strict TRANSITIVE CALIBRATION across Reach -> Target -> High-Probability tiers and include concrete edgeCaseAdvisories. ' +
      '- For every Internship and Job item, populate tuitionOrCompNote with a concrete, realistic estimated salary or monthly stipend range in the local market currency (e.g. Est. ₹1.0L–₹1.3L / mo, Est. ₹28L–₹42L / yr, Est. $180k–$240k / yr, Est. €70k–€100k / yr). ' +
      '- For portalUrl, only provide stable official root/admissions/careers HTTPS URLs (never guess deep sub-paths that 404 or redirect to login). Note clearly in intakeOrTimeline against currentDate whether applications are open now or Upcoming.',
    responseSchema,
    depth: 'minimal',
    timeoutMs: 22000,
  });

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
      estimatedSalary: {
        type: Type.STRING,
        description:
          "For Internship or Job, provide a realistic estimated monthly stipend or annual compensation range in local currency (e.g., 'Est. ₹1.0L – ₹1.3L / mo stipend' or 'Est. $170k – $225k / yr'); return '' for Master's.",
      },
      sourceUrl: { type: Type.STRING, description: 'Official HTTPS portal URL for the program or company careers.' },
      matchScore: { type: Type.INTEGER },
      hardEligibilityScore: { type: Type.INTEGER },
      softAlignmentScore: { type: Type.INTEGER },
      eligibilityStatus: {
        type: Type.STRING,
        description: "One of: 'Likely Eligible', 'Conditional / Verify Cutoff', or 'Eligibility Gap'",
      },
      eligibilityNotes: { type: Type.STRING },
      recommendationBand: {
        type: Type.STRING,
        description: "One of: 'Strong Fit / Target', 'Stretch / Reach', or 'Bridge Gaps First'",
      },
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
      'estimatedSalary',
      'sourceUrl',
      'matchScore',
      'hardEligibilityScore',
      'softAlignmentScore',
      'eligibilityStatus',
      'eligibilityNotes',
      'recommendationBand',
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
    studentProfile: {
      degreeYear: profile.degreeYear,
      university: profile.university,
      gpa: profile.gpa,
      academicHighlights: (profile.academicHighlights || []).map((h) =>
        redactSensitiveResumePii(h)
      ),
      domains: profile.domains,
      skills: profile.skills,
      resumeSummary: redactSensitiveResumePii(profile.resumeSummary || ''),
    },
  });

  const response = await generateContentWithFailover(ai, {
    contents: `Resolve this requested university, IIT/NIT/college program, internship, or company role into a structured opportunity and score it using track-specific criteria (hard eligibility vs soft alignment):\n${payload}`,
    systemInstruction:
      'You resolve any real university program (Indian IITs/NITs/IIITs/IISc, German TU9 like TU Dresden/TUM, US/UK/global) or company role into structured opportunity metadata and evaluate fit using the track-specific rubric (Master\'s = degree/GPA/ECTS/GATE/GRE/intake; Internship = enrollment/cohort timing/projects/stack; Job = graduation/work auth/production scale/stack). Separate hardEligibilityScore from softAlignmentScore, label recommendationBand honestly (Strong Fit / Target, Stretch / Reach, or Bridge Gaps First), and compare intake/deadline strictly against currentDate (Upcoming vs Open/Closing Soon/Rolling). Only provide a stable official root/admissions/careers HTTPS URL if known.',
    responseSchema,
    depth: 'minimal',
  });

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
  const rubric = TRACK_RUBRICS[category] || TRACK_RUBRICS.Job;

  const rawWin = String(parsed.windowStatus ?? 'Open');
  const windowStatus =
    rawWin === 'Closing Soon' || rawWin === 'Rolling' || rawWin === 'Upcoming' ? rawWin : 'Open';

  const rawUrl = String(parsed.sourceUrl ?? '');
  const sourceUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl.slice(0, 500) : '';

  const rawMatchScore = Math.max(0, Math.min(100, Math.round(Number(parsed.matchScore) || 70)));
  const hardEligibilityScore = Math.max(
    0,
    Math.min(100, Math.round(Number(parsed.hardEligibilityScore) || rawMatchScore))
  );
  const softAlignmentScore = Math.max(
    0,
    Math.min(100, Math.round(Number(parsed.softAlignmentScore) || rawMatchScore))
  );
  const eligibilityStatus = sanitizeEligibilityStatus(parsed.eligibilityStatus, hardEligibilityScore);
  const matchScore = calibrateTrackScore(
    category,
    rawMatchScore,
    hardEligibilityScore,
    softAlignmentScore,
    eligibilityStatus
  );

  const deadlineDate = String(parsed.deadlineDate ?? 'Rolling').slice(0, 40);
  const nowIso = new Date().toISOString();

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
    deadlineDate,
    windowStatus,
    deadlineConfidence: inferDeadlineConfidence({ deadlineDate, windowStatus }),
    lastVerifiedAt: nowIso,
    trackRubricLabel: rubric.label,
    estimatedSalary:
      category === 'Internship' || category === 'Job'
        ? String(
            parsed.estimatedSalary ||
              inferEstimatedSalary({
                category,
                title: parsed.title || query,
                organization: parsed.organization || query,
                location: parsed.location || preferredLocation,
              })
          ).slice(0, 120)
        : '',
    sourceUrl,
    matchScore,
    hardEligibilityScore,
    softAlignmentScore,
    eligibilityStatus,
    eligibilityNotes: String(
      parsed.eligibilityNotes ||
        inferEligibilityRequirements({ category, title: parsed.title, organization: parsed.organization })
    ).slice(0, 320),
    recommendationBand: sanitizeRecommendationBand(
      parsed.recommendationBand,
      matchScore,
      eligibilityStatus
    ),
    matchExplanation: String(parsed.matchExplanation ?? '').slice(0, 1000),
    matchedSkills: Array.isArray(parsed.matchedSkills)
      ? parsed.matchedSkills.map((s) => String(s).slice(0, 80)).slice(0, 20)
      : [],
    missingSkills: Array.isArray(parsed.missingSkills)
      ? parsed.missingSkills.map((s) => String(s).slice(0, 80)).slice(0, 20)
      : [],
  };
}
