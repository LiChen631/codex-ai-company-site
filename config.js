/* Codex AI Company - GitHub Pages static shell.
 * Only loopback API bases are accepted; the public site never embeds a remote backend.
 */
(function () {
  var fallback = 'http://127.0.0.1:4311';
  var api = fallback;
  try {
    var override = new URLSearchParams(window.location.search).get('api');
    if (override && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(override)) {
      api = override.replace(/\/+$/, '');
    }
  } catch (error) {
    api = fallback;
  }
  window.COMPANY_API = api;
})();
