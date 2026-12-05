import React, { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowLeft, ArrowRight, Globe2, Lock, Moon, Sparkles, Sun } from 'lucide-react';
import type { ColorMode } from '../lib/preferences';
import type { UserProfile } from '../types';
import { ConnectMeLogo } from './ConnectMeLogo';
import { AuthPanel, type AuthMode } from './AuthPanel';

interface WelcomeAuthGatewayProps {
  stage: 'welcome' | 'auth';
  initialAuthMode?: AuthMode;
  colorMode?: ColorMode;
  onToggleColorMode?: () => void;
  onChangeStage: (nextStage: 'welcome' | 'auth') => void;
  onSuccess: (user: UserProfile, token: string, message?: string) => void;
}

export const WelcomeAuthGateway: React.FC<WelcomeAuthGatewayProps> = ({
  stage,
  initialAuthMode = 'login',
  colorMode = 'dark',
  onToggleColorMode,
  onChangeStage,
  onSuccess,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [authMode, setAuthMode] = useState<AuthMode>(initialAuthMode);

  function goToAuth(mode: AuthMode) {
    setAuthMode(mode);
    onChangeStage('auth');
  }

  const pageTransition = prefersReducedMotion
    ? { duration: 0.01 }
    : { duration: 0.36, ease: [0.16, 1, 0.3, 1] as const };

  return (
    <div className="min-h-screen cm-shell-bg text-[#F4F3F8] relative overflow-x-clip flex flex-col">
      {/* Subtle architectural radial glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div
          className="absolute -top-40 right-[8%] w-[520px] h-[520px] rounded-full opacity-25 blur-[130px]"
          style={{ background: 'radial-gradient(circle, var(--cm-accent) 0%, transparent 70%)' }}
        />
        <div
          className="absolute bottom-[-180px] left-[-80px] w-[420px] h-[420px] rounded-full opacity-15 blur-[120px]"
          style={{ background: 'radial-gradient(circle, var(--cm-accent-soft) 0%, transparent 70%)' }}
        />
      </div>

      <AnimatePresence mode="wait">
        {stage === 'welcome' ? (
          <motion.div
            key="welcome-screen"
            initial={prefersReducedMotion ? false : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, y: -22, scale: 0.985 }}
            transition={pageTransition}
            className="relative z-10 flex-1 flex flex-col"
          >
            {/* Top Navigation Bar */}
            <header className="w-full max-w-[1280px] mx-auto px-4 sm:px-8 lg:px-10 h-20 flex items-center justify-between gap-2 sm:gap-4">
              <ConnectMeLogo size={30} />
              <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                {onToggleColorMode && (
                  <button
                    type="button"
                    onClick={onToggleColorMode}
                    aria-label={colorMode === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                    className="min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 flex items-center justify-center text-zinc-300 hover:text-white transition-colors shrink-0"
                  >
                    {colorMode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => goToAuth('login')}
                  className="min-h-[40px] sm:min-h-[44px] px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-medium text-zinc-200 hover:text-white hover:bg-white/[0.06] border border-white/10 transition-colors whitespace-nowrap shrink-0"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => goToAuth('register')}
                  className="min-h-[40px] sm:min-h-[44px] px-3 sm:px-5 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white cm-glow-btn whitespace-nowrap shrink-0"
                >
                  Create Account
                </button>
              </div>
            </header>

            {/* Asymmetric Hero */}
            <main className="flex-1 w-full max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-10 py-6 sm:py-10 lg:py-12 flex items-center">
              <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
                {/* Left Editorial Copy */}
                <motion.div
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={prefersReducedMotion ? { duration: 0.01 } : { duration: 0.44, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
                  className="lg:col-span-6 space-y-6"
                >
                  <p className="text-xs font-semibold tracking-[0.18em] uppercase cm-accent-text">
                    Global Social Network · Private & Real-Time
                  </p>

                  <h1
                    className="font-display font-extrabold tracking-tight text-white text-balance"
                    style={{
                      fontSize: 'clamp(2.35rem, 4.8vw, 4.15rem)',
                      lineHeight: 1.05,
                    }}
                  >
                    Connect. Share.{' '}
                    <span className="cm-accent-text">Discover.</span>
                  </h1>

                  <p className="text-base sm:text-lg text-zinc-300 leading-relaxed max-w-xl">
                    Join conversations across global communities, share 24-hour stories and vertical
                    creator reels, and message friends privately — with your profile and preferences
                    synced across every device.
                  </p>

                  <div className="flex flex-wrap items-center gap-3.5 pt-1">
                    <button
                      type="button"
                      onClick={() => goToAuth('register')}
                      className="min-h-[48px] px-6 py-3 rounded-xl cm-glow-btn text-sm sm:text-base font-semibold text-white inline-flex items-center gap-2.5 whitespace-nowrap"
                    >
                      <span>Get Started</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => goToAuth('login')}
                      className="min-h-[48px] px-5 py-3 rounded-xl border border-white/15 bg-white/[0.04] hover:bg-white/[0.08] text-sm sm:text-base font-medium text-white transition-colors whitespace-nowrap"
                    >
                      Sign In to Account
                    </button>
                  </div>

                  {/* Three Grounded Architectural Notes */}
                  <div className="pt-7 mt-4 border-t border-white/10 grid grid-cols-1 sm:grid-cols-3 gap-5">
                    <div className="space-y-1.5">
                      <span className="font-mono-num text-xs cm-accent-text block">01</span>
                      <p className="font-display text-sm font-semibold text-white">Cross-Device Sync</p>
                      <p className="text-xs text-zinc-400 leading-relaxed">
                        Sign in via Email, Google, or SIM OTP (SMS, WhatsApp, Call).
                      </p>
                    </div>
                    <div className="space-y-1.5">
                      <span className="font-mono-num text-xs cm-accent-text block">02</span>
                      <p className="font-display text-sm font-semibold text-white">Private Messaging</p>
                      <p className="text-xs text-zinc-400 leading-relaxed">
                        Real-time 1-to-1 chat with read receipts and privacy controls.
                      </p>
                    </div>
                    <div className="space-y-1.5">
                      <span className="font-mono-num text-xs cm-accent-text block">03</span>
                      <p className="font-display text-sm font-semibold text-white">Stories & Reels</p>
                      <p className="text-xs text-zinc-400 leading-relaxed">
                        Ephemeral 24-hour updates and full-screen short-form creator video.
                      </p>
                    </div>
                  </div>
                </motion.div>

                {/* Right Focal Visual */}
                <motion.div
                  initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.96, y: 16 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  transition={prefersReducedMotion ? { duration: 0.01 } : { duration: 0.5, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
                  className="lg:col-span-6"
                >
                  <div className="cm-on-dark relative rounded-3xl overflow-hidden border border-[rgba(var(--cm-accent-rgb),0.28)] bg-[#0E0C18] shadow-[0_28px_80px_-24px_rgba(139,92,246,0.42)] aspect-[4/3] sm:aspect-[16/11]">
                    <img
                      src="/src/assets/images/connectme_hero_banner_1796425664036.jpg"
                      alt="ConnectMe global network and creator community"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-gradient-to-t from-[#08070D]/92 via-[#08070D]/30 to-transparent"
                    />
                    <div className="absolute inset-x-0 bottom-0 p-6 sm:p-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                      <div>
                        <p className="font-display text-lg sm:text-xl font-bold text-white">
                          Members-Only Social Space
                        </p>
                        <p className="text-xs sm:text-sm text-zinc-300 mt-1 max-w-md">
                          Sign in or create an account to explore feeds, communities, and live chats.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => goToAuth('login')}
                        className="self-start sm:self-auto px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/20 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
                      >
                        Enter Platform
                      </button>
                    </div>
                  </div>
                </motion.div>
              </div>
            </main>
          </motion.div>
        ) : (
          <motion.div
            key="auth-screen"
            initial={prefersReducedMotion ? false : { opacity: 0, y: 24, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, y: -18, scale: 0.985 }}
            transition={pageTransition}
            className="relative z-10 flex-1 flex flex-col"
          >
            {/* Auth Top Bar */}
            <header className="w-full max-w-[1160px] mx-auto px-4 sm:px-8 h-20 flex items-center justify-between gap-4">
              <button
                type="button"
                onClick={() => onChangeStage('welcome')}
                className="min-h-[44px] px-3.5 py-2 rounded-xl text-sm font-medium text-zinc-300 hover:text-white hover:bg-white/[0.06] inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Welcome</span>
              </button>
              <div className="flex items-center gap-2.5 shrink-0">
                {onToggleColorMode && (
                  <button
                    type="button"
                    onClick={onToggleColorMode}
                    aria-label={colorMode === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                    className="min-w-[40px] min-h-[40px] rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 flex items-center justify-center text-zinc-300 hover:text-white transition-colors"
                  >
                    {colorMode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                  </button>
                )}
                <ConnectMeLogo size={30} />
              </div>
            </header>

            {/* Centered Auth Card */}
            <main className="flex-1 w-full max-w-[1160px] mx-auto px-4 sm:px-8 pb-12 pt-2 flex items-center justify-center">
              <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 rounded-3xl overflow-hidden cm-card-accent">
                {/* Left Brand Context Column */}
                <div className="cm-on-dark hidden lg:flex lg:col-span-5 flex-col justify-between p-8 relative overflow-hidden bg-[#0E0C18] border-r border-white/10">
                  <img
                    src="/src/assets/images/connectme_hero_banner_1796425664036.jpg"
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover opacity-30"
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-b from-[#08070D]/80 via-[#08070D]/75 to-[#08070D]/95"
                  />

                  <div className="relative z-10 space-y-3">
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#A78BFA]">
                      ConnectMe Access
                    </p>
                    <h3 className="font-display text-2xl font-bold text-white leading-snug">
                      Your social world, saved wherever you sign in.
                    </h3>
                    <p className="text-sm text-zinc-300 leading-relaxed">
                      Every profile, post, community membership, and appearance preference is
                      persisted so switching devices is seamless.
                    </p>
                  </div>

                  <div className="relative z-10 space-y-4 pt-6 border-t border-white/10">
                    <div className="flex items-start gap-3">
                      <Globe2 className="w-4 h-4 text-[#A78BFA] shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-semibold text-white">Real-Time SIM & Google Auth</p>
                        <p className="text-xs text-zinc-400">
                          Sign in with Email, Google, or live OTP via SIM SMS, WhatsApp, or Call.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-start gap-3">
                      <Lock className="w-4 h-4 text-[#A78BFA] shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-semibold text-white">Protected Sessions</p>
                        <p className="text-xs text-zinc-400">
                          Authenticated routes, private messaging controls, and account safety.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-start gap-3">
                      <Sparkles className="w-4 h-4 text-[#A78BFA] shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-semibold text-white">Dark & Light Personalization</p>
                        <p className="text-xs text-zinc-400">
                          Your theme, accent palette, and feed density follow your account.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right Interactive Auth Form */}
                <div className="lg:col-span-7 p-6 sm:p-8 bg-[var(--cm-surface)]">
                  <AuthPanel
                    initialMode={authMode}
                    deferVerifyTransition
                    onSuccess={onSuccess}
                  />
                </div>
              </div>
            </main>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
