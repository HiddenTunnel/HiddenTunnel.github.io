import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../index.js", import.meta.url), "utf8");
const workerModule = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
const worker = workerModule.default;
const base64Url = (value) => Buffer.from(value).toString("base64url");

async function createFirebaseToken(uid, { moderator = false } = {}) {
  const keys = await crypto.subtle.generateKey({
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256"
  }, true, ["sign", "verify"]);
  const publicJwk = await crypto.subtle.exportKey("jwk", keys.publicKey);
  publicJwk.kid = crypto.randomUUID();
  publicJwk.alg = "RS256";
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT", kid: publicJwk.kid }));
  const now = Math.floor(Date.now() / 1000);
  const claims = base64Url(JSON.stringify({
    aud: "urbannoir-13ce8",
    iss: "https://securetoken.google.com/urbannoir-13ce8",
    sub: uid,
    name: "Authenticated User",
    moderator,
    iat: now,
    auth_time: now,
    exp: now + 3600
  }));
  const signingInput = `${header}.${claims}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    keys.privateKey,
    new TextEncoder().encode(signingInput)
  );
  return {
    token: `${signingInput}.${base64Url(new Uint8Array(signature))}`,
    publicJwk
  };
}

function createDb({ comments = [], count = comments.length } = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      const call = { sql, values: [] };
      calls.push(call);
      return {
        bind(...values) {
          call.values = values;
          return {
            async all() {
              return { results: comments };
            },
            async first() {
              return { count };
            },
            async run() {
              return { success: true };
            }
          };
        }
      };
    }
  };
}

function request(path, method = "GET", body, headers = {}) {
  return new Request(`https://api.example${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...headers
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

const envFor = (COMMENTS_DB) => ({
  COMMENTS_DB,
  FIREBASE_PROJECT_ID: "urbannoir-13ce8",
  DEVELOPER_UID: "developer-1",
  POSTS_KV: {
    async get() {
      return JSON.stringify([{
        id: "post-1",
        author: "Post Author",
        publisher_uid: "owner-1",
        caption: "Test post"
      }]);
    },
    async put() {}
  }
});

test("public post listing preserves post author identity", async () => {
  const response = await worker.fetch(request("/posts"), envFor(undefined));
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.posts[0].author, "Post Author");
  assert.equal(data.posts[0].publisher_uid, "owner-1");
  assert.equal(data.posts[0].is_owner, false);
});

test("post author can manage their post and sees its existing identity fields", async () => {
  const { token, publicJwk } = await createFirebaseToken("owner-1");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ keys: [publicJwk] }), {
    headers: { "Content-Type": "application/json" }
  });

  try {
    const response = await worker.fetch(request("/posts", "GET", undefined, {
      Authorization: `Bearer ${token}`
    }), envFor(undefined));
    const data = await response.json();

    assert.equal(response.status, 200);
    assert.equal(data.posts[0].author, "Post Author");
    assert.equal(data.posts[0].publisher_uid, "owner-1");
    assert.equal(data.posts[0].is_owner, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("developer post listing includes post author identity", async () => {
  const { token, publicJwk } = await createFirebaseToken("developer-1");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ keys: [publicJwk] }), {
    headers: { "Content-Type": "application/json" }
  });

  try {
    const response = await worker.fetch(request("/posts", "GET", undefined, {
      Authorization: `Bearer ${token}`
    }), envFor(undefined));
    const data = await response.json();

    assert.equal(response.status, 200);
    assert.equal(data.posts[0].author, "Post Author");
    assert.equal(data.posts[0].publisher_uid, "owner-1");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("moderator post edits preserve post author identity", async () => {
  const { token, publicJwk } = await createFirebaseToken("moderator-1", { moderator: true });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ keys: [publicJwk] }), {
    headers: { "Content-Type": "application/json" }
  });

  try {
    const response = await worker.fetch(request("/posts/edit", "PUT", {
      postId: "post-1",
      caption: "Updated caption",
      author: "Updated author"
    }, { Authorization: `Bearer ${token}` }), envFor(undefined));
    const data = await response.json();

    assert.equal(response.status, 200);
    assert.equal(data.post.author, "Updated author");
    assert.equal(data.post.publisher_uid, "owner-1");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("post listing reports public reaction totals without exposing reactor identities", async () => {
  const { token, publicJwk } = await createFirebaseToken("reader-1");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ keys: [publicJwk] }), {
    headers: { "Content-Type": "application/json" }
  });
  const db = {
    prepare(sql) {
      return {
        bind() {
          return {
            async all() {
              if (sql.includes("post_reactions")) {
                return { results: [{ post_id: "post-1", count: 3 }] };
              }
              return { results: [] };
            }
          };
        }
      };
    }
  };

  try {
    const response = await worker.fetch(request("/posts", "GET", undefined, {
      Authorization: `Bearer ${token}`
    }), envFor(db));
    const data = await response.json();

    assert.equal(response.status, 200);
    assert.equal(data.posts[0].author, "Post Author");
    assert.equal(data.posts[0].publisher_uid, "owner-1");
    assert.equal(data.posts[0].reactions_count, 3);
    assert.equal(data.posts[0].is_reacted, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("CORS preflight allows authenticated requests and the existing post edit method", async () => {
  const response = await worker.fetch(new Request("https://api.example/posts/post-1/comments", {
    method: "OPTIONS",
    headers: {
      Origin: "https://hiddentunnel.example",
      "Access-Control-Request-Method": "PUT",
      "Access-Control-Request-Headers": "authorization,content-type"
    }
  }), envFor(createDb()));

  assert.equal(response.status, 204);
  assert.match(response.headers.get("Access-Control-Allow-Methods"), /\bPUT\b/);
  assert.match(response.headers.get("Access-Control-Allow-Headers"), /Authorization/i);
  assert.match(response.headers.get("Access-Control-Allow-Headers"), /Content-Type/i);
});

test("comment listing is public, paginated, and returns a database-derived count", async () => {
  const db = createDb({
    comments: [{
      id: "comment-1",
      post_id: "post-1",
      author_uid: "writer-1",
      author_name: "Writer",
      body: "A comment",
      created_at: 1700000000000,
      updated_at: 1700000000000
    }],
    count: 1
  });
  const response = await worker.fetch(request("/posts/post-1/comments"), envFor(db));
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.comment_count, 1);
  assert.equal(data.comments[0].text, "A comment");
  assert.equal(data.comments[0].author_name, "Anonymous");
  assert.equal(data.comments[0].author_uid, null);
  assert.equal(data.comments[0].is_author, false);
  assert.equal(db.calls.length, 2);
});

test("authenticated developer comment reads can access commenter identity", async () => {
  const { token, publicJwk } = await createFirebaseToken("developer-1");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ keys: [publicJwk] }), {
    headers: { "Content-Type": "application/json" }
  });
  const db = createDb({
    comments: [{
      id: "comment-1",
      post_id: "post-1",
      author_uid: "writer-1",
      author_name: "Writer",
      body: "A comment",
      created_at: 1700000000000,
      updated_at: 1700000000000
    }],
    count: 1
  });

  try {
    const response = await worker.fetch(request("/posts/post-1/comments", "GET", undefined, {
      Authorization: `Bearer ${token}`
    }), envFor(db));
    const data = await response.json();

    assert.equal(response.status, 200);
    assert.equal(data.comments[0].author_name, "Writer");
    assert.equal(data.comments[0].author_uid, "writer-1");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("authenticated non-developer comment reads keep other commenters anonymous", async () => {
  const { token, publicJwk } = await createFirebaseToken("reader-1");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ keys: [publicJwk] }), {
    headers: { "Content-Type": "application/json" }
  });
  const db = createDb({
    comments: [{
      id: "comment-1",
      post_id: "post-1",
      author_uid: "writer-1",
      author_name: "Writer",
      body: "A comment",
      created_at: 1700000000000,
      updated_at: 1700000000000
    }],
    count: 1
  });

  try {
    const response = await worker.fetch(request("/posts/post-1/comments", "GET", undefined, {
      Authorization: `Bearer ${token}`
    }), envFor(db));
    const data = await response.json();

    assert.equal(response.status, 200);
    assert.equal(data.comments[0].author_name, "Anonymous");
    assert.equal(data.comments[0].author_uid, null);
    assert.equal(data.comments[0].is_author, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("comment authors can manage their comments without receiving their identity fields", async () => {
  const { token, publicJwk } = await createFirebaseToken("writer-1");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ keys: [publicJwk] }), {
    headers: { "Content-Type": "application/json" }
  });
  const response = await worker.fetch(request("/posts/post-1/comments", "GET", undefined, {
    Authorization: `Bearer ${token}`
  }), envFor(createDb({
    comments: [{
      id: "comment-1",
      post_id: "post-1",
      author_uid: "writer-1",
      author_name: "Writer",
      body: "A comment",
      created_at: 1700000000000,
      updated_at: 1700000000000
    }],
    count: 1
  })));

  try {
    const data = await response.json();

    assert.equal(response.status, 200);
    assert.equal(data.comments[0].author_name, "Anonymous");
    assert.equal(data.comments[0].author_uid, null);
    assert.equal(data.comments[0].is_author, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("post reactions return totals and are idempotently added or removed", async () => {
  const { token, publicJwk } = await createFirebaseToken("writer-1");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ keys: [publicJwk] }), {
    headers: { "Content-Type": "application/json" }
  });
  const reactions = new Set();
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              if (sql.includes("COUNT(*)")) {
                return { count: [...reactions].filter((uid) => values[0] === "post-1" && uid).length };
              }
              if (sql.includes("SELECT 1 FROM post_reactions")) {
                return reactions.has(values[1]) ? { "1": 1 } : null;
              }
              return null;
            },
            async run() {
              if (sql.startsWith("INSERT INTO post_reactions")) reactions.add(values[1]);
              if (sql.startsWith("DELETE FROM post_reactions")) reactions.delete(values[1]);
              return { success: true };
            }
          };
        }
      };
    }
  };
  const env = envFor(db);

  try {
    const react = () => worker.fetch(request("/posts/post-1/reactions", "PUT", undefined, {
      Authorization: `Bearer ${token}`
    }), env);
    const added = await react();
    const addedData = await added.json();
    await react();
    const duplicateData = await (await react()).json();
    const removed = await worker.fetch(request("/posts/post-1/reactions", "DELETE", undefined, {
      Authorization: `Bearer ${token}`
    }), env);
    const removedData = await removed.json();

    assert.equal(addedData.reaction_count, 1);
    assert.equal(duplicateData.reaction_count, 1);
    assert.equal(removedData.reaction_count, 0);
    assert.equal(removedData.is_reacted, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("comment creation without a verified Firebase token is rejected before database writes", async () => {
  const db = createDb();
  const response = await worker.fetch(
    request("/posts/post-1/comments", "POST", { text: "Not authenticated", requestId: "request-12345678" }),
    envFor(db)
  );
  const data = await response.json();

  assert.equal(response.status, 401);
  assert.equal(data.success, false);
  assert.equal(db.calls.length, 0);
});

test("comment edits without a verified Firebase token are rejected", async () => {
  const db = createDb();
  const response = await worker.fetch(
    request("/posts/post-1/comments/comment-1", "PATCH", { text: "Edited" }, {
      Authorization: "Bearer not-a-valid-token"
    }),
    envFor(db)
  );

  assert.equal(response.status, 401);
  assert.equal(db.calls.length, 0);
});

test("comment reads report unavailable storage explicitly", async () => {
  const response = await worker.fetch(request("/posts/post-1/comments"), envFor(undefined));
  const data = await response.json();

  assert.equal(response.status, 503);
  assert.equal(data.success, false);
});

test("authenticated comment creation is idempotent and uses the verified Firebase identity", async () => {
  const { token, publicJwk } = await createFirebaseToken("writer-1");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    if (String(input).includes("securetoken@system.gserviceaccount.com")) {
      return new Response(JSON.stringify({ keys: [publicJwk] }), {
        headers: { "Content-Type": "application/json" }
      });
    }
    return new Response(JSON.stringify({
      fields: { fullName: { stringValue: "Firestore Full Name" } }
    }), { headers: { "Content-Type": "application/json" } });
  };

  const rows = [];
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              if (sql.includes("request_id = ?")) {
                return rows.find((row) => row.author_uid === values[0] && row.request_id === values[1]) || null;
              }
              if (sql.includes("COUNT(*) AS count")) {
                if (sql.includes("created_at >=")) return { count: 0 };
                return { count: rows.filter((row) => row.post_id === values[0]).length };
              }
              if (sql.includes("WHERE id = ?")) return rows.find((row) => row.id === values[0]) || null;
              return null;
            },
            async all() {
              return { results: rows.filter((row) => row.post_id === values[0]) };
            },
            async run() {
              rows.push({
                id: values[0],
                post_id: values[1],
                author_uid: values[2],
                author_name: values[3],
                body: values[4],
                parent_comment_id: values[5],
                request_id: values[6],
                created_at: values[7],
                updated_at: values[8]
              });
              return { success: true };
            }
          };
        }
      };
    }
  };

  try {
    const makeRequest = () => request(
      "/posts/post-1/comments",
      "POST",
      { text: "Stored once", requestId: "stable-request-1234" },
      { Authorization: `Bearer ${token}` }
    );
    const first = await worker.fetch(makeRequest(), envFor(db));
    const firstData = await first.json();
    const duplicate = await worker.fetch(makeRequest(), envFor(db));
    const duplicateData = await duplicate.json();

    assert.equal(first.status, 201);
    assert.equal(firstData.comment.author_uid, null);
    assert.equal(firstData.comment.author_name, "Anonymous");
    assert.equal(firstData.comment.is_author, true);
    assert.equal(firstData.comment.parent_comment_id, null);
    assert.equal(duplicate.status, 200);
    assert.equal(duplicateData.duplicate, true);
    assert.equal(rows.length, 1);
    assert.equal(duplicateData.comment_count, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a reply cannot target another reply", async () => {
  const { token, publicJwk } = await createFirebaseToken("writer-1");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ keys: [publicJwk] }), {
    headers: { "Content-Type": "application/json" }
  });
  const db = {
    prepare(sql) {
      return {
        bind() {
          return {
            async first() {
              if (sql.includes("parent_comment_id FROM post_comments")) {
                return { id: "reply-1", post_id: "post-1", parent_comment_id: "root-1" };
              }
              throw new Error("Nested replies must be rejected before other database queries.");
            },
            async run() {
              throw new Error("Nested replies must not be inserted.");
            }
          };
        }
      };
    }
  };

  try {
    const response = await worker.fetch(
      request("/posts/post-1/comments", "POST", {
        text: "Nested reply",
        requestId: "nested-reply-1234",
        parentCommentId: "reply-1"
      }, { Authorization: `Bearer ${token}` }),
      envFor(db)
    );
    const data = await response.json();

    assert.equal(response.status, 400);
    assert.match(data.error, /top-level comments/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("authenticated replies are stored under the requested top-level comment", async () => {
  const { token, publicJwk } = await createFirebaseToken("writer-2");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    if (String(input).includes("securetoken@system.gserviceaccount.com")) {
      return new Response(JSON.stringify({ keys: [publicJwk] }), {
        headers: { "Content-Type": "application/json" }
      });
    }
    return new Response(JSON.stringify({
      fields: { fullName: { stringValue: "Reply Author" } }
    }), { headers: { "Content-Type": "application/json" } });
  };
  let inserted;
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              if (sql.includes("parent_comment_id FROM post_comments")) {
                return { id: "root-1", post_id: "post-1", parent_comment_id: null };
              }
              if (sql.includes("request_id = ?")) return null;
              if (sql.includes("COUNT(*) AS count")) return { count: inserted ? 1 : 0 };
              if (sql.includes("WHERE id = ?")) return inserted;
              return null;
            },
            async run() {
              inserted = {
                id: values[0],
                post_id: values[1],
                author_uid: values[2],
                author_name: values[3],
                body: values[4],
                parent_comment_id: values[5],
                request_id: values[6],
                created_at: values[7],
                updated_at: values[8]
              };
              return { success: true };
            }
          };
        }
      };
    }
  };

  try {
    const response = await worker.fetch(
      request("/posts/post-1/comments", "POST", {
        text: "A reply",
        requestId: "reply-request-1234",
        parentCommentId: "root-1"
      }, { Authorization: `Bearer ${token}` }),
      envFor(db)
    );
    const data = await response.json();

    assert.equal(response.status, 201);
    assert.equal(data.comment.parent_comment_id, "root-1");
    assert.equal(inserted.parent_comment_id, "root-1");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a non-author who does not own the post cannot delete a comment", async () => {
  const { token, publicJwk } = await createFirebaseToken("intruder-1");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ keys: [publicJwk] }), {
    headers: { "Content-Type": "application/json" }
  });
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              if (sql.includes("WHERE id = ? AND post_id = ?")) {
                return {
                  id: values[0],
                  post_id: values[1],
                  author_uid: "writer-1",
                  author_name: "Writer",
                  body: "Protected comment",
                  created_at: 1700000000000,
                  updated_at: 1700000000000
                };
              }
              return null;
            },
            async run() {
              throw new Error("Unauthorized delete must not reach D1 mutation.");
            }
          };
        }
      };
    }
  };

  try {
    const response = await worker.fetch(
      request("/posts/post-1/comments/comment-1", "DELETE", undefined, {
        Authorization: `Bearer ${token}`
      }),
      envFor(db)
    );
    const data = await response.json();

    assert.equal(response.status, 403);
    assert.equal(data.success, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
