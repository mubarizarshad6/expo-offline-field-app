import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { config } from '@/lib/config';
import { supabase } from '@/lib/supabase';
import { DEMO_USER } from '@/remote/demoData';

import type { SessionUser } from './createServices';

type Status = 'loading' | 'signedIn' | 'signedOut';

interface SessionValue {
  status: Status;
  user: SessionUser | null;
  sendCode(email: string): Promise<void>;
  verifyCode(email: string, code: string): Promise<void>;
  signOut(): Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>(config.mode === 'demo' ? 'signedIn' : 'loading');
  const [user, setUser] = useState<SessionUser | null>(config.mode === 'demo' ? DEMO_USER : null);

  useEffect(() => {
    if (config.mode === 'demo') return;
    const client = supabase();
    const apply = async (sessionUser: { id: string; email?: string } | null) => {
      if (!sessionUser) {
        setUser(null);
        setStatus('signedOut');
        return;
      }
      const { data: org } = await client.from('orgs').select('name').limit(1).maybeSingle();
      const email = sessionUser.email ?? '';
      setUser({ id: sessionUser.id, email, name: email.split('@')[0] ?? email, company: org?.name ?? 'No organisation yet' });
      setStatus('signedIn');
    };
    client.auth.getSession().then(({ data }) => apply(data.session?.user ?? null));
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') void apply(session?.user ?? null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const value = useMemo<SessionValue>(
    () => ({
      status,
      user,
      async sendCode(email) {
        const { error } = await supabase().auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
        if (error) throw error;
      },
      async verifyCode(email, code) {
        const { error } = await supabase().auth.verifyOtp({ email, token: code, type: 'email' });
        if (error) throw error;
      },
      async signOut() {
        if (config.mode === 'demo') return;
        await supabase().auth.signOut();
      },
    }),
    [status, user],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside SessionProvider');
  return value;
}
