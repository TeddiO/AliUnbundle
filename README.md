# AliUnbundle

AliExpress is great for buying cheap and oddly specific stuff. Browsing it is a pain in the arse.

Endless bundle promotions and free gifts get in the way of browsing. Throw in sponsored products disguised as normal search results and it feels like AliExpress is actively trying to stop you from getting to the product you're actually interested in.

AliUnbundle is a free, independent Chrome and Brave extension that makes AliExpress behave a bit more like an actual shopping site.

## What does it actually do?

- **Choice / Bundle for Less:** Clicking a product takes you to its actual product page rather than dumping you into some gamified pick-three nonsense. There's still a smaller **View bundle offer** link if you want the bundle.
- **SuperDeals:** Same idea. Click a product and get the product page. You can still visit the original deals page if you want.
- **Sponsored listings:** Hides the entire product card instead of just the tiny **Ad** pill that AliExpress seemingly doesn't want you to notice.
- **Free gifts:** Hides intrusive free-gift promotions.

It also handles dynamically loaded products without needing a refresh. Normal product listings, discounts, filters and shopping cart controls are left alone.

## Settings

Click the AliUnbundle toolbar icon to toggle each of the four features independently. Everything is enabled by default. Changes take effect on open AliExpress tabs without refreshing.

## Privacy

No tracking. No analytics. No injected affiliate links unlike some other add-ons out there which sneak them in. No attempts to monetise your browsing experience.

The extension only runs on AliExpress and processes product links and promotional labels locally in your browser. The storage permission is used to remember your settings and nothing else. No data is sent to external services.

It's a small project intended to make an annoying website less annoying. That's all.

## Installation

1. Open `chrome://extensions` or `brave://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the project folder containing `manifest.json`.
4. Open or refresh AliExpress.

## A couple of caveats

Direct product links use the product IDs already provided by AliExpress. The original link is left alone if an item doesn't have an identifiable product ID.

Bundle pricing and availability can differ from the standard product listing. Promotions and site behaviour may also vary depending on your region. You can still use the original promotional links if you prefer the deal.

AliExpress can change its site whenever it feels like it. Don't be surprised if something eventually breaks so please open an issue if you spot anything!

AliUnbundle is unofficial and is not affiliated with or endorsed by AliExpress.
