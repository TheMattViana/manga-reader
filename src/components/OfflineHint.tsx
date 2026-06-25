import { useEffect, useState } from "react";

// Small, dismissible banner that:
//  - tells you when the app is cached and safe to use offline, and
//  - on iOS (which has no install prompt), nudges you to Add to Home Screen.
const DISMISS_KEY = "mr.hintDismissed";

function isIos(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

function isStandalone(): boolean {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    // iOS Safari exposes this non-standard flag when launched from home screen.
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function OfflineHint() {
  const [offlineReady, setOfflineReady] = useState(false);
  const [dismissed, setDismissed] = useState(
    () => localStorage.getItem(DISMISS_KEY) === "1",
  );

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let cancelled = false;
    navigator.serviceWorker.ready
      .then(() => {
        // Controlling the page means the shell is cached → offline-capable.
        if (!cancelled && navigator.serviceWorker.controller) {
          setOfflineReady(true);
        }
      })
      .catch(() => {});
    const onChange = () => setOfflineReady(true);
    navigator.serviceWorker.addEventListener("controllerchange", onChange);
    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener("controllerchange", onChange);
    };
  }, []);

  if (dismissed) return null;

  const showInstall = isIos() && !isStandalone();
  if (!offlineReady && !showInstall) return null;

  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, "1");
    setDismissed(true);
  };

  return (
    <div className="hint" role="status">
      <span className="hint__text">
        {showInstall ? (
          <>
            📲 <strong>Install for offline:</strong> tap the Share button, then{" "}
            <strong>Add to Home Screen</strong>.
            {offlineReady && " Already cached — works offline now."}
          </>
        ) : (
          <>✓ Ready to use offline. Imported manga stays on this device.</>
        )}
      </span>
      <button className="hint__close" onClick={dismiss} aria-label="Dismiss">
        ✕
      </button>
    </div>
  );
}
