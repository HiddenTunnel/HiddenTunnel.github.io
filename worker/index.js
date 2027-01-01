let firebaseJwks = null;
let firebaseJwksExpiresAt = 0;
const commentSelect = "SELECT id, post_id, author_uid, author_name, body, parent_comment_id, request_id, created_at, updated_at FROM post_comments";

const responseHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400"
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...responseHeaders, "Content-Type": "application/json; charset=utf-8" }
  });
}

function errorResponse(message, status) {
  return jsonResponse({ success: false, error: message }, status);
}

async function readJsonBody(request, maximumBytes = 16 * 1024) {
  const declaredLength = Number(request.headers.get("Content-Length") || 0);
  if (declaredLength > maximumBytes) throw new RangeError("Request body is too large.");
  const body = await request.text();
  if (new TextEncoder().encode(body).byteLength > maximumBytes) {
    throw new RangeError("Request body is too large.");
  }
  try {
    return JSON.parse(body);
  } catch {
    throw new SyntaxError("A valid JSON request body is required.");
  }
}

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

async function getFirebaseJwk(kid) {
  if (!firebaseJwks || Date.now() >= firebaseJwksExpiresAt) {
    const response = await fetch(
      "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
    );
    if (!response.ok) throw new Error("Could not retrieve Firebase signing keys.");
    const payload = await response.json();
    if (!Array.isArray(payload.keys)) throw new Error("Firebase signing keys response was invalid.");
    firebaseJwks = payload.keys;
    firebaseJwksExpiresAt = Date.now() + 50 * 60 * 1000;
  }
  return firebaseJwks.find((key) => key.kid === kid && key.alg === "RS256") || null;
}

async function verifyFirebaseToken(request, env) {
  const projectId = env.FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error("FIREBASE_PROJECT_ID is not configured.");

  const authorization = request.headers.get("Authorization") || "";
  const match = /^Bearer ([^\s]+)$/i.exec(authorization);
  if (!match) return null;

  const parts = match[1].split(".");
  if (parts.length !== 3) return null;

  let header;
  let claims;
  try {
    header = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1])));
  } catch {
    return null;
  }

  if (header.alg !== "RS256" || typeof header.kid !== "string") return null;
  const now = Math.floor(Date.now() / 1000);
  const expiration = Number(claims.exp);
  const issuedAt = Number(claims.iat);
  const authenticatedAt = Number(claims.auth_time);
  if (
    claims.aud !== projectId ||
    claims.iss !== `https://securetoken.google.com/${projectId}` ||
    typeof claims.sub !== "string" ||
    !claims.sub ||
    !Number.isFinite(expiration) || expiration <= now ||
    !Number.isFinite(issuedAt) || issuedAt > now + 60 ||
    !Number.isFinite(authenticatedAt) || authenticatedAt > now + 60
  ) return null;

  let jwk = await getFirebaseJwk(header.kid);
  if (!jwk) {
    firebaseJwks = null;
    firebaseJwksExpiresAt = 0;
    jwk = await getFirebaseJwk(header.kid);
  }
  if (!jwk) return null;

  const publicKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const validSignature = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    decodeBase64Url(parts[2]),
    signingInput
  );
  if (!validSignature) return null;

  return {
    uid: claims.sub,
    email: typeof claims.email === "string" ? claims.email : "",
    name: typeof claims.name === "string" && claims.name.trim()
      ? claims.name.trim().slice(0, 80)
      : "A member",
    idToken: match[1],
    isModerator: claims.moderator === true
  };
}

async function getProfileName(user, env) {
  try {
    const response = await fetch(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(env.FIREBASE_PROJECT_ID)}/databases/(default)/documents/users/${encodeURIComponent(user.uid)}`,
      { headers: { Authorization: `Bearer ${user.idToken}` } }
    );
    if (!response.ok) return user.name;
    const document = await response.json();
    const fields = document.fields || {};
    for (const key of ["fullName", "username", "name"]) {
      const value = fields[key]?.stringValue;
      if (typeof value === "string" && value.trim()) return value.trim().slice(0, 80);
    }
  } catch (error) {
    console.error("Could not load comment author profile:", error);
  }
  return user.name;
}

function isDeveloperUser(user, env) {
  return Boolean(user && (
    (env.DEVELOPER_UID && env.DEVELOPER_UID === user.uid) ||
    user.email.toLowerCase() === "mushfiquemonowarnamir2006@gmail.com"
  ));
}

function commentRow(row, viewer, developer = false, postOwnerUid = "") {
  return {
    id: row.id,
    post_id: row.post_id,
    author_uid: developer ? row.author_uid : null,
    author_name: developer ? row.author_name : "Anonymous",
    is_author: viewer?.uid === row.author_uid,
    is_post_owner: viewer?.uid === postOwnerUid,
    text: row.body,
    parent_comment_id: row.parent_comment_id || null,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

async function reactionCount(env, postId) {
  const result = await env.COMMENTS_DB
    .prepare("SELECT COUNT(*) AS count FROM post_reactions WHERE post_id = ?")
    .bind(postId)
    .first();
  return Number(result?.count || 0);
}

async function findPost(env, postId) {
  if (!env.POSTS_KV) throw new Error("Posts storage is unavailable.");
  const serialized = await env.POSTS_KV.get("all_posts");
  const posts = serialized ? JSON.parse(serialized) : [];
  return posts.find((post) => String(post.id) === postId) || null;
}

async function commentCount(env, postId) {
  const result = await env.COMMENTS_DB
    .prepare("SELECT COUNT(*) AS count FROM post_comments WHERE post_id = ?")
    .bind(postId)
    .first();
  return Number(result?.count || 0);
}

async function handleCommentRoute(request, env, url, pathname) {
  if (!env.COMMENTS_DB) return errorResponse("Comments storage is not configured.", 503);

  const match = /^\/posts\/([^/]+)\/comments(?:\/([^/]+))?$/.exec(pathname);
  if (!match) return null;

  let postId;
  let commentId;
  try {
    postId = decodeURIComponent(match[1]);
    commentId = match[2] ? decodeURIComponent(match[2]) : null;
  } catch {
    return errorResponse("Invalid post or comment ID.", 400);
  }
  if (!postId || postId.length > 200 || (commentId && commentId.length > 200)) {
    return errorResponse("Invalid post or comment ID.", 400);
  }

  let post;
  try {
    post = await findPost(env, postId);
  } catch (error) {
    console.error("Could not read post for comments:", error);
    return errorResponse("Post storage is unavailable.", 503);
  }
  if (!post) return errorResponse("Post not found.", 404);

  if (request.method === "GET" && !commentId) {
    let viewer = null;
    if (request.headers.has("Authorization")) {
      try {
        viewer = await verifyFirebaseToken(request, env);
      } catch (error) {
        console.error("Firebase token verification failed for comment read:", error);
        return errorResponse("Authentication verification is unavailable.", 503);
      }
      if (!viewer) return errorResponse("Invalid Firebase ID token.", 401);
    }
    const developer = isDeveloperUser(viewer, env);
    const requestedLimit = Number.parseInt(url.searchParams.get("limit") || "20", 10);
    const limit = Number.isFinite(requestedLimit) ? Math.min(50, Math.max(1, requestedLimit)) : 20;
    let cursor = null;
    const encodedCursor = url.searchParams.get("cursor");
    if (encodedCursor) {
      try {
        const parsed = JSON.parse(new TextDecoder().decode(decodeBase64Url(encodedCursor)));
        if (Number.isSafeInteger(parsed.createdAt) && typeof parsed.id === "string") cursor = parsed;
      } catch {
        return errorResponse("Invalid comments cursor.", 400);
      }
    }

    const query = cursor
      ? env.COMMENTS_DB.prepare(
          `${commentSelect} WHERE post_id = ? AND (created_at < ? OR (created_at = ? AND id < ?)) ORDER BY created_at DESC, id DESC LIMIT ?`
        ).bind(postId, cursor.createdAt, cursor.createdAt, cursor.id, limit + 1)
      : env.COMMENTS_DB.prepare(
          `${commentSelect} WHERE post_id = ? ORDER BY created_at DESC, id DESC LIMIT ?`
        ).bind(postId, limit + 1);
    const result = await query.all();
    const hasMore = result.results.length > limit;
    const rows = result.results.slice(0, limit);
    const last = rows[rows.length - 1];
    const nextCursor = hasMore && last
      ? btoa(JSON.stringify({ createdAt: last.created_at, id: last.id }))
          .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")
      : null;
    return jsonResponse({
      success: true,
      comments: rows.map((row) => commentRow(row, viewer, developer, post.publisher_uid || "")),
      comment_count: await commentCount(env, postId),
      has_more: hasMore,
      next_cursor: nextCursor
    });
  }

  let user;
  try {
    user = await verifyFirebaseToken(request, env);
  } catch (error) {
    console.error("Firebase token verification failed:", error);
    return errorResponse("Authentication verification is unavailable.", 503);
  }
  if (!user) return errorResponse("Sign in to manage comments.", 401);

  if (request.method === "POST" && !commentId) {
    let payload;
    try {
      payload = await readJsonBody(request);
    } catch (error) {
      return errorResponse(error.message, error instanceof RangeError ? 413 : 400);
    }
    const text = typeof payload.text === "string" ? payload.text.trim() : "";
    const requestId = typeof payload.requestId === "string" ? payload.requestId : "";
    const parentCommentId = payload.parentCommentId == null ? null : payload.parentCommentId;
    if (!text || [...text].length > 2000) {
      return errorResponse("Comments must be between 1 and 2000 characters.", 400);
    }
    if (parentCommentId !== null && (
      typeof parentCommentId !== "string" || !parentCommentId || parentCommentId.length > 200
    )) {
      return errorResponse("Invalid parent comment ID.", 400);
    }
    if (!/^[a-zA-Z0-9_-]{8,128}$/.test(requestId)) {
      return errorResponse("A valid unique requestId is required.", 400);
    }

    if (parentCommentId) {
      const parent = await env.COMMENTS_DB.prepare(
        "SELECT id, post_id, parent_comment_id FROM post_comments WHERE id = ? AND post_id = ?"
      ).bind(parentCommentId, postId).first();
      if (!parent) return errorResponse("Parent comment not found.", 404);
      if (parent.parent_comment_id) return errorResponse("Replies can only be made to top-level comments.", 400);
    }

    const prior = await env.COMMENTS_DB.prepare(
      `${commentSelect} WHERE author_uid = ? AND request_id = ?`
    ).bind(user.uid, requestId).first();
    if (prior) {
      if (prior.post_id !== postId) return errorResponse("This requestId was already used for another post.", 409);
      return jsonResponse({
        success: true,
        duplicate: true,
        comment: commentRow(prior, user, isDeveloperUser(user, env), post.publisher_uid || ""),
        comment_count: await commentCount(env, postId)
      });
    }

    const recent = await env.COMMENTS_DB.prepare(
      "SELECT COUNT(*) AS count FROM post_comments WHERE author_uid = ? AND created_at >= ?"
    ).bind(user.uid, Date.now() - 60_000).first();
    if (Number(recent?.count || 0) >= 20) {
      return errorResponse("You are commenting too quickly. Try again shortly.", 429);
    }

    const authorName = await getProfileName(user, env);
    const now = Date.now();
    const id = crypto.randomUUID();
    try {
      await env.COMMENTS_DB.prepare(
        "INSERT INTO post_comments (id, post_id, author_uid, author_name, body, parent_comment_id, request_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(id, postId, user.uid, authorName, text, parentCommentId, requestId, now, now).run();
    } catch (error) {
      const duplicate = await env.COMMENTS_DB.prepare(
        `${commentSelect} WHERE author_uid = ? AND request_id = ?`
      ).bind(user.uid, requestId).first();
      if (!duplicate) throw error;
      if (duplicate.post_id !== postId) return errorResponse("This requestId was already used for another post.", 409);
      return jsonResponse({
        success: true,
        duplicate: true,
        comment: commentRow(duplicate, user, isDeveloperUser(user, env), post.publisher_uid || ""),
        comment_count: await commentCount(env, postId)
      });
    }

    const created = await env.COMMENTS_DB.prepare(
      `${commentSelect} WHERE id = ?`
    ).bind(id).first();
    return jsonResponse({
      success: true,
      comment: commentRow(created, user, isDeveloperUser(user, env), post.publisher_uid || ""),
      comment_count: await commentCount(env, postId)
    }, 201);
  }

  if (!commentId || (request.method !== "PATCH" && request.method !== "DELETE")) {
    return errorResponse("Endpoint or method not found.", 404);
  }

  const existing = await env.COMMENTS_DB.prepare(
    `${commentSelect} WHERE id = ? AND post_id = ?`
  ).bind(commentId, postId).first();
  if (!existing) return errorResponse("Comment not found.", 404);

  const isAuthor = existing.author_uid === user.uid;
  const isPostOwner = Boolean(post.publisher_uid) && post.publisher_uid === user.uid;
  const isDeveloper = Boolean(env.DEVELOPER_UID) && env.DEVELOPER_UID === user.uid;
  if (request.method === "PATCH") {
    if (!isAuthor) return errorResponse("Only the comment author can edit this comment.", 403);
    let payload;
    try {
      payload = await readJsonBody(request);
    } catch (error) {
      return errorResponse(error.message, error instanceof RangeError ? 413 : 400);
    }
    const text = typeof payload.text === "string" ? payload.text.trim() : "";
    if (!text || [...text].length > 2000) {
      return errorResponse("Comments must be between 1 and 2000 characters.", 400);
    }
    const now = Date.now();
    await env.COMMENTS_DB.prepare(
      "UPDATE post_comments SET body = ?, updated_at = ? WHERE id = ? AND post_id = ? AND author_uid = ?"
    ).bind(text, now, commentId, postId, user.uid).run();
    const updated = await env.COMMENTS_DB.prepare(
      `${commentSelect} WHERE id = ?`
    ).bind(commentId).first();
    return jsonResponse({
      success: true,
      comment: commentRow(updated, user, isDeveloperUser(user, env), post.publisher_uid || ""),
      comment_count: await commentCount(env, postId)
    });
  }

  if (!isAuthor && !isPostOwner && !isDeveloper && !user.isModerator) {
    return errorResponse("You are not allowed to delete this comment.", 403);
  }
  await env.COMMENTS_DB.batch([
    env.COMMENTS_DB.prepare(
      "UPDATE post_comments SET parent_comment_id = NULL WHERE post_id = ? AND parent_comment_id = ?"
    ).bind(postId, commentId),
    env.COMMENTS_DB.prepare(
      "DELETE FROM post_comments WHERE id = ? AND post_id = ?"
    ).bind(commentId, postId)
  ]);
  return jsonResponse({
    success: true,
    comment_count: await commentCount(env, postId)
  });
}

async function handleReactionRoute(request, env, pathname) {
  if (!env.COMMENTS_DB) return errorResponse("Reactions storage is not configured.", 503);

  const match = /^\/posts\/([^/]+)\/reactions$/.exec(pathname);
  if (!match) return null;

  let postId;
  try {
    postId = decodeURIComponent(match[1]);
  } catch {
    return errorResponse("Invalid post ID.", 400);
  }
  if (!postId || postId.length > 200) return errorResponse("Invalid post ID.", 400);

  let post;
  try {
    post = await findPost(env, postId);
  } catch (error) {
    console.error("Could not read post for reactions:", error);
    return errorResponse("Post storage is unavailable.", 503);
  }
  if (!post) return errorResponse("Post not found.", 404);

  let user = null;
  if (request.headers.has("Authorization")) {
    try {
      user = await verifyFirebaseToken(request, env);
    } catch (error) {
      console.error("Firebase token verification failed for reaction:", error);
      return errorResponse("Authentication verification is unavailable.", 503);
    }
    if (!user) return errorResponse("Invalid Firebase ID token.", 401);
  }

  if (request.method === "GET") {
    const existing = user
      ? await env.COMMENTS_DB.prepare(
          "SELECT 1 FROM post_reactions WHERE post_id = ? AND author_uid = ?"
        ).bind(postId, user.uid).first()
      : null;
    return jsonResponse({
      success: true,
      reaction_count: await reactionCount(env, postId),
      is_reacted: Boolean(existing)
    });
  }

  if (request.method !== "PUT" && request.method !== "DELETE") {
    return errorResponse("Endpoint or method not found.", 404);
  }
  if (!user) return errorResponse("Sign in to react to posts.", 401);

  if (request.method === "PUT") {
    await env.COMMENTS_DB.prepare(
      "INSERT INTO post_reactions (post_id, author_uid, created_at) VALUES (?, ?, ?) ON CONFLICT(post_id, author_uid) DO NOTHING"
    ).bind(postId, user.uid, Date.now()).run();
  } else {
    await env.COMMENTS_DB.prepare(
      "DELETE FROM post_reactions WHERE post_id = ? AND author_uid = ?"
    ).bind(postId, user.uid).run();
  }

  return jsonResponse({
    success: true,
    reaction_count: await reactionCount(env, postId),
    is_reacted: request.method === "PUT"
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/$/, "") || "/";

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: responseHeaders });
    }
    if (pathname.startsWith("/posts/") && pathname.includes("/comments")) {
      try {
        const response = await handleCommentRoute(request, env, url, pathname);
        if (response) return response;
      } catch (error) {
        console.error("Comment request failed:", error);
        return errorResponse("Could not process comment request.", 500);
      }
    }
    if (pathname.startsWith("/posts/") && pathname.includes("/reactions")) {
      try {
        const response = await handleReactionRoute(request, env, pathname);
        if (response) return response;
      } catch (error) {
        console.error("Reaction request failed:", error);
        return errorResponse("Could not process reaction request.", 500);
      }
    }

    if (request.method === "GET" && pathname === "/") {
      return jsonResponse({
        status: "online",
        message: "Urban Noir API Worker is active.",
        endpoints: [
          "/posts",
          "/posts/:postId/comments",
          "/posts/:postId/reactions",
          "/image",
          "/document",
          "POST /download",
          "DELETE /posts"
        ]
      });
    }

    if (request.method === "GET" && pathname === "/posts") {
      try {
        let viewer = null;
        if (request.headers.has("Authorization")) {
          try {
            viewer = await verifyFirebaseToken(request, env);
          } catch (error) {
            console.error("Firebase token verification failed for post list:", error);
            return errorResponse("Authentication verification is unavailable.", 503);
          }
          if (!viewer) return errorResponse("Invalid Firebase ID token.", 401);
        }
        const developer = isDeveloperUser(viewer, env);
        const requestedLimit = Number.parseInt(url.searchParams.get("limit") || "12", 10);
        const requestedOffset = Number.parseInt(url.searchParams.get("offset") || "0", 10);
        const limit = Number.isFinite(requestedLimit) ? Math.min(100, Math.max(1, requestedLimit)) : 12;
        const offset = Number.isFinite(requestedOffset) ? Math.max(0, requestedOffset) : 0;
        const serialized = env.POSTS_KV ? await env.POSTS_KV.get("all_posts") : null;
        const postsList = serialized ? JSON.parse(serialized) : [];
        const posts = postsList.slice(offset, offset + limit).map((post) => ({
          ...post,
          is_owner: Boolean(viewer && post.publisher_uid === viewer.uid)
        }));
        if (env.COMMENTS_DB && posts.length) {
          const placeholders = posts.map(() => "?").join(",");
          const counts = await env.COMMENTS_DB.prepare(
            `SELECT post_id, COUNT(*) AS count FROM post_comments WHERE post_id IN (${placeholders}) GROUP BY post_id`
          ).bind(...posts.map((post) => String(post.id))).all();
          const countMap = new Map(counts.results.map((row) => [row.post_id, Number(row.count)]));
          posts.forEach((post) => { post.comments_count = countMap.get(String(post.id)) || 0; });
          const reactions = await env.COMMENTS_DB.prepare(
            `SELECT post_id, COUNT(*) AS count FROM post_reactions WHERE post_id IN (${placeholders}) GROUP BY post_id`
          ).bind(...posts.map((post) => String(post.id))).all();
          const reactionCountMap = new Map(reactions.results.map((row) => [row.post_id, Number(row.count)]));
          posts.forEach((post) => { post.reactions_count = reactionCountMap.get(String(post.id)) || 0; });
          if (viewer) {
            const ownReactions = await env.COMMENTS_DB.prepare(
              `SELECT post_id FROM post_reactions WHERE author_uid = ? AND post_id IN (${placeholders})`
            ).bind(viewer.uid, ...posts.map((post) => String(post.id))).all();
            const reactedPostIds = new Set(ownReactions.results.map((row) => row.post_id));
            posts.forEach((post) => { post.is_reacted = reactedPostIds.has(String(post.id)); });
          }
        }
        return jsonResponse({
          success: true,
          posts,
          has_more: offset + limit < postsList.length,
          total: postsList.length
        });
      } catch (error) {
        console.error("Could not load posts:", error);
        return errorResponse("Could not load posts.", 500);
      }
    }

    if (request.method === "GET" && pathname === "/image") {
      const fileId = url.searchParams.get("file_id");
      if (!fileId) return new Response("Missing file_id parameter", { status: 400, headers: responseHeaders });
      if (!env.BOT_TOKEN) return new Response("File storage is unavailable", { status: 503, headers: responseHeaders });
      try {
        const fileInfoRes = await fetch(
          `https://api.telegram.org/bot${env.BOT_TOKEN}/getFile?file_id=${encodeURIComponent(fileId)}`
        );
        const fileInfo = await fileInfoRes.json();
        if (!fileInfo.ok) return new Response("File not found on Telegram", { status: 404, headers: responseHeaders });
        const imageRes = await fetch(`https://api.telegram.org/file/bot${env.BOT_TOKEN}/${fileInfo.result.file_path}`);
        const headers = new Headers(imageRes.headers);
        Object.entries(responseHeaders).forEach(([key, value]) => headers.set(key, value));
        headers.set("Cache-Control", "public, max-age=86400");
        return new Response(imageRes.body, { status: imageRes.status, headers });
      } catch (error) {
        console.error("Could not fetch image:", error);
        return new Response("Error fetching image", { status: 500, headers: responseHeaders });
      }
    }

    if (request.method === "GET" && pathname === "/document") {
      const docId = url.searchParams.get("doc_id");
      const filename = (url.searchParams.get("filename") || "document.pdf").replace(/[\r\n"]/g, "_");
      if (!docId) return new Response("Missing doc_id parameter", { status: 400, headers: responseHeaders });
      if (!env.BOT_TOKEN) return new Response("File storage is unavailable", { status: 503, headers: responseHeaders });
      try {
        const fileInfoRes = await fetch(
          `https://api.telegram.org/bot${env.BOT_TOKEN}/getFile?file_id=${encodeURIComponent(docId)}`
        );
        const fileInfo = await fileInfoRes.json();
        if (!fileInfo.ok) return new Response("Document not found on Telegram", { status: 404, headers: responseHeaders });
        const docRes = await fetch(`https://api.telegram.org/file/bot${env.BOT_TOKEN}/${fileInfo.result.file_path}`);
        const headers = new Headers(docRes.headers);
        Object.entries(responseHeaders).forEach(([key, value]) => headers.set(key, value));
        headers.set("Content-Disposition", `attachment; filename="${encodeURIComponent(filename)}"`);
        return new Response(docRes.body, { status: docRes.status, headers });
      } catch (error) {
        console.error("Could not fetch document:", error);
        return new Response("Error fetching document", { status: 500, headers: responseHeaders });
      }
    }

    if (request.method === "POST" && pathname === "/download") {
      try {
        const payload = await request.json();
        if (!payload.postId) return errorResponse("Missing postId.", 400);
        if (env.POSTS_KV) {
          const serialized = await env.POSTS_KV.get("all_posts");
          const posts = serialized ? JSON.parse(serialized) : [];
          const index = posts.findIndex((post) => String(post.id) === String(payload.postId));
          if (index >= 0) {
            posts[index].downloads = (posts[index].downloads || 0) + 1;
            await env.POSTS_KV.put("all_posts", JSON.stringify(posts));
          }
        }
        return jsonResponse({ success: true });
      } catch (error) {
        console.error("Could not track download:", error);
        return errorResponse("Could not track download.", 500);
      }
    }

    if (request.method === "POST" && pathname === "/posts") {
      let user;
      try {
        user = await verifyFirebaseToken(request, env);
      } catch (error) {
        console.error("Firebase token verification failed:", error);
        return errorResponse("Authentication verification is unavailable.", 503);
      }
      if (!user) return errorResponse("Sign in to publish posts.", 401);
      if (!env.POSTS_KV || !env.BOT_TOKEN || !env.CHANNEL_ID) {
        return errorResponse("Post publishing is not configured.", 503);
      }

      try {
        const formData = await request.formData();
        const photo = formData.get("photo");
        const document = formData.get("document");
        const caption = String(formData.get("caption") || "").slice(0, 10000);
        let photoResult = null;
        let docResult = null;
        let fileId = null;
        let docId = null;
        let docName = null;

        if (photo instanceof File && photo.size) {
          const photoPayload = new FormData();
          photoPayload.append("chat_id", env.CHANNEL_ID);
          photoPayload.append("photo", photo);
          if (caption) photoPayload.append("caption", caption);
          const photoRes = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendPhoto`, {
            method: "POST",
            body: photoPayload
          });
          photoResult = await photoRes.json();
          if (!photoRes.ok || !photoResult.ok || !photoResult.result?.photo?.length) {
            throw new Error(photoResult.description || "Photo upload failed.");
          }
          const photos = photoResult.result.photo;
          fileId = photos[photos.length - 1].file_id;
        }

        if (document instanceof File && document.size) {
          docName = document.name.slice(0, 180);
          const docPayload = new FormData();
          docPayload.append("chat_id", env.CHANNEL_ID);
          docPayload.append("document", document);
          if (!photo && caption) docPayload.append("caption", caption);
          const docRes = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendDocument`, {
            method: "POST",
            body: docPayload
          });
          docResult = await docRes.json();
          if (!docRes.ok || !docResult.ok || !docResult.result?.document) {
            throw new Error(docResult.description || "Document upload failed.");
          }
          docId = docResult.result.document.file_id;
        }

        const now = Math.floor(Date.now() / 1000);
        const newPost = {
          id: crypto.randomUUID(),
          caption,
          author: String(formData.get("author") || user.name).slice(0, 80),
          tags: String(formData.get("tags") || "").slice(0, 500),
          category: String(formData.get("category") || "Social").slice(0, 80),
          file_id: fileId,
          doc_id: docId,
          doc_name: docName,
          publisher_uid: user.uid,
          downloads: 0,
          date: now,
          created_at: new Date(now * 1000).toISOString()
        };
        const serialized = await env.POSTS_KV.get("all_posts");
        const posts = serialized ? JSON.parse(serialized) : [];
        posts.unshift(newPost);
        await env.POSTS_KV.put("all_posts", JSON.stringify(posts));
        return jsonResponse({ success: true, photoResponse: photoResult, docResponse: docResult, post: newPost });
      } catch (error) {
        console.error("Could not publish post:", error);
        return errorResponse(error.message || "Could not publish post.", 500);
      }
    }

    if (request.method === "PUT" && pathname === "/posts/edit") {
      let user;
      try {
        user = await verifyFirebaseToken(request, env);
      } catch (error) {
        console.error("Firebase token verification failed:", error);
        return errorResponse("Authentication verification is unavailable.", 503);
      }
      if (!user) return errorResponse("Sign in to edit posts.", 401);
      const isDeveloper = Boolean(env.DEVELOPER_UID) && env.DEVELOPER_UID === user.uid;
      if (!isDeveloper && !user.isModerator) return errorResponse("Only moderators can edit posts.", 403);
      if (!env.POSTS_KV) return errorResponse("Posts storage is unavailable.", 503);

      try {
        const payload = await request.json();
        const postId = String(payload.postId || "");
        const caption = typeof payload.caption === "string" ? payload.caption.trim().slice(0, 10000) : null;
        const author = typeof payload.author === "string" ? payload.author.trim().slice(0, 80) : null;
        if (!postId || caption === null || author === null) {
          return errorResponse("postId, caption, and author are required.", 400);
        }
        const serialized = await env.POSTS_KV.get("all_posts");
        const posts = serialized ? JSON.parse(serialized) : [];
        const post = posts.find((entry) => String(entry.id) === postId);
        if (!post) return errorResponse("Post not found.", 404);
        post.caption = caption;
        post.author = author;
        await env.POSTS_KV.put("all_posts", JSON.stringify(posts));
        return jsonResponse({ success: true, post });
      } catch (error) {
        console.error("Could not edit post:", error);
        return errorResponse("Could not edit post.", 500);
      }
    }

    if (request.method === "DELETE" && pathname === "/posts") {
      let user;
      try {
        user = await verifyFirebaseToken(request, env);
      } catch (error) {
        console.error("Firebase token verification failed:", error);
        return errorResponse("Authentication verification is unavailable.", 503);
      }
      if (!user) return errorResponse("Sign in to delete posts.", 401);
      if (!env.POSTS_KV) return errorResponse("Posts storage is unavailable.", 503);

      try {
        const payload = await request.json();
        const postId = String(payload.postId || "");
        if (!postId) return errorResponse("Missing postId.", 400);
        const serialized = await env.POSTS_KV.get("all_posts");
        let posts = serialized ? JSON.parse(serialized) : [];
        const post = posts.find((entry) => String(entry.id) === postId);
        if (!post) return errorResponse("Post not found.", 404);
        const isOwner = post.publisher_uid === user.uid;
        const isDeveloper = Boolean(env.DEVELOPER_UID) && env.DEVELOPER_UID === user.uid;
        if (!isOwner && !isDeveloper && !user.isModerator) return errorResponse("You are not allowed to delete this post.", 403);
        posts = posts.filter((entry) => String(entry.id) !== postId);
        await env.POSTS_KV.put("all_posts", JSON.stringify(posts));
        return jsonResponse({ success: true, message: "Post deleted." });
      } catch (error) {
        console.error("Could not delete post:", error);
        return errorResponse("Could not delete post.", 500);
      }
    }

    return errorResponse("Endpoint or method not found.", 404);
  }
};
