## Why

The standalone page declared a vivid purple (`#7e14ff`) as its theme colour. An installed window paints
its title bar with it, and some phone browsers their address bar, beside a page that is white or near black.

## What Changes

- The declared colour is the page's own background, and follows the theme chosen in the app.

## Capabilities

### Modified Capabilities

- `web-app-installation`: the frame takes the page's background.

## Impact

`web/index.html`, `web/public/manifest.webmanifest`, `web/src/`. The mounted widget is untouched.
