import { describe, expect, it } from 'vitest';
import { isBusinessDay, isItalianHoliday, nextBusinessDay } from '../../src/domain/holidays';
import { buildItems } from '../../src/domain/items';
import { emptyData } from '../../src/storage/backup';
import type { Rule } from '../../src/domain/types';

describe('giorni lavorativi', () => {
  it('feste nazionali fisse e lunedì di Pasqua', () => {
    expect(isItalianHoliday('2027-01-01')).toBe(true);
    expect(isItalianHoliday('2027-12-25')).toBe(true);
    expect(isItalianHoliday('2027-03-29')).toBe(true); // Pasqua 2027 = 28/3
    expect(isItalianHoliday('2026-04-06')).toBe(true); // Pasqua 2026 = 5/4
    expect(isItalianHoliday('2027-01-05')).toBe(false);
  });
  it('sabato e domenica non sono lavorativi', () => {
    expect(isBusinessDay('2027-01-02')).toBe(false); // sabato
    expect(isBusinessDay('2027-01-03')).toBe(false); // domenica
    expect(isBusinessDay('2027-01-04')).toBe(true); // lunedì
  });
  it('nextBusinessDay salta il fine settimana e le feste', () => {
    expect(nextBusinessDay('2027-01-01')).toBe('2027-01-04'); // venerdì festivo
    expect(nextBusinessDay('2027-03-27')).toBe('2027-03-30'); // sabato, domenica di Pasqua, lunedì festivo
    expect(nextBusinessDay('2027-01-05')).toBe('2027-01-05');
  });
});

const rule = (extra: Partial<Rule> = {}): Rule => ({
  id: 'r', name: 'Mutuo', kind: 'expense', amount: 50000, variable: false, rrule: 'FREQ=MONTHLY;BYMONTHDAY=2', start: '2026-01-01', active: true, autoDebit: true, ...extra,
});
const dataWith = (r: Rule) => ({ ...emptyData(), rules: [r] });

describe('addebito automatico in un giorno festivo', () => {
  it('passa al primo giorno lavorativo dopo e ricorda la scadenza', () => {
    const [i] = buildItems(dataWith(rule()), '2027-01-01', '2027-01-31', '2027-01-03'); // 2/1/2027 è sabato
    expect(i).toMatchObject({ day: '2027-01-04', dueDay: '2027-01-02', paid: false });
  });
  it('risulta pagato dal giorno lavorativo, non dalla scadenza', () => {
    const d = dataWith(rule());
    expect(buildItems(d, '2027-01-01', '2027-01-31', '2027-01-03')[0].paid).toBe(false);
    expect(buildItems(d, '2027-01-01', '2027-01-31', '2027-01-04')[0]).toMatchObject({ paid: true, paidOn: '2027-01-04' });
  });
  it('sta nel mese in cui cade davvero: una scadenza di fine mese che finisce nel mese dopo', () => {
    const r = rule({ rrule: 'FREQ=MONTHLY;BYMONTHDAY=31' }); // 31/1/2027 è domenica → lunedì 1/2
    expect(buildItems(dataWith(r), '2027-01-01', '2027-01-31', '2027-01-15').filter((i) => i.day.startsWith('2027-01'))).toHaveLength(0);
    expect(buildItems(dataWith(r), '2027-02-01', '2027-02-28', '2027-01-15')[0]).toMatchObject({ day: '2027-02-01', dueDay: '2027-01-31' });
  });
  it('un giorno lavorativo resta dov è, e gli accrediti non si spostano', () => {
    expect(buildItems(dataWith(rule({ rrule: 'FREQ=MONTHLY;BYMONTHDAY=5' })), '2027-01-01', '2027-01-31', '2027-01-01')[0].dueDay).toBeUndefined();
    const inc = buildItems(dataWith(rule({ kind: 'income', rrule: 'FREQ=MONTHLY;BYMONTHDAY=2' })), '2027-01-01', '2027-01-31', '2027-01-01')[0];
    expect(inc.day).toBe('2027-01-02');
  });
  it('senza addebito automatico la data non cambia', () => {
    expect(buildItems(dataWith(rule({ autoDebit: false })), '2027-01-01', '2027-01-31', '2027-01-01')[0].day).toBe('2027-01-02');
  });
  it('gli override restano sulla scadenza della regola', () => {
    const d = dataWith(rule());
    d.overrides = [{ ruleId: 'r', day: '2027-01-02', amount: 12345 }];
    expect(buildItems(d, '2027-01-01', '2027-01-31', '2027-01-01')[0]).toMatchObject({ day: '2027-01-04', amount: 12345 });
  });
});
