/*
 * Discogs Shipping Check
 *
 * Läuft auf discogs.com. Sobald im Checkout eine Versandmethode angezeigt wird,
 * erscheint ein blockierender Dialog mit dem vollständigen Text der
 * Versandmethode. Der Dialog lässt sich nur über den Button "OK!" schließen.
 * Wird die Versandmethode geändert, erscheint der Dialog erneut.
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
  const CHECKOUT_HINT = /(place\s*order|place\s*an\s*order|submit\s*order|order\s*now|pay\s*now|buy\s*now|jetzt\s*kaufen|bestellung\s*aufgeben|zahlungspflichtig|kostenpflichtig)/i;

  const MODAL_ID = 'discogs-shipping-check-overlay';

  let modal = null;
  let lastSignature = null;
  let openSignature = null;
  let previousOverflow = '';

  function norm(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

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

  function hasCheckoutButton() {
    const candidates = document.querySelectorAll(
      'button, a[role="button"], input[type="submit"], input[type="button"]'
    );
    for (const el of candidates) {
      if (el.offsetParent === null) continue;
      const text = norm(
        (el.innerText || el.value || '') + ' ' + (el.getAttribute('aria-label') || '')
      );
      if (CHECKOUT_HINT.test(text)) return true;
    }
    return false;
  }

  function isCheckoutContext() {
    if (/(checkout|kasse|cart|warenkorb)/i.test(location.pathname)) return true;
    if (/(checkout|kasse|warenkorb)/i.test(document.title)) return true;
    return hasCheckoutButton();
  }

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
      </style>
      <div class="overlay">
        <div class="dialog" role="dialog" aria-modal="true"
             aria-labelledby="discogs-shipping-check-title" tabindex="-1">
          <h2 class="title" id="discogs-shipping-check-title">Versandmethode prüfen</h2>
          <p class="lead">Bitte prüfe, mit welcher Versandmethode der Verkäufer verschickt:</p>
          <div class="methods" id="discogs-shipping-check-methods"></div>
          <button type="button" class="ok" id="discogs-shipping-check-ok">OK!</button>
        </div>
      </div>
    `;

    const okButton = root.getElementById('discogs-shipping-check-ok');
    const overlay = root.querySelector('.overlay');

    okButton.addEventListener('click', acknowledge);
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
        okButton.focus();
      }
    }, true);

    document.addEventListener('focusin', (event) => {
      if (!modal || modal.host.style.display !== 'block') return;
      if (!modal.host.contains(event.target)) {
        modal.okButton.focus({ preventScroll: true });
      }
    }, true);

    document.documentElement.appendChild(host);
    modal = { host, root, okButton };
    return modal;
  }

  function isModalOpen() {
    return Boolean(modal && modal.host.style.display === 'block');
  }

  function setModalMethods(methods) {
    const container = modal.root.getElementById('discogs-shipping-check-methods');
    container.textContent = '';
    for (const text of methods) {
      const item = document.createElement('div');
      item.className = 'method';
      item.textContent = text;
      container.appendChild(item);
    }
  }

  function showModal(methods, signature) {
    ensureModal();
    setModalMethods(methods);
    openSignature = signature;
    if (!isModalOpen()) {
      previousOverflow = document.documentElement.style.overflow;
      document.documentElement.style.overflow = 'hidden';
      modal.host.style.display = 'block';
      modal.okButton.focus({ preventScroll: true });
    }
  }

  function acknowledge() {
    if (!isModalOpen()) return;
    modal.host.style.display = 'none';
    document.documentElement.style.overflow = previousOverflow;
    lastSignature = openSignature;
    openSignature = null;
  }

  function scan() {
    if (!isCheckoutContext()) return;

    const methods = collectShippingMethods();
    if (!methods.length) return;

    const signature = methods.join('\n');

    if (openSignature !== null) {
      if (signature !== openSignature) {
        setModalMethods(methods);
        openSignature = signature;
      }
      return;
    }

    if (signature === lastSignature) return;
    showModal(methods, signature);
  }

  let scheduled = null;
  function scheduleScan() {
    if (scheduled) return;
    scheduled = setTimeout(() => {
      scheduled = null;
      scan();
    }, 150);
  }

  const observer = new MutationObserver(scheduleScan);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['aria-label', 'checked', 'selected', 'value'],
  });
  document.addEventListener('change', scheduleScan, true);
  document.addEventListener('input', scheduleScan, true);

  scan();
  setInterval(scan, 1500);
})();
