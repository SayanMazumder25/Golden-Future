export const ALLOWED_TRACKS = ['Internship', "Master's", 'Job'];

export function sanitizeTrackList(raw) {
  if (!Array.isArray(raw)) return ['Internship', "Master's", 'Job'];
  const filtered = raw.filter((item) => ALLOWED_TRACKS.includes(item));
  return filtered.length > 0 ? filtered.slice(0, 3) : ['Internship', "Master's", 'Job'];
}

export function sanitizeStringArray(raw, maxItems, maxLen) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => (typeof item === 'string' ? item.trim().slice(0, maxLen) : ''))
    .filter(Boolean)
    .slice(0, maxItems);
}

export const TRACK_RUBRICS = {
  "Master's": {
    label: "Master's Admissions Rubric",
    focus: 'Academic degree relevance, GPA/percentage cutoffs, theoretical/math ECTS credits, GATE/GRE/English readiness, LORs/SOP & intake cycle',
  },
  Internship: {
    label: 'Internship Execution Rubric',
    focus: 'Active enrollment & graduation window, hands-on project proof, core stack execution, DSA/research fundamentals & cohort timing',
  },
  Job: {
    label: 'Full-Time Hiring Rubric',
    focus: 'Degree completion & work authorization, production system design/impact, coding & architecture depth, experience & production stack match',
  },
};

export function inferDeadlineConfidence(opp) {
  if (!opp) return 'Confirmed Date';
  if (opp.windowStatus === 'Upcoming') return 'Upcoming Cycle';
  const rawDate = String(opp.deadlineDate || '').trim();
  if (
    opp.windowStatus === 'Rolling' ||
    /rolling|open now/i.test(rawDate)
  ) {
    return 'Rolling Window';
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    return 'Confirmed Date';
  }
  return 'Rolling Window';
}

export function inferEligibilityRequirements(opp) {
  if (opp.eligibilityRequirements) return opp.eligibilityRequirements;
  const text = `${opp.title || ''} ${opp.organization || ''} ${opp.description || ''} ${opp.location || ''}`.toLowerCase();

  if (opp.category === "Master's") {
    if (text.includes('gate') || text.includes('iisc') || text.includes('iit ') || text.includes('ccmt') || text.includes('nit ')) {
      if (text.includes('non-gate') || text.includes('pgee')) {
        return 'B.Tech/B.E. CS or allied degree · IIIT PGEE exam & interview · Minimum CGPA/percentage per institute notice';
      }
      return 'Relevant 4-yr B.Tech/B.E. (or M.Sc) · Valid GATE CS/DA score (where required) · Minimum CGPA/percentage cutoff';
    }
    if (text.includes('germany') || text.includes('dresden') || text.includes('tum') || text.includes('rwth') || text.includes('saarland')) {
      return 'Recognized B.Sc/B.Tech · Strict CS/Math ECTS module match · German grade equivalent & English (IELTS/TOEFL) proof';
    }
    if (text.includes('zurich') || text.includes('epfl') || text.includes('usa') || text.includes('uk') || text.includes('canada') || text.includes('singapore')) {
      return 'High GPA standing (typically 8.5+/10 or 3.6+/4.0) · Strong LORs & SOP · Prerequisite CS/Math coursework & English test';
    }
    return 'Relevant Bachelor’s degree · GPA & prerequisite coursework check · Official test/language scores per intake';
  }

  if (opp.category === 'Internship') {
    if (text.includes('research') || text.includes('fellowship') || text.includes('surge') || text.includes('iit') || text.includes('iisc') || text.includes('iiit')) {
      return 'Currently enrolled pre-final/final-year undergrad or Master’s student · Strong academic CGPA · Faculty/project alignment';
    }
    return 'Currently enrolled degree student (graduating 2027/2028) · Full-time summer/semester availability · Regional work authorization';
  }

  return 'Graduating Bachelor’s/Master’s student (or 0–2 yrs exp) · Valid work authorization in role country · Core stack & CS bar';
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
      if (isFrontier || text.includes('google') || text.includes('microsoft') || text.includes('amazon') || text.includes('atlassian')) {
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
    if (isFrontier || text.includes('google') || text.includes('atlassian') || text.includes('databricks') || text.includes('stripe')) {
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

export function enrichCatalogItemWithMetadata(opp, verifiedAtIso) {
  const rubric = TRACK_RUBRICS[opp.category] || TRACK_RUBRICS.Job;
  return {
    ...opp,
    trackRubricLabel: rubric.label,
    eligibilityRequirements: inferEligibilityRequirements(opp),
    estimatedSalary:
      opp.category === 'Internship' || opp.category === 'Job'
        ? inferEstimatedSalary(opp)
        : '',
    deadlineConfidence: opp.deadlineConfidence || inferDeadlineConfidence(opp),
    lastVerifiedAt: opp.lastVerifiedAt || verifiedAtIso || opp.discoveredAt || new Date().toISOString(),
  };
}

export const BASE_OPPORTUNITY_CATALOG = [
  // ========================
  // MASTER'S — INDIA (IISc, IITs, IIITs, NITs)
  // ========================
  {
    opportunityId: 'opp-iisc-mtech-ai-2027',
    title: 'M.Tech in Artificial Intelligence',
    organization: 'IISc Bengaluru',
    category: "Master's",
    location: 'Bengaluru, India',
    domainTags: ['Artificial Intelligence', 'Machine Learning', 'Deep Learning'],
    requiredSkills: ['Python', 'PyTorch', 'Linear Algebra', 'Probability', 'Algorithms', 'GATE CS/DA'],
    deadlineDate: '2027-03-23',
    windowStatus: 'Upcoming',
    sourceUrl: 'https://www.iisc.ac.in/admissions/',
    sourceType: 'Scheduled Crawl',
    description:
      'India’s flagship research-intensive M.Tech in AI spanning statistical learning, computer vision, NLP, and scalable ML systems (portal typically opens Feb 2027).',
    discoveredAt: '2026-12-09T06:00:00Z',
  },
  {
    opportunityId: 'opp-iitb-mtech-cse-2027',
    title: 'M.Tech in Computer Science & Engineering / AI & Data Science',
    organization: 'IIT Bombay',
    category: "Master's",
    location: 'Mumbai, India',
    domainTags: ['Machine Learning', 'Systems', 'Theoretical CS'],
    requiredSkills: ['C++', 'Python', 'Algorithms', 'Operating Systems', 'Databases', 'GATE CS/DA'],
    deadlineDate: '2027-04-10',
    windowStatus: 'Upcoming',
    sourceUrl: 'https://www.iitb.ac.in/',
    sourceType: 'Scheduled Crawl',
    description:
      'Premier postgraduate CS & AI degree with teaching/research assistantship tracks (COAP/IITB M.Tech portal typically opens Mar 2027).',
    discoveredAt: '2026-12-09T06:00:00Z',
  },
  {
    opportunityId: 'opp-iitm-ms-ai-2027',
    title: 'M.Tech / MS (by Research) in Data Science & AI',
    organization: 'IIT Madras (Wadhwani School of Data Science & AI)',
    category: "Master's",
    location: 'Chennai, India',
    domainTags: ['Data Science', 'Artificial Intelligence', 'Reinforcement Learning'],
    requiredSkills: ['Python', 'PyTorch', 'Statistics', 'Linear Algebra', 'Machine Learning'],
    deadlineDate: '2027-03-31',
    windowStatus: 'Upcoming',
    sourceUrl: 'https://www.iitm.ac.in/',
    sourceType: 'Scheduled Crawl',
    description:
      'Graduate research and taught tracks in deep learning, responsible AI, healthcare ML, and reinforcement learning (admissions cycle opens Mar 2027).',
    discoveredAt: '2026-12-09T06:00:00Z',
  },
  {
    opportunityId: 'opp-iitd-minds-2027',
    title: 'M.Tech in Machine Intelligence & Data Science (MINDS)',
    organization: 'IIT Delhi (Yardi School of AI)',
    category: "Master's",
    location: 'New Delhi, India',
    domainTags: ['Machine Intelligence', 'Data Science', 'Applied AI'],
    requiredSkills: ['Python', 'PyTorch', 'Statistics', 'Algorithms', 'Linear Algebra'],
    deadlineDate: '2027-04-05',
    windowStatus: 'Upcoming',
    sourceUrl: 'https://scai.iitd.ac.in/',
    sourceType: 'Curated Catalog',
    description:
      'Industry-and-research focused postgraduate AI program open to CS/allied engineering graduates via GATE/interview pathways (opens Mar 2027).',
    discoveredAt: '2026-12-08T18:00:00Z',
  },
  {
    opportunityId: 'opp-iiith-ms-cse-2027',
    title: 'MS by Research / M.Tech in CSE & AI (PGEE)',
    organization: 'IIIT Hyderabad',
    category: "Master's",
    location: 'Hyderabad, India',
    domainTags: ['Computer Vision', 'NLP', 'Robotics', 'Systems'],
    requiredSkills: ['C++', 'Python', 'PyTorch', 'Algorithms', 'Machine Learning', 'Research Writing'],
    deadlineDate: '2027-03-20',
    windowStatus: 'Upcoming',
    sourceUrl: 'https://pgadmissions.iiit.ac.in/',
    sourceType: 'Curated Catalog',
    description:
      'Non-GATE PGEE admissions pathway into India’s leading CVIT, Language Technologies, and Robotics research labs (PGEE cycle opens Feb 2027).',
    discoveredAt: '2026-12-08T18:00:00Z',
  },
  {
    opportunityId: 'opp-nitt-mtech-cse-2027',
    title: 'M.Tech in Computer Science & Data Analytics (CCMT)',
    organization: 'NIT Tiruchirappalli (NIT Trichy)',
    category: "Master's",
    location: 'Tiruchirappalli, India',
    domainTags: ['Software Engineering', 'Data Analytics', 'Cloud Computing'],
    requiredSkills: ['Java', 'Python', 'C++', 'SQL', 'Algorithms', 'Operating Systems'],
    deadlineDate: '2027-06-15',
    windowStatus: 'Upcoming',
    sourceUrl: 'https://www.nitt.edu/home/academics/admissions/',
    sourceType: 'Curated Catalog',
    description:
      'Top-ranked NIT postgraduate CS program with strong campus placement pipelines into Bengaluru and Hyderabad tech hubs (CCMT opens May 2027).',
    discoveredAt: '2026-12-08T18:00:00Z',
  },

  // ========================
  // INTERNSHIPS — INDIA (IITs, NITs, IISc, IIITs & COMPANIES)
  // ========================
  {
    opportunityId: 'opp-iitm-sfp-intern-2027',
    title: 'Summer Fellowship Programme — AI, Data Science & Systems',
    organization: 'IIT Madras',
    category: 'Internship',
    location: 'Chennai, India',
    domainTags: ['Artificial Intelligence', 'Data Science', 'Systems Research'],
    requiredSkills: ['Python', 'PyTorch', 'Algorithms', 'Linear Algebra', 'Research Writing'],
    deadlineDate: '2027-03-31',
    windowStatus: 'Upcoming',
    estimatedSalary: 'Est. ₹6,000 – ₹15,000 / mo stipend',
    sourceUrl: 'https://www.iitm.ac.in/',
    sourceType: 'Scheduled Crawl',
    description:
      '2-month funded summer research internship at IIT Madras labs for pre-final year students (portal opens Jan–Feb 2027).',
    discoveredAt: '2026-12-09T06:00:00Z',
  },
  {
    opportunityId: 'opp-iitk-surge-intern-2027',
    title: 'SURGE — Summer Undergraduate Research Internship (CSE & AI)',
    organization: 'IIT Kanpur',
    category: 'Internship',
    location: 'Kanpur, India',
    domainTags: ['Machine Learning', 'Cybersecurity', 'Algorithms'],
    requiredSkills: ['Python', 'C++', 'Machine Learning', 'Algorithms', 'Linux'],
    deadlineDate: '2027-02-28',
    windowStatus: 'Upcoming',
    estimatedSalary: 'Est. ₹10,000 – ₹15,000 / mo stipend',
    sourceUrl: 'https://www.iitk.ac.in/',
    sourceType: 'Scheduled Crawl',
    description:
      'Flagship 8-week research mentorship internship at IIT Kanpur with faculty labs, workshops, and stipend support (portal opens Jan 2027).',
    discoveredAt: '2026-12-09T06:00:00Z',
  },
  {
    opportunityId: 'opp-iisc-summer-intern-2027',
    title: 'Summer Research Internship — Machine Learning & Cloud Systems',
    organization: 'IISc Bengaluru',
    category: 'Internship',
    location: 'Bengaluru, India',
    domainTags: ['Deep Learning', 'Distributed Systems', 'NLP'],
    requiredSkills: ['Python', 'PyTorch', 'C++', 'Distributed Systems', 'Statistics'],
    deadlineDate: '2027-03-15',
    windowStatus: 'Upcoming',
    estimatedSalary: 'Est. ₹12,000 – ₹20,000 / mo stipend',
    sourceUrl: 'https://www.iisc.ac.in/admissions/',
    sourceType: 'Curated Catalog',
    description:
      'Research internship with IISc CSA and CDS faculty groups working on foundation models and systems optimization (opens Feb 2027).',
    discoveredAt: '2026-12-08T18:00:00Z',
  },
  {
    opportunityId: 'opp-nitk-research-intern-2027',
    title: 'Summer Research & Engineering Internship (CSE / AI Labs)',
    organization: 'NIT Surathkal (NITK) & NIT Trichy',
    category: 'Internship',
    location: 'Mangaluru / Tiruchirappalli, India',
    domainTags: ['Applied AI', 'IoT Systems', 'Software Engineering'],
    requiredSkills: ['Python', 'C++', 'Java', 'React', 'Machine Learning'],
    deadlineDate: '2027-04-15',
    windowStatus: 'Upcoming',
    estimatedSalary: 'Est. ₹5,000 – ₹12,000 / mo stipend',
    sourceUrl: 'https://www.nitk.ac.in/',
    sourceType: 'Curated Catalog',
    description:
      'Summer academic internship programs across NIT Surathkal and NIT Trichy computer science and AI engineering departments (opens Feb–Mar 2027).',
    discoveredAt: '2026-12-08T18:00:00Z',
  },
  {
    opportunityId: 'opp-iiith-srishti-intern-2027',
    title: 'Summer Research Internship — Computer Vision & NLP (CVIT / LTRC)',
    organization: 'IIIT Hyderabad',
    category: 'Internship',
    location: 'Hyderabad, India',
    domainTags: ['Computer Vision', 'Natural Language Processing', 'Robotics'],
    requiredSkills: ['Python', 'PyTorch', 'OpenCV', 'Transformers', 'Linux'],
    deadlineDate: '2027-03-20',
    windowStatus: 'Upcoming',
    estimatedSalary: 'Est. ₹10,000 – ₹20,000 / mo stipend',
    sourceUrl: 'https://www.iiit.ac.in/',
    sourceType: 'Curated Catalog',
    description:
      'Hands-on research internship inside India’s top vision, Indic NLP, and autonomous robotics labs (opens Feb 2027).',
    discoveredAt: '2026-12-08T18:00:00Z',
  },
  {
    opportunityId: 'opp-google-india-intern-2027',
    title: 'Software Engineering Intern (Summer 2027)',
    organization: 'Google India',
    category: 'Internship',
    location: 'Bengaluru / Hyderabad, India',
    domainTags: ['Distributed Systems', 'Cloud Infrastructure', 'Applied ML'],
    requiredSkills: ['C++', 'Java', 'Python', 'Algorithms', 'Data Structures', 'SQL'],
    deadlineDate: '2027-01-31',
    windowStatus: 'Open',
    estimatedSalary: 'Est. ₹1.0L – ₹1.3L / mo stipend',
    sourceUrl: 'https://www.google.com/about/careers/applications/students/',
    sourceType: 'Scheduled Crawl',
    description:
      '10-to-12 week product and infrastructure engineering internship across Google Search, Cloud, and AI teams in Bengaluru and Hyderabad.',
    discoveredAt: '2026-12-09T06:00:00Z',
  },
  {
    opportunityId: 'opp-microsoft-india-intern-2027',
    title: 'Software Engineering & Research Intern (IDC / MSR India)',
    organization: 'Microsoft India',
    category: 'Internship',
    location: 'Hyderabad / Bengaluru / Noida, India',
    domainTags: ['Cloud Systems', 'Generative AI', 'Full-Stack Engineering'],
    requiredSkills: ['TypeScript', 'C#', 'Python', 'PyTorch', 'React', 'Azure'],
    deadlineDate: '2027-02-10',
    windowStatus: 'Open',
    estimatedSalary: 'Est. ₹1.1L – ₹1.35L / mo stipend',
    sourceUrl: 'https://careers.microsoft.com/students/us/en',
    sourceType: 'Scheduled Crawl',
    description:
      'Build Copilot infrastructure, Azure distributed services, or applied AI prototypes with Microsoft India Development Center and MSR India.',
    discoveredAt: '2026-12-09T06:00:00Z',
  },
  {
    opportunityId: 'opp-nvidia-india-intern-2027',
    title: 'Deep Learning & Systems Software Intern (India)',
    organization: 'NVIDIA India',
    category: 'Internship',
    location: 'Bengaluru / Pune / Hyderabad, India',
    domainTags: ['GPU Computing', 'AI Inference', 'Systems Engineering'],
    requiredSkills: ['C++', 'Python', 'CUDA', 'PyTorch', 'Linux'],
    deadlineDate: '2027-02-20',
    windowStatus: 'Open',
    estimatedSalary: 'Est. ₹75,000 – ₹1.1L / mo stipend',
    sourceUrl: 'https://www.nvidia.com/en-in/about-nvidia/careers/',
    sourceType: 'Scheduled Crawl',
    description:
      'Work with NVIDIA India engineering teams on TensorRT acceleration, CUDA libraries, and autonomous simulation stacks.',
    discoveredAt: '2026-12-09T06:00:00Z',
  },
  {
    opportunityId: 'opp-razorpay-intern-2027',
    title: 'Backend & Platform Engineering Intern',
    organization: 'Razorpay',
    category: 'Internship',
    location: 'Bengaluru, India',
    domainTags: ['FinTech', 'Backend Infrastructure', 'Distributed Systems'],
    requiredSkills: ['Go', 'Java', 'TypeScript', 'SQL', 'REST APIs', 'Docker'],
    deadlineDate: 'Rolling',
    windowStatus: 'Rolling',
    estimatedSalary: 'Est. ₹45,000 – ₹70,000 / mo stipend',
    sourceUrl: 'https://razorpay.com/careers/',
    sourceType: 'Curated Catalog',
    description:
      'Engineering internship building high-throughput payment gateways, fraud detection services, and merchant APIs.',
    discoveredAt: '2026-12-08T18:00:00Z',
  },

  // ========================
  // FULL-TIME JOBS — INDIA
  // ========================
  {
    opportunityId: 'opp-google-india-swe-2027',
    title: 'Software Engineer, University Graduate (India)',
    organization: 'Google India',
    category: 'Job',
    location: 'Bengaluru / Hyderabad / Pune, India',
    domainTags: ['Distributed Systems', 'Machine Learning', 'Cloud Computing'],
    requiredSkills: ['C++', 'Java', 'Python', 'Go', 'Algorithms', 'Distributed Systems'],
    deadlineDate: '2027-02-15',
    windowStatus: 'Open',
    estimatedSalary: 'Est. ₹32L – ₹48L / yr (total comp)',
    sourceUrl: 'https://www.google.com/about/careers/applications/students/',
    sourceType: 'Scheduled Crawl',
    description:
      'Early-career software engineer building global Search, Ads, Pay, and AI platform infrastructure out of Google India hubs.',
    discoveredAt: '2026-12-09T06:00:00Z',
  },
  {
    opportunityId: 'opp-microsoft-india-sde-2027',
    title: 'Software Engineer / Applied AI Engineer (New Grad)',
    organization: 'Microsoft India',
    category: 'Job',
    location: 'Hyderabad / Bengaluru, India',
    domainTags: ['Applied AI', 'Cloud Infrastructure', 'Full-Stack Engineering'],
    requiredSkills: ['Python', 'TypeScript', 'C++', 'React', 'Azure', 'Distributed Systems'],
    deadlineDate: '2027-02-25',
    windowStatus: 'Open',
    estimatedSalary: 'Est. ₹28L – ₹44L / yr (total comp)',
    sourceUrl: 'https://careers.microsoft.com/',
    sourceType: 'Scheduled Crawl',
    description:
      'Full-time early career engineering role building Azure AI services, developer platforms, and M365 intelligent workflows.',
    discoveredAt: '2026-12-09T06:00:00Z',
  },
  {
    opportunityId: 'opp-flipkart-sde1-2027',
    title: 'Software Development Engineer 1 (SDE-1) & Applied ML',
    organization: 'Flipkart',
    category: 'Job',
    location: 'Bengaluru, India',
    domainTags: ['E-Commerce Scale', 'Distributed Systems', 'Recommendation Systems'],
    requiredSkills: ['Java', 'Go', 'Python', 'SQL', 'Kafka', 'Algorithms'],
    deadlineDate: 'Rolling',
    windowStatus: 'Rolling',
    estimatedSalary: 'Est. ₹26L – ₹38L / yr (total comp)',
    sourceUrl: 'https://www.flipkart.com/',
    sourceType: 'Curated Catalog',
    description:
      'Build low-latency checkout, supply-chain optimization, and personalized search systems serving hundreds of millions of Indian shoppers.',
    discoveredAt: '2026-12-08T18:00:00Z',
  },
  {
    opportunityId: 'opp-sarvamai-engineer-2027',
    title: 'Applied AI & LLM Systems Engineer (Early Career)',
    organization: 'Sarvam AI',
    category: 'Job',
    location: 'Bengaluru, India',
    domainTags: ['Foundation Models', 'Indic LLMs', 'Voice & Inference'],
    requiredSkills: ['Python', 'PyTorch', 'Transformers', 'CUDA', 'FastAPI', 'Docker'],
    deadlineDate: 'Rolling',
    windowStatus: 'Rolling',
    estimatedSalary: 'Est. ₹24L – ₹42L / yr (+ equity)',
    sourceUrl: 'https://www.sarvam.ai/',
    sourceType: 'Curated Catalog',
    description:
      'Train and deploy sovereign multilingual foundation models, speech pipelines, and enterprise AI agents in India.',
    discoveredAt: '2026-12-08T18:00:00Z',
  },
  {
    opportunityId: 'opp-atlassian-india-sde-2027',
    title: 'Software Engineer (2027 Graduate — Remote / Bengaluru)',
    organization: 'Atlassian India',
    category: 'Job',
    location: 'Bengaluru / Remote, India',
    domainTags: ['Developer Tools', 'Cloud Platforms', 'Full-Stack Engineering'],
    requiredSkills: ['Java', 'TypeScript', 'React', 'Node.js', 'SQL', 'AWS'],
    deadlineDate: '2027-01-30',
    windowStatus: 'Open',
    estimatedSalary: 'Est. ₹35L – ₹52L / yr (total comp)',
    sourceUrl: 'https://www.atlassian.com/company/careers',
    sourceType: 'Scheduled Crawl',
    description:
      'Early-career engineering role building Jira, Confluence, and AI developer collaboration tools across distributed teams.',
    discoveredAt: '2026-12-09T06:00:00Z',
  },

  // ========================
  // MASTER'S — GERMANY & EUROPE
  // ========================
  {
    opportunityId: 'opp-tudresden-msc-aiml-2027',
    title: 'MSc Computational Modeling & Simulation (AI & Machine Learning Track)',
    organization: 'TU Dresden',
    category: "Master's",
    location: 'Dresden, Germany',
    domainTags: ['Artificial Intelligence', 'Machine Learning', 'Computational Engineering'],
    requiredSkills: ['Python', 'Machine Learning', 'Linear Algebra', 'Algorithms', 'C++', 'Statistics'],
    deadlineDate: '2027-05-31',
    windowStatus: 'Upcoming',
    sourceUrl: 'https://tu-dresden.de/studium',
    sourceType: 'Curated Catalog',
    description:
      'Tuition-free German Excellence University Master’s program taught in English with AI & ML specializations (Winter intake portal opens Apr 2027).',
    discoveredAt: '2026-12-09T06:00:00Z',
  },
  {
    opportunityId: 'opp-tudresden-msc-dse-2027',
    title: 'MSc Distributed Systems Engineering',
    organization: 'TU Dresden',
    category: "Master's",
    location: 'Dresden, Germany',
    domainTags: ['Distributed Systems', 'Cloud Infrastructure', 'Software Engineering'],
    requiredSkills: ['C++', 'Java', 'Python', 'Distributed Systems', 'Operating Systems', 'Networking'],
    deadlineDate: '2027-05-31',
    windowStatus: 'Upcoming',
    sourceUrl: 'https://tu-dresden.de/studium',
    sourceType: 'Curated Catalog',
    description:
      'English-taught TU9 graduate track focused on fault-tolerant distributed architectures and cloud computing (Winter intake opens Apr 2027).',
    discoveredAt: '2026-12-09T06:00:00Z',
  },
  {
    opportunityId: 'opp-tum-msc-ai-2027',
    title: 'MSc Informatics: AI & Autonomous Systems',
    organization: 'Technical University of Munich (TUM)',
    category: "Master's",
    location: 'Munich, Germany',
    domainTags: ['Robotics', 'Computer Vision', 'AI Safety', 'Machine Learning'],
    requiredSkills: ['Python', 'C++', 'ROS2', 'Computer Vision', 'Linear Algebra', 'Algorithms'],
    deadlineDate: '2027-05-31',
    windowStatus: 'Open',
    sourceUrl: 'https://www.tum.de/en/studies/degree-programs/detail/informatics-master-of-science-msc',
    sourceType: 'Curated Catalog',
    description:
      'QS Top-30 / German Excellence graduate program focusing on machine learning, autonomous agents, perception, and formal verification.',
    discoveredAt: '2026-12-08T18:00:00Z',
  },
  {
    opportunityId: 'opp-rwth-msc-ds-2027',
    title: 'MSc Data Science (Computer Science & Mathematics)',
    organization: 'RWTH Aachen University',
    category: "Master's",
    location: 'Aachen, Germany',
    domainTags: ['Data Science', 'Machine Learning', 'Statistical Modeling'],
    requiredSkills: ['Python', 'PyTorch', 'Statistics', 'SQL', 'Algorithms', 'Linear Algebra'],
    deadlineDate: '2027-03-01',
    windowStatus: 'Open',
    sourceUrl: 'https://www.rwth-aachen.de/go/id/a/?lidx=1',
    sourceType: 'Scheduled Crawl',
    description:
      'TU9 English-taught graduate degree uniting algorithmic machine learning, Bayesian inference, and large-scale data engineering.',
    discoveredAt: '2026-12-09T06:00:00Z',
  },
  {
    opportunityId: 'opp-saarland-msc-cs-2027',
    title: 'MSc Computer Science / Visual Computing & AI',
    organization: 'Saarland University',
    category: "Master's",
    location: 'Saarbrucken, Germany',
    domainTags: ['Artificial Intelligence', 'Computer Vision', 'NLP'],
    requiredSkills: ['Python', 'PyTorch', 'C++', 'Algorithms', 'Machine Learning', 'Research Writing'],
    deadlineDate: '2027-05-15',
    windowStatus: 'Open',
    sourceUrl: 'https://www.uni-saarland.de/en/home.html',
    sourceType: 'Curated Catalog',
    description:
      'Tuition-free English-taught Master’s co-located with Max Planck Institutes (MPI-INF / MPI-SWS) and DFKI AI Research Center.',
    discoveredAt: '2026-12-08T18:00:00Z',
  },
  {
    opportunityId: 'opp-eth-msc-cs-2027',
    title: 'MSc Computer Science (Machine Intelligence Track)',
    organization: 'ETH Zurich',
    category: "Master's",
    location: 'Zurich, Switzerland',
    domainTags: ['Machine Learning', 'Distributed Systems', 'Theoretical CS'],
    requiredSkills: ['Python', 'PyTorch', 'Algorithms', 'Linear Algebra', 'C++', 'Research Writing'],
    deadlineDate: '2026-12-15',
    windowStatus: 'Closing Soon',
    sourceUrl: 'https://ethz.ch/en/studies/master/application.html',
    sourceType: 'Scheduled Crawl',
    description:
      'QS Top-10 research-oriented Master of Science in Computer Science with specialization in Machine Intelligence and large-scale systems.',
    discoveredAt: '2026-12-09T06:00:00Z',
  },
  {
    opportunityId: 'opp-tudelft-msc-cs-2027',
    title: 'MSc Computer Science (Artificial Intelligence Technology)',
    organization: 'TU Delft',
    category: "Master's",
    location: 'Delft, Netherlands',
    domainTags: ['Machine Learning', 'Distributed Systems', 'Software Engineering'],
    requiredSkills: ['Python', 'PyTorch', 'Java', 'Algorithms', 'Distributed Systems', 'Linear Algebra'],
    deadlineDate: '2027-04-01',
    windowStatus: 'Open',
    sourceUrl: 'https://www.tudelft.nl/en/education/programmes/masters/cs/msc-computer-science',
    sourceType: 'Curated Catalog',
    description:
      'QS Top-50 engineering Master’s covering deep learning, multi-agent systems, and scalable software architecture.',
    discoveredAt: '2026-12-08T18:00:00Z',
  },
  {
    opportunityId: 'opp-edinburgh-msc-ai-2027',
    title: 'MSc Artificial Intelligence',
    organization: 'University of Edinburgh',
    category: "Master's",
    location: 'Edinburgh, UK',
    domainTags: ['Artificial Intelligence', 'NLP', 'Reinforcement Learning'],
    requiredSkills: ['Python', 'PyTorch', 'Machine Learning', 'Probability', 'Linear Algebra'],
    deadlineDate: '2027-03-31',
    windowStatus: 'Open',
    sourceUrl: 'https://www.ed.ac.uk/studying/postgraduate/degrees/index.php?r=site/view&id=107',
    sourceType: 'Curated Catalog',
    description:
      'One-year UK QS Top-30 flagship AI degree spanning machine learning theory, natural language processing, and robotics.',
    discoveredAt: '2026-12-08T18:00:00Z',
  },
  {
    opportunityId: 'opp-imperial-msc-ai-2027',
    title: 'MSc Computing (Artificial Intelligence and Machine Learning)',
    organization: 'Imperial College London',
    category: "Master's",
    location: 'London, UK',
    domainTags: ['Machine Learning', 'Deep Learning', 'AI Safety'],
    requiredSkills: ['Python', 'PyTorch', 'C++', 'Mathematics', 'Algorithms', 'Research Writing'],
    deadlineDate: '2027-03-01',
    windowStatus: 'Open',
    sourceUrl: 'https://www.imperial.ac.uk/',
    sourceType: 'Scheduled Crawl',
    description:
      'QS Top-10 intensive one-year graduate degree in statistical ML, computer vision, and symbolic AI.',
    discoveredAt: '2026-12-09T06:00:00Z',
  },

  // ========================
  // MASTER'S — NORTH AMERICA & APAC
  // ========================
  {
    opportunityId: 'opp-cmu-msml-2027',
    title: 'Master of Science in Machine Learning (MSML)',
    organization: 'Carnegie Mellon University',
    category: "Master's",
    location: 'Pittsburgh, USA',
    domainTags: ['Machine Learning', 'Deep Learning', 'Statistical Modeling'],
    requiredSkills: ['Python', 'PyTorch', 'Statistics', 'Probability', 'Linear Algebra', 'Linux'],
    deadlineDate: '2026-12-18',
    windowStatus: 'Closing Soon',
    sourceUrl: 'https://www.cs.cmu.edu/',
    sourceType: 'Scheduled Crawl',
    description:
      'QS Top-20 CS benchmark curriculum in statistical machine learning, optimization, and scalable AI engineering within the School of Computer Science.',
    discoveredAt: '2026-12-09T06:00:00Z',
  },
  {
    opportunityId: 'opp-stanford-mscs-2027',
    title: 'MS in Computer Science (Systems & AI)',
    organization: 'Stanford University',
    category: "Master's",
    location: 'Stanford, USA',
    domainTags: ['Artificial Intelligence', 'Systems', 'Cloud Computing'],
    requiredSkills: ['C++', 'Python', 'Distributed Systems', 'Operating Systems', 'PyTorch'],
    deadlineDate: '2026-12-20',
    windowStatus: 'Closing Soon',
    sourceUrl: 'https://www.stanford.edu/',
    sourceType: 'Scheduled Crawl',
    description:
      'QS Top-5 graduate computer science program featuring deep specialization tracks in Artificial Intelligence and Systems Architecture.',
    discoveredAt: '2026-12-09T06:00:00Z',
  },
  {
    opportunityId: 'opp-gatech-mscs-2027',
    title: 'MS in Computer Science (Machine Learning & Systems)',
    organization: 'Georgia Institute of Technology',
    category: "Master's",
    location: 'Atlanta, USA / Online (OMSCS)',
    domainTags: ['Machine Learning', 'Computing Systems', 'Robotics'],
    requiredSkills: ['Python', 'C++', 'Java', 'Algorithms', 'Machine Learning', 'Distributed Systems'],
    deadlineDate: '2027-02-01',
    windowStatus: 'Open',
    sourceUrl: 'https://www.cc.gatech.edu/degree-programs/master-science-computer-science',
    sourceType: 'Curated Catalog',
    description:
      'Top-10 US CS graduate program offering flexible on-campus research or high-value OMSCS tracks across Machine Learning and Systems.',
    discoveredAt: '2026-12-08T18:00:00Z',
  },
  {
    opportunityId: 'opp-utoronto-mscac-2027',
    title: 'MSc in Applied Computing (AI Concentration)',
    organization: 'University of Toronto',
    category: "Master's",
    location: 'Toronto, Canada',
    domainTags: ['Applied AI', 'Deep Learning', 'Systems'],
    requiredSkills: ['Python', 'PyTorch', 'Algorithms', 'Linear Algebra', 'Software Engineering'],
    deadlineDate: '2026-12-15',
    windowStatus: 'Closing Soon',
    sourceUrl: 'https://web.cs.toronto.edu/graduate/prospective',
    sourceType: 'Scheduled Crawl',
    description:
      'QS Top-25 graduate program combining graduate AI coursework with an 8-month applied research internship in industry or Vector Institute labs.',
    discoveredAt: '2026-12-09T06:00:00Z',
  },
  {
    opportunityId: 'opp-nus-msc-ai-2027',
    title: 'Master of Computing (Artificial Intelligence Specialization)',
    organization: 'National University of Singapore (NUS)',
    category: "Master's",
    location: 'Singapore',
    domainTags: ['Artificial Intelligence', 'Data Engineering', 'Distributed Systems'],
    requiredSkills: ['Python', 'PyTorch', 'Algorithms', 'SQL', 'Machine Learning'],
    deadlineDate: '2027-01-31',
    windowStatus: 'Open',
    sourceUrl: 'https://www.comp.nus.edu.sg/programmes/pg/mcomp-ai/',
    sourceType: 'Curated Catalog',
    description:
      'QS Top-10 global CS Master’s degree focused on deep learning, reasoning systems, and enterprise AI deployment across APAC.',
    discoveredAt: '2026-12-08T18:00:00Z',
  },

  // ========================
  // INTERNSHIPS — US / EUROPE / GLOBAL
  // ========================
  {
    opportunityId: 'opp-stripe-swe-intern-2027',
    title: 'Software Engineering Intern — Distributed Core',
    organization: 'Stripe',
    category: 'Internship',
    location: 'San Francisco, USA / Dublin, Ireland',
    domainTags: ['FinTech', 'Distributed Systems', 'Backend Infrastructure'],
    requiredSkills: ['TypeScript', 'Go', 'Java', 'SQL', 'REST APIs', 'Distributed Systems'],
    deadlineDate: '2027-01-18',
    windowStatus: 'Closing Soon',
    estimatedSalary: 'Est. $8,800 – $10,500 / mo (US) · €4,200 – €5,500 / mo (EU)',
    sourceUrl: 'https://stripe.com/jobs/university',
    sourceType: 'Scheduled Crawl',
    description:
      'Build high-reliability payment routing APIs and ledger pipelines processing millions of global transactions.',
    discoveredAt: '2026-12-09T06:00:00Z',
  },
  {
    opportunityId: 'opp-deepmind-research-intern-2027',
    title: 'Research Intern, Applied Machine Learning',
    organization: 'Google DeepMind',
    category: 'Internship',
    location: 'Mountain View, USA / London, UK',
    domainTags: ['Foundation Models', 'Reinforcement Learning', 'AI Research'],
    requiredSkills: ['Python', 'PyTorch', 'JAX', 'Transformers', 'Distributed Training'],
    deadlineDate: '2027-01-25',
    windowStatus: 'Open',
    estimatedSalary: 'Est. $9,500 – $11,500 / mo (US) · £5,500 – £7,000 / mo (UK)',
    sourceUrl: 'https://www.google.com/about/careers/applications/students/',
    sourceType: 'Scheduled Crawl',
    description:
      '12-to-16 week research internship collaborating with staff scientists on reasoning benchmarks and multimodal architectures.',
    discoveredAt: '2026-12-09T06:00:00Z',
  },
  {
    opportunityId: 'opp-cloudflare-infra-intern-2027',
    title: 'Systems & Edge Infrastructure Intern',
    organization: 'Cloudflare',
    category: 'Internship',
    location: 'Austin, USA / Lisbon, Portugal / Remote',
    domainTags: ['Edge Computing', 'Networking', 'Security'],
    requiredSkills: ['Rust', 'Go', 'Linux', 'TCP/IP', 'Docker'],
    deadlineDate: 'Rolling',
    windowStatus: 'Rolling',
    estimatedSalary: 'Est. $7,500 – $9,200 / mo (US) · €2,800 – €3,800 / mo (EU)',
    sourceUrl: 'https://www.cloudflare.com/careers/',
    sourceType: 'Curated Catalog',
    description:
      'Optimize global edge worker runtimes and zero-trust packet inspection services across 300+ edge locations.',
    discoveredAt: '2026-12-08T18:00:00Z',
  },

  // ========================
  // FULL-TIME JOBS — US / EUROPE / GLOBAL
  // ========================
  {
    opportunityId: 'opp-anthropic-ml-sys-2027',
    title: 'Associate ML Systems Engineer',
    organization: 'Anthropic',
    category: 'Job',
    location: 'San Francisco / New York, USA',
    domainTags: ['LLM Inference', 'AI Safety', 'High-Performance Computing'],
    requiredSkills: ['Python', 'PyTorch', 'CUDA', 'C++', 'Distributed Systems'],
    deadlineDate: 'Rolling',
    windowStatus: 'Rolling',
    estimatedSalary: 'Est. $220k – $310k / yr (+ equity)',
    sourceUrl: 'https://www.anthropic.com/careers',
    sourceType: 'Scheduled Crawl',
    description:
      'Scale inference kernels, evaluation harnesses, and low-latency serving infrastructure for frontier language models.',
    discoveredAt: '2026-12-09T06:00:00Z',
  },
  {
    opportunityId: 'opp-databricks-newgrad-2027',
    title: 'Software Engineer — University Grad (2027)',
    organization: 'Databricks',
    category: 'Job',
    location: 'San Francisco, USA / Amsterdam, Netherlands',
    domainTags: ['Data Platforms', 'Cloud Infrastructure', 'Distributed Systems'],
    requiredSkills: ['Scala', 'Java', 'Python', 'Kubernetes', 'Distributed Systems', 'SQL'],
    deadlineDate: '2027-01-30',
    windowStatus: 'Open',
    estimatedSalary: 'Est. $185k – $245k / yr (US) · €85k – €120k / yr (EU)',
    sourceUrl: 'https://www.databricks.com/company/careers/university-recruiting',
    sourceType: 'Scheduled Crawl',
    description:
      'Full-time new grad engineering role building Apache Spark execution engines and Lakehouse governance layers.',
    discoveredAt: '2026-12-09T06:00:00Z',
  },
  {
    opportunityId: 'opp-deepl-mle-2027',
    title: 'Machine Learning Engineer — Neural Translation & LLMs',
    organization: 'DeepL',
    category: 'Job',
    location: 'Cologne / Berlin / Munich, Germany / Remote EU',
    domainTags: ['Natural Language Processing', 'Deep Learning', 'MLOps'],
    requiredSkills: ['Python', 'PyTorch', 'Transformers', 'Distributed Training', 'Linux'],
    deadlineDate: 'Rolling',
    windowStatus: 'Rolling',
    estimatedSalary: 'Est. €75k – €110k / yr',
    sourceUrl: 'https://www.deepl.com/en/jobs',
    sourceType: 'Curated Catalog',
    description:
      'Train and quantize multilingual transformer models for real-time enterprise translation across Europe.',
    discoveredAt: '2026-12-08T18:00:00Z',
  },
  {
    opportunityId: 'opp-mistral-applied-ai-2027',
    title: 'Applied AI & Inference Engineer',
    organization: 'Mistral AI',
    category: 'Job',
    location: 'Paris, France / London, UK',
    domainTags: ['Foundation Models', 'LLM Inference', 'Applied AI'],
    requiredSkills: ['Python', 'PyTorch', 'CUDA', 'TypeScript', 'Docker', 'REST APIs'],
    deadlineDate: 'Rolling',
    windowStatus: 'Rolling',
    estimatedSalary: 'Est. €80k – €125k / yr (Paris) · £90k – £140k / yr (London)',
    sourceUrl: 'https://mistral.ai/careers/',
    sourceType: 'Curated Catalog',
    description:
      'Deploy enterprise reasoning agents, fine-tuning pipelines, and low-latency model serving stacks.',
    discoveredAt: '2026-12-08T18:00:00Z',
  },
  {
    opportunityId: 'opp-siemens-ai-engineer-2027',
    title: 'Industrial AI & Robotics Software Engineer (Early Career)',
    organization: 'Siemens Technology',
    category: 'Job',
    location: 'Munich / Erlangen / Dresden, Germany',
    domainTags: ['Industrial AI', 'Computer Vision', 'Simulation'],
    requiredSkills: ['Python', 'C++', 'PyTorch', 'Docker', 'Kubernetes', 'Computer Vision'],
    deadlineDate: '2027-03-15',
    windowStatus: 'Open',
    estimatedSalary: 'Est. €62k – €82k / yr',
    sourceUrl: 'https://www.siemens.com/en-us/company/jobs/',
    sourceType: 'Curated Catalog',
    description:
      'Develop foundation vision models, digital twins, and autonomous factory control software in German research hubs.',
    discoveredAt: '2026-12-08T18:00:00Z',
  },
  {
    opportunityId: 'opp-linear-backend-2027',
    title: 'Product & Sync Engine Engineer (Early Career)',
    organization: 'Linear',
    category: 'Job',
    location: 'Remote (Global / US / EU)',
    domainTags: ['Developer Tools', 'Local-First Sync', 'Full-Stack Engineering'],
    requiredSkills: ['TypeScript', 'React', 'Node.js', 'PostgreSQL', 'GraphQL'],
    deadlineDate: 'Rolling',
    windowStatus: 'Rolling',
    estimatedSalary: 'Est. $170k – $230k / yr (+ equity)',
    sourceUrl: 'https://linear.app/careers',
    sourceType: 'Curated Catalog',
    description:
      'Build ultra-low-latency client sync engines, offline state queues, and collaborative issue workflows.',
    discoveredAt: '2026-12-08T18:00:00Z',
  },
];

export const CRAWL_DISCOVERY_WAVE = [
  {
    opportunityId: 'opp-iitd-summer-intern-2027',
    title: 'Summer Research Fellowship — AI, Robotics & Systems',
    organization: 'IIT Delhi',
    category: 'Internship',
    location: 'New Delhi, India',
    domainTags: ['Artificial Intelligence', 'Robotics', 'Systems'],
    requiredSkills: ['Python', 'PyTorch', 'C++', 'Algorithms', 'Research Writing'],
    deadlineDate: '2027-03-15',
    windowStatus: 'Upcoming',
    estimatedSalary: 'Est. ₹10,000 – ₹15,000 / mo stipend',
    sourceUrl: 'https://home.iitd.ac.in/',
    sourceType: 'On-Demand Check',
    description:
      'Summer research fellowship working with IIT Delhi computer science and Yardi School of AI faculty teams (opens Feb 2027).',
    discoveredAt: '2026-12-09T10:00:00Z',
  },
  {
    opportunityId: 'opp-amazon-india-sde-intern-2027',
    title: 'Software Development Engineer (SDE) Intern — India',
    organization: 'Amazon India',
    category: 'Internship',
    location: 'Bengaluru / Hyderabad / Chennai, India',
    domainTags: ['Cloud Infrastructure', 'Distributed Systems', 'Backend'],
    requiredSkills: ['Java', 'C++', 'Python', 'Algorithms', 'AWS', 'Databases'],
    deadlineDate: '2027-02-15',
    windowStatus: 'Open',
    estimatedSalary: 'Est. ₹1.0L – ₹1.25L / mo stipend',
    sourceUrl: 'https://www.amazon.jobs/en',
    sourceType: 'On-Demand Check',
    description:
      'Summer & 6-month SDE internship across AWS, Prime Video, and Retail Systems engineering offices in India.',
    discoveredAt: '2026-12-09T10:00:00Z',
  },
  {
    opportunityId: 'opp-epfl-msc-ds-2027',
    title: 'MSc in Data Science & Computational Engineering',
    organization: 'EPFL',
    category: "Master's",
    location: 'Lausanne, Switzerland',
    domainTags: ['Data Science', 'Machine Learning', 'Optimization'],
    requiredSkills: ['Python', 'Statistics', 'PyTorch', 'SQL', 'Linear Algebra'],
    deadlineDate: '2026-12-16',
    windowStatus: 'Closing Soon',
    sourceUrl: 'https://www.epfl.ch/education/master/programs/data-science/',
    sourceType: 'On-Demand Check',
    description:
      'Interdisciplinary graduate degree bridging statistical inference, large-scale data systems, and computational mathematics.',
    discoveredAt: '2026-12-09T10:00:00Z',
  },
  {
    opportunityId: 'opp-huggingface-ai-grad-2027',
    title: 'Open-Source AI Engineer (New Grad)',
    organization: 'Hugging Face',
    category: 'Job',
    location: 'New York, USA / Paris, France / Remote',
    domainTags: ['Open-Source AI', 'Transformers', 'MLOps'],
    requiredSkills: ['Python', 'PyTorch', 'Transformers', 'TypeScript', 'Docker'],
    deadlineDate: 'Rolling',
    windowStatus: 'Rolling',
    estimatedSalary: 'Est. $150k – $200k / yr (US) · €75k – €105k / yr (EU)',
    sourceUrl: 'https://huggingface.co/',
    sourceType: 'On-Demand Check',
    description:
      'Maintain open-weight model inference pipelines, evaluation leaderboards, and community hub tooling.',
    discoveredAt: '2026-12-09T10:00:00Z',
  },
];
