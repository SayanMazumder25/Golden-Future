<script setup>
import { computed, ref } from 'vue';
import {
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
  openNowOnly.value = false;
  searchQuery.value = '';
}

const visibleOpportunities = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  return props.opportunities
    .filter((opp) => opp.userStatus !== 'dismissed')
    .filter((opp) => props.activeTracks.includes(opp.category))
    .filter((opp) => (trackFilter.value === 'All' ? true : opp.category === trackFilter.value))
    .filter((opp) => matchesLocationFilter(opp.location, locationFilter.value))
    .filter((opp) => {
      if (hostFilter.value === 'academic') return isAcademicInstitution(opp);
      if (hostFilter.value === 'companies') return !isAcademicInstitution(opp);
      return true;
    })
    .filter((opp) => {
      if (fitFilter.value === 'strong') return props.hasProfile && opp.matchScore >= 75;
      if (fitFilter.value === 'good') return props.hasProfile && opp.matchScore >= 55;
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
        ...(opp.domainTags || []),
        ...(opp.requiredSkills || []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    })
    .sort((a, b) => {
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
    strongFits: props.hasProfile ? activeList.filter((o) => o.matchScore >= 75).length : null,
    savedOrApplied: activeList.filter(
      (o) => o.userStatus === 'saved' || o.userStatus === 'applied'
    ).length,
  };
});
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
        <p class="text-xs font-medium text-slate-500">Strong Fits (75%+)</p>
        <p class="font-mono tabular-nums text-2xl font-semibold text-emerald-700 mt-1">
          {{ stats.strongFits === null ? '—' : stats.strongFits }}
        </p>
      </div>
      <div class="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 min-w-0">
        <p class="text-xs font-medium text-slate-500">Saved &amp; Applied</p>
        <p class="font-mono tabular-nums text-2xl font-semibold text-indigo-700 mt-1">
          {{ stats.savedOrApplied }}
        </p>
      </div>
    </div>

    <!-- Filter & Search Toolbar -->
    <div class="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 space-y-3 min-w-0">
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

          <!-- Match Fit Filter -->
          <div class="inline-flex items-center gap-1.5 w-full sm:w-auto">
            <SlidersHorizontal class="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              v-model="fitFilter"
              aria-label="Filter by match fit"
              class="w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-600 focus:outline-none"
            >
              <option value="all">All Match Scores</option>
              <option value="strong">Strong Fit (75%+)</option>
              <option value="good">Good Fit (55%+)</option>
              <option value="saved">Saved &amp; Applied Only</option>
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
              <span class="font-semibold text-slate-700">{{ opp.category }}</span>
              <span aria-hidden="true">·</span>
              <span class="font-medium text-slate-800 break-words">{{ opp.organization }}</span>
              <span aria-hidden="true">·</span>
              <span class="inline-flex items-center gap-1 text-slate-700 break-words">
                <MapPin class="w-3 h-3 text-slate-400 shrink-0" />
                {{ opp.location }}
              </span>
              <span aria-hidden="true">·</span>
              <span>{{ opp.sourceType }}</span>
            </div>

            <h3 class="font-display text-base sm:text-lg font-semibold text-slate-900 leading-snug break-words">
              {{ opp.title }}
            </h3>

            <p class="text-sm text-slate-600 leading-relaxed max-w-3xl break-words">
              {{ opp.matchExplanation }}
            </p>

            <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 pt-1 break-words">
              <span class="text-slate-700 font-medium">Prerequisites:</span>
              <span>{{ (opp.requiredSkills || []).join(' · ') }}</span>
            </div>
          </div>

          <!-- Right Metric & Status Column -->
          <div class="flex flex-wrap sm:flex-row lg:flex-col items-center lg:items-end justify-between gap-2.5 shrink-0 w-full lg:w-auto">
            <div class="flex items-center gap-3">
              <div class="text-left lg:text-right">
                <span class="block text-[11px] font-medium text-slate-500">
                  Resume Fit
                </span>
                <span
                  v-if="opp.matchScore > 0"
                  :class="[
                    'font-mono tabular-nums text-xl font-semibold',
                    opp.matchScore >= 75
                      ? 'text-emerald-700'
                      : opp.matchScore >= 55
                      ? 'text-indigo-700'
                      : 'text-slate-700',
                  ]"
                >
                  {{ opp.matchScore }}%
                </span>
                <span v-else class="font-mono tabular-nums text-sm font-medium text-slate-400">
                  Not scored
                </span>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <span
                :class="[
                  'inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-md border',
                  getWindowBadgeClasses(opp.windowStatus),
                ]"
              >
                {{ opp.windowStatus }}
              </span>
              <span class="font-mono tabular-nums text-xs text-slate-600">
                Due {{ opp.deadlineDate }}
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
                Hide Breakdown
              </template>
              <template v-else>
                <ChevronDown class="w-3.5 h-3.5" />
                Skill Breakdown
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
                    ? 'Program Info (Opens Later)'
                    : 'Apply / Official Portal'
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
          class="mt-3 pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs"
        >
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
              Prerequisites / Areas to Highlight ({{ (opp.missingSkills || []).length }})
            </p>
            <p class="text-slate-600">
              {{
                (opp.missingSkills || []).length > 0
                  ? opp.missingSkills.join(' · ')
                  : 'No major missing prerequisites detected'
              }}
            </p>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
