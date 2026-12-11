// Campaign regression coverage: retired public banners and BIRDIE20 eligibility.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

const popup = fs.readFileSync('returning-offer.js', 'utf8');
const nav = fs.readFileSync('nav.js', 'utf8');
const animations = fs.readFileSync('animations.js', 'utf8');
const booking = fs.readFileSync('booking.js', 'utf8');
const html = fs.readFileSync('booking.html', 'utf8');

assert.doesNotMatch(nav, /automatic-offer-status|OCT50|FREEHOLE_NOV26/);
assert.doesNotMatch(booking, /automatic-offer-status|FREEHOLE_NOV26/);
assert.doesNotMatch(html, /bookingNovemberOffer/);
for (const file of fs.readdirSync('.', { recursive: true })) {
  if (!file.endsWith('.html') || file.startsWith('.git/')) continue;
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /TEEOFF25|31 December\s+2026/i, file);
}
assert.doesNotMatch(fs.readFileSync('index.html', 'utf8'), /promo-feature-section/);

assert.match(popup, /CAMPAIGN_START = Date\.parse\('2026-12-01T00:00:00\+00:00'\)/);
assert.doesNotMatch(popup, /FIRST_VISIT_MIN_PAGE_VIEWS/);
assert.match(popup, /Minimum £300 hire before discounts, excluding travel/);
assert.match(nav, /script\.src = '\/returning-offer\.js'/);
assert.doesNotMatch(animations, /script\.src = '\/returning-offer\.js'/);

const CONSENT = JSON.stringify({ version: 3, personalisation: true });
const DECEMBER = Date.parse('2026-12-02T12:00:00Z');
const NOVEMBER = Date.parse('2026-11-30T12:00:00Z');

async function page(path, jar = {}, at = DECEMBER) {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
    url: 'https://onthegreengames.co.uk' + path,
    pretendToBeVisual: true,
    runScripts: 'outside-only'
  });
  const w = dom.window;
  for (const [key, value] of Object.entries(jar)) w.localStorage.setItem(key, value);
  w.localStorage.setItem('otgg_cookie_consent_v1', CONSENT);
  const NativeDate = w.Date;
  w.Date = class extends NativeDate {
    constructor(...args) { super(...(args.length ? args : [at])); }
    static now() { return at; }
  };
  const events = [];
  let clipboard;
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async value => { clipboard = value; } } });
  w.fetch = async (_url, opts) => {
    events.push(JSON.parse(opts.body));
    return { ok: true, json: async () => ({ ok: true }) };
  };
  w.eval(popup);
  await new Promise(resolve => setTimeout(resolve, 55));
  const card = w.document.querySelector('.otgg-return-offer.is-open .otgg-return-offer__card');
  const visible = Boolean(card);
  const copy = card ? card.textContent : '';
  if (card) {
    assert.equal(card.querySelector('.otgg-return-offer__code').getAttribute('aria-label'), 'Promo code BIRDIE20');
    card.querySelector('.otgg-return-offer__copy').click();
    await Promise.resolve();
    assert.equal(clipboard, 'BIRDIE20');
    assert.equal(card.querySelector('[aria-live]').textContent, 'Promo code BIRDIE20 copied.');
  }
  for (let i = 0; i < w.localStorage.length; i++) {
    const key = w.localStorage.key(i);
    jar[key] = w.localStorage.getItem(key);
  }
  dom.window.close();
  return { visible, copy, events, jar };
}

(async () => {
  // No offer for anyone before December, even on a returning visit.
  const preLaunch = {
    otgg_first_seen_v1: String(NOVEMBER - 86400000),
    otgg_last_seen_v1: String(NOVEMBER - 3600000)
  };
  assert.equal((await page('/packages', preLaunch, NOVEMBER)).visible, false);

  // A November first visit is recorded but cannot see the offer until December.
  const novemberVisitor = {};
  assert.equal((await page('/packages', novemberVisitor, NOVEMBER)).visible, false);
  assert.ok(novemberVisitor.otgg_first_seen_v1, 'Pre-launch visits must be remembered');
  assert.equal((await page('/packages', novemberVisitor, DECEMBER)).visible, true,
    'A November visitor coming back in December qualifies as returning');

  // A browsing-only first visitor never qualifies, even after 8 page views.
  const browsing = {};
  for (const path of ['/', '/packages', '/mini-golf', '/giant-games', '/about-us', '/contact', '/wedding-guides', '/areas-we-cover']) {
    assert.equal((await page(path, browsing)).visible, false, 'Unexpected popup on ' + path);
  }

  // The first normal page after booking is enough, even with only three page views.
  const abandoned = {};
  assert.equal((await page('/', abandoned)).visible, false);
  assert.equal((await page('/booking', abandoned)).visible, false, 'Never interrupt the booking page');
  const eligible = await page('/mini-golf', abandoned);
  assert.equal(eligible.visible, true, 'Expected popup immediately after leaving booking');
  assert.match(eligible.copy, /BIRDIE20/);
  assert.match(eligible.copy, /20% OFF/);
  assert.doesNotMatch(eligible.copy, /BIRDIE30|30% OFF/);
  assert.match(eligible.copy, /Minimum £300/);
  assert(eligible.events.some(event => event.eventType === 'impression' && event.offerCode === 'BIRDIE20'));
  assert.equal((await page('/packages', abandoned)).visible, false, 'Only one impression per visit');

  // Direct booking landing also qualifies on leaving, with only two page views.
  const direct = {};
  assert.equal((await page('/booking', direct)).visible, false);
  assert.equal((await page('/packages', direct)).visible, true);
  
  // Other booking-flow pages remain excluded.
  const flow = {};
  assert.equal((await page('/booking', flow)).visible, false);
  assert.equal((await page('/check-date', flow)).visible, false);
  assert.equal((await page('/packages', flow)).visible, true);

  // Browser Back can restore a cached page instead of reloading its script.
  const cachedJar = {};
  await page('/', cachedJar);
  await page('/booking', cachedJar);
  const cached = new JSDOM('<!doctype html><html><head></head><body></body></html>', {url:'https://onthegreengames.co.uk/', pretendToBeVisual:true, runScripts:'outside-only'});
  const cw = cached.window;
  cw.Date.now = () => DECEMBER;
  cw.localStorage.setItem('otgg_cookie_consent_v1', CONSENT);
  cw.fetch = async () => ({ok:true});
  cw.eval(popup);
  await new Promise(resolve => setTimeout(resolve,55));
  assert.equal(Boolean(cw.document.querySelector('.otgg-return-offer.is-open')), false);
  for (const [key,value] of Object.entries(cachedJar)) cw.localStorage.setItem(key,value);
  cw.dispatchEvent(new cw.PageTransitionEvent('pageshow',{persisted:true}));
  await new Promise(resolve => setTimeout(resolve,55));
  assert.equal(Boolean(cw.document.querySelector('.otgg-return-offer.is-open')), true);
  cw.close();

  // 30+ minute returning visits still qualify immediately.
  const returning = {
    otgg_first_seen_v1: String(DECEMBER - 86400000),
    otgg_last_seen_v1: String(DECEMBER - 3600000)
  };
  assert.equal((await page('/packages', returning)).visible, true, 'Returning visit should see popup');

  const january = Date.parse('2027-01-01T12:00:00Z');
  const januaryReturning = {
    otgg_first_seen_v1: String(january - 86400000),
    otgg_last_seen_v1: String(january - 3600000)
  };
  const januaryOffer = await page('/packages', januaryReturning, january);
  assert.equal(januaryOffer.visible, true, 'BIRDIE20 still appears for eligible visitors in January');
  assert.match(januaryOffer.copy, /BIRDIE20/);

  // Do not show after a confirmed booking or if all permitted impressions were used.
  const booked = {
    otgg_first_seen_v1: String(DECEMBER - 86400000),
    otgg_last_seen_v1: String(DECEMBER - 3600000),
    otgg_customer_booked_v1: '1'
  };
  assert.equal((await page('/packages', booked)).visible, false);
  const capped = {
    otgg_first_seen_v1: String(DECEMBER - 86400000),
    otgg_last_seen_v1: String(DECEMBER - 3600000),
    otgg_birdie40_show_count_v1: '3'
  };
  assert.equal((await page('/packages', capped)).visible, false);
  console.log('PASS: December and January eligibility, first-visit booking abandonment without page minimum, browser Back, returning-visit rules, retired November banner and caps');
})().catch(error => { console.error(error); process.exitCode = 1; });
