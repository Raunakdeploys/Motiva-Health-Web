import { firebaseConfig } from "./firebase-config.js";
function loadGisScript() {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined") {
      return resolve();
    }
    if (window.google?.accounts?.id) {
      return resolve();
    }
    const existingScript = document.getElementById("google-gsi-client");
    if (existingScript) {
      existingScript.addEventListener("load", () => resolve());
      existingScript.addEventListener("error", (e) => reject(e));
      if (window.google?.accounts?.id) {
        return resolve();
      }
      return;
    }
    const script = document.createElement("script");
    script.id = "google-gsi-client";
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = (err) => reject(new Error("Failed to load Google Identity Services SDK"));
    document.head.appendChild(script);
  });
}
function parseJwtPayload(token) {
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
    const jsonPayload = decodeURIComponent(
      atob(base64).split("").map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2)).join("")
    );
    return JSON.parse(jsonPayload);
  } catch (err) {
    console.error("Failed to parse JWT token payload:", err);
    return null;
  }
}
async function renderGoogleSignInButton(container, onSuccess, onError) {
  try {
    await loadGisScript();
    if (!window.google?.accounts?.id) {
      throw new Error("Google Identity Services SDK is not available");
    }
    const clientId = firebaseConfig.oAuthClientId;
    if (!clientId) {
      throw new Error("No oAuthClientId configured in firebase-applet-config.json");
    }
    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: (response) => {
        if (response && response.credential) {
          onSuccess(response.credential);
        } else {
          onError?.(new Error("Google did not return a valid credential"));
        }
      },
      auto_select: false,
      cancel_on_tap_outside: true
    });
    container.innerHTML = "";
    window.google.accounts.id.renderButton(container, {
      type: "standard",
      theme: "outline",
      size: "large",
      text: "signin_with",
      shape: "rectangular",
      logo_alignment: "left",
      width: Math.min(Math.max(container.clientWidth || 300, 240), 380)
    });
  } catch (err) {
    console.error("Error rendering Google Sign-In button:", err);
    onError?.(err);
  }
}
async function promptGoogleSignIn(onSuccess, onError) {
  try {
    await loadGisScript();
    if (!window.google?.accounts?.id) {
      throw new Error("Google Identity Services SDK is not available");
    }
    const clientId = firebaseConfig.oAuthClientId;
    if (!clientId) {
      throw new Error("No oAuthClientId configured in firebase-applet-config.json");
    }
    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: (response) => {
        if (response && response.credential) {
          onSuccess(response.credential);
        } else {
          onError?.(new Error("Google did not return a valid credential"));
        }
      },
      auto_select: false,
      cancel_on_tap_outside: true
    });
    window.google.accounts.id.prompt((notification) => {
      if (notification.isNotDisplayed() || notification.isSkippedMoment()) {
        onError?.(new Error(`Google prompt skipped: ${notification.getNotDisplayedReason() || notification.getSkippedReason() || "popup_blocked"}`));
      }
    });
  } catch (err) {
    console.error("Error prompting Google Sign-In:", err);
    onError?.(err);
  }
}
export {
  loadGisScript,
  parseJwtPayload,
  promptGoogleSignIn,
  renderGoogleSignInButton
};
