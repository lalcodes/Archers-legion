import { useState, type FormEvent } from 'react';
import type { ConfirmationResult } from 'firebase/auth';
import { Phone, ShieldCheck, KeyRound } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useSportProfile } from '../modules/SportProfileContext';
import { ThemeToggle } from '../lib/theme';
import { Card, CardContent, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';

export function LoginPage() {
  const { activeModule } = useSportProfile();
  const {
    signInAdmin,
    sendAdminPasswordReset,
    startPhoneOtp,
    confirmPhoneOtp,
  } = useAuth();

  const [mode, setMode] = useState<'player' | 'admin'>('player');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Player OTP state
  const [phone, setPhone] = useState('+91');
  const [playerName, setPlayerName] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [confirmation, setConfirmation] = useState<ConfirmationResult | null>(null);

  // Admin Email/Password state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const handleSendOtp = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setMessage(null);
    try {
      const conf = await startPhoneOtp(phone.trim(), 'recaptcha-container');
      setConfirmation(conf);
      setMessage('Verification code sent. Enter the 6-digit OTP.');
    } catch {
      setErrorMsg('Could not send verification code. Check the phone number format (e.g. +919876543210).');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (!confirmation) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await confirmPhoneOtp(confirmation, otpCode, playerName);
    } catch {
      setErrorMsg('Invalid or expired verification code.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdminSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setMessage(null);
    try {
      await signInAdmin(email, password);
    } catch {
      setErrorMsg('Invalid email or password.');
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordReset = async () => {
    if (!email.trim()) {
      setErrorMsg('Enter your admin email first to reset the password.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      await sendAdminPasswordReset(email);
      setMessage('If an admin account exists for that email, a reset link was sent.');
    } catch {
      setErrorMsg('Unable to send password reset email.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] flex-col bg-[var(--bg)] px-4 py-6">
      <div className="mx-auto flex w-full max-w-md items-center justify-between">
        <span
          className="text-lg font-bold tracking-tight"
          style={{ color: activeModule.base.config.accentColor }}
        >
          {activeModule.base.config.displayName}
        </span>
        <ThemeToggle />
      </div>

      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-6">
        <Card>
          <CardHeader className="flex-col items-stretch gap-3">
            <h1 className="text-xl font-bold">Sign in</h1>
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--surface-muted)] p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('player');
                  setErrorMsg(null);
                  setMessage(null);
                }}
                className={`flex min-h-11 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors ${
                  mode === 'player'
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
                  setErrorMsg(null);
                  setMessage(null);
                }}
                className={`flex min-h-11 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors ${
                  mode === 'admin'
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
            {errorMsg ? (
              <div
                role="alert"
                className="rounded-xl border border-[var(--status-rejected-border)] bg-[var(--status-rejected-bg)] px-3.5 py-2.5 text-sm font-medium text-[var(--status-rejected-fg)]"
              >
                {errorMsg}
              </div>
            ) : null}

            {message ? (
              <div
                role="status"
                className="rounded-xl border border-[var(--status-done-border)] bg-[var(--status-done-bg)] px-3.5 py-2.5 text-sm font-medium text-[var(--status-done-fg)]"
              >
                {message}
              </div>
            ) : null}

            {mode === 'player' ? (
              !confirmation ? (
                <form onSubmit={handleSendOtp} className="space-y-4">
                  <div>
                    <label className="mb-1.5 block text-sm font-medium" htmlFor="player-phone">
                      Phone number (with country code)
                    </label>
                    <input
                      id="player-phone"
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+919876543210"
                      className="min-h-12 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 text-base focus:outline-2 focus:outline-[var(--sport-accent)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium" htmlFor="player-name">
                      Your name (for new players)
                    </label>
                    <input
                      id="player-name"
                      type="text"
                      maxLength={80}
                      value={playerName}
                      onChange={(e) => setPlayerName(e.target.value)}
                      placeholder="Optional if already registered"
                      className="min-h-12 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 text-base focus:outline-2 focus:outline-[var(--sport-accent)]"
                    />
                  </div>
                  <div id="recaptcha-container" />
                  <Button type="submit" size="lg" className="w-full" disabled={busy}>
                    {busy ? 'Sending code...' : 'Send OTP'}
                  </Button>
                </form>
              ) : (
                <form onSubmit={handleConfirmOtp} className="space-y-4">
                  <div>
                    <label className="mb-1.5 block text-sm font-medium" htmlFor="otp-code">
                      6-digit verification code
                    </label>
                    <input
                      id="otp-code"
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
              <form onSubmit={handleAdminSignIn} className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-sm font-medium" htmlFor="admin-email">
                    Admin email
                  </label>
                  <input
                    id="admin-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@archerslegion.local"
                    className="min-h-12 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 text-base focus:outline-2 focus:outline-[var(--sport-accent)]"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium" htmlFor="admin-password">
                    Password
                  </label>
                  <input
                    id="admin-password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="min-h-12 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 text-base focus:outline-2 focus:outline-[var(--sport-accent)]"
                  />
                </div>
                <Button type="submit" size="lg" className="w-full" disabled={busy}>
                  {busy ? 'Signing in...' : 'Sign in as Admin'}
                </Button>
                <button
                  type="button"
                  onClick={handlePasswordReset}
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
    </div>
  );
}
