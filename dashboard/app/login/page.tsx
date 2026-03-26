"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { login, register } from "../services/api";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [isMerchant, setIsMerchant] = useState(true);
  const [isRegister, setIsRegister] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const getErrorMessage = (err: unknown) => {
    if (err instanceof Error) return err.message;
    return "Authentication failed";
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      if (isRegister) {
        await register(username, password, isMerchant);
        setIsRegister(false);
        setError("");
      }

      // Login
      const data = await login(username, password);
      localStorage.setItem("access_token", data.access_token);
      localStorage.setItem("refresh_token", data.refresh_token);
      localStorage.setItem("user_id", data.user_id);
      localStorage.setItem("username", data.username);
      router.push("/");
    } catch (err: unknown) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen bg-[#f8f6f0] flex items-center justify-center p-4 relative"
      style={{
        backgroundImage: 'url("/login-bg.png")',
        backgroundSize: "cover",
        backgroundPosition: "center",
        backgroundRepeat: "no-repeat"
      }}
    >
      <div className="w-full max-w-md relative z-10 animate-fade-in-up">
        {/* Logo */}
        <div className="text-center mb-8 drop-shadow-md">
          <div className="inline-flex h-16 w-16 rounded-3xl bg-(--color-primary) items-center justify-center text-white text-3xl font-bold mb-4 shadow-xl">
            P
          </div>
          <h1 className="text-3xl font-bold text-gray-900 tracking-tight">PrahariPay</h1>
          <p className="text-sm text-gray-800 mt-2 font-medium bg-white/50 backdrop-blur-md py-1.5 px-4 rounded-full inline-block shadow-sm border border-white/60">
            AI-Powered Guardian Payment Protocol
          </p>
        </div>

        {/* Card */}
        <div className="bg-white/60 backdrop-blur-xl border border-white/60 rounded-3xl p-8 shadow-[0_20px_60px_rgba(0,0,0,0.1)] transition-all hover:shadow-[0_20px_60px_rgba(0,0,0,0.15)]">
          <h2 className="text-2xl font-bold text-gray-900 mb-1">
            {isRegister ? "Create Account" : "Welcome Back"}
          </h2>
          <p className="text-sm text-gray-600 mb-8 font-medium">
            {isRegister
              ? "Register your merchant identity"
              : "Sign in to your merchant portal"}
          </p>

          {error && (
            <div className="mb-4 px-4 py-2 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-sm">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Username */}
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-2 uppercase tracking-wider">
                Prahari ID
              </label>
              <div className="relative group">
                <span className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-(--color-primary) transition-colors text-xl">
                  person
                </span>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full pl-12 pr-4 py-3.5 rounded-2xl bg-white/70 backdrop-blur-sm border border-white/60 text-gray-900 placeholder-gray-400 focus:outline-none focus:border-(--color-primary)/70 focus:ring-4 focus:ring-(--color-primary)/10 shadow-sm transition-all hover:bg-white/90"
                  placeholder="Enter your Prahari ID"
                  required
                />
              </div>
            </div>

            {/* Password */}
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-2 uppercase tracking-wider">
                Passphrase
              </label>
              <div className="relative group">
                <span className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-(--color-primary) transition-colors text-xl">
                  lock
                </span>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-12 pr-4 py-3.5 rounded-2xl bg-white/70 backdrop-blur-sm border border-white/60 text-gray-900 placeholder-gray-400 focus:outline-none focus:border-(--color-primary)/70 focus:ring-4 focus:ring-(--color-primary)/10 shadow-sm transition-all hover:bg-white/90"
                  placeholder="Enter passphrase"
                  required
                />
              </div>
            </div>

            {/* Merchant Toggle */}
            <div className="flex items-center justify-between p-3.5 rounded-2xl bg-white/50 backdrop-blur-sm border border-white/60 transition-colors hover:bg-white/70">
              <span className="text-sm font-bold text-gray-700 flex items-center gap-2 tracking-wide">
                <span className="material-symbols-outlined text-lg text-(--color-primary)">storefront</span>
                MERCHANT MODE
              </span>
              <button
                type="button"
                onClick={() => setIsMerchant(!isMerchant)}
                className={`relative w-14 h-7 rounded-full transition-all duration-300 shadow-inner ${isMerchant ? "bg-(--color-primary)" : "bg-gray-300"
                  }`}
              >
                <span
                  className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow-sm transition-transform duration-300 ${isMerchant ? "translate-x-7" : ""
                    }`}
                />
              </button>
            </div>

            {/* Submit */}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-4 mt-4 rounded-2xl bg-gradient-to-r from-(--color-primary) to-[#c44310] text-white font-bold text-[15px] shadow-lg hover:shadow-xl hover:-translate-y-0.5 transition-all duration-300 disabled:opacity-50 disabled:hover:translate-y-0"
            >
              {loading
                ? "Processing..."
                : isRegister
                  ? "Create Account"
                  : "Sign In"}
            </button>
          </form>

          <div className="mt-8 text-center border-t border-black/5 pt-6">
            <button
              onClick={() => {
                setIsRegister(!isRegister);
                setError("");
              }}
              className="text-sm font-semibold text-gray-500 hover:text-(--color-primary) transition-colors"
            >
              {isRegister
                ? "Already have an account? Sign in"
                : "New merchant? Create account"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
