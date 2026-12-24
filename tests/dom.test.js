const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../content.js'), 'utf8');
const settingsSource = fs.readFileSync(path.join(__dirname, '../settings.js'), 'utf8');
const root = 'https://www.aliexpress.com';
const product = '1005012095685328';
const anotherProduct = '1005013622448434';
const bundle = root + '/ssr/300000512/BundleDeals2?productIds=' + product + ':12000057499415094';
const superdeals = root + '/ssr/300002660/Deals-HomePage?source=superdeals';
const gift = root + '/ssr/300001493/welcomegiftspmpc?productIds=' + product;
const productURL = id => root + '/item/' + id + '.html';

function fixture(initialSettings = {}, deferLoad = false) {
    class Element {
        constructor(tag, attributes = {}, text = '') {
            this.tag = tag;
            this.attributes = { ...attributes };
            this.textContent = text;
            this.children = [];
            this.parentElement = null;
            this.classList = {
                contains: name => this.className.split(/\s+/).includes(name),
                add: name => { if (!this.classList.contains(name)) this.className = (this.className + ' ' + name).trim(); },
                remove: name => { this.className = this.className.split(/\s+/).filter(value => value !== name).join(' '); }
            };
        }
        get className() { return this.getAttribute('class') || ''; }
        set className(value) { this.setAttribute('class', value); }
        get href() { return this.getAttribute('href'); }
        set href(value) { this.setAttribute('href', value); }
        get target() { return this.getAttribute('target') || ''; }
        set target(value) { this.setAttribute('target', value); }
        get previousElementSibling() { return this.parentElement?.children[this.parentElement.children.indexOf(this) - 1] || null; }
        get isConnected() { return this.tag === 'document' || !!this.parentElement?.isConnected; }
        getAttribute(name) { return this.attributes[name] ?? null; }
        setAttribute(name, value) { this.attributes[name] = String(value); }
        hasAttribute(name) { return Object.hasOwn(this.attributes, name); }
        matches(selector) {
            return selector.split(',').some(part => {
                part = part.trim();
                if (part.startsWith('.')) return this.classList.contains(part.slice(1));
                const match = part.match(/^([a-z]+)?(?:\[([\w-]+)(?:(\*?=)"([^"]+)")?\])?$/);
                if (!match) return false;
                const [, tag, attr, operator, value] = match;
                if (tag && this.tag !== tag) return false;
                if (!attr) return true;
                if (!this.hasAttribute(attr)) return false;
                if (operator === '=') return this.getAttribute(attr) === value;
                if (operator === '*=') return this.getAttribute(attr).includes(value);
                return true;
            });
        }
        closest(selector) {
            return this.matches(selector) ? this : this.parentElement?.closest(selector) || null;
        }
        contains(element) {
            return this === element || this.children.some(child => child.contains(element));
        }
        append(child) {
            child.remove();
            child.parentElement = this;
            this.children.push(child);
            return child;
        }
        remove() {
            if (!this.parentElement) return;
            this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1);
            this.parentElement = null;
        }
        after(sibling) {
            sibling.remove();
            sibling.parentElement = this.parentElement;
            this.parentElement.children.splice(this.parentElement.children.indexOf(this) + 1, 0, sibling);
        }
        querySelectorAll(selector) {
            return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]);
        }
    }

    const document = new Element('document');
    document.baseURI = root + '/';
    document.documentElement = document;
    document.createElement = tag => new Element(tag);
    const queued = [];
    const handlers = {};
    const navigation = [];
    let observer;
    const window = {
        location: { href: root + '/', assign: url => navigation.push(['same', url]) },
        open: url => navigation.push(['new', url]),
        addEventListener: (type, listener) => { handlers[type] = listener; }
    };
    const make = (tag, attrs, text, parent = document) => parent.append(new Element(tag, attrs, text));
    const flush = () => { while (queued.length) queued.shift()(); };
    const rescan = () => { observer(); flush(); };
    const dispatch = (target, type = 'click', extra = {}) => {
        const event = {
            type, target, button: 0, defaultPrevented: false, stopped: false,
            preventDefault() { this.defaultPrevented = true; },
            stopImmediatePropagation() { this.stopped = true; },
            ...extra
        };
        handlers[type](event);
        return event;
    };

    let storageChanged;
    let completeLoad;
    const context = vm.createContext({
        document, window, Element, URL,
        chrome: {
            runtime: {},
            storage: {
                local: {
                    get(defaults, callback) {
                        const snapshot = { ...defaults, ...initialSettings };
                        completeLoad = () => callback(snapshot);
                        if (!deferLoad) completeLoad();
                    }
                },
                onChanged: { addListener(listener) { storageChanged = listener; } }
            }
        },
        MutationObserver: class { constructor(callback) { observer = callback; } observe() {} },
        requestAnimationFrame: callback => queued.push(callback)
    });
    vm.runInContext(settingsSource, context);
    vm.runInContext(source, context);

    const changeSettings = (patch, area = 'local') => {
        storageChanged(Object.fromEntries(Object.entries(patch).map(([key, newValue]) => [key, { newValue }])), area);
        flush();
    };

    return { document, make, flush, rescan, dispatch, navigation, changeSettings, completeLoad };
}

test('bundle links are rewritten once, preserve the original secondary link and support dynamic replacement', () => {
    const f = fixture();
    const wrapper = f.make('div', { class: 'card-out-wrapper' });
    const link = f.make('a', { href: bundle, target: '_blank' }, 'USB cable', wrapper);
    f.flush();

    assert.equal(link.href, productURL(product));
    assert.equal(wrapper.children.length, 2);
    assert.equal(wrapper.children[1].href, bundle);
    assert.equal(wrapper.children[1].target, '_blank');

    const secondary = wrapper.children[1];
    f.rescan();
    assert.equal(wrapper.children[1], secondary);
    assert.equal(wrapper.children.length, 2);

    assert.equal(f.dispatch(link).stopped, true);
    assert.equal(f.dispatch(link).defaultPrevented, false);
    assert.equal(f.dispatch(secondary).stopped, true);
    assert.equal(f.dispatch(secondary).defaultPrevented, false);

    link.href = productURL(anotherProduct);
    f.rescan();
    assert.equal(wrapper.children.length, 1);
    assert.equal(link.href, productURL(anotherProduct));
    assert.equal(f.dispatch(link).stopped, false);
});

test('gift cards are hidden, ordinary gift products remain visible and recycled cards recover', () => {
    const f = fixture();
    const wrapper = f.make('div', { class: 'search-item-card-wrapper-gallery' });
    const card = f.make('a', { href: gift }, 'FREE with any purchase', wrapper);
    const ordinary = f.make('a', { href: productURL(product) }, 'Birthday gift for mum');
    f.flush();

    assert.equal(wrapper.classList.contains('aei-hidden-gift'), true);
    assert.equal(ordinary.classList.contains('aei-hidden-gift'), false);

    card.href = productURL(anotherProduct);
    f.rescan();
    assert.equal(wrapper.classList.contains('aei-hidden-gift'), false);
});

test('homepage SuperDeals cards use their individual IDs without changing collection navigation', () => {
    const f = fixture();
    const channel = f.make('a', { href: superdeals, target: '_blank' });
    const card = f.make('div', { 'data-product-ids': product, role: 'link' }, '', channel);
    const image = f.make('img', {}, '', card);
    const control = f.make('div', { role: 'button' }, 'Next', channel);
    f.flush();

    assert.equal(channel.href, superdeals);
    const event = f.dispatch(image);
    assert.equal(event.defaultPrevented, true);
    assert.deepEqual(f.navigation, [['new', productURL(product)]]);
    assert.equal(f.dispatch(control).defaultPrevented, false);
    assert.equal(f.dispatch(channel).defaultPrevented, false);
    assert.equal(f.dispatch(card, 'keydown', { key: 'Enter' }).defaultPrevented, true);
});

test('new campaign cards are found after mutations and data-backed anchors can be recycled', () => {
    const f = fixture();
    f.flush();
    const wrapper = f.make('div');
    const link = f.make('a', { href: superdeals, 'data-product-id': product }, 'Deal', wrapper);
    f.rescan();
    assert.equal(link.href, productURL(product));

    link.setAttribute('data-product-id', anotherProduct);
    f.rescan();
    assert.equal(link.href, productURL(anotherProduct));
    assert.equal(wrapper.children.length, 2);
    assert.equal(wrapper.children[1].href, superdeals);
});


test('sponsored search cards are hidden in their entirety, not just the Ad pill', () => {
    const f = fixture();
    const results = f.make('div', { id: 'card-list' });

    // Live AliExpress markup: the Ad pill is a sibling of the product link,
    // inside card-out-wrapper and the outer search grid item.
    const sponsored = f.make('div', { class: 'list--gallery--C2f2tvm search-item-card-wrapper-gallery' }, '', results);
    const modal = f.make('div', { class: 'new--modalContext--1-T7RSz' }, '', sponsored);
    const wrapper = f.make('div', { class: 'new--outWrapper--32W6tYY card-out-wrapper' }, '', modal);
    f.make('a', { href: productURL(product) }, 'USB cable', wrapper);
    const corner = f.make('div', { class: 'new--corner--1R-W1Gf new--cornerLtr--3nQnueo' }, '', wrapper);
    f.make('div', { class: 'new--ax--1NXejJn' }, 'Ad', corner);

    const organic = f.make('div', { class: 'search-item-card-wrapper-gallery' }, '', results);
    f.make('a', { href: productURL(anotherProduct) }, 'Ad blocking USB accessory', organic);
    f.make('div', { class: 'new--ax--otherHash' }, 'Choice', organic);
    f.make('span', {}, 'Ad', organic);
    const unrelated = f.make('div', { class: 'new--ax--1NXejJn' }, 'Ad');

    f.flush();
    assert.equal(sponsored.classList.contains('aei-hidden-ad'), true);
    assert.equal(wrapper.classList.contains('aei-hidden-ad'), false);
    assert.equal(organic.classList.contains('aei-hidden-ad'), false);
    assert.equal(results.classList.contains('aei-hidden-ad'), false);
    assert.equal(unrelated.classList.contains('aei-hidden-ad'), false);
});

test('late ad badges, changed class hashes and recycled search cards are handled', () => {
    const f = fixture();
    const card = f.make('div', { class: 'search-item-card-wrapper-list' });
    f.make('a', { href: productURL(product) }, 'USB cable', card);
    f.flush();
    assert.equal(card.classList.contains('aei-hidden-ad'), false);

    const badge = f.make('span', { class: 'new--ax--changedHash' }, ' Ad ', card);
    f.rescan();
    assert.equal(card.classList.contains('aei-hidden-ad'), true);

    badge.textContent = 'Choice';
    f.rescan();
    assert.equal(card.classList.contains('aei-hidden-ad'), false);

    badge.textContent = 'Sponsored';
    f.rescan();
    assert.equal(card.classList.contains('aei-hidden-ad'), true);

    badge.remove();
    f.rescan();
    assert.equal(card.classList.contains('aei-hidden-ad'), false);
});


test('homepage sponsored cards use the short hashed Ad badge and hide the outer flex item', () => {
    const f = fixture();
    const grid = f.make('div', { class: '_1wVX7 _32_es' });
    const outer = f.make('div', { class: '_2FypS' }, '', grid);
    const modal = f.make('div', { class: '_1-T7R' }, '', outer);
    const wrapper = f.make('div', { class: '_32W6t card-out-wrapper' }, '', modal);
    f.make('a', { class: '_1nZuI', href: productURL(product) }, 'USB cable', wrapper);
    const corner = f.make('div', { class: '_1R-W1 _3nQnu' }, 'Ad', wrapper);
    f.make('div', { class: '_1NXej' }, 'Ad', corner);
    f.flush();

    assert.equal(outer.classList.contains('aei-hidden-ad'), true);
    assert.equal(modal.classList.contains('aei-hidden-ad'), false);
    assert.equal(grid.classList.contains('aei-hidden-ad'), false);
});

test('Ad badge fallback handles unknown CSS hashes without hiding similarly named products', () => {
    const f = fixture();
    const outer = f.make('div', { class: '_2FypS' });
    const wrapper = f.make('div', { class: 'card-out-wrapper' }, '', outer);
    f.make('a', { href: productURL(product) }, 'Ad', wrapper);
    f.flush();
    assert.equal(outer.classList.contains('aei-hidden-ad'), false);

    const corner = f.make('div', { class: 'unknown-corner' }, 'Ad', wrapper);
    f.rescan();
    assert.equal(outer.classList.contains('aei-hidden-ad'), true);
    corner.remove();
    f.rescan();
    assert.equal(outer.classList.contains('aei-hidden-ad'), false);
});

test('homepage offer stays a separate real link when the site expands the card on hover', () => {
    const f = fixture();
    const outer = f.make('div', { class: '_2FypS' });
    const modal = f.make('div', { class: '_1-T7R' }, '', outer);
    const wrapper = f.make('div', { class: '_32W6t card-out-wrapper' }, '', modal);
    const item = f.make('a', { class: '_1nZuI', href: bundle, target: '_blank' }, 'USB cable', wrapper);
    f.flush();

    const offer = wrapper.children[1];
    assert.equal(item.href, productURL(product));
    assert.equal(offer.href, bundle);
    assert.equal(offer.textContent, 'View bundle offer');

    wrapper.className = '_32W6t _1aW4Y card-out-wrapper';
    f.rescan();
    assert.equal(wrapper.children[1], offer);
    assert.equal(offer.href, bundle);
    assert.equal(f.dispatch(offer).defaultPrevented, false);
});


test('saved disabled preferences leave all four features inactive from startup', () => {
    const f = fixture({ redirectBundles: false, redirectSuperDeals: false, hideAds: false, hideGifts: false });
    const choice = f.make('a', { href: bundle });
    const deal = f.make('a', { href: superdeals, 'data-product-id': product });
    const giftCard = f.make('a', { href: gift });
    const ad = f.make('div', { class: 'search-item-card-wrapper-gallery' });
    f.make('span', { class: 'new--ax--hash' }, 'Ad', ad);
    const channel = f.make('a', { href: superdeals });
    const carouselCard = f.make('div', { 'data-product-id': product }, '', channel);
    f.flush();

    assert.equal(choice.href, bundle);
    assert.equal(deal.href, superdeals);
    assert.equal(f.document.querySelectorAll('.aei-deal-link').length, 0);
    assert.equal(giftCard.classList.contains('aei-hidden-gift'), false);
    assert.equal(ad.classList.contains('aei-hidden-ad'), false);
    assert.equal(f.document.classList.contains('aei-hide-gifts'), false);
    assert.equal(f.dispatch(choice).stopped, false);
    assert.equal(f.dispatch(deal).stopped, false);
    assert.equal(f.dispatch(carouselCard).defaultPrevented, false);
    assert.deepEqual(f.navigation, []);
});

test('redirect switches independently undo and restore real hrefs and offer links', () => {
    const f = fixture();
    const relativeBundle = bundle.slice(root.length);
    const choice = f.make('a', { href: relativeBundle });
    const superdeal = f.make('a', { href: superdeals, 'data-product-id': product });
    const channel = f.make('a', { href: superdeals });
    const carouselCard = f.make('div', { 'data-item-id': anotherProduct }, '', channel);
    f.flush();

    assert.equal(choice.href, productURL(product));
    assert.equal(superdeal.href, productURL(product));

    f.changeSettings({ redirectBundles: false });
    assert.equal(choice.href, relativeBundle);
    assert.equal(f.dispatch(choice).stopped, false);
    assert.equal(superdeal.href, productURL(product));
    assert.equal(f.document.querySelectorAll('.aei-deal-link').length, 1);
    assert.equal(f.dispatch(carouselCard).defaultPrevented, true);

    const newChoice = f.make('a', { href: bundle });
    f.rescan();
    assert.equal(newChoice.href, bundle);

    f.changeSettings({ redirectSuperDeals: false });
    assert.equal(superdeal.href, superdeals);
    assert.equal(f.dispatch(carouselCard).defaultPrevented, false);
    assert.equal(f.document.querySelectorAll('.aei-deal-link').length, 0);

    f.changeSettings({ redirectBundles: true });
    assert.equal(choice.href, productURL(product));
    assert.equal(newChoice.href, productURL(product));
    assert.equal(superdeal.href, superdeals);
    assert.equal(f.document.querySelectorAll('.aei-deal-link').length, 2);
});

test('ad and gift switches independently reveal previously hidden cards and apply to new cards', () => {
    const f = fixture();
    const ad = f.make('div', { class: 'search-item-card-wrapper-gallery' });
    f.make('span', { class: 'new--ax--hash' }, 'Ad', ad);
    const giftCard = f.make('a', { href: gift });
    const giftButton = f.make('button', {}, 'Claim your free gift');
    f.flush();
    assert.equal(ad.classList.contains('aei-hidden-ad'), true);
    assert.equal(giftCard.classList.contains('aei-hidden-gift'), true);
    assert.equal(giftButton.classList.contains('aei-hidden-gift'), true);
    assert.equal(f.document.classList.contains('aei-hide-gifts'), true);

    f.changeSettings({ hideAds: false });
    assert.equal(ad.classList.contains('aei-hidden-ad'), false);
    assert.equal(giftCard.classList.contains('aei-hidden-gift'), true);
    f.changeSettings({ hideGifts: false });
    assert.equal(giftCard.classList.contains('aei-hidden-gift'), false);
    assert.equal(giftButton.classList.contains('aei-hidden-gift'), false);
    assert.equal(f.document.classList.contains('aei-hide-gifts'), false);

    const newAd = f.make('div', { class: 'search-item-card-wrapper-gallery' });
    f.make('span', { class: 'new--ax--hash' }, 'Sponsored', newAd);
    f.rescan();
    assert.equal(newAd.classList.contains('aei-hidden-ad'), false);
    f.changeSettings({ hideAds: true });
    assert.equal(ad.classList.contains('aei-hidden-ad'), true);
    assert.equal(newAd.classList.contains('aei-hidden-ad'), true);
    assert.equal(giftCard.classList.contains('aei-hidden-gift'), false);
    f.changeSettings({ hideGifts: true });
    assert.equal(giftButton.classList.contains('aei-hidden-gift'), true);
    assert.equal(f.document.classList.contains('aei-hide-gifts'), true);
});

test('disabling redirects does not overwrite destinations that AliExpress has recycled', () => {
    const f = fixture();
    const choice = f.make('a', { href: bundle });
    f.flush();
    assert.equal(choice.href, productURL(product));

    choice.href = productURL(anotherProduct);
    f.changeSettings({ redirectBundles: false });
    assert.equal(choice.href, productURL(anotherProduct));
    assert.equal(f.document.querySelectorAll('.aei-deal-link').length, 0);
});

test('startup waits for saved preferences and merges changes received during the initial read', () => {
    const f = fixture({}, true);
    const choice = f.make('a', { href: bundle });
    f.rescan();
    assert.equal(choice.href, bundle);
    assert.equal(f.dispatch(choice).stopped, false);

    f.changeSettings({ redirectBundles: false });
    f.completeLoad();
    f.flush();
    assert.equal(choice.href, bundle);

    f.changeSettings({ redirectBundles: true }, 'sync');
    assert.equal(choice.href, bundle);

    f.changeSettings({ redirectBundles: undefined });
    assert.equal(choice.href, productURL(product));
});
