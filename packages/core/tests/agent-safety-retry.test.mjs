import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync, inflateSync } from 'node:zlib';
import {
  AgentRuntime,
  PermissionPolicy,
  ToolRegistry,
  compressScreenshotPng,
  SCREENSHOT_RECOMPRESS_THRESHOLD_BYTES,
  SCREENSHOT_REMOVED_NOTE,
} from '../dist/index.js';

const SCREENING_ERROR = 'AI provider request failed: content safety screening is temporarily unavailable';

function imageMessage() {
  return {
    role: 'user',
    content: [
      { type: 'text', text: 'Fresh desktop screenshot cap-1 (1366x768).' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' } },
    ],
  };
}

function hasImage(request) {
  return request.messages.some((m) => Array.isArray(m.content)
    && m.content.some((part) => part.type === 'image' || part.type === 'image_url'));
}

test('safety screening failure retries once without the screenshot and continues', async () => {
  const requests = [];
  const provider = {
    id: 'nvidia',
    async listModels() { return []; },
    async complete(request) {
      requests.push(structuredClone(request));
      if (hasImage(request)) throw new Error(SCREENING_ERROR);
      return {
        message: { role: 'assistant', content: 'Firefox is open; I could not visually analyse the capture.' },
        finishReason: 'stop',
      };
    },
  };
  const events = [];
  const runtime = new AgentRuntime(provider, new ToolRegistry(), new PermissionPolicy());
  const result = await runtime.run({
    userId: 'test-user',
    // Generic vision model: the known screening-broken Nemotron is covered
    // by the proactive-withholding test below and never sends the image.
    model: 'vision-model',
    messages: [
      { role: 'user', content: 'open firefox' },
      imageMessage(),
    ],
    onEvent: (event) => events.push(event),
  });
  assert.equal(requests.length, 2, 'exactly one degraded retry');
  assert.equal(hasImage(requests[0]), true);
  assert.equal(hasImage(requests[1]), false, 'retry carries no image');
  const retryText = requests[1].messages.map((m) => typeof m.content === 'string' ? m.content : '').join('\n');
  assert.ok(retryText.includes(SCREENSHOT_REMOVED_NOTE), 'honest degradation note reaches the model');
  assert.match(result.message.content, /could not visually analyse/);
  const notices = events.filter((event) => event.type === 'notice');
  assert.equal(notices.length, 1, 'user sees exactly one degradation notice');
  assert.match(notices[0].text, /safety screening/);
});

test('degraded retry failure stops instead of looping', async () => {
  let calls = 0;
  const provider = {
    id: 'nvidia',
    async listModels() { return []; },
    async complete() {
      calls += 1;
      throw new Error(SCREENING_ERROR);
    },
  };
  const runtime = new AgentRuntime(provider, new ToolRegistry(), new PermissionPolicy());
  await assert.rejects(
    runtime.run({
      userId: 'test-user',
      model: 'm',
      messages: [{ role: 'user', content: 'open firefox' }, imageMessage()],
    }),
    /temporarily failed after retries/,
  );
  assert.equal(calls, 2, 'initial attempt plus one degraded retry, no loop');
});

test('unrelated provider error does not trigger the degraded path', async () => {
  let calls = 0;
  const provider = {
    id: 'nvidia',
    async listModels() { return []; },
    async complete() {
      calls += 1;
      const error = new Error('AI provider request failed: HTTP 401 unauthorized');
      error.status = 401;
      throw error;
    },
  };
  const events = [];
  const runtime = new AgentRuntime(provider, new ToolRegistry(), new PermissionPolicy());
  await assert.rejects(
    runtime.run({
      userId: 'test-user',
      model: 'm',
      messages: [{ role: 'user', content: 'open firefox' }, imageMessage()],
      onEvent: (event) => events.push(event),
    }),
    /401/,
  );
  assert.equal(calls, 1);
  assert.equal(events.filter((event) => event.type === 'notice').length, 0);
});

test('safety screening error without any image keeps plain transient retries', async () => {
  let calls = 0;
  const provider = {
    id: 'nvidia',
    async listModels() { return []; },
    async complete() {
      calls += 1;
      throw new Error(SCREENING_ERROR);
    },
  };
  const runtime = new AgentRuntime(provider, new ToolRegistry(), new PermissionPolicy());
  await assert.rejects(
    runtime.run({
      userId: 'test-user',
      model: 'm',
      messages: [{ role: 'user', content: 'yo' }],
    }),
    /temporarily failed after retries/,
  );
  assert.equal(calls, 3, 'three transient attempts, no degradation without an image');
});

// Minimal PNG builder for the recompression test (stored deflate, level 0).
function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let k = 0; k < 8; k += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length, 0);
  header.write(type, 4, 'ascii');
  const footer = Buffer.alloc(4);
  footer.writeUInt32BE(crc32(Buffer.concat([header.subarray(4), data])), 0);
  return Buffer.concat([header, data, footer]);
}
function buildPng(width, height, fillByte) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const row = Buffer.alloc(1 + width * 3, fillByte);
  row[0] = 0; // filter none
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 0 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  return { png, raw };
}

test('oversized screenshot PNG is losslessly recompressed, dimensions kept', () => {
  const { png, raw } = buildPng(900, 700, 0x7f);
  assert.ok(png.length > SCREENSHOT_RECOMPRESS_THRESHOLD_BYTES, 'fixture exceeds threshold');
  const prepared = compressScreenshotPng(png.toString('base64'));
  assert.equal(prepared.compressed, true);
  assert.ok(prepared.bytesAfter < prepared.bytesBefore / 4, 'stored PNG shrinks hard');
  const out = Buffer.from(prepared.base64, 'base64');
  assert.equal(out.readUInt32BE(16), 900);
  assert.equal(out.readUInt32BE(20), 700);
  // Inflated scanlines are bit-identical to the original.
  let offset = 8;
  const idat = [];
  while (offset + 12 <= out.length) {
    const length = out.readUInt32BE(offset);
    const type = out.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') idat.push(out.subarray(offset + 8, offset + 8 + length));
    offset += 12 + length;
  }
  assert.ok(inflateSync(Buffer.concat(idat)).equals(raw));
});

test('small screenshot PNG is left untouched', () => {
  const { png } = buildPng(64, 64, 0x20);
  const prepared = compressScreenshotPng(png.toString('base64'));
  assert.equal(prepared.compressed, false);
  assert.equal(prepared.base64, png.toString('base64'));
});

test('known screening-broken model never receives the raw screenshot', async () => {
  const requests = [];
  const provider = {
    id: 'nvidia',
    async listModels() { return []; },
    async complete(request) {
      requests.push(structuredClone(request));
      return {
        message: { role: 'assistant', content: 'Firefox is open and focused, from the window list.' },
        finishReason: 'stop',
      };
    },
  };
  const events = [];
  const runtime = new AgentRuntime(provider, new ToolRegistry(), new PermissionPolicy());
  const result = await runtime.run({
    userId: 'test-user',
    model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    messages: [{ role: 'user', content: 'open firefox' }, imageMessage()],
    onEvent: (event) => events.push(event),
  });
  assert.equal(requests.length, 1, 'no doomed first request, no retry needed');
  assert.equal(hasImage(requests[0]), false, 'image withheld up front');
  const text = requests[0].messages.map((m) => typeof m.content === 'string' ? m.content : '').join('\n');
  assert.match(text, /not sent/);
  assert.match(result.message.content, /window list/);
  assert.ok(events.some((event) => event.type === 'notice' && /Capture non envoyée/.test(event.text)));
});
