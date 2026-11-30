import { createContext, useContext } from 'react';
import type { AuthProfile, PersonRegistration } from '@releasevantra/shared';
export const SessionContext = createContext<{
  profile: AuthProfile | null;
  setProfile: (profile: AuthProfile | null) => void;
} | null>(null);
export function useSession() {
  const context = useContext(SessionContext);
  if (!context) throw new Error('Falta SessionProvider.');
  return context;
}
export const RegistrationContext = createContext<{
  person: PersonRegistration | null;
  setPerson: (person: PersonRegistration | null) => void;
} | null>(null);
export function useRegistration() {
  return useContext(RegistrationContext);
}
