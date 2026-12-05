'use client';

import React, { createContext, useContext, useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { onAuthStateChanged, User, signOut, GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { doc, getDoc, setDoc, onSnapshot, collection, query, where, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase/client';
import { BusinessMember, UserProfile } from '@/lib/types';
import { TenantProvider } from './TenantContext';
import { OperationalDataProvider } from './OperationalDataContext';
import { isSuperAdminEmail } from '@/lib/superAdmins';
import { isValidStaffRole } from '@/lib/permissions';
import { getFastIdToken, clearFastIdToken, invalidateSWR, markClientHydrated } from '@/lib/swrCache';

interface AuthContextType {
  user: User | null;
  userProfile: UserProfile | null;
  isAdmin: boolean;
  isPlatformAdmin: boolean;
  memberships: BusinessMember[];
  membershipsLoaded: boolean;
  activeBusinessId: string;
  setActiveBusinessId: (businessId: string, options?: { force?: boolean }) => void;
  loading: boolean;
  signInWithGoogle: () => Promise<User>;
  linkPhoneToProfile: (phone: string, regNumber?: string, name?: string, businessId?: string) => Promise<any>;
  refreshUserProfile: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  userProfile: null,
  isAdmin: false,
  isPlatformAdmin: false,
  memberships: [],
  membershipsLoaded: false,
  activeBusinessId: '',
  setActiveBusinessId: () => {},
  loading: true,
  signInWithGoogle: async () => { throw new Error('Not implemented'); },
  linkPhoneToProfile: async () => { throw new Error('Not implemented'); },
  refreshUserProfile: async () => {},
  logout: async () => {},
});

const ACTIVE_BUSINESS_STORAGE_KEY = 'cycleflow_active_business_id';
const AUTH_SNAPSHOT_STORAGE_KEY = 'cycleflow_auth_snapshot_v1';

interface CachedAuthSnapshot {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  userProfile: UserProfile;
  memberships: BusinessMember[];
  isAdmin: boolean;
  isPlatformAdmin: boolean;
  activeBusinessId: string;
}

function createHydratedUserProxy(snapshot: CachedAuthSnapshot): User {
  const proxy = {
    uid: snapshot.uid,
    email: snapshot.email,
    displayName: snapshot.displayName,
    photoURL: snapshot.photoURL,
    emailVerified: true,
    isAnonymous: false,
    getIdToken: (forceRefresh?: boolean) => getFastIdToken(auth.currentUser, forceRefresh),
  };
  return proxy as unknown as User;
}

function readCachedAuthSnapshot(): CachedAuthSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(AUTH_SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedAuthSnapshot;
    if (!parsed || !parsed.uid || !parsed.userProfile) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedAuthSnapshot(snapshot: CachedAuthSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(AUTH_SNAPSHOT_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

function clearCachedAuthSnapshot(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(AUTH_SNAPSHOT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Deterministic SSR-safe defaults so server HTML and initial client hydration match 100%
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState<boolean>(false);
  const [memberships, setMemberships] = useState<BusinessMember[]>([]);
  const [membershipsLoaded, setMembershipsLoaded] = useState(false);
  const [activeBusinessId, setActiveBusinessIdState] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);

  // Store the active Firestore membership listener to unsubscribe immediately on logout
  const memberUnsubscribeRef = useRef<(() => void) | null>(null);
  const activeBusinessIdRef = useRef<string>('');
  useEffect(() => {
    activeBusinessIdRef.current = activeBusinessId;
  }, [activeBusinessId]);

  const setActiveBusinessId = useCallback((businessId: string, options?: { force?: boolean }) => {
    if (
      !options?.force &&
      !isPlatformAdmin &&
      memberships.length > 0 &&
      businessId &&
      !memberships.some((m) => m.businessId === businessId)
    ) {
      console.warn(`Unauthorized attempt to switch to business ${businessId}`);
      return;
    }
    setActiveBusinessIdState(businessId);
    if (typeof window !== 'undefined') {
      if (businessId) {
        localStorage.setItem(ACTIVE_BUSINESS_STORAGE_KEY, businessId);
        if (options?.force) {
          setIsAdmin(true);
          document.cookie = 'cf_admin_session=true; path=/; SameSite=Lax';
        }
      } else {
        localStorage.removeItem(ACTIVE_BUSINESS_STORAGE_KEY);
      }
    }
  }, [isPlatformAdmin, memberships]);

  useEffect(() => {
    let cancelled = false;
    markClientHydrated();

    // Immediately hydrate cached auth snapshot on client mount (~0ms) before Firebase Auth finishes round-trip
    const initialSnapshot = readCachedAuthSnapshot();
    const storedBizId = localStorage.getItem(ACTIVE_BUSINESS_STORAGE_KEY) || '';
    if (initialSnapshot) {
      setUser((prev) => prev || createHydratedUserProxy(initialSnapshot));
      setUserProfile((prev) => prev || initialSnapshot.userProfile);
      setIsAdmin(initialSnapshot.isAdmin);
      setIsPlatformAdmin(initialSnapshot.isPlatformAdmin);
      setMemberships(initialSnapshot.memberships || []);
      setActiveBusinessIdState(storedBizId || initialSnapshot.activeBusinessId || '');
      if (initialSnapshot.isAdmin) {
        document.cookie = 'cf_admin_session=true; path=/; SameSite=Lax';
      }
      if (initialSnapshot.isPlatformAdmin) {
        document.cookie = 'cf_platform_admin=true; path=/; SameSite=Lax';
      }
      setLoading(false);
    } else if (storedBizId) {
      setActiveBusinessIdState(storedBizId);
    }

    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (cancelled) return;
      // 1. Unsubscribe any existing membership listeners before switching auth state
      if (memberUnsubscribeRef.current) {
        memberUnsubscribeRef.current();
        memberUnsubscribeRef.current = null;
      }

      if (firebaseUser) {
        // Only show loading spinner if we don't already have an optimistic snapshot for this user
        const cached = readCachedAuthSnapshot();
        if (!cached || cached.uid !== firebaseUser.uid) {
          setLoading(true);
        }

        // Pre-warm the fast ID token cache in the background
        getFastIdToken(firebaseUser).catch(() => {});
        setUser(firebaseUser);

        try {
          // 2. Start User Profile fetch and businessMembers listener in parallel
          const userDocRef = doc(db, 'users', firebaseUser.uid);
          const profilePromise = (async (): Promise<UserProfile> => {
            const userSnap = await getDoc(userDocRef);

            let profile: UserProfile;
            if (userSnap.exists()) {
              profile = { uid: userSnap.id, ...userSnap.data() } as UserProfile;
            } else {
              profile = {
                uid: firebaseUser.uid,
                email: firebaseUser.email || '',
                displayName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'User',
                photoUrl: firebaseUser.photoURL || undefined,
                isPlatformAdmin: false,
                createdAt: serverTimestamp() as any,
                updatedAt: serverTimestamp() as any,
              };
              await setDoc(userDocRef, profile, { merge: true }).catch(console.error);
            }
            const superAdminByEmail = isSuperAdminEmail(firebaseUser.email);
            const effectiveIsPlatformAdmin = profile.isPlatformAdmin === true || superAdminByEmail;

            if (superAdminByEmail && !profile.isPlatformAdmin) {
              profile.isPlatformAdmin = true;
              await setDoc(userDocRef, { isPlatformAdmin: true }, { merge: true }).catch(console.error);
            }

            if (!cancelled) {
              setUserProfile(profile);
              setIsPlatformAdmin(effectiveIsPlatformAdmin);
            }

            // Sync localStorage for legacy portal widgets if user already has phone
            if (typeof window !== 'undefined' && profile.phone) {
              try {
                const existing = JSON.parse(localStorage.getItem('cycleflow_customer') || '{}');
                localStorage.setItem(
                  'cycleflow_customer',
                  JSON.stringify({
                    ...existing,
                    name: profile.displayName || existing.name || firebaseUser.displayName || 'Rider',
                    phone: profile.phone,
                    regNum: profile.registrationNumber || existing.regNum || '',
                  })
                );
              } catch (err) {
                console.error('Failed to sync customer localStorage:', err);
              }
            }

            return profile;
          })();

          // 3. Listen to user's business memberships in parallel without waiting for profile getDoc
          const memQuery = query(
            collection(db, 'businessMembers'),
            where('userId', '==', firebaseUser.uid),
            where('status', '==', 'active')
          );

          const unsubscribeMemberships = onSnapshot(
            memQuery,
            async (snap) => {
              if (cancelled) return;
              const memList: BusinessMember[] = [];
              snap.forEach((d) => {
                memList.push({ id: d.id, ...d.data() } as BusinessMember);
              });

              setMemberships(memList);

              const profile = await profilePromise;
              if (cancelled || auth.currentUser?.uid !== firebaseUser.uid) return;

              const superAdminByEmail = isSuperAdminEmail(firebaseUser.email);
              const effectiveIsPlatformAdmin = profile.isPlatformAdmin === true || superAdminByEmail;
              const staffMemberships = memList.filter(
                (m) =>
                  isValidStaffRole(m.role) ||
                  (Array.isArray(m.roles) && m.roles.some((r) => isValidStaffRole(r)))
              );

              let resolvedIsAdmin = false;
              let resolvedBusinessId = '';
              const currentActive =
                activeBusinessIdRef.current ||
                (typeof window !== 'undefined' ? localStorage.getItem(ACTIVE_BUSINESS_STORAGE_KEY) || '' : '');

              if (staffMemberships.length > 0) {
                resolvedIsAdmin = true;
                setIsAdmin(true);
                document.cookie = 'cf_admin_session=true; path=/; SameSite=Lax';
                if (effectiveIsPlatformAdmin) {
                  document.cookie = 'cf_platform_admin=true; path=/; SameSite=Lax';
                }

                if (currentActive && staffMemberships.some((m) => m.businessId === currentActive)) {
                  resolvedBusinessId = currentActive;
                } else if (
                  profile.lastActiveBusinessId &&
                  staffMemberships.some((m) => m.businessId === profile.lastActiveBusinessId)
                ) {
                  resolvedBusinessId = profile.lastActiveBusinessId;
                } else {
                  resolvedBusinessId = staffMemberships[0].businessId;
                }
                setActiveBusinessIdState(resolvedBusinessId);
                if (typeof window !== 'undefined' && resolvedBusinessId) {
                  localStorage.setItem(ACTIVE_BUSINESS_STORAGE_KEY, resolvedBusinessId);
                }
              } else if (effectiveIsPlatformAdmin) {
                // Platform admin with no direct membership defaults to selected or first business
                resolvedIsAdmin = true;
                setIsAdmin(true);
                document.cookie = 'cf_admin_session=true; path=/; SameSite=Lax';
                document.cookie = 'cf_platform_admin=true; path=/; SameSite=Lax';

                resolvedBusinessId = currentActive || profile.lastActiveBusinessId || 'swift-pedals';
                setActiveBusinessIdState(resolvedBusinessId);
                if (typeof window !== 'undefined') {
                  localStorage.setItem(ACTIVE_BUSINESS_STORAGE_KEY, resolvedBusinessId);
                }
              } else {
                // Regular customer or rider
                resolvedIsAdmin = false;
                setIsAdmin(false);
                document.cookie = 'cf_admin_session=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax';
                resolvedBusinessId = currentActive || memList[0]?.businessId || profile.lastActiveBusinessId || '';
                setActiveBusinessIdState(resolvedBusinessId);
              }

              writeCachedAuthSnapshot({
                uid: firebaseUser.uid,
                email: firebaseUser.email,
                displayName: firebaseUser.displayName,
                photoURL: firebaseUser.photoURL,
                userProfile: profile,
                memberships: memList,
                isAdmin: resolvedIsAdmin,
                isPlatformAdmin: effectiveIsPlatformAdmin,
                activeBusinessId:
                  resolvedBusinessId ||
                  (typeof window !== 'undefined'
                    ? localStorage.getItem(ACTIVE_BUSINESS_STORAGE_KEY) || ''
                    : ''),
              });

              setMembershipsLoaded(true);
              setLoading(false);
            },
            (error) => {
              if (cancelled) return;
              // Only log if user is still authenticated (avoids false-positive logs during logout teardown)
              if (auth.currentUser) {
                console.error('Error fetching memberships:', error);
              }
              setMembershipsLoaded(true);
              setLoading(false);
            }
          );

          memberUnsubscribeRef.current = unsubscribeMemberships;
          await profilePromise;
        } catch (error) {
          if (!cancelled) {
            console.error('Error initializing user session:', error);
            setMembershipsLoaded(true);
            setLoading(false);
          }
        }
      } else {
        if (cancelled) return;
        clearCachedAuthSnapshot();
        clearFastIdToken();
        if (typeof document !== 'undefined') {
          document.cookie = 'cf_admin_session=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax';
          document.cookie = 'cf_platform_admin=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax';
        }
        setUser(null);
        setUserProfile(null);
        setIsAdmin(false);
        setIsPlatformAdmin(false);
        setMemberships([]);
        setMembershipsLoaded(true);
        setActiveBusinessIdState('');
        if (typeof window !== 'undefined') {
          localStorage.removeItem(ACTIVE_BUSINESS_STORAGE_KEY);
        }
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
      if (memberUnsubscribeRef.current) {
        memberUnsubscribeRef.current();
        memberUnsubscribeRef.current = null;
      }
      unsubscribeAuth();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const result = await signInWithPopup(auth, provider);
    return result.user;
  }, []);

  const refreshUserProfile = useCallback(async () => {
    if (!auth.currentUser) return;
    try {
      const userDocRef = doc(db, 'users', auth.currentUser.uid);
      const snap = await getDoc(userDocRef);
      if (snap.exists()) {
        const updated = { uid: snap.id, ...snap.data() } as UserProfile;
        setUserProfile(updated);
        if (typeof window !== 'undefined' && updated.phone) {
          try {
            const existing = JSON.parse(localStorage.getItem('cycleflow_customer') || '{}');
            localStorage.setItem(
              'cycleflow_customer',
              JSON.stringify({
                ...existing,
                name: updated.displayName || existing.name || auth.currentUser.displayName || 'Rider',
                phone: updated.phone,
                regNum: updated.registrationNumber || existing.regNum || '',
              })
            );
          } catch {}
        }
      }
    } catch (err) {
      console.error('Failed to refresh user profile:', err);
    }
  }, []);

  const linkPhoneToProfile = useCallback(async (phone: string, regNumber?: string, name?: string, businessId?: string) => {
    if (!auth.currentUser) {
      throw new Error('You must be signed in to link a profile');
    }

    const token = await getFastIdToken(auth.currentUser);
    const res = await fetch('/api/customers/link-profile', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        phone,
        registrationNumber: regNumber,
        name,
        businessId,
      }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to link profile');
    }

    const data = await res.json();

    // Update local user profile state immediately
    setUserProfile((prev) =>
      prev
        ? {
            ...prev,
            phone: data.profile.phone,
            registrationNumber: data.profile.registrationNumber,
            displayName: data.profile.displayName || prev.displayName,
            linkedCustomerIds: data.profile.linkedCustomerIds,
          }
        : null
    );

    // Sync localStorage
    if (typeof window !== 'undefined' && data.profile.phone) {
      try {
        const existing = JSON.parse(localStorage.getItem('cycleflow_customer') || '{}');
        localStorage.setItem(
          'cycleflow_customer',
          JSON.stringify({
            ...existing,
            name: data.profile.displayName || existing.name || auth.currentUser?.displayName || 'Rider',
            phone: data.profile.phone,
            regNum: data.profile.registrationNumber || existing.regNum || '',
          })
        );
      } catch {}
    }

    return data;
  }, []);

  const logout = useCallback(async () => {
    try {
      // Cleanly detach active Firestore listeners BEFORE logging out of Firebase Auth
      if (memberUnsubscribeRef.current) {
        memberUnsubscribeRef.current();
        memberUnsubscribeRef.current = null;
      }

      clearCachedAuthSnapshot();
      clearFastIdToken();
      invalidateSWR();

      document.cookie = 'cf_admin_session=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
      document.cookie = 'cf_platform_admin=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';

      await signOut(auth);
      setUser(null);
      setUserProfile(null);
      setIsAdmin(false);
      setIsPlatformAdmin(false);
      setMemberships([]);
      setActiveBusinessIdState('');
      if (typeof window !== 'undefined') {
        localStorage.removeItem(ACTIVE_BUSINESS_STORAGE_KEY);
      }
    } catch (error) {
      console.error('Error signing out:', error);
    }
  }, []);

  const contextValue = useMemo(
    () => ({
      user,
      userProfile,
      isAdmin,
      isPlatformAdmin,
      memberships,
      membershipsLoaded,
      activeBusinessId,
      setActiveBusinessId,
      loading,
      signInWithGoogle,
      linkPhoneToProfile,
      refreshUserProfile,
      logout,
    }),
    [
      user,
      userProfile,
      isAdmin,
      isPlatformAdmin,
      memberships,
      membershipsLoaded,
      activeBusinessId,
      setActiveBusinessId,
      loading,
      signInWithGoogle,
      linkPhoneToProfile,
      refreshUserProfile,
      logout,
    ]
  );

  return (
    <AuthContext.Provider value={contextValue}>
      <TenantProvider
        activeBusinessId={activeBusinessId}
        memberships={memberships}
        isPlatformAdmin={isPlatformAdmin}
        onSwitchBusiness={setActiveBusinessId}
      >
        <OperationalDataProvider
          isAuthenticated={Boolean(user)}
          isAdmin={isAdmin}
          isPlatformAdmin={isPlatformAdmin}
        >
          {children}
        </OperationalDataProvider>
      </TenantProvider>
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
