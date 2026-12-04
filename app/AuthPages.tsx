import { useState } from "react";
import { Eye, EyeOff, ArrowLeft, Sparkles } from "lucide-react";
import { api } from "./api";
import type { Invoice, UserAccount } from "../shared/types.ts";
import { tx } from "./i18n";

/**
 * Clean geometric emblem recalling the 2023 ChatGPT Welcome/Auth mark.
 */
export function RevivalEmblem({ size = 38 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 41 41"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M37.532 16.87a9.963 9.963 0 0 0-.856-8.184 10.078 10.078 0 0 0-10.855-4.835A9.964 9.964 0 0 0 18.306.5a10.079 10.079 0 0 0-9.614 6.977 9.967 9.967 0 0 0-6.664 4.834 10.08 10.08 0 0 0 1.24 11.817 9.965 9.965 0 0 0 .856 8.185 10.079 10.079 0 0 0 10.855 4.835 9.965 9.965 0 0 0 7.516 3.35 10.078 10.078 0 0 0 9.617-6.981 9.967 9.967 0 0 0 6.663-4.834 10.079 10.079 0 0 0-1.242-11.813ZM22.498 37.886a7.474 7.474 0 0 1-4.799-1.735c.061-.033.168-.091.237-.134l7.964-4.6a1.294 1.294 0 0 0 .655-1.134V19.054l3.366 1.944a.12.12 0 0 1 .066.092v9.299a7.505 7.505 0 0 1-7.49 7.496ZM6.392 31.006a7.471 7.471 0 0 1-.894-5.023c.06.036.162.099.237.141l7.964 4.6a1.297 1.297 0 0 0 1.308 0l9.724-5.614v3.888a.12.12 0 0 1-.048.103l-8.051 4.649a7.504 7.504 0 0 1-10.24-2.744ZM4.297 13.62A7.469 7.469 0 0 1 8.2 10.333c0 .068-.004.19-.004.274v9.201a1.294 1.294 0 0 0 .654 1.132l9.723 5.614-3.366 1.944a.12.12 0 0 1-.114.012L7.044 23.86a7.504 7.504 0 0 1-2.747-10.24Zm27.658 6.437-9.724-5.615 3.367-1.943a.121.121 0 0 1 .113-.012l8.048 4.648a7.498 7.498 0 0 1-1.158 13.528v-9.476a1.293 1.293 0 0 0-.646-1.13Zm3.35-5.043c-.059-.037-.162-.099-.236-.141l-7.965-4.6a1.298 1.298 0 0 0-1.308 0l-9.723 5.614v-3.888a.12.12 0 0 1 .048-.103l8.05-4.645a7.497 7.497 0 0 1 11.135 7.763Zm-21.063 6.929-3.367-1.944a.12.12 0 0 1-.065-.092v-9.299a7.497 7.497 0 0 1 12.293-5.756 6.94 6.94 0 0 0-.236.134l-7.965 4.6a1.294 1.294 0 0 0-.654 1.132l-.006 11.225Zm1.829-3.943 4.33-2.501 4.332 2.5v5l-4.331 2.5-4.331-2.5V18Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function AuthPages({
  onAuthenticated,
}: {
  onAuthenticated: (data: { user: UserAccount; invoices: Invoice[] }) => void;
}) {
  const [view, setView] = useState<"welcome" | "login" | "signup">("welcome");
  const [step, setStep] = useState<1 | 2>(1);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  function switchView(next: "welcome" | "login" | "signup") {
    setView(next);
    setStep(1);
    setPassword("");
    setError("");
  }

  async function handleDemoLogin() {
    setLoading(true);
    setError("");
    try {
      const res = await api<{ user: UserAccount; invoices: Invoice[] }>(
        "/auth/demo",
        { method: "POST" }
      );
      onAuthenticated(res);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (step === 1) {
      const trimmed = email.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
        setError(tx("Email is not valid."));
        return;
      }
      setEmail(trimmed);
      setStep(2);
      return;
    }
    if (view === "signup" && password.length < 6) {
      setError(tx("Password must be at least 6 characters."));
      return;
    }
    setLoading(true);
    try {
      const endpoint = view === "signup" ? "/auth/register" : "/auth/login";
      const payload =
        view === "signup"
          ? { email, password, ...(name.trim() ? { name: name.trim() } : {}) }
          : { email, password };
      const res = await api<{ user: UserAccount; invoices: Invoice[] }>(
        endpoint,
        {
          method: "POST",
          body: JSON.stringify(payload),
        }
      );
      onAuthenticated(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  if (view === "welcome") {
    return (
      <div className="auth-splash">
        <div className="auth-splash-card">
          <div className="auth-splash-logo">
            <RevivalEmblem size={42} />
          </div>
          <h1>{tx("Welcome to ChatGPT")}</h1>
          <p>{tx("Log in with your Revival account to continue")}</p>
          <div className="auth-splash-actions">
            <button
              type="button"
              className="auth-green-btn"
              onClick={() => switchView("login")}
            >
              {tx("Log in")}
            </button>
            <button
              type="button"
              className="auth-green-btn"
              onClick={() => switchView("signup")}
            >
              {tx("Sign up")}
            </button>
          </div>
          <button
            type="button"
            className="auth-demo-link"
            disabled={loading}
            onClick={() => void handleDemoLogin()}
          >
            <Sparkles size={14} />
            {loading ? tx("Opening demo...") : tx("Continue with Demo Account (Free Plan)")}
          </button>
          {error && (
            <p className="auth-splash-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <footer className="auth-splash-footer">
          <span>{tx("ChatGPT August 2023 Revival")}</span>
          <span>·</span>
          <span>{tx("Local accounts only — do not enter real OpenAI credentials")}</span>
        </footer>
      </div>
    );
  }

  const isSignup = view === "signup";
  return (
    <div className="auth-page">
      <header className="auth-page-header">
        <button
          type="button"
          className="auth-back-btn"
          onClick={() => switchView("welcome")}
          aria-label={tx("Back to welcome")}
        >
          <ArrowLeft size={16} />
          {tx("Back")}
        </button>
        <div className="auth-black-logo">
          <RevivalEmblem size={32} />
        </div>
        <span className="auth-header-spacer" />
      </header>
      <main className="auth-card-wrap">
        <div className="auth-card">
          <h1>{isSignup ? tx("Create your account") : tx("Welcome back")}</h1>
          {isSignup && step === 1 && (
            <p className="auth-subtitle">
              {tx("New local accounts start on the Free Plan (GPT-3.5). You can simulate upgrading to ChatGPT Plus ($20/mo) anytime inside the app.")}
            </p>
          )}
          <form onSubmit={(e) => void handleSubmit(e)}>
            {step === 1 ? (
              <div className="auth-field">
                <label htmlFor="auth-email">{tx("Email address")}</label>
                <input
                  id="auth-email"
                  type="email"
                  autoFocus
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={tx("name@example.com")}
                />
              </div>
            ) : (
              <>
                <div className="auth-email-readonly">
                  <span>{email}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setStep(1);
                      setError("");
                    }}
                  >
                    {tx("Edit")}
                  </button>
                </div>
                {isSignup && (
                  <div className="auth-field">
                    <label htmlFor="auth-name">{tx("Display name (optional)")}</label>
                    <input
                      id="auth-name"
                      type="text"
                      maxLength={60}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={tx("Alex")}
                    />
                  </div>
                )}
                <div className="auth-field">
                  <label htmlFor="auth-password">{tx("Password")}</label>
                  <div className="auth-password-wrap">
                    <input
                      id="auth-password"
                      type={showPw ? "text" : "password"}
                      autoFocus
                      autoComplete={
                        isSignup ? "new-password" : "current-password"
                      }
                      required
                      minLength={isSignup ? 6 : 1}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        isSignup ? tx("At least 6 characters") : tx("Enter password")
                      }
                    />
                    <button
                      type="button"
                      className="auth-pw-toggle"
                      aria-label={showPw ? tx("Hide password") : tx("Show password")}
                      onClick={() => setShowPw((v) => !v)}
                    >
                      {showPw ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                </div>
              </>
            )}

            {error && (
              <div className="auth-error-box" role="alert">
                {error}
              </div>
            )}

            <button
              type="submit"
              className="auth-submit-btn"
              disabled={loading}
            >
              {loading ? tx("Please wait...") : tx("Continue")}
            </button>
          </form>

          <p className="auth-switch-line">
            {isSignup ? tx("Already have an account?") : tx("Don't have an account?")}{" "}
            <button
              type="button"
              onClick={() => switchView(isSignup ? "login" : "signup")}
            >
              {isSignup ? tx("Log in") : tx("Sign up")}
            </button>
          </p>

          {step === 1 && (
            <>
              <div className="auth-or-divider">
                <span>{tx("OR")}</span>
              </div>
              <button
                type="button"
                className="auth-alt-btn"
                disabled={loading}
                onClick={() => void handleDemoLogin()}
              >
                <Sparkles size={16} />
                {tx("Continue with Demo Account")}
              </button>
            </>
          )}
        </div>
      </main>
      <footer className="auth-page-footer">
        {tx("Local SQLite account · Never enter your real OpenAI password")}
      </footer>
    </div>
  );
}
