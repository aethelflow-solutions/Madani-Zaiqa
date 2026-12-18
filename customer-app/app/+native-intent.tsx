import { useCartStore } from '../src/state/cartStore';

/** Normalizes Universal Links (https://kitchenroof.in/*) and custom deep links (kitchenroof://*). */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    const normalized = path.replace(/^kitchenroof:\/\//, '/').replace(/^https?:\/\/[^/]+/, '');
    const [rawPathname, rawQuery] = normalized.split('?');
    const pathname = rawPathname || '/';

    if (pathname.startsWith('/order/')) {
      const orderId = pathname.slice('/order/'.length).split('/')[0];
      if (orderId) {
        return `/tracking/${orderId}`;
      }
    }

    if (pathname.startsWith('/cart')) {
      if (rawQuery) {
        const params = new URLSearchParams(rawQuery);
        const promo = params.get('promo');
        if (promo) {
          useCartStore.getState().setPendingPromoCode(promo);
        }
      }
      return '/cart';
    }

    if (pathname.startsWith('/brand/')) {
      const slug = pathname.slice('/brand/'.length).split('/')[0];
      if (slug) {
        return `/brand/${slug}`;
      }
    }

    return pathname.startsWith('/') ? pathname : `/${pathname}`;
  } catch {
    return '/';
  }
}
