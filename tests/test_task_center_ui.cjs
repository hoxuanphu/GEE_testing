const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

test('task center polls faster only on its visible panel and stops in hidden tabs', async () => {
  const listeners = {};
  const ids = {};
  const timers = new Map();
  let requests = 0;
  let nextResponse;
  const urls = [];
  let sequence = 0;
  const element = () => ({
    value: 'all',
    addEventListener: (name, callback) => { listeners[name] = callback; },
    querySelectorAll: () => [],
    replaceChildren() {},
    append() {},
  });
  const document = {
    hidden: false,
    getElementById: id => ids[id] ??= element(),
    createElement: element,
    addEventListener: (name, callback) => { listeners[name] = callback; },
    querySelector: element,
  };
  document.getElementById('workspaceJobs').hidden = true;
  const window = {};
  const tick = () => new Promise(resolve => setImmediate(resolve));
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../static/task-center.js'), 'utf8'), {
    document, window, URLSearchParams,
    setTimeout(callback, delay) { timers.set(++sequence, {callback, delay}); return sequence; },
    clearTimeout(id) { timers.delete(id); },
    async fetch(url) {
      requests++;
      urls.push(url);
      if (nextResponse) return nextResponse;
      return {ok: true, json: async () => ({items: [], counts: {active: 1, finished: 0}, total: 0})};
    },
  });
  await tick();
  assert.equal([...timers.values()][0].delay, 2000);
  document.getElementById('workspaceJobs').hidden = false;
  await window.TaskCenter.refresh();
  assert.equal([...timers.values()][0].delay, 600);
  document.hidden = true;
  listeners.visibilitychange();
  assert.equal(timers.size, 0);
  const before = requests;
  document.hidden = false;
  listeners.visibilitychange();
  await tick();
  assert.equal(requests, before + 1);
  let respond;
  nextResponse = new Promise(resolve => { respond = resolve; });
  const loading = window.TaskCenter.refresh();
  document.getElementById('taskFilter').value = 'finished';
  listeners.change();
  respond({ok: true, json: async () => ({items: [], counts: {active: 8, finished: 0}, total: 0})});
  nextResponse = null;
  await loading;
  const deferred = [...timers.values()][0];
  assert.equal(deferred.delay, 0);
  await deferred.callback();
  assert.match(urls.at(-1), /status=finished/);
});
