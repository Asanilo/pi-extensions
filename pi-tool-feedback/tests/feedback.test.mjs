import {test} from 'node:test';
import assert from 'node:assert/strict';
import install,{feedback} from '../index.ts';
const ev=(toolName,text,more={})=>({toolName,content:[{type:'text',text}],input:{},...more});
const value=e=>feedback(e)?.content[0].text??e.content[0].text;
const bash=(s,extra={},more={})=>ev('bash',s,{structuredContent:{output:s,exit_code:0,truncated:false,...extra},...more});
test('registers only a result handler',()=>{let calls=[];install({on:(k)=>calls.push(k)});assert.deepEqual(calls,['tool_result'])});
test('image path + identical binary',()=>{let e=ev('read','Read image file [image/png]',{input:{path:'x.png'}});e.content.push({type:'image',data:'123'});assert.match(value(e),/x.png/);assert.equal(feedback(e).content[1],e.content[1])});
test('utf8 lines and bytes',()=>{for(let [content,lines] of [['',0],['甲\n乙',2],['x\n',1]])assert.ok(value(ev('write','Successfully wrote to a',{input:{path:'a',content}})).endsWith('('+lines+' lines, '+Buffer.byteLength(content)+' bytes)'))});
test('diff and metadata',()=>{let e=ev('edit','Successfully replaced 1 block(s) in a.',{input:{path:'a'},details:{diff:'-old\n+new',tidyBackgroundJobs:[1]}});assert.ok(value(e).endsWith(e.details.diff));assert.ok(!('details' in feedback(e)));e.details.diff='a'.repeat(8000)+'尾';assert.ok(value(e).length<3200&&value(e).endsWith('尾'))});
test('preserve errors and nested results',()=>{for(let more of [{isError:true},{parentToolCallId:'id'}])assert.equal(feedback(ev('edit','Successfully replaced 1',{input:{path:'f'},details:{diff:'-old'},...more})),undefined)});
test('progress only, no erasure of errors',()=>{assert.equal(value(bash('0%\r50%\r100%\r\nok')),'100%\nok');for(let x of ['error 5%\rok','abc\rxyz','x\ny'])assert.equal(value(bash(x)),x)});
test('elapsed and raw return',()=>{let e=bash('done',{wall_time_seconds:31.4});assert.match(value(e),/31.4s/);assert.equal(feedback(e).structuredContent,e.structuredContent);assert.equal(feedback(bash('done',{wall_time_seconds:29})),undefined)});
test('truncated output preserves the native range, tail, status, path and raw result',()=>{
 const tail='fatal: bad config\n'+'t'.repeat(26000)+'TAIL'
 const header='FIRST_ERROR\n'+'标'.repeat(2500)
 const file='/tmp/f'
 const input=tail+'\n\n[Showing lines 10-11 of 11. Full output: '+file+']\n\nCommand exited with code 7'
 const more={details:{fullOutputPath:file,truncation:{truncated:true,content:tail}},isError:true}
 for(const truncated of [true,false]){
  const e=bash(input,{output:header+'\n'+tail+'\n',exit_code:7,truncated,full_output_path:truncated?file:undefined},more)
  assert.ok(value(e).includes('FIRST_ERROR'))
  assert.ok(value(e).endsWith(input))
  assert.ok(!value(e).includes('\uFFFD'))
  assert.ok(Buffer.byteLength(value(e))-Buffer.byteLength(input)<=1100)
  assert.equal(feedback(e).structuredContent,e.structuredContent)
  const filtered={...e,content:[{type:'text',text:input.replace('fatal','redacted')}]}
  assert.equal(feedback(filtered),undefined)
 }
 const ok=bash(input.split('\n\nCommand')[0],{output:header+'\n'+tail,exit_code:0},{...more,isError:false})
 assert.equal(feedback(ok),undefined)
})
test('large native output can retain its trailing newline',()=>{
 const file='/tmp/f'
 const tail='fatal: config\nTAIL\n'
 const text=tail+'\n\n[Showing lines 3-4 of 4. Full output: '+file+']\n\nCommand exited with code 7'
 const more={details:{fullOutputPath:file,truncation:{truncated:true,content:tail}},isError:true}
 const e=bash(text,{output:'FIRST\n'+'x'.repeat(2048)+'\n'+tail,exit_code:7,truncated:true,full_output_path:file},more)
 assert.ok(value(e).includes('FIRST'))
 assert.ok(value(e).endsWith(text))
 e.structuredContent.output='FIRST\n'+'x'.repeat(2048)+'\nDIFFERENT\n'
 assert.equal(value(e),text)
})
test('only collapse bare counters, preserve context and CRLF',()=>{
 for(const s of ['1/2 regression\rcompleted\n','95% unusable\rdone','warning\r1%\r2%','a\r\nb\r\n','1/3\r2/5','1/2\r3/4 all ok'])assert.equal(value(bash(s)),s)
 assert.equal(value(bash('1/3\r2/3\r3/3\n')),'3/3\n')
})
test('background handoff, custom results and failed spill untouched',()=>{for(let x of [ev('bash','Still running after 120s'),bash('redacted',{output:'secret'},{details:{truncation:{truncated:true}}}),ev('write','custom result')])assert.equal(feedback(x),undefined)});
test('guidance opt-in, DeepSeek only, active tools only, idempotent',()=>{
 const old=process.env.PI_DEEPSEEK_GUIDANCE;
 try {
 process.env.PI_DEEPSEEK_GUIDANCE='1';const handlers={};install({on:(k,f)=>handlers[k]=f});
 const o={selectedTools:['edit','codemode'],hiddenTools:['codemode'],promptGuidelines:['original']};
 const run=id=>handlers.before_agent_start({systemPromptOptions:o},{model:{id}});
 run('other');assert.equal(o.promptGuidelines.length,1);
 run('deepseek-v4.1-flash');run('deepseek-v4.1-flash');assert.equal(o.promptGuidelines.length,2);
 o.hiddenTools=[];run('deepseek-v4.1-flash');assert.equal(o.promptGuidelines.length,3);assert.equal(o.promptGuidelines[0],'original');
 }finally{if(old===undefined)delete process.env.PI_DEEPSEEK_GUIDANCE;else process.env.PI_DEEPSEEK_GUIDANCE=old}
});
