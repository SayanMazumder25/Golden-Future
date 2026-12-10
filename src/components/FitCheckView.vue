<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  AlertCircle,
  CheckCircle2,
  Compass,
  ExternalLink,
  Globe2,
  Loader2,
  Search,
  Target,
} from 'lucide-vue-next';
import { formatReadableError } from '../lib/firebase.js';
import { apiRequest } from '../utils/apiClient.js';
import { hasStudentProfileData, TRACK_RUBRICS } from '../utils/matching.js';

const PRESET_TARGETS = [
  { label: 'IIT Madras — Summer Research Fellowship (AI & Systems)', type: 'Internship', region: 'India' },
  { label: 'NIT Surathkal / NIT Trichy — Summer Research Intern', type: 'Internship', region: 'India' },
  { label: 'IISc Bengaluru — M.Tech in Artificial Intelligence', type: "Master's", region: 'India' },
  { label: 'Google India — Software Engineering Intern / SWE', type: 'Job', region: 'India' },
  { label: 'Carnegie Mellon — MS in Machine Learning (MSML)', type: "Master's", region: 'Global' },
  { label: 'TU Dresden — MSc Computational Modeling & Simulation (AI/ML)', type: "Master's", region: 'Germany & EU' },
];

const ENTITY_TABS = [
  { id: 'all', label: 'All' },
  { id: 'university', label: 'Colleges' },
  { id: 'company', label: 'Companies' },
];

const props = defineProps({
  profile: {
    type: Object,
    required: true,
  },
  history: {
    type: Array,
    required: true,
  },
  prefillTarget: {
    type: Object,
    default: null,
  },
  onSaveFitCheck: {
    type: Function,
    required: true,
  },
});

const emit = defineEmits(['open-profile']);

const targetName = ref(
  props.prefillTarget?.targetName ?? 'IIT Madras — Summer Research Fellowship (AI & Systems)'
);
const targetType = ref(props.prefillTarget?.targetType ?? 'Internship');
const preferredLocation = ref('India');
const requirementsContext = ref('');
const running = ref(false);
const error = ref(null);
const activeReport = ref(props.history?.[0] ?? null);
const peerEquivalents = ref([]);
const collegeQuery = ref('');
const entityFilter = ref('all');
const collegeResults = ref([]);
const searchingColleges = ref(false);
const selectedInstitution = ref(null);
const dbStats = ref({
  totalIndexed: 0,
  universitiesCount: 0,
  companiesCount: 0,
});

const profileReady = computed(() => hasStudentProfileData(props.profile));
const selectedTrackRubric = computed(
  () => TRACK_RUBRICS[targetType.value] || TRACK_RUBRICS["Master's"]
);

function getEligibilityStatusClass(status) {
  if (status === 'Met') return 'text-emerald-700';
  if (status === 'Missing') return 'text-rose-700';
  if (status === 'Partial') return 'text-indigo-700';
  return 'text-amber-700';
}

function getBandClass(band) {
  if (band === 'Strong Fit / Target') return 'text-emerald-700';
  if (band === 'Stretch / Reach') return 'text-indigo-700';
  return 'text-amber-700';
}

function formatCheckedAt(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

watch(
  () => props.prefillTarget,
  (next) => {
    if (next) {
      targetName.value = next.targetName;
      targetType.value = next.targetType;
      selectedInstitution.value = null;
    }
  }
);

watch(
  () => props.history,
  (nextHistory) => {
    if (!activeReport.value && Array.isArray(nextHistory) && nextHistory.length > 0) {
      activeReport.value = nextHistory[0];
    }
  }
);

let searchTimer = null;

function scheduleInstitutionSearch() {
  if (searchTimer) clearTimeout(searchTimer);
  const q = collegeQuery.value.trim();
  const filterType = entityFilter.value;
  const loc = preferredLocation.value;

  searchTimer = setTimeout(() => {
    searchingColleges.value = true;
    const countryParam =
      loc === 'India' || loc === 'United States'
        ? `&country=${encodeURIComponent(loc)}`
        : '';
    apiRequest(`/api/institutions/search?q=${encodeURIComponent(q)}&type=${filterType}${countryParam}`)
      .then((res) => {
        collegeResults.value = res.institutions ?? [];
        if (res.stats) {
          dbStats.value = {
            totalIndexed: res.stats.totalIndexed,
            universitiesCount: res.stats.universitiesCount,
            companiesCount: res.stats.companiesCount,
          };
        } else if (typeof res.totalIndexed === 'number') {
          dbStats.value = { ...dbStats.value, totalIndexed: res.totalIndexed };
        }
      })
      .catch(() => {
        collegeResults.value = [];
      })
      .finally(() => {
        searchingColleges.value = false;
      });
  }, 280);
}

watch([collegeQuery, entityFilter, preferredLocation], () => {
  scheduleInstitutionSearch();
});

onMounted(() => {
  scheduleInstitutionSearch();
});

onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer);
});

function selectInstitution(inst) {
  selectedInstitution.value = inst;
  const isCompany = inst.entityType === 'company';
  if (isCompany) {
    const nextType = targetType.value === 'Internship' ? 'Internship' : 'Job';
    targetType.value = nextType;
    targetName.value =
      nextType === 'Internship'
        ? `${inst.name} — Software / AI Engineering Intern`
        : `${inst.name} — Software / AI Engineer`;
  } else {
    const nextType = targetType.value === 'Internship' ? 'Internship' : "Master's";
    targetType.value = nextType;
    targetName.value =
      nextType === 'Internship'
        ? `${inst.name} — Summer Research Internship`
        : `${inst.name} — Master's Program (CS / AI)`;
  }
  if (inst.country === 'India') {
    preferredLocation.value = 'India';
  } else if (inst.country === 'Germany') {
    preferredLocation.value = 'Germany & EU';
  } else if (inst.country === 'United States') {
    preferredLocation.value = 'United States';
  }
}

function handleTargetInput(value) {
  targetName.value = value;
  if (selectedInstitution.value && !value.includes(selectedInstitution.value.name)) {
    selectedInstitution.value = null;
  }
}

async function executeFitCheck(nameToAnalyze, typeToAnalyze) {
  if (!profileReady.value) {
    error.value = 'Upload your resume or enter your skills on the Profile & Resume page first.';
    return;
  }
  if (!nameToAnalyze.trim()) {
    error.value = "Enter a target university, Master's program, company, or role.";
    return;
  }

  running.value = true;
  error.value = null;

  try {
    const data = await apiRequest('/api/fit-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetName: nameToAnalyze.trim(),
        targetType: typeToAnalyze,
        preferredLocation: preferredLocation.value,
        institutionContext: selectedInstitution.value ?? undefined,
        requirementsContext: requirementsContext.value.trim(),
        profile: props.profile,
      }),
    });

    const { peerEquivalents: peers, ...rawReport } = data.report;
    const fullReport = {
      studentId: props.profile.uid,
      ...rawReport,
      targetName: rawReport.targetName || nameToAnalyze.trim(),
      targetType: rawReport.targetType || typeToAnalyze,
    };
    activeReport.value = fullReport;
    peerEquivalents.value = Array.isArray(peers) ? peers : [];

    const firestoreSafeReport = {
      targetName: fullReport.targetName,
      targetType: fullReport.targetType,
      fitScore: fullReport.fitScore,
      verdict: fullReport.verdict,
      summary: fullReport.summary,
      strengths: fullReport.strengths || [],
      gaps: fullReport.gaps || [],
      actionPlan: fullReport.actionPlan || [],
    };
    try {
      await props.onSaveFitCheck(firestoreSafeReport, fullReport);
    } catch (saveErr) {
      error.value = `Your assessment finished, but saving to history hit an issue: ${formatReadableError(saveErr)}`;
    }
  } catch (err) {
    error.value =
      formatReadableError(err) ||
      'Unable to run the fit check right now. Please try again.';
  } finally {
    running.value = false;
  }
}
</script>

<template>
  <div class="max-w-5xl mx-auto space-y-6 sm:space-y-8 min-w-0">
    <div class="border-b border-slate-200 pb-5">
      <h1 class="font-display text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
        University, Company &amp; Role Fit Check
      </h1>
      <p class="text-sm text-slate-600 mt-1.5 max-w-2xl">
        Benchmark your parsed resume against any college, Master&apos;s program, company, startup, or engineering role worldwide to surface eligibility, readiness score, and action steps.
      </p>
    </div>

    <div
      v-if="!profileReady"
      class="bg-white border border-indigo-200 rounded-xl px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 min-w-0"
    >
      <div class="space-y-0.5 min-w-0">
        <p class="text-sm font-semibold text-slate-900">
          Add your resume or skills before running a Fit Check
        </p>
        <p class="text-xs text-slate-600">
          We compare your coursework, projects, and technical stack against the target university or company.
        </p>
      </div>
      <button
        type="button"
        class="px-4 py-2 text-xs font-medium text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        @click="emit('open-profile')"
      >
        Upload Resume / Edit Profile
      </button>
    </div>

    <!-- Input Form -->
    <form
      class="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5 min-w-0"
      @submit.prevent="executeFitCheck(targetName, targetType)"
    >
      <div class="flex flex-wrap items-center gap-2 min-w-0">
        <span class="text-xs font-medium text-slate-500 mr-1 w-full sm:w-auto">Quick targets:</span>
        <button
          v-for="preset in PRESET_TARGETS"
          :key="preset.label"
          type="button"
          class="px-3 py-1.5 text-left text-xs font-medium text-slate-700 bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 rounded-md transition-colors max-w-full whitespace-normal leading-snug"
          @click="
            targetName = preset.label;
            targetType = preset.type;
            preferredLocation = preset.region;
            selectedInstitution = null;
          "
        >
          {{ preset.label }}
        </button>
      </div>

      <!-- Global College & Company Crawler Database Search -->
      <div class="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 sm:p-4 space-y-3 min-w-0">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
          <div class="flex items-center gap-2 text-xs font-semibold text-slate-800 min-w-0">
            <Globe2 class="w-4 h-4 text-indigo-600 shrink-0" />
            <span class="break-words">Global College &amp; Company Crawler Database</span>
          </div>

          <div class="flex flex-wrap items-center gap-2 min-w-0">
            <div class="inline-flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-md max-w-full">
              <button
                v-for="tab in ENTITY_TABS"
                :key="tab.id"
                type="button"
                :class="[
                  'px-2.5 py-1 text-[11px] font-medium rounded transition-colors',
                  entityFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900',
                ]"
                @click="entityFilter = tab.id"
              >
                {{ tab.label }}
              </button>
            </div>

            <span
              v-if="dbStats.totalIndexed > 0"
              class="font-mono tabular-nums text-[11px] text-slate-500 break-words"
            >
              {{ dbStats.universitiesCount }} colleges · {{ dbStats.companiesCount }} companies cached · live global lookup
            </span>
          </div>
        </div>

        <div class="relative min-w-0">
          <Search class="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            v-model="collegeQuery"
            type="search"
            placeholder="Search any college or company worldwide (e.g. VIT Vellore, TU Dresden, Razorpay, Stripe)..."
            class="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-9 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
          />
          <Loader2
            v-if="searchingColleges"
            class="w-4 h-4 text-indigo-600 animate-spin absolute right-3 top-1/2 -translate-y-1/2"
          />
        </div>

        <div
          v-if="collegeResults.length > 0"
          class="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-1 min-w-0"
        >
          <button
            v-for="inst in collegeResults"
            :key="inst.id"
            type="button"
            :class="[
              'text-left rounded-lg border px-3 py-2 transition-colors space-y-0.5 w-full min-w-0 overflow-hidden',
              selectedInstitution?.id === inst.id
                ? 'border-indigo-600 bg-indigo-50/70'
                : 'border-slate-200 bg-white hover:border-indigo-300',
            ]"
            @click="selectInstitution(inst)"
          >
            <div class="flex items-center justify-between gap-2 min-w-0">
              <span class="text-xs font-semibold text-slate-900 truncate">
                {{ inst.name }}
              </span>
              <span class="text-[10px] font-medium text-indigo-700 shrink-0">
                {{
                  inst.entityType === 'company'
                    ? 'Company'
                    : inst.entityType === 'research_lab'
                    ? 'Research Lab'
                    : 'College'
                }}
              </span>
            </div>
            <div class="flex items-center justify-between gap-2 text-[11px] text-slate-500 min-w-0">
              <span class="truncate">
                {{
                  [inst.city, inst.country !== 'Global' ? inst.country : ''].filter(Boolean).join(', ') ||
                  inst.description ||
                  inst.researchTier
                }}
              </span>
              <span class="shrink-0">{{ inst.source }}</span>
            </div>
          </button>
        </div>

        <div
          v-if="selectedInstitution"
          class="flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 min-w-0"
        >
          <span class="break-words min-w-0">
            Verified {{ selectedInstitution.entityType === 'company' ? 'company' : 'institution' }} selected:
            <strong>{{ selectedInstitution.name }}</strong> (
            {{ [selectedInstitution.city, selectedInstitution.country].filter(Boolean).join(', ') }}
            · {{ selectedInstitution.researchTier }})
          </span>
          <a
            v-if="selectedInstitution.homepageUrl"
            :href="selectedInstitution.homepageUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center gap-1 font-medium text-emerald-900 underline underline-offset-2 shrink-0"
          >
            Official Site
            <ExternalLink class="w-3 h-3" />
          </a>
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-12 gap-4">
        <div class="md:col-span-6">
          <label class="block text-sm font-medium text-slate-800 mb-1.5">
            Target University, Company, Program, or Role
          </label>
          <input
            :value="targetName"
            type="text"
            placeholder="e.g. Razorpay — Backend Engineer, IIT Bombay — Research Intern, TU Dresden — MSc AI"
            class="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
            @input="handleTargetInput($event.target.value)"
          />
        </div>

        <div class="md:col-span-3">
          <label class="block text-sm font-medium text-slate-800 mb-1.5">
            Track Category
          </label>
          <select
            v-model="targetType"
            class="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
          >
            <option value="Master's">Master&apos;s Admission</option>
            <option value="Internship">Internship</option>
            <option value="Job">Full-Time Job</option>
          </select>
        </div>

        <div class="md:col-span-3">
          <label class="block text-sm font-medium text-slate-800 mb-1.5">
            Peer Country Scope
          </label>
          <select
            v-model="preferredLocation"
            class="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
          >
            <option value="India">India Only</option>
            <option value="Global">Global (All Regions)</option>
            <option value="Germany & EU">Germany &amp; EU</option>
            <option value="United States">United States</option>
            <option value="UK & Switzerland">UK &amp; Switzerland</option>
          </select>
        </div>
      </div>

      <div class="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 break-words">
        <span class="font-semibold text-slate-800">{{ selectedTrackRubric.label }}:</span>
        {{ selectedTrackRubric.focus }}
      </div>

      <div>
        <label class="block text-sm font-medium text-slate-800 mb-1.5">
          Optional Program Prerequisites or Role Description Notes
        </label>
        <textarea
          v-model="requirementsContext"
          rows="3"
          placeholder="Paste specific admissions prerequisites, GPA cutoffs, or job stack requirements..."
          class="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
        />
      </div>

      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
        <p class="text-xs text-slate-500 break-words">
          Evaluating using
          <span class="font-medium text-slate-700">{{ profile.name || 'Your Profile' }}</span>
          ({{ profile.skills.length }} skills, {{ profile.academicHighlights.length }} academic highlights)
        </p>
        <button
          type="submit"
          :disabled="running"
          class="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-60 transition-colors whitespace-nowrap"
        >
          <template v-if="running">
            <Loader2 class="w-4 h-4 animate-spin" />
            Running Assessment...
          </template>
          <template v-else>
            <Target class="w-4 h-4" />
            Analyze Fit &amp; Gaps
          </template>
        </button>
      </div>

      <div
        v-if="error"
        class="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 break-words overflow-hidden"
      >
        {{ error }}
      </div>
    </form>

    <!-- Active Assessment Result -->
    <section
      v-if="activeReport"
      class="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-6 min-w-0"
    >
      <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-5 min-w-0">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span class="font-semibold text-slate-800">{{ activeReport.targetType }}</span>
            <span aria-hidden="true">·</span>
            <span
              :class="[
                'font-semibold',
                getBandClass(activeReport.recommendationBand || activeReport.verdict),
              ]"
            >
              {{ activeReport.recommendationBand || activeReport.verdict }}
            </span>
            <span aria-hidden="true">·</span>
            <span>{{ activeReport.verdict }}</span>
          </div>
          <h2 class="font-display text-lg sm:text-xl font-semibold text-slate-900 mt-1 break-words">
            {{ activeReport.targetName }}
          </h2>
          <p class="text-xs text-slate-500 mt-1 break-words">
            {{
              activeReport.trackRubricUsed ||
              (TRACK_RUBRICS[activeReport.targetType]
                ? `${TRACK_RUBRICS[activeReport.targetType].label} — ${TRACK_RUBRICS[activeReport.targetType].focus}`
                : '')
            }}
          </p>
        </div>

        <div class="grid grid-cols-3 gap-4 sm:gap-6 shrink-0 border-t lg:border-t-0 pt-3 lg:pt-0 border-slate-100">
          <div class="text-left lg:text-right">
            <span class="block text-[11px] font-medium text-slate-500">Hard Eligibility</span>
            <span class="font-mono tabular-nums text-xl sm:text-2xl font-semibold text-slate-900">
              {{ activeReport.hardEligibilityScore ?? activeReport.fitScore }}/100
            </span>
          </div>
          <div class="text-left lg:text-right">
            <span class="block text-[11px] font-medium text-slate-500">Skill Alignment</span>
            <span class="font-mono tabular-nums text-xl sm:text-2xl font-semibold text-slate-900">
              {{ activeReport.softAlignmentScore ?? activeReport.fitScore }}/100
            </span>
          </div>
          <div class="text-left lg:text-right">
            <span class="block text-[11px] font-medium text-slate-500">Calibrated Fit</span>
            <span
              :class="[
                'font-mono tabular-nums text-2xl sm:text-3xl font-semibold',
                activeReport.fitScore >= 73
                  ? 'text-emerald-700'
                  : activeReport.fitScore >= 55
                  ? 'text-indigo-700'
                  : 'text-amber-700',
              ]"
            >
              {{ activeReport.fitScore }}/100
            </span>
          </div>
        </div>
      </div>

      <p class="text-sm text-slate-700 leading-relaxed break-words">{{ activeReport.summary }}</p>

      <!-- Hard Eligibility & Soft Criteria Breakdown -->
      <div
        v-if="(activeReport.eligibilityChecks || []).length > 0"
        class="rounded-xl border border-slate-200 overflow-hidden"
      >
        <div class="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-display text-xs sm:text-sm font-semibold text-slate-900">
            Transparent Criteria Breakdown (Hard Eligibility vs. Soft Alignment)
          </h3>
          <span class="text-[11px] text-slate-500">
            Evaluated under {{ activeReport.targetType }} rubric
          </span>
        </div>
        <div class="divide-y divide-slate-200">
          <div
            v-for="(chk, idx) in activeReport.eligibilityChecks"
            :key="`${chk.criterion}-${idx}`"
            class="px-4 py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs min-w-0"
          >
            <div class="space-y-0.5 min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-semibold text-slate-900">{{ chk.criterion }}</span>
                <span aria-hidden="true" class="text-slate-300">·</span>
                <span class="text-slate-500">{{ chk.category }}</span>
              </div>
              <p class="text-slate-600 leading-relaxed break-words">{{ chk.detail }}</p>
            </div>
            <span
              :class="[
                'font-semibold whitespace-nowrap shrink-0',
                getEligibilityStatusClass(chk.status),
              ]"
            >
              {{ chk.status }}
            </span>
          </div>
        </div>
      </div>

      <div class="rounded-lg bg-slate-100/80 border border-slate-200 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600 min-w-0">
        <span class="break-words">
          <strong class="text-slate-800">Freshness &amp; Portal Verification:</strong>
          {{
            activeReport.freshnessAdvisory ||
            'Use this report as a decision aid. Admissions windows, cutoffs, and requisitions shift—always confirm final rules on the official portal before submitting.'
          }}
        </span>
        <span
          v-if="formatCheckedAt(activeReport.checkedAt)"
          class="font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap shrink-0"
        >
          Checked {{ formatCheckedAt(activeReport.checkedAt) }}
        </span>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2 border-t border-slate-200">
        <div class="space-y-2.5 min-w-0">
          <div class="flex items-center gap-2 text-sm font-semibold text-emerald-800">
            <CheckCircle2 class="w-4 h-4 shrink-0" />
            <span>Verified Strengths</span>
          </div>
          <ul class="space-y-2 text-sm text-slate-700">
            <li v-for="(item, idx) in activeReport.strengths || []" :key="idx" class="leading-snug break-words">
              {{ item }}
            </li>
          </ul>
        </div>

        <div class="space-y-2.5 min-w-0">
          <div class="flex items-center gap-2 text-sm font-semibold text-amber-800">
            <AlertCircle class="w-4 h-4 shrink-0" />
            <span>Identified Gaps</span>
          </div>
          <ul class="space-y-2 text-sm text-slate-700">
            <li v-for="(item, idx) in activeReport.gaps || []" :key="idx" class="leading-snug break-words">
              {{ item }}
            </li>
          </ul>
        </div>

        <div class="space-y-2.5 min-w-0">
          <div class="flex items-center gap-2 text-sm font-semibold text-indigo-800">
            <Compass class="w-4 h-4 shrink-0" />
            <span>Action Plan</span>
          </div>
          <ul class="space-y-2 text-sm text-slate-700">
            <li v-for="(item, idx) in activeReport.actionPlan || []" :key="idx" class="leading-snug break-words">
              {{ idx + 1 }}. {{ item }}
            </li>
          </ul>
        </div>
      </div>

      <div
        v-if="peerEquivalents.length > 0"
        class="pt-5 border-t border-slate-200 space-y-3 min-w-0"
      >
        <div>
          <h3 class="font-display text-sm font-semibold text-slate-900">
            Transitive Peer &amp; Global Equivalents (Calibrated to This Score)
          </h3>
          <p class="text-xs text-slate-500 mt-0.5">
            Programs and roles calibrated relative to your standing here — click any option to run a dedicated fit check.
          </p>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <button
            v-for="(peer, idx) in peerEquivalents"
            :key="`${peer.name}-${idx}`"
            type="button"
            class="text-left rounded-lg border border-slate-200 p-3.5 hover:border-indigo-300 hover:bg-indigo-50/30 transition-colors space-y-1.5 min-w-0"
            @click="
              targetName = peer.name;
              targetType = peer.category;
              executeFitCheck(peer.name, peer.category);
            "
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-xs font-medium text-indigo-700 break-words">
                {{ peer.tierLabel }} · {{ peer.location }}
              </span>
              <span class="font-mono tabular-nums text-xs font-semibold text-emerald-700 shrink-0">
                ~{{ peer.estimatedScore }}% fit
              </span>
            </div>
            <p class="text-sm font-semibold text-slate-900 leading-snug break-words">
              {{ peer.name }}
            </p>
            <p class="text-xs text-slate-600 leading-relaxed break-words">{{ peer.rationale }}</p>
          </button>
        </div>
      </div>
    </section>

    <div
      v-else
      class="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 text-center text-sm text-slate-500"
    >
      Select a quick target or enter any university program or engineering role above to generate your first structured fit report.
    </div>

    <!-- Past Fit Checks -->
    <section v-if="history.length > 0" class="space-y-3 min-w-0">
      <h3 class="font-display text-base font-semibold text-slate-900">
        Saved Fit Assessments ({{ history.length }})
      </h3>
      <div class="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
        <button
          v-for="(item, idx) in history"
          :key="item.id ?? `${item.targetName}-${idx}`"
          type="button"
          class="w-full text-left px-4 sm:px-5 py-3.5 hover:bg-slate-50 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 min-w-0"
          @click="
            activeReport = item;
            peerEquivalents = [];
          "
        >
          <div class="min-w-0">
            <p class="text-sm font-medium text-slate-900 break-words sm:truncate">
              {{ item.targetName }}
            </p>
            <p class="text-xs text-slate-500">
              {{ item.targetType }} · {{ item.verdict }}
            </p>
          </div>
          <span class="font-mono tabular-nums text-sm font-semibold text-slate-800 shrink-0">
            {{ item.fitScore }}/100
          </span>
        </button>
      </div>
    </section>
  </div>
</template>
