// Screenshot the back-of-label artwork used by the jar renderer.
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 2268, height: 1295 } });
  await p.goto('file://' + path.resolve(__dirname, '../src/back_label.html'));
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: path.resolve(__dirname, '../build/back_label.png') });
  await b.close();
})();
