import React, { useEffect, useRef, useState } from 'react';
import { getRedirectResult, signInWithPopup, signInWithRedirect } from 'firebase/auth';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Mail,
  Phone,
  Lock,
  User,
  Shield,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  Sparkles,
  MessageSquare,
  MessageCircle,
  PhoneCall,
  Radio,
} from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { apiFetch, setAuthToken } from '../lib/api';
import { validateSignupInput, type OtpChannel } from '../lib/authFlow';
import { fetchCloudProfileForCurrentUser, syncCurrentUserToFirestore } from '../lib/firebaseSync';
import type { UserProfile } from '../types';

export type AuthMode =
  | 'login'
  | 'register'
  | 'verify_email'
  | 'phone'
  | 'forgot'
  | 'admin_claim';

export interface AuthPanelProps {
  initialMode?: AuthMode;
  deferVerifyTransition?: boolean;
  onDismiss?: () => void;
  onSuccess: (user: UserProfile, token: string, message?: string) => void;
}

interface OtpLiveStatus {
  status: 'queued' | 'dispatching' | 'delivered' | 'failed';
  deliveryMode: 'live_carrier' | 'realtime_preview';
  message: string;
}

export const AuthPanel: React.FC<AuthPanelProps> = ({
  initialMode = 'login',
  deferVerifyTransition = false,
  onDismiss,
  onSuccess,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  // Pending registered user when user stays on verify_email before entering app
  const [pendingUser, setPendingUser] = useState<UserProfile | null>(null);
  const [pendingToken, setPendingToken] = useState<string>('');

  // Login fields
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  // Register fields + real-time username availability
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<{
    checking: boolean;
    available?: boolean;
    reason?: string;
  }>({ checking: false });
  const [regPassword, setRegPassword] = useState('');
  const [verifyCode, setVerifyCode] = useState('');
  const [codeHint, setCodeHint] = useState<string | null>(null);

  // Phone OTP fields (SIM SMS, WhatsApp, Voice Call + SSE real-time stream)
  const [phone, setPhone] = useState('+14155550199');
  const [otpChannel, setOtpChannel] = useState<OtpChannel>('sms');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [phoneName, setPhoneName] = useState('');
  const [phoneUsername, setPhoneUsername] = useState('');
  const [otpLiveStatus, setOtpLiveStatus] = useState<OtpLiveStatus | null>(null);
  const [otpSecondsLeft, setOtpSecondsLeft] = useState<number>(0);
  const eventSourceRef = useRef<EventSource | null>(null);

  // Forgot password fields
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetSent, setResetSent] = useState(false);
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Admin claim
  const [adminClaimed, setAdminClaimed] = useState<boolean>(false);
  const [adminEmail, setAdminEmail] = useState('wiszyteam@gmail.com');
  const [adminPassword, setAdminPassword] = useState('');

  useEffect(() => {
    setMode(initialMode);
    setError(null);
    setInfo(null);
    apiFetch<{ claimed: boolean }>('/api/auth/admin-claim-status')
      .then((res) => setAdminClaimed(res.claimed))
      .catch(() => {});
  }, [initialMode]);

  // Complete any redirect-based Google Sign-In automatically on mount
  useEffect(() => {
    let active = true;
    getRedirectResult(auth)
      .then(async (cred) => {
        if (!active || !cred?.user) return;
        setLoading(true);
        const idToken = await cred.user.getIdToken();
        const cloudProfile = await fetchCloudProfileForCurrentUser();
        const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/firebase', {
          method: 'POST',
          body: JSON.stringify({ idToken, cloudProfile }),
        });
        if (!active) return;
        setAuthToken(data.token);
        void syncCurrentUserToFirestore(data.user);
        onSuccess(data.user, data.token, `Welcome, ${data.user.displayName}`);
        onDismiss?.();
      })
      .catch(() => {
        // Ignore if no redirect was pending
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Real-time username availability check on Sign Up
  useEffect(() => {
    const clean = username.trim().toLowerCase();
    if (mode !== 'register' || !clean) {
      setUsernameStatus({ checking: false });
      return;
    }
    setUsernameStatus({ checking: true });
    const timer = setTimeout(() => {
      apiFetch<{ available: boolean; reason?: string }>(
        `/api/auth/check-username?username=${encodeURIComponent(clean)}`,
      )
        .then((res) =>
          setUsernameStatus({ checking: false, available: res.available, reason: res.reason }),
        )
        .catch(() => setUsernameStatus({ checking: false }));
    }, 240);
    return () => clearTimeout(timer);
  }, [username, mode]);

  // Real-time OTP countdown timer
  useEffect(() => {
    if (!otpSent || otpSecondsLeft <= 0) return;
    const id = setInterval(() => {
      setOtpSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [otpSent, otpSecondsLeft]);

  // Cleanup SSE stream on unmount
  useEffect(() => {
    return () => {
      eventSourceRef.current?.close();
    };
  }, []);

  function startOtpStream(requestId: string) {
    eventSourceRef.current?.close();
    if (typeof EventSource === 'undefined') return;
    const es = new EventSource(`/api/auth/otp-stream/${encodeURIComponent(requestId)}`);
    eventSourceRef.current = es;
    es.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data) as OtpLiveStatus;
        setOtpLiveStatus(parsed);
        if (parsed.status === 'delivered' || parsed.status === 'failed') {
          es.close();
        }
      } catch {
        // ignore malformed chunk
      }
    };
    es.onerror = () => {
      es.close();
    };
  }

  async function exchangeFirebaseUserToken() {
    const fbUser = auth.currentUser;
    if (!fbUser) throw new Error('Google authentication did not return a user.');
    const idToken = await fbUser.getIdToken(true);
    const cloudProfile = await fetchCloudProfileForCurrentUser();
    const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/firebase', {
      method: 'POST',
      body: JSON.stringify({ idToken, cloudProfile }),
    });
    setAuthToken(data.token);
    void syncCurrentUserToFirestore(data.user);
    onSuccess(data.user, data.token, `Welcome, ${data.user.displayName}`);
    onDismiss?.();
  }

  async function handleGoogleSignIn() {
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
      await exchangeFirebaseUserToken();
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/popup-blocked') {
        try {
          setInfo('Popup was blocked — switching to Google redirect sign-in...');
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr: any) {
          setError(redirectErr?.message || 'Google sign-in popup was blocked.');
        }
      } else if (code === 'auth/popup-closed-by-user') {
        setError('Google sign-in window was closed before completing.');
      } else if (code === 'auth/unauthorized-domain') {
        setError(
          `Google Sign-In is not yet authorized for ${window.location.hostname}. Authorize this domain in Firebase Auth settings, or sign in with Email or SIM OTP.`,
        );
      } else {
        setError(err?.message || 'Google sign-in could not be completed.');
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      setAuthToken(data.token);
      onSuccess(data.user, data.token, `Signed in as @${data.user.username}`);
      onDismiss?.();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const validationError = validateSignupInput({
      displayName,
      username,
      email,
      password: regPassword,
    });
    if (validationError) {
      setError(validationError);
      return;
    }
    if (usernameStatus.available === false) {
      setError(usernameStatus.reason || 'That username is not available.');
      return;
    }

    setLoading(true);
    try {
      const data = await apiFetch<{
        token: string;
        user: UserProfile;
        verificationHint?: string;
        message?: string;
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password: regPassword,
          displayName,
          username,
        }),
      });
      setAuthToken(data.token);
      setCodeHint(data.verificationHint || null);
      setInfo(data.message || 'Verification code sent.');
      if (deferVerifyTransition) {
        setPendingUser(data.user);
        setPendingToken(data.token);
        setMode('verify_email');
      } else {
        onSuccess(data.user, data.token);
        setMode('verify_email');
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<{ user: UserProfile }>('/api/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ code: verifyCode }),
      });
      onSuccess(data.user, pendingToken, 'Email verified. Welcome to ConnectMe!');
      onDismiss?.();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function handleVerifyLater() {
    if (pendingUser) {
      onSuccess(pendingUser, pendingToken, `Welcome to ConnectMe, ${pendingUser.displayName}`);
    }
    onDismiss?.();
  }

  async function handleResendEmailCode() {
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<{ verificationHint?: string; message: string }>(
        '/api/auth/resend-verification',
        { method: 'POST' },
      );
      setCodeHint(data.verificationHint || null);
      setInfo(data.message);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function dispatchOtpRequest(channelOverride?: OtpChannel) {
    const selectedChannel = channelOverride || otpChannel;
    if (channelOverride) setOtpChannel(channelOverride);
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const data = await apiFetch<{
        requestId: string;
        phone: string;
        channel: OtpChannel;
        deliveryMode: 'live_carrier' | 'realtime_preview';
        otpHint?: string;
        message: string;
      }>('/api/auth/phone/send-otp', {
        method: 'POST',
        body: JSON.stringify({ phone, channel: selectedChannel }),
      });
      setPhone(data.phone);
      setOtpSent(true);
      setOtpSecondsLeft(600);
      setCodeHint(data.otpHint || null);
      setInfo(data.message);
      setOtpLiveStatus({
        status: 'queued',
        deliveryMode: data.deliveryMode,
        message: data.message,
      });
      startOtpStream(data.requestId);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleSendPhoneOtp(e: React.FormEvent) {
    e.preventDefault();
    await dispatchOtpRequest();
  }

  async function handleVerifyPhoneOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; isNewAccount?: boolean; user: UserProfile }>(
        '/api/auth/phone/verify-otp',
        {
          method: 'POST',
          body: JSON.stringify({
            phone,
            code: otpCode,
            displayName: phoneName,
            username: phoneUsername,
          }),
        },
      );
      setAuthToken(data.token);
      eventSourceRef.current?.close();
      onSuccess(
        data.user,
        data.token,
        data.isNewAccount
          ? `Account created! Welcome, ${data.user.displayName}`
          : `Welcome back, ${data.user.displayName}`,
      );
      onDismiss?.();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestReset(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<{ resetHint?: string; message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: forgotEmail }),
      });
      setResetSent(true);
      setCodeHint(data.resetHint || null);
      setInfo(data.message);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmReset(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ email: forgotEmail, code: resetCode, newPassword }),
      });
      setInfo(data.message);
      setResetSent(false);
      setMode('login');
      setIdentifier(forgotEmail);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleAdminClaim(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/admin-claim', {
        method: 'POST',
        body: JSON.stringify({ email: adminEmail, password: adminPassword }),
      });
      setAuthToken(data.token);
      onSuccess(data.user, data.token, 'Administrator session active.');
      onDismiss?.();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const transition = prefersReducedMotion
    ? { duration: 0.01 }
    : { duration: 0.22, ease: [0.16, 1, 0.3, 1] as const };

  const passwordStrength =
    regPassword.length === 0
      ? null
      : regPassword.length < 8
        ? { label: 'Too short (8+ chars required)', color: 'text-red-400' }
        : /[A-Z]/.test(regPassword) && /[0-9!@#$%^&*]/.test(regPassword)
          ? { label: 'Strong password', color: 'text-emerald-400' }
          : { label: 'Good password', color: 'cm-accent-text' };

  const formatCountdown = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="w-full">
      <div className="mb-5">
        <h2 id="auth-panel-title" className="font-display text-2xl font-bold text-white tracking-tight">
          {mode === 'login' && 'Sign in to ConnectMe'}
          {mode === 'register' && 'Create your account'}
          {mode === 'verify_email' && 'Verify your email'}
          {mode === 'phone' && 'SIM Phone OTP Sign In & Sign Up'}
          {mode === 'forgot' && 'Reset your password'}
          {mode === 'admin_claim' && (adminClaimed ? 'Administrator Sign In' : 'Claim Platform Admin')}
        </h2>
        <p className="text-sm text-zinc-400 mt-1">
          {mode === 'login' && 'Pick up your feed, messages, and communities on any device.'}
          {mode === 'register' && 'Save your profile, posts, and preferences for cross-device access.'}
          {mode === 'verify_email' && 'Enter the 6-digit verification code issued for your account.'}
          {mode === 'phone' && 'Receive your real-time 6-digit code via SIM SMS, WhatsApp, or Voice Call.'}
          {mode === 'forgot' && 'Recover access with a 6-digit reset verification code.'}
          {mode === 'admin_claim' &&
            (adminClaimed
              ? 'Sign in with your administrator credentials.'
              : 'Set the initial administrator password to unlock the Admin Dashboard.')}
        </p>
      </div>

      {/* Mode Switcher */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--cm-bg)] border border-white/10 mb-5">
        <button
          type="button"
          onClick={() => {
            setMode('login');
            setError(null);
            setInfo(null);
            setCodeHint(null);
          }}
          className={`flex-1 py-2.5 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
            mode === 'login' ? 'cm-accent-solid text-white' : 'text-zinc-400 hover:text-white'
          }`}
        >
          Sign In
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('register');
            setError(null);
            setInfo(null);
            setCodeHint(null);
          }}
          className={`flex-1 py-2.5 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
            mode === 'register' || mode === 'verify_email'
              ? 'cm-accent-solid text-white'
              : 'text-zinc-400 hover:text-white'
          }`}
        >
          Create Account
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('phone');
            setError(null);
            setInfo(null);
            setCodeHint(null);
          }}
          className={`flex-1 py-2.5 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
            mode === 'phone' ? 'cm-accent-solid text-white' : 'text-zinc-400 hover:text-white'
          }`}
        >
          SIM / OTP
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl bg-red-500/10 border border-red-500/30 px-3.5 py-2.5 text-sm text-red-200"
        >
          {error}
        </div>
      )}
      {info && (
        <div className="mb-4 rounded-xl bg-[rgba(var(--cm-accent-rgb),0.15)] border border-[rgba(var(--cm-accent-rgb),0.4)] px-3.5 py-2.5 text-sm text-violet-100 space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <p className="leading-snug">{info}</p>
            {otpLiveStatus && mode === 'phone' && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium cm-accent-text shrink-0">
                <Radio className="w-3 h-3 animate-pulse" />
                <span className="capitalize">{otpLiveStatus.status}</span>
              </span>
            )}
          </div>
          {codeHint && (
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10">
              <p className="font-mono-num text-xs cm-accent-text">
                Real-time code: <strong className="text-white select-all">{codeHint}</strong>
              </p>
              <button
                type="button"
                onClick={() => {
                  if (mode === 'verify_email') setVerifyCode(codeHint);
                  else if (mode === 'phone') setOtpCode(codeHint);
                  else if (mode === 'forgot') setResetCode(codeHint);
                }}
                className="px-2.5 py-1 rounded-lg cm-accent-solid text-[11px] font-semibold text-white whitespace-nowrap"
              >
                Fill Code
              </button>
            </div>
          )}
        </div>
      )}

      <AnimatePresence mode="wait">
        <motion.div
          key={mode}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReducedMotion ? undefined : { opacity: 0, y: -6 }}
          transition={transition}
        >
          {mode === 'login' && (
            <form onSubmit={handleLoginSubmit} className="space-y-3.5">
              <div>
                <label htmlFor="login-identifier" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Email or username
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-identifier"
                    type="text"
                    required
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="you@example.com or your.handle"
                    className="w-full bg-[var(--cm-bg)] border border-white/10 focus:border-[var(--cm-accent)] rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-white outline-none transition-colors"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="login-password" className="text-xs font-medium text-zinc-300">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('forgot');
                      setError(null);
                      setInfo(null);
                      setCodeHint(null);
                    }}
                    className="text-xs cm-accent-text hover:text-white transition-colors"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full bg-[var(--cm-bg)] border border-white/10 focus:border-[var(--cm-accent)] rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-white outline-none transition-colors"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full cm-glow-btn py-2.5 px-4 rounded-xl text-sm font-semibold text-white disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                <span>{loading ? 'Signing in...' : 'Sign In'}</span>
                {!loading && <ArrowRight className="w-4 h-4" />}
              </button>

              <div className="relative py-2">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-white/10" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-[var(--cm-surface)] px-2.5 text-zinc-500">or continue with</span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5">
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-sm font-medium text-white transition-colors flex items-center justify-center gap-2.5"
                >
                  <GoogleMark />
                  <span>Continue with Google</span>
                </button>
              </div>

              <div className="pt-2.5 border-t border-white/10 flex items-center justify-between text-xs text-zinc-400">
                <span>Platform Governance</span>
                <button
                  type="button"
                  onClick={() => {
                    setMode('admin_claim');
                    setError(null);
                    setInfo(null);
                    setCodeHint(null);
                  }}
                  className="inline-flex items-center gap-1.5 cm-accent-text hover:text-white transition-colors"
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>{adminClaimed ? 'Admin Sign In' : 'Admin Setup'}</span>
                </button>
              </div>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegisterSubmit} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="reg-displayname" className="block text-xs font-medium text-zinc-300 mb-1">
                    Display name
                  </label>
                  <input
                    id="reg-displayname"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Elena Park"
                    className="w-full bg-[var(--cm-bg)] border border-white/10 focus:border-[var(--cm-accent)] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="reg-username" className="block text-xs font-medium text-zinc-300 mb-1">
                    Username
                  </label>
                  <input
                    id="reg-username"
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="elena.park"
                    className="w-full bg-[var(--cm-bg)] border border-white/10 focus:border-[var(--cm-accent)] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                  />
                  {username.trim() && (
                    <p
                      className={`text-[11px] mt-1 ${
                        usernameStatus.checking
                          ? 'text-zinc-400'
                          : usernameStatus.available
                            ? 'text-emerald-400'
                            : 'text-red-400'
                      }`}
                    >
                      {usernameStatus.checking
                        ? 'Checking availability...'
                        : usernameStatus.available
                          ? `@${username.trim().toLowerCase()} is available`
                          : usernameStatus.reason || 'Unavailable'}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="reg-email" className="block text-xs font-medium text-zinc-300 mb-1">
                  Email address
                </label>
                <input
                  id="reg-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="elena@example.com"
                  className="w-full bg-[var(--cm-bg)] border border-white/10 focus:border-[var(--cm-accent)] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="reg-password" className="text-xs font-medium text-zinc-300">
                    Password (8+ characters)
                  </label>
                  {passwordStrength && (
                    <span className={`text-[11px] font-medium ${passwordStrength.color}`}>
                      {passwordStrength.label}
                    </span>
                  )}
                </div>
                <input
                  id="reg-password"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="Create a strong password"
                  className="w-full bg-[var(--cm-bg)] border border-white/10 focus:border-[var(--cm-accent)] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full cm-glow-btn py-2.5 px-4 rounded-xl text-sm font-semibold text-white disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                <span>{loading ? 'Creating account...' : 'Create Account'}</span>
                {!loading && <ArrowRight className="w-4 h-4" />}
              </button>

              <div className="relative py-1.5">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-white/10" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-[var(--cm-surface)] px-2.5 text-zinc-500">or sign up with</span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-sm font-medium text-white transition-colors flex items-center justify-center gap-2.5"
              >
                <GoogleMark />
                <span>Sign up with Google</span>
              </button>
            </form>
          )}

          {mode === 'verify_email' && (
            <form onSubmit={handleVerifyEmailSubmit} className="space-y-4">
              <div>
                <label htmlFor="verify-code" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  6-digit email verification code
                </label>
                <input
                  id="verify-code"
                  type="text"
                  required
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value)}
                  placeholder="123456"
                  className="w-full bg-[var(--cm-bg)] border border-white/10 focus:border-[var(--cm-accent)] rounded-xl px-4 py-3 text-center font-mono-num text-lg tracking-widest text-white outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full cm-glow-btn py-2.5 px-4 rounded-xl text-sm font-semibold text-white flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{loading ? 'Verifying...' : 'Verify Email & Enter'}</span>
              </button>

              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={handleResendEmailCode}
                  className="cm-accent-text hover:text-white transition-colors"
                >
                  Resend verification code
                </button>
                <button
                  type="button"
                  onClick={handleVerifyLater}
                  className="text-zinc-400 hover:text-white transition-colors"
                >
                  {pendingUser ? 'Continue & verify later' : 'Verify later'}
                </button>
              </div>
            </form>
          )}

          {mode === 'phone' && (
            <div className="space-y-4">
              {/* SIM / WhatsApp / Voice Call Delivery Channel Picker */}
              <div>
                <p className="text-xs font-medium text-zinc-300 mb-2">
                  Choose real-time code delivery channel
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'sms', label: 'SIM SMS', sub: 'Text message', icon: MessageSquare },
                      { id: 'whatsapp', label: 'WhatsApp', sub: 'Instant chat', icon: MessageCircle },
                      { id: 'call', label: 'Voice Call', sub: 'Audio call', icon: PhoneCall },
                    ] as const
                  ).map((ch) => {
                    const Icon = ch.icon;
                    const active = otpChannel === ch.id;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setOtpChannel(ch.id)}
                        className={`p-2.5 rounded-xl border text-left transition-colors ${
                          active
                            ? 'cm-accent-pill text-white'
                            : 'bg-[var(--cm-bg)] border-white/10 text-zinc-400 hover:text-white'
                        }`}
                      >
                        <Icon className={`w-4 h-4 mb-1 ${active ? 'cm-accent-text' : ''}`} />
                        <p className="text-xs font-semibold text-white leading-tight">{ch.label}</p>
                        <p className="text-[10px] text-zinc-400">{ch.sub}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {!otpSent ? (
                <form onSubmit={handleSendPhoneOtp} className="space-y-3.5">
                  <div>
                    <label htmlFor="phone-number" className="block text-xs font-medium text-zinc-300 mb-1.5">
                      SIM / Mobile number (with country code)
                    </label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="phone-number"
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+14155550199"
                        className="w-full bg-[var(--cm-bg)] border border-white/10 focus:border-[var(--cm-accent)] rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-white outline-none"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full cm-glow-btn py-2.5 px-4 rounded-xl text-sm font-semibold text-white inline-flex items-center justify-center gap-2"
                  >
                    <span>
                      {loading
                        ? 'Dispatching...'
                        : otpChannel === 'sms'
                          ? 'Send Code via SIM SMS'
                          : otpChannel === 'whatsapp'
                            ? 'Send Code via WhatsApp'
                            : 'Call Me with OTP Code'}
                    </span>
                  </button>
                  <p className="text-[11px] text-zinc-400 text-center">
                    Works automatically for both new account creation and returning sign-in.
                  </p>
                </form>
              ) : (
                <form onSubmit={handleVerifyPhoneOtp} className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="phone-otp-code" className="text-xs font-medium text-zinc-300">
                        6-digit OTP code
                      </label>
                      {otpSecondsLeft > 0 && (
                        <span className="font-mono-num text-[11px] text-zinc-400">
                          Expires in {formatCountdown(otpSecondsLeft)}
                        </span>
                      )}
                    </div>
                    <input
                      id="phone-otp-code"
                      type="text"
                      required
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      placeholder="6-digit code"
                      className="w-full bg-[var(--cm-bg)] border border-white/10 focus:border-[var(--cm-accent)] rounded-xl px-4 py-2.5 font-mono-num text-center text-lg tracking-widest text-white outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="phone-name" className="block text-xs font-medium text-zinc-300 mb-1">
                        Display name (new account)
                      </label>
                      <input
                        id="phone-name"
                        type="text"
                        value={phoneName}
                        onChange={(e) => setPhoneName(e.target.value)}
                        placeholder="Your name"
                        className="w-full bg-[var(--cm-bg)] border border-white/10 rounded-xl px-3 py-2 text-sm text-white outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="phone-username" className="block text-xs font-medium text-zinc-300 mb-1">
                        Username (optional)
                      </label>
                      <input
                        id="phone-username"
                        type="text"
                        value={phoneUsername}
                        onChange={(e) => setPhoneUsername(e.target.value)}
                        placeholder="handle"
                        className="w-full bg-[var(--cm-bg)] border border-white/10 rounded-xl px-3 py-2 text-sm text-white outline-none"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full cm-glow-btn py-2.5 px-4 rounded-xl text-sm font-semibold text-white"
                  >
                    {loading ? 'Verifying...' : 'Verify & Enter ConnectMe'}
                  </button>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => void dispatchOtpRequest('sms')}
                        className="cm-accent-text hover:text-white"
                      >
                        Resend SMS
                      </button>
                      <span className="text-zinc-500">·</span>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => void dispatchOtpRequest('whatsapp')}
                        className="cm-accent-text hover:text-white"
                      >
                        Try WhatsApp
                      </button>
                      <span className="text-zinc-500">·</span>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => void dispatchOtpRequest('call')}
                        className="cm-accent-text hover:text-white"
                      >
                        Call Me
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setOtpSent(false);
                        setCodeHint(null);
                        setInfo(null);
                      }}
                      className="text-zinc-400 hover:text-white"
                    >
                      Change number
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {mode === 'forgot' && (
            <div className="space-y-4">
              {!resetSent ? (
                <form onSubmit={handleRequestReset} className="space-y-3.5">
                  <div>
                    <label htmlFor="forgot-email" className="block text-xs font-medium text-zinc-300 mb-1.5">
                      Account email address
                    </label>
                    <input
                      id="forgot-email"
                      type="email"
                      required
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full bg-[var(--cm-bg)] border border-white/10 focus:border-[var(--cm-accent)] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full cm-glow-btn py-2.5 px-4 rounded-xl text-sm font-semibold text-white"
                  >
                    {loading ? 'Sending reset code...' : 'Send Password Reset Code'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleConfirmReset} className="space-y-3">
                  <div>
                    <label htmlFor="reset-code" className="block text-xs font-medium text-zinc-300 mb-1">
                      6-digit reset code
                    </label>
                    <input
                      id="reset-code"
                      type="text"
                      required
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value)}
                      placeholder="123456"
                      className="w-full bg-[var(--cm-bg)] border border-white/10 rounded-xl px-3.5 py-2.5 font-mono-num text-white outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="reset-new-password" className="block text-xs font-medium text-zinc-300 mb-1">
                      New password (8+ characters)
                    </label>
                    <input
                      id="reset-new-password"
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="New password"
                      className="w-full bg-[var(--cm-bg)] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full cm-glow-btn py-2.5 px-4 rounded-xl text-sm font-semibold text-white"
                  >
                    {loading ? 'Updating password...' : 'Reset Password'}
                  </button>
                </form>
              )}
              <button
                type="button"
                onClick={() => setMode('login')}
                className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to sign in</span>
              </button>
            </div>
          )}

          {mode === 'admin_claim' && (
            <form onSubmit={adminClaimed ? handleLoginSubmit : handleAdminClaim} className="space-y-3.5">
              {adminClaimed ? (
                <>
                  <div>
                    <label htmlFor="admin-login-id" className="block text-xs font-medium text-zinc-300 mb-1">
                      Administrator Email or Username
                    </label>
                    <input
                      id="admin-login-id"
                      type="text"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="wiszyteam@gmail.com"
                      className="w-full bg-[var(--cm-bg)] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="admin-login-pass" className="block text-xs font-medium text-zinc-300 mb-1">
                      Password
                    </label>
                    <input
                      id="admin-login-pass"
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full bg-[var(--cm-bg)] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label htmlFor="admin-claim-email" className="block text-xs font-medium text-zinc-300 mb-1">
                      Administrator Email
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="admin-claim-email"
                        type="email"
                        required
                        value={adminEmail}
                        onChange={(e) => setAdminEmail(e.target.value)}
                        className="w-full bg-[var(--cm-bg)] border border-white/10 rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-white outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="admin-claim-pass" className="block text-xs font-medium text-zinc-300 mb-1">
                      Choose Initial Admin Password (8+ chars)
                    </label>
                    <input
                      id="admin-claim-pass"
                      type="password"
                      required
                      minLength={8}
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      placeholder="Set a secure admin password"
                      className="w-full bg-[var(--cm-bg)] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                    />
                  </div>
                </>
              )}
              <button
                type="submit"
                disabled={loading}
                className="w-full cm-glow-btn py-2.5 px-4 rounded-xl text-sm font-semibold text-white"
              >
                {loading ? 'Processing...' : adminClaimed ? 'Sign In as Admin' : 'Claim Admin Access'}
              </button>
              <button
                type="button"
                onClick={() => setMode('login')}
                className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to sign in</span>
              </button>
            </form>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
};

const GoogleMark: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
    <path
      fill="#EA4335"
      d="M12 10.2v3.9h5.4c-.2 1.3-1.6 3.9-5.4 3.9-3.2 0-5.9-2.7-5.9-6s2.7-6 5.9-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.4 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.9 9.1-9.3 0-.6-.1-1.1-.2-1.6H12Z"
    />
    <path
      fill="#34A853"
      d="M3.7 7.6 6.9 10c.9-2.2 2.8-3.8 5.1-3.8 1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.4 14.6 2.5 12 2.5 8.3 2.5 5.2 4.6 3.7 7.6Z"
    />
    <path
      fill="#FBBC05"
      d="M12 21.5c2.5 0 4.6-.8 6.2-2.3l-2.9-2.4c-.8.6-1.9 1-3.3 1-2.5 0-4.7-1.7-5.5-4.1l-3.3 2.5c1.5 3.1 4.8 5.3 8.8 5.3Z"
    />
    <path
      fill="#4285F4"
      d="M21.1 12.2c0-.6-.1-1.1-.2-1.6H12v3.9h5.4c-.3 1.2-1 2.2-2.1 2.9l2.9 2.4c1.7-1.6 2.9-4.1 2.9-7.6Z"
    />
  </svg>
);
