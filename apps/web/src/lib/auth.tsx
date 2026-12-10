import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signOut,
  type ConfirmationResult,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  MemberDocSchema,
  Role,
  SportId,
  UserProfile,
  UserProfileSchema,
} from '@archers-legion/shared';
import { auth, db, functions } from './firebase';
import { useSportProfile } from '../modules/SportProfileContext';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  role: Role | null;
  loading: boolean;
  membershipUnavailable: boolean;
  retryMembership: () => void;
  error: string | null;
  signInAdmin: (email: string, password: string) => Promise<void>;
  sendAdminPasswordReset: (email: string) => Promise<void>;
  startPhoneOtp: (
    phoneE164: string,
    recaptchaContainerId: string
  ) => Promise<ConfirmationResult>;
  confirmPhoneOtp: (
    confirmation: ConfirmationResult,
    code: string,
    name?: string
  ) => Promise<void>;
  signOutAndClear: () => Promise<void>;
  revokeAdminSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { activeSportId } = useSportProfile();
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [loading, setLoading] = useState(true);
  const [membershipUnavailable, setMembershipUnavailable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const currentUserRef = useRef<User | null>(null);
  const membershipRequest = useRef(0);

  const loadMembership = useCallback(
    async (firebaseUser: User, sportId: SportId) => {
      if (auth.currentUser?.uid !== firebaseUser.uid) return;
      const request = ++membershipRequest.current;
      setLoading(true);
      setMembershipUnavailable(false);
      try {
        if (!navigator.onLine) {
          setRole(null);
          setMembershipUnavailable(true);
          return;
        }
        const [memberSnap, userSnap] = await Promise.all([
          getDocFromServer(doc(db, 'sports', sportId, 'members', firebaseUser.uid)),
          getDoc(doc(db, 'users', firebaseUser.uid)).catch(() => null),
        ]);
        if (request !== membershipRequest.current) return;

        if (userSnap?.exists()) {
          const parsedProfile = UserProfileSchema.safeParse(userSnap.data());
          setProfile(parsedProfile.success ? parsedProfile.data : null);
        } else {
          setProfile(null);
        }

        if (memberSnap.exists()) {
          const parsedMember = MemberDocSchema.safeParse(memberSnap.data());
          if (parsedMember.success && parsedMember.data.status === 'active') {
            setRole(parsedMember.data.role);
          } else {
            setRole(null);
          }
        } else {
          setRole(null);
        }
      } catch {
        if (request === membershipRequest.current) {
          setRole(null);
          setMembershipUnavailable(true);
        }
      } finally {
        if (request === membershipRequest.current) setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      membershipRequest.current += 1;
      const previousUser = currentUserRef.current;
      currentUserRef.current = nextUser;
      setUser(nextUser);
      setError(null);
      if (!nextUser) {
        setProfile(null);
        setRole(null);
        setMembershipUnavailable(false);
        setLoading(false);
        // Firebase auth state is shared across tabs. Reload each signed-out tab
        // so its memory-only Firestore cache and rendered private data are dropped.
        if (previousUser && typeof window !== 'undefined') window.location.replace('/');
        return;
      }
      void loadMembership(nextUser, activeSportId);
    });
    return () => {
      membershipRequest.current += 1;
      unsub();
    };
  }, [activeSportId, loadMembership]);

  const retryMembership = useCallback(() => {
    const currentUser = currentUserRef.current;
    if (currentUser) void loadMembership(currentUser, activeSportId);
  }, [activeSportId, loadMembership]);

  useEffect(() => {
    if (!membershipUnavailable) return;
    window.addEventListener('online', retryMembership);
    return () => window.removeEventListener('online', retryMembership);
  }, [membershipUnavailable, retryMembership]);

  const signInAdmin = async (email: string, password: string) => {
    setError(null);
    await signInWithEmailAndPassword(auth, email.trim(), password);
  };

  const sendAdminPasswordReset = async (email: string) => {
    setError(null);
    await sendPasswordResetEmail(auth, email.trim());
  };

  const startPhoneOtp = async (
    phoneE164: string,
    recaptchaContainerId: string
  ): Promise<ConfirmationResult> => {
    setError(null);
    const verifier = new RecaptchaVerifier(auth, recaptchaContainerId, {
      size: 'invisible',
    });
    return signInWithPhoneNumber(auth, phoneE164, verifier);
  };

  const confirmPhoneOtp = async (
    confirmation: ConfirmationResult,
    code: string,
    name?: string
  ) => {
    setError(null);
    const cred = await confirmation.confirm(code.trim());
    const ensureProfile = httpsCallable(functions, 'ensurePlayerProfile');
    await ensureProfile({
      sportId: activeSportId,
      ...(name?.trim() ? { name: name.trim() } : {}),
    });
    await loadMembership(cred.user, activeSportId);
  };

  const signOutAndClear = async () => {
    await signOut(auth);
    window.location.assign('/');
  };

  const revokeAdminSession = async () => {
    const revokeFn = httpsCallable(functions, 'revokeAdminSession');
    await revokeFn({ sportId: activeSportId });
    await signOutAndClear();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        role,
        loading,
        membershipUnavailable,
        retryMembership,
        error,
        signInAdmin,
        sendAdminPasswordReset,
        startPhoneOtp,
        confirmPhoneOtp,
        signOutAndClear,
        revokeAdminSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
