/*========================================
    UNDERGROUND CHAT - INDEX SCRIPT ENGINE
========================================*/
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { commentControlsHTML, installPostComments } from "./post-comments.js";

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
let feedLoadVersion = 0;
const postActionStates = new Map();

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
  .tweet-actions { display:flex; flex-wrap:wrap; gap:16px; margin-top:10px; }
  .tweet-actions a, .tweet-actions button { background:none; border:0; color:#aaa; font:inherit; font-size:.85rem; cursor:pointer; text-decoration:none; }
  .tweet-actions a:hover, .tweet-actions button:hover { color:var(--green); }
  .tweet-actions .tweet-delete:hover { color:var(--red); }
  .tweet-actions .tweet-love,.tweet-actions .tweet-save { display:inline-flex; align-items:center; gap:6px; padding:3px 2px; transition:color .18s ease,transform .18s ease; }
  .tweet-actions .tweet-love:hover,.tweet-actions .tweet-love.active { color:#ff5d83; }
  .tweet-actions .tweet-love.active .action-icon { animation:heart-pop .36s ease; }
  .tweet-actions .tweet-save:hover,.tweet-actions .tweet-save.active { color:var(--green); }
  .tweet-actions .action-icon { display:inline-block; width:18px; height:18px; fill:transparent; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; transition:fill .18s ease; }
  .tweet-actions .tweet-love.active .action-icon,.tweet-actions .tweet-save.active .action-icon { fill:currentColor; }
  .tweet-actions .tweet-love:disabled,.tweet-actions .tweet-save:disabled { opacity:.55; cursor:not-allowed; }
  @keyframes heart-pop { 0% { transform:scale(.7); } 55% { transform:scale(1.45); } 100% { transform:scale(1); } }
  .tweet-comments-toggle { display:inline-flex; align-items:center; gap:6px; margin-top:10px; padding:3px 2px; border:0; background:none; color:#aaa; font:inherit; font-size:.85rem; cursor:pointer; transition:color .18s ease; }
  .tweet-comments-toggle:hover { color:var(--green); }
  .comment-action-icon { width:18px; height:18px; fill:transparent; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
  .tweet-comments-toggle:focus-visible,.tweet-actions button:focus-visible,.post-comment-actions button:focus-visible { outline:2px solid var(--green); outline-offset:3px; }
  .tweet-comments { margin-top:12px; padding-top:10px; border-top:1px solid rgba(255,255,255,.08); }
  .tweet-comments [hidden] { display:none !important; }
  .comment-list { display:flex; flex-direction:column; gap:10px; }
  .post-comment { padding:9px 10px; border-radius:10px; background:rgba(255,255,255,.035); }
  .post-comment-header { display:flex; align-items:center; justify-content:space-between; gap:10px; color:#aaa; font-size:.76rem; }
  .post-comment-author { display:flex; align-items:center; gap:8px; min-width:0; }
  .post-comment-avatar { width:26px; height:26px; flex:0 0 26px; padding:4px; border:1px solid rgba(63,169,169,.35); border-radius:50%; background:rgba(63,169,169,.08); object-fit:cover; }
  .post-comment-header strong,.post-comment-author a { color:#eee; font-weight:700; text-decoration:none; overflow-wrap:anywhere; }
  .post-comment-author a:hover { color:var(--green); text-decoration:underline; }
  .post-comment-header time { flex:0 0 auto; color:#777; }
  .post-comment-body { margin:5px 0; color:#ddd; font-size:.88rem; line-height:1.45; white-space:pre-wrap; overflow-wrap:anywhere; }
  .post-comment-actions { display:flex; gap:12px; }
  .post-comment-actions button,.comment-edit-form button,.comment-load-more { padding:0; border:0; background:none; color:#aaa; font:inherit; font-size:.76rem; cursor:pointer; }
  .post-comment-actions button:hover,.comment-edit-form button:hover,.comment-load-more:hover { color:var(--green); }
  .comment-edit-form button[data-comment-action="cancel-edit"],.comment-reply-form button[data-comment-action="cancel-reply"] { padding:7px 12px; border:1px solid rgba(255,255,255,.16); border-radius:18px; color:#d5d9dc; background:rgba(255,255,255,.045); transition:background .18s ease,border-color .18s ease,color .18s ease; }
  .comment-edit-form button[data-comment-action="cancel-edit"]:hover,.comment-reply-form button[data-comment-action="cancel-reply"]:hover { color:#fff; border-color:rgba(255,255,255,.34); background:rgba(255,255,255,.1); }
  .post-comment-replies { display:flex; flex-direction:column; gap:8px; margin:8px 0 0 14px; padding-left:10px; border-left:1px solid rgba(255,255,255,.12); }
  .comment-form,.comment-edit-form,.comment-reply-form { display:flex; align-items:flex-end; gap:8px; margin-top:10px; }
  .comment-form textarea,.comment-edit-form textarea,.comment-reply-form textarea { flex:1; min-width:0; resize:vertical; border:1px solid rgba(255,255,255,.12); border-radius:9px; padding:8px; background:#0b0b0b; color:#fff; font:inherit; font-size:.85rem; }
  .comment-form button[type="submit"],.comment-edit-form button[type="submit"],.comment-reply-form button[type="submit"] { padding:7px 13px; border:0; border-radius:18px; background:var(--green); color:#000; font:inherit; font-size:.8rem; font-weight:700; cursor:pointer; transition:filter .18s ease,transform .18s ease; }
  .comment-form button[type="submit"]:hover,.comment-edit-form button[type="submit"]:hover,.comment-reply-form button[type="submit"]:hover { filter:brightness(1.12); transform:translateY(-1px); }
  .comment-form button:disabled,.comment-edit-form button:disabled,.comment-reply-form button:disabled { opacity:.55; cursor:wait; }
  .comment-status { margin-top:7px; color:#888; font-size:.78rem; }
  .comment-status.error { color:#ff7777; }
  .comment-load-more { margin-top:8px; color:var(--green); }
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
  if (user) loadFeed();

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
  const canDelete = uid && (post.is_owner || uid === DEVELOPER_UID);
  const actionState = uid ? postActionStates.get(`${uid}:${post.id}`) : null;
  const caption = String(post.caption || "");
  const excerptLength = 320;
  const captionCharacters = [...caption];
  const captionHTML = captionCharacters.length > excerptLength
    ? `<div class="tweet-text"><span>${escapeHTML(captionCharacters.slice(0, excerptLength).join(""))}</span><span class="tweet-text-rest" hidden>${escapeHTML(captionCharacters.slice(excerptLength).join(""))}</span><button type="button" class="tweet-more" data-id="${id}" aria-expanded="false">Show more</button></div>`
    : caption ? `<div class="tweet-text">${escapeHTML(caption)}</div>` : "";
  return `
    <article class="tweet">
      <div class="tweet-avatar">${escapeHTML([...name][0].toUpperCase())}</div>
      <div class="tweet-body">
        <div class="tweet-head">${escapeHTML(name)} <span class="tweet-meta">${meta}</span></div>
        ${captionHTML}
        ${tags ? `<div class="tweet-tags">${tags}</div>` : ""}
        ${post.file_id ? `<img class="tweet-img" loading="lazy" alt="Post image" src="${API_URL}/image?file_id=${encodeURIComponent(post.file_id)}">` : ""}
        <div class="tweet-actions">
          ${post.doc_id ? `<a class="tweet-download" data-id="${id}" href="${API_URL}/document?doc_id=${encodeURIComponent(post.doc_id)}&filename=${encodeURIComponent(post.doc_name || "Download")}">📎 ${escapeHTML(post.doc_name || "Download")}</a>` : ""}
          <button type="button" class="tweet-love${actionState?.loved ? " active" : ""}" data-post-action="love" data-id="${id}" aria-label="React to post, ${Number(post.reactions_count || 0)} reactions" aria-pressed="${Boolean(actionState?.loved)}" ${uid ? "" : 'disabled title="Sign in to react"'}>
            <svg class="action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/></svg><span data-love-count>${Number(post.reactions_count || 0)}</span>
          </button>
          <button type="button" class="tweet-save${actionState?.saved ? " active" : ""}" data-post-action="save" data-id="${id}" aria-pressed="${Boolean(actionState?.saved)}" ${uid ? "" : 'disabled title="Sign in to save"'}>
            <svg class="action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.75h12a1 1 0 0 1 1 1V21l-7-4.5L5 21V4.75a1 1 0 0 1 1-1Z"/></svg><span>${actionState?.saved ? "Saved" : "Save"}</span>
          </button>
          <button type="button" class="tweet-share" data-id="${id}">Share</button>
          ${canDelete ? `<button type="button" class="tweet-delete" data-id="${id}">Delete</button>` : ""}
        </div>
        ${commentControlsHTML(post)}
      </div>
    </article>`;
}

function postActionDocumentId(uid, postId) {
  return `${uid}_${encodeURIComponent(String(postId))}`;
}

async function loadPostActionStates(posts, user) {
  if (!user || !posts.length) return;
  const states = await Promise.all(posts.map(async (post) => {
    const id = postActionDocumentId(user.uid, post.id);
    const saved = await getDoc(doc(db, "savedPosts", id));
    return {
      key: `${user.uid}:${post.id}`,
      state: {
        loved: Boolean(post.is_reacted),
        saved: saved.exists(),
        loveCount: Number(post.reactions_count || 0)
      }
    };
  }));
  states.forEach(({ key, state }) => postActionStates.set(key, state));
}

async function togglePostAction(button, postId) {
  const user = currentFirebaseUser;
  if (!user) return;
  button.disabled = true;
  const kind = button.dataset.postAction;
  const key = `${user.uid}:${postId}`;
  const state = postActionStates.get(key) || { loved: false, saved: false, loveCount: 0 };
  const active = kind === "love" ? state.loved : state.saved;
  try {
    let reactionCount = state.loveCount;
    if (kind === "love") {
      const response = await fetch(`${API_URL}/posts/${encodeURIComponent(postId)}/reactions`, {
        method: active ? "DELETE" : "PUT",
        headers: { "Authorization": `Bearer ${await user.getIdToken()}` }
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || `HTTP ${response.status}`);
      reactionCount = Number(result.reaction_count || 0);
    } else if (active) {
      await deleteDoc(doc(db, "savedPosts", postActionDocumentId(user.uid, postId)));
    } else {
      await setDoc(doc(db, "savedPosts", postActionDocumentId(user.uid, postId)), {
        uid: user.uid,
        postId: String(postId),
        createdAt: serverTimestamp()
      });
    }
    const updatedState = {
      ...state,
      [kind === "love" ? "loved" : "saved"]: !active,
      loveCount: reactionCount
    };
    postActionStates.set(key, updatedState);
    button.classList.toggle("active", !active);
    button.setAttribute("aria-pressed", String(!active));
    const label = button.querySelector("span:last-child");
    if (kind === "love") {
      label.textContent = String(reactionCount);
      button.setAttribute("aria-label", `React to post, ${reactionCount} reactions`);
      if (!active) {
        button.classList.remove("active");
        void button.offsetWidth;
        button.classList.add("active");
      }
    } else {
      label.textContent = active ? "Save" : "Saved";
    }
  } catch (error) {
    console.error(`Could not ${active ? "remove" : "add"} post ${kind}:`, error);
    alert(`Could not ${active ? "remove" : "add"} ${kind === "love" ? "reaction" : "saved post"}: ${error.message}`);
  } finally {
    button.disabled = false;
  }
}

function renderPosts(posts) {
  if (!feed) return;
  feed.innerHTML = posts.length
    ? posts.map(tweetHTML).join("")
    : `<p style="color:#666; text-align:center; padding:20px 0;">No posts found.</p>`;
}

async function loadFeed() {
  if (!feed) return;
  const requestVersion = ++feedLoadVersion;
  try {
    const headers = currentFirebaseUser
      ? { "Authorization": `Bearer ${await currentFirebaseUser.getIdToken()}` }
      : {};
    const response = await fetch(`${API_URL}/posts?limit=30`, { headers });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.error || `HTTP ${response.status}`);
    if (requestVersion !== feedLoadVersion) return;
    const uniquePosts = new Map();
    (data.posts || []).forEach((post) => {
      const postId = String(post.id || "");
      if (postId && !uniquePosts.has(postId)) uniquePosts.set(postId, post);
    });
    allFetchedPosts = [...uniquePosts.values()];
    if (currentFirebaseUser) {
      try {
        await loadPostActionStates(allFetchedPosts, currentFirebaseUser);
        if (requestVersion !== feedLoadVersion) return;
      } catch (error) {
        console.error("Could not load post reaction and save states:", error);
      }
    }
    handleSearchFilter();
    if (!currentFirebaseUser) return;
  } catch (error) {
    if (requestVersion !== feedLoadVersion) return;
    console.error("Error fetching feed:", error);
    feed.innerHTML = `<p style="color:#ff4d4d;">Failed to load posts: ${escapeHTML(error.message)}</p>`;
  }
}

loadFeed();
installPostComments(feed, API_URL, () => currentFirebaseUser, DEVELOPER_UID);

feed?.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-id]");
  if (!el) return;
  const postId = el.dataset.id;

    if (el.classList.contains("tweet-comments-toggle")) {
    return;
  } else if (el.matches("[data-post-action]")) {
    await togglePostAction(el, postId);
  } else if (el.classList.contains("tweet-download")) {
    fetch(`${API_URL}/download`, {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        postId,
        requestingUid: currentFirebaseUser.uid
      })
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
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${await currentFirebaseUser.getIdToken()}`
        },
        body: JSON.stringify({ postId })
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
