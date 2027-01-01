"use client";
import { useState, useRef, useEffect } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Download, Share2, QrCode } from "lucide-react";
import { useAccount, money, LoginLink } from "../components/Workspace";
export default function Receive() {
  const { account, preview } = useAccount(),
    [qr, set] = useState<{
      data: string;
      amount: number;
      invoice: string;
    } | null>(null),
    [message, msg] = useState("");
  const code = useRef<SVGSVGElement>(null);
  const receipt = useRef<HTMLElement>(null);
  useEffect(() => {
    if (
      !qr ||
      !receipt.current ||
      receipt.current.getBoundingClientRect().top < window.innerHeight / 2
    )
      return;
    receipt.current?.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
      block: "nearest",
    });
  }, [qr]);
  async function save(share: boolean) {
    try {
      const image = new Image();
      image.src =
        "data:image/svg+xml;charset=utf-8," +
        encodeURIComponent(
          new XMLSerializer().serializeToString(code.current!),
        );
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.height = canvas.width = 900;
      canvas.getContext("2d")!.drawImage(image, 0, 0, 900, 900);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve),
      );
      if (!blob) throw Error();
      const file = new File(
        [blob],
        preview ? "sample-qr.png" : "PrahariPay.png",
        { type: "image/png" },
      );
      if (share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
        return;
      }
      if (share) {
        await navigator.clipboard.writeText(qr!.data);
        msg("QR data copied to clipboard.");
        return;
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) {
      if (!(e instanceof Error && e.name === "AbortError"))
        msg("Action unavailable in this browser. Try saving the QR image.");
    }
  }
  return (
    <div className="split">
      <form
        className="panel pad"
        onChange={() => {
          set(null);
          msg("");
        }}
        onReset={() => {
          set(null);
          msg("");
        }}
        onSubmit={(e) => {
          e.preventDefault();
          const fields = new FormData(e.currentTarget),
            amount = Number(fields.get("amount")),
            invoice = String(fields.get("ref")).trim() || "INV-" + Date.now(),
            note = String(fields.get("note")).trim();
          const data = preview
            ? "PrahariPay demo only. No payment. " + invoice
            : JSON.stringify({
                ver: 1,
                merchant_id: account.id,
                amount,
                invoice_id: invoice,
                timestamp: Math.floor(Date.now() / 1000),
                data: {
                  amount,
                  currency: "INR",
                  invoice_ref: invoice,
                  note: note || undefined,
                },
                security: { offline_mode: false, lock_amt: fields.has("lock") },
              });
          set({ data, invoice, amount });
        }}
      >
        <h2>Payment request</h2>
        <p>Create a QR code for an in-person payment to {account.username}.</p>
        <label>
          Amount (₹)
          <input
            type="number"
            className="big"
            name="amount"
            placeholder="0.00"
            min=".01"
            step=".01"
            required
          />
        </label>
        <label>
          Invoice reference
          <input
            name="ref"
            maxLength={64}
            placeholder="Generated automatically"
          />
        </label>
        <label>
          Note (optional)
          <textarea
            rows={3}
            name="note"
            maxLength={160}
            placeholder="What is this payment for?"
          />
        </label>
        <label className="check">
          <input type="checkbox" name="lock" defaultChecked />
          Request a fixed amount
        </label>
        <div className="line">
          <button className="btn" type="reset">
            Reset
          </button>
          <button className="btn primary">
            <QrCode />
            Generate QR
          </button>
        </div>
      </form>
      <section className="panel pad receipt" ref={receipt} aria-live="polite">
        <span className="status">
          {preview ? "Sample QR · No payment" : "PrahariPay QR"}
        </span>
        <h2>{account.username}</h2>
        {qr ? (
          <>
            <QRCodeSVG
              ref={code}
              size={360}
              value={qr.data}
              marginSize={4}
              level="M"
              fgColor="#102c26"
            />
            <strong className="big">{money(qr.amount)}</strong>
            <p>{qr.invoice}</p>
            <div className="group">
              <button className="btn" onClick={() => save(false)}>
                <Download />
                Save PNG
              </button>
              <button className="btn" onClick={() => save(true)}>
                <Share2 />
                Share
              </button>
            </div>
            <small role="status">{message}</small>
          </>
        ) : (
          <>
            <div className="placeholder">
              <QrCode />
            </div>
            <p>Enter an amount to create your QR code.</p>
          </>
        )}
        {preview && <LoginLink />}
      </section>
    </div>
  );
}
