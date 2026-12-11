import { auth, getGmailAccessToken } from '../lib/firebase.js';

export async function apiRequest(url, options = {}) {
  const nextOptions = { ...options };
  const headers = new Headers(options.headers || {});

  if (auth.currentUser && !headers.has('Authorization')) {
    try {
      const token = await auth.currentUser.getIdToken();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    } catch {
      // Proceed without bearer header if token lookup fails
    }
  }

  const gmailToken = getGmailAccessToken();
  if (
    gmailToken &&
    !headers.has('x-gmail-access-token') &&
    String(url).startsWith('/api/notifications/')
  ) {
    headers.set('x-gmail-access-token', gmailToken);
  }
  nextOptions.headers = headers;

  let response;
  try {
    response = await fetch(url, nextOptions);
  } catch {
    throw new Error(
      'Unable to reach the server right now. Check your connection and try again.'
    );
  }

  const rawText = await response.text();
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const trimmed = rawText.trim();
  const looksLikeHtml =
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html');

  let parsed = null;
  if (!looksLikeHtml && (contentType.includes('application/json') || trimmed.startsWith('{') || trimmed.startsWith('['))) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
      const err = new Error(parsed.error);
      if (parsed.code) err.code = parsed.code;
      if (parsed.schedule) err.schedule = parsed.schedule;
      throw err;
    }
    if (response.status === 413) {
      throw new Error(
        'The uploaded file is too large for the server to accept. Please upload a smaller PDF or Word file (under 15 MB).'
      );
    }
    if (response.status === 502 || response.status === 503 || response.status === 504) {
      throw new Error(
        'The service is temporarily busy or restarting. Please wait a few seconds and try again.'
      );
    }
    throw new Error(
      `Request could not be completed (status ${response.status}). Please try again.`
    );
  }

  if (!parsed || looksLikeHtml) {
    throw new Error(
      'The server returned an unexpected page instead of data. Please refresh and try again.'
    );
  }

  return parsed;
}
