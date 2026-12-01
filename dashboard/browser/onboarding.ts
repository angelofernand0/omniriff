const GUIDE_SEEN = 'omniriff.quickStartSeen.v1';
let seenThisPage = false;

export function shouldShowQuickStart(): boolean {
  if (seenThisPage) return false;
  try { return localStorage.getItem(GUIDE_SEEN) !== '1'; }
  catch { return true; }
}

export function rememberQuickStart(): void {
  seenThisPage = true;
  try { localStorage.setItem(GUIDE_SEEN, '1'); }
  catch { /* The guide remains optional when private storage is unavailable. */ }
}
