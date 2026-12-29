(() => {
  'use strict';
  // Watch only the main tab bar. Nested tabs, taps on the current tab and
  // the bottom navigation should leave the game scroll position alone.
  document.addEventListener('DOMContentLoaded', () => {
    const bar = document.querySelector('#mainTabs > nav.tabs');
    if (!bar) return;
    const selected = () => bar.querySelector('li.micon > [aria-selected="true"]');
    let previous = selected();
    new MutationObserver(() => {
      const tab = selected();
      if (!tab || tab === previous) return;
      previous = tab;
      const panel = document.getElementById(tab.getAttribute('aria-controls'));
      if (!panel || !document.querySelector('#main.mobile-panel-game')) return;

      // Split view scrolls the shared container. Full-height tabs scroll
      // their own sections, which stay mounted when preloading is enabled.
      panel.parentElement.scrollTop = 0;
      panel.querySelectorAll('.resTabs > section, .govTabs2 > section').forEach(section => {
        section.scrollTop = 0;
      });
    }).observe(bar, {subtree:true, attributes:true, attributeFilter:['aria-selected']});
  });

  window.exportDocument = function() {
    const data = window.exportGame();
    if (data.startsWith('Export is not available')) {alert(data); return;}
    window.DeviceSave.save(data);
  };
  window.readDocument = function(text) {
    if (!text || !text.trim()) {alert('This file is empty.');return;}
    const field = document.querySelector('#importExport textarea, textarea#importExport');
    if (!field) {alert('Open Import / Export in Settings and try again.');return;}
    field.value = text.trim();
    field.dispatchEvent(new Event('input',{bubbles:true}));
    if(confirm('Replace this beta save with the selected file? Your original file will stay unchanged.')) {
      window.importGame(text.trim());
    }
  };
  document.addEventListener('click', e => {
    const button=e.target.closest('button');
    if (!button) return;
    if (button.id==='localImport') window.DeviceSave.open();
    if (button.id==='aboutAndroid') window.DeviceSave.about();
  });
})();
