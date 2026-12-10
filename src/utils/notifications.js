export function isBrowserNotificationSupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getBrowserNotificationPermission() {
  if (!isBrowserNotificationSupported()) {
    return 'unsupported';
  }
  return Notification.permission;
}

let swRegistrationPromise = null;

export async function ensureNotificationServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }

  if (!swRegistrationPromise) {
    swRegistrationPromise = (async () => {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        const readyOrTimeout = Promise.race([
          navigator.serviceWorker.ready.catch(() => reg),
          new Promise((resolve) => setTimeout(() => resolve(reg), 2000)),
        ]);
        return (await readyOrTimeout) ?? reg;
      } catch {
        return null;
      }
    })();
  }

  return swRegistrationPromise;
}

export async function sendDeviceNotification(title, options) {
  if (!isBrowserNotificationSupported() || Notification.permission !== 'granted') {
    return false;
  }

  try {
    const registration = await ensureNotificationServiceWorker();
    if (registration && typeof registration.showNotification === 'function') {
      await registration.showNotification(title, {
        icon: '/favicon.ico',
        badge: '/favicon.ico',
        ...options,
      });
      return true;
    }
  } catch {
    // Fall through on desktop environments without SW
  }

  try {
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}
