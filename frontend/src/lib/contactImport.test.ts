import { describe, expect, it } from "vitest";

import { parseContactFile } from "./contactImport";

describe("contact file import", () => {
  it("reads names and numbers from a vCard (phone or Google export)", () => {
    const vcf = ["BEGIN:VCARD", "VERSION:3.0", "FN:Ravi Anna", "TEL;TYPE=CELL:+91 98765 43210", "TEL;TYPE=HOME:044 2345 6789", "END:VCARD", "BEGIN:VCARD", "FN:Asha", "TEL:9123456789", "END:VCARD"].join("\r\n");
    expect(parseContactFile("c.vcf", vcf)).toEqual([
      { name: "Ravi Anna", number: "+91 98765 43210" },
      { name: "Ravi Anna", number: "044 2345 6789" },
      { name: "Asha", number: "9123456789" },
    ]);
  });
  it("reads a Google Contacts CSV with Name and Phone columns", () => {
    const csv = 'First Name,Last Name,Phone 1 - Value,Phone 2 - Value\nRavi,Anna,+919876543210,\nAsha,,9123456789,044 23456789\n';
    expect(parseContactFile("contacts.csv", csv)).toEqual([
      { name: "Ravi Anna", number: "+919876543210" },
      { name: "Asha", number: "9123456789" },
      { name: "Asha", number: "044 23456789" },
    ]);
  });
  it("handles quoted CSV cells with commas", () => {
    const csv = 'Name,Phone\n"Rao, K",9876543210\n';
    expect(parseContactFile("c.csv", csv)).toEqual([{ name: "Rao, K", number: "9876543210" }]);
  });
  it("ignores lines with no number and unfolds folded vCard lines", () => {
    const vcf = "BEGIN:VCARD\nFN:Long\n Name\nEND:VCARD\nBEGIN:VCARD\nFN:X\nTEL:9876543210\nEND:VCARD";
    expect(parseContactFile("c.vcf", vcf)).toEqual([{ name: "X", number: "9876543210" }]);
  });
});
