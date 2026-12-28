# Discogs Shipping Check

Chrome-Erweiterung (Manifest V3) für Discogs: Im Checkout erlaubt sie eine
Bestellung nur, wenn die erkannte Versandmethode **DHL** ist – und auch dann
erst nach einem ausdrücklichen Klick auf **OK!**. Bei jeder anderen oder
unbekannten Versandmethode bleibt die Bestellung gesperrt.

## Installation

1. In Chrome `chrome://extensions` öffnen.
2. Oben rechts **Entwicklermodus** einschalten.
3. **Entpackte Erweiterung laden** anklicken und diesen Ordner auswählen.

Danach den Discogs-Checkout wie gewohnt öffnen. Die Erweiterung läuft nur auf
`https://www.discogs.com/*` und sendet keine Daten irgendwohin.

## Verhalten

- Erkennt die Versandmethode im Checkout (auch mehrere Verkäufer/Gruppen).
- Sind alle erkannten Versandmethoden DHL, erscheint der Dialog
  **„Versandmethode prüfen“** mit dem kompletten Text der Versandoption(en)
  und dem Button **OK!**.
- Vor dem Klick auf **OK!** ist die Bestellung komplett gesperrt: Die
  Bestellbuttons (`Jetzt bestellen und bezahlen`, `Zur Kasse`, `Place order`,
  `Proceed to Checkout`) werden deaktiviert und sind nicht klickbar; Klicks
  und Formular-Submits werden zusätzlich abgefangen.
- Ist eine Versandmethode nicht DHL, erscheint der Dialog
  **„Bestellung gesperrt“** ohne OK-Button. Über **Schließen** lässt sich der
  Dialog ausblenden, um eine andere Versandmethode zu wählen; die
  Bestellbuttons bleiben deaktiviert und die Bestellung gesperrt.
- Wird die Versandmethode nach einem OK! geändert, wird die Bestätigung
  ungültig und der Dialog erscheint erneut.
- Ist keine Versandmethode erkennbar, bleibt die Bestellung gesperrt
  (fail closed) und es erscheint noch kein Dialog.
- `Esc`, Klick außerhalb des Dialogs oder Tab-Fokuswechsel schließen den
  Dialog nicht.
- Auf Seiten außerhalb des Checkouts passiert nichts.

## Detektion

Die Erweiterung erkennt die Versandmethode anhand mehrerer Merkmale:

- `<select>`/Radio-Gruppen mit Labels, IDs, Namen oder Optionstexten wie
  „Shipping method“, „Versand“, „DHL“, „Hermes“, „DPD“, „GLS“ usw.
- ARIA-Comboboxen/Listboxen mit Versand-Bezug.
- Fallback für reinen Text neben einer Beschriftung „Shipping method“.

Der Bestellbutton wird über seinen Text erkannt (`Jetzt bestellen und
bezahlen`, `Zur Kasse`, `Place order`, `Submit order`, `Proceed to Checkout`
usw.). Discogs kann sein Seitenlayout ändern. Falls der Dialog auf der echten
Seite nicht erscheint oder ein Bestellbutton nicht erkannt wird, bitte die
Seite einmal mit Rechtsklick → **Untersuchen** öffnen und den HTML-Ausschnitt
der Versandmethode bzw. des Bestellbuttons bereitstellen.

## Tests

Die Tests laufen mit Python und Playwright (`chromium`):

```bash
python test/run_tests.py      # Logik-Tests mit Fixture-Seiten
python test/test_extension.py # lädt die entpackte Erweiterung in Chromium
```

`run_tests.py` prüft DHL-Bestätigung, Sperre vor OK!, Sperre bei Nicht-DHL
(Hermes/GLS), gemischte Verkäufer, Radio-Gruppen, unbekannte Versandmethode,
deaktivierte Bestellbuttons (auch `Zur Kasse` als Button und Link),
Klick-/Submit-Abfangen und dass außerhalb des Checkouts kein Dialog erscheint.
`test_extension.py` prüft, dass das Manifest die Erweiterung auf einer
simulierten Discogs-URL tatsächlich lädt und der Bestellbutton gesperrt ist.
