# Discogs Shipping Check

Chrome-Erweiterung (Manifest V3) für Discogs: Sobald im Checkout eine
Versandmethode angezeigt wird, erscheint ein blockierender Dialog mit dem
vollständigen Text der Versandmethode. Der Dialog lässt sich nur über **OK!**
schließen. Wird die Versandmethode geändert, erscheint er erneut.

## Installation

1. In Chrome `chrome://extensions` öffnen.
2. Oben rechts **Entwicklermodus** einschalten.
3. **Entpackte Erweiterung laden** anklicken und diesen Ordner auswählen.

Danach den Discogs-Checkout wie gewohnt öffnen. Die Erweiterung läuft nur auf
`https://www.discogs.com/*` und sendet keine Daten irgendwohin.

## Verhalten

- Erkennt die Versandmethode im Checkout (auch mehrere Verkäufer/Gruppen).
- Zeigt den kompletten Text der Versandoption, z. B. `Standard (DHL) – 5,00 €`.
- Der Dialog blockiert die Seite, bis **OK!** geklickt wird.
- `Esc`, Klick außerhalb des Dialogs oder Tab-Fokuswechsel schließen ihn nicht.
- Eine geänderte Versandmethode öffnet den Dialog erneut.
- Auf Seiten außerhalb des Checkouts passiert nichts.

## Detektion

Die Erweiterung erkennt die Versandmethode anhand mehrerer Merkmale:

- `<select>`/Radio-Gruppen mit Labels, IDs, Namen oder Optionstexten wie
  „Shipping method“, „Versand“, „DHL“, „Hermes“, „DPD“, „GLS“ usw.
- ARIA-Comboboxen/Listboxen mit Versand-Bezug.
- Fallback für reinen Text neben einer Beschriftung „Shipping method“.

Discogs kann sein Seitenlayout ändern. Falls der Dialog auf der echten Seite
nicht erscheint, bitte die Checkout-Seite einmal mit Rechtsklick → **Untersuchen**
öffnen und den HTML-Ausschnitt der Versandmethode bereitstellen.

## Tests

Die Tests laufen mit Python und Playwright (`chromium`):

```bash
python test/run_tests.py      # Logik-Tests mit Fixture-Seiten
python test/test_extension.py # lädt die entpackte Erweiterung in Chromium
```

`run_tests.py` prüft Selects, Radio-Gruppen, OK-Verhalten, erneutes Öffnen bei
Änderung und dass außerhalb des Checkouts kein Dialog erscheint.
`test_extension.py` prüft, dass das Manifest die Erweiterung auf einer
simulierten Discogs-URL tatsächlich lädt.
