export const careOptions = ["Not sure yet", "Medical", "Surgical", "Dental", "Rehabilitation", "Longevity", "Holistic health", "Second opinion"];
export function parseAttachmentLimit(value) {
  if (value === undefined || value === "") return 10;
  if (!/^(?:[1-9]|10)$/.test(value)) throw new Error("NEXT_PUBLIC_ENQUIRY_MAX_MIB must be an integer from 1 to 10.");
  return Number(value);
}
export const maxAttachmentMiB = parseAttachmentLimit(process.env.NEXT_PUBLIC_ENQUIRY_MAX_MIB);
export const maxAttachmentBytes = maxAttachmentMiB * 1024 * 1024;
export const maxAttachmentCount = 5;
export const reportAccept = ".pdf,.jpg,.jpeg,.png,.heic,.doc,.docx";

export function attachmentError(files) {
  if (files.length > maxAttachmentCount) return "Attach up to five reports.";
  if (files.reduce((total, file) => total + file.size, 0) > maxAttachmentBytes) return `Keep the combined size of your reports within ${maxAttachmentMiB} MiB.`;
  if (files.some(file => !/\.(pdf|jpe?g|png|heic|docx?)$/i.test(file.name))) return "Choose a PDF, JPG, PNG, HEIC, DOC or DOCX report.";
  return null;
}
