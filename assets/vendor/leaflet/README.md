# Leaflet 1.9.4

A copy of [Leaflet](https://leafletjs.com) (BSD 2-Clause license, see `LICENSE`), used by the satellite view in `js/local-satellite.js`.

Kept in the repo so the site works the same for every fork, with no build step. Only `leaflet.js` and `leaflet.css` are included, straight from the `leaflet@1.9.4` npm package. The page only downloads them once the local card comes near the screen.
