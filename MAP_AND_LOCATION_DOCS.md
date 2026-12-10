# Map & Location Picker — Functional & Technical Documentation

Both the **Customer User Address** screen and **Owner Branch Address** screen share the same interactive map-picker architecture, powered by `react-native-maps`, `expo-location`, a unified geocoding/search service, and MongoDB `2dsphere` geospatial storage.

---

## 1. Key Files

### Frontend (`cloudkitchenfrontend`)
- **User Address Map**: `src/screens/address/AddAddressScreen.tsx`
- **Branch Address Map**: `src/screens/owner/AddBranchScreen.tsx`
- **Unified Location & Geocoding Service**: `src/services/locationSearch.ts`
- **Expo / Native Config**: `app.config.js`, `app.json`, `package.json`

### Backend (`cloudkitchenbackend`)
- **User Address Model & API**: `src/modules/user/address.model.ts`, `app/api/users/addresses/route.ts`
- **Branch Model & APIs**: `src/modules/branch/branch.model.ts`, `app/api/owner/branches/route.ts`, `app/api/branches/nearest/route.ts`
- **Delivery Distance Calculation**: `src/modules/order/order.service.ts`

---

## 2. User & Owner Flow

1. **Initial Load**
   - **Edit mode**: Reads `location.coordinates` (`[longitude, latitude]`) from the existing address or branch and animates the map to that exact spot.
   - **Create mode**: Requests foreground GPS permission and centers the map on the device's current GPS position (falls back to Ahmedabad `23.0225, 72.5714` if permission is denied or GPS times out).
2. **Fixed Center-Pin Dragging**
   - Instead of dragging a marker, the pin remains fixed at the center of the `MapView` while the user pans and zooms the map underneath.
   - `onRegionChange` updates the callout to `"Locating..."`; `onRegionChangeComplete` triggers debounced reverse geocoding.
3. **2-Stage Expandable Map / Form**
   - Uses `Animated.Value` (`expandAnim`, `keyboardMapAnim`) to smoothly transition between an expanded **Map Focus** height and a collapsed **Mini-Map** height when filling address fields or opening the keyboard, with a `"Tap to view full map"` pill to re-expand.
4. **"Use Current Location" Button**
   - Floating button on the map (and inside the search modal) that acquires a fresh GPS fix, animates the map, and auto-fills address fields.
5. **Full-Screen Location Search Modal**
   - Tapping the top search bar opens a modal showing **Nearby Locations** (when query is empty) or live **Search Results** (when typing `>= 2` characters), displaying distance labels (`m` / `km`) and biasing results to the active state.
6. **Auto-Fill + Manual Override**
   - Selecting a search result or panning the pin auto-populates `addressLine1` / `addressLine`, `landmark` / `addressLine2`, `city`, `state`, and `pincode`, while allowing manual edits before saving.

---

## 3. Technical Architecture

### A. Map Rendering & Native Config
- **Packages**:
  - `react-native-maps` (`1.29.11`)
  - `expo-location` (`~58.0.20`)
- **Provider**:
  - Android uses `PROVIDER_GOOGLE`; iOS uses Apple Maps (`undefined` default provider).
  - Configured via `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` in `app.config.js` and `android.config.googleMaps.apiKey` in `app.json`.
- **Permissions**:
  - Android: `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`
  - iOS: `NSLocationWhenInUseUsageDescription`
- **Camera & Thresholds**:
  - `initialRegion` uses `latitudeDelta: 0.0022`, `longitudeDelta: 0.0022` (street-level zoom).
  - `onRegionChangeComplete` applies a `> 0.00004` degree threshold (~4.4 m) before calling `handleLocationChange` to prevent redundant geocoding loops.
  - Reverse geocoding is debounced with `geocodeTimeoutRef` (`setTimeout`).

### B. GPS Lock Strategy (`getCurrentGPSLocation`)
Located in `src/services/locationSearch.ts`, GPS acquisition uses a 3-tier fallback with `Promise.race` timeouts:
1. `Location.Accuracy.High` (satellite lock, 6.5s timeout).
2. `Location.Accuracy.Balanced` (3s timeout) if high-accuracy times out.
3. `Location.getLastKnownPositionAsync()` as a final fallback.

### C. Multi-Provider Place Search (`searchPlaces` & `getNearbyPlaces`)
- **Nearby**: Calls `https://photon.komoot.io/api/` biased by `lat`/`lon` and `currentState` (3.5s `AbortController` timeout).
- **Place Search**: Runs **3 providers in parallel** via `Promise.allSettled` and deduplicates results by rounded coordinates (`lat.toFixed(4),lng.toFixed(4)`):
  1. **Photon (OSM)** (`photon.komoot.io`) — fast autocomplete with `lat`/`lon` bias.
  2. **Native Geocoder** (`Location.geocodeAsync` + `Location.reverseGeocodeAsync`) — Google Play Services (Android) / Apple Maps (iOS), scoped to `targetState`.
  3. **Nominatim (OSM)** (`nominatim.openstreetmap.org/search`) — `countrycodes=in` with a `±0.5°` `viewbox` around user coordinates.
- Distance labels (`m` / `km`) are computed client-side using the Haversine formula (`calculateDistanceLabel`).

### D. Reverse Geocoding (`reverseGeocodeCoords`)
1. Calls native `Location.reverseGeocodeAsync({ latitude, longitude })` first.
2. If `formattedAddress`, `city`, `state`, or `pincode` is missing, falls back to OpenStreetMap Nominatim (`/reverse`).
3. Post-processes fields:
   - Deduplicates repeated tokens via `deduplicateAddressTokens` (case-insensitive).
   - Strips `"District"`, `"City"`, `"Taluka"` suffixes from `city`.
   - Normalizes `state` against `INDIAN_STATES` and caches it in `lastKnownState` (default `'Gujarat'`).
   - Extracts a 6-digit numeric `pincode`.

### E. Backend Storage & Geospatial Queries
- **GeoJSON Format**: Both `Address` and `Branch` store coordinates in GeoJSON `Point` format with **`[longitude, latitude]`** order:
  ```ts
  location: {
    type: 'Point',
    coordinates: [longitude, latitude],
  }
  ```
- **2dsphere Index**: Both `addressSchema` and `branchSchema` define `schema.index({ location: '2dsphere' })`.
- **Nearest Branch Lookup**: `GET /api/branches/nearest` uses MongoDB `$near` with `$geometry: { type: 'Point', coordinates: [lng, lat] }` to return branches sorted from nearest to farthest.
- **Delivery Fee Distance**: `order.service.ts` uses `haversineKm` between the saved `Address.location.coordinates` and `Branch.location.coordinates` to calculate delivery distance and range-based delivery charges.

---

## 4. User Address vs. Branch Address Comparison

| Aspect | User Address (`AddAddressScreen.tsx`) | Branch Address (`AddBranchScreen.tsx`) |
|---|---|---|
| **Role** | Customer | Kitchen Owner |
| **Pin Accent** | Gold (`#C9A227` / `#F2D46B`) | Emerald (`#059669` / `#10B981`) |
| **Extra Fields** | Address label (`Home` / `Work` / `Other`), `contactNumber`, `isDefault` | Branch `name`, `phone`, `upiId`, `acceptedPaymentMethods` (`cash`, `upi`), `isLive` |
| **API Endpoint** | `POST /api/users/addresses` | `POST /api/owner/branches` |
| **Primary Use** | Checkout delivery address & delivery fee calculation | Customer nearest-outlet lookup (`$near`) & navigation |
