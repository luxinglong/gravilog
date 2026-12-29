resetWritingBaseline();
// initStartupMount opens the modal synchronously before waiting for storage.
const journalStartup = initStartupMount();
document.body.classList.remove('phone-starting');
journalStartup.then(() => window.dispatchEvent(new Event('gravilog-started')));
bindEditWindow();
// Skip drawing the welcome cover when the previous journal opens automatically.
const mountCover=new IntersectionObserver(entries=>{
  if(!entries.some(entry=>entry.isIntersecting))return;
  mountCover.disconnect();
  libraryArtwork.landscape(document.getElementById('mountScene'));
});
mountCover.observe(document.getElementById('mountScene'));
