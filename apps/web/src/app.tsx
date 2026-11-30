import { lazy, Suspense, useLayoutEffect, useRef } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { PublicLayout } from '@/layouts/public-layout';
import { AppLayout } from '@/layouts/app-layout';
import { Landing } from '@/pages/landing';
import { AuthPage } from '@/pages/auth';
import { AccountPage } from '@/pages/account';
import { RegistrationProvider, SessionProvider } from '@/components/auth-provider';
import { DocsPage, FeaturesPage, NotFoundPage, PricingPage } from '@/pages/public-pages';
import { Skeleton } from '@/components/ui/primitives';
import { navigation } from '@/lib/navigation';

const WorkspacePage = lazy(() =>
  import('@/pages/workspace').then((m) => ({ default: m.WorkspacePage })),
);

function RouteEffects() {
  const { pathname, hash } = useLocation();
  const previous = useRef(pathname);
  useLayoutEffect(() => {
    const page = navigation.find((n) => n.path === pathname);
    const titles: Record<string, string> = {
      '/': 'Gobernanza de versiones',
      '/features': 'Funciones',
      '/pricing': 'Planes',
      '/login': 'Iniciar sesión',
      '/register': 'Crear cuenta',
      '/register/organization': 'Registrar organización',
      '/forgot-password': 'Recuperar acceso',
      '/account': 'Cuenta y organizaciones',
      '/docs': 'Documentación',
    };
    document.title = `ReleaseVantra | ${page?.title ?? titles[pathname] ?? 'Prototipo A2'}`;
    let frame = 0;
    let active = true;
    if (hash) {
      frame = requestAnimationFrame(() => {
        // Fonts and the scroll scenes can change every section's document position.
        // Let their layout updates finish before placing an explicitly selected anchor.
        void document.fonts.ready.then(() => {
          if (!active) return;
          frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(() => {
              document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'instant' });
            });
          });
        });
      });
    } else {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      if (previous.current !== pathname) {
        const main = document.getElementById('main');
        if (main) {
          main.tabIndex = -1;
          main.focus({ preventScroll: true });
        }
      }
    }
    previous.current = pathname;
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted && pathname === '/' && !hash)
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    };
    window.addEventListener('pageshow', onPageShow);
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [pathname, hash]);
  return null;
}

export function App() {
  return (
    <BrowserRouter>
      <SessionProvider>
        <RouteEffects />
        <Routes>
          <Route element={<PublicLayout />}>
            <Route index element={<Landing />} />
            <Route path="features" element={<FeaturesPage />} />
            <Route path="pricing" element={<PricingPage />} />
            <Route path="login" element={<AuthPage key="login" mode="login" />} />
            <Route path="register" element={<RegistrationProvider />}>
              <Route index element={<AuthPage key="register" mode="register" />} />
              <Route
                path="organization"
                element={<AuthPage key="organization" mode="organization" />}
              />
            </Route>
            <Route path="account" element={<AccountPage />} />
            <Route path="forgot-password" element={<AuthPage key="forgot" mode="forgot" />} />
            <Route path="invite/:token" element={<AuthPage key="invite" mode="invite" />} />
            <Route path="docs" element={<DocsPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
          <Route path="app" element={<AppLayout />}>
            {[
              '',
              'projects',
              'projects/:id',
              'versions',
              'requests',
              'requests/new',
              'requests/:id',
              'approvals',
              'executions',
              'incidents',
              'audit',
              'integrations/github',
              'members',
              'subscription',
              'policies',
              'intelligence',
              'settings',
            ].map((path) => (
              <Route
                key={path}
                path={path}
                element={
                  <Suspense fallback={<Skeleton />}>
                    <WorkspacePage />
                  </Suspense>
                }
              />
            ))}
            <Route path="*" element={<NotFoundPage embedded />} />
          </Route>
        </Routes>
      </SessionProvider>
    </BrowserRouter>
  );
}
