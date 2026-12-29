// This isolated preload belongs to the approval card, never to the drawing page.
const { ipcRenderer } = require('electron');
window.addEventListener('DOMContentLoaded', () => {
  const send = choice => ipcRenderer.send('agent:consent', choice);
  const card = document.querySelector('main');
  const resize = () => {
    const bounds=card.getBoundingClientRect();
    if(bounds.width>0)ipcRenderer.send('agent:card-height',Math.ceil(bounds.height),Math.round(bounds.width));
  };
  ipcRenderer.on('agent:layout',resize);
  new ResizeObserver(resize).observe(card);
  resize();
  for (const button of document.querySelectorAll('button[data-consent]')) {
    button.addEventListener('click', event => {
      if (event.isTrusted) send(button.dataset.consent);
    });
  }
  window.addEventListener('keydown', event => {
    if (event.isTrusted && event.key === 'Escape') send('deny');
  });
  const clock = document.querySelector('time');
  if (clock) {
    const deadline = Date.now()+60000;
    setInterval(() => {
      clock.textContent = Math.max(0,Math.ceil((deadline-Date.now())/1000))+' s';
    },1000);
  }
});
