// Wire the download and receiver buttons to the links in config.js.
(function () {
  var cfg = window.OFFLINE_MAPS || {};
  var live = !!cfg.windowsDownloadUrl;
  document.querySelectorAll('[data-download]').forEach(function (a) {
    if (live) { a.href = cfg.windowsDownloadUrl; return; }
    a.setAttribute('aria-disabled', 'true'); a.removeAttribute('href'); a.textContent = 'Windows download coming soon';
  });
  document.querySelectorAll('[data-download-note]').forEach(function (note) {
    if (!live) note.textContent = 'The download link goes live at launch. Windows 10 and 11.';
    else if (cfg.version) note.textContent = 'Version ' + cfg.version + ' for Windows 10 and 11. About 150 MB, plus the maps you choose.';
  });
  // The GPS receiver: the button says Coming soon until a store link is set in config.js.
  var buy = document.querySelector('[data-receiver]');
  if (buy && cfg.receiverBuyUrl) {
    buy.href = cfg.receiverBuyUrl; buy.removeAttribute('aria-disabled'); buy.textContent = 'Buy now';
    var n = document.querySelector('[data-receiver-note]'); if (n) n.textContent = cfg.receiverNote || '';
    var k = document.querySelector('#receiver .kicker'); if (k) k.textContent = 'Now available';
  } else if (buy) { buy.removeAttribute('href'); }
})();
