"""Loads the unpacked extension in Chromium and checks that the manifest makes
the content script run on a simulated Discogs checkout page."""
import pathlib
import shutil
import tempfile

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
HTML = (ROOT / "test" / "fixtures" / "checkout.html").read_text()


def main():
    profile = tempfile.mkdtemp(prefix="discogsservice-ext-")
    try:
        with sync_playwright() as p:
            ctx = p.chromium.launch_persistent_context(
                profile,
                headless=True,
                channel="chromium",
                args=[
                    f"--disable-extensions-except={ROOT}",
                    f"--load-extension={ROOT}",
                    "--no-sandbox",
                ],
            )
            try:
                ctx.route(
                    "https://www.discogs.com/**",
                    lambda route: route.fulfill(
                        status=200, content_type="text/html", body=HTML
                    ),
                )
                page = ctx.new_page()
                page.goto("https://www.discogs.com/checkout")
                page.wait_for_function(
                    """() => {
                        const host = document.querySelector('#discogs-shipping-check-overlay');
                        return host && host.style.display === 'block';
                    }""",
                    timeout=10000,
                )
                methods = page.locator(
                    "#discogs-shipping-check-methods .method"
                ).all_inner_texts()
                assert methods == [
                    "Standard - DHL - 8,00 €",
                    "Standard - DHL - 5,00 €",
                ], methods
                assert page.locator("#discogs-shipping-check-title").inner_text() == "Versandmethode prüfen"
                assert page.locator("#discogs-shipping-check-ok").inner_text() == "OK!"
                assert page.evaluate(
                    "document.getElementById('place-order').getAttribute('aria-disabled')"
                ) == "true"
                print("PASS extension loads, shows the DHL dialog and blocks the order button")
            finally:
                ctx.close()
    finally:
        shutil.rmtree(profile, ignore_errors=True)


if __name__ == "__main__":
    main()
