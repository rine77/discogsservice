"""Smoke tests for the Discogs Shipping Check content script.

Runs the script against local fixture pages with headless Chromium.
Usage: /path/to/venv/bin/python test/run_tests.py
"""
import functools
import http.server
import pathlib
import threading

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "content.js"
FIXTURES = ROOT / "test" / "fixtures"

HOST = "#discogs-shipping-check-overlay"
OK = "#discogs-shipping-check-ok"
CLOSE = "#discogs-shipping-check-close"
TITLE = "#discogs-shipping-check-title"
METHOD = "#discogs-shipping-check-methods .method"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve():
    handler = functools.partial(QuietHandler, directory=str(FIXTURES))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server


def wait_for_modal(page):
    page.wait_for_function(
        """() => {
            const host = document.querySelector('#discogs-shipping-check-overlay');
            return host && host.style.display === 'block';
        }"""
    )


def wait_for_hidden(page):
    page.wait_for_function(
        """() => {
            const host = document.querySelector('#discogs-shipping-check-overlay');
            return !host || host.style.display !== 'block';
        }"""
    )


def open_page(page, base, name):
    page.goto(f"{base}/{name}")
    page.add_script_tag(path=str(SCRIPT))
    page.wait_for_timeout(400)


def methods(page):
    return [t.strip() for t in page.locator(METHOD).all_inner_texts()]


def title(page):
    return page.locator(TITLE).inner_text()


def order_blocked(page):
    return page.evaluate(
        "document.getElementById('place-order').getAttribute('aria-disabled') === 'true'"
    )


def order_disabled(page):
    return page.evaluate(
        "document.getElementById('place-order').disabled === true"
    )


def click_order_js(page):
    page.evaluate("document.getElementById('place-order').click()")
    page.wait_for_timeout(150)


def submit_order_js(page):
    page.evaluate("document.getElementById('order-form').requestSubmit()")
    page.wait_for_timeout(150)


def counts(page):
    return page.evaluate(
        "({clicks: window.__orderClicks, submits: window.__orderSubmits})"
    )


def check_shipping_regressions(page, base, check):
    def checkout(markup):
        # A fresh document resets the isolated state, observer and scan timer.
        page.goto(f"{base}/checkout-unknown.html")
        page.evaluate("html => document.body.insertAdjacentHTML('afterbegin', html)", markup)
        page.add_script_tag(path=str(SCRIPT))

    def select(label):
        return f'<select name="shipping_method"><option>{label}</option></select>'

    cases = {
        "negation": select("Kein DHL"),
        "alternative carrier": select("DHL oder Hermes"),
        "conditional DHL": select("DHL on request"),
        "mixed controls and text": (
            f'<section class="seller">{select("DHL")}</section>'
            '<section class="seller"><span>Versandart</span><span>GLS</span></section>'
        ),
        "second seller loading": (
            f'<section class="seller">{select("DHL")}</section>'
            '<section class="seller">Loading…</section>'
        ),
        "pending selection": select("DHL") + select("Wählen"),
        "unchecked radio group": select("DHL") + (
            '<label><input type="radio" name="shipping_method">Hermes</label>'
        ),
        "same radio name in different forms": (
            '<form><label><input type="radio" name="shipping" checked>DHL</label></form>'
            '<form><label><input type="radio" name="shipping" checked>GLS</label></form>'
        ),
        "unselected DHL": (
            '<div role="listbox" aria-label="Shipping method">'
            '<div role="option" aria-selected="true">Hermes</div>'
            '<div role="option" aria-selected="false">DHL</div></div>'
        ),
    }
    for name, markup in cases.items():
        checkout(markup)
        offered = page.locator(OK).is_visible()
        if offered:
            page.locator(OK).click()
        submit_order_js(page)
        check(name, not offered and order_disabled(page) and counts(page)["submits"] == 0)

    checkout(
        '<section class="seller"><span>Versandart</span><span>DHL Paket</span></section>'
        '<section class="seller"><div role="listbox" aria-label="Shipping method">'
        '<div role="option" aria-selected="true">DHL Paket</div>'
        '<div role="option" aria-selected="false">Hermes</div></div></section>'
        '<div hidden>' + select("Hermes") + '</div>'
    )
    check("one method per seller, selected option only", methods(page) == ["DHL Paket"] * 2)
    page.locator(OK).click()
    submit_order_js(page)
    check("all sellers confirmed", counts(page)["submits"] == 1)

    for action in ("click", "submit", "stale confirmation"):
        open_page(page, base, "checkout.html")
        if action != "stale confirmation":
            page.locator(OK).click()
        # Change and act in one JS task, before any observer or timer can run.
        result = page.evaluate("""action => {
            const field = document.getElementById('shipping-method');
            field.value = 'hermes';
            field.dispatchEvent(new Event('change', {bubbles: true}));
            const button = document.getElementById('place-order');
            if (action === 'click') button.click();
            if (action === 'submit') document.getElementById('order-form').requestSubmit();
            if (action === 'stale confirmation') {
                document.getElementById('discogs-shipping-check-overlay')
                    .shadowRoot.querySelector('.ok').click();
            }
            return [button.disabled, window.__orderClicks, window.__orderSubmits];
        }""", action)
        check(f"immediate change before {action}", result == [True, 0, 0], str(result))


def main():
    server = serve()
    base = f"http://127.0.0.1:{server.server_port}"
    checks = []

    def check(name, condition, detail=""):
        checks.append((name, bool(condition), detail))
        print(("PASS " if condition else "FAIL ") + name + (f" :: {detail}" if detail and not condition else ""))

    errors = []

    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))

        # --- Checkout: DHL, alle Bestellungen gesperrt bis OK! --------------
        open_page(page, base, "checkout.html")
        wait_for_modal(page)

        check("dhl: modal title", title(page) == "Versandmethode prüfen", title(page))
        check(
            "dhl: modal shows both selected DHL methods",
            methods(page) == ["Standard - DHL - 8,00 €", "Standard - DHL - 5,00 €"],
            str(methods(page)),
        )
        check("dhl: OK! is visible", page.locator(OK).inner_text() == "OK!" and page.locator(OK).is_visible())
        check("dhl: close button hidden", not page.locator(CLOSE).is_visible())
        check("dhl: order button blocked before OK!", order_blocked(page) and order_disabled(page))

        # Programmatischer Fokus hinter den Dialog darf keine Rekursion auslösen;
        # Tab holt den Fokus wieder in den Dialog.
        page.evaluate("document.getElementById('shipping-method').focus()")
        page.wait_for_timeout(200)
        check("dhl: focus behind dialog is allowed without error",
              page.evaluate("document.activeElement === document.getElementById('shipping-method')"))
        page.keyboard.press("Tab")
        page.wait_for_timeout(200)
        check("dhl: Tab pulls focus back into the modal",
              page.evaluate("document.activeElement === document.querySelector('#discogs-shipping-check-overlay')"))

        # Escape darf den Dialog nicht schließen
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)
        check("dhl: Escape does not close dialog", page.evaluate(
            "document.querySelector('#discogs-shipping-check-overlay').style.display"
        ) == "block")

        # Vor OK! darf weder Klick noch Submit durchgehen
        click_order_js(page)
        submit_order_js(page)
        check("dhl: click/submit blocked before OK!", counts(page) == {"clicks": 0, "submits": 0}, str(counts(page)))

        # OK schließt und gibt die Bestellung frei
        page.locator(OK).click()
        wait_for_hidden(page)
        check("dhl: OK! closes dialog and unblocks order", not order_blocked(page) and not order_disabled(page))
        submit_order_js(page)
        check("dhl: submit allowed after OK!", counts(page)["submits"] == 1, str(counts(page)))

        # Kein erneuter Dialog, solange sich nichts ändert
        page.wait_for_timeout(500)
        check("dhl: stays closed while method unchanged", not title_visible(page))

        # DHL-Methode ändern -> Bestätigung ungültig, Dialog erneut
        page.select_option("#shipping-method", "dhl-exp")
        wait_for_modal(page)
        check("dhl: changed DHL method updates dialog",
              "Express - DHL - 12,00 €" in methods(page), str(methods(page)))
        check("dhl: changed method blocks order again", order_blocked(page) and order_disabled(page))
        submit_order_js(page)
        check("dhl: submit blocked after method change", counts(page)["submits"] == 1, str(counts(page)))

        page.locator(OK).click()
        wait_for_hidden(page)
        check("dhl: second OK! unblocks order", not order_blocked(page) and not order_disabled(page))

        # Auf Hermes umstellen -> Bestellung gesperrt, kein OK!
        page.select_option("#shipping-method", "hermes")
        wait_for_modal(page)
        check("blocked: title", title(page) == "Bestellung gesperrt", title(page))
        check("blocked: OK! hidden", not page.locator(OK).is_visible())
        check("blocked: close button visible", page.locator(CLOSE).is_visible())
        check("blocked: method list updated",
              "Standard - Hermes - 4,00 €" in methods(page), str(methods(page)))
        check("blocked: order button blocked", order_blocked(page) and order_disabled(page))
        submit_order_js(page)
        click_order_js(page)
        check("blocked: click/submit blocked", counts(page) == {"clicks": 0, "submits": 1}, str(counts(page)))

        # Schließen erlaubt Methode zu ändern, gibt die Bestellung aber nicht frei
        page.locator(CLOSE).click()
        wait_for_hidden(page)
        check("blocked: closed dialog leaves order blocked", order_blocked(page) and order_disabled(page))
        click_order_js(page)
        submit_order_js(page)
        check("blocked: click/submit still blocked after close",
              counts(page) == {"clicks": 0, "submits": 1}, str(counts(page)))
        check("blocked: no dialog reopened on click", not title_visible(page))

        # Zurück auf DHL -> wieder OK-Dialog, dann Bestellung möglich
        page.select_option("#shipping-method", "dhl-std")
        wait_for_modal(page)
        check("blocked->dhl: dialog returns to OK mode", title(page) == "Versandmethode prüfen", title(page))
        page.locator(OK).click()
        wait_for_hidden(page)
        submit_order_js(page)
        check("blocked->dhl: order allowed after OK!", counts(page)["submits"] == 2, str(counts(page)))

        # --- Checkout startet mit Nicht-DHL ---------------------------------
        open_page(page, base, "checkout-non-dhl.html")
        wait_for_modal(page)
        check("non-dhl: blocked dialog",
              title(page) == "Bestellung gesperrt" and not page.locator(OK).is_visible(),
              title(page))
        check("non-dhl: methods", methods(page) == ["Standard - Hermes - 4,00 €"], str(methods(page)))
        click_order_js(page)
        submit_order_js(page)
        check("non-dhl: click/submit blocked", counts(page) == {"clicks": 0, "submits": 0}, str(counts(page)))
        page.locator(CLOSE).click()
        wait_for_hidden(page)
        check("non-dhl: still blocked after close", order_blocked(page) and order_disabled(page))

        # --- Gemischte Verkäufer: ein DHL, ein GLS -> gesperrt --------------
        open_page(page, base, "checkout-mixed.html")
        wait_for_modal(page)
        check("mixed: blocked dialog", title(page) == "Bestellung gesperrt", title(page))
        check("mixed: both methods visible",
              "Standard - DHL - 8,00 €" in methods(page) and "Paketversand - GLS - 4,50 €" in methods(page),
              str(methods(page)))
        check("mixed: order blocked", order_blocked(page) and order_disabled(page))

        # --- Radio-Gruppe ---------------------------------------------------
        open_page(page, base, "checkout-radio.html")
        wait_for_modal(page)
        check("radio: DHL dialog", title(page) == "Versandmethode prüfen" and methods(page) == ["Standard - DHL - 5,00 €"],
              str(methods(page)))
        page.locator(OK).click()
        wait_for_hidden(page)
        check("radio: order allowed after OK!", not order_blocked(page) and not order_disabled(page))
        page.locator('input[name="shipping_method"][value="hermes"]').check()
        wait_for_modal(page)
        check("radio: Hermes blocks order",
              title(page) == "Bestellung gesperrt" and methods(page) == ["Standard - Hermes - 4,00 €"],
              title(page) + " / " + str(methods(page)))
        check("radio: order blocked", order_blocked(page) and order_disabled(page))

        # --- Unbekannte Versandmethode -> Fail closed -----------------------
        open_page(page, base, "checkout-unknown.html")
        page.wait_for_timeout(600)
        check("unknown: no dialog", page.locator(HOST).count() == 0, f"host count={page.locator(HOST).count()}")
        check("unknown: order blocked", order_blocked(page) and order_disabled(page))
        click_order_js(page)
        submit_order_js(page)
        check("unknown: click/submit blocked", counts(page) == {"clicks": 0, "submits": 0}, str(counts(page)))

        # --- Warenkorb: "Zur Kasse" wird bei Nicht-DHL deaktiviert ----------
        open_page(page, base, "cart.html")
        wait_for_modal(page)
        check("cart: blocked dialog", title(page) == "Bestellung gesperrt", title(page))
        check("cart: Zur Kasse disabled", order_blocked(page) and order_disabled(page))
        page.locator(CLOSE).click()
        wait_for_hidden(page)
        check("cart: Zur Kasse still disabled after close", order_blocked(page) and order_disabled(page))
        click_order_js(page)
        submit_order_js(page)
        check("cart: click/submit blocked after close",
              counts(page) == {"clicks": 0, "submits": 0}, str(counts(page)))
        check("cart: no dialog reopened on click", not title_visible(page))
        page.select_option("#shipping-method", "dhl")
        wait_for_modal(page)
        check("cart: DHL dialog appears", title(page) == "Versandmethode prüfen", title(page))
        check("cart: still disabled before OK", order_disabled(page))
        page.locator(OK).click()
        wait_for_hidden(page)
        check("cart: enabled after OK", not order_disabled(page) and not order_blocked(page))
        submit_order_js(page)
        check("cart: submit allowed after OK", counts(page)["submits"] == 1, str(counts(page)))

        # --- Warenkorb mit Link "Zur Kasse" ---------------------------------
        open_page(page, base, "cart-link.html")
        wait_for_modal(page)
        check("cart-link: blocked dialog", title(page) == "Bestellung gesperrt", title(page))
        check("cart-link: aria-disabled", order_blocked(page))
        page.locator(CLOSE).click()
        wait_for_hidden(page)
        click_order_js(page)
        page.wait_for_timeout(200)
        check("cart-link: click does not fire or navigate",
              counts(page)["clicks"] == 0 and page.url.endswith("/cart-link.html"), page.url)
        check("cart-link: no dialog reopened on click", not title_visible(page))

        # --- Mini-Warenkorb außerhalb des Checkouts bleibt unangetastet -----
        open_page(page, base, "product.html")
        page.wait_for_timeout(400)
        check("product: no dialog", page.locator(HOST).count() == 0)
        check("product: Zur Kasse not blocked",
              not order_blocked(page) and not order_disabled(page))
        click_order_js(page)
        check("product: Zur Kasse click works", counts(page)["clicks"] == 1, str(counts(page)))

        # --- Nicht-Checkout-Seite -------------------------------------------
        page.goto(f"{base}/settings.html")
        page.add_script_tag(path=str(SCRIPT))
        page.wait_for_timeout(600)
        check("settings: no dialog outside checkout", page.locator(HOST).count() == 0)

        check_shipping_regressions(page, base, check)
        check("no page errors during the run", not errors, str(errors))

        browser.close()

    server.shutdown()

    failed = [c for c in checks if not c[1]]
    print(f"\n{len(checks) - len(failed)}/{len(checks)} checks passed")
    if failed:
        raise SystemExit(1)


def title_visible(page):
    host = page.locator(HOST)
    if host.count() == 0:
        return False
    return host.evaluate("el => el.style.display === 'block'")


if __name__ == "__main__":
    main()
