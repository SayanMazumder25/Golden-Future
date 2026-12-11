<script setup>
import { computed, ref } from 'vue';
import {
  AlertTriangle,
  Briefcase,
  Building2,
  CheckCircle2,
  Compass,
  ExternalLink,
  Globe2,
  GraduationCap,
  Loader2,
  MapPin,
  Plus,
  Sparkles,
  Target,
} from 'lucide-vue-next';
import { apiRequest } from '../utils/apiClient.js';
import { hasStudentProfileData } from '../utils/matching.js';

const LOCATION_CHOICES = [
  'India',
  'Germany & EU',
  'United States',
  'United Kingdom',
  'Switzerland',
  'Canada',
  'Singapore / APAC',
  'Remote / Global',
];

const INTERNSHIP_HOST_OPTIONS = [
  'Companies (Product, Startups & MNCs)',
  'IITs, NITs, IIITs & IISc',
  'Other Colleges & Research Labs',
];

const TIER_FILTERS = ['all', 'Reach', 'Target', 'High-Probability'];

const props = defineProps({
  profile: {
    type: Object,
    required: true,
  },
  overview: {
    type: Object,
    default: null,
  },
  trackedTitlesOrOrgs: {
    type: Object,
    required: true,
  },
  onTrackCustomTarget: {
    type: Function,
    required: true,
  },
});

const emit = defineEmits(['overview-generated', 'run-fit-check-for', 'open-profile']);

const mastersLocations = ref(['India', 'Germany & EU', 'United States']);
const internshipLocations = ref(['India']);
const jobLocations = ref(['India']);
const internshipHostTypes = ref([...INTERNSHIP_HOST_OPTIONS]);
const customFocusNote = ref('');
const loading = ref(false);
const error = ref(null);
const activeTierFilter = ref('all');
const addingKey = ref(null);
const addedKeys = ref(new Set());

const profileReady = computed(() => hasStudentProfileData(props.profile));

const isIndiaOnlyMode = computed(
  () =>
    mastersLocations.value.length === 1 &&
    mastersLocations.value[0] === 'India' &&
    internshipLocations.value.length === 1 &&
    internshipLocations.value[0] === 'India' &&
    jobLocations.value.length === 1 &&
    jobLocations.value[0] === 'India'
);

function toggleInList(field, value) {
  const refMap = {
    masters: mastersLocations,
    internships: internshipLocations,
    jobs: jobLocations,
    hosts: internshipHostTypes,
  };
  const targetRef = refMap[field];
  if (!targetRef) return;
  const curr = targetRef.value;
  if (curr.includes(value)) {
    if (curr.length > 1) {
      targetRef.value = curr.filter((item) => item !== value);
    }
  } else {
    targetRef.value = [...curr, value];
  }
}

function applyCountryPreset(preset) {
  if (preset === 'india-only') {
    mastersLocations.value = ['India'];
    internshipLocations.value = ['India'];
    jobLocations.value = ['India'];
    internshipHostTypes.value = [...INTERNSHIP_HOST_OPTIONS];
  } else if (preset === 'india-eu-masters') {
    mastersLocations.value = ['India', 'Germany & EU', 'Switzerland'];
    internshipLocations.value = ['India'];
    jobLocations.value = ['India'];
    internshipHostTypes.value = [...INTERNSHIP_HOST_OPTIONS];
  } else {
    mastersLocations.value = [
      'India',
      'Germany & EU',
      'United States',
      'United Kingdom',
      'Switzerland',
    ];
    internshipLocations.value = ['India', 'United States', 'Germany & EU', 'Remote / Global'];
    jobLocations.value = ['India', 'United States', 'Germany & EU', 'Remote / Global'];
    internshipHostTypes.value = [...INTERNSHIP_HOST_OPTIONS];
  }
}

function getTierClasses(tier) {
  if (String(tier).startsWith('Reach')) {
    return 'text-indigo-800 bg-indigo-50 border-indigo-200';
  }
  if (String(tier).startsWith('High-Probability')) {
    return 'text-emerald-800 bg-emerald-50 border-emerald-200';
  }
  return 'text-slate-800 bg-slate-100 border-slate-200';
}

function getSeverityClasses(severity) {
  if (severity === 'High Impact') {
    return 'text-amber-800 bg-amber-50 border-amber-200';
  }
  if (severity === 'Advantage') {
    return 'text-emerald-800 bg-emerald-50 border-emerald-200';
  }
  return 'text-indigo-800 bg-indigo-50 border-indigo-200';
}

function filterByTier(items) {
  if (activeTierFilter.value === 'all') return items;
  return items.filter((item) => String(item.tier).startsWith(activeTierFilter.value));
}

const filteredMasters = computed(() =>
  filterByTier(props.overview?.mastersCases ?? [])
);

const filteredJobs = computed(() =>
  filterByTier(props.overview?.jobAndInternshipCases ?? [])
);

function isTracked(item) {
  const key = `${item.organization}-${item.name}`;
  return (
    addedKeys.value.has(key) ||
    props.trackedTitlesOrOrgs.has(
      `${String(item.organization).toLowerCase()}::${String(item.name).toLowerCase()}`
    )
  );
}

async function handleGenerate() {
  if (!profileReady.value) {
    error.value = 'Upload your resume or add your skills on the Profile & Resume page first.';
    return;
  }
  loading.value = true;
  error.value = null;

  const combinedRegions = Array.from(
    new Set([...mastersLocations.value, ...internshipLocations.value, ...jobLocations.value])
  );

  try {
    const data = await apiRequest('/api/overview/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profile: props.profile,
        preferredRegions: combinedRegions,
        mastersLocations: mastersLocations.value,
        internshipLocations: internshipLocations.value,
        jobLocations: jobLocations.value,
        internshipHostTypes: internshipHostTypes.value,
        customFocusNote: customFocusNote.value.trim(),
      }),
    });
    emit('overview-generated', data.overview);
  } catch (err) {
    error.value =
      err instanceof Error
        ? err.message
        : 'Could not generate your comprehensive overview right now. Please try again.';
  } finally {
    loading.value = false;
  }
}

async function handleTrackItem(item) {
  const key = `${item.organization}-${item.name}`;
  addingKey.value = key;
  try {
    await props.onTrackCustomTarget(
      `${item.organization} — ${item.name}`,
      item.category,
      item.region
    );
    const next = new Set(addedKeys.value);
    next.add(key);
    addedKeys.value = next;
  } finally {
    addingKey.value = null;
  }
}
</script>

<template>
  <div class="max-w-6xl mx-auto space-y-6 sm:space-y-8 min-w-0">
    <div class="border-b border-slate-200 pb-5">
      <h1 class="font-display text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
        Comprehensive Master&apos;s, Internships &amp; Jobs Overview
      </h1>
      <p class="text-sm text-slate-600 mt-1.5 max-w-3xl">
        Choose your exact target countries and institution types for each track—whether you want India-only internships across companies, IITs, NITs, and colleges, or calibrated Master&apos;s options across India, Germany, the US, and globally.
      </p>
    </div>

    <div
      v-if="!profileReady"
      class="bg-white border border-indigo-200 rounded-xl px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 min-w-0"
    >
      <div class="space-y-0.5 min-w-0">
        <p class="text-sm font-semibold text-slate-900">
          Upload your resume or enter your skills first
        </p>
        <p class="text-xs text-slate-600">
          We use your degree, GPA, coursework, and stack to calibrate Reach, Target, and High-Probability options in your chosen countries.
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

    <!-- Generator Controls -->
    <form
      class="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5 sm:space-y-6 min-w-0"
      @submit.prevent="handleGenerate"
    >
      <!-- Quick Country Presets -->
      <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 min-w-0">
        <div class="space-y-0.5 min-w-0">
          <p class="text-sm font-semibold text-slate-900">
            Country &amp; Region Presets
          </p>
          <p class="text-xs text-slate-500">
            Start with a preset or customize countries independently per track below.
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <button
            type="button"
            :class="[
              'px-3 py-1.5 text-left text-xs font-medium rounded-lg border transition-colors whitespace-normal sm:whitespace-nowrap',
              isIndiaOnlyMode
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50',
            ]"
            @click="applyCountryPreset('india-only')"
          >
            India Only (All Tracks)
          </button>
          <button
            type="button"
            class="px-3 py-1.5 text-left text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-normal sm:whitespace-nowrap"
            @click="applyCountryPreset('india-eu-masters')"
          >
            India Jobs/Internships + India/EU Master&apos;s
          </button>
          <button
            type="button"
            class="px-3 py-1.5 text-left text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-normal sm:whitespace-nowrap"
            @click="applyCountryPreset('global')"
          >
            Global (All Regions)
          </button>
        </div>
      </div>

      <!-- Per-Track Location Controls -->
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div class="space-y-2.5">
          <label class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-700">
            <GraduationCap class="w-4 h-4 text-indigo-600" />
            Master&apos;s Countries / Regions
          </label>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="loc in LOCATION_CHOICES.filter((l) => l !== 'Remote / Global')"
              :key="`m-${loc}`"
              type="button"
              :class="[
                'px-2.5 py-1 text-xs font-medium rounded-md border transition-colors',
                mastersLocations.includes(loc)
                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50',
              ]"
              @click="toggleInList('masters', loc)"
            >
              {{ loc }}
            </button>
          </div>
        </div>

        <div class="space-y-2.5">
          <label class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-700">
            <Globe2 class="w-4 h-4 text-indigo-600" />
            Internships Countries / Regions
          </label>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="loc in LOCATION_CHOICES"
              :key="`i-${loc}`"
              type="button"
              :class="[
                'px-2.5 py-1 text-xs font-medium rounded-md border transition-colors',
                internshipLocations.includes(loc)
                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50',
              ]"
              @click="toggleInList('internships', loc)"
            >
              {{ loc }}
            </button>
          </div>
        </div>

        <div class="space-y-2.5">
          <label class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-700">
            <Briefcase class="w-4 h-4 text-indigo-600" />
            Jobs Countries / Regions
          </label>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="loc in LOCATION_CHOICES"
              :key="`j-${loc}`"
              type="button"
              :class="[
                'px-2.5 py-1 text-xs font-medium rounded-md border transition-colors',
                jobLocations.includes(loc)
                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50',
              ]"
              @click="toggleInList('jobs', loc)"
            >
              {{ loc }}
            </button>
          </div>
        </div>
      </div>

      <!-- Internship Host Types -->
      <div class="space-y-2 pt-2 border-t border-slate-200">
        <label class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-700">
          <Building2 class="w-4 h-4 text-indigo-600" />
          Internship Hosts to Include
        </label>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="host in INTERNSHIP_HOST_OPTIONS"
            :key="host"
            type="button"
            :class="[
              'px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors',
              internshipHostTypes.includes(host)
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50',
            ]"
            @click="toggleInList('hosts', host)"
          >
            {{ host }}
          </button>
        </div>
      </div>

      <div>
        <label class="block text-sm font-medium text-slate-800 mb-1.5">
          Specific Cities, Institutions, or Requirements (Optional)
        </label>
        <input
          v-model="customFocusNote"
          type="text"
          placeholder="e.g. Bengaluru & Hyderabad companies, IIT Madras SFP, IIT Kanpur SURGE, NIT Trichy, or TU Dresden / TUM"
          class="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
        />
      </div>

      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p class="text-xs text-slate-500">
          Analyzing
          <span class="font-medium text-slate-700">{{ profile.name || 'Your Profile' }}</span>
          ({{ profile.skills.length }} skills · {{ profile.domains.length }} domains)
        </p>

        <button
          type="submit"
          :disabled="loading"
          class="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-60 transition-colors whitespace-nowrap"
        >
          <template v-if="loading">
            <Loader2 class="w-4 h-4 animate-spin" />
            Mapping Selected Cases...
          </template>
          <template v-else>
            <Sparkles class="w-4 h-4" />
            {{ overview ? 'Regenerate Complete Overview' : 'Generate Complete Overview' }}
          </template>
        </button>
      </div>

      <div
        v-if="error"
        class="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 break-words"
      >
        {{ error }}
      </div>
    </form>

    <div v-if="overview" class="space-y-6 sm:space-y-8 min-w-0">
      <!-- Transitive Calibration Banner -->
      <section class="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4 min-w-0">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4 min-w-0">
          <div class="min-w-0">
            <span class="text-xs font-medium text-slate-500">
              Calibrated Standing &amp; Transitive Fit
            </span>
            <h2 class="font-display text-lg sm:text-xl font-semibold text-slate-900 mt-0.5 break-words">
              {{ overview.benchmarkTier }}
            </h2>
          </div>
          <div class="flex flex-wrap sm:inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start sm:self-auto max-w-full">
            <button
              v-for="tier in TIER_FILTERS"
              :key="tier"
              type="button"
              :class="[
                'px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap',
                activeTierFilter === tier
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900',
              ]"
              @click="activeTierFilter = tier"
            >
              {{ tier === 'all' ? 'All Tiers' : tier }}
            </button>
          </div>
        </div>

        <p class="text-sm text-slate-700 leading-relaxed">
          {{ overview.transitiveCalibrationNote }}
        </p>

        <div
          v-if="(overview.adjacentRolesAndSpecializations || []).length > 0"
          class="text-xs text-slate-600 pt-1"
        >
          <span class="font-semibold text-slate-800">
            Adjacent Titles &amp; Tracks You Also Qualify For:
          </span>
          {{ overview.adjacentRolesAndSpecializations.join(' · ') }}
        </div>
      </section>

      <!-- Master's Cases -->
      <section class="space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="font-display text-lg font-semibold text-slate-900 flex items-center gap-2">
            <GraduationCap class="w-5 h-5 text-indigo-600" />
            Master&apos;s Admissions Landscape ({{ filteredMasters.length }})
          </h2>
        </div>
        <div class="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
          <div v-if="filteredMasters.length === 0" class="p-8 text-center text-sm text-slate-500">
            No Master&apos;s cases in this tier filter. Switch to All Tiers above.
          </div>
          <div
            v-for="(item, idx) in filteredMasters"
            :key="`m-${item.organization}-${item.name}-${idx}`"
            class="p-4 sm:p-5 hover:bg-slate-50/70 transition-colors space-y-3 min-w-0"
          >
            <div class="flex flex-col lg:flex-row lg:items-start justify-between gap-4 min-w-0">
              <div class="space-y-1.5 min-w-0">
                <div class="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span class="font-semibold text-slate-800">{{ item.category }}</span>
                  <span aria-hidden="true">·</span>
                  <span class="font-semibold text-slate-800 break-words">{{ item.organization }}</span>
                  <span aria-hidden="true">·</span>
                  <span class="inline-flex items-center gap-1 text-slate-700 break-words">
                    <MapPin class="w-3 h-3 text-slate-400 shrink-0" />
                    {{ item.region }}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{{ item.qsOrMarketBand }}</span>
                  <span aria-hidden="true">·</span>
                  <span>{{ item.intakeOrTimeline }}</span>
                </div>

                <h3 class="font-display text-base sm:text-lg font-semibold text-slate-900 leading-snug break-words">
                  {{ item.name }}
                </h3>

                <p class="text-sm text-slate-600 leading-relaxed max-w-3xl break-words">
                  {{ item.whyItFits }}
                </p>

                <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 pt-1">
                  <span>
                    <span class="font-medium text-slate-700">Economics / Stipend:</span>
                    {{ item.tuitionOrCompNote }}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    <span class="font-medium text-amber-800">Edge-Case Watch:</span>
                    {{ item.watchOut }}
                  </span>
                </div>
              </div>

              <div class="flex sm:flex-row lg:flex-col items-start sm:items-center lg:items-end justify-between gap-2 shrink-0">
                <div class="text-left lg:text-right">
                  <span class="block text-[11px] font-medium text-slate-500">
                    Calibrated Fit
                  </span>
                  <span
                    :class="[
                      'font-mono tabular-nums text-xl font-semibold',
                      item.estimatedFitScore >= 80
                        ? 'text-emerald-700'
                        : item.estimatedFitScore >= 65
                        ? 'text-indigo-700'
                        : 'text-slate-700',
                    ]"
                  >
                    {{ item.estimatedFitScore }}%
                  </span>
                </div>

                <span
                  :class="[
                    'inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-md border',
                    getTierClasses(item.tier),
                  ]"
                >
                  {{ item.tier }}
                </span>
              </div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div class="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
                  @click="emit('run-fit-check-for', `${item.organization} — ${item.name}`, item.category)"
                >
                  <Target class="w-3.5 h-3.5" />
                  Deep Fit Check
                </button>

                <button
                  type="button"
                  :disabled="isTracked(item) || addingKey === `${item.organization}-${item.name}`"
                  :class="[
                    'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors',
                    isTracked(item)
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100 disabled:opacity-60',
                  ]"
                  @click="handleTrackItem(item)"
                >
                  <Loader2 v-if="addingKey === `${item.organization}-${item.name}`" class="w-3.5 h-3.5 animate-spin" />
                  <CheckCircle2 v-else-if="isTracked(item)" class="w-3.5 h-3.5" />
                  <Plus v-else class="w-3.5 h-3.5" />
                  {{
                    isTracked(item)
                      ? 'Tracked in Feed'
                      : addingKey === `${item.organization}-${item.name}`
                      ? 'Adding...'
                      : 'Add to Feed'
                  }}
                </button>
              </div>

              <a
                v-if="item.portalUrl && /^https?:\/\//i.test(item.portalUrl)"
                :href="item.portalUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 hover:text-indigo-800 whitespace-nowrap"
              >
                <span>Verified Official Site</span>
                <ExternalLink class="w-3.5 h-3.5" />
              </a>
              <span v-else class="text-xs text-slate-400">
                Application portal not currently active
              </span>
            </div>
          </div>
        </div>
      </section>

      <!-- Jobs & Internships Cases -->
      <section class="space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="font-display text-lg font-semibold text-slate-900 flex items-center gap-2">
            <Briefcase class="w-5 h-5 text-indigo-600" />
            Internships (Companies, IITs, NITs &amp; Colleges) &amp; Jobs ({{ filteredJobs.length }})
          </h2>
        </div>
        <div class="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
          <div v-if="filteredJobs.length === 0" class="p-8 text-center text-sm text-slate-500">
            No job or internship cases in this tier filter. Switch to All Tiers above.
          </div>
          <div
            v-for="(item, idx) in filteredJobs"
            :key="`j-${item.organization}-${item.name}-${idx}`"
            class="p-4 sm:p-5 hover:bg-slate-50/70 transition-colors space-y-3 min-w-0"
          >
            <div class="flex flex-col lg:flex-row lg:items-start justify-between gap-4 min-w-0">
              <div class="space-y-1.5 min-w-0">
                <div class="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span class="font-semibold text-slate-800">{{ item.category }}</span>
                  <span aria-hidden="true">·</span>
                  <span class="font-semibold text-slate-800 break-words">{{ item.organization }}</span>
                  <span aria-hidden="true">·</span>
                  <span class="inline-flex items-center gap-1 text-slate-700 break-words">
                    <MapPin class="w-3 h-3 text-slate-400 shrink-0" />
                    {{ item.region }}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{{ item.qsOrMarketBand }}</span>
                  <span aria-hidden="true">·</span>
                  <span>{{ item.intakeOrTimeline }}</span>
                </div>

                <h3 class="font-display text-base sm:text-lg font-semibold text-slate-900 leading-snug break-words">
                  {{ item.name }}
                </h3>

                <p class="text-sm text-slate-600 leading-relaxed max-w-3xl break-words">
                  {{ item.whyItFits }}
                </p>

                <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 pt-1">
                  <span>
                    <span class="font-medium text-slate-700">Est. Salary / Stipend:</span>
                    <span class="font-mono tabular-nums text-emerald-800 font-medium ml-1">{{ item.tuitionOrCompNote }}</span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    <span class="font-medium text-amber-800">Edge-Case Watch:</span>
                    {{ item.watchOut }}
                  </span>
                </div>
              </div>

              <div class="flex sm:flex-row lg:flex-col items-start sm:items-center lg:items-end justify-between gap-2 shrink-0">
                <div class="text-left lg:text-right">
                  <span class="block text-[11px] font-medium text-slate-500">
                    Calibrated Fit
                  </span>
                  <span
                    :class="[
                      'font-mono tabular-nums text-xl font-semibold',
                      item.estimatedFitScore >= 80
                        ? 'text-emerald-700'
                        : item.estimatedFitScore >= 65
                        ? 'text-indigo-700'
                        : 'text-slate-700',
                    ]"
                  >
                    {{ item.estimatedFitScore }}%
                  </span>
                </div>

                <span
                  :class="[
                    'inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-md border',
                    getTierClasses(item.tier),
                  ]"
                >
                  {{ item.tier }}
                </span>
              </div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div class="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
                  @click="emit('run-fit-check-for', `${item.organization} — ${item.name}`, item.category)"
                >
                  <Target class="w-3.5 h-3.5" />
                  Deep Fit Check
                </button>

                <button
                  type="button"
                  :disabled="isTracked(item) || addingKey === `${item.organization}-${item.name}`"
                  :class="[
                    'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors',
                    isTracked(item)
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100 disabled:opacity-60',
                  ]"
                  @click="handleTrackItem(item)"
                >
                  <Loader2 v-if="addingKey === `${item.organization}-${item.name}`" class="w-3.5 h-3.5 animate-spin" />
                  <CheckCircle2 v-else-if="isTracked(item)" class="w-3.5 h-3.5" />
                  <Plus v-else class="w-3.5 h-3.5" />
                  {{
                    isTracked(item)
                      ? 'Tracked in Feed'
                      : addingKey === `${item.organization}-${item.name}`
                      ? 'Adding...'
                      : 'Add to Feed'
                  }}
                </button>
              </div>

              <a
                v-if="item.portalUrl && /^https?:\/\//i.test(item.portalUrl)"
                :href="item.portalUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 hover:text-indigo-800 whitespace-nowrap"
              >
                <span>Verified Official Site</span>
                <ExternalLink class="w-3.5 h-3.5" />
              </a>
              <span v-else class="text-xs text-slate-400">
                Application portal not currently active
              </span>
            </div>
          </div>
        </div>
      </section>

      <!-- Admissions & Hiring Edge-Case Advisories -->
      <section v-if="(overview.edgeCaseAdvisories || []).length > 0" class="space-y-3">
        <h2 class="font-display text-lg font-semibold text-slate-900 flex items-center gap-2">
          <Compass class="w-5 h-5 text-amber-600" />
          Admissions &amp; Career Edge Cases to Account For
        </h2>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div
            v-for="(adv, idx) in overview.edgeCaseAdvisories"
            :key="idx"
            class="bg-white border border-slate-200 rounded-xl p-5 space-y-2"
          >
            <div class="flex items-center justify-between gap-2">
              <h3 class="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <AlertTriangle class="w-4 h-4 text-amber-600 shrink-0" />
                <span>{{ adv.topic }}</span>
              </h3>
              <span
                :class="[
                  'inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded-md border shrink-0',
                  getSeverityClasses(adv.severity),
                ]"
              >
                {{ adv.severity }}
              </span>
            </div>
            <p class="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {{ adv.guidance }}
            </p>
          </div>
        </div>
      </section>
    </div>

    <div v-else class="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
      <p class="text-sm font-medium text-slate-900">
        Select your country &amp; host preferences above and generate your overview
      </p>
      <p class="text-xs text-slate-500 max-w-xl mx-auto">
        Click &ldquo;India Only (All Tracks)&rdquo; to focus purely on Indian companies, IITs, NITs, IIITs, and IISc across Master&apos;s, Internships, and Jobs—or mix India with Germany, the US, and global hubs.
      </p>
    </div>
  </div>
</template>
