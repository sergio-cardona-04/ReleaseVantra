import { expect, test } from '@playwright/test';

test('invitación, recuperación y estados accesibles no confirman operaciones reales', async ({
  page,
}) => {
  await page.goto('/invite/demo');
  await page.getByLabel('Tipo de cuenta').selectOption('new');
  await page.getByLabel('Nombre', { exact: true }).fill('Persona');
  await page.getByLabel('Apellidos', { exact: true }).fill('Invitada');
  await page.getByLabel('Correo electrónico').fill('demo@example.test');
  await page.getByLabel('Contraseña', { exact: true }).fill('clave-conceptual');
  await page.getByLabel('Confirmar contraseña', { exact: true }).fill('clave-conceptual');
  await page.getByRole('button', { name: 'Revisar aceptación conceptual' }).click();
  await expect(page.getByRole('status')).toContainText('ni se creó una membresía');
  await page.goto('/forgot-password');
  await page.getByLabel('Correo electrónico').fill('demo@example.test');
  await page.getByRole('button', { name: 'Ver recuperación conceptual' }).click();
  await expect(page.getByRole('status')).toContainText('no se envió ningún correo');
  await page.goto('/app/settings');
  await page.getByRole('tab', { name: 'Error', exact: true }).click();
  await expect(page.getByRole('tabpanel')).toContainText('Error de ejemplo');
  await page.getByRole('tab', { name: 'Deshabilitado', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Acción deshabilitada' })).toBeDisabled();
});

test('los menús móviles contienen el foco y cierran con Escape', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const publicButton = page.getByRole('button', { name: 'Abrir navegación', exact: true });
  await publicButton.click();
  await page.keyboard.press('Escape');
  await expect(publicButton).toBeFocused();
  await expect(publicButton).toHaveAttribute('aria-expanded', 'false');
  await page.goto('/app');
  await expect(page.locator('.sidebar')).toHaveAttribute('inert', '');
  const appButton = page.getByRole('button', { name: 'Abrir menú empresarial' });
  await appButton.click();
  await expect(page.locator('.app-body')).toHaveAttribute('inert', '');
  await page.keyboard.press('Escape');
  await expect(appButton).toBeFocused();
  await expect(page.locator('.sidebar')).toHaveAttribute('inert', '');
});

test('navbar transparente y hover con escala y subrayado desde el centro', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.public-header')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const link = page
    .getByRole('navigation', { name: 'Navegación pública', exact: true })
    .getByRole('link', { name: 'Funciones' });
  const label = link.locator('.public-link-label');
  await link.hover();
  await expect
    .poll(() => label.evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).a))
    .toBeGreaterThan(1.03);
  await expect
    .poll(() =>
      label.evaluate((node) => new DOMMatrix(getComputedStyle(node, '::after').transform).a),
    )
    .toBeGreaterThan(0.99);
  const origin = await label.evaluate((node) => ({
    center: node.getBoundingClientRect().width / 1.035 / 2,
    origin: parseFloat(getComputedStyle(node, '::after').transformOrigin),
  }));
  expect(Math.abs(origin.center - origin.origin)).toBeLessThan(1);
  await expect(link).toHaveCSS('color', 'rgb(255, 255, 255)');
  await test.info().attach('navbar-hover', {
    body: await page.screenshot({ path: '.local/navbar-hover.png' }),
    contentType: 'image/png',
  });
});

test('el menú público anima apertura y cierre y soporta alternar rápido y cambiar a escritorio', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const toggle = page.getByRole('button', { name: 'Abrir navegación', exact: true });
  const panel = page.locator('#public-menu');
  await expect(panel).toHaveAttribute('inert', '');
  await toggle.click();
  await expect(panel).toHaveCSS('opacity', '1');
  await expect(page.locator('.public-header')).toHaveCSS('background-color', 'rgb(9, 9, 9)');
  await expect(page.locator('.menu-glyph > span').first()).toHaveCSS('transform', /matrix\(0\.707/);
  await test.info().attach('menu-publico-abierto', {
    body: await page.screenshot({ path: '.local/navbar-mobile-open.png' }),
    contentType: 'image/png',
  });
  await page.getByRole('button', { name: 'Cerrar navegación', exact: true }).click();
  await expect(panel).toHaveCount(1);
  await expect(panel).toHaveAttribute('inert', '');
  await expect(panel).toHaveCSS('opacity', '0');
  await expect(panel).toBeHidden();
  await expect(page.locator('.public-header')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  // Reversing a CSS transition must not leave a stale close timer or a hidden open panel.
  await toggle.click();
  await page.getByRole('button', { name: 'Cerrar navegación', exact: true }).click();
  await toggle.click();
  await expect(panel).toHaveCSS('opacity', '1');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('.public-menu-toggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden');
  await page.setViewportSize({ width: 390, height: 844 });
  await toggle.click();
  await page
    .getByRole('navigation', { name: 'Navegación pública móvil' })
    .getByRole('link', { name: 'GitHub', exact: true })
    .click();
  await expect(page).toHaveURL(/\/#github$/);
  await expect(panel).toHaveAttribute('aria-hidden', 'true');
});

test('menú público en pantallas pequeñas y movimiento reducido', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [320, 390, 820]) {
    await page.setViewportSize({ width, height: 568 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Abrir navegación', exact: true }).click();
    const nav = page.getByRole('navigation', { name: 'Navegación pública móvil' });
    await expect(nav).toHaveCSS('opacity', '1');
    await expect(nav).toHaveCSS('transform', 'none');
    await expect(nav).toHaveCSS('transition-duration', '0s');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await nav.getByRole('link', { name: 'Explorar demostración', exact: true }).focus();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Abrir navegación', exact: true })).toBeFocused();
  }
});
