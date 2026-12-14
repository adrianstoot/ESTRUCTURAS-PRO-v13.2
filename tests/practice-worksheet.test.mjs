import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRACTICE_NODES, normalizePracticeRecord, normalizePracticeDraft, normalizePracticeImage,
  practiceProgress, createPracticeSheet, normalizePracticeImages, MAX_PRACTICE_IMAGES,
} from '../src/ui/PracticeNodes.js';

test('the original elevation has one distinct selectable location for each of the 24 nodes', () => {
  assert.deepEqual(PRACTICE_NODES.map(node => node.number), Array.from({ length: 24 }, (_, i) => i + 1));
  assert.equal(new Set(PRACTICE_NODES.map(({ x, y }) => `${x},${y}`)).size, 24);
  assert.ok(PRACTICE_NODES.every(({ x, y, prompt }) => x > 0 && x < 1250 && y > 0 && y < 736 && prompt));
  assert.match(PRACTICE_NODES[18].title, /móvil/);
  assert.match(PRACTICE_NODES[21].title, /fijo/);
  assert.match(PRACTICE_NODES[19].prompt, /cordón inferior/);
  assert.match(PRACTICE_NODES[20].prompt, /cordón horizontal/);
});

test('a worksheet tracks four justifications independently of optional name and dimensions', () => {
  const record = normalizePracticeRecord({
    node: 19, student: '  ', behavior: 'movil',
    loadPath: ' Apoyo vertical con desplazamiento longitudinal libre. ',
    solution: 'Placas, superficie de deslizamiento y guía lateral.',
    assembly: 'Presentar el asiento y revisar carrera antes de fijar la guía.',
  });
  assert.equal(practiceProgress(record), 4);
  assert.equal(practiceProgress(normalizePracticeRecord({ ...record, assembly: '   ' })), 3);
  assert.equal(record.student, '');
  assert.equal(record.loadPath, 'Apoyo vertical con desplazamiento longitudinal libre.');
  assert.equal(normalizePracticeRecord({ node: 25 }), null);
  assert.equal(normalizePracticeRecord({ node: 19, behavior: 'desconocido' }).behavior, '');
});

test('downloaded sheets escape user text and retain its original line breaks', () => {
  const record = normalizePracticeRecord({
    node: 24, student: 'Ana & Luis', behavior: 'combinado',
    solution: `<detalle>\n'placa' "unión"`, loadPath: 'Faldón a platabanda', assembly: 'Primero taller',
  });
  const sheet = createPracticeSheet(record);
  assert.match(sheet, /Nudo 24 · Cumbrera/);
  assert.match(sheet, /Ana &amp; Luis/);
  assert.match(sheet, /&lt;detalle&gt;\n&#39;placa&#39; &quot;unión&quot;/);
  assert.match(sheet, /white-space: pre-wrap/);
  assert.doesNotMatch(sheet, /<detalle>/);
});

test('a project draft roundtrips separate node records and its selected view', () => {
  const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=';
  const draft = {
    format: 'polonceau-draft-v1', activeNode: 19, image,
    records: [
      { node: 19, behavior: 'movil', assembly: 'Comprobar carrera del apoyo.' },
      { node: 22, behavior: 'fijo', assembly: 'Montar el asiento.' },
    ],
  };
  const restored = normalizePracticeDraft(JSON.parse(JSON.stringify(draft)));
  assert.equal(restored.activeNode, 19);
  assert.equal(restored.records.get(19).assembly, 'Comprobar carrera del apoyo.');
  assert.equal(restored.records.get(22).behavior, 'fijo');
  assert.equal(restored.image, image);
  assert.match(createPracticeSheet(restored.records.get(19), restored.image), /<img src="data:image\/png;base64,/);
  assert.equal(normalizePracticeDraft(null).records.size, 0);
  assert.equal(normalizePracticeImage('https://example.com/view.png'), '');
  assert.equal(normalizePracticeImage(`data:image/png;base64,${'A'.repeat(720000)}`), '');
});

test('multiple renders stay with the assigned node and only that node is exported', () => {
  const top = 'data:image/png;base64,QQ==';
  const iso = 'data:image/jpeg;base64,Qg==';
  const other = 'data:image/webp;base64,Qw==';
  const invalid = 'data:image/svg+xml;base64,PHN2Zy8+';
  const draft = normalizePracticeDraft({
    format: 'polonceau-draft-v1', activeNode: 2, records: [{ node: 2 }],
    viewsByNode: { 2: [top, iso, top, invalid], 8: [other], 25: [other] },
  });
  assert.deepEqual([...draft.images], [[2, [top, iso]], [8, [other]]]);
  assert.equal(draft.image, top);
  const html = createPracticeSheet(draft.records.get(2), draft.images.get(2));
  assert.equal((html.match(/<figure>/g) || []).length, 2);
  assert.ok(html.includes(iso) && !html.includes(other) && !html.includes(invalid));
  assert.equal(normalizePracticeImages(Array.from({ length: 20 }, (_, i) =>
    'data:image/jpeg;base64,' + Buffer.from(String(i)).toString('base64'))).length, MAX_PRACTICE_IMAGES);
});
