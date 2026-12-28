import { runTransaction, type Firestore, type Transaction } from 'firebase/firestore';

// El emulador puede evaluar getAfter contra la escritura ganadora antes de
// devolver ABORTED. Una segunda lectura decide con el estado ya confirmado.
// Las mismas reglas se aplican en ambos intentos y cualquier rechazo persiste.
export async function transact<T>(db: Firestore, execute: (tx: Transaction) => Promise<T>): Promise<T> {
  try {
    return await runTransaction(db, execute);
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'permission-denied') throw error;
    return runTransaction(db, execute);
  }
}
