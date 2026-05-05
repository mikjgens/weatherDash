const EventEmitter = require('events');

/*
  Shared state store for the whole dashboard.

  Human-first logic:
  - hub = permanent home base
  - activeTarget = the location we are currently focused on
  - markers = things we want to draw on the map
*/

class Store extends EventEmitter {
  constructor() {
    super();

    this.state = {
      map: {
        hub: {
          lat: 28.54,
          lon: -81.76,
          label: 'Clermont, FL'
        },

        activeTarget: {
          lat: 28.54,
          lon: -81.76,
          label: 'Clermont, FL'
        },

        markers: [
          {
            id: 'hub',
            lat: 28.54,
            lon: -81.76,
            color: 'red',
            char: 'X',
            label: 'Clermont Hub'
          }
        ]
      }
    };
  }

  getState() {
    return this.state;
  }

  getMapState() {
    return this.state.map;
  }

  getHub() {
    return this.state.map.hub;
  }

  getActiveTarget() {
    return this.state.map.activeTarget;
  }

  getMarkers() {
    return this.state.map.markers;
  }

  setActiveTarget(lat, lon, label = 'Unknown Target') {
    this.state.map.activeTarget = { lat, lon, label };
    this.emit('map:targetChanged', this.state.map.activeTarget);
  }

  setMarkers(markers) {
    this.state.map.markers = markers;
    this.emit('map:markersChanged', this.state.map.markers);
  }

  addMarker(marker) {
    this.state.map.markers.push(marker);
    this.emit('map:markersChanged', this.state.map.markers);
  }
}

module.exports = new Store();
