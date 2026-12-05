import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type { MessagePermission, UserProfile } from '../types';

export interface CloudUserProfilePayload {
  username?: string;
  displayName?: string;
  bio?: string;
  location?: string;
  avatarUrl?: string;
  coverUrl?: string;
  isPrivate?: boolean;
  messagePermission?: MessagePermission;
}

export async function fetchCloudProfileForCurrentUser(): Promise<CloudUserProfilePayload | null> {
  const fbUser = auth.currentUser;
  if (!fbUser) return null;
  const path = `users/${fbUser.uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', fbUser.uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      username: typeof data.username === 'string' ? data.username : undefined,
      displayName: typeof data.displayName === 'string' ? data.displayName : undefined,
      bio: typeof data.bio === 'string' ? data.bio : undefined,
      location: typeof data.location === 'string' ? data.location : undefined,
      avatarUrl: typeof data.avatarUrl === 'string' ? data.avatarUrl : undefined,
      coverUrl: typeof data.coverUrl === 'string' ? data.coverUrl : undefined,
      isPrivate: typeof data.isPrivate === 'boolean' ? data.isPrivate : undefined,
      messagePermission:
        data.messagePermission === 'everyone' ||
        data.messagePermission === 'followers' ||
        data.messagePermission === 'nobody'
          ? data.messagePermission
          : undefined,
    };
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.GET, path);
    } catch {
      return null;
    }
    return null;
  }
}

export async function syncCurrentUserToFirestore(user: UserProfile): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) return;

  const profilePath = `users/${fbUser.uid}`;
  const privatePath = `users/${fbUser.uid}/private/account`;

  try {
    const ref = doc(db, 'users', fbUser.uid);
    const snap = await getDoc(ref);

    if (!snap.exists()) {
      await setDoc(ref, {
        uid: fbUser.uid,
        username: user.username.slice(0, 32),
        displayName: user.displayName.slice(0, 80),
        bio: (user.bio || '').slice(0, 500),
        location: (user.location || '').slice(0, 100),
        avatarUrl: (user.avatarUrl || '').slice(0, 500),
        coverUrl: (user.coverUrl || '').slice(0, 500),
        isPrivate: Boolean(user.isPrivate),
        messagePermission: user.messagePermission || 'everyone',
        followersCount: user.followersCount || 0,
        followingCount: user.followingCount || 0,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        username: user.username.slice(0, 32),
        displayName: user.displayName.slice(0, 80),
        bio: (user.bio || '').slice(0, 500),
        location: (user.location || '').slice(0, 100),
        avatarUrl: (user.avatarUrl || '').slice(0, 500),
        coverUrl: (user.coverUrl || '').slice(0, 500),
        isPrivate: Boolean(user.isPrivate),
        messagePermission: user.messagePermission || 'everyone',
        updatedAt: serverTimestamp(),
      });
    }

    const privRef = doc(db, 'users', fbUser.uid, 'private', 'account');
    const privSnap = await getDoc(privRef);
    const privPayload: Record<string, unknown> = {
      uid: fbUser.uid,
      emailVerified: Boolean(user.emailVerified || fbUser.emailVerified),
      updatedAt: serverTimestamp(),
    };
    if (user.email || fbUser.email) {
      privPayload.email = String(user.email || fbUser.email).slice(0, 200);
    }
    if (user.phone) {
      privPayload.phone = String(user.phone).slice(0, 32);
    }

    if (!privSnap.exists()) {
      await setDoc(privRef, privPayload);
    } else {
      const updatePriv: Record<string, unknown> = {
        emailVerified: privPayload.emailVerified,
        updatedAt: serverTimestamp(),
      };
      if (privPayload.email) updatePriv.email = privPayload.email;
      if (privPayload.phone) updatePriv.phone = privPayload.phone;
      await updateDoc(privRef, updatePriv);
    }
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, `${profilePath} | ${privatePath}`);
    } catch {
      // Non-blocking cloud sync fallback when offline or restricted
    }
  }
}
