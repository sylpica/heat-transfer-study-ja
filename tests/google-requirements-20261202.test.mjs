// Cross-app requirements applied on 2026-12-02 (from the Google Cloud
// study app): mistake-memory rule for review scheduling (R3) and the
// flashcard self-evaluation store shared with the glossary (R7/R8).
// R1/R4/R6 are UI-level and are covered by the browser verification in
// docs/GOOGLE_REQUIREMENTS_ROLLOUT_20261202.md; the scheduling gate and
// the termLevels schema are pinned here at the unit level.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import * as core from '../study-core.mjs';
import * as guide from '../guide.mjs';
import * as curriculum from '../chapter-curriculum.mjs';
import * as originalNotesModule from '../original-notes.mjs';
import * as deepNotesModule from '../original-deep-lessons.mjs';
import * as termModule from '../term-links.mjs';
import * as visualModule from '../sim-diagrams.mjs';
import * as dynamicNavigation from '../dynamic-navigation.mjs';
import * as flashcardsModule from '../flashcards.mjs';
const source=await readFile(new URL('../app.js',import.meta.url),'utf8');
const key='heat-study-ja:v1';
const question={id:'q1',prompt:'テスト用に作成した問題',choices:['答え','誤答1','誤答2','誤答3'],answer:0,field:'伝導',difficulty:'基礎',source:{section:'1.1'},explanation:'説明',distractors:['正解','理由1','理由2','理由3']};
function harness(initial) {
  const store=new Map(initial?[[key,initial]]:[]);let fail=false,failKey='';
  const root={innerHTML:''},document={querySelector:s=>s==='#app'?root:s==='#quiz-answer-form'?{requestSubmit(){}}:null,querySelectorAll:()=>Array.from({length:4},()=>({focus(){}})),documentElement:{dataset:{},style:{setProperty(){}}},body:{append(){}},createElement:()=>({setAttribute(){},remove(){}})};
  const context=vm.createContext({...core,...guide,...curriculum,...originalNotesModule,...deepNotesModule,...termModule,...visualModule,...dynamicNavigation,...flashcardsModule,structuredClone,JSON,Date,Math,Intl,Map,Set,Number,String,Array,Boolean,RegExp,Blob,URL,crypto:{randomUUID:()=> '11111111-1111-4111-8111-111111111111'},document,window:{matchMedia:()=>({matches:false}),scrollTo(){},confirm:()=>true,location:{reload(){}}},location:{hash:''},navigator:{onLine:true},setTimeout:()=>1,clearTimeout(){},localStorage:{getItem:k=>store.get(k)||null,setItem(k,v){if((fail&&k===key)||k===failKey)throw Error('quota');store.set(k,v);},removeItem(k){store.delete(k);}},FormData:class{constructor(v){this.values=v.values??v;}get(k){return this.values[k]??null;}}});
  vm.runInContext(source.replace(/^import .*?;\s*/gm,'').replace(/\nstartApp\(\);\s*$/,'')+`
    render=()=>{globalThis.renderCount=(globalThis.renderCount||0)+1;};showStatus=message=>{globalThis.statusMessage=message;};
    globalThis.api={get state(){return state;},set state(v){state=v;},get ui(){return ui;},set ui(v){ui={...ui,...v};},set questions(v){questionBank=v;},set book(v){book=v;},set terms(v){glossary=v;},set deepLessons(v){deepLessons=v;},submitQuizAnswer,reviewCandidates,renderGlossary,get status(){return globalThis.statusMessage;}};`,context);
  const api=context.api;api.questions=[question];api.book={pdfPageCount:810,chapters:[{id:'ch1',title:'章',sections:[{id:'1.1',title:'本文',bookStart:3,bookEnd:4,pdfStart:17,pdfEnd:18,blocks:[{id:'b1',type:'paragraph',text:'検索する語',bookPage:3,pdfPage:17}]}]}]};api.terms=[{id:'term',ja:'熱',en:'heat',meaning:'温度による移動',source:{section:'1.1'}}];
  return {api,store,context};
}
const today=()=>core.localDay(new Date());
const addDays=(day,count)=>{const d=new Date(`${day}T12:00:00`);d.setDate(d.getDate()+count);return core.localDay(d);};
const exported=()=>({...core.createEmptyState(),format:core.DATA_FORMAT});

test('termLevels: legacy data without the field validates and normalizes to an empty map',()=>{
  const legacy=exported();delete legacy.termLevels;
  assert.equal(core.validateLearningData(legacy),'');
  assert.deepEqual(core.normalizeLearningData(legacy).termLevels,{});
  const fresh=core.createEmptyState();
  assert.deepEqual(fresh.termLevels,{});
  assert.equal(core.validateLearningData({...fresh,format:core.DATA_FORMAT}),'');
});

test('termLevels: valid records pass, malformed records are rejected',()=>{
  const ok=exported();ok.termLevels={t1:{level:'known',updatedAt:'2026-12-02T00:00:00Z'},t2:{level:'fuzzy',updatedAt:'2026-12-02T00:00:00Z'},t3:{level:'unknown',updatedAt:'2026-12-02T00:00:00Z'}};
  assert.equal(core.validateLearningData(ok),'');
  const badLevel=exported();badLevel.termLevels={t1:{level:'perfect',updatedAt:'2026-12-02T00:00:00Z'}};
  assert.notEqual(core.validateLearningData(badLevel),'');
  const badShape=exported();badShape.termLevels=['known'];
  assert.notEqual(core.validateLearningData(badShape),'');
});

test('termLevels: merge keeps the newest record per term',()=>{
  const a=exported();a.termLevels={t1:{level:'unknown',updatedAt:'2026-12-01T00:00:00Z'}};
  const b=exported();b.termLevels={t1:{level:'known',updatedAt:'2026-12-02T00:00:00Z'},t2:{level:'fuzzy',updatedAt:'2026-12-02T00:00:00Z'}};
  const merged=core.mergeLearningData(a,b);
  assert.equal(merged.termLevels.t1.level,'known');
  assert.equal(merged.termLevels.t2.level,'fuzzy');
});

test('R3: a miss schedules the review for the next day',()=>{
  const h=harness();
  h.api.ui={quiz:{ids:['q1'],index:0,answers:[],selected:1,confidence:'medium',mode:'single'}};
  h.api.submitQuizAnswer({});
  assert.equal(h.api.state.reviews.q1.suggestedDays,1);
  assert.equal(h.api.state.reviews.q1.dueDate,addDays(today(),1));
});

test('R3: a correct redo in a practice session does not extend the review schedule',()=>{
  const h=harness();
  h.api.ui={quiz:{ids:['q1'],index:0,answers:[],selected:1,confidence:'medium',mode:'single'}};
  h.api.submitQuizAnswer({});
  const dueAfterMiss=h.api.state.reviews.q1.dueDate;
  h.api.ui={quiz:{ids:['q1'],index:0,answers:[],selected:0,confidence:'high',mode:'single'}};
  h.api.submitQuizAnswer({});
  assert.equal(h.api.state.attempts.length,2,'both answers stay in the history');
  assert.equal(h.api.state.reviews.q1.dueDate,dueAfterMiss,'the due date must not move later on a casual redo');
  assert.equal(h.api.state.reviews.q1.suggestedDays,1);
  assert.ok(h.api.state.reviews.q1.lastAnsweredAt,'lastAnsweredAt still refreshes');
});

test('R3: a correct answer in a review session whose due date arrived extends the schedule',()=>{
  const h=harness();
  h.api.state.attempts=[{questionId:'q1',correct:false,confidence:'medium',at:new Date(Date.now()-86400000).toISOString()}];
  h.api.state.reviews.q1={dueDate:today(),suggestedDays:1};
  h.api.ui={quiz:{ids:['q1'],index:0,answers:[],selected:0,confidence:'high',mode:'review'}};
  h.api.submitQuizAnswer({});
  assert.equal(h.api.state.reviews.q1.dueDate,addDays(today(),7));
  assert.equal(h.api.state.reviews.q1.suggestedDays,7);
});

test('R3: a first correct answer keeps the historical scheduling behaviour',()=>{
  const h=harness();
  h.api.ui={quiz:{ids:['q1'],index:0,answers:[],selected:0,confidence:'high',mode:'single'}};
  h.api.submitQuizAnswer({});
  assert.equal(h.api.state.reviews.q1.suggestedDays,7);
  assert.equal(h.api.state.reviews.q1.dueDate,addDays(today(),7));
});

test('R7/R8: glossary rows show the self-evaluation and the level filter UI',()=>{
  const h=harness();
  h.api.state.termLevels={term:{level:'known',updatedAt:'2026-12-02T00:00:00Z'}};
  const html=h.api.renderGlossary();
  assert.ok(html.includes('data-action="glossary-filter"'),'glossary filter chips render');
  assert.ok(html.includes('知ってる'),'the recorded level is shown on the term row');
  h.api.ui={glossaryFilter:'unknown'};
  const filtered=h.api.renderGlossary();
  assert.ok(filtered.includes('一致する用語がありません'),'a known term is hidden by the 知らない filter');
});

test('R7: flashcard mode renders the self-evaluation buttons',()=>{
  const h=harness();
  h.api.state.flashcards.mode='cards';
  const html=h.api.renderGlossary();
  assert.ok(html.includes('data-flash-eval="unknown"'));
  assert.ok(html.includes('data-flash-eval="fuzzy"'));
  assert.ok(html.includes('data-flash-eval="known"'));
});
