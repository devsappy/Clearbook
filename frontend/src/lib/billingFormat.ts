export function formatBillingAmount(minorUnits: number, currencyCode: string): string {
  const code = (currencyCode || 'USD').toUpperCase();
  const sym = code === 'INR' ? '₹' : code === 'BDT' ? '৳' : '$';
  const major = (minorUnits || 0) / 100;
  const decimals = Number.isInteger(major) ? 0 : 2;
  const formatted = major.toLocaleString(code === 'INR' ? 'en-IN' : 'en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${sym}${formatted}`;
}
