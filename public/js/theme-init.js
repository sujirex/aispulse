/* Runs before first paint (blocking, in <head>) so the saved theme never flashes. */
(function () {
  var t = null; try { t = localStorage.getItem('aispulse-theme'); } catch (e) {}
  if (t !== 'light' && t !== 'dark') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
})();
