<script setup>
import { computed, ref } from 'vue';
import {
  ArrowUpDown,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  ExternalLink,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Target,
} from 'lucide-vue-next';
import { estimateSalaryAnnualUsdRank } from '../utils/matching.js';

const props = defineProps({
  opportunities: {
    type: Array,
    required: true,
  },
  activeTracks: {
    type: Array,
    required: true,
  },
  hasProfile: {
    type: Boolean,
    required: true,
  },
  schedule: {
    type: Object,
    default: null,
  },
  checkingNow: {
    type: Boolean,
    required: true,
  },
  checkError: {
    type: String,
    default: null,
  },
  onRefreshCheckNow: {
    type: Function,
    required: true,
  },
  onDiscoverCustom: {
    type: Function,
    required: true,
  },
  onUpdateStatus: {
    type: Function,
    required: true,
  },
});

const emit = defineEmits(['run-fit-check-for', 'open-overview', 'open-profile']);

const trackFilter = ref('All');
const locationFilter = ref('All');
const hostFilter = ref('all');
const fitFilter = ref('all');
const sortBy = ref('fit');
const viewMode = ref('all');
const showShortlistPanel = ref(true);
const openNowOnly = ref(false);
const searchQuery = ref('');
const expandedId = ref(null);
const discoveringCustom = ref(false);

const TRACK_TABS = ['All', 'Internship', "Master's", 'Job'];

function formatTimestamp(iso) {
  if (!iso) return 'Just now';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getWindowBadgeClasses(status) {
  switch (status) {
    case 'Closing Soon':
      return 'text-amber-800 bg-amber-50 border-amber-200';
    case 'Open':
      return 'text-emerald-800 bg-emerald-50 border-emerald-200';
    case 'Rolling':
      return 'text-slate-700 bg-slate-100 border-slate-200';
    case 'Upcoming':
      return 'text-indigo-800 bg-indigo-50 border-indigo-200';
    default:
      return 'text-slate-700 bg-slate-100 border-slate-200';
  }
}

function getBandTextClass(band) {
  if (band === 'Strong Fit / Target') return 'text-emerald-700';
  if (band === 'Stretch / Reach') return 'text-indigo-700';
  return 'text-amber-700';
}

function getEligibilityTextClass(status) {
  if (status === 'Likely Eligible') return 'text-emerald-700';
  if (status === 'Eligibility Gap') return 'text-rose-700';
  return 'text-amber-700';
}

function formatDeadlineLabel(opp) {
  const conf = opp.deadlineConfidence || (opp.windowStatus === 'Upcoming' ? 'Upcoming Cycle' : 'Confirmed Date');
  if (conf === 'Rolling Window') {
    return opp.deadlineDate === 'Open Now (Live)' ? 'Rolling · Open Now' : 'Rolling Window';
  }
  if (conf === 'Upcoming Cycle') {
    return `Upcoming Cycle (est. ${opp.deadlineDate})`;
  }
  return `Confirmed: ${opp.deadlineDate}`;
}

function matchesLocationFilter(location, filter) {
  if (filter === 'All') return true;
  const loc = String(location || '').toLowerCase();
  switch (filter) {
    case 'India':
      return (
        loc.includes('india') ||
        loc.includes('bengaluru') ||
        loc.includes('bangalore') ||
        loc.includes('hyderabad') ||
        loc.includes('chennai') ||
        loc.includes('mumbai') ||
        loc.includes('delhi') ||
        loc.includes('kanpur') ||
        loc.includes('pune') ||
        loc.includes('noida') ||
        loc.includes('tiruchirappalli') ||
        loc.includes('mangaluru')
      );
    case 'Germany & EU':
      return (
        loc.includes('germany') ||
        loc.includes('dresden') ||
        loc.includes('munich') ||
        loc.includes('aachen') ||
        loc.includes('saarbrucken') ||
        loc.includes('berlin') ||
        loc.includes('cologne') ||
        loc.includes('netherlands') ||
        loc.includes('france') ||
        loc.includes('ireland') ||
        loc.includes('portugal') ||
        loc.includes('sweden') ||
        loc.includes('eu')
      );
    case 'US & Canada':
      return (
        loc.includes('usa') ||
        loc.includes('canada') ||
        loc.includes('toronto') ||
        loc.includes('san francisco') ||
        loc.includes('new york') ||
        loc.includes('pittsburgh') ||
        loc.includes('stanford') ||
        loc.includes('atlanta') ||
        loc.includes('mountain view') ||
        loc.includes('austin') ||
        loc.includes('ca')
      );
    case 'UK & Switzerland':
      return (
        loc.includes('uk') ||
        loc.includes('london') ||
        loc.includes('edinburgh') ||
        loc.includes('switzerland') ||
        loc.includes('zurich') ||
        loc.includes('lausanne')
      );
    case 'Singapore / APAC':
      return loc.includes('singapore') || loc.includes('apac') || loc.includes('tokyo');
    case 'Remote / Global':
      return loc.includes('remote') || loc.includes('global');
    default:
      return true;
  }
}

function isAcademicInstitution(opp) {
  if (opp.category === "Master's") return true;
  const text = `${opp.organization} ${opp.title}`.toLowerCase();
  return (
    text.includes('iit ') ||
    text.includes('nit ') ||
    text.includes('iiit') ||
    text.includes('iisc') ||
    text.includes('university') ||
    text.includes('institute') ||
    text.includes('college') ||
    text.includes('eth ') ||
    text.includes('epfl') ||
    text.includes('tu ')
  );
}

async function handleDiscoverQuery() {
  const q = searchQuery.value.trim();
  if (!q) return;
  discoveringCustom.value = true;
  try {
    await props.onDiscoverCustom(
      q,
      trackFilter.value === 'All' ? undefined : trackFilter.value,
      locationFilter.value === 'All' ? undefined : locationFilter.value
    );
  } finally {
    discoveringCustom.value = false;
  }
}

function resetFilters() {
  trackFilter.value = 'All';
  locationFilter.value = 'All';
  hostFilter.value = 'all';
  fitFilter.value = 'all';
  sortBy.value = 'fit';
  viewMode.value = 'all';
  openNowOnly.value = false;
  searchQuery.value = '';
}

const savedAndAppliedAll = computed(() =>
  props.opportunities
    .filter((opp) => opp.userStatus === 'saved' || opp.userStatus === 'applied')
    .sort((a, b) => {
      if (a.userStatus !== b.userStatus) {
        return a.userStatus === 'saved' ? -1 : 1;
      }
      return b.matchScore - a.matchScore;
    })
);

const savedOnlyCount = computed(
  () => props.opportunities.filter((o) => o.userStatus === 'saved').length
);

const appliedOnlyCount = computed(
  () => props.opportunities.filter((o) => o.userStatus === 'applied').length
);

const visibleOpportunities = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  const isShortlistView = viewMode.value !== 'all' || fitFilter.value === 'saved';

  return props.opportunities
    .filter((opp) => opp.userStatus !== 'dismissed')
    .filter((opp) => {
      if (viewMode.value === 'saved') return opp.userStatus === 'saved';
      if (viewMode.value === 'applied') return opp.userStatus === 'applied';
      if (viewMode.value === 'saved_applied') {
        return opp.userStatus === 'saved' || opp.userStatus === 'applied';
      }
      return true;
    })
    .filter((opp) => (isShortlistView ? true : props.activeTracks.includes(opp.category)))
    .filter((opp) => (trackFilter.value === 'All' ? true : opp.category === trackFilter.value))
    .filter((opp) => matchesLocationFilter(opp.location, locationFilter.value))
    .filter((opp) => {
      if (hostFilter.value === 'academic') return isAcademicInstitution(opp);
      if (hostFilter.value === 'companies') return !isAcademicInstitution(opp);
      return true;
    })
    .filter((opp) => {
      if (fitFilter.value === 'target') {
        return props.hasProfile && opp.recommendationBand === 'Strong Fit / Target';
      }
      if (fitFilter.value === 'stretch') {
        return props.hasProfile && opp.recommendationBand === 'Stretch / Reach';
      }
      if (fitFilter.value === 'bridge') {
        return props.hasProfile && opp.recommendationBand === 'Bridge Gaps First';
      }
      if (fitFilter.value === 'saved') {
        return opp.userStatus === 'saved' || opp.userStatus === 'applied';
      }
      return true;
    })
    .filter((opp) => {
      if (!openNowOnly.value) return true;
      return opp.windowStatus !== 'Upcoming';
    })
    .filter((opp) => {
      if (!q) return true;
      const haystack = [
        opp.title,
        opp.organization,
        opp.location,
        opp.category,
        opp.estimatedSalary || '',
        opp.trackRubricLabel || '',
        opp.recommendationBand || '',
        ...(opp.domainTags || []),
        ...(opp.requiredSkills || []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    })
    .sort((a, b) => {
      if (sortBy.value === 'salary_desc') {
        const salDiff = estimateSalaryAnnualUsdRank(b) - estimateSalaryAnnualUsdRank(a);
        if (salDiff !== 0) return salDiff;
      } else if (sortBy.value === 'deadline') {
        const rankDeadline = (opp) => {
          const d = String(opp.deadlineDate || '').trim();
          const isIso = /^\d{4}-\d{2}-\d{2}$/.test(d);
          if (opp.windowStatus === 'Upcoming') return isIso ? `3-${d}` : '4-upcoming';
          if (isIso) return `0-${d}`;
          return '1-rolling';
        };
        const da = rankDeadline(a);
        const db = rankDeadline(b);
        if (da !== db) return da.localeCompare(db);
      }
      const aUpcoming = a.windowStatus === 'Upcoming' ? 1 : 0;
      const bUpcoming = b.windowStatus === 'Upcoming' ? 1 : 0;
      if (aUpcoming !== bUpcoming) return aUpcoming - bUpcoming;
      return b.matchScore - a.matchScore;
    });
});

const stats = computed(() => {
  const activeList = props.opportunities
    .filter((o) => o.userStatus !== 'dismissed' && props.activeTracks.includes(o.category))
    .filter((o) => matchesLocationFilter(o.location, locationFilter.value));
  return {
    totalMatched: activeList.length,
    closingSoon: activeList.filter((o) => o.windowStatus === 'Closing Soon').length,
    targetCount: props.hasProfile
      ? activeList.filter((o) => o.recommendationBand === 'Strong Fit / Target').length
      : null,
    stretchCount: props.hasProfile
      ? activeList.filter((o) => o.recommendationBand === 'Stretch / Reach').length
      : null,
    savedOrApplied: savedAndAppliedAll.value.length,
  };
});

function toggleShortlistView() {
  if (viewMode.value === 'saved_applied') {
    viewMode.value = 'all';
    if (fitFilter.value === 'saved') fitFilter.value = 'all';
  } else {
    viewMode.value = 'saved_applied';
  }
}
</script>

<template>
  <div class="space-y-5 sm:space-y-6 min-w-0">
    <!-- Header + Scheduled Crawl Strip -->
    <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-5 min-w-0">
      <div class="min-w-0">
        <h1 class="font-display text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
          Opportunity &amp; Deadline Feed
        </h1>
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mt-1.5">
          <span class="inline-flex items-center gap-1.5 text-slate-700 font-medium">
            <Clock class="w-3.5 h-3.5 text-slate-400" />
            Scheduled crawl every {{ schedule?.crawlIntervalHours ?? 6 }}h
          </span>
          <span aria-hidden="true">·</span>
          <span class="font-mono tabular-nums">
            Last indexed: {{ formatTimestamp(schedule?.lastCrawlAt) }}
          </span>
          <span aria-hidden="true">·</span>
          <span class="font-mono tabular-nums">
            Next run: {{ formatTimestamp(schedule?.nextScheduledCrawlAt) }}
          </span>
          <span aria-hidden="true">·</span>
          <span>Active tracks: {{ activeTracks.join(', ') }}</span>
        </div>
      </div>

      <div class="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
        <button
          type="button"
          class="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 transition-colors whitespace-nowrap"
          @click="emit('open-overview')"
        >
          <Compass class="w-4 h-4" />
          All Cases Overview
        </button>
        <button
          type="button"
          :disabled="checkingNow"
          class="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-60 transition-colors whitespace-nowrap"
          @click="onRefreshCheckNow()"
        >
          <RefreshCw :class="['w-4 h-4', checkingNow ? 'animate-spin' : '']" />
          {{ checkingNow ? 'Checking & Scoring...' : 'Refresh / Check Now' }}
        </button>
      </div>
    </div>

    <div
      v-if="!hasProfile"
      class="bg-white border border-indigo-200 rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
    >
      <div class="space-y-0.5">
        <p class="text-sm font-semibold text-slate-900">
          Upload your resume or enter your skills to unlock personalized match scores
        </p>
        <p class="text-xs text-slate-600">
          Filter by India or any global region below across companies, IITs, NITs, IISc, and international universities.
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

    <div
      v-if="checkError"
      class="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 break-words"
    >
      {{ checkError }}
    </div>

    <!-- 4-Column KPI Strip -->
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      <div class="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 min-w-0">
        <p class="text-xs font-medium text-slate-500 truncate">
          Tracked Opportunities{{ locationFilter !== 'All' ? ` (${locationFilter})` : '' }}
        </p>
        <p class="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">
          {{ stats.totalMatched }}
        </p>
      </div>
      <div class="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 min-w-0">
        <p class="text-xs font-medium text-slate-500">Closing Soon</p>
        <p class="font-mono tabular-nums text-2xl font-semibold text-amber-700 mt-1">
          {{ stats.closingSoon }}
        </p>
      </div>
      <div class="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 min-w-0">
        <p class="text-xs font-medium text-slate-500">Target / Stretch Split</p>
        <p
          v-if="stats.targetCount !== null"
          class="font-mono tabular-nums text-lg sm:text-xl font-semibold text-emerald-700 mt-1.5"
        >
          {{ stats.targetCount }} Target <span class="text-slate-400 font-normal">·</span>
          <span class="text-indigo-700">{{ stats.stretchCount }} Stretch</span>
        </p>
        <p v-else class="font-mono tabular-nums text-2xl font-semibold text-slate-400 mt-1">
          —
        </p>
      </div>
      <button
        type="button"
        :class="[
          'text-left rounded-xl p-3.5 sm:p-4 min-w-0 border transition-colors',
          viewMode === 'saved_applied' || viewMode === 'saved' || viewMode === 'applied'
            ? 'bg-indigo-50/70 border-indigo-400'
            : 'bg-white border-slate-200 hover:border-indigo-300',
        ]"
        @click="toggleShortlistView"
      >
        <div class="flex items-center justify-between gap-2">
          <p class="text-xs font-medium text-slate-600 truncate">Saved &amp; Applied</p>
          <span class="text-[11px] font-medium text-indigo-700 whitespace-nowrap shrink-0">
            {{ viewMode === 'saved_applied' ? 'Show All' : 'View List' }}
          </span>
        </div>
        <p class="font-mono tabular-nums text-2xl font-semibold text-indigo-700 mt-1">
          {{ stats.savedOrApplied }}
        </p>
      </button>
    </div>

    <!-- Radar & Decision Aid Advisory Strip -->
    <div class="bg-slate-100/80 border border-slate-200 rounded-xl px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600 min-w-0">
      <span class="break-words">
        <strong class="text-slate-800">Eligibility Radar &amp; Decision Aid:</strong>
        Scores separate hard prerequisites (GPA, grad year, tests, work auth) from skill alignment under each track&apos;s rubric. Deadlines and rolling cutoffs can shift—confirm final criteria on the official portal before submitting.
      </span>
      <span class="font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap shrink-0">
        Last verified: {{ formatTimestamp(schedule?.lastCrawlAt) }}
      </span>
    </div>

    <!-- Dashboard Saved & Applied Shortlist Panel -->
    <section
      v-if="viewMode === 'all'"
      class="bg-white border border-slate-200 rounded-xl overflow-hidden min-w-0"
    >
      <div class="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Bookmark class="w-4 h-4 text-indigo-600 shrink-0" />
          <h2 class="font-display text-sm sm:text-base font-semibold text-slate-900">
            Your Saved &amp; Applied Shortlist ({{ savedAndAppliedAll.length }})
          </h2>
          <span class="text-xs text-slate-500">
            {{ savedOnlyCount }} saved · {{ appliedOnlyCount }} applied
          </span>
        </div>

        <div class="flex items-center gap-2 shrink-0">
          <button
            v-if="savedAndAppliedAll.length > 0"
            type="button"
            class="px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50 rounded-md transition-colors whitespace-nowrap"
            @click="viewMode = 'saved_applied'"
          >
            Focus Shortlist
          </button>
          <button
            v-if="savedAndAppliedAll.length > 0"
            type="button"
            class="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-md transition-colors whitespace-nowrap"
            @click="showShortlistPanel = !showShortlistPanel"
          >
            {{ showShortlistPanel ? 'Hide' : 'Show' }}
          </button>
        </div>
      </div>

      <div
        v-if="savedAndAppliedAll.length === 0"
        class="px-4 sm:px-5 py-4 text-xs sm:text-sm text-slate-500"
      >
        No saved or applied opportunities yet. Click <strong>Save</strong> or <strong>Mark Applied</strong> on any card below to keep your personal shortlist pinned right here.
      </div>

      <div
        v-else-if="showShortlistPanel"
        class="divide-y divide-slate-200 max-h-96 overflow-y-auto"
      >
        <div
          v-for="item in savedAndAppliedAll"
          :key="`short-${item.opportunityId}`"
          class="px-4 sm:px-5 py-3.5 hover:bg-slate-50/70 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-3 min-w-0"
        >
          <div class="space-y-1 min-w-0">
            <div class="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span
                :class="[
                  'font-semibold',
                  item.userStatus === 'applied' ? 'text-emerald-700' : 'text-indigo-700',
                ]"
              >
                {{ item.userStatus === 'applied' ? 'Applied' : 'Saved' }}
              </span>
              <span aria-hidden="true">·</span>
              <span class="font-medium text-slate-700">{{ item.category }}</span>
              <span aria-hidden="true">·</span>
              <span class="text-slate-800 font-medium break-words">{{ item.organization }}</span>
              <span aria-hidden="true">·</span>
              <span class="font-mono tabular-nums">Due {{ item.deadlineDate }}</span>
              <template
                v-if="(item.category === 'Internship' || item.category === 'Job') && item.estimatedSalary"
              >
                <span aria-hidden="true">·</span>
                <span class="font-mono tabular-nums font-medium text-emerald-800">
                  {{ item.estimatedSalary }}
                </span>
              </template>
              <template v-if="item.matchScore > 0">
                <span aria-hidden="true">·</span>
                <span class="font-mono tabular-nums font-semibold text-slate-800">
                  {{ item.matchScore }}% fit
                </span>
              </template>
            </div>
            <p class="text-sm font-semibold text-slate-900 break-words">
              {{ item.title }}
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              class="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
              @click="
                onUpdateStatus(
                  item.opportunityId,
                  item.userStatus === 'applied' ? 'saved' : 'applied'
                )
              "
            >
              <CheckCircle2 class="w-3.5 h-3.5 text-emerald-700" />
              {{ item.userStatus === 'applied' ? 'Move to Saved' : 'Mark Applied' }}
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
              @click="emit('run-fit-check-for', `${item.organization} — ${item.title}`, item.category)"
            >
              <Target class="w-3.5 h-3.5" />
              Fit Check
            </button>
            <button
              type="button"
              class="px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:text-rose-700 transition-colors whitespace-nowrap"
              @click="onUpdateStatus(item.opportunityId, 'new')"
            >
              Remove
            </button>
            <a
              v-if="item.sourceUrl && /^https?:\/\//i.test(item.sourceUrl)"
              :href="item.sourceUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 text-xs font-medium text-indigo-700 hover:text-indigo-800 whitespace-nowrap"
            >
              Portal
              <ExternalLink class="w-3 h-3" />
            </a>
          </div>
        </div>
      </div>
    </section>

    <!-- Filter & Search Toolbar -->
    <div class="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 space-y-3 min-w-0">
      <!-- View Mode Switcher -->
      <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <div class="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg max-w-full">
          <button
            type="button"
            :class="[
              'px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap',
              viewMode === 'all'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900',
            ]"
            @click="viewMode = 'all'; if (fitFilter === 'saved') fitFilter = 'all';"
          >
            All Feed
          </button>
          <button
            type="button"
            :class="[
              'px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap',
              viewMode === 'saved_applied'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900',
            ]"
            @click="viewMode = 'saved_applied'"
          >
            Saved &amp; Applied ({{ savedAndAppliedAll.length }})
          </button>
          <button
            type="button"
            :class="[
              'px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap',
              viewMode === 'saved'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900',
            ]"
            @click="viewMode = 'saved'"
          >
            Saved ({{ savedOnlyCount }})
          </button>
          <button
            type="button"
            :class="[
              'px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap',
              viewMode === 'applied'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900',
            ]"
            @click="viewMode = 'applied'"
          >
            Applied ({{ appliedOnlyCount }})
          </button>
        </div>
      </div>

      <div class="flex flex-col xl:flex-row xl:items-center justify-between gap-3 min-w-0">
        <div class="flex flex-wrap items-center gap-2 sm:gap-2.5 min-w-0">
          <!-- Segmented Track Filter -->
          <div class="flex flex-wrap sm:inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg max-w-full">
            <button
              v-for="tab in TRACK_TABS"
              :key="tab"
              type="button"
              :class="[
                'px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0',
                trackFilter === tab
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900',
              ]"
              @click="trackFilter = tab"
            >
              {{ tab === 'All' ? 'All Tracks' : tab }}
            </button>
          </div>

          <!-- Country / Location Filter -->
          <div class="inline-flex items-center gap-1.5 w-full sm:w-auto">
            <MapPin class="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              v-model="locationFilter"
              aria-label="Filter by country or region"
              class="w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-600 focus:outline-none"
            >
              <option value="All">All Countries &amp; Regions</option>
              <option value="India">India Only</option>
              <option value="Germany & EU">Germany &amp; EU</option>
              <option value="US & Canada">US &amp; Canada</option>
              <option value="UK & Switzerland">UK &amp; Switzerland</option>
              <option value="Singapore / APAC">Singapore / APAC</option>
              <option value="Remote / Global">Remote / Global</option>
            </select>
          </div>

          <!-- Quick India Toggle -->
          <button
            type="button"
            :class="[
              'px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap',
              locationFilter === 'India'
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50',
            ]"
            @click="locationFilter = locationFilter === 'India' ? 'All' : 'India'"
          >
            India Only
          </button>

          <!-- Host Type Filter -->
          <select
            v-model="hostFilter"
            aria-label="Filter by host organization type"
            class="w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-600 focus:outline-none"
          >
            <option value="all">Companies &amp; Colleges (All)</option>
            <option value="companies">Companies Only</option>
            <option value="academic">IITs, NITs, IISc &amp; Universities</option>
          </select>

          <!-- Open Right Now Toggle -->
          <button
            type="button"
            :class="[
              'px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap',
              openNowOnly
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50',
            ]"
            @click="openNowOnly = !openNowOnly"
          >
            Open Right Now Only
          </button>

          <!-- Recommendation Band Filter -->
          <div class="inline-flex items-center gap-1.5 w-full sm:w-auto">
            <SlidersHorizontal class="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              v-model="fitFilter"
              aria-label="Filter by recommendation band"
              class="w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-600 focus:outline-none"
            >
              <option value="all">All Bands (Target + Stretch)</option>
              <option value="target">Strong Fit / Target</option>
              <option value="stretch">Stretch / Reach</option>
              <option value="bridge">Bridge Gaps First</option>
              <option value="saved">Saved &amp; Applied Only</option>
            </select>
          </div>

          <!-- Sort Selector -->
          <div class="inline-flex items-center gap-1.5 w-full sm:w-auto">
            <ArrowUpDown class="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              v-model="sortBy"
              aria-label="Sort opportunities"
              class="w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-600 focus:outline-none"
            >
              <option value="fit">Sort: Best Fit First</option>
              <option value="salary_desc">Sort: Highest Est. Salary</option>
              <option value="deadline">Sort: Earliest Deadline</option>
            </select>
          </div>
        </div>

        <!-- Keyword Search -->
        <div class="relative w-full xl:w-72 shrink-0">
          <Search class="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            v-model="searchQuery"
            type="search"
            placeholder="Search IIT, NIT, company, city..."
            class="w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
          />
        </div>
      </div>
    </div>

    <!-- Custom Discovery Prompt When Searching -->
    <div
      v-if="searchQuery.trim().length >= 3"
      class="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <p class="text-xs text-slate-600">
        Check eligibility or score any college, IIT/NIT lab, or company for
        <span class="font-semibold text-slate-900">&ldquo;{{ searchQuery.trim() }}&rdquo;</span>
        {{ locationFilter !== 'All' ? `in ${locationFilter}` : '' }} against your resume.
      </p>
      <div class="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
          @click="emit('run-fit-check-for', searchQuery.trim(), trackFilter === 'All' ? 'Job' : trackFilter)"
        >
          <Target class="w-3.5 h-3.5" />
          Check Eligibility
        </button>
        <button
          type="button"
          :disabled="discoveringCustom"
          class="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 disabled:opacity-60 transition-colors whitespace-nowrap"
          @click="handleDiscoverQuery"
        >
          <RefreshCw v-if="discoveringCustom" class="w-3.5 h-3.5 animate-spin" />
          <Plus v-else class="w-3.5 h-3.5" />
          {{ discoveringCustom ? 'Evaluating...' : `Add & Score "${searchQuery.trim()}"` }}
        </button>
      </div>
    </div>

    <!-- Opportunity Rows -->
    <div class="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
      <div v-if="visibleOpportunities.length === 0" class="p-10 text-center space-y-3">
        <p class="text-sm font-medium text-slate-900">
          No opportunities match your active filters.
        </p>
        <p class="text-xs text-slate-500 max-w-md mx-auto">
          {{
            searchQuery.trim()
              ? `We can evaluate "${searchQuery.trim()}"${locationFilter !== 'All' ? ` (${locationFilter})` : ''} directly against your resume and add it to your feed, or you can reset your filters.`
              : 'Try clearing your search keyword, switching track or country filters, or clicking Refresh / Check Now.'
          }}
        </p>
        <div class="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <button
            v-if="searchQuery.trim()"
            type="button"
            :disabled="discoveringCustom"
            class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-60 transition-colors"
            @click="handleDiscoverQuery"
          >
            <Sparkles class="w-3.5 h-3.5" />
            {{ discoveringCustom ? 'Evaluating...' : `Evaluate "${searchQuery.trim()}"` }}
          </button>
          <button
            type="button"
            class="px-4 py-2 text-xs font-medium text-indigo-700 bg-indigo-50 rounded-lg hover:bg-indigo-100 transition-colors"
            @click="resetFilters"
          >
            Reset Filters
          </button>
        </div>
      </div>

      <div
        v-for="opp in visibleOpportunities"
        :key="opp.opportunityId"
        class="p-4 sm:p-5 hover:bg-slate-50/70 transition-colors space-y-3 min-w-0"
      >
        <div class="flex flex-col lg:flex-row lg:items-start justify-between gap-4 min-w-0">
          <div class="space-y-1.5 min-w-0">
            <div class="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span class="font-semibold text-slate-800">{{ opp.category }}</span>
              <span aria-hidden="true">·</span>
              <span class="font-medium text-slate-800 break-words">{{ opp.organization }}</span>
              <span aria-hidden="true">·</span>
              <span class="inline-flex items-center gap-1 text-slate-700 break-words">
                <MapPin class="w-3 h-3 text-slate-400 shrink-0" />
                {{ opp.location }}
              </span>
              <span aria-hidden="true">·</span>
              <span class="text-slate-600">{{ opp.trackRubricLabel }}</span>
              <template v-if="hasProfile && opp.matchScore > 0">
                <span aria-hidden="true">·</span>
                <span :class="['font-semibold', getBandTextClass(opp.recommendationBand)]">
                  {{ opp.recommendationBand }}
                </span>
                <span aria-hidden="true">·</span>
                <span :class="['font-medium', getEligibilityTextClass(opp.eligibilityStatus)]">
                  {{ opp.eligibilityStatus }}
                </span>
              </template>
            </div>

            <h3 class="font-display text-base sm:text-lg font-semibold text-slate-900 leading-snug break-words">
              {{ opp.title }}
            </h3>

            <p class="text-sm text-slate-600 leading-relaxed max-w-3xl break-words">
              {{ opp.matchExplanation }}
            </p>

            <div
              v-if="(opp.category === 'Internship' || opp.category === 'Job') && opp.estimatedSalary"
              class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs pt-0.5 break-words"
            >
              <span class="font-medium text-slate-700">Est. Salary / Stipend:</span>
              <span class="font-mono tabular-nums font-semibold text-emerald-800">
                {{ opp.estimatedSalary }}
              </span>
            </div>

            <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 pt-1 break-words">
              <span class="text-slate-700 font-medium">Core Stack / Topics:</span>
              <span>{{ (opp.requiredSkills || []).join(' · ') }}</span>
            </div>

            <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500 break-words">
              <span>{{ opp.sourceType }}</span>
              <span aria-hidden="true">·</span>
              <span class="font-mono tabular-nums">
                Last checked: {{ formatTimestamp(opp.lastVerifiedAt || schedule?.lastCrawlAt) }}
              </span>
            </div>
          </div>

          <!-- Right Metric & Status Column -->
          <div class="flex flex-wrap sm:flex-row lg:flex-col items-center lg:items-end justify-between gap-2.5 shrink-0 w-full lg:w-auto">
            <div class="flex items-center gap-3">
              <div class="text-left lg:text-right">
                <span class="block text-[11px] font-medium text-slate-500">
                  Calibrated Fit
                </span>
                <span
                  v-if="opp.matchScore > 0"
                  :class="[
                    'font-mono tabular-nums text-xl font-semibold',
                    opp.matchScore >= 73
                      ? 'text-emerald-700'
                      : opp.matchScore >= 55
                      ? 'text-indigo-700'
                      : 'text-amber-700',
                  ]"
                >
                  {{ opp.matchScore }}%
                </span>
                <span v-else class="font-mono tabular-nums text-sm font-medium text-slate-400">
                  Not scored
                </span>
                <span
                  v-if="hasProfile && opp.matchScore > 0"
                  class="block font-mono tabular-nums text-[11px] text-slate-500 mt-0.5"
                >
                  Eligibility {{ opp.hardEligibilityScore }}% · Skills {{ opp.softAlignmentScore }}%
                </span>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2 lg:justify-end">
              <span
                :class="[
                  'inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-md border',
                  getWindowBadgeClasses(opp.windowStatus),
                ]"
              >
                {{ opp.windowStatus }}
              </span>
              <span class="font-mono tabular-nums text-xs text-slate-600">
                {{ formatDeadlineLabel(opp) }}
              </span>
            </div>
          </div>
        </div>

        <!-- Action Row -->
        <div class="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              :class="[
                'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap',
                opp.userStatus === 'saved'
                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50',
              ]"
              @click="onUpdateStatus(opp.opportunityId, opp.userStatus === 'saved' ? 'new' : 'saved')"
            >
              <Bookmark class="w-3.5 h-3.5" />
              {{ opp.userStatus === 'saved' ? 'Saved' : 'Save' }}
            </button>

            <button
              type="button"
              :class="[
                'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap',
                opp.userStatus === 'applied'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50',
              ]"
              @click="onUpdateStatus(opp.opportunityId, opp.userStatus === 'applied' ? 'new' : 'applied')"
            >
              <CheckCircle2 class="w-3.5 h-3.5" />
              {{ opp.userStatus === 'applied' ? 'Applied' : 'Mark Applied' }}
            </button>

            <button
              type="button"
              class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
              @click="emit('run-fit-check-for', `${opp.organization} — ${opp.title}`, opp.category)"
            >
              <Target class="w-3.5 h-3.5" />
              Deep Fit Check
            </button>

            <button
              type="button"
              class="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
              @click="expandedId = expandedId === opp.opportunityId ? null : opp.opportunityId"
            >
              <template v-if="expandedId === opp.opportunityId">
                <ChevronUp class="w-3.5 h-3.5" />
                Hide Criteria
              </template>
              <template v-else>
                <ChevronDown class="w-3.5 h-3.5" />
                Criteria &amp; Gaps
              </template>
            </button>
          </div>

          <div class="flex items-center gap-3">
            <button
              type="button"
              class="text-xs text-slate-500 hover:text-rose-700 transition-colors"
              @click="onUpdateStatus(opp.opportunityId, 'dismissed')"
            >
              Dismiss
            </button>
            <a
              v-if="opp.sourceUrl && /^https?:\/\//i.test(opp.sourceUrl)"
              :href="opp.sourceUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 hover:text-indigo-800 whitespace-nowrap"
            >
              <span>
                {{
                  opp.windowStatus === 'Upcoming'
                    ? 'Official Portal (Opens Later)'
                    : 'Verify & Apply on Portal'
                }}
              </span>
              <ExternalLink class="w-3.5 h-3.5" />
            </a>
            <span v-else class="text-xs text-slate-400">
              Portal link unavailable
            </span>
          </div>
        </div>

        <div
          v-if="expandedId === opp.opportunityId"
          class="mt-3 pt-3 border-t border-slate-200 space-y-3 text-xs"
        >
          <div class="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 space-y-1">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="font-semibold text-slate-800">
                Hard Eligibility &amp; Prerequisites ({{ opp.trackRubricLabel }})
              </span>
              <span :class="['font-semibold', getEligibilityTextClass(opp.eligibilityStatus)]">
                {{ opp.eligibilityStatus }}
              </span>
            </div>
            <p class="text-slate-600 leading-relaxed break-words">
              {{ opp.eligibilityNotes }}
            </p>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <p class="font-semibold text-emerald-800 mb-1">
                Verified Resume Matches ({{ (opp.matchedSkills || []).length }})
              </p>
              <p class="text-slate-600">
                {{
                  (opp.matchedSkills || []).length > 0
                    ? opp.matchedSkills.join(' · ')
                    : 'Domain & academic alignment'
                }}
              </p>
            </div>
            <div>
              <p class="font-semibold text-amber-800 mb-1">
                Concrete Gaps to Close ({{ (opp.missingSkills || []).length }})
              </p>
              <p class="text-slate-600">
                {{
                  (opp.missingSkills || []).length > 0
                    ? opp.missingSkills.join(' · ')
                    : 'No major missing skills detected; focus on GPA/proof differentiation'
                }}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
