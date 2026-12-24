const test = require('node:test');
const assert = require('node:assert/strict');
const { getDeal, parseProductId, productURL, isGiftLabel } = require('../content.js');

const root = 'https://www.aliexpress.com';
const product = '1005012095685328';
const bundle = root + '/ssr/300000512/BundleDeals2?productIds=' + product + ':12000057499415094&sourceName=SEARCHProduct&utparam-url=scene%3Asearch%7Cx_object_id%3A' + product + '%7C_p_origin_prod%3A1005013622448434';

test('observed Choice bundle URL links to the advertised product, not its origin or SKU', () => {
    assert.deepEqual(getDeal(bundle), {
        type: 'bundle', original: bundle, id: product,
        destination: root + '/item/' + product + '.html'
    });
});

test('relative and protocol-relative bundle links work', () => {
    assert.equal(getDeal('/ssr/300000512/BundleDeals2?productIds=' + product).destination, productURL(product));
    assert.equal(getDeal('//www.aliexpress.com/ssr/300000512/BundleDeals2?productId=' + product).destination, productURL(product));
});

test('encoded product and SKU pairs work', () => {
    assert.equal(getDeal(root + '/ssr/300000512/BundleDeals2?productIds=' + product + '%3A12000057499415094').id, product);
});

test('SuperDeals links with item IDs resolve; collection links remain untouched', () => {
    const collection = root + '/ssr/300002660/Deals-HomePage?businessCode=guide&source=superdeals';
    assert.equal(getDeal(collection).destination, null);
    assert.equal(getDeal(collection + '&productIds=' + product).destination, productURL(product));
    assert.equal(getDeal(collection + '&itemId=' + product).destination, productURL(product));
    assert.equal(getDeal(collection + '&utparam-url=x_object_id%3A' + product).destination, productURL(product));
});

test('observed welcome-gift campaign is classified as a gift, not a redirect', () => {
    const gift = getDeal(root + '/ssr/300001493/welcomegiftspmpc?businessCode=ug&productIds=1005012842441340&skuId=12000059529704505');
    assert.equal(gift.type, 'gift');
    assert.equal(gift.destination, null);
});

test('ordinary products and non-campaign pages are untouched', () => {
    assert.equal(getDeal(root + '/item/' + product + '.html?source=superdeals'), null);
    assert.equal(getDeal(root + '/w/wholesale-free-gift.html'), null);
    assert.equal(getDeal(root + '/p/shoppingcart/index.html?productId=' + product), null);
});

test('multi-product campaigns, duplicate parameters and malformed IDs are not redirected', () => {
    const path = root + '/ssr/300000512/BundleDeals2?productIds=';
    assert.equal(getDeal(path + product + ',1005013622448434').destination, null);
    assert.equal(getDeal(path + product + '&productIds=1005013622448434').destination, null);
    assert.equal(getDeal(path + '123').destination, null);
    assert.equal(parseProductId(product + ':12000057499415094'), product);
    assert.equal(parseProductId(product + ':bad'), null);
    assert.equal(productURL(undefined), null);
});

test('unrelated domains or invalid protocols cannot be converted into links', () => {
    assert.equal(getDeal('https://evil-aliexpress.com/ssr/300000512/BundleDeals2?productIds=' + product), null);
    assert.equal(getDeal('https://aliexpress.com.evil.test/ssr/300000512/BundleDeals2?productIds=' + product), null);
    assert.equal(getDeal('javascript:alert(1)'), null);
});

test('gift labels are precise and do not match ordinary gift product titles', () => {
    for (const label of ['Free gift', 'Claim your free gift!', 'Free gift with any purchase', 'Welcome gifts']) {
        assert.equal(isGiftLabel(label), true);
    }
    for (const label of ['Birthday gift for mum', 'Free shipping', 'Gift box', 'Free gift bag with ribbon', 'Free gift wrapping paper']) {
        assert.equal(isGiftLabel(label), false);
    }
});
