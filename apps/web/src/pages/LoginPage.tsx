import { withUpdateProtection } from '../lib/updateProtection';
import { useState, type FormEvent } from 'react';
import { FirebaseError } from 'firebase/app';
import type { ConfirmationResult } from 'firebase/auth';
import { Eye, EyeOff, Phone, ShieldCheck, KeyRound } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { Card, CardContent, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { useTransientFeedback } from '../components/ui/useTransientFeedback';
import { GlobalHeaderActions } from '../components/layout/GlobalHeaderActions';

const connectionMessage = 'Unable to connect. Check your internet connection and try again.';

function getLoginError(error: unknown, fallback: string): string {
  if (!navigator.onLine || (error instanceof FirebaseError && (
    error.code === 'auth/network-request-failed' || error.code === 'functions/unavailable'
  ))) return connectionMessage;
  return fallback;
}

export function LoginPage() {
  const {
    signInAdmin,
    sendAdminPasswordReset,
    startPhoneOtp,
    confirmPhoneOtp,
  } = useAuth();

  const [mode, setMode] = useState<'player' | 'admin'>('player');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useTransientFeedback<{ kind: 'message' | 'error'; text: string }>();

  // Player OTP state
  const [phone, setPhone] = useState('+91');
  const localPhoneDigits = phone.startsWith('+91') ? phone.slice(3).replace(/\D/g, '') : '';
  const validIndianMobile = /^[6-9]\d{9}$/.test(localPhoneDigits);
  const [playerName, setPlayerName] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [confirmation, setConfirmation] = useState<ConfirmationResult | null>(null);

  const [showPassword, setShowPassword] = useState(false);
  const PasswordIcon = showPassword ? EyeOff : Eye;

  const canConnect = () => {
    if (navigator.onLine) return true;
    setNotice({ kind: 'error', text: connectionMessage });
    return false;
  };

  const handleSendOtp = withUpdateProtection(async (e: FormEvent) => {
    e.preventDefault();
    if (!canConnect()) return;
    setBusy(true);
    setNotice(null);
    try {
      const conf = await startPhoneOtp(`+91${localPhoneDigits}`, 'recaptcha-container');
      setConfirmation(conf);
      setNotice({ kind: 'message', text: 'Verification code sent. Enter the 6-digit OTP.' });
    } catch (error) {
      setNotice({ kind: 'error', text: getLoginError(error, 'Could not send verification code. Check the phone number format (e.g. +919876543210).') });
    } finally {
      setBusy(false);
    }
  });

  const handleConfirmOtp = withUpdateProtection(async (e: FormEvent) => {
    e.preventDefault();
    if (!confirmation || !canConnect()) return;
    setBusy(true);
    setNotice(null);
    try {
      await confirmPhoneOtp(confirmation, otpCode, playerName);
    } catch (error) {
      setNotice({ kind: 'error', text: getLoginError(error, 'Invalid or expired verification code.') });
    } finally {
      setBusy(false);
    }
  });

  const handleAdminSignIn = withUpdateProtection(async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setShowPassword(false);
    if (!canConnect()) return;
    const formData = new FormData(e.currentTarget);
    const email = String(formData.get('email') ?? '');
    const password = String(formData.get('password') ?? '');
    setBusy(true);
    setNotice(null);
    try {
      await signInAdmin(email, password);
    } catch (error) {
      const invalidCredentials = error instanceof FirebaseError && [
        'auth/invalid-credential', 'auth/invalid-email', 'auth/wrong-password', 'auth/user-not-found',
      ].includes(error.code);
      setNotice({
        kind: 'error',
        text: getLoginError(error, invalidCredentials ? 'Invalid email or password.' : 'Could not sign in. Try again.'),
      });
    } finally {
      setBusy(false);
    }
  });

  const handlePasswordReset = withUpdateProtection(async (form: HTMLFormElement | null) => {
    const emailInput = form?.elements.namedItem('email');
    const email = emailInput instanceof HTMLInputElement ? emailInput.value : '';
    if (!email.trim()) {
      setNotice({ kind: 'error', text: 'Enter your admin email first to reset the password.' });
      return;
    }
    if (!canConnect()) return;
    setBusy(true);
    setNotice(null);
    try {
      await sendAdminPasswordReset(email);
      setNotice({ kind: 'message', text: 'If an admin account exists for that email, a reset link was sent.' });
    } catch (error) {
      setNotice({ kind: 'error', text: getLoginError(error, 'Unable to send password reset email.') });
    } finally {
      setBusy(false);
    }
  });

  return (
    <div className="flex min-h-[100dvh] flex-col bg-[var(--bg)] px-4 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 sm:pb-4 sm:pt-6">
      <div className="mx-auto flex w-full max-w-md justify-end">
        <GlobalHeaderActions />
      </div>

      <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center pt-2 sm:pt-16">
        <span aria-hidden="true" className="mb-4 h-32 w-32 shrink-0 bg-[var(--sport-accent)] sm:mb-12 sm:h-36 sm:w-36" style={{ WebkitMaskImage: 'url(/icons/logo.svg)', maskImage: 'url(/icons/logo.svg)', WebkitMaskSize: 'contain', maskSize: 'contain', WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat', WebkitMaskPosition: 'center', maskPosition: 'center' }} />
        <Card className="min-h-[28rem] w-full overflow-hidden transition-[height] duration-200 ease-out">
          <CardHeader className="flex-col items-stretch gap-3">
            <h1 className="text-xl font-bold">Sign in</h1>
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--surface-muted)] p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('player');
                  setShowPassword(false);
                  setNotice(null);
                }}
                className={`flex min-h-11 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors ${mode === 'player'
                    ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                    : 'text-[var(--text-muted)]'
                  }`}
              >
                <Phone className="h-4 w-4" aria-hidden="true" />
                Player
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('admin');
                  setNotice(null);
                }}
                className={`flex min-h-11 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors ${mode === 'admin'
                    ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                    : 'text-[var(--text-muted)]'
                  }`}
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Admin
              </button>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            {notice?.kind === 'error' ? (
              <div
                role="alert"
                className="rounded-xl border border-[var(--status-rejected-border)] bg-[var(--status-rejected-bg)] px-3.5 py-2.5 text-sm font-medium text-[var(--status-rejected-fg)]"
              >
                {notice.text}
              </div>
            ) : null}

            {notice?.kind === 'message' ? (
              <div
                role="status"
                className="rounded-xl border border-[var(--status-done-border)] bg-[var(--status-done-bg)] px-3.5 py-2.5 text-sm font-medium text-[var(--status-done-fg)]"
              >
                {notice.text}
              </div>
            ) : null}

            {mode === 'player' ? (
              !confirmation ? (
                <form key="player-phone" onSubmit={handleSendOtp} className="space-y-4">
                  <div>
                    <label className="mb-1.5 block text-sm font-medium" htmlFor="player-phone">
                      Phone number (with country code)
                    </label>
                    <input
                      id="player-phone"
                      data-update-empty="+91"
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, '');
                        setPhone(`+91${digits.startsWith('91') ? digits.slice(2, 12) : digits.slice(0, 10)}`);
                      }}
                      placeholder="+919876543210"
                      inputMode="tel"
                      className="min-h-12 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 text-base focus:outline-2 focus:outline-[var(--sport-accent)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium" htmlFor="player-name">
                      Your name (for new players)
                    </label>
                    <input
                      id="player-name"
                      data-update-empty=""
                      type="text"
                      maxLength={80}
                      value={playerName}
                      onChange={(e) => setPlayerName(e.target.value)}
                      placeholder="Optional if already registered"
                      className="min-h-12 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 text-base focus:outline-2 focus:outline-[var(--sport-accent)]"
                    />
                  </div>
                  <div id="recaptcha-container" />
                  <Button type="submit" size="lg" className="w-full" disabled={busy || !validIndianMobile}>
                    {busy ? 'Sending code...' : 'Send OTP'}
                  </Button>
                </form>
              ) : (
                <form key="player-otp" onSubmit={handleConfirmOtp} className="space-y-4">
                  <div>
                    <label className="mb-1.5 block text-sm font-medium" htmlFor="otp-code">
                      6-digit verification code
                    </label>
                    <input
                      id="otp-code"
                      data-update-empty=""
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      required
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      placeholder="123456"
                      className="min-h-12 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 text-base tracking-widest focus:outline-2 focus:outline-[var(--sport-accent)]"
                    />
                  </div>
                  <Button type="submit" size="lg" className="w-full" disabled={busy}>
                    {busy ? 'Verifying...' : 'Verify & Continue'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="w-full"
                    onClick={() => {
                      setConfirmation(null);
                      setOtpCode('');
                    }}
                  >
                    Use a different number
                  </Button>
                </form>
              )
            ) : (
              <form key="admin" onSubmit={handleAdminSignIn} className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-sm font-medium" htmlFor="admin-email">
                    Admin email
                  </label>
                  <input
                    id="admin-email"
                    data-update-empty=""
                    name="email"
                    type="email"
                    autoComplete="username"
                    required
                    placeholder=""
                    className="min-h-12 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 text-base focus:outline-2 focus:outline-[var(--sport-accent)]"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium" htmlFor="admin-password">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="admin-password"
                      data-update-empty=""
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      className="min-h-12 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] pl-3.5 pr-12 text-base focus:outline-2 focus:outline-[var(--sport-accent)]"
                    />
                    <button
                      type="button"
                      aria-controls="admin-password"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((visible) => !visible)}
                      className="absolute inset-y-0 right-0 inline-flex min-w-12 items-center justify-center rounded-xl text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-[var(--sport-accent)]"
                    >
                      <PasswordIcon className="h-5 w-5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <Button type="submit" size="lg" className="w-full" disabled={busy}>
                  {busy ? 'Signing in...' : 'Sign in as Admin'}
                </Button>
                <button
                  type="button"
                  onClick={(e) => void handlePasswordReset(e.currentTarget.form)}
                  disabled={busy}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 text-sm font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  <KeyRound className="h-4 w-4" aria-hidden="true" />
                  Forgot password? Send reset email
                </button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>

      <footer className="mx-auto mt-3 flex w-full max-w-md flex-col items-center gap-1 text-center sm:mt-8 sm:gap-2">
        <span
          role="img"
          aria-label="Hive logo"
          className="h-5 w-[30px] bg-[var(--text-muted)]"
          style={{
            maskImage: 'url(/icons/hive-logo.svg)',
            WebkitMaskImage: 'url(/icons/hive-logo.svg)',
            maskSize: 'contain',
            WebkitMaskSize: 'contain',
            maskRepeat: 'no-repeat',
            WebkitMaskRepeat: 'no-repeat',
            maskPosition: 'center',
            WebkitMaskPosition: 'center',
          }}
        />
        <p className="font-silkscreen text-[10px] text-[var(--text-muted)]">
          DEVELOPED · MAINTAINED @LALCODES
        </p>
      </footer>
    </div>
  );
}
