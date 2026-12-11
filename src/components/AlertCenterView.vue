<script setup>
import { computed, ref, watch } from 'vue';
import {
  AlertCircle,
  Bell,
  CalendarClock,
  Check,
  ExternalLink,
  Loader2,
  Mail,
  Play,
  Send,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
} from 'lucide-vue-next';
import { apiRequest } from '../utils/apiClient.js';
import {
  getBrowserNotificationPermission,
  isBrowserNotificationSupported,
  sendDeviceNotification,
} from '../utils/notifications.js';

const NOTIF_TABS = [
  { id: 'all', label: 'All Alerts' },
  { id: 'unread', label: 'Unread' },
  { id: 'new_match', label: 'New Matches' },
  { id: 'deadline_alert', label: 'Deadlines' },
];

const TIMEZONE_OPTIONS = [
  'Asia/Kolkata',
  'Europe/Berlin',
  'Europe/London',
  'America/New_York',
  'America/Los_Angeles',
  'Asia/Singapore',
  'UTC',
];

const props = defineProps({
  profile: {
    type: Object,
    required: true,
  },
  notifications: {
    type: Array,
    required: true,
  },
  opportunities: {
    type: Array,
    required: true,
  },
  digestSchedule: {
    type: Object,
    default: null,
  },
  gmailConnected: {
    type: Boolean,
    default: false,
  },
  isAuthenticated: {
    type: Boolean,
    default: false,
  },
  onConnectGmail: {
    type: Function,
    default: null,
  },
  onMarkRead: {
    type: Function,
    required: true,
  },
  onDeleteNotification: {
    type: Function,
    required: true,
  },
  onRecordEmailDispatch: {
    type: Function,
    required: true,
  },
  onSaveDigestSchedule: {
    type: Function,
    required: true,
  },
  onRunDigestNow: {
    type: Function,
    required: true,
  },
});

const emit = defineEmits(['browser-permission-changed', 'gmail-disconnected']);

const detectedTimeZone =
  typeof Intl !== 'undefined'
    ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata'
    : 'Asia/Kolkata';

const filter = ref('all');
const sendingEmail = ref(false);
const savingSchedule = ref(false);
const runningDigestNow = ref(false);
const connectingGmail = ref(false);
const dispatchBanner = ref(null);
const dispatchError = ref(null);
const needsGmailReauth = ref(false);
const confirmDialog = ref(null);
const browserPermission = ref(getBrowserNotificationPermission());

const scheduleEnabled = ref(props.digestSchedule?.enabled ?? Boolean(props.profile.notifyEmail));
const scheduleTime = ref(
  `${String(props.digestSchedule?.hour ?? 6).padStart(2, '0')}:${String(
    props.digestSchedule?.minute ?? 0
  ).padStart(2, '0')}`
);
const scheduleTimezone = ref(props.digestSchedule?.timezone || detectedTimeZone);
const minFitScore = ref(props.digestSchedule?.minFitScore ?? 70);
const openOnly = ref(props.digestSchedule?.openOnly ?? true);

watch(
  () => props.digestSchedule,
  (next) => {
    if (!next) return;
    scheduleEnabled.value = Boolean(next.enabled);
    scheduleTime.value = `${String(next.hour ?? 6).padStart(2, '0')}:${String(
      next.minute ?? 0
    ).padStart(2, '0')}`;
    if (next.timezone) scheduleTimezone.value = next.timezone;
    if (typeof next.minFitScore === 'number') minFitScore.value = next.minFitScore;
    if (typeof next.openOnly === 'boolean') openOnly.value = next.openOnly;
  }
);

const timezoneChoices = computed(() =>
  TIMEZONE_OPTIONS.includes(scheduleTimezone.value)
    ? TIMEZONE_OPTIONS
    : [scheduleTimezone.value, ...TIMEZONE_OPTIONS]
);

const browserSupported = isBrowserNotificationSupported();

const unreadCount = computed(
  () => props.notifications.filter((n) => !n.read).length
);

const filtered = computed(() =>
  props.notifications.filter((n) => {
    if (filter.value === 'unread') return !n.read;
    if (filter.value === 'deadline_alert') return n.type === 'deadline_alert';
    if (filter.value === 'new_match') return n.type === 'new_match';
    return true;
  })
);

const hasEmailRelayOrGmail = computed(
  () => props.gmailConnected || Boolean(props.digestSchedule?.emailRelayConfigured)
);

function getEmailChannelLabel(notif) {
  if (notif.emailStatus === 'sent') return 'Sent';
  if (notif.emailStatus === 'queued') return 'Pending Gmail';
  if (notif.emailStatus === 'failed' || notif.emailStatus === 'auth_required') return 'Needs Gmail';
  return 'Skipped';
}

function getChannelDeliveryLabel(notif) {
  const parts = [];
  const channels = Array.isArray(notif.channels) ? notif.channels : [];
  if (channels.includes('in_app')) parts.push('In-App: Delivered');
  if (channels.includes('browser')) {
    const label =
      notif.browserStatus === 'delivered'
        ? 'Delivered'
        : notif.browserStatus === 'permission_needed'
        ? 'Permission Needed'
        : notif.browserStatus === 'unsupported'
        ? 'Unsupported'
        : 'Skipped';
    parts.push(`Browser/Phone: ${label}`);
  }
  if (channels.includes('email')) {
    parts.push(`Email: ${getEmailChannelLabel(notif)}`);
  }
  return parts.join(' · ') || 'In-App Only';
}

function parseHourMinute() {
  const [hh, mm] = String(scheduleTime.value || '06:00')
    .split(':')
    .map((v) => Number(v));
  return {
    hour: Number.isFinite(hh) ? Math.max(0, Math.min(23, hh)) : 6,
    minute: Number.isFinite(mm) ? Math.max(0, Math.min(59, mm)) : 0,
  };
}

function getAdHocHighlights() {
  const threshold = Number(minFitScore.value) || 70;
  return [...props.opportunities]
    .filter(
      (o) =>
        (!openOnly.value || o.windowStatus !== 'Upcoming') &&
        Number(o.matchScore || 0) >= threshold
    )
    .sort((a, b) => Number(b.matchScore || 0) - Number(a.matchScore || 0))
    .slice(0, 6)
    .map((o) => ({
      title: o.title,
      organization: o.organization,
      deadlineDate: o.deadlineDate,
      sourceUrl: o.sourceUrl,
      matchScore: o.matchScore,
    }));
}

async function handleAuthorizeGmail() {
  if (!props.isAuthenticated) {
    dispatchError.value = 'Sign in with your Google account at the top bar first.';
    return false;
  }
  if (!props.onConnectGmail) return false;
  connectingGmail.value = true;
  dispatchError.value = null;
  needsGmailReauth.value = false;
  try {
    const ok = await props.onConnectGmail();
    if (ok) {
      dispatchBanner.value = `Gmail delivery connected for ${props.profile.email}.`;
    } else {
      needsGmailReauth.value = true;
    }
    return ok;
  } catch (err) {
    needsGmailReauth.value = true;
    dispatchError.value =
      err instanceof Error ? err.message : 'Gmail authorization was cancelled or blocked.';
    return false;
  } finally {
    connectingGmail.value = false;
  }
}

function requestSaveSchedule() {
  if (!String(props.profile.email || '').trim() || !String(props.profile.email || '').includes('@')) {
    dispatchError.value = 'Add your student email on the Profile & Resume page first.';
    return;
  }
  if (scheduleEnabled.value && !props.digestSchedule?.enabled) {
    confirmDialog.value = {
      type: 'schedule',
      title: 'Enable Automated Daily Digest Emails',
      recipientEmail: props.profile.email,
      subject: `Daily ${scheduleTime.value} (${scheduleTimezone.value}) Qualified Matches Digest`,
      detail: `Send matched opportunities (fit >= ${minFitScore.value}%) automatically each day at ${scheduleTime.value} (${scheduleTimezone.value}) plus instant alerts when 6-hour crawls find new matches.`,
      confirmLabel: hasEmailRelayOrGmail.value ? 'Enable Schedule' : 'Connect Gmail & Enable',
    };
    return;
  }
  void executeSaveSchedule();
}

async function executeSaveSchedule() {
  savingSchedule.value = true;
  dispatchError.value = null;
  dispatchBanner.value = null;
  needsGmailReauth.value = false;
  try {
    if (scheduleEnabled.value && !hasEmailRelayOrGmail.value && props.onConnectGmail) {
      const ok = await handleAuthorizeGmail();
      if (!ok) return;
    }
    const { hour, minute } = parseHourMinute();
    const saved = await props.onSaveDigestSchedule({
      enabled: scheduleEnabled.value,
      hour,
      minute,
      timezone: scheduleTimezone.value,
      minFitScore: Number(minFitScore.value) || 70,
      openOnly: openOnly.value,
    });
    dispatchBanner.value = saved.enabled
      ? `Scheduled daily morning digest for ${String(saved.hour).padStart(2, '0')}:${String(saved.minute).padStart(2, '0')} (${saved.timezone}) · Next run: ${saved.nextRunDescription}.`
      : 'Paused automated morning digest beat.';
  } catch (err) {
    dispatchError.value = err instanceof Error ? err.message : 'Unable to save digest schedule.';
  } finally {
    savingSchedule.value = false;
  }
}

function requestRunMorningDigest() {
  if (!props.isAuthenticated) {
    dispatchError.value = 'Sign in with your Google account first to dispatch morning digest emails.';
    return;
  }
  if (!String(props.profile.email || '').trim() || !String(props.profile.email || '').includes('@')) {
    dispatchError.value = 'Add your student email on the Profile & Resume page first.';
    return;
  }
  const threshold = Number(minFitScore.value) || 70;
  const openMatched = props.opportunities.filter(
    (o) =>
      (!openOnly.value || o.windowStatus !== 'Upcoming') &&
      Number(o.matchScore || 0) >= threshold
  );
  confirmDialog.value = {
    type: 'morning',
    title: 'Confirm Morning Digest Dispatch',
    recipientEmail: props.profile.email,
    subject: 'Golden Future — 06:00 AM Qualified Opportunities Digest',
    detail: `Will evaluate your open track shortlist (currently ${openMatched.length} open matches >= ${threshold}%) and email the curated digest via Gmail to ${props.profile.email}.`,
    confirmLabel: hasEmailRelayOrGmail.value ? 'Confirm & Dispatch Email' : 'Connect Gmail & Dispatch',
  };
}

async function executeRunMorningDigest() {
  runningDigestNow.value = true;
  dispatchError.value = null;
  dispatchBanner.value = null;
  needsGmailReauth.value = false;
  try {
    if (!hasEmailRelayOrGmail.value && props.onConnectGmail) {
      const ok = await handleAuthorizeGmail();
      if (!ok) return;
    }
    const { hour, minute } = parseHourMinute();
    const outcome = await props.onRunDigestNow({
      enabled: scheduleEnabled.value,
      hour,
      minute,
      timezone: scheduleTimezone.value,
      minFitScore: Number(minFitScore.value) || 70,
      openOnly: openOnly.value,
    });
    dispatchBanner.value = outcome.summary || outcome.providerMessage || 'Morning digest email dispatched.';
  } catch (err) {
    if (err?.code === 'auth_required' || err?.code === 'not_configured') {
      emit('gmail-disconnected');
      needsGmailReauth.value = true;
    }
    dispatchError.value = err instanceof Error ? err.message : 'Unable to run morning digest.';
  } finally {
    runningDigestNow.value = false;
  }
}

function requestSendEmailDigest() {
  if (!props.isAuthenticated) {
    dispatchError.value = 'Sign in with your Google account first to send email digests.';
    return;
  }
  if (!String(props.profile.email || '').trim() || !String(props.profile.email || '').includes('@')) {
    dispatchError.value = 'Add your student email on the Profile & Resume page first.';
    return;
  }
  const highlights = getAdHocHighlights();
  confirmDialog.value = {
    type: 'adhoc',
    title: 'Confirm Ad-Hoc Email Digest',
    recipientEmail: props.profile.email,
    subject: 'Golden Future — Available Matched Deadlines Digest',
    detail:
      highlights.length > 0
        ? `Includes top ${highlights.length} opportunities matching >= ${minFitScore.value}% (starting with ${highlights[0].organization} — ${highlights[0].matchScore}% fit).`
        : `No openings currently meet >= ${minFitScore.value}%; will still send a clean status digest to ${props.profile.email}.`,
    confirmLabel: hasEmailRelayOrGmail.value ? 'Confirm & Send Email' : 'Connect Gmail & Send',
  };
}

async function executeSendEmailDigest() {
  sendingEmail.value = true;
  dispatchError.value = null;
  dispatchBanner.value = null;
  needsGmailReauth.value = false;

  try {
    if (!hasEmailRelayOrGmail.value && props.onConnectGmail) {
      const ok = await handleAuthorizeGmail();
      if (!ok) return;
    }
    const highlights = getAdHocHighlights();
    const data = await apiRequest('/api/notifications/dispatch-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipientEmail: props.profile.email,
        studentName: props.profile.name || 'Student',
        digestFrequency: props.profile.emailDigestFrequency,
        subject: 'Golden Future — Available Matched Deadlines Digest',
        summary: `Top ${highlights.length} available opportunities matching >= ${minFitScore.value}% (${(props.profile.targetTracks || []).join(', ')}).`,
        highlights,
      }),
    });

    dispatchBanner.value = data.providerMessage || `Email digest sent to ${props.profile.email}.`;
    await props.onRecordEmailDispatch(
      data.status || 'sent',
      data.providerMessage || `Email digest sent to ${props.profile.email}.`
    );
  } catch (err) {
    if (err?.code === 'auth_required' || err?.code === 'not_configured') {
      emit('gmail-disconnected');
      needsGmailReauth.value = true;
    }
    dispatchError.value = err instanceof Error ? err.message : 'Unable to send email digest.';
  } finally {
    sendingEmail.value = false;
  }
}

async function handleConfirmDialogSubmit() {
  const action = confirmDialog.value;
  confirmDialog.value = null;
  if (!action) return;
  if (action.type === 'adhoc') {
    await executeSendEmailDigest();
  } else if (action.type === 'morning') {
    await executeRunMorningDigest();
  } else if (action.type === 'schedule') {
    await executeSaveSchedule();
  }
}

async function handleTestBrowserPush() {
  if (!browserSupported) {
    dispatchError.value = 'Browser push notifications are not supported in this browser.';
    return;
  }
  try {
    let perm = Notification.permission;
    if (perm !== 'granted') {
      perm = await Notification.requestPermission();
      browserPermission.value = perm;
      emit('browser-permission-changed');
    }
    if (perm === 'granted') {
      const top = props.opportunities[0];
      const sent = await sendDeviceNotification('Golden Future', {
        body: top
          ? `${top.organization}: ${top.title}${top.matchScore > 0 ? ` (${top.matchScore}% fit, Due ${top.deadlineDate})` : ` (Due ${top.deadlineDate})`}`
          : 'Browser alerts are active for your target tracks.',
      });
      if (sent) {
        dispatchBanner.value = 'Sent a live browser notification to your device.';
        dispatchError.value = null;
      } else {
        dispatchError.value =
          'Notification permission is granted, but this mobile browser context requires an installed or service-worker tab for system popups. In-app and email alerts remain active.';
      }
    } else {
      dispatchError.value = 'Browser notification permission was denied or dismissed.';
    }
  } catch {
    dispatchError.value = 'Unable to trigger a device notification in this browser context.';
  }
}
</script>

<template>
  <div class="max-w-5xl mx-auto space-y-6 sm:space-y-8 min-w-0">
    <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-5 min-w-0">
      <div class="min-w-0">
        <h1 class="font-display text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
          Notifications &amp; Alert Center
        </h1>
        <p class="text-sm text-slate-600 mt-1.5">
          Automated 06:00 AM daily morning digests for open, resume-matched opportunities across In-App, Browser/Phone, and Email.
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2.5 shrink-0">
        <button
          type="button"
          class="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
          @click="handleTestBrowserPush"
        >
          <Smartphone class="w-3.5 h-3.5" />
          Test Browser Alert
        </button>

        <button
          type="button"
          :disabled="sendingEmail"
          class="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-60 transition-colors whitespace-nowrap"
          @click="requestSendEmailDigest"
        >
          <Loader2 v-if="sendingEmail" class="w-3.5 h-3.5 animate-spin" />
          <Send v-else class="w-3.5 h-3.5" />
          Send Ad-Hoc Digest
        </button>
      </div>
    </div>

    <!-- Channel Summary Strip -->
    <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
      <div class="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
        <div class="flex items-center justify-between">
          <span class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
            <Bell class="w-3.5 h-3.5 text-indigo-600" />
            In-App Alert Center
          </span>
          <span class="text-xs font-mono text-emerald-700">
            {{ profile.notifyInApp ? 'Active' : 'Paused' }}
          </span>
        </div>
        <p class="text-xs text-slate-500">
          {{ unreadCount }} unread alert{{ unreadCount === 1 ? '' : 's' }} in feed · 6h auto-crawl alerts on
        </p>
      </div>

      <div class="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
        <div class="flex items-center justify-between">
          <span class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
            <Smartphone class="w-3.5 h-3.5 text-indigo-600" />
            Browser / Phone Push
          </span>
          <span class="text-xs font-mono text-slate-700">
            {{ profile.notifyBrowser ? browserPermission : 'Off' }}
          </span>
        </div>
        <p class="text-xs text-slate-500">
          {{
            browserSupported
              ? `Browser API status: ${browserPermission}`
              : 'Not supported in current environment'
          }}
        </p>
      </div>

      <div class="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <span class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
            <Mail class="w-3.5 h-3.5 text-indigo-600" />
            Email &amp; Morning Cron
          </span>
          <span
            :class="[
              'text-xs font-mono',
              gmailConnected || digestSchedule?.emailRelayConfigured
                ? 'text-emerald-700'
                : 'text-amber-700',
            ]"
          >
            {{
              gmailConnected
                ? 'Gmail Connected'
                : digestSchedule?.emailRelayConfigured
                ? 'Relay Active'
                : 'Authorize Gmail'
            }}
          </span>
        </div>
        <div class="flex items-center justify-between gap-2">
          <p class="text-xs text-slate-500 truncate">
            {{ profile.email || 'Add student email on Profile page' }}
          </p>
          <button
            v-if="isAuthenticated && !gmailConnected && !digestSchedule?.emailRelayConfigured"
            type="button"
            :disabled="connectingGmail"
            class="text-xs font-semibold text-indigo-700 hover:text-indigo-800 whitespace-nowrap shrink-0"
            @click="handleAuthorizeGmail"
          >
            {{ connectingGmail ? 'Connecting...' : 'Connect Gmail' }}
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="digestSchedule?.pendingAutoEmail && !gmailConnected"
      class="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-amber-900"
    >
      <div class="flex items-start gap-2.5 min-w-0">
        <AlertCircle class="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <p class="text-xs sm:text-sm break-words">
          Your scheduled digest shortlist for <span class="font-medium">{{ profile.email }}</span> is ready. Connect Gmail once in this session to deliver it now.
        </p>
      </div>
      <button
        type="button"
        :disabled="connectingGmail"
        class="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-amber-700 rounded-lg hover:bg-amber-800 disabled:opacity-60 whitespace-nowrap shrink-0"
        @click="handleAuthorizeGmail"
      >
        <Loader2 v-if="connectingGmail" class="w-3.5 h-3.5 animate-spin" />
        <Mail v-else class="w-3.5 h-3.5" />
        Connect &amp; Deliver via Gmail
      </button>
    </div>

    <div
      v-if="dispatchBanner"
      class="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 break-words"
    >
      {{ dispatchBanner }}
    </div>
    <div
      v-if="dispatchError"
      class="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-rose-800"
    >
      <span class="break-words min-w-0">{{ dispatchError }}</span>
      <button
        v-if="needsGmailReauth && isAuthenticated"
        type="button"
        :disabled="connectingGmail"
        class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-900 bg-white border border-rose-300 rounded-lg hover:bg-rose-100 whitespace-nowrap shrink-0 self-start sm:self-auto"
        @click="handleAuthorizeGmail"
      >
        <Mail class="w-3.5 h-3.5" />
        Authorize Gmail
      </button>
    </div>

    <!-- Automated Daily 06:00 AM Cron / Beat Scheduler -->
    <section class="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5 min-w-0">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4 min-w-0">
        <div class="space-y-1 min-w-0">
          <div class="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span class="inline-flex items-center gap-1.5 font-semibold text-indigo-700">
              <CalendarClock class="w-4 h-4 shrink-0" />
              Automated Morning Cron / Beat
            </span>
            <span aria-hidden="true">·</span>
            <span class="font-mono tabular-nums">
              Schedule: {{ digestSchedule?.cronExpression || '0 6 * * *' }}
            </span>
          </div>
          <h2 class="font-display text-lg font-semibold text-slate-900">
            Daily 06:00 AM Qualified &amp; Available Matches Digest
          </h2>
          <p class="text-xs text-slate-600">
            Automatically evaluates your resume against currently open opportunities and prepares your morning shortlist every day at {{ scheduleTime }} without manual triggers.
          </p>
        </div>

        <div class="text-left sm:text-right shrink-0">
          <span class="block text-[11px] font-medium text-slate-500">Next Beat Run</span>
          <span class="text-xs font-mono tabular-nums font-semibold text-slate-900">
            {{ digestSchedule?.nextRunDescription || `Today / Tomorrow at ${scheduleTime}` }}
          </span>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
        <div>
          <label class="block text-xs font-medium text-slate-700 mb-1.5">
            Daily Run Time
          </label>
          <input
            v-model="scheduleTime"
            type="time"
            class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-indigo-600 focus:outline-none"
          />
        </div>

        <div>
          <label class="block text-xs font-medium text-slate-700 mb-1.5">
            Student Timezone
          </label>
          <select
            v-model="scheduleTimezone"
            class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
          >
            <option v-for="tz in timezoneChoices" :key="tz" :value="tz">
              {{ tz }}
            </option>
          </select>
        </div>

        <div>
          <label class="block text-xs font-medium text-slate-700 mb-1.5">
            Minimum Resume Fit
          </label>
          <select
            v-model.number="minFitScore"
            class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
          >
            <option :value="60">60%+ (Include Good Matches)</option>
            <option :value="70">70%+ (Strong Fits Only)</option>
            <option :value="75">75%+ (High-Probability)</option>
            <option :value="80">80%+ (Top Readiness)</option>
          </select>
        </div>

        <div class="space-y-2 pb-1">
          <label class="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              v-model="scheduleEnabled"
              type="checkbox"
              class="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600"
            />
            <span>Automated beat enabled</span>
          </label>
          <label class="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              v-model="openOnly"
              type="checkbox"
              class="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600"
            />
            <span>Available / open now only</span>
          </label>
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
        <p class="text-xs text-slate-500 break-words">
          <template v-if="digestSchedule?.lastRunAt">
            Last beat run: <span class="font-mono">{{ new Date(digestSchedule.lastRunAt).toLocaleString() }}</span>
            ({{ digestSchedule.lastStatus || 'queued' }})
          </template>
          <template v-else>
            No beat run recorded yet. Save schedule or run a morning preview below.
          </template>
        </p>

        <div class="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            :disabled="savingSchedule"
            class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap"
            @click="requestSaveSchedule"
          >
            <Loader2 v-if="savingSchedule" class="w-3.5 h-3.5 animate-spin" />
            Save 06:00 AM Schedule
          </button>
          <button
            type="button"
            :disabled="runningDigestNow"
            class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-60 transition-colors whitespace-nowrap"
            @click="requestRunMorningDigest"
          >
            <Loader2 v-if="runningDigestNow" class="w-3.5 h-3.5 animate-spin" />
            <Play v-else class="w-3.5 h-3.5" />
            Run Morning Digest Now
          </button>
        </div>
      </div>

      <!-- Curated Morning Shortlist Output -->
      <div
        v-if="(digestSchedule?.lastHighlights || []).length > 0"
        class="pt-4 border-t border-slate-200 space-y-3 min-w-0"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-sm font-semibold text-slate-900">
            Latest Morning Digest Shortlist ({{ digestSchedule.lastHighlights.length }} open matches &ge; {{ minFitScore }}%)
          </h3>
          <span class="text-xs text-slate-500">
            {{
              gmailConnected
                ? 'Gmail delivery active'
                : digestSchedule.emailRelayConfigured
                ? 'Server email relay active'
                : 'Connect Gmail above or set RESEND_API_KEY / EMAIL_DISPATCH_WEBHOOK_URL'
            }}
          </span>
        </div>

        <div class="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
          <div
            v-for="item in digestSchedule.lastHighlights"
            :key="`dig-${item.opportunityId}`"
            class="px-4 py-3 bg-white hover:bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0"
          >
            <div class="space-y-0.5 min-w-0">
              <div class="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span class="font-semibold text-slate-800">{{ item.organization }}</span>
                <span aria-hidden="true">·</span>
                <span>{{ item.category }}</span>
                <span aria-hidden="true">·</span>
                <span>{{ item.windowStatus }}</span>
                <span aria-hidden="true">·</span>
                <span class="font-mono tabular-nums">Due {{ item.deadlineDate }}</span>
              </div>
              <p class="text-sm font-medium text-slate-900 break-words">{{ item.title }}</p>
            </div>

            <div class="flex items-center gap-3 shrink-0">
              <span class="font-mono tabular-nums text-sm font-semibold text-emerald-700">
                {{ item.matchScore }}% fit
              </span>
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
      </div>
    </section>

    <!-- Filter Bar -->
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-wrap sm:inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg max-w-full">
        <button
          v-for="tab in NOTIF_TABS"
          :key="tab.id"
          type="button"
          :class="[
            'px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap',
            filter === tab.id
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900',
          ]"
          @click="filter = tab.id"
        >
          {{ tab.id === 'unread' ? `Unread (${unreadCount})` : tab.label }}
        </button>
      </div>
    </div>

    <!-- Notifications List -->
    <div class="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
      <div v-if="filtered.length === 0" class="p-10 text-center text-sm text-slate-500">
        No alerts in this view. Click Refresh / Check Now on the Opportunity Feed or Run Morning Digest Now above.
      </div>
      <div
        v-for="notif in filtered"
        :key="notif.id"
        :class="[
          'p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4',
          notif.read ? 'bg-white' : 'bg-indigo-50/30',
        ]"
      >
        <div class="space-y-1.5 min-w-0">
          <div class="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span class="font-semibold text-slate-700">
              {{ notif.read ? 'Read' : 'Unread' }}
            </span>
            <span aria-hidden="true">·</span>
            <span>{{ notif.category || 'Golden Future' }}</span>
            <span aria-hidden="true">·</span>
            <span>{{ getChannelDeliveryLabel(notif) }}</span>
          </div>

          <h3 class="text-sm font-semibold text-slate-900 break-words">{{ notif.title }}</h3>
          <p class="text-sm text-slate-600 leading-relaxed break-words">{{ notif.message }}</p>
        </div>

        <div class="flex items-center gap-2 shrink-0">
          <button
            type="button"
            class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            @click="onMarkRead(notif.id, !notif.read)"
          >
            <Check class="w-3.5 h-3.5" />
            {{ notif.read ? 'Mark Unread' : 'Mark Read' }}
          </button>
          <button
            type="button"
            aria-label="Delete alert"
            class="p-1.5 text-slate-400 hover:text-rose-700 rounded-lg hover:bg-rose-50 transition-colors"
            @click="onDeleteNotification(notif.id)"
          >
            <Trash2 class="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>

    <!-- Worker, Crontab & Webhook Integration Reference -->
    <section class="bg-slate-100/70 border border-slate-200 rounded-xl p-4 sm:p-5 space-y-2.5 min-w-0">
      <h3 class="font-display text-sm font-semibold text-slate-900">
        Crontab, Beat &amp; Webhook Integration Endpoints
      </h3>
      <p class="text-xs text-slate-600 leading-relaxed">
        The built-in beat scheduler runs automatically every 30s to dispatch the 06:00 AM digest without manual action. For external Linux <code class="font-mono">crontab</code> or Cloud Scheduler redundancy (<code class="font-mono">0 6 * * *</code>), point a cron trigger to:
      </p>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs font-mono text-slate-700 pt-1">
        <div class="bg-white border border-slate-200 rounded-lg p-3 min-w-0">
          <span class="font-semibold text-slate-900 break-all sm:break-normal">POST /api/workers/daily-digest</span>
          <p class="font-sans text-slate-500 mt-1">
            06:00 AM crontab trigger (<code class="font-mono">0 6 * * *</code>) protected by <code class="font-mono">RADAR_CRON_SECRET</code>.
          </p>
        </div>
        <div class="bg-white border border-slate-200 rounded-lg p-3 min-w-0">
          <span class="font-semibold text-slate-900 break-all sm:break-normal">POST /api/workers/scheduled-crawl</span>
          <p class="font-sans text-slate-500 mt-1">
            6-hour crawl refresh protected by <code class="font-mono">RADAR_CRON_SECRET</code> header.
          </p>
        </div>
        <div class="bg-white border border-slate-200 rounded-lg p-3 min-w-0">
          <span class="font-semibold text-slate-900 break-all sm:break-normal">POST /api/notifications/dispatch-email</span>
          <p class="font-sans text-slate-500 mt-1">
            Delivers via Gmail API (<code class="font-mono">gmail.send</code>), <code class="font-mono">RESEND_API_KEY</code>, or webhook.
          </p>
        </div>
      </div>
    </section>

    <!-- Explicit Gmail / Digest Confirmation Dialog -->
    <div
      v-if="confirmDialog"
      class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="email-confirm-title"
    >
      <div class="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl p-5 sm:p-6 space-y-4">
        <div class="flex items-start justify-between gap-3">
          <div class="flex items-center gap-2">
            <ShieldCheck class="w-5 h-5 text-indigo-600 shrink-0" />
            <h3 id="email-confirm-title" class="font-display text-base font-semibold text-slate-900">
              {{ confirmDialog.title }}
            </h3>
          </div>
          <button
            type="button"
            aria-label="Close confirmation dialog"
            class="text-slate-400 hover:text-slate-700 p-1 rounded"
            @click="confirmDialog = null"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        <div class="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2 text-xs">
          <div>
            <span class="text-slate-500 block">Recipient</span>
            <span class="font-mono font-medium text-slate-900 break-all">{{ confirmDialog.recipientEmail }}</span>
          </div>
          <div>
            <span class="text-slate-500 block">Subject</span>
            <span class="font-medium text-slate-900 break-words">{{ confirmDialog.subject }}</span>
          </div>
          <div>
            <span class="text-slate-500 block">Summary</span>
            <p class="text-slate-700 leading-relaxed">{{ confirmDialog.detail }}</p>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            class="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            @click="confirmDialog = null"
          >
            Cancel
          </button>
          <button
            type="button"
            class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700"
            @click="handleConfirmDialogSubmit"
          >
            <Send class="w-3.5 h-3.5" />
            {{ confirmDialog.confirmLabel }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
