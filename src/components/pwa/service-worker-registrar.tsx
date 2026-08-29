"use client";

import { useEffect, useState } from "react";

export default function ServiceWorkerRegistrar() {
  const [registrationFailed, setRegistrationFailed] = useState(false);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) {
      return;
    }

    void navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .catch(() => setRegistrationFailed(true));
  }, []);

  if (registrationFailed && process.env.NODE_ENV === "development") {
    return <p role="status">Service worker registration failed.</p>;
  }

  return null;
}
