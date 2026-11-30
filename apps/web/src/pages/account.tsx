import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  membershipRoles,
  type MembershipRole,
  type OrganizationRegistration,
  type PublicPlan,
} from '@releasevantra/shared';
import { AuthFrame } from '@/components/auth-frame';
import { Field } from '@/components/form-fields';
import { Button } from '@/components/ui/button';
import { Alert, Select } from '@/components/ui/primitives';
import { useSession } from '@/lib/auth-context';
import { AccessError, identityApi } from '@/lib/identity';

export function AccountPage() {
  const { profile, setProfile } = useSession();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const busy = useRef(false);
  const [message, setMessage] = useState('');
  const [link, setLink] = useState('');
  const [plans, setPlans] = useState<PublicPlan[]>([]);
  useEffect(() => {
    let active = true;
    void identityApi
      .me()
      .then((value) => {
        if (active) setProfile(value);
      })
      .catch((error) => {
        if (active) {
          setProfile(null);
          setMessage(error instanceof Error ? error.message : 'Inicia sesión.');
        }
      });
    void identityApi
      .plans()
      .then((value) => {
        if (active) setPlans(value);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [setProfile]);
  async function run(operation: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setMessage('');
    try {
      await operation();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo completar la operación.');
      if (error instanceof AccessError && (error.status === 401 || error.status === 403)) {
        try {
          setProfile(await identityApi.me());
        } catch {
          setProfile(null);
        }
      }
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }
  function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const organization = profile?.activeOrganization;
    if (!organization) return;
    void run(async () => {
      setLink(
        await identityApi.invite(
          organization.id,
          String(data.get('email')),
          String(data.get('role')) as MembershipRole,
        ),
      );
      form.reset();
    });
  }
  function createOrganization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const organization: OrganizationRegistration = {
      name: String(data.get('name')),
      slug: String(data.get('slug')),
      industry: String(data.get('industry')),
      timezone: String(data.get('timezone')),
      plan: String(data.get('plan')) as OrganizationRegistration['plan'],
    };
    void run(async () => {
      setProfile(await identityApi.createOrganization(organization));
      setLink('');
      form.reset();
    });
  }
  return (
    <AuthFrame
      title="Tu cuenta y organizaciones."
      intro="Consulta tu sesión y elige la organización con la que vas a trabajar."
    >
      {message && (
        <p role="alert" className="field-error">
          {message}
        </p>
      )}
      {!profile ? (
        <div className="form-stack">
          <p>Necesitas una sesión válida para continuar.</p>
          <Button asChild>
            <Link to="/login">Iniciar sesión</Link>
          </Button>
        </div>
      ) : (
        <div className="form-stack">
          <span className="badge">Sesión activa</span>
          <h2>
            {profile.user.firstName} {profile.user.lastName}
          </h2>
          <p>{profile.user.email}</p>
          {!profile.user.emailVerified && (
            <Alert>
              Correo pendiente de verificación. La verificación por correo todavía no está
              disponible.
            </Alert>
          )}
          <div className="field">
            <label htmlFor="active-organization">Organización activa</label>
            <Select
              id="active-organization"
              value={profile.activeOrganization?.id ?? ''}
              disabled={loading}
              onChange={(event) => {
                const id = event.target.value;
                if (id)
                  void run(async () => {
                    setProfile(await identityApi.activate(id));
                    setLink('');
                  });
              }}
            >
              <option value="" disabled>
                Selecciona una organización
              </option>
              {profile.organizations.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name} · {org.role}
                </option>
              ))}
            </Select>
          </div>
          {profile.activeOrganization ? (
            <p>
              Rol en esta organización: <strong>{profile.activeOrganization.role}</strong>
            </p>
          ) : (
            <Alert>Selecciona una organización autorizada para realizar operaciones.</Alert>
          )}
          <Button
            disabled={loading}
            variant="secondary"
            onClick={() => {
              void run(async () => {
                await identityApi.logout();
                setProfile(null);
                setLink('');
                void navigate('/login', { replace: true });
              });
            }}
          >
            Cerrar sesión
          </Button>
          {profile.activeOrganization?.role === 'ADMIN' && (
            <form className="form-stack" onSubmit={invite}>
              <h2>Invitar a tu organización</h2>
              <p>
                El enlace se muestra una sola vez para que lo compartas con la persona invitada.
              </p>
              <Field
                label="Correo de la persona invitada"
                name="email"
                type="email"
                required
                maxLength={255}
              />
              <label htmlFor="invitation-role">Rol de la invitación</label>
              <Select id="invitation-role" name="role" defaultValue="DEVELOPER">
                {membershipRoles.map((role) => (
                  <option key={role}>{role}</option>
                ))}
              </Select>
              <Button disabled={loading}>Crear invitación</Button>
            </form>
          )}
          {link && (
            <div className="form-stack">
              <Field label="Enlace de invitación" name="invitationUrl" value={link} readOnly />
              <p role="status">
                Invitación creada. Guarda el enlace antes de salir de esta pantalla; no se envió
                ningún correo.
              </p>
            </div>
          )}
          <form className="form-stack" onSubmit={createOrganization}>
            <h2>Crear otra organización</h2>
            <Field label="Nombre de la nueva organización" name="name" required maxLength={150} />
            <Field
              label="Slug de la nueva organización"
              name="slug"
              required
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              maxLength={80}
            />
            <Field
              label="Sector empresarial"
              name="industry"
              defaultValue="Software"
              required
              maxLength={100}
            />
            <Field
              label="Zona horaria"
              name="timezone"
              defaultValue="America/Mexico_City"
              required
              maxLength={80}
            />
            <label htmlFor="new-plan">Plan simulado</label>
            <Select id="new-plan" name="plan">
              {plans.map((plan) => (
                <option key={plan.code} value={plan.code}>
                  {plan.name}
                </option>
              ))}
            </Select>
            <Button disabled={loading || !plans.length}>Crear organización</Button>
          </form>
        </div>
      )}
      <div className="auth-links">
        <Link to="/app">Explorar demostración (datos ficticios)</Link>
        <Link to="/">Volver a la landing</Link>
      </div>
    </AuthFrame>
  );
}
