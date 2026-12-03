// ---------- Building outline from a screenshot ----------
// Turn a screenshot or photo (an aerial map, a façade photo, a floor plan) into a clean building outline
// (Sobel edge detection), then drop labelled component markers on it (main entrance, controller, relay
// cabinet, wind/sun/rain/temperature sensors, service switch). Save the result as an image on the location
// or work order. Pure canvas — no external libraries, works offline.

const OUTLINE_LEGEND = [
  ['Main entrance', '#1f7a3d'], ['Controller (automaat)', '#b5341d'], ['Relay cabinet (RK)', '#c77f12'],
  ['Wind sensor', '#1f5fb5'], ['Sun cells', '#d4a017'], ['Rain sensor', '#2a9bd6'],
  ['Temperature', '#8e44ad'], ['Service switch', '#444'], ['Roof access', '#555'], ['Other', '#2f6f4f']
];
const MAX_DIM = 1600; // cap working resolution

function buildingOutlineTool({ title = 'Building outline', onSave } = {}) {
  const markers = []; // {xPct,yPct,label,color,n}
  let active = null; // currently selected legend label
  let haveImage = false;
  const src = document.createElement('canvas'); // original (scaled) image
  const out = document.createElement('canvas'); // processed outline shown to the user

  const legendHtml = OUTLINE_LEGEND.map(([label, color], i) =>
    `<button type="button" class="ol-chip" data-lg="${i}" style="--c:${color}"><span class="ol-dot"></span>${esc(tr(label))}</button>`).join('');

  const m = modal({
    title: tr(title), wide: true, className: 'ol-modal',
    body: `<div class="ol-wrap">
      <div class="ol-stage" id="olStage">
        <div class="ol-drop" id="olDrop">🏢<div><b>${tr('Drop a screenshot or photo here')}</b></div>
          <div class="small muted">${tr('an aerial map, a façade photo or a floor plan — or click to choose, or paste with Ctrl+V')}</div>
          <input type="file" id="olFile" accept="image/*" class="hidden"></div>
        <div class="ol-canvas-wrap hidden" id="olCanvasWrap">
          <canvas id="olCanvas"></canvas>
          <div class="ol-pins" id="olPins"></div>
        </div>
      </div>
      <div class="ol-side">
        <div class="ol-controls hidden" id="olCtl">
          <label class="f"><span>${tr('Outline detail')}</span><input type="range" id="olDetail" min="1" max="100" value="55"></label>
          <label class="f"><span>${tr('Line thickness')}</span><input type="range" id="olThick" min="1" max="3" value="1" step="1"></label>
          <label class="check"><input type="checkbox" id="olOrig"> ${tr('Show original photo faintly behind')}</label>
          <div class="muted small" style="margin:6px 0">${tr('Pick a label, then click the drawing to place it. Click a pin to remove it, drag to move.')}</div>
          <div class="ol-legend" id="olLegend">${legendHtml}</div>
          <div class="flex" style="margin-top:8px;gap:6px"><button class="btn sm" id="olUndo">↶ ${tr('Remove last')}</button><button class="btn sm" id="olClearPins">${tr('Clear labels')}</button><button class="btn sm" id="olReplace">${tr('New image')}</button></div>
        </div>
      </div></div>`,
    buttons: [{ label: tr('Cancel') },
      { label: '🖼 ' + tr('Save to location'), cls: 'primary', id: 'olSaveBtn', onClick: async (close) => {
        if (!haveImage) throw new Error(tr('Add a screenshot first'));
        const blob = await exportPng();
        if (onSave) await onSave(blob);
        close();
      } },
      { label: '⬇ ' + tr('Download'), onClick: async () => {
        if (!haveImage) throw new Error(tr('Add a screenshot first'));
        const blob = await exportPng();
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'building-outline.png'; a.click();
      } }]
  });

  const el = m.el;
  const drop = $('#olDrop', el), fileInput = $('#olFile', el), wrap = $('#olCanvasWrap', el), pinsEl = $('#olPins', el), ctl = $('#olCtl', el);
  const detailR = $('#olDetail', el), thickR = $('#olThick', el), origCb = $('#olOrig', el);

  // ---- load an image ----
  function loadImage(file) {
    if (!file || !/^image\//.test(file.type)) { toast(tr('Please choose an image file'), 'error'); return; }
    const img = new Image();
    img.onload = () => {
      let w = img.naturalWidth, h = img.naturalHeight;
      const scale = Math.min(1, MAX_DIM / Math.max(w, h));
      w = Math.round(w * scale); h = Math.round(h * scale);
      src.width = w; src.height = h; src.getContext('2d').drawImage(img, 0, 0, w, h);
      out.width = w; out.height = h;
      $('#olCanvas', el).width = w; $('#olCanvas', el).height = h;
      haveImage = true; markers.length = 0;
      drop.classList.add('hidden'); wrap.classList.remove('hidden'); ctl.classList.remove('hidden');
      render(); renderPins();
    };
    img.onerror = () => toast(tr('Could not read that image'), 'error');
    img.src = URL.createObjectURL(file);
  }
  drop.onclick = () => fileInput.click();
  fileInput.onchange = () => fileInput.files[0] && loadImage(fileInput.files[0]);
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); loadImage(e.dataTransfer.files[0]); };
  const onPaste = (e) => { if (!el.isConnected) { document.removeEventListener('paste', onPaste); return; } const it = [...(e.clipboardData?.items || [])].find((i) => /^image\//.test(i.type)); if (it) { loadImage(it.getAsFile()); e.preventDefault(); } };
  document.addEventListener('paste', onPaste);
  $('#olReplace', el).onclick = () => { haveImage = false; wrap.classList.add('hidden'); ctl.classList.add('hidden'); drop.classList.remove('hidden'); fileInput.value = ''; };

  // ---- edge detection (Sobel) ----
  function render() {
    if (!haveImage) return;
    const w = src.width, h = src.height;
    const sctx = src.getContext('2d'), dctx = out.getContext('2d');
    const sd = sctx.getImageData(0, 0, w, h).data;
    const gray = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) gray[i] = 0.299 * sd[i * 4] + 0.587 * sd[i * 4 + 1] + 0.114 * sd[i * 4 + 2];
    // detail slider (1..100) -> threshold (high threshold = fewer lines)
    const threshold = 25 + (100 - Number(detailR.value)) * 4.2;
    const edge = new Uint8Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const g = (xx, yy) => gray[yy * w + xx];
      const gx = -g(x - 1, y - 1) - 2 * g(x - 1, y) - g(x - 1, y + 1) + g(x + 1, y - 1) + 2 * g(x + 1, y) + g(x + 1, y + 1);
      const gy = -g(x - 1, y - 1) - 2 * g(x, y - 1) - g(x + 1, y - 1) + g(x - 1, y + 1) + 2 * g(x, y + 1) + g(x + 1, y + 1);
      if (Math.sqrt(gx * gx + gy * gy) > threshold) edge[y * w + x] = 1;
    }
    const thick = Number(thickR.value);
    const outImg = dctx.createImageData(w, h); const o = outImg.data;
    const showOrig = origCb.checked;
    const isEdge = (x, y) => {
      if (edge[y * w + x]) return true;
      if (thick > 1) for (let dy = -(thick - 1); dy <= thick - 1; dy++) for (let dx = -(thick - 1); dx <= thick - 1; dx++) {
        const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < w && ny < h && edge[ny * w + nx]) return true;
      }
      return false;
    };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      if (isEdge(x, y)) { o[p] = o[p + 1] = o[p + 2] = 25; o[p + 3] = 255; }
      else if (showOrig) { const q = p; o[p] = 255 - (255 - sd[q]) * 0.18; o[p + 1] = 255 - (255 - sd[q + 1]) * 0.18; o[p + 2] = 255 - (255 - sd[q + 2]) * 0.18; o[p + 3] = 255; }
      else { o[p] = o[p + 1] = o[p + 2] = 255; o[p + 3] = 255; }
    }
    dctx.putImageData(outImg, 0, 0);
    $('#olCanvas', el).getContext('2d').putImageData(outImg, 0, 0);
  }
  const reRender = debounce(render, 120);
  detailR.oninput = reRender; thickR.oninput = reRender; origCb.onchange = render;

  // ---- legend selection ----
  $$('.ol-chip', el).forEach((c) => c.onclick = () => {
    const i = Number(c.dataset.lg); const chosen = OUTLINE_LEGEND[i][0];
    active = active === chosen ? null : chosen;
    $$('.ol-chip', el).forEach((x) => x.classList.toggle('on', x === c && active));
  });

  // ---- placing / moving / removing pins ----
  const canvasEl = $('#olCanvas', el);
  canvasEl.onclick = (e) => {
    if (!active) { toast(tr('Pick a label on the right first'), 'error'); return; }
    const r = canvasEl.getBoundingClientRect();
    const xPct = (e.clientX - r.left) / r.width, yPct = (e.clientY - r.top) / r.height;
    const color = (OUTLINE_LEGEND.find(([l]) => l === active) || [])[1] || '#2f6f4f';
    markers.push({ xPct, yPct, label: active, color, n: markers.length + 1 });
    renderPins();
  };
  function renderPins() {
    pinsEl.innerHTML = markers.map((mk, i) => `<div class="ol-pin" data-i="${i}" style="left:${(mk.xPct * 100).toFixed(2)}%;top:${(mk.yPct * 100).toFixed(2)}%;--c:${mk.color}"><span class="ol-pin-n">${mk.n}</span><span class="ol-pin-l">${esc(tr(mk.label))}</span></div>`).join('');
    $$('.ol-pin', pinsEl).forEach((pin) => {
      const i = Number(pin.dataset.i);
      let moved = false;
      pin.onpointerdown = (e) => {
        e.preventDefault(); e.stopPropagation(); moved = false; pin.setPointerCapture(e.pointerId);
        const r = canvasEl.getBoundingClientRect();
        pin.onpointermove = (ev) => { moved = true; markers[i].xPct = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)); markers[i].yPct = Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)); pin.style.left = (markers[i].xPct * 100) + '%'; pin.style.top = (markers[i].yPct * 100) + '%'; };
      };
      pin.onpointerup = (e) => { pin.onpointermove = null; try { pin.releasePointerCapture(e.pointerId); } catch {} if (!moved) { markers.splice(i, 1); markers.forEach((mk, j) => (mk.n = j + 1)); renderPins(); } };
    });
  }
  $('#olUndo', el).onclick = () => { markers.pop(); markers.forEach((mk, j) => (mk.n = j + 1)); renderPins(); };
  $('#olClearPins', el).onclick = () => { markers.length = 0; renderPins(); };

  // ---- export composited PNG (outline + pins + a small legend) ----
  function exportPng() {
    const w = out.width, h = out.height;
    const legendUsed = [...new Set(markers.map((mk) => mk.label))];
    const legendH = legendUsed.length ? 26 + legendUsed.length * 22 : 0;
    const c = document.createElement('canvas'); c.width = w; c.height = h + legendH;
    const cx = c.getContext('2d');
    cx.fillStyle = '#fff'; cx.fillRect(0, 0, c.width, c.height);
    cx.drawImage(out, 0, 0);
    const R = Math.max(12, Math.round(w / 90));
    cx.font = `bold ${Math.round(R * 1.1)}px system-ui, sans-serif`; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    for (const mk of markers) {
      const x = mk.xPct * w, y = mk.yPct * h;
      cx.beginPath(); cx.arc(x, y, R, 0, 7); cx.fillStyle = mk.color; cx.fill();
      cx.lineWidth = 2; cx.strokeStyle = '#fff'; cx.stroke();
      cx.fillStyle = '#fff'; cx.fillText(String(mk.n), x, y + 1);
    }
    if (legendH) {
      cx.textAlign = 'left'; cx.fillStyle = '#111'; cx.font = `bold ${Math.round(R)}px system-ui, sans-serif`;
      cx.fillText(tr('Legend'), 12, h + 16);
      cx.font = `${Math.round(R * 0.95)}px system-ui, sans-serif`;
      legendUsed.forEach((label, i) => {
        const yy = h + 26 + i * 22 + 10;
        const first = markers.find((mk) => mk.label === label);
        cx.beginPath(); cx.arc(20, yy, 9, 0, 7); cx.fillStyle = first.color; cx.fill();
        cx.fillStyle = '#fff'; cx.textAlign = 'center'; cx.font = 'bold 11px system-ui'; cx.fillText(markers.filter((mk) => mk.label === label).map((mk) => mk.n).join(','), 20, yy + 1);
        cx.textAlign = 'left'; cx.fillStyle = '#111'; cx.font = `${Math.round(R * 0.95)}px system-ui, sans-serif`; cx.fillText(tr(label), 36, yy);
      });
    }
    return new Promise((res) => c.toBlob((b) => res(b), 'image/png'));
  }
}
