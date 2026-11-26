import { Money } from './money.vo';

describe('Money Value Object', () => {
  it('adds and subtracts without floating point precision drift', () => {
    const a = Money.fromAmount(0.1);
    const b = Money.fromAmount(0.2);
    expect(a.add(b).toNumber()).toBe(0.3);
  });

  it('multiplies quantity and calculates change accurately', () => {
    const unit = Money.fromAmount(1290);
    const total = unit.multiply(3);
    expect(total.toNumber()).toBe(3870);

    const paid = Money.fromAmount(5000);
    expect(paid.subtract(total).toNumber()).toBe(1130);
  });
});
