// The editor saves 800 ms after typing stops. Actions that read the student's files
// (« Vérifier ») first ask every open editor to save now.

type Flush = () => Promise<void>;
const flushers = new Set<Flush>();

export function registerFlush(fn: Flush): () => void {
  flushers.add(fn);
  return () => { flushers.delete(fn); };
}

export async function flushEditors(): Promise<void> {
  await Promise.all([...flushers].map((f) => f().catch(() => {})));
}
