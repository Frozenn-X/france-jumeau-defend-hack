import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import FlowLines from './FlowLines';
vi.mock('react-map-gl/maplibre', () => ({ useMap: () => ({ current: null }) }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
describe('hidden commercial animation', () => {
  it('does not request animation when hidden and cancels outstanding frame when hidden again', () => {
    const request = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(123);
    const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    const { rerender } = render(<FlowLines active={false} nationalData={[]} />);
    expect(request).not.toHaveBeenCalled();
    rerender(<FlowLines active nationalData={[]} />);
    expect(request).toHaveBeenCalledTimes(1);
    rerender(<FlowLines active={false} nationalData={[]} />);
    expect(cancel).toHaveBeenCalledWith(123);
  });
});
