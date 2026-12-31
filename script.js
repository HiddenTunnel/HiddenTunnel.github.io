/*========================================
    UNDERGROUND CHAT - INDEX SCRIPT ENGINE
========================================*/
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import {
  getFirestore,
  doc,
  getDoc,
  collection,
  getDocs,
  setDoc,
  query,
  orderBy,
  limit,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";

const API_URL = "https://urbannoir-api.mushfiquemonowarnamir2006.workers.dev";
const DEVELOPER_UID = "0i7GjUrq23YjXcn7XcwIuw6o5Xi1";

const app = initializeApp({
  apiKey: "AIzaSyARFZiBsFAtgKAtWtMnyka52PORQFolijI",
  authDomain: "urbannoir-13ce8.firebaseapp.com",
  projectId: "urbannoir-13ce8",
  storageBucket: "urbannoir-13ce8.firebasestorage.app",
  messagingSenderId: "1059246827383",
  appId: "1:1059246827383:web:caa91c40c408d46e3b6372",
  measurementId: "G-CEPWKZXQVF"
});
const db = getFirestore(app);
const auth = getAuth(app);

let currentFirebaseUser = null;
let allFetchedPosts = [];

const $ = (id) => document.getElementById(id);
const glow = $("mouse-glow");
const graffitiBg = $("graffiti-bg");
const interactiveCard = $("interactiveCard");
const feed = $("booksContainer");
const searchInput = $("bookSearchInput");
const clearSearchBtn = $("clearSearchBtn");

/* Timeline styles (same colors as style.css) */
document.head.insertAdjacentHTML("beforeend", `<style>
  #booksContainer { display:flex; flex-direction:column; gap:14px; max-width:720px; margin:0; }
  .tweet { display:flex; gap:12px; padding:18px; background:linear-gradient(145deg,rgba(20,25,25,.97),rgba(8,10,10,.98)); border:1px solid rgba(92,255,114,.16); border-radius:16px; text-align:left; box-shadow:0 12px 32px rgba(0,0,0,.32); transition:transform .18s ease,border-color .18s ease,box-shadow .18s ease; }
  .tweet:hover { transform:translateY(-2px); border-color:rgba(92,255,114,.42); box-shadow:0 18px 38px rgba(0,0,0,.4); }
  .tweet-avatar { flex:0 0 40px; height:40px; border-radius:50%; border:2px solid var(--green); display:flex; align-items:center; justify-content:center; font-weight:800; }
  .tweet-body { flex:1; min-width:0; }
  .tweet-head { font-weight:700; font-size:.9rem; overflow-wrap:anywhere; }
  .tweet-meta { color:#888; font-weight:400; font-size:.78rem; }
  .tweet-text { margin-top:10px; line-height:1.6; white-space:pre-wrap; overflow-wrap:anywhere; font-size:.96rem; }
  .tweet-more { border:0; padding:3px 0; background:none; color:var(--green); font:inherit; font-weight:700; cursor:pointer; }
  .tweet-tags { color:var(--green); font-size:.8rem; margin-top:4px; }
  .tweet-img { display:block; width:100%; max-height:560px; object-fit:contain; background:#050505; border:1px solid rgba(255,255,255,.07); border-radius:14px; margin-top:12px; }
  .tweet-actions { display:flex; gap:20px; margin-top:10px; }
  .tweet-actions a, .tweet-actions button { background:none; border:0; color:#aaa; font:inherit; font-size:.85rem; cursor:pointer; text-decoration:none; }
  .tweet-actions a:hover, .tweet-actions button:hover { color:var(--green); }
  .tweet-actions .tweet-delete:hover { color:var(--red); }
  .tweet-repost-by { color:#aaa; font-size:.76rem; margin:0 0 8px 2px; }
  .tweet-repost-by strong { color:var(--green); }
  @media(max-width:600px) { .tweet { padding:14px; gap:10px; } .tweet-img { max-height:420px; } }
</style>`);

/* In-app browser detector */
(function checkInAppBrowser() {
  const ua = navigator.userAgent || navigator.vendor || window.opera;
  if (!/FBAN|FBAV|Instagram|WhatsApp/.test(ua)) return;
  const banner = $("iab-banner");
  const actionBtn = $("iab-action-btn");
  const message = $("iab-message");
  if (!banner) return;
  banner.style.display = "block";
  if (/android/i.test(ua)) {
    if (actionBtn) actionBtn.href = "intent://hiddentunnel.github.io#Intent;scheme=https;package=com.android.chrome;end;";
  } else {
    if (actionBtn) actionBtn.style.display = "none";
    if (message) message.innerHTML = '⚠️ <strong>App Browser Detected:</strong> Tap the <strong>three dots (••• or ⋮)</strong> in the corner and select <strong>"Open in Safari / Browser"</strong>.';
  }
})();

/* Profile photo */
const AVATAR_CACHE_KEY = "ug_user_avatar_cache";

function applyProfilePhotoToDOM(url) {
  if (!url) return;
  ["mobileProfilePic", "desktopProfilePic", "publishAvatar"].forEach((id) => {
    const img = $(id);
    if (img) img.src = url;
  });
}
function setProfilePhoto(url) {
  if (!url) return;
  localStorage.setItem(AVATAR_CACHE_KEY, url);
  applyProfilePhotoToDOM(url);
}
applyProfilePhotoToDOM(localStorage.getItem(AVATAR_CACHE_KEY));

/* Auth */
onAuthStateChanged(auth, async (user) => {
  const isGuest = localStorage.getItem("isGuest") === "true";
  if (!user && !isGuest) {
    localStorage.removeItem(AVATAR_CACHE_KEY);
    window.location.href = "login.html";
    return;
  }
  currentFirebaseUser = user;
  loadFeed(); // loads once, after we know who is signed in

  if (!user) return applyProfilePhotoToDOM("assets/svg/user.svg");
  if (user.photoURL) setProfilePhoto(user.photoURL);
  try {
    const snap = await getDoc(doc(db, "users", user.uid));
    if (snap.exists() && snap.data().photo?.trim()) setProfilePhoto(snap.data().photo);
  } catch (e) {
    console.error("Error fetching Firestore photo:", e);
  }
});

async function handleLogout() {
  try {
    localStorage.removeItem(AVATAR_CACHE_KEY);
    localStorage.removeItem("isGuest");
    await signOut(auth);
    window.location.href = "login.html";
  } catch (err) {
    console.error("Logout Error:", err);
  }
}
$("logoutBtnDesktop")?.addEventListener("click", handleLogout);
$("logoutBtnMobile")?.addEventListener("click", handleLogout);

/* Timeline feed */
function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[c]));
}

function timeAgo(value) {
  if (!value) return "";
  let v = value;
  if (typeof v === "number" && v < 1e12) v *= 1000;
  if (typeof v === "string" && /^\d{4}-\d\d-\d\d \d\d:\d\d/.test(v)) v = v.replace(" ", "T") + "Z";
  const date = new Date(v);
  if (isNaN(date)) return "";
  const s = Math.max(0, (Date.now() - date) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return Math.floor(s / 60) + "m";
  if (s < 86400) return Math.floor(s / 3600) + "h";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function tweetHTML(post) {
  const name = String(post.author || "Anonymous");
  const meta = [timeAgo(post.created_at || post.timestamp), post.category].filter(Boolean).map(escapeHTML).join(" · ");
  const tags = String(post.tags || "").split(",").map((t) => t.trim().replace(/^#/, "")).filter(Boolean)
    .map((t) => "#" + escapeHTML(t)).join(" ");
  const id = escapeHTML(post.id);
  const uid = currentFirebaseUser?.uid;
  const canDelete = uid && (post.publisher_uid === uid || uid === DEVELOPER_UID);
  const caption = String(post.caption || "");
  const excerptLength = 320;
  const captionCharacters = [...caption];
  const captionHTML = captionCharacters.length > excerptLength
    ? `<div class="tweet-text"><span>${escapeHTML(captionCharacters.slice(0, excerptLength).join(""))}</span><span class="tweet-text-rest" hidden>${escapeHTML(captionCharacters.slice(excerptLength).join(""))}</span><button type="button" class="tweet-more" data-id="${id}" aria-expanded="false">Show more</button></div>`
    : caption ? `<div class="tweet-text">${escapeHTML(caption)}</div>` : "";
  const repostBy = post.repostByName
    ? `<p class="tweet-repost-by">↻ Reposted by <strong>${escapeHTML(post.repostByName)}</strong></p>`
    : "";

  return `
    <article class="tweet">
      <div class="tweet-avatar">${escapeHTML([...name][0].toUpperCase())}</div>
      <div class="tweet-body">
        ${repostBy}
        <div class="tweet-head">${escapeHTML(name)} <span class="tweet-meta">${meta}</span></div>
        ${captionHTML}
        ${tags ? `<div class="tweet-tags">${tags}</div>` : ""}
        ${post.file_id ? `<img class="tweet-img" loading="lazy" alt="Post image" src="${API_URL}/image?file_id=${encodeURIComponent(post.file_id)}">` : ""}
        <div class="tweet-actions">
          ${post.doc_id ? `<a class="tweet-download" data-id="${id}" href="${API_URL}/document?doc_id=${encodeURIComponent(post.doc_id)}&filename=${encodeURIComponent(post.doc_name || "Download")}">📎 ${escapeHTML(post.doc_name || "Download")}</a>` : ""}
          ${uid && String(post.publisher_uid || "") !== uid ? `<button type="button" class="tweet-repost" data-id="${id}">↻ Repost</button>` : ""}
          <button type="button" class="tweet-share" data-id="${id}">Share</button>
          ${canDelete ? `<button type="button" class="tweet-delete" data-id="${id}">Delete</button>` : ""}
        </div>
      </div>
    </article>`;
}

function renderPosts(posts) {
  if (!feed) return;
  feed.innerHTML = posts.length
    ? posts.map(tweetHTML).join("")
    : `<p style="color:#666; text-align:center; padding:20px 0;">No posts found.</p>`;
}

async function loadFeed() {
  if (!feed) return;
  try {
    const response = await fetch(`${API_URL}/posts?limit=30`);
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.error || `HTTP ${response.status}`);
    allFetchedPosts = data.posts || [];
    const repostByPostId = new Map();
    try {
      if (currentFirebaseUser) {
        const repostSnapshot = await getDocs(query(collection(db, "reposts"), orderBy("createdAt", "desc"), limit(100)));
        repostSnapshot.docs.forEach((repostDoc) => {
          const repost = repostDoc.data();
          const originalId = String(repost.originalPostId || "");
          if (originalId && !repostByPostId.has(originalId)) repostByPostId.set(originalId, repost);
        });
      }
    } catch (error) {
      console.error("Could not load community reposts:", error);
    }
    const deduplicatedPosts = new Map();
    allFetchedPosts.forEach((post) => {
      const postId = String(post.id || "");
      if (postId && !deduplicatedPosts.has(postId)) deduplicatedPosts.set(postId, post);
    });
    repostByPostId.forEach((repost, originalId) => {
      const originalPost = deduplicatedPosts.get(originalId) || repost.originalPost;
      if (originalPost) {
        deduplicatedPosts.set(originalId, {
          ...originalPost,
          id: originalId,
          repostByName: repost.repostByName || "A member",
          repostCreatedAt: repost.createdAt?.toDate?.().toISOString?.() || ""
        });
      }
    });
    allFetchedPosts = [...deduplicatedPosts.values()].sort((a, b) => {
      const time = (post) => {
        const value = post.repostCreatedAt || post.created_at || post.timestamp || 0;
        const parsed = new Date(value).getTime();
        return Number.isNaN(parsed) ? 0 : parsed;
      };
      return time(b) - time(a);
    });
    handleSearchFilter();
  } catch (error) {
    console.error("Error fetching feed:", error);
    feed.innerHTML = `<p style="color:#ff4d4d;">Failed to load posts: ${escapeHTML(error.message)}</p>`;
  }
}

feed?.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-id]");
  if (!el) return;
  const postId = el.dataset.id;

  if (el.classList.contains("tweet-download")) {
    fetch(`${API_URL}/download`, {
      method: "POST", keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ postId })
    }).catch(console.error);
  } else if (el.classList.contains("tweet-repost")) {
    if (!currentFirebaseUser) return;
    const post = allFetchedPosts.find((item) => String(item.id) === postId);
    if (!post) return;
    const repostId = `${currentFirebaseUser.uid}_${encodeURIComponent(postId)}`;
    el.disabled = true;
    try {
      const profileSnap = await getDoc(doc(db, "users", currentFirebaseUser.uid));
      const profile = profileSnap.exists() ? profileSnap.data() : {};
      await setDoc(doc(db, "reposts", repostId), {
        originalPostId: postId,
        originalPost: {
          id: postId,
          author: post.author || "Anonymous",
          caption: post.caption || "",
          tags: post.tags || "",
          category: post.category || "",
          file_id: post.file_id || "",
          doc_id: post.doc_id || "",
          doc_name: post.doc_name || "",
          publisher_uid: post.publisher_uid || ""
        },
        repostByUid: currentFirebaseUser.uid,
        repostByName: profile.fullName || profile.username || currentFirebaseUser.displayName || "A member",
        createdAt: serverTimestamp()
      });
      await loadFeed();
    } catch (error) {
      console.error("Could not repost item:", error);
      alert(`Could not repost this post: ${error.message}`);
      el.disabled = false;
    }
  } else if (el.classList.contains("tweet-more")) {
    const rest = el.parentElement.querySelector(".tweet-text-rest");
    const expanded = el.getAttribute("aria-expanded") === "true";
    rest.hidden = expanded;
    el.setAttribute("aria-expanded", String(!expanded));
    el.textContent = expanded ? "Show more" : "Show less";
  } else if (el.classList.contains("tweet-share")) {
    const post = allFetchedPosts.find((p) => String(p.id) === postId);
    const shared = { title: "Hidden Tunnel", text: post?.caption || "", url: location.origin + location.pathname };
    try {
      if (navigator.share) await navigator.share(shared);
      else {
        await navigator.clipboard.writeText(`${shared.text}\n${shared.url}`);
        el.textContent = "Copied";
      }
    } catch (err) { console.warn("Share cancelled:", err); }
  } else if (el.classList.contains("tweet-delete")) {
    if (!confirm("Delete this post?")) return;
    try {
      const response = await fetch(`${API_URL}/posts`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId, requestingUid: currentFirebaseUser?.uid || "" })
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || "Unauthorized");
      loadFeed();
    } catch (err) {
      alert(`Deletion failed: ${err.message}`);
    }
  }
});

/* Search */
function handleSearchFilter() {
  const query = (searchInput?.value || "").toLowerCase().trim();
  clearSearchBtn?.classList.toggle("active", !!query);
  renderPosts(allFetchedPosts.filter((p) =>
    [p.tags, p.caption, p.author, p.category].some((v) => String(v || "").toLowerCase().includes(query))));
}
searchInput?.addEventListener("input", handleSearchFilter);
clearSearchBtn?.addEventListener("click", () => {
  searchInput.value = "";
  handleSearchFilter();
  searchInput.focus();
});

/* Image slider */
(function initAutoSlider() {
  const slides = $("imageSlides");
  const dots = document.querySelectorAll(".slider-dots .dot");
  if (!slides || !dots.length) return;
  let current = 0, timer;
  const go = (i) => {
    current = i;
    slides.style.transform = `translateX(-${i * 100}%)`;
    dots.forEach((d, n) => d.classList.toggle("active", n === i));
  };
  const stop = () => clearInterval(timer);
  const start = () => { stop(); timer = setInterval(() => go((current + 1) % dots.length), 3500); };
  dots.forEach((d, i) => d.addEventListener("click", () => { go(i); start(); }));
  interactiveCard?.addEventListener("mouseenter", stop);
  interactiveCard?.addEventListener("mouseleave", start);
  start();
})();

/* Mouse glow & card parallax */
let mouseX = 0, mouseY = 0, ticking = false;
function updateMouseEffects() {
  if (glow) glow.style.transform = `translate3d(${mouseX - 225}px, ${mouseY - 225}px, 0)`;
  if (interactiveCard) {
    const r = interactiveCard.getBoundingClientRect();
    const near = mouseX >= r.left - 50 && mouseX <= r.right + 50 && mouseY >= r.top - 50 && mouseY <= r.bottom + 50;
    const x = (mouseX - (r.left + r.width / 2)) / 20;
    const y = (mouseY - (r.top + r.height / 2)) / 20;
    interactiveCard.style.transform = near ? `translate3d(${x}px, ${y - 8}px, 0) scale(1.02)` : "translate3d(0,0,0) scale(1)";
  }
  ticking = false;
}
window.addEventListener("mousemove", (e) => {
  mouseX = e.clientX;
  mouseY = e.clientY;
  if (!ticking) { requestAnimationFrame(updateMouseEffects); ticking = true; }
}, { passive: true });

/* Power flicker */
(function powerFlickerEngine() {
  function flicker() {
    const flashes = Math.random() < 0.6 ? 2 : 3;
    let count = 0;
    (function flash() {
      document.body.classList.add("power-flicker");
      setTimeout(() => {
        document.body.classList.remove("power-flicker");
        if (++count < flashes) setTimeout(flash, 40 + Math.random() * 100);
      }, 60 + Math.random() * 100);
    })();
    setTimeout(flicker, 3000 + Math.random() * 3000);
  }
  setTimeout(flicker, 3000);
})();

/* Glitch distortion */
(function glitchEngine() {
  const targets = [graffitiBg, document.querySelector(".hero-title")].filter(Boolean);
  function trigger() {
    targets.forEach((el) => el.classList.add("glitch-active"));
    setTimeout(() => targets.forEach((el) => el.classList.remove("glitch-active")), 120 + Math.random() * 130);
    setTimeout(trigger, 5000 + Math.random() * 7000);
  }
  if (targets.length) setTimeout(trigger, 4000);
})();
