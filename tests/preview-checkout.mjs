// Offline only. No Worker import of this adapter, no provider identifiers or readiness flags.
import { checkoutHandoff } from '../lib/shipsite-checkout.mjs';

export function previewCatalog(env, { project, plans }) {
  if (env.SHIPSITE_ENVIRONMENT !== 'preview' || !project || project !== env.SHIPSITE_PROJECT_ID)
    throw Error('Wrong preview project');
  const catalog = new Map();
  const periods = { monthly: 'month', yearly: 'year', 'one-time': 'none' };
  for (const p of plans) {
    if (p.tierId === 'free') continue;
    if (!['plus','plus-annual','single-review'].includes(p.tierId) || catalog.has(p.tierId))
      throw Error('Unexpected tier');
    const pack = p.period === 'one-time';
    if (!Object.hasOwn(periods,p.period) || p.reviewUnit !== (pack ? 'lifetime' : 'billing month'))
      throw Error('Invalid billing or review period');
    catalog.set(p.tierId, {
      id: p.tierId, billing_period: periods[p.period], price_usd: p.priceUsd,
      ...(p.introUsd == null ? {} : {intro_offer:{kind:'first_period_price', price_usd:p.introUsd}}),
      ...(p.tierId === 'plus-annual' ? {annual_of:'plus'} : {}),
      ...(pack ? {credit_pack:true} : {}),
      limits: pack ? {ai_deep_reviews_total:p.deepReviews} : {ai_deep_reviews_per_month:p.deepReviews}
    });
  }
  if (catalog.size !== 3) throw Error('Incomplete preview catalog');
  return catalog;
}

// One explicit intent. A lost response is not evidence that creation failed.
export function intent(create, lookup) {
  const key = crypto.randomUUID();
  let pending, uncertain = false, result;
  async function submit() {
    if (result) return result;
    if (uncertain) {
      const existing = await lookup(key);
      if (existing !== null) {
        if (!existing?.redirect) throw Error('Order status unknown');
        return result = existing;
      }
    }
    uncertain = true;
    const response = await create(key);
    if (!response?.redirect) throw Error('Missing handoff');
    return result = response;
  }
  return () => pending ??= submit().finally(() => { pending = undefined; });
}

export function offlineCheckout(catalog, userFor) {
  const orders = new Map(), buyers = new Set();
  const handle = checkoutHandoff(async request => {
    const url = new URL(request.url);
    const tier = catalog.get(url.searchParams.get('product'));
    const key = request.headers.get('idempotency-key');
    if (!tier || !key) return new Response(null,{status:400});
    const user = await userFor(request);
    if (!user) return Response.redirect(new URL('/api/auth/google/start?returnTo=/pricing/',url));
    const prior = orders.get(key);
    if (prior && (prior.user.id !== user.id || prior.tier !== tier)) return new Response(null,{status:409});
    if (!prior) orders.set(key,{user,tier,redirect:`https://checkout.invalid/${key}`});
    return Response.redirect(orders.get(key).redirect);
  });
  function lookup(key,user) {
    const order = orders.get(key);
    return order?.user.id === user?.id && user ? {redirect:order.redirect} : null;
  }
  // Simulated confirmed payment only, never the browser return.
  function confirm(key,user) {
    const order = orders.get(key);
    if (!lookup(key,user)) throw Error('Unknown order');
    if (order.grant) return order.grant;
    const {price_usd, intro_offer, billing_period, limits} = order.tier;
    const intro = !buyers.has(user.id) && intro_offer;
    buyers.add(user.id);
    const used = new Map();
    return order.grant = {
      first: intro ? intro.price_usd : price_usd,
      renewal: billing_period === 'none' ? null : price_usd,
      consume(billingMonth) {
        const bucket = limits.ai_deep_reviews_total ? 'total' : billingMonth;
        const count = used.get(bucket) ?? 0;
        if (count >= (limits.ai_deep_reviews_total ?? limits.ai_deep_reviews_per_month)) return false;
        used.set(bucket,count+1);
        return true;
      }
    };
  }
  return {handle,lookup,confirm,orders};
}
