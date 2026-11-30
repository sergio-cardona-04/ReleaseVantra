import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Check, CheckCircle2, LoaderCircle } from 'lucide-react';
import type {
  OrganizationRegistration,
  PersonRegistration,
  PlanCode,
  PublicPlan,
} from '@releasevantra/shared';
import { AuthFrame } from '@/components/auth-frame';
import { Button } from '@/components/ui/button';
import { Alert, Select, Textarea } from '@/components/ui/primitives';
import { Field, PasswordField } from '@/components/form-fields';
import { useRegistration, useSession } from '@/lib/auth-context';
import { identityApi } from '@/lib/identity';

export function AuthPage({
  mode,
}: {
  mode: 'login' | 'register' | 'forgot' | 'organization' | 'invite';
}) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { token } = useParams();
  const registration = useRegistration();
  const { setProfile } = useSession();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const submitting = useRef(false);
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const requested = params.get('plan')?.toUpperCase();
  const [plan, setPlan] = useState<PlanCode>(
    requested === 'BUSINESS' || requested === 'ENTERPRISE' ? requested : 'TEAM',
  );
  const [plans, setPlans] = useState<PublicPlan[]>([]);
  const [company, setCompany] = useState<OrganizationRegistration | null>(null);
  const [inviteMode, setInviteMode] = useState('existing');
  const [invitation, setInvitation] = useState<Awaited<
    ReturnType<typeof identityApi.preview>
  > | null>(null);
  const [inviteLoading, setInviteLoading] = useState(mode === 'invite' && token !== 'demo');
  const demoInvite = mode === 'invite' && token === 'demo';
  useEffect(() => {
    let active = true;
    if (mode === 'organization')
      void identityApi
        .plans()
        .then((value) => {
          if (active) setPlans(value);
        })
        .catch((error) => {
          if (active)
            setMessage(error instanceof Error ? error.message : 'No se pudo cargar el catálogo.');
        });
    if (mode === 'invite' && token && token !== 'demo')
      void identityApi
        .preview(token)
        .then((value) => {
          if (active) setInvitation(value);
        })
        .catch(() => {
          if (active) setMessage('La invitación está caducada, utilizada o no está disponible.');
        })
        .finally(() => {
          if (active) setInviteLoading(false);
        });
    return () => {
      active = false;
    };
  }, [mode, token]);
  const title =
    mode === 'register'
      ? 'Crea tu cuenta de administrador.'
      : mode === 'forgot'
        ? 'Recupera tu acceso.'
        : mode === 'organization'
          ? step === 1
            ? 'Elige un plan para tu equipo.'
            : step === 2
              ? 'Tu organización está lista.'
              : 'Un espacio para tu organización.'
          : mode === 'invite'
            ? 'Una invitación para tu equipo.'
            : 'Bienvenido de nuevo.';
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const next: Record<string, string> = {};
    for (const element of Array.from(form.elements))
      if (element instanceof HTMLInputElement && element.required) {
        if (!element.value.trim())
          next[element.name] =
            `Completa ${element.labels?.[0]?.textContent?.toLowerCase() ?? 'este campo'}.`;
        else if (element.type === 'email' && !element.validity.valid)
          next[element.name] = 'Escribe un correo electrónico válido.';
        else if (element.minLength > 0 && element.value.length < element.minLength)
          next[element.name] = `Usa al menos ${element.minLength} caracteres.`;
        else if (element.pattern && !element.validity.valid)
          next[element.name] = 'Usa letras minúsculas, números y guiones.';
      }
    if (data.has('confirmation') && data.get('password') !== data.get('confirmation'))
      next.confirmation = 'Las contraseñas deben coincidir.';
    setErrors(next);
    setMessage('');
    if (Object.keys(next).length) {
      const first = form.elements.namedItem(Object.keys(next)[0] ?? '');
      if (first instanceof HTMLElement) first.focus();
      return;
    }
    const text = (key: string) => String(data.get(key) ?? '');
    const person: PersonRegistration = {
      firstName: text('firstName'),
      lastName: text('lastName'),
      email: text('email'),
      password: text('password'),
      confirmation: text('confirmation'),
    };
    if (demoInvite) {
      setMessage('Ejemplo visual: esta invitación no crea cuentas ni membresías.');
      return;
    }
    if (mode === 'register') {
      registration?.setPerson(person);
      form.reset();
      void navigate(`/register/organization?plan=${plan}`);
      return;
    }
    if (mode === 'organization' && step === 0) {
      setCompany({
        name,
        slug,
        industry: text('industry'),
        description: text('description'),
        timezone: text('timezone'),
        plan,
      });
      setStep(1);
      return;
    }
    submitting.current = true;
    setLoading(true);
    try {
      if (mode === 'organization') {
        if (!registration?.person || !company)
          throw new Error('Completa primero los datos de tu cuenta.');
        const profile = await identityApi.register(registration.person, { ...company, plan });
        setProfile(profile);
        registration.setPerson(null);
        setStep(2);
      } else if (mode === 'login') {
        setProfile(await identityApi.login(person.email, person.password));
        form.reset();
        void navigate('/account', { replace: true });
      } else if (mode === 'invite' && token) {
        if (inviteMode === 'existing') {
          setProfile(await identityApi.login(person.email, person.password));
          setProfile(await identityApi.accept(token));
        } else setProfile(await identityApi.accept(token, person));
        form.reset();
        void navigate('/account', { replace: true });
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo completar la operación.');
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  }
  return (
    <AuthFrame
      title={title}
      intro={
        mode === 'login'
          ? 'Continúa al espacio de tu organización.'
          : mode === 'forgot'
            ? 'Consulta las opciones disponibles para recuperar el acceso.'
            : mode === 'register'
              ? 'Primero tu cuenta, después tu organización y plan.'
              : 'Revisa los datos antes de continuar.'
      }
    >
      {mode === 'forgot' ? (
        <div className="form-stack">
          <Alert>
            La recuperación por correo todavía no está disponible. No se envían correos ni se
            restablecen contraseñas desde esta pantalla.
          </Alert>
          <p>
            Conserva tu acceso actual. La recuperación se habilitará cuando exista un canal
            verificado para entregarte un enlace seguro.
          </p>
        </div>
      ) : mode === 'organization' && step === 2 ? (
        <div className="form-stack">
          <CheckCircle2 size={32} />
          <h2>Cuenta y organización creadas</h2>
          <dl className="detail-list">
            <div>
              <dt>Organización</dt>
              <dd>{name}</dd>
            </div>
            <div>
              <dt>Slug</dt>
              <dd>{slug}</dd>
            </div>
            <div>
              <dt>Plan elegido</dt>
              <dd>{plans.find((item) => item.code === plan)?.name ?? plan} · simulado</dd>
            </div>
          </dl>
          <Button asChild>
            <Link to="/account">Ir a mi cuenta</Link>
          </Button>
        </div>
      ) : mode === 'organization' && !registration?.person ? (
        <div className="form-stack">
          <Alert>
            Completa primero los datos de tu cuenta. Al recargar este paso se descartan los datos
            temporales.
          </Alert>
          <Button asChild>
            <Link to="/register">Volver al registro</Link>
          </Button>
        </div>
      ) : mode === 'invite' && inviteLoading ? (
        <p role="status">Revisando invitación…</p>
      ) : mode === 'invite' && !demoInvite && !invitation ? (
        <div className="form-stack">
          <h2>Invitación caducada o inválida</h2>
          <Alert>{message || 'Solicita una nueva invitación al administrador.'}</Alert>
          <Link to="/invite/demo">Ver invitación de ejemplo</Link>
        </div>
      ) : (
        <>
          {mode === 'register' && (
            <Alert>El alta se completará al confirmar tu organización y plan.</Alert>
          )}
          {demoInvite && (
            <Alert>
              Invitación de ejemplo. Esta vista no acepta un token real ni crea una membresía.
            </Alert>
          )}
          <form onSubmit={submit} noValidate className="form-stack">
            {mode === 'invite' && (
              <>
                <div className="invite-context">
                  <strong>{invitation?.organizationName ?? 'Astera Digital'}</strong>
                  <span>Rol asignado: {invitation?.role ?? 'DEVELOPER'}</span>
                  <span>
                    {demoInvite
                      ? 'Invitación de ejemplo · Sin token real'
                      : 'Enlace de un solo uso'}
                  </span>
                </div>
                <label htmlFor="invite-account">Tipo de cuenta</label>
                <Select
                  id="invite-account"
                  value={inviteMode}
                  onChange={(e) => setInviteMode(e.target.value)}
                >
                  <option value="existing">Tengo una cuenta</option>
                  <option value="new">Crear una cuenta</option>
                </Select>
              </>
            )}
            {(mode === 'register' || (mode === 'invite' && inviteMode === 'new')) && (
              <div className="form-row">
                <Field
                  label="Nombre"
                  name="firstName"
                  autoComplete="given-name"
                  required
                  maxLength={100}
                  error={errors.firstName}
                />
                <Field
                  label="Apellidos"
                  name="lastName"
                  autoComplete="family-name"
                  required
                  maxLength={150}
                  error={errors.lastName}
                />
              </div>
            )}
            {mode !== 'organization' && (
              <Field
                label="Correo electrónico"
                name="email"
                type="email"
                autoComplete="email"
                required
                maxLength={255}
                {...(invitation ? { value: invitation.email, readOnly: true } : {})}
                error={errors.email}
              />
            )}
            {mode !== 'organization' && (
              <PasswordField
                name="password"
                autoComplete={
                  mode === 'register' || inviteMode === 'new' ? 'new-password' : 'current-password'
                }
                required
                minLength={
                  mode === 'register' || (mode === 'invite' && inviteMode === 'new') ? 12 : 1
                }
                maxLength={128}
                error={errors.password}
              />
            )}
            {(mode === 'register' || (mode === 'invite' && inviteMode === 'new')) && (
              <PasswordField
                label="Confirmar contraseña"
                name="confirmation"
                autoComplete="new-password"
                required
                maxLength={128}
                error={errors.confirmation}
              />
            )}
            {mode === 'organization' && step === 0 && (
              <>
                <Field
                  label="Nombre de la empresa"
                  name="organization"
                  required
                  maxLength={150}
                  value={name}
                  error={errors.organization}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (!slugEdited)
                      setSlug(
                        e.target.value
                          .normalize('NFD')
                          .replace(/[\u0300-\u036f]/g, '')
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, '-')
                          .replace(/^-|-$/g, ''),
                      );
                  }}
                />
                <Field
                  label="Slug de la organización"
                  name="slug"
                  required
                  maxLength={80}
                  pattern="[a-z0-9]+(-[a-z0-9]+)*"
                  value={slug}
                  error={errors.slug}
                  hint="Identificador con minúsculas, números y guiones."
                  onChange={(e) => {
                    setSlugEdited(true);
                    setSlug(e.target.value);
                  }}
                />
                <div className="field">
                  <label htmlFor="sector">Sector empresarial</label>
                  <Select
                    id="sector"
                    name="industry"
                    defaultValue={company?.industry ?? 'Software'}
                  >
                    <option>Software</option>
                    <option>Tecnología</option>
                    <option>Servicios</option>
                    <option>Comercio</option>
                    <option>Otro</option>
                  </Select>
                </div>
                <Field
                  label="Zona horaria"
                  name="timezone"
                  required
                  defaultValue={company?.timezone ?? 'America/Mexico_City'}
                  maxLength={80}
                />
                <div className="field">
                  <label htmlFor="description">Descripción (opcional)</label>
                  <Textarea
                    id="description"
                    name="description"
                    defaultValue={company?.description ?? ''}
                    rows={3}
                    maxLength={2000}
                  />
                </div>
              </>
            )}
            {mode === 'organization' && step === 1 && (
              <fieldset className="plan-options">
                <legend>Plan simulado</legend>
                {plans.map((item) => (
                  <label
                    key={item.code}
                    className={plan === item.code ? 'plan-option selected' : 'plan-option'}
                  >
                    <input
                      type="radio"
                      name="plan"
                      value={item.code}
                      checked={plan === item.code}
                      onChange={() => setPlan(item.code)}
                    />
                    <span>
                      <strong>{item.name}</strong>
                      <small>
                        {item.maxUsers === null
                          ? 'Sin cuota comercial de usuarios'
                          : `Hasta ${item.maxUsers} usuarios`}
                      </small>
                    </span>
                    <strong>
                      US${item.priceUsdCents / 100}
                      <small>/mes</small>
                    </strong>
                    {plan === item.code && <Check size={16} />}
                  </label>
                ))}
              </fieldset>
            )}
            {mode === 'login' && (
              <Link className="form-link" to="/forgot-password">
                ¿Olvidaste tu contraseña?
              </Link>
            )}
            <Button
              type="submit"
              disabled={
                loading ||
                (mode === 'organization' && step === 1 && !plans.some((item) => item.code === plan))
              }
            >
              {loading && <LoaderCircle className="spin" size={17} />}{' '}
              {loading
                ? 'Procesando…'
                : mode === 'register'
                  ? 'Continuar a organización'
                  : mode === 'organization'
                    ? step === 0
                      ? 'Continuar a planes'
                      : 'Crear cuenta y organización'
                    : mode === 'invite'
                      ? demoInvite
                        ? 'Revisar ejemplo'
                        : 'Aceptar invitación'
                      : 'Iniciar sesión'}
            </Button>
            {Object.keys(errors).length > 0 && (
              <p role="alert" className="field-error">
                Revisa los campos indicados.
              </p>
            )}
            {message && (
              <p role={demoInvite ? 'status' : 'alert'} className="form-message">
                {message}
              </p>
            )}
            {mode === 'organization' && step === 1 && (
              <Button type="button" variant="secondary" onClick={() => setStep(0)}>
                Volver a organización
              </Button>
            )}
          </form>
        </>
      )}
      <div className="auth-links">
        {mode === 'login' ? (
          <p>
            ¿Es tu primer equipo? <Link to="/register">Crear cuenta</Link>
          </p>
        ) : (
          <Link to="/login">Volver al inicio de sesión</Link>
        )}
        <Link to="/app">Explorar demostración</Link>
      </div>
    </AuthFrame>
  );
}
