import test from 'node:test';
import assert from 'node:assert/strict';
import install from '../background-prompt.ts';

function fixture() {
  const selectedTools = ['read','bash','bg_run','bg_status','bg_kill'];
  const tools = selectedTools.map(name => ({
    name, sourceInfo: {source: name === 'read' ? 'builtin' : 'npm:pi-background'},
  }));
  const opts = {
    selectedTools, hiddenTools: [],
    toolGuidelines: {
      read: ['Use read to examine files instead of cat or sed.'],
      bash: ['Built-in rule', 'A bash command still running after 120 seconds, or after its timeout if that is shorter, moves to the background on its own.'],
      bg_run: ['Use bg_run instead of bash for any command that takes time.',
        'Keep using bash for quick commands such as cat.', ...Array(7).fill('old rule'),
        'Unless the user explicitly asks otherwise, start long-running processes with bg_run.', 'Other extension'],
    },
  };
  let handler;
  install({getAllTools: () => tools, on(name, fn) {
    assert.equal(name, 'before_agent_start');
    handler = fn;
  }});
  return {opts,tools,run: () => handler({systemPromptOptions: opts})};
}

test('changes only the two background-owned rule blocks, once', () => {
  const {opts,run} = fixture();
  const old = structuredClone(opts);
  run();
  assert.deepEqual(opts.selectedTools, old.selectedTools);
  assert.deepEqual(opts.toolGuidelines.read, old.toolGuidelines.read);
  assert.equal(opts.toolGuidelines.bash[0], 'Built-in rule');
  assert.match(opts.toolGuidelines.bash[1], /120s/);
  const rules = opts.toolGuidelines.bg_run.join(' ');
  assert.doesNotMatch(rules, /\bcat\b|old rule/);
  for (const name of ['bg_run','bg_status','bg_kill','wake_on','Other extension']) assert.ok(rules.includes(name));
  const current = structuredClone(opts);
  run();
  assert.deepEqual(opts,current);
});
test('ignores replacements, disabled tools and unfamiliar rules', () => {
  const {opts,tools,run} = fixture();
  tools.find(t => t.name === 'bash').sourceInfo.source = 'sandbox';
  opts.toolGuidelines.bg_run.unshift('Preserve this rule');
  opts.toolGuidelines.bg_run.splice(3,0,'New upstream instruction');
  const old = structuredClone(opts);
  run();
  assert.deepEqual(opts,old);
  const hidden = fixture();
  hidden.opts.hiddenTools.push('bg_status');
  hidden.opts.selectedTools.pop();
  hidden.run();
  assert.doesNotMatch(hidden.opts.toolGuidelines.bg_run.join(' '), /bg_status|bg_kill/);
});
