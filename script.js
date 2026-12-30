// Background globe, based on the map in Film Viz. It turns slowly, can be
// dragged, and the country under the mouse lights up, rises and shows its name.
// Everything it needs is in the vendor folder.
//
// The globe starts in the center. As the page scrolls to the second section, it
// shrinks and tucks itself into the lower left corner, where it keeps turning.
// The country effects only work while the globe is large.
//
// Building the globe takes a moment, so the page opens with a picture of it
// that fades in slowly. Once the real globe is ready, it takes over from the
// picture and starts to turn. The pictures in the images folder show the globe
// exactly as it starts out, so they need to be made again if START, HEIGHT,
// the camera distance or the colors change.

const COLORS = {
  ocean: "#050b1c",
  oceanGlow: "#06122b",
  atmosphere: "#3b82f6",
  country: "rgba(11, 22, 49, 0.85)",
  countryHover: "rgba(11, 88, 124, 0.95)",
  border: "rgba(96, 165, 250, 0.7)",
  borderHover: "#e0f2fe",
  side: "rgba(34, 211, 238, 0.12)",
  star: "#5b6c8f",
};

const START = { lat: 25, lng: -40 };
const HEIGHT = 0.004;
const HOVER_HEIGHT = 0.04;
const STAR_COUNT = 2500;
const HANDOVER_MS = 900;
const BUTTON_SCROLL_MS = 750; // how long "View my work" takes to scroll down
const FIELD_OF_VIEW = 50; // of globe.gl's camera, in degrees

// The globe's size in the corner: a share of the screen's shorter side, up to a
// maximum in pixels. The margin is the space between the globe and the edges.
const CORNER_SHARE = 0.2;
const MAX_CORNER_SIZE = 104;
const CORNER_MARGIN = 28;
const TUCKED_BELOW = 0.6; // the country effects stop when it's smaller than this

// All longitudes are turned by this much. Countries that cross the edge of the
// map at 180 degrees are extremely slow to build: Russia alone took seconds.
// This moves the edge to the Bering Strait, where no large country crosses it.
const MAP_TURN = -11;

const SCRIPTS = [
  "vendor/topojson-client.min.js",
  "vendor/globe.gl.min.js",
  "vendor/world-map.js",
];

const layer = document.getElementById("globe-layer");
const work = document.getElementById("work");
const workButton = document.getElementById("work-button");
const host = document.getElementById("globe");
const still = document.getElementById("globe-still");
let liveGlobe = null;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const portrait = window.matchMedia("(orientation: portrait)");

function turnLongitude(lng) {
  const turned = lng + MAP_TURN;
  return turned < -180 ? turned + 360 : turned;
}

// How far away the camera sits, in globe radiuses. Tall, narrow screens need
// more distance, or the globe would be cut off at the sides.
function cameraAltitude() {
  return portrait.matches ? 2.9 : 1.9;
}

// The globe's size on the screen, as a share of the screen's height.
function globeSize() {
  const angle = Math.asin(1 / (1 + cameraAltitude()));
  return Math.tan(angle) / Math.tan((FIELD_OF_VIEW / 2) * (Math.PI / 180));
}

// Where the globe belongs at the current scroll position: how far from the
// center, in pixels, and how much smaller than in the first section.
function globePlace() {
  const width = layer.clientWidth;
  const height = layer.clientHeight;
  const scrolled = Math.min(1, Math.max(0, window.scrollY / work.offsetTop));
  const progress = scrolled * scrolled * (3 - 2 * scrolled); // eases in and out

  const cornerSize = Math.min(MAX_CORNER_SIZE, CORNER_SHARE * Math.min(width, height));
  const fromEdge = CORNER_MARGIN + cornerSize / 2;
  return {
    x: (fromEdge - width / 2) * progress,
    y: (height / 2 - fromEdge) * progress,
    scale: 1 + (cornerSize / (globeSize() * height) - 1) * progress,
  };
}

// Moves the picture and, once it exists, the real globe. The real one is moved
// through its camera, so that the stars still fill the whole screen and the
// mouse still finds the right country.
function placeGlobe() {
  const { x, y, scale } = globePlace();
  layer.style.setProperty("--globe-x", `${x}px`);
  layer.style.setProperty("--globe-y", `${y}px`);
  layer.style.setProperty("--globe-scale", scale);
  layer.classList.toggle("tucked", scale < TUCKED_BELOW);

  if (!liveGlobe) return;
  liveGlobe.camera().zoom = scale;
  liveGlobe.camera().updateProjectionMatrix();
  liveGlobe.globeOffset([x, y]);
}

// Draws the stars apart from the globe. Otherwise they would be pulled into the
// corner together with it.
function keepStarsInPlace(globe, stars) {
  const STAR_LAYER = 1;
  const renderer = globe.renderer();
  const scene = globe.scene();
  const camera = globe.camera();
  stars.layers.set(STAR_LAYER);

  globe.postProcessingComposer().render = () => {
    const { zoom, view } = camera;
    camera.zoom = 1;
    camera.view = null;
    camera.updateProjectionMatrix();
    camera.layers.set(STAR_LAYER);
    renderer.render(scene, camera);

    camera.zoom = zoom;
    camera.view = view;
    camera.updateProjectionMatrix();
    camera.layers.set(0);
    renderer.autoClear = false; // draw the globe on top of the stars
    renderer.render(scene, camera);
    renderer.autoClear = true;
  };
}

// Stars scattered evenly in every direction, far behind the globe.
function createStars() {
  return Array.from({ length: STAR_COUNT }, () => ({
    lat: (Math.asin(2 * Math.random() - 1) * 180) / Math.PI,
    lng: Math.random() * 360 - 180,
    altitude: 8 + Math.random() * 6,
  }));
}

function createCountries() {
  const countries = topojson.feature(WORLD_MAP, WORLD_MAP.objects.countries).features;
  const turnRing = (ring) => ring.map(([lng, lat]) => [turnLongitude(lng), lat]);
  for (const { geometry } of countries) {
    geometry.coordinates =
      geometry.type === "Polygon"
        ? geometry.coordinates.map(turnRing)
        : geometry.coordinates.map((polygon) => polygon.map(turnRing));
  }
  return countries;
}

function createGlobe() {
  let hovered = null;

  const globe = new Globe(host, { animateIn: false })
    .width(host.clientWidth)
    .height(host.clientHeight)
    .backgroundColor("rgba(0, 0, 0, 0)")
    .showGraticules(true)
    .atmosphereColor(COLORS.atmosphere)
    .atmosphereAltitude(0.18)
    .particlesData([createStars()])
    .particleAltitude("altitude")
    .particlesColor(() => COLORS.star)
    .particlesSize(1.3)
    .particlesSizeAttenuation(false)
    .polygonsTransitionDuration(0) // the countries must match the picture at once
    .polygonSideColor(() => COLORS.side)
    .polygonLabel((country) => `<div class="country-name">${country.properties.name}</div>`)
    .polygonsData(createCountries());

  const material = globe.globeMaterial();
  material.color.set(COLORS.ocean);
  material.emissive.set(COLORS.oceanGlow);
  material.shininess = 4;

  function paint() {
    globe
      .polygonCapColor((c) => (c === hovered ? COLORS.countryHover : COLORS.country))
      .polygonStrokeColor((c) => (c === hovered ? COLORS.borderHover : COLORS.border))
      .polygonAltitude((c) => (c === hovered ? HOVER_HEIGHT : HEIGHT));
  }

  function hover(country) {
    if (country === hovered) return;
    hovered = country;
    paint();
  }

  paint();
  globe.onPolygonHover(hover);
  globe.onPolygonClick(hover); // touch screens have no hover, so a tap does it
  globe.pointerEventsFilter(() => !layer.classList.contains("tucked"));

  globe.pointOfView({
    lat: START.lat,
    lng: turnLongitude(START.lng),
    altitude: cameraAltitude(),
  });

  const controls = globe.controls();
  controls.enableZoom = false; // leave the scroll wheel to the page
  controls.autoRotateSpeed = 0.35;

  // On touch screens, swiping sideways turns the globe and swiping up or down
  // still scrolls the page.
  globe.renderer().domElement.style.touchAction = "pan-y";
  host.addEventListener("pointerdown", (event) => {
    // Without this, every swipe down the page would also tilt the globe a bit.
    const tilt = controls.getPolarAngle();
    const locked = event.pointerType === "touch";
    controls.minPolarAngle = locked ? tilt : 0;
    controls.maxPolarAngle = locked ? tilt : Math.PI;
  }, { capture: true });

  new ResizeObserver(() => {
    globe.width(host.clientWidth).height(host.clientHeight);
    globe.pointOfView({ altitude: cameraAltitude() });
    placeGlobe();
  }).observe(host);

  return globe;
}

function startTurning(globe) {
  const update = () => {
    globe.controls().autoRotate = !reducedMotion.matches;
  };
  update();
  reducedMotion.addEventListener("change", update);
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = resolve;
    script.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.append(script);
  });
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(resolve));
}

// Resolves once the graphics card has finished everything it was given so far.
async function graphicsDone(gl) {
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  while (fence && gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.UNSIGNALED) {
    await nextFrame();
  }
  gl.deleteSync(fence);
}

// Resolves once the countries and stars are in the scene and have been drawn.
async function globeDrawn(globe) {
  const found = {};
  while (!found.polygon || !found.particles) {
    await nextFrame();
    globe.scene().traverse((object) => {
      if (object.__globeObjType) found[object.__globeObjType] = object;
    });
  }
  keepStarsInPlace(globe, found.particles);
  await nextFrame();
  await nextFrame();
  globe.pauseAnimation(); // so that no new work piles up while waiting
  await graphicsDone(globe.renderer().getContext());
  globe.resumeAnimation();
}

async function start() {
  // Start the fade once the picture can be shown, and let the browser draw its
  // first frames before the heavy work begins, so that the fade stays smooth.
  await still.decode().catch(() => {});
  getComputedStyle(still).opacity; // makes sure the fade starts from invisible
  still.classList.add("visible");
  const fadedIn = Promise.all(still.getAnimations().map((a) => a.finished)).catch(() => {});
  await nextFrame();
  await nextFrame();
  await wait(50);

  await Promise.all(SCRIPTS.map(loadScript));
  const globe = createGlobe();
  liveGlobe = globe;
  placeGlobe();

  await Promise.all([globeDrawn(globe), fadedIn]);
  host.classList.add("live");
  still.classList.remove("visible");
  still.classList.add("replaced");
  await wait(HANDOVER_MS);
  globe.polygonsTransitionDuration(300);
  startTurning(globe);
}

// Scrolls to the second section in a fixed time, which the browser's own smooth
// scrolling can't do. Stops if the visitor starts scrolling themselves.
function scrollToWork() {
  const from = window.scrollY;
  const stop = new AbortController();
  for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) {
    window.addEventListener(type, () => stop.abort(), { signal: stop.signal, passive: true });
  }

  const startTime = performance.now();
  function step() {
    if (stop.signal.aborted) return;
    const time = Math.min(1, (performance.now() - startTime) / BUTTON_SCROLL_MS);
    const progress = (1 - Math.cos(Math.PI * time)) / 2; // eases in and out
    window.scrollTo(0, from + (work.offsetTop - from) * progress);
    if (time < 1) requestAnimationFrame(step);
    else stop.abort();
  }
  requestAnimationFrame(step);
}

workButton.addEventListener("click", (event) => {
  // Leave the plain jump for visitors who asked for less motion, and let the
  // browser open the link in a new tab when asked to.
  if (reducedMotion.matches || event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  work.focus({ preventScroll: true }); // so that Tab continues from there
  scrollToWork();
});

// The tabs in the second section. Each tab names the panel it opens in its
// aria-controls, so new tabs only have to be added to index.html.
const tabs = [...document.querySelectorAll(".tab")];

function selectTab(selected) {
  for (const tab of tabs) {
    const active = tab === selected;
    tab.setAttribute("aria-selected", active);
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(tab.getAttribute("aria-controls")).hidden = !active;
  }
}

tabs.forEach((tab, index) => {
  tab.addEventListener("click", () => selectTab(tab));
  tab.addEventListener("keydown", (event) => {
    const next = {
      ArrowRight: tabs[(index + 1) % tabs.length],
      ArrowLeft: tabs[(index - 1 + tabs.length) % tabs.length],
      Home: tabs[0],
      End: tabs[tabs.length - 1],
    }[event.key];
    if (!next || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    selectTab(next);
    next.focus();
  });
});

window.addEventListener("scroll", placeGlobe, { passive: true });
window.addEventListener("resize", placeGlobe);
placeGlobe();

// If the globe can't run, for example without WebGL, the picture simply stays.
start().catch((error) => {
  console.warn("The background globe could not start:", error);
});
