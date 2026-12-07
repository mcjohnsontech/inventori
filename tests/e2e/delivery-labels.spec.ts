import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

const origin = 'http://127.0.0.1:3101';
async function post(page: Page, path: string, data: object) { const response = await page.request.post('/api/' + path, { headers: { Origin: origin, 'Idempotency-Key': randomUUID() }, data }); expect(response.status(), await response.text()).toBe(201); return response.json(); }

// Owner requests 26 Nov and 4 Dec 2026: Deliveries show items received and label status. A
// delivery's drawer carries the summary on top and prints all labels or one product's.
test('a delivery shows its summary and prints all labels or one product’s, inside the drawer', async ({ page }) => {
  test.setTimeout(180000);
  await page.goto('/'); await page.getByLabel('Email address').fill('e2e-admin@dayari.test'); await page.getByLabel('Password', { exact: true }).fill(process.env.E2E_PASSWORD!); await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible({ timeout: 30000 });
  const catalogue = await (await page.request.get('/api/catalogue')).json();
  const vendor = await post(page, 'receiving/supplier-setups', { supplier: { name: `Label flow ${randomUUID().slice(0, 8)}` }, location: { registryId: catalogue.locations[0].id } });
  const pen = await post(page, 'receiving/product-setups', { sourceId: vendor.source.id, product: { name: `Label Pen ${randomUUID().slice(0, 8)}`, description: '' }, variants: [] });
  const book = await post(page, 'receiving/product-setups', { sourceId: vendor.source.id, product: { name: `Label Book ${randomUUID().slice(0, 8)}`, description: '' }, variants: [] });
  await post(page, 'financial/product-prices', { productId: pen.id, amount: '500.00', currency: 'NGN', reason: '', previousPriceId: null, confirmed: true });
  const receipt = await post(page, 'receipts', { sourceId: vendor.source.id, deliveredOn: '2020-01-01', lines: [
    { skuId: pen.skus[0].id, usableQuantity: 4, damagedQuantity: 1, damageReason: 'Torn cover on arrival', purchaseCost: { amount: '350.00', currency: 'NGN' } },
    { skuId: book.skus[0].id, usableQuantity: 3, damagedQuantity: 0, damageReason: '' },
  ] });

  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('button', { name: 'Deliveries', exact: true }).click();
  const row = page.getByRole('button', { name: `View receipt ${receipt.batch.publicCode}`, exact: true });
  await expect(row).toContainText('8 items received'); await expect(row).toContainText('Labels not printed');
  await row.click();
  const details = page.getByRole('region', { name: 'Accepted receipt', exact: true });
  const summary = details.getByLabel('Delivery summary');
  await expect(summary).toContainText('Usable7'); await expect(summary).toContainText('Damaged1');
  await expect(summary).toContainText('Cost price'); await expect(summary).toContainText('Selling price');
  await expect(details.getByText('Delivered lines', { exact: true })).toHaveCount(0);
  await expect(details.getByText('Delivery record', { exact: true })).toHaveCount(0);

  // Print one product from the menu at the top.
  await details.locator('button[aria-haspopup="menu"]').click();
  await page.getByRole('menuitem', { name: new RegExp(book.product.name) }).click();
  await expect(details.getByText('3 items · 3 without a label', { exact: true })).toBeVisible();
  // A small item such as a pen gets code-only labels, and the choice is remembered.
  await details.getByRole('combobox', { name: 'Labels for', exact: true }).click(); await page.getByRole('option', { name: new RegExp(pen.product.name) }).click();
  await expect(details.getByText('5 items · 5 without a label', { exact: true })).toBeVisible();
  await details.getByRole('combobox', { name: 'Label size', exact: true }).click(); await page.getByRole('option', { name: 'Small item: code only (38 × 10 mm)', exact: true }).click();
  await page.screenshot({ path: 'test-results/delivery-label-size.png' });
  await details.getByRole('button', { name: 'Create 5 labels', exact: true }).click();
  await expect(details.getByRole('region', { name: 'Print settings', exact: true })).toContainText('Small item: code only (38 × 10 mm) · 2 sheets', { timeout: 30000 });
  await expect(details.getByRole('article', { name: /^Unit label/ })).toBeVisible();
  await expect(details.getByRole('img', { name: /^QR for unit/ })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/delivery-code-label.png' });
  const prepared = page.waitForResponse(r => new URL(r.url()).pathname.endsWith('/artifact') && r.request().method() === 'POST');
  await details.getByRole('button', { name: 'Prepare print document', exact: true }).click();
  const document = await (await prepared).json(); await page.request.get(document.pdfUrl).then(async file => { expect(file.status()).toBe(200); });
  await details.getByRole('button', { name: 'Back to label selection', exact: true }).click();
  await expect(details.getByText('5 items · every item has a label', { exact: true })).toBeVisible();
  // Switch to all products, then create the labels and reach the print view in the same drawer.
  await details.getByRole('combobox', { name: 'Labels for', exact: true }).click(); await page.getByRole('option', { name: 'All products', exact: true }).click();
  await expect(details.getByText('8 items · 3 without a label', { exact: true })).toBeVisible();
  const created = page.waitForResponse(r => new URL(r.url()).pathname === '/api/unit-label-jobs' && r.request().method() === 'POST');
  await details.getByRole('button', { name: 'Create 3 labels', exact: true }).click(); expect((await created).status()).toBe(201);
  await expect(details.getByRole('region', { name: 'Print settings', exact: true })).toBeVisible({ timeout: 30000 });
  await details.getByRole('button', { name: 'Back to label selection', exact: true }).click();
  await expect(details.getByText('8 items · every item has a label', { exact: true })).toBeVisible();
  await expect(details.getByRole('list', { name: 'Label jobs for this delivery' })).toContainText('3 labels');
});
