import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getFirestore, doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyARFZiBsFAtgKAtWtMnyka52PORQFolijI",
  authDomain: "urbannoir-13ce8.firebaseapp.com",
  projectId: "urbannoir-13ce8",
  storageBucket: "urbannoir-13ce8.firebasestorage.app",
  messagingSenderId: "1059246827383",
  appId: "1:1059246827383:web:caa91c40c408d46e3b6372"
};

function cssUrl(value) {
  if (!value) return "";
  return `url("${String(value).replace(/["\\]/g, "\\$&")}")`;
}

window.applyHiddenTunnelTheme = function applyHiddenTunnelTheme(config) {
  if (!config) return;
  const root = document.documentElement;
  const values = {
    "--green": config.green,
    "--orange": config.orange,
    "--red": config.red,
    "--nav-bg": config.navBackground,
    "--nav-link-color": config.navLinkColor,
    "--mobile-nav-background": config.mobileNavBackground,
    "--mobile-nav-active": config.mobileNavActiveColor,
    "--mobile-nav-inactive": config.mobileNavInactiveColor,
    "--logo-color": config.logoColor,
    "--logo-glow-color": config.logoGlowColor,
    "--logo-glow-size": `${config.logoGlowSize || 12}px`
  };

  Object.entries(values).forEach(([name, value]) => {
    if (value) root.style.setProperty(name, value);
  });
  if (config.background) {
    const backgroundImage = cssUrl(config.background);
    root.style.setProperty("--site-background-image", backgroundImage);
    root.style.setProperty("--site-background-image-desktop", backgroundImage);
  } else {
    root.style.removeProperty("--site-background-image");
    root.style.removeProperty("--site-background-image-desktop");
  }
};

try {
  const cached = localStorage.getItem("hiddenTunnelSiteTheme");
  if (cached) window.applyHiddenTunnelTheme(JSON.parse(cached));
} catch (error) {
  console.error("Could not load cached site theme:", error);
}

try {
  const app = initializeApp(firebaseConfig, "hiddenTunnelTheme");
  const db = getFirestore(app);
  getDoc(doc(db, "settings", "siteConfig")).then((snapshot) => {
    if (!snapshot.exists()) return;
    const config = snapshot.data();
    localStorage.setItem("hiddenTunnelSiteTheme", JSON.stringify(config));
    window.applyHiddenTunnelTheme(config);
  }).catch((error) => console.error("Could not load site theme:", error));
} catch (error) {
  console.error("Could not initialize site theme:", error);
}
