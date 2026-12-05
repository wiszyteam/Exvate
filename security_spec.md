# ConnectMe Security Specification

## 1. Data Invariants
1. User public profiles (`/users/{userId}`) contain zero PII (no email, phone, or password hashes); PII is isolated in `/users/{userId}/private/{docId}` readable only by the owner or an admin.
2. Users may never self-assign elevated roles (`role`, `isAdmin`, `status: 'banned'`) during profile creation or updates; admin identity is verified via `/admins/{uid}` or verified admin email (`wiszyteam@gmail.com`).
3. Only the owner of a post, comment, video, or story (`authorId == request.auth.uid`) may edit or delete it (admins may moderate).
4. Private conversations and messages (`/conversations/{conversationId}/messages/{messageId}`) are readable and writable strictly by verified conversation participants (`/conversations/{conversationId}/participants/{request.auth.uid}`).
5. Reports (`/reports/{reportId}`) can be created by verified signed-in users (`reporterId == request.auth.uid`, `status == 'open'`), and can only be read, resolved, or dismissed by admins.
6. Notifications (`/notifications/{notificationId}`) are readable and markable as read strictly by `recipientId == request.auth.uid`.
7. All document IDs match `^[a-zA-Z0-9_\-]+$` (max 128 chars), every string has explicit `.size()` bounds, and timestamps enforce `request.time`.

## 2. Dirty Dozen Adversarial Payloads
1. **Shadow Field Injection on Profile**: `{ uid: "u1", username: "bob", displayName: "Bob", isPrivate: false, messagePermission: "everyone", status: "active", isAdmin: true, createdAt: serverTimestamp }` -> DENIED (`hasOnly` rejects `isAdmin`).
2. **Email Spoofing Admin Bypass**: `auth.token.email = "wiszyteam@gmail.com", auth.token.email_verified = false` updating another user's post -> DENIED (`email_verified == true` required).
3. **PII Leak Attempt**: User `u2` reading `/users/u1/private/info` -> DENIED (owner-only or verified admin).
4. **Author Impersonation on Post**: User `u2` creating `/posts/p1` with `authorId: "u1"` -> DENIED (`authorId == request.auth.uid`).
5. **Giant ID Poisoning**: Creating `/posts/<2000-char-id>` -> DENIED (`isValidId` rejects >128 chars).
6. **Oversized Content Payload**: Creating `/posts/p1` with `content` > 2000 chars -> DENIED (`size() <= 2000`).
7. **Blanket List Scraping on Notifications**: User `u2` listing `/notifications` where `recipientId == "u1"` -> DENIED (`resource.data.recipientId == request.auth.uid`).
8. **Private Message Eavesdropping**: User `u3` reading `/conversations/c1/messages/m1` where `u3` is not in `participants` -> DENIED (Master Gate `exists(/conversations/c1/participants/u3)`).
9. **Immutable Field Tampering**: Owner updating post `createdAt` or `authorId` -> DENIED (`incoming().authorId == existing().authorId` and `affectedKeys().hasOnly(...)`).
10. **Terminal Report Re-opening**: Non-admin updating `/reports/r1` from `status: "resolved"` back to `"open"` -> DENIED (admin-only update + terminal lock).
11. **Unverified User Write**: Unverified email user creating a post -> DENIED (`email_verified == true`).
12. **Array Type Poisoning**: Creating `/posts/p1` with `hashtags: [12345]` or 50 tags -> DENIED (size <= 10 and index 0 type check).
