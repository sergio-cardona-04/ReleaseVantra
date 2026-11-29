import { expect, test } from '@playwright/test';

test('la entrada y recarga sin ancla permanecen en el inicio incluso con fuentes tardías', async ({
  page,
}) => {
  await page.route('**/*.woff2', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await route.continue();
  });
  await page.goto('/');
  await expect(page.locator('.hero-effects')).toHaveAttribute('data-settled', 'true', {
    timeout: 10000,
  });
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page
    .locator('#features')
    .evaluate((node) => window.scrollTo(0, scrollY + node.getBoundingClientRect().top));
  await page.reload();
  await expect(page.locator('.hero-effects')).toHaveAttribute('data-settled', 'true', {
    timeout: 10000,
  });
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.goto('about:blank');
  await page.goto('/#security');
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await page
    .getByRole('navigation', { name: 'Navegación pública', exact: true })
    .getByRole('link', { name: 'Seguridad', exact: true })
    .click();
  await expect
    .poll(() =>
      page.locator('#security').evaluate((node) => Math.abs(node.getBoundingClientRect().top - 80)),
    )
    .toBeLessThan(2);
  await page.getByRole('link', { name: 'ReleaseVantra, inicio' }).first().click();
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
});

test('el título conserva su canvas y sus medidas al terminar la introducción', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const title = page.locator('.hero-wordmark');
  await expect(title.locator('.tech-text')).toHaveAttribute('data-rendered', 'true');
  const canvas = await title.locator('canvas').elementHandle();
  const before = await title.boundingBox();
  await expect(page.locator('.hero-effects')).toHaveAttribute('data-settled', 'true', {
    timeout: 10000,
  });
  expect(await canvas!.evaluate((node) => node.isConnected)).toBe(true);
  const after = await title.boundingBox();
  expect(after!.width).toBeCloseTo(before!.width, 1);
  expect(after!.height).toBeCloseTo(before!.height, 1);
  await page.screenshot({ path: '.local/landing-fixed-hero-desktop.png' });
});

test('el banner es compacto, queda debajo del centro y cabe en móvil y escritorio', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/');
    const copy = await page.locator('.hero-copy').boundingBox();
    const hero = await page.locator('.hero').boundingBox();
    expect(copy!.y).toBeGreaterThan(80);
    expect(copy!.y + copy!.height).toBeLessThanOrEqual(viewport.height - 24);
    expect(copy!.y + copy!.height / 2).toBeGreaterThan(viewport.height * 0.55);
    expect(hero!.height).toBe(viewport.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    if (viewport.width === 390)
      await page.screenshot({ path: '.local/landing-fixed-hero-mobile.png' });
  }
});

test('el carrusel avanza sin clic, se pausa para leer y respeta movimiento reducido', async ({
  page,
}) => {
  await page.goto('/');
  const carousel = page.locator('.feature-carousel');
  const track = carousel.locator('.feature-track');
  await carousel.scrollIntoViewIfNeeded();
  await page.mouse.move(10, 100);
  const start = await track.evaluate((node) => node.scrollLeft);
  await expect.poll(() => track.evaluate((node) => node.scrollLeft)).toBeGreaterThan(start + 20);
  await track.hover();
  const hovered = await track.evaluate((node) => node.scrollLeft);
  await page.waitForTimeout(350);
  expect(await track.evaluate((node) => node.scrollLeft)).toBe(hovered);
  await page.mouse.move(10, 100);
  await track.focus();
  const focused = await track.evaluate((node) => node.scrollLeft);
  await page.waitForTimeout(350);
  expect(await track.evaluate((node) => node.scrollLeft)).toBe(focused);
  await page.getByRole('button', { name: 'Pausar carrusel automático' }).click();
  await expect(carousel).toHaveAttribute('data-autoplay', 'false');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(carousel).toHaveAttribute('data-autoplay', 'false');
  await expect(track.locator('li')).toHaveCount(6);
  await page.getByRole('button', { name: 'Funciones siguientes' }).click();
  await expect.poll(() => track.evaluate((node) => node.scrollLeft)).toBeGreaterThan(focused + 100);
});

test('todos los bloques aparecen progresivamente y se ocultan al retroceder', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  for (const selector of [
    '#features',
    '.feature-carousel-section',
    '#process',
    '#github',
    '#security',
    '#pricing',
    '.closing-section',
  ]) {
    const section = page.locator(selector);
    const heading = section.locator('[data-reveal="heading"]').first();
    const content = section.locator('[data-reveal="content"]').first();
    const move = async (ratio: number) => {
      await heading.evaluate((node, ratio) => {
        // Release a pinned scene before using its heading's rectangle as a document position.
        const scene = node.closest<HTMLElement>('[data-pinned="true"]');
        if (scene && scene.getBoundingClientRect().top < 0) {
          window.scrollBy({
            top: scene.getBoundingClientRect().top - innerHeight,
            behavior: 'instant',
          });
        }
        const offset = new DOMMatrix(getComputedStyle(node).transform).f;
        window.scrollTo({
          top: scrollY + node.getBoundingClientRect().top - offset - innerHeight * ratio,
          behavior: 'instant',
        });
      }, ratio);
    };
    await move(0.9);
    await expect(heading).toHaveCSS('opacity', '0');
    await expect(content).toHaveCSS('opacity', '0');
    await move(0.72);
    await expect
      .poll(() => heading.evaluate((node) => Number(getComputedStyle(node).opacity)))
      .toBeGreaterThan(0.45);
    expect(await heading.evaluate((node) => Number(getComputedStyle(node).opacity))).toBeLessThan(
      0.7,
    );
    await move(0.2);
    await expect(heading).toHaveCSS('opacity', '1');
    await expect(content).toHaveCSS('opacity', '1');
    await move(0.9);
    await expect(heading).toHaveCSS('opacity', '0');
    await expect(content).toHaveCSS('opacity', '0');
  }
});
