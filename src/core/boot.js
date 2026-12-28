resetWritingBaseline();
initStartupMount().then(() => window.dispatchEvent(new Event('gravilog-started')));
bindEditWindow();
// Skip drawing the welcome cover when the previous journal opens automatically.
const mountCover=new IntersectionObserver(entries=>{
  if(!entries.some(entry=>entry.isIntersecting))return;
  mountCover.disconnect();
  libraryArtwork.landscape(document.getElementById('mountScene'));
});
mountCover.observe(document.getElementById('mountScene'));
