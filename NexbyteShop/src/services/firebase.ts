import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';

// Configuración de Firebase para la app web de NexbyteShop
const firebaseConfig = {
  apiKey: import.meta.env.PUBLIC_FIREBASE_API_KEY,
  authDomain: 'nexbyteshop-5e1a1.firebaseapp.com',
  projectId: 'nexbyteshop-5e1a1',
  storageBucket: 'nexbyteshop-5e1a1.firebasestorage.app',
  messagingSenderId: '353057843207',
  appId: '1:353057843207:web:f1f5f3309b96cb25b922a2',
  measurementId: 'G-52SLT8C8J3'
};

export function getFirebaseApp(): FirebaseApp {
  const config = isEmulatorMode() ? { ...firebaseConfig, projectId: 'demo-nexbyteshop' } : firebaseConfig;
  return getApps().find(app => app.name === '[DEFAULT]') ?? initializeApp(config);
}

export function isEmulatorMode() {
  if (import.meta.env?.PUBLIC_CATALOG_SOURCE !== 'emulator') return false;
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === '127.0.0.1' || host === 'localhost';
}

async function loadAnalytics() {
  if (isEmulatorMode()) return null;
  const { getAnalytics, isSupported, logEvent } = await import('firebase/analytics');
  if (!await isSupported()) return null;
  return { analytics: getAnalytics(getFirebaseApp()), logEvent };
}

function initFirebase() {
  const sdk = loadAnalytics().catch(() => null);
  const analyticsReady = sdk.then(value => value?.analytics ?? null);

  function trackEvent(name: string, params: Record<string, unknown>) {
    void sdk.then(value => value?.logEvent(value.analytics, name, params));
  }

  return { analyticsReady, trackEvent };
}

declare global {
  interface Window {
    nexbyteFirebase?: ReturnType<typeof initFirebase>;
  }
}

if (typeof window !== 'undefined' && window.location.pathname === '/') {
  window.nexbyteFirebase ??= initFirebase();
}
