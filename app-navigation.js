const mobileNavContainer = document.querySelector(".shared-mobile-bottom");
const currentPage = location.pathname.split("/").pop() || "index.html";
const railNav = document.querySelector(".app-sidebar .rail-nav");

if (railNav && !railNav.querySelector("#devModeNavItem")) {
  const developerLink = document.createElement("a");
  developerLink.href = "developer.html";
  developerLink.id = "devModeNavItem";
  developerLink.className = "dev-mode-link";
  developerLink.hidden = true;
  if (currentPage === "developer.html") {
    developerLink.classList.add("active");
    developerLink.setAttribute("aria-current", "page");
  }
  developerLink.innerHTML = '<span class="rail-dev-icon" aria-hidden="true">&lt;/&gt;</span><span>Developer Mode</span>';
  const logoutButton = railNav.querySelector(".rail-logout");
  railNav.insertBefore(developerLink, logoutButton || null);
}

if (mobileNavContainer) {
  fetch("bottom-nav.html")
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.text();
    })
    .then((markup) => {
      mobileNavContainer.innerHTML = markup;
      const activeLink = mobileNavContainer.querySelector(`a[href="${currentPage}"]`);
      activeLink?.classList.add("active");
      activeLink?.setAttribute("aria-current", "page");
      if (currentPage === "developer.html") {
        const developerLink = mobileNavContainer.querySelector("#devMobileNavItem");
        developerLink?.classList.add("active");
        developerLink?.setAttribute("aria-current", "page");
      }
    })
    .catch((error) => console.error("Could not load mobile navigation:", error));
}

async function watchDeveloperAccess() {
  try {
    const [
      { getApps, initializeApp },
      { getAuth, onAuthStateChanged },
      { getFirestore, doc, setDoc, deleteDoc, serverTimestamp }
    ] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js"),
      import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js")
    ]);
    const config = {
      apiKey: "AIzaSyARFZiBsFAtgKAtWtMnyka52PORQFolijI",
      authDomain: "urbannoir-13ce8.firebaseapp.com",
      projectId: "urbannoir-13ce8",
      storageBucket: "urbannoir-13ce8.firebasestorage.app",
      messagingSenderId: "1059246827383",
      appId: "1:1059246827383:web:caa91c40c408d46e3b6372"
    };
    const app = getApps().find((candidate) => candidate.options.projectId === config.projectId)
      || initializeApp(config);
    const auth = getAuth(app);
    const db = getFirestore(app);
    let activeUserId = null;
    let pushToken = null;

    async function savePushToken(uid, token) {
      const previousUid = localStorage.getItem("ug_fcm_uid");
      const previousToken = localStorage.getItem("ug_fcm_token");
      if (previousUid && previousToken && (previousUid !== uid || previousToken !== token)) {
        await deleteDoc(doc(db, "users", previousUid, "fcmTokens", encodeURIComponent(previousToken)));
      }

      await setDoc(doc(db, "users", uid, "fcmTokens", encodeURIComponent(token)), {
        token,
        platform: "android",
        updatedAt: serverTimestamp()
      });
      localStorage.setItem("ug_fcm_uid", uid);
      localStorage.setItem("ug_fcm_token", token);
    }

    window.addEventListener("native-fcm-token", async (event) => {
      pushToken = event.detail?.token || null;
      if (activeUserId && pushToken) {
        try {
          await savePushToken(activeUserId, pushToken);
        } catch (error) {
          console.error("Could not register Android push token:", error);
        }
      }
    });

    const logoutInProgress = new WeakSet();
    document.addEventListener("click", (event) => {
      const logoutButton = event.target.closest(
        "#logoutBtnDesktop, #logoutBtnMobile, #desktopLogoutBtn, #mobileLogoutBtn, .desktop-logout-btn, .mobile-logout-btn"
      );
      if (!logoutButton || logoutInProgress.has(logoutButton)) {
        if (logoutButton) logoutInProgress.delete(logoutButton);
        return;
      }

      const savedUid = localStorage.getItem("ug_fcm_uid");
      const savedToken = localStorage.getItem("ug_fcm_token");
      if (!activeUserId || !savedUid || !savedToken || savedUid !== activeUserId) return;

      event.preventDefault();
      event.stopImmediatePropagation();
      logoutButton.disabled = true;
      deleteDoc(doc(db, "users", savedUid, "fcmTokens", encodeURIComponent(savedToken)))
        .then(() => {
          localStorage.removeItem("ug_fcm_uid");
          localStorage.removeItem("ug_fcm_token");
        })
        .catch((error) => {
          console.error("Could not remove the Android push token before logout:", error);
          alert("Could not remove this device's notification registration. Check your connection and try logging out again.");
        })
        .finally(() => {
          logoutButton.disabled = false;
          logoutInProgress.add(logoutButton);
          logoutButton.click();
        });
    }, true);

    onAuthStateChanged(auth, (user) => {
      activeUserId = user?.uid || null;
      if (activeUserId && window.NativeAuth?.getFcmToken) {
        window.NativeAuth.getFcmToken();
      }
      if (activeUserId && pushToken) {
        savePushToken(activeUserId, pushToken).catch((error) => {
          console.error("Could not register Android push token:", error);
        });
      }

      const isDeveloper = user?.email?.toLowerCase() === "mushfiquemonowarnamir2006@gmail.com";
      const desktopLink = document.getElementById("devModeNavItem");
      const mobileLink = document.getElementById("devMobileNavItem");
      if (desktopLink) desktopLink.hidden = !isDeveloper;
      if (mobileLink) mobileLink.hidden = !isDeveloper;
    });
  } catch (error) {
    console.error("Could not check Developer Mode access:", error);
  }
}

watchDeveloperAccess();

let lastScrollY = window.scrollY;
let ticking = false;

function updateNavigationVisibility() {
  const currentScrollY = window.scrollY;
  const movingDown = currentScrollY > lastScrollY + 6;
  const movingUp = currentScrollY < lastScrollY - 6;

  if (currentScrollY <= 8 || movingUp) {
    document.documentElement.classList.remove("nav-hidden");
  } else if (movingDown) {
    document.documentElement.classList.add("nav-hidden");
  }

  lastScrollY = currentScrollY;
  ticking = false;
}

window.addEventListener("scroll", () => {
  if (ticking) return;
  ticking = true;
  window.requestAnimationFrame(updateNavigationVisibility);
}, { passive: true });
