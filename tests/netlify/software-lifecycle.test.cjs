const assert = require('node:assert/strict');
const { test } = require('node:test');
const { handler } = require('../../netlify/functions/software-lifecycle.cjs');

function response(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  };
}

test('proxies product lifecycle data through the v1 endpoint with source metadata', async (context) => {
  const originalFetch = global.fetch;
  context.after(() => {
    global.fetch = originalFetch;
  });
  let requestedUrl = '';
  global.fetch = async (url) => {
    requestedUrl = url;
    return response({
      result: {
        name: 'nodejs',
        releases: [{ name: '26', isLts: true }],
      },
    });
  };

  const result = await handler({
    httpMethod: 'GET',
    queryStringParameters: { action: 'product', product: 'nodejs' },
  });
  const body = JSON.parse(result.body);

  assert.equal(result.statusCode, 200);
  assert.equal(requestedUrl, 'https://endoflife.date/api/v1/products/nodejs');
  assert.equal(body.sourceLabel, 'endoflife.date API v1');
  assert.equal(body.data.result.releases[0].isLts, true);
  assert.equal(typeof body.lastChecked, 'string');
});

test('requests the latest cycle from the v1 releases/latest endpoint', async (context) => {
  const originalFetch = global.fetch;
  context.after(() => {
    global.fetch = originalFetch;
  });
  let requestedUrl = '';
  global.fetch = async (url) => {
    requestedUrl = url;
    return response({ result: { name: '25', isLts: true } });
  };

  const result = await handler({
    httpMethod: 'GET',
    queryStringParameters: { action: 'latest', product: 'oracle-jdk' },
  });
  const body = JSON.parse(result.body);

  assert.equal(result.statusCode, 200);
  assert.equal(
    requestedUrl,
    'https://endoflife.date/api/v1/products/oracle-jdk/releases/latest',
  );
  assert.equal(body.data.result.name, '25');
});

test('serves a cached response as stale when the upstream becomes unavailable', async (context) => {
  const originalFetch = global.fetch;
  const originalNow = Date.now;
  let now = originalNow();
  context.after(() => {
    global.fetch = originalFetch;
    Date.now = originalNow;
  });
  Date.now = () => now;
  global.fetch = async () => response({ result: { name: 'cache-probe', releases: [] } });

  const request = {
    httpMethod: 'GET',
    queryStringParameters: { action: 'product', product: 'cache-probe' },
  };
  const fresh = await handler(request);
  now += 7 * 60 * 60 * 1000;
  global.fetch = async () => {
    throw new Error('Upstream unavailable');
  };
  const fallback = await handler(request);
  const freshBody = JSON.parse(fresh.body);
  const fallbackBody = JSON.parse(fallback.body);

  assert.equal(fresh.statusCode, 200);
  assert.equal(fallback.statusCode, 200);
  assert.equal(fallbackBody.stale, true);
  assert.deepEqual(fallbackBody.data, freshBody.data);
});

test('keeps official adapter lifecycle facts unknown rather than inventing support dates', async (context) => {
  const originalFetch = global.fetch;
  context.after(() => {
    global.fetch = originalFetch;
  });
  global.fetch = async () => response([{
    tag_name: '0.14.0',
    name: 'Zig 0.14.0',
    published_at: '2025-03-05T00:00:00Z',
    html_url: 'https://github.com/ziglang/zig/releases/tag/0.14.0',
    draft: false,
    prerelease: false,
  }]);

  const result = await handler({
    httpMethod: 'GET',
    queryStringParameters: { action: 'adapter', product: 'zig' },
  });
  const body = JSON.parse(result.body);
  const release = body.data.releases[0];

  assert.equal(result.statusCode, 200);
  assert.equal(body.sourceLabel, 'Official Zig GitHub releases');
  assert.equal(release.name, '0.14.0');
  assert.equal(release.isLts, null);
  assert.equal(release.eol, null);
  assert.equal(release.support, null);
});

test('rejects unsupported methods and malformed product slugs without fetching', async (context) => {
  const originalFetch = global.fetch;
  context.after(() => {
    global.fetch = originalFetch;
  });
  global.fetch = async () => {
    assert.fail('Unexpected upstream request');
  };

  const methodResult = await handler({ httpMethod: 'POST', queryStringParameters: {} });
  const slugResult = await handler({
    httpMethod: 'GET',
    queryStringParameters: { action: 'product', product: '../zig' },
  });

  assert.equal(methodResult.statusCode, 405);
  assert.equal(slugResult.statusCode, 400);
});
