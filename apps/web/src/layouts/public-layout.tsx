import { useState, useRef, useCallback, useEffect } from 'react';
import { NavLink, Outlet, Link, useLocation } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useFocusTrap } from '@/hooks/use-focus-trap';
import { usePublicHeader } from '@/hooks/use-public-header';
import { Brand } from '@/components/brand';
import { Button } from '@/components/ui/button';

const publicLinks = [
  { to: '/features', label: 'Funciones', description: 'Conoce el producto' },
  { to: '/pricing', label: 'Planes', description: 'Encuentra tu espacio' },
  { to: '/#github', label: 'GitHub', description: 'Tu código, conectado' },
  { to: '/#security', label: 'Seguridad', description: 'Roles y trazabilidad' },
];

export function PublicLayout() {
  const { pathname } = useLocation();
  const identityPage =
    ['/login', '/register', '/register/organization', '/account', '/forgot-password'].includes(
      pathname,
    ) || pathname.startsWith('/invite/');
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useFocusTrap(open, ref, close);
  usePublicHeader(ref);
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)');
    const onResize = () => {
      if (desktop.matches) close();
    };
    desktop.addEventListener('change', onResize);
    return () => desktop.removeEventListener('change', onResize);
  }, [close]);
  return (
    <>
      <a className="skip-link" href="#main">
        Saltar al contenido
      </a>
      <header className="public-header" ref={ref} data-menu-open={open}>
        <div className="wrap header-inner">
          <Brand />
          <nav className="desktop-nav" aria-label="Navegación pública">
            {publicLinks.map(({ to, label }) => {
              const Component = to.includes('#') ? Link : NavLink;
              return (
                <Component key={to} to={to} className="public-nav-link">
                  <span className="public-link-label">{label}</span>
                </Component>
              );
            })}
          </nav>
          <div className="header-actions">
            <Link className="login-link public-nav-link" to="/login">
              <span className="public-link-label">Iniciar sesión</span>
            </Link>
            <Button asChild size="sm">
              <Link to="/register">Comenzar gratis</Link>
            </Button>
            <Button
              className="mobile-toggle public-menu-toggle"
              variant="ghost"
              size="icon"
              aria-label={open ? 'Cerrar navegación' : 'Abrir navegación'}
              aria-expanded={open}
              aria-controls="public-menu"
              onClick={() => setOpen(!open)}
            >
              <span className="menu-glyph" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
            </Button>
          </div>
        </div>
        <nav
          id="public-menu"
          className="mobile-menu"
          aria-label="Navegación pública móvil"
          aria-hidden={!open}
          inert={!open}
        >
          <div className="mobile-menu-heading">
            <span>Navegación</span>
            <span>ReleaseVantra</span>
          </div>
          <div className="mobile-menu-links">
            {publicLinks.map(({ to, label, description }, index) => (
              <Link className="public-nav-link mobile-menu-link" to={to} key={to} onClick={close}>
                <span className="mobile-menu-index" aria-hidden="true">
                  0{index + 1}
                </span>
                <span className="mobile-menu-copy">
                  <span className="public-link-label">{label}</span>
                  <span className="mobile-menu-description" aria-hidden="true">
                    {description}
                  </span>
                </span>
                <ChevronRight size={18} aria-hidden="true" />
              </Link>
            ))}
          </div>
          <div className="mobile-menu-account">
            <Link className="public-nav-link" to="/login" onClick={close}>
              <span className="public-link-label">Iniciar sesión</span>
            </Link>
            <Link className="public-nav-link" to="/app" onClick={close}>
              <span className="public-link-label">Explorar demostración</span>
            </Link>
          </div>
          <p className="mobile-menu-footer">Un lugar para decidir qué llega a producción.</p>
        </nav>
      </header>
      <Outlet />
      <footer className="public-footer">
        <div className="wrap">
          <div className="footer-top">
            <Brand />
            <p>Gobernanza de versiones para equipos.</p>
            <nav aria-label="Enlaces del pie">
              <Link to="/features">Funciones</Link>
              <Link to="/pricing">Planes</Link>
              <Link to="/app">Explorar demostración</Link>
              <Link to="/docs">Documentación</Link>
            </nav>
          </div>
          <div className="footer-bottom">
            <span>© 2026 ReleaseVantra</span>
            <span>
              {identityPage
                ? 'Acceso y organizaciones · Módulos empresariales en demostración'
                : 'Prototipo visual A2 · Sin operaciones empresariales reales'}
            </span>
          </div>
        </div>
      </footer>
    </>
  );
}
