import { auth } from "../lib/firebase.js";
async function authenticatedApiFetch(input, init = {}) {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error("Sign in to continue.");
  const token = await currentUser.getIdToken();
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  return fetch(input, { ...init, headers });
}
async function fetchUserDataFromSql(idToken) {
  const res = await fetch("/api/user/data", {
    headers: {
      Authorization: `Bearer ${idToken}`
    }
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || "Failed to fetch user data from Cloud SQL");
  }
  return res.json();
}
async function savePaperToSql(idToken, paper, passages) {
  const res = await fetch("/api/user/paper", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`
    },
    body: JSON.stringify({ paper, passages })
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || "Failed to persist paper to Cloud SQL");
  }
  return res.json();
}
async function deletePaperFromSql(idToken, paperId) {
  const res = await fetch(`/api/user/paper/${encodeURIComponent(paperId)}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${idToken}`
    }
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || "Failed to delete paper from Cloud SQL");
  }
  return res.json();
}
async function saveClaimToSql(idToken, claim) {
  const res = await fetch("/api/user/claim", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`
    },
    body: JSON.stringify({ claim })
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || "Failed to persist claim to Cloud SQL");
  }
  return res.json();
}
async function deleteClaimFromSql(idToken, claimId) {
  const res = await fetch(`/api/user/claim/${encodeURIComponent(claimId)}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${idToken}`
    }
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || "Failed to delete claim from Cloud SQL");
  }
  return res.json();
}
async function saveDeliverableToSql(idToken, paperId, deliverableType, id, payload) {
  const res = await fetch("/api/user/deliverable", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`
    },
    body: JSON.stringify({ paperId, deliverableType, id, payload })
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || "Failed to persist deliverable to Cloud SQL");
  }
  return res.json();
}
async function saveScheduledPostsToSql(idToken, posts) {
  const res = await fetch("/api/user/scheduled-posts", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`
    },
    body: JSON.stringify({ posts })
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || "Failed to save the editorial plan");
  }
  return res.json();
}
async function seedDemoToSql(idToken) {
  const res = await fetch("/api/user/seed-demo", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${idToken}`
    }
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || "Failed to seed demo data into Cloud SQL");
  }
  return res.json();
}
export {
  authenticatedApiFetch,
  deleteClaimFromSql,
  deletePaperFromSql,
  fetchUserDataFromSql,
  saveClaimToSql,
  saveDeliverableToSql,
  savePaperToSql,
  saveScheduledPostsToSql,
  seedDemoToSql
};
