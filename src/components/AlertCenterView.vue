<script setup>
import { computed, ref } from 'vue';
import {
  Bell,
  Check,
  Loader2,
  Mail,
  Send,
  Smartphone,
  Trash2,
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
});

const emit = defineEmits(['browser-permission-changed']);

const filter = ref('all');
const sendingEmail = ref(false);
const dispatchBanner = ref(null);
const dispatchError = ref(null);
const browserPermission = ref(getBrowserNotificationPermission());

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
    const label =
      notif.emailStatus === 'sent'
        ? 'Sent'
        : notif.emailStatus === 'queued'
        ? 'Queued'
        : 'Skipped';
    parts.push(`Email: ${label}`);
  }
  return parts.join(' · ') || 'In-App Only';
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

async function handleSendEmailDigest() {
  if (!String(props.profile.email || '').trim() || !String(props.profile.email || '').includes('@')) {
    dispatchError.value = 'Add your student email on the Profile & Resume page first.';
    return;
  }
  sendingEmail.value = true;
  dispatchError.value = null;
  dispatchBanner.value = null;

  try {
    const highlights = [...props.opportunities]
      .sort((a, b) => b.matchScore - a.matchScore)
      .slice(0, 4)
      .map((o) => ({
        title: o.title,
        organization: o.organization,
        deadlineDate: o.deadlineDate,
        matchScore: o.matchScore,
      }));

    const data = await apiRequest('/api/notifications/dispatch-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipientEmail: props.profile.email,
        studentName: props.profile.name || 'Student',
        digestFrequency: props.profile.emailDigestFrequency,
        subject: 'Golden Future — Matched Deadlines Digest',
        summary: `Top ${highlights.length} opportunities tracked (${(props.profile.targetTracks || []).join(', ')}).`,
        highlights,
      }),
    });

    dispatchBanner.value = data.providerMessage || 'Email digest processed.';
    await props.onRecordEmailDispatch(
      data.status,
      data.providerMessage || 'Email digest processed.'
    );
  } catch (err) {
    dispatchError.value = err instanceof Error ? err.message : 'Unable to send email digest.';
  } finally {
    sendingEmail.value = false;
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
          Track new opportunity matches, approaching deadlines, and multi-channel delivery across In-App, Browser/Phone, and Email.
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
          @click="handleSendEmailDigest"
        >
          <Loader2 v-if="sendingEmail" class="w-3.5 h-3.5 animate-spin" />
          <Send v-else class="w-3.5 h-3.5" />
          Dispatch Email Digest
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
          {{ unreadCount }} unread alert{{ unreadCount === 1 ? '' : 's' }} in feed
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

      <div class="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
        <div class="flex items-center justify-between">
          <span class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
            <Mail class="w-3.5 h-3.5 text-indigo-600" />
            Email Digest ({{ profile.emailDigestFrequency }})
          </span>
          <span class="text-xs font-mono text-emerald-700">
            {{ profile.notifyEmail ? 'Enabled' : 'Disabled' }}
          </span>
        </div>
        <p class="text-xs text-slate-500 truncate">{{ profile.email }}</p>
      </div>
    </div>

    <div
      v-if="dispatchBanner"
      class="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 break-words"
    >
      {{ dispatchBanner }}
    </div>
    <div
      v-if="dispatchError"
      class="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 break-words"
    >
      {{ dispatchError }}
    </div>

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
        No alerts in this view. Click Refresh / Check Now on the Radar Feed to check for newly discovered matches.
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

    <!-- Worker & Webhook Integration Reference -->
    <section class="bg-slate-100/70 border border-slate-200 rounded-xl p-4 sm:p-5 space-y-2.5 min-w-0">
      <h3 class="font-display text-sm font-semibold text-slate-900">
        Worker &amp; Webhook Integration Endpoints
      </h3>
      <p class="text-xs text-slate-600 leading-relaxed">
        Scheduled ingestion runs automatically on a server background interval without scraping on page load. Connect external schedulers or transactional email providers using environment secrets:
      </p>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono text-slate-700 pt-1">
        <div class="bg-white border border-slate-200 rounded-lg p-3 min-w-0">
          <span class="font-semibold text-slate-900 break-all sm:break-normal">POST /api/workers/scheduled-crawl</span>
          <p class="font-sans text-slate-500 mt-1">
            Cron trigger protected by <code class="font-mono">RADAR_CRON_SECRET</code> header.
          </p>
        </div>
        <div class="bg-white border border-slate-200 rounded-lg p-3 min-w-0">
          <span class="font-semibold text-slate-900 break-all sm:break-normal">POST /api/notifications/dispatch-email</span>
          <p class="font-sans text-slate-500 mt-1">
            Relays structured digests to <code class="font-mono">EMAIL_DISPATCH_WEBHOOK_URL</code>.
          </p>
        </div>
      </div>
    </section>
  </div>
</template>
