import { APP_HOST } from '@canary-leak-gate/demo';
import { expect, judge, loadDefaultPolicy, test } from '../src';

test('a header named __proto__ is captured and scanned', async ({ canary }) => {
  const canaries = canary.plant();
  const email = canaries.find((c) => c.type === 'email')!.value;
  const { page, finish } = await canary.open();
  await page.goto(`http://${APP_HOST}:${canary.demo.port}/`);
  await page.evaluate(
    ([url, value]) => fetch(url!, { method: 'POST', headers: [['__proto__', value!]] }),
    [`http://pixel.adco.localhost:${canary.demo.port}/tr`, email],
  );
  const done = await finish();
  const { violations } = judge({ ...done, canaries, policy: loadDefaultPolicy() });
  expect(violations.map((v) => [v.part, v.partKey, v.canaryType])).toContainEqual([
    'header',
    '__proto__',
    'email',
  ]);
});
