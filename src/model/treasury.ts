/* The city's money, in $ millions, and its tax rate. */

export const STARTING_BALANCE = 186;
export const STARTING_TAX_RATE = 9;
export const MINIMUM_TAX_RATE = 2;
export const MAXIMUM_TAX_RATE = 20;

export const NOT_ENOUGH_MONEY = 'Not enough money in the treasury.';

export class Treasury {
  private currentBalance = STARTING_BALANCE;
  private currentTaxRate = STARTING_TAX_RATE;
  private lastMonthFlow = 0;

  get balance(): number {
    return this.currentBalance;
  }

  /** Percent. */
  get taxRate(): number {
    return this.currentTaxRate;
  }

  /** Income minus upkeep at the last month's end ($M); 0 before the first month closes. */
  get monthlyFlow(): number {
    return this.lastMonthFlow;
  }

  canAfford(cost: number): boolean {
    return this.currentBalance >= cost;
  }

  /** Pay for something; returns false, spending nothing, when the money isn't there. */
  spend(cost: number): boolean {
    if (!this.canAfford(cost)) return false;
    this.currentBalance -= cost;
    return true;
  }

  adjustTaxRate(change: number): void {
    this.currentTaxRate = Math.max(MINIMUM_TAX_RATE, Math.min(MAXIMUM_TAX_RATE, this.currentTaxRate + change));
  }

  closeMonth(income: number, upkeep: number): void {
    this.lastMonthFlow = income - upkeep;
    this.currentBalance += this.lastMonthFlow;
  }

  /** Put saved money back. */
  restore(saved: { balance: number; taxRate: number; monthlyFlow: number }): void {
    this.currentBalance = saved.balance;
    this.currentTaxRate = Math.max(MINIMUM_TAX_RATE, Math.min(MAXIMUM_TAX_RATE, saved.taxRate));
    this.lastMonthFlow = saved.monthlyFlow;
  }

  reset(): void {
    this.currentBalance = STARTING_BALANCE;
    this.currentTaxRate = STARTING_TAX_RATE;
    this.lastMonthFlow = 0;
  }
}
