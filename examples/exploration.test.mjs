import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createLibrary,createParser,defineComponent} from '@openuidev/lang-core';
import {z} from 'zod';
import {MockLanguageModelV4} from 'ai/test';
import spec from '../src/generated/spec.json' with {type:'json'};
import {mathFunctions} from '../src/lib/model-functions.ts';
import {experimentCheck} from '../src/lib/experiment-check.ts';
import {parseExperimentPlan} from '../src/lib/experiment-plan.ts';
import {assembleSceneDraft} from '../src/lib/scene-draft.ts';
import {prepareExperiment} from '../src/lib/program-validation.ts';
import {generateExperiment} from '../src/lib/generate-experiment.ts';
import {explorationFixtures} from './exploration-fixtures.mjs';

const library=createLibrary({root:spec.root,components:Object.keys(spec.components).map(name=>defineComponent({name,description:name,
  props:z.looseObject(Object.fromEntries(Object.keys(spec.schema.$defs[name].properties).map(k=>[k,z.unknown()]))),component:()=>null,
})),functions:mathFunctions});
const parser=createParser(spec.schema,spec.root);
const fixture=(id)=>explorationFixtures.find(f=>f.id===id);
const build=(f)=>assembleSceneDraft(f.draft,library,f.contract,f.copy);
const prepare=(f)=>{const a=build(f);assert.ok(a.program,a.failure);return prepareExperiment(a.program,parser,library,f.contract);};
const plan=(f)=>`root = ExperimentPlan(${JSON.stringify({takeaway:f.copy.takeaway,mechanism:f.question,...f.copy,assumptions:'Schematic model.',
  comparison:{prediction:'The mechanism depends on both objects.',change:'Positions or switches',fixed:'Other conditions',observation:'The visible consequence'},
  check:{interaction:'explore',actions:f.contract.actions,checks:f.contract.checks},
})})`;

for(const f of explorationFixtures) test(`${f.id}: multiple direct causes compile, validate and reset together`,()=>{
  assert.ok(experimentCheck.safeParse(f.contract).success);
  const parsedPlan=parseExperimentPlan(plan(f));assert.equal(parsedPlan?.interaction,'explore');
  assert.deepEqual(parsedPlan.actions,f.contract.actions);
  const result=prepare(f);assert.ok(result.rendered,result.failure);
  const blocks=result.rendered.root.props.blocks;
  assert.ok(!blocks.some(b=>['Slider','Choice'].includes(b.typeName)));
  const scene=blocks.find(b=>b.typeName==='LiveScene');
  assert.equal(scene.props.playback,false);
  for(const a of f.contract.actions) assert.equal(scene.props.objects.find(o=>o.id===a.target)[a.interaction],a.state);
  assert.match(result.program,/ResetButton\("Вернуть всё на место", @Reset\(\$t,/);
});

test('a two-axis body is drawn once, with both axes bound to independent state',()=>{
  const f=fixture('shadow');const r=prepare(f);assert.ok(r.rendered,r.failure);
  const shapes=r.rendered.root.props.blocks.find(b=>b.typeName==='LiveScene').props.objects;
  assert.equal(shapes.filter(o=>o.id==='light').length,1);
  const source=shapes.find(o=>o.id==='light');assert.equal(source.dragX,'$lightX');assert.equal(source.dragY,'$lightY');
});

test('a contour moves as one body and arbitrary distortion is rejected',()=>{
  const f=fixture('lever');
  assert.ok(prepare(f).rendered);
  const broken=f.draft.replace('x:$support+15','x:$support*2+15');
  assert.match(prepare({...f,draft:broken}).failure,/must follow.*without distortion/);
  const stuck=f.draft.replace('x:$support-15','x:65');
  assert.match(prepare({...f,draft:stuck}).failure,/must follow.*without distortion/);
});

test('a body may use a fixed offset from its drag coordinate without jumping',()=>{
  const f=fixture('lever');
  const offset=f.draft.replace('id:"load",x:$load','id:"load",x:$load-8');
  const result=prepare({...f,draft:offset});assert.ok(result.rendered,result.failure);
  const target=result.rendered.root.props.blocks.find(b=>b.typeName==='LiveScene').props.objects.find(o=>o.id==='load');
  assert.equal(target.x.k,'BinOp');
});

test('contracts reject missing coverage, unknown context, competing gestures and invalid bounds',()=>{
  const base=fixture('lever').contract;
  const invalid=[
    {...base,checks:base.checks.slice(0,1)},
    {...base,actions:[...base.actions,base.actions[0]]},
    {...base,checks:[{...base.checks[0],given:{$unknown:1}},base.checks[1]]},
    {...base,checks:[{...base.checks[0],given:{$support:999}},base.checks[1]]},
    {...base,checks:[{...base.checks[0],given:{$load:280}},base.checks[1]]},
    {...base,checks:[{...base.checks[0],effect:'load'},base.checks[1]]},
    {...base,actions:[{...base.actions[0],to:410},base.actions[1]]},
    {...base,actions:[{...base.actions[0],state:'$t'},base.actions[1]]},
    {...base,actions:[base.actions[0],{...base.actions[1],target:'load',interaction:'click'}]},
  ];
  for(const c of invalid) assert.equal(experimentCheck.safeParse(c).success,false);
});

test('each action must change an actual effect, including conditional switches',()=>{
  const lever=fixture('lever');
  const disconnected={...lever,draft:lever.draft.replace('x1:$support,y1:65','x1:80,y1:65')};
  assert.match(prepare(disconnected).failure,/\$support.*expected visible change is missing/);
  const circuit=fixture('circuit');
  const withoutContext={...circuit,contract:{...circuit.contract,checks:circuit.contract.checks.map(c=>({...c,given:undefined}))}};
  assert.match(prepare(withoutContext).failure,/expected visible change is missing/);
});

test('opposite corners of two inputs are checked together, not just independently',()=>{
  const f=fixture('lever');
  // The radius is valid with either input at its default and negative at the joint corner.
  const bad={...f,draft:f.draft.replace('r:14','r:14-($load-240)*($support-80)/200')};
  assert.match(prepare(bad).failure,/combined/);
  const escaped={...f,draft:f.draft.replace('r:14','r:14+($load-240)*($support-80)/20')};
  assert.match(prepare(escaped).failure,/hidden or out of view/);
});

test('missing ids, duplicate ids and unplanned state do not survive assembly',()=>{
  const f=fixture('lever');
  for(const draft of [f.draft.replace('id:"load"','id:"other"'),f.draft.replace('id:"support"','id:"load"'),`${f.draft}\n$extra = 1`])
    assert.ok(build({...f,draft}).failure);
});

test('time-dependent exploration retains playback and compares inputs at a common observation time',()=>{
  const f=fixture('lever');
  const draft=f.draft.replace('objects:[','objects:[{kind:"circle",id:"marker",x:30+($load-$support)*$t/8,y:195,r:3},');
  const contract={...f.contract,checks:f.contract.checks.map(c=>({...c,effect:'marker',property:'x',atTime:1}))};
  const result=prepare({...f,draft,contract});assert.ok(result.rendered,result.failure);
  assert.equal(result.rendered.root.props.blocks.find(b=>b.typeName==='LiveScene').props.playback,true);
  const broken=draft.replace('r:3','r:$t==2 && $load==320 && $support==160 ? -1 : 3');
  assert.match(prepare({...f,draft:broken,contract}).failure,/combined/);
});

test('the generation pipeline passes all actions and checks to the compiler and client',async()=>{
  const f=fixture('shadow');
  const usage={inputTokens:{total:10},outputTokens:{total:20,text:20,reasoning:0}};
  const finishReason={unified:'stop',raw:'stop'};
  const model=new MockLanguageModelV4({doGenerate:async()=>({content:[{type:'text',text:plan(f)}],usage,finishReason,warnings:[]}),
    doStream:async()=>({stream:new ReadableStream({start(c){for(const e of [
      {type:'stream-start',warnings:[]},{type:'text-start',id:'s'},{type:'text-delta',id:'s',delta:f.draft},{type:'text-end',id:'s'},
      {type:'finish',usage,finishReason},
    ])c.enqueue(e);c.close();}})})});
  const result=await generateExperiment(f.question,model,new AbortController().signal);
  assert.ok(result.program,JSON.stringify(result.evaluation));assert.deepEqual(result.contract,f.contract);
});
