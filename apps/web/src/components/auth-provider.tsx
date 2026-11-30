import { useMemo, useState, type ReactNode } from 'react';
import { Outlet } from 'react-router-dom';
import type { AuthProfile, PersonRegistration } from '@releasevantra/shared';
import { SessionContext, RegistrationContext } from '@/lib/auth-context';
export function SessionProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<AuthProfile | null>(null);
  const value = useMemo(() => ({ profile, setProfile }), [profile]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
/** Scoped to /register: leaving the flow or refreshing discards credentials from memory. */
export function RegistrationProvider() {
  const [person, setPerson] = useState<PersonRegistration | null>(null);
  const value = useMemo(() => ({ person, setPerson }), [person]);
  return (
    <RegistrationContext.Provider value={value}>
      <Outlet />
    </RegistrationContext.Provider>
  );
}
