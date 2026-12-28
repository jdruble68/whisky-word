function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function subscribeToWebPush(publicKey) {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('Web Push is not supported on this device/browser.');
  }

  const cleanKey = String(publicKey || '').trim();
  if (!cleanKey) {
    throw new Error('Push key is missing from server.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Notification permission was not granted.');
  }

  const registration = await navigator.serviceWorker.ready;
  const applicationServerKey = urlBase64ToUint8Array(cleanKey);

  // If a subscription already exists, reuse it
  const existing = await registration.pushManager.getSubscription();
  if (existing) {
    return existing.toJSON();
  }

  try {
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey
    });
    return subscription.toJSON();
  } catch (err) {
    // Retry once in case the browser had a stale service worker push registration
    try {
      const stale = await registration.pushManager.getSubscription();
      if (stale) await stale.unsubscribe();
      const retrySub = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey
      });
      return retrySub.toJSON();
    } catch (retryErr) {
      const msg = String(retryErr?.message || err?.message || '');
      if (msg.toLowerCase().includes('push service error')) {
        throw new Error(
          'Push service blocked by browser or network. Avoid Incognito, enable Google Push in Brave settings, or try Chrome/Safari on your phone (not a restricted Wi-Fi/VPN).'
        );
      }
      throw retryErr;
    }
  }
}

export async function unsubscribeFromWebPush() {
  if (!('serviceWorker' in navigator)) return;
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (subscription) {
    await subscription.unsubscribe();
  }
}
