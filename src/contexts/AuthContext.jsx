import { createContext, useContext, useState, useEffect } from 'react';
import { 
  createUserWithEmailAndPassword, 
  signInWithEmailAndPassword, 
  signOut, 
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithPopup,
  sendPasswordResetEmail
} from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { track, identify } from '../services/analytics';
import AppSplash from '../components/ui/AppSplash';
import { clearHomeSnapshots } from '../services/homeSnapshot';

const AuthContext = createContext();

export function useAuth() {
  return useContext(AuthContext);
}

export function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  // users/{uid}.role: 'user' | 'support' | 'admin'. Support staff open the Admin console with only Data and
  // Customer Support (CEO, 2026-12-04); firestore.rules#isSupportStaff and functions/support.js#requireStaff agree.
  const [role, setRole] = useState('user');
  const [loading, setLoading] = useState(true);

  async function signup(email, password) {
    const userCredential = await createUserWithEmailAndPassword(auth, email, password);
    // Create the user profile immediately
    await setDoc(doc(db, "users", userCredential.user.uid), {
      email: userCredential.user.email,
      role: 'user'
    });
    track('sign_up', { method: 'email' });
    return userCredential;
  }

  async function login(email, password) {
    const cred = await signInWithEmailAndPassword(auth, email, password);
    track('login', { method: 'email' });
    return cred;
  }

  // Sends a password-reset email. Callers must not reveal whether the account exists.
  function resetPassword(email) {
    return sendPasswordResetEmail(auth, email);
  }

  function logout() {
    clearHomeSnapshots(); // the Home view saved on this device (services/homeSnapshot.js)
    return signOut(auth);
  }

  async function loginWithGoogle() {
    const provider = new GoogleAuthProvider();
    const result = await signInWithPopup(auth, provider);
    
    // Check if user document exists, if not create it
    const userRef = doc(db, "users", result.user.uid);
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) {
      await setDoc(userRef, {
        email: result.user.email,
        role: 'user'
      });
      track('sign_up', { method: 'google' });
    } else {
      track('login', { method: 'google' });
    }
    return result;
  }

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setCurrentUser(user);
      identify(user ? user.uid : null);

      // Show the app as soon as the account is known (mobile speed plan A2, 2026-12-05). The role only opens the
      // Admin console, so it loads after; before, every manager but the hardcoded admin waited for this read with
      // a blank screen. A cold load of /admin-console still waits: App decides isAdminView from the role at once.
      if (!window.location.pathname.startsWith('/admin-console')) setLoading(false);

      if (user) {
        // Hardcoded super-admin check
        if (user.email === 'justinemerick79@gmail.com') {
          setIsAdmin(true);
          setRole('admin');
        } else {
          // Check explicit role in Firestore
          try {
            const userSnap = await getDoc(doc(db, "users", user.uid));
            const r = userSnap.exists() ? userSnap.data().role : 'user';
            setIsAdmin(r === 'admin');
            setRole(r === 'admin' || r === 'support' ? r : 'user');
          } catch (e) {
            console.error("Error fetching user role:", e);
            setIsAdmin(false);
            setRole('user');
          }
        }
      } else {
        setIsAdmin(false);
        setRole('user');
      }
      
      setLoading(false);
    });

    return unsubscribe;
  }, []);

  const value = {
    currentUser,
    isAdmin,
    role,
    // Admin console access: admins and the support tier.
    isStaff: isAdmin || role === 'support',
    login,
    signup,
    logout,
    loginWithGoogle,
    resetPassword
  };

  return (
    <AuthContext.Provider value={value}>
      {loading ? <AppSplash /> : children}
    </AuthContext.Provider>
  );
}
