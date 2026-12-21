import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, setPersistence, browserSessionPersistence } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../firebase/firebaseConfig';

const AuthContext = createContext();

function resolveStaffRole(email) {
  if (!email) return null;
  const lower = email.toLowerCase().trim();
  if (lower === 'admin@sprout.app' || lower === 'payment@sprout.com' || lower.includes('payment') || lower.includes('admin')) {
    return 'payment_staff';
  }
  if (lower === 'data@sprout.app' || lower === 'report@sprout.com' || lower.includes('report')) {
    return 'report_staff';
  }
  return 'payment_staff';
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Lookup timeout')), ms))
  ]);
}

function readCachedStaff() {
  try {
    const saved = localStorage.getItem('sprout_local_staff');
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const initialCached = readCachedStaff();
  const [currentUser, setCurrentUser] = useState(initialCached);
  const [staffRole, setStaffRole] = useState(initialCached?.role || null);
  const [loading, setLoading] = useState(() => !initialCached);

  useEffect(() => {
    setPersistence(auth, browserSessionPersistence).catch(() => {});

    // Never leave UI blocked if Firebase auth takes too long on slow connections
    const safetyTimer = setTimeout(() => setLoading(false), 1200);

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      clearTimeout(safetyTimer);

      if (user) {
        // Resolve role immediately so UI never stalls waiting on Firestore
        const immediateRole = resolveStaffRole(user.email);
        const immediateUser = {
          uid: user.uid,
          email: user.email,
          displayName: user.displayName || (immediateRole === 'payment_staff' ? 'Payment Team' : 'Report Team'),
          role: immediateRole,
          active: true
        };
        setStaffRole(immediateRole);
        setCurrentUser(immediateUser);
        localStorage.setItem('sprout_local_staff', JSON.stringify(immediateUser));
        setLoading(false);

        // Silently verify Firestore profile in background with short timeout
        try {
          const staffSnap = await withTimeout(getDoc(doc(db, 'staffUsers', user.uid)), 1500);
          if (staffSnap.exists() && staffSnap.data().active === true) {
            const fsData = staffSnap.data();
            const fsRole = fsData.role || immediateRole;
            const enriched = { ...immediateUser, ...fsData, role: fsRole };
            setStaffRole(fsRole);
            setCurrentUser(enriched);
            localStorage.setItem('sprout_local_staff', JSON.stringify({
              uid: user.uid,
              email: user.email,
              displayName: fsData.displayName || immediateUser.displayName,
              role: fsRole
            }));
          }
        } catch {
          // Immediate role already active
        }
        return;
      }

      const cached = readCachedStaff();
      if (cached) {
        setCurrentUser(cached);
        setStaffRole(cached.role);
      } else {
        setCurrentUser(null);
        setStaffRole(null);
      }
      setLoading(false);
    });

    return () => {
      clearTimeout(safetyTimer);
      unsubscribe();
    };
  }, []);

  const setStaffSession = (staffObj) => {
    localStorage.setItem('sprout_local_staff', JSON.stringify(staffObj));
    setCurrentUser(staffObj);
    setStaffRole(staffObj.role);
    setLoading(false);
  };

  const logout = async () => {
    localStorage.removeItem('sprout_local_staff');
    setCurrentUser(null);
    setStaffRole(null);
    await signOut(auth).catch(() => {});
  };

  const value = {
    currentUser,
    staffRole,
    loading,
    setStaffSession,
    logout
  };

  return (
    <AuthContext.Provider value={value}>
      {!loading && children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
