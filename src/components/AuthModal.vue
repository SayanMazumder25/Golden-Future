<script setup>
import { computed, ref } from 'vue';
import { ExternalLink, Loader2, LogIn, X } from 'lucide-vue-next';

const props = defineProps({
  open: {
    type: Boolean,
    required: true,
  },
  onGoogleSignIn: {
    type: Function,
    required: true,
  },
});

const emit = defineEmits(['close']);

const loading = ref(false);
const error = ref(null);
const showNewTabHint = ref(false);

const currentHref = computed(() =>
  typeof window !== 'undefined' ? window.location.href : ''
);

function getFriendlyAuthError(err) {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String(err.code ?? '')
      : '';
  const rawMessage = err instanceof Error ? err.message : String(err);

  if (code === 'auth/popup-blocked' || rawMessage.includes('popup-blocked')) {
    return {
      message:
        'Your browser blocked the Google sign-in popup inside this embedded preview. Allow popups for this site or open the app in a full browser tab.',
      showNewTabHint: true,
    };
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return {
      message: 'The Google sign-in popup was closed before finishing. Click Continue with Google to try again.',
      showNewTabHint: false,
    };
  }
  if (code === 'auth/unauthorized-domain') {
    return {
      message:
        'This domain is not yet authorized in Firebase Authentication. Open the app in its primary preview URL or add this host to Firebase Authorized Domains.',
      showNewTabHint: true,
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      message:
        'Network error reaching Google sign-in servers. Check your connection and try again.',
      showNewTabHint: false,
    };
  }
  if (code === 'auth/operation-not-allowed') {
    return {
      message:
        'Google Sign-In is not enabled for this Firebase project yet. Enable the Google provider in Firebase Console > Authentication.',
      showNewTabHint: false,
    };
  }
  return {
    message: rawMessage || 'Sign-in could not be completed. Please try again.',
    showNewTabHint: true,
  };
}

async function handleSignIn() {
  loading.value = true;
  error.value = null;
  showNewTabHint.value = false;
  try {
    await props.onGoogleSignIn();
    emit('close');
  } catch (err) {
    const friendly = getFriendlyAuthError(err);
    error.value = friendly.message;
    showNewTabHint.value = friendly.showNewTabHint;
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-xs flex items-center justify-center p-4"
  >
    <div class="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-5 shadow-lg">
      <div class="flex items-start justify-between gap-4">
        <div>
          <h2 class="font-display text-xl font-semibold text-slate-900">
            Student Sign-In &amp; Registration
          </h2>
          <p class="text-sm text-slate-600 mt-1">
            Sign in with Google to save your parsed resume, tracked deadlines, fit checks, and alert preferences across sessions.
          </p>
        </div>
        <button
          type="button"
          aria-label="Close sign-in dialog"
          class="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
          @click="emit('close')"
        >
          <X class="w-4 h-4" />
        </button>
      </div>

      <div
        v-if="error"
        class="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 space-y-2"
      >
        <p>{{ error }}</p>
        <a
          v-if="showNewTabHint && currentHref"
          :href="currentHref"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex items-center gap-1.5 font-semibold text-indigo-700 hover:text-indigo-800 underline underline-offset-2"
        >
          <span>Open App in Full Tab</span>
          <ExternalLink class="w-3 h-3" />
        </a>
      </div>

      <div class="space-y-3">
        <button
          type="button"
          :disabled="loading"
          class="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-medium text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-60 transition-colors"
          @click="handleSignIn"
        >
          <Loader2 v-if="loading" class="w-4 h-4 animate-spin" />
          <LogIn v-else class="w-4 h-4" />
          Continue with Google
        </button>

        <button
          type="button"
          class="w-full px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
          @click="emit('close')"
        >
          Continue in Preview Mode
        </button>
      </div>

      <p class="text-xs text-slate-500 leading-relaxed">
        First-time students will be guided directly into Resume-First Registration after signing in.
      </p>
    </div>
  </div>
</template>
