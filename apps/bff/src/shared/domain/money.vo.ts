/**
 * Pure Domain Value Object for exact financial calculations (cents-based integer arithmetic).
 * Zero framework dependencies (Hexagonal Domain Layer).
 */
export class Money {
  private readonly cents: number;

  private constructor(cents: number) {
    if (!Number.isFinite(cents)) {
      throw new Error('Invalid monetary amount');
    }
    this.cents = Math.round(cents);
  }

  static fromAmount(amount: number): Money {
    return new Money(Math.round(amount * 100));
  }

  static zero(): Money {
    return new Money(0);
  }

  add(other: Money): Money {
    return new Money(this.cents + other.cents);
  }

  subtract(other: Money): Money {
    return new Money(this.cents - other.cents);
  }

  multiply(factor: number): Money {
    return new Money(Math.round(this.cents * factor));
  }

  percentage(ratePercent: number): Money {
    return new Money(Math.round((this.cents * ratePercent) / 100));
  }

  isNegative(): boolean {
    return this.cents < 0;
  }

  greaterThanOrEqual(other: Money): boolean {
    return this.cents >= other.cents;
  }

  toNumber(): number {
    return Number((this.cents / 100).toFixed(2));
  }
}
