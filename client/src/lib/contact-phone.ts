export function isContactPhone(value: string): boolean {
  const phone = value.trim();
  return (
    phone.length <= 40 && /^\+?[0-9][0-9 .()-]*$/.test(phone) && /^\d{9,15}$/.test(phone.replace(/\D/g, ''))
  );
}
