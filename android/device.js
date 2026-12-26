(() => {
  'use strict';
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
