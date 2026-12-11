<script setup>
import { ref } from 'vue';
import {
  Bell,
  Check,
  FileText,
  Loader2,
  Mail,
  Plus,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  X,
} from 'lucide-vue-next';
import { formatReadableError } from '../lib/firebase.js';
import { apiRequest } from '../utils/apiClient.js';
import {
  getBrowserNotificationPermission,
  isBrowserNotificationSupported,
  sendDeviceNotification,
} from '../utils/notifications.js';

const ALL_TRACKS = ['Internship', "Master's", 'Job'];
const MAX_RESUME_BYTES = 15 * 1024 * 1024;

const props = defineProps({
  profile: {
    type: Object,
    required: true,
  },
  isRegistrationFlow: {
    type: Boolean,
    required: true,
  },
  isAuthenticated: {
    type: Boolean,
    required: true,
  },
  saving: {
    type: Boolean,
    required: true,
  },
  onSaveProfile: {
    type: Function,
    required: true,
  },
  onClearAllData: {
    type: Function,
    required: true,
  },
});

const emit = defineEmits(['request-sign-in']);

const fileInputRef = ref(null);

const name = ref(props.profile.name || '');
const email = ref(props.profile.email || '');
const degreeYear = ref(props.profile.degreeYear || '');
const university = ref(props.profile.university || '');
const gpa = ref(props.profile.gpa || '');
const academicHighlightsText = ref((props.profile.academicHighlights || []).join('\n'));
const domainsText = ref((props.profile.domains || []).join(', '));
const skills = ref([...(props.profile.skills || [])]);
const skillInput = ref('');
const resumeSummary = ref(props.profile.resumeSummary || '');
const resumeFileName = ref(props.profile.resumeFileName || '');
const targetTracks = ref([...(props.profile.targetTracks || ALL_TRACKS)]);
const notifyInApp = ref(Boolean(props.profile.notifyInApp));
const notifyBrowser = ref(Boolean(props.profile.notifyBrowser));
const notifyEmail = ref(Boolean(props.profile.notifyEmail));
const emailDigestFrequency = ref(props.profile.emailDigestFrequency || 'daily');
const autoFillFromResume = ref(props.profile.autoFillFromResume !== false);

const pastedResume = ref('');
const showPasteBox = ref(false);
const selectedFile = ref(null);
const parsing = ref(false);
const parseError = ref(null);
const parseSuccess = ref(null);
const lastExtracted = ref(null);
const formError = ref(null);
const browserPerm = ref(getBrowserNotificationPermission());
const confirmClearOpen = ref(false);
const clearingData = ref(false);
const clearError = ref(null);

function applyParsedFields(extracted) {
  if (extracted.name) name.value = extracted.name;
  if (extracted.email) email.value = extracted.email;
  if (extracted.degreeYear) degreeYear.value = extracted.degreeYear;
  if (extracted.university) university.value = extracted.university;
  if (extracted.gpa) gpa.value = extracted.gpa;
  if ((extracted.academicHighlights || []).length > 0) {
    academicHighlightsText.value = extracted.academicHighlights.join('\n');
  }
  if ((extracted.domains || []).length > 0) {
    domainsText.value = extracted.domains.join(', ');
  }
  if ((extracted.skills || []).length > 0) {
    skills.value = extracted.skills;
  }
  if (extracted.resumeSummary) {
    resumeSummary.value = extracted.resumeSummary;
  }
}

async function handleExtractResume(fileOverride) {
  const fileToParse = fileOverride ?? selectedFile.value;
  if (!fileToParse && !pastedResume.value.trim()) {
    parseError.value = 'Select a PDF, Word (.docx/.doc), or TXT file, or paste your resume text first.';
    return;
  }

  if (fileToParse && fileToParse.size > MAX_RESUME_BYTES) {
    parseError.value = 'Your resume file is larger than 15 MB. Please upload a smaller PDF or Word document.';
    return;
  }

  parsing.value = true;
  parseError.value = null;
  parseSuccess.value = null;

  try {
    let data;
    if (fileToParse) {
      const formData = new FormData();
      formData.append('resumeFile', fileToParse);
      data = await apiRequest('/api/resume/parse', {
        method: 'POST',
        body: formData,
      });
    } else {
      data = await apiRequest('/api/resume/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resumeText: pastedResume.value }),
      });
    }

    if (!data.profile) {
      throw new Error('Could not extract profile fields from this resume.');
    }

    lastExtracted.value = data.profile;
    resumeFileName.value = data.fileName || fileToParse?.name || 'Pasted Resume';

    if (autoFillFromResume.value) {
      applyParsedFields(data.profile);
      parseSuccess.value = `Extracted ${data.profile.skills.length} skills and ${data.profile.academicHighlights.length} academic highlights. Review and edit any field below.`;
    } else {
      parseSuccess.value =
        'Resume parsed cleanly. Auto-fill is turned off, so your manual entries were preserved.';
    }
  } catch (err) {
    parseError.value =
      err instanceof Error
        ? err.message
        : 'Unable to parse your resume right now. Please try again or enter details manually.';
  } finally {
    parsing.value = false;
  }
}

function handleFileChange(event) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  selectedFile.value = file;
  void handleExtractResume(file);
}

function toggleTrack(track) {
  if (targetTracks.value.includes(track)) {
    if (targetTracks.value.length > 1) {
      targetTracks.value = targetTracks.value.filter((t) => t !== track);
    }
  } else {
    targetTracks.value = [...targetTracks.value, track];
  }
}

function addSkill() {
  const cleaned = skillInput.value.trim();
  if (!cleaned) return;
  if (!skills.value.some((s) => s.toLowerCase() === cleaned.toLowerCase())) {
    skills.value = [...skills.value, cleaned].slice(0, 40);
  }
  skillInput.value = '';
}

function removeSkill(target) {
  skills.value = skills.value.filter((s) => s !== target);
}

async function handleEnableBrowserAlerts() {
  if (!isBrowserNotificationSupported()) {
    browserPerm.value = 'unsupported';
    return;
  }
  try {
    const result = await Notification.requestPermission();
    browserPerm.value = result;
    if (result === 'granted') {
      notifyBrowser.value = true;
      await sendDeviceNotification('Golden Future', {
        body: 'Browser alerts are now active for new matches and closing deadlines.',
      });
    }
  } catch {
    browserPerm.value = 'unsupported';
  }
}

async function handleSubmit() {
  formError.value = null;

  if (!name.value.trim()) {
    formError.value = 'Full name is required.';
    return;
  }
  if (!email.value.trim() || !email.value.includes('@')) {
    formError.value = 'A valid student email is required.';
    return;
  }
  if (targetTracks.value.length === 0) {
    formError.value = 'Select at least one target track.';
    return;
  }

  const academicHighlights = academicHighlightsText.value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 15);

  const domains = domainsText.value
    .split(',')
    .map((d) => d.trim())
    .filter(Boolean)
    .slice(0, 15);

  await props.onSaveProfile(
    {
      name: name.value.trim(),
      email: email.value.trim(),
      degreeYear: degreeYear.value.trim(),
      university: university.value.trim(),
      gpa: gpa.value.trim(),
      academicHighlights,
      domains,
      skills: skills.value,
      resumeSummary: resumeSummary.value.trim(),
      resumeFileName: resumeFileName.value.trim() || 'Manual Profile',
      targetTracks: targetTracks.value,
      notifyInApp: notifyInApp.value,
      notifyBrowser: notifyBrowser.value,
      notifyEmail: notifyEmail.value,
      emailDigestFrequency: emailDigestFrequency.value,
      autoFillFromResume: autoFillFromResume.value,
    },
    true
  );
}

async function handleConfirmClearData() {
  clearingData.value = true;
  clearError.value = null;
  try {
    await props.onClearAllData();
    degreeYear.value = '';
    university.value = '';
    gpa.value = '';
    academicHighlightsText.value = '';
    domainsText.value = '';
    skills.value = [];
    resumeSummary.value = '';
    resumeFileName.value = '';
    pastedResume.value = '';
    selectedFile.value = null;
    lastExtracted.value = null;
    parseSuccess.value = null;
    parseError.value = null;
    notifyEmail.value = false;
    notifyBrowser.value = false;
    notifyInApp.value = false;
    confirmClearOpen.value = false;
  } catch (err) {
    clearError.value =
      formatReadableError(err) || 'Unable to clear stored data right now.';
  } finally {
    clearingData.value = false;
  }
}
</script>

<template>
  <div class="max-w-5xl mx-auto space-y-6 sm:space-y-8 min-w-0">
    <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-5 min-w-0">
      <div class="min-w-0">
        <h1 class="font-display text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
          {{
            isRegistrationFlow
              ? 'Complete Student Registration'
              : 'Student Profile & Resume Intake'
          }}
        </h1>
        <p class="text-sm text-slate-600 mt-1.5 max-w-2xl">
          Upload a resume or enter your background manually. Your parsed skills, academic highlights, and active tracks power every match score and fit check.
        </p>
      </div>
      <button
        v-if="!isAuthenticated"
        type="button"
        class="w-full sm:w-auto px-4 py-2 text-sm font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 transition-colors whitespace-nowrap shrink-0 text-center"
        @click="emit('request-sign-in')"
      >
        Sign in to persist profile
      </button>
    </div>

    <!-- Section 1: Resume Upload & Extraction -->
    <section class="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5 min-w-0">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 class="font-display text-lg font-semibold text-slate-900">
            01. Resume-First Extraction
          </h2>
          <p class="text-sm text-slate-600 mt-0.5">
            Supports PDF, Word (.docx, .doc), TXT files, or pasted resume text.
          </p>
        </div>

        <label class="inline-flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer select-none">
          <input
            v-model="autoFillFromResume"
            type="checkbox"
            class="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600"
          />
          <span>Auto-fill fields from resume</span>
        </label>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div class="lg:col-span-7 border border-dashed border-slate-300 rounded-xl p-5 bg-slate-50/70 flex flex-col justify-between gap-4">
          <div class="flex items-start gap-3">
            <div class="p-2.5 bg-white border border-slate-200 rounded-lg text-indigo-600 shrink-0">
              <Upload class="w-5 h-5" />
            </div>
            <div class="space-y-1">
              <p class="text-sm font-medium text-slate-900">
                Upload resume document (.pdf, .docx, .doc, .txt)
              </p>
              <p class="text-xs text-slate-500">
                Current source: <span class="font-mono text-slate-700">{{ resumeFileName || 'None' }}</span>
              </p>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-3">
            <input
              ref="fileInputRef"
              type="file"
              accept=".pdf,.docx,.doc,.txt,.md,.rtf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,text/plain"
              class="hidden"
              @change="handleFileChange"
            />
            <button
              type="button"
              :disabled="parsing"
              class="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-60 transition-colors whitespace-nowrap"
              @click="fileInputRef?.click()"
            >
              <template v-if="parsing">
                <Loader2 class="w-4 h-4 animate-spin" />
                Extracting Resume...
              </template>
              <template v-else>
                <FileText class="w-4 h-4" />
                Choose Resume File
              </template>
            </button>

            <button
              type="button"
              class="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap"
              @click="showPasteBox = !showPasteBox"
            >
              {{ showPasteBox ? 'Hide Paste Editor' : 'Paste Resume Text' }}
            </button>
          </div>
        </div>

        <div class="lg:col-span-5 border border-slate-200 rounded-xl p-5 bg-white flex flex-col justify-between gap-3">
          <div>
            <p class="text-sm font-semibold text-slate-900">Extraction Mode</p>
            <p class="text-xs text-slate-600 mt-1 leading-relaxed">
              {{
                autoFillFromResume
                  ? 'Extracted name, email, degree, university, GPA, academic highlights, domains, and skills automatically populate the editable form below.'
                  : 'Manual entry mode active: resume parsing will extract insights without overwriting your custom form values.'
              }}
            </p>
          </div>
          <button
            v-if="lastExtracted && !autoFillFromResume"
            type="button"
            class="self-start px-3 py-1.5 text-xs font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 transition-colors"
            @click="applyParsedFields(lastExtracted)"
          >
            Apply Last Extracted Fields
          </button>
        </div>
      </div>

      <div v-if="showPasteBox" class="space-y-3 pt-2">
        <label class="block text-sm font-medium text-slate-800">
          Paste raw resume or CV text
        </label>
        <textarea
          v-model="pastedResume"
          rows="6"
          placeholder="Paste education, coursework, research, projects, internships, and technical skills..."
          class="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
        />
        <div class="flex justify-end">
          <button
            type="button"
            :disabled="parsing || !pastedResume.trim()"
            class="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors"
            @click="handleExtractResume()"
          >
            <Loader2 v-if="parsing" class="w-4 h-4 animate-spin" />
            Extract From Pasted Text
          </button>
        </div>
      </div>

      <div
        v-if="parseError"
        class="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
      >
        {{ parseError }}
      </div>
      <div
        v-if="parseSuccess"
        class="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
      >
        {{ parseSuccess }}
      </div>
    </section>

    <!-- Section 2: Editable Student Profile Form -->
    <form class="space-y-6 min-w-0" @submit.prevent="handleSubmit">
      <section class="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-6 min-w-0">
        <div>
          <h2 class="font-display text-lg font-semibold text-slate-900">
            02. Academic &amp; Technical Profile
          </h2>
          <p class="text-sm text-slate-600 mt-0.5">
            Review extracted details or edit manually before saving.
          </p>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label class="block text-sm font-medium text-slate-800 mb-1.5">
              Full Name
            </label>
            <input
              v-model="name"
              type="text"
              required
              class="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
            />
          </div>

          <div>
            <label class="block text-sm font-medium text-slate-800 mb-1.5">
              Student Email (for alerts &amp; matching)
            </label>
            <input
              v-model="email"
              type="email"
              required
              class="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
            />
          </div>

          <div>
            <label class="block text-sm font-medium text-slate-800 mb-1.5">
              Degree &amp; Graduation Year
            </label>
            <input
              v-model="degreeYear"
              type="text"
              placeholder="e.g. B.S. Computer Science (Class of 2027)"
              class="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
            />
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div class="sm:col-span-2">
              <label class="block text-sm font-medium text-slate-800 mb-1.5">
                University / Institution
              </label>
              <input
                v-model="university"
                type="text"
                class="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>
            <div>
              <label class="block text-sm font-medium text-slate-800 mb-1.5">
                GPA / Standing
              </label>
              <input
                v-model="gpa"
                type="text"
                placeholder="3.85 / 4.0"
                class="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label class="block text-sm font-medium text-slate-800 mb-1.5">
              Academic Highlights (one per line)
            </label>
            <textarea
              v-model="academicHighlightsText"
              rows="4"
              placeholder="Research assistantships, honors, coursework, publications..."
              class="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
            />
          </div>

          <div class="space-y-4">
            <div>
              <label class="block text-sm font-medium text-slate-800 mb-1.5">
                Target Domains (comma-separated)
              </label>
              <input
                v-model="domainsText"
                type="text"
                placeholder="Machine Learning, Distributed Systems, Robotics"
                class="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>

            <div>
              <label class="block text-sm font-medium text-slate-800 mb-1.5">
                Profile Summary
              </label>
              <textarea
                v-model="resumeSummary"
                rows="2"
                class="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>
          </div>
        </div>

        <!-- Skills editor -->
        <div class="space-y-2.5 pt-2 border-t border-slate-200">
          <label class="block text-sm font-medium text-slate-800">
            Tech Stack &amp; Prerequisites ({{ skills.length }})
          </label>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="skill in skills"
              :key="skill"
              type="button"
              title="Click to remove skill"
              class="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-rose-50 hover:text-rose-700 rounded-md transition-colors"
              @click="removeSkill(skill)"
            >
              <span>{{ skill }}</span>
              <X class="w-3 h-3" />
            </button>
          </div>
          <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full max-w-md pt-1">
            <input
              v-model="skillInput"
              type="text"
              placeholder="Add skill (e.g. CUDA, Rust, Kubernetes)"
              class="flex-1 min-w-0 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
              @keydown.enter.prevent="addSkill"
            />
            <button
              type="button"
              class="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors shrink-0"
              @click="addSkill"
            >
              <Plus class="w-4 h-4" />
              Add
            </button>
          </div>
        </div>
      </section>

      <!-- Section 3: Active Tracks & Notification Channels -->
      <section class="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-6 min-w-0">
        <div>
          <h2 class="font-display text-lg font-semibold text-slate-900">
            03. Target Tracks &amp; Alert Channels
          </h2>
          <p class="text-sm text-slate-600 mt-0.5">
            Choose which opportunity tracks the radar monitors and how alerts are delivered.
          </p>
        </div>

        <div class="space-y-2.5">
          <span class="block text-sm font-medium text-slate-800">
            Active Target Tracks (select one or more)
          </span>
          <div class="flex flex-wrap gap-2.5">
            <button
              v-for="track in ALL_TRACKS"
              :key="track"
              type="button"
              :class="[
                'inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap',
                targetTracks.includes(track)
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50',
              ]"
              @click="toggleTrack(track)"
            >
              <Check v-if="targetTracks.includes(track)" class="w-4 h-4" />
              <span>{{ track }}</span>
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-200">
          <label class="flex items-start gap-3 p-4 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50 transition-colors">
            <input
              v-model="notifyInApp"
              type="checkbox"
              class="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600"
            />
            <div class="space-y-1">
              <div class="flex items-center gap-1.5 text-sm font-medium text-slate-900">
                <Bell class="w-4 h-4 text-slate-500" />
                <span>In-App Alert Center</span>
              </div>
              <p class="text-xs text-slate-500">
                Log new matches and closing deadlines in your Alert Center feed.
              </p>
            </div>
          </label>

          <div class="p-4 rounded-lg border border-slate-200 space-y-2.5">
            <label class="flex items-start gap-3 cursor-pointer">
              <input
                v-model="notifyBrowser"
                type="checkbox"
                class="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600"
              />
              <div class="space-y-1">
                <div class="flex items-center gap-1.5 text-sm font-medium text-slate-900">
                  <Smartphone class="w-4 h-4 text-slate-500" />
                  <span>Browser / Phone Push</span>
                </div>
                <p class="text-xs text-slate-500">
                  Desktop &amp; mobile browser alerts ({{ browserPerm }}).
                </p>
              </div>
            </label>
            <button
              v-if="browserPerm !== 'granted' && browserPerm !== 'unsupported'"
              type="button"
              class="text-xs font-medium text-indigo-700 hover:text-indigo-800 underline underline-offset-2"
              @click="handleEnableBrowserAlerts"
            >
              Grant browser permission
            </button>
          </div>

          <div class="p-4 rounded-lg border border-slate-200 space-y-2.5">
            <label class="flex items-start gap-3 cursor-pointer">
              <input
                v-model="notifyEmail"
                type="checkbox"
                class="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600"
              />
              <div class="space-y-1">
                <div class="flex items-center gap-1.5 text-sm font-medium text-slate-900">
                  <Mail class="w-4 h-4 text-slate-500" />
                  <span>Email Alert Digest</span>
                </div>
                <p class="text-xs text-slate-500">
                  Automated 06:00 AM daily list of open, strong-fit opportunities for your email.
                </p>
              </div>
            </label>
            <select
              v-if="notifyEmail"
              v-model="emailDigestFrequency"
              class="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-indigo-600 focus:outline-none"
            >
              <option value="daily">Daily at 06:00 AM (Automated cron beat)</option>
              <option value="instant">Instant on new high match + 06:00 AM beat</option>
              <option value="weekly">Weekly deadline summary</option>
            </select>
          </div>
        </div>
      </section>

      <div
        v-if="formError"
        class="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 break-words"
      >
        {{ formError }}
      </div>

      <div class="flex items-center justify-end gap-3">
        <button
          type="submit"
          :disabled="saving"
          class="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-60 transition-colors text-center"
        >
          <template v-if="saving">
            <Loader2 class="w-4 h-4 animate-spin" />
            Saving &amp; Scoring Opportunities...
          </template>
          <template v-else-if="isRegistrationFlow">
            Complete Registration &amp; Launch Golden Future
          </template>
          <template v-else>
            Save Profile &amp; Re-Match Opportunities
          </template>
        </button>
      </div>
    </form>

    <!-- Section 4: Resume Privacy & Data Controls -->
    <section class="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4 min-w-0">
      <div class="flex items-start gap-3">
        <div class="p-2 bg-slate-100 rounded-lg text-slate-700 shrink-0">
          <ShieldCheck class="w-5 h-5" />
        </div>
        <div class="space-y-1 min-w-0">
          <h2 class="font-display text-lg font-semibold text-slate-900">
            04. Resume Privacy &amp; Data Controls
          </h2>
          <p class="text-sm text-slate-600 leading-relaxed">
            Your resume is yours. Here is exactly what Golden Future reads, where it lives, and how you can remove it at any time.
          </p>
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-600 pt-1">
        <div class="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-1">
          <p class="font-semibold text-slate-900">Scrubbed extraction &amp; owner isolation</p>
          <p class="leading-relaxed">
            Phone numbers, street IDs, LinkedIn, and GitHub URLs are stripped out rather than stored or sent to AI scoring. Your profile lives in a private, email-verified database record that only your signed-in Google account can read or edit.
          </p>
        </div>
        <div class="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-1">
          <p class="font-semibold text-slate-900">RAM-only parsing &amp; encrypted digests</p>
          <p class="leading-relaxed">
            Uploaded PDF/Word files stay strictly in server RAM during parsing and are never saved to disk. API keys stay server-side, personal alert routes verify your session token, and scheduled digest state is AES-256-GCM encrypted at rest.
          </p>
        </div>
        <div class="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-1">
          <p class="font-semibold text-slate-900">Zero external reuse &amp; instant wipe</p>
          <p class="leading-relaxed">
            Your resume is used solely for your own opportunity matching and fit checks—never shared with third parties or searchable by other users. You can edit any field or permanently wipe all stored records below.
          </p>
        </div>
      </div>

      <div
        v-if="clearError"
        class="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 break-words"
      >
        {{ clearError }}
      </div>

      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200">
        <p class="text-xs text-slate-500">
          Need a clean slate? This removes all extracted resume data and history immediately.
        </p>

        <div v-if="!confirmClearOpen" class="shrink-0">
          <button
            type="button"
            class="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100 transition-colors whitespace-nowrap"
            @click="confirmClearOpen = true"
          >
            <Trash2 class="w-3.5 h-3.5" />
            Delete Resume &amp; Clear Stored Data
          </button>
        </div>

        <div v-else class="flex flex-wrap items-center gap-2 shrink-0">
          <span class="text-xs font-medium text-rose-800">Confirm permanent wipe?</span>
          <button
            type="button"
            :disabled="clearingData"
            class="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-rose-600 rounded-lg hover:bg-rose-700 disabled:opacity-60 transition-colors whitespace-nowrap"
            @click="handleConfirmClearData"
          >
            <Loader2 v-if="clearingData" class="w-3.5 h-3.5 animate-spin" />
            {{ clearingData ? 'Clearing...' : 'Yes, Delete Stored Data' }}
          </button>
          <button
            type="button"
            :disabled="clearingData"
            class="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            @click="confirmClearOpen = false"
          >
            Cancel
          </button>
        </div>
      </div>
    </section>
  </div>
</template>
