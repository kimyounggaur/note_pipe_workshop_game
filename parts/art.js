// The catalog pairs the original GLB with an optimized copy of its render.
function artImage(id, alt = '', className = '', loading = 'lazy') {
  const asset = ART_CATALOG.find(item => item.id === id);
  if (!asset) return '';
  const escape = value => String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  return `<img class="remaster-art ${escape(className)}" src="${asset.art}" width="${asset.width}" height="${asset.height}" alt="${escape(alt)}" ${alt ? '' : 'aria-hidden="true"'} loading="${loading}" decoding="async">`;
}
function updateWorkshopArt() {
  const mascot = document.getElementById('workMascot');
  const mood = S.msg.tone === 'bad' || S.msg.tone === 'warn' ? 'bangul_curious'
    : S.phase === 'deliver' || S.msg.tone === 'good' ? 'bangul_joy'
    : S.phase === 'valve' && running() ? 'bangul_counting' : 'bangul';
  if (mascot && mascot.dataset.mood !== mood) {
    mascot.innerHTML = artImage(mood, '', 'work-mascot', 'eager');
    mascot.dataset.mood = mood;
  }
  const decor = document.getElementById('workshopDecor');
  if (decor) decor.hidden = S.screen !== 'work';
}
function installWorkshopArt() {
  for (const [id, name] of Object.entries({home:'home',openSettings:'settings'})) {
    const button = document.getElementById(id);
    if (button) button.innerHTML = icon(name);
  }
  const decor = document.getElementById('workshopDecor');
  if (decor) decor.innerHTML = artImage('workshop_concept', '', 'workshop-diorama', 'lazy');
}
