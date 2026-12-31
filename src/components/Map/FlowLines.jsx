import { useEffect, useRef } from 'react';
import { useMap } from 'react-map-gl/maplibre';
import { NEIGHBORS } from '../../data/neighbors';

function projectNeighbor(map, neighbor) {
  const start = map.project([neighbor.franceAnchor[1], neighbor.franceAnchor[0]]);
  const end = map.project([neighbor.coords[1], neighbor.coords[0]]);
  const x0 = start.x;
  const y0 = start.y;
  const x1 = end.x;
  const y1 = end.y;
  const dx = x1 - x0;
  const dy = y1 - y0;

  return {
    x0,
    y0,
    x1,
    y1,
    cx: (x0 + x1) / 2 - dy * 0.15,
    cy: (y0 + y1) / 2 + dx * 0.15
  };
}

function drawFlow(ctx, flow, phase) {
  const { x0, y0, x1, y1, cx, cy } = flow.geometry;
  const { isExport, thickness, color, speedMultiplier } = flow;

  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(cx, cy, x1, y1);

  ctx.strokeStyle = color;
  ctx.lineWidth = thickness + 3;
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.globalAlpha = 0.2;
  ctx.stroke();

  ctx.lineWidth = thickness;
  ctx.globalAlpha = 0.7;
  ctx.stroke();
  ctx.shadowBlur = 0;

  const tOffset = (phase * speedMultiplier) % 1;

  for (let i = 0; i < 3; i++) {
    let t = (tOffset + i * 0.33) % 1;
    if (!isExport) {
      t = 1 - t;
    }

    for (let j = 0; j < 5; j++) {
      const step = j * 0.012;
      const trailT = isExport ? Math.max(0, t - step) : Math.min(1, t + step);
      const remaining = 1 - trailT;
      const px = remaining * remaining * x0 + 2 * remaining * trailT * cx + trailT * trailT * x1;
      const py = remaining * remaining * y0 + 2 * remaining * trailT * cy + trailT * trailT * y1;
      const opacity = Math.max(0, 1.0 - j * 0.22);
      const trailSize = Math.max(1, (thickness * 0.8 + 2) * (1.0 - j * 0.15));

      ctx.beginPath();
      ctx.arc(px, py, trailSize, 0, 2 * Math.PI);
      ctx.fillStyle = j === 0 ? '#ffffff' : color;
      ctx.shadowColor = color;
      ctx.shadowBlur = j === 0 ? 12 : 6;
      ctx.globalAlpha = opacity;
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  }
}

function createFlowController(map, canvas, ctx, phaseRef) {
  let flows = new Map();
  let projectionDirty = true;
  let sizeDirty = true;
  let pendingFrame = null;
  let lastTimestamp = null;
  let disposed = false;
  let painted = false;

  function stop() {
    if (pendingFrame !== null) {
      cancelAnimationFrame(pendingFrame.id);
      pendingFrame = null;
    }
    lastTimestamp = null;
    if (painted) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      painted = false;
    }
  }

  function scheduleFrame() {
    if (disposed || document.hidden || flows.size === 0 || pendingFrame !== null) {
      return;
    }
    if (!sizeDirty && (canvas.width === 0 || canvas.height === 0)) {
      return;
    }

    const frame = {
      id: requestAnimationFrame(timestamp => {
        if (disposed || pendingFrame !== frame) return;
        pendingFrame = null;

        if (document.hidden || flows.size === 0) {
          stop();
          return;
        }

        if (sizeDirty) {
          const mapCanvas = map.getCanvas();
          const width = mapCanvas.clientWidth;
          const height = mapCanvas.clientHeight;
          if (canvas.width !== width) canvas.width = width;
          if (canvas.height !== height) canvas.height = height;
          sizeDirty = false;
        }

        if (canvas.width === 0 || canvas.height === 0) {
          stop();
          return;
        }

        if (lastTimestamp !== null) {
          const elapsedMs = timestamp - lastTimestamp;
          phaseRef.current = (phaseRef.current + 0.005 * elapsedMs / (1000 / 60)) % 1;
        }
        lastTimestamp = timestamp;

        ctx.clearRect(0, 0, canvas.width, canvas.height);
        for (const flow of flows.values()) {
          if (projectionDirty || !flow.geometry) {
            flow.geometry = projectNeighbor(map, flow.neighbor);
          }
          drawFlow(ctx, flow, phaseRef.current);
        }
        painted = true;
        projectionDirty = false;
        scheduleFrame();
      })
    };
    pendingFrame = frame;
  }

  function reconcile(nationalData) {
    if (disposed) return;

    const latest = nationalData?.[0];
    const nextFlows = new Map();

    if (latest && !latest.isForecast && latest.simulationStatus !== 'unavailable') {
      for (const neighbor of Object.values(NEIGHBORS)) {
        const val = latest[neighbor.key]; // Programme commercial en MW, pas un flux physique
        if (!Number.isFinite(val) || val === 0) continue;

        const isExport = val < 0;
        const absVal = Math.abs(val);
        nextFlows.set(neighbor.key, {
          neighbor,
          geometry: flows.get(neighbor.key)?.geometry,
          isExport,
          thickness: Math.min(10, Math.max(2, (absVal / 8000) * 8 + 2)),
          color: isExport ? '#10b981' : '#f43f5e',
          speedMultiplier: Math.min(3, Math.max(0.5, absVal / 3000))
        });
      }
    }

    flows = nextFlows;
    if (flows.size === 0 || document.hidden) {
      stop();
      return;
    }
    scheduleFrame();
  }

  function handleMove() {
    projectionDirty = true;
    scheduleFrame();
  }

  function handleResize() {
    sizeDirty = true;
    handleMove();
  }

  function handleVisibilityChange() {
    if (document.hidden) {
      stop();
    } else {
      handleResize();
    }
  }

  map.on('move', handleMove);
  map.on('resize', handleResize);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  return {
    reconcile,
    dispose() {
      disposed = true;
      map.off('move', handleMove);
      map.off('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      stop();
    }
  };
}

export default function FlowLines({ nationalData, active = true }) {
  const { current: map } = useMap();
  const canvasRef = useRef(null);
  const controllerRef = useRef(null);
  const phaseRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!active || !map || !canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const controller = createFlowController(map, canvas, ctx, phaseRef);
    controllerRef.current = controller;

    return () => {
      controllerRef.current = null;
      controller.dispose();
    };
  }, [map, active]);

  useEffect(() => {
    controllerRef.current?.reconcile(nationalData);
  }, [map, active, nationalData]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="commercial-flow-canvas"
      data-animation-active={active}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 1
      }}
    />
  );
}
