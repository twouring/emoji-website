// The public space and pricing pages use native details for area descriptions.
(function () {
  'use strict';
  const lang = document.documentElement.lang.split('-')[0];
  document.querySelectorAll('details.stay-zone-details').forEach(details => {
    const host = details.querySelector('[data-stay-floor]');
    if (!host) return;
    function showPhotos() {
      if (details.open) window.StayAreaGallery?.mount(host, Number(host.dataset.stayFloor), lang);
    }
    details.addEventListener('toggle', showPhotos);
    showPhotos();
  });
})();
