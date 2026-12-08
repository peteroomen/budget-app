export const dynamic = 'force-static'

const HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Tide — offline</title>
    <style>
      :root { color-scheme: light dark; }
      body {
        margin: 0;
        min-height: 100svh;
        display: grid;
        place-items: center;
        font-family: system-ui, -apple-system, sans-serif;
        background: #f9f8f5;
        color: #24211c;
      }
      @media (prefers-color-scheme: dark) {
        body { background: #181715; color: #ece7df; }
      }
      main { text-align: center; padding: 2rem; max-width: 22rem; }
      .mark {
        width: 56px;
        height: 56px;
        margin: 0 auto 1.25rem;
        border-radius: 14px;
        background: #427660;
        display: grid;
        place-items: center;
      }
      h1 { font-size: 1.25rem; margin: 0 0 0.5rem; }
      p { margin: 0; opacity: 0.75; line-height: 1.5; }
    </style>
  </head>
  <body>
    <main>
      <div class="mark" aria-hidden="true">
        <svg width="34" height="34" viewBox="0 0 40 40">
          <g fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
            <path d="M9.5 19.5C6.2 19.6 4.6 16.2 7.2 13.4C9.8 10.6 14.6 10.3 17.6 13C20.6 15.7 22.6 18.6 27 18.6C31 18.6 33 16.8 36.5 16.8C40 16.8 41.6 18.2 44 18" transform="translate(3.45 5.25) scale(0.67)" />
            <path d="M9.5 19.5C6.2 19.6 4.6 16.2 7.2 13.4C9.8 10.6 14.6 10.3 17.6 13C20.6 15.7 22.6 18.6 27 18.6C31 18.6 33 16.8 36.5 16.8C40 16.8 41.6 18.2 44 18" transform="translate(3.45 14.25) scale(0.67)" opacity="0.55" />
          </g>
        </svg>
      </div>
      <h1>You're offline</h1>
      <p>Tide needs a connection to show your budget. Reconnect and try again.</p>
    </main>
  </body>
</html>`

export function GET() {
  return new Response(HTML, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  })
}
