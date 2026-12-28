# Discogs Shipping Check

A small browser extension (Manifest V3) for Chrome, Chromium and Firefox that checks how a Discogs seller ships your order before you can place it. Ordering is only allowed when every detected shipping method is **DHL** and you explicitly confirm it with **OK!**.

German version: [README.de.md](README.de.md)

## Features

- Detects the selected shipping method(s) in the cart and checkout, including multiple sellers.
- Shows the complete shipping method text (e.g. `Standard - DHL - €8,00`) in a blocking dialog.
- Blocks order and checkout buttons until **OK!** is clicked.
- Allows ordering only with DHL. Any other carrier (Hermes, GLS, DPD, …) keeps the order blocked.
- Fail closed: if no shipping method can be detected, the order stays blocked.
- Changing the shipping method invalidates a previous confirmation.
- Runs only on `https://www.discogs.com/*`; no data leaves the browser.

## Install

### Chrome / Chromium

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this repository folder.
4. Open the Discogs cart/checkout page.

After updating the files, click the reload icon for the extension on `chrome://extensions`.

### Firefox (140+)

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `manifest.json` in this folder.
3. Open the Discogs cart/checkout page.

The temporary add-on stays loaded until Firefox is restarted; a permanent installation requires signing through addons.mozilla.org. The manifest declares the extension ID `discogs-shipping-check@rine77.github.io`.

## Behaviour

- **DHL + confirmation:** A modal titled “Versandmethode prüfen” (Check shipping method) lists the selected shipping method(s) and shows only an **OK!** button. Order and checkout buttons stay disabled until it is clicked.
- **Non-DHL:** A modal titled “Bestellung gesperrt” (Order blocked) appears without an OK button. **Schließen** (Close) hides the dialog so you can choose a different shipping method, but the order buttons remain disabled and the order stays blocked.
- **Unknown:** If no shipping method is detected, the order stays blocked without a dialog.
- **Method change:** Changing the shipping method after an OK! invalidates the confirmation, and the appropriate dialog appears again.
- `Esc`, clicking outside the dialog, and Tab focus changes do not close the dialog.

Order-related buttons are recognized by their text, including `Jetzt bestellen und bezahlen`, `Zur Kasse`, `Place order`, `Submit order`, and `Proceed to Checkout`. They are disabled and clicks/form submits are additionally intercepted. A mini-cart “Zur Kasse” link on a product page outside the checkout is not touched.

## How it works

- `content.js` contains the extension logic. `manifest.json` injects it on `https://www.discogs.com/*`.
- Visible selects, radio groups per form, ARIA selections and labelled shipping text are checked together. Each detected seller section (`.seller`, `[data-seller-id]` or `[data-seller-username]`) needs a shipping method. Incomplete selections keep ordering blocked.
- Only recognized DHL labels such as `DHL Paket` or `Standard - DHL - €8,00` can be confirmed. `No DHL`, `DHL or Hermes` and unfamiliar descriptions remain blocked, even if the seller actually uses DHL.
- The extension rechecks the selection on confirmation, order clicks and form submission. Detection depends on page markup and seller descriptions. It cannot guarantee the carrier used for delivery.
- The checkout context is determined by URL/title (cart, checkout, Warenkorb, Kasse) or a final order button.
- While blocked, buttons are marked `disabled`/`aria-disabled` and visually dimmed; a document-level capture listener prevents clicks and form submits. The original native button state is restored once an allowed order is unlocked.

## Detection assumptions and troubleshooting

Discogs can change its markup. If the dialog does not appear or an order/checkout button is not blocked:

- Make sure the extension is enabled and reloaded on `chrome://extensions`.
- Open the cart/checkout, right-click the shipping method or the order button, choose **Inspect**, and share the HTML snippet. The detection uses generic heuristics and can be adjusted quickly.

## Privacy

The extension reads the current page DOM only. It sends no data anywhere, uses no remote code and requests no host permissions beyond the declared content-script match.

## Tests

The tests use Python and Playwright with Chromium:

```bash
pip install playwright
playwright install chromium
python test/run_tests.py
python test/test_extension.py
```

- `test/run_tests.py` runs the content script against local fixture pages: DHL confirmation, blocking before OK!, Hermes/GLS blocking, mixed sellers, radio groups, unknown methods, disabled order/checkout buttons including `Zur Kasse` as button and link, click/submit interception, and no dialog outside the checkout.
- `test/test_extension.py` loads the unpacked extension in Chromium and verifies that the manifest matches a simulated Discogs checkout URL, the dialog appears, and the order button is blocked.
- `npx web-ext lint --source-dir . --ignore-files "test/**"` validates the manifest for Firefox (0 errors, 0 warnings).

## Files

- `manifest.json` — Manifest V3, content script on discogs.com
- `content.js` — detection, blocking dialog, order-button gate
- `icons/` — extension icons
- `test/` — fixtures and Playwright tests
