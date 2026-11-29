import { expect, test, type Page } from '@playwright/test';

async function sceneProgress(page: Page, selector: string, progress: number) {
  await page.locator(selector).evaluate((node, value) => {
    const rect = node.getBoundingClientRect();
    window.scrollTo({
      top: window.scrollY + rect.top + (rect.height - innerHeight) * value,
      behavior: 'instant',
    });
  }, progress);
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`solicitud y seguridad avanzan y retroceden con scroll a ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await expect(page.locator('.landing')).toHaveAttribute('data-motion-ready', 'true');
    for (const selector of ['#features', '#security']) {
      const scene = page.locator(selector);
      const copy = scene.locator('.sequence-copy');
      await sceneProgress(page, selector, 0.02);
      await expect(scene).toHaveAttribute('data-scene-step', '0');
      await expect(copy.nth(0)).toHaveCSS('opacity', '1');
      await expect(copy.nth(1)).toHaveCSS('opacity', '0');
      await sceneProgress(page, selector, 0.5);
      await expect(scene).toHaveAttribute('data-scene-step', '1');
      await expect(copy.nth(1)).toHaveCSS('opacity', '1');
      await expect(copy.nth(2)).toHaveCSS('opacity', '0');
      if (selector === '#security')
        await expect(scene.locator('.role-strip')).toHaveCSS('opacity', '1');
      await expect
        .poll(() =>
          scene
            .locator('.scene-stage')
            .evaluate((node) => Math.round(node.getBoundingClientRect().top)),
        )
        .toBe(0);
      const bounds = await scene.locator('.wrap').boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.y).toBeGreaterThan(70);
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height - 10);
      await expect
        .poll(() =>
          page
            .locator('.public-header')
            .evaluate((node) => Math.round(node.getBoundingClientRect().top)),
        )
        .toBe(0);
      await page.screenshot({ path: `.local/landing-${selector.slice(1)}-${viewport.width}.png` });
      await sceneProgress(page, selector, 0.95);
      await expect(scene).toHaveAttribute('data-scene-step', '2');
      await expect(copy.nth(2)).toHaveCSS('opacity', '1');
      await expect(copy.nth(0)).toHaveCSS('opacity', '1');
      await sceneProgress(page, selector, 0.02);
      await expect(scene).toHaveAttribute('data-scene-step', '0');
      await expect(copy.nth(1)).toHaveCSS('opacity', '0');
      await expect(copy.nth(2)).toHaveCSS('opacity', '0');
    }
  });
}

test('la línea del tiempo recorre cinco hitos dentro de una escena fija y se invierte', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const scene = page.locator('#process');
  const steps = scene.locator('.process-timeline > li');
  await expect(steps).toHaveCount(5);
  for (const index of [0, 1, 2, 3, 4, 3, 2, 1, 0]) {
    await sceneProgress(page, '#process', (index + 0.5) / 5);
    await expect(scene).toHaveAttribute('data-scene-step', String(index));
    await expect(scene.locator('.commit-reference')).toHaveCSS('opacity', '1');
    await expect
      .poll(() => steps.nth(index).evaluate((node) => Number(getComputedStyle(node).opacity)))
      .toBeGreaterThan(0.65);
    await expect
      .poll(() =>
        scene
          .locator('.scene-stage')
          .evaluate((node) => Math.round(node.getBoundingClientRect().top)),
      )
      .toBe(0);
    if (index === 2) await page.screenshot({ path: '.local/landing-timeline.png' });
  }
  await sceneProgress(page, '#process', 0.3);
  await expect(scene).toHaveAttribute('data-scene-step', '1');
  const before = await scene
    .locator('.process-timeline')
    .evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).f);
  await page.evaluate(() => window.scrollBy({ top: 40, behavior: 'instant' }));
  await expect
    .poll(() =>
      scene
        .locator('.process-timeline')
        .evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).f),
    )
    .toBeCloseTo(before - 40, 0);
  const y = await page.evaluate(() => scrollY);
  await page.mouse.move(1000, 500);
  await page.mouse.wheel(0, 1200);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(y + 1000);
  expect(await scene.evaluate((node) => node.getBoundingClientRect().bottom)).toBeLessThan(100);
});

test('la navbar vuelve al borde superior al bajar y permanece ahí al subir', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const header = page.locator('.public-header');
  await expect(header).toHaveCSS('position', 'fixed');
  await page.evaluate(() => window.scrollTo({ top: 350, behavior: 'instant' }));
  await expect(header).toHaveAttribute('data-scroll-state', 'docked');
  await expect
    .poll(() => header.evaluate((node) => Math.round(node.getBoundingClientRect().top)))
    .toBe(0);
  await page.evaluate(() => window.scrollTo({ top: 220, behavior: 'instant' }));
  await expect(header).toHaveAttribute('data-scroll-state', 'docked');
  await expect
    .poll(() => header.evaluate((node) => Math.round(node.getBoundingClientRect().top)))
    .toBe(0);
  await expect(header).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect(header).toHaveAttribute('data-scroll-state', 'top');
});

test('el carrusel se desplaza en ambos sentidos y los planes cambian de selección', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const track = page.locator('.feature-track');
  await page.getByRole('button', { name: 'Funciones siguientes' }).click();
  await expect.poll(() => track.evaluate((node) => node.scrollLeft)).toBeGreaterThan(100);
  await page.getByRole('button', { name: 'Funciones anteriores' }).click();
  await expect.poll(() => track.evaluate((node) => node.scrollLeft)).toBeLessThan(2);
  const cards = page.locator('#pricing .price-card');
  await expect(cards.nth(0)).toHaveAttribute('data-selected', 'true');
  await cards.nth(1).hover();
  await expect(cards.nth(1)).toHaveAttribute('data-selected', 'true');
  await expect(cards.nth(0)).toHaveAttribute('data-selected', 'false');
  await page.getByRole('button', { name: 'Enterprise', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(cards.nth(2)).toHaveAttribute('data-selected', 'true');
  await cards.nth(0).dispatchEvent('wheel', { deltaY: 20 });
  await expect(cards.nth(0)).toHaveAttribute('data-selected', 'true');
  for (const button of await page.locator('#pricing .plan-selector').all()) {
    await expect(button).toHaveCSS('color', 'rgb(255, 255, 255)');
  }
});

test('cada título entra antes del contenido y GitHub coloca el visual debajo del texto', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const section = page.locator('#github');
  const heading = section.locator('[data-reveal="heading"]');
  const copy = section.locator('.integration-copy');
  const visual = section.locator('.integration-diagram');
  await heading.evaluate((node) =>
    window.scrollTo({
      top:
        scrollY +
        node.getBoundingClientRect().top -
        new DOMMatrix(getComputedStyle(node).transform).f -
        innerHeight * 0.72,
      behavior: 'instant',
    }),
  );
  await expect
    .poll(() => heading.evaluate((node) => Number(getComputedStyle(node).opacity)))
    .toBeGreaterThan(0.45);
  await expect(copy).toHaveCSS('opacity', '0');
  await section.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy({ top: 200, behavior: 'instant' }));
  await expect(copy).toHaveCSS('opacity', '1');
  const copyBounds = await copy.boundingBox();
  const visualBounds = await visual.boundingBox();
  expect(visualBounds!.y).toBeGreaterThan(copyBounds!.y + copyBounds!.height);
  await section.evaluate((node) =>
    window.scrollTo({
      top: scrollY + node.getBoundingClientRect().top - innerHeight * 0.95,
      behavior: 'instant',
    }),
  );
  await expect(heading).toHaveCSS('opacity', '0');
  await expect(copy).toHaveCSS('opacity', '0');
});

test('las escenas que no caben se vuelven estáticas y recuperan la animación al ampliar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto('/');
  await expect(page.locator('#features .scene-stage')).toHaveCSS('position', 'relative');
  await expect(page.locator('#security .scene-stage')).toHaveCSS('position', 'relative');
  for (const copy of await page.locator('.sequence-copy').all())
    await expect(copy).toHaveCSS('opacity', '1');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('#features .scene-stage')).toHaveCSS('position', 'sticky');
  await expect(page.locator('#security .scene-stage')).toHaveCSS('position', 'sticky');
});

test('con movimiento reducido o poca altura las escenas muestran todo sin fijarse', async ({
  page,
}) => {
  for (const reduced of [false, true]) {
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await page.setViewportSize({ width: 390, height: reduced ? 844 : 568 });
    await page.goto('/');
    await expect(page.locator('.landing')).toHaveAttribute('data-motion-ready', 'true');
    await expect(page.locator('#features .scene-stage')).toHaveCSS('position', 'relative');
    for (const copy of await page.locator('.sequence-copy').all())
      await expect(copy).toHaveCSS('opacity', '1');
    await expect(page.locator('.timeline-window')).toHaveCSS('mask-image', 'none');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
});
