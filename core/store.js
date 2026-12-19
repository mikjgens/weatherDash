const { EventEmitter } = require('events');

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

    this.updatedAt = {};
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
      },

      // The "signal core": each panel publishes its latest headline here after a
      // successful fetch, so OTHER modules can peek at the whole dashboard's
      // pulse. Currently consumed by the Lee weather anchor, who breaks the
      // fourth wall and references whatever the rest of the machine is seeing.
      // All entries start null and stay null-safe — a missing signal is simply
      // skipped, never spoken as "unknown".
      signals: {
        seismic: null, // { mag, place, count, tsunami }
        market: null,  // { btc, mover, assets: [{name, price, change}] }
        radar: null,   // { count, top: {callsign, country, altitude} }
        news: null,    // { headlines: [string], source }
        // Compact live conditions for the data-driven avatar — wind drives flow
        // velocity, temp drives color warmth, humidity/cape drive density &
        // turbulence, pressure drives the breathing rate, etc.
        weather: null  // { temp, feelsLike, windMph, gustMph, humidity, precip, cape, pressure, code, isDay, ts }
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

  // --- signal core ---------------------------------------------------------
  setSignal(key, value) {
    this.updatedAt[key] = Date.now();
    this.state.signals[key] = value;
    this.emit('signal:' + key, value);
  }

  getSignals() {
    return this.state.signals;
  }
}

module.exports = new Store();
