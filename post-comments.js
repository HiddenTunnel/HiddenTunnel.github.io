const commentStates = new Map();
const moderatorChecks = new WeakMap();

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "'": "&#39;",
    '"': "&quot;"
  }[character]));
}

function stateFor(postId) {
  if (!commentStates.has(postId)) {
    commentStates.set(postId, { comments: [], cursor: null, hasMore: false, loaded: false, loading: false });
  }
  return commentStates.get(postId);
}

export function commentControlsHTML(post) {
  const postId = escapeHTML(post.id);
  const count = Number(post.comments_count || 0);
  return `
    <button type="button" class="tweet-comments-toggle" data-comment-action="toggle"
      data-post-id="${postId}" data-id="${postId}" data-post-owner="${escapeHTML(post.publisher_uid || "")}"
      aria-expanded="false" aria-label="View ${count} comments">
      💬 <span data-comment-count>${count}</span> Comments
    </button>
    <section class="tweet-comments" data-comment-panel="${postId}" hidden aria-label="Post comments">
      <div class="comment-list" data-comment-list></div>
      <button type="button" class="comment-load-more" data-comment-action="more" data-post-id="${postId}" hidden>Load older comments</button>
      <form class="comment-form" data-comment-form data-post-id="${postId}">
        <textarea name="text" maxlength="2000" rows="2" placeholder="Write a comment..." aria-label="Write a comment" required></textarea>
        <button type="submit">Comment</button>
      </form>
      <p class="comment-status" data-comment-status role="status" aria-live="polite"></p>
    </section>`;
}

function formatCommentTime(value) {
  const date = new Date(Number(value));
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

function commentElement(comment, postOwnerUid, currentUser, isModerator) {
  const wrapper = document.createElement("article");
  wrapper.className = "post-comment";
  wrapper.dataset.commentId = comment.id;

  const header = document.createElement("div");
  header.className = "post-comment-header";
  const author = document.createElement("strong");
  author.textContent = comment.author_name || "A member";
  const timestamp = document.createElement("time");
  timestamp.textContent = formatCommentTime(comment.updated_at || comment.created_at);
  header.append(author, timestamp);

  const body = document.createElement("p");
  body.className = "post-comment-body";
  body.textContent = comment.text || "";

  const canEdit = currentUser?.uid && currentUser.uid === comment.author_uid;
  const canDelete = canEdit || (currentUser?.uid && (
    currentUser.uid === postOwnerUid || isModerator
  ));
  const actions = document.createElement("div");
  actions.className = "post-comment-actions";
  if (canEdit) {
    const edit = document.createElement("button");
    edit.type = "button";
    edit.dataset.commentAction = "edit";
    edit.textContent = "Edit";
    actions.appendChild(edit);
  }
  if (canDelete) {
    const remove = document.createElement("button");
    remove.type = "button";
    remove.dataset.commentAction = "delete";
    remove.textContent = "Delete";
    actions.appendChild(remove);
  }

  const editForm = document.createElement("form");
  editForm.className = "comment-edit-form";
  editForm.hidden = true;
  const editInput = document.createElement("textarea");
  editInput.name = "text";
  editInput.maxLength = 2000;
  editInput.rows = 2;
  editInput.required = true;
  editInput.value = comment.text || "";
  editInput.setAttribute("aria-label", "Edit comment");
  const save = document.createElement("button");
  save.type = "submit";
  save.textContent = "Save";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.dataset.commentAction = "cancel-edit";
  cancel.textContent = "Cancel";
  editForm.append(editInput, save, cancel);

  wrapper.append(header, body, actions, editForm);
  return wrapper;
}

function showStatus(panel, message, isError = false) {
  const status = panel?.querySelector("[data-comment-status]");
  if (!status) return;
  status.textContent = message;
  status.classList.toggle("error", isError);
}

function updateCounts(root, postId, count) {
  root.querySelectorAll(`[data-comment-action="toggle"][data-post-id="${CSS.escape(postId)}"] [data-comment-count]`)
    .forEach((element) => {
      element.textContent = String(count);
      element.closest("button")?.setAttribute("aria-label", `View ${count} comments`);
    });
}

async function apiRequest(apiUrl, postId, currentUser, route = "", options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.auth) {
    if (!currentUser) throw new Error("Sign in to comment.");
    headers.set("Authorization", `Bearer ${await currentUser.getIdToken()}`);
  }
  if (options.body) headers.set("Content-Type", "application/json");
  const response = await fetch(
    `${apiUrl}/posts/${encodeURIComponent(postId)}/comments${route}`,
    { ...options, headers }
  );
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.success) {
    throw new Error(result.error || `Comments request failed (HTTP ${response.status}).`);
  }
  return result;
}

async function renderCommentList(panel, state, postOwnerUid, currentUser, developerUid) {
  const list = panel.querySelector("[data-comment-list]");
  let isModerator = currentUser?.uid === developerUid;
  if (currentUser && !isModerator) {
    let check = moderatorChecks.get(currentUser);
    if (!check) {
      check = currentUser.getIdTokenResult().then((result) => result.claims.moderator === true);
      moderatorChecks.set(currentUser, check);
    }
    try {
      isModerator = await check;
    } catch (error) {
      console.error("Could not check comment moderator claim:", error);
      moderatorChecks.delete(currentUser);
      isModerator = false;
    }
  }
  list.replaceChildren(...state.comments.map((comment) =>
    commentElement(comment, postOwnerUid, currentUser, isModerator)
  ));
  const moreButton = panel.querySelector('[data-comment-action="more"]');
  moreButton.hidden = !state.hasMore;
}

async function loadComments(root, panel, postId, postOwnerUid, apiUrl, getCurrentUser, developerUid, reset = false) {
  const state = stateFor(postId);
  if (state.loading) return;
  if (!reset && state.loaded && !state.hasMore) {
    await renderCommentList(panel, state, postOwnerUid, getCurrentUser(), developerUid);
    return;
  }
  state.loading = true;
  showStatus(panel, "Loading comments...");
  const params = new URLSearchParams({ limit: "20" });
  if (!reset && state.cursor) params.set("cursor", state.cursor);
  try {
    const result = await apiRequest(apiUrl, postId, getCurrentUser(), `?${params}`);
    if (reset) state.comments = [];
    const knownIds = new Set(state.comments.map((comment) => comment.id));
    result.comments.forEach((comment) => {
      if (!knownIds.has(comment.id)) state.comments.push(comment);
    });
    state.cursor = result.next_cursor || null;
    state.hasMore = Boolean(result.has_more);
    state.loaded = true;
    await renderCommentList(panel, state, postOwnerUid, getCurrentUser(), developerUid);
    updateCounts(root, postId, result.comment_count);
    showStatus(panel, state.comments.length ? "" : "No comments yet.");
  } catch (error) {
    showStatus(panel, error.message, true);
  } finally {
    state.loading = false;
  }
}

export function installPostComments(root, apiUrl, getCurrentUser, developerUid = "") {
  if (!root) return;

  root.addEventListener("click", async (event) => {
    const action = event.target.closest("[data-comment-action]");
    if (!action) return;
    const actionName = action.dataset.commentAction;

    if (actionName === "toggle") {
      const postId = action.dataset.postId;
      const panel = root.querySelector(`[data-comment-panel="${CSS.escape(postId)}"]`);
      if (!panel) return;
      const open = panel.hidden;
      panel.hidden = !open;
      action.setAttribute("aria-expanded", String(open));
      if (open) {
        await loadComments(root, panel, postId, action.dataset.postOwner || "", apiUrl, getCurrentUser, developerUid, true);
      }
      return;
    }

    const comment = action.closest(".post-comment");
    if (actionName === "more") {
      const postId = action.dataset.postId;
      const panel = root.querySelector(`[data-comment-panel="${CSS.escape(postId)}"]`);
      const toggle = root.querySelector(`[data-comment-action="toggle"][data-post-id="${CSS.escape(postId)}"]`);
      if (panel && toggle) await loadComments(root, panel, postId, toggle.dataset.postOwner || "", apiUrl, getCurrentUser, developerUid);
    } else if (actionName === "edit" && comment) {
      comment.querySelector(".post-comment-body").hidden = true;
      comment.querySelector(".post-comment-actions").hidden = true;
      comment.querySelector(".comment-edit-form").hidden = false;
      comment.querySelector("textarea").focus();
    } else if (actionName === "cancel-edit" && comment) {
      comment.querySelector(".post-comment-body").hidden = false;
      comment.querySelector(".post-comment-actions").hidden = false;
      comment.querySelector(".comment-edit-form").hidden = true;
    } else if (actionName === "delete" && comment) {
      if (!confirm("Delete this comment?")) return;
      const postId = comment.closest("[data-comment-panel]").dataset.commentPanel;
      const panel = comment.closest("[data-comment-panel]");
      action.disabled = true;
      try {
        const result = await apiRequest(apiUrl, postId, getCurrentUser(), `/${encodeURIComponent(comment.dataset.commentId)}`, {
          method: "DELETE",
          auth: true
        });
        const state = stateFor(postId);
        state.comments = state.comments.filter((item) => item.id !== comment.dataset.commentId);
        comment.remove();
        updateCounts(root, postId, result.comment_count);
        showStatus(panel, "");
      } catch (error) {
        action.disabled = false;
        showStatus(panel, error.message, true);
      }
    }
  });

  root.addEventListener("submit", async (event) => {
    const form = event.target.closest("[data-comment-form], .comment-edit-form");
    if (!form) return;
    event.preventDefault();
    const postId = form.dataset.postId || form.closest("[data-comment-panel]")?.dataset.commentPanel;
    const panel = form.closest("[data-comment-panel]");
    const currentUser = getCurrentUser();
    if (!currentUser) {
      showStatus(panel, "Sign in to comment.", true);
      return;
    }
    const input = form.querySelector('textarea[name="text"]');
    const text = input.value.trim();
    if (!text || text.length > 2000) {
      showStatus(panel, "Comments must be between 1 and 2000 characters.", true);
      return;
    }
    const submit = form.querySelector('button[type="submit"]');
    if (submit.disabled) return;
    submit.disabled = true;
    let updatedCount;
    try {
      if (form.matches("[data-comment-form]")) {
        const requestId = form.dataset.pendingRequestId || crypto.randomUUID();
        form.dataset.pendingRequestId = requestId;
        const result = await apiRequest(apiUrl, postId, currentUser, "", {
          method: "POST",
          auth: true,
          body: JSON.stringify({ text, requestId })
        });
        updatedCount = result.comment_count;
        const state = stateFor(postId);
        if (!state.comments.some((comment) => comment.id === result.comment.id)) {
          state.comments.unshift(result.comment);
        }
        state.loaded = true;
        state.hasMore = state.hasMore || Boolean(state.cursor);
        input.value = "";
        delete form.dataset.pendingRequestId;
      } else {
        const comment = form.closest(".post-comment");
        const result = await apiRequest(apiUrl, postId, currentUser, `/${encodeURIComponent(comment.dataset.commentId)}`, {
          method: "PATCH",
          auth: true,
          body: JSON.stringify({ text })
        });
        updatedCount = result.comment_count;
        const state = stateFor(postId);
        state.comments = state.comments.map((item) => item.id === result.comment.id ? result.comment : item);
      }
      const toggle = root.querySelector(`[data-comment-action="toggle"][data-post-id="${CSS.escape(postId)}"]`);
      const postOwnerUid = toggle?.dataset.postOwner || "";
      await renderCommentList(panel, stateFor(postId), postOwnerUid, currentUser, developerUid);
      updateCounts(root, postId, updatedCount);
      showStatus(panel, "");
    } catch (error) {
      showStatus(panel, error.message, true);
    } finally {
      submit.disabled = false;
    }
  });
}
