const API_BASE_URL = 'https://endoflife.date/api/v1';
const GITHUB_RELEASES_URL = 'https://api.github.com/repos/ziglang/zig/releases?per_page=100';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const STALE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const cache = new Map();

const officialAdapters = {
  zig: {
    name: 'zig',
    label: 'Zig',
    category: 'lang',
    tags: ['language', 'systems'],
    sourceLabel: 'Official Zig GitHub releases',
    sourceUrl: 'https://github.com/ziglang/zig/releases',
    apiUrl: GITHUB_RELEASES_URL,
  },
};

function jsonResponse(statusCode, body, headers = {}) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    },
    body: JSON.stringify(body),
  };
}

function cacheHeaders() {
  return {
    'Cache-Control': 'public, max-age=0, s-maxage=21600, stale-while-revalidate=86400',
    'Netlify-CDN-Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=86400',
  };
}

function envelope(data, sourceLabel, sourceUrl, lastChecked, stale = false) {
  return { data, sourceLabel, sourceUrl, lastChecked, stale };
}

async function fetchCached(key, url, sourceLabel, sourceUrl, headers = {}) {
  const now = Date.now();
  const cached = cache.get(key);
  if (cached && now < cached.expiresAt) {
    return {
      statusCode: 200,
      body: envelope(cached.data, sourceLabel, sourceUrl, cached.lastChecked),
      headers: cacheHeaders(),
    };
  }

  try {
    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(12000),
    });

    if (!response.ok) {
      if (cached && now < cached.staleUntil) {
        return {
          statusCode: 200,
          body: envelope(cached.data, sourceLabel, sourceUrl, cached.lastChecked, true),
          headers: {},
        };
      }

      return {
        statusCode: response.status,
        body: { message: `The ${sourceLabel} service returned HTTP ${response.status}.` },
        headers: {},
      };
    }

    let data;
    try {
      data = await response.json();
    } catch {
      if (cached && now < cached.staleUntil) {
        return {
          statusCode: 200,
          body: envelope(cached.data, sourceLabel, sourceUrl, cached.lastChecked, true),
          headers: {},
        };
      }

      return {
        statusCode: 502,
        body: { message: `The ${sourceLabel} service returned invalid JSON.` },
        headers: {},
      };
    }

    const lastChecked = new Date().toISOString();
    cache.set(key, {
      data,
      lastChecked,
      expiresAt: now + CACHE_TTL_MS,
      staleUntil: now + STALE_TTL_MS,
    });

    return {
      statusCode: 200,
      body: envelope(data, sourceLabel, sourceUrl, lastChecked),
      headers: cacheHeaders(),
    };
  } catch {
    if (cached && now < cached.staleUntil) {
      return {
        statusCode: 200,
        body: envelope(cached.data, sourceLabel, sourceUrl, cached.lastChecked, true),
        headers: {},
      };
    }

    return {
      statusCode: 502,
      body: { message: `Unable to reach the ${sourceLabel} service.` },
      headers: {},
    };
  }
}

function adapterReleases(releases) {
  if (!Array.isArray(releases)) {
    throw new Error('The official Zig releases response was not a list.');
  }

  return releases
    .filter((release) => (
      release
      && typeof release.tag_name === 'string'
      && release.tag_name
      && release.draft !== true
      && release.prerelease !== true
    ))
    .map((release) => ({
      name: release.tag_name,
      label: release.name || release.tag_name,
      codename: null,
      releaseDate: typeof release.published_at === 'string' ? release.published_at : null,
      isLts: null,
      isEol: null,
      isMaintained: null,
      latest: {
        name: release.tag_name,
        date: typeof release.published_at === 'string' ? release.published_at : null,
        link: typeof release.html_url === 'string' ? release.html_url : null,
      },
      support: null,
      supportFrom: null,
      eol: null,
      eolFrom: null,
      eoesFrom: null,
    }));
}

function validProductSlug(value) {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,99}$/.test(value);
}

async function getAdapters() {
  const summaries = await Promise.all(Object.values(officialAdapters).map(async (adapter) => {
    const result = await fetchCached(
      `adapter:${adapter.name}`,
      adapter.apiUrl,
      adapter.sourceLabel,
      adapter.sourceUrl,
      {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'DailyWorkbench-Software-Lifecycle',
      },
    );

    if (result.statusCode !== 200) {
      return {
        name: adapter.name,
        label: adapter.label,
        category: adapter.category,
        tags: adapter.tags,
        sourceLabel: adapter.sourceLabel,
        sourceUrl: adapter.sourceUrl,
        latestVersion: null,
        lastChecked: null,
        stale: false,
      };
    }

    let releases;
    try {
      releases = adapterReleases(result.body.data);
    } catch {
      return jsonResponse(502, {
        message: `The ${adapter.sourceLabel} service returned invalid release data.`,
      });
    }

    return {
      name: adapter.name,
      label: adapter.label,
      category: adapter.category,
      tags: adapter.tags,
      sourceLabel: adapter.sourceLabel,
      sourceUrl: adapter.sourceUrl,
      latestVersion: releases[0]?.latest?.name ?? null,
      lastChecked: result.body.lastChecked,
      stale: result.body.stale,
    };
  }));

  return jsonResponse(200, envelope(
    summaries,
    'Verified official release sources',
    'https://github.com/ziglang/zig/releases',
    summaries.map((item) => item.lastChecked).filter(Boolean).sort().at(-1) ?? new Date().toISOString(),
    summaries.some((item) => item.stale),
  ), cacheHeaders());
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') {
    return jsonResponse(405, { message: 'Only GET requests are supported.' }, { Allow: 'GET' });
  }

  const query = event.queryStringParameters || {};
  const action = query.action;

  if (action === 'adapters') {
    return getAdapters();
  }

  if (action !== 'products' && action !== 'product' && action !== 'latest' && action !== 'adapter') {
    return jsonResponse(400, { message: 'Unsupported software lifecycle request.' });
  }

  if (action === 'products') {
    const result = await fetchCached(
      'endoflife:products',
      `${API_BASE_URL}/products`,
      'endoflife.date API v1',
      'https://endoflife.date/products',
      { Accept: 'application/json' },
    );
    return jsonResponse(result.statusCode, result.body, result.headers);
  }

  const product = query.product;
  if (!validProductSlug(product)) {
    return jsonResponse(400, { message: 'A valid product slug is required.' });
  }

  if (action === 'adapter') {
    const adapter = officialAdapters[product];
    if (!adapter) {
      return jsonResponse(404, { message: 'No verified official-source adapter exists for this product.' });
    }

    const result = await fetchCached(
      `adapter:${product}`,
      adapter.apiUrl,
      adapter.sourceLabel,
      adapter.sourceUrl,
      {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'DailyWorkbench-Software-Lifecycle',
      },
    );

    if (result.statusCode !== 200) {
      return jsonResponse(result.statusCode, result.body, result.headers);
    }

    try {
      const releases = adapterReleases(result.body.data);
      return jsonResponse(200, envelope({
        name: adapter.name,
        label: adapter.label,
        category: adapter.category,
        tags: adapter.tags,
        aliases: [],
        links: { html: adapter.sourceUrl },
        releases,
      }, result.body.sourceLabel, result.body.sourceUrl, result.body.lastChecked, result.body.stale), result.headers);
    } catch {
      return jsonResponse(502, { message: 'The official Zig releases response could not be validated.' });
    }
  }

  const actionPath = action === 'latest' ? `/products/${product}/releases/latest` : `/products/${product}`;
  const sourceUrl = `https://endoflife.date/${product}`;
  const result = await fetchCached(
    `endoflife:${action}:${product}`,
    `${API_BASE_URL}${actionPath}`,
    'endoflife.date API v1',
    sourceUrl,
    { Accept: 'application/json' },
  );
  return jsonResponse(result.statusCode, result.body, result.headers);
};
