import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { renderGoogleSignInButton, promptGoogleSignIn } from '../lib/gisAuth';
import {
  X,
  CheckCircle2,
  ShieldCheck,
  Database,
  UserCheck,
  ArrowRight,
  LogOut,
  Mail,
  Lock,
  User,
  Sparkles,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';

interface GoogleAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  sqlSyncStatus?: 'synced' | 'syncing' | 'offline' | 'error';
}

type AuthTab = 'google' | 'email' | 'guest';

export const GoogleAuthModal: React.FC<GoogleAuthModalProps> = ({
  isOpen,
  onClose,
  sqlSyncStatus = 'synced',
}) => {
  const {
    user,
    loading: authLoading,
    error: authError,
    handleGisToken,
    signInWithFirebasePopup,
    signInWithEmail,
    signUpWithEmail,
    signInAsGuest,
    signOutUser,
    clearError,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<AuthTab>('google');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  // Email / Password Form State
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');

  // Ref for the GIS rendered button container
  const gisContainerRef = useRef<HTMLDivElement>(null);

  // Render the official Google Sign-In button whenever modal is open and on 'google' tab
  useEffect(() => {
    if (!isOpen || activeTab !== 'google' || user) return;

    let isMounted = true;

    // Short timeout to ensure container is painted in DOM
    const timer = setTimeout(() => {
      if (gisContainerRef.current && isMounted) {
        renderGoogleSignInButton(
          gisContainerRef.current,
          async (googleIdToken) => {
            setIsSubmitting(true);
            setLocalError(null);
            try {
              const success = await handleGisToken(googleIdToken);
              if (success) {
                onClose();
              }
            } catch (err: any) {
              setLocalError(err?.message || 'Google authentication failed.');
            } finally {
              setIsSubmitting(false);
            }
          },
          (err) => {
            console.warn('GIS Button render error:', err);
          }
        );
      }
    }, 500);

    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [isOpen, activeTab, user, handleGisToken, onClose]);

  if (!isOpen) return null;

  const handlePopupClick = async () => {
    setIsSubmitting(true);
    setLocalError(null);
    clearError();
    try {
      let succeeded = false;
      await promptGoogleSignIn(
        async (googleIdToken) => {
          const success = await handleGisToken(googleIdToken);
          if (success) {
            succeeded = true;
            onClose();
          }
        },
        async (err) => {
          console.warn('GIS prompt encounter:', err);
        }
      );

      if (!succeeded) {
        const ok = await signInWithFirebasePopup();
        if (ok) {
          onClose();
        }
      }
    } catch (err: any) {
      setLocalError(err?.message || 'Google sign-in failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setIsSubmitting(true);
    setLocalError(null);
    clearError();

    try {
      let ok = false;
      if (isSignUp) {
        ok = await signUpWithEmail(email.trim(), password);
      } else {
        ok = await signInWithEmail(email.trim(), password);
      }
      if (ok) {
        onClose();
      }
    } catch (err: any) {
      setLocalError(err?.message || 'Email authentication failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGuestClick = async () => {
    setIsSubmitting(true);
    setLocalError(null);
    clearError();
    try {
      const ok = await signInAsGuest();
      if (ok) {
        onClose();
      }
    } catch (err: any) {
      setLocalError(err?.message || 'Guest sign-in failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  const displayedError = localError || authError;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#252E29]/60 backdrop-blur-xs">
      <div className="relative w-full max-w-md bg-[#FFFFFF] rounded-xs shadow-2xl overflow-hidden border border-[#E3E9E3] animate-in fade-in zoom-in-95 duration-150">
        {/* Header Bar */}
        <div className="px-6 pt-5 pb-4 flex items-center justify-between border-b border-[#E3E9E3] bg-[#F7F8F5]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xs bg-[#24483C] text-[#EDF3EE] flex items-center justify-center font-serif italic font-bold text-base shadow-xs">
              s
            </div>
            <div>
              <h2 className="text-sm font-serif font-bold text-[#252E29] leading-tight">MOTIVA Evidence Studio</h2>
              <p className="text-[11px] font-mono text-[#627067]">Clinical Research Identity & Database</p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="text-[#627067] hover:text-[#252E29] p-1.5 rounded-xs hover:bg-[#E3E9E3]/40 transition-colors cursor-pointer"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Content */}
        <div className="p-6">
          {user ? (
            /* 1. Signed-in Profile View */
            <div className="space-y-4">
              <div className="text-center space-y-1.5">
                <div className="w-16 h-16 mx-auto rounded-full bg-[#24483C] text-[#EDF3EE] flex items-center justify-center text-2xl font-bold font-serif shadow-md border-2 border-[#FFFFFF] overflow-hidden">
                  {user.photoURL ? (
                    <img src={user.photoURL} alt={user.displayName || 'User'} className="w-full h-full object-cover" />
                  ) : (
                    (user.displayName || user.email || 'U')[0].toUpperCase()
                  )}
                </div>
                <h3 className="text-base font-serif font-bold text-[#252E29] pt-1">
                  {user.displayName || 'Clinical Reviewer'}
                </h3>
                <p className="text-xs text-[#627067] font-mono truncate">{user.email || 'Anonymous Guest'}</p>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-xs bg-[#24483C]/15 text-[#24483C] text-[11px] font-bold border border-[#24483C]/30 mt-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#24483C]" />
                  <span>
                    {user.provider === 'google-gis'
                      ? 'Google Identity Verified'
                      : user.provider === 'firebase-google'
                      ? 'Firebase Google Verified'
                      : user.isAnonymous
                      ? 'Guest Sandbox'
                      : 'Email Authenticated'}
                  </span>
                </div>
              </div>

              {/* Database Provenance Box */}
              <div className="p-3.5 bg-[#F7F8F5] rounded-xs border border-[#E3E9E3] space-y-2 text-xs">
                <div className="flex items-center gap-2 text-[#627067]">
                  <Database className="w-4 h-4 text-[#C47B5A] shrink-0" />
                  <span className="truncate">
                    Account ID:{' '}
                    <strong className="font-mono text-[#252E29]">
                      users/{user.uid}/
                    </strong>
                  </span>
                </div>
                <div className="flex items-center gap-2 text-[#24483C] font-bold">
                  <CheckCircle2 className="w-4 h-4 text-[#24483C] shrink-0" />
                  <span>Cloud account storage ({sqlSyncStatus})</span>
                </div>
              </div>

              <div className="pt-2 flex flex-col gap-2">
                <button
                  onClick={onClose}
                  className="w-full py-2.5 px-4 bg-[#24483C] hover:bg-[#1B372D] text-[#FFFFFF] text-xs font-semibold rounded-xs shadow-xs transition-colors cursor-pointer text-center"
                >
                  Continue to Evidence Studio
                </button>
                <button
                  onClick={async () => {
                    await signOutUser();
                  }}
                  className="w-full py-2 px-4 border border-[#E3E9E3] bg-[#FFFFFF] hover:bg-[#F7F8F5] text-[#252E29] text-xs font-medium rounded-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <LogOut className="w-3.5 h-3.5 text-[#627067]" />
                  <span>Switch account / Sign out</span>
                </button>
              </div>
            </div>
          ) : (
            /* 2. Authentication Tabs & Forms */
            <div className="space-y-4">
              {/* Tabs Switcher */}
              <div className="flex rounded-xs bg-[#F7F8F5] p-1 text-xs font-medium border border-[#E3E9E3]">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('google');
                    setLocalError(null);
                  }}
                  className={`flex-1 py-1.5 rounded-xs text-center transition-all cursor-pointer ${
                    activeTab === 'google'
                      ? 'bg-[#FFFFFF] text-[#24483C] font-bold shadow-xs'
                      : 'text-[#627067] hover:text-[#252E29]'
                  }`}
                >
                  Google GIS
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('email');
                    setLocalError(null);
                  }}
                  className={`flex-1 py-1.5 rounded-xs text-center transition-all cursor-pointer ${
                    activeTab === 'email'
                      ? 'bg-[#FFFFFF] text-[#24483C] font-bold shadow-xs'
                      : 'text-[#627067] hover:text-[#252E29]'
                  }`}
                >
                  Email
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('guest');
                    setLocalError(null);
                  }}
                  className={`flex-1 py-1.5 rounded-xs text-center transition-all cursor-pointer ${
                    activeTab === 'guest'
                      ? 'bg-[#FFFFFF] text-[#24483C] font-bold shadow-xs'
                      : 'text-[#627067] hover:text-[#252E29]'
                  }`}
                >
                  1-Click Guest
                </button>
              </div>

              {/* Error Message Alert */}
              {displayedError && (
                <div className="p-3 bg-[#24483C]/10 border border-[#24483C]/30 rounded-xs text-xs text-[#24483C] flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-[#24483C] shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p>{displayedError}</p>
                  </div>
                </div>
              )}

              {/* Google Identity Services uses a real credential exchange with Firebase. */}
              {activeTab === 'google' && (
                <div className="space-y-3 pt-1">
                  <div className="text-center space-y-1">
                    <h3 className="text-sm font-serif font-bold text-[#252E29]">Sign in with Google</h3>
                    <p className="text-xs text-[#627067]">
                      Your account is verified by Firebase before any cloud data is accessed.
                    </p>
                  </div>
                  <div ref={gisContainerRef} className="flex min-h-11 justify-center" />
                  <button
                    type="button"
                    onClick={handlePopupClick}
                    disabled={isSubmitting || authLoading}
                    className="w-full rounded-xs border border-[#E3E9E3] bg-[#FFFFFF] px-4 py-2.5 text-xs font-semibold text-[#252E29] transition-colors hover:bg-[#F7F8F5] disabled:opacity-50"
                  >
                    Try Google account chooser
                  </button>
                  <p className="text-center text-[11px] leading-relaxed text-[#627067]">
                    If sign-in is unavailable, ask the project owner to enable this provider in Firebase Authentication.
                  </p>
                </div>
              )}

              {/* TAB 2: Standard Email / Password Sign In */}
              {activeTab === 'email' && (
                <form onSubmit={handleEmailSubmit} className="space-y-3 pt-1">
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-xs font-serif font-bold text-[#252E29]">
                      {isSignUp ? 'Create your reviewer account' : 'Sign in with email'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsSignUp(!isSignUp)}
                      className="text-[11px] text-[#24483C] hover:underline font-bold cursor-pointer font-mono"
                    >
                      {isSignUp ? 'Have an account? Sign In' : 'New? Create account'}
                    </button>
                  </div>

                  {isSignUp && (
                    <div>
                      <label className="block text-[10px] font-mono uppercase text-[#627067] font-bold mb-1">Full Name</label>
                      <div className="relative">
                        <User className="w-4 h-4 text-[#627067] absolute left-3 top-2.5" />
                        <input
                          type="text"
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder="Dr. Raunak Roy"
                          className="w-full pl-9 pr-3 py-2 text-xs bg-[#F7F8F5] border border-[#E3E9E3] text-[#252E29] rounded-xs focus:outline-hidden focus:border-[#24483C]"
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-[10px] font-mono uppercase text-[#627067] font-bold mb-1">Email address</label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#627067] absolute left-3 top-2.5" />
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="reviewer@clinic.org"
                        className="w-full pl-9 pr-3 py-2 text-xs bg-[#F7F8F5] border border-[#E3E9E3] text-[#252E29] rounded-xs focus:outline-hidden focus:border-[#24483C]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-mono uppercase text-[#627067] font-bold mb-1">Password</label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#627067] absolute left-3 top-2.5" />
                      <input
                        type="password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full pl-9 pr-3 py-2 text-xs bg-[#F7F8F5] border border-[#E3E9E3] text-[#252E29] rounded-xs focus:outline-hidden focus:border-[#24483C]"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting || authLoading || !email.trim() || !password}
                    className="w-full py-2.5 px-4 bg-[#24483C] hover:bg-[#1B372D] text-[#FFFFFF] text-xs font-semibold rounded-xs shadow-xs transition-colors cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5 mt-2"
                  >
                    {isSubmitting ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Verifying...</span>
                      </>
                    ) : (
                      <>
                        <span>{isSignUp ? 'Create Account' : 'Sign In'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                </form>
              )}

              {/* TAB 3: 1-Click Guest / Demo Mode */}
              {activeTab === 'guest' && (
                <div className="space-y-4 pt-1">
                  <div className="p-4 bg-[#F7F8F5] border border-[#E3E9E3] rounded-xs space-y-2">
                    <div className="flex items-center gap-2 text-[#24483C] font-bold text-xs">
                      <Sparkles className="w-4 h-4 text-[#C47B5A]" />
                      <span>Instant 1-Click Demo Sandbox</span>
                    </div>
                    <p className="text-[11px] text-[#627067] leading-relaxed">
                      Explore the studio immediately with pre-loaded metabolic clinical trials, claim ledgers, and social carousels without entering credentials.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleGuestClick}
                    disabled={isSubmitting || authLoading}
                    className="w-full py-2.5 px-4 bg-[#24483C] hover:bg-[#1B372D] text-[#FFFFFF] text-xs font-semibold rounded-xs shadow-xs transition-colors cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isSubmitting ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Entering Sandbox...</span>
                      </>
                    ) : (
                      <>
                        <UserCheck className="w-4 h-4" />
                        <span>Continue as Guest Reviewer</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              {/* Footer Notice */}
              <div className="pt-3 border-t border-[#E3E9E3] flex items-center justify-between text-[11px] text-[#627067]">
                <span className="flex items-center gap-1.5 font-medium">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#24483C]" />
                  <span>Isolated User Workspace</span>
                </span>
                <span className="font-mono text-[10px] text-[#627067]">
                  Dual-Auth Active
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
