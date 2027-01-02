const USER_TYPES: Record<string, string> = {
  bireysel: "INDIVIDUAL",
  kurumsal: "CORPORATE",
};

/**
 * Parses customer import CSV lines.
 * Header optional. Columns:
 * Ad,Soyad,E-posta,Telefon,Müşteri Tipi,Firma Adı,Vergi No,Vergi Dairesi,Cari Kodu
 * A row needs a name and an email or a Cari Kodu.
 * (the English names firstName,lastName,email,phone,userType,companyName,taxNumber,taxOffice,customerCode also work)
 */
export function parseCustomerImportCsv(raw: string): Array<{
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  userType?: string;
  companyName?: string;
  taxNumber?: string;
  taxOffice?: string;
  customerCode?: string;
}> {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const split = (line: string) =>
    line.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));

  let start = 0;
  const first = split(lines[0]!).map((c) => c.toLowerCase());
  if (
    (first.includes("email") && first.includes("firstname")) ||
    (first.includes("ad") && first.includes("soyad"))
  ) {
    start = 1;
  }

  const rows: ReturnType<typeof parseCustomerImportCsv> = [];

  for (let i = start; i < lines.length; i++) {
    const cols = split(lines[i]!);
    const [firstName, lastName, email, phone, userType, companyName, taxNumber, taxOffice, customerCode] =
      cols;
    if (!firstName || (!customerCode && (!lastName || !email))) continue;
    rows.push({
      firstName,
      lastName: lastName ?? "",
      email: email || undefined,
      phone: phone || undefined,
      userType: USER_TYPES[userType?.toLocaleLowerCase("tr-TR") ?? ""] ?? (userType || undefined),
      companyName: companyName || undefined,
      taxNumber: taxNumber || undefined,
      taxOffice: taxOffice || undefined,
      customerCode: customerCode || undefined,
    });
  }
  return rows;
}
