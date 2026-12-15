// Wires the pages to the settings in config.js: download buttons, the receiver's price and status, the cart and the checkout.
(function () {
  var cfg = window.OFFLINE_MAPS || {};
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  // ---- download buttons ----
  var live = !!cfg.windowsDownloadUrl;
  $$('[data-download]').forEach(function (a) {
    if (live) { a.href = cfg.windowsDownloadUrl; return; }
    a.setAttribute('aria-disabled', 'true'); a.removeAttribute('href'); a.textContent = 'Windows download coming soon';
  });
  $$('[data-download-note]').forEach(function (note) {
    if (!live) note.textContent = 'The download link goes live at launch. Windows 10 and 11.';
    else if (cfg.version) note.textContent = 'Version ' + cfg.version + ' for Windows 10 and 11. About 150 MB, plus the maps you choose.';
  });

  // ---- the receiver: price and status ----
  var price = parseFloat(cfg.receiverPrice);
  var hasPrice = isFinite(price) && price > 0;
  var onSale = !!cfg.receiverForSale && hasPrice && !!cfg.receiverCheckoutUrl;
  var money = function (n) { return '$' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };
  $$('[data-price]').forEach(function (el) { if (hasPrice) el.textContent = money(price); else el.classList.add('pending'); });
  $$('[data-receiver-status]').forEach(function (el) { if (onSale) { el.textContent = 'Now available'; el.classList.add('live'); } });
  $$('[data-receiver-note]').forEach(function (el) { if (onSale) el.textContent = cfg.receiverNote || ''; });

  // ---- the cart: a quantity kept in this browser only ----
  var KEY = 'goseek-cart'; var MAX = 10; var memory = 0;
  var getQty = function () {
    try { var n = parseInt(window.localStorage.getItem(KEY), 10); return isFinite(n) && n > 0 ? Math.min(n, MAX) : 0; } catch (e) { return memory; }
  };
  var setQty = function (n) {
    n = Math.max(0, Math.min(MAX, n | 0)); memory = n;
    try { if (n) window.localStorage.setItem(KEY, String(n)); else window.localStorage.removeItem(KEY); } catch (e) { /* kept in memory for this page */ }
    badge();
  };
  var badge = function () { var q = getQty(); $$('[data-cart-count]').forEach(function (b) { b.textContent = q; b.hidden = !q; }); };
  badge();

  // A plus and minus control around a number box. onChange gets the new number.
  var stepper = function (box, start, onChange) {
    var input = $('input', box);
    var set = function (n) { n = Math.max(1, Math.min(MAX, n | 0 || 1)); input.value = n; if (onChange) onChange(n); };
    input.value = start;
    $$('button', box).forEach(function (b) { b.addEventListener('click', function () { set((parseInt(input.value, 10) || 1) + parseInt(b.getAttribute('data-step'), 10)); }); });
    input.addEventListener('change', function () { set(parseInt(input.value, 10)); });
    return { value: function () { return Math.max(1, Math.min(MAX, parseInt(input.value, 10) || 1)); } };
  };

  // ---- shop page: pictures and Add to cart ----
  var gallery = $('[data-gallery]');
  if (gallery) {
    var stage = $('[data-stage]', gallery);
    $$('.thumbs button', gallery).forEach(function (b) {
      b.addEventListener('click', function () {
        stage.src = b.getAttribute('data-src'); stage.alt = b.getAttribute('data-alt');
        $$('.thumbs button', gallery).forEach(function (o) { o.setAttribute('aria-pressed', String(o === b)); });
      });
    });
  }
  var add = $('[data-add]');
  if (add) {
    var pick = stepper($('.buy [data-qty]'), 1);
    add.addEventListener('click', function () { setQty(getQty() + pick.value()); window.location.href = 'checkout'; });
  }

  // ---- checkout ----
  var co = $('[data-checkout]');
  if (co) {
    var line = $('[data-line]', co); var empty = $('[data-empty]', co); var pay = $('[data-pay]', co);
    var draw = function () {
      var q = getQty();
      line.hidden = !q; empty.hidden = !!q;
      $('[data-count]', co).textContent = q;
      var total = hasPrice && q ? money(price * q) : (q ? 'Announced at launch' : money(0));
      $('[data-line-total]', co).textContent = hasPrice ? money(price * q) : '';
      $('[data-subtotal]', co).textContent = total; $('[data-total]', co).textContent = total;
      if (onSale && q) { pay.href = cfg.receiverCheckoutUrl; pay.removeAttribute('aria-disabled'); pay.textContent = 'Continue to secure payment'; }
      else { pay.removeAttribute('href'); pay.setAttribute('aria-disabled', 'true'); pay.textContent = onSale ? 'Your cart is empty' : 'Payment opens at launch'; }
      $('[data-pay-note]', co).textContent = onSale ? 'You pay on the payment provider\'s secure page, where you confirm the quantity and your shipping address.' : 'Nothing is charged and nothing is sent from this page.';
    };
    var presale = $('[data-presale]'); if (presale) presale.hidden = onSale;
    stepper($('[data-qty]', line), getQty() || 1, function (n) { setQty(n); draw(); });
    $('[data-remove]', co).addEventListener('click', function () { setQty(0); draw(); });
    draw();
  }
})();
