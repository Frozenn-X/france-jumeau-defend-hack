import { useEffect } from 'react';
import { placeMapLabels } from './mapLabelLayout';

// Marker wrappers are positioned by MapLibre. Translate only the label inside each wrapper.
export default function useMapLabelLayout(rootRef, map, active) {
  useEffect(() => {
    const root = rootRef.current;
    if (!active || !map?.project || !root) return;
    const svg = root.querySelector('[data-map-label-leaders]');
    const dashboard = root.closest('.dashboard-layout');
    let frame = null;
    const layout = () => {
      frame = null;
      const rootRect = root.getBoundingClientRect();
      if (rootRect.width < 1 || rootRect.height < 1) return;
      const bounds = { left: 8, right: rootRect.width - 8, top: 8, bottom: rootRect.height - 8 };
      const localRect = node => { const r = node.getBoundingClientRect(); return { left:r.left-rootRect.left, right:r.right-rootRect.left, top:r.top-rootRect.top, bottom:r.bottom-rootRect.top }; };
      const visibleRect = selector => {
        const node = dashboard?.querySelector(selector);
        return node?.getClientRects().length ? localRect(node) : null;
      };
      if (rootRect.width > 768) {
        const left = visibleRect('.left-panel-container');
        const right = visibleRect('.right-panel-container');
        const kpis = visibleRect('.dashboard-kpis');
        const header = visibleRect('.dashboard-header');
        const footer = visibleRect('.dashboard-bottom');
        if(left) bounds.left = Math.max(bounds.left,left.right+6);
        if(right) bounds.right = Math.min(bounds.right,right.left-6);
        if(kpis || header) bounds.top = Math.max(bounds.top,(kpis || header).bottom+6);
        if(footer) bounds.bottom = Math.min(bounds.bottom,footer.top-6);
      }
      const obstacleSelector = '.maplibregl-ctrl,.map-label-controls,.map-legend' + (rootRect.width > 768 ? ',[data-map-point]' : '');
      const obstacles = [...root.querySelectorAll(obstacleSelector)].filter(node=>node.getClientRects().length).map(localRect);
      const elements = [...root.querySelectorAll('[data-map-label]')];
      const labels = elements.map(el => {
        const point = map.project([Number(el.dataset.longitude), Number(el.dataset.latitude)]);
        return {id:el.dataset.mapLabel, x:point.x, y:point.y, width:el.offsetWidth, height:el.offsetHeight, priority:Number(el.dataset.priority)};
      });
      const placements = placeMapLabels(labels,bounds,obstacles);
      const lines = [];
      for(let i=0;i<elements.length;i++) {
        const el = elements[i]; const label = labels[i]; const next = placements.get(label.id);
        // If a dense view has no free position, maintain the underlying map detail and let zoom/layer controls reveal it.
        el.style.visibility = next ? 'visible' : 'hidden';
        el.style.translate = next ? `${next.dx}px ${next.dy}px` : 'none';
        el.dataset.placed = String(Boolean(next));
        if(next && Math.hypot(next.dx,next.dy)>10) {
          const line = document.createElementNS('http://www.w3.org/2000/svg','line');
          for (const [key,value] of Object.entries({x1:label.x,y1:label.y,x2:next.x,y2:next.y,stroke:label.priority===2?'#7dd3fc':label.priority===1?'#c4b5fd':'#94a3b8','stroke-width':1,'stroke-opacity':0.65})) line.setAttribute(key,String(value));
          lines.push(line);
        }
      }
      if(svg) svg.replaceChildren(...lines);
      const status=root.querySelector('[data-label-status]');
      const hidden = elements.filter(el=>el.dataset.placed==='false').length;
      if(status && status.dataset.hiddenCount!==String(hidden)) { status.dataset.hiddenCount=String(hidden); status.textContent=hidden ? `${hidden} masqués · zoomer` : 'Repères visibles'; }
    };
    const schedule = () => { if(frame===null) frame=requestAnimationFrame(layout); };
    map.on('move',schedule); map.on('resize',schedule); map.on('moveend',schedule);
    const observer = new MutationObserver(records=>{if(records.some(record=>!svg?.contains(record.target) && !root.querySelector('[data-label-status]')?.contains(record.target)))schedule();});
    observer.observe(root,{childList:true,subtree:true,characterData:true});
    const resize = new ResizeObserver(schedule); resize.observe(root);
    const kpis = dashboard?.querySelector('.dashboard-kpis');
    if (kpis) resize.observe(kpis);
    const panelObserver = dashboard ? new MutationObserver(schedule) : null;
    panelObserver?.observe(dashboard,{attributes:true,attributeFilter:['data-desktop-left','data-desktop-right','data-desktop-kpis','data-mobile-view']});
    schedule();
    return()=>{ if(frame!==null)cancelAnimationFrame(frame); map.off('move',schedule);map.off('resize',schedule);map.off('moveend',schedule); observer.disconnect();resize.disconnect();panelObserver?.disconnect(); };
  },[rootRef,map,active]);
}
