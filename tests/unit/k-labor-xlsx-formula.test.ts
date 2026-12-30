import { expect, it } from 'vitest';
import { checkPatchFormula } from '@/lib/office/xlsx/patch';
import { fillOutcome } from '../../tools/k-labor/groups/office.mjs';
it.each(['=A1<>B1', '=A1>=1', '=A1<=-1', '=-A1*-2', '=A1&"x"&\'S 1\'!B2', '=A1--1', '=2^-1', '=SUM(A:A)', '=SUM(1:1)', '=IF(A1="",,1)', "=Table1[[#Totals],['#]]+'Jan Sales'!A1", '=A1%*2', '=A1<-1', '={1,-2;3,4}', '=A1=-1', '=+A1', "='[x.xlsx]S'!A1", '=[1]S!A1', '=A1=+1'])('정상 %s', (f) => expect(checkPatchFormula(f)).toBeNull());
it('outcome', () => { const w = [{ code: 'FORMULA_CELL_SKIPPED', at: 'S!A1' }]; const r = { ok: true, warnings: w, data: { changedCells: [] } };
 expect(fillOutcome(r, { cells: [{ sheet: 'S', cell: 'A1' }, { sheet: 'S', cell: 'a1' }] }).stop?.code).toBe('NOTHING_FILLED'); expect(fillOutcome(r, { cells: [{ sheet: 'S', cell: 'A1' }, { sheet: 'S', cell: 'B1' }] })).toMatchObject({ stop: null, extra: { skippedCells: ['S!A1'] } });
 expect(fillOutcome(r, { rows: { columns: { A: 'x' }, data: [{ x: 1 }] } }).stop).toBeTruthy(); });
