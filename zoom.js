/**
 * SVG 縮放／平移：滑鼠滾輪縮放、拖曳平移、雙擊重設，並提供按鈕
 */
(function (root) {
  'use strict';

  function attachZoom(svg, toolbar) {
    let base = null; // 原始 viewBox [x, y, w, h]
    let vb = null;

    const apply = () => svg.setAttribute('viewBox', vb.join(' '));
    const reset = () => { if (base) { vb = [...base]; apply(); } };

    function zoomAt(factor, cx, cy) {
      if (!vb) return;
      const [x, y, w, h] = vb;
      const nw = Math.min(Math.max(w * factor, base[2] / 40), base[2] * 4);
      const k = nw / w;
      vb = [cx - (cx - x) * k, cy - (cy - y) * k, w * k, h * k];
      apply();
    }

    function toSvg(evt) {
      const r = svg.getBoundingClientRect();
      const [x, y, w, h] = vb;
      // preserveAspectRatio = xMidYMid meet
      const s = Math.min(r.width / w, r.height / h);
      const ox = (r.width - w * s) / 2, oy = (r.height - h * s) / 2;
      return [x + (evt.clientX - r.left - ox) / s, y + (evt.clientY - r.top - oy) / s, s];
    }

    svg.addEventListener('wheel', (e) => {
      if (!vb) return;
      e.preventDefault();
      const [cx, cy] = toSvg(e);
      zoomAt(e.deltaY > 0 ? 1.15 : 1 / 1.15, cx, cy);
    }, { passive: false });

    let drag = null;
    svg.addEventListener('pointerdown', (e) => {
      if (!vb) return;
      drag = { x: e.clientX, y: e.clientY, vb: [...vb], s: toSvg(e)[2] };
      svg.setPointerCapture(e.pointerId);
      svg.classList.add('dragging');
    });
    svg.addEventListener('pointermove', (e) => {
      if (!drag) return;
      vb = [drag.vb[0] - (e.clientX - drag.x) / drag.s, drag.vb[1] - (e.clientY - drag.y) / drag.s, drag.vb[2], drag.vb[3]];
      apply();
    });
    const end = () => { drag = null; svg.classList.remove('dragging'); };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('dblclick', reset);

    if (toolbar) {
      const btn = (label, title, fn) => {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = label; b.title = title; b.className = 'zbtn';
        b.addEventListener('click', fn);
        toolbar.appendChild(b);
      };
      const center = () => [vb[0] + vb[2] / 2, vb[1] + vb[3] / 2];
      btn('＋', '放大', () => vb && zoomAt(1 / 1.3, ...center()));
      btn('－', '縮小', () => vb && zoomAt(1.3, ...center()));
      btn('⟲', '重設', reset);
      btn('⛶', '全螢幕', () => {
        const box = svg.closest('.zoombox');
        if (document.fullscreenElement) document.exitFullscreen();
        else if (box && box.requestFullscreen) box.requestFullscreen();
      });
    }

    return {
      /** 繪圖內容更新後設定新的原始 viewBox；保留使用者縮放比例則傳 keep = true */
      setBase(x, y, w, h) {
        const nb = [x, y, w, h];
        const same = base && base.every((v, i) => Math.abs(v - nb[i]) < 1e-6);
        base = nb;
        if (!same || !vb) vb = [...base];
        apply();
      },
      reset,
    };
  }

  root.FormworkZoom = { attachZoom };
})(typeof self !== 'undefined' ? self : this);
