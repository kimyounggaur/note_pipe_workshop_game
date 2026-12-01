// The 3D engine and selected model are requested only when the workshop is opened.
const Atelier = (() => {
  let active = null;
  let engineModule = null;
  let importAttempt = 0;
  const categories = {
    '01_buildings': '건물과 시설',
    '02_objects': '배관과 소품',
    '03_backgrounds': '공방 장면',
    '04_ui': '조작 버튼',
    '05_character': '방울 캐릭터'
  };
  const escape = value => String(value).replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[ch]);

  function close() {
    const state = active;
    if (!state) return;
    active = null;
    state.disposed = true;
    state.selection += 1;
    state.viewer?.dispose();
    state.panel?.classList.remove('atelier-panel');
    if (state.opener?.isConnected) {
      requestAnimationFrame(() => {
        if (!active && document.getElementById('overlay')?.hidden) {
          state.opener.focus({ preventScroll: true });
        }
      });
    }
  }

  function open(initialId = 'workshop_exterior') {
    const catalog = typeof ART_CATALOG === 'undefined' ? [] : ART_CATALOG;
    if (!catalog.length) return;
    const opener = document.activeElement;
    close();
    if (typeof audioEngine !== 'undefined') audioEngine.stop();
    const initial = catalog.find(item => item.id === initialId) || catalog[0];
    const groups = [...new Set(catalog.map(item => item.category))];
    const html = `<section class="atelier" aria-labelledby="atelier-title">
      <header class="atelier-header"><div><h2 id="atelier-title">공방 둘러보기</h2><p>물건을 돌려 보고 공방 구석구석 살펴봐요.</p></div><button type="button" class="second atelier-close" id="atelier-close" aria-label="공방 둘러보기 닫기">닫기</button></header>
      <div class="atelier-pickers"><label>종류<select id="atelier-category">${groups.map(key => `<option value="${escape(key)}"${key === initial.category ? ' selected' : ''}>${escape(categories[key] || key)}</option>`).join('')}</select></label><label>공방의 물건<select id="atelier-asset"></select></label></div>
      <div class="atelier-stage" id="atelier-stage"><img id="atelier-poster" alt="" decoding="async"><div id="atelier-canvas" class="atelier-canvas"></div></div>
      <p id="atelier-status" class="atelier-status" role="status" aria-live="polite">입체 공방을 준비하고 있어요.</p>
      <div class="atelier-tools" aria-label="입체 보기 조작"><button type="button" class="second" id="atelier-zoom-in" aria-label="확대">＋</button><button type="button" class="second" id="atelier-zoom-out" aria-label="축소">−</button><button type="button" class="second" id="atelier-reset">처음 시점</button></div>
      <p class="atelier-help">끌어서 회전 · 두 손가락으로 확대와 이동<br>키보드 방향키로 회전 · + / −로 확대와 축소</p>
    </section>`;
    showModal(html);
    const panel = document.getElementById('overlayContent');
    panel.classList.add('atelier-panel');
    const state = { opener, panel, disposed: false, selection: 0, viewer: null };
    active = state;
    const category = document.getElementById('atelier-category');
    const asset = document.getElementById('atelier-asset');
    const poster = document.getElementById('atelier-poster');
    const stage = document.getElementById('atelier-stage');
    const status = document.getElementById('atelier-status');
    const zoomButtons = ['atelier-zoom-in', 'atelier-zoom-out', 'atelier-reset'].map(id => document.getElementById(id));
    const stillActive = () => active === state && !state.disposed && panel.contains(stage);

    function listAssets(id) {
      const filtered = catalog.filter(item => item.category === category.value);
      asset.innerHTML = filtered.map(item => `<option value="${escape(item.id)}">${escape(item.name_ko)}</option>`).join('');
      asset.value = filtered.some(item => item.id === id) ? id : filtered[0].id;
    }

    async function selectAsset() {
      const item = catalog.find(record => record.id === asset.value);
      if (!item || !stillActive()) return;
      const selection = ++state.selection;
      poster.src = item.art;
      poster.alt = item.name_ko;
      poster.hidden = false;
      stage.classList.remove('has-model');
      zoomButtons.forEach(button => button.disabled = true);
      status.textContent = `${item.name_ko}의 입체 모델을 열고 있어요.`;
      try {
        if (!engineModule) {
          const moduleUrl = './assets/vendor/atelier-viewer.js' + (importAttempt ? '?retry=' + importAttempt : '');
          engineModule = import(moduleUrl).catch(error => {
            engineModule = null;
            importAttempt += 1;
            throw error;
          });
        }
        const module = await engineModule;
        if (!stillActive() || state.selection !== selection) return;
        if (!state.viewer) {
          state.viewer = module.createAtelierView(document.getElementById('atelier-canvas'), {
            onUnavailable() {
              if (!stillActive()) return;
              poster.hidden = false;
              stage.classList.remove('has-model');
              zoomButtons.forEach(button => button.disabled = true);
              status.textContent = '이미지로 둘러보고 있어요. 다른 물건도 골라 보세요.';
            }
          });
        }
        const loaded = await state.viewer.load(item.model, item.id, item.name_ko);
        if (!loaded || !stillActive() || state.selection !== selection) return;
        poster.hidden = true;
        stage.classList.add('has-model');
        zoomButtons.forEach(button => button.disabled = false);
        status.textContent = item.name_ko;
      } catch (error) {
        if (!stillActive() || state.selection !== selection) return;
        poster.hidden = false;
        status.textContent = '이 기기에서는 이미지로 둘러볼 수 있어요.';
      }
    }

    document.getElementById('atelier-close').onclick = () => closeModal();
    document.getElementById('atelier-zoom-in').onclick = () => state.viewer?.zoom(1.2);
    document.getElementById('atelier-zoom-out').onclick = () => state.viewer?.zoom(1 / 1.2);
    document.getElementById('atelier-reset').onclick = () => state.viewer?.reset();
    category.onchange = () => { listAssets(); selectAsset(); };
    asset.onchange = selectAsset;
    listAssets(initial.id);
    selectAsset();
  }

  document.addEventListener('atelier-close', close);
  return { open, close };
})();

function openAtelier(initialId) { Atelier.open(initialId); }
