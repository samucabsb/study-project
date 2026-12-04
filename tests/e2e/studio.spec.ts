import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('loads demo photo, applies Supernova presets, renders WebGL2 2.5D preview, and exports video', async ({
  page,
}, testInfo) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  await page.goto('/?depthMode=heuristic');
  await expect(page.getByText('PARALLAX STUDIO')).toBeVisible();

  await page.getByTestId('load-demo-btn').click();

  const canvas = page.getByTestId('parallax-canvas');
  await expect(canvas).toBeVisible({ timeout: 15_000 });

  const exportBtn = page.getByTestId('export-mp4-btn');
  await expect(exportBtn).toBeEnabled({ timeout: 15_000 });

  // Verify canvas actually renders non-black pixels from WebGL2
  await expect
    .poll(async () => {
      return canvas.evaluate((el) => {
        const c = el as HTMLCanvasElement;
        const ctx = c.getContext('2d');
        if (!ctx || c.width === 0 || c.height === 0) return 0;
        const sample = ctx.getImageData(
          Math.floor(c.width * 0.4),
          Math.floor(c.height * 0.35),
          60,
          60,
        ).data;
        let maxChannel = 0;
        for (let i = 0; i < sample.length; i += 4) {
          maxChannel = Math.max(
            maxChannel,
            sample[i] ?? 0,
            sample[i + 1] ?? 0,
            sample[i + 2] ?? 0,
          );
        }
        return maxChannel;
      });
    })
    .toBeGreaterThan(25);

  // Switch between view modes and presets
  await page.getByRole('tab', { name: 'Depth Map' }).click();
  await page.getByRole('tab', { name: 'Original' }).click();
  await page.getByRole('tab', { name: 'Estética 2.5D' }).click();

  await page.getByTestId('preset-silver-strobe').click();
  await page.getByTestId('preset-supernova-split').click();
  await page.getByRole('button', { name: '9:16' }).click();

  await page.screenshot({ path: testInfo.outputPath('studio-9x16.png') });

  // Export 2s 720p clip and verify container signature
  await page.getByLabel('Resolução').selectOption('720');
  await page.getByLabel('Duração do clipe').fill('2');

  const downloadPromise = page.waitForEvent('download', { timeout: 30_000 });
  await exportBtn.click();
  const download = await downloadPromise;

  const suggestedName = download.suggestedFilename();
  expect(suggestedName).toMatch(/\.(mp4|webm)$/);

  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  if (filePath) {
    const bytes = readFileSync(filePath);
    expect(bytes.byteLength).toBeGreaterThan(2048);
    const headerStr = bytes.subarray(4, 8).toString('ascii');
    const isMp4 = headerStr === 'ftyp';
    const isWebm = bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
    expect(isMp4 || isWebm).toBe(true);
  }

  expect(pageErrors).toEqual([]);
});
