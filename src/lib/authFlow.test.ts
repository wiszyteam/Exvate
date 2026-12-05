import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isPublicAuthEndpoint,
  resolveGatewayStage,
  sanitizeOtpChannel,
  validateSignupInput,
} from './authFlow';

test('resolveGatewayStage blocks app access until auth is checked and user is signed in', () => {
  assert.equal(
    resolveGatewayStage({
      authChecked: false,
      isAuthenticated: false,
      requestedStep: 'welcome',
      skipWelcomeParam: false,
    }),
    'loading',
  );

  assert.equal(
    resolveGatewayStage({
      authChecked: true,
      isAuthenticated: false,
      requestedStep: 'welcome',
      skipWelcomeParam: false,
    }),
    'welcome',
  );

  assert.equal(
    resolveGatewayStage({
      authChecked: true,
      isAuthenticated: false,
      requestedStep: 'auth',
      skipWelcomeParam: false,
    }),
    'auth',
  );

  assert.equal(
    resolveGatewayStage({
      authChecked: true,
      isAuthenticated: false,
      requestedStep: 'welcome',
      skipWelcomeParam: true,
    }),
    'auth',
  );

  assert.equal(
    resolveGatewayStage({
      authChecked: true,
      isAuthenticated: true,
      requestedStep: 'welcome',
      skipWelcomeParam: false,
    }),
    'app',
  );
});

test('validateSignupInput validates display name, username, email, and password strength', () => {
  assert.equal(
    validateSignupInput({
      displayName: 'Elena Park',
      username: 'elena.park',
      email: 'elena@example.com',
      password: 'Password#2026',
    }),
    null,
  );

  assert.ok(
    validateSignupInput({
      displayName: '',
      username: 'elena.park',
      email: 'elena@example.com',
      password: 'Password#2026',
    }),
  );

  assert.ok(
    validateSignupInput({
      displayName: 'Elena',
      username: 'x',
      email: 'elena@example.com',
      password: 'Password#2026',
    }),
  );

  assert.ok(
    validateSignupInput({
      displayName: 'Elena',
      username: 'elena.park',
      email: 'invalid-email',
      password: 'Password#2026',
    }),
  );

  assert.ok(
    validateSignupInput({
      displayName: 'Elena',
      username: 'elena.park',
      email: 'elena@example.com',
      password: 'short',
    }),
  );
});

test('isPublicAuthEndpoint only permits auth endpoints and excludes protected social feed endpoints', () => {
  assert.equal(isPublicAuthEndpoint('/api/auth/login'), true);
  assert.equal(isPublicAuthEndpoint('/api/auth/register'), true);
  assert.equal(isPublicAuthEndpoint('/api/auth/me'), true);
  assert.equal(isPublicAuthEndpoint('/api/auth/check-username'), true);
  assert.equal(isPublicAuthEndpoint('/api/auth/otp-stream/otp_123'), true);
  assert.equal(isPublicAuthEndpoint('/api/posts'), false);
  assert.equal(isPublicAuthEndpoint('/api/explore'), false);
  assert.equal(isPublicAuthEndpoint('/api/conversations'), false);
  assert.equal(isPublicAuthEndpoint('/api/videos'), false);
});

test('sanitizeOtpChannel supports sms, whatsapp, and call with sms default', () => {
  assert.equal(sanitizeOtpChannel('sms'), 'sms');
  assert.equal(sanitizeOtpChannel('whatsapp'), 'whatsapp');
  assert.equal(sanitizeOtpChannel('call'), 'call');
  assert.equal(sanitizeOtpChannel('carrier-pigeon'), 'sms');
  assert.equal(sanitizeOtpChannel(undefined), 'sms');
});
