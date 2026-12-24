/*
 * The loading screen: the map of Revere lights up, the camera drops onto Shawmut Street, and the
 * street builds itself while the real loading finishes. There is a day, a sunset and a night version,
 * picked by where the sun is over Revere right now. The game then starts at that time of day.
 *
 * This is a plain script in index.html, not part of the game's code, so it starts before the game has
 * finished downloading. The two clips keep playing smoothly while the page is busy building the city.
 *
 * Test a version with ?time=day, ?time=sunset or ?time=night. ?film=stills shows the version without
 * clips, which players get when their phone blocks video or the last visit ran out of memory.
 *
 * The clips were filmed in the game itself on 24 December 2026. The drop follows the game's own camera to
 * exactly where the car starts (START_SPOT in src/main.ts), so if that moves, the clips need filming again.
 * The end of the drop and the last picture (*-street.webp) show the starting car, DEFAULT_CAR in
 * src/game/carController.ts, so if that changes, they need its picture instead.
 * Talks to src/main.ts through window.revereLoading.
 */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const overlay = $('loading-overlay');
  const bar = $('loading-bar');
  const status = $('loading-status');
  const percent = $('film-percent');
  const place = $('film-place');
  const base = $('film-base');
  const map = $('film-map');
  const dive = $('film-dive');
  const street = $('film-street');
  const skip = $('film-skip');
  const params = new URLSearchParams(location.search);

  /** How far each part of the film carries the loading bar. */
  const MAP_END = 50;
  const DIVE_END = 62;
  /** Loading has to get this far before the camera drops, so a slow load waits on the lit map. */
  const DIVE_FROM = 44;

  /** Where the sun is over Revere: 'day', 'golden' (within about an hour of sunrise or sunset) or 'night'. */
  function sunOverRevere(now) {
    const rad = Math.PI / 180;
    const lat = 42.41 * rad;
    const minutes = now.getUTCHours() * 60 + now.getUTCMinutes();
    const start = Date.UTC(now.getUTCFullYear(), 0, 1);
    const g = ((2 * Math.PI) / 365) * ((now.getTime() - start) / 864e5 - 0.5);
    const equation =
      229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    const tilt =
      0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) -
      0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    const halfDay = (4 * Math.acos(Math.cos(90.833 * rad) / (Math.cos(lat) * Math.cos(tilt)) - Math.tan(lat) * Math.tan(tilt))) / rad;
    const noon = 720 + 4 * 70.995 - equation;
    const fromNoon = Math.abs(((minutes - noon + 720 + 1440) % 1440) - 720);
    return fromNoon < halfDay - 60 ? 'day' : fromNoon < halfDay + 30 ? 'golden' : 'night';
  }

  const testing = ['1', 'true'].includes(params.get('bench'));
  const asked = { day: 'day', sunset: 'golden', sunrise: 'golden', golden: 'golden', night: 'night' }[params.get('time') || ''];
  const timeOfDay = asked || (testing ? 'day' : sunOverRevere(new Date()));
  const look = timeOfDay === 'golden' ? 'sunset' : timeOfDay;
  overlay.dataset.look = look;

  /** True when the last visit to this phone ended in a crash (see src/game/phoneMode.ts): keep it light. */
  function lastVisitCrashed() {
    try {
      const v = JSON.parse(localStorage.getItem('revere_phone_boot') || 'null');
      return Boolean(v && (v.loading || v.crashes > 0));
    } catch {
      return false;
    }
  }

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let useStills = calm || params.get('film') === 'stills' || lastVisitCrashed();

  /** 'map', 'dive', 'build' or 'out'. */
  let phase = 'map';
  let real = 0;
  let shown = 0;
  let ready = false;
  let readyAt = 0;
  let closed = false;
  let held = '';
  let raf = 0;
  let before = 0;
  let settle = () => {};
  const steps = [[0, 'Starting up…']];
  const finished = new Promise((resolve) => (settle = resolve));

  const file = (name) => `./loading/${look}-${name}`;
  const setPhase = (p) => {
    phase = p;
    overlay.dataset.phase = p;
  };
  const text = (el, value) => {
    if (el.textContent !== value) el.textContent = value;
  };

  function toStills() {
    if (useStills || phase !== 'map') return;
    useStills = true;
    base.src = file('map.webp');
    map.hidden = true;
  }

  function startDive() {
    setPhase('dive');
    dive.play().then(
      () => {},
      () => startBuild()
    );
    const show = () => dive.classList.add('on');
    // The clip opens on the map's last picture, so showing it once it has one makes the cut invisible
    if ('requestVideoFrameCallback' in dive) dive.requestVideoFrameCallback(show);
    else dive.addEventListener('timeupdate', show, { once: true });
  }

  function startBuild() {
    if (phase === 'build' || phase === 'out') return;
    setPhase('build');
    text(place, 'Shawmut Street');
  }

  let swept = 0;
  function sweepTo(p) {
    if (p <= swept + 0.004 && p < 1) return;
    swept = p;
    overlay.style.setProperty('--left', `${((1 - p) * 100).toFixed(2)}%`);
  }

  /** Fades the loading screen into the running game. */
  function leave() {
    if (phase === 'out') return;
    setPhase('out');
    skip.classList.add('hidden');
    settle();
    setTimeout(close, 750);
  }

  function close() {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    overlay.classList.add('hidden');
    removeEventListener('keydown', skipNow);
    for (const v of [map, dive]) {
      v.pause();
      v.removeAttribute('src');
      v.load();
    }
    for (const i of [base, street]) i.removeAttribute('src');
    settle();
  }

  function skipNow() {
    if (ready) leave();
  }

  function step(now) {
    if (closed) return;
    raf = requestAnimationFrame(step);
    let limit = 100;
    if (phase === 'map') {
      if (useStills) {
        limit = DIVE_END;
        if (real >= DIVE_END) startBuild();
      } else {
        limit = map.duration ? MAP_END * Math.min(1, map.currentTime / map.duration) : 2;
        // A slow connection: the game is ready but the clips are not here yet, so do without them
        const late = ready && now - readyAt > 1200 && !map.ended && map.readyState < 3;
        if (late) startBuild();
        else if (map.ended && (real >= DIVE_FROM || ready)) {
          if (dive.readyState >= 3) startDive();
          else if (dive.error || (ready && now - readyAt > 1200)) startBuild();
        }
      }
    } else if (phase === 'dive') {
      const at = dive.duration ? dive.currentTime / dive.duration : 0;
      limit = MAP_END + (DIVE_END - MAP_END) * at;
      if (at > 0.55) text(place, 'Shawmut Street');
      if (dive.ended) startBuild();
    }
    const goal = Math.min(real, limit, ready ? 100 : 99);
    // Catches up in about a quarter of a second, however few pictures the busy page manages to draw
    shown += (goal - shown) * (Math.abs(goal - shown) < 0.4 ? 1 : 1 - Math.exp(-(now - before) / 90));
    before = now;
    text(percent, `${Math.round(shown)}%`);
    bar.style.transform = `scaleX(${(shown / 100).toFixed(4)})`;
    text(status, held || steps.filter((s) => shown >= s[0] - 0.5).pop()[1]);
    if (phase === 'build') {
      sweepTo(ready ? 1 : Math.max(0, (real - DIVE_END) / (100 - DIVE_END)) * 0.94);
      if (ready && shown >= 99.6 && !leaving) {
        leaving = true;
        setTimeout(leave, calm ? 300 : 950);
      }
    }
  }
  let leaving = false;

  window.revereLoading = {
    /** 'day', 'golden' or 'night': the time of day the game should start at. */
    timeOfDay,
    /** Real loading progress from 0 to 100, and what is being built. */
    progress(pct, message) {
      real = Math.max(real, pct);
      held = '';
      if (message && steps[steps.length - 1][1] !== message) steps.push([pct, message]);
      if (testing) {
        text(status, message);
        bar.style.transform = `scaleX(${pct / 100})`;
        text(percent, `${Math.round(pct)}%`);
      }
    },
    /** Shows a message until the next progress. */
    say(message) {
      held = message;
      text(status, message);
    },
    /** The game is on screen underneath. Settles when the loading screen starts to fade into it. */
    finish() {
      if (testing) close();
      if (!ready) {
        ready = true;
        readyAt = performance.now();
        real = 100;
        // Nothing left to wait for, so play what remains a little faster
        map.playbackRate = 1.35;
        dive.playbackRate = 1.35;
        if (!closed) skip.classList.remove('hidden');
      }
      return finished;
    },
    /** True while a clip hides the game, so the game need not draw. */
    get hidesGame() {
      return !closed && !useStills && (phase === 'map' || phase === 'dive');
    },
    close,
  };

  setPhase('map');
  if (testing) return; // Automated checks measure the game, not the film

  base.src = file(useStills ? 'map.webp' : 'start.webp');
  street.src = file('street.webp');
  if (!useStills) {
    map.addEventListener('error', toStills);
    map.addEventListener('playing', () => map.classList.add('on'), { once: true });
    map.src = file('map.mp4');
    dive.src = file('dive.mp4');
    map.play().catch(toStills); // Low Power Mode on iPhone does not let clips start by themselves
  }
  document.addEventListener('visibilitychange', () => {
    const clip = phase === 'map' ? map : phase === 'dive' ? dive : null;
    if (!document.hidden && !closed && !useStills && clip && clip.paused && !clip.ended) clip.play().catch(() => {});
  });
  overlay.addEventListener('pointerdown', skipNow);
  addEventListener('keydown', skipNow);
  raf = requestAnimationFrame(step);
})();
