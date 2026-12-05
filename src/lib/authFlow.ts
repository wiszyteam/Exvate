export type GatewayStage = 'loading' | 'welcome' | 'auth' | 'app';

export interface GatewayResolveInput {
  authChecked: boolean;
  isAuthenticated: boolean;
  requestedStep: 'welcome' | 'auth';
  skipWelcomeParam: boolean;
}

export function resolveGatewayStage({
  authChecked,
  isAuthenticated,
  requestedStep,
  skipWelcomeParam,
}: GatewayResolveInput): GatewayStage {
  if (!authChecked) return 'loading';
  if (isAuthenticated) return 'app';
  if (skipWelcomeParam || requestedStep === 'auth') return 'auth';
  return 'welcome';
}

export function validateSignupInput(input: {
  displayName: string;
  username: string;
  email: string;
  password: string;
}): string | null {
  const displayName = input.displayName.trim();
  const username = input.username.trim().toLowerCase();
  const email = input.email.trim().toLowerCase();

  if (!displayName || displayName.length > 80) {
    return 'Display name must be 1–80 characters.';
  }
  if (!/^[a-zA-Z0-9_.]{3,32}$/.test(username)) {
    return 'Username must be 3–32 characters using letters, numbers, underscores, or dots.';
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return 'Please enter a valid email address.';
  }
  if (input.password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  return null;
}

const PUBLIC_AUTH_PATHS = new Set([
  '/api/auth/me',
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/firebase',
  '/api/auth/logout',
  '/api/auth/admin-claim-status',
  '/api/auth/admin-claim',
  '/api/auth/phone/send-otp',
  '/api/auth/phone/verify-otp',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/auth/check-username',
]);

export function isPublicAuthEndpoint(pathname: string): boolean {
  return PUBLIC_AUTH_PATHS.has(pathname) || pathname.startsWith('/api/auth/otp-stream/');
}

export type OtpChannel = 'sms' | 'whatsapp' | 'call';

export function sanitizeOtpChannel(input: unknown): OtpChannel {
  if (input === 'whatsapp' || input === 'call' || input === 'sms') {
    return input;
  }
  return 'sms';
}
