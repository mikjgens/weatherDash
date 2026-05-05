const contrib = require('blessed-contrib');
const store = require('../core/store');

/*
  Operational Theater map module.

  This file owns:
  - creating the map widget
  - drawing markers
  - showing the active target in the log
*/

function createMap(grid, screen, logBox) {
  const mapWidget = grid.set(2, 0, 6, 8, contrib.map, {
    label: ' OPERATIONAL THEATER: FLORIDA ',
    border: { type: 'line' },
    style: {
      border: { fg: 'cyan' },
      shapeColor: 'green',
      textColor: 'white',
      bg: 'black'
    }
  });

  function renderMap() {
    const markers = store.getMarkers();
    const activeTarget = store.getActiveTarget();

    if (typeof mapWidget.clearMarkers === 'function') {
      mapWidget.clearMarkers();
    }

    markers.forEach((marker) => {
      mapWidget.addMarker({
        lon: String(marker.lon),
        lat: String(marker.lat),
        color: marker.color || 'red',
        char: marker.char || 'X'
      });
    });

    if (logBox) {
      logBox.log(
        `ACTIVE TARGET: ${activeTarget.label} (${activeTarget.lat.toFixed(2)}, ${activeTarget.lon.toFixed(2)})`
      );
    }

    screen.render();
  }

  store.on('map:markersChanged', renderMap);
  store.on('map:targetChanged', renderMap);

  renderMap();

  return mapWidget;
}

module.exports = {
  createMap
};
