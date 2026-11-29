import { expect, test, type Page } from '@playwright/test';

async function expectStart(page: Page) {
  await expect(page).toHaveURL(/\/\?source=reload-test$/);
  await expect(page.locator('.landing')).toHaveAttribute('data-motion-ready', 'true');
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  expect(await page.locator('.hero').evaluate((node) => node.getBoundingClientRect().top)).toBe(0);
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`abrir y recargar la landing siempre empieza en el hero a ${viewport.width}px, incluso con un ancla anterior`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const hash of ['', '#features', '#github', '#security']) {
      // A fragment-only goto on the current URL is a same-document navigation, not a fresh load.
      await page.goto('about:blank');
      await page.goto(`/?source=reload-test${hash}`);
      await expectStart(page);
      for (const section of ['#features', '#process', '#pricing']) {
        // Keep an old fragment in the address bar while the user scrolls elsewhere.
        // replaceState does not itself navigate, so this models a persisted URL after an anchor click.
        await page.evaluate(
          (hash) => history.replaceState(history.state, '', `/?source=reload-test${hash}`),
          hash,
        );
        await page.locator(section).evaluate((node) =>
          window.scrollTo({
            top: scrollY + node.getBoundingClientRect().top,
            behavior: 'instant',
          }),
        );
        expect(await page.evaluate(() => scrollY)).toBeGreaterThan(500);
        await page.reload();
        await expectStart(page);
      }
    }
  });
}

test('las anclas funcionan al hacer clic y la recarga posterior regresa al hero', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?source=reload-test#features');
  await expectStart(page);
  const nav = page.getByRole('navigation', { name: 'Navegación pública', exact: true });
  for (const target of [
    { name: 'GitHub', id: 'github' },
    { name: 'Seguridad', id: 'security' },
  ]) {
    await nav.getByRole('link', { name: target.name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#${target.id}$`));
    await expect
      .poll(() =>
        page
          .locator(`#${target.id}`)
          .evaluate((node) => Math.abs(node.getBoundingClientRect().top - 80)),
      )
      .toBeLessThan(2);
    await page.reload();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('.hero-effects')).toHaveAttribute('data-settled', 'true', {
      timeout: 10000,
    });
    expect(await page.evaluate(() => scrollY)).toBe(0);
  }
});
