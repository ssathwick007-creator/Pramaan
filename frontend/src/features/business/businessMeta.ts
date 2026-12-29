export const BUSINESS_TYPES = [
  "Proprietorship",
  "Partnership",
  "Limited Liability Partnership (LLP)",
  "Private Limited",
  "Public Limited",
  "One Person Company (OPC)",
] as const;

export const INDUSTRIES = [
  "Manufacturing & Engineering",
  "Automotive Components",
  "Textiles & Apparel",
  "Chemicals & Plastics",
  "Electronics & Electricals",
  "Food Processing & Agro",
  "Logistics & Packaging",
  "IT & Professional Services",
  "Wholesale & Trading",
  "Other",
] as const;

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export function validateBusinessProfileFields(fields: {
  businessName: string;
  gstin: string;
}): { businessName?: string; gstin?: string } {
  const errors: { businessName?: string; gstin?: string } = {};
  if (fields.businessName.trim().length < 2) {
    errors.businessName = "Business name must be at least 2 characters.";
  }
  const cleanGstin = fields.gstin.trim().toUpperCase();
  if (cleanGstin && !GSTIN_REGEX.test(cleanGstin)) {
    errors.gstin = "Enter a valid 15-character GSTIN (e.g. 27AABCU9603R1ZM).";
  }
  return errors;
}
