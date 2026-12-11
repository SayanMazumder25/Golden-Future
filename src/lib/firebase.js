import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const SCOPES = ['https://www.googleapis.com/auth/gmail.send'];

const app = initializeApp(firebaseConfig);

function createFirestoreInstance() {
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  googleProvider.addScope(scope);
}
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Strict in-memory cache for Gmail OAuth access token (never written to localStorage/sessionStorage)
let cachedGmailAccessToken = null;
let cachedGmailTokenExpiresAt = 0;

onAuthStateChanged(auth, (user) => {
  if (!user) {
    cachedGmailAccessToken = null;
    cachedGmailTokenExpiresAt = 0;
  }
});

export function setGmailAccessTokenFromResult(result) {
  try {
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      cachedGmailAccessToken = credential.accessToken;
      // Google OAuth access tokens typically live 3600s; refresh slightly before expiry
      cachedGmailTokenExpiresAt = Date.now() + 50 * 60 * 1000;
      return cachedGmailAccessToken;
    }
  } catch {
    // Ignore credential parse errors
  }
  return null;
}

export function getGmailAccessToken() {
  if (!cachedGmailAccessToken) return null;
  if (Date.now() >= cachedGmailTokenExpiresAt) {
    cachedGmailAccessToken = null;
    cachedGmailTokenExpiresAt = 0;
    return null;
  }
  return cachedGmailAccessToken;
}

export function clearGmailAccessToken() {
  cachedGmailAccessToken = null;
  cachedGmailTokenExpiresAt = 0;
}

export async function connectGmailAccess() {
  const gmailProvider = new GoogleAuthProvider();
  for (const scope of SCOPES) {
    gmailProvider.addScope(scope);
  }
  const params = { prompt: 'consent' };
  if (auth.currentUser?.email) {
    params.login_hint = auth.currentUser.email;
  }
  gmailProvider.setCustomParameters(params);

  let result;
  try {
    result = await signInWithPopup(auth, gmailProvider);
  } catch (err) {
    const code = err?.code || '';
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Your browser blocked the Google consent popup. Allow popups for this site and click "Authorize Gmail" again.'
      );
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Gmail authorization popup was closed before completing permission grant.');
    }
    throw err;
  }

  const token = setGmailAccessTokenFromResult(result);
  if (!token) {
    throw new Error('Google sign-in completed, but Gmail sending permission was not granted.');
  }
  return { user: result.user, accessToken: token };
}

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
});

export function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatReadableError(error) {
  const raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw);
    if (parsed.error) {
      return parsed.error;
    }
  } catch {
    // Non-JSON message
  }
  return raw;
}

export async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return {
        ok: false,
        error: 'Unable to reach Firebase Firestore (client is offline).',
      };
    }
    return { ok: true };
  }
}

void testConnection();
