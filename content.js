(() => {
    const ITEM_ID = /^[1-9]\d{8,19}$/;
    const CARD_ID_SELECTOR = '[data-product-ids], [data-product-id], [data-item-id]';
    const DEAL_LINK_CLASS = 'aei-deal-link';
    const HIDDEN_CLASS = 'aei-hidden-gift';
    const HIDDEN_AD_CLASS = 'aei-hidden-ad';
    const AD_BADGE_SELECTOR = '[class*="--ax--"], ._1NXej';

    function parseAliExpressURL(value, base = 'https://www.aliexpress.com/') {
        try {
            const url = new URL(value, base);
            if (!/^https?:$/.test(url.protocol) || !/(^|\.)aliexpress\.com$/i.test(url.hostname)) return null;
            return url;
        } catch {
            return null;
        }
    }

    function isItemURL(url) {
        return /^\/item\/[1-9]\d{8,19}\.html\/?$/i.test(url.pathname);
    }

    function campaignType(url) {
        if (!url || isItemURL(url)) return null;

        const path = url.pathname.toLowerCase();
        const campaignRoute = /^\/(?:ssr|p|gcp|wow|campaign)\//.test(path);
        if (!campaignRoute) return null;

        if (/welcome[-_]?gifts?|free[-_]?gifts?/.test(path)) return 'gift';
        if (/bundle[-_]?deals?|bundle[-_]?for[-_]?less|pick[-_]?3|choice(?:[-_]?deals?)?(?:\/|\.html|$)/.test(path)) return 'bundle';
        if (/deals[-_]?home(?:page)?|super[-_]?deals?/.test(path) || (path.startsWith('/ssr/') && Array.from(url.searchParams).some(([key, value]) => key.toLowerCase() === 'source' && /^super[-_]?deals?$/i.test(value)))) return 'superdeals';

        return null;
    }

    function parseProductId(value) {
        if (typeof value !== 'string') return null;

        // Bundle URLs use productId:skuId. Reject multi-product campaigns.
        const match = value.trim().match(/^([1-9]\d{8,19})(?::\d{1,20})?$/);
        return match ? match[1] : null;
    }

    function productIdFromURL(url) {
        const parameters = Array.from(url.searchParams, ([key, value]) => [key.toLowerCase(), value]);

        for (const key of ['productids', 'productid', 'product_id', 'itemid', 'item_id']) {
            const values = parameters.filter(([name]) => name === key).map(([, value]) => value);
            if (values.length) return values.length === 1 ? parseProductId(values[0]) : null;
        }

        const tracking = url.searchParams.get('utparam-url') || '';
        const match = tracking.match(/(?:^|\|)x_object_id:([1-9]\d{8,19})(?=\||$)/);
        return match ? match[1] : null;
    }

    function productURL(id) {
        return ITEM_ID.test(id || '') ? 'https://www.aliexpress.com/item/' + id + '.html' : null;
    }

    function getDeal(value, base) {
        const url = parseAliExpressURL(value, base);
        const type = campaignType(url);

        if (!type) return null;

        const id = productIdFromURL(url);
        return { type, original: url.href, id, destination: type === 'gift' ? null : productURL(id) };
    }

    function isGiftLabel(value) {
        return /^(?:(?:claim|get|choose|pick|select|collect|redeem)\s+(?:your\s+|a\s+)?|your\s+)?(?:free|welcome)\s+gifts?(?:\s+with\s+any\s+purchase)?[!.\s]*$/i.test((value || '').trim());
    }

    const rules = { parseAliExpressURL, campaignType, parseProductId, productIdFromURL, productURL, getDeal, isGiftLabel };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = rules;
        return;
    }

    if (typeof document === 'undefined') return;

    const rewritten = new Map();
    let hiddenGifts = new Set();
    let hiddenAds = new Set();
    let scanScheduled = false;
    const defaults = globalThis.AliUnbundleDefaults;
    let settings = null;

    function redirectEnabled(type) {
        return type === 'bundle' ? settings?.redirectBundles : type === 'superdeals' && settings?.redirectSuperDeals;
    }

    function dealForLink(link) {
        const deal = getDeal(link.getAttribute('href'), document.baseURI);
        if (deal && deal.type !== 'gift' && !deal.id && link.matches(CARD_ID_SELECTOR)) {
            const id = getProductId(link);
            if (id) return { ...deal, id, destination: productURL(id), dataId: id };
        }
        return deal;
    }

    function getProductId(card) {
        for (const name of ['data-product-ids', 'data-product-id', 'data-item-id']) {
            if (card.hasAttribute(name)) return parseProductId(card.getAttribute(name));
        }
        return null;
    }

    function getCardContainer(element) {
        const searchWrapper = element.closest('[class*="search-item-card-wrapper"], ._2FypS');
        if (searchWrapper) return searchWrapper;

        const cardWrapper = element.closest('.card-out-wrapper');
        if (cardWrapper) {
            const parent = cardWrapper.parentElement;
            if (parent && parent.children.length === 1 && /modalContext|(?:^|\s)_1-T7R(?:\s|$)/.test(parent.className)) return parent;
            return cardWrapper;
        }

        return null;
    }

    function isAdBadge(element) {
        return /^(?:ad|sponsored)$/i.test(element.textContent.trim());
    }

    function collectSponsoredCards() {
        const cards = new Set();

        // Search and homepage builds use different CSS module names.
        for (const badge of document.querySelectorAll(AD_BADGE_SELECTOR)) {
            if (!isAdBadge(badge)) continue;
            const card = getCardContainer(badge);
            if (card) cards.add(card);
        }

        // The corner pill is a sibling of the main product link. Match the
        // exact label, even when AliExpress changes the CSS module hash.
        for (const wrapper of document.querySelectorAll('.card-out-wrapper')) {
            if (Array.from(wrapper.children).some(child => !child.matches('a') && isAdBadge(child))) {
                cards.add(getCardContainer(wrapper) || wrapper);
            }
        }

        return cards;
    }

    function getGiftContainer(element) {
        return getCardContainer(element) || element;
    }

    function updateHidden(previous, next, className) {
        for (const element of previous) {
            if (!next.has(element)) element.classList.remove(className);
        }
        for (const element of next) {
            if (!element.classList.contains(className)) element.classList.add(className);
        }
        return next;
    }

    function clearRewrite(link) {
        const state = rewritten.get(link);
        if (!state) return;
        state.secondary.remove();
        rewritten.delete(link);
    }

    function restoreRewrite(link) {
        const state = rewritten.get(link);
        if (!state) return;
        if (link.getAttribute('href') === state.destination) link.setAttribute('href', state.originalHref);
        clearRewrite(link);
    }

    function activeRewrite(link) {
        const previous = rewritten.get(link);
        if (!previous) return null;
        if (link.getAttribute('href') !== previous.destination) {
            clearRewrite(link);
            return null;
        }
        if (!redirectEnabled(previous.type) || (previous.dataId && getProductId(link) !== previous.dataId)) {
            restoreRewrite(link);
            return null;
        }
        return previous;
    }

    function rewriteLink(link, deal) {
        const previous = rewritten.get(link);
        if (previous && previous.original === deal.original && link.getAttribute('href') === previous.destination) {
            if (previous.secondary.previousElementSibling !== link) link.after(previous.secondary);
            return previous;
        }

        clearRewrite(link);

        const secondary = document.createElement('a');
        secondary.className = DEAL_LINK_CLASS;
        secondary.href = deal.original;
        secondary.textContent = deal.type === 'bundle' ? 'View bundle offer' : 'View SuperDeals offer';
        secondary.title = deal.type === 'bundle' ? 'Open the original bundle promotion' : 'Open the original SuperDeals promotion';
        if (link.target) secondary.target = link.target;
        secondary.rel = 'noopener noreferrer';

        // A real href preserves open-in-new-tab, copy-link and bookmarking.
        const originalHref = link.getAttribute('href');
        link.setAttribute('href', deal.destination);
        link.after(secondary);

        const state = { type: deal.type, original: deal.original, originalHref, destination: deal.destination, secondary, dataId: deal.dataId };
        rewritten.set(link, state);
        return state;
    }

    function scan() {
        scanScheduled = false;
        if (!settings) return;

        const nextHiddenGifts = new Set();
        const nextHiddenAds = settings.hideAds ? collectSponsoredCards() : new Set();

        if (settings.hideGifts) {
            document.documentElement?.classList.add('aei-hide-gifts');
        } else {
            document.documentElement?.classList.remove('aei-hide-gifts');
        }

        for (const [link, state] of rewritten) {
            if (!link.isConnected || !redirectEnabled(state.type)) restoreRewrite(link);
        }

        for (const link of document.querySelectorAll('a[href]')) {
            if (link.classList.contains(DEAL_LINK_CLASS)) continue;

            const previous = activeRewrite(link);
            if (previous) {
                if (previous.secondary.previousElementSibling !== link) link.after(previous.secondary);
                continue;
            }

            const deal = dealForLink(link);
            if (deal?.type === 'gift') {
                if (settings.hideGifts) nextHiddenGifts.add(getGiftContainer(link));
                continue;
            }

            if (deal?.destination && redirectEnabled(deal.type)) {
                rewriteLink(link, deal);
                continue;
            }

            const url = parseAliExpressURL(link.getAttribute('href'), document.baseURI);
            if (settings.hideGifts && (!url || !isItemURL(url)) && isGiftLabel(link.getAttribute('aria-label') || link.textContent)) nextHiddenGifts.add(getGiftContainer(link));
        }

        for (const button of settings.hideGifts ? document.querySelectorAll('button, [role="button"]') : []) {
            if (!isGiftLabel(button.getAttribute('aria-label') || button.textContent)) continue;
            const link = button.closest('a[href]');
            const url = link && parseAliExpressURL(link.getAttribute('href'), document.baseURI);
            nextHiddenGifts.add(url && isItemURL(url) ? button : getGiftContainer(button));
        }

        hiddenGifts = updateHidden(hiddenGifts, nextHiddenGifts, HIDDEN_CLASS);
        hiddenAds = updateHidden(hiddenAds, nextHiddenAds, HIDDEN_AD_CLASS);
    }

    function scheduleScan() {
        if (!settings || scanScheduled) return;
        scanScheduled = true;
        requestAnimationFrame(scan);
    }

    function navigateCard(event, destination, anchor) {
        event.preventDefault();
        event.stopImmediatePropagation();

        if (event.button === 1 || event.ctrlKey || event.metaKey || event.shiftKey || anchor?.target === '_blank') {
            window.open(destination, '_blank', 'noopener');
        } else {
            window.location.assign(destination);
        }
    }

    function handleNavigation(event) {
        if (!settings) return;
        if (event.type === 'keydown' && event.key !== 'Enter') return;
        if (event.type === 'click' && event.button !== 0) return;
        if (event.type === 'auxclick' && event.button !== 1) return;

        const target = event.target;
        if (!(target instanceof Element)) return;

        const link = target.closest('a[href]');
        const control = target.closest('button, [role="button"], input, select, textarea, [contenteditable="true"]');

        // Do not hijack wishlist, add-to-cart, and carousel navigation controls.
        if (control && (!link || link.contains(control)) && control !== link) return;

        if (link?.classList.contains(DEAL_LINK_CLASS)) {
            event.stopImmediatePropagation();
            return;
        }

        if (link) {
            const previous = activeRewrite(link);
            const deal = dealForLink(link);

            if (previous || (deal?.destination && redirectEnabled(deal.type))) {
                if (deal?.destination && redirectEnabled(deal.type)) rewriteLink(link, deal);
                event.stopImmediatePropagation();
                return;
            }
        }

        // Homepage deal carousels use nested div[role=link] product cards,
        // wrapped by an anchor pointing to the entire promotion.
        const card = target.closest(CARD_ID_SELECTOR);
        if (!card || (link && card.contains(link))) return;

        const campaign = link ? dealForLink(link) : getDeal(window.location.href);
        if (!redirectEnabled(campaign?.type)) return;

        const destination = productURL(getProductId(card));
        if (destination) navigateCard(event, destination, link);
    }

    // Capture before site handlers can replace rewritten destinations.
    window.addEventListener('click', handleNavigation, true);
    window.addEventListener('auxclick', handleNavigation, true);
    window.addEventListener('keydown', handleNavigation, true);

    new MutationObserver(scheduleScan).observe(document, {
        childList: true,
        characterData: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['href', 'data-product-ids', 'data-product-id', 'data-item-id', 'aria-label']
    });

    const pendingChanges = {};

    chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;

        for (const key of Object.keys(defaults)) {
            if (!Object.hasOwn(changes, key)) continue;
            (settings || pendingChanges)[key] = changes[key].newValue !== false;
        }

        if (settings) scan();
    });

    chrome.storage.local.get(defaults, stored => {
        const values = chrome.runtime.lastError ? defaults : stored;
        settings = Object.fromEntries(Object.keys(defaults).map(key => [key, values[key] !== false]));
        Object.assign(settings, pendingChanges);
        scheduleScan();
    });
})();
