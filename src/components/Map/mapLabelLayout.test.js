import { describe, expect, it } from 'vitest';
import { placeMapLabels } from './mapLabelLayout';
describe('screen-space labels',()=>{
  it('separates co-located regional capacity and weather without changing anchor',()=>{
    const labels=[{id:'weather',x:110,y:90,width:58,height:27,priority:2},{id:'capacity',x:110,y:90,width:79,height:32,priority:1}];
    const p=placeMapLabels(labels,{left:0,top:0,right:240,bottom:200});
    expect(p.get('capacity')).toEqual({x:110,y:90,dx:0,dy:0});
    const w=p.get('weather');
    expect(w).toBeDefined();
    expect(Math.abs(w.x-110)>=72.5 || Math.abs(w.y-90)>=33.5).toBe(true);
    expect(labels[0]).toMatchObject({x:110,y:90});
  });
  it('fits a neighbor on the edge and avoids fixed controls',()=>{
    const p=placeMapLabels([{id:'neighbor',x:235,y:18,width:108,height:24,priority:0}],{left:8,right:240,top:8,bottom:180},[{left:80,right:170,top:8,bottom:42}]);
    const n=p.get('neighbor'); expect(n).toBeDefined(); expect(n.x+54).toBeLessThanOrEqual(240); expect(n.y-12).toBeGreaterThanOrEqual(8);
    expect(n.x-54>=174 || n.y-12>=46).toBe(true);
  });
  it('declutters impossible and out-of-frame values rather than pile them up',()=>{
    const labels=[{id:'country',x:50,y:50,width:90,height:90,priority:0},{id:'weather',x:50,y:50,width:90,height:90,priority:2},{id:'offscreen',x:500,y:500,width:30,height:30,priority:1}];
    const p=placeMapLabels(labels,{left:0,right:100,top:0,bottom:100});
    expect([...p.keys()]).toEqual(['country']);
  });
});
