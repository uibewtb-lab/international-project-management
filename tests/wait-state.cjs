// Poll from Node so Playwright does not compile a predicate inside a CSP-protected page.
const { setTimeout: delay } = require('node:timers/promises');
module.exports = async function waitState(page, predicate, arg) {
  const deadline = Date.now() + 30000;
  do {
    if (await page.evaluate(predicate, arg)) return;
    await delay(50);
  } while (Date.now() < deadline);
  throw new Error('Timed out waiting for browser state: ' + predicate);
};
