"use client";
import { useState } from "react";
import { ImagePlus, ScanLine } from "lucide-react";
import { money } from "./Workspace";

type PaymentRequest = { merchant: string; invoice?: string; amount?: number };
function parseRequest(text: string): PaymentRequest {
  const sample = "PrahariPay demo only. No payment. ";
  if (text.startsWith(sample))
    return { merchant: "Demo wallet", invoice: text.slice(sample.length) };
  const request = JSON.parse(text);
  const merchant = request?.merchant_id ?? request?.merchantId;
  const amount = Number(request?.amount ?? request?.data?.amount);
  const invoice =
    request?.invoice_id ?? request?.invoiceId ?? request?.data?.invoice_ref;
  if (
    typeof merchant !== "string" ||
    !merchant.trim() ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    (request?.data?.currency && request.data.currency !== "INR")
  )
    throw new Error();
  return {
    merchant,
    amount,
    invoice: typeof invoice === "string" ? invoice : undefined,
  };
}

async function loadRequest(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error();
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const { data, width, height } = ctx.getImageData(
      0,
      0,
      canvas.width,
      canvas.height,
    );
    const { default: decode } = await import("jsqr");
    const qr = decode(data, width, height);
    if (!qr) throw new Error();
    return parseRequest(qr.data);
  } finally {
    bitmap.close();
  }
}

export function ScanRequest() {
  const [request, set] = useState<PaymentRequest | null>(null);
  const [busy, wait] = useState(false),
    [error, fail] = useState("");
  return (
    <div className="stack">
      {request ? (
        <div className="stack" role="status">
          <span className="status review">
            {request.amount ? "Unverified request" : "Demo QR"}
          </span>
          {request.amount && (
            <strong className="big">{money(request.amount)}</strong>
          )}
          <dl>
            <div>
              <dt>Merchant</dt>
              <dd>{request.merchant}</dd>
            </div>
            {request.invoice && (
              <div>
                <dt>Invoice</dt>
                <dd>{request.invoice}</dd>
              </div>
            )}
          </dl>
          <p>
            {request.amount
              ? "Confirm the merchant and amount in the PrahariPay mobile app before paying."
              : "This sample can’t be used to make a payment."}
          </p>
        </div>
      ) : (
        <>
          <div className="scan-art">
            <ScanLine />
          </div>
          <p>
            Choose a photo of a PrahariPay QR code to preview the request on
            this device. No money will be sent.
          </p>
        </>
      )}
      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
      <label className="btn primary file-choice">
        <ImagePlus />
        {busy ? "Reading QR…" : request ? "Scan another QR" : "Choose QR image"}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={busy}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            set(null);
            fail("");
            if (file.size > 12 * 1024 * 1024) {
              fail("Choose an image smaller than 12 MB.");
              return;
            }
            wait(true);
            try {
              set(await loadRequest(file));
            } catch {
              fail(
                "Couldn’t read a PrahariPay request. Try a clear photo of the complete QR code.",
              );
            } finally {
              wait(false);
            }
          }}
        />
      </label>
    </div>
  );
}
