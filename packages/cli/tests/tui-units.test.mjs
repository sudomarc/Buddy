import test from 'node:test';
import assert from 'node:assert/strict';
import { createEditorState, applyEditorKey, commitHistory } from '../dist/tui/editor.js';
import { detectTheme, detectColorDepth, truncate, visibleWidth, stripAnsi, createStyler } from '../dist/tui/ansi.js';
import { extractKey } from '../dist/tui/keys.js';

const char = (value) => ({ name: 'char', char: value });
const press = (name) => ({ name });

test('the editor inserts, deletes and moves the cursor', () => {
  let state = createEditorState();
  for (const value of 'abc') state = applyEditorKey(state, char(value)).state;
  assert.equal(state.buffer, 'abc');
  assert.equal(state.cursor, 3);

  state = applyEditorKey(state, press('left')).state;
  state = applyEditorKey(state, press('backspace')).state;
  assert.equal(state.buffer, 'ac');
  assert.equal(state.cursor, 1);

  state = applyEditorKey(state, press('home')).state;
  assert.equal(state.cursor, 0);
  state = applyEditorKey(state, press('ctrl+w')).state;
  assert.equal(state.buffer, 'ac', 'ctrl+w at the start of the line changes nothing');
  state = applyEditorKey(state, press('end')).state;
  state = applyEditorKey(state, press('ctrl+w')).state;
  assert.equal(state.buffer, '');
});

test('the editor walks the history and restores the draft', () => {
  let state = createEditorState();
  state = commitHistory({ ...state, buffer: '', cursor: 0 }, 'first');
  state = commitHistory({ ...state, buffer: '', cursor: 0 }, 'second');

  state = applyEditorKey(state, press('up')).state;
  assert.equal(state.buffer, 'second');
  state = applyEditorKey(state, press('up')).state;
  assert.equal(state.buffer, 'first');
  state = applyEditorKey(state, press('down')).state;
  assert.equal(state.buffer, 'second');
  state = applyEditorKey(state, press('down')).state;
  assert.equal(state.buffer, '');
});

test('ctrl+c clears a non-empty line and exits on an empty one', () => {
  let state = createEditorState();
  state = applyEditorKey(state, char('x')).state;
  const cancelled = applyEditorKey(state, press('ctrl+c'));
  assert.equal(cancelled.action, 'cancel');
  assert.equal(cancelled.state.buffer, '');

  const exited = applyEditorKey(cancelled.state, press('ctrl+c'));
  assert.equal(exited.action, 'exit');
});

test('key sequences are decoded', () => {
  assert.deepEqual(extractKey('\u001b[A').key, { name: 'up' });
  assert.deepEqual(extractKey('\u001b[B').key, { name: 'down' });
  assert.deepEqual(extractKey('\u001b[3~').key, { name: 'delete' });
  assert.deepEqual(extractKey('\r').key, { name: 'enter' });
  assert.deepEqual(extractKey('\u0003').key, { name: 'ctrl+c' });
  assert.deepEqual(extractKey('x').key, { name: 'char', char: 'x' });
  assert.equal(extractKey('\u001b'), undefined, 'a lone escape waits for more bytes');
  assert.equal(extractKey('\u001b['), undefined);
});

test('the terminal palette follows the background when it is known', () => {
  assert.equal(detectTheme({ COLORFGBG: '15;0' }), 'dark');
  assert.equal(detectTheme({ COLORFGBG: '0;15' }), 'light');
  assert.equal(detectTheme({ BUDDY_TUI_THEME: 'light' }), 'light');
  assert.equal(detectTheme({}), 'dark');
  assert.equal(detectColorDepth({ NO_COLOR: '1' }), 'none');
  assert.equal(detectColorDepth({ COLORTERM: 'truecolor' }), 'truecolor');
});

test('styling keeps the visible width and truncation', () => {
  const styler = createStyler('dark', 'truecolor');
  const styled = styler.accent('hello');
  assert.equal(stripAnsi(styled), 'hello');
  assert.equal(visibleWidth(styled), 5);
  assert.equal(visibleWidth(truncate(styled, 3)), 3);
  assert.equal(stripAnsi(truncate(styled, 3)), 'he…');

  const plain = createStyler('dark', 'none');
  assert.equal(plain.accent('hello'), 'hello');
});
