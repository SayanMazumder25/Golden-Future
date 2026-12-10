import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.js';

function sanitizeId(raw) {
  const cleaned = String(raw ?? '').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return cleaned || 'item';
}

function clampStringList(arr, maxItems, maxItemLen) {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((s) => String(s ?? '').trim().slice(0, maxItemLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

export async function getStudentProfile(uid) {
  const path = `students/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'students', uid));
    if (!snap.exists()) return null;
    return snap.data();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveStudentProfile(uid, profile, isNew) {
  const path = `students/${uid}`;
  const validTracks = (profile.targetTracks || []).filter((t) =>
    ['Internship', "Master's", 'Job'].includes(t)
  );
  const safeTracks = validTracks.length > 0 ? validTracks.slice(0, 3) : ['Internship'];

  const basePayload = {
    uid,
    name: (profile.name || 'Student').trim().slice(0, 120),
    email: (profile.email || 'student@example.edu').trim().slice(0, 200),
    degreeYear: (profile.degreeYear || '').trim().slice(0, 120),
    university: (profile.university || '').trim().slice(0, 160),
    gpa: (profile.gpa || '').trim().slice(0, 40),
    academicHighlights: clampStringList(profile.academicHighlights, 15, 220),
    domains: clampStringList(profile.domains, 15, 100),
    skills: clampStringList(profile.skills, 40, 80),
    resumeSummary: (profile.resumeSummary || '').trim().slice(0, 2000),
    resumeFileName: (profile.resumeFileName || '').trim().slice(0, 180),
    targetTracks: safeTracks,
    notifyInApp: Boolean(profile.notifyInApp),
    notifyBrowser: Boolean(profile.notifyBrowser),
    notifyEmail: Boolean(profile.notifyEmail),
    emailDigestFrequency: ['instant', 'daily', 'weekly'].includes(profile.emailDigestFrequency)
      ? profile.emailDigestFrequency
      : 'daily',
    autoFillFromResume: Boolean(profile.autoFillFromResume),
  };

  try {
    const ref = doc(db, 'students', uid);
    if (isNew) {
      await setDoc(ref, {
        ...basePayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...basePayload,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function listTrackedOpportunities(uid) {
  const path = `students/${uid}/trackedOpportunities`;
  try {
    const q = query(
      collection(db, 'students', uid, 'trackedOpportunities'),
      where('studentId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data())
      .sort((a, b) => b.matchScore - a.matchScore);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertTrackedOpportunities(uid, items) {
  const path = `students/${uid}/trackedOpportunities`;
  if (!items || items.length === 0) return;

  try {
    const existingList = await listTrackedOpportunities(uid);
    const existingMap = new Map(existingList.map((e) => [e.opportunityId, e]));

    const batch = writeBatch(db);
    for (const item of items.slice(0, 100)) {
      const safeId = sanitizeId(item.opportunityId);
      const ref = doc(db, 'students', uid, 'trackedOpportunities', safeId);
      const prev = existingMap.get(safeId);

      const payload = {
        studentId: uid,
        opportunityId: safeId,
        title: String(item.title ?? 'Opportunity').trim().slice(0, 200) || 'Opportunity',
        organization: String(item.organization ?? 'Organization').trim().slice(0, 160) || 'Organization',
        category: item.category,
        location: String(item.location ?? 'Global').slice(0, 120),
        domainTags: clampStringList(item.domainTags, 10, 80),
        requiredSkills: clampStringList(item.requiredSkills, 20, 80),
        deadlineDate: String(item.deadlineDate ?? 'Rolling').slice(0, 40),
        windowStatus: item.windowStatus,
        sourceUrl: String(item.sourceUrl ?? '').slice(0, 500),
        sourceType: item.sourceType,
        matchScore: Math.max(0, Math.min(100, Math.round(Number(item.matchScore) || 0))),
        matchExplanation: String(item.matchExplanation ?? '').slice(0, 1000),
        matchedSkills: clampStringList(item.matchedSkills, 20, 80),
        missingSkills: clampStringList(item.missingSkills, 20, 80),
        userStatus: prev ? prev.userStatus : item.userStatus,
      };

      if (prev) {
        batch.update(ref, {
          title: payload.title,
          organization: payload.organization,
          category: payload.category,
          location: payload.location,
          domainTags: payload.domainTags,
          requiredSkills: payload.requiredSkills,
          deadlineDate: payload.deadlineDate,
          windowStatus: payload.windowStatus,
          sourceUrl: payload.sourceUrl,
          sourceType: payload.sourceType,
          matchScore: payload.matchScore,
          matchExplanation: payload.matchExplanation,
          matchedSkills: payload.matchedSkills,
          missingSkills: payload.missingSkills,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(ref, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateOpportunityStatus(uid, oppId, userStatus) {
  const safeId = sanitizeId(oppId);
  const path = `students/${uid}/trackedOpportunities/${safeId}`;
  try {
    await updateDoc(doc(db, 'students', uid, 'trackedOpportunities', safeId), {
      userStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function timestampMillis(ts) {
  if (ts && typeof ts === 'object' && 'toMillis' in ts && typeof ts.toMillis === 'function') {
    return ts.toMillis();
  }
  return 0;
}

export async function listNotifications(uid) {
  const path = `students/${uid}/notifications`;
  try {
    const q = query(
      collection(db, 'students', uid, 'notifications'),
      where('studentId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...d.data(), id: d.id }))
      .sort((a, b) => timestampMillis(b.createdAt) - timestampMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createNotification(uid, notifId, data) {
  const safeId = sanitizeId(notifId);
  const path = `students/${uid}/notifications/${safeId}`;
  try {
    await setDoc(doc(db, 'students', uid, 'notifications', safeId), {
      studentId: uid,
      type: data.type,
      title: String(data.title ?? '').slice(0, 200),
      message: String(data.message ?? '').slice(0, 800),
      opportunityId: sanitizeId(data.opportunityId || 'general'),
      category: String(data.category ?? 'Golden Future').slice(0, 40),
      read: Boolean(data.read),
      channels: Array.isArray(data.channels) ? data.channels.slice(0, 5) : ['in_app'],
      emailStatus: data.emailStatus,
      browserStatus: data.browserStatus,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function markNotificationRead(uid, notifId, read) {
  const safeId = sanitizeId(notifId);
  const path = `students/${uid}/notifications/${safeId}`;
  try {
    await updateDoc(doc(db, 'students', uid, 'notifications', safeId), {
      read,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeNotification(uid, notifId) {
  const safeId = sanitizeId(notifId);
  const path = `students/${uid}/notifications/${safeId}`;
  try {
    await deleteDoc(doc(db, 'students', uid, 'notifications', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listFitChecks(uid) {
  const path = `students/${uid}/fitChecks`;
  try {
    const q = query(
      collection(db, 'students', uid, 'fitChecks'),
      where('studentId', '==', uid),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...d.data(), id: d.id }))
      .sort((a, b) => timestampMillis(b.createdAt) - timestampMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveFitCheckReport(uid, checkId, report) {
  const safeId = sanitizeId(checkId);
  const path = `students/${uid}/fitChecks/${safeId}`;
  try {
    const safeTargetName = String(report.targetName ?? '').trim().slice(0, 200) || 'Target Assessment';
    const safeTargetType =
      report.targetType === 'Internship' ||
      report.targetType === 'Job' ||
      report.targetType === "Master's"
        ? report.targetType
        : "Master's";
    const safeVerdict = String(report.verdict ?? '').trim().slice(0, 80) || 'Competitive Target';
    const safeSummary =
      String(report.summary ?? '').trim().slice(0, 1200) || 'Structured fit check completed.';

    await setDoc(doc(db, 'students', uid, 'fitChecks', safeId), {
      studentId: uid,
      targetName: safeTargetName,
      targetType: safeTargetType,
      fitScore: Math.max(0, Math.min(100, Math.round(Number(report.fitScore) || 0))),
      verdict: safeVerdict,
      summary: safeSummary,
      strengths: clampStringList(report.strengths, 10, 300),
      gaps: clampStringList(report.gaps, 10, 300),
      actionPlan: clampStringList(report.actionPlan, 10, 300),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
