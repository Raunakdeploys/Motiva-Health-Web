import { db, isDatabaseConfigured } from "./index.js";
import { users } from "./schema.js";
const memoryUsers = /* @__PURE__ */ new Map();
async function getOrCreateUser(uid, email, displayName, photoUrl) {
  if (!isDatabaseConfigured) {
    const existing = memoryUsers.get(uid);
    const user2 = {
      id: existing?.id ?? memoryUsers.size + 1,
      uid,
      email,
      displayName: displayName || null,
      photoUrl: photoUrl || null,
      createdAt: existing?.createdAt ?? /* @__PURE__ */ new Date()
    };
    memoryUsers.set(uid, user2);
    return user2;
  }
  const [user] = await db.insert(users).values({
    uid,
    email,
    displayName: displayName || null,
    photoUrl: photoUrl || null
  }).onConflictDoUpdate({
    target: users.uid,
    set: {
      email,
      displayName: displayName || null,
      photoUrl: photoUrl || null
    }
  }).returning();
  if (!user) throw new Error("User profile could not be saved.");
  return user;
}
export {
  getOrCreateUser
};
