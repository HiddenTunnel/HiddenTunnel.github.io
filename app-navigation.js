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
      renderUnreadBadges();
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
      {
        getFirestore, doc, setDoc, deleteDoc, serverTimestamp,
        collection, query, where, onSnapshot
      }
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
    let stopUnreadChats = null;
    let stopUnreadGroups = null;
    let stopFriendRequests = null;

    function renderUnreadBadges() {
      const badgeDefinitions = [
        { href: "user.html", count: unreadChatCount + unreadGroupCount, label: "unread conversations" },
        { href: "notification.html", count: unreadActivityCount, label: "pending requests" }
      ];

      badgeDefinitions.forEach(({ href, count, label }) => {
        document.querySelectorAll(`a[href="${href}"]`).forEach((link) => {
          let badge = link.querySelector(".nav-count-badge");
          if (!count) {
            badge?.remove();
            return;
          }
          if (!badge) {
            badge = document.createElement("span");
            badge.className = "nav-count-badge";
            link.appendChild(badge);
          }
          badge.textContent = count > 99 ? "99+" : String(count);
          badge.setAttribute("aria-label", `${count} ${label}`);
        });
      });
    }

    let unreadChatCount = 0;
    let unreadGroupCount = 0;
    let unreadActivityCount = 0;

    function stopUnreadListeners() {
      stopUnreadChats?.();
      stopUnreadGroups?.();
      stopFriendRequests?.();
      stopUnreadChats = null;
      stopUnreadGroups = null;
      stopFriendRequests = null;
      unreadChatCount = 0;
      unreadGroupCount = 0;
      unreadActivityCount = 0;
      renderUnreadBadges();
    }

    function watchUnreadCounts(uid) {
      stopUnreadListeners();
      if (!uid) return;

      stopUnreadChats = onSnapshot(
        query(collection(db, "chats"), where("members", "array-contains", uid)),
        (snapshot) => {
          unreadChatCount = snapshot.docs.filter((chat) => {
            const unreadBy = chat.data().unreadBy;
            return unreadBy === uid || (Array.isArray(unreadBy) && unreadBy.includes(uid));
          }).length;
          renderUnreadBadges();
        },
        (error) => console.error("Could not load unread chat count:", error)
      );

      stopUnreadGroups = onSnapshot(
        query(collection(db, "groups"), where("members", "array-contains", uid)),
        (snapshot) => {
          unreadGroupCount = snapshot.docs.filter((group) =>
            Array.isArray(group.data().unreadBy) && group.data().unreadBy.includes(uid)
          ).length;
          renderUnreadBadges();
        },
        (error) => console.error("Could not load unread group count:", error)
      );

      stopFriendRequests = onSnapshot(
        query(collection(db, "friendRequests"), where("to", "==", uid)),
        (snapshot) => {
          unreadActivityCount = snapshot.size;
          renderUnreadBadges();
        },
        (error) => console.error("Could not load pending request count:", error)
      );
    }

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
      watchUnreadCounts(activeUserId || localStorage.getItem("ug_current_user_id"));
      if (
        activeUserId &&
        window.NativeAuth?.getFcmToken &&
        window.NativeAuth.isPushAvailable?.() !== false
      ) {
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

const prefetchedPages = new Set();
function prefetchNavigationTarget(event) {
  const link = event.target.closest("a[href]");
  if (!link || link.target || link.hasAttribute("download")) return;

  const target = new URL(link.href, window.location.href);
  if (target.origin !== window.location.origin || !/\.html$/i.test(target.pathname)) return;
  if (target.href === window.location.href || prefetchedPages.has(target.href)) return;

  prefetchedPages.add(target.href);
  const prefetch = document.createElement("link");
  prefetch.rel = "prefetch";
  prefetch.href = target.href;
  document.head.appendChild(prefetch);
}

document.addEventListener("pointerover", prefetchNavigationTarget, { passive: true });
document.addEventListener("focusin", prefetchNavigationTarget);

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
