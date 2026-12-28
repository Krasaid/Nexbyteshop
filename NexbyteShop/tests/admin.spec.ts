import { expect, test, type Page } from '@playwright/test';

async function installMockBackend(page: Page) {
  await page.addInitScript(() => {
    const state = {
      session: { status: 'unauthenticated' } as
        | { status: 'unauthenticated' }
        | { status: 'unauthorized'; user: { uid: string; email: string } }
        | { status: 'authenticated'; user: { uid: string; email: string } },
      categories: [] as Array<{ id: number; name: string; icon: string; order: number; updatedAt: number }>,
      products: [] as Array<{
        id: string; name: string; category: number; price: number; img: string;
        badge?: string; desc: string; stock: number; minStock: number; active: boolean; updatedAt: number;
      }>,
      orders: [] as Array<{
        id: string; code: string; customerName: string; customerPhone: string;
        channel: string; status: string;
        items: Array<{ productId: string; name: string; price: number; quantity: number }>;
        total: number; notes: string; stockDeducted: boolean; createdAt: number; updatedAt: number;
      }>,
      featured: [] as Array<{ id: string; tag: string; title: string; subtitle: string }>
    };

    state.categories = [
      { id: 1, name: 'Audífonos', icon: 'headphones', order: 0, updatedAt: 1 },
      { id: 2, name: 'Cables USB', icon: 'cable', order: 1, updatedAt: 1 }
    ];
    state.products = [
      { id: 'air', name: 'Audífonos Air Mini', category: 1, price: 1999, img: 'product-0', badge: 'Nuevo', desc: 'Bluetooth', stock: 10, minStock: 3, active: true, updatedAt: 1 },
      { id: 'braid', name: 'Cable USB-C a USB-C', category: 2, price: 750, img: 'product-1', desc: 'Cable trenzado', stock: 2, minStock: 3, active: true, updatedAt: 1 }
    ];
    state.featured = [
      { id: 'air', tag: 'Audio', title: 'Air Mini', subtitle: 'Audífonos Bluetooth' }
    ];
    function publication() {
      const delayed = sessionStorage.getItem('simulate-pending') === 'true';
      pending(delayed ? 1 : null);
      return delayed ? 'pending' : 'published';
    }
    let pending = (_value: number | null) => {};
    const authListeners = new Set<(s: unknown) => void>();
    const catListeners = new Set<(d: unknown) => void>();
    const prodListeners = new Set<(d: unknown) => void>();
    const orderListeners = new Set<(d: unknown) => void>();
    const featListeners = new Set<(d: unknown) => void>();

    const emit = () => {
      authListeners.forEach(fn => fn(state.session));
      catListeners.forEach(fn => fn([...state.categories].sort((a, b) => a.order - b.order)));
      prodListeners.forEach(fn => fn([...state.products].sort((a, b) => a.name.localeCompare(b.name, 'es'))));
      orderListeners.forEach(fn => fn([...state.orders].sort((a, b) => b.createdAt - a.createdAt)));
      featListeners.forEach(fn => fn([...state.featured]));
    };

    (window as unknown as Record<string, unknown>).__NEXBYTE_ADMIN_BACKEND__ = {
      subscribeAuth(cb: (s: unknown) => void) {
        authListeners.add(cb);
        cb(state.session);
        return () => authListeners.delete(cb);
      },
      async login(email: string, password: string) {
        if (email === 'user@nexbyteshop.com' && password === '123456') {
          state.session = { status: 'unauthorized', user: { uid: 'uid-normal-123', email } };
          emit();
          return;
        }
        if (email === 'admin@nexbyteshop.com' && password === 'admin123') {
          state.session = { status: 'authenticated', user: { uid: 'uid-admin-1', email } };
          emit();
          return;
        }
        throw Object.assign(new Error('invalid'), { code: 'auth/invalid-credential' });
      },
      async logout() {
        state.session = { status: 'unauthenticated' };
        emit();
      },
      watchCategories(cb: (d: unknown) => void) {
        catListeners.add(cb);
        cb([...state.categories]);
        return () => catListeners.delete(cb);
      },
      watchProducts(cb: (d: unknown) => void) {
        prodListeners.add(cb);
        cb([...state.products]);
        return () => prodListeners.delete(cb);
      },
      watchOrders(cb: (d: unknown) => void) {
        orderListeners.add(cb);
        cb([...state.orders]);
        return () => orderListeners.delete(cb);
      },
      watchFeaturedSlides(cb: (d: unknown) => void) {
        featListeners.add(cb);
        cb([...state.featured]);
        return () => featListeners.delete(cb);
      },
      watchPending(cb: (value: number | null) => void) { pending = cb; cb(null); return () => {}; },
      async publishStorefront() { pending(null); },
      async saveCategory(cat: { id: number; name: string; icon: string; order: number; updatedAt: number }) {
        state.categories = [...state.categories.filter(c => c.id !== cat.id), cat];
        emit();
        return publication();
      },
      async deleteCategory(id: number) {
        const count = state.products.filter(p => p.category === id).length;
        if (count > 0) throw new Error(`No puedes archivar esta categoría porque tiene ${count} producto(s) asignado(s).`);
        state.categories = state.categories.filter(c => c.id !== id);
        emit();
        return publication();
      },
      async saveProduct(prod: (typeof state.products)[number], slide: (typeof state.featured)[number] | null) {
        state.products = [...state.products.filter(p => p.id !== prod.id), prod];
        state.featured = state.featured.filter(f => f.id !== prod.id);
        if (slide && prod.active) state.featured.push(slide);
        emit();
        return publication();
      },
      async deactivateProduct(prod: (typeof state.products)[number]) {
        state.products = state.products.map(p => p.id === prod.id ? { ...p, active: false } : p);
        state.featured = state.featured.filter(f => f.id !== prod.id);
        emit();
        return publication();
      },
      async updateStock(prod: (typeof state.products)[number], stock: number, minStock: number) {
        state.products = state.products.map(p => p.id === prod.id ? { ...p, stock, minStock } : p);
        emit();
        return publication();
      },
      async createOrder(input: {
        customerName: string; customerPhone: string; channel: string; status: string;
        items: Array<{ productId: string; name: string; price: number; quantity: number }>;
        notes: string; operationId: string;
      }) {
        const shouldDeduct = input.status === 'confirmado';
        if (shouldDeduct) {
          for (const item of input.items) {
            const p = state.products.find(x => x.id === item.productId);
            if (!p || p.stock < item.quantity) throw new Error(`Stock insuficiente para ${item.name}`);
            p.stock -= item.quantity;
          }
        }
        const now = Date.now();
        const order = {
          id: `ord_${now}`,
          code: 'NB-TEST1',
          customerName: input.customerName,
          customerPhone: input.customerPhone,
          channel: input.channel,
          status: input.status,
          items: input.items,
          total: input.items.reduce((s, i) => s + i.price * i.quantity, 0),
          notes: input.notes,
          stockDeducted: shouldDeduct,
          createdAt: now,
          updatedAt: now
        };
        state.orders.unshift(order);
        emit();
        const delayed = sessionStorage.getItem('simulate-pending') === 'true';
        pending(delayed ? 1 : null);
        return { order, publication: delayed ? 'pending' : 'published' };
      },
      async updateOrderStatus(order: (typeof state.orders)[number], status: string) {
        const restore = ['devuelto', 'cancelado'].includes(status) && order.stockDeducted;
        if (restore) {
          for (const item of order.items) {
            const p = state.products.find(x => x.id === item.productId);
            if (p) p.stock += item.quantity;
          }
        }
        state.orders = state.orders.map(o =>
          o.id === order.id ? { ...o, status, stockDeducted: restore ? false : o.stockDeducted } : o
        );
        emit();
        return { order, publication: 'published' };
      }
    };
  });
}

test.beforeEach(async ({ page, context }) => {
  page.on('pageerror', error => { throw error; });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1') return route.continue();
    if (url.hostname === 'firebase.googleapis.com') {
      return route.fulfill({ json: { appId: '1:353057843207:web:f1f5f3309b96cb25b922a2', measurementId: 'G-52SLT8C8J3' } });
    }
    if (url.hostname === 'firebaseinstallations.googleapis.com') {
      return route.fulfill({ json: { fid: 'c000000000000000000000', refreshToken: 'local', authToken: { token: 'local', expiresIn: '604800s' } } });
    }
    if (url.hostname === 'www.googletagmanager.com') {
      return route.fulfill({ contentType: 'application/javascript', body: '' });
    }
    if (url.hostname === 'pub-c517fc5f55eb4054aad141379087e6c8.r2.dev') {
      return route.fulfill({ status: 200, contentType: 'image/webp', body: Buffer.from('') });
    }
    return route.abort();
  });
  await installMockBackend(page);
  await page.goto('/admin/');
  await page.waitForSelector('astro-island:not([ssr])', { state: 'attached' });
});

test('protección de Auth, login y acceso restringido', async ({ page }) => {
  await expect(page.getByTestId('admin-login-form')).toBeVisible();
  await page.click('button[type="submit"]');
  await expect(page.getByRole('alert')).toContainText('Ingresa tu correo y contraseña.');

  await page.fill('input[name="email"]', 'bad@nexbyteshop.com');
  await page.fill('input[name="password"]', 'wrong');
  await page.click('button[type="submit"]');
  await expect(page.getByRole('alert')).toContainText('Correo o contraseña incorrectos.');

  await page.fill('input[name="email"]', 'user@nexbyteshop.com');
  await page.fill('input[name="password"]', '123456');
  await page.click('button[type="submit"]');
  await expect(page.getByTestId('admin-unauthorized')).toContainText('uid-normal-123');
  await page.click('text=Cerrar sesión');

  await page.fill('input[name="email"]', 'admin@nexbyteshop.com');
  await page.fill('input[name="password"]', 'admin123');
  await page.click('button[type="submit"]');
  await expect(page.locator('#cms-products-heading')).toBeVisible();
});

test('flujo completo del CMS: productos, categorías, pedidos y stock sin desbordamiento', async ({ page }) => {
  await page.fill('input[name="email"]', 'admin@nexbyteshop.com');
  await page.fill('input[name="password"]', 'admin123');
  await page.click('button[type="submit"]');

  await expect(page.getByTestId('seed-catalog-btn')).toHaveCount(0);
  await expect(page.getByTestId('cms-product-air')).toBeVisible();

  // Crear producto nuevo con URL R2 y recuperar la publicación sin repetir el alta.
  await page.evaluate(() => sessionStorage.setItem('simulate-pending', 'true'));
  await page.getByTestId('new-product-btn').click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input').first().fill('Teclado Mecánico');
  await dialog.locator('input[type="number"]').nth(0).fill('49.99');
  await dialog.locator('input[type="number"]').nth(1).fill('6');
  await dialog.locator('input[type="number"]').nth(2).fill('2');
  await dialog.getByLabel(/Ruta o URL/).fill('https://pub-c517fc5f55eb4054aad141379087e6c8.r2.dev/teclado.webp');
  await dialog.locator('textarea').fill('Teclado compacto RGB.');
  await dialog.getByRole('button', { name: 'Guardar producto' }).click();
  await expect(page.getByTestId('cms-product-teclado-mecanico')).toBeVisible();

  await expect(page.getByTestId('cms-toast')).toContainText('Publicación pendiente');
  await expect(page.getByTestId('cms-toast')).not.toContainText('creado y publicado');
  await page.evaluate(() => sessionStorage.removeItem('simulate-pending'));
  await page.getByRole('button', { name: 'Reintentar publicación' }).click();
  await expect(page.getByTestId('cms-product-teclado-mecanico')).toHaveCount(1);

  // Categorías: crear nueva y proteger categoría en uso
  await page.click('[data-tab="categories"]');
  await expect(page.locator('#cms-categories-heading')).toBeVisible();
  page.once('dialog', d => d.accept());
  await page.getByRole('button', { name: 'Archivar Audífonos' }).click();
  await expect(page.getByTestId('cms-toast')).toContainText('tiene 2 producto(s)');

  await page.getByTestId('new-category-btn').click();
  await page.getByRole('dialog').locator('input[type="text"]').fill('Periféricos');
  await page.getByRole('button', { name: 'Guardar categoría' }).click();
  await expect(page.getByTestId('cms-category-3')).toBeVisible();

  // Pedidos: crear pedido descontando stock y cancelar para restaurar
  await page.click('[data-tab="orders"]');
  await expect(page.locator('#cms-orders-heading')).toBeVisible();
  await page.getByTestId('new-order-btn').click();
  const orderDialog = page.getByRole('dialog');
  await orderDialog.locator('input[placeholder="Ana López"]').fill('Carlos Méndez');
  await orderDialog.locator('input[type="tel"]').fill('50379998888');
  await orderDialog.locator('select').nth(1).selectOption('confirmado');
  await orderDialog.locator('select').nth(2).selectOption('air');
  await orderDialog.locator('input[type="number"]').fill('3');
  await orderDialog.getByRole('button', { name: 'Crear pedido' }).click();
  await expect(page.locator('text=NB-TEST1')).toBeVisible();

  // Verificar descuento en Stock (10 - 3 = 7)
  await page.click('[data-tab="stock"]');
  await expect(page.getByLabel('Stock de Audífonos Air Mini')).toHaveValue('7');

  // Cancelar pedido y verificar restauración (7 + 3 = 10)
  await page.click('[data-tab="orders"]');
  await page.getByLabel('Estado de NB-TEST1').selectOption('cancelado');
  await page.click('[data-tab="stock"]');
  await expect(page.getByLabel('Stock de Audífonos Air Mini')).toHaveValue('10');

  // Ajuste directo en Stock
  await page.getByLabel('Stock de Audífonos Air Mini').fill('12');
  await page.getByTestId('save-stock-air').click();
  await expect(page.getByLabel('Stock de Audífonos Air Mini')).toHaveValue('12');

  // Sin desbordamiento horizontal en el ancho del viewport actual
  const overflow = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth
  }));
  expect(overflow.scroll).toBeLessThanOrEqual(overflow.client);
});

async function prepareOrder(page: Page) {
  await page.fill('input[name="email"]', 'admin@nexbyteshop.com');
  await page.fill('input[name="password"]', 'admin123');
  await page.click('button[type="submit"]');
  await page.click('[data-tab="orders"]');
  await page.getByTestId('new-order-btn').click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[placeholder="Ana López"]').fill('Prueba');
  await dialog.locator('input[type="tel"]').fill('50379998888');
  await dialog.locator('select').nth(1).selectOption('confirmado');
  await dialog.locator('select').nth(2).selectOption('air');
  return dialog.getByRole('button', { name: 'Crear pedido' });
}

test('doble envío y publicación pendiente no duplican el pedido', async ({ page }) => {
  await page.evaluate(() => sessionStorage.setItem('simulate-pending', 'true'));
  const submit = await prepareOrder(page);
  await submit.evaluate(button => {
    const form = button.closest('form')!;
    form.requestSubmit();
    form.requestSubmit();
  });
  const retry = page.getByRole('button', { name: 'Reintentar publicación' });
  await expect(retry).toBeVisible();
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(page.getByLabel('Estado de NB-TEST1')).toHaveCount(1);
  await expect(page.getByRole('button', { name: /Eliminar pedido/ })).toHaveCount(0);
  await page.click('[data-tab="stock"]');
  await expect(page.getByLabel('Stock de Audífonos Air Mini')).toHaveValue('9');
});

test('una entrega solo se repone al confirmar recepción física', async ({ page }) => {
  await (await prepareOrder(page)).click();
  const status = page.getByLabel('Estado de NB-TEST1');
  await status.selectOption('entregado');
  await expect(status.locator('option[value=cancelado]')).toHaveCount(0);
  page.once('dialog', dialog => dialog.dismiss());
  await status.selectOption('devuelto');
  await expect(status).toHaveValue('entregado');
  page.once('dialog', dialog => dialog.accept());
  await status.selectOption('devuelto');
  await expect(status).toHaveValue('devuelto');
  await expect(status).toBeDisabled();
  await page.click('[data-tab="stock"]');
  await expect(page.getByLabel('Stock de Audífonos Air Mini')).toHaveValue('10');
});
