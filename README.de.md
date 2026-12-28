# Discogs Shipping Check

Kleine Browser-Erweiterung (Manifest V3) für Chrome, Chromium und Firefox, die vor der Bestellung prüft, wie der Verkäufer bei Discogs versendet. Bestellen ist nur erlaubt, wenn alle erkannten Versandmethoden **DHL** sind und du ausdrücklich mit **OK!** bestätigst.

Englische Version: [README.md](README.md)

## Funktionen

- Erkennt die gewählte(n) Versandmethode(n) im Warenkorb und Checkout, auch bei mehreren Verkäufern.
- Zeigt den kompletten Text der Versandmethode (z. B. `Standard - DHL - 8,00 €`) in einem blockierenden Dialog.
- Sperrt Bestell- und Kassen-Buttons, bis **OK!** geklickt wird.
- Erlaubt Bestellungen nur mit DHL. Jeder andere Dienstleister (Hermes, GLS, DPD, …) lässt die Bestellung gesperrt.
- Fail closed: Ist keine Versandmethode erkennbar, bleibt die Bestellung gesperrt.
- Eine geänderte Versandmethode macht eine frühere Bestätigung ungültig.
- Läuft nur auf `https://www.discogs.com/*`; es werden keine Daten übertragen.

## Installation

### Chrome / Chromium

1. `chrome://extensions` öffnen.
2. **Entwicklermodus** einschalten.
3. **Entpackte Erweiterung laden** anklicken und diesen Ordner auswählen.
4. Den Discogs-Warenkorb bzw. Checkout öffnen.

Nach Änderungen an den Dateien die Erweiterung auf `chrome://extensions` neu laden.

### Firefox (140+)

1. `about:debugging#/runtime/this-firefox` öffnen.
2. **Temporäre Erweiterung laden…** anklicken und die `manifest.json` in diesem Ordner auswählen.
3. Den Discogs-Warenkorb bzw. Checkout öffnen.

Die temporäre Erweiterung bleibt bis zum Neustart von Firefox geladen; für eine dauerhafte Installation ist eine Signierung über addons.mozilla.org nötig. Das Manifest deklariert die Erweiterungs-ID `discogs-shipping-check@rine77.github.io`.

## Verhalten

- **DHL + Bestätigung:** Ein Dialog mit dem Titel „Versandmethode prüfen“ zeigt die gewählte(n) Versandmethode(n) und nur den Button **OK!**. Bestell- und Kassen-Buttons bleiben deaktiviert, bis er geklickt wurde.
- **Nicht-DHL:** Ein Dialog mit dem Titel „Bestellung gesperrt“ erscheint ohne OK-Button. Über **Schließen** lässt sich der Dialog ausblenden, um eine andere Versandmethode zu wählen; die Bestell-Buttons bleiben deaktiviert und die Bestellung gesperrt.
- **Unbekannt:** Ist keine Versandmethode erkennbar, bleibt die Bestellung ohne Dialog gesperrt.
- **Methodenwechsel:** Wird die Versandmethode nach einem OK! geändert, wird die Bestätigung ungültig und der passende Dialog erscheint erneut.
- `Esc`, Klick außerhalb des Dialogs und Tab-Fokuswechsel schließen den Dialog nicht.

Bestellbezogene Buttons werden über ihren Text erkannt, darunter `Jetzt bestellen und bezahlen`, `Zur Kasse`, `Place order`, `Submit order` und `Proceed to Checkout`. Sie werden deaktiviert und Klicks bzw. Formular-Submits zusätzlich abgefangen. Ein „Zur Kasse“-Link in einem Mini-Warenkorb auf einer Produktseite außerhalb des Checkouts bleibt unangetastet.

## Funktionsweise

- `content.js` enthält die Logik der Erweiterung. `manifest.json` injiziert sie auf `https://www.discogs.com/*`.
- Die Prüfung berücksichtigt sichtbare Auswahlfelder, Radiogruppen je Formular, ARIA-Auswahlen und beschriftete Versandtexte gemeinsam. Jeder erkannte Verkäuferbereich (`.seller`, `[data-seller-id]` oder `[data-seller-username]`) braucht eine Versandangabe. Eine fehlende Auswahl hält die Bestellung gesperrt.
- Nur bekannte DHL-Bezeichnungen wie `DHL Paket` oder `Standard - DHL - 8,00 €` lassen sich bestätigen. `Kein DHL`, `DHL oder Hermes` und unbekannte Zusätze bleiben gesperrt. Das kann auch echte DHL-Angebote mit ungewöhnlicher Beschriftung betreffen.
- Bei OK!, Bestellklick und Formularversand liest die Erweiterung die Auswahl erneut. Die Prüfung hängt von der Seitenstruktur und den Angaben des Verkäufers ab. Sie kann den tatsächlichen Versanddienst nicht garantieren.
- Der Checkout-Kontext ergibt sich aus URL/Titel (cart, checkout, Warenkorb, Kasse) oder einem finalen Bestellbutton.
- Während der Sperre werden Buttons mit `disabled`/`aria-disabled` markiert und optisch abgeschwächt; ein Capture-Listener auf Dokumentebene verhindert Klicks und Formular-Submits. Der ursprüngliche Button-Zustand wird wiederhergestellt, sobald eine erlaubte Bestellung freigegeben wird.

## Erkennungsannahmen und Fehlersuche

Discogs kann sein Seitenlayout ändern. Falls der Dialog nicht erscheint oder ein Bestell-/Kassen-Button nicht gesperrt wird:

- Prüfen, ob die Erweiterung aktiv ist und auf `chrome://extensions` neu geladen wurde.
- Warenkorb/Checkout öffnen, mit Rechtsklick auf die Versandmethode bzw. den Bestellbutton **Untersuchen** wählen und den HTML-Ausschnitt bereitstellen. Die Erkennung nutzt allgemeine Heuristiken und lässt sich schnell anpassen.

## Datenschutz

Die Erweiterung liest nur das DOM der aktuellen Seite. Sie sendet keine Daten, nutzt keinen Remote-Code und benötigt keine Host-Berechtigungen über den deklarierten Content-Script-Match hinaus.

## Tests

Die Tests laufen mit Python und Playwright (`chromium`):

```bash
pip install playwright
playwright install chromium
python test/run_tests.py
python test/test_extension.py
```

- `test/run_tests.py` führt das Content-Script gegen lokale Fixture-Seiten aus: DHL-Bestätigung, Sperre vor OK!, Sperre bei Hermes/GLS, gemischte Verkäufer, Radio-Gruppen, unbekannte Versandmethoden, deaktivierte Bestell-/Kassen-Buttons inklusive `Zur Kasse` als Button und Link, Klick-/Submit-Abfangen und kein Dialog außerhalb des Checkouts.
- `test/test_extension.py` lädt die entpackte Erweiterung in Chromium und prüft, dass das Manifest auf einer simulierten Discogs-Checkout-URL greift, der Dialog erscheint und der Bestellbutton gesperrt ist.
- `npx web-ext lint --source-dir . --ignore-files "test/**"` validiert das Manifest für Firefox (0 Fehler, 0 Warnungen).

## Dateien

- `manifest.json` — Manifest V3, Content-Script auf discogs.com
- `content.js` — Erkennung, blockierender Dialog, Gate für Bestellbuttons
- `icons/` — Erweiterungs-Icons
- `test/` — Fixtures und Playwright-Tests
