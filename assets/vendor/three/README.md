# three.js r170

A copy of [three.js](https://threejs.org) (MIT license, see `LICENSE`), used by the 3D globe in `js/globe-3d.js`.

It's kept in the repo instead of loaded from a CDN so the site works the same for every fork, with no build step. Only `three.module.min.js` is included, straight from the `three@0.170.0` npm package.

The page only downloads it on devices that support WebGL, and only once the globe is on screen.
