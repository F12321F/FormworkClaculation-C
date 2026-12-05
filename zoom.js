/**
 * SVG 縮放／平移：點兩下啟用後，滾輪／兩指縮放、拖曳平移，並提供按鈕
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

    // 預設鎖定；點兩下（滑鼠雙擊或手指連點兩下）啟用縮放／平移，再點兩下或點圖外解除
    const box = svg.closest('.zoombox') || svg.parentElement;
    let active = false;
    const hint = document.createElement('div');
    hint.className = 'zhint';
    box.appendChild(hint);
    function setActive(v) {
      active = v;
      box.classList.toggle('zactive', v);
      hint.textContent = v ? '縮放中：滾輪／兩指縮放、拖曳移動，點兩下結束' : '點兩下圖面以縮放、移動';
      if (!v) { pts.clear(); drag = null; pinch = null; svg.classList.remove('dragging'); }
    }

    svg.addEventListener('wheel', (e) => {
      if (!vb || !active) return;
      e.preventDefault();
      const [cx, cy] = toSvg(e);
      zoomAt(e.deltaY > 0 ? 1.15 : 1 / 1.15, cx, cy);
    }, { passive: false });

    const pts = new Map(); // pointerId -> {x, y}
    let drag = null, pinch = null, lastTap = { t: 0, x: 0, y: 0 };
    const mid = () => { const a = [...pts.values()]; return { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2, d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) }; };

    svg.addEventListener('pointerdown', (e) => {
      if (!vb) return;
      // 連點兩下判斷
      const now = Date.now();
      if (pts.size === 0 && now - lastTap.t < 350 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
        lastTap.t = 0;
        setActive(!active);
        e.preventDefault();
        return;
      }
      lastTap = { t: now, x: e.clientX, y: e.clientY };
      if (!active) return;
      e.preventDefault();
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { svg.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
      if (pts.size === 1) {
        drag = { x: e.clientX, y: e.clientY, vb: [...vb], s: toSvg(e)[2] };
        svg.classList.add('dragging');
      } else if (pts.size === 2) {
        drag = null;
        const m = mid();
        pinch = { d: m.d, vb: [...vb], c: toSvg({ clientX: m.x, clientY: m.y }), m };
      }
    });
    svg.addEventListener('pointermove', (e) => {
      if (!active || !pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size >= 2) {
        const m = mid();
        const k = pinch.d / Math.max(m.d, 1);
        const [x, y, w, h] = pinch.vb;
        const nw = Math.min(Math.max(w * k, base[2] / 40), base[2] * 4), kk = nw / w;
        const [cx, cy, sc] = pinch.c;
        vb = [cx - (cx - x) * kk, cy - (cy - y) * kk, w * kk, h * kk];
        // 兩指移動時一併平移
        const s2 = sc / kk;
        vb[0] -= (m.x - pinch.m.x) / s2; vb[1] -= (m.y - pinch.m.y) / s2;
        apply();
      } else if (drag) {
        vb = [drag.vb[0] - (e.clientX - drag.x) / drag.s, drag.vb[1] - (e.clientY - drag.y) / drag.s, drag.vb[2], drag.vb[3]];
        apply();
      }
    });
    const end = (e) => {
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (pts.size === 1 && active) {
        const [p] = [...pts.values()];
        drag = { x: p.x, y: p.y, vb: [...vb], s: toSvg({ clientX: p.x, clientY: p.y })[2] };
      }
      if (pts.size === 0) { drag = null; svg.classList.remove('dragging'); }
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('dblclick', (e) => e.preventDefault());
    document.addEventListener('pointerdown', (e) => { if (active && !box.contains(e.target)) setActive(false); });
    setActive(false);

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
