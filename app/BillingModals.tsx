import { useState } from "react";
import {
  Check,
  ArrowLeft,
  CreditCard,
  ShieldCheck,
  Sparkles,
  Receipt,
  CheckCircle2,
} from "lucide-react";
import { api } from "./api";
import { Modal } from "./components";
import { RevivalEmblem } from "./AuthPages";
import type { Invoice, UserAccount } from "../shared/types.ts";

function formatCardNumber(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 16);
  return digits.replace(/(\d{4})(?=\d)/g, "$1 ");
}

function detectBrand(digits: string): string {
  if (digits.startsWith("5")) return "Mastercard";
  if (digits.startsWith("3")) return "Amex";
  return "Visa";
}

export function PlanModal({
  user,
  invoices,
  onClose,
  onStartCheckout,
  onDowngraded,
}: {
  user: UserAccount;
  invoices: Invoice[];
  onClose: () => void;
  onStartCheckout: () => void;
  onDowngraded: (data: { user: UserAccount; invoices: Invoice[] }) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const isPlus = user.plan === "plus";

  async function handleDowngrade() {
    setBusy(true);
    setError("");
    try {
      const res = await api<{ user: UserAccount; invoices: Invoice[] }>(
        "/billing/downgrade",
        { method: "POST" }
      );
      onDowngraded(res);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Your plan" onClose={onClose} wide>
      <div className="plan-modal-body">
        <div className="plan-columns">
          <section className="plan-col">
            <div className="plan-col-head">
              <h3>Free plan</h3>
              <span className="plan-price">USD $0/mo</span>
            </div>
            {isPlus ? (
              <button
                type="button"
                className="secondary plan-cta"
                disabled={busy}
                onClick={() => void handleDowngrade()}
              >
                {busy ? "Updating..." : "Downgrade to Free"}
              </button>
            ) : (
              <button
                type="button"
                className="plan-cta current"
                disabled
              >
                Your current plan
              </button>
            )}
            <ul className="plan-features">
              <li>
                <Check size={16} />
                <span>Available when demand is low</span>
              </li>
              <li>
                <Check size={16} />
                <span>Standard response speed</span>
              </li>
              <li>
                <Check size={16} />
                <span>Regular model updates (GPT-3.5)</span>
              </li>
            </ul>
          </section>

          <section className="plan-col plan-col-plus">
            <div className="plan-col-head">
              <h3>
                ChatGPT Plus{" "}
                {isPlus && <span className="plan-active-pill">Active</span>}
              </h3>
              <span className="plan-price">USD $20/mo</span>
            </div>
            {isPlus ? (
              <button
                type="button"
                className="plan-cta current"
                disabled
              >
                Your current plan
              </button>
            ) : (
              <button
                type="button"
                className="primary plan-cta"
                onClick={onStartCheckout}
              >
                Upgrade plan
              </button>
            )}
            <ul className="plan-features plus-checks">
              <li>
                <Check size={16} />
                <span>Available even when demand is high</span>
              </li>
              <li>
                <Check size={16} />
                <span>Faster response speed</span>
              </li>
              <li>
                <Check size={16} />
                <span>
                  Priority access to new features: GPT-4, Code Interpreter &amp;
                  Plugins
                </span>
              </li>
            </ul>
            {isPlus && user.plusRenewsAt && (
              <p className="plan-renew-note">
                Simulated renewal on{" "}
                {new Date(user.plusRenewsAt).toLocaleDateString()} · Cancel
                anytime
              </p>
            )}
          </section>
        </div>

        {error && (
          <p className="message-error" role="alert">
            {error}
          </p>
        )}

        {invoices.length > 0 && (
          <div className="plan-invoices">
            <h4>
              <Receipt size={15} />
              Simulated Billing History
            </h4>
            <div className="invoice-list">
              {invoices.map((inv) => (
                <div className="invoice-row" key={inv.id}>
                  <span>{new Date(inv.createdAt).toLocaleDateString()}</span>
                  <span>{inv.description}</span>
                  <span>
                    {inv.cardBrand} •••• {inv.cardLast4}
                  </span>
                  <strong>
                    ${(inv.amountCents / 100).toFixed(2)} {inv.currency}
                  </strong>
                  <span className="invoice-status">{inv.status}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <p className="plan-footnote">
          Local historical simulation of the 2023 ChatGPT Plus subscription
          flow. No real payment is processed.
        </p>
      </div>
    </Modal>
  );
}

export function SimulatedCheckoutView({
  user,
  onBack,
  onUpgraded,
}: {
  user: UserAccount;
  onBack: () => void;
  onUpgraded: (data: {
    user: UserAccount;
    invoice: Invoice;
    invoices: Invoice[];
  }) => void;
}) {
  const [cardNumber, setCardNumber] = useState("4242 4242 4242 4242");
  const [expiry, setExpiry] = useState("12 / 29");
  const [cvc, setCvc] = useState("424");
  const [holderName, setHolderName] = useState(user.name);
  const [country, setCountry] = useState("United States");
  const [address, setAddress] = useState("3180 18th St, San Francisco, CA");
  const [agreed, setAgreed] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<{
    user: UserAccount;
    invoice: Invoice;
    invoices: Invoice[];
  } | null>(null);

  async function handleSubscribe(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const digits = cardNumber.replace(/\D/g, "");
    if (digits.length < 12) {
      setError("Please enter a valid 16-digit test card number (e.g. 4242 4242 4242 4242).");
      return;
    }
    if (!agreed) {
      setError("Please confirm the simulated subscription terms.");
      return;
    }
    setProcessing(true);
    try {
      // Realistic brief Stripe-like processing feedback
      await new Promise((r) => setTimeout(r, 600));
      const res = await api<{
        user: UserAccount;
        invoice: Invoice;
        invoices: Invoice[];
      }>("/billing/upgrade", {
        method: "POST",
        body: JSON.stringify({
          cardLast4: digits.slice(-4),
          cardBrand: detectBrand(digits),
        }),
      });
      setReceipt(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setProcessing(false);
    }
  }

  if (receipt) {
    return (
      <div className="checkout-overlay">
        <div className="checkout-success-card">
          <div className="checkout-success-icon">
            <CheckCircle2 size={46} />
          </div>
          <span className="checkout-sim-badge">LOCAL SIMULATION COMPLETE</span>
          <h1>Welcome to ChatGPT Plus!</h1>
          <p>
            Your local Revival account <strong>{receipt.user.email}</strong> now
            has Plus access unlocked: GPT-4, Code Interpreter, and all 10
            Summer 2023 Plugins.
          </p>
          <div className="checkout-receipt-box">
            <div>
              <span>Plan</span>
              <strong>ChatGPT Plus</strong>
            </div>
            <div>
              <span>Simulated amount</span>
              <strong>$20.00 USD / month</strong>
            </div>
            <div>
              <span>Test card</span>
              <strong>
                {receipt.invoice.cardBrand} •••• {receipt.invoice.cardLast4}
              </strong>
            </div>
            <div>
              <span>Receipt ID</span>
              <strong>{receipt.invoice.id}</strong>
            </div>
          </div>
          <button
            type="button"
            className="auth-submit-btn"
            onClick={() => onUpgraded(receipt)}
          >
            <Sparkles size={16} />
            Start using ChatGPT Plus
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="checkout-overlay">
      <div className="checkout-shell">
        <div className="checkout-left">
          <button
            type="button"
            className="checkout-back"
            onClick={onBack}
            disabled={processing}
          >
            <ArrowLeft size={16} />
            <span className="checkout-brand-dot">
              <RevivalEmblem size={18} />
            </span>
            <span>ChatGPT</span>
            <span className="checkout-sim-badge">SIMULATED TEST MODE</span>
          </button>

          <div className="checkout-summary">
            <div className="checkout-sub-title">Subscribe to ChatGPT Plus</div>
            <div className="checkout-big-price">
              <strong>$20.00</strong>
              <span>
                per
                <br />
                month
              </span>
            </div>

            <div className="checkout-line-items">
              <div className="checkout-line">
                <div>
                  <strong>ChatGPT Plus Subscription</strong>
                  <small>Billed monthly · Local revival simulation</small>
                </div>
                <span>$20.00</span>
              </div>
              <div className="checkout-divider" />
              <div className="checkout-line muted-line">
                <span>Subtotal</span>
                <span>$20.00</span>
              </div>
              <div className="checkout-line muted-line">
                <span>Tax</span>
                <span>$0.00</span>
              </div>
              <div className="checkout-divider" />
              <div className="checkout-line total-line">
                <strong>Total due today</strong>
                <strong>$20.00</strong>
              </div>
            </div>

            <div className="checkout-safe-box">
              <ShieldCheck size={18} />
              <div>
                <strong>Simulated Checkout · No Real Charge</strong>
                <p>
                  Use the pre-filled synthetic test card (4242…). Only the last
                  4 digits are recorded locally for receipt display. Never enter
                  real credit card details.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="checkout-right">
          <form onSubmit={(e) => void handleSubscribe(e)}>
            <h2>Pay with card</h2>

            <div className="checkout-field">
              <label>Email</label>
              <input type="email" value={user.email} readOnly />
            </div>

            <div className="checkout-field">
              <label>Card information (synthetic test card)</label>
              <div className="checkout-card-group">
                <div className="checkout-card-num-row">
                  <input
                    aria-label="Test card number"
                    value={cardNumber}
                    onChange={(e) =>
                      setCardNumber(formatCardNumber(e.target.value))
                    }
                    placeholder="4242 4242 4242 4242"
                    required
                  />
                  <span className="checkout-card-brands">
                    <CreditCard size={16} />
                    VISA · MC
                  </span>
                </div>
                <div className="checkout-card-split">
                  <input
                    aria-label="Expiry date"
                    value={expiry}
                    onChange={(e) => setExpiry(e.target.value.slice(0, 7))}
                    placeholder="MM / YY"
                    required
                  />
                  <input
                    aria-label="CVC"
                    value={cvc}
                    onChange={(e) =>
                      setCvc(e.target.value.replace(/\D/g, "").slice(0, 4))
                    }
                    placeholder="CVC"
                    required
                  />
                </div>
              </div>
            </div>

            <div className="checkout-field">
              <label>Name on card</label>
              <input
                value={holderName}
                onChange={(e) => setHolderName(e.target.value)}
                required
              />
            </div>

            <div className="checkout-field">
              <label>Billing address</label>
              <div className="checkout-card-group">
                <select
                  aria-label="Country or region"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                >
                  <option value="United States">United States</option>
                  <option value="China">China</option>
                  <option value="Japan">Japan</option>
                  <option value="United Kingdom">United Kingdom</option>
                  <option value="Canada">Canada</option>
                  <option value="Singapore">Singapore</option>
                </select>
                <input
                  aria-label="Address line"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Address"
                />
              </div>
            </div>

            <label className="checkout-agree">
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
              />
              <span>
                You’ll be charged $20.00 monthly (local Revival simulation only
                — no real billing, downgrade anytime).
              </span>
            </label>

            {error && (
              <div className="auth-error-box" role="alert">
                {error}
              </div>
            )}

            <button
              type="submit"
              className="checkout-subscribe-btn"
              disabled={processing}
            >
              {processing ? "Processing simulated payment..." : "Subscribe"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
