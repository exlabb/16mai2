/* ============================================================
   ARCHIBRON MAP — app.js
   Version : 1.0.0
   
   TABLE DES MATIÈRES :
   1.  CONFIG         — paramètres globaux de la carte
   2.  CATEGORIES     — définition des catégories filtrables
   3.  STATE          — état de l'application
   4.  INIT           — point d'entrée
   5.  MAP            — initialisation de Leaflet
   6.  DATA           — chargement du fichier JSON
   7.  FILTRAGE       — logique de recherche et de filtre
   8.  MARQUEURS      — rendu des pins sur la carte
   9.  POPUP          — HTML de la fiche popup
   10. LISTE          — rendu du panneau latéral
   11. FOCUS          — sélection d'un lieu (carte ↔ liste)
   12. FIT BOUNDS     — cadrage automatique de la carte
   13. FILTRES UI     — pills de catégorie
   14. RECHERCHE      — champ de recherche avec debounce
   15. SIDEBAR MOBILE — toggle + overlay
   16. UTILITAIRES    — fonctions communes
   ============================================================ */


/* ============================================================
   1. CONFIG
   Modifiez ces valeurs pour adapter le comportement global.
   ============================================================ */
const CONFIG = {
  mapCenter:   [35.6762, 139.6503],
  mapZoom:     6,
  mapMinZoom:  5,
  mapMaxZoom:  18,
  dataUrl:     'locations.json',

  tileLayer: {
    url:         'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
    subdomains:  'abcd',
    maxZoom:     19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions" target="_blank">CARTO</a>',
  },

  clustering:       false,
  listClickZoom:    14,
  fitBoundsPadding: [60, 60],

  // ── Instagram oEmbed (thumbnails) ──────────────────────────────────────
  // Laissez vide pour utiliser les images Wikimedia de secours.
  // Pour activer : créez une app Facebook (developers.facebook.com),
  // récupérez un token et collez-le ici. Une fois tous les thumbnails
  // récupérés, copiez les URLs dans locations.json et videz ce champ.
  instagramOembedToken: '',
};


/* ============================================================
   2. CATEGORIES
   Ajoutez, supprimez ou renommez des catégories ici.
   L'id doit correspondre exactement au champ "category"
   dans locations.json. La color doit correspondre à la
   variable CSS --cat-{id} dans styles.css.
   ============================================================ */
const CATEGORIES = [
  { id: 'musee',          label: 'Musée',          color: '#C1121F' },
  { id: 'religieux',      label: 'Religieux',      color: '#D4793A' },
  { id: 'traditionnel',   label: 'Traditionnel',   color: '#A8892E' },
  { id: 'culture',        label: 'Culture',        color: '#1E7A6E' },
  { id: 'sport',          label: 'Sport',          color: '#2E8B6F' },
  { id: 'transport',      label: 'Transport',      color: '#1A9ECC' },
  { id: 'civique',        label: 'Civique',        color: '#2F4DD4' },
  { id: 'bibliotheque',   label: 'Bibliothèque',   color: '#7B3FC5' },
  { id: 'site',           label: 'Site',           color: '#D16A00' },
  { id: 'monument',       label: 'Monument',       color: '#1B3A47' },
  { id: 'infrastructure', label: 'Infrastructure', color: '#5C6878' },
  { id: 'boutique',       label: 'Boutique',       color: '#D94F83' },
  { id: 'bureau',         label: 'Bureau',         color: '#04A882' },
];


/* ============================================================
   3. STATE
   État interne de l'application — ne pas modifier directement
   depuis l'extérieur. Utilisez les fonctions fournies.
   ============================================================ */
const state = {
  locations:        [],         // Tous les lieux chargés
  filtered:         [],         // Lieux après application des filtres
  activeCategories: new Set(),  // Catégories actives (vide = toutes)
  searchQuery:      '',         // Requête de recherche courante
  map:              null,       // Instance Leaflet
  clusterGroup:     null,       // Groupe de clusters MarkerCluster
  markers:          {},         // { id → L.Marker }
  activeItemId:     null,       // ID du lieu actuellement sélectionné
};


/* ============================================================
   4. INIT — Point d'entrée de l'application
   ============================================================ */
document.addEventListener('DOMContentLoaded', async () => {
  initMap();
  setupMobileCard();
  setupMobileListPanel();
  setupSearch();
  setupFilters();
  setupResetButton();
  setupShareClicks();         // bouton partage (délégation)
  setupHashRouting();         // routage par hash d'URL (#yoyogi-gymnasium)
  await loadLocations();
  handleInitialHash();        // ouvre le lieu si hash présent dans l'URL au chargement
});

/** Helper : true si on est en mobile (largeur ≤ 768px) */
function isMobile() {
  return window.innerWidth <= 768;
}


/* ============================================================
   5. MAP — Initialisation de la carte Leaflet
   ============================================================ */
function initMap() {
  state.map = L.map('map', {
    center:           CONFIG.mapCenter,
    zoom:             CONFIG.mapZoom,
    minZoom:          CONFIG.mapMinZoom,
    maxZoom:          CONFIG.mapMaxZoom,
    zoomControl:      true,
    attributionControl: true,
  });

  // Déplacer les contrôles de zoom en bas à droite
  state.map.zoomControl.setPosition('bottomright');

  // Couche de tuiles
  L.tileLayer(CONFIG.tileLayer.url, {
    attribution: CONFIG.tileLayer.attribution,
    subdomains:  CONFIG.tileLayer.subdomains,
    maxZoom:     CONFIG.tileLayer.maxZoom,
  }).addTo(state.map);

  // Bouton "Tout afficher" (contrôle personnalisé)
  addFitAllControl();

  // Groupe de clusters MarkerCluster
  if (CONFIG.clustering) {
    state.clusterGroup = L.markerClusterGroup({
      showCoverageOnHover:    false,
      zoomToBoundsOnClick:    true,
      spiderfyOnMaxZoom:      true,
      maxClusterRadius:       48,
      animate:                true,
      animateAddingMarkers:   false,
    });
    state.map.addLayer(state.clusterGroup);
  }
}

/**
 * Ajoute un bouton personnalisé pour cadrer la carte sur tous les résultats.
 */
function addFitAllControl() {
  const FitControl = L.Control.extend({
    options: { position: 'bottomright' },
    onAdd() {
      const container = L.DomUtil.create('div', 'leaflet-bar fit-all-control');
      const btn = L.DomUtil.create('button', 'fit-all-btn', container);
      btn.title = 'Voir tous les lieux';
      btn.setAttribute('aria-label', 'Cadrer la carte sur tous les lieux affichés');
      btn.innerHTML = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="1" y="1" width="5" height="5" rx="1" stroke="currentColor" stroke-width="1.4"/>
        <rect x="10" y="1" width="5" height="5" rx="1" stroke="currentColor" stroke-width="1.4"/>
        <rect x="1" y="10" width="5" height="5" rx="1" stroke="currentColor" stroke-width="1.4"/>
        <rect x="10" y="10" width="5" height="5" rx="1" stroke="currentColor" stroke-width="1.4"/>
      </svg>`;
      L.DomEvent.on(btn, 'click', (e) => {
        L.DomEvent.stopPropagation(e);
        fitBounds(state.filtered.length ? state.filtered : state.locations);
      });
      return container;
    },
  });
  new FitControl().addTo(state.map);
}


/* ============================================================
   6. DATA — Chargement du fichier JSON de lieux
   ============================================================ */
async function loadLocations() {
  const listContainer = document.getElementById('list-container');
  listContainer.innerHTML = `<li class="list-empty">Chargement…</li>`;

  try {
    const response = await fetch(CONFIG.dataUrl);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    state.locations = await response.json();

    // Validation minimale de chaque lieu
    state.locations = state.locations.filter(validateLocation);

    // Met à jour le compteur "X/100 vidéos" dans le header
    updateProgressCounter();

    applyFilters();
    loadInstagramThumbnails(); // charge thumbnails en arrière-plan si token présent
  } catch (err) {
    console.error('[Archibron Map] Erreur de chargement :', err);
    listContainer.innerHTML = `
      <li class="list-empty">
        Impossible de charger les lieux.<br/>
        Vérifiez que <strong>${CONFIG.dataUrl}</strong> est accessible.
      </li>`;
  }
}

/**
 * Valide qu'un lieu possède les champs minimaux requis.
 */
function validateLocation(loc) {
  if (!loc.id || !loc.title || !loc.latitude || !loc.longitude) {
    console.warn('[Archibron Map] Lieu ignoré (champs manquants) :', loc);
    return false;
  }
  return true;
}


/* ============================================================
   7. FILTRAGE
   ============================================================ */
function applyFilters() {
  const q             = state.searchQuery.toLowerCase().trim();
  const hasCategories = state.activeCategories.size > 0;

  state.filtered = state.locations.filter((loc) => {
    // Filtre catégorie — vérifie si AU MOINS UNE des catégories du lieu est active
    if (hasCategories) {
      const locCats = Array.isArray(loc.categories) ? loc.categories : [loc.category];
      const match = locCats.some(c => state.activeCategories.has(c));
      if (!match) return false;
    }

    // Filtre texte — recherche dans titre, architecte, quartier, description, tags, keywords
    if (q) {
      const corpus = [
        loc.title,
        loc.architect,
        loc.cityOrArea,
        loc.shortDescription,
        ...(Array.isArray(loc.tags) ? loc.tags : []),
        ...(Array.isArray(loc.keywords) ? loc.keywords : []),
        ...(Array.isArray(loc.categoryLabels) ? loc.categoryLabels : []),
      ].filter(Boolean).join(' ').toLowerCase();
      if (!corpus.includes(q)) return false;
    }

    return true;
  });

  renderMarkers(state.filtered);
  renderList(state.filtered);
  updateResultsCount(state.filtered.length);
  updateEmptyState(state.filtered.length === 0);

  if (state.filtered.length > 0) {
    fitBounds(state.filtered);
  }
}


/* ============================================================
   8. MARQUEURS — Rendu des pins sur la carte
   ============================================================ */
function renderMarkers(locations) {
  // Fermer les popups ouverts
  state.map.closePopup();

  // Vider les couches existantes
  if (CONFIG.clustering) {
    state.clusterGroup.clearLayers();
  } else {
    Object.values(state.markers).forEach((m) => state.map.removeLayer(m));
  }
  state.markers = {};

  locations.forEach((loc) => {
    const icon   = createMarkerIcon(loc.category, loc.day);
    const marker = L.marker([loc.latitude, loc.longitude], {
      icon,
      title: loc.title,
      alt:   loc.title,
      riseOnHover: true,
    });

    // Popup Leaflet : SEULEMENT sur desktop.
    // Sur mobile on utilise notre propre card (#mobile-card).
    if (!isMobile()) {
      marker.bindPopup(buildPopupHTML(loc), {
        maxWidth:        280,
        minWidth:        280,
        autoPanPadding:  [24, 24],
        className:       'archibron-popup',
      });
    }

    // Clic sur marqueur :
    //   - Desktop : Leaflet ouvre le popup automatiquement
    //   - Mobile  : on affiche notre propre card en bas
    marker.on('click', () => {
      setActiveItem(loc.id);
      setUrlHash(loc.id);
      if (isMobile()) {
        showMobileCard(loc);
      }
    });

    // Fermeture du popup desktop → désélectionner + nettoyer hash
    marker.on('popupclose', () => {
      if (state.activeItemId === loc.id && !isMobile()) {
        setActiveItem(null);
        clearUrlHash();
      }
    });

    state.markers[loc.id] = marker;

    if (CONFIG.clustering) {
      state.clusterGroup.addLayer(marker);
    } else {
      marker.addTo(state.map);
    }
  });
}

/**
 * Crée une icône de marqueur numérotée.
 * @param {string} category  — ID de la catégorie (détermine la couleur)
 * @param {number|null} day  — Numéro du bâtiment affiché à l'intérieur
 */
function createMarkerIcon(category, day = null) {
  const size   = 28;
  const numStr = day != null ? String(day) : '';
  return L.divIcon({
    className: '',
    html: `<div class="marker-dot" data-category="${escapeHtml(category)}"><span class="marker-num">${numStr}</span></div>`,
    iconSize:    [size, size],
    iconAnchor:  [size / 2, size / 2],
    popupAnchor: [0, -(size / 2) - 6],
  });
}


/* ============================================================
   9. POPUP — HTML de la fiche lieu
   Modifiez buildPopupHTML() pour changer la structure de la popup.
   ============================================================ */
function buildPopupHTML(loc) {
  const labels = Array.isArray(loc.categoryLabels) ? loc.categoryLabels : [loc.category];
  const cats   = Array.isArray(loc.categories)     ? loc.categories     : [loc.category];
  const primaryCat = getCategoryById(cats[0]);
  const primaryColor = primaryCat ? primaryCat.color : '#666';

  /* Category pills — all categories */
  const catPills = labels.map((lbl, i) => {
    const catDef = getCategoryById(cats[i]);
    const col = catDef ? catDef.color : '#666';
    return `<span class="popup-category-pill" style="background:${col}18;color:${col};border-color:${col}40">${escapeHtml(lbl)}</span>`;
  }).join('');

  /* Image cliquable vers la vidéo Instagram si dispo */
  const imageBlock = loc.imageUrl
    ? (loc.instagramUrl
       ? `<a href="${escapeHtml(loc.instagramUrl)}" target="_blank" rel="noopener noreferrer" class="popup-image-wrapper popup-image-wrapper--clickable" aria-label="Voir la vidéo Instagram">
            <img
              src="${escapeHtml(loc.imageUrl)}"
              alt="${escapeHtml(loc.title)}"
              class="popup-image"
              loading="lazy"
              onerror="this.closest('.popup-image-wrapper').style.display='none'"
            />
          </a>`
       : `<div class="popup-image-wrapper">
            <img
              src="${escapeHtml(loc.imageUrl)}"
              alt="${escapeHtml(loc.title)}"
              class="popup-image"
              loading="lazy"
              onerror="this.closest('.popup-image-wrapper').style.display='none'"
            />
          </div>`)
    : '';

  /* Métadonnées architecte / année */
  const metaBlock = (loc.architect || loc.year)
    ? `<div class="popup-meta">
         ${loc.architect ? `<span class="popup-architect">${escapeHtml(loc.architect)}</span>` : ''}
         ${loc.year      ? `<span class="popup-year">${loc.year}</span>` : ''}
       </div>`
    : '';

  /* Liens : Google Maps + Partager
     L'Instagram a été retiré : on clique directement l'image pour y aller. */
  const gmapsLink = loc.googleMapsUrl
    ? `<a href="${escapeHtml(loc.googleMapsUrl)}" target="_blank" rel="noopener noreferrer" class="popup-link popup-link--maps">
         <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 1.5C5.515 1.5 3.5 3.515 3.5 6c0 3.375 4.5 8.5 4.5 8.5S12.5 9.375 12.5 6c0-2.485-2.015-4.5-4.5-4.5zm0 6a1.5 1.5 0 110-3 1.5 1.5 0 010 3z" fill="currentColor"/></svg>
         Google Maps
       </a>`
    : '';
  const shareBtn = `<button type="button" class="popup-link popup-link--share" data-share-id="${escapeHtml(loc.id)}" aria-label="Partager ce lieu">
         <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M11 5.5a2 2 0 100-4 2 2 0 000 4zM5 10a2 2 0 100-4 2 2 0 000 4zM11 14.5a2 2 0 100-4 2 2 0 000 4z" stroke="currentColor" stroke-width="1.3"/><path d="M6.7 9l2.6-2M6.7 7l2.6 2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
         Partager
       </button>`;
  const linkBlock = `<div class="popup-links">${gmapsLink}${shareBtn}</div>`;

  return `
    <div class="popup-card" role="article" aria-label="${escapeHtml(loc.title)}">
      ${imageBlock}
      <div class="popup-body">
        <div class="popup-header-row">
          ${loc.day != null ? `<span class="popup-day-number">#${loc.day}</span>` : ''}
          <div class="popup-category-pills">${catPills}</div>
        </div>
        <h3 class="popup-title">${escapeHtml(loc.title)}</h3>
        <p class="popup-description">${escapeHtml(loc.shortDescription)}</p>
        ${metaBlock}
        ${linkBlock}
      </div>
    </div>
  `;
}


/* ============================================================
   10. LISTE — Rendu du panneau latéral
   Modifiez buildListItemHTML() pour changer la structure des items.
   ============================================================ */
function renderList(locations) {
  const containers = [
    document.getElementById('list-container'),                // desktop
    document.getElementById('mobile-list-panel-container'),   // mobile panel
  ].filter(Boolean);

  if (locations.length === 0) {
    containers.forEach(c => {
      c.innerHTML = `<li class="list-empty">Aucun lieu à afficher.</li>`;
    });
    return;
  }

  // Tri par numéro de jour
  const sorted = [...locations].sort((a, b) => {
    const da = a.day != null ? a.day : 9999;
    const db = b.day != null ? b.day : 9999;
    return da - db;
  });

  const html = sorted.map((loc, i) => buildListItemHTML(loc, i)).join('');

  containers.forEach(container => {
    container.innerHTML = html;

    container.querySelectorAll('.list-item').forEach((el) => {
      const id = el.dataset.id;

      el.addEventListener('click', () => {
        // Sur mobile : ferme d'abord le panneau, puis focus
        if (isMobile()) closeMobileListPanel();
        focusLocation(id);
      });

      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (isMobile()) closeMobileListPanel();
          focusLocation(id);
        }
      });
    });
  });
}

/**
 * Construit le HTML d'un item de liste.
 */
function buildListItemHTML(loc, index) {
  const labels = Array.isArray(loc.categoryLabels) ? loc.categoryLabels : [loc.category];
  const cats   = Array.isArray(loc.categories)     ? loc.categories     : [loc.category];

  /* Category pills — toutes les catégories du lieu */
  const catPillsHTML = labels.map((lbl, i) => {
    const catDef = getCategoryById(cats[i]);
    const col = catDef ? catDef.color : '#888';
    return `<span class="list-cat-pill" style="color:${col}">${escapeHtml(lbl)}</span>`;
  }).join('');

  const thumb = loc.imageUrl
    ? `<img src="${escapeHtml(loc.imageUrl)}" alt="" class="list-thumb" data-id="${escapeHtml(loc.id)}" loading="lazy" onerror="this.style.display='none'"/>`
    : `<div class="list-thumb-placeholder" aria-hidden="true">
         <svg viewBox="0 0 24 24" width="16" height="16" fill="none">
           <rect x="3" y="3" width="18" height="18" rx="2" stroke="currentColor" stroke-width="1.2"/>
           <circle cx="8.5" cy="8.5" r="1.5" fill="currentColor" opacity="0.4"/>
           <path d="M3 16l5-4 4 4 3-3 6 3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" opacity="0.4"/>
         </svg>
       </div>`;

  const metaText = [loc.architect, loc.year].filter(Boolean).join(' · ');
  const delay = Math.min(index * 30, 300);

  return `
    <li class="list-item"
        data-id="${escapeHtml(loc.id)}"
        role="listitem"
        tabindex="0"
        aria-label="${loc.day != null ? '#' + loc.day + ' — ' : ''}${escapeHtml(loc.title)}"
        style="animation-delay: ${delay}ms"
    >
      ${thumb}
      <div class="list-info">
        <div class="list-top-row">
          ${loc.day != null ? `<span class="list-day-number">#${loc.day}</span>` : ''}
          <div class="list-cats">${catPillsHTML}</div>
        </div>
        <div class="list-title">${escapeHtml(loc.title)}</div>
        ${loc.cityOrArea ? `<span class="list-area">${escapeHtml(loc.cityOrArea)}</span>` : ''}
        ${metaText ? `<span class="list-meta">${escapeHtml(metaText)}</span>` : ''}
      </div>
    </li>
  `;
}


/* ============================================================
   11. FOCUS — Sélection d'un lieu (synchronisation carte ↔ liste)
   ============================================================ */
/**
 * Centre la carte sur un lieu, ouvre sa popup et met à jour la liste.
 */
function focusLocation(id) {
  const loc    = state.locations.find((l) => l.id === id);
  const marker = state.markers[id];
  if (!loc || !marker) return;

  setActiveItem(id);
  setUrlHash(id);

  if (isMobile()) {
    // Mobile : recentre simple puis card
    state.map.setView([loc.latitude, loc.longitude], CONFIG.listClickZoom, { animate: true });
    showMobileCard(loc);
    return;
  }

  // Desktop : recentre TOUJOURS avec offset pour la sidebar
  // (centre = milieu de la zone visible à droite de la sidebar)
  const sidebarWidth = getSidebarWidth();
  const target       = L.latLng(loc.latitude, loc.longitude);
  const zoom         = Math.max(state.map.getZoom(), CONFIG.listClickZoom);
  const point        = state.map.project(target, zoom);
  point.x           -= sidebarWidth / 2;
  const center       = state.map.unproject(point, zoom);

  state.map.setView(center, zoom, { animate: true });
  marker.openPopup();
}

/** Largeur réelle de la sidebar desktop (0 sur mobile). */
function getSidebarWidth() {
  if (isMobile()) return 0;
  const sb = document.getElementById('sidebar');
  return sb ? sb.getBoundingClientRect().width : 340;
}

/**
 * Définit l'item actif visuellement dans la liste et sur la carte.
 */
function setActiveItem(id) {
  state.activeItemId = id;

  document.querySelectorAll('.list-item').forEach((el) => {
    const isActive = el.dataset.id === id;
    el.classList.toggle('active', isActive);
    if (isActive) {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  });
}


/* ============================================================
   12. FIT BOUNDS — Cadrage automatique de la carte
   ============================================================ */
/**
 * Ajuste la vue de la carte pour englober tous les lieux donnés.
 */
function fitBounds(locations) {
  if (!locations || locations.length === 0) return;

  if (locations.length === 1) {
    state.map.setView(
      [locations[0].latitude, locations[0].longitude],
      CONFIG.listClickZoom,
      { animate: true }
    );
    return;
  }

  const bounds = L.latLngBounds(locations.map((l) => [l.latitude, l.longitude]));
  state.map.fitBounds(bounds, {
    padding: CONFIG.fitBoundsPadding,
    maxZoom: 15,
    animate: true,
  });
}


/* ============================================================
   13. FILTRES UI — Pills de catégorie
   ============================================================ */
function setupFilters() {
  const bar = document.getElementById('filter-bar');

  // Pill "Tous"
  const allPill = createPillElement('all', 'Tous', null);
  allPill.classList.add('active');
  allPill.setAttribute('aria-pressed', 'true');
  allPill.addEventListener('click', () => {
    state.activeCategories.clear();
    syncFilterPillsUI();
    applyFilters();
  });
  bar.appendChild(allPill);

  // Pill par catégorie
  CATEGORIES.forEach((cat) => {
    const pill = createPillElement(cat.id, cat.label, cat.color);
    pill.addEventListener('click', () => {
      // Toggle de la catégorie sélectionnée
      if (state.activeCategories.has(cat.id)) {
        state.activeCategories.delete(cat.id);
      } else {
        state.activeCategories.add(cat.id);
      }
      syncFilterPillsUI();
      applyFilters();
    });
    bar.appendChild(pill);
  });
}

/**
 * Crée un élément button pour une pill de filtre.
 */
function createPillElement(id, label, color) {
  const btn = document.createElement('button');
  btn.className          = 'filter-pill';
  btn.dataset.category   = id;
  btn.setAttribute('aria-pressed', 'false');
  btn.type               = 'button';

  if (id === 'all' || !color) {
    btn.textContent = label;
  } else {
    btn.innerHTML = `<span class="pill-dot" style="--category-color:${color}" aria-hidden="true"></span>${escapeHtml(label)}`;
  }

  return btn;
}

/**
 * Synchronise l'état visuel de toutes les pills avec state.activeCategories.
 */
function syncFilterPillsUI() {
  document.querySelectorAll('.filter-pill').forEach((pill) => {
    const id = pill.dataset.category;
    const isActive = id === 'all'
      ? state.activeCategories.size === 0
      : state.activeCategories.has(id);

    pill.classList.toggle('active', isActive);
    pill.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  });
}


/* ============================================================
   14. RECHERCHE — Champ texte avec debounce
   ============================================================ */
function setupSearch() {
  const input    = document.getElementById('search-input');
  const clearBtn = document.getElementById('search-clear');
  let debounceTimer;

  input.addEventListener('input', () => {
    state.searchQuery = input.value;
    clearBtn.hidden   = !input.value;

    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(applyFilters, 200);
  });

  clearBtn.addEventListener('click', () => {
    input.value       = '';
    state.searchQuery = '';
    clearBtn.hidden   = true;
    input.focus();
    applyFilters();
  });

  // Effacer la recherche avec Echap
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      input.value = '';
      state.searchQuery = '';
      clearBtn.hidden = true;
      applyFilters();
      input.blur();
    }
  });
}



/* ============================================================
   15. MOBILE CARD — Card d'info en bas qui apparaît au tap d'un marqueur
   
   Architecture ultra-simple :
   • Marqueur tapé → showMobileCard(loc) → card slide up
   • Bouton X tapé → hideMobileCard() → card slide down
   • Tap sur la carte ailleurs → hideMobileCard()
   
   Pas de drag, pas de modal, pas de gestes complexes.
   ============================================================ */

function setupMobileCard() {
  const card     = document.getElementById('mobile-card');
  const closeBtn = document.getElementById('mobile-card-close');
  if (!card || !closeBtn) return;

  // Bouton X : ferme la card. C'est le SEUL moyen de fermer.
  // (On a essayé de fermer aussi au tap sur la carte mais ça causait
  // des bugs en cascade avec les events Leaflet sur iOS Chrome iframe.)
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    hideMobileCard();
  });
}

/* ============================================================
   MOBILE LIST PANEL — Liste accessible via bouton flottant
   
   Architecture identique à mobile-card (qui marche) :
   • display: none/flex selon data-state
   • position: fixed (fiabilité iOS Chrome iframe)
   • Aucune animation
   • Ouvre/ferme uniquement par les boutons (pas de drag)
   ============================================================ */
function setupMobileListPanel() {
  const openBtn  = document.getElementById('mobile-list-btn');
  const panel    = document.getElementById('mobile-list-panel');
  const closeBtn = document.getElementById('mobile-list-panel-close');
  if (!openBtn || !panel || !closeBtn) return;

  openBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    openMobileListPanel();
  });

  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    closeMobileListPanel();
  });
}

function openMobileListPanel() {
  const panel = document.getElementById('mobile-list-panel');
  if (!panel) return;
  // Si la card est ouverte, la fermer d'abord (évite la superposition)
  hideMobileCard();
  panel.dataset.state = 'visible';
  panel.setAttribute('aria-hidden', 'false');
}

function closeMobileListPanel() {
  const panel = document.getElementById('mobile-list-panel');
  if (!panel) return;
  panel.dataset.state = 'hidden';
  panel.setAttribute('aria-hidden', 'true');
}

/**
 * Affiche la card d'info mobile pour un lieu.
 * Simple : on change data-state, le CSS s'occupe du display.
 */
function showMobileCard(loc) {
  const card    = document.getElementById('mobile-card');
  const content = document.getElementById('mobile-card-content');
  if (!card || !content) return;

  // Injecte le contenu (même HTML que la popup desktop)
  content.innerHTML = buildPopupHTML(loc);

  // Sur mobile : transformer les liens texte+icône en icônes seules.
  content.querySelectorAll('.popup-link').forEach(link => {
    const label = link.textContent.trim();
    if (label) link.setAttribute('aria-label', label);
    link.classList.add('popup-link--icon-only');
  });

  // Description "Lire la suite" — tronquage manuel en JS pour fiabilité.
  // On stocke le texte complet et on affiche une version courte par défaut.
  const desc = content.querySelector('.popup-description');
  const full = (loc.shortDescription || '').trim();
  const SHORT_LEN = 110;

  if (desc && full.length > SHORT_LEN) {
    const short = full.slice(0, SHORT_LEN).replace(/\s+\S*$/, '') + '…';
    desc.textContent = short;

    const expandBtn = document.createElement('button');
    expandBtn.type = 'button';
    expandBtn.className = 'popup-desc-expand';
    expandBtn.textContent = 'Lire la suite';
    let isExpanded = false;

    expandBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      isExpanded = !isExpanded;
      desc.textContent = isExpanded ? full : short;
      expandBtn.textContent = isExpanded ? 'Réduire' : 'Lire la suite';
    });
    // Insère le bouton APRÈS la description, sur sa propre ligne
    desc.insertAdjacentElement('afterend', expandBtn);
  }

  card.dataset.state = 'visible';
  card.setAttribute('aria-hidden', 'false');
}

/**
 * Masque la card d'info mobile.
 */
function hideMobileCard() {
  const card = document.getElementById('mobile-card');
  if (!card) return;
  card.dataset.state = 'hidden';
  card.setAttribute('aria-hidden', 'true');
  if (state.activeItemId) setActiveItem(null);
  clearUrlHash();
}

function setupResetButton() {
  document.getElementById('reset-filters').addEventListener('click', resetAllFilters);
}

function resetAllFilters() {
  state.activeCategories.clear();
  state.searchQuery = '';
  const input = document.getElementById('search-input');
  const clear = document.getElementById('search-clear');
  if (input) { input.value = ''; }
  if (clear)  { clear.hidden = true; }
  syncFilterPillsUI();
  applyFilters();
}


/* ============================================================
   16. HELPERS UI
   ============================================================ */
function updateEmptyState(isEmpty) {
  document.getElementById('empty-state').hidden = !isEmpty;
}

function updateResultsCount(count) {
  const el    = document.getElementById('results-count');
  const badge = document.getElementById('mobile-list-btn-count');

  if (el) {
    el.textContent = count === 0
      ? 'Aucun résultat'
      : `${count} lieu${count > 1 ? 'x' : ''} affiché${count > 1 ? 's' : ''}`;
  }
  if (badge) {
    badge.textContent = count;
  }
}

/**
 * Met à jour le compteur de progression "X/100 vidéos" dans le header.
 * Le total final est 100 (objectif du projet Archibron). Le compteur
 * affiche combien de lieux sont actuellement publiés.
 */
function updateProgressCounter() {
  const el = document.getElementById('progress-counter');
  if (!el) return;
  const published = state.locations.length;
  el.textContent = `${published}/100`;
}

/* ============================================================
   INSTAGRAM THUMBNAILS
   
   Si CONFIG.instagramOembedToken est renseigné, charge les
   thumbnails via l'API oEmbed de Meta et les injecte dans
   les images de la liste et des popups.
   
   Pour obtenir un token (gratuit) :
   1. developers.facebook.com → créer une app "Consumer"
   2. Ajouter le produit "Instagram Basic Display"
   3. Récupérer un User Access Token
   4. Coller dans CONFIG.instagramOembedToken
   ============================================================ */
async function loadInstagramThumbnails() {
  if (!CONFIG.instagramOembedToken) return;

  const toFetch = state.locations.filter(l => l.instagramShortcode && !l._thumbLoaded);
  if (toFetch.length === 0) return;

  console.log(`[Archibron] Chargement de ${toFetch.length} thumbnails Instagram…`);

  const results = {};

  await Promise.allSettled(toFetch.map(async (loc) => {
    try {
      const url = `https://graph.facebook.com/v18.0/instagram_oembed?url=${encodeURIComponent(loc.instagramUrl)}&fields=thumbnail_url&access_token=${CONFIG.instagramOembedToken}`;
      const res = await fetch(url);
      if (!res.ok) return;
      const data = await res.json();
      if (data.thumbnail_url) {
        results[loc.id] = data.thumbnail_url;
        loc.imageUrl     = data.thumbnail_url;
        loc._thumbLoaded = true;
      }
    } catch (_) {}
  }));

  // Log pour copier dans le JSON (production sans token)
  if (Object.keys(results).length > 0) {
    console.log('[Archibron] URLs thumbnails récupérées (à copier dans locations.json) :');
    Object.entries(results).forEach(([id, url]) => console.log(`  "${id}": "${url}"`));

    // Rafraîchir les images dans la liste déjà rendue
    document.querySelectorAll('.list-thumb[data-id]').forEach(img => {
      const loc = state.locations.find(l => l.id === img.dataset.id);
      if (loc && loc.imageUrl) img.src = loc.imageUrl;
    });
  }
}


/* ============================================================
   17. PARTAGE — Bouton "Partager" sur chaque card
   
   Délégation d'événements : on écoute les clics sur tout le document
   et on filtre sur .popup-link--share. Évite d'attacher un handler
   à chaque card recréée dynamiquement.
   ============================================================ */
function setupShareClicks() {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.popup-link--share');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    const id = btn.dataset.shareId;
    const loc = state.locations.find(l => l.id === id);
    if (loc) shareLocation(loc, btn);
  });
}

/**
 * Partage un lieu : si l'API Web Share est dispo (mobile principalement),
 * ouvre la feuille de partage native. Sinon, copie l'URL dans le presse-papier
 * et affiche un toast.
 */
async function shareLocation(loc, btn) {
  const url = `${window.location.origin}${window.location.pathname}#${loc.id}`;
  const shareData = {
    title: `${loc.title} — Archibron`,
    text:  `Découvrez ${loc.title}${loc.architect ? ' par ' + loc.architect : ''} sur la carte Archibron`,
    url,
  };

  try {
    if (navigator.share && navigator.canShare && navigator.canShare(shareData)) {
      await navigator.share(shareData);
      return;
    }
  } catch (err) {
    // L'utilisateur a annulé, ou l'iframe interdit le share — on tombe sur le clipboard
  }

  try {
    await navigator.clipboard.writeText(url);
    showShareFeedback(btn, 'Lien copié');
  } catch {
    // Si le clipboard ne marche pas (iframe + perms), montre l'URL pour copie manuelle
    prompt('Copiez ce lien :', url);
  }
}

/**
 * Affiche un petit feedback "Lien copié" sur le bouton pendant 1.5s.
 */
function showShareFeedback(btn, msg) {
  if (!btn) return;
  const original = btn.innerHTML;
  btn.innerHTML = `<span style="font-size:12px;font-weight:600">✓ ${msg}</span>`;
  btn.classList.add('popup-link--copied');
  setTimeout(() => {
    btn.innerHTML = original;
    btn.classList.remove('popup-link--copied');
  }, 1500);
}


/* ============================================================
   18. ROUTAGE URL — Hash de l'URL pour partage direct
   
   Format : https://exlabb.github.io/#yoyogi-gymnasium
   
   Quand l'utilisateur arrive sur une URL avec hash, on ouvre
   automatiquement le lieu. Quand il clique un lieu, on met à jour
   l'URL pour qu'il puisse la copier-coller.
   ============================================================ */
function setupHashRouting() {
  // Écoute les changements de hash (back/forward navigation)
  window.addEventListener('hashchange', () => {
    const id = window.location.hash.replace(/^#/, '');
    if (!id) return;
    const loc = state.locations.find(l => l.id === id);
    if (loc) focusLocation(id);
  });
}

/**
 * Au chargement, si l'URL a un hash valide, ouvre le lieu correspondant.
 * On attend que les marqueurs soient en place avant de focus.
 */
function handleInitialHash() {
  const id = window.location.hash.replace(/^#/, '');
  if (!id) return;
  const loc = state.locations.find(l => l.id === id);
  if (!loc) return;

  // Délai pour laisser la carte et les marqueurs se stabiliser,
  // puis on focus avec zoom direct (pas d'animation au chargement).
  setTimeout(() => {
    setActiveItem(id);
    const sidebarWidth = getSidebarWidth();
    const target       = L.latLng(loc.latitude, loc.longitude);
    const zoom         = CONFIG.listClickZoom;
    const point        = state.map.project(target, zoom);
    point.x           -= sidebarWidth / 2;
    const center       = state.map.unproject(point, zoom);
    state.map.setView(center, zoom, { animate: false });

    if (isMobile()) {
      showMobileCard(loc);
    } else {
      state.markers[id]?.openPopup();
    }
  }, 350);
}

/**
 * Met à jour l'URL avec un hash, SANS déclencher de navigation
 * (replaceState au lieu de pushState).
 */
function setUrlHash(id) {
  if (window.location.hash === `#${id}`) return;
  history.replaceState(null, '', `${window.location.pathname}#${id}`);
}

/**
 * Nettoie le hash de l'URL.
 */
function clearUrlHash() {
  if (!window.location.hash) return;
  history.replaceState(null, '', window.location.pathname + window.location.search);
}



/* ============================================================
   19. UTILITAIRES
   ============================================================ */
/**
 * Échappe les caractères HTML pour éviter les injections XSS.
 */
function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g,  '&amp;')
    .replace(/</g,  '&lt;')
    .replace(/>/g,  '&gt;')
    .replace(/"/g,  '&quot;')
    .replace(/'/g,  '&#039;');
}

/**
 * Retourne la définition de catégorie par son id.
 */
function getCategoryById(id) {
  return CATEGORIES.find((c) => c.id === id) || null;
}
