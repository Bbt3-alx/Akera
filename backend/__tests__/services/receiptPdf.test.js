import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, jest } from "@jest/globals";
import QRCode from "qrcode";
import { generateReceiptPdf } from "../../utils/generateReceiptPdf.js";

it("renders the public token QR in memory without writing uncommitted files", async () => {
  const directory = mkdtempSync(join(tmpdir(), "akera-qr-"));
  const verificationToken = "v2." + "b".repeat(64);
  try {
    jest.spyOn(process, "cwd").mockReturnValue(directory);
    jest.replaceProperty(process, "env", {
      ...process.env,
      BASE_URL: "https://akera.example/",
    });
    const encodeQr = jest.spyOn(QRCode, "toDataURL");
    const pdf = await generateReceiptPdf({
      receiptNumber: "RCPT-A8F23C-000012",
      verificationToken,
      company: { name: "Test company" },
      snapshot: {
        transactionCode: "TX-00000012",
        beneficiaryName: "Test Beneficiary",
        companyAmount: 12000,
        companyCurrency: "FCFA",
        exchangeRate: 1,
        processedAt: new Date(),
      },
      signatureHash: "a".repeat(64),
    });

    expect(encodeQr).toHaveBeenCalledWith(
      "https://akera.example/api/v1/receipts/verify/" + verificationToken,
    );
    expect(readdirSync(directory)).toEqual([]);
    expect(Buffer.isBuffer(pdf)).toBe(true);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  } finally {
    jest.restoreAllMocks();
    rmSync(directory, { recursive: true, force: true });
  }
});
