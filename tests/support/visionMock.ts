/**
 * A stand-in for Google Cloud Vision's images:annotate, for the Functions emulator
 * (functions/src/imageSafety.ts calls http://127.0.0.1:8786 there). No real images needed:
 * a test image carries its own verdict as a JPEG comment, made by `taggedJpeg`.
 *   SAFESEARCH adult=VERY_LIKELY racy=LIKELY   → that SafeSearch result
 *   VISION_HTTP 503                            → the request fails with that status
 *   VISION_ERROR                               → a 200 with a per-image error
 * Anything else comes back all VERY_UNLIKELY.
 */
import { createServer, type Server } from 'node:http';

export const VISION_MOCK_PORT = 8786;

/** A tiny JPEG (start, comment, end markers) whose comment tells the stand-in what to answer. */
export function taggedJpeg(tag: string, salt = '') {
  const text = Buffer.from(`${tag} ${salt}`.trim(), 'latin1');
  const length = Buffer.alloc(2);
  length.writeUInt16BE(text.length + 2);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xfe]),
    length,
    text,
    Buffer.from([0xff, 0xd9]),
  ]).toString('base64');
}

export type VisionMock = { requests: string[]; close: () => Promise<void> };

export async function startVisionMock(): Promise<VisionMock> {
  const requests: string[] = [];
  const server: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const content: string = JSON.parse(body || '{}').requests?.[0]?.image?.content ?? '';
      const text = Buffer.from(content, 'base64').toString('latin1');
      requests.push(text);
      const status = /VISION_HTTP (\d{3})/.exec(text);
      if (status) {
        res.writeHead(Number(status[1])).end('{}');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (text.includes('VISION_ERROR')) {
        res.end(
          JSON.stringify({ responses: [{ error: { code: 3, message: 'Bad image data.' } }] }),
        );
        return;
      }
      const annotation: Record<string, string> = {
        adult: 'VERY_UNLIKELY',
        spoof: 'VERY_UNLIKELY',
        medical: 'VERY_UNLIKELY',
        violence: 'VERY_UNLIKELY',
        racy: 'VERY_UNLIKELY',
      };
      for (const [, key, value] of text.matchAll(
        /(adult|spoof|medical|violence|racy)=([A-Z_]+)/g,
      )) {
        annotation[key] = value;
      }
      res.end(JSON.stringify({ responses: [{ safeSearchAnnotation: annotation }] }));
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(VISION_MOCK_PORT, '127.0.0.1', () => resolve());
  });
  return { requests, close: () => new Promise((resolve) => server.close(() => resolve())) };
}
