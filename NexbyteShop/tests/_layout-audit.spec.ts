import { expect, test } from '@playwright/test';
import { respond } from './helpers/catalog';
import { localCatalog } from '../src/data/catalogo';

const long = 'Audífonos Inalámbricos 4 en 1 Hi-Res Audio – Modelo BE-34 (BAIQIYA)';
const catalog = structuredClone(localCatalog);
catalog.featured[0] = { ...catalog.featured[0], tag: 'Destacado', title: long, subtitle: 'Audífonos' };

const overlaps = (a: any, b: any) =>
  a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;

const viewports = [
  { width: 360, height: 800 },
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 1280, height: 900 }
];

test('auditoría visual de carrusel (3 slides, título largo, .offer en dos líneas)', async ({ browser }) => {
  for (const viewport of viewports) {
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.hostname === 'firestore.googleapis.com' && url.pathname.endsWith('documents:batchGet')) return respond(route, catalog);
      if (url.hostname === 'wa.me') return route.fulfill({ status: 204 });
      if (url.hostname === '127.0.0.1') return route.continue();
      if (url.hostname === 'firebase.googleapis.com') return route.fulfill({ json: { appId: '1:353057843207:web:f1f5f3309b96cb25b922a2', measurementId: 'G-52SLT8C8J3' } });
      if (url.hostname === 'firebaseinstallations.googleapis.com') return route.fulfill({ json: { fid: 'c000000000000000000000', refreshToken: 'local', authToken: { token: 'local', expiresIn: '604800s' } } });
      if (url.hostname === 'www.googletagmanager.com') return route.fulfill({ contentType: 'application/javascript', body: '' });
      return route.abort();
    });
    await page.goto('/');
    await page.waitForSelector('astro-island:not([ssr])', { state: 'attached' });
    await expect(page.locator('#grid')).toBeVisible();
    for (let slide = 0; slide < 3; slide++) {
      if (slide > 0) await page.click('#next');
      await expect(page.locator('#hero')).toHaveAttribute('data-slide', String(slide));
      await page.locator('#hero').screenshot({ path: `/tmp/opencode/audit-${viewport.width}-slide${slide}.png` });
      const data: any = await page.evaluate(() => {
        const r = (sel: string) => {
          const b = document.querySelector(sel)!.getBoundingClientRect();
          return { left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top), bottom: Math.round(b.bottom), width: Math.round(b.width), height: Math.round(b.height) };
        };
        const title = document.querySelector('#headline') as HTMLElement;
        return {
          slide: document.querySelector('#hero')!.getAttribute('data-slide'),
          title: document.querySelector('#headline')!.textContent,
          hero: r('#hero'), titleBox: r('#headline'), price: r('#heroPrice'), see: r('#see'),
          offer: r('.offer'), dots: r('#dots'), pager: r('.pager'), feature: r('#feature'),
          titleClipped: title.scrollHeight > title.clientHeight + 2,
          offerRows: Math.round(r('.offer').height / r('#see').height)
        };
      });
      const collisions: string[] = [];
      for (const nav of ['dots', 'pager']) {
        for (const target of ['price', 'see', 'offer', 'titleBox', 'feature']) {
          if (overlaps(data[nav], data[target])) collisions.push(`${nav}↔${target}`);
        }
      }
      const outOfHero = Object.entries(data).filter(([k, v]) =>
        ['titleBox', 'price', 'see', 'offer', 'dots', 'pager', 'feature'].includes(k) &&
        ((v as any).top < data.hero.top - 1 || (v as any).bottom > data.hero.bottom + 1 ||
         (v as any).left < data.hero.left - 1 || (v as any).right > data.hero.right + 1)
      ).map(([k]) => k);
      console.log(`${viewport.width}px slide${data.slide} "${data.title}"`, JSON.stringify({ offerRows: data.offerRows, titleClipped: data.titleClipped, collisions, outOfHero, dots: data.dots, pager: data.pager, price: data.price, see: data.see, offer: data.offer, feature: data.feature }));
      expect(collisions, `${viewport.width}px slide${data.slide}`).toEqual([]);
      expect(outOfHero, `${viewport.width}px slide${data.slide}`).toEqual([]);
      expect(data.titleClipped, `${viewport.width}px slide${data.slide}`).toBe(false);
    }
    await context.close();
  }
});
