import { Profiler, StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import FlowLines from './FlowLines';
import { NEIGHBORS } from '../../data/neighbors';

let map, context, frames, dimensions, handlers, nextFrame, commits, widthWrites, heightWrites;
vi.mock('react-map-gl/maplibre', () => ({ useMap: () => ({ current: map }) }));
const exchange = (value, extra = {}) => [{ ech_comm_angleterre: value, ...extra }];
const emit = event => [...(handlers.get(event) ?? [])].forEach(fn => fn());
const step = time => act(() => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(fn => fn(time)); });
const component = (data, active = true) => <Profiler id="flow" onRender={commits}><FlowLines nationalData={data} active={active} /></Profiler>;

beforeEach(() => {
  frames = new Map(); handlers = new Map(); nextFrame = 0;
  dimensions = { clientWidth: 800, clientHeight: 600 };
  let shift = 0;
  map = {
    getCanvas: vi.fn(() => dimensions),
    project: vi.fn(([lng, lat]) => ({ x: lng * 10 + shift, y: lat * 10 })),
    setShift: value => { shift = value; },
    on: vi.fn((event, cb) => { if (!handlers.has(event)) handlers.set(event,new Set()); handlers.get(event).add(cb); }),
    off: vi.fn((event, cb) => handlers.get(event)?.delete(cb)),
  };
  context = { clearRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), quadraticCurveTo: vi.fn(), arc: vi.fn(), fill: vi.fn(), stroke: vi.fn() };
  context.stroke.mockImplementation(() => context.strokes.push([context.strokeStyle, context.lineWidth, context.globalAlpha]));
  context.strokes = [];
  commits = vi.fn();
  widthWrites = vi.spyOn(HTMLCanvasElement.prototype,'width','set');
  heightWrites = vi.spyOn(HTMLCanvasElement.prototype,'height','set');
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(context);
  vi.spyOn(window,'requestAnimationFrame').mockImplementation(fn => { const id = ++nextFrame; frames.set(id,fn); return id; });
  vi.spyOn(window,'cancelAnimationFrame').mockImplementation(id => frames.delete(id));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('flow canvas lifecycle and operation budgets', () => {
  it('draws moving particles with zero recurring React commits, canvas resizes or projections on a stationary camera', () => {
    render(component(exchange(2400)));
    step(0);
    const baseline = [commits.mock.calls.length, widthWrites.mock.calls.length, heightWrites.mock.calls.length, map.project.mock.calls.length, map.getCanvas.mock.calls.length];
    const first = context.arc.mock.calls.at(-15);
    for (let i=1;i<=5;i++) { step(i*1000/60); expect(frames.size).toBe(1); }
    expect(context.arc.mock.calls.at(-15)).not.toEqual(first);
    expect([commits.mock.calls.length,widthWrites.mock.calls.length,heightWrites.mock.calls.length,map.project.mock.calls.length,map.getCanvas.mock.calls.length]).toEqual(baseline);
    expect(baseline[3]).toBe(2);
  });
  it('coalesces move/resize and preserves projections for data-only change on the same neighbor', () => {
    const { rerender } = render(component(exchange(2400)));
    step(0); map.project.mockClear(); widthWrites.mockClear(); heightWrites.mockClear();
    for(let i=0;i<5;i++) emit('render'); step(17);
    expect(map.project).not.toHaveBeenCalled();
    map.setShift(42); dimensions.clientWidth=900;
    emit('move'); emit('resize'); emit('move'); step(34);
    expect(map.project).toHaveBeenCalledTimes(2);
    expect(widthWrites).toHaveBeenCalledTimes(1); expect(heightWrites).not.toHaveBeenCalled();
    expect(context.moveTo.mock.calls.at(-1)).toEqual([NEIGHBORS.angleterre.franceAnchor[1]*10+42,NEIGHBORS.angleterre.franceAnchor[0]*10]);
    map.project.mockClear(); rerender(component(exchange(-4800))); step(51);
    expect(map.project).not.toHaveBeenCalled();
    expect(context.strokes.at(-1)[0]).toBe('#10b981');
    rerender(component(exchange(-4800,{ech_comm_espagne:1000})));step(68);
    expect(map.project).toHaveBeenCalledTimes(2);
  });
  it('skips zero, missing, invalid and forecast data; stops on hiding and rejects stale callbacks', () => {
    const { rerender, unmount } = render(component([],false));
    expect(frames.size).toBe(0);
    for(const data of [[],exchange(0),exchange(NaN),exchange(100,{isForecast:true}),exchange(100,{simulationStatus:'unavailable'})]){
      rerender(component(data)); expect(frames.size).toBe(0);
    }
    rerender(component(exchange(1000))); step(0);
    const stale = [...frames.values()][0];
    rerender(component(exchange(1000),false)); expect(frames.size).toBe(0);
    const count=context.arc.mock.calls.length; act(()=>stale(100)); expect(context.arc.mock.calls.length).toBe(count); expect(frames.size).toBe(0);
    rerender(component(exchange(1000))); step(1000); expect(frames.size).toBe(1);
    rerender(component(exchange(0))); expect(frames.size).toBe(0);
    unmount(); expect([...handlers.values()].every(h=>h.size===0)).toBe(true);
  });
  it('normalizes particle position to elapsed visible time across 30Hz and 120Hz, including phase wrap', () => {
    const run = rate => {
      const view=render(component(exchange(1000))); step(0);
      for(let i=1;i<=rate*4;i++)step(i*1000/rate);
      const position=context.arc.mock.calls.at(-15);view.unmount();return position;
    };
    const regular=run(30),high=run(120);
    expect(high[0]).toBeCloseTo(regular[0],8);expect(high[1]).toBeCloseTo(regular[1],8);
  });
});
describe('flow rendering backtest', () => {
  for(const value of [-12000,1000]){
    it(`preserves all curve and trail geometry, color and thickness for ${value} MW`, () => {
      render(component(exchange(value)));
      step(0); step(100);
      const n=NEIGHBORS.angleterre;
      const [x0,y0]=[n.franceAnchor[1]*10,n.franceAnchor[0]*10];
      const [x1,y1]=[n.coords[1]*10,n.coords[0]*10];
      const cx=(x0+x1)/2-(y1-y0)*0.15,cy=(y0+y1)/2+(x1-x0)*0.15;
      const expectedWidth=2+Math.min(8,Math.abs(value)/1000);
      const expectedColor=value<0?'#10b981':'#f43f5e';
      expect(context.moveTo.mock.calls.at(-1)).toEqual([x0,y0]);
      const curve=context.quadraticCurveTo.mock.calls.at(-1);
      expect(curve[0]).toBeCloseTo(cx,9);expect(curve[1]).toBeCloseTo(cy,9);expect(curve.slice(2)).toEqual([x1,y1]);
      expect(context.strokes.at(-2)).toEqual([expectedColor,expectedWidth+3,0.2]);
      expect(context.strokes.at(-1)).toEqual([expectedColor,expectedWidth,0.7]);
      const phase=0.03;
      const multiplier=Math.max(0.5,Math.min(3,Math.abs(value)/3000));
      const arcs=context.arc.mock.calls.slice(-15);
      for(let i=0;i<3;i++)for(let j=0;j<5;j++){
        let t=(phase*multiplier+i*0.33)%1;
        if(value>0)t=1-t;
        t=value<0?Math.max(0,t-j*0.012):Math.min(1,t+j*0.012);
        const x=(1-t)**2*x0+2*(1-t)*t*cx+t*t*x1;
        const y=(1-t)**2*y0+2*(1-t)*t*cy+t*t*y1;
        expect(arcs[i*5+j][0]).toBeCloseTo(x,8);expect(arcs[i*5+j][1]).toBeCloseTo(y,8);
        expect(arcs[i*5+j][2]).toBeCloseTo(Math.max(1,(expectedWidth*0.8+2)*(1-j*0.15)),8);
      }
    });
  }
  it('pauses document-hidden work and resumes without advancing through hidden time', () => {
    let hidden=false;
    vi.spyOn(document,'hidden','get').mockImplementation(()=>hidden);
    vi.spyOn(document,'visibilityState','get').mockImplementation(()=>hidden?'hidden':'visible');
    const { unmount }=render(component(exchange(2400)));
    step(0); step(100);
    const before=context.arc.mock.calls.at(-15);
    hidden=true;act(()=>document.dispatchEvent(new Event('visibilitychange')));
    expect(frames.size).toBe(0);
    const draws=context.arc.mock.calls.length;step(10000);expect(context.arc.mock.calls.length).toBe(draws);
    hidden=false;act(()=>document.dispatchEvent(new Event('visibilitychange')));step(20000);
    const after=context.arc.mock.calls.at(-15);
    expect(after[0]).toBeCloseTo(before[0],8);expect(after[1]).toBeCloseTo(before[1],8);
    unmount();expect(frames.size).toBe(0);
  });
  it('clears stale pixels and idles on zero dimensions, then wakes on resize',()=>{
    const { rerender }=render(component(exchange(1000))); step(0);
    const before=context.clearRect.mock.calls.length;
    rerender(component([]));expect(frames.size).toBe(0);expect(context.clearRect.mock.calls.length).toBeGreaterThan(before);
    const cleared=context.clearRect.mock.calls.length;rerender(component(exchange(0)));expect(context.clearRect.mock.calls.length).toBe(cleared);
    rerender(component(exchange(1000)));step(100);
    dimensions.clientWidth=0;emit('resize');step(120);expect(frames.size).toBe(0);
    dimensions.clientWidth=800;emit('resize');expect(frames.size).toBe(1);step(140);expect(frames.size).toBe(1);
  });
});
it('survives StrictMode replay and map replacement without stale frame or event callbacks', () => {
  const view=render(<StrictMode>{component(exchange(1000))}</StrictMode>);
  expect(frames.size).toBe(1);step(0);
  const firstMap=map;
  const previousFrame=[...frames.values()][0];
  const previousMove=[...handlers.get('move')][0];
  map={...firstMap, project:vi.fn(([lng,lat])=>({x:lng+100,y:lat+100}))};
  view.rerender(<StrictMode>{component(exchange(1000))}</StrictMode>);
  expect(frames.size).toBe(1);
  const before=context.arc.mock.calls.length;
  act(()=>{previousMove();previousFrame(1000)});
  expect(context.arc.mock.calls.length).toBe(before);expect(frames.size).toBe(1);
  step(1200);expect(map.project).toHaveBeenCalledTimes(2);
  view.unmount();expect(frames.size).toBe(0);expect([...handlers.values()].every(h=>h.size===0)).toBe(true);
});