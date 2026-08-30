"use client";

import { useEffect, useRef, useState } from "react";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const DISMISSAL_KEY = "governor-install-banner-dismissed";

function isAppleMobileBrowser(navigator: Navigator) {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandaloneMode() {
  return (typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches) ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export default function InstallBanner() {
  const [isAppleBrowser, setIsAppleBrowser] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);
  const [closing, setClosing] = useState(false);
  const dismissalTimer = useRef<number | null>(null);

  useEffect(() => {
    if (isStandaloneMode()) {
      return;
    }

    const helpRequested = new URLSearchParams(window.location.search).has("install-help");
    const dismissed = window.localStorage.getItem(DISMISSAL_KEY) === "true";
    if (dismissed && !helpRequested) {
      return;
    }

    const displayTimer = window.setTimeout(() => {
      setIsAppleBrowser(isAppleMobileBrowser(window.navigator));
      setVisible(true);
    }, 0);

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    return () => {
      window.clearTimeout(displayTimer);
      if (dismissalTimer.current !== null) {
        window.clearTimeout(dismissalTimer.current);
      }
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    };
  }, []);

  const dismiss = () => {
    window.localStorage.setItem(DISMISSAL_KEY, "true");
    setClosing(true);
    dismissalTimer.current = window.setTimeout(() => {
      setVisible(false);
      setClosing(false);
      dismissalTimer.current = null;
    }, 320);
  };

  const install = async () => {
    if (!installPrompt) {
      return;
    }
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  if (!visible || (!isAppleBrowser && !installPrompt)) {
    return null;
  }

  return (
    <aside aria-label="Install Governor" className={`install-banner${closing ? " is-closing" : ""}`} role="status">
      <p>
        {isAppleBrowser ? (
          <>Install Governor from Safari: <strong>Share → Add to Home Screen</strong>.</>
        ) : (
          "Install Governor for a standalone app shell."
        )}
      </p>
      <div className="install-banner-actions">
        {installPrompt ? (
          <button className="install-action" onClick={install} type="button">
            Install Governor
          </button>
        ) : null}
        <button className="install-dismiss" onClick={dismiss} type="button">
          Dismiss
        </button>
      </div>
    </aside>
  );
}
