// Screen-space labels keep geographic anchors intact; the connector explains any displacement.
const intersects = (a, b, gap = 4) => a.left < b.right + gap && a.right + gap > b.left && a.top < b.bottom + gap && a.bottom + gap > b.top;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export function placeMapLabels(labels, bounds, obstacles = [], search = {}) {
  const {step=16, angles=8, radius=128, maxDisplacement=155}=search;
  const occupied = [...obstacles];
  const positions = new Map();
  const ordered = [...labels].sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  const deltas = [[0, 0]];
  for (let distance = step; distance <= radius; distance += step) {
    for (let angle = 0; angle < angles; angle++) deltas.push([Math.round(Math.cos(angle * 2 * Math.PI / angles) * distance), Math.round(Math.sin(angle * 2 * Math.PI / angles) * distance)]);
  }
  for (const label of ordered) {
    const { x, y, width, height } = label;
    if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0 || width > bounds.right - bounds.left || height > bounds.bottom - bounds.top || x < bounds.left - 135 || x > bounds.right + 135 || y < bounds.top - 135 || y > bounds.bottom + 135) continue;
    for (const [dx, dy] of deltas) {
      const cx = clamp(x + dx, bounds.left + width / 2, bounds.right - width / 2);
      const cy = clamp(y + dy, bounds.top + height / 2, bounds.bottom - height / 2);
      if (Math.hypot(cx - x, cy - y) > maxDisplacement) continue;
      const rect = { left: cx - width / 2, right: cx + width / 2, top: cy - height / 2, bottom: cy + height / 2 };
      if (occupied.some(other => intersects(rect, other))) continue;
      occupied.push(rect);
      positions.set(label.id, { x: cx, y: cy, dx: cx - x, dy: cy - y });
      break;
    }
  }
  return positions;
}
