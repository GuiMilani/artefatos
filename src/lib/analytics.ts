// Cookieless visit counts (GoatCounter). Page views are counted by the script
// in Base.astro; these are the few moments worth counting on top of them.
// Each event is sent at most once per page view.

declare global {
  interface Window {
    goatcounter?: { count?: (o: { path: string; title?: string; event: boolean }) => void };
  }
}

const sent = new Set<string>();

export function track(name: string) {
  if (sent.has(name)) return;
  const count = window.goatcounter?.count;
  if (!count) return; // blocked, offline, or a local build
  sent.add(name);
  count({ path: name, title: name, event: true });
}
