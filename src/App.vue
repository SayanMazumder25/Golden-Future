<script setup>
import { computed, onErrorCaptured, onMounted, onUnmounted, ref, watch } from 'vue';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  AlertTriangle,
  Bell,
  Compass,
  FileUser,
  Globe2,
  LogIn,
  LogOut,
  Menu,
  Radar,
  RotateCcw,
  X,
} from 'lucide-vue-next';
import AlertCenterView from './components/AlertCenterView.vue';
import AuthModal from './components/AuthModal.vue';
import FitCheckView from './components/FitCheckView.vue';
import OnboardingProfileView from './components/OnboardingProfileView.vue';
import OverviewLandscapeView from './components/OverviewLandscapeView.vue';
import RadarFeedView from './components/RadarFeedView.vue';
import {
  auth,
  clearGmailAccessToken,
  connectGmailAccess,
  formatReadableError,
  getGmailAccessToken,
  googleProvider,
  setGmailAccessTokenFromResult,
  testConnection,
} from './lib/firebase.js';
import {
  clearStudentResumeAndData,
  createNotification,
  getStudentProfile,
  listFitChecks,
  listNotifications,
  listTrackedOpportunities,
  markNotificationRead,
  removeNotification,
  saveFitCheckReport,
  saveStudentProfile,
  updateOpportunityStatus,
  upsertTrackedOpportunities,
} from './services/firestoreService.js';
import { apiRequest } from './utils/apiClient.js';
import {
  catalogItemToUnscoredOpportunity,
  computeBaselineMatch,
  EMPTY_STUDENT_PROFILE,
  enrichOpportunityViewModel,
  hasStudentProfileData,
} from './utils/matching.js';
import {
  ensureNotificationServiceWorker,
  getBrowserNotificationPermission,
  sendDeviceNotification,
} from './utils/notifications.js';

const activeTab = ref('radar');
const mobileMenuOpen = ref(false);
const authModalOpen = ref(false);

const authReady = ref(false);
const firebaseUser = ref(null);
const gmailConnected = ref(false);
const isRegistrationFlow = ref(false);

const profile = ref({ ...EMPTY_STUDENT_PROFILE });
const opportunities = ref([]);
const catalogMetaById = ref(new Map());
const notifications = ref([]);
const fitHistory = ref([]);
const overview = ref(null);
const schedule = ref(null);
const digestSchedule = ref(null);
let initialHydrationDone = false;
let lastCrawlPollAt = 0;

const enrichedOpportunities = computed(() =>
  opportunities.value.map((opp) =>
    enrichOpportunityViewModel(opp, profile.value, catalogMetaById.value.get(opp.opportunityId))
  )
);

const savingProfile = ref(false);
const checkingNow = ref(false);
const checkError = ref(null);
const statusBanner = ref(null);
const fatalError = ref(null);
const prefillFitTarget = ref(null);

const clientTimeZone =
  typeof Intl !== 'undefined'
    ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata'
    : 'Asia/Kolkata';

async function syncDigestScheduleWithBackend(targetProfile, scoredList = opportunities.value, overrides = {}) {
  if (!firebaseUser.value) return null;
  const email = String(firebaseUser.value.email || targetProfile?.email || '').trim().toLowerCase();
  if (!email || !email.includes('@')) return null;

  try {
    const data = await apiRequest('/api/notifications/digest-schedule', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipientEmail: email,
        enabled:
          overrides.enabled !== undefined
            ? Boolean(overrides.enabled)
            : Boolean(targetProfile.notifyEmail),
        hour: overrides.hour ?? digestSchedule.value?.hour ?? 6,
        minute: overrides.minute ?? digestSchedule.value?.minute ?? 0,
        timezone: overrides.timezone || digestSchedule.value?.timezone || clientTimeZone,
        minFitScore: overrides.minFitScore ?? digestSchedule.value?.minFitScore ?? 70,
        openOnly:
          overrides.openOnly !== undefined
            ? Boolean(overrides.openOnly)
            : digestSchedule.value?.openOnly ?? true,
        profile: {
          degreeYear: targetProfile.degreeYear || '',
          university: targetProfile.university || '',
          gpa: targetProfile.gpa || '',
          academicHighlights: targetProfile.academicHighlights || [],
          domains: targetProfile.domains || [],
          skills: targetProfile.skills || [],
          resumeSummary: targetProfile.resumeSummary || '',
          targetTracks: targetProfile.targetTracks || [],
        },
        scoredOpportunities: Array.isArray(scoredList)
          ? scoredList
              .filter((o) => Number(o.matchScore) > 0)
              .map((o) => ({
                opportunityId: o.opportunityId,
                matchScore: o.matchScore,
                matchExplanation: o.matchExplanation,
              }))
          : [],
      }),
    });
    if (data?.schedule) {
      digestSchedule.value = data.schedule;
    }
    return data?.schedule ?? null;
  } catch (err) {
    console.error('Digest schedule sync note:', err);
    return null;
  }
}

async function fetchDigestScheduleStatus() {
  if (!firebaseUser.value) return;
  try {
    const data = await apiRequest('/api/notifications/digest-schedule');
    if (data?.schedule) {
      digestSchedule.value = data.schedule;
    }
  } catch {
    // Non-fatal
  }
}

onErrorCaptured((err) => {
  fatalError.value = formatReadableError(err) || 'An unexpected error occurred.';
  return false;
});

function reloadApp() {
  if (typeof window !== 'undefined') {
    window.location.reload();
  }
}

watch(
  () => profile.value.notifyBrowser,
  (enabled) => {
    if (enabled) {
      void ensureNotificationServiceWorker();
    }
  },
  { immediate: true }
);

watch(activeTab, (tab) => {
  if (tab === 'alerts') {
    void fetchDigestScheduleStatus();
  }
});

async function fetchCatalogSnapshot() {
  const data = await apiRequest('/api/radar/catalog');
  if (Array.isArray(data?.opportunities)) {
    const nextMap = new Map(catalogMetaById.value);
    for (const item of data.opportunities) {
      nextMap.set(item.opportunityId, item);
    }
    catalogMetaById.value = nextMap;
  }
  return data;
}

let cancelledMount = false;
let unsubscribeAuth = null;
let crawlPollTimer = null;
let digestBeatTimer = null;
let checkingAutomaticDigest = false;

function getTodayKeyInZone(timeZone) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || clientTimeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const map = {};
    for (const p of parts) map[p.type] = p.value;
    const hour = Number(map.hour === '24' ? '0' : map.hour) || 0;
    const minute = Number(map.minute) || 0;
    return {
      dateKey: `${map.year}-${map.month}-${map.day}`,
      totalMinutes: hour * 60 + minute,
    };
  } catch {
    return { dateKey: new Date().toISOString().slice(0, 10), totalMinutes: 0 };
  }
}

async function flushPendingDigestIfReady() {
  if (!firebaseUser.value || !getGmailAccessToken()) return false;
  if (!digestSchedule.value?.enabled || !digestSchedule.value?.pendingAutoEmail) return false;
  try {
    const res = await apiRequest('/api/notifications/flush-pending-digest', {
      method: 'POST',
    });
    if (res?.schedule) {
      digestSchedule.value = res.schedule;
    }
    if (res?.flushed) {
      await handleRecordEmailDispatch(
        'sent',
        res.summary || res.dispatchResult?.providerMessage || 'Delivered pending scheduled digest via Gmail.'
      );
      statusBanner.value = `Delivered scheduled digest email to ${firebaseUser.value.email} via Gmail.`;
      return true;
    }
  } catch (err) {
    if (err?.code === 'auth_required') {
      clearGmailAccessToken();
      gmailConnected.value = false;
    }
  }
  return false;
}

async function checkAutomaticDigestBeat() {
  gmailConnected.value = Boolean(getGmailAccessToken());
  if (!firebaseUser.value || checkingAutomaticDigest || isRegistrationFlow.value) return;
  checkingAutomaticDigest = true;
  try {
    if (!digestSchedule.value) {
      await fetchDigestScheduleStatus();
    }
    const sub = digestSchedule.value;
    if (!sub || !sub.enabled) return;

    if (sub.pendingAutoEmail && getGmailAccessToken()) {
      await flushPendingDigestIfReady();
      return;
    }

    const nowClock = getTodayKeyInZone(sub.timezone);
    const targetMinutes = (Number(sub.hour) || 6) * 60 + (Number(sub.minute) || 0);
    const dueToday =
      sub.lastRunDate !== nowClock.dateKey && nowClock.totalMinutes >= targetMinutes;

    if (dueToday && (getGmailAccessToken() || sub.emailRelayConfigured)) {
      await handleRunDigestNow({
        enabled: sub.enabled,
        hour: sub.hour,
        minute: sub.minute,
        timezone: sub.timezone,
        minFitScore: sub.minFitScore,
        openOnly: sub.openOnly,
      });
    }
  } catch (err) {
    if (err?.code === 'auth_required') {
      clearGmailAccessToken();
      gmailConnected.value = false;
    }
  } finally {
    checkingAutomaticDigest = false;
  }
}

async function pollForSixHourDiscoveries(force = false) {
  if (!force && Date.now() - lastCrawlPollAt < 60 * 1000) return;
  lastCrawlPollAt = Date.now();
  try {
    const data = await fetchCatalogSnapshot();
    if (cancelledMount) return;
    if (data?.schedule) {
      schedule.value = data.schedule;
    }

    if (!firebaseUser.value || isRegistrationFlow.value || !initialHydrationDone) {
      return;
    }

    const existingIds = new Set(opportunities.value.map((o) => o.opportunityId));
    const tracks = profile.value.targetTracks || ['Internship', "Master's", 'Job'];
    const newlySurfacedRaw = (data?.opportunities || []).filter(
      (opp) => tracks.includes(opp.category) && !existingIds.has(opp.opportunityId)
    );

    if (newlySurfacedRaw.length === 0) return;

    let newlyTracked = newlySurfacedRaw.map((o) =>
      computeBaselineMatch(profile.value, o, firebaseUser.value.uid)
    );

    if (hasStudentProfileData(profile.value)) {
      try {
        const scoredRes = await apiRequest('/api/radar/check-now', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            runCrawl: false,
            profile: profile.value,
          }),
        });
        const scoreMap = new Map(
          (scoredRes?.matchedOpportunities || []).map((m) => [m.opportunityId, m])
        );
        newlyTracked = newlySurfacedRaw.map((raw) => {
          const hit = scoreMap.get(raw.opportunityId);
          if (!hit) return computeBaselineMatch(profile.value, raw, firebaseUser.value.uid);
          return {
            ...hit,
            studentId: firebaseUser.value.uid,
            userStatus: 'new',
          };
        });
      } catch {
        // Keep baseline scores so 6h alerts still deliver reliably
      }
    }

    opportunities.value = [...newlyTracked, ...opportunities.value];
    await upsertTrackedOpportunities(firebaseUser.value.uid, newlyTracked);

    const top = [...newlyTracked].sort((a, b) => b.matchScore - a.matchScore)[0];
    const notifId = `crawl6h-${Date.now()}`;
    const title = `${newlyTracked.length} new 6-hour crawl opportunit${newlyTracked.length === 1 ? 'y' : 'ies'} discovered`;
    const message = top
      ? `New match: ${top.organization} — ${top.title} (${top.matchScore}% fit, Due ${top.deadlineDate}).`
      : 'New opportunities matching your tracks are now live in your feed.';

    let browserStatus = getBrowserStatus(profile.value.notifyBrowser);
    if (profile.value.notifyBrowser && browserStatus === 'delivered') {
      const pushed = await sendDeviceNotification(title, { body: message });
      if (!pushed) browserStatus = 'unsupported';
    }

    const newNotif = {
      id: notifId,
      studentId: firebaseUser.value.uid,
      type: 'new_match',
      title,
      message,
      opportunityId: top?.opportunityId ?? 'general',
      category: top?.category ?? 'Golden Future',
      read: false,
      channels: [
        ...(profile.value.notifyInApp ? ['in_app'] : ['in_app']),
        ...(profile.value.notifyBrowser ? ['browser'] : []),
        ...(profile.value.notifyEmail ? ['email'] : []),
      ],
      emailStatus:
        profile.value.notifyEmail && getGmailAccessToken() ? 'queued' : 'not_requested',
      browserStatus,
    };

    notifications.value = [newNotif, ...notifications.value];
    const { id: _i, studentId: _s, ...notifPayload } = newNotif;
    await createNotification(firebaseUser.value.uid, notifId, notifPayload);
    statusBanner.value = `${title}: ${top ? `${top.organization} (${top.matchScore}% fit)` : 'Check your Opportunity Feed.'}`;

    if (
      profile.value.notifyEmail &&
      profile.value.emailDigestFrequency === 'instant' &&
      getGmailAccessToken() &&
      firebaseUser.value.email
    ) {
      try {
        const highlights = newlyTracked.slice(0, 6).map((o) => ({
          title: o.title,
          organization: o.organization,
          deadlineDate: o.deadlineDate,
          sourceUrl: o.sourceUrl,
          matchScore: o.matchScore,
        }));
        const mailRes = await apiRequest('/api/notifications/dispatch-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            recipientEmail: firebaseUser.value.email,
            digestFrequency: 'instant',
            subject: `Golden Future — ${title}`,
            summary: message,
            highlights,
          }),
        });
        await handleRecordEmailDispatch(
          mailRes.status || 'sent',
          mailRes.providerMessage || message
        );
      } catch {
        // Pending email remains accessible in Alert Center
      }
    }
  } catch {
    // Non-fatal background poll
  }
}

function handleVisibilityPoll() {
  if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
    void pollForSixHourDiscoveries(false);
    void checkAutomaticDigestBeat();
  }
}

onMounted(() => {
  void testConnection().then((conn) => {
    if (!cancelledMount && !conn.ok && conn.error) {
      checkError.value = conn.error;
    }
  });

  fetchCatalogSnapshot()
    .then((data) => {
      if (cancelledMount) return;
      schedule.value = data.schedule;
      if (!auth.currentUser) {
        opportunities.value = data.opportunities.map((opp) =>
          catalogItemToUnscoredOpportunity(opp, EMPTY_STUDENT_PROFILE.uid)
        );
        notifications.value = [];
      }
    })
    .catch((err) => {
      console.error(err);
    });

  crawlPollTimer = setInterval(() => {
    void pollForSixHourDiscoveries(true);
  }, 4 * 60 * 1000);

  digestBeatTimer = setInterval(() => {
    void checkAutomaticDigestBeat();
  }, 60 * 1000);

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityPoll);
  }

  unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
    firebaseUser.value = user;
    gmailConnected.value = Boolean(getGmailAccessToken());
    if (!user) {
      initialHydrationDone = false;
      authReady.value = true;
      isRegistrationFlow.value = false;
      profile.value = { ...EMPTY_STUDENT_PROFILE };
      return;
    }

    try {
      const [savedProfile, catalogData] = await Promise.all([
        getStudentProfile(user.uid),
        fetchCatalogSnapshot(),
      ]);
      schedule.value = catalogData.schedule;

      if (!savedProfile) {
        isRegistrationFlow.value = true;
        profile.value = {
          ...EMPTY_STUDENT_PROFILE,
          uid: user.uid,
          name: user.displayName || '',
          email: user.email || '',
        };
        activeTab.value = 'profile';
        opportunities.value = catalogData.opportunities.map((o) =>
          catalogItemToUnscoredOpportunity(o, user.uid)
        );
        notifications.value = [];
        fitHistory.value = [];
      } else {
        isRegistrationFlow.value = false;
        profile.value = savedProfile;

        const [savedOpps, savedNotifs, savedFits] = await Promise.all([
          listTrackedOpportunities(user.uid),
          listNotifications(user.uid),
          listFitChecks(user.uid),
        ]);

        const catalogById = new Map(
          catalogData.opportunities.map((c) => [c.opportunityId, c])
        );

        if (savedOpps.length === 0) {
          const seeded = catalogData.opportunities
            .filter((o) => (savedProfile.targetTracks || []).includes(o.category))
            .map((o) => computeBaselineMatch(savedProfile, o, user.uid));
          await upsertTrackedOpportunities(user.uid, seeded);
          opportunities.value = seeded;
        } else {
          let hasLinkOrWindowUpdates = false;
          const refreshedSaved = savedOpps
            .filter(
              (o) =>
                String(o.opportunityId).startsWith('custom-') ||
                o.userStatus === 'saved' ||
                o.userStatus === 'applied' ||
                catalogById.has(o.opportunityId)
            )
            .map((o) => {
              const live = catalogById.get(o.opportunityId);
              if (!live) return o;
              if (
                o.sourceUrl !== live.sourceUrl ||
                o.windowStatus !== live.windowStatus ||
                o.deadlineDate !== live.deadlineDate ||
                o.sourceType !== live.sourceType
              ) {
                hasLinkOrWindowUpdates = true;
                return {
                  ...o,
                  sourceUrl: live.sourceUrl,
                  windowStatus: live.windowStatus,
                  deadlineDate: live.deadlineDate,
                  sourceType: live.sourceType,
                };
              }
              return o;
            });

          const existingIds = new Set(refreshedSaved.map((o) => o.opportunityId));
          const newCatalogItems = catalogData.opportunities
            .filter(
              (o) =>
                (savedProfile.targetTracks || []).includes(o.category) &&
                !existingIds.has(o.opportunityId)
            )
            .map((o) => computeBaselineMatch(savedProfile, o, user.uid));

          if (hasLinkOrWindowUpdates || newCatalogItems.length > 0) {
            await upsertTrackedOpportunities(user.uid, [
              ...(hasLinkOrWindowUpdates ? refreshedSaved : []),
              ...newCatalogItems,
            ]);
          }
          opportunities.value = [...refreshedSaved, ...newCatalogItems];
        }

        notifications.value = savedNotifs;
        fitHistory.value = savedFits;
        initialHydrationDone = true;

        if (savedProfile.email) {
          await syncDigestScheduleWithBackend(savedProfile, opportunities.value);
          await checkAutomaticDigestBeat();
        }
      }
    } catch (err) {
      checkError.value = formatReadableError(err);
    } finally {
      authReady.value = true;
    }
  });
});

onUnmounted(() => {
  cancelledMount = true;
  if (unsubscribeAuth) unsubscribeAuth();
  if (crawlPollTimer) clearInterval(crawlPollTimer);
  if (digestBeatTimer) clearInterval(digestBeatTimer);
  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', handleVisibilityPoll);
  }
});

async function handleGoogleSignIn() {
  const result = await signInWithPopup(auth, googleProvider);
  setGmailAccessTokenFromResult(result);
  gmailConnected.value = Boolean(getGmailAccessToken());
  void flushPendingDigestIfReady();
}

async function handleConnectGmail() {
  await connectGmailAccess();
  gmailConnected.value = Boolean(getGmailAccessToken());
  await flushPendingDigestIfReady();
  return gmailConnected.value;
}

function handleGmailDisconnected() {
  clearGmailAccessToken();
  gmailConnected.value = false;
}

async function handleSignOut() {
  clearGmailAccessToken();
  gmailConnected.value = false;
  initialHydrationDone = false;
  await signOut(auth);
  overview.value = null;
  digestSchedule.value = null;
  activeTab.value = 'radar';
  statusBanner.value = 'Signed out. Viewing interactive preview mode.';
}

function getBrowserStatus(enabled) {
  if (!enabled) return 'skipped';
  const perm = getBrowserNotificationPermission();
  if (perm === 'unsupported') return 'unsupported';
  return perm === 'granted' ? 'delivered' : 'permission_needed';
}

async function runOnDemandCheckAndScore(targetProfile, runCrawl) {
  checkingNow.value = true;
  checkError.value = null;
  try {
    const data = await apiRequest('/api/radar/check-now', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        runCrawl,
        profile: targetProfile,
      }),
    });

    if (data.schedule) {
      schedule.value = data.schedule;
    }

    const nextMetaMap = new Map(catalogMetaById.value);
    for (const item of data.matchedOpportunities) {
      nextMetaMap.set(item.opportunityId, item);
    }
    catalogMetaById.value = nextMetaMap;

    const existingStatusMap = new Map(
      opportunities.value.map((o) => [o.opportunityId, o.userStatus])
    );

    const nextTracked = data.matchedOpportunities.map((item) => ({
      studentId: targetProfile.uid,
      opportunityId: item.opportunityId,
      title: item.title,
      organization: item.organization,
      category: item.category,
      location: item.location,
      domainTags: item.domainTags,
      requiredSkills: item.requiredSkills,
      deadlineDate: item.deadlineDate,
      windowStatus: item.windowStatus,
      deadlineConfidence: item.deadlineConfidence,
      lastVerifiedAt: item.lastVerifiedAt,
      trackRubricLabel: item.trackRubricLabel,
      eligibilityRequirements: item.eligibilityRequirements,
      estimatedSalary: item.estimatedSalary || '',
      hardEligibilityScore: item.hardEligibilityScore,
      softAlignmentScore: item.softAlignmentScore,
      eligibilityStatus: item.eligibilityStatus,
      eligibilityNotes: item.eligibilityNotes,
      recommendationBand: item.recommendationBand,
      sourceUrl: item.sourceUrl,
      sourceType: item.sourceType,
      matchScore: item.matchScore,
      matchExplanation: item.matchExplanation,
      matchedSkills: item.matchedSkills,
      missingSkills: item.missingSkills,
      userStatus: existingStatusMap.get(item.opportunityId) ?? 'new',
    }));

    const preservedCustom = opportunities.value.filter(
      (o) =>
        String(o.opportunityId).startsWith('custom-') &&
        !nextTracked.some((n) => n.opportunityId === o.opportunityId)
    );
    const mergedTracked = [...preservedCustom, ...nextTracked];

    opportunities.value = mergedTracked;

    if (firebaseUser.value) {
      await upsertTrackedOpportunities(firebaseUser.value.uid, mergedTracked);
    }
    if (targetProfile.email) {
      void syncDigestScheduleWithBackend(targetProfile, mergedTracked);
    }

    const discoveredCount = data.newlyDiscoveredIds?.length ?? 0;
    const topMatch = [...nextTracked].sort((a, b) => b.matchScore - a.matchScore)[0];

    if (targetProfile.notifyInApp || targetProfile.notifyBrowser || targetProfile.notifyEmail) {
      const channels = [];
      if (targetProfile.notifyInApp) channels.push('in_app');
      if (targetProfile.notifyBrowser) channels.push('browser');
      if (targetProfile.notifyEmail) channels.push('email');

      let browserStatus = getBrowserStatus(targetProfile.notifyBrowser);
      const notifId = `crawl-${Date.now()}`;
      const notifTitle =
        discoveredCount > 0
          ? `${discoveredCount} new opportunities discovered & scored`
          : `Opportunity check completed across ${nextTracked.length} opportunities`;
      const notifMessage = topMatch
        ? `Top match: ${topMatch.organization} — ${topMatch.title} (${topMatch.matchScore}% fit, Due ${topMatch.deadlineDate}).`
        : 'All active track opportunities have been re-scored against your resume.';

      if (targetProfile.notifyBrowser && browserStatus === 'delivered') {
        const pushed = await sendDeviceNotification(notifTitle, {
          body: notifMessage,
        });
        if (!pushed) {
          browserStatus = 'unsupported';
        }
      }

      const newNotif = {
        id: notifId,
        studentId: targetProfile.uid,
        type: discoveredCount > 0 ? 'new_match' : 'crawl_summary',
        title: notifTitle,
        message: notifMessage,
        opportunityId: topMatch?.opportunityId ?? 'general',
        category: topMatch?.category ?? 'Golden Future',
        read: false,
        channels,
        emailStatus: targetProfile.notifyEmail ? 'queued' : 'not_requested',
        browserStatus,
      };

      notifications.value = [newNotif, ...notifications.value];

      if (firebaseUser.value) {
        const { id: _ignore, studentId: _sid, ...payload } = newNotif;
        await createNotification(firebaseUser.value.uid, notifId, payload);
      }
    }

    statusBanner.value =
      discoveredCount > 0
        ? `Found ${discoveredCount} new opportunity items and updated ${nextTracked.length} match scores.`
        : `Updated personalized match scores for ${nextTracked.length} opportunities.`;
    return nextTracked;
  } catch (err) {
    checkError.value = formatReadableError(err);
    return opportunities.value;
  } finally {
    checkingNow.value = false;
  }
}

async function handleRefreshCheckNow() {
  if (!hasStudentProfileData(profile.value)) {
    activeTab.value = 'profile';
    statusBanner.value = 'Upload a resume or add your skills first to score opportunities.';
    return;
  }
  await runOnDemandCheckAndScore(profile.value, true);
}

async function handleSaveProfile(updated, triggerRescore) {
  savingProfile.value = true;
  checkError.value = null;
  try {
    const nextProfile = {
      ...updated,
      uid: firebaseUser.value ? firebaseUser.value.uid : EMPTY_STUDENT_PROFILE.uid,
    };

    if (firebaseUser.value) {
      await saveStudentProfile(firebaseUser.value.uid, updated, isRegistrationFlow.value);
      isRegistrationFlow.value = false;
    }

    profile.value = nextProfile;

    if (triggerRescore && hasStudentProfileData(nextProfile)) {
      await runOnDemandCheckAndScore(nextProfile, false);
    } else {
      await syncDigestScheduleWithBackend(nextProfile, opportunities.value);
      statusBanner.value = 'Student profile saved.';
    }

    activeTab.value = 'radar';
  } catch (err) {
    checkError.value = formatReadableError(err);
  } finally {
    savingProfile.value = false;
  }
}

async function handleUpdateOppStatus(oppId, userStatus) {
  const targetOpp = opportunities.value.find((o) => o.opportunityId === oppId);
  opportunities.value = opportunities.value.map((opp) =>
    opp.opportunityId === oppId ? { ...opp, userStatus } : opp
  );
  if (firebaseUser.value) {
    await updateOpportunityStatus(firebaseUser.value.uid, oppId, userStatus, targetOpp);
  }
}

async function handleMarkNotifRead(notifId, read) {
  notifications.value = notifications.value.map((n) =>
    n.id === notifId ? { ...n, read } : n
  );
  if (firebaseUser.value) {
    await markNotificationRead(firebaseUser.value.uid, notifId, read);
  }
}

async function handleDeleteNotif(notifId) {
  notifications.value = notifications.value.filter((n) => n.id !== notifId);
  if (firebaseUser.value) {
    await removeNotification(firebaseUser.value.uid, notifId);
  }
}

async function handleRecordEmailDispatch(status, message) {
  const notifId = `email-${Date.now()}`;
  const notif = {
    id: notifId,
    studentId: profile.value.uid,
    type: 'email_dispatch',
    title: `Email digest ${status} to ${profile.value.email}`,
    message,
    opportunityId: 'general',
    category: 'Email Digest',
    read: false,
    channels: ['in_app', 'email'],
    emailStatus: status,
    browserStatus: 'skipped',
  };
  notifications.value = [notif, ...notifications.value];
  if (firebaseUser.value) {
    const { id: _id, studentId: _sid, ...payload } = notif;
    await createNotification(firebaseUser.value.uid, notifId, payload);
  }
}

async function handleSaveDigestSchedule(overrides) {
  if (!firebaseUser.value) {
    throw new Error('Sign in with your Google account to save automated morning digest schedules.');
  }
  const saved = await syncDigestScheduleWithBackend(profile.value, opportunities.value, overrides);
  if (!saved) {
    throw new Error('Add a valid student email on your Profile page first.');
  }
  return saved;
}

async function handleRunDigestNow(overrides) {
  if (!firebaseUser.value) {
    throw new Error('Sign in with your Google account to run or dispatch personal email digests.');
  }
  const email = String(firebaseUser.value.email || profile.value.email || '').trim().toLowerCase();
  try {
    const data = await apiRequest('/api/notifications/run-digest-now', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipientEmail: email,
        enabled: overrides?.enabled ?? true,
        hour: overrides?.hour ?? 6,
        minute: overrides?.minute ?? 0,
        timezone: overrides?.timezone || clientTimeZone,
        minFitScore: overrides?.minFitScore ?? 70,
        openOnly: overrides?.openOnly ?? true,
        profile: {
          degreeYear: profile.value.degreeYear || '',
          university: profile.value.university || '',
          gpa: profile.value.gpa || '',
          academicHighlights: profile.value.academicHighlights || [],
          domains: profile.value.domains || [],
          skills: profile.value.skills || [],
          resumeSummary: profile.value.resumeSummary || '',
          targetTracks: profile.value.targetTracks || [],
        },
        scoredOpportunities: opportunities.value
          .filter((o) => Number(o.matchScore) > 0)
          .map((o) => ({
            opportunityId: o.opportunityId,
            matchScore: o.matchScore,
            matchExplanation: o.matchExplanation,
          })),
      }),
    });
    if (data?.schedule) {
      digestSchedule.value = data.schedule;
    }
    await handleRecordEmailDispatch(
      data.status || 'sent',
      data.providerMessage || data.summary || 'Morning digest email delivered.'
    );
    return data;
  } catch (err) {
    if (err?.schedule) {
      digestSchedule.value = err.schedule;
    }
    throw err;
  }
}

async function handleSaveFitCheck(firestoreSafeReport, fullReport) {
  const checkId = `fit-${Date.now()}`;
  const displayItem = {
    id: checkId,
    studentId: profile.value.uid,
    ...(fullReport || firestoreSafeReport),
  };
  fitHistory.value = [displayItem, ...fitHistory.value];
  if (firebaseUser.value && !isRegistrationFlow.value) {
    await saveFitCheckReport(firebaseUser.value.uid, checkId, firestoreSafeReport);
  }
}

async function handleClearAllResumeAndData() {
  const fallbackName = firebaseUser.value?.displayName || profile.value.name || 'Student';
  const fallbackEmail = firebaseUser.value?.email || profile.value.email || 'student@example.edu';

  if (firebaseUser.value) {
    try {
      await apiRequest('/api/notifications/digest-schedule', {
        method: 'DELETE',
      });
    } catch {
      // Non-fatal if no schedule existed
    }
  }

  if (firebaseUser.value) {
    await clearStudentResumeAndData(firebaseUser.value.uid, fallbackName, fallbackEmail);
  }

  profile.value = {
    ...EMPTY_STUDENT_PROFILE,
    uid: firebaseUser.value ? firebaseUser.value.uid : 'guest',
    name: firebaseUser.value?.displayName || '',
    email: firebaseUser.value?.email || '',
    notifyInApp: false,
    notifyBrowser: false,
    notifyEmail: false,
  };
  notifications.value = [];
  fitHistory.value = [];
  overview.value = null;
  digestSchedule.value = null;
  prefillFitTarget.value = null;
  checkError.value = null;

  try {
    const catalogData = await fetchCatalogSnapshot();
    schedule.value = catalogData.schedule;
    opportunities.value = (catalogData.opportunities || []).map((o) =>
      catalogItemToUnscoredOpportunity(o, profile.value.uid)
    );
  } catch {
    opportunities.value = [];
  }

  statusBanner.value =
    'Deleted your resume fields, shortlist history, fit assessments, alerts, and 06:00 AM email schedule.';
}

async function handleDiscoverCustom(queryText, category, preferredLocation) {
  if (!hasStudentProfileData(profile.value)) {
    activeTab.value = 'profile';
    statusBanner.value = 'Upload a resume or add your skills first to score custom universities or roles.';
    return;
  }

  checkError.value = null;
  try {
    const data = await apiRequest('/api/radar/discover-custom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: queryText,
        preferredCategory: category,
        preferredLocation,
        profile: profile.value,
      }),
    });

    const item = data.opportunity;
    const nextMetaMap = new Map(catalogMetaById.value);
    nextMetaMap.set(item.opportunityId, item);
    catalogMetaById.value = nextMetaMap;

    const newTracked = {
      studentId: profile.value.uid,
      opportunityId: item.opportunityId,
      title: item.title,
      organization: item.organization,
      category: item.category,
      location: item.location,
      domainTags: item.domainTags,
      requiredSkills: item.requiredSkills,
      deadlineDate: item.deadlineDate,
      windowStatus: item.windowStatus,
      deadlineConfidence: item.deadlineConfidence,
      lastVerifiedAt: item.lastVerifiedAt,
      trackRubricLabel: item.trackRubricLabel,
      estimatedSalary: item.estimatedSalary || '',
      hardEligibilityScore: item.hardEligibilityScore,
      softAlignmentScore: item.softAlignmentScore,
      eligibilityStatus: item.eligibilityStatus,
      eligibilityNotes: item.eligibilityNotes,
      recommendationBand: item.recommendationBand,
      sourceUrl: item.sourceUrl,
      sourceType: item.sourceType,
      matchScore: item.matchScore,
      matchExplanation: item.matchExplanation,
      matchedSkills: item.matchedSkills,
      missingSkills: item.missingSkills,
      userStatus: 'saved',
    };

    opportunities.value = [newTracked, ...opportunities.value];
    if (firebaseUser.value) {
      await upsertTrackedOpportunities(firebaseUser.value.uid, [newTracked]);
    }
    statusBanner.value = `Added & scored ${newTracked.organization} — ${newTracked.title} (${newTracked.matchScore}% fit · ${newTracked.recommendationBand}).`;
  } catch (err) {
    checkError.value = formatReadableError(err);
  }
}

const unreadAlerts = computed(
  () => notifications.value.filter((n) => !n.read).length
);

const navItems = computed(() => [
  { id: 'radar', label: 'Opportunity Feed', shortLabel: 'Feed', icon: Radar },
  { id: 'overview', label: 'All Cases Overview', shortLabel: 'Overview', icon: Globe2 },
  { id: 'fit-check', label: 'Fit Check', shortLabel: 'Fit Check', icon: Compass },
  {
    id: 'alerts',
    label: 'Alert Center',
    shortLabel: 'Alerts',
    icon: Bell,
    badge: unreadAlerts.value > 0 ? unreadAlerts.value : undefined,
  },
  { id: 'profile', label: 'Profile & Resume', shortLabel: 'Profile', icon: FileUser },
]);

const activeBreadcrumb = computed(
  () => navItems.value.find((item) => item.id === activeTab.value)?.label ?? 'Radar Feed'
);

const trackedTitlesOrOrgs = computed(
  () =>
    new Set(
      opportunities.value.map(
        (o) => `${String(o.organization).toLowerCase()}::${String(o.title).toLowerCase()}`
      )
    )
);

function openFitCheckFor(targetName, category) {
  prefillFitTarget.value = { targetName, targetType: category };
  activeTab.value = 'fit-check';
}
</script>

<template>
  <div v-if="fatalError" class="min-h-screen bg-slate-50 flex items-center justify-center p-6">
    <div class="max-w-lg w-full bg-white border border-slate-200 rounded-xl p-6 space-y-4">
      <div class="flex items-center gap-3 text-rose-700">
        <AlertTriangle class="w-5 h-5 shrink-0" />
        <h2 class="font-display text-lg font-semibold text-slate-900">
          Something interrupted the workspace
        </h2>
      </div>
      <p class="text-sm text-slate-600 leading-relaxed break-words">
        {{ fatalError }}
      </p>
      <button
        type="button"
        class="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors"
        @click="reloadApp"
      >
        <RotateCcw class="w-4 h-4" />
        Reload Golden Future
      </button>
    </div>
  </div>

  <div v-else class="min-h-screen bg-slate-50 flex w-full max-w-full overflow-x-clip">
    <!-- Desktop Left Sidebar -->
    <aside class="hidden lg:flex w-64 shrink-0 bg-white border-r border-slate-200 flex-col justify-between">
      <div class="p-5 space-y-8">
        <div class="px-2">
          <span class="font-display text-lg font-bold tracking-tight text-slate-900">
            Golden Future
          </span>
        </div>

        <nav class="space-y-1" aria-label="Workspace navigation">
          <button
            v-for="item in navItems"
            :key="item.id"
            type="button"
            :class="[
              'w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap',
              activeTab === item.id
                ? 'bg-indigo-50 text-indigo-700'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
            ]"
            @click="activeTab = item.id"
          >
            <span class="flex items-center gap-2.5">
              <component :is="item.icon" class="w-4 h-4 shrink-0" />
              <span>{{ item.label }}</span>
            </span>
            <span
              v-if="item.badge !== undefined"
              class="font-mono tabular-nums text-xs font-semibold text-indigo-700"
            >
              {{ item.badge }}
            </span>
          </button>
        </nav>
      </div>

      <!-- Sidebar Student Summary -->
      <div class="p-5 border-t border-slate-200 space-y-3">
        <div class="space-y-0.5">
          <p class="text-sm font-semibold text-slate-900 truncate">
            {{ profile.name || 'New Student' }}
          </p>
          <p class="text-xs text-slate-500 truncate">
            {{ profile.degreeYear || 'Complete resume onboarding' }}
          </p>
        </div>
        <div class="text-xs text-slate-500">
          Tracks:
          <span class="text-slate-800 font-medium">{{ (profile.targetTracks || []).join(' · ') }}</span>
        </div>
      </div>
    </aside>

    <!-- Mobile Slide-Over Navigation -->
    <div v-if="mobileMenuOpen" class="fixed inset-0 z-40 lg:hidden flex">
      <div class="fixed inset-0 bg-slate-950/30" @click="mobileMenuOpen = false" />
      <div class="relative z-10 w-64 max-w-[85vw] bg-white border-r border-slate-200 p-5 flex flex-col justify-between overflow-y-auto">
        <div class="space-y-6">
          <div class="flex items-center justify-between">
            <span class="font-display text-base font-bold text-slate-900">
              Golden Future
            </span>
            <button
              type="button"
              aria-label="Close navigation"
              class="p-1 text-slate-500 hover:text-slate-900"
              @click="mobileMenuOpen = false"
            >
              <X class="w-5 h-5" />
            </button>
          </div>
          <nav class="space-y-1">
            <button
              v-for="item in navItems"
              :key="item.id"
              type="button"
              :class="[
                'w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg transition-colors',
                activeTab === item.id
                  ? 'bg-indigo-50 text-indigo-700'
                  : 'text-slate-600 hover:bg-slate-100',
              ]"
              @click="
                activeTab = item.id;
                mobileMenuOpen = false;
              "
            >
              <span class="flex items-center gap-2.5">
                <component :is="item.icon" class="w-4 h-4" />
                <span>{{ item.label }}</span>
              </span>
              <span
                v-if="item.badge !== undefined"
                class="font-mono tabular-nums text-xs font-semibold text-indigo-700"
              >
                {{ item.badge }}
              </span>
            </button>
          </nav>
        </div>
      </div>
    </div>

    <!-- Main Content Shell -->
    <div class="flex-1 flex flex-col min-w-0">
      <!-- Strict 3-Zone Top Bar -->
      <header class="bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-3 sm:gap-6 min-w-0">
        <div class="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <button
            type="button"
            aria-label="Open menu"
            class="lg:hidden p-2 -ml-1.5 text-slate-600 hover:text-slate-900 rounded-md touch-manipulation"
            @click="mobileMenuOpen = true"
          >
            <Menu class="w-5 h-5" />
          </button>
          <span class="lg:hidden font-display text-base font-bold text-slate-900 whitespace-nowrap shrink-0">
            Golden Future
          </span>
          <span class="hidden lg:inline text-sm text-slate-500 whitespace-nowrap shrink-0">
            Workspace <span aria-hidden="true">/</span>
            <span class="font-medium text-slate-900">{{ activeBreadcrumb }}</span>
          </span>
        </div>

        <nav class="hidden md:flex lg:hidden items-center gap-4 text-sm font-medium text-slate-600">
          <button
            v-for="item in navItems"
            :key="item.id"
            type="button"
            :class="[
              'whitespace-nowrap shrink-0 transition-colors',
              activeTab === item.id
                ? 'text-indigo-700 font-semibold'
                : 'hover:text-slate-900',
            ]"
            @click="activeTab = item.id"
          >
            {{ item.shortLabel }}
          </button>
        </nav>

        <div class="flex items-center gap-2.5 sm:gap-3 shrink-0">
          <span v-if="!authReady" class="text-xs text-slate-500 whitespace-nowrap">Loading...</span>
          <button
            v-else-if="firebaseUser"
            type="button"
            class="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            @click="handleSignOut"
          >
            <LogOut class="w-3.5 h-3.5" />
            Sign Out
          </button>
          <button
            v-else
            type="button"
            class="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            @click="authModalOpen = true"
          >
            <LogIn class="w-3.5 h-3.5" />
            Sign In / Register
          </button>
        </div>
      </header>

      <!-- Main Viewport -->
      <main class="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-5 sm:space-y-6 min-w-0">
        <div
          v-if="!firebaseUser && authReady"
          class="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0"
        >
          <p class="text-xs sm:text-sm text-slate-600 break-words min-w-0">
            Sign in with Google to save your uploaded resume, personalized match scores, fit reports, and alert preferences across sessions.
          </p>
          <button
            type="button"
            class="text-xs font-semibold text-indigo-700 hover:text-indigo-800 whitespace-nowrap shrink-0 self-start sm:self-auto"
            @click="authModalOpen = true"
          >
            Sign In / Register
          </button>
        </div>

        <div
          v-if="statusBanner"
          class="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex items-start sm:items-center justify-between gap-3 text-sm text-emerald-900 min-w-0"
        >
          <span class="break-words min-w-0">{{ statusBanner }}</span>
          <button
            type="button"
            aria-label="Dismiss notice"
            class="text-emerald-700 hover:text-emerald-900 shrink-0"
            @click="statusBanner = null"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        <RadarFeedView
          v-if="activeTab === 'radar'"
          :opportunities="enrichedOpportunities"
          :active-tracks="profile.targetTracks"
          :has-profile="hasStudentProfileData(profile)"
          :schedule="schedule"
          :checking-now="checkingNow"
          :check-error="checkError"
          :on-refresh-check-now="handleRefreshCheckNow"
          :on-discover-custom="handleDiscoverCustom"
          :on-update-status="handleUpdateOppStatus"
          @run-fit-check-for="openFitCheckFor"
          @open-overview="activeTab = 'overview'"
          @open-profile="activeTab = 'profile'"
        />

        <OverviewLandscapeView
          v-if="activeTab === 'overview'"
          :profile="profile"
          :overview="overview"
          :tracked-titles-or-orgs="trackedTitlesOrOrgs"
          :on-track-custom-target="handleDiscoverCustom"
          @overview-generated="(generated) => (overview = generated)"
          @run-fit-check-for="openFitCheckFor"
          @open-profile="activeTab = 'profile'"
        />

        <FitCheckView
          v-if="activeTab === 'fit-check'"
          :profile="profile"
          :history="fitHistory"
          :prefill-target="prefillFitTarget"
          :on-save-fit-check="handleSaveFitCheck"
          @open-profile="activeTab = 'profile'"
        />

        <AlertCenterView
          v-if="activeTab === 'alerts'"
          :profile="profile"
          :notifications="notifications"
          :opportunities="enrichedOpportunities"
          :digest-schedule="digestSchedule"
          :gmail-connected="gmailConnected"
          :is-authenticated="Boolean(firebaseUser)"
          :on-connect-gmail="handleConnectGmail"
          :on-mark-read="handleMarkNotifRead"
          :on-delete-notification="handleDeleteNotif"
          :on-record-email-dispatch="handleRecordEmailDispatch"
          :on-save-digest-schedule="handleSaveDigestSchedule"
          :on-run-digest-now="handleRunDigestNow"
          @gmail-disconnected="handleGmailDisconnected"
          @browser-permission-changed="() => (statusBanner = 'Updated browser notification permission status.')"
        />

        <OnboardingProfileView
          v-if="activeTab === 'profile'"
          :key="`${profile.uid}-${isRegistrationFlow}`"
          :profile="profile"
          :is-registration-flow="isRegistrationFlow"
          :is-authenticated="Boolean(firebaseUser)"
          :saving="savingProfile"
          :on-save-profile="handleSaveProfile"
          :on-clear-all-data="handleClearAllResumeAndData"
          @request-sign-in="authModalOpen = true"
        />
      </main>
    </div>

    <AuthModal
      :open="authModalOpen"
      :on-google-sign-in="handleGoogleSignIn"
      @close="authModalOpen = false"
    />
  </div>
</template>
