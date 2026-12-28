import { connectAuthEmulator, initializeAuth, browserSessionPersistence, type Auth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore';

import { getFirebaseApp, isEmulatorMode } from './firebase';

let dbInstance: Firestore | null = null;
let authInstance: Auth | null = null;

export function getDb(): Firestore {
  if (!dbInstance) {
    dbInstance = getFirestore(getFirebaseApp());
    if (isEmulatorMode()) {
      connectFirestoreEmulator(dbInstance, '127.0.0.1', 8080);
    }
  }
  return dbInstance;
}

export function getFirebaseAuth(): Auth {
  if (!authInstance) {
    authInstance = initializeAuth(getFirebaseApp(), { persistence: browserSessionPersistence });
    if (isEmulatorMode()) {
      connectAuthEmulator(authInstance, 'http://127.0.0.1:9099', { disableWarnings: true });
    }
  }
  return authInstance;
}
