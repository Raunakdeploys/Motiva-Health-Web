import { db, isDatabaseConfigured } from './index.ts';
import { users } from './schema.ts';

const memoryUsers = new Map<string, {
  id: number;
  uid: string;
  email: string;
  displayName: string | null;
  photoUrl: string | null;
  createdAt: Date;
}>();

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string | null,
  photoUrl?: string | null
) {
  if (!isDatabaseConfigured) {
    const existing = memoryUsers.get(uid);
    const user = {
      id: existing?.id ?? memoryUsers.size + 1,
      uid,
      email,
      displayName: displayName || null,
      photoUrl: photoUrl || null,
      createdAt: existing?.createdAt ?? new Date(),
    };
    memoryUsers.set(uid, user);
    return user;
  }

  const [user] = await db
    .insert(users)
    .values({
      uid,
      email,
      displayName: displayName || null,
      photoUrl: photoUrl || null,
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: {
        email,
        displayName: displayName || null,
        photoUrl: photoUrl || null,
      },
    })
    .returning();

  if (!user) throw new Error('User profile could not be saved.');
  return user;
}
