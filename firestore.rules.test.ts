import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rules = fs.readFileSync('firestore.rules', 'utf-8');

test('firestore.rules enforces global default-deny catch-all', () => {
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('firestore.rules validates all Dirty Dozen security gates', () => {
  // 1. Shadow field protection
  assert.match(rules, /hasOnly\(/);
  // 2. Email verification gate
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  // 3. PII isolation subcollection
  assert.match(rules, /match \/private\/\{docId\}/);
  // 4. Author identity integrity
  assert.match(rules, /incoming\(\)\.authorId == request\.auth\.uid/);
  // 5. Path variable ID hardening
  assert.match(rules, /isValidId\(/);
  // 6. Master gate for conversation messages
  assert.match(rules, /isConversationParticipant\(conversationId\)/);
  // 7. Secure list queries on notifications
  assert.match(rules, /existing\(\)\.recipientId == request\.auth\.uid/);
  // 8. Admin moderation action rules
  assert.match(rules, /match \/moderationActions\/\{actionId\}/);
});
