const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
class Element {
  constructor(tag='div') {this.tagName=tag;this.children=[];this.listeners={};this.style={};this.attrs={};}
  append(...children) {for (const child of children) {if (child.parentElement) child.parentElement.children=child.parentElement.children.filter(c=>c!==child);child.parentElement=this;this.children.push(child);}}
  setAttribute(k,v) {this.attrs[k]=v;}
  addEventListener(k,v) {(this.listeners[k] ||= []).push(v);}
  fire(type) {for (const fn of this.listeners[type] || []) fn({target:this,preventDefault(){}});}
  querySelectorAll(tag) {return this.children.flatMap(child => [...(child.tagName===tag?[child]:[]),...child.querySelectorAll(tag)]);}
  closest(selector) {return selector.split(',').some(tag=>tag.trim()===this.tagName)?this:null;}
  contains(child) {return this.children.includes(child)||this.children.some(c=>c.contains(child));}
}
test('selecting a catalogue row lazily opens a large thumbnail with its own download links', () => {
  const window={};
  vm.runInNewContext(fs.readFileSync(require('node:path').resolve(__dirname,'../static/scene-thumbnails.js'),'utf8'), {window,document:{createElement:tag=>new Element(tag)}});
  assert.equal(typeof window.SceneThumbnails.expand,'function');
  const row=new Element(),trigger=new Element('button'),link=new Element('a');link.href='/snapshot/selected/download';row.append(trigger,link);
  const panel=window.SceneThumbnails.expand(row,{thumbnail_url:'/api/scene-catalog/abc/thumbnail/2'},'Scene 2',trigger);
  assert.equal(panel.hidden,true);assert.equal(panel.querySelectorAll('img').length,0);
  trigger.fire('click');
  assert.equal(panel.hidden,false);assert.equal(panel.querySelectorAll('img').length,1);
  assert.equal(panel.querySelectorAll('img')[0].src,'/api/scene-catalog/abc/thumbnail/2');
  assert.ok(panel.contains(link));assert.equal(link.href,'/snapshot/selected/download');
  trigger.fire('click');assert.equal(panel.querySelectorAll('img').length,1);
});

test('CDSE and S3 CDSE thumbnails validate and expand to 512px quicklooks', () => {
  const window={};
  vm.runInNewContext(fs.readFileSync(require('node:path').resolve(__dirname,'../static/scene-thumbnails.js'),'utf8'), {window,document:{createElement:tag=>new Element(tag)}});
  const url='/api/cdse/thumbnail/0a9798ab-9366-4fa3-80e7-eaae981d7dcf';
  assert.equal(window.SceneThumbnails.valid(url),true);
  assert.equal(window.SceneThumbnails.valid(`${url}?size=512`),true);
  assert.equal(window.SceneThumbnails.valid(`${url}?size=9999`),false);
  const row=new Element();row.classList={add(){}};
  const thumb=window.SceneThumbnails.append(row,{thumbnail_url:url},'S1C_IW_RAW','scene-provider-row');
  assert.equal(thumb.querySelectorAll('img')[0].src,url);
  thumb.fire('click');
  const expanded=row.children.find(c=>c.className==='scene-inline-details');
  assert.ok(expanded && expanded.hidden===false);
  const img=expanded.querySelectorAll('img')[0];
  assert.equal(img.src,`${url}?size=512`);
  img.fire('error');
  assert.equal(img.src,url);
});
