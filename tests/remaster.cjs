const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const manifest = JSON.parse(read('assets/manifest.json'));
const provenance = JSON.parse(read('assets/provenance.json'));
let passed = 0;
function test(name, action) {
  action();
  passed += 1;
  console.log('PASS ' + name);
}
function localFile(relative) {
  assert(!path.isAbsolute(relative) && !relative.split('/').includes('..'));
  const filename = path.join(root, relative);
  assert(fs.statSync(filename).isFile(), relative + ' is missing');
  return filename;
}

// A copied model must remain exactly the model supplied in the approved collection.
test('RM-01 All 42 runtime models retain their source bytes and embedded resources', () => {
  assert.equal(manifest.assets.length, 42);
  assert.equal(new Set(manifest.assets.map(item => item.id)).size, 42);
  assert.equal(Object.keys(provenance.source_sha256).length, 42);
  assert.equal(provenance.collection, 'Note_Pipe_Workshop_3D.zip');
  const categories = {};
  for (const item of manifest.assets) {
    categories[item.category] = (categories[item.category] || 0) + 1;
    const bytes = fs.readFileSync(localFile(item.model));
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), provenance.source_sha256[item.id].glb, item.id);
    assert.match(provenance.source_sha256[item.id].png, /^[a-f0-9]{64}$/);
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
    assert.equal(bytes.readUInt32LE(4), 2);
    assert.equal(bytes.readUInt32LE(8), bytes.length);
    assert.equal(bytes.toString('ascii', 16, 20), 'JSON');
    const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
    assert(gltf.meshes.length && gltf.materials.length, item.id + ' has no model or material');
    assert(gltf.buffers.every(buffer => !buffer.uri), item.id + ' depends on a separate buffer');
    assert((gltf.images || []).every(image => image.bufferView !== undefined || image.uri?.startsWith('data:')), item.id + ' depends on a remote image');
  }
  assert.deepEqual(categories, {'01_buildings':5,'02_objects':13,'03_backgrounds':5,'04_ui':15,'05_character':4});
});

test('RM-02 Catalog matches the manifest and transparent WebP dimensions', () => {
  const context = vm.createContext({});
  const catalog = JSON.parse(vm.runInContext(read('parts/art-catalog.js') + '\nJSON.stringify(ART_CATALOG)', context));
  assert.deepEqual(catalog, manifest.assets);
  for (const item of catalog) {
    const image = fs.readFileSync(localFile(item.art));
    assert.equal(image.toString('ascii', 0, 4), 'RIFF');
    assert.equal(image.toString('ascii', 8, 12), 'WEBP');
    assert.equal(image.toString('ascii', 12, 16), 'VP8X', item.id + ' should preserve alpha');
    assert(image[20] & 0x10, item.id + ' has lost its alpha channel');
    assert.equal(image.readUIntLE(24, 3) + 1, item.width, item.id + ' width');
    assert.equal(image.readUIntLE(27, 3) + 1, item.height, item.id + ' height');
  }
});

test('RM-03 The 3D engine and models stay lazy until the atelier opens', () => {
  let imports = 0;
  const context = vm.createContext({document:{addEventListener(){}}});
  const script = new vm.Script(read('parts/atelier.js'), {
    importModuleDynamically() { imports += 1; throw new Error('Unexpected eager import'); }
  });
  script.runInContext(context);
  assert.equal(imports, 0);
  const html = read('index.html');
  assert(!/<script[^>]+src=["'][^"']*assets\/vendor\//.test(html));
  assert(!/<link[^>]+(?:preload|modulepreload)[^>]*\.glb/.test(html));
  assert(!/<(?:script|link)[^>]+(?:src|href)=["']https?:/.test(html));
  assert(fs.statSync(localFile('assets/vendor/atelier-viewer.js')).size > 0);
  const atelier = read('parts/atelier.js');
  assert(atelier.includes("import(moduleUrl)"));
  assert(atelier.includes("./assets/vendor/atelier-viewer.js"));
});

test('RM-04 Every mission retains beat-scaled pipes, curve counts and score/bell alignment', () => {
  const elements = {};
  function element(id) {
    if (!elements[id]) elements[id] = {
      attributes:{}, classes:new Set(), innerHTML:'', clientWidth:304, clientHeight:300,
      setAttribute(key, value) { this.attributes[key] = String(value); },
      querySelector() { return null; },
      classList:{toggle(name, enabled) { if (enabled) elements[id].classes.add(name); else elements[id].classes.delete(name); }}
    };
    return elements[id];
  }
  const context = vm.createContext({console, document:{activeElement:null}, $:element});
  for (const name of ['engine','curriculum','view']) vm.runInContext(read('parts/' + name + '.js'), context, {filename:name+'.js'});
  context.verify = (value, message) => assert(value, message);
  const result = vm.runInContext(String.raw`
    let fixtureJob;
    function truthNow() { return fixtureJob; }
    function tags(html, tag, cssClass) {
      return [...html.matchAll(new RegExp('<' + tag + '\\b[^>]*>', 'g'))]
        .map(match => match[0]).filter(value => new RegExp('class="[^\"]*\\b' + cssClass + '\\b[^\"]*"').test(value));
    }
    function attr(tag, name) { return Number(tag.match(new RegExp('\\b' + name + '="([^\"]+)"'))?.[1]); }
    let rendered = 0;
    for (const day of DAYS) for (const seed of day.jobs) for (const width of [304,374,784]) {
      fixtureJob = makeJob(seed);
      $('stage').clientWidth = width;
      const g = geo(), list = sounds(fixtureJob);
      buildScore(g, fixtureJob, true);
      buildPipes(g, fixtureJob, {hideBells:false});
      const pipes = $('pipes').innerHTML, score = $('score').innerHTML;
      const tubes = tags(pipes, 'rect', 'tube');
      verify(tubes.length === list.length, seed.id + ' tube count');
      tubes.forEach((tube, index) => {
        const sound = list[index], start = num(sound.start), end = start + num(sound.len);
        verify(Math.abs(attr(tube,'x') - g.X(start) - 1) < 1e-7, seed.id + ' start');
        verify(Math.abs(attr(tube,'width') - (g.X(end)-g.X(start)-2)) < 1e-7, seed.id + ' duration width');
        verify(attr(tube,'width') > 0, seed.id + ' nonpositive pipe');
      });
      verify(tags(pipes,'g','bell').length === bells(fixtureJob), seed.id + ' bells');
      verify(tags(score,'path','curve').length === toCurves(fixtureJob).all.length, seed.id + ' curves');
      const heads = tags(score,'ellipse','head'), bellsRendered = tags(pipes,'circle','b');
      let soundIndex = 0;
      for (const sound of list) {
        verify(Math.abs(attr(heads[sound.from],'cx') - attr(bellsRendered[soundIndex++],'cx') - 1) < 1e-7, seed.id + ' shared score/pipe time axis');
      }
      for (const gradient of ['pipeMetal','pipeBrass']) verify((pipes.match(new RegExp('id="'+gradient+'"','g')) || []).length === 1, gradient + ' identifier');
      rendered += 1;
    }
    rendered;
  `, context);
  assert.equal(result, 49 * 3);
});

test('RM-05 Final-task concealment keeps answers out of the pipe label', () => {
  const elements = {};
  const context = vm.createContext({console,document:{activeElement:null}, $:id => elements[id]});
  for (const id of ['pipes','joints']) elements[id] = {
    attributes:{}, classes:new Set(), innerHTML:'', querySelector(){return null;},
    setAttribute(key,value){this.attributes[key]=String(value);},
    classList:{toggle(name,enabled){if(enabled)elements[id].classes.add(name);else elements[id].classes.delete(name);}}
  };
  for (const name of ['engine','curriculum','view']) vm.runInContext(read('parts/' + name + '.js'), context);
  vm.runInContext(`const hiddenJob=makeJob(DAYS[1].jobs.at(-1)); const hiddenGeometry={W:304,row:18,total:num(totalBeats(hiddenJob)),X:b=>46+b*25}; buildPipes(hiddenGeometry,hiddenJob,{hideBells:true});`,context);
  assert(elements.pipes.classes.has('hidebells'));
  assert.equal(elements.pipes.attributes['aria-label'],'물길. 방울은 물을 틀면 보여요.');
  const css = ['style','remaster','workshop'].map(name => read('parts/'+name+'.css')).join('\n');
  assert(/\.hidebells\s+\.bell\s*,\s*\.hidebells\s+\.len\s*\{\s*visibility\s*:\s*hidden/.test(css));
  assert(/\.pipes\.veiled\s+svg\s*,\s*\.pipes\.veiled\s+#joints\s*\{\s*visibility\s*:\s*hidden/.test(css));
});

console.log(passed + '/' + passed + ' remaster checks passed');
