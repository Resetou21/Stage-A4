import test from 'node:test';
import assert from 'node:assert/strict';
import {
  serializePiecesChangees,
  parsePiecesChangees,
  extractManualPieceEntry,
  type PieceChangeeEntry,
} from '../src/services/maintenanceApi';

test('serializePiecesChangees & parsePiecesChangees round-trip cleanly', () => {
  const input: PieceChangeeEntry[] = [
    { piece: 'Bavette arrière', date: '2026-12-17' },
    { piece: 'Batterie 24V (neuve)', date: '2026-11-20' },
  ];
  const serialized = serializePiecesChangees(input);
  assert.equal(serialized, '2026-12-17 | Bavette arrière\n2026-11-20 | Batterie 24V (neuve)');

  const parsed = parsePiecesChangees(serialized, '2026-12-01');
  assert.deepEqual(parsed, input);
});

test('parsePiecesChangees handles French dates, bullet prefixes and freehand text', () => {
  const raw = [
    '• 15/11/2026 - Brosse cylindrique',
    '- Flexible aspiration',
    '2026-12-10 | Joint de cuve',
    '   ',
  ].join('\n');

  const parsed = parsePiecesChangees(raw, '2026-12-17');
  assert.deepEqual(parsed, [
    { date: '2026-11-15', piece: 'Brosse cylindrique' },
    { date: '2026-12-17', piece: 'Flexible aspiration' },
    { date: '2026-12-10', piece: 'Joint de cuve' },
  ]);
});

test('serializePiecesChangees ignores blank entries and empty arrays', () => {
  assert.equal(serializePiecesChangees([]), '');
  assert.equal(serializePiecesChangees(undefined), '');
  assert.equal(
    serializePiecesChangees([
      { piece: '   ', date: '2026-12-17' },
      { piece: 'Suceur avant', date: '' },
    ]),
    'Suceur avant'
  );
});

test('extractManualPieceEntry extracts manual FR/ISO dates or falls back cleanly', () => {
  assert.deepEqual(
    extractManualPieceEntry('Bavette arrière 05/12/2026', '2026-12-17'),
    { piece: 'Bavette arrière', date: '2026-12-05' }
  );
  assert.deepEqual(
    extractManualPieceEntry('5/11/26 - Batterie 24V', '2026-12-17'),
    { piece: 'Batterie 24V', date: '2026-11-05' }
  );
  assert.deepEqual(
    extractManualPieceEntry('Brosse cylindrique (le 10/12/2026)', '2026-12-17'),
    { piece: 'Brosse cylindrique', date: '2026-12-10' }
  );
  assert.deepEqual(
    extractManualPieceEntry('Flexible aspiration', '2026-12-17'),
    { piece: 'Flexible aspiration', date: '2026-12-17' }
  );
  assert.equal(extractManualPieceEntry('   ', '2026-12-17'), null);
});

