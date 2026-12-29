/** Which server this is, as in the first line of cloudflare/worker.js. Filled in by build.mjs. */
const VERSION = '{version}';

/**
 * What /server shows in a browser: that the server works, which one it is, and the address to pass on. For whoever has
 * just set it up, who may never have seen a server before.
 */
export function frontPage(host: string): Response {
  const address = `https://${host.replace(/[^\w.:-]/g, '')}`;
  return new Response(
    `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>02151 · Server</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0d131a; color: #f4f6f8; font: 17px/1.5 -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { max-width: 26rem; padding: 2rem 1.5rem; }
  h1 { margin: 0 0 .5rem; font-size: 1.5rem; }
  p { margin: 0 0 1.25rem; color: #c3ccd6; }
  .game { margin: 0 0 .25rem; color: #e89b3c; font-size: .9rem; font-weight: 600; }
  code { display: block; padding: .9rem 1rem; border: 1px solid #ffffff47; border-radius: 12px; background: #0006; color: #fff; font-size: 1rem; overflow-wrap: anywhere; user-select: all; -webkit-user-select: all; }
  small { display: block; margin-top: 1.5rem; color: #8a96a3; }
  button { width: 100%; min-height: 48px; margin-top: .75rem; border: 0; border-radius: 12px; background: #e89b3c; color: #11161c; font: inherit; font-weight: 600; }
</style>
<main>
  <p class="game">02151 · Revere, Massachusetts</p>
  <h1>The server works</h1>
  <p>Players can keep their game with a name and a PIN, and friends can drive together. This is the address of the game:</p>
  <code id="address">${address}</code>
  <button id="copy">Copy the address</button>
  <small>Version ${VERSION}</small>
</main>
<script>
  const button = document.getElementById('copy');
  button.onclick = () => navigator.clipboard.writeText(document.getElementById('address').textContent).then(() => (button.textContent = 'Copied'));
</script>
</html>`,
    {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
      },
    }
  );
}
