import { expect, test } from '@playwright/test';
import { portal, signIn } from './auth.js';

test('page help supports keyboard navigation and links to the current translated task', async ({
  page,
}, info) => {
  test.skip(!['phone-360', 'desktop'].includes(info.project.name));
  await signIn(page, 'owner');
  await page.goto(portal('/planning?lang=es'));
  const trigger = page.getByRole('button', { name: 'Ayuda para esta página' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const guide = page.getByRole('region', { name: 'Ayuda para esta página' });
  await expect(guide.getByRole('heading', { name: 'Consultar la planificación' })).toBeVisible();
  const bounds = await guide.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.keyboard.press('Escape');
  await expect(guide).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await guide.getByRole('link', { name: 'Abrir la guía de la tarea' }).click();
  await expect(page).toHaveURL(/\/help\?lang=es#guide-planning$/);
  await expect(page.locator('#guide-planning')).toBeInViewport();
});
