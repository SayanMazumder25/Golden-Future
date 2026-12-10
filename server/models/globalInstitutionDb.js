const COUNTRY_NAME_TO_CODE = {
  India: 'IN',
  'India Only': 'IN',
  'United States': 'US',
  USA: 'US',
  Germany: 'DE',
  'Germany & EU': 'DE',
  'United Kingdom': 'GB',
  UK: 'GB',
  Switzerland: 'CH',
  Canada: 'CA',
  Singapore: 'SG',
  Netherlands: 'NL',
  Sweden: 'SE',
  France: 'FR',
};

const UNIVERSITY_OR_COMPANY_ALIASES = {
  vit: 'Vellore Institute of Technology',
  bits: 'Birla Institute of Technology and Science',
  dtu: 'Delhi Technological University',
  nsut: 'Netaji Subhas University of Technology',
  nsit: 'Netaji Subhas University of Technology',
  coep: 'COEP Technological University',
  vjti: 'Veermata Jijabai Technological Institute',
  rvce: 'R. V. College of Engineering',
  srm: 'SRM Institute of Science and Technology',
  manipal: 'Manipal Academy of Higher Education',
  ict: 'Institute of Chemical Technology',
  ju: 'Jadavpur University',
  jadavpur: 'Jadavpur University',
  anna: 'Anna University',
  rwth: 'RWTH Aachen University',
  kit: 'Karlsruhe Institute of Technology',
  tu9: 'Technical University of Munich',
  tum: 'Technical University of Munich',
  lmu: 'Ludwig-Maximilians-Universität München',
  epfl: 'École Polytechnique Fédérale de Lausanne',
  eth: 'ETH Zurich',
  cmu: 'Carnegie Mellon University',
  uiuc: 'University of Illinois Urbana-Champaign',
  ucla: 'University of California, Los Angeles',
  ucsd: 'University of California, San Diego',
  ucb: 'University of California, Berkeley',
  utexas: 'The University of Texas at Austin',
  gatech: 'Georgia Institute of Technology',
  nus: 'National University of Singapore',
  ntu: 'Nanyang Technological University',
  kaist: 'Korea Advanced Institute of Science and Technology',
  uoft: 'University of Toronto',
  ubc: 'University of British Columbia',
  imperial: 'Imperial College London',
  ucl: 'University College London',
  tcs: 'Tata Consultancy Services',
  infy: 'Infosys',
  hcl: 'HCLTech',
  msft: 'Microsoft',
  goog: 'Google',
  amzn: 'Amazon',
  nvda: 'NVIDIA',
  jpmc: 'JPMorgan Chase',
  gs: 'Goldman Sachs',
  ms: 'Morgan Stanley',
  isro: 'Indian Space Research Organisation',
  drdo: 'Defence Research and Development Organisation',
  barc: 'Bhabha Atomic Research Centre',
  tifr: 'Tata Institute of Fundamental Research',
};

function expandOrganizationQuery(rawQuery) {
  const tokens = rawQuery.trim().split(/\s+/).filter(Boolean);
  const candidates = [rawQuery.trim()];

  const expandedTokens = tokens.map((tok) => {
    const clean = tok.toLowerCase().replace(/[^a-z0-9]/g, '');
    return UNIVERSITY_OR_COMPANY_ALIASES[clean] || tok;
  });
  const expanded = expandedTokens.join(' ');
  if (expanded.toLowerCase() !== rawQuery.trim().toLowerCase()) {
    candidates.push(expanded);
  }

  for (const tok of tokens) {
    const clean = tok.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (UNIVERSITY_OR_COMPANY_ALIASES[clean]) {
      candidates.push(UNIVERSITY_OR_COMPANY_ALIASES[clean]);
    }
  }

  const longestToken = [...tokens].sort((a, b) => b.length - a.length)[0];
  if (tokens.length > 1 && longestToken && longestToken.length >= 4) {
    candidates.push(longestToken);
  }

  return Array.from(new Set(candidates));
}

function classifyInstitutionTier(entityType, citedByCount, worksCount, description = '') {
  if (entityType === 'company') {
    const d = description.toLowerCase();
    if (
      citedByCount >= 500_000 ||
      d.includes('multinational') ||
      d.includes('big tech') ||
      d.includes('frontier') ||
      d.includes('semiconductor')
    ) {
      return 'Tier-1 Global Tech / Frontier';
    }
    return 'High-Growth / Enterprise Company';
  }
  if (entityType === 'research_lab') {
    return 'Research Lab / Institute';
  }
  if (citedByCount >= 2_500_000 || worksCount >= 90_000) {
    return 'Global Top Research';
  }
  if (citedByCount >= 200_000 || worksCount >= 12_000) {
    return 'Strong Research University';
  }
  return 'Accredited University';
}

function normalizeUrl(raw) {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed.slice(0, 300);
  if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(trimmed)) return `https://${trimmed}`.slice(0, 300);
  return '';
}

function cleanCity(raw) {
  if (!raw) return '';
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed.toLowerCase() === 'null' || trimmed.toLowerCase() === 'undefined') {
    return '';
  }
  return trimmed;
}

function inferEntityTypeFromDescription(desc) {
  const d = desc.toLowerCase();
  if (
    d.includes('university') ||
    d.includes('college') ||
    d.includes('institute of technology') ||
    d.includes('higher education') ||
    d.includes('polytechnic') ||
    d.includes('engineering school') ||
    d.includes('business school') ||
    d.includes('educational institution')
  ) {
    return 'university';
  }
  if (
    d.includes('research institute') ||
    d.includes('research center') ||
    d.includes('research centre') ||
    d.includes('research organisation') ||
    d.includes('research organization') ||
    d.includes('space agency') ||
    d.includes('laboratory')
  ) {
    return 'research_lab';
  }
  if (
    d.includes('company') ||
    d.includes('corporation') ||
    d.includes('startup') ||
    d.includes('enterprise') ||
    d.includes('fintech') ||
    d.includes('software') ||
    d.includes('technology') ||
    d.includes('e-commerce') ||
    d.includes('ecommerce') ||
    d.includes('conglomerate') ||
    d.includes('bank') ||
    d.includes('financial services') ||
    d.includes('multinational') ||
    d.includes('platform') ||
    d.includes('firm') ||
    d.includes('business') ||
    d.includes('subsidiary') ||
    d.includes('marketplace') ||
    d.includes('manufacturer') ||
    d.includes('semiconductor') ||
    d.includes('consulting') ||
    d.includes('broker') ||
    d.includes('payment')
  ) {
    return 'company';
  }
  return null;
}

function inferCountryFromText(text) {
  const lower = text.toLowerCase();
  if (lower.includes('indian') || lower.includes('india') || lower.includes('bengaluru') || lower.includes('mumbai') || lower.includes('delhi')) {
    return { country: 'India', countryCode: 'IN' };
  }
  if (lower.includes('american') || lower.includes('united states') || lower.includes('u.s.') || lower.includes('california')) {
    return { country: 'United States', countryCode: 'US' };
  }
  if (lower.includes('german') || lower.includes('germany') || lower.includes('munich') || lower.includes('berlin')) {
    return { country: 'Germany', countryCode: 'DE' };
  }
  if (lower.includes('british') || lower.includes('united kingdom') || lower.includes('london')) {
    return { country: 'United Kingdom', countryCode: 'GB' };
  }
  if (lower.includes('swiss') || lower.includes('switzerland') || lower.includes('zurich')) {
    return { country: 'Switzerland', countryCode: 'CH' };
  }
  if (lower.includes('singapore')) {
    return { country: 'Singapore', countryCode: 'SG' };
  }
  if (lower.includes('canadian') || lower.includes('canada')) {
    return { country: 'Canada', countryCode: 'CA' };
  }
  if (lower.includes('french') || lower.includes('france') || lower.includes('paris')) {
    return { country: 'France', countryCode: 'FR' };
  }
  return { country: 'Global', countryCode: '' };
}

class GlobalInstitutionCrawlerDb {
  constructor() {
    this.institutions = new Map();
    this.queryCache = new Map();
    this.lastGlobalCrawlAt = '';
    this.crawlInFlight = null;
    this.openAlexCooldownUntil = 0;
    this.seedBaseline();
  }

  seedBaseline() {
    const now = new Date().toISOString();
    const baseline = [
      {
        id: 'curated-iisc-bengaluru',
        name: 'Indian Institute of Science (IISc Bengaluru)',
        entityType: 'university',
        country: 'India',
        countryCode: 'IN',
        city: 'Bengaluru',
        homepageUrl: 'https://iisc.ac.in',
        description: 'Premier Indian public research university for M.Tech, PhD & Summer Fellowships',
        worksCount: 68000,
        citedByCount: 1650000,
        researchTier: 'Global Top Research',
        source: 'Curated Index',
      },
      {
        id: 'curated-iit-bombay',
        name: 'Indian Institute of Technology Bombay (IIT Bombay)',
        entityType: 'university',
        country: 'India',
        countryCode: 'IN',
        city: 'Mumbai',
        homepageUrl: 'https://www.iitb.ac.in',
        description: 'Top Indian engineering & research institute',
        worksCount: 54000,
        citedByCount: 1180000,
        researchTier: 'Strong Research University',
        source: 'Curated Index',
      },
      {
        id: 'curated-iit-madras',
        name: 'Indian Institute of Technology Madras (IIT Madras)',
        entityType: 'university',
        country: 'India',
        countryCode: 'IN',
        city: 'Chennai',
        homepageUrl: 'https://www.iitm.ac.in',
        description: 'NIRF #1 Indian Institute of Technology & AI research hub',
        worksCount: 53000,
        citedByCount: 1120000,
        researchTier: 'Strong Research University',
        source: 'Curated Index',
      },
      {
        id: 'curated-iit-delhi',
        name: 'Indian Institute of Technology Delhi (IIT Delhi)',
        entityType: 'university',
        country: 'India',
        countryCode: 'IN',
        city: 'New Delhi',
        homepageUrl: 'https://home.iitd.ac.in',
        description: 'Premier Indian Institute of Technology in New Delhi',
        worksCount: 52000,
        citedByCount: 1100000,
        researchTier: 'Strong Research University',
        source: 'Curated Index',
      },
      {
        id: 'curated-nit-trichy',
        name: 'National Institute of Technology Tiruchirappalli (NIT Trichy)',
        entityType: 'university',
        country: 'India',
        countryCode: 'IN',
        city: 'Tiruchirappalli',
        homepageUrl: 'https://www.nitt.edu',
        description: 'Top National Institute of Technology in India',
        worksCount: 18500,
        citedByCount: 310000,
        researchTier: 'Strong Research University',
        source: 'Curated Index',
      },
      {
        id: 'curated-iiit-hyderabad',
        name: 'International Institute of Information Technology Hyderabad (IIIT Hyderabad)',
        entityType: 'university',
        country: 'India',
        countryCode: 'IN',
        city: 'Hyderabad',
        homepageUrl: 'https://www.iiit.ac.in',
        description: 'Leading Indian CS, AI/CV & systems research university',
        worksCount: 11500,
        citedByCount: 210000,
        researchTier: 'Strong Research University',
        source: 'Curated Index',
      },
      {
        id: 'curated-tu-dresden',
        name: 'Technische Universität Dresden (TU Dresden)',
        entityType: 'university',
        country: 'Germany',
        countryCode: 'DE',
        city: 'Dresden',
        homepageUrl: 'https://tu-dresden.de',
        description: 'German Excellence & TU9 public research university',
        worksCount: 150000,
        citedByCount: 4600000,
        researchTier: 'Global Top Research',
        source: 'Curated Index',
      },
      {
        id: 'curated-tum',
        name: 'Technical University of Munich (TUM)',
        entityType: 'university',
        country: 'Germany',
        countryCode: 'DE',
        city: 'Munich',
        homepageUrl: 'https://www.tum.de',
        description: 'German TU9 top engineering & AI university',
        worksCount: 210000,
        citedByCount: 7200000,
        researchTier: 'Global Top Research',
        source: 'Curated Index',
      },
      {
        id: 'curated-cmu',
        name: 'Carnegie Mellon University',
        entityType: 'university',
        country: 'United States',
        countryCode: 'US',
        city: 'Pittsburgh',
        homepageUrl: 'https://www.cmu.edu',
        description: 'Global Top 20 Computer Science & AI university',
        worksCount: 190000,
        citedByCount: 8200000,
        researchTier: 'Global Top Research',
        source: 'Curated Index',
      },
      {
        id: 'curated-eth-zurich',
        name: 'ETH Zurich',
        entityType: 'university',
        country: 'Switzerland',
        countryCode: 'CH',
        city: 'Zurich',
        homepageUrl: 'https://ethz.ch',
        description: 'Swiss Federal Institute of Technology (Global Top 10)',
        worksCount: 225000,
        citedByCount: 9100000,
        researchTier: 'Global Top Research',
        source: 'Curated Index',
      },
      {
        id: 'curated-co-google',
        name: 'Google (Google India & Global Engineering)',
        entityType: 'company',
        country: 'United States',
        countryCode: 'US',
        city: 'Mountain View / Bengaluru / Hyderabad',
        homepageUrl: 'https://careers.google.com',
        description: 'Global technology leader — Software Engineering, Cloud & DeepMind AI',
        worksCount: 42000,
        citedByCount: 1950000,
        researchTier: 'Tier-1 Global Tech / Frontier',
        source: 'Curated Index',
      },
      {
        id: 'curated-co-microsoft',
        name: 'Microsoft (IDC India & Global)',
        entityType: 'company',
        country: 'United States',
        countryCode: 'US',
        city: 'Redmond / Hyderabad / Bengaluru',
        homepageUrl: 'https://careers.microsoft.com',
        description: 'Global enterprise software, Azure Cloud & Microsoft Research',
        worksCount: 38000,
        citedByCount: 1700000,
        researchTier: 'Tier-1 Global Tech / Frontier',
        source: 'Curated Index',
      },
      {
        id: 'curated-co-nvidia',
        name: 'NVIDIA (India Graphics & Global AI)',
        entityType: 'company',
        country: 'United States',
        countryCode: 'US',
        city: 'Santa Clara / Bengaluru / Pune',
        homepageUrl: 'https://www.nvidia.com/en-us/about-nvidia/careers/',
        description: 'AI compute, GPU architecture, CUDA & robotics systems company',
        worksCount: 9500,
        citedByCount: 620000,
        researchTier: 'Tier-1 Global Tech / Frontier',
        source: 'Curated Index',
      },
      {
        id: 'curated-co-amazon',
        name: 'Amazon (AWS & Amazon India)',
        entityType: 'company',
        country: 'United States',
        countryCode: 'US',
        city: 'Seattle / Bengaluru / Chennai / Hyderabad',
        homepageUrl: 'https://www.amazon.jobs',
        description: 'Cloud infrastructure, distributed systems, e-commerce & applied ML',
        worksCount: 14000,
        citedByCount: 540000,
        researchTier: 'Tier-1 Global Tech / Frontier',
        source: 'Curated Index',
      },
      {
        id: 'curated-co-stripe',
        name: 'Stripe',
        entityType: 'company',
        country: 'United States',
        countryCode: 'US',
        city: 'San Francisco / Bengaluru / Dublin',
        homepageUrl: 'https://stripe.com/jobs',
        description: 'Global financial infrastructure & payments platform',
        worksCount: 0,
        citedByCount: 0,
        researchTier: 'Tier-1 Global Tech / Frontier',
        source: 'Curated Index',
      },
      {
        id: 'curated-co-databricks',
        name: 'Databricks',
        entityType: 'company',
        country: 'United States',
        countryCode: 'US',
        city: 'San Francisco / Bengaluru',
        homepageUrl: 'https://www.databricks.com/company/careers',
        description: 'Data lakehouse & enterprise AI engineering platform',
        worksCount: 0,
        citedByCount: 0,
        researchTier: 'Tier-1 Global Tech / Frontier',
        source: 'Curated Index',
      },
      {
        id: 'curated-co-razorpay',
        name: 'Razorpay',
        entityType: 'company',
        country: 'India',
        countryCode: 'IN',
        city: 'Bengaluru',
        homepageUrl: 'https://razorpay.com/jobs/',
        description: 'Indian fintech payments & banking infrastructure leader',
        worksCount: 0,
        citedByCount: 0,
        researchTier: 'High-Growth / Enterprise Company',
        source: 'Curated Index',
      },
      {
        id: 'curated-co-flipkart',
        name: 'Flipkart',
        entityType: 'company',
        country: 'India',
        countryCode: 'IN',
        city: 'Bengaluru',
        homepageUrl: 'https://www.flipkartcareers.com',
        description: 'Indian e-commerce, supply chain & applied ML engineering',
        worksCount: 0,
        citedByCount: 0,
        researchTier: 'High-Growth / Enterprise Company',
        source: 'Curated Index',
      },
      {
        id: 'curated-co-zerodha',
        name: 'Zerodha',
        entityType: 'company',
        country: 'India',
        countryCode: 'IN',
        city: 'Bengaluru',
        homepageUrl: 'https://zerodha.com/careers/',
        description: 'Indian fintech brokerage & low-latency trading systems company',
        worksCount: 0,
        citedByCount: 0,
        researchTier: 'High-Growth / Enterprise Company',
        source: 'Curated Index',
      },
      {
        id: 'curated-co-sarvam',
        name: 'Sarvam AI',
        entityType: 'company',
        country: 'India',
        countryCode: 'IN',
        city: 'Bengaluru',
        homepageUrl: 'https://www.sarvam.ai',
        description: 'Indian sovereign foundation models & voice AI research startup',
        worksCount: 0,
        citedByCount: 0,
        researchTier: 'High-Growth / Enterprise Company',
        source: 'Curated Index',
      },
      {
        id: 'curated-co-zoho',
        name: 'Zoho Corporation',
        entityType: 'company',
        country: 'India',
        countryCode: 'IN',
        city: 'Chennai',
        homepageUrl: 'https://www.zoho.com/careers/',
        description: 'Indian global SaaS & enterprise software product company',
        worksCount: 0,
        citedByCount: 0,
        researchTier: 'High-Growth / Enterprise Company',
        source: 'Curated Index',
      },
      {
        id: 'curated-co-atlassian',
        name: 'Atlassian (India & Global)',
        entityType: 'company',
        country: 'India',
        countryCode: 'IN',
        city: 'Bengaluru / Sydney',
        homepageUrl: 'https://www.atlassian.com/company/careers',
        description: 'Global developer collaboration & cloud engineering company',
        worksCount: 0,
        citedByCount: 0,
        researchTier: 'Tier-1 Global Tech / Frontier',
        source: 'Curated Index',
      },
      {
        id: 'curated-co-tcs-research',
        name: 'Tata Consultancy Services (TCS Research)',
        entityType: 'company',
        country: 'India',
        countryCode: 'IN',
        city: 'Mumbai / Pune / Bengaluru',
        homepageUrl: 'https://www.tcs.com/careers',
        description: 'Indian multinational IT consulting & industrial AI research enterprise',
        worksCount: 4800,
        citedByCount: 89000,
        researchTier: 'High-Growth / Enterprise Company',
        source: 'Curated Index',
      },
      {
        id: 'curated-co-mistral',
        name: 'Mistral AI',
        entityType: 'company',
        country: 'France',
        countryCode: 'FR',
        city: 'Paris',
        homepageUrl: 'https://mistral.ai/careers/',
        description: 'European frontier open-weight LLM research lab & company',
        worksCount: 0,
        citedByCount: 0,
        researchTier: 'Tier-1 Global Tech / Frontier',
        source: 'Curated Index',
      },
      {
        id: 'curated-co-deepl',
        name: 'DeepL',
        entityType: 'company',
        country: 'Germany',
        countryCode: 'DE',
        city: 'Cologne',
        homepageUrl: 'https://www.deepl.com/en/jobs',
        description: 'German neural machine translation & enterprise AI company',
        worksCount: 0,
        citedByCount: 0,
        researchTier: 'High-Growth / Enterprise Company',
        source: 'Curated Index',
      },
      {
        id: 'curated-co-goldman',
        name: 'Goldman Sachs (Bengaluru & Global)',
        entityType: 'company',
        country: 'United States',
        countryCode: 'US',
        city: 'New York / Bengaluru / Hyderabad',
        homepageUrl: 'https://www.goldmansachs.com/careers',
        description: 'Global investment banking, quantitative strats & platform engineering',
        worksCount: 0,
        citedByCount: 0,
        researchTier: 'Tier-1 Global Tech / Frontier',
        source: 'Curated Index',
      },
    ];

    for (const item of baseline) {
      this.upsertInstitution({ ...item, indexedAt: now });
    }
  }

  upsertInstitution(inst) {
    const normalizedName = inst.name.toLowerCase().trim();
    const key = `${inst.entityType}::${normalizedName}::${inst.countryCode.toLowerCase()}`;
    const existing = this.institutions.get(key);
    if (
      !existing ||
      inst.citedByCount > existing.citedByCount ||
      (existing.source === 'Curated Index' && inst.worksCount > existing.worksCount) ||
      (!existing.homepageUrl && inst.homepageUrl)
    ) {
      this.institutions.set(key, inst);
    }
  }

  getStats() {
    let universitiesCount = 0;
    let companiesCount = 0;
    for (const inst of this.institutions.values()) {
      if (inst.entityType === 'company') companiesCount += 1;
      else universitiesCount += 1;
    }
    return {
      totalIndexed: this.institutions.size,
      universitiesCount,
      companiesCount,
      lastGlobalCrawlAt: this.lastGlobalCrawlAt,
    };
  }

  async fetchOpenAlex(url, forcedEntityType) {
    if (Date.now() < this.openAlexCooldownUntil) return [];

    const apiKey = process.env.OPENALEX_API_KEY?.trim();
    const finalUrl = apiKey ? `${url}&api_key=${encodeURIComponent(apiKey)}` : url;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    try {
      const res = await fetch(finalUrl, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'GoldenFutureApp/1.0',
        },
      });
      if (res.status === 429 || res.status === 403) {
        this.openAlexCooldownUntil = Date.now() + 30 * 60 * 1000;
        return [];
      }
      if (!res.ok) return [];
      const data = await res.json();
      const rows = Array.isArray(data.results) ? data.results : [];
      const now = new Date().toISOString();

      return rows
        .filter((r) => typeof r.display_name === 'string' && r.display_name.trim().length > 0)
        .map((r) => {
          const worksCount = Number(r.works_count) || 0;
          const citedByCount = Number(r.cited_by_count) || 0;
          const countryCode = String(r.country_code || r.geo?.country_code || '').toUpperCase();
          const entityType =
            forcedEntityType ??
            (r.type === 'company'
              ? 'company'
              : r.type === 'facility'
              ? 'research_lab'
              : 'university');
          return {
            id: String(r.id || `oa-${r.display_name}`).replace('https://openalex.org/', 'oa-'),
            name: String(r.display_name).trim(),
            entityType,
            country: String(r.geo?.country || countryCode || 'Global'),
            countryCode,
            city: cleanCity(r.geo?.city),
            homepageUrl: normalizeUrl(r.homepage_url),
            worksCount,
            citedByCount,
            researchTier: classifyInstitutionTier(entityType, citedByCount, worksCount),
            source: 'OpenAlex Crawler',
            indexedAt: now,
          };
        });
    } catch {
      return [];
    } finally {
      clearTimeout(timeout);
    }
  }

  async fetchHipoLabs(query, countryName) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    try {
      const params = new URLSearchParams();
      params.set('name', query);
      if (countryName && COUNTRY_NAME_TO_CODE[countryName]) {
        const cleanCountry =
          countryName === 'India Only'
            ? 'India'
            : countryName === 'Germany & EU'
            ? 'Germany'
            : countryName;
        params.set('country', cleanCountry);
      }
      const res = await fetch(`http://universities.hipolabs.com/search?${params.toString()}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return [];
      const rows = await res.json();
      if (!Array.isArray(rows)) return [];
      const now = new Date().toISOString();

      return rows
        .slice(0, 10)
        .filter((r) => typeof r.name === 'string' && r.name.trim().length > 0)
        .map((r, idx) => ({
          id: `hipo-${(r.alpha_two_code || 'xx').toLowerCase()}-${idx}-${String(r.name)
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .slice(0, 40)}`,
          name: String(r.name).trim(),
          entityType: 'university',
          country: String(r.country || 'Global'),
          countryCode: String(r.alpha_two_code || '').toUpperCase(),
          city: cleanCity(r['state-province']),
          homepageUrl: normalizeUrl(Array.isArray(r.web_pages) ? r.web_pages[0] : ''),
          worksCount: 0,
          citedByCount: 0,
          researchTier: 'Accredited University',
          source: 'HipoLabs Registry',
          indexedAt: now,
        }));
    } catch {
      return [];
    } finally {
      clearTimeout(timeout);
    }
  }

  async fetchClearbitCompanies(query) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    try {
      const res = await fetch(
        `https://autocomplete.clearbit.com/v1/companies/suggest?query=${encodeURIComponent(query)}`,
        {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        }
      );
      if (!res.ok) return [];
      const rows = await res.json();
      if (!Array.isArray(rows)) return [];
      const now = new Date().toISOString();

      return rows
        .slice(0, 5)
        .filter((r) => typeof r.name === 'string' && r.name.trim().length > 0)
        .map((r) => ({
          id: `cb-${String(r.domain || r.name).toLowerCase().replace(/[^a-z0-9.-]+/g, '-')}`,
          name: String(r.name).trim(),
          entityType: 'company',
          country: 'Global',
          countryCode: '',
          city: '',
          homepageUrl: normalizeUrl(r.domain),
          description: r.domain ? `Verified corporate domain (${r.domain})` : 'Global company',
          worksCount: 0,
          citedByCount: 0,
          researchTier: 'High-Growth / Enterprise Company',
          source: 'Clearbit Company Index',
          indexedAt: now,
        }));
    } catch {
      return [];
    } finally {
      clearTimeout(timeout);
    }
  }

  async fetchWikidataOrganizations(query, entityFilter, countryCodeFilter) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetch(
        `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(
          query
        )}&language=en&format=json&limit=10`,
        {
          signal: controller.signal,
          headers: {
            Accept: 'application/json',
            'User-Agent': 'GoldenFutureApp/1.0 (career-radar)',
          },
        }
      );
      if (!res.ok) return [];
      const data = await res.json();
      const items = Array.isArray(data.search) ? data.search : [];
      const now = new Date().toISOString();

      const results = [];
      for (const item of items) {
        const label = String(item.label ?? '').trim();
        const desc = String(item.description ?? '').trim();
        if (!label || !desc) continue;

        const inferredType = inferEntityTypeFromDescription(desc);
        if (!inferredType) continue;
        if (entityFilter === 'university' && inferredType !== 'university' && inferredType !== 'research_lab') {
          continue;
        }
        if (entityFilter === 'company' && inferredType !== 'company' && inferredType !== 'research_lab') {
          continue;
        }

        const inferredGeo = inferCountryFromText(`${label} ${desc}`);
        if (
          countryCodeFilter &&
          inferredGeo.countryCode &&
          inferredGeo.countryCode !== countryCodeFilter
        ) {
          continue;
        }

        results.push({
          id: `wd-${item.id || label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          name: label,
          entityType: inferredType,
          country: inferredGeo.country,
          countryCode: inferredGeo.countryCode,
          city: '',
          homepageUrl: '',
          description: desc.slice(0, 180),
          worksCount: 0,
          citedByCount: inferredType === 'company' ? 10_000 : 25_000,
          researchTier: classifyInstitutionTier(inferredType, 0, 0, desc),
          source: 'Wikidata Global Index',
          indexedAt: now,
        });
      }

      const wdIds = results
        .map((r) => (r.id.startsWith('wd-Q') ? r.id.slice(3) : ''))
        .filter(Boolean)
        .slice(0, 4);
      if (wdIds.length > 0) {
        try {
          const entRes = await fetch(
            `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${wdIds.join(
              '|'
            )}&props=claims&format=json`,
            {
              signal: controller.signal,
              headers: {
                Accept: 'application/json',
                'User-Agent': 'GoldenFutureApp/1.0 (career-radar)',
              },
            }
          );
          if (entRes.ok) {
            const entData = await entRes.json();
            for (const r of results) {
              const qid = r.id.startsWith('wd-Q') ? r.id.slice(3) : '';
              const website = entData.entities?.[qid]?.claims?.P856?.[0]?.mainsnak?.datavalue?.value;
              if (website) {
                r.homepageUrl = normalizeUrl(website);
              }
            }
          }
        } catch {
          // Optional enrichment
        }
      }

      return results;
    } catch {
      return [];
    } finally {
      clearTimeout(timeout);
    }
  }

  async runCrawlRefresh() {
    if (this.crawlInFlight) return this.crawlInFlight;

    this.crawlInFlight = (async () => {
      try {
        const [globalUnivs, indiaUnivs, globalCompanies] = await Promise.all([
          this.fetchOpenAlex(
            'https://api.openalex.org/institutions?filter=type:education&sort=cited_by_count:desc&per-page=35&select=id,display_name,type,country_code,homepage_url,works_count,cited_by_count,geo',
            'university'
          ),
          this.fetchOpenAlex(
            'https://api.openalex.org/institutions?filter=type:education,country_code:IN&sort=cited_by_count:desc&per-page=35&select=id,display_name,type,country_code,homepage_url,works_count,cited_by_count,geo',
            'university'
          ),
          this.fetchOpenAlex(
            'https://api.openalex.org/institutions?filter=type:company&sort=cited_by_count:desc&per-page=25&select=id,display_name,type,country_code,homepage_url,works_count,cited_by_count,geo',
            'company'
          ),
        ]);

        let added = 0;
        for (const inst of [...globalUnivs, ...indiaUnivs, ...globalCompanies]) {
          this.upsertInstitution(inst);
          added += 1;
        }
        this.lastGlobalCrawlAt = new Date().toISOString();
        return added;
      } finally {
        this.crawlInFlight = null;
      }
    })();

    return this.crawlInFlight;
  }

  async search(query, countryFilter, entityTypeFilter = 'all') {
    const cleanQuery = (query || '').trim();
    const countryCode = countryFilter ? COUNTRY_NAME_TO_CODE[countryFilter] || '' : '';
    const queryVariants = cleanQuery ? expandOrganizationQuery(cleanQuery) : [''];

    const matchesEntityType = (inst) => {
      if (entityTypeFilter === 'all') return true;
      if (entityTypeFilter === 'university') {
        return inst.entityType === 'university' || inst.entityType === 'research_lab';
      }
      return inst.entityType === 'company' || inst.entityType === 'research_lab';
    };

    const findLocalMatches = (terms) =>
      Array.from(this.institutions.values())
        .filter((inst) => {
          if (!matchesEntityType(inst)) return false;
          if (countryCode && inst.countryCode && inst.countryCode !== countryCode) return false;
          if (!cleanQuery) return true;
          const haystack = `${inst.name} ${inst.city} ${inst.country} ${inst.description ?? ''}`.toLowerCase();
          return terms.some((variant) =>
            variant
              .toLowerCase()
              .split(/\s+/)
              .filter(Boolean)
              .every((tok) => haystack.includes(tok))
          );
        })
        .sort((a, b) => {
          const qLower = cleanQuery.toLowerCase();
          const aExact = a.name.toLowerCase().startsWith(qLower) ? 1 : 0;
          const bExact = b.name.toLowerCase().startsWith(qLower) ? 1 : 0;
          if (aExact !== bExact) return bExact - aExact;
          return b.citedByCount - a.citedByCount;
        })
        .slice(0, 14);

    const localMatches = findLocalMatches(queryVariants);

    if (!cleanQuery || cleanQuery.length < 2) {
      return {
        institutions: localMatches,
        sourceUsed: 'crawler_cache',
        totalIndexed: this.institutions.size,
      };
    }

    const cacheKey = `${cleanQuery.toLowerCase()}::${countryCode}::${entityTypeFilter}`;
    const cached = this.queryCache.get(cacheKey);
    if (localMatches.length >= 4 || (cached && Date.now() - cached.ts < 60 * 60 * 1000)) {
      return {
        institutions: localMatches,
        sourceUsed: 'crawler_cache',
        totalIndexed: this.institutions.size,
      };
    }

    const oaTypeFilter =
      entityTypeFilter === 'university'
        ? 'type:education'
        : entityTypeFilter === 'company'
        ? 'type:company'
        : 'type:education|company';
    const filterParam = countryCode ? `${oaTypeFilter},country_code:${countryCode}` : oaTypeFilter;

    let liveResults = [];
    for (const candidate of queryVariants) {
      if (candidate.length < 2) continue;

      const jobs = [this.fetchWikidataOrganizations(candidate, entityTypeFilter, countryCode)];

      if (candidate.length >= 3) {
        const openAlexUrl = `https://api.openalex.org/institutions?search=${encodeURIComponent(
          candidate
        )}&filter=${filterParam}&per-page=8&select=id,display_name,type,country_code,homepage_url,works_count,cited_by_count,geo`;
        jobs.push(this.fetchOpenAlex(openAlexUrl));
      }

      if (entityTypeFilter === 'all' || entityTypeFilter === 'university') {
        jobs.push(this.fetchHipoLabs(candidate, countryFilter));
      }

      if (entityTypeFilter === 'all' || entityTypeFilter === 'company') {
        jobs.push(this.fetchClearbitCompanies(candidate));
      }

      const settled = await Promise.all(jobs);
      liveResults = settled.flat();
      if (liveResults.length > 0) break;
    }

    for (const inst of liveResults) {
      this.upsertInstitution(inst);
    }

    this.queryCache.set(cacheKey, {
      ts: Date.now(),
      ids: liveResults.map((r) => r.id),
    });

    const merged = findLocalMatches(queryVariants);
    const finalResults = merged.length > 0 ? merged : liveResults.slice(0, 12);

    return {
      institutions: finalResults,
      sourceUsed: liveResults.length > 0 ? 'live_global_db' : 'crawler_cache',
      totalIndexed: this.institutions.size,
    };
  }
}

export const globalInstitutionDb = new GlobalInstitutionCrawlerDb();
