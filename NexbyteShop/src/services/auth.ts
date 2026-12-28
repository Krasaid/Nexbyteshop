import {
  getIdTokenResult,
  onIdTokenChanged,
  signInWithEmailAndPassword,
  signOut
} from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { getDb, getFirebaseAuth } from './adminFirebase';

export interface AdminUser {
  uid: string;
  email: string;
}

export type AdminSession =
  | { status: 'loading' }
  | { status: 'unauthenticated' }
  | { status: 'unauthorized'; user: AdminUser }
  | { status: 'authenticated'; user: AdminUser };

const AUTH_ERRORS: Record<string, string> = {
  'auth/invalid-email': 'Ingresa un correo electrónico válido.',
  'auth/invalid-credential': 'Correo o contraseña incorrectos.',
  'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.',
  'auth/network-request-failed': 'Sin conexión con Firebase Auth. Revisa tu red.'
};

export function translateAuthError(error: unknown): string {
  const code = typeof error === 'object' && error && 'code' in error ? String(error.code) : '';
  if (['auth/user-not-found', 'auth/wrong-password', 'auth/user-disabled'].includes(code)) {
    return AUTH_ERRORS['auth/invalid-credential'];
  }
  return AUTH_ERRORS[code] ?? 'No se pudo iniciar sesión. Intenta nuevamente.';
}

export function subscribeAdminAuth(onChange: (session: AdminSession) => void) {
  let stopRole: (() => void) | undefined;
  const stopAuth = onIdTokenChanged(getFirebaseAuth(), user => {
    stopRole?.();
    if (!user) {
      onChange({ status: 'unauthenticated' });
      return;
    }
    const account = { uid: user.uid, email: user.email ?? '' };
    const token = getIdTokenResult(user).catch(() => null);
    let current = true;
    const deny = () => onChange({ status: 'unauthorized', user: account });
    const stop = onSnapshot(doc(getDb(), 'admins', user.uid), { includeMetadataChanges: true }, async snapshot => {
      if (snapshot.metadata.fromCache) return;
      const claims = (await token)?.claims;
      if (!current) return;
      const allowed = snapshot.exists() ? snapshot.data().active === true : claims?.admin === true;
      if (allowed) onChange({ status: 'authenticated', user: account });
      else deny();
    }, deny);
    stopRole = () => {
      current = false;
      stop();
    };
  });
  return () => {
    stopRole?.();
    stopAuth();
  };
}

export async function loginAdmin(email: string, password: string) {
  const auth = getFirebaseAuth();
  await signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function logoutAdmin() {
  const auth = getFirebaseAuth();
  await signOut(auth);
}
