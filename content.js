/*
 * Discogs Shipping Check
 *
 * Läuft auf discogs.com. Im Checkout wird die Versandmethode geprüft:
 *  - Nur wenn alle erkannten Versandmethoden DHL sind, darf die Bestellung
 *    nach einem ausdrücklichen Klick auf "OK!" abgeschickt werden.
 *  - Bei jeder anderen (oder unbekannten) Versandmethode bleibt der
 *    Bestellbutton gesperrt; ein Klick oder Formular-Submit wird abgefangen.
 *  - Ändert sich die Versandmethode, wird eine frühere Bestätigung ungültig.
 */
(() => {
  'use strict';

  if (window.top !== window) return;
  if (window.__discogsShippingCheck) return;
  window.__discogsShippingCheck = true;

  const SHIPPING_WORD = /(shipping|versand|postage|delivery|lieferung|spedition|fracht|päckchen|paket|parcel|courier)/i;
  const SHIPPING_METHOD = /(shipping\s*(method|option|service)|delivery\s*(method|option)|postage\s*(method|option)|versand\s*(methode|art|option|service)|lieferart)/i;
  const CARRIER = /\b(dhl|hermes|dpd|gls|ups|fedex|tnt|postnl|usps|royal\s*mail|deutsche\s*post|swiss\s*post|colissimo|chronopost|evri|yodel|parcelforce|an\s*post|correos|bpost|postnord)\b/i;
  const ADDRESS_HINT = /(address|adresse|street|straße|city|stadt|zip|postal|country|land|state|region|email|phone|telefon|vorname|nachname|first\s*name|last\s*name)/i;
  const PLACEHOLDER = /^(select|choose|choose an option|bitte|please|wählen|wähle|--|\.{3}|shipping method|shipping option|versandmethode|versandart)$/i;
  const FINAL_ORDER_BUTTON = /(jetzt\s+bestellen|bestellen\s+und\s+bezahlen|bestellung\s+(aufgeben|absenden|abschließen)|place\s+(your\s+)?order|submit\s+(your\s+)?order|complete\s+(your\s+)?order)/i;
  const CHECKOUT_BUTTON = /(zur\s+kasse|weiter\s+zur\s+kasse|proceed\s+to\s+checkout)/i;
  const ORDER_BUTTON = new RegExp(`(?:${FINAL_ORDER_BUTTON.source})|(?:${CHECKOUT_BUTTON.source})`, 'i');
  const DHL = /\bdhl\b/i;

  const MODAL_ID = 'discogs-shipping-check-overlay';
  const BLOCKED_CLASS = 'discogs-shipping-check-blocked';

  let modal = null;
  let previousOverflow = '';

  let currentMethods = [];
  let currentSignature = '';
  let confirmedSignature = null;
  let dismissedBlockedSignature = null;

  let openMode = null;
  let openSignature = null;

  const blockedButtons = new WeakMap();
  let blockStyleInjected = false;

  function norm(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    return el.getClientRects().length > 0;
  }

  // ---------------------------------------------------------------------------
  // Versandmethode finden
  // ---------------------------------------------------------------------------

  function attrText(el) {
    const attrs = [
      el.getAttribute('name'),
      el.getAttribute('id'),
      el.getAttribute('aria-label'),
      el.getAttribute('data-testid'),
      el.getAttribute('data-qa'),
      el.getAttribute('data-test'),
      el.getAttribute('placeholder'),
      el.getAttribute('title'),
      typeof el.className === 'string' ? el.className : '',
    ];
    return norm(attrs.filter(Boolean).join(' '));
  }

  function labelText(el) {
    const parts = [];
    if (el.labels) {
      for (const label of el.labels) parts.push(norm(label.textContent));
    }
    const aria = el.getAttribute('aria-label');
    if (aria) parts.push(norm(aria));
    const labelledby = el.getAttribute('aria-labelledby');
    if (labelledby) {
      for (const id of labelledby.split(/\s+/)) {
        const node = document.getElementById(id);
        if (node) parts.push(norm(node.textContent));
      }
    }
    return norm(parts.join(' '));
  }

  function hasShippingLabel(text) {
    if (!text) return false;
    if (SHIPPING_METHOD.test(text)) return true;
    if (CARRIER.test(text)) return true;
    return SHIPPING_WORD.test(text) && !ADDRESS_HINT.test(text);
  }

  function isPlaceholder(text) {
    const t = norm(text);
    if (!t) return true;
    return PLACEHOLDER.test(t);
  }

  function isShippingSelect(sel) {
    if (hasShippingLabel(attrText(sel))) return true;
    if (hasShippingLabel(labelText(sel))) return true;

    const optionText = norm(Array.from(sel.options).map((o) => o.textContent).join(' '));
    if (optionText) {
      if (SHIPPING_METHOD.test(optionText)) return true;
      if (CARRIER.test(optionText)) return true;
    }

    const fieldset = sel.closest('fieldset');
    if (fieldset) {
      const legend = fieldset.querySelector('legend');
      if (legend && hasShippingLabel(norm(legend.textContent))) return true;
    }

    const selected = sel.options[sel.selectedIndex];
    if (selected) {
      const selectedText = norm(selected.textContent);
      if (SHIPPING_WORD.test(selectedText) && !ADDRESS_HINT.test(selectedText)) return true;
    }
    return false;
  }

  function isShippingRadioGroup(inputs) {
    const first = inputs[0];
    if (hasShippingLabel(attrText(first))) return true;
    if (hasShippingLabel(labelText(first))) return true;

    const fieldset = first.closest('fieldset');
    if (fieldset) {
      const legend = fieldset.querySelector('legend');
      if (legend && hasShippingLabel(norm(legend.textContent))) return true;
    }

    for (const input of inputs) {
      const text = labelText(input);
      if (SHIPPING_METHOD.test(text) || CARRIER.test(text)) return true;
      if (SHIPPING_WORD.test(text) && !ADDRESS_HINT.test(text)) return true;
    }
    return false;
  }

  function collectShippingMethods() {
    const result = [];
    const seen = new Set();

    const push = (text) => {
      const t = norm(text);
      if (isPlaceholder(t)) return;
      if (seen.has(t)) return;
      seen.add(t);
      result.push(t);
    };

    document.querySelectorAll('select').forEach((sel) => {
      if (!isShippingSelect(sel)) return;
      const option = sel.options[sel.selectedIndex];
      if (option) push(option.textContent || '');
    });

    const groups = new Map();
    document.querySelectorAll('input[type="radio"]').forEach((input) => {
      if (!input.name) return;
      if (!groups.has(input.name)) groups.set(input.name, []);
      groups.get(input.name).push(input);
    });
    for (const inputs of groups.values()) {
      if (!isShippingRadioGroup(inputs)) continue;
      const checked = inputs.find((input) => input.checked);
      if (!checked) continue;
      push(labelText(checked) || checked.value || '');
    }

    // Custom-Dropdowns / ARIA-Comboboxen
    document.querySelectorAll('[role="combobox"], [role="listbox"]').forEach((el) => {
      if (!hasShippingLabel(attrText(el) + ' ' + labelText(el))) return;
      const text = norm(el.innerText || el.textContent || '');
      if (text && text.length <= 300) push(text);
    });

    // Fallback, falls die Versandmethode als reiner Text neben einer
    // Überschrift/Beschriftung "Shipping method" steht.
    if (!result.length) {
      const nodes = document.querySelectorAll(
        'label, legend, dt, th, h1, h2, h3, h4, h5, h6, strong, b, span, div'
      );
      for (const el of nodes) {
        if (el.children.length > 0) continue;
        const own = norm(el.textContent);
        if (!SHIPPING_METHOD.test(own)) continue;
        const next = el.nextElementSibling;
        if (!next) continue;
        const text = norm(next.innerText || next.textContent || '');
        if (text && text.length <= 300) push(text);
      }
    }

    return result;
  }

  // ---------------------------------------------------------------------------
  // Bestellbutton finden und sperren
  // ---------------------------------------------------------------------------

  function orderButtonText(el) {
    return norm(
      (el.innerText || el.value || '') + ' ' + (el.getAttribute('aria-label') || '')
    );
  }

  function isOrderButton(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName;
    if (!['BUTTON', 'A', 'INPUT'].includes(tag) && el.getAttribute('role') !== 'button') {
      return false;
    }
    if (tag === 'INPUT' && !/^(submit|button|image)$/i.test(el.getAttribute('type') || '')) {
      return false;
    }
    if (!isVisible(el)) return false;
    return ORDER_BUTTON.test(orderButtonText(el));
  }

  function findOrderButtons(root = document) {
    const found = [];
    const seen = new Set();
    for (const el of root.querySelectorAll(
      'button, a, input[type="submit"], input[type="button"], input[type="image"], [role="button"]'
    )) {
      if (seen.has(el)) continue;
      seen.add(el);
      if (isOrderButton(el)) found.push(el);
    }
    return found;
  }

  function ensureBlockStyle() {
    if (blockStyleInjected) return;
    const style = document.createElement('style');
    style.id = 'discogs-shipping-check-style';
    style.textContent = `.${BLOCKED_CLASS}{opacity:.55 !important;cursor:not-allowed !important;}`;
    document.documentElement.appendChild(style);
    blockStyleInjected = true;
  }

  function blockOrderButtons() {
    ensureBlockStyle();
    for (const el of findOrderButtons()) {
      if (!blockedButtons.has(el)) {
        blockedButtons.set(el, { disabled: Boolean(el.disabled) });
      }
      if ((el.tagName === 'BUTTON' || el.tagName === 'INPUT') && 'disabled' in el) {
        el.disabled = true;
      }
      el.setAttribute('aria-disabled', 'true');
      el.classList.add(BLOCKED_CLASS);
      if (el.tagName === 'A') el.setAttribute('tabindex', '-1');
    }
  }

  function unblockOrderButtons() {
    for (const el of findOrderButtons()) {
      const info = blockedButtons.get(el);
      if (!info) continue;
      blockedButtons.delete(el);
      if ((el.tagName === 'BUTTON' || el.tagName === 'INPUT') && 'disabled' in el) {
        el.disabled = info.disabled;
      }
      el.removeAttribute('aria-disabled');
      el.classList.remove(BLOCKED_CLASS);
      if (el.tagName === 'A') el.removeAttribute('tabindex');
    }
  }

  function isCheckoutContext() {
    if (/(checkout|kasse|cart|warenkorb)/i.test(location.pathname)) return true;
    if (/(checkout|kasse|warenkorb)/i.test(document.title)) return true;
    return findOrderButtons().some((el) => FINAL_ORDER_BUTTON.test(orderButtonText(el)));
  }

  function orderState(methods) {
    if (!methods.length) return 'unknown';
    return methods.every((text) => DHL.test(text)) ? 'dhl' : 'blocked';
  }

  function orderAllowed() {
    return (
      currentMethods.length > 0 &&
      currentMethods.every((text) => DHL.test(text)) &&
      confirmedSignature === currentSignature
    );
  }

  // ---------------------------------------------------------------------------
  // Blockierender Dialog
  // ---------------------------------------------------------------------------

  function ensureModal() {
    if (modal) return modal;

    const host = document.createElement('div');
    host.id = MODAL_ID;
    host.setAttribute('role', 'presentation');
    host.style.display = 'none';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host { all: initial; }
        [hidden] { display: none !important; }
        .overlay {
          position: fixed;
          inset: 0;
          z-index: 2147483647;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 24px;
          box-sizing: border-box;
          background: rgba(0, 0, 0, 0.66);
          font-family: system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
          color: #1b1b1b;
        }
        .dialog {
          width: min(560px, 100%);
          max-height: calc(100vh - 48px);
          overflow: auto;
          background: #ffffff;
          border-radius: 14px;
          box-shadow: 0 20px 60px rgba(0, 0, 0, 0.35);
          padding: 28px;
          box-sizing: border-box;
        }
        .title {
          margin: 0 0 8px;
          font-size: 22px;
          font-weight: 700;
          line-height: 1.2;
        }
        .lead {
          margin: 0 0 18px;
          color: #555;
          font-size: 15px;
          line-height: 1.45;
        }
        .methods {
          display: flex;
          flex-direction: column;
          gap: 12px;
          margin: 0 0 22px;
        }
        .method {
          background: #f4f5f7;
          border: 1px solid #d9dce1;
          border-radius: 10px;
          padding: 14px 16px;
          font-size: 17px;
          font-weight: 600;
          line-height: 1.4;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
        }
        .method.blocked {
          background: #fdf1f1;
          border-color: #e1b7b7;
        }
        .ok {
          display: block;
          width: 100%;
          min-height: 52px;
          padding: 12px 18px;
          border: 0;
          border-radius: 10px;
          background: #1f7a3f;
          color: #ffffff;
          font-size: 20px;
          font-weight: 700;
          cursor: pointer;
        }
        .ok:hover { background: #186632; }
        .ok:focus-visible {
          outline: 3px solid #f0c419;
          outline-offset: 2px;
        }
        .close {
          display: block;
          width: 100%;
          min-height: 48px;
          padding: 10px 18px;
          border: 1px solid #a7abb2;
          border-radius: 10px;
          background: #ffffff;
          color: #1b1b1b;
          font-size: 17px;
          font-weight: 600;
          cursor: pointer;
        }
        .close:hover { background: #f4f5f7; }
        .close:focus-visible {
          outline: 3px solid #f0c419;
          outline-offset: 2px;
        }
      </style>
      <div class="overlay">
        <div class="dialog" role="dialog" aria-modal="true"
             aria-labelledby="discogs-shipping-check-title" tabindex="-1">
          <h2 class="title" id="discogs-shipping-check-title">Versandmethode prüfen</h2>
          <p class="lead" id="discogs-shipping-check-lead"></p>
          <div class="methods" id="discogs-shipping-check-methods"></div>
          <button type="button" class="ok" id="discogs-shipping-check-ok">OK!</button>
          <button type="button" class="close" id="discogs-shipping-check-close" hidden>Schließen</button>
        </div>
      </div>
    `;

    const okButton = root.getElementById('discogs-shipping-check-ok');
    const closeButton = root.getElementById('discogs-shipping-check-close');
    const overlay = root.querySelector('.overlay');

    okButton.addEventListener('click', acknowledge);
    closeButton.addEventListener('click', closeBlocked);
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) event.preventDefault();
    });
    root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' || event.key === 'Esc') {
        event.preventDefault();
        event.stopPropagation();
      }
      if (event.key === 'Tab') {
        event.preventDefault();
        primaryButton().focus();
      }
    }, true);

    document.addEventListener('focusin', (event) => {
      if (!modal || modal.host.style.display !== 'block') return;

      // Der Fokus kann im Light DOM (host) oder im Shadow DOM (Button)
      // ankommen. Beide Fälle dürfen keinen erneuten Fokus auslösen, sonst
      // entsteht eine Endlos-Rekursion (RangeError: Maximum call stack size).
      const insideModal =
        event.target === modal.host ||
        modal.host.contains(event.target) ||
        (event.composedPath && event.composedPath().includes(modal.host)) ||
        (modal.root && modal.root.contains(event.target));
      if (insideModal) return;

      // Liegt der Fokus bereits im Dialog, nicht noch einmal fokussieren.
      if (document.activeElement === modal.host) return;

      const button = primaryButton();
      if (button) button.focus({ preventScroll: true });
    }, true);

    document.documentElement.appendChild(host);
    modal = { host, root, okButton, closeButton };
    return modal;
  }

  function primaryButton() {
    if (!modal) return null;
    return openMode === 'blocked' ? modal.closeButton : modal.okButton;
  }

  function isModalOpen() {
    return Boolean(modal && modal.host.style.display === 'block');
  }

  function setModalMethods(methods, mode) {
    const container = modal.root.getElementById('discogs-shipping-check-methods');
    container.textContent = '';
    for (const text of methods) {
      const item = document.createElement('div');
      item.className = mode === 'blocked' ? 'method blocked' : 'method';
      item.textContent = text;
      container.appendChild(item);
    }
  }

  function showModal(mode, methods, signature) {
    ensureModal();

    const title = modal.root.getElementById('discogs-shipping-check-title');
    const lead = modal.root.getElementById('discogs-shipping-check-lead');

    if (mode === 'dhl') {
      title.textContent = 'Versandmethode prüfen';
      lead.textContent = 'Bitte prüfe, mit welcher Versandmethode der Verkäufer verschickt:';
      modal.okButton.hidden = false;
      modal.closeButton.hidden = true;
    } else {
      title.textContent = 'Bestellung gesperrt';
      lead.textContent =
        'Diese Versandmethode ist nicht DHL. Eine Bestellung ist gesperrt, solange die Erweiterung aktiv ist. Wähle eine DHL-Versandmethode, um bestellen zu können.';
      modal.okButton.hidden = true;
      modal.closeButton.hidden = false;
    }

    setModalMethods(methods, mode);
    openMode = mode;
    openSignature = signature;

    if (!isModalOpen()) {
      previousOverflow = document.documentElement.style.overflow;
      document.documentElement.style.overflow = 'hidden';
      modal.host.style.display = 'block';
    }
    primaryButton().focus({ preventScroll: true });
  }

  function hideModal() {
    if (isModalOpen()) {
      modal.host.style.display = 'none';
      document.documentElement.style.overflow = previousOverflow;
    }
    openMode = null;
    openSignature = null;
  }

  function acknowledge() {
    if (!isModalOpen() || openMode !== 'dhl') return;
    const signature = openSignature;
    hideModal();
    confirmedSignature = signature;
    unblockOrderButtons();
  }

  function closeBlocked() {
    if (!isModalOpen() || openMode !== 'blocked') return;
    dismissedBlockedSignature = openSignature;
    hideModal();
  }

  // ---------------------------------------------------------------------------
  // Scan und Durchsetzung
  // ---------------------------------------------------------------------------

  function scan() {
    if (!isCheckoutContext()) return;

    const methods = collectShippingMethods();
    const signature = methods.join('\n');

    if (signature !== currentSignature) {
      currentSignature = signature;
      currentMethods = methods;
      confirmedSignature = null;
      dismissedBlockedSignature = null;
    } else {
      currentMethods = methods;
    }

    const state = orderState(currentMethods);

    if (state === 'dhl' && confirmedSignature === currentSignature && currentSignature) {
      hideModal();
      unblockOrderButtons();
      return;
    }

    blockOrderButtons();

    if (state === 'unknown') {
      hideModal();
      return;
    }

    if (state === 'dhl') {
      if (openMode === 'dhl' && openSignature === signature) return;
      showModal('dhl', methods, signature);
      return;
    }

    // state === 'blocked'
    if (dismissedBlockedSignature === signature) return;
    if (openMode === 'blocked' && openSignature === signature) return;
    showModal('blocked', methods, signature);
  }

  function onDocumentClick(event) {
    if (event.target === (modal && modal.host)) return;
    if (!isCheckoutContext()) return;
    if (orderAllowed()) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const button = target.closest(
      'button, a, input[type="submit"], input[type="button"], input[type="image"], [role="button"]'
    );
    if (!button || !isOrderButton(button)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    scan();
  }

  function onDocumentSubmit(event) {
    if (!isCheckoutContext()) return;
    if (orderAllowed()) return;
    const form = event.target;
    if (!form || form.nodeType !== 1) return;
    const submitter = event.submitter;
    const isOrderForm =
      (submitter && isOrderButton(submitter)) ||
      findOrderButtons(form).length > 0;
    if (!isOrderForm) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    scan();
  }

  let scheduled = null;
  function scheduleScan() {
    if (scheduled) return;
    scheduled = setTimeout(() => {
      scheduled = null;
      scan();
    }, 150);
  }

  document.addEventListener('click', onDocumentClick, true);
  document.addEventListener('auxclick', onDocumentClick, true);
  document.addEventListener('submit', onDocumentSubmit, true);

  const observer = new MutationObserver(scheduleScan);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['aria-label', 'checked', 'selected', 'value', 'disabled', 'aria-disabled'],
  });
  document.addEventListener('change', scheduleScan, true);
  document.addEventListener('input', scheduleScan, true);

  scan();
  setInterval(scan, 1500);
})();
