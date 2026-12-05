"use client";

import { useState } from "react";
import { getSupabaseClient } from "../lib/supabase-client";
import ThemeToggle from "./theme-toggle";

export default function AuthScreen() {
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const client = getSupabaseClient();
    if (!client) {
      setError("Supabase is not configured.");
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result =
        mode === "sign-in"
          ? await client.auth.signInWithPassword({ email: email.trim(), password })
          : await client.auth.signUp({ email: email.trim(), password });
      if (result.error) throw result.error;
      if (mode === "sign-up" && !result.data.session) {
        setMessage("Check your email to confirm your account, then sign in.");
      }
    } catch (authError) {
      setError(
        authError instanceof Error ? authError.message : "Authentication failed.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="app-shell auth-shell">
      <header className="auth-topbar">
        <div className="brand-lockup">
          <span className="brand-mark">M<span>.</span></span>
          <span className="brand-name">M.O.N.E.Y.<small>MILESTONES</small></span>
        </div>
        <ThemeToggle />
      </header>
      <section className="auth-card">
        <p className="eyebrow">YOUR FINANCES, YOUR ACCOUNT</p>
        <h1>{mode === "sign-in" ? "Welcome back." : "Create your account."}</h1>
        <p className="auth-description">
          Sign in to securely load your private financial data.
        </p>
        <form onSubmit={handleSubmit}>
          <label className="auth-field">
            Email
            <input
              autoComplete="email"
              autoCapitalize="none"
              required
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label className="auth-field">
            Password
            <input
              autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
              minLength={8}
              required
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          {message && <p className="auth-message" role="status">{message}</p>}
          <button className="profile-save-button" disabled={busy} type="submit">
            {busy
              ? "Please wait…"
              : mode === "sign-in"
                ? "Sign in"
                : "Create account"}
          </button>
        </form>
        <button
          className="auth-mode-button"
          onClick={() => {
            setMode((current) => current === "sign-in" ? "sign-up" : "sign-in");
            setError("");
            setMessage("");
          }}
          type="button"
        >
          {mode === "sign-in"
            ? "New here? Create an account"
            : "Already have an account? Sign in"}
        </button>
      </section>
    </main>
  );
}
