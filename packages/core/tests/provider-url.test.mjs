import test from 'node:test';
import assert from 'node:assert/strict';
import { OpenAICompatibleProvider } from '../dist/index.js';

test('rejects insecure remote endpoints and credentials embedded in URLs', () => {
  assert.throws(() => new OpenAICompatibleProvider({ baseUrl: 'http://api.example.test/v1' }), /must use HTTPS/);
  assert.throws(() => new OpenAICompatibleProvider({ baseUrl: 'https://user:pass@api.example.test/v1' }), /must not contain credentials/);
  assert.throws(() => new OpenAICompatibleProvider({ baseUrl: 'https://api.example.test/v1?api_key=secret' }), /must not contain credentials/);
});

test('allows HTTP only for loopback development providers', () => {
  assert.doesNotThrow(() => new OpenAICompatibleProvider({ baseUrl: 'http://127.0.0.1:11434/v1' }));
  assert.doesNotThrow(() => new OpenAICompatibleProvider({ baseUrl: 'http://localhost:8080/v1' }));
});
