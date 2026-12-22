import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {
  buildSanitaireReportPdfFilename,
  generateSanitaireClientReportPdf,
  toPdfSafeText,
} from '../src/services/sanitairePdfReport';

/**
 * Construit un petit PNG RGB valide (40x30) en mémoire pour tester l'embarquement photo sans accès réseau.
 */
function makeTinyTestPng(width = 40, height = 30): Uint8Array {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Buffer) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crcBuf]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rawRows: Buffer[] = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3);
    row[0] = 0;
    for (let x = 0; x < width; x++) {
      // Dégradé bleu Groupe Facility (#1B4565 -> #39A9DC)
      row[1 + x * 3] = 0x39;
      row[1 + x * 3 + 1] = Math.min(255, 0x70 + Math.floor((y / height) * 0x50));
      row[1 + x * 3 + 2] = 0xdc;
    }
    rawRows.push(row);
  }
  const idat = zlib.deflateSync(Buffer.concat(rawRows));
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return new Uint8Array(
    Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))])
  );
}

test('toPdfSafeText preserves French accents and strips emojis/unsupported glyphs safely', () => {
  const out = toPdfSafeText('🛍️ Tournée été — Départ 07h30 ➔ Clôture 11h45 · « RAS » d’aujourd’hui (15 €)');
  assert.equal(out.includes('Tournée été'), true);
  assert.equal(out.includes('Départ 07h30 -> Clôture 11h45'), true);
  assert.equal(out.includes('15 €'), true);
  assert.equal(out.includes('🛍'), false);
});

test('buildSanitaireReportPdfFilename creates clean ASCII client filename', () => {
  const name = buildSanitaireReportPdfFilename('Saint-Nazaire', '22/12/2026', 'Après-midi');
  assert.equal(name, 'Synthese_Tournee_Saint_Nazaire_Apres_midi_22-12-2026.pdf');
});

test('generateSanitaireClientReportPdf builds valid branded PDF with incidents, embedded photo and missing sites', async () => {
  const pngBytes = makeTinyTestPng(120, 80);
  const photoUrl = 'https://files.example.local/preuve-fermeture.png';
  const preloaded = new Map<string, { bytes: Uint8Array; mimeType: 'image/jpeg' | 'image/png' }>([
    [photoUrl, { bytes: pngBytes, mimeType: 'image/png' }],
  ]);

  const res = await generateSanitaireClientReportPdf({
    secteur: 'Pornichet',
    displayDate: '22/12/2026',
    dayLabel: 'Mardi',
    hhmm: '11:32',
    tourStartTime: '07:15',
    saison: 'Hiver',
    creneau: 'Matin',
    salarie: 'Abdel kader, Mourad',
    totalScheduledSites: 3,
    doneSitesCount: 2,
    marketInfo: { note: 'Marché des Halles — passage prioritaire avant 8h30 puis contrôle à 11h.' },
    passages: [
      {
        code: 'SAN-007',
        sanitaire: 'PORNICHET — Plage des Libraires',
        passageLabel: '1er passage',
        heure: '07:28',
        salarie: 'Abdel kader',
        resultat: 'RAS',
        anomalies: '',
        sdf: false,
        tag: false,
        ferme: false,
        commentaire: 'Propre, consommables réapprovisionnés',
      },
      {
        code: 'SAN-008',
        sanitaire: 'PORNICHET — Place du Marché',
        passageLabel: '1er passage',
        heure: '08:12',
        salarie: 'Abdel kader',
        resultat: 'Anomalie',
        anomalies: 'Porte, Tag',
        sdf: false,
        tag: true,
        ferme: false,
        commentaire: 'Tag façade extérieure côté parking + poignée PMR à resserrer',
        photoUrl,
      },
      {
        code: 'SAN-007',
        sanitaire: 'PORNICHET — Plage des Libraires',
        passageLabel: '2e passage',
        heure: '11:18',
        salarie: 'Mourad',
        resultat: 'Fermé',
        anomalies: 'WC bouché',
        sdf: false,
        tag: false,
        ferme: true,
        commentaire: 'Sanitaire mis hors service, mairie prévenue par téléphone (02 40 11 55 55)',
        photoUrl,
      },
    ],
    anomaliesOfDay: [
      {
        code: 'SAN-008',
        sanitaire: 'PORNICHET — Place du Marché',
        type: 'Tag',
        detail: 'Tag façade extérieure',
        statut: 'Client prévenu',
        heure: '08:12',
        salarie: 'Abdel kader',
        commentaire: 'Photo jointe au rapport',
        photoUrl,
      },
    ],
    missingSites: [{ code: 'SAN-009', name: 'PORNICHET — Pointe du Bec', passagesJourLabel: '1 passage' }],
    preloadedPhotosByUrl: preloaded,
  });

  assert.equal(Buffer.from(res.bytes.slice(0, 5)).toString('ascii'), '%PDF-');
  assert.ok(res.bytes.byteLength > 2500, `PDF trop petit: ${res.bytes.byteLength}`);
  assert.equal(res.filename, 'Synthese_Tournee_Pornichet_Matin_22-12-2026.pdf');
  assert.ok(res.pageCount >= 1);
  assert.ok(res.base64.length > 3000);
});

test('generateSanitaireClientReportPdf handles automatic multi-page pagination cleanly (30 passages)', async () => {
  const passages = Array.from({ length: 30 }, (_, i) => ({
    code: `SAN-${String(i + 1).padStart(3, '0')}`,
    sanitaire: `SAINT-NAZAIRE — Sanitaire Public N°${i + 1}`,
    passageLabel: i % 2 === 0 ? '1er passage' : '2e passage',
    heure: `${String(7 + Math.floor(i / 6)).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')}`,
    salarie: 'Eddy',
    resultat: 'RAS',
    anomalies: '',
    sdf: false,
    tag: false,
    ferme: false,
    commentaire: 'Nettoyage complet effectué, RAS',
  }));

  const res = await generateSanitaireClientReportPdf({
    secteur: 'Saint-Nazaire',
    displayDate: '22/12/2026',
    dayLabel: 'Mardi',
    hhmm: '14:15',
    saison: 'Hiver',
    salarie: 'Eddy',
    totalScheduledSites: 15,
    doneSitesCount: 15,
    passages,
    anomaliesOfDay: [],
    missingSites: [],
  });

  assert.equal(Buffer.from(res.bytes.slice(0, 5)).toString('ascii'), '%PDF-');
  assert.ok(res.pageCount >= 2, `Attendu >= 2 pages pour 30 lignes, reçu ${res.pageCount}`);
});
