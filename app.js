const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';

const TYPE_META = {
  hospital: { label: 'Hospital', icon: '🏥', color: '#e53e3e' },
  dentist:  { label: 'Dentist',  icon: '🦷', color: '#3182ce' },
  pharmacy: { label: 'Pharmacy', icon: '💊', color: '#38a169' },
};

let map, userMarker, markersLayer;
let userLat = null, userLng = null;

// ── Init map ──────────────────────────────────────────────────────────────────

function initMap(lat, lng) {
  if (map) {
    map.setView([lat, lng], 14);
  } else {
    map = L.map('map').setView([lat, lng], 14);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);
    markersLayer = L.layerGroup().addTo(map);
  }

  if (userMarker) userMarker.remove();
  userMarker = L.circleMarker([lat, lng], {
    radius: 8, color: '#fff', weight: 2,
    fillColor: '#2b6cb0', fillOpacity: 1,
  }).addTo(map).bindPopup('<strong>Your location</strong>');
}

// ── Geolocation ───────────────────────────────────────────────────────────────

function getLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocation is not supported by your browser.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      pos => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      err => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(new Error('Location access was denied. Please allow location access and try again.'));
        } else {
          reject(new Error('Unable to retrieve your location. Please try again.'));
        }
      },
      { timeout: 10000 }
    );
  });
}

// ── Overpass query ────────────────────────────────────────────────────────────

function buildQuery(lat, lng, radiusMeters, types) {
  const amenities = types.join('|');
  return `
[out:json][timeout:25];
(
  node["amenity"~"${amenities}"](around:${radiusMeters},${lat},${lng});
  way["amenity"~"${amenities}"](around:${radiusMeters},${lat},${lng});
  relation["amenity"~"${amenities}"](around:${radiusMeters},${lat},${lng});
);
out center tags;
  `.trim();
}

async function fetchPlaces(lat, lng, radiusMeters, types) {
  const query = buildQuery(lat, lng, radiusMeters, types);
  const resp = await fetch(OVERPASS_URL, {
    method: 'POST',
    body: 'data=' + encodeURIComponent(query),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  if (!resp.ok) throw new Error(`Overpass API error: ${resp.status}`);
  const data = await resp.json();
  return data.elements;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function elementCoords(el) {
  if (el.type === 'node') return { lat: el.lat, lng: el.lon };
  return { lat: el.center.lat, lng: el.center.lon };
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistance(km) {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;
}

function placeName(tags) {
  return tags.name || tags['name:en'] || 'Unnamed';
}

function placeAddress(tags) {
  const parts = [
    tags['addr:housenumber'],
    tags['addr:street'],
    tags['addr:city'],
  ].filter(Boolean);
  return parts.length ? parts.join(' ') : null;
}

function makeMarkerIcon(type) {
  const { icon, color } = TYPE_META[type];
  return L.divIcon({
    className: '',
    html: `<div style="
      background:${color};color:#fff;border-radius:50%;
      width:32px;height:32px;display:flex;align-items:center;
      justify-content:center;font-size:1rem;
      box-shadow:0 2px 6px rgba(0,0,0,.3);
      border:2px solid #fff;
    ">${icon}</div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    popupAnchor: [0, -18],
  });
}

// ── Render ────────────────────────────────────────────────────────────────────

function renderResults(places) {
  markersLayer.clearLayers();
  const list = document.getElementById('results-list');
  list.innerHTML = '';
  document.getElementById('results-count').textContent =
    places.length ? `${places.length} found` : '';

  if (!places.length) {
    list.innerHTML = '<li class="placeholder">No results found. Try a larger radius or different filters.</li>';
    return;
  }

  places.forEach((place, idx) => {
    const { lat, lng } = place.coords;
    const meta = TYPE_META[place.type];
    const address = placeAddress(place.tags);

    // Map marker
    const marker = L.marker([lat, lng], { icon: makeMarkerIcon(place.type) })
      .addTo(markersLayer)
      .bindPopup(`
        <div class="popup-title">${place.name}</div>
        <div class="popup-type">${meta.icon} ${meta.label}</div>
        ${address ? `<div class="popup-address">${address}</div>` : ''}
        <div class="popup-address">${formatDistance(place.distKm)} away</div>
      `);

    // List item
    const li = document.createElement('li');
    li.className = 'result-item';
    li.innerHTML = `
      <div class="result-icon ${place.type}">${meta.icon}</div>
      <div class="result-info">
        <div class="result-name" title="${place.name}">${place.name}</div>
        <div class="result-meta">${meta.label}${address ? ' · ' + address : ''}</div>
      </div>
      <div class="result-distance">${formatDistance(place.distKm)}</div>
    `;
    li.addEventListener('click', () => {
      map.setView([lat, lng], 17);
      marker.openPopup();
    });
    list.appendChild(li);
  });
}

// ── Status helper ─────────────────────────────────────────────────────────────

function setStatus(msg, type = 'info') {
  const el = document.getElementById('status');
  el.textContent = msg;
  el.className = `status ${type}`;
}

function clearStatus() {
  document.getElementById('status').className = 'status hidden';
}

// ── Main search ───────────────────────────────────────────────────────────────

async function search() {
  const btn = document.getElementById('search-btn');
  const activeTypes = [...document.querySelectorAll('.filter-chip input:checked')]
    .map(cb => cb.value);
  const radius = parseInt(document.getElementById('radius').value, 10);

  if (!activeTypes.length) {
    setStatus('Please select at least one category.', 'error');
    return;
  }

  btn.disabled = true;
  setStatus('Getting your location…', 'info');

  try {
    const { lat, lng } = await getLocation();
    userLat = lat;
    userLng = lng;
    initMap(lat, lng);

    setStatus('Searching for nearby places…', 'info');
    const elements = await fetchPlaces(lat, lng, radius, activeTypes);

    const places = elements
      .map(el => {
        const coords = elementCoords(el);
        const type = el.tags?.amenity;
        if (!TYPE_META[type]) return null;
        return {
          type,
          name: placeName(el.tags),
          tags: el.tags,
          coords,
          distKm: haversineKm(lat, lng, coords.lat, coords.lng),
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.distKm - b.distKm);

    renderResults(places);

    if (places.length) {
      setStatus(`Found ${places.length} place${places.length !== 1 ? 's' : ''} within ${radius >= 1000 ? radius / 1000 + ' km' : radius + ' m'}.`, 'success');
    } else {
      setStatus('No results found in this area. Try increasing the radius.', 'info');
    }
  } catch (err) {
    setStatus(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

// ── Filter chip toggle ────────────────────────────────────────────────────────

document.querySelectorAll('.filter-chip').forEach(chip => {
  const cb = chip.querySelector('input');
  function syncActive() {
    chip.classList.toggle('active', cb.checked);
  }
  syncActive();
  chip.addEventListener('click', () => {
    cb.checked = !cb.checked;
    syncActive();
  });
});

document.getElementById('search-btn').addEventListener('click', search);
