import {
  attributeKey,
  canonicalValue,
  insertInOrder,
  TemplateField,
  valueError,
} from './attribute-template';

const field = (data: Partial<TemplateField>): TemplateField => ({
  key: 'k',
  name: 'Alan',
  type: 'TEXT',
  unit: null,
  options: [],
  required: false,
  sortOrder: 0,
  ...data,
});

describe('attribute templates', () => {
  it('builds the same system key as the migration', () => {
    expect(attributeKey('Sağ/sol/çift taraflı')).toBe('sag_sol_cift_tarafli');
    expect(attributeKey('IP koruma sınıfı')).toBe('ip_koruma_sinifi');
  });

  it('checks values by type', () => {
    const number = field({ type: 'NUMBER' });
    expect(valueError(number, '2,1')).toBeNull();
    expect(valueError(number, '210 cm')).toContain('sayı değil');
    expect(valueError(field({ type: 'BOOLEAN' }), 'var')).not.toBeNull();
    const options = ['Yetişkin', 'Çocuk'];
    const many = field({ type: 'MULTI_SELECT', options });
    expect(valueError(many, 'Yetişkin, Çocuk')).toBeNull();
    expect(valueError(many, 'Yetişkin, Kedi')).toContain('"Kedi"');
    expect(valueError(field({ type: 'SELECT', options }), 'Çocuk')).toBeNull();
  });

  it('corrects the spelling of known options only', () => {
    const options = ['Steril', 'Steril değil'];
    const select = field({ type: 'SELECT', options });
    expect(canonicalValue(select, 'STERİL DEĞİL')).toBe('Steril değil');
    expect(canonicalValue(select, 'belki')).toBe('belki');
    expect(canonicalValue(field({ type: 'BOOLEAN' }), 'hayir')).toBe('Hayır');
    expect(canonicalValue(field({}), 'pvc')).toBe('pvc');
  });

  it('inserts by template order and keeps foreign rows', () => {
    const fields = [{ key: 'a' }, { key: 'b' }, { key: 'c' }];
    const rows = [{ key: 'a' }, { key: 'c' }, { key: 'x' }];
    expect(
      insertInOrder(rows, { key: 'b' }, fields).map((row) => row.key),
    ).toEqual(['a', 'b', 'c', 'x']);
    expect(insertInOrder(rows, { key: 'y' }, fields).at(-1)).toEqual({
      key: 'y',
    });
  });
});
