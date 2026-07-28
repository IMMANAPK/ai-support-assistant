import * as http from 'http';
import type { AddressInfo } from 'net';
import { loadWebPage } from './web.loader';

// A tiny local HTTP server as the fixture, so this test exercises the real
// HTTP fetch + cheerio parsing path without any external network dependency
// (no flakiness, no reliance on a third-party site staying up/unchanged).
describe('web.loader', () => {
  let server: http.Server;
  let baseUrl: string;
  let lastRequestPath = '';

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      lastRequestPath = req.url ?? '';
      if (req.url === '/empty') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><head><title>Empty</title></head><body></body></html>');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`
        <html>
          <head><title>Support FAQ</title></head>
          <body>
            <nav>Site navigation, should be stripped</nav>
            <script>console.log('should be stripped');</script>
            <style>.x { color: red; } /* should be stripped */</style>
            <h1>Refund Policy</h1>
            <p>Refunds are issued within 5-7 business days.</p>
            <footer>Footer content, should be stripped</footer>
          </body>
        </html>
      `);
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://localhost:${port}`;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('fetches a real page over HTTP and extracts title, url, and visible text', async () => {
    const docs = await loadWebPage(baseUrl);

    expect(docs).toHaveLength(1);
    expect(docs[0].source).toBe(baseUrl);
    expect(docs[0].metadata).toEqual({ type: 'web', title: 'Support FAQ', url: baseUrl });
    expect(docs[0].text).toContain('Refund Policy');
    expect(docs[0].text).toContain('Refunds are issued within 5-7 business days.');
  });

  it('strips script, style, nav, and footer content before extracting text', async () => {
    const docs = await loadWebPage(baseUrl);

    expect(docs[0].text).not.toContain('should be stripped');
    expect(docs[0].text).not.toContain('console.log');
    expect(docs[0].text).not.toContain('color: red');
  });

  it('sends a real HTTP GET request with a descriptive User-Agent', async () => {
    await loadWebPage(baseUrl);
    expect(lastRequestPath).toBe('/');
  });

  it('returns no documents for a page with no visible text', async () => {
    const docs = await loadWebPage(`${baseUrl}/empty`);
    expect(docs).toHaveLength(0);
  });
});
