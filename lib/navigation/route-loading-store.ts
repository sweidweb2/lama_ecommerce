/**
 * Tiny store that counts mounted route loading boundaries (loading.tsx).
 *
 * With loading.tsx, Next.js commits the new URL as soon as the skeleton is
 * shown, so "URL changed" does not mean the page is ready. The top loader
 * reads this count to keep going until the real page replaces the skeleton,
 * and to start for navigations that were not link clicks (router.push).
 */
type Listener = () => void;

let pending = 0;
const listeners = new Set<Listener>();

function emit() {
  for (const listener of listeners) listener();
}

/** Mark a loading boundary as visible. Returns the matching "done" callback. */
export function beginRouteLoading(): () => void {
  pending += 1;
  emit();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    pending = Math.max(0, pending - 1);
    emit();
  };
}

export function subscribeRouteLoading(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getRouteLoadingCount(): number {
  return pending;
}
