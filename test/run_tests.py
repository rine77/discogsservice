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


def main():
    server = serve()
    base = f"http://127.0.0.1:{server.server_port}"
    checks = []

    def check(name, condition, detail=""):
        checks.append((name, bool(condition), detail))
        print(("PASS " if condition else "FAIL ") + name + (f" :: {detail}" if detail and not condition else ""))

    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page()

        # --- Checkout mit Selects -------------------------------------------
        open_page(page, base, "checkout.html")
        wait_for_modal(page)

        got = methods(page)
        check("checkout: modal shows both shipping methods",
              "Standard (DHL) – 5,00 €" in got and "Paketversand (GLS) – 4,50 €" in got, str(got))
        check("checkout: OK! button exists", page.locator(OK).inner_text() == "OK!", page.locator(OK).inner_text())

        # Escape darf den Dialog nicht schließen
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)
        check("checkout: Escape does not close dialog",
              page.evaluate("document.querySelector('#discogs-shipping-check-overlay').style.display") == "block")

        # Versandmethode ändern -> Dialoginhalt wird aktualisiert
        page.select_option("#shipping-method", "express")
        page.wait_for_timeout(400)
        got = methods(page)
        check("checkout: changed select updates dialog",
              "Express (UPS) – 12,00 €" in got, str(got))

        # OK schließt den Dialog
        page.locator(OK).click()
        wait_for_hidden(page)
        check("checkout: OK! closes dialog", True)

        # Kein erneuter Dialog, solange sich nichts ändert
        page.wait_for_timeout(600)
        check("checkout: stays closed while method unchanged",
              page.evaluate("document.querySelector('#discogs-shipping-check-overlay').style.display") == "none")

        # Änderung -> Dialog erscheint erneut
        page.select_option("#shipping-method", "standard")
        wait_for_modal(page)
        check("checkout: dialog reappears when method changes",
              "Standard (DHL) – 5,00 €" in methods(page), str(methods(page)))

        # --- Radio-Gruppe ---------------------------------------------------
        page.goto(f"{base}/checkout-radio.html")
        page.add_script_tag(path=str(SCRIPT))
        wait_for_modal(page)
        got = methods(page)
        check("radio: modal shows selected radio label", got == ["Standard (DHL) – 5,00 €"], str(got))
        page.locator(OK).click()
        wait_for_hidden(page)
        page.locator('input[name="shipping_method"][value="hermes"]').check()
        wait_for_modal(page)
        got = methods(page)
        check("radio: change updates dialog", got == ["Standard (Hermes) – 4,00 €"], str(got))

        # --- Nicht-Checkout-Seite -------------------------------------------
        page.goto(f"{base}/settings.html")
        page.add_script_tag(path=str(SCRIPT))
        page.wait_for_timeout(600)
        count = page.locator(HOST).count()
        check("settings: no dialog outside checkout", count == 0, f"host count={count}")

        browser.close()

    server.shutdown()

    failed = [c for c in checks if not c[1]]
    print(f"\n{len(checks) - len(failed)}/{len(checks)} checks passed")
    if failed:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
