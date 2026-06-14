// =========================================================
// SNAP GRID (core/gridLayout.js)
// =========================================================
//
// A drop-in replacement for `blessed-contrib`'s 12x12 grid that fixes the
// doubled-border / hanging-stub seams (the long-standing dockBorders cosmetic
// bug). Modules keep calling `grid.set(row, col, rowSpan, colSpan, widget, opts)`
// exactly as before — only the coordinate math changes.
//
// WHY contrib's grid doubles borders
//   contrib.grid sets each panel's left/top/width/height as INDEPENDENT
//   percentage strings ("41.66%"), and blessed rounds each one separately at
//   render time. So a panel's right edge (round(left%) + round(width%)) almost
//   never lands on the exact column where its neighbour's left edge
//   (round(left%)) lands. The two borders end up one column apart -> the doubled
//   "││" seam. dockBorders only merges borders that occupy the SAME cell, so it
//   can't help. Whether two borders happen to coincide is pure rounding luck,
//   which is why the artifact is size-dependent (clean at one size, doubled at
//   another) and has no static fix.
//
// THE FIX — shared integer gridlines
//   We resolve the 12x12 grid to integer pixel gridlines ONCE for the real
//   screen size: edge(c) = round(c/cols * (W-1)). Every panel that meets a
//   neighbour at boundary `c` computes the SAME edge(c), so their borders land
//   on the SAME column and dockBorders cleanly merges them into ├ ┤ ┼ junctions.
//   width = edge(c2) - edge(c1) + 1 makes each panel's far border overlap the
//   next panel's near border (the shared column). The last gridline maps to W-1
//   (not W) so the outer frame sits on the last VISIBLE column instead of
//   clipping off-screen.
//
//   Proven seam-free at 213x66 AND 271x75 by scripts/seamtest.js (0 doubled
//   vertical/horizontal seams vs. 100+ with contrib's percentage layout).
//
// Integer coordinates don't auto-reflow on resize the way percentages do, so
// call grid.relayout() from a screen 'resize' handler (app.js does) to recompute
// every panel for the new size. The per-module contrib-canvas resize handlers
// (seismic map, clock LCD) still re-emit "attach" against the updated sizes.

function createGrid(screen, options) {
  options = options || {};
  const rows = options.rows || 12;
  const cols = options.cols || 12;
  const color = options.color || 'cyan';
  const hideBorder = options.hideBorder;

  // Track every placed panel so we can recompute its geometry on resize.
  const placements = [];

  // Integer gridline for a fractional column / row boundary. Both neighbours
  // sharing a boundary call this with the same argument -> identical column ->
  // shared, merge-able border.
  function edgeX(c) { return Math.round((c / cols) * (screen.width - 1)); }
  function edgeY(r) { return Math.round((r / rows) * (screen.height - 1)); }

  function geometry(row, col, rowSpan, colSpan) {
    const left = edgeX(col);
    const top = edgeY(row);
    return {
      left,
      top,
      width: edgeX(col + colSpan) - left + 1,
      height: edgeY(row + rowSpan) - top + 1,
    };
  }

  const grid = {
    rows,
    cols,

    // Mirrors contrib.grid.set: build the widget at the computed geometry,
    // append it to the screen, and return the instance. The border default
    // matches contrib (a cyan line unless hideBorder), so rendering is identical
    // apart from the seam fix.
    set(row, col, rowSpan, colSpan, obj, opts) {
      const widgetOpts = Object.assign({}, opts, geometry(row, col, rowSpan, colSpan));
      if (!hideBorder && !widgetOpts.border) {
        widgetOpts.border = { type: 'line', fg: color };
      }
      const instance = obj(widgetOpts);
      screen.append(instance);
      placements.push({ row, col, rowSpan, colSpan, instance });
      return instance;
    },

    // Recompute every panel's geometry for the current screen size. Call on
    // resize, then screen.render().
    relayout() {
      for (const p of placements) {
        const g = geometry(p.row, p.col, p.rowSpan, p.colSpan);
        const pos = p.instance.position;
        pos.left = g.left;
        pos.top = g.top;
        pos.width = g.width;
        pos.height = g.height;
      }
    },
  };

  return grid;
}

module.exports = { createGrid };
