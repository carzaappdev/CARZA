// The Coastal Drive game page, from the Coastal-Drive-Waitlist-Kit (server/coastal-drive-page.mjs).
// Served by app/play/route.ts to play pass holders only; its scripts, styles and artwork are static files
// in public/coastal-drive-assets/.
export const COASTAL_DRIVE_PAGE = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="theme-color" content="#121b2d">
  <meta name="description" content="Dodge traffic on the coastal highway, across the desert, or in the night city. Each route has its own difficulty.">
  <title>Coastal Drive</title>
  <link rel="preload" href="/coastal-drive-assets/vehicles/fleet-preview.webp" as="image" type="image/webp">
  <link rel="stylesheet" href="/coastal-drive-assets/style.css">
  <script src="/coastal-drive-assets/audio.js" defer></script>
  <script src="/coastal-drive-assets/vehicle-finish.js" defer></script>
  <script src="/coastal-drive-assets/fleet.js" defer></script>
  <script src="/coastal-drive-assets/desert.js" defer></script>
  <script src="/coastal-drive-assets/game.js" defer></script>
</head>
<body>
  <main aria-label="Coastal Drive game">
    <canvas id="road" tabindex="0" aria-label="Coastal Drive, Easy difficulty. Swipe left or right, or use arrow keys to change lanes.">
      Your browser needs canvas support to play Coastal Drive.
    </canvas>
    <header id="topbar">
      <span class="wordmark">COASTAL DRIVE</span>
      <div class="top-actions">
        <button id="sound" class="round-button" aria-label="Mute sound" aria-pressed="false">Sound on</button>
        <button id="hold" class="round-button" aria-label="Pause drive" hidden>Pause</button>
      </div>
    </header>
    <section id="hud" aria-label="Drive stats" hidden>
      <div class="stat speed-stat"><div><strong id="mph">0</strong><span>MPH</span></div><small>TOP <b id="top-speed">0</b> MPH</small></div>
      <div class="stat score-stat"><div><strong id="points">0</strong><span>POINTS</span></div><small>BEST <b id="best-score">0</b></small></div>
    </section>
    <div id="status" role="status" aria-live="polite"></div>
    <div id="scene-label" aria-hidden="true"></div>
    <section id="menu" aria-labelledby="title">
      <div id="card">
        <h1 id="title">Coastal <span>Drive</span></h1>
        <p class="subtitle" id="subtitle">Light traffic and a gentle build in speed.</p>
        <dl id="run-result" hidden aria-label="Run results">
          <div><dt>Final score</dt><dd id="final-score">0</dd></div>
          <div><dt>Top speed</dt><dd><span id="final-speed">0</span><small> MPH</small></dd></div>
        </dl>
        <fieldset id="setting-options">
          <legend>Choose your route</legend>
          <div class="car-picker setting-picker">
            <button type="button" data-setting="coast" aria-pressed="true"><strong>Coastal Drive</strong><small>Easy</small></button>
            <button type="button" data-setting="desert" aria-pressed="false"><strong>Desert Drive</strong><small>Medium</small></button>
            <button type="button" data-setting="city" aria-pressed="false"><strong>Night City</strong><small>Hard</small></button>
          </div>
        </fieldset>
        <div id="garage">
          <fieldset>
            <legend>Choose your car</legend>
            <div class="car-picker" id="car-picker">
              <button type="button" data-car="1" aria-pressed="true"><small>Lamborghini</small><strong>Huracán</strong><span>White</span></button>
              <button type="button" data-car="2" aria-pressed="false"><small>Rolls-Royce · Mansory</small><strong>Cullinan</strong><span>Black</span></button>
              <button type="button" data-car="0" aria-pressed="false"><small>BMW</small><strong>M4 G82</strong><span>Green</span></button>
            </div>
          </fieldset>
        </div>
        <p id="instructions">Swipe left or right to dodge traffic.<span class="keyboard-tip"> Arrow keys also work.</span></p>
        <div class="menu-actions">
          <button id="go" class="primary-button">Start driving</button>
          <button id="new-drive" class="secondary-button" hidden>New drive</button>
        </div>
        <div class="records"><span>BEST <b id="menu-best">0</b> PTS</span><span>TOP SPEED <b id="menu-top">0</b> MPH</span></div>
        <details id="scoring-help">
          <summary>How points work</summary>
          <p>10 meters +1 · Clean pass +25 · Near miss +75<br>A crash ends your run. Your personal bests are saved.</p>
          <p class="save-note" id="save-note">Personal bests save on this device.</p>
        </details>
      </div>
    </section>
  </main>
</body>
</html>
`;
