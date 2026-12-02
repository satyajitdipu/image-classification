import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, User } from '../api';

interface Auth {
  user: User | null;
  loading: boolean;
  error: string;
  login: (username: string, password: string) => Promise<void>;
  signup: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  retry: () => void;
}

const AuthContext = createContext<Auth | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const retry = useCallback(() => {
    setLoading(true);
    setError('');
    api.me()
      .then(({ user }) => setUser(user))
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    // Earlier versions kept the password here in plaintext.
    ['username', 'password', 'isLoggedIn'].forEach((key) => localStorage.removeItem(key));
    retry();
  }, [retry]);

  const value = useMemo<Auth>(() => ({
    user, loading, error, retry,
    login: async (u, p) => setUser((await api.login(u, p)).user),
    signup: async (u, p) => setUser((await api.signup(u, p)).user),
    logout: async () => { await api.logout(); setUser(null); },
  }), [user, loading, error, retry]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth must be used inside AuthProvider');
  return auth;
}
