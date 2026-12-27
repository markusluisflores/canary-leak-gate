// AC14, the 10-minute read: each item an engineer looks for is at most 2 clicks from the home page.
// The last test follows the links out; only the scheduled Links workflow runs it (CHECK_LINKS=1).
import { expect, test, type Locator, type Page } from '@playwright/test';
import runs from '../src/data/runs.json' with { type: 'json' };
import { serveSite } from './serve';

let site: Awaited<ReturnType<typeof serveSite>>;
test.beforeAll(async () => {
  site = await serveSite();
});
test.afterAll(async () => {
  await site.close();
});

const proof = (page: Page) => page.getByRole('link', { name: 'Proof' });
const REPO = 'https://github.com/markusluisflores/canary-leak-gate';

type Item = {
  name: string;
  /** Clicked in order from the home page. */
  clicks: ((page: Page) => Locator)[];
  shows: (page: Page) => Locator;
  /** For a link out: following it is one more click. */
  href?: string;
};

const items: Item[] = [
  {
    name: 'a decoding chain',
    clicks: [(p) => p.getByRole('button', { name: /^email to pixel\.adco\.localhost/ })],
    shows: (p) => p.getByRole('list', { name: 'Decoding chain' }).first(),
  },
  {
    name: 'the policy file',
    clicks: [(p) => p.getByRole('region', { name: 'Policy' }).getByText('privacy.policy.yml')],
    shows: (p) => p.getByRole('region', { name: 'Policy' }).getByText('default: deny'),
  },
  {
    name: 'the catalogue table',
    clicks: [proof, (p) => p.locator('#proof-catalogue summary')],
    shows: (p) => p.getByTestId('entries'),
  },
  {
    name: 'the matching rules',
    clicks: [proof],
    shows: (p) => p.locator('#proof-forms').getByText('trim+lowercase').first(),
  },
  ...(
    [
      ['red', 'Red run'],
      ['green', 'Green run'],
    ] as const
  ).map(([run, label]) => ({
    name: `the ${label.toLowerCase()}`,
    clicks: [proof],
    shows: (p: Page) => p.getByRole('link', { name: `${label} #${runs[run].number}`, exact: true }),
    href: runs[run].url,
  })),
  {
    name: 'the catalogue run',
    clicks: [proof],
    shows: (p) =>
      p.getByRole('link', { name: `Catalogue run #${runs.catalogue.number}`, exact: true }).last(),
    href: runs.catalogue.url,
  },
  {
    name: 'the capture matrix',
    clicks: [proof],
    shows: (p) => p.getByRole('link', { name: 'Capture matrix' }),
    href: `${REPO}/blob/main/docs/spikes/capture-matrix.md`,
  },
];

// Not on the site yet: the documents these link to are written by Task 15. Remove the `fixme` there.
const waiting: Item[] = [
  {
    name: 'the limits',
    clicks: [proof],
    shows: (p) => p.getByRole('link', { name: /limits/i }),
    href: `${REPO}/blob/main/docs/limits.md`,
  },
  {
    name: 'the prior art',
    clicks: [proof],
    shows: (p) => p.getByRole('link', { name: /related tools/i }),
    href: `${REPO}/blob/main/docs/related-tools.md`,
  },
];

for (const [list, declare] of [
  [items, test],
  [waiting, test.fixme],
] as const) {
  for (const { name, clicks, shows, href } of list) {
    declare(`10-minute item within 2 clicks: ${name}`, async ({ page }) => {
      expect(clicks.length + (href ? 1 : 0)).toBeLessThanOrEqual(2);
      await page.goto(site.url);
      for (const target of clicks) await target(page).click();
      await expect(shows(page)).toBeVisible();
      if (href) await expect(shows(page)).toHaveAttribute('href', href);
    });
  }
}

test('Proof says the Canadian postal form is an inference', async ({ page }) => {
  await page.goto(site.url);
  await proof(page).click();
  await expect(page.locator('#proof-forms')).toContainText('inference');
});

test('external links return non-error status', async ({ page, request }) => {
  test.skip(!process.env.CHECK_LINKS, 'Run by the scheduled Links workflow, not on pull requests.');
  test.setTimeout(180_000);
  const links = new Set<string>();
  const collect = async () => {
    const hrefs = await page
      .locator('a[href^="http"]')
      .evaluateAll((all) => all.map((a) => (a as HTMLAnchorElement).href));
    for (const href of hrefs) if (!href.startsWith(site.url)) links.add(href);
  };
  await page.goto(site.url);
  await collect();
  await page.getByRole('button', { name: 'Green run' }).click();
  await collect();
  await proof(page).click();
  await expect(page.locator('#proof-runs')).toBeVisible();
  await collect();
  expect(links.size).toBeGreaterThanOrEqual(8);

  const failures: string[] = [];
  for (const link of links) {
    try {
      const response = await request.get(link, { timeout: 30_000, maxRetries: 2 });
      if (!response.ok()) failures.push(`${response.status()} ${link}`);
    } catch (error) {
      failures.push(`no answer from ${link}: ${(error as Error).message.split('\n')[0]}`);
    }
  }
  expect(failures, `links that did not load:\n${failures.join('\n')}`).toEqual([]);
});
