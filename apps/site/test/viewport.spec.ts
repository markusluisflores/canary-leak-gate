// AC14, the 60-second read: what a hiring manager needs is on the first screen of a small laptop.
import { expect, test } from '@playwright/test';
import { serveSite } from './serve';

let site: Awaited<ReturnType<typeof serveSite>>;
test.beforeAll(async () => {
  site = await serveSite();
});
test.afterAll(async () => {
  await site.close();
});

test.use({ viewport: { width: 1366, height: 650 } });

test('60-second elements are inside 1366x650 without scrolling and one click flips the banner', async ({
  page,
}) => {
  await page.goto(site.url);
  const verdict = page.getByTestId('verdict');
  const elements = [
    verdict,
    page.getByRole('heading', { level: 1 }),
    page.getByRole('group', { name: 'Run to replay' }),
    // There is no recording yet; the README task adds the link where this text is.
    page.getByText('Recording pending'),
    page.getByText('server-side forwarding is out of reach'),
    page.getByText('The personal data is fake and the vendors are local stand-ins.'),
  ];
  const onScreen = async () => {
    for (const element of elements) await expect(element).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => scrollY)).toBe(0);
  };
  await expect(verdict).toHaveText('FAIL');
  await onScreen();
  await page.getByRole('button', { name: 'Green run' }).click();
  await expect(verdict).toHaveText('PASS');
  await onScreen();
});
